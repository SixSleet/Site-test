# Phenomena

Twelve phenomena, simulated live in the browser: colliding galaxies, a flight through clouds, glowing jellyfish, an endless fractal, coloured smoke, a black hole, a starling flock, paper marbling, light in a room, the open sea, slime mould and a diamond. Everything is drawn from equations at run time. There are no images, videos, libraries or build step, just HTML, CSS, JavaScript modules and WebGL 2.

## Publish

Settings → Pages → Deploy from a branch → pick the branch and `/ (root)`. All paths are relative, so it works under any repository name.

## Run locally

```bash
python3 -m http.server 8000
```

## The pieces

| Piece | What is computed |
| --- | --- |
| Galaxy | Up to 384,000 stars, each pulled by two galaxies that orbit and merge (restricted N-body) |
| Cloud | Ray-marched volumetric clouds with self-shadowing, rebuilt over time from a small moving frame |
| Abyss | Procedural jellyfish driven by one muscle wave, in up to 57,600 plankton that glow when disturbed |
| Infinity | A distance-field fractal, with flight speed tied to the nearest surface |
| Smoke | A 2-D fluid solver carrying dye, lit and shadowed by one lamp |
| Gravity | Photon paths through Schwarzschild spacetime, per pixel, with Doppler beaming and redshift on the disk |
| Flock | Up to 40,000 birds, coupled through a 32³ grid that is rebuilt every frame |
| Ink | Exact area-preserving marbling, solved backwards from the list of drops and strokes |
| Light | 2-D global illumination with radiance cascades, including bounced light |
| Sea | Inverse FFT ocean, two patch sizes, foam where the surface folds |
| Growth | Physarum agents, up to 590,000 |
| Diamond | Ray-traced refraction and dispersion, with photon-mapped caustics on the table |

## Performance

`js/main.js` picks one of three detail tiers from the device, then watches real frame times. It lowers resolution first and simulation size second. Add `?q=0`, `?q=1` or `?q=2` to the address to force a tier.

## Test

```bash
node tests/smoke.cjs
```

Opens every piece on a desktop and a phone profile, uses real input, and fails on console errors, GL errors or a blank canvas. Needs Playwright.

The typeface is Anybody, under the SIL Open Font License (`fonts/OFL.txt`).
