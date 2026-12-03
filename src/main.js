import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import trackData from "./track.json";
import { LAYERS, RANGE, SENSORS, evolve, makeTrack, makeWorld, stepWorld } from "./sim.js";

const DT = 1 / 60, SIZE = 60, BASE = import.meta.env.BASE_URL;
const $ = (id) => document.getElementById(id);
const track = makeTrack(trackData);
const seedFromUrl = Number(new URLSearchParams(location.search).get("seed")); // ?seed=7 replays the same run
let world = makeWorld(track, { size: SIZE, seed: seedFromUrl || (Math.random() * 1e9) | 0 });
let speed = 4, follow = true, leader = 0, bestTime = null, bestTimeGen = 0;

// ---------- scene ----------
const renderer = new THREE.WebGLRenderer({ canvas: $("view"), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color("#bfe3ff");
scene.fog = new THREE.Fog("#dfeefc", 150, 700); // pushed back in the whole-track view
scene.add(new THREE.HemisphereLight("#ffffff", "#b59a6a", 1.6));
const sun = new THREE.DirectionalLight("#fff3da", 2.2); sun.position.set(100, 120, 100); scene.add(sun);
const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 1500);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enabled = false; orbit.maxPolarAngle = 1.45; orbit.target.set(0, 0, 0);

// Until the model is in, the road as a plain grey ribbon.
const ribbon = (() => {
  const pos = [], idx = [];
  for (let i = 0; i < track.n; i++) { pos.push(track.lx[i], track.y - 0.02, track.lz[i], track.rx[i], track.y - 0.02, track.rz[i]); if (i) idx.push(2 * i - 2, 2 * i, 2 * i - 1, 2 * i - 1, 2 * i, 2 * i + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: "#3b3534", side: THREE.DoubleSide }));
})();
scene.add(ribbon);

// The JP Racing track model, as is. The cars only need src/track.json, so they start before it arrives.
new GLTFLoader().setDRACOLoader(new DRACOLoader()).load(`${BASE}track-draco.glb`, (gltf) => {
  gltf.scene.traverse((o) => { if (o.isMesh) o.material.roughness = 1; });
  scene.add(gltf.scene); scene.remove(ribbon); $("loading").hidden = true;
}, undefined, () => { $("loading").textContent = "The track model did not load. The cars still drive."; });

// Sixty cars in one draw call: a body and a cabin, long axis on x.
const body = new THREE.BoxGeometry(4.2, 0.8, 2), cabin = new THREE.BoxGeometry(2, 0.7, 1.7); body.translate(0, 0.6, 0); cabin.translate(-0.3, 1.3, 0);
const cars = new THREE.InstancedMesh(mergeGeometries([body, cabin]), new THREE.MeshStandardMaterial({ roughness: 0.5 }), SIZE);
cars.frustumCulled = false; scene.add(cars);
const rays = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: "#00e5ff", transparent: true, opacity: 0.85 }));
rays.geometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(SENSORS.length * 6), 3)); rays.frustumCulled = false; scene.add(rays);

const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), vec = new THREE.Vector3(), one = new THREE.Vector3(), color = new THREE.Color();
const drawCars = () => {
  world.cars.forEach((car, i) => {
    const lead = i === leader;
    m4.compose(vec.set(car.x, track.y, car.z), quat.setFromAxisAngle(up, -car.h), one.setScalar((lead ? 1.25 : 1) * (follow ? 1 : 3))); // from far above the cars are drawn three times their size
    cars.setMatrixAt(i, m4);
    if (lead) color.set("#ffc400"); else if (car.finished) color.set("#00e676"); else if (!car.alive) color.set("#3a3a40"); else color.setHSL(i / SIZE, 0.85, 0.5);
    cars.setColorAt(i, color);
  });
  cars.instanceMatrix.needsUpdate = true; cars.instanceColor.needsUpdate = true;
  // What the leading car sees: one line per distance sensor.
  const car = world.cars[leader], p = rays.geometry.attributes.position;
  SENSORS.forEach((a, i) => { const d = (car.acts ? car.acts[0][i] : 0) * RANGE; p.setXYZ(2 * i, car.x, track.y + 1, car.z); p.setXYZ(2 * i + 1, car.x + Math.cos(car.h + a) * d, track.y + 1, car.z + Math.sin(car.h + a) * d); });
  p.needsUpdate = true;
};

const drawCamera = (snap) => {
  if (!follow) return orbit.update();
  const car = world.cars[leader], dx = Math.cos(car.h), dz = Math.sin(car.h);
  vec.set(car.x - dx * 17, track.y + 8, car.z - dz * 17);
  camera.position.lerp(vec, snap ? 1 : 0.06);
  camera.lookAt(car.x + dx * 8, track.y + 1, car.z + dz * 8);
};
const setFollow = (on) => {
  follow = on; orbit.enabled = !on; scene.fog.near = on ? 150 : 700; scene.fog.far = on ? 700 : 2200;
  if (!on) { camera.position.set(-10, 420, 240); orbit.target.set(-10, 0, 0); }
  $("cam").textContent = on ? "Whole track" : "Follow the leader";
};

// ---------- panels ----------
const LABELS = ["far left", "left", "front left", "ahead", "front right", "right", "far right", "speed"];
const drawBrain = () => {
  const cv = $("brain"), ctx = cv.getContext("2d"), W = cv.width, H = cv.height, car = world.cars[leader], brain = world.brains[leader];
  ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.clearRect(0, 0, W, H); if (!car.acts) return; // the canvas is twice its CSS size, for sharp lines
  const xs = [78, 186, 290], at = (l, i) => [xs[l], 8 + ((H / 2 - 16) * (i + 0.5)) / LAYERS[l]];
  let w = 0;
  for (let l = 1; l < LAYERS.length; l++) for (let j = 0; j < LAYERS[l]; j++) { w++; // skip the bias
    for (let i = 0; i < LAYERS[l - 1]; i++) { const v = brain[w++], [x1, y1] = at(l - 1, i), [x2, y2] = at(l, j);
      ctx.strokeStyle = v > 0 ? `rgba(0,229,255,${Math.min(0.9, Math.abs(v) * 0.45)})` : `rgba(255,82,140,${Math.min(0.9, Math.abs(v) * 0.45)})`;
      ctx.lineWidth = Math.min(3, Math.abs(v) * 1.6); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); } }
  ctx.font = "11px ui-sans-serif, system-ui, sans-serif"; ctx.textBaseline = "middle";
  car.acts.forEach((layer, l) => layer.forEach((v, i) => { const [x, y] = at(l, i), a = Math.min(1, Math.abs(v));
    ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fillStyle = "#101018"; ctx.fill(); ctx.fillStyle = v > 0 ? `rgba(255,196,0,${a})` : `rgba(90,150,255,${a})`; ctx.fill(); ctx.strokeStyle = "#ffffff88"; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = "#ffffffcc";
    if (l === 0) { ctx.textAlign = "right"; ctx.fillText(LABELS[i], x - 13, y); }
    if (l === 2) { ctx.textAlign = "left"; ctx.fillText(i ? (v > 0 ? "gas" : "brake") : v > 0 ? "steer right" : "steer left", x + 13, y); } }));
};

const drawChart = () => {
  const cv = $("chart"), ctx = cv.getContext("2d"), W = cv.width, H = cv.height, hist = world.history.slice(-80);
  ctx.clearRect(0, 0, W, H); ctx.strokeStyle = "#ffffff30"; ctx.strokeRect(0.5, 0.5, W - 1, H - 1);
  if (!hist.length) return;
  const bw = Math.max(2, Math.min(14, (W - 4) / hist.length));
  hist.forEach((h, i) => { const v = Math.min(1, h.best / track.length); ctx.fillStyle = h.time ? "#00e676" : "#ffc400"; ctx.fillRect(2 + i * bw, H - 2 - v * (H - 4), bw - 1, v * (H - 4)); });
};

const drawStats = () => {
  const alive = world.cars.filter((c) => c.alive).length, far = Math.max(...world.cars.map((c) => c.best));
  $("gen").textContent = world.gen;
  $("alive").textContent = `${alive} of ${SIZE}`;
  $("far").textContent = `${Math.min(100, Math.round((far / track.length) * 100))}%`;
  $("lap").textContent = bestTime ? `${bestTime.toFixed(1)} s, generation ${bestTimeGen}` : "nobody has finished yet";
};

// ---------- loop ----------
let last = performance.now(), owed = 0;
const tick = () => {
  // Simulated time follows the wall clock, so a 120 Hz screen does not run twice as fast. At most 12 ms of work per frame.
  const t0 = performance.now(); let ended = false;
  owed = Math.min(owed + Math.min(0.1, (t0 - last) / 1000) * speed / DT, speed * 2); last = t0;
  for (; owed >= 1 && performance.now() - t0 < 12; owed--) {
    if (stepWorld(world, DT)) {
      evolve(world); ended = true;
      const h = world.history.at(-1);
      if (h.time && (!bestTime || h.time < bestTime)) { bestTime = h.time; bestTimeGen = h.gen; }
      drawChart();
    }
  }
  // The leader is the car still driving that has gone furthest; when all have stopped, the one that got furthest.
  let lead = -1; world.cars.forEach((c, i) => { if (c.alive && (lead < 0 || c.s > world.cars[lead].s)) lead = i; });
  if (lead < 0) world.cars.forEach((c, i) => { if (lead < 0 || c.best > world.cars[lead].best) lead = i; });
  leader = lead;
  const w = innerWidth, h = innerHeight;
  if (renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio()) || renderer.domElement.height !== Math.floor(h * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  drawCars(); drawCamera(ended); drawBrain(); drawStats();
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
};

// ---------- controls ----------
document.querySelectorAll("[data-speed]").forEach((b) => { b.onclick = () => { speed = Number(b.dataset.speed); document.querySelectorAll("[data-speed]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); }; });
$("cam").onclick = () => setFollow(!follow);
$("restart").onclick = () => { world = makeWorld(track, { size: SIZE, seed: (Math.random() * 1e9) | 0 }); bestTime = null; drawChart(); };
$("about").onclick = () => { $("panel").classList.toggle("open"); };

setFollow(true); drawChart(); drawCamera(true);
requestAnimationFrame(tick);
