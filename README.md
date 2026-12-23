# Phenomena

Twelve worlds, simulated live in the browser: northern lights over a mountain lake, the real Earth from orbit, colliding galaxies, a flight through clouds, veils of smoke, a black hole, a starling flock, paper marbling, light in a room, the open sea, a soap bubble freezing at sunrise and a diamond under studio lamps. Everything is computed at run time, with no libraries, video or build step: just HTML, CSS, JavaScript modules and WebGL 2. Two pieces read pictures: Earth uses NASA satellite maps of the ground, the city lights, the terrain and one day of clouds, and Frost uses maps of two ice crystals grown beforehand by the simulation in `tools/`.

## Publish

Settings → Pages → Deploy from a branch → pick the branch and `/ (root)`. All paths are relative, so it works under any repository name.

## Run locally

```bash
python3 -m http.server 8000
```

## The pieces

| Piece | What is computed |
| --- | --- |
| Aurora | Folded curtains of light marched between 100 and 235 km up, relighting mountains that were ray-traced once, and mirrored in moving water |
| Earth | NASA maps up to 8192 px wide, lit through a physical atmosphere (single and multiple scattering), with cloud decks that shade the ground, sea glare, relief from real elevations, moonlight and aurora around the magnetic poles |
| Galaxy | Up to a million bodies on density-wave orbits, each pulled by two galaxies that meet and merge (restricted N-body): old disk, young arms, nurseries, and dust that dims and reddens what is behind it |
| Cloud | Ray-marched volumetric clouds with self-shadowing and light shafts, rebuilt over time from a few pixels per block |
| Smoke | Thin sheets of up to 1.5 million points carried by a 3-D flow and a 2-D fluid solver you can push; their crowding alone sets the brightness, so folds glow |
| Gravity | Photon paths through Schwarzschild spacetime, per pixel, with Doppler beaming and redshift on a flared disk, in front of a painted Milky Way that is lensed star by star |
| Flock | Up to 40,000 birds, coupled through a 32³ grid that is rebuilt every frame |
| Ink | Exact area-preserving marbling with raised gold leaf, solved backwards from the list of drops, combs and whirlpools |
| Light | 2-D global illumination with radiance cascades, including bounced light |
| Sea | Inverse FFT ocean in three patch sizes, with roughness taken from the waves too small to draw, foam where the surface folds, ray-marched clouds under a scattering sky, and a three-masted ship that floats on the same waves and mirrors in them |
| Frost | Interference in a film whose thickness is carried round a sphere by 24 vortices, ice crystals from a phase-field model that spread, meet and then shatter, and a scattering sunrise seen through a lens with real depth of field |
| Diamond | Rays traced through a solid defined by 57 cutting planes and a round girdle, with refraction, dispersion and absorption measured from real crystals; the light on the table is made of photons that came through the stone |

The index shows a still of each piece from `stills/` until the live one behind the names is ready.

## Performance

`js/screen.js` times the graphics chip for a few milliseconds at the start. From that, `js/main.js` picks one of three detail tiers and how many pixels to draw, then keeps watching real frame times: it lowers resolution first and simulation size second. Pieces draw at their own size and are enlarged with an edge-aware sharpening filter, or drawn larger and reduced where there is power to spare. Add `?q=0`, `?q=1` or `?q=2` to the address to force a tier.

## Test

```bash
node tests/smoke.cjs
```

Opens every piece on a desktop and a phone profile, uses real input, and fails on console errors, GL errors, missing files or a blank canvas. Needs Playwright.

The ice crystals of Frost take about 20 seconds each to grow again. This makes the first one; the second uses `1.85 0.045 0.025 0.010 0.9 10 12` and `frost/b`:

```bash
gcc -O3 -march=native -ffast-math -fopenmp tools/ice.c -lm -o /tmp/ice && /tmp/ice 2048 60000 1.65 0.045 0.02 0.010 0.9 10 11 /tmp/a.f32 0.26 && python3 tools/ice.py /tmp/a.f32 frost/a
```

After changing how a piece looks, redraw its still with `node tests/stills.cjs <id>`.

## Credits

The maps in `earth/` were made from NASA imagery, which is in the public domain: Blue Marble Next Generation (July 2004) and its elevation map, Black Marble (2016), VIIRS images from Suomi NPP and NOAA-20 of 12 September 2018 for the clouds, and the LROC map for the Moon. We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).

The typeface is Anybody, under the SIL Open Font License (`fonts/OFL.txt`).
