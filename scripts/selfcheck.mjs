// npm test: fails if the track data, the car physics, the sensors or the evolution loop break.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evolve, makeTrack, makeWorld, newCar, stepCar, stepWorld } from "../src/sim.js";

const track = makeTrack(JSON.parse(readFileSync(new URL("../src/track.json", import.meta.url))));
assert.equal(track.n, 380);
assert.ok(track.half.every((h) => h > 7.5 && h < 9), "the road is 16 to 17 m wide everywhere");

// A hand-written driver using the same sensors must reach the finish: the track is drivable and the sensors point the right way.
const hand = (inp) => [inp, [Math.max(-1, Math.min(1, 3 * (inp[4] + inp[5] - inp[2] - inp[1]))), inp[3] * 2.2 - inp[7] * 1.3 > 0.25 ? 1 : -0.6]];
const car = newCar(track);
while (car.alive) stepCar(track, car, hand, 1 / 60);
assert.ok(car.finished, `the hand-written driver stopped at ${car.best.toFixed(0)} m`);

// Random networks crash early, and evolution gets a car to the finish.
const run = (gens) => { const w = makeWorld(track, { seed: 1 }); for (let g = 0; g < gens; g++) { while (!stepWorld(w, 1 / 60)); evolve(w); } return w.history; };
const history = run(20);
assert.ok(history[0].best < track.length / 2, "generation 1 should not get halfway");
assert.ok(history.some((h) => h.finished > 0), "nobody finished in 20 generations");
assert.ok(history.at(-1).time < history.find((h) => h.time).time, "lap times should improve after the first finish");

// Same seed, same run.
assert.deepEqual(run(5), history.slice(0, 5));

console.log(`learn-to-drive self-check passed (first finish: generation ${history.find((h) => h.finished).gen}, best time ${history.at(-1).time.toFixed(1)} s)`);
