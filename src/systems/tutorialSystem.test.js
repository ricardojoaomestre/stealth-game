import { describe, expect, it } from 'vitest';
import { updateCamera, worldToScreen } from '../core/camera.js';
import tutorial from '../entities/levels/tutorial.js';
import { STEP } from '../test/fixtures.js';
import { interactDoor, solidObstacles, updateDoors } from './doorSystem.js';
import { throwCoin, updateDistractions } from './distractions.js';
import { updateGuards } from './guardAI.js';
import { createLevelManager } from './levelManager.js';
import { missionEnded, updateMission } from './missionSystem.js';
import { canReload, fireShot, interactContext, reload, resolveAim, tryTakedown, updateBullets, updatePlayer } from './playerSystem.js';
import { startSabotage, updateSecurity } from './securitySystem.js';
import { tutorialPrompt, updateTutorial } from './tutorialSystem.js';

const viewport = { width: 844, height: 390 };
const view = { x: 900, y: 80, zoom: 0.72 };

function trainingRun(touch = false) {
  const levels = createLevelManager(viewport, { storage: {} });
  const { world } = levels;
  const { player } = world;
  let thuds = 0;
  const tick = ({ x = 0, y = 0, tilt = 0, silent = true, peeking = false, aim } = {}) => {
    if (missionEnded(world.mission)) return;
    const movement = { x, y, tilt, silent };
    const previous = { x: player.x, y: player.y };
    updatePlayer(world, { movement, aiming: !!aim, aim: aim ?? { kind: 'auto' }, view }, STEP);
    updateBullets(world, STEP, () => { thuds++; });
    updateDistractions(world, STEP);
    updateSecurity(world, STEP);
    updateGuards(world, STEP);
    updateDoors(world, STEP);
    const peek = peeking && world.peekCandidate;
    updateCamera(world.camera, player, viewport, !!aim, STEP, peek, solidObstacles(world));
    updateTutorial(world, { peeking: !!peek, movement, distance: Math.hypot(player.x - previous.x, player.y - previous.y),
      origin: { x: player.x + world.camera.peekX, y: player.y + world.camera.peekY } });
    updateMission(world, STEP, tilt > 0);
  };
  const wait = (frames, controls) => { for (let i = 0; i < frames; i++) tick(controls); };
  const until = (condition, controls) => {
    for (let i = 0; i < 1600; i++) {
      if (condition()) return;
      if (missionEnded(world.mission)) break;
      tick(controls);
    }
    throw new Error(`Timed out in ${world.tutorial.stage}: ${world.mission.failureReason ?? 'condition not met'}`);
  };
  const walk = (x, y, silent = true) => {
    for (let i = 0; i < 1000; i++) {
      const dx = x - player.x, dy = y - player.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 3 || world.mission.phase === 'COMPLETE') return;
      if (world.mission.phase === 'COMPROMISED') break;
      tick({ x: dx / distance, y: dy / distance, tilt: Math.min(touch && silent ? 0.5 : 1, distance / 16), silent });
    }
    throw new Error(`Could not reach ${x}, ${y} from ${player.x}, ${player.y}: ${world.mission.failureReason ?? 'blocked'}`);
  };
  const stage = () => world.tutorial.stage;
  const gate = id => world.doors.find(door => door.id === id);
  const prompt = () => tutorialPrompt(world, touch).text;
  const enterCameraRoom = () => {
    walk(228, 360);
    walk(385, 360, false);
    walk(615, 360);
    interactContext(world, false);
    walk(735, 360);
    walk(765, 350);
  };
  const revealCamera = () => until(() => stage() === 'camera', { peeking: true, aim: { kind: 'angle', angle: 0 } });
  return { levels, world, player, walk, wait, until, stage, gate, prompt, enterCameraRoom, revealCamera, thuds: () => thuds };
}

describe('field training', () => {
  it('requires both walking and running before opening the first partition', () => {
    const { world, walk, stage, gate } = trainingRun();
    expect(tutorialPrompt(world, false).text).toContain('WASD');
    expect(tutorialPrompt(world, true).text).toContain('left stick');
    walk(340, 360, false);
    expect(stage()).toBe('walk');
    expect(gate('movement-gate').isOpen).toBe(false);
    walk(224, 360);
    expect(stage()).toBe('run');
    expect(tutorialPrompt(world, false).text).toContain('Shift with WASD');
    expect(gate('movement-gate').isOpen).toBe(false);
    walk(360, 360, false);
    expect(gate('movement-gate').isOpen).toBe(true);
  });

  it('does not open Door 1 while running or unlock extraction before the final doorway', () => {
    const { world, player, walk, gate, wait } = trainingRun();
    walk(228, 360);
    walk(385, 360, false);
    walk(615, 360);
    player.speed = 130;
    expect(interactDoor(world)).toBe(true);
    expect(gate('door_1').isOpen).toBe(false);
    wait(15);
    expect(interactDoor(world)).toBe(true);
    expect(gate('door_1').isOpen).toBe(true);
    Object.assign(player, world.mission.extraction);
    wait(1);
    expect(world.mission.phase).not.toBe('COMPLETE');
  });

  it('does not allow skipping the peek or replacing the coin with a takedown', () => {
    const { world, player, gate } = trainingRun();
    const [panel] = world.security.panels;
    Object.assign(player, { x: panel.x, y: panel.y - 32 });
    expect(startSabotage(world)).toBe(false);
    expect(gate('door_3').locked).toBe(true);

    const guard = world.guards.find(guard => guard.id === 'coin-guard');
    Object.assign(player, { x: guard.x + 38, y: guard.y });
    expect(tryTakedown(world)).toBe(false);
    expect(gate('door_6').locked).toBe(true);
  });

  it.each([false, true])('clears all six rooms, with touch controls: %s', touch => {
    const run = trainingRun(touch);
    const { world, player, walk, wait, until, stage, gate, prompt } = run;
    expect(gate('door_1')).toMatchObject({ locked: false, isOpen: false });
    for (const id of ['movement-gate', 'door_3', 'door_4', 'door_5', 'door_6']) {
      expect(gate(id)).toMatchObject({ locked: true, isOpen: false });
    }
    run.enterCameraRoom();
    expect(stage()).toBe('peek');
    expect(prompt()).toContain(touch ? 'left PEEK' : 'Hold E');
    wait(80, { aim: { kind: 'angle', angle: 0 } });
    expect(stage()).toBe('peek');
    run.revealCamera();
    expect(prompt()).toContain(touch ? 'DISABLE CAM' : 'press F');
    const [camera] = world.security.cameras;
    expect(gate('door_3').locked).toBe(true);
    until(() => camera.angle === camera.maxAngle);
    walk(765, 391);
    walk(958, 389);
    const ripples = world.ripples.length;
    expect(interactContext(world, false)).toBe(true);
    expect(camera).toMatchObject({ disabled: true, suspicion: 0, sparks: 0 });
    expect(world.ripples).toHaveLength(ripples);
    wait(1);
    expect(stage()).toBe('cameraExit');
    walk(997, 360);
    walk(1050, 360);
    expect(interactContext(world, false)).toBe(true);
    player.suppressed = false;
    walk(1160, 360);
    expect(stage()).toBe('range');
    expect(player).toMatchObject({ ammo: 3, reserve: 6, suppressed: true, autoLockEnabled: false });
    reload(world);
    expect(player.ammo).toBe(3);

    for (const [i, target] of world.targets.entries()) {
      if (i === 3) {
        expect(player.ammo).toBe(0);
        expect(gate('door_4').locked).toBe(true);
        expect(prompt()).toContain(touch ? 'RLD' : 'Press R');
        expect(canReload(world)).toBe(true);
        reload(world);
        expect(player).toMatchObject({ ammo: 6, reserve: 0 });
      }
      const bearing = Math.atan2(target.y - player.y, target.x - player.x);
      const desired = bearing + 0.08;
      const aim = touch ? { kind: 'angle', angle: desired } : {
        kind: 'pointer',
        ...worldToScreen({ x: player.x + 235 * Math.cos(desired), y: player.y + 235 * Math.sin(desired) }, view),
      };
      wait(75, { aim });
      const assisted = resolveAim(world, aim, view, true);
      expect(assisted.target).toBe(target);
      expect(Math.abs(assisted.angle - bearing)).toBeLessThan(0.06);
      expect(fireShot(world, assisted.angle, () => 0.5)).toBe('suppressed');
      until(() => target.destroyed);
      expect(run.thuds()).toBe(i + 1);
    }
    expect(stage()).toBe('rangeExit');
    walk(1442, 360);
    expect(interactContext(world, false)).toBe(true);
    walk(1722, 360);
    expect(stage()).toBe('takedown');
    expect(interactContext(world, false)).toBe(true);
    wait(40);
    expect(player.keycards.has('YELLOW')).toBe(true);
    expect(gate('door_5').locked).toBe(true);
    walk(1795, 360);
    expect(prompt()).toContain(touch ? 'UNLOCK' : 'press F');
    expect(interactContext(world, false)).toBe(true);
    const { throwLine, bait } = tutorial.tutorial;
    walk(throwLine.x, throwLine.y);
    expect(player.coins).toBe(2);
    expect(prompt()).toContain(touch ? 'left COIN' : 'press G');
    const aim = touch ? { kind: 'angle', angle: Math.atan2(bait.y - player.y, bait.x - player.x) } :
      { kind: 'pointer', ...worldToScreen(bait, view) };
    expect(throwCoin(world, aim, view)).toBe(true);
    expect(gate('door_6').locked).toBe(true);
    until(() => stage() === 'finalDoor');
    walk(2250, 381);
    expect(interactContext(world, false)).toBe(true);
    walk(2335, 365);
    expect(stage()).toBe('extraction');
    walk(2390, 360);
    expect(world.mission.phase).toBe('COMPLETE');
    expect(world.mission.metrics).toMatchObject({ kills: 0, shotsFired: 5, takedowns: 1, detections: 0 });
  });

  it.each(['camera', 'key-guard', 'coin-guard'])('fails on confirmed detection by %s and replays cleanly', source => {
    const { levels, world, player, until } = trainingRun();
    const [camera] = world.security.cameras;
    world.doors[0].isOpen = true;
    world.targets[0].destroyed = true;
    player.keycards.add('YELLOW');
    if (source === 'camera') {
      // Stand at the panel in the cone during its south-facing dwell.
      camera.sweepTime = 2 * (camera.travelTime + 1.6) - 0.1;
      Object.assign(player, { x: 971, y: 399 });
    } else {
      const guard = world.guards.find(guard => guard.id === source);
      Object.assign(player, { x: guard.x + 38 * Math.cos(guard.angle), y: guard.y });
    }
    until(() => world.mission.phase === 'COMPROMISED');
    expect(world.mission.failureReason).toBe(source === 'camera' ? 'Caught by Security Camera' : 'Spotted by Guard');
    levels.replay();
    expect(levels.world.tutorial.stage).toBe('walk');
    expect(levels.world.player).toMatchObject({ ...tutorial.playerSpawn, ammo: 0, reserve: 0, coins: 0 });
    expect(levels.world.player.keycards.size).toBe(0);
    expect(levels.world.doors[0]).toMatchObject({ locked: true, isOpen: false });
    expect(levels.world.security.cameras[0]).toMatchObject({ disabled: false, suspicion: 0 });
    expect(levels.world.targets.every(target => !target.destroyed)).toBe(true);
  });

  it('keeps mistakes recoverable without clearing either exercise', () => {
    const { world, player, wait, gate } = trainingRun();
    world.tutorial.stage = 'range';
    wait(1);
    expect(player).toMatchObject({ ammo: 0, reserve: 6 });
    expect(gate('door_4').locked).toBe(true);
    world.tutorial.stage = 'coin';
    const guard = world.guards.find(guard => guard.id === 'coin-guard');
    guard.target = { kind: 'coin', x: 2180, y: 440 };
    guard.y = 280;
    wait(1);
    expect(player.coins).toBe(1);
    expect(gate('door_6').locked).toBe(true);
  });
});
