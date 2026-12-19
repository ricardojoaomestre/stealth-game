import { describe, expect, it, vi } from 'vitest';
import { CQC, DISTRACTION, MOVEMENT, SECURITY, SOUND, WEAPON } from '../config.js';
import { makeGuard, makePlayer, makeWorld, STEP } from '../test/fixtures.js';
import { emitSound, updateFootsteps } from './acoustics.js';
import { throwCoin, updateDistractions } from './distractions.js';
import { createDoors, interactDoor, updateDoors } from './doorSystem.js';
import { updateGuards } from './guardAI.js';
import { createMission, updateMission } from './missionSystem.js';
import { fireShot, reload, tryTakedown, updateBullets, updatePlayer } from './playerSystem.js';
import { createSecurity, startSabotage, updateSecurity } from './securitySystem.js';

const view = { x: 0, y: 0, zoom: 1 };
const aim = { kind: 'angle', angle: 0 };
const makeAudio = (...methods) => Object.fromEntries(methods.map(method => [method, vi.fn()]));

describe('gameplay SFX hooks', () => {
  it('only plays footsteps at the existing running cadence and cues guard state transitions once', () => {
    const audio = makeAudio('playFootstep', 'playGuardSuspicious', 'playGuardAlert');
    const guard = makeGuard({ x: -70, angle: Math.PI });
    const world = makeWorld({ audio, guards: [guard] });
    world.player.speed = MOVEMENT.silentWalkCap;
    updateFootsteps(world, STEP);
    expect(audio.playFootstep).not.toHaveBeenCalled();
    expect(world.ripples).toHaveLength(0);
    world.player.speed = MOVEMENT.maxRunSpeed;
    updateFootsteps(world, STEP);
    updateFootsteps(world, STEP);
    expect(audio.playFootstep).toHaveBeenCalledExactlyOnceWith(true);
    expect(audio.playGuardSuspicious).toHaveBeenCalledOnce();
    expect(guard.state).toBe('SUSPICIOUS');
    emitSound(world, 0, 0, WEAPON.loud.sound, 'loud');
    emitSound(world, 0, 0, WEAPON.loud.sound, 'loud');
    updateGuards(world, STEP);
    expect(audio.playGuardAlert).toHaveBeenCalledOnce();
    expect(guard.state).toBe('ALERT');
  });

  it('plays shots, dry clicks, valid reloads, and only valid bullseye hits', () => {
    const audio = makeAudio('playGunshot', 'playDryFire', 'playReload', 'playTargetHit');
    const target = { x: 110, y: 0, radius: 12, requiresSuppressor: true };
    const world = makeWorld({ audio, targets: [target], player: makePlayer({ suppressed: false, ammo: 2 }) });
    const { player } = world;
    fireShot(world, 0, () => 0.5);
    fireShot(world, 0, () => 0.5); // Cooldown.
    updateBullets(world, 0.25);
    expect(audio.playTargetHit).not.toHaveBeenCalled();
    player.suppressed = true;
    player.fireCooldown = 0;
    fireShot(world, 0, () => 0.5);
    updateBullets(world, 0.25);
    expect(audio.playTargetHit).toHaveBeenCalledOnce();
    expect(audio.playGunshot.mock.calls).toEqual([[false], [true]]);
    player.fireCooldown = 0;
    fireShot(world, 0);
    fireShot(world, 0);
    expect(audio.playDryFire).toHaveBeenCalledOnce();
    reload(world);
    reload(world);
    expect(audio.playReload).toHaveBeenCalledOnce();
  });

  it('cues coin tosses, landings, takedown impacts, and the actual key pickup', () => {
    const audio = makeAudio('playCoinToss', 'playCoinLand', 'playTakedown', 'playKeyPickup');
    const world = makeWorld({ audio, player: makePlayer({ coins: 1 }) });
    throwCoin(world, aim, view);
    throwCoin(world, aim, view);
    expect(audio.playCoinToss).toHaveBeenCalledOnce();
    updateDistractions(world, DISTRACTION.flightTime - STEP);
    expect(audio.playCoinLand).not.toHaveBeenCalled();
    updateDistractions(world, STEP);
    updateDistractions(world, STEP);
    expect(audio.playCoinLand).toHaveBeenCalledOnce();

    world.guards.push(makeGuard({ x: 38, carriesKey: 'YELLOW' }));
    expect(tryTakedown(world)).toBe(true);
    expect(audio.playTakedown).not.toHaveBeenCalled();
    updatePlayer(world, {}, CQC.duration);
    expect(audio.playTakedown).toHaveBeenCalledOnce();
    updateDoors(world, STEP);
    updateDoors(world, STEP);
    expect(audio.playKeyPickup).toHaveBeenCalledOnce();
  });

  it('distinguishes blocked, quiet, and loud door interactions without adding guard noise', () => {
    const audio = makeAudio('playLockedBuzz', 'playDoor');
    const doors = createDoors([{ x: 35, y: -30, w: 12, h: 60, locked: true, keyColor: 'RED' }]);
    const world = makeWorld({ audio, doors });
    expect(interactDoor(world)).toBe(true);
    expect(doors[0].isOpen).toBe(false);
    expect(audio.playLockedBuzz).toHaveBeenCalledOnce();
    expect(world.ripples).toHaveLength(0);
    world.player.keycards = new Set(['RED']);
    interactDoor(world);
    expect(audio.playDoor).toHaveBeenLastCalledWith(true, false);
    expect(world.ripples).toHaveLength(0);
    world.player.speed = SOUND.stepThreshold + 1;
    interactDoor(world);
    expect(audio.playDoor).toHaveBeenLastCalledWith(false, true);
    expect(world.ripples).toHaveLength(1);
  });

  it('chimes only for completed camera controls, alarm sabotage, and hack objectives', () => {
    const audio = makeAudio('playPanelInteract');
    const camera = { id: 'camera', x: -300, y: 0, minAngle: 0, maxAngle: 0 };
    const security = createSecurity([camera], [{ x: 30, y: 0, linkedCameraId: camera.id }, { x: 0, y: 0 }]);
    const terminal = { id: 'hack', type: 'SABOTAGE', x: 0, y: 0, holdTime: 1 };
    const mission = createMission([terminal], { x: 500, y: 0 });
    const world = makeWorld({ audio, security, mission, player: makePlayer({ x: 30 }) });
    expect(startSabotage(world)).toBe(true);
    expect(audio.playPanelInteract).toHaveBeenCalledOnce();
    world.player.x = 0;
    expect(startSabotage(world)).toBe(true);
    updateSecurity(world, SECURITY.panel.sabotageTime - STEP);
    expect(audio.playPanelInteract).toHaveBeenCalledOnce();
    updateSecurity(world, STEP);
    updateSecurity(world, STEP);
    expect(audio.playPanelInteract).toHaveBeenCalledTimes(2);
    updateMission(world, terminal.holdTime);
    updateMission(world, STEP);
    expect(audio.playPanelInteract).toHaveBeenCalledTimes(3);
  });
});
