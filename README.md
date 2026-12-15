# Stealth Shooter

A top-down Canvas stealth game written in plain JavaScript. Vite serves and builds the game at `/` and the original standalone prototype at `/demo/`.

## Run locally

Use Node.js 22.12 or newer (Node.js 20.19+ on the 20.x line also works). From this directory:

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
| Aim and shoot | Point to aim. Hold left-click or Space to steady, then release to shoot. An idle pointer lets the closest visible guard take priority. | Drag on the right half to aim. Hold short of the dashed red ring to steady; push across it to shoot. Lift inside the ring to cancel. |
| Takedown | F or E | Tap **TAKEDOWN** when it appears |
| Reload | R | Tap **RLD** |
| Distraction | G or right-click throws toward the pointer; G with an idle pointer throws straight ahead | Tap **COIN** to throw along the right stick or, if idle, straight ahead |
| Settings | Q toggles the suppressor, M toggles Quick-Tap, T resets the scenario | Open **☰ Controls** |

Wait for **LOCKED** before shooting for a clean elimination. A rushed hit briefly stuns the guard, who then shouts. For a takedown, approach an unalerted guard's blue rear arc. In **Quick-Tap** mode a short tap on the right fires, while dragging aims without firing; tap **FIRE** with another finger to shoot while holding aim.

You get three coins each scenario. Coins bounce off walls and clink on landing. A nearby unalerted guard will walk over and look around for three seconds before returning to their post.

## Code map

- `src/main.js` runs the fixed-step simulation and renders the world and touch sticks.
- `src/config.js` holds gameplay tuning, and `src/entities/level.js` defines the scenario.
- `src/core/` handles input, camera, and collision geometry.
- `src/systems/` handles movement, focus, takedowns, ballistics, guard AI, and sound.
- `src/ui/hud.js` connects the game state and actions to the top HUD.
