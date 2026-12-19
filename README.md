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
| Move | WASD walks silently; hold Shift to run | Drag on the left to walk silently; push past the dashed ring to run |
| Aim and shoot | Hold left-click or Space to steady, point to aim, then release to shoot. With the pointer idle, aim follows your facing. | Drag on the right half to aim and steady. Tap **FIRE** at the lower left to shoot; lifting the aim thumb cancels. |
| Peek around a corner | Hold E when a corner is in reach | Hold **PEEK** at the lower left when it lights up |
| Takedown | X when the prompt appears | Tap **TAKEDOWN** at the lower right when it appears |
| Sabotage an alarm panel | Press F within 44px and stay in reach for 1.2 seconds | Tap **SABOTAGE** at the lower right and stay in reach |
| Work on an objective | Stop in the ring, or press C as you release movement to settle faster | Stop in the ring, or tap **HACK** or **OPEN** as you release the move stick |
| Reload | R | Tap **RLD** |
| Distraction | G or right-click throws toward the pointer; G with an idle pointer throws straight ahead | Tap **COIN** to throw along the right stick or, if idle, straight ahead |
| Settings | Open **☰** for Auto-Lock. Q toggles the suppressor, M toggles Quick-Tap, and T resets the scenario. | Open **☰** for the suppressor and aim settings |

On a phone, rotate to landscape to play. The game pauses in portrait, and compact viewports zoom out to show more of the map. Enable **Outer-Ring Fire** in **☰ Controls** to shoot by crossing the dashed stick ring, or **Quick-Tap** to shoot on a short tap. Both start off.

Auto-Lock starts off. If enabled, it assists only while holding aim; walking and running still face the direction of travel. **LOCKED** means you have enough shot focus for a lethal hit in either mode. A rushed hit briefly stuns and alerts the guard. For a takedown, approach a patrolling guard's blue rear arc.

Hold still in each active objective ring (blue for intel, gold for sabotage), then reach the green extraction zone. The edge arrow points toward the nearest active objective when it is off-screen. If spotted, break line of sight before two seconds of continuous exposure compromises the mission.

The full-screen debrief compares your time with par and shows your rating, takedowns, and shots fired. GHOST means no detections, facility alarms, or kills. SHADOW means a kill without a detection or facility alarm. OPERATIVE means you were detected or the facility alarm sounded. CQC takedowns are nonlethal.

Successful extraction unlocks the next mission and saves your best rating in this browser. Use **Mission Select** in the debrief or **☰** menu to return to an unlocked mission. **Sandbox Unlock All** makes every mission selectable for the current page session without marking any as completed.

Guards follow waypoint loops and pause at corners. Noise, visible bodies, and glimpses of the player build suspicion. A yellow **?** means the guard is investigating; a red **!** means pursuit. Guards scan all the way around when they reach a clue or your last known position. Suspicious and alerted guards can spot you from any direction within 55 px unless a wall blocks them. Newly alerted guards shout, drawing allies within 220 px. Coins bounce off walls and clink on landing; starting supplies are set per mission.

Walls block sight of guards, cameras, and other entities. Hold E or **PEEK** near a corner to shift the view around it without moving your character. The floor plan remains dimly visible, while unobstructed space begins fading after 260 px and falls into deep shadow at 520 px.

Blue security cones show where cameras are looking. Cameras pause at each end of a sweep. A camera that gets a clear view for long enough dispatches nearby guards. Any shot that hits a camera disables it, but the glass draws guards to investigate. An alerted guard may sprint to a nearby wall panel. Stun or eliminate the guard before the red activation ring fills, or sabotage the panel. A facility alarm dispatches all guards and widens their vision cones.

## Code map

- `src/main.js` runs the fixed-step simulation and renders the world and touch sticks.
- `src/config.js` holds gameplay defaults. `src/entities/level.js` creates fresh runtime state from level data.
- `src/entities/levels/` contains the mission data and campaign order. `src/systems/levelManager.js` handles loading, unlocking, and persistence.
- `src/core/` handles input, camera, and collision geometry.
- `src/systems/` handles movement, focus, takedowns, ballistics, guard AI, sound, security, visibility, and mission progression.
- `src/ui/hud.js` connects game state and actions to the HUD and mission debrief.

## Add a mission

Copy a level object in `src/entities/levels/` and add it to the ordered `LEVELS` array in `index.js`. Keep `id` stable: saved progress is keyed by it. Define the playable `bounds`, perimeter and interior `walls`, spawn, supplies, guards and their waypoint loops, cameras, panels, objectives, and extraction.

- Angles are in radians; time and waypoint waits are in seconds. Authored waypoint waits are added to the 2.5-second corner pause, capped at 3.5 seconds. Optional camera `sweepSpeed` is in radians per second; starting `phase` runs from `0` to `1`. A panel's `wallSide` is the direction its accessible face points (`north`, `east`, `south`, or `west`).
- Objectives without `requires` can be completed in any order. To sequence an objective, list its prerequisite objective IDs in `requires`. A wall with `opensAfter` set to an objective ID is removed when that objective is completed and restored on replay.
