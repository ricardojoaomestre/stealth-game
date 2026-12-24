# Gotchas

## Commands and environment

- There is no lint, typecheck, or E2E script. `npm test` is the automated check.
- `npm run dev` default URL is `http://localhost:5173/`; Vite may pick another port. Use the printed URL.
- Static play without Vite: `python3 -m http.server 8000 --bind 127.0.0.1`. Opening `index.html` as a `file:` URL is not a documented path (`TODO: confirm` if that still works with modules).
- `package.json` engines: Node `^20.19.0 || >=22.12.0`. README restates the same range.
- This machine’s npm may print `Unknown env config "devdir"`. That warning is outside the repo; commands can still succeed.
- No CI workflow is in the tree. `TODO: confirm` remote checks on GitHub.

## Persistence

- Progress key: `stealth.missionProgress.v1`. Only `{ [levelId]: { completed: true, bestRating } }` records with `completed === true` are loaded.
- Reach key: `stealth.campaignReach.v1`. **Load Game** lists every level, including Field Training. Unlocked levels are selectable; later locked missions show a lock. Older saves derive reach from completed missions.
- Mute key: `stealth.sfxMuted` (`'true'` / `'false'`).
- New save (empty progress) opens the lobby. **New Game** starts Field Training unless skipped. Saves that already have progress can open Load Game and pick an unlocked level.
- Mission 01 stays selectable even if training is unfinished (`index <= 1`).
- `recordCompletion` ignores `COMPROMISED` and does not downgrade a better stored rating.
- Sandbox Unlock All is session-only.

## Simulation traps

- Silent walk cap is `MOVEMENT.silentWalkCap` (88). Footsteps and `LOUD` start only when `player.speed > SOUND.stepThreshold` (88). Walking at the cap is silent.
- The move stick radius is 76 px. Touch movement stays in silent walk at any deflection. Hold **RUN** to sprint. Desktop still uses Shift.
- `interactDoor` returns `true` for a consumed press even when the door stays locked or a quiet-only door refuses a loud open.
- `updateMission` fails after 2s of continuous guard `ALERT` sight. Breaking LOS resets `mission.exposure`. Tutorial fails on the first confirmed detection.
- Cameras can confirm detection and dispatch guards; campaign compromise still keys off guard alert sight unless tutorial handling applies.
- `createScenario` copies walls/doors; completing an objective splices `world.walls`. Do not assume authored arrays stay intact.
- Guard `visionHalfAngle` in level data maps to `guardVisionHalfArc`. Default half-arc is `GUARD.visionHalfArc`.
- `alertGuard(world, guard, …)` and `addSuspicion(world, guard, …)` take `world` first.
- `showLevel` must set `world.audio = audio` after every load/replay. `createScenario` does not attach audio.
- `fireShot` uses `Math.random` unless a test injects `random`.
- `createLighting(undefined)` leaves `world.lights` undefined, which `updateConcealment` treats as fully lit. `lights: []` hides the player everywhere.
- Current `LEVELS` all author lights. `campaign.test.js` asserts on/shootable lights, switches, and per-attempt reset.
- Missions 01–03 set `corpseAwareness: false`. Later missions leave the default on, so guards and cameras investigate bodies and a following hostage.
- `DROP GUN` appears only near a metal detector or on a `requireUnarmedExtract` mission. An armed player who enters a detector starts the facility alarm.
- Shadow scales each guard’s configured range by `125/360` and visual suspicion by `0.4`. Body discovery is 240 px lit / 75 px hidden (`GUARD.bodyVisionRange` / `GUARD.shadowBodyVisionRange`).
- `F`, `X`, and the interaction pill use the highest-priority action. `C` is inert unless a second target is available. Locked or blocked doors are sorted after usable actions.
- Hitstop skips the rest of the tick, including draining new actions on the next frozen steps. Queued input waits.
- Firing, peeking, or a takedown drops `player.draggedBody`. Drag speed is capped at `BODY_DRAG.speed`.

## Input and HUD

- Canvas pointerdown is ignored unless `event.target === canvas`. If HUD buttons stop calling `stopPropagation`, taps start sticks.
- Touch FIRE/COIN use `bindTap` because a second finger may not produce `click`.
- INTERACT uses `bindInteract` with a 250 ms debounce and `touchstart` `preventDefault`.
- LOCKED stays available for buzz feedback; the sim still refuses to open.
- FIRE stays enabled at 0 ammo while cooldown is 0. While dragging, FIRE and PEEK stay enabled so those actions can drop the body.
- `createHud` requires every ID it queries, including `#btn-sfx`, `#btn-interact`, `#btn-pause`, `#pause-menu`, `#presence-status`, `#alert-vignette`, `#alarm-countdown`, `#game`, lobby buttons, lobby picker nodes, and summary nodes. HUD tests must mock those selectors.
- Pause and Settings both freeze the sim through `hud.overlayOpen`.
- Portrait pause sets `canvas.inert` and `.hud-area.inert` and calls `input.reset()`. The lobby itself may stay in portrait.
- `?debug=true` shows FPS and the debug mission picker. Player Settings never lists levels.

## Audio

- Browsers block `AudioContext` until a gesture. Unlock listeners are capture-phase on `pointerdown`, `touchstart`, `keydown`, `pointerup`, `touchend`.
- Pending SFX queue is capped at 16 and drops requests older than 250 ms after resume.
- `playFootstep` returns immediately unless `isRunning` is true.
- Alarm siren is a looping voice; `audio.reset()` on level change must stop it.
- Physical Safari / iOS audio unlock is not covered by Vitest. `TODO: confirm` on device if changing unlock listeners.

## Tests

- Environment is `node`. Do not assume `document`, `window`, or `AudioContext` exist unless the test stubs them.
- `audioSystem.test.js` injects a fake browser/storage. Do not require real speakers.
- Campaign tests (`campaign.test.js`) encode later-mission counts: index `>= 4` expects specific guard/camera/panel/objective totals. Adding content to Missions 04–06 requires updating that assertion.
- `levelManager.test.js` expects a new manager’s unlock mask `[true, true, false, false, false, false, false]`.
- No known slow/flaky suite in-repo. `TODO: confirm` if watch mode or CI ever shows timing flakes; current tests step the sim directly.

## Build and demo

- `vite.config.js` builds both `index.html` and `demo/index.html`. `base: './'` keeps asset URLs relative.
- Favicon and installed-app icons come from `assets/icon.jpeg`, with PNG sizes in `assets/favicon-32.png`, `assets/apple-touch-icon.png`, `assets/icon-192.png`, and `assets/icon-512.png`. `manifest.webmanifest` must stay linked from `index.html`. The production build copies that manifest to `dist/manifest.webmanifest` so its relative icon and start URLs still resolve.
- `#loading-screen` stays up if `src/main.js` fails before it hides the overlay.
- `dist/` and `node_modules/` are gitignored. Do not commit them.
- `demo/` is a legacy single-file prototype, not the campaign game. `TODO: confirm` whether it should stay in the MPA build.
- Deploy note in README: publish `dist/` to a static host that serves `index.html` for directory URLs. No host config is in the repo. `TODO: confirm` the production URL.

## History leftovers

- Commit `acbf7f9` mentions crouch; current `src/` has no crouch mechanic. Do not reintroduce it from that message.
- `src/systems/audio.js` was removed; the engine is `src/systems/audioSystem.js`.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Blank page on static server | Served from repo root so `src/main.js` resolves; modules need HTTP |
| `npm test` cannot find HUD nodes | Mock `querySelector` IDs used by `createHud` |
| Mission stays locked | Previous level `id` completed? Sandbox off? `LEVELS` order changed? |
| Guards walk through closed doors | Pathing used `solidObstacles` instead of `guardObstacles`, or door `locked`/`manualOnly` |
| No sound | Gesture unlock, mute flag, `world.audio` assignment, `AudioContext` support |
| Phone stuck paused | Viewport still portrait / `rotation-required`, or a level start is waiting in `awaiting-landscape` |
| Progress reset after rename | Level `id` changed; storage still has the old key |
