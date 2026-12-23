# Stealth Shooter

A top-down stealth game with 2D gameplay and a procedural Three.js view. The game runs directly in the browser with native ES modules; Vite is optional. The 3D view loads Three.js from jsDelivr and renders directly with WebGL 2. If the CDN or WebGL 2 is unavailable, the original Canvas 2D view remains playable.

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
| Move | Hold WASD to walk silently; hold Shift with WASD to run | Drag on the left to walk silently; hold **RUN** on the right to sprint |
| Aim and shoot | Hold left-click or Space to steady, point to aim, then release to shoot. With the pointer idle, aim follows your facing. | Drag on the right half to aim and steady. Tap **FIRE** on the left to shoot; lifting the aim thumb cancels. |
| Peek around a corner | Hold E when a corner is in reach | Hold **PEEK** on the left when it lights up |
| Interact | F or X uses the displayed action; C uses the secondary action when one is shown | Tap the active pill above **RLD**; it shows **ACT** while idle |
| Work on an objective | Stop within reach, or use **HACK** or **COLLECT** to settle faster | Stop within reach, or tap **HACK** or **COLLECT** as you release the move stick |
| Reload | R | Tap **RLD** |
| Distraction | G or right-click throws toward the pointer; G with an idle pointer throws straight ahead | Tap **COIN** to throw along the right stick or, if idle, straight ahead |
| Settings | Open **⚙ Settings**. Q toggles the suppressor, M toggles Quick-Tap, and T resets the scenario. | Open **⚙ Settings** for the suppressor and aim settings |

The lobby works in portrait or landscape. Starting a level on a phone waits until the device is in landscape; the mission then pauses if you rotate back to portrait. Compact viewports zoom out to show more of the map. Touch action buttons sit above the midpoint, leaving the lower half clear for both sticks. **Quick-Tap** starts on, so a short aim-stick tap fires. **Outer-Ring Fire** starts off; enable it in Settings to shoot by crossing the dashed stick ring.

Sound effects start after your first interaction. Toggle **SFX** in Settings to mute them; the setting is saved in this browser. Muting does not change what guards can hear. Append `?debug=true` to show the FPS counter and the debug mission picker.

The interaction pill prioritizes takedowns, security panels and hacks, usable doors, intel, lights, then bodies. Stay in reach for 1.2 seconds after starting an alarm-panel sabotage. In 3D, the amber ring shows the current reach of your footsteps. Pale blue arcs at a wall or door mark nearby guard footsteps you can't see.

Auto-Lock starts on and assists only while holding aim; walking and running still face the direction of travel. **LOCKED** means you have enough focus for a lethal hit at effective range. Shots start to spread past 320 px and only graze guards beyond 340 px. A graze briefly stuns and alerts the guard. For a takedown, approach a patrolling or coin-distracted guard's blue rear arc.

Hold still near the blue intel case or inside the gold sabotage ring, then reach the green extraction zone. The edge arrow points toward the nearest active objective when it is off-screen, or when the intel case is out of sight. If spotted, break line of sight before two seconds of continuous exposure compromises the mission.

The full-screen debrief explains what led to capture or highlights how cleanly you extracted. It also compares your time with par and shows your rating, takedowns, and shots fired. GHOST means no detections, facility alarms, or kills. SHADOW means a kill without a detection or facility alarm. OPERATIVE means you were detected or the facility alarm sounded. CQC takedowns are nonlethal.

The lobby offers **New Game**, **Load Game**, and **Settings**. New Game can skip Field Training, and Field Training also shows **Skip Training** after it loads. Load Game resumes the furthest level you have reached. Field Training's six rooms teach movement, quiet door use, peeking and camera shutdown, suppressed shooting and reloading, takedowns and keycards, and coin distractions before extraction. Confirmed detection ends training; **Retry Mission** restarts at Room 1.

Successful extraction unlocks the next numbered mission and saves your best rating in this browser. The campaign runs through Mission 06, Black Site Reactor. With `?debug=true`, **Sandbox Unlock All** makes every mission selectable for the current page session without marking any as completed.

Guards follow waypoint loops and pause at corners. Noise, visible bodies, and glimpses of the player build suspicion. A yellow **?** means the guard is investigating; a red **!** means pursuit. Guards scan all the way around when they reach a clue or your last known position. Front and side flanks are noticed within 95 px, or 125 px under a shared light. Silent approaches stay hidden in the 52 px rear takedown wedge. Newly alerted guards shout, drawing allies within 220 px. Coins bounce off walls and closed doors and clink on landing.

When a suspicious or alerted guard or a tracking camera loses sight of you, the wireframe chevron marks the last spot it saw. It fades as the search begins or the lead goes cold. Gunfire leaves brass on the floor, and running leaves brief dust puffs. If you're compromised, **Retry Mission** starts the entire level again.

You can see in all directions, with a clear 290 px radius fading into fog at 430 px. Walls and door panels block sight; peeking lets you see around a corner without extending that range.

The bright rim means you're **LIT**: guard cones widen and suspicion builds twice as fast. The dim slate-blue rim means you're **HIDDEN**: a standard guard's cone range drops from 360 to 125 px and visual suspicion builds at 40% of the base rate. Guards still notice nearby front and side flanks within 95 px, or 125 px if you're both under the same active light. For takedowns, walk silently into the tight rear wedge (110° wide, 52 px deep).

Switches are silent, but a patrol left in darkness may walk over and turn the lights back on. Shooting a bulb breaks it for the rest of the attempt and draws guards within 150 px of the glass. Drag bodies at a silent 68 px/s and drop them behind a closed door or in shadow, where body discovery drops from 240 to 75 px. Firing or peeking also drops the body.

Walls and door panels block sight, light, movement, and bullets. An open door clears the threshold, but its swung panel remains solid. The floor plan remains dimly visible outside your sight, but light pools appear only within it. Hold E or **PEEK** near a corner to shift the view without moving your character.

Walk over Yellow, Red, and Cyan keycards to collect them. Guards carrying a card drop it when taken down or eliminated. A card unlocks matching doors permanently for the current run. Operate doors at walking speed or slower to stay quiet; at running speed the sound carries 140 px. Pursuing guards, or any guard during a facility alarm, can bypass keycard locks. The door re-locks 2.2 seconds after the guard clears it, once nothing blocks the swing. Follow close behind to slip through.

Campaign guards scan out to 340–390 px and cameras to 380 px. Cameras pause at each end of a sweep. If a camera holds you long enough to fill its meter, or a guard finishes activating a wall alarm panel, the facility alarm starts a 30-second lockdown: every guard goes to high alert, sprints toward your last known position, and vision cones widen. A new sighting or loud noise resets that timer. Hide for the full 30 seconds and the alarm stands down into a suspicious search. The screen-edge glow follows the same threat: amber when a guard is suspicious, orange-red during pursuit, and a pulsing crimson vignette with a countdown badge while the alarm is live. A shot within effective range disables a campaign camera, but the glass draws guards to investigate. Stop a guard before the red activation ring fills, or sabotage the panel.

## Code map

- `src/main.js` runs the fixed-step simulation and draws the screen-space controls.
- `src/render/` draws the procedural Three.js scene and its tactical markers from the existing 2D world. The same perspective camera projects markers and raycasts pointer aim onto the playfield.
- `src/config.js` holds gameplay defaults. `src/entities/level.js` creates fresh runtime state from level data.
- `src/entities/levels/` contains the mission data and campaign order. `src/systems/levelManager.js` handles loading, unlocking, and persistence.
- `src/core/` handles input, camera, and collision geometry.
- `src/systems/` handles movement, focus, takedowns, ballistics, guard AI, sound, security, visibility, and mission progression.
- `src/ui/hud.js` connects game state and actions to the HUD and mission debrief.

## Add a mission

Copy a level object in `src/entities/levels/` and add it to the ordered `LEVELS` array in `index.js`. Keep `id` stable: saved progress is keyed by it. Define the playable `bounds`, perimeter and interior `walls`, spawn, supplies, guards and their waypoint loops, cameras, panels, objectives, and extraction.

- Angles are in radians; time and waypoint waits are in seconds. Authored waypoint waits are added to the 2.5-second corner pause, capped at 3.5 seconds. Optional camera `sweepSpeed` is in radians per second; starting `phase` runs from `0` to `1`. A panel's `wallSide` is the direction its accessible face points (`north`, `east`, `south`, or `west`).
- Author `doors` as opening-sized rectangles with `hinge: 'left'` or `'top'`, an `id`, and optional `locked`, `isOpen`, and `keyColor`. The leaf is thinner than the wall and centered in that opening; when open it swaps length and leaf thickness at the hinge side. A player-opened door swings away from the player's side of the doorway. Guards and doors authored `isOpen` keep the default hinge swing. Keep both swing sides clear of nearby patrol waypoints. Use `keycards` for pickups (`x`, `y`, `color`) or `carriesKey` on a guard.
- Place `lights` (`id`, `x`, `y`, `radius`, `isOn`, `shootable`, `switchId`) on open floor and leave gaps between their pools for shadow routes. Put `lightSwitches` (`id`, `x`, `y`, `targetLightIds`) just off the accessible face of a wall. Walls and door panels clip the pools.
- Objectives without `requires` can be completed in any order. `DOOR` objectives watch for a player opening `doorId`; `KEYCARD` objectives wait for the specified `keyColor`. A wall with `opensAfter` set to an objective ID is removed on completion; a door with `opensAfter` is unlocked and can then be opened normally.
- `SABOTAGE`/`HACK` and `INTEL` objectives have a solid 32×20 px desk centered on their position and a walkable 44 px interaction radius around it.
