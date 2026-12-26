# SKYFORGE — browser fighter jet

A small flight game in the browser, built with three.js. No build step. Open the page and fly.

## Run it

Any static file server works:

```bash
python3 -m http.server 3000
```

Then open `http://localhost:3000`. three.js loads from a CDN, so you need an internet connection.

On a phone, open the same link, turn the phone sideways, tap **START FLIGHT** and use the on-screen pad.

## See it on a phone

Turn on GitHub Pages for this repository (Settings, Pages, source: branch `main`, folder `/`). Then open `https://mh-studioz.github.io/skyforge-jet/` on the phone.

## Speed on phones

The game checks the frame time and adapts. On phones and small screens it starts with lower counts: 200×200 terrain, 1200 trees, 850 cloud puffs, no multisample buffer, and a 1.25 pixel-ratio cap. Then it changes the number of pixels it draws to hold about 40–60 frames per second. Slow frames lower the pixel count to a 0.6 factor; fast frames raise it again.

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

## Files

- `index.html` — page, HUD, start and end screens
- `src/main.js` — renderer, input, HUD, chase camera, adaptive resolution
- `src/game.js` — flight model, weapons, drones, missiles
- `src/world.js` — noise, terrain, sky, ocean, foliage, city, clouds
- `src/jet.js` — jet model, vapor shader, particle pool, drones, missiles
- `src/post.js` — god rays, anamorphic streaks, bloom, output
