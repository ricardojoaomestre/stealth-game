import { describe, expect, it, vi } from 'vitest';
import { makeGuard, makeWorld, STEP } from '../test/fixtures.js';
import { createDoors } from './doorSystem.js';
import { createLighting } from './lightingSystem.js';
import { createMission, updateMission } from './missionSystem.js';
import { contextualActions, interactContext } from './playerSystem.js';
import { createSecurity } from './securitySystem.js';

const terminal = { id: 'terminal', type: 'SABOTAGE', label: 'Terminal', x: 8, y: 0, holdTime: 2 };
const intel = { id: 'intel', type: 'INTEL', label: 'Intel', x: 0, y: 0, holdTime: 2 };
const worldWith = overrides => makeWorld({ mission: createMission([], { x: 500, y: 0 }), ...overrides });

describe('contextual action selection', () => {
  it('resolves all overlapping candidates in order and lets C perform only the second action', () => {
    const world = worldWith({
      guards: [makeGuard({ x: 36 })],
      bodies: [{ x: 10, y: 0 }],
      doors: createDoors([{ x: -40, y: -20, w: 12, h: 40 }]),
      ...createLighting([{ id: 'bulb', x: 0, y: 16, radius: 48 }],
        [{ id: 'switch', x: 30, y: -12, targetLightIds: ['bulb'] }]),
      security: createSecurity([], [{ x: 20, y: 0 }]),
      mission: createMission([{ ...terminal, y: -37 }, { ...intel, y: 37 }], { x: 500, y: 0 }),
    });
    expect([...contextualActions(world)].map(action => action.label))
      .toEqual(['TAKEDOWN', 'SABOTAGE', 'HACK', 'OPEN', 'COLLECT', 'LIGHT', 'DRAG']);
    expect(interactContext(world, false, true)).toBe(true);
    expect(world.security.sabotage.panel).toBe(world.security.panels[0]);
    expect(world.player.lunge).toBeNull();
    expect(interactContext(world, false)).toBe(true);
    expect(world.player.lunge.guard).toBe(world.guards[0]);
    expect([...contextualActions(world)]).toEqual([]);
  });

  it('never promotes a lone target to C and lets a locked door give feedback without hiding a usable action', () => {
    const world = worldWith({
      doors: createDoors([{ x: 30, y: -20, w: 12, h: 40, locked: true }]),
      audio: { playLockedBuzz: vi.fn() },
    });
    expect([...contextualActions(world)].map(action => action.label)).toEqual(['LOCKED']);
    expect(interactContext(world, false, true)).toBe(false);
    expect(interactContext(world)).toBe(true);
    expect(world.audio.playLockedBuzz).toHaveBeenCalledOnce();
    world.audio.playLockedBuzz.mockClear();
    world.bodies = [{ x: 10, y: 0 }];
    expect([...contextualActions(world)].map(action => action.label)).toEqual(['DRAG', 'LOCKED']);
    expect(interactContext(world, false, true)).toBe(true);
    expect(world.audio.playLockedBuzz).toHaveBeenCalledOnce();
    expect(world.doors[0].isOpen).toBe(false);
    expect(world.player.draggedBody).toBeUndefined();
  });

  it('lets the touch action drag a body that is preventing a doorway from closing', () => {
    const body = { x: 38, y: 0 };
    const world = worldWith({
      bodies: [body], doors: createDoors([{ x: 32, y: -20, w: 12, h: 40, isOpen: true }]),
    });
    expect([...contextualActions(world)].map(action => action.label)).toEqual(['DRAG', 'CLOSE']);
    expect(interactContext(world, false)).toBe(true);
    expect(world.player.draggedBody).toBe(body);
    expect(world.doors[0].isOpen).toBe(true);
  });

  it('starts the shown objective even if another objective is closer', () => {
    const world = worldWith({ mission: createMission([terminal, intel], { x: 500, y: 0 }) });
    expect([...contextualActions(world, true)].map(action => action.label)).toEqual([]);
    expect(interactContext(world, false)).toBe(true);
    updateMission(world, STEP);
    expect(world.mission.objectives.map(objective => objective.progress)).toEqual([STEP, 0]);
  });

  it('allows the secondary action to select the second target of the same type', () => {
    const world = worldWith({ mission: createMission([
      terminal, { ...terminal, id: 'alternate', x: 16 },
    ], { x: 500, y: 0 }) });
    expect(interactContext(world, false, true)).toBe(true);
    updateMission(world, STEP);
    expect(world.mission.objectives.map(objective => objective.progress)).toEqual([0, STEP]);
  });
});
