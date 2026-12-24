import {
  AdditiveBlending, BoxGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, OctahedronGeometry, RingGeometry, Sprite, SpriteMaterial, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CQC, DISTRACTION, GUARD, JUICE } from '../config.js';
import { clamp } from '../core/math.js';
import { KEY_COLORS } from '../systems/doorSystem.js';
import { isLocked } from '../systems/playerSystem.js';
import { FACING_RING_SEGMENTS, FACING_RING_THICKNESS, facingRingRadius, facingRingStyle, facingRingTip } from './facingRing.js';
import { createHumanoidMesh, updateHumanoidAnimation } from './humanoidFactory.js';
import { placeOnGround, UNIT, yawFromHeading } from './tacticalCamera.js';

const box = new BoxGeometry();
const bevel = new RoundedBoxGeometry(1, 1, 1, 2, 0.13);
const disk = new CylinderGeometry(0.5, 0.5, 1, 32);
const diamond = new OctahedronGeometry(1);
const pillarGeometry = new CylinderGeometry(0.17, 0.5, 1, 8, 1, true);
const flareGeometry = new ConeGeometry(1, 1, 5);
flareGeometry.rotateZ(-Math.PI / 2); // ConeGeometry points +y; every model here faces local +x.
const flareForward = new Vector3(1, 0, 0);
const metal = new MeshStandardMaterial({ color: 0x33394c, roughness: 0.42, metalness: 0.48 });
const flash = new MeshBasicMaterial({ color: 0xfff3e5 });
const brass = new MeshStandardMaterial({
  color: 0xd1a461, roughness: 0.44, metalness: 0.42, emissive: 0x382919, emissiveIntensity: 0.42,
});
const red = new MeshStandardMaterial({ color: 0xc03040, roughness: 0.68, emissive: 0x5d0e1a, emissiveIntensity: 0.34 });
const white = new MeshStandardMaterial({ color: 0xe7dce1, roughness: 0.65, emissive: 0x626677, emissiveIntensity: 0.31 });
const tracer = glow(0xffe6a4, 2.1);
const detectorMetal = new MeshStandardMaterial({
  color: 0x8fa0b3, metalness: 0.62, roughness: 0.34, emissive: 0x1d3344, emissiveIntensity: 0.4,
});
const detectorLamp = new MeshStandardMaterial({
  color: 0x1a2230, metalness: 0.2, roughness: 0.4, emissive: 0x67e8f9, emissiveIntensity: 1.15,
});
const sharedMaterials = new Set([metal, flash, brass, red, white, tracer, detectorMetal, detectorLamp]);

function glow(color, intensity) {
  return new MeshStandardMaterial({ color: 0x171a22, roughness: 0.46, metalness: 0.12, emissive: color, emissiveIntensity: intensity });
}

function haloOptions(map, color, opacity) {
  return { map, color, opacity, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false };
}

function part(parent, geometry, material, x, y, z, width, height, depth) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(width, height, depth);
  mesh.receiveShadow = !material.isMeshBasicMaterial;
  parent.add(mesh);
  return mesh;
}

function pool(scene, build) {
  const items = [];
  let used = 0;
  return {
    take() {
      if (used === items.length) {
        const item = build();
        // Capture owned materials before sync swaps any meshes to hit-flash materials.
        item.ownedMaterials = new Set();
        item.node.traverse(({ material }) => {
          if (material && !sharedMaterials.has(material)) item.ownedMaterials.add(material);
        });
        items.push(item);
        scene.add(item.node);
      }
      const item = items[used++];
      item.node.visible = true;
      return item;
    },
    finish() {
      for (let i = used; i < items.length && items[i].node.visible; i++) items[i].node.visible = false;
      used = 0;
    },
    reset() {
      for (const { node, ownedMaterials } of items) {
        scene.remove(node);
        for (const material of ownedMaterials) material.dispose();
      }
      items.length = used = 0;
    },
  };
}

function meshPool(scene, geometry, materialFactory) {
  return pool(scene, () => {
    const material = materialFactory();
    return { node: new Mesh(geometry, material), material };
  });
}

function paintGeometry(geometry) {
  const vertices = geometry.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), y = vertices.getY(i);
    if (x === 0 && y === 0) continue;
    const angle = Math.atan2(y, x);
    const tip = facingRingTip(angle);
    vertices.setXY(i, x + Math.cos(angle) * tip, y + Math.sin(angle) * tip);
  }
  return geometry.rotateX(-Math.PI / 2);
}

function makeFacingRing(scene) {
  const node = new Group();
  const innerRadius = 1 - FACING_RING_THICKNESS;
  const paint = () => new MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, toneMapped: false });
  const outline = new Mesh(paintGeometry(new RingGeometry(innerRadius, 1, FACING_RING_SEGMENTS)), paint());
  const fill = new Mesh(paintGeometry(new CircleGeometry(innerRadius, FACING_RING_SEGMENTS)), paint());
  outline.name = 'player facing ring';
  fill.name = 'player facing paint';
  fill.renderOrder = outline.renderOrder = 1;
  node.add(fill, outline);
  scene.add(node);
  return { node, outline, fill };
}

function makeMarker(glowMap) {
  const node = new Group();
  const frame = new Group();
  const pillar = new Group();
  const rim = glow(0x72d9ff, 2.0);
  const core = glow(0xbdeeff, 2.7);
  const beam = glow(0x72d9ff, 2.2);
  const halo = new MeshBasicMaterial({
    color: 0x72d9ff, transparent: true, opacity: 0.33, depthWrite: false, blending: AdditiveBlending,
  });
  part(pillar, diamond, beam, 0, 0.69, 0, 0.047, 0.63, 0.047);
  part(pillar, pillarGeometry, halo, 0, 0.69, 0, 0.24, 1.26, 0.24);
  for (const offset of [-0.285, 0.285]) {
    part(frame, box, rim, 0, 0, offset, 0.612, 0.036, 0.035);
    part(frame, box, rim, offset, 0, 0, 0.035, 0.036, 0.57);
  }
  part(frame, diamond, core, 0, 0, 0, 0.15, 0.14, 0.15);
  const diamondHalo = new Sprite(new SpriteMaterial(haloOptions(glowMap, 0x72d9ff, 0.66)));
  diamondHalo.scale.setScalar(0.67);
  frame.add(diamondHalo);
  node.add(frame, pillar);
  return { node, frame, rim, core, pillar, beam, halo, diamondHalo };
}

function makeDevice() {
  const node = new Group();
  const gimbal = new Group();
  const lamp = glow(0x76d9ff, 1.55);
  const housing = part(node, bevel, metal, 0, 0.18, 0, 0.22, 0.28, 0.22);
  part(gimbal, bevel, metal, 0, 0.34, 0, 0.5, 0.22, 0.34);
  const led = part(gimbal, bevel, lamp, 0.208, 0.40, 0, 0.125, 0.065, 0.175);
  node.add(gimbal);
  return { node, gimbal, housing, lamp, led };
}

function makeTarget() {
  const node = new Group();
  const rings = [1, 0.84, 0.62, 0.41, 0.20].map((r, i) =>
    part(node, disk, i % 2 ? red : white, 0, 0.07 + i * 0.016, 0, r, 0.12, r));
  return { node, rings };
}

function detectorCenter(det) {
  return { x: (det.x ?? 0) + (det.w ?? 0) / 2, y: (det.y ?? 0) + (det.h ?? 0) / 2 };
}

function makeDetectorArch(det) {
  const node = new Group();
  node.name = `Metal detector: ${det.id ?? ''}`;
  const w = det.w ?? 24, h = det.h ?? 24;
  const center = detectorCenter(det);
  placeOnGround(node, center);
  const alongX = w >= h;
  const span = Math.max(w, h) * UNIT;
  const depth = Math.max(0.08, Math.min(w, h) * UNIT);
  const post = 0.08;
  const height = 1.5;
  const inset = span / 2 - post / 2;
  if (alongX) {
    part(node, box, detectorMetal, -inset, height / 2, 0, post, height, depth);
    part(node, box, detectorMetal, inset, height / 2, 0, post, height, depth);
    part(node, box, detectorMetal, 0, height, 0, span, 0.08, depth);
    part(node, box, detectorLamp, 0, height - 0.06, 0, span * 0.42, 0.04, depth * 0.45);
  } else {
    part(node, box, detectorMetal, 0, height / 2, -inset, depth, height, post);
    part(node, box, detectorMetal, 0, height / 2, inset, depth, height, post);
    part(node, box, detectorMetal, 0, height, 0, depth, 0.08, span);
    part(node, box, detectorLamp, 0, height - 0.06, 0, depth * 0.45, 0.04, span * 0.42);
  }
  node.userData.point = center;
  return node;
}

function makeDroppedWeaponMesh() {
  const node = new Group();
  node.name = 'Dropped weapon';
  part(node, bevel, metal, 0, 0.035, 0, 0.22, 0.04, 0.07);
  part(node, box, brass, 0.03, 0.052, 0, 0.15, 0.028, 0.048);
  part(node, box, metal, -0.07, 0.028, 0.02, 0.05, 0.05, 0.04);
  return node;
}

function actorSpeed(actor) {
  if (Number.isFinite(actor?.speed)) return actor.speed;
  return Math.hypot(actor?.vx ?? 0, actor?.vy ?? 0);
}

function vipFleeing(vip) {
  const state = `${vip?.state ?? ''}`.toLowerCase();
  return state === 'flee' || state === 'fleeing';
}

function isVipBody(world, body) {
  const vip = world.vip;
  if (!vip || !body) return false;
  if (body.sourceVip || body.role === 'vip' || (vip.id != null && body.id === vip.id)) return true;
  return vip.state === 'dead' && !body.sourceGuard &&
    Math.hypot((body.x ?? 0) - (vip.x ?? 0), (body.y ?? 0) - (vip.y ?? 0)) < 8;
}

function updateFacingRing({ node, outline, fill }, player) {
  placeOnGround(node, player, 0.012);
  node.rotation.y = yawFromHeading(player.angle);
  node.scale.setScalar(facingRingRadius(player) * UNIT);
  const style = facingRingStyle(isLocked(player));
  outline.material.opacity = style.outline;
  fill.material.opacity = style.fill;
  node.visible = !player.lunge;
}

export function createEntities3D(scene, glowMap) {
  const facingRing = makeFacingRing(scene);
  const guardRigs = new Map();
  const hostageRigs = new Map();
  const fixtureRoot = new Group();
  scene.add(fixtureRoot);
  const droppedWeapon = makeDroppedWeaponMesh();
  scene.add(droppedWeapon);
  droppedWeapon.visible = false;
  const muzzleWorld = new Vector3(), muzzleDirection = new Vector3(), peekLocal = new Vector3();
  const markers = pool(scene, () => makeMarker(glowMap));
  const devices = pool(scene, makeDevice), targets = pool(scene, makeTarget);
  const casings = meshPool(scene, bevel, () => brass);
  const bullets = meshPool(scene, box, () => tracer);
  const sparks = meshPool(scene, box, () => glow(0xff8c62, 2.8));
  const flare = meshPool(scene, flareGeometry, () => glow(0xffcd94, 4));
  const pools = [markers, devices, targets, casings, bullets, sparks, flare];
  const tint = new Color();
  let worldRef, playerRig, vipRig, previousMuzzle, previousRecoil, bursts = [], hitFlashes = new WeakMap();
  let detectorNodes = [], detectorListRef;

  function getGuardRig(guard) {
    let rig = guardRigs.get(guard);
    if (!rig) {
      rig = createHumanoidMesh({ role: 'guard', palette: guard.rank === 'LIEUTENANT' ? { trim: 0xb78393 } : undefined });
      guardRigs.set(guard, rig);
      scene.add(rig);
    }
    return rig;
  }

  function getHostageRig(hostage) {
    const key = hostage.id ?? hostage;
    let rig = hostageRigs.get(key);
    if (!rig) {
      rig = createHumanoidMesh({ role: 'hostage' });
      hostageRigs.set(key, rig);
      scene.add(rig);
    }
    return rig;
  }

  function disposeCivilianRigs() {
    for (const rig of hostageRigs.values()) {
      scene.remove(rig);
      rig.dispose();
    }
    hostageRigs.clear();
    if (vipRig) {
      scene.remove(vipRig);
      vipRig.dispose();
      vipRig = null;
    }
  }

  function rebuildFixtures(world) {
    for (const node of detectorNodes) fixtureRoot.remove(node);
    detectorNodes = (world.metalDetectors ?? []).filter(det => det && Number.isFinite(det.x) && Number.isFinite(det.y))
      .map(det => {
        const node = makeDetectorArch(det);
        node.userData.det = det;
        fixtureRoot.add(node);
        return node;
      });
  }

  function placeActor(rig, actor) {
    placeOnGround(rig, actor);
    rig.rotation.y = yawFromHeading(actor.angle ?? 0);
  }

  function marker(point, color, time, size, lift, landmark) {
    const item = markers.take();
    placeOnGround(item.node, point);
    item.frame.position.y = lift + Math.sin(time * 2.5) * 0.075;
    item.frame.rotation.set(Math.sin(time * 0.9) * 0.24, Math.PI / 4 + time * 0.44, 0);
    item.frame.scale.setScalar(size);
    item.rim.emissive.set(color);
    item.core.emissive.copy(tint.set(color).lerp(white.color, 0.48));
    item.diamondHalo.material.color.set(color);
    item.pillar.visible = landmark === 'KEYCARD';
    if (item.pillar.visible) {
      item.pillar.scale.setScalar(landmark === 'INTEL' ? 1 : 0.7);
      item.beam.emissive.set(color);
      item.halo.color.set(color);
    }
  }

  function drawSpark(point, i, variant, fade, reducedMotion) {
    const { node, material } = sparks.take();
    placeOnGround(node, point, 0.17 + (reducedMotion ? 0 : Math.sin(Math.PI * fade) * (0.32 + variant * 0.20)));
    node.rotation.set(i + fade * 4, variant + fade * 6, i * 0.6);
    node.scale.setScalar((0.045 + fade * 0.06) * (variant ? 0.63 : 1));
    material.emissive.set(variant ? '#ff6b5c' : '#ffb17a');
    material.emissiveIntensity = 3.65 * fade;
  }

  function targetBursts(world, now, contains, reducedMotion) {
    // Surface/camera impacts already have particle data. Other shot impacts
    // publish a hit flash; use its rising edge for renderer-local target FX.
    for (const entity of [...(world.guards ?? []), ...(world.targets ?? []), ...(world.bodies ?? []).filter(body => body.lethal),
      ...(world.vip && world.vip.state !== 'dead' ? [world.vip] : [])]) {
      const flash = entity.hitFlashTimer ?? 0;
      const previous = hitFlashes.get(entity) ?? 0;
      if (flash > previous && contains(entity)) {
        const { x, y } = entity;
        const back = Math.atan2(world.player.y - y, world.player.x - x);
        bursts.push({ x, y, back, start: now });
      }
      hitFlashes.set(entity, flash);
    }
    bursts = bursts.filter(burst => now - burst.start < JUICE.sparks.duration * 1000);
    for (const { x, y, start, back } of bursts) {
      const age = (now - start) / 1000;
      const fade = 1 - age / JUICE.sparks.duration;
      for (let i = 0; i < 12; i++) {
        const heading = back + (i / 11 - 0.5) * 2.45;
        const offset = 4 + age * (65 + (i * 43) % 70);
        const point = { x: x + Math.cos(heading) * offset, y: y + Math.sin(heading) * offset };
        if (contains(point)) drawSpark(point, i, i % 2, fade, reducedMotion);
      }
    }
  }

  function sync(world, options, visibleGuards, dt) {
    if (world !== worldRef) {
      worldRef = world;
      for (const group of pools) group.reset();
      for (const rig of guardRigs.values()) {
        scene.remove(rig);
        rig.dispose();
      }
      guardRigs.clear();
      disposeCivilianRigs();
      detectorListRef = world.metalDetectors;
      rebuildFixtures(world);
      if (playerRig) {
        scene.remove(playerRig);
        playerRig.dispose();
      }
      playerRig = createHumanoidMesh({ role: 'player', hasSuppressor: world.player.suppressed });
      scene.add(playerRig);
      previousMuzzle = undefined;
      previousRecoil = 0;
      bursts = [];
      hitFlashes = new WeakMap();
    }
    if (world.metalDetectors !== detectorListRef) {
      detectorListRef = world.metalDetectors;
      rebuildFixtures(world);
    }
    const { contains, aiming, peeking, origin, reducedMotion, now } = options;
    const { player, mission, juice } = world;
    const time = reducedMotion ? 0 : mission.elapsed;
    const gunReady = aiming && !world.cqcCandidate && !player.lunge;
    const shot = (!!juice.muzzle && juice.muzzle !== previousMuzzle) || juice.recoilTimer > previousRecoil;
    previousMuzzle = juice.muzzle;
    previousRecoil = juice.recoilTimer;
    placeActor(playerRig, player);
    playerRig.setSuppressor(player.suppressed);
    if (peeking) {
      playerRig.worldToLocal(peekLocal.set(origin.x * UNIT, 0, origin.y * UNIT));
      peekLocal.divideScalar(Math.max(0.10, peekLocal.length()));
    }
    updateHumanoidAnimation(playerRig, {
      vx: player.vx, vy: player.vy,
      isAiming: gunReady, shot, isInShadow: player.isInShadow, isPeeking: peeking,
      peekSide: peekLocal.z, peekForward: peekLocal.x,
      takedown: player.lunge ? Math.max(0.01, player.lunge.elapsed / CQC.duration) : 0, reducedMotion,
    }, dt);
    updateFacingRing(facingRing, player);
    playerRig.setSuppressor(player.armed === false ? false : player.suppressed);
    if (player.armed === false) playerRig.weaponGroup.visible = false;

    for (const rig of hostageRigs.values()) rig.visible = false;
    for (const hostage of world.hostages ?? []) {
      if (!hostage || !Number.isFinite(hostage.x) || !Number.isFinite(hostage.y)) continue;
      const visible = contains(hostage);
      const key = hostage.id ?? hostage;
      if (!visible && !hostageRigs.has(key)) continue;
      const rig = getHostageRig(hostage);
      rig.visible = visible;
      if (!visible) continue;
      placeActor(rig, hostage);
      updateHumanoidAnimation(rig, {
        vx: hostage.vx, vy: hostage.vy, speed: actorSpeed(hostage),
        isInShadow: hostage.isInShadow, reducedMotion,
      }, dt);
    }

    const vip = world.vip;
    const vipDead = !vip || vip.state === 'dead';
    if (vipRig) vipRig.visible = false;
    if (vip && !vipDead && Number.isFinite(vip.x) && Number.isFinite(vip.y) && contains(vip)) {
      if (!vipRig) {
        vipRig = createHumanoidMesh({ role: 'vip' });
        scene.add(vipRig);
      }
      vipRig.visible = true;
      placeActor(vipRig, vip);
      const speed = actorSpeed(vip);
      updateHumanoidAnimation(vipRig, {
        vx: vip.vx, vy: vip.vy, speed,
        runBlend: vipFleeing(vip) ? 1 : 0,
        isHit: vip.hitFlashTimer > 0, reducedMotion,
      }, dt);
    }

    for (const node of detectorNodes) {
      node.visible = contains(node.userData.point);
    }
    const dropped = world.droppedWeapon;
    droppedWeapon.visible = !!(dropped && Number.isFinite(dropped.x) && Number.isFinite(dropped.y) && contains(dropped));
    if (droppedWeapon.visible) {
      placeOnGround(droppedWeapon, dropped, 0.02);
      droppedWeapon.rotation.y = yawFromHeading(dropped.angle ?? 0.4);
    }

    for (const rig of guardRigs.values()) rig.visible = false;
    for (const guard of visibleGuards) {
      const rig = getGuardRig(guard);
      rig.visible = true;
      placeActor(rig, guard);
      const speed = guard.pace;
      const isStunned = guard.stun > 0 || player.lunge?.guard === guard;
      const staggering = guard.koTimer > 0;
      updateHumanoidAnimation(rig, {
        speed, runBlend: (speed - GUARD.patrolSpeed) / (GUARD.pursuitSpeed - GUARD.patrolSpeed),
        isStunned: isStunned || staggering, staggering, aiState: guard.state, isHit: guard.hitFlashTimer > 0,
        isAiming: !isStunned && !staggering && guard.state === 'ALERT' && speed < 8, reducedMotion,
      }, dt);
    }
    for (const body of world.bodies ?? []) {
      if (isVipBody(world, body)) {
        const visible = contains(body);
        if (!visible && !vipRig) continue;
        if (!vipRig) {
          vipRig = createHumanoidMesh({ role: 'vip' });
          scene.add(vipRig);
        }
        vipRig.visible = visible;
        if (!visible) continue;
        placeActor(vipRig, body);
        updateHumanoidAnimation(vipRig, {
          isDead: body.lethal !== false, unconscious: body.lethal === false,
          isHit: body.hitFlashTimer > 0, isInShadow: body.isInShadow, reducedMotion,
        }, body.hitFlashTimer > 0 ? dt : 1);
        continue;
      }
      const key = body.sourceGuard ?? body;
      const visible = contains(body);
      const existing = guardRigs.has(key);
      if (!visible && !existing) continue;
      const rig = getGuardRig(key);
      rig.visible = visible;
      placeActor(rig, body);
      // Body x/y/angle already ease behind the player and respect walls in the simulation.
      updateHumanoidAnimation(rig, {
        isDead: body.lethal, unconscious: !body.lethal, isBeingDragged: body === player.draggedBody,
        isHit: body.hitFlashTimer > 0, isInShadow: body.isInShadow, reducedMotion,
      }, existing || body.hitFlashTimer > 0 ? dt : 1);
    }
    if (!world.tutorial || world.tutorial.extractionReady) for (const objective of mission.objectives) {
      if (objective.desk || objective.completed || objective.requires.some(id => !mission.completed.has(id)) ||
          !contains(objective)) continue;
      marker(objective, '#78d9ff', time, 1, 0.48, objective.type);
    }
    for (const card of world.keycards) {
      if (contains(card)) marker(card, KEY_COLORS[card.color] ?? '#78d9ff', time, 0.61, 0.29, 'KEYCARD');
    }
    for (const coin of world.coins) {
      if (!contains(coin)) continue;
      const arc = Math.sin(Math.PI * (1 - coin.remaining / DISTRACTION.flightTime));
      marker(coin, '#ffd580', time + (reducedMotion ? 0 : arc), 0.36, 0.18 + (reducedMotion ? 0 : arc * 0.23));
    }
    for (const device of world.security.cameras) {
      if (!contains(device)) continue;
      const item = devices.take();
      placeOnGround(item.node, device);
      item.node.rotation.y = 0;
      item.gimbal.rotation.y = yawFromHeading(device.angle);
      item.housing.material = device.hitFlashTimer > 0 ? flash : metal;
      item.lamp.emissive.set(device.disabled ? '#394158' :
        device.suspicion >= 1 ? '#ff7684' : device.suspicion > 0 ? '#ffd180' : '#74dfff');
      const blink = reducedMotion || device.disabled ? 1 : 0.35 + 0.65 * (Math.sin(time * 7.5) > 0 ? 1 : 0.15);
      item.lamp.emissiveIntensity = (device.disabled ? 0.4 : 1.55) * blink;
    }
    for (const target of world.targets) {
      if ((!target.destroyed || target.hitFlashTimer > 0) && contains(target)) {
        const item = targets.take();
        placeOnGround(item.node, target);
        item.node.scale.set(target.radius * UNIT * 2, 1, target.radius * UNIT * 2);
        item.rings.forEach((mesh, i) => { mesh.material = target.hitFlashTimer > 0 ? flash : i % 2 ? red : white; });
      }
    }
    for (const casing of juice.casings) {
      if (!contains(casing)) continue;
      const { node } = casings.take();
      placeOnGround(node, casing, 0.047 + (reducedMotion ? 0 : casing.height * UNIT));
      node.scale.set(0.15, 0.07, 0.065);
      node.rotation.y = yawFromHeading(casing.angle);
    }
    for (const bullet of world.bullets) {
      if (!contains(bullet)) continue;
      const { node } = bullets.take();
      placeOnGround(node, bullet, 0.235);
      node.rotation.y = yawFromHeading(Math.atan2(bullet.vy, bullet.vx));
      node.scale.set((bullet.lethal ? JUICE.tracerLength : JUICE.tracerLength * 0.72) * UNIT, 0.035, 0.03);
    }
    for (let i = 0; i < juice.sparks.length; i++) {
      const spark = juice.sparks[i];
      if (!contains(spark)) continue;
      const fade = clamp(spark.life / JUICE.sparks.duration, 0, 1);
      // Two decorative cubes per simulated spark: twelve per gameplay impact.
      for (let j = 0; j < 2; j++) {
        const drift = j * (1 - fade) * 0.027;
        const point = { x: spark.x - spark.vy * drift, y: spark.y + spark.vx * drift };
        if (contains(point)) drawSpark(point, i, j, fade, reducedMotion);
      }
    }
    targetBursts(world, now, contains, reducedMotion);
    if (juice.muzzle && contains(juice.muzzle)) {
      const muzzle = juice.muzzle;
      playerRig.muzzle.getWorldPosition(muzzleWorld);
      muzzleDirection.setFromMatrixColumn(playerRig.muzzle.matrixWorld, 2).normalize();
      for (let i = 0; i < 2; i++) {
        const { node, material } = flare.take();
        const length = muzzle.length * (i ? 0.62 : 1);
        node.position.copy(muzzleWorld).addScaledVector(muzzleDirection, length * UNIT / 2);
        node.quaternion.setFromUnitVectors(flareForward, muzzleDirection);
        node.scale.set(length * UNIT, muzzle.width * UNIT * 0.75, muzzle.width * UNIT * (i ? 0.45 : 1));
        material.emissive.set(i ? '#fff1db' : muzzle.color);
        material.emissiveIntensity = (i ? 4.5 : 2.6) * (0.35 + muzzle.life / muzzle.duration);
      }
    }
    for (const group of pools) group.finish();
  }

  return { sync };
}
