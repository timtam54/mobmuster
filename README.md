# Mustering Demo

First-person cattle mustering simulator: ride a horse (or motorbike) in a paddock,
gather a scattered mob and walk them through the gate into the yard. Built with
three.js / React Three Fiber on Vite; WebXR (Meta Quest) support is in progress.

## Run

```bash
npm install
npm run dev        # http://localhost:3000 (also on your LAN IP for the headset)
npm test           # herd simulation and rider tests (vitest)
npm run lint
npm run build      # static site in dist/
```

- `/` — the game (W/S urge/check, A/D steer, mouse look, Esc pause)
- `/debug` — top-down herd tuning tool (developer only, not part of the game)

Needs Node 20.19+ or 22+ (Vite 6).

## Layout

- `src/sim/` — herd simulation, pure TypeScript with no rendering. All tuning values
  live in `src/sim/config.ts`.
- `src/riders/` — horse and bike physics behind a common rider interface.
- `src/game/` — session (fixed-step sim loop), input, HUD/start screen.
- `src/scene/` — 3D scene. `models.ts` is the single place models and textures come from.
- `static/` — files served as-is: `panoramas/paddock.jpg` (360° sky/horizon) and
  `textures/` (CC0 photo-scanned materials). See the READMEs there for sources.
- `public/` — reference footage only; git-ignored and never bundled.

## Deploy (Azure Static Web Apps)

One-off: in the Azure portal create a **Static Web App** (plan Free or Standard,
deployment source **Other**), then copy its **deployment token** from the overview page.

Each deploy, from this folder:

```bash
export SWA_CLI_DEPLOYMENT_TOKEN='<token>'   # keep this out of git and chat
npm run deploy                               # builds dist/ and uploads it
```

`static/staticwebapp.config.json` makes `/debug` and `/cattle` load directly and
serves `.glb` models with the right type. The site is static: no database or server.
