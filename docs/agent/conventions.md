# Conventions

Plain ES modules, no TypeScript, no linter config. Match nearby files.

## Naming and files

- Modules: `camelCase.js` (`playerSystem.js`, `levelManager.js`)
- Tests: colocated `*.test.js` next to the module, plus `src/core/*.test.js` and `src/ui/hud.test.js`
- Level files: `tutorial.js`, `level1.js` … `level10.js`; default-export one object
- Constants: exported `SCREAMING` groups in `src/config.js` (`GUARD`, `DOOR`, `SOUND`)
- Runtime state: mutable objects (`world`, `player`, `guard`)
- Guard states: `'PATROL' | 'SUSPICIOUS' | 'ALERT'`
- Mission phases: `'OBJECTIVES' | 'EXTRACT' | 'COMPLETE' | 'COMPROMISED'`
- Key colors: `'YELLOW' | 'RED' | 'CYAN'`
- Angles in radians; times and waypoint waits in seconds

## Imports

Always relative, always include `.js`:

```js
import { LOOP } from './config.js';
import { createScenario } from '../entities/level.js';
```

`src/entities/levels/index.js` is an explicit manifest. Do not glob level files.

## Style

- Prefer small exported functions over classes (`createInput`, `createHud`, `createLevelManager`, `createGameAudio`)
- Optional chaining for audio and missing collections: `world.audio?.playReload()`, `world.doors ?? []`
- Storage and `AudioContext` construction: try/catch, then continue
- No `console.*` in `src/`
- Comments explain non-obvious constraints, not syntax

Example from `levelManager.js`:

```js
try {
  storage ??= globalThis.localStorage;
  const saved = JSON.parse(storage?.getItem(PROGRESS_KEY) ?? 'null');
} catch {
  // Missing, malformed, or inaccessible storage must not block play.
}
```

## Simulation patterns

Systems take `(world, dt)` or `(world, …)` and mutate `world`. Draw helpers take `ctx` and do not advance time.

Hearing vs SFX:

```js
emitSound(world, player.x, player.y, SOUND.reload, 'reload');
world.audio?.playReload();
```

Obstacles:

```js
export const solidObstacles = ({ walls, doors }) => {
  const closed = (doors ?? []).filter(door => door.isOpen === false);
  return closed.length ? [...walls, ...closed] : walls;
};
```

Use `solidObstacles` for player movement, sight, bullets, and peek. Use `guardObstacles` for guard pathing.

Inject randomness in tests: `fireShot(world, angle, random = Math.random)`.

## Level authoring

- Keep `id` stable
- Add the object to `LEVELS` in campaign order
- Author `doors` as opening-sized rects with `id` and `hinge: 'left' | 'top'`. The physical leaf uses `DOOR.thickness` and is centered in that opening. Player opens swing away from the player; guards keep the default hinge direction
- `layout.js`: `perimeter`, `verticalWall`, `verticalDoor`, `horizontalWall`, `horizontalDoor`, `crate`, `waypoint`, `patrol`; wall thickness 24
- Guard optional fields used in data: `visionRange`, `visionHalfAngle`, `carriesKey`, `takedownAllowed`
- Author `lights` and `lightSwitches` on every current campaign map. See `README.md` “Add a mission”.
- See `README.md` “Add a mission” for objective/`opensAfter` rules

## HUD and HTML

`createHud` resolves IDs once via `byId`. Action buttons follow `btn-${name}` and `key-${name}` for `fire`, `peek`, `coin`, `reload`, and `interact`. The latter also has a `key-interact-secondary` keyboard-only hint.

Touch buttons:

- `bindTap` for fire/coin/reload (secondary finger may not generate click)
- `bindInteract` activates the primary contextual action on touch press (pointerdown + touchstart debounce)
- `bindHold` for peek and RUN; RUN is held to sprint because the move stick never sprints
- Action `pointerdown`/`touchstart` must `stopPropagation` so the canvas does not start a stick

FIRE stays enabled at 0 ammo until cooldown so dry-fire can play. LOCKED is a contextual fallback so the buzz can play without hiding a usable action.

## Testing

- Runner: `npm test` (`vitest run`), environment `node`
- Use `makeWorld` / `makePlayer` / `makeGuard` from `src/test/fixtures.js`
- Step with `STEP` (`LOOP.step`)
- Campaign geometry: `createScenario(viewport, { level })` and `LEVELS`
- Progress/audio tests inject `{ storage }`
- HUD tests mock `querySelector` and dispatch events; they do not use jsdom
- Audio hook tests stub `world.audio` with `vi.fn()` (`audioEvents.test.js`)
- `fireShot` tests pass a deterministic `random`

When changing unlock rules, door reach, tutorial gates, or HUD IDs, update the matching test file in the same change.

## Anti-patterns

- Do not omit `.js` on local imports. Do include the extension.
- Do not rename a level `id` to tidy a slug. Add a new level or migrate `stealth.missionProgress.v1`.
- Do not play SFX from `acoustics.js` hearing logic except the existing running-footstep cue after `emitSound`.
- Do not let mute, missing audio, or blocked storage change detection, unlocks, or mission outcome.
- Do not handle playfield pointers on HUD nodes. Keep `event.target === canvas`.
- Do not import `hud.js` from systems.
- Do not add a bundler-only API that breaks `python3 -m http.server` unless the static path is updated too.
- Do not treat `demo/index.html` as the game. Gameplay lives under `src/`.
- Do not add TypeScript, a framework, or a global store without an ADR in `docs/agent/decisions.md`.
