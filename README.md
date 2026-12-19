# Stealth Shooter

A top-down Canvas stealth game written in plain JavaScript. The game runs directly in the browser with native ES modules; Vite is optional.

## Run locally

From this directory, start a static server:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [http://localhost:8000/](http://localhost:8000/) for the game or [http://localhost:8000/demo/](http://localhost:8000/demo/) for the prototype. For Vite live reload and tests, use Node.js 22.12 or newer (or 20.19+ on the 20.x line):

```sh
npm ci
npm run dev
```

Open [http://localhost:5173/](http://localhost:5173/) for the game or [http://localhost:5173/demo/](http://localhost:5173/demo/) for the prototype. If Vite picks another port, use the URL it prints.

## Play on a phone over Wi-Fi

Put your phone and Mac on the same Wi-Fi network, then start Vite with:

```sh
npm run dev -- --host
```

Open the **Network** URL Vite prints in your phone's browser, and add `/demo/` for the prototype. If it doesn't connect, check that the Mac firewall allows incoming connections for Node.js and that devices on the Wi-Fi network can reach one another.

## Tests

Collision and ballistics regressions use [Vitest](https://vitest.dev/):

```sh
npm test
```

For watch mode while editing tests:

```sh
npm run test:watch
```

## Build and preview

```sh
npm run build
npm run preview
```

Open [http://localhost:4173/](http://localhost:4173/) or [http://localhost:4173/demo/](http://localhost:4173/demo/) to check the build locally. For deployment, publish the contents of `dist/` to a static host that serves `index.html` for directory URLs. The build uses relative asset URLs, so it can also be hosted under a subpath.

## Play

| Action | Desktop | Touch |
| --- | --- | --- |
| Move | WASD; hold Shift to walk silently | Drag on the left half; use a small tilt to stay silent |
| Aim and shoot | Hold left-click or Space to steady, point to aim, then release to shoot. With the pointer idle, aim follows your facing. | Drag on the right half to aim. Hold short of the dashed red ring to steady; push across it to shoot. Lift inside the ring to cancel. |
| Takedown | E, or F when no alarm panel is in reach | Tap **TAKEDOWN** when it appears |
| Sabotage an alarm panel | Press F within 44px and stay in reach for 1.2 seconds | Tap **SABOTAGE** and stay in reach |
| Reload | R | Tap **RLD** |
| Distraction | G or right-click throws toward the pointer; G with an idle pointer throws straight ahead | Tap **COIN** to throw along the right stick or, if idle, straight ahead |
| Settings | Open **☰ Controls** for Auto-Lock. Q toggles the suppressor, M toggles Quick-Tap, and T resets the scenario. | Open **☰ Controls** |

Auto-Lock starts off. If enabled, it assists only while holding aim; walking and running still face the direction of travel. **LOCKED** means you have enough shot focus for a lethal hit in either mode. A rushed hit briefly stuns the guard, who then shouts. For a takedown, approach an unalerted guard's blue rear arc. In **Quick-Tap** mode a short tap on the right fires, while dragging aims without firing; tap **FIRE** with another finger to shoot while holding aim.

Hold still in each active objective ring (blue for intel, gold for sabotage), then reach the green extraction zone. The edge arrow points toward the nearest active objective when it is off-screen. If spotted, break line of sight before two seconds of continuous exposure compromises the mission.

The debrief compares your time with par and shows shots fired, completed CQC takedowns, and facility alarm activations. GHOST means no detections, facility alarms, or kills. SHADOW means a kill without a detection or facility alarm. OPERATIVE means you were detected or the facility alarm sounded. CQC takedowns are nonlethal.

Successful extraction unlocks the next mission and saves your best rating in this browser. Use **☰ Controls → Mission Select** to return to an unlocked mission. **Sandbox Unlock All** makes every mission selectable for the current page session without marking any as completed.

Guards follow waypoint loops and pause at corners. Noise, visible bodies, and glimpses of the player build suspicion. A yellow **?** means the guard is investigating; a red **!** means pursuit. Break line of sight to leave a guard searching your last known position. Coins bounce off walls and clink on landing; starting supplies are set per mission.

Walls block sight of guards, cameras, and other entities. The floor plan remains dimly visible, while unobstructed space begins fading after 260 px and falls into deep shadow at 440 px.

Blue security cones show where cameras are looking. Cameras pause at each end of a sweep. A camera that gets a clear view for long enough dispatches nearby guards. Any shot that hits a camera disables it, but the glass draws guards to investigate. An alerted guard may sprint to a nearby wall panel. Stun or eliminate the guard before the red activation ring fills, or sabotage the panel. **ALARM ACTIVE** means all guards have been dispatched and their vision cones are wider.

## Code map

- `src/main.js` runs the fixed-step simulation and renders the world and touch sticks.
- `src/config.js` holds gameplay defaults. `src/entities/level.js` creates fresh runtime state from level data.
- `src/entities/levels/` contains the mission data and campaign order. `src/systems/levelManager.js` handles loading, unlocking, and persistence.
- `src/core/` handles input, camera, and collision geometry.
- `src/systems/` handles movement, focus, takedowns, ballistics, guard AI, sound, security, visibility, and mission progression.
- `src/ui/hud.js` connects game state and actions to the HUD and mission debrief.

## Add a mission

Copy a level object in `src/entities/levels/` and add it to the ordered `LEVELS` array in `index.js`. Keep `id` stable: saved progress is keyed by it. Define the playable `bounds`, perimeter and interior `walls`, spawn, supplies, guards and their waypoint loops, cameras, panels, objectives, and extraction.

- Angles are in radians; time and waypoint waits are in seconds. Patrol waypoint waits include a 1-second corner bonus. Optional camera `sweepSpeed` is in radians per second; starting `phase` runs from `0` to `1`. A panel's `wallSide` is the direction its accessible face points (`north`, `east`, `south`, or `west`).
- Objectives without `requires` can be completed in any order. To sequence an objective, list its prerequisite objective IDs in `requires`. A wall with `opensAfter` set to an objective ID is removed when that objective is completed and restored on replay.
