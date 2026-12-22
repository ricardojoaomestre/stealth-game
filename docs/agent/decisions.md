# Decisions

Compact ADRs grounded in the current tree and git history. Add a new record when changing one of these constraints.

## ADR-001: Plain JS + native ES modules

- **Context:** First commits ship a Canvas game with no app framework. `index.html` loads `src/main.js` as `type="module"`.
- **Decision:** Keep gameplay in browser-native modules. Vite is optional tooling for reload, test, and build.
- **Consequences:** The game runs from a static server. Every local import must include `.js`. No compile step for types.
- **Trade-offs:** No typechecker. Agents must follow runtime contracts and tests.

## ADR-002: Mutable world object

- **Context:** `createScenario` returns one `world` that systems update in place each tick.
- **Decision:** Share and mutate `world`. Do not introduce Redux-style stores or immutable snapshots per frame.
- **Consequences:** Tick order in `main.js` is part of the contract. Tests build worlds with `makeWorld` or `createScenario`.
- **Trade-offs:** Easy to create hidden coupling; new fields must be initialized in `createScenario` or the system that owns them.

## ADR-003: Fixed 120 Hz simulation

- **Context:** `LOOP.step = 1/120`, `LOOP.maxFrame = 0.05`.
- **Decision:** Advance gameplay only in fixed steps. Render once per animation frame.
- **Consequences:** Tests advance with `STEP`. Input actions queue until the next tick. Fire aim is captured at enqueue time.
- **Trade-offs:** Variable display rates do not change sim speed; long frames drop time above `maxFrame`.

## ADR-004: Explicit campaign manifest

- **Context:** `src/entities/levels/index.js` comments that native modules need an explicit list. `LEVELS` order is campaign order.
- **Decision:** Register every mission in `LEVELS`. Persist progress by level `id`.
- **Consequences:** Inserting a mission changes unlock order. Renaming `id` orphans saves.
- **Trade-offs:** Manual registration; no filesystem discovery.

## ADR-005: Hearing separate from SFX

- **Context:** Guards react to `emitSound` radii and ripples. Commit `fba4e42` added procedural Web Audio for the player.
- **Decision:** `acoustics.js` owns hearing. `audioSystem.js` owns speakers. Mute only affects SFX.
- **Consequences:** Systems call both when a loud event should be heard and heard-about. Tests can omit `world.audio`.
- **Trade-offs:** Two audio concepts; easy to wire one and forget the other.

## ADR-006: Optional audio on world

- **Context:** Vitest runs in Node without Web Audio. Gameplay tests construct worlds without an audio engine.
- **Decision:** `world.audio?.play*` everywhere. `main.js` assigns the real engine after `createScenario`.
- **Consequences:** Missing audio is a valid runtime state, not an error.
- **Trade-offs:** Silent failures if `showLevel` forgets to assign `world.audio`.

## ADR-007: Browser storage, fail open

- **Context:** Progress and mute use `localStorage`. Access can throw when storage is disabled.
- **Decision:** try/catch around get/set. Play continues with in-memory state. Sandbox unlock is not persisted.
- **Consequences:** Keys `stealth.missionProgress.v1`, `stealth.campaignReach.v1`, and `stealth.sfxMuted` are public contracts with existing players.
- **Trade-offs:** No cloud save; schema changes need a new key or a tolerant reader.

## ADR-008: HUD IDs as the UI API

- **Context:** `hud.js` looks up a fixed set of IDs from `index.html`. Vitest has no DOM, so HUD tests mock those nodes.
- **Decision:** Keep markup IDs stable. Drive HUD from `hud.update(world, inputFlags, levels)`.
- **Consequences:** HTML and `hud.js` change together. Touch reliability depends on button event helpers in `hud.js`.
- **Trade-offs:** Markup is part of the module boundary.

## ADR-009: Touch landscape lock

- **Context:** Coarse-pointer portrait sets `rotation-required`, pauses the sim, and inert-s the canvas/HUD.
- **Decision:** Phone play is landscape-only. The lobby may be portrait. Starting a level waits for landscape. Compact viewports zoom out (`CAMERA.compactWidth` / `compactZoom`).
- **Consequences:** Portrait is a pause state during a mission, not a second layout for gameplay.
- **Trade-offs:** Portrait phones cannot play a level until rotated.

## ADR-010: Doors as dynamic solids

- **Context:** Closed doors block player movement, sight, and bullets. Guards path with `guardObstacles` and open unlocked doors.
- **Decision:** Author doors separately from walls. `solidObstacles` includes closed doors; `guardObstacles` includes only locked or `manualOnly` closed doors.
- **Consequences:** Navigation tests must pass the correct obstacle list. Loud door use emits `DOOR.noiseRadius`.
- **Trade-offs:** Two obstacle views; using the wrong one desyncs AI and collision.

## ADR-011: Zero production dependencies

- **Context:** `package.json` lists only Vite and Vitest as devDependencies. SFX is procedural, no audio files.
- **Decision:** Do not add npm runtime packages for rendering, state, or sound. Three.js and Howler load from the pinned jsDelivr import map; Howler falls back to the procedural Web Audio engine when a sample file is missing.
- **Consequences:** `npm ci` is enough for tooling. Static hosting needs no Node at runtime.
- **Trade-offs:** More hand-written engine code.

## ADR-012: Optional environmental lighting

- **Context:** `createLighting` preserves `lights: undefined` for maps that omit the field. Current campaign files all author `lights` and `lightSwitches`. Concealment uses pool radius plus line of sight.
- **Decision:** Missing `lights` keeps legacy fully lit detection. Present lights drive `isInShadow` and scaled guard sight. Switches are silent; broken bulbs stay broken for the attempt.
- **Consequences:** Tests that omit `lights` still see old ranges. Campaign tests require lights and switches on every `LEVELS` entry. Replay rebuilds lighting from authored data.
- **Trade-offs:** Two lighting modes; agents must not treat `world.lights` as always present in fixtures.

## ADR-013: Hitstop pauses the sim, not the frame

- **Context:** `juiceSystem.js` sets `world.juice.hitstopTimer` on takedowns and solid impacts. `main.js` consumes it at the start of `tick` and after player/bullet updates.
- **Decision:** During hitstop, skip gameplay and leave queued input untouched. Camera shake may still update.
- **Consequences:** Tests that step through a hit must account for frozen sim frames. Juice state is recreated with each `createScenario`.
- **Trade-offs:** Input can queue across the freeze; the next live tick drains it.

## Template

```md
## ADR-NNN: Title

- **Context:** What in the repo forced the choice.
- **Decision:** The rule to follow.
- **Consequences:** What agents must preserve.
- **Trade-offs:** What this makes harder.
```
