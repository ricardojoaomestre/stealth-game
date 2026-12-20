import { BODY_DRAG, DOOR, GUARD, MOVEMENT } from '../config.js';
import { circleAabb, clamp, hasLineOfSight, isCirclePathClear } from '../core/math.js';
import { emitSound } from './acoustics.js';

export const KEY_COLORS = { YELLOW: '#fde047', RED: '#fb7185', CYAN: '#67e8f9' };

export const doorCenter = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });
export const solidObstacles = ({ walls, doors }) =>
  doors?.length ? [...walls, ...doors.filter(door => !door.isOpen)] : walls;
export const guardObstacles = ({ walls, doors }) =>
  doors?.length ? [...walls, ...doors.filter(door => !door.isOpen && (door.locked || door.manualOnly))] : walls;

export function createDoors(doors = []) {
  return doors.map(spec => ({
    isOpen: false, locked: false, keyColor: null, ...spec,
    swing: spec.isOpen ? 1 : 0, playerOpened: false, openedBy: null, closeIn: DOOR.closeDelay,
  }));
}

export function doorCandidate(world, accepts) {
  const { player } = world;
  if (player.lunge) return null;
  const obstacles = solidObstacles(world);
  let best = null, nearest = DOOR.reach;
  for (const door of world.doors ?? []) {
    if (door.stayOpen && door.isOpen) continue;
    const closestX = clamp(player.x, door.x, door.x + door.w);
    const closestY = clamp(player.y, door.y, door.y + door.h);
    const distance = Math.hypot(player.x - closestX, player.y - closestY);
    if (distance > nearest || (accepts && !accepts(door)) || !hasLineOfSight(player.x, player.y, closestX, closestY,
      obstacles.filter(wall => wall !== door))) continue;
    best = door;
    nearest = distance;
  }
  return best;
}

export function doorAction(world, door) {
  if (door.isOpen) return 'CLOSE';
  if (!door.locked) return 'OPEN';
  return world.player.keycards?.has(door.keyColor) ? 'UNLOCK' : 'LOCKED';
}

function doorwayOccupied({ player, guards, bodies = [] }, door) {
  return circleAabb(player.x, player.y, player.radius, door) ||
    (player.lunge && !isCirclePathClear(player.x, player.y, player.lunge.x, player.lunge.y, player.radius, [door])) ||
    guards.some(guard => circleAabb(guard.x, guard.y, GUARD.radius, door)) ||
    bodies.some(body => circleAabb(body.x, body.y, BODY_DRAG.radius, door));
}

export function canOperateDoor(world, door, action = doorAction(world, door)) {
  if (action === 'LOCKED') return false;
  if (action === 'CLOSE') return !door.stayOpen && !doorwayOccupied(world, door);
  return action !== 'OPEN' || !door.quietOnly || world.player.speed <= MOVEMENT.silentWalkCap;
}

// Return true for a consumed interaction, even if the door cannot move.
export function interactDoor(world, door = doorCandidate(world)) {
  if (!door || world.player.lunge) return false;
  const action = doorAction(world, door);
  const loud = world.player.speed > MOVEMENT.silentWalkCap;
  if (action === 'LOCKED') {
    world.audio?.playLockedBuzz();
    return true;
  }
  if (!canOperateDoor(world, door, action)) return true;
  door.locked = false;
  door.isOpen = action !== 'CLOSE';
  door.openedBy = null;
  if (door.isOpen) door.playerOpened = true;
  if (loud) {
    const { x, y } = doorCenter(door);
    emitSound(world, x, y, DOOR.noiseRadius, 'door');
  }
  world.audio?.playDoor(door.isOpen, loud);
  return true;
}

// Navigation plans through ordinary doors, but movement still has to open them.
export function clearGuardDoorway(world, guard, x, y) {
  for (const door of world.doors ?? []) {
    if (door.isOpen || isCirclePathClear(guard.x, guard.y, x, y, GUARD.radius, [door])) continue;
    if (door.locked || door.manualOnly) return false;
    door.isOpen = true;
    door.openedBy = guard;
    door.closeIn = DOOR.closeDelay;
  }
  return true;
}

export function dropKeycard(world, { x, y, carriesKey }) {
  if (carriesKey) (world.keycards ??= []).push({ x, y, color: carriesKey });
}

export function updateDoors(world, dt) {
  for (const door of world.doors ?? []) {
    if (door.isOpen && door.openedBy) {
      if (door.openedBy.state !== 'PATROL' && world.guards.includes(door.openedBy) || doorwayOccupied(world, door)) {
        door.closeIn = DOOR.closeDelay;
      } else if ((door.closeIn -= dt) <= 1e-9) {
        door.isOpen = false;
        door.openedBy = null;
      }
    }
    door.swing = clamp((door.swing ?? 0) + (door.isOpen ? dt : -dt) / DOOR.swingTime, 0, 1);
  }

  const { player, keycards } = world;
  if (!keycards?.length || player.lunge) return;
  const walls = solidObstacles(world);
  for (let i = keycards.length - 1; i >= 0; i--) {
    const card = keycards[i];
    if (Math.hypot(player.x - card.x, player.y - card.y) > DOOR.pickupRadius ||
        !hasLineOfSight(player.x, player.y, card.x, card.y, walls)) continue;
    (player.keycards ??= new Set()).add(card.color);
    keycards.splice(i, 1);
    world.audio?.playKeyPickup();
  }
}

export function drawDoors(ctx, doors, reducedMotion) {
  for (const door of doors) {
    const { x, y, w, h, hinge, isOpen, locked, keyColor } = door;
    const vertical = hinge === 'top';
    const swing = reducedMotion ? Number(isOpen) : door.swing;
    const eased = swing * swing * (3 - 2 * swing);
    const length = vertical ? h : w;
    const thickness = vertical ? w : h;
    ctx.save();
    ctx.strokeStyle = '#52525b';
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
    ctx.translate(x + (vertical ? w / 2 : 0), y + (vertical ? 0 : h / 2));
    ctx.rotate((vertical ? 1 - eased : eased) * Math.PI / 2);
    ctx.fillStyle = '#272d37';
    ctx.strokeStyle = KEY_COLORS[keyColor] ?? '#7c90a5';
    ctx.fillRect(0, -thickness / 2, length, thickness);
    ctx.strokeRect(0, -thickness / 2, length, thickness);
    ctx.fillStyle = locked ? ctx.strokeStyle : '#a1a1aa';
    ctx.fillRect(length - 13, -3, 5, 6);
    ctx.restore();
  }
}

export function drawKeycards(ctx, keycards, visible) {
  for (const card of keycards) {
    if (!visible(card)) continue;
    ctx.fillStyle = KEY_COLORS[card.color];
    ctx.fillRect(card.x - 8, card.y - 5, 16, 10);
    ctx.fillStyle = '#18181b';
    ctx.fillRect(card.x - 5, card.y - 2, 4, 4);
  }
}
