// The whole learning demo without any drawing: track, car physics, distance sensors, a small neural network
// and the evolution loop. Pure and seeded, so scripts/selfcheck.mjs can run it in Node.

export const SENSORS = [-1.4, -0.8, -0.4, 0, 0.4, 0.8, 1.4]; // ray angles from the nose, radians
export const RANGE = 60;          // how far a sensor sees, metres
export const LAYERS = [SENSORS.length + 1, 8, 2]; // inputs: the rays and the speed. outputs: steering, pedal
export const TOP_SPEED = 31;      // where drag cancels full throttle, m/s
const CAR_HALF = 1;               // half the car's width, metres
const STALL = 4;                  // seconds without progress before a car is retired
const TIME_LIMIT = 150;           // seconds a generation may last

export const makeRng = (seed) => { // mulberry32
  let a = seed >>> 0;
  const rng = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  rng.gauss = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  return rng;
};

// track.json -> flat arrays. Sample i has a center point, a left and a right edge point and a half width.
export const makeTrack = ({ step, y, center, left, right }) => {
  const n = center.length, col = (pts, k) => Float32Array.from(pts, (p) => p[k]);
  const t = { n, step, y, length: (n - 1) * step, cx: col(center, 0), cz: col(center, 1), lx: col(left, 0), lz: col(left, 1), rx: col(right, 0), rz: col(right, 1), half: new Float32Array(n) };
  for (let i = 0; i < n; i++) t.half[i] = Math.hypot(t.lx[i] - t.rx[i], t.lz[i] - t.rz[i]) / 2;
  return t;
};

const WEIGHTS = LAYERS.slice(1).reduce((sum, out, i) => sum + (LAYERS[i] + 1) * out, 0);
export const randomBrain = (rng) => Float32Array.from({ length: WEIGHTS }, () => rng() * 2 - 1);

// Runs the network. Returns every layer's values so the page can draw them; the last one is [steering, pedal].
export const think = (brain, inputs) => {
  const acts = [inputs]; let w = 0;
  for (let l = 1; l < LAYERS.length; l++) {
    const prev = acts[l - 1], out = new Float32Array(LAYERS[l]);
    for (let j = 0; j < out.length; j++) { let sum = brain[w++]; for (let i = 0; i < prev.length; i++) sum += prev[i] * brain[w++]; out[j] = Math.tanh(sum); }
    acts.push(out);
  }
  return acts;
};

// Distance from (x, z) along angle a to the nearest road edge near sample k, at most RANGE.
const ray = (t, k, x, z, a) => {
  const dx = Math.cos(a), dz = Math.sin(a); let best = RANGE;
  for (let i = Math.max(0, k - 6), end = Math.min(t.n - 1, k + 24); i < end; i++) {
    for (let side = 0; side < 2; side++) {
      const ex = side ? t.rx : t.lx, ez = side ? t.rz : t.lz;
      const ax = ex[i], az = ez[i], vx = ex[i + 1] - ax, vz = ez[i + 1] - az, den = dx * vz - dz * vx;
      if (Math.abs(den) < 1e-9) continue;
      const d = ((ax - x) * vz - (az - z) * vx) / den, u = ((ax - x) * dz - (az - z) * dx) / den;
      if (d > 0 && d < best && u >= 0 && u <= 1) best = d;
    }
  }
  return best;
};

export const sense = (t, car) => { const out = new Float32Array(LAYERS[0]); SENSORS.forEach((a, i) => { out[i] = ray(t, car.k, car.x, car.z, car.h + a) / RANGE; }); out[SENSORS.length] = car.v / TOP_SPEED; return out; };

export const newCar = (t) => ({ x: t.cx[1], z: t.cz[1], h: Math.atan2(t.cz[2] - t.cz[0], t.cx[2] - t.cx[0]), v: 0, k: 1, s: t.step, best: t.step, bestAt: 0, time: 0, alive: true, finished: false, acts: null });

// One physics step. drive(inputs) returns the network layers; the last layer is [steering, pedal], each in -1..1.
export const stepCar = (t, car, drive, dt) => {
  car.acts = drive(sense(t, car));
  const [steer, pedal] = car.acts.at(-1);
  // Pedal forward accelerates, pedal back brakes harder. Drag grows with speed. No reverse gear.
  car.v = Math.max(0, car.v + ((pedal > 0 ? 12 : 25) * pedal - 0.0125 * car.v * car.v - 0.3) * dt);
  // The faster the car, the wider its tightest turn: it has to slow down for the hairpins.
  car.h += steer * Math.min(2.2, 14 / Math.max(car.v, 1)) * Math.min(1, car.v / 3) * dt;
  car.x += Math.cos(car.h) * car.v * dt; car.z += Math.sin(car.h) * car.v * dt; car.time += dt;

  // Where is the car on the road? Closest centerline segment near the last known one.
  let bestD = Infinity, off = 0;
  for (let i = Math.max(0, car.k - 3), end = Math.min(t.n - 1, car.k + 8); i < end; i++) {
    const vx = t.cx[i + 1] - t.cx[i], vz = t.cz[i + 1] - t.cz[i], u = Math.max(0, Math.min(1, ((car.x - t.cx[i]) * vx + (car.z - t.cz[i]) * vz) / (vx * vx + vz * vz)));
    const d = Math.hypot(car.x - t.cx[i] - vx * u, car.z - t.cz[i] - vz * u);
    if (d < bestD) { bestD = d; car.k = i; car.s = (i + u) * t.step; off = d; }
  }
  if (car.s > car.best + 0.5) { car.best = car.s; car.bestAt = car.time; }
  if (car.k >= t.n - 2) car.finished = true;
  if (car.finished || off > t.half[car.k] - CAR_HALF || car.time - car.bestAt > STALL) car.alive = false;
};

// Distance covered, plus a bonus for average speed once the finish is reached, so lap times keep improving.
export const fitness = (t, car) => car.best + (car.finished ? (1000 * t.length) / (car.time * TOP_SPEED) : 0);

export const makeWorld = (t, { size = 60, seed = 1, elite = 4, rate = 0.12, sigma = 0.35 } = {}) => {
  const rng = makeRng(seed);
  const w = { t, rng, size, elite, rate, sigma, gen: 1, time: 0, brains: Array.from({ length: size }, () => randomBrain(rng)), cars: [], history: [] };
  w.cars = w.brains.map(() => newCar(t));
  return w;
};

// Steps every car still driving. Returns true when the generation is over.
export const stepWorld = (w, dt) => {
  let alive = 0;
  w.cars.forEach((car, i) => { if (!car.alive) return; stepCar(w.t, car, (inputs) => think(w.brains[i], inputs), dt); if (car.alive) alive++; });
  w.time += dt;
  return alive === 0 || w.time > TIME_LIMIT;
};

// Ranks the cars, keeps the best few unchanged and breeds the rest from the better half.
export const evolve = (w) => {
  const rank = w.cars.map((car, i) => [fitness(w.t, car), i]).sort((a, b) => b[0] - a[0]);
  const top = w.cars[rank[0][1]];
  w.history.push({ gen: w.gen, best: top.best, finished: w.cars.filter((c) => c.finished).length, time: top.finished ? top.time : null });
  const old = rank.map(([, i]) => w.brains[i]);
  const pick = () => { let b = w.size; for (let n = 0; n < 3; n++) b = Math.min(b, Math.floor(w.rng() * w.size / 2)); return old[b]; }; // tournament of 3 in the better half
  w.brains = old.map((brain, i) => {
    if (i < w.elite) return brain;
    const a = pick(), b = pick();
    return a.map((v, j) => (w.rng() < 0.5 ? v : b[j]) + (w.rng() < w.rate ? w.rng.gauss() * w.sigma : 0));
  });
  w.cars = w.brains.map(() => newCar(w.t)); w.gen++; w.time = 0;
};
