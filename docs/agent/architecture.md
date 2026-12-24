# Architecture

Client-only 2D simulation with a Three.js view and a Canvas 2D fallback. No application server or database. Persistence is browser `localStorage`.

## Layers

```
index.html / styles.css
        │
        ▼
   src/main.js          loop, dispatch, render, audio instance
        │
   ┌────┼──────────────┐
   ▼    ▼              ▼
 src/ui  src/core    src/systems
 hud.js  input/camera  simulation
              │              │
              └──────┬───────┘
                     ▼
              src/config.js
                     ▲
         src/entities/level.js + levels/
```

Allowed:

- `main.js` → `config`, `core`, `systems`, `ui`, `render`
- `render/*` → Three.js, `config`, `core`, and read-only system queries/drawing helpers
- `ui/hud.js` → `config` and read-only system helpers (`doorCandidate`, `missionEnded`, …)
- `systems/*` → `config`, `core`, other `systems`
- `entities/level.js` → `config`, `core/camera`, system factories (`createDoors`, `createLighting`, `createJuice`, `createMission`, `createSecurity`, `createTutorial`), `levels`
- `entities/levels/*` → `layout.js` helpers only
- tests → modules under test + `src/test/fixtures.js`

Forbidden:

- `core`, `systems`, `entities`, or `ui` importing `src/main.js`
- `systems` or `core` importing `src/ui/hud.js`
- level data files importing simulation systems
- putting gameplay rules in `hud.js` or `index.html`

`demo/index.html` is a separate single-file prototype. It does not import `src/`.

## Runtime world

`createScenario(viewport, { level })` copies authored data into a mutable `world`: `player`, `bounds`, `walls`, `doors`, `lights`, `lightSwitches`, `keycards`, `targets`, `mission`, `tutorial`, `security`, `guards`, `bodies`, `bullets`, `coins`, `ripples`, `juice`, `camera`, `aimTarget`, `cqcCandidate`, `peekCandidate`, plus optional `theme`, `corpseAwareness`, `hostages`, `vip`, `metalDetectors`, and `requireUnarmedExtract`. It then runs `updateConcealment`. `main.js` sets `world.audio`.

`createLevelManager` owns `current` level, `world`, unlocks, and progress. `showLevel()` in `main.js` rebinds `world` after load/replay/advance.

## Frame loop

Fixed step `LOOP.step = 1/120`. Frame `dt` is clamped to `LOOP.maxFrame` (0.05). Lobby, pause, settings, portrait pause, hidden tab, and first frame zero the accumulator.

```
rAF frame
  syncRotationPause
  accumulate dt
  while accumulator >= 1/120: tick
  syncAlarmAudio
  render (unless rotation-required)
```

`tick` order in `src/main.js`:

1. Advance visual feedback. During hitstop, update camera shake and leave gameplay and queued input untouched.
2. Drain `input` actions (`reset` reloads the level and returns). If the mission has ended, skip gameplay.
3. `updatePlayer` → `updateEscort` → `updateLightSparks` → `updateBullets` → `updateKnockbacks` → `updateKoStaggers` → `updateDistractions` → `updateSecurity` → `updateGuards` → `updateVip` → `updateDoors` → `updateCheckpoint` → `updateRipples` → `updateCqcCandidate`. A takedown or bullet impact that starts hitstop ends this step before later systems run.
4. `updateCamera` (peek uses `solidObstacles`)
5. `updateTutorial` then `updateMission` then `updateConcealment`
6. On mission end: `levels.recordCompletion()`, refresh selector, `input.reset()`

Keep this order. Later systems read state written earlier in the same step (doors after guards, mission after tutorial).

## Core flows

### Boot

1. `#loading-screen` shows `assets/splash.jpeg` until the splash decodes and the 3D renderer boot settles, or 2.5s elapses
2. `createGameAudio()`, `createHud(document, { audio })`, `createInput(canvas, …)`
3. `createLevelManager(viewport)` loads progress. The lobby is shown first, with the same splash background; a new save starts Field Training, and **Load Game** lists Field Training plus every mission
4. Starting a level on a coarse pointer waits for landscape, then `showLevel(false)` assigns `world.audio` and resets input/audio
5. `hud.bind(input.enqueue, progression, input.setPeekHeld, input.setRunHeld)`
6. `requestAnimationFrame(frame)`

### Input → action

- Keyboard/mouse/touch live in `src/core/input.js`. Actions queue until `drainActions()`.
- Playfield `pointerdown` only if `event.target === canvas`.
- HUD buttons call `enqueue`. Fire/coin capture aim at trigger time.
- After mission end, only `reset`, `autoLock`, `triggerMode`, `outerRingMode`, and `suppressor` actions run.

### Detection and fail

```mermaid
flowchart TD
  see[Guard or camera sight] --> suspicion[addSuspicion / alertGuard]
  hear[emitSound in acoustics.js] --> suspicion
  suspicion --> alert[Guard ALERT]
  alert --> exposure[mission.exposure while hasAlertSight]
  exposure -->|2s continuous| compromised[phase COMPROMISED]
  training[tutorial metrics.detections] --> compromised
```

Campaign fail is 2 seconds of continuous `ALERT` + `seesPlayer` (`missionSystem.js`). Tutorial fails on any confirmed detection (`tutorialSystem.js`). A wall-panel activation or a camera reaching 100% detection starts a 30-second facility alarm (`security.alarmActive`, `security.alarmTimer`). All guards enter alert, pursue the last known position, and cones widen. A guard/camera sighting or a loud disturbance resets the timer. After 30 quiet seconds the alarm stands down and guards drop to `SUSPICIOUS` search.

The debrief attributes campaign capture to the lead that began the uninterrupted exposure; breaking contact clears that attribution. Training uses the first confirmed detection. On extraction, the breakdown is derived from the attempt's metrics independently of the saved rating.

The last-known-position ghost records the last visible pose from guard or camera sight, never a hidden or heard position. It fades when a responder starts searching that spot or the lead goes cold. Replaying a level creates a fresh `world.juice`, including a fresh casing pool.

### Mission complete

1. Available objectives complete by hold-in-ring (`INTEL`/`SABOTAGE`), player-opened `DOOR`, collected `KEYCARD`, freed `RESCUE` hostage, or killed `ELIMINATE` VIP. Extraction also waits for a freed hostage and, when required, an unarmed player.
2. `opensAfter` walls are spliced; matching doors unlock
3. All objectives done → `EXTRACT`; player inside extraction (and tutorial `extractionReady`) → `COMPLETE`
4. `recordCompletion` writes best rating only on `COMPLETE`
5. Ratings: `GHOST` (no detections/alarms/kills), `SHADOW` (kill, no detection/alarm), else `OPERATIVE`

### Campaign unlock

- New save starts from the lobby. **New Game** loads `LEVELS[0]` (`field-training`) unless Field Training is skipped
- Furthest reached level is stored in `stealth.campaignReach.v1`
- **Load Game** shows every level, including Field Training. Unlocked levels show number and title; locked levels show number and a lock
- Pause (**Esc** or the HUD pause button) offers Resume and Exit to lobby. Leaving a mission this way does not record a failure
- Index `<= 1` is always selectable (training and Mission 01)
- Later missions unlock when the previous `id` is completed, or the mission itself is completed
- Sandbox unlock is session-only and does not write progress
- `advance()` requires `phase === 'COMPLETE'` and a next level

### Lighting and bodies

1. `createLighting` copies `level.lights` / `level.lightSwitches`. Undefined `lights` leaves `world.lights` undefined.
2. `updateConcealment` marks `player.isInShadow` / `body.isInShadow` from active pools plus line of sight through `solidObstacles`.
3. Shadow scales guard cone range and suspicion. Lit players widen the cone and double suspicion; the near peripheral check uses exact line of sight and reaches farther when both actors share an active pool. Body discovery uses the unmodified player-light cone (facility alarm still applies).
4. `F`, `X`, and the touch interaction pill use the first action from `contextualActions`. `C` uses the second when present. The same query provides the HUD labels.
5. Firing, peeking, or starting a takedown drops a dragged body.

### Audio

1. First `pointerdown` / `touchstart` / `keydown` (plus `pointerup` / `touchend` fallback) unlocks `AudioContext`
2. Systems call `world.audio?.play*`
3. `main.js` `syncAlarmAudio` starts/stops the siren from facility alarm, pause, hidden tab, and mission end
4. Mute persists in `stealth.sfxMuted` and zeros `masterGain`; hearing/ripples unchanged
5. The 3D player noise ring uses the same radius as `updateFootsteps`. Guard footstep echoes are visual-only and use actual travel through the patrol/response route and the wall or closed-door seam to the player.

## External integrations

| Integration | Where | Notes |
| --- | --- | --- |
| WebGL 2 / Three.js | `#scene-3d`, `src/render/` | Pinned jsDelivr import map, direct rendering, batched walls, cached directional shadows, local additive glows. `presencePortrait.js` paints the player humanoid into the HUD badge |
| Canvas 2D | `#game`, `main.js` | Input surface, screen-space controls and fallback |
| Pointer / keyboard | `src/core/input.js` | Touch sticks; mouse aim |
| Web Audio / Howler | `src/systems/audioSystem.js` | Procedural `AudioContext` fallback; Howler plays `assets/sfx/*` when those files exist |
| `localStorage` | `levelManager.js`, `audioSystem.js` | Keys `stealth.missionProgress.v1`, `stealth.campaignReach.v1`, `stealth.sfxMuted`. Access can throw; catch and continue |
| `matchMedia` | `main.js` | reduced motion, coarse pointer, portrait |
| Static hosting | `npm run build` → `dist/` | Relative URLs; serve `index.html` for directory URLs |

The Three.js scene maps gameplay `(x, y)` onto ground `(x, 0, z)` with the same scale on both axes. It follows the existing camera lead, shake, and peek, and uses that perspective camera for ground raycasts. Both renderers use the same radial visibility path, with an additional wall-clipped lean path while peeking and a player-centered fog gradient. Entity centers use exact line of sight. GPU lighting and shadows do not determine visibility or concealment.
Append `?colliders` to show the authored collision footprints over the 3D geometry.

No application APIs, auth, or env vars.

## Failure points

- Missing HUD ID → `createHud` throws on first property access
- Renamed level `id` → saved progress ignored for that mission
- `solidObstacles` gives sight, light and bullets the door leaf's endpoint footprint. `movementObstacles` follows the animated leaf and includes objective desks. `playerMovementObstacles` ignores a closing leaf so the swing can pass through the player. A player-opened door swings away from the player's side; guards and doors authored `isOpen` keep the default hinge swing. `guardObstacles(world, guard)` plans around open leaves and desks, and through doors that guard can operate in `clearGuardDoorway`.
- `updateMission` exposure uses `world.walls` only when splicing `opensAfter`; door unlocks use `world.doors`
- Audio stays silent until a user gesture; tests must not require a real `AudioContext`
- Vitest is `node`: DOM tests mock elements (`src/ui/hud.test.js`)
