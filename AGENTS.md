# Stealth Shooter — agent entry

Top-down stealth game in plain JavaScript. The simulation is 2D; the main view is Three.js with a Canvas 2D fallback. Native ES modules run in the browser; Vite is optional. Field Training and Missions 01–10 share the same simulation and renderer.

## Stack and commands

| Item | Value |
| --- | --- |
| Runtime | Three.js/WebGL 2 and Canvas 2D, native ES modules (`"type": "module"`) |
| Node | `^20.19.0 \|\| >=22.12.0` (`package.json` `engines`) |
| Bundler / tests | Vite `8.4.4`, Vitest `5.1.2` (lockfile). Dev deps only |
| App type | Vite MPA, `base: './'` (`vite.config.js`) |
| Test env | Vitest `environment: 'node'` |

Prerequisites: Node matching `engines` for Vite/tests. A static server is enough to play without npm.

```sh
npm ci
npm run dev                 # http://localhost:5173/  (or the URL Vite prints)
npm test                    # vitest run
npm run test:watch
npm run build               # writes dist/
npm run preview             # http://localhost:4173/
python3 -m http.server 8000 --bind 127.0.0.1   # no Vite; open http://localhost:8000/
```

Phone over Wi-Fi: `npm run dev -- --host`. Prototype page: `/demo/`.

No `lint`, `typecheck`, or E2E scripts. No CI config in the repo. `TODO: confirm` whether a host or workflow exists outside this tree.

## Map

| Path | Responsibility |
| --- | --- |
| `index.html`, `styles.css`, `manifest.webmanifest` | Game shell, HUD IDs, splash lobby/loading, favicon and web-app icons, touch layout, portrait pause overlay |
| `src/main.js` | Loop, action dispatch, render, audio wiring |
| `src/render/` | Three.js scene, procedural materials, cached shadows, local glows, ground projection, tactical overlays |
| `src/config.js` | Gameplay constants (`LOOP`, `MOVEMENT`, `AIM`, `WEAPON`, …) |
| `src/core/` | `input.js`, `camera.js`, `math.js`, `vision.js` |
| `src/entities/level.js` | `createScenario` — authored level → mutable runtime `world` |
| `src/entities/levels/` | Campaign data; `index.js` `LEVELS` order is campaign order |
| `src/systems/` | Simulation: player, guards, doors, security, lighting, juice, acoustics, mission, audio |
| `src/ui/hud.js` | HUD, drawer, debrief; looks up IDs from `index.html` |
| `src/test/fixtures.js` | `makeWorld` / `makePlayer` / `makeGuard`, `STEP` |
| `demo/index.html` | Standalone prototype; included in the Vite MPA build |
| `README.md` | Human play/run notes and “Add a mission” authoring rules |

## Working rules

- Keep native ES imports with explicit `.js` extensions.
- Mutate the shared `world` object; do not introduce a store or framework.
- Simulation stays in `src/systems/` and `src/core/`. Three.js reads the 2D world without mutating it. `src/main.js` owns the loop, screen-space controls, and Canvas 2D fallback.
- Guard hearing is `src/systems/acoustics.js`. Player-facing SFX is `src/systems/audioSystem.js`. Muting SFX must not change hearing.
- Lighting and concealment live in `src/systems/lightingSystem.js`. Combat feedback and last-known-position ghosts live in `src/systems/juiceSystem.js`.
- Omitting `lights` keeps a map fully lit. `lights: []` makes it dark. Campaign tests require every current level to author lights and switches.
- Call audio as `world.audio?.play*` so tests without audio still run.
- Level `id` values are persistence keys. Do not rename them. Campaign order is `LEVELS` array order.
- HUD code uses `byId(...)` against `index.html`. Renaming or removing an ID breaks `createHud`.
- Playfield pointer handling requires `event.target === canvas`. HUD action buttons must keep stopping propagation.
- Touch portrait pauses a running mission (`rotation-required`). The lobby may be portrait. Do not start or resume a level in portrait on coarse pointers.
- `localStorage` keys: `stealth.missionProgress.v1`, `stealth.campaignReach.v1`, `stealth.sfxMuted`. Wrap storage access in try/catch; blocked storage must not stop play.
- No secrets, env files, or backend. Do not commit `node_modules/` or `dist/`.
- Commit messages in history are sentence-case, imperative, why-focused. Commit only when asked.
- After gameplay or HUD changes, run `npm test`. After entry/HTML/build changes, also run `npm run build`.

## Agent docs

- [docs/agent/architecture.md](docs/agent/architecture.md) — layers, tick order, flows, integrations
- [docs/agent/conventions.md](docs/agent/conventions.md) — style, tests, anti-patterns
- [docs/agent/decisions.md](docs/agent/decisions.md) — ADRs and template
- [docs/agent/gotchas.md](docs/agent/gotchas.md) — pitfalls and troubleshooting

`README.md` remains the human-facing play guide. Prefer these files for implementation work.
