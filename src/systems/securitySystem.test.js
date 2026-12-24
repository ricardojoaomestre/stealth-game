import { describe, expect, it } from 'vitest';
import { GUARD, SECURITY, WEAPON } from '../config.js';
import { circleAabb, hasLineOfSight } from '../core/math.js';
import { createScenario } from '../entities/level.js';
import { LEVELS } from '../entities/levels/index.js';
import { makeGuard, makePlayer, makeWorld, STEP } from '../test/fixtures.js';
import { emitSound } from './acoustics.js';
import { updateGuards } from './guardAI.js';
import { createMission, updateMission } from './missionSystem.js';
import { fireShot, updateBullets, updateKoStaggers } from './playerSystem.js';
import {
  ALARM_LEVEL, createSecurity, guardVisionHalfArc, sabotageCandidate, startSabotage, updateSecurity,
} from './securitySystem.js';

const cameraMount = { x: 0, y: 0, minAngle: 0, maxAngle: 0 };
const panelMount = { x: 60, y: 20, angle: -Math.PI / 2 };
const tick = world => { updateSecurity(world, STEP); updateGuards(world, STEP); };
const run = (world, seconds, step = tick) => {
  for (let i = 0; i < Math.round(seconds / STEP); i++) step(world, STEP);
};

function alarmWorld(panels = [panelMount], playerX = 200) {
  const guard = makeGuard();
  const distant = makeGuard({ x: -620 });
  const world = makeWorld({
    player: makePlayer({ x: playerX }),
    guards: [guard, distant],
    security: createSecurity([], panels),
    mission: createMission([], { x: 500, y: 500, radius: 25 }),
  });
  emitSound(world, world.player.x, world.player.y, WEAPON.loud.sound, 'loud');
  return { world, guard, distant, security: world.security };
}

describe('security camera', () => {
  it('sweeps at 0.28 rad/s and dwells for 1.6 seconds at both ends', () => {
    const world = makeWorld({
      player: makePlayer({ x: -1000 }),
      security: createSecurity([{ ...cameraMount, minAngle: -0.5, maxAngle: 0.9 }]),
    });
    const [camera] = world.security.cameras;
    expect(camera.angle).toBeCloseTo(-0.5);
    const halfTravel = 0.7 / 0.28;
    updateSecurity(world, halfTravel);
    expect(camera.angle).toBeCloseTo(0.2);
    updateSecurity(world, halfTravel + 1.5);
    expect(camera.angle).toBeCloseTo(0.9);
    updateSecurity(world, 0.1);
    expect(camera.angle).toBeCloseTo(0.9);
    updateSecurity(world, halfTravel);
    expect(camera.angle).toBeCloseTo(0.2);
    updateSecurity(world, halfTravel + 1.5);
    expect(camera.angle).toBeCloseTo(-0.5);
    updateSecurity(world, 0.1 + halfTravel);
    expect(camera.angle).toBeCloseTo(0.2);
  });

  it('charges only in range, unobstructed, and inside the cone; pulses once per acquisition', () => {
    const radius = SECURITY.camera.pulseRadius;
    const nearby = makeGuard({ x: -radius, angle: Math.PI });
    const distant = makeGuard({ x: -radius - 1 });
    const mission = createMission([], { x: 500, y: 500, radius: 25 });
    const world = makeWorld({
      player: makePlayer({ x: 110 }),
      guards: [nearby, distant],
      walls: [{ x: 50, y: -50, w: 10, h: 100 }],
      security: createSecurity([cameraMount]),
      mission,
    });
    const [camera] = world.security.cameras;
    updateSecurity(world, 1);
    expect(camera.suspicion).toBe(0);
    world.walls = [];
    world.player.y = 70;
    updateSecurity(world, 1);
    expect(camera.suspicion).toBe(0);
    world.player.y = 0;
    world.player.x = SECURITY.camera.range + 1;
    updateSecurity(world, 1);
    expect(camera.suspicion).toBe(0);
    world.player.x = 110;
    run(world, SECURITY.camera.detectionTime - STEP, updateSecurity);
    expect(camera.suspicion).toBeGreaterThan(0.95);
    expect(nearby.state).toBe('PATROL');
    updateSecurity(world, STEP);
    expect(world.security.level).toBe(ALARM_LEVEL.FACILITY);
    expect(world.security.alarmActive).toBe(true);
    expect(world.security.alarmTimer).toBeCloseTo(SECURITY.alarmDuration);
    expect(mission.metrics.alarms).toBe(1);
    expect(nearby).toMatchObject({ state: 'ALERT', target: { x: 110, y: 0 } });
    expect(distant.state).toBe('ALERT');
    expect(world.ripples).toMatchObject([{ maxRadius: radius }]);
    world.player.x = 120;
    updateSecurity(world, 0.25);
    expect(world.security.lastKnownPosition).toEqual({ x: 120, y: 0 });
    expect(nearby.target.x).toBe(110);
    expect(mission.metrics.detections).toBe(1);
    updateMission(world, 2);
    expect(mission.exposure).toBe(0);
    world.player.x = -120;
    updateSecurity(world, 2);
    world.player.x = 115;
    run(world, SECURITY.camera.detectionTime, updateSecurity);
    expect(nearby.target.x).toBe(115);
    expect(mission.metrics.detections).toBe(2);
    expect(world.security.level).toBe(ALARM_LEVEL.FACILITY);
    expect(world.security.alarmActive).toBe(true);
  });

  it('can be shot without a locked aim; shattering alerts only ears in range and does not pulse', () => {
    const edge = SECURITY.camera.shatterRadius;
    const nearby = makeGuard({ x: 0, y: edge });
    const distant = makeGuard({ x: 0, y: edge + 1 });
    const world = makeWorld({
      player: makePlayer({ x: 100 }),
      guards: [nearby, distant],
      security: createSecurity([cameraMount]),
      walls: [{ x: -25, y: -40, w: 15, h: 80 }],
    });
    const [camera] = world.security.cameras;
    fireShot(world, Math.PI, () => 0.5);
    updateBullets(world, 0.25);
    expect(camera.disabled).toBe(true);
    expect(camera.sparks).toBeGreaterThan(0);
    expect(world.ripples.at(-1)).toMatchObject({ maxRadius: edge });
    expect(nearby).toMatchObject({ state: 'SUSPICIOUS', target: { x: 0, y: 0, kind: 'shatter' } });
    expect(distant.state).toBe('PATROL');
    updateSecurity(world, 3);
    expect(camera.sparks).toBe(0);
    expect(world.security.level).toBe(ALARM_LEVEL.QUIET);
    expect(world.bullets).toHaveLength(0);
  });

  it('uses the level mount sweep speed and detection range', () => {
    const world = makeWorld({
      player: makePlayer({ x: 95 }),
      security: createSecurity([{ ...cameraMount, minAngle: -0.2, maxAngle: 0.2, sweepSpeed: 0.5, range: 80 }]),
    });
    const [camera] = world.security.cameras;
    updateSecurity(world, 0.4);
    expect(camera.angle).toBeCloseTo(0);
    expect(camera.suspicion).toBe(0);
    world.player.x = 79;
    updateSecurity(world, 1);
    expect(camera.suspicion).toBe(1);
  });

  it('does not allow a shot through a wall or a guard to hit a camera behind it', () => {
    for (const occluder of [{ walls: [{ x: 40, y: -40, w: 8, h: 80 }] }, { guards: [makeGuard({ x: 50 })] }]) {
      const world = makeWorld({
        ...occluder, player: makePlayer({ x: 110 }), security: createSecurity([cameraMount]),
      });
      fireShot(world, Math.PI, () => 0.5);
      updateBullets(world, 0.25);
      expect(world.security.cameras[0].disabled).toBe(false);
    }
  });

  it('silently powers down only the linked camera, at a clear distance of at most 44px', () => {
    const world = makeWorld({
      player: makePlayer({ x: 60, y: -25 }),
      guards: [makeGuard({ x: 60, y: -50 })],
      security: createSecurity(
        [{ ...cameraMount, id: 'cam_1' }, { ...cameraMount, id: 'cam_2', x: -110 }],
        [{ ...panelMount, linkedCameraId: 'cam_1' }],
      ),
    });
    const { security, player } = world;
    const [linked, other] = security.cameras;
    const [panel] = security.panels;
    expect(startSabotage(world)).toBe(false);
    player.y += 1;
    world.walls = [{ x: 20, y: -2, w: 80, h: 4 }];
    expect(startSabotage(world)).toBe(false);
    world.walls = [];
    linked.suspicion = 0.6;
    expect(startSabotage(world)).toBe(true);
    expect(linked).toMatchObject({ disabled: true, suspicion: 0, sparks: 0 });
    expect(panel.sabotaged).toBe(true);
    expect(other.disabled).toBe(false);
    expect(security.sabotage).toBeNull();
    expect(world.ripples).toHaveLength(0);
    expect(world.guards[0].state).toBe('PATROL');
    updateSecurity(world, 20);
    expect(linked.disabled).toBe(true);
    expect(startSabotage(world)).toBe(false);
  });
});

describe('facility alarm', () => {
  const reachPanel = (world, guard) => {
    for (let i = 0; i < 360 && !guard.alarmRun?.elapsed; i++) tick(world);
    expect(guard.alarmRun?.elapsed).toBeGreaterThan(0);
  };

  it('requires a closer functional panel within 280px and uses the windup before dispatching everyone', () => {
    const { world, guard, distant, security } = alarmWorld();
    reachPanel(world, guard);
    expect(guard.x).toBeCloseTo(panelMount.x);
    expect(guardVisionHalfArc(world)).toBe(GUARD.visionHalfArc);
    run(world, SECURITY.panel.activationTime - 2 * STEP);
    expect(security.level).toBe(ALARM_LEVEL.QUIET);
    expect(distant.state).toBe('PATROL');
    run(world, 2 * STEP);
    expect(security.level).toBe(ALARM_LEVEL.FACILITY);
    expect(security.alarmActive).toBe(true);
    expect(security.alarmTimer).toBeCloseTo(SECURITY.alarmDuration);
    expect(world.mission.metrics.alarms).toBe(1);
    expect(guardVisionHalfArc(world)).toBeCloseTo(GUARD.visionHalfArc * SECURITY.alarmVisionScale);
    expect(security.lastKnownPosition).toEqual({ x: 200, y: 0 });
    expect(distant).toMatchObject({ state: 'ALERT', target: { x: 200, y: 0, kind: 'dispatch' } });
    expect(guard.alarmRun).toBeNull();
  });

  it('returns to pursuit if the panel is farther away, out of range, inaccessible, or sabotaged', () => {
    for (const [panel, playerX, wall] of [
      [{ ...panelMount, x: 220 }, 200],
      [{ ...panelMount, x: 281 }, 400],
      [panelMount, 200, { x: 40, y: -5, w: 40, h: 10 }],
      [{ ...panelMount, sabotaged: true }, 200],
    ]) {
      const { world, guard, security } = alarmWorld([panel], playerX);
      security.panels[0].sabotaged = !!panel.sabotaged;
      if (wall) world.walls = [wall];
      run(world, GUARD.alertReactTime);
      tick(world);
      expect(guard.alarmRun).toBeNull();
      expect(guard.x).toBeGreaterThan(0);
    }
  });

  it.each([false, true])('interrupts the windup when the guard is shot (lethal: %s)', lethal => {
    const { world, guard, security } = alarmWorld();
    reachPanel(world, guard);
    run(world, SECURITY.panel.activationTime - 2 * STEP);
    Object.assign(world.player, { x: 100, y: guard.y, focus: lethal ? 1 : 0 });
    fireShot(world, Math.PI, () => 0.5);
    updateBullets(world, 0.1);
    if (lethal) {
      expect(guard.koTimer).toBeGreaterThan(0);
      updateKoStaggers(world, 1);
      expect(world.guards).not.toContain(guard);
    } else expect(guard.stun).toBe(GUARD.grazeStun);
    run(world, 4);
    expect(security.level).toBe(ALARM_LEVEL.QUIET);
  });

  it('cancels sabotage on exit or occlusion, then completes a fresh 1.2-second attempt', () => {
    const world = makeWorld({
      player: makePlayer({ x: 60, y: -24 }),
      security: createSecurity([], [panelMount]),
    });
    const [panel] = world.security.panels;
    expect(sabotageCandidate(world)).toBe(panel);
    expect(startSabotage(world)).toBe(true);
    updateSecurity(world, 0.7);
    world.player.y -= 1;
    updateSecurity(world, STEP);
    expect(world.security.sabotage).toBeNull();
    world.player.y += 1;
    world.walls = [{ x: 20, y: -2, w: 80, h: 4 }];
    expect(startSabotage(world)).toBe(false);
    world.walls = [];
    expect(startSabotage(world)).toBe(true);
    run(world, SECURITY.panel.sabotageTime - STEP, updateSecurity);
    expect(panel.sabotaged).toBe(false);
    updateSecurity(world, STEP);
    expect(panel.sabotaged).toBe(true);
    expect(startSabotage(world)).toBe(false);
  });

  it('falls back to pursuit when a panel is sabotaged during the activation windup', () => {
    const { world, guard, security } = alarmWorld();
    reachPanel(world, guard);
    Object.assign(world.player, { x: panelMount.x, y: panelMount.y + 32 });
    expect(startSabotage(world)).toBe(true);
    run(world, SECURITY.panel.sabotageTime);
    expect(security.panels[0].sabotaged).toBe(true);
    expect(guard.alarmRun).toBeNull();
    expect(guard.state).toBe('ALERT');
    expect(security.level).toBe(ALARM_LEVEL.QUIET);
  });

  it('widens actual guard vision, not just the drawing', () => {
    const guard = makeGuard();
    const angle = GUARD.visionHalfArc * 1.1 * 1.25;
    const world = makeWorld({
      player: makePlayer({ x: 180 * Math.cos(angle), y: 180 * Math.sin(angle) }),
      guards: [guard], security: createSecurity(),
    });
    updateGuards(world, STEP);
    expect(guard.seesPlayer).toBe(false);
    world.security.level = ALARM_LEVEL.FACILITY;
    world.security.alarmActive = true;
    world.security.alarmTimer = SECURITY.alarmDuration;
    updateGuards(world, STEP);
    expect(guard.seesPlayer).toBe(true);
  });

  it('stands the facility alarm down after 30 quiet seconds and resets on a new sighting', () => {
    const { world, guard, security } = alarmWorld();
    reachPanel(world, guard);
    run(world, SECURITY.panel.activationTime);
    expect(security.alarmActive).toBe(true);
    world.player.x = -2000;
    run(world, SECURITY.alarmDuration - 0.2);
    expect(security.alarmActive).toBe(true);
    world.player.x = guard.x + 40;
    world.player.y = guard.y;
    guard.angle = 0;
    updateGuards(world, STEP);
    expect(security.alarmTimer).toBeCloseTo(SECURITY.alarmDuration);
    world.player.x = -2000;
    run(world, SECURITY.alarmDuration + STEP);
    expect(security.alarmActive).toBe(false);
    expect(security.alarmTimer).toBe(0);
    expect(world.guards.every(responder => responder.state !== 'ALERT' || responder.seesPlayer)).toBe(true);
  });

  it.each(LEVELS)('mounts devices on reachable faces in $id', level => {
    const viewport = { width: 390, height: 844 };
    const world = createScenario(viewport, { level });
    for (const camera of world.security.cameras) {
      expect(world.walls.some(wall => circleAabb(camera.x, camera.y, SECURITY.camera.hitRadius, wall))).toBe(false);
    }
    for (const panel of world.security.panels) {
      const x = panel.x + Math.cos(panel.angle) * SECURITY.panel.standOff;
      const y = panel.y + Math.sin(panel.angle) * SECURITY.panel.standOff;
      expect(hasLineOfSight(x, y, panel.x, panel.y, world.walls)).toBe(true);
      expect(world.walls.some(wall => circleAabb(x, y, GUARD.radius, wall))).toBe(false);
    }
  });
});
