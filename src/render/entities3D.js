import {
  AdditiveBlending, BoxGeometry, Color, ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, OctahedronGeometry, PlaneGeometry, Sprite, SpriteMaterial, TorusGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { DISTRACTION, JUICE, MOVEMENT } from '../config.js';
import { clamp, segmentAabbTime } from '../core/math.js';
import { KEY_COLORS } from '../systems/doorSystem.js';
import { barrelRecoil, muzzleDistance } from '../systems/juiceSystem.js';
import { isLocked } from '../systems/playerSystem.js';
import { placeOnGround, UNIT, yawFromHeading } from './tacticalCamera.js';

const box = new BoxGeometry();
const bevel = new RoundedBoxGeometry(1, 1, 1, 2, 0.13);
const disk = new CylinderGeometry(0.5, 0.5, 1, 32);
const plane = new PlaneGeometry();
const angled = new CylinderGeometry(0.38, 0.5, 1, 6);
const diamond = new OctahedronGeometry(1);
const pillarGeometry = new CylinderGeometry(0.17, 0.5, 1, 8, 1, true);
const flareGeometry = new ConeGeometry(1, 1, 5);
flareGeometry.rotateZ(-Math.PI / 2); // ConeGeometry points +y; every model here faces local +x.
const arcGeometry = new TorusGeometry(0.32, 0.023, 6, 24, 1.94);
const metal = new MeshStandardMaterial({ color: 0x33394c, roughness: 0.42, metalness: 0.48 });
const chassis = new MeshStandardMaterial({
  color: 0x222939, roughness: 0.55, metalness: 0.36, emissive: 0x101521, emissiveIntensity: 0.45,
});
const silver = new MeshStandardMaterial({
  color: 0xc3cdd8, metalness: 0.35, roughness: 0.3, emissive: 0x7d91b3, emissiveIntensity: 0.23,
});
const flash = new MeshBasicMaterial({ color: 0xfff3e5 });
const brass = new MeshStandardMaterial({
  color: 0xd1a461, roughness: 0.44, metalness: 0.42, emissive: 0x382919, emissiveIntensity: 0.42,
});
const red = new MeshStandardMaterial({ color: 0xc03040, roughness: 0.68, emissive: 0x5d0e1a, emissiveIntensity: 0.34 });
const white = new MeshStandardMaterial({ color: 0xe7dce1, roughness: 0.65, emissive: 0x626677, emissiveIntensity: 0.31 });
const tracer = glow(0xffe6a4, 2.1);
const sharedMaterials = new Set([metal, chassis, silver, flash, brass, red, white, tracer]);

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

function makePlayer(scene, glowMap) {
  const node = new Group();
  const model = new Group();
  const cockpit = new MeshStandardMaterial({ color: 0x151b29, metalness: 0.48, roughness: 0.24 });
  part(model, disk, chassis, 0, 0.095, 0, 0.77, 0.19, 0.77);
  part(model, disk, silver, 0, 0.19, 0, 0.71, 0.11, 0.71);
  part(model, disk, metal, -0.02, 0.27, 0, 0.54, 0.12, 0.54);
  part(model, disk, cockpit, -0.045, 0.337, 0, 0.39, 0.045, 0.39);
  const nose = part(model, angled, silver, 0.23, 0.215, 0, 0.37, 0.16, 0.42);
  nose.rotation.y = Math.PI / 2;
  const status = glow(0x86eeff, 2.2);
  const arc = part(model, arcGeometry, status, -0.014, 0.255, 0, 1, 1, 1);
  arc.rotation.set(-Math.PI / 2, 0, Math.PI - 1.94 / 2);
  const barrel = part(node, bevel, silver, 0.33, 0.22, 0, 0.39, 0.095, 0.09);
  const laserMaterial = glow(0xff7185, 2.2);
  const laser = part(node, box, laserMaterial, 0, 0.235, 0, 1, 0.03, 0.03);
  const laserHalo = part(laser, plane, new MeshBasicMaterial(haloOptions(glowMap, 0xff7185, 0.46)),
    0, 0.52, 0, 1.08, 3.8, 1);
  laserHalo.rotation.x = -Math.PI / 2;
  const endpoint = part(node, diamond, laserMaterial, 0, 0.235, 0, 0.039, 0.039, 0.039);
  const endpointHalo = new Sprite(new SpriteMaterial(haloOptions(glowMap, 0xff7185, 0.70)));
  endpointHalo.scale.setScalar(5);
  endpoint.add(endpointHalo);
  node.add(model);
  scene.add(node);
  return { node, model, status, barrel, laserMaterial, laser, laserHalo, endpoint, endpointHalo };
}

function makeGuard() {
  const node = new Group();
  const torso = part(node, angled, chassis, -0.04, 0.21, 0, 0.77, 0.39, 0.79);
  torso.rotation.y = Math.PI / 2;
  for (const z of [-0.29, 0.29]) part(node, bevel, metal, -0.08, 0.20, z, 0.49, 0.26, 0.27);
  const helmet = part(node, bevel, metal, 0.13, 0.40, 0, 0.46, 0.23, 0.43);
  const visor = glow(0xffce68, 1.85);
  part(node, bevel, visor, 0.32, 0.49, 0, 0.14, 0.065, 0.31);
  const rank = part(node, box, red, -0.31, 0.33, 0, 0.09, 0.046, 0.19);
  return { node, torso, helmet, visor, rank };
}

function makeBody() {
  const node = new Group();
  const material = new MeshStandardMaterial({
    color: 0x46485a, roughness: 0.73, metalness: 0.14, emissive: 0x242431, emissiveIntensity: 0.58,
  });
  const plate = part(node, bevel, material, 0, 0.105, 0, 0.94, 0.19, 0.49);
  part(node, bevel, chassis, 0.33, 0.12, 0, 0.30, 0.21, 0.38);
  return { node, plate, material };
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

function stridePose(node, actor, time, reducedMotion, aiming = false) {
  const speed = actor.speed ?? actor.pace ?? 0;
  const moving = !reducedMotion && speed > 8;
  const bob = moving ? Math.abs(Math.sin(time * (5.4 + speed * 0.035))) * 0.032 * Math.min(1, speed / 90) : 0;
  node.position.y = bob - (aiming ? 0.05 : 0);
  node.rotation.z = moving ? Math.min(0.11, speed / 980) : 0;
}

function makeTarget() {
  const node = new Group();
  const rings = [1, 0.84, 0.62, 0.41, 0.20].map((r, i) =>
    part(node, disk, i % 2 ? red : white, 0, 0.07 + i * 0.016, 0, r, 0.12, r));
  return { node, rings };
}

function updatePlayerMesh(model, world, aiming, walls, reducedMotion) {
  const { player, juice } = world;
  const heading = yawFromHeading(player.angle);
  const recoil = barrelRecoil(juice);
  placeOnGround(model.node, player);
  model.node.rotation.y = heading;
  stridePose(model.node, player, world.mission?.elapsed ?? 0, reducedMotion, aiming);
  model.status.emissiveIntensity = player.isInShadow ? 0.18 : 3.1;
  model.status.emissive.set(player.isInShadow ? '#42718e' : '#a6f3ff');
  const stretch = reducedMotion ? 0 : JUICE.stretch * Math.min(player.speed / MOVEMENT.maxRunSpeed, 1);
  // Stretch the round hull along world travel, even when the barrel points across the strafe.
  const travel = stretch ? yawFromHeading(Math.atan2(player.vy, player.vx)) - heading : 0;
  const c = Math.cos(travel), s = Math.sin(travel);
  const stretchX = 1 + stretch, stretchZ = 1 / stretchX;
  model.model.matrixAutoUpdate = false;
  const cross = (stretchZ - stretchX) * c * s;
  model.model.matrix.set(
    stretchX * c * c + stretchZ * s * s, 0, cross, 0,
    0, 1, 0, 0,
    cross, 0, stretchX * s * s + stretchZ * c * c, 0,
    0, 0, 0, 1,
  );
  model.model.matrixWorldNeedsUpdate = true;

  const muzzle = muzzleDistance(player) - recoil;
  model.barrel.position.x = (player.radius * 0.55 + muzzle) * UNIT / 2;
  model.barrel.scale.x = (muzzle - player.radius * 0.55) * UNIT;
  const range = player.radius + (aiming ? 63 : 48);
  const tx = player.x + range * Math.cos(player.angle), ty = player.y + range * Math.sin(player.angle);
  let fraction = 1;
  for (const wall of walls) fraction = Math.min(fraction, segmentAabbTime(player.x, player.y, tx, ty, wall));
  const end = range * fraction - 2;
  const focus = player.focus;
  const locked = isLocked(player);
  model.laser.visible = model.endpoint.visible = end > muzzle;
  model.laser.scale.set(Math.max(0, end - muzzle) * UNIT, 0.032 - focus * 0.012, 0.038 - focus * 0.015);
  model.laser.position.x = (muzzle + end) * UNIT / 2;
  model.endpoint.position.x = end * UNIT;
  model.laserMaterial.emissive.set(locked ? '#94faff' : '#ff818e');
  model.laserMaterial.emissiveIntensity = 2.2 + focus * 0.85;
  model.laserHalo.material.color.copy(model.laserMaterial.emissive);
  model.endpointHalo.material.color.copy(model.laserMaterial.emissive);
}

export function createEntities3D(scene, glowMap) {
  const playerModel = makePlayer(scene, glowMap);
  const guards = pool(scene, makeGuard), bodies = pool(scene, makeBody), markers = pool(scene, () => makeMarker(glowMap));
  const devices = pool(scene, makeDevice), targets = pool(scene, makeTarget);
  const casings = meshPool(scene, bevel, () => brass);
  const bullets = meshPool(scene, box, () => tracer);
  const sparks = meshPool(scene, box, () => glow(0xff8c62, 2.8));
  const flare = meshPool(scene, flareGeometry, () => glow(0xffcd94, 4));
  const pools = [guards, bodies, markers, devices, targets, casings, bullets, sparks, flare];
  const tint = new Color();
  let worldRef, bursts = [], hitFlashes = new WeakMap();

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
    for (const entity of [...world.guards, ...world.targets, ...world.bodies.filter(body => body.lethal)]) {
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

  function sync(world, options, visibleGuards) {
    if (world !== worldRef) {
      worldRef = world;
      for (const group of pools) group.reset();
      bursts = [];
      hitFlashes = new WeakMap();
    }
    const { walls, contains, aiming, reducedMotion, now } = options;
    const { player, mission, juice } = world;
    const time = reducedMotion ? 0 : mission.elapsed;
    updatePlayerMesh(playerModel, world, aiming && !world.cqcCandidate && !player.lunge, walls, reducedMotion);
    for (const guard of visibleGuards) {
      const item = guards.take();
      placeOnGround(item.node, guard);
      item.node.rotation.y = yawFromHeading(guard.angle);
      stridePose(item.node, guard, time, reducedMotion);
      const stunned = guard.stun > 0 || player.lunge?.guard === guard;
      const flashing = guard.hitFlashTimer > 0;
      item.torso.material = flashing ? flash : chassis;
      item.helmet.material = flashing ? flash : metal;
      item.visor.emissive.set(stunned ? '#c084fc' : guard.state === 'ALERT' ? '#ff6274' :
        guard.state === 'SUSPICIOUS' ? '#ffe386' : '#ffbd57');
      item.rank.visible = guard.rank === 'LIEUTENANT';
    }
    for (const body of world.bodies) {
      if (!contains(body)) continue;
      const item = bodies.take();
      placeOnGround(item.node, body);
      item.node.rotation.y = yawFromHeading(body.angle);
      item.plate.material = body.hitFlashTimer > 0 ? flash : item.material;
      item.material.color.set(body.isInShadow ? '#3d4356' : body.lethal ? '#75505a' : '#6a627d');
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
      node.scale.set(bullet.lethal ? 0.24 : 0.16, 0.05, 0.055);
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
      for (let i = 0; i < 2; i++) {
        const { node, material } = flare.take();
        const length = muzzle.length * (i ? 0.62 : 1);
        placeOnGround(node, {
          x: muzzle.x + Math.cos(muzzle.angle) * length / 2,
          y: muzzle.y + Math.sin(muzzle.angle) * length / 2,
        }, 0.245);
        node.rotation.y = yawFromHeading(muzzle.angle);
        node.scale.set(length * UNIT, muzzle.width * UNIT * 0.75, muzzle.width * UNIT * (i ? 0.45 : 1));
        material.emissive.set(i ? '#fff1db' : muzzle.color);
        material.emissiveIntensity = (i ? 4.5 : 2.6) * (0.35 + muzzle.life / muzzle.duration);
      }
    }
    for (const group of pools) group.finish();
  }

  return { sync };
}
