import { describe, expect, it } from 'vitest';
import { BODY_DRAG, CQC, JUICE, MOVEMENT, SECURITY } from '../config.js';
import { cameraView, createCamera, updateCameraShake } from '../core/camera.js';
import { makeGuard, makePlayer, makeWorld, STEP } from '../test/fixtures.js';
import { createDoors } from './doorSystem.js';
import { updateGuards } from './guardAI.js';
import { setGuardTarget } from './guardAwareness.js';
import { barrelRecoil, consumeHitstop, createJuice, updateJuice, updateKnockbacks } from './juiceSystem.js';
import { createLevelManager } from './levelManager.js';
import { fireShot, tryTakedown, updateBullets, updateKoStaggers, updatePlayer } from './playerSystem.js';
import { createSecurity, updateSecurity } from './securitySystem.js';

const viewport = { width: 1200, height: 800 };
const straight = () => 0.5;
const east = { x: 1, y: 0, tilt: 1, silent: false };
const move = (world, movement = east, dt = STEP) =>
  updatePlayer(world, { movement, aiming: false, aim: { kind: 'auto' } }, dt);
const cameraMount = { x: 0, y: 0, minAngle: 0, maxAngle: 0 };

describe('combat feedback', () => {
  it('holds a lethal impact for 50ms while shake and the flash clock keep running', () => {
    const guard = makeGuard({ x: 100 });
    const player = makePlayer({ focus: 1 });
    const wall = { x: 121, y: -50, w: 12, h: 100 };
    const camera = createCamera(player, viewport);
    const world = makeWorld({ player, guards: [guard], walls: [wall], camera });
    fireShot(world, 0, straight);
    updateBullets(world, 0.2);
    expect(world.guards).toHaveLength(1);
    expect(guard).toMatchObject({
      x: 100, hitFlashTimer: 0.06, knockback: { vx: 240, vy: 0 }, koTimer: JUICE.koStagger,
    });
    expect(world.bodies ?? []).toHaveLength(0);
    expect(world.juice.hitstopTimer).toBe(0.05);
    const initialShake = cameraView(camera, false);
    for (let i = 0; i < 6; i++) {
      expect(consumeHitstop(world, STEP)).toBe(true);
      updateJuice(world, STEP);
      updateCameraShake(camera, STEP);
    }
    expect(consumeHitstop(world, STEP)).toBe(false);
    expect(camera.time).toBeCloseTo(0.05);
    expect(cameraView(camera, false)).not.toEqual(initialShake);
    expect(cameraView(camera, true)).toEqual({ x: camera.x, y: camera.y, zoom: camera.zoom });
    expect(guard.x).toBe(100);
    expect(guard.hitFlashTimer).toBeCloseTo(0.01);
    updateKoStaggers(world, JUICE.koStagger);
    const [body] = world.bodies;
    expect(world.guards).toHaveLength(0);
    expect(body).toMatchObject({
      x: 100, knockback: { vx: 240, vy: 0 }, lethal: true,
    });
    for (let i = 0; i < 120; i++) updateKnockbacks(world, STEP);
    expect(body.x).toBeCloseTo(wall.x - BODY_DRAG.radius);
    expect(body.knockback).toBeNull();
    updateJuice(world, JUICE.hitFlashDuration);
    expect(body.hitFlashTimer).toBe(0);
  });

  it('applies the bullet direction to a grazed guard, even when it differs from player facing', () => {
    const guard = makeGuard({ x: 0, y: 100 });
    const world = makeWorld({ guards: [guard] });
    fireShot(world, Math.PI / 2, straight);
    world.player.angle = 0;
    updateBullets(world, 0.2);
    expect(guard.hitFlashTimer).toBe(JUICE.hitFlashDuration);
    expect(guard.knockback.vx).toBeCloseTo(0);
    expect(guard.knockback.vy).toBeCloseTo(240);
    updateKnockbacks(world, STEP);
    expect(guard.y).toBeCloseTo(102);
    expect(guard.knockback.vy).toBeLessThan(240);
    expect(world.guards).toContain(guard);
  });

  it('pauses on a mounted camera and emits a directional burst without moving its mount', () => {
    const security = createSecurity([{ ...cameraMount, x: 100 }]);
    const world = makeWorld({ security });
    fireShot(world, 0, straight);
    updateBullets(world, 0.2);
    expect(world.juice.hitstopTimer).toBe(JUICE.hitstopDuration);
    expect(security.cameras[0]).toMatchObject({ disabled: true, x: 100, hitFlashTimer: 0.06 });
    expect(world.juice.sparks).toHaveLength(JUICE.sparks.count);
    expect(world.juice.sparks.every(spark => spark.x < 91 && spark.vx < 0)).toBe(true);
  });

  it('pauses on a bullseye and leaves other bullets at their pre-hit positions', () => {
    const target = { x: 100, y: 0, radius: 12 };
    const world = makeWorld({ targets: [target] });
    fireShot(world, Math.PI / 2, straight);
    world.player.fireCooldown = 0;
    fireShot(world, 0, straight);
    updateBullets(world, 0.2);
    expect(target).toMatchObject({ destroyed: true, hitFlashTimer: 0.06 });
    expect(world.juice.hitstopTimer).toBe(JUICE.hitstopDuration);
    expect(world.bullets).toMatchObject([{ x: 0, y: 0 }]);
  });

  it.each(['wall', 'closed door'])('spawns outward sparks but no hitstop on a %s', material => {
    const rect = { x: 60, y: -45, w: 8, h: 90 };
    const world = makeWorld(material === 'wall' ? { walls: [rect] } : { doors: createDoors([rect]) });
    fireShot(world, 0, straight);
    updateBullets(world, 0.15);
    expect(world.bullets).toHaveLength(0);
    expect(world.juice.hitstopTimer).toBe(0);
    expect(world.juice.sparks.length).toBeGreaterThan(0);
    expect(world.juice.sparks.every(spark => spark.x < rect.x && spark.vx < 0)).toBe(true);
  });

  it('pauses only when a takedown lands and never produces gun effects', () => {
    const guard = makeGuard({ x: 36 });
    const world = makeWorld({ guards: [guard] });
    expect(tryTakedown(world)).toBe(true);
    move(world, east, CQC.duration / 2);
    expect(world.juice).toBeUndefined();
    move(world, east, CQC.duration / 2);
    expect(world.juice).toMatchObject({ hitstopTimer: 0.05, muzzle: null, casings: [], sparks: [] });
    expect(world.bodies).toMatchObject([{ lethal: false, hitFlashTimer: 0.06 }]);
  });
});

describe('last-known position', () => {
  it.each(['SUSPICIOUS', 'ALERT'])('pins the last visible pose from a %s guard until search begins', state => {
    const guard = makeGuard({ state, suspicion: state === 'ALERT' ? 1 : 0.4 });
    const player = makePlayer({ x: 115, y: 3, angle: -0.75 });
    const world = makeWorld({ player, guards: [guard], juice: createJuice() });
    updateGuards(world, STEP);
    expect(world.juice.lkpGhost).toBeNull();
    // The guard loses tracking behind a corner, not at the player's new pose.
    world.walls.push({ x: 50, y: 28, w: 130, h: 16 });
    Object.assign(player, { x: 130, y: 86, angle: 2 });
    updateGuards(world, STEP);
    expect(world.juice.lkpGhost).toMatchObject({
      x: 115, y: 3, angle: -0.75, alert: state === 'ALERT', fading: false,
    });
    for (let i = 0; i < 500 && !world.juice.lkpGhost.fading; i++) {
      updateJuice(world, STEP);
      updateGuards(world, STEP);
    }
    expect(guard).toMatchObject({ x: 115, y: 3 });
    expect(world.juice.lkpGhost.fading).toBe(true);
    updateJuice(world, JUICE.ghost.fadeDuration);
    expect(world.juice.lkpGhost).toBeNull();
  });

  it('does not spawn for a patrol glance and fades early when no guard is searching', () => {
    const guard = makeGuard();
    const player = makePlayer({ x: 120 });
    const world = makeWorld({ player, guards: [guard], juice: createJuice() });
    updateGuards(world, STEP);
    player.y = 150;
    updateGuards(world, STEP);
    expect(world.juice.lkpGhost).toBeNull();
    player.y = 0;
    guard.angle = 0;
    guard.state = 'ALERT';
    updateGuards(world, STEP);
    player.y = 150;
    updateGuards(world, STEP);
    expect(world.juice.lkpGhost).not.toBeNull();
    guard.state = 'PATROL';
    updateJuice(world, JUICE.ghost.fadeDuration);
    expect(world.juice.lkpGhost).toBeNull();
  });

  it('hands off the camera’s last sighting on loss without overriding a newer guard lead', () => {
    const dispatched = makeGuard({ x: -110 });
    const redirected = makeGuard({ x: -130 });
    const player = makePlayer({ x: 100 });
    const world = makeWorld({ player, guards: [dispatched, redirected], security: createSecurity([cameraMount]) });
    updateSecurity(world, SECURITY.camera.detectionTime);
    setGuardTarget(redirected, { x: -25, y: 10 }, 'player');
    Object.assign(player, { x: 118, y: 5, angle: 0.45 });
    updateSecurity(world, STEP);
    expect(dispatched.target.x).toBe(100);
    Object.assign(player, { x: -150, y: 60, angle: 2 });
    updateSecurity(world, STEP);
    expect(world.juice.lkpGhost).toMatchObject({ x: 118, y: 5, angle: 0.45, alert: true });
    expect(dispatched.target).toEqual({ x: 118, y: 5, kind: 'dispatch' });
    expect(redirected.target).toEqual({ x: -25, y: 10, kind: 'player' });
  });

  it('gives a camera-only sighting time to read before fading as the camera cools', () => {
    const player = makePlayer({ x: 100, angle: 1 });
    const world = makeWorld({ player, security: createSecurity([cameraMount]) });
    updateSecurity(world, 0.2);
    player.y = 100;
    updateSecurity(world, STEP);
    updateJuice(world, STEP);
    expect(world.juice.lkpGhost).toMatchObject({ x: 100, y: 0, angle: 1, alert: false, fading: false });
    updateSecurity(world, 1);
    updateJuice(world, JUICE.ghost.fadeDuration);
    expect(world.juice.lkpGhost).toBeNull();
  });
});

describe('weapon and movement details', () => {
  it('gives each live shot its muzzle profile, a 5px kick, and an ejecting, settling casing', () => {
    const world = makeWorld();
    fireShot(world, 0, straight);
    const suppressed = world.juice.muzzle;
    expect(suppressed.color).toBe('#a5f3fc');
    expect(barrelRecoil(world.juice)).toBe(5);
    expect(world.camera.kickX).toBeLessThan(0);
    expect(world.camera.kickY).toBeCloseTo(0);
    const [casing] = world.juice.casings;
    const { x, y } = casing;
    updateJuice(world, STEP);
    expect(casing.x).toBeGreaterThan(x);
    expect(casing.y).toBeGreaterThan(y);
    expect(casing.angle).not.toBe(0);
    expect(casing.height).toBeGreaterThan(0);
    expect(barrelRecoil(world.juice)).toBeLessThan(5);
    for (let i = 0; i < 120; i++) updateJuice(world, STEP);
    expect(world.juice.muzzle).toBeNull();
    expect(barrelRecoil(world.juice)).toBe(0);
    expect(casing).toMatchObject({ flight: 0, height: 0, bounces: 0 });
    const settled = { ...casing };
    updateJuice(world, 1);
    expect(casing).toEqual(settled);

    Object.assign(world.player, { suppressed: false, fireCooldown: 0 });
    fireShot(world, 0, straight);
    expect(world.juice.muzzle.color).toBe('#fbbf24');
    expect(world.juice.muzzle.length).toBeGreaterThan(suppressed.length);
    Object.assign(world.player, { ammo: 0, fireCooldown: 0 });
    expect(fireShot(world, 0, straight)).toBe('dry');
    expect(world.juice.casings).toHaveLength(2);
  });

  it('caps brass at 60 and clears all feedback when replaying a compromised level', () => {
    const levels = createLevelManager(viewport, { storage: { getItem: () => null } });
    const { world } = levels;
    fireShot(world, 0, straight);
    const [first] = world.juice.casings;
    for (let i = 0; i < 60; i++) {
      Object.assign(world.player, { ammo: 1, fireCooldown: 0 });
      fireShot(world, 0, straight);
    }
    expect(world.juice.casings).toHaveLength(60);
    expect(world.juice.casings).not.toContain(first);
    Object.assign(world.juice, { lkpGhost: { x: 12, y: 15 }, dust: [{}], sparks: [{}], hitstopTimer: 0.05 });
    world.mission.phase = 'COMPROMISED';
    levels.replay();
    expect(levels.world).not.toBe(world);
    expect(levels.world.mission.phase).not.toBe('COMPROMISED');
    expect(levels.world.juice).toEqual(createJuice());
    expect(levels.world.bullets).toHaveLength(0);
  });

  it('only emits faint, short-lived heel puffs at running speeds', () => {
    const world = makeWorld({ juice: createJuice() });
    for (let i = 0; i < 120; i++) move(world, { ...east, silent: true });
    expect(world.player.speed).toBe(MOVEMENT.silentWalkCap);
    expect(world.juice.dust).toHaveLength(0);
    for (let i = 0; i < 60 && !world.juice.dust.length; i++) move(world);
    expect(world.player.speed).toBeGreaterThan(MOVEMENT.silentWalkCap);
    expect(world.juice.dust[0].x).toBeLessThan(world.player.x);
    updateJuice(world, JUICE.dust.duration);
    expect(world.juice.dust).toHaveLength(0);
  });
});
