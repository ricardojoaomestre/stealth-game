import { hasLineOfSight, TAU } from '../core/math.js';
import { isFootstepLoud } from './acoustics.js';
import { doorCenter, solidObstacles } from './doorSystem.js';
import { playerCanSee } from './visibilitySystem.js';

const LESSONS = ['Movement', 'Doors', 'Peek & camera', 'Shooting range', 'Takedown & keycard', 'Coin distraction'];
const near = (a, b, radius) => Math.hypot(a.x - b.x, a.y - b.y) <= radius;
const door = (world, id) => world.doors.find(door => door.id === id);
const cameraPanel = world => world.security.panels.find(panel => panel.id === 'cam-panel');
const coinGuard = world => world.guards.find(guard => guard.id === 'coin-guard');
const goodBait = (guard, { bait }) => guard.target?.kind === 'coin' && near(guard.target, bait, bait.radius);

export function createTutorial(course) {
  return course ? { course, stage: 'walk', traveled: 0, rangeReloaded: false, extractionReady: false } : null;
}

export function updateTutorial(world, { peeking, origin, movement, distance }) {
  const { tutorial, player } = world;
  if (!tutorial) return;
  const { course, stage } = tutorial;
  const camera = world.security.cameras.find(camera => camera.id === 'cam_tut');
  if (world.mission.metrics.detections) {
    world.mission.phase = 'COMPROMISED';
    world.mission.failureReason = camera.latched ? 'Spotted by Security Camera' : 'Spotted by Guard';
    return;
  }

  const passed = id => {
    const gate = door(world, id);
    return gate.isOpen && player.x >= gate.x + gate.w + player.radius;
  };
  const unlock = id => { door(world, id).locked = false; };
  const advance = next => { tutorial.stage = next; };
  switch (stage) {
    case 'walk':
      if (movement.tilt && movement.silent && !isFootstepLoud(player)) tutorial.traveled += distance;
      if (tutorial.traveled >= 56) {
        tutorial.traveled = 0;
        advance('run');
      }
      break;
    case 'run':
      if (movement.tilt && !movement.silent && isFootstepLoud(player)) tutorial.traveled += distance;
      if (tutorial.traveled >= 48) {
        Object.assign(door(world, 'movement-gate'), { locked: false, isOpen: true });
        advance('movementExit');
      }
      break;
    case 'movementExit':
      if (passed('movement-gate')) advance('door');
      break;
    case 'door':
      if (passed('door_1')) advance('peek');
      break;
    case 'peek': {
      if (!peeking || !near(player, course.peek, 28)) break;
      const walls = solidObstacles(world);
      const panel = cameraPanel(world);
      const devices = [camera, panel];
      if (devices.some(point => !hasLineOfSight(player.x, player.y, point.x, point.y, walls)) &&
          devices.every(point => playerCanSee(player, point, walls, origin))) {
        panel.interactionLocked = false;
        advance('camera');
      }
      break;
    }
    case 'camera':
      if (cameraPanel(world).sabotaged && camera.disabled) {
        unlock('door_3');
        advance('cameraExit');
      }
      break;
    case 'cameraExit':
      if (passed('door_3')) {
        Object.assign(player, { ammo: course.range.mag, reserve: course.range.reserve, suppressed: true });
        advance('range');
      }
      break;
    case 'range':
      if (world.targets.every(target => target.destroyed)) {
        unlock('door_4');
        advance('rangeExit');
      } else if (!player.ammo && !player.reserve && !world.bullets.length) {
        // Missed shots are recoverable, but the first magazine must still be reloaded.
        player.reserve = course.range.reserve;
      }
      break;
    case 'rangeExit':
      if (passed('door_4')) advance('takedown');
      break;
    case 'takedown':
      if (player.keycards.has('YELLOW')) advance('yellowDoor');
      break;
    case 'yellowDoor':
      if (passed('door_5')) {
        player.coins = course.coins;
        advance('coin');
      }
      break;
    case 'coin': {
      const guard = coinGuard(world);
      if (goodBait(guard, course) && guard.y < course.coinPost.y - 64) {
        unlock('door_6');
        advance('finalDoor');
      } else if (!player.coins && !world.coins.length && !goodBait(guard, course)) {
        player.coins = 1;
      }
      break;
    }
    case 'finalDoor':
      if (passed('door_6')) {
        tutorial.extractionReady = true;
        advance('extraction');
      }
      break;
  }
}

export function tutorialPrompt(world, touch) {
  const { player, tutorial: { course, stage } } = world;
  const key = (desktop, mobile) => touch ? mobile : desktop;
  const show = (room, text, marker, label) => ({
    title: room ? `ROOM ${room}/6 · ${LESSONS[room - 1]}` : 'FIELD TRAINING · Extraction',
    text, marker, label,
  });
  const exit = (room, id, label, lead, unlock = false) => {
    const gate = door(world, id);
    const { x, y } = doorCenter(gate);
    const action = key('press F', `tap ${unlock && gate.locked ? 'UNLOCK' : 'OPEN'}`);
    return show(room, gate.isOpen ? `Walk through ${label}.` : `${lead}${action} at ${label}.`,
      { x: x - 42, y }, label.toUpperCase());
  };

  switch (stage) {
    case 'walk':
      return show(1, `Walk silently toward the marker: ${key('WASD without Shift', 'left stick inside the dashed ring')}.`,
        course.walk, 'WALK');
    case 'run':
      return show(1, `Try running: ${key('hold Shift while moving', 'push the left stick all the way out')}.`, course.run, 'RUN');
    case 'movementExit':
      return show(1, 'Movement check complete. Walk ahead to Door 1.', doorCenter(door(world, 'movement-gate')), 'WAY FORWARD');
    case 'door':
      return exit(2, 'door_1', 'Door 1', 'Stop by the door, then ');
    case 'peek':
      return show(3, `Stand at the marked corner and face right. Hold ${key('E', 'the left PEEK pill')} to reveal the camera and panel.`,
        course.peek, 'PEEK POINT');
    case 'camera': {
      const panel = cameraPanel(world);
      return show(3, `Wait for the camera to sweep away. Sneak around the corner and ${key('press F', 'tap DISABLE CAM')} by the panel.`,
        { x: panel.x, y: panel.y - 34 }, 'CAMERA CONTROL');
    }
    case 'cameraExit':
      return exit(3, 'door_3', 'Door 3', 'Camera offline; ');
    case 'range': {
      const hits = world.targets.filter(target => target.destroyed).length;
      const aim = key('Hold LMB or Space to steady, then release to shoot', 'Steady with the right stick, then tap the left FIRE pill');
      const text = !player.ammo
        ? `Magazine empty. ${key('Press R', 'Tap the right RLD pill')} to reload.`
        : !player.suppressed
          ? `Turn on the suppressor ${key('with Q', 'in the Controls menu')}.`
          : `${aim} (${hits}/${world.targets.length} targets).`;
      return show(4, text, player.x < course.range.x - 10 ? course.range : null, 'FIRING LINE');
    }
    case 'rangeExit':
      return exit(4, 'door_4', 'Door 4', 'Range clear; ');
    case 'takedown':
      return show(5, world.keycards.length ? 'Walk over the dropped Yellow Keycard.' :
        `Walk silently into the guard’s rear wedge, then ${key('press F', 'tap the right TAKEDOWN pill')} to take his Yellow Keycard.`);
    case 'yellowDoor':
      return exit(5, 'door_5', 'Door 5', 'Yellow Keycard acquired; ', true);
    case 'coin': {
      const guard = coinGuard(world);
      if (goodBait(guard, course) || world.coins.length) return show(6, 'Wait for the guard to leave the door.', course.bait, 'ALCOVE');
      const atLine = near(player, course.throwLine, 28);
      return show(6, `From the throw line, aim into the side alcove and ${key('press G', 'tap the left COIN pill')}.`,
        atLine ? course.bait : course.throwLine, atLine ? 'ALCOVE' : 'THROW LINE');
    }
    case 'finalDoor':
      return exit(6, 'door_6', 'Door 6', 'Walk quietly past the guard on the lower side, then ');
    case 'extraction':
      return show(null, 'Reach the green extraction zone to complete training.');
  }
}

export function drawTutorialMarker(ctx, { marker, label }) {
  if (!marker) return;
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = '#7dd3fc';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.arc(marker.x, marker.y, 20, 0, TAU);
  ctx.stroke();
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, marker.x, marker.y - 27);
  ctx.restore();
}
