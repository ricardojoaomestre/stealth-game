import { BODY_DRAG, DOOR, GUARD, LOOP, MOVEMENT } from '../config.js';
import { circleAabb, clamp, hasLineOfSight, isCirclePathClear } from '../core/math.js';
import { emitSound } from './acoustics.js';

export const KEY_COLORS = { YELLOW: '#fde047', RED: '#fb7185', CYAN: '#67e8f9' };

export const doorCenter = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });
const leaves = new WeakMap();
const verticalDoor = door => door.hinge === 'top' || (door.hinge == null && door.h > door.w);
const doorSwing = door => door.swing ?? Number(door.isOpen);
const doorClosing = door => !door.isOpen && doorSwing(door) > 0 && doorSwing(door) < 1;
// Default +1 keeps the authored hinge swing: vertical doors open toward +x,
// horizontal doors toward +y. Player opens flip this away from their side.
const doorOpenSide = door => door.openSide < 0 ? -1 : 1;

function doorGeometry(door) {
  let geometry = leaves.get(door);
  if (geometry) return geometry;
  const { x, y, w, h } = door;
  const vertical = verticalDoor(door);
  const opening = vertical ? w : h;
  const length = vertical ? h : w;
  const thickness = Math.min(DOOR.thickness, opening);
  const halfOpening = opening / 2;
  const halfThickness = thickness / 2;
  const inset = halfOpening - halfThickness;
  // Keep the authored rect as the wall opening and the original hinge at the
  // opening center. The leaf is thinner than that opening and centered on the
  // same pin, so a 60×12 leaf still swaps to 12×60 while a 24 px wall gets a
  // 12 px panel.
  geometry = {
    x: x + halfOpening, y: y + halfOpening,
    closedAngle: vertical ? Math.PI / 2 : 0, turn: vertical ? -Math.PI / 2 : Math.PI / 2,
    box: { x: -halfOpening, y: -halfThickness, w: length, h: thickness },
    closed: vertical ? { x: x + inset, y, w: thickness, h: length } : { x, y: y + inset, w: length, h: thickness },
    open: vertical ? { x, y: y + inset, w: length, h: thickness } : { x: x + inset, y, w: thickness, h: length },
    reverseOpen: vertical
      ? { x: x + w - length, y: y + inset, w: length, h: thickness }
      : { x: x + inset, y: y + h - length, w: thickness, h: length },
  };
  leaves.set(door, geometry);
  return geometry;
}

export function doorLeafPose(door, swing = doorSwing(door)) {
  const { x, y, box, closedAngle, turn } = doorGeometry(door);
  return { x, y, box, angle: closedAngle + swing * turn * doorOpenSide(door) };
}

export const doorFootprint = door => {
  const geometry = doorGeometry(door);
  if (!door.isOpen) return geometry.closed;
  return doorOpenSide(door) < 0 ? geometry.reverseOpen : geometry.open;
};

function movingDoorLeaf(door, swing = doorSwing(door)) {
  if (swing === 0) return doorGeometry(door).closed;
  if (swing === 1) {
    const geometry = doorGeometry(door);
    return doorOpenSide(door) < 0 ? geometry.reverseOpen : geometry.open;
  }
  const { x, y, box, angle } = doorLeafPose(door, swing);
  return { collisionFrame: { x, y, box, cos: Math.cos(angle), sin: Math.sin(angle) } };
}

const collectObstacles = (world, leaves) => leaves.length ? [...world.walls, ...leaves] : world.walls;
export const solidObstacles = world => collectObstacles(world, (world.doors ?? []).map(doorFootprint));
export const movementObstacles = world => collectObstacles(world, [
  ...(world.doors ?? []).map(door => movingDoorLeaf(door)), ...(world.mission?.deskColliders ?? []),
]);
// Closing leaves keep swinging through the player so the character is not
// dragged back. Fully open and fully closed doors stay solid.
export const playerMovementObstacles = world => collectObstacles(world, [
  ...(world.doors ?? []).filter(door => !doorClosing(door)).map(door => movingDoorLeaf(door)),
  ...(world.mission?.deskColliders ?? []),
]);

const canGuardOpen = (world, guard, door) => !door.manualOnly && (!door.locked ||
  (door.keyColor && (world.security?.alarmActive === true || guard?.state === 'ALERT')));
export const guardObstacles = (world, guard) => collectObstacles(world, [
  ...(world.doors ?? []).filter(door => door.isOpen || !canGuardOpen(world, guard, door)).map(doorFootprint),
  ...(world.mission?.deskColliders ?? []),
]);

export function createDoors(doors = []) {
  return doors.map(spec => ({
    isOpen: false, locked: false, keyColor: null, unlockedByPlayer: false, ...spec,
    swing: spec.isOpen ? 1 : 0, openSide: 1, playerOpened: false, openedBy: null, closeIn: DOOR.closeDelay,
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
    const vertical = verticalDoor(door);
    // At a jamb, aim just inside the aperture so a ray ending exactly on
    // the connected wall doesn't incorrectly hide the door interaction.
    const rayX = vertical ? closestX : clamp(closestX, door.x + 0.1, door.x + door.w - 0.1);
    const rayY = vertical ? clamp(closestY, door.y + 0.1, door.y + door.h - 0.1) : closestY;
    if (distance > nearest || (accepts && !accepts(door)) || !hasLineOfSight(player.x, player.y, rayX, rayY,
      obstacles.filter(wall => wall !== doorFootprint(door)))) continue;
    best = door;
    nearest = distance;
  }
  return best;
}

const temporaryKeycardAccess = door => !!(door.openedBy && door.keyColor && !door.unlockedByPlayer);

export function doorAction(world, door) {
  if (temporaryKeycardAccess(door) && world.player.keycards?.has(door.keyColor)) return 'UNLOCK';
  if (door.isOpen) return 'CLOSE';
  if (!door.locked) return 'OPEN';
  return world.player.keycards?.has(door.keyColor) ? 'UNLOCK' : 'LOCKED';
}

function doorwayOccupied({ player, guards, bodies = [], hostages = [], vip }, door) {
  return circleAabb(player.x, player.y, player.radius, door) ||
    (player.lunge && !isCirclePathClear(player.x, player.y, player.lunge.x, player.lunge.y, player.radius, [door])) ||
    guards.some(guard => circleAabb(guard.x, guard.y, GUARD.radius, door)) ||
    bodies.some(body => circleAabb(body.x, body.y, BODY_DRAG.radius, door)) ||
    hostages.some(hostage => circleAabb(hostage.x, hostage.y, hostage.radius ?? 14, door)) ||
    (vip && vip.state !== 'dead' && circleAabb(vip.x, vip.y, vip.radius ?? GUARD.radius, door));
}

function closeDoor(door) {
  if (temporaryKeycardAccess(door)) door.locked = true;
  door.isOpen = false;
  door.openedBy = null;
}

function doorwaySide(door, point) {
  const center = doorCenter(door);
  return Math.sign(verticalDoor(door) ? point.x - center.x : point.y - center.y);
}

function withinSwingReach(door, actor) {
  const { x, y, box } = doorGeometry(door);
  const sweepRadius = Math.hypot(box.x + box.w, box.h / 2);
  return Math.hypot(actor.x - x, actor.y - y) <= sweepRadius + GUARD.radius + 3;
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
  if (action === 'CLOSE') closeDoor(door);
  else {
    if (action === 'UNLOCK') door.unlockedByPlayer = true;
    door.locked = false;
    // Choose the far side only from a shut leaf so a mid-close reopen keeps
    // the same arc instead of jumping the panel across the doorway.
    if (doorSwing(door) === 0) door.openSide = -(doorwaySide(door, world.player) || -1);
    door.isOpen = door.playerOpened = true;
    door.openedBy = null;
  }
  if (loud) {
    const { x, y } = doorCenter(door);
    emitSound(world, x, y, DOOR.noiseRadius, 'door');
  }
  world.audio?.playDoor(door.isOpen, loud);
  return true;
}

// Navigation plans through operable doors. Movement waits for the physical
// panel to swing clear, or replans if an endpoint slab blocks the route.
export function clearGuardDoorway(world, guard, x, y, goal) {
  const clear = obstacle => isCirclePathClear(guard.x, guard.y, x, y, GUARD.radius, [obstacle]);
  let waiting = false;
  for (const door of world.doors ?? []) {
    const approaching = !door.isOpen && withinSwingReach(door, guard) &&
      !isCirclePathClear(guard.x, guard.y, goal.x, goal.y, GUARD.radius, [door]);
    if (!door.isOpen && (approaching || !clear(door))) {
      if (!canGuardOpen(world, guard, door)) return 'blocked';
      door.isOpen = true;
      door.locked = false;
      door.openedBy = guard;
      door.openSide = 1;
      door.approachSide = doorwaySide(door, guard);
      door.closeIn = temporaryKeycardAccess(door) ? DOOR.keycardCloseDelay : DOOR.closeDelay;
      world.audio?.playDoor(true, false);
    }
    if (door.isOpen && door.openedBy === guard && door.swing < 1) {
      waiting = true;
      continue;
    }
    if (!clear(movingDoorLeaf(door))) {
      if (door.swing === Number(door.isOpen)) return 'blocked';
      waiting = true;
    }
  }
  return waiting ? 'waiting' : 'clear';
}

export function dropKeycard(world, { x, y, carriesKey }) {
  if (carriesKey) (world.keycards ??= []).push({ x, y, color: carriesKey });
}

function advanceSwing(world, door, dt) {
  const target = Number(door.isOpen);
  const start = door.swing ?? target;
  if (start === target) return;
  const end = Math.abs(target - start) <= dt / DOOR.swingTime + 1e-9 ? target :
    start + Math.sign(target - start) * dt / DOOR.swingTime;
  const steps = Math.max(1, Math.ceil(Math.abs(end - start) * DOOR.swingTime / LOOP.step - 1e-9));
  const { player } = world;
  const closing = !door.isOpen;
  const actors = [
    ...(closing ? [] : [[player, player.radius]]),
    ...world.guards.map(guard => [guard, GUARD.radius]),
    ...(world.bodies ?? []).filter(body => !(closing && body === player.draggedBody))
      .map(body => [body, BODY_DRAG.radius]),
  ];
  const obstacles = [...world.walls, ...(world.mission?.deskColliders ?? []),
    ...(world.doors ?? []).filter(other => other !== door).map(other => movingDoorLeaf(other))];
  for (let i = 1; i <= steps; i++) {
    const swing = i === steps ? end : start + (end - start) * (i / steps);
    const leaf = movingDoorLeaf(door, swing);
    const pushes = [];
    for (const [actor, radius] of actors) {
      if (actor === player && player.lunge &&
          !isCirclePathClear(actor.x, actor.y, player.lunge.x, player.lunge.y, radius, [leaf])) return;
      const hit = circleAabb(actor.x, actor.y, radius, leaf);
      if (!hit) continue;
      const x = actor.x + hit.nx * hit.depth, y = actor.y + hit.ny * hit.depth;
      // The panel may nudge an actor out of its arc, but must stop before it
      // would pin them against another solid or push them through it.
      if (!isCirclePathClear(actor.x, actor.y, x, y, radius, obstacles)) return;
      pushes.push([actor, x, y]);
    }
    for (const [actor, x, y] of pushes) Object.assign(actor, { x, y });
    door.swing = swing;
  }
}

function closingArcOccupied({ player, guards, bodies = [] }, door) {
  const steps = Math.ceil(DOOR.swingTime / LOOP.step);
  for (let i = 1; i < steps; i++) {
    const leaf = movingDoorLeaf(door, i / steps);
    if (circleAabb(player.x, player.y, player.radius, leaf) ||
        guards.some(guard => circleAabb(guard.x, guard.y, GUARD.radius, leaf)) ||
        bodies.some(body => circleAabb(body.x, body.y, BODY_DRAG.radius, leaf))) return true;
  }
  return false;
}

export function updateDoors(world, dt) {
  for (const door of world.doors ?? []) {
    if (door.isOpen && door.openedBy && !door.stayOpen) {
      const opener = door.openedBy;
      const guardApproaching = opener.pace > 0 && world.guards.includes(opener) &&
        doorwaySide(door, opener) === door.approachSide && withinSwingReach(door, opener);
      if (temporaryKeycardAccess(door)) {
        if (guardApproaching || world.guards.some(guard => circleAabb(guard.x, guard.y, GUARD.radius, door))) {
          door.closeIn = DOOR.keycardCloseDelay;
        } else {
          door.closeIn = Math.max(0, door.closeIn - dt);
          if (door.closeIn <= 1e-9 && !doorwayOccupied(world, door) && !closingArcOccupied(world, door)) {
            closeDoor(door);
            world.audio?.playDoor(false, false);
          }
        }
      } else if (guardApproaching || (opener.state !== 'PATROL' && world.guards.includes(opener)) ||
          doorwayOccupied(world, door)) {
        door.closeIn = DOOR.closeDelay;
      } else if ((door.closeIn -= dt) <= 1e-9 && !closingArcOccupied(world, door)) {
        closeDoor(door);
      }
    }
    advanceSwing(world, door, dt);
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

export function drawDoors(ctx, doors) {
  for (const door of doors) {
    const { x, y, w, h, locked, keyColor } = door;
    const pose = doorLeafPose(door);
    const leaf = pose.box;
    ctx.save();
    ctx.strokeStyle = '#52525b';
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
    ctx.translate(pose.x, pose.y);
    ctx.rotate(pose.angle);
    ctx.fillStyle = '#272d37';
    ctx.strokeStyle = KEY_COLORS[keyColor] ?? '#7c90a5';
    ctx.fillRect(leaf.x, leaf.y, leaf.w, leaf.h);
    ctx.strokeRect(leaf.x, leaf.y, leaf.w, leaf.h);
    ctx.fillStyle = locked ? ctx.strokeStyle : '#a1a1aa';
    ctx.fillRect(leaf.x + leaf.w - 13, -3, 5, 6);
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
