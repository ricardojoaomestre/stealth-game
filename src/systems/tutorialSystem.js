import { hasLineOfSight, TAU } from '../core/math.js';
import { solidObstacles } from './doorSystem.js';
import { playerCanSee } from './visibilitySystem.js';

const LESSONS = ['Silent movement', 'Corner peek', 'Coin distraction', 'Rear takedown',
  'Security bypass', 'Steady shot'];
const near = (a, b, radius) => Math.hypot(a.x - b.x, a.y - b.y) <= radius;

export function createTutorial(course) {
  return course ? { course, step: 0, heardStep: false, finalShot: false } : null;
}

export function trainingShotAllowed(world, guard, bullet) {
  if (!guard.trainingRole) return true;
  const { step } = world.tutorial;
  if (guard.trainingRole === 'peek-guard') return step > 1;
  return guard.trainingRole === 'final-target' && step === 5 && bullet.lethal && bullet.suppressed;
}

export function updateTutorial(world, { peeking, origin }) {
  const { tutorial, player } = world;
  if (!tutorial) return;
  const { course, step } = tutorial;
  const guard = role => world.guards.find(guard => guard.trainingRole === role);
  const unlock = id => { world.doors.find(door => door.id === id).locked = false; };
  const door = id => world.doors.find(door => door.id === id);
  const walls = solidObstacles(world);

  if (step === 0) {
    if (near(player, course.start, 26)) tutorial.heardStep = false;
    if (!tutorial.heardStep && near(player, course.quietFinish, 34)) {
      unlock('training-walk');
      tutorial.step++;
    }
  } else if (step === 1) {
    const target = guard('peek-guard');
    if (target && peeking && near(player, course.peek, 36) &&
        !hasLineOfSight(player.x, player.y, target.x, target.y, walls) &&
        playerCanSee(player, target, walls, origin)) {
      unlock('training-peek');
      tutorial.step++;
    }
  } else if (step === 2 || step === 3) {
    const target = guard('coin-guard');
    if (step === 2 && target?.target?.kind === 'coin' && !near(target, course.coinPost, 32)) tutorial.step++;
    // Let trainees repeat a bad throw without having to reload the entire course.
    if (target && !world.coins.length && player.coins === 0) player.coins = 1;
    if (step === 3 && player.keycards.has('YELLOW')) tutorial.step++;
  } else if (step === 4) {
    const camera = world.security.cameras.find(camera => camera.id === 'training-camera');
    const panel = world.security.panels.find(panel => panel.id === 'training-panel');
    if (door('training-yellow').playerOpened && panel.sabotaged &&
        (camera.disabled || (player.x >= course.cameraBypass.x && camera.suspicion < 0.15))) {
      unlock('training-range');
      tutorial.step++;
    }
  } else if (step === 5 && tutorial.finalShot) {
    unlock('training-exit');
    tutorial.step++;
  }
  if (step >= 4 && !player.ammo && !player.reserve && !world.bullets.length && !tutorial.finalShot) {
    player.ammo = 1;
  }
}

export function tutorialPrompt(world, touch) {
  const { tutorial, security, player } = world;
  const { step, heardStep, course } = tutorial;
  const key = (desktop, mobile) => touch ? mobile : desktop;
  let text, marker, label;
  if (step === 0) {
    text = heardStep
      ? 'Footsteps heard. Return to START and try the crossing again.'
      : `${key('Use WASD without Shift', 'Keep the left stick inside the dashed ring')} to cross to WALK END.`;
    [marker, label] = heardStep ? [course.start, 'START'] : [course.quietFinish, 'WALK END'];
  } else if (step === 1) {
    text = `Go to PEEK POINT and face the passage. Hold ${key('E', 'the left PEEK pill')} to spot the patrol from cover.`;
    [marker, label] = [course.peek, 'PEEK POINT'];
  } else if (step === 2) {
    text = `From THROW LINE, aim at BAIT and ${key('press G', 'tap the left COIN pill')}. Wait for the guard to leave his post.`;
    [marker, label] = [player.x < course.throwLine.x - 26 ? course.throwLine : course.bait,
      player.x < course.throwLine.x - 26 ? 'THROW LINE' : 'BAIT'];
  } else if (step === 3) {
    text = world.guards.some(guard => guard.trainingRole === 'coin-guard')
      ? `Walk into the guard’s rear wedge and ${key('press F', 'tap TAKEDOWN')}. Toss another coin if he turns.`
      : 'Walk over the dropped Yellow Keycard.';
  } else if (step === 4) {
    if (!world.doors.find(door => door.id === 'training-yellow').playerOpened) {
      text = `At the Yellow door, ${key('press F', 'tap UNLOCK')}.`;
    } else if (!security.panels.find(panel => panel.id === 'training-panel').sabotaged) {
      text = `Approach the wall panel and ${key('press F', 'tap SABOTAGE')}. Stay close until it’s disabled.`;
      [marker, label] = [course.panel, 'ALARM PANEL'];
    } else {
      text = 'Take the lower lane past the camera, or shoot it. Then open the range door.';
      [marker, label] = [course.cameraBypass, 'BYPASS'];
    }
  } else if (step === 5) {
    text = player.suppressed
      ? `${key('Hold Space or LMB until LOCKED, then release', 'Hold right-stick aim until FIRE turns green, then tap FIRE')} to eliminate the target.`
      : `Turn the suppressor back on ${key('with Q', 'in the Controls menu')} for this shot.`;
  } else {
    text = 'Open the final door and reach the green extraction zone.';
  }
  return { title: `FIELD TRAINING · ${Math.min(step + 1, 6)}/6 · ${LESSONS[step] ?? 'Extraction'}`, text, marker, label };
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
