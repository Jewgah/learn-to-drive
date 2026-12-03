# Learn to Drive

Sixty cars learn to drive the [JP Racing](https://jewgah.github.io/jp-racing/) track, in your browser. Each car is steered by a tiny neural network that starts out as random numbers. Nobody shows them how to drive: the cars that get furthest pass their network on to the next generation, with small random changes.

Live: https://jewgah.github.io/learn-to-drive/

## What you see

- The first generations crash within metres. After a handful of generations a car reaches the finish, and from there the lap time keeps dropping.
- The leading car (gold) shows its seven distance sensors as lines, and its network is drawn live: what goes in, what comes out.
- A bar per generation shows how far the best car got. Green means it finished.
- Run the simulation at 1x, 4x, 16x or 64x, follow the leader or watch the whole track, or start over with new random networks. Add `?seed=7` to the address to replay the same run.

## How it works

- `src/sim.js` is the whole simulation, with no drawing: the car physics, the distance sensors, the network (8 inputs, 8 hidden neurons, 2 outputs, 90 numbers in all) and the evolution loop (the best 4 cars are kept as they are, the rest are bred from the better half with crossover and mutation). It is seeded, so `npm test` replays it in Node and checks that a car reaches the finish.
- The road comes from JP Racing's own track model. `scripts/extract-track.html` reads the model, finds the borders of the road surface, walks the road from JP Racing's start gate to its finish gate and writes the centerline and both edges to `src/track.json`: 1,137 m, 380 samples.
- The cars drive on that data in 2D. A car is retired when it leaves the road or stops making progress. Grip is limited, so a car that enters a hairpin too fast cannot make the turn: the networks have to learn to brake.
- three.js draws the track model and the sixty cars (one instanced mesh).

## Stack

three.js r187, plain JavaScript, Canvas 2D for the two panels, Vite, GitHub Pages.

## Run

```bash
npm install
npm run dev
npm test      # track data, physics, sensors and 20 generations of evolution
```

## Credits

- Track model: "Desert Race Game Prototype Map V2" by [Batuhan13](https://sketchfab.com/Batuhan13), [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/), as shipped in [pmndrs/racing-game](https://github.com/pmndrs/racing-game) and in JP Racing.
- The code is MIT licensed.
