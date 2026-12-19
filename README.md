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

Gameplay, campaign, and control regressions use [Vitest](https://vitest.dev/):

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
| Takedown | F or X when the prompt appears | Tap **TAKEDOWN** at the lower right when it appears |
| Open, unlock, or close a door | F near the doorway | Tap **OPEN**, **UNLOCK**, or **CLOSE** at the lower right |
| Sabotage an alarm panel | Press F within 44px and stay in reach for 1.2 seconds | Tap **SABOTAGE** at the lower right and stay in reach |
| Power down a linked camera | Press F within 44px of its control panel | Tap **DISABLE CAM** at the lower right |
| Work on an objective | Stop in the ring, or press C as you release movement to settle faster | Stop in the ring, or tap **HACK** or **OPEN** as you release the move stick |
| Reload | R | Tap **RLD** |
| Distraction | G or right-click throws toward the pointer; G with an idle pointer throws straight ahead | Tap **COIN** to throw along the right stick or, if idle, straight ahead |
| Settings | Open **☰** for Auto-Lock. Q toggles the suppressor, M toggles Quick-Tap, and T resets the scenario. | Open **☰** for the suppressor and aim settings |

On a phone, rotate to landscape to play. The game pauses in portrait, and compact viewports zoom out to show more of the map. Enable **Outer-Ring Fire** in **☰ Controls** to shoot by crossing the dashed stick ring, or **Quick-Tap** to shoot on a short tap. Both start off.

Sound effects start after your first interaction. Toggle **SFX** in **☰ Controls** to mute them; the setting is saved in this browser. Muting does not change what guards can hear.

Auto-Lock starts off. If enabled, it assists only while holding aim; walking and running still face the direction of travel. **LOCKED** means you have enough focus for a lethal hit at effective range. Shots start to spread past 320 px and only graze guards beyond 340 px. A graze briefly stuns and alerts the guard. For a takedown, approach a patrolling or coin-distracted guard's blue rear arc.

Hold still in each active objective ring (blue for intel, gold for sabotage), then reach the green extraction zone. The edge arrow points toward the nearest active objective when it is off-screen. If spotted, break line of sight before two seconds of continuous exposure compromises the mission.

The full-screen debrief compares your time with par and shows your rating, takedowns, and shots fired. GHOST means no detections, facility alarms, or kills. SHADOW means a kill without a detection or facility alarm. OPERATIVE means you were detected or the facility alarm sounded. CQC takedowns are nonlethal.

Field Training starts on your first visit. Its six rooms teach movement, quiet door use, peeking and camera shutdown, suppressed shooting and reloading, takedowns and keycards, and coin distractions before extraction. Confirmed detection ends training; **Retry Mission** restarts at Room 1. You can skip to Mission 01 from **Mission Select**.

Successful extraction unlocks the next numbered mission and saves your best rating in this browser. The campaign runs through Mission 06, Black Site Reactor. **Sandbox Unlock All** makes every mission selectable for the current page session without marking any as completed.

Guards follow waypoint loops and pause at corners. Noise, visible bodies, and glimpses of the player build suspicion. A yellow **?** means the guard is investigating; a red **!** means pursuit. Guards scan all the way around when they reach a clue or your last known position. Suspicious and alerted guards can spot you within 55 px unless cover blocks them; approaching a coin-distracted guard from behind is the exception. Newly alerted guards shout, drawing allies within 220 px. Coins bounce off walls and closed doors and clink on landing.

Walls and closed doors block sight, movement, and bullets. Your 135° forward view reaches 440 px, with 110 px of close awareness around you. The floor plan remains dimly visible outside your sight. Hold E or **PEEK** near a corner to shift the view without moving your character.

Walk over Yellow, Red, and Cyan keycards to collect them. Guards carrying a card drop it when taken down or eliminated. A card unlocks matching doors permanently for the current run. Operate doors at walking speed or slower to stay quiet; at running speed the sound carries 140 px. Guards can open unlocked doors and close them behind themselves when back on patrol.

Campaign guards scan out to 340–390 px and cameras to 380 px. Cameras pause at each end of a sweep and dispatch nearby guards if they see you long enough. A shot within effective range disables a campaign camera, but the glass draws guards to investigate. Alerted guards may sprint to a nearby wall panel. Stop the guard before the red activation ring fills, or sabotage the panel. A facility alarm dispatches all guards and widens their vision cones.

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
- Author `doors` as opening-sized rectangles with `hinge: 'left'` or `'top'`, an `id`, and optional `locked`, `isOpen`, and `keyColor`. Use `keycards` for desk pickups (`x`, `y`, `color`) or `carriesKey` on a guard.
- Objectives without `requires` can be completed in any order. `DOOR` objectives watch for a player opening `doorId`; `KEYCARD` objectives wait for the specified `keyColor`. A wall with `opensAfter` set to an objective ID is removed on completion; a door with `opensAfter` is unlocked and can then be opened normally.
