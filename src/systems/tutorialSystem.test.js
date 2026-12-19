import { describe, expect, it } from 'vitest';
import { updateCamera } from '../core/camera.js';
import { createScenario } from '../entities/level.js';
import tutorial from '../entities/levels/tutorial.js';
import { STEP } from '../test/fixtures.js';
import { interactDoor, solidObstacles, updateDoors } from './doorSystem.js';
import { throwCoin, updateDistractions } from './distractions.js';
import { updateGuards } from './guardAI.js';
import { updateMission } from './missionSystem.js';
import { fireShot, tryTakedown, updateBullets, updatePlayer } from './playerSystem.js';
import { startSabotage, updateSecurity } from './securitySystem.js';
import { tutorialPrompt, updateTutorial } from './tutorialSystem.js';

const viewport = { width: 844, height: 390 };

function trainingRun() {
  const world = createScenario(viewport, { level: tutorial });
  const { player } = world;
  const tick = ({ x = 0, y = 0, tilt = 0, silent = true, peeking = false, aiming = false, angle = 0 } = {}) => {
    updatePlayer(world, { movement: { x, y, tilt, silent }, aiming,
      aim: aiming ? { kind: 'angle', angle } : { kind: 'auto' } }, STEP);
    updateBullets(world, STEP);
    updateDistractions(world, STEP);
    updateSecurity(world, STEP);
    updateGuards(world, STEP);
    updateDoors(world, STEP);
    const peek = peeking && world.peekCandidate;
    updateCamera(world.camera, player, viewport, aiming, STEP, peek, solidObstacles(world));
    updateTutorial(world, { peeking: !!peek,
      origin: { x: player.x + world.camera.peekX, y: player.y + world.camera.peekY } });
    updateMission(world, STEP, tilt > 0);
    if (world.mission.phase === 'COMPROMISED') {
      const alerted = world.guards.filter(guard => guard.state === 'ALERT').map(guard => guard.trainingRole);
      throw new Error(`Training compromised in step ${world.tutorial.step} at (${player.x.toFixed(0)}, ${player.y.toFixed(0)}): ${alerted.join(', ')}`);
    }
  };
  const wait = (frames, controls) => { for (let i = 0; i < frames; i++) tick(controls); };
  const walk = (x, y, silent = true) => {
    for (let i = 0; i < 700; i++) {
      const dx = x - player.x, dy = y - player.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 3) return;
      tick({ x: dx / distance, y: dy / distance, tilt: Math.min(1, distance / 16), silent });
    }
    throw new Error(`Could not reach ${x}, ${y} from ${player.x}, ${player.y}`);
  };
  return { world, player, walk, wait };
}

describe('field training', () => {
  it('detects audible running, adapts the prompt, and accepts a silent retry', () => {
    const { world, walk } = trainingRun();
    expect(tutorialPrompt(world, false).text).toContain('WASD');
    expect(tutorialPrompt(world, true).text).toContain('left stick');
    walk(357, 402, false);
    expect(world.tutorial).toMatchObject({ heardStep: true, step: 0 });
    expect(interactDoor(world)).toBe(true);
    expect(world.doors[0].isOpen).toBe(false);
    walk(166, 402);
    walk(357, 402);
    expect(world.tutorial.step).toBe(1);
  });

  it.each(['bypass', 'shoot'])('clears all six lessons with a camera %s', cameraAction => {
    const { world, walk, wait } = trainingRun();
    const step = () => world.tutorial.step;
    walk(357, 402);
    expect(step()).toBe(1);
    expect(interactDoor(world)).toBe(true);
    walk(502, 402);
    walk(502, 310);
    walk(534, 310);
    wait(100);
    expect(step()).toBe(1);
    wait(100, { peeking: true });
    expect(step()).toBe(2);
    walk(540, 402);
    walk(722, 402);
    expect(interactDoor(world)).toBe(true);
    walk(861, 402);
    expect(throwCoin(world, { kind: 'angle', angle: 0 })).toBe(true);
    wait(230);
    expect(step()).toBe(3);
    walk(1036, 402);
    expect(tryTakedown(world)).toBe(true);
    wait(40);
    expect(world.player.keycards.has('YELLOW')).toBe(true);
    expect(step()).toBe(4);
    walk(1163, 402);
    expect(interactDoor(world)).toBe(true);
    walk(1254, 402);
    walk(1254, 314);
    expect(startSabotage(world)).toBe(true);
    wait(146);
    expect(world.security.panels[0].sabotaged).toBe(true);
    expect(step()).toBe(4);
    walk(1254, 480);
    if (cameraAction === 'shoot') {
      walk(1475, 480);
      const { player } = world;
      const [camera] = world.security.cameras;
      const angle = Math.atan2(camera.y - player.y, camera.x - player.x);
      wait(75, { aiming: true, angle });
      fireShot(world, angle, () => 0.5);
      wait(50);
      expect(camera.disabled).toBe(true);
    } else {
      walk(1565, 480);
    }
    expect(step()).toBe(5);
    walk(1558, 402);
    expect(interactDoor(world)).toBe(true);
    walk(1680, 402);
    wait(75, { aiming: true });
    expect(fireShot(world, 0, () => 0.5)).toBe('suppressed');
    wait(40);
    expect(step()).toBe(6);
    walk(1884, 402);
    expect(interactDoor(world)).toBe(true);
    walk(2020, 402);
    expect(world.mission.phase).toBe('COMPLETE');
    expect(world.mission.metrics).toMatchObject({ kills: 1, takedowns: 1, detections: 0 });
  });
});
