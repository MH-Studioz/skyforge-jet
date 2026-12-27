# SKYFORGE — browser fighter jet

A small flight game in the browser, built with three.js. No build step. Open the page and fly.

The explosion debris is a real physics simulation, made with [Rapier](https://github.com/dimforge/rapier). The tests fly the game in Chrome with [Playwright](https://github.com/microsoft/playwright).

## Run it

Any static file server works:

```bash
python3 -m http.server 3000
```

Then open `http://localhost:3000`. three.js and Rapier load from a CDN, so you need an internet connection.

## Test it

```bash
npm install
npx playwright install chromium
npm start          # in one terminal
npm test           # in another terminal
```

The test opens Chrome, presses START, climbs, shoots a missile, restarts, and fails if the page logs an error. Use `SKYFORGE_URL=http://host:port/ npm test` for another address.

On a phone, open the same link, turn the phone sideways, tap **START FLIGHT** and use the on-screen pad.

## Speed on phones

The game checks the frame time and adapts. On phones and small screens it starts with lower counts: 200×200 terrain, 1200 trees, 850 cloud puffs, no multisample buffer, and a 1.25 pixel-ratio cap. Then it changes the number of pixels it draws to hold about 40–60 frames per second. Slow frames lower the pixel count to a 0.6 factor; fast frames raise it again.

## See it on a phone

Turn on GitHub Pages for this repository (Settings, Pages, source: branch `main`, folder `/`). Then open `https://mh-studioz.github.io/skyforge-jet/` on the phone.

## Controls

| Key | Action |
| --- | --- |
| W / S | climb / dive |
| A / D | roll |
| Q / E | yaw |
| Shift | afterburner |
| Space | cannon |
| F | missile (locks the nearest drone) |
| R | restart |

### On a phone

| Touch | Action |
| --- | --- |
| Left pad, drag | pitch and roll (push up to climb) |
| FIRE, hold | cannon |
| MSL, tap | missile |
| BOOST, hold | afterburner |

## What is in the scene

| Graphic | How it works |
| --- | --- |
| PBR jet | `MeshStandardMaterial` with metalness and roughness, lit by an environment map baked from the sky shader |
| Ridged fractal terrain | 6-octave ridged value noise, 300×300 grid (200×200 on phones), vertex colors by height |
| Procedural foliage | instanced cones (2600 desktop / 1200 phone), placed where the terrain is above the coast and not in the city |
| Particle simulation | one pooled `Points` system: exhaust, tracers, missile smoke, explosions |
| Procedural city | instanced boxes on a flattened plateau, window texture with emissive map |
| Ocean reflections | analytic reflection of the sky and the sun on the wave surface (not a screen-space trace) |
| Ocean wave spectrum | five directional waves summed into a surface slope, shaded per pixel |
| Ray-marched vapor | wing-tip ribbons whose fragment shader marches 10 steps through 3D value noise |
| Volumetric clouds | soft billboards in 34 cumulus clusters (1700 desktop / 850 phone) |
| God rays | radial blur toward the projected sun, as a post pass |
| Anamorphic lens | horizontal streak pass on pixels brighter than 1.15, plus bloom |
| Debris physics | Rapier rigid bodies: each piece flies out, spins, hits the ground and rolls to a stop |

## Files

- `index.html` — page, HUD, start and end screens
- `src/main.js` — renderer, keyboard input, HUD, chase camera, main loop
- `src/scale.js` — adaptive pixel count for a steady frame rate
- `src/touch.js` — phone pad and buttons
- `src/game.js` — flight model, weapons, drones, missiles
- `src/world.js` — noise, terrain, sky, ocean, foliage, city, clouds
- `src/jet.js` — jet model, vapor shader, particle pool, drones, missiles
- `src/post.js` — god rays, anamorphic streaks, bloom, output
- `src/physics.js` — Rapier world, terrain collision mesh, debris pieces
- `tests/smoke.mjs` — Playwright flight test

## Repos from the reel

The reel lists 20 repos. These are the ones that fit this game:

| Repo | What it does | Here |
| --- | --- | --- |
| [mrdoob/three.js](https://github.com/mrdoob/three.js) | draws the 3D scene | used for the whole game |
| [dimforge/rapier](https://github.com/dimforge/rapier) | real physics | used: explosion debris falls and rolls on the terrain |
| [microsoft/playwright](https://github.com/microsoft/playwright) | drives a real Chrome | used: `npm test` flies the game and checks it |
| [colyseus/colyseus](https://github.com/colyseus/colyseus) | multiplayer game server | not used: this is a static page with no server |
| [ahujasid/mcp-for-blender](https://github.com/ahujasid/mcp-for-blender) | AI modelling in Blender | not used: the models are made in code, there is no Blender |
