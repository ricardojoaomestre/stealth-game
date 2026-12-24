import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MOVEMENT } from '../config.js';

const HIP = 0.42;
const box = new BoxGeometry();
const bevel = new RoundedBoxGeometry(1, 1, 1, 1, 0.10);
const cylinder = new CylinderGeometry(0.5, 0.5, 1, 10).rotateX(Math.PI / 2);
const hitMaterial = new MeshBasicMaterial({ color: 0xfff3e5 });
const accentTemplate = new MeshStandardMaterial({ color: 0x192331, roughness: 0.45 });
const colors = {
  player: { suit: 0x1e293b, armor: 0x26374a, trim: 0x465b70, accent: 0x6ceaff },
  guard: { suit: 0x334155, armor: 0x475569, trim: 0x8897ab, accent: 0xffbd57 },
  hostage: { suit: 0x8a7360, armor: 0xb7a48d, trim: 0xd8c7b0, accent: 0xffd7b0 },
  vip: { suit: 0x1a2230, armor: 0x2a3548, trim: 0xd4af37, accent: 0xffe08a },
};
const civilianRoles = new Set(['hostage', 'vip']);
const guardAccents = { PATROL: 0xffbd57, SUSPICIOUS: 0xffe36b, ALERT: 0xff5066 };
const materials = new Map();

function matte(color) {
  if (!materials.has(color)) materials.set(color, new MeshStandardMaterial({ color, roughness: 0.77, metalness: 0.12 }));
  return materials.get(color);
}

function joint(parent, name, x = 0, y = 0, z = 0) {
  const group = new Group();
  group.name = name;
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}

function part(parent, name, material, x, y, z, w, h, d, geometry = box, shadow = true) {
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  mesh.castShadow = shadow;
  parent.add(mesh);
  return mesh;
}

// The rig works in +z forward (+z × +y = -x right). Mount it on the game's
// +x forward frame: at heading zero the visor points +x and the right arm sits at +z.
export function createHumanoidMesh({ role = 'player', palette = {}, hasSuppressor = role === 'player' } = {}) {
  const guard = role === 'guard';
  const civilian = civilianRoles.has(role);
  const { suit, armor, trim, accent } = { ...(colors[role] ?? colors.player), ...palette };
  const fabric = matte(suit), vest = matte(armor), edge = matte(trim);
  const trousers = matte(0x181c26), boot = matte(0x252c39), metal = matte(0x586579);
  const signal = accentTemplate.clone();
  signal.emissive.set(accent);
  signal.emissiveIntensity = guard ? 1.7 : civilian ? 1.35 : 2.4;

  const root = new Group();
  root.name = `${role} humanoid`;
  const mount = joint(root, 'humanoid frame');
  mount.rotation.y = Math.PI / 2;
  const fallPivot = joint(mount, 'fall pivot');
  const hipsPivot = joint(fallPivot, 'hips pivot', 0, HIP);
  const waist = guard ? 0.34 : 0.30;
  part(hipsPivot, 'pelvis', trousers, 0, 0, 0, waist, 0.13, 0.205, bevel);
  part(hipsPivot, 'belt buckle', edge, 0, 0.015, 0.108, 0.091, 0.054, 0.022, box, false);

  function leg(side, name) {
    const pivot = joint(hipsPivot, `${name} hip`, side * 0.087);
    part(pivot, `${name} trousers`, trousers, 0, -0.159, 0, 0.147, 0.322, 0.151, bevel);
    part(pivot, `${name} boot`, boot, 0, -0.365, 0.028, 0.155, 0.11, 0.213, bevel);
    return pivot;
  }
  const leftLegPivot = leg(1, 'left'), rightLegPivot = leg(-1, 'right');

  const torsoPivot = joint(hipsPivot, 'torso pivot');
  const chest = part(torsoPivot, 'chest', fabric, 0, 0.158, 0, guard ? 0.405 : 0.362, 0.332, 0.235, bevel);
  part(torsoPivot, guard ? 'armor plate' : 'chest harness', vest, 0, 0.19, 0.115,
    guard ? 0.337 : 0.248, 0.207, 0.052, bevel);
  if (guard) {
    part(torsoPivot, 'badge', signal, 0.095, 0.235, 0.144, 0.072, 0.04, 0.013, box, false);
  } else {
    for (const x of [-0.108, 0.108]) {
      part(torsoPivot, 'harness strap', edge, x, 0.205, 0.14, 0.033, 0.224, 0.013, box, false);
    }
    part(torsoPivot, 'back indicator', signal, 0, 0.277, -0.12, 0.267, 0.036, 0.027, bevel, false);
    part(torsoPivot, 'shoulder indicator', signal, 0, 0.326, -0.095, 0.25, 0.013, 0.055, box, false);
  }

  const headPivot = joint(torsoPivot, 'neck pivot', 0, 0.321);
  part(headPivot, 'neck', trousers, 0, 0.022, 0, 0.114, 0.074, 0.118, bevel);
  const helmet = part(headPivot, 'helmet', vest, 0, 0.151, 0, 0.257, 0.232, 0.238, bevel);
  part(headPivot, 'visor rim', boot, 0, 0.165, 0.112, 0.251, 0.090, 0.054, bevel);
  part(headPivot, 'visor slit', guard || role === 'vip' ? signal : edge, 0, 0.17, 0.14, 0.214, 0.041, 0.019, bevel, false);
  part(headPivot, 'visor brow', edge, 0, 0.215, 0.108, 0.223, 0.028, 0.070, bevel, false);

  function arm(side, name) {
    const pivot = joint(torsoPivot, `${name} shoulder`, side * (guard ? 0.238 : 0.216), 0.274);
    pivot.rotation.order = 'YXZ';
    part(pivot, `${name} sleeve`, fabric, 0, -0.123, 0, 0.133, 0.257, 0.131, bevel);
    part(pivot, `${name} shoulder pad`, guard ? edge : vest, side * 0.014, -0.036, 0,
      guard ? 0.150 : 0.131, 0.113, 0.151, bevel);
    part(pivot, `${name} glove`, boot, 0, -0.278, 0, 0.112, 0.124, 0.118, bevel);
    return pivot;
  }
  const leftArmPivot = arm(1, 'left'), rightArmPivot = arm(-1, 'right');
  const grip = joint(rightArmPivot, 'weapon mount', 0, -0.28);
  grip.rotation.x = Math.PI / 2; // The weapon points along the hanging forearm; raising it levels the barrel.
  const weaponAim = joint(grip, 'barrel alignment');
  const weaponGroup = joint(weaponAim, 'pistol');
  part(weaponGroup, 'pistol frame', boot, 0, 0.068, 0.05, 0.09, 0.085, 0.179, bevel);
  part(weaponGroup, 'pistol slide', metal, 0, 0.102, 0.064, 0.095, 0.044, 0.188, bevel);
  part(weaponGroup, 'pistol grip', trousers, 0, 0.019, -0.015, 0.072, 0.1, 0.079, bevel);
  const suppressor = part(weaponGroup, 'suppressor', metal, 0, 0.104, 0.226, 0.082, 0.082, 0.152, cylinder);
  const muzzle = joint(weaponGroup, 'muzzle');

  root.setSuppressor = attached => {
    suppressor.visible = attached && !civilian;
    muzzle.position.set(0, 0.104, attached ? 0.302 : 0.158);
  };
  root.setSuppressor(hasSuppressor);
  if (civilian) weaponGroup.visible = false;
  root.dispose = () => signal.dispose(); // All other GPU resources are shared across levels.
  return Object.assign(root, {
    role, civilian, hipsPivot, fallPivot, torsoPivot, headPivot, leftLegPivot, rightLegPivot, leftArmPivot, rightArmPivot,
    weaponGroup, weaponAim, muzzle, signal, accent, chest, helmet, fabric, vest,
    stridePhase: 0, breathingPhase: 0, recoilOffset: 0,
  });
}

export function updateHumanoidAnimation(rig, state, dt) {
  const {
    vx = 0, vy = 0, speed = Math.hypot(vx, vy),
    runBlend = (speed - MOVEMENT.silentWalkCap) / (MOVEMENT.maxRunSpeed - MOVEMENT.silentWalkCap), isAiming, shot,
    isPeeking, peekSide = 0, peekForward = 0, isDead, unconscious, isBeingDragged,
    isInShadow, aiState, isStunned, staggering, isHit, takedown = 0, reducedMotion,
  } = state;
  const fallen = isDead || unconscious;
  const moving = !fallen && !isPeeking && !takedown && !isStunned && !reducedMotion && speed > 8;
  const blend = 1 - Math.exp(-16 * dt);
  const ease = (value, target) => value + (target - value) * blend;
  const run = Math.min(1, Math.max(0, runBlend));
  if (moving) rig.stridePhase = (rig.stridePhase + dt * (5 + speed * 0.065)) % (Math.PI * 2);
  rig.breathingPhase = (rig.breathingPhase + dt * 2.6) % (Math.PI * 2);
  const step = moving ? Math.sin(rig.stridePhase) * Math.min(1, speed / 45) : 0;
  const swing = step * (0.55 + 0.40 * run);
  const bob = Math.abs(step) * 0.05;
  const breath = moving || fallen || reducedMotion ? 0 : Math.sin(rig.breathingPhase) * 0.008;
  rig.recoilOffset = reducedMotion ? 0 : shot ? 0.12 : rig.recoilOffset * Math.exp(-19 * dt);
  const kick = rig.recoilOffset / 0.12;
  // Briefly keep the gun raised on release-to-fire, including when no Aim input is held.
  const ready = !fallen && !takedown && !isBeingDragged ? (isAiming || shot ? 1 : kick) : 0;
  const grab = fallen ? 0 : Math.sin(Math.PI * Math.min(1, takedown) * 0.85);
  const leanSide = !fallen && isPeeking ? peekSide : 0;
  const leanForward = !fallen && isPeeking ? peekForward : 0;
  const angle = -Math.PI / 2;

  rig.fallPivot.rotation.x = ease(rig.fallPivot.rotation.x, fallen ? angle : 0);
  const fall = rig.fallPivot.rotation.x / angle;
  // Slide the pivot forward as it falls so the body settles around its simulated
  // center rather than extending a full character height from the feet.
  rig.fallPivot.position.z = 0.22 * fall;
  rig.fallPivot.position.y = ease(rig.fallPivot.position.y, (isBeingDragged ? 0.18 : 0.16) * fall);
  rig.hipsPivot.position.y = HIP + ease(rig.hipsPivot.position.y - HIP, bob);
  rig.leftLegPivot.rotation.x = ease(rig.leftLegPivot.rotation.x, fallen ? -0.03 : swing);
  rig.rightLegPivot.rotation.x = ease(rig.rightLegPivot.rotation.x, fallen ? 0.04 : -swing);
  rig.leftLegPivot.rotation.z = ease(rig.leftLegPivot.rotation.z, fallen ? 0.14 : 0);
  rig.rightLegPivot.rotation.z = ease(rig.rightLegPivot.rotation.z, fallen ? -0.10 : 0);
  rig.torsoPivot.position.y = ease(rig.torsoPivot.position.y, breath);
  rig.torsoPivot.rotation.x = ease(rig.torsoPivot.rotation.x, leanForward * 0.30 + grab * 0.27 - kick * 0.12);
  rig.torsoPivot.rotation.y = ease(rig.torsoPivot.rotation.y, ready * 0.25);
  rig.torsoPivot.rotation.z = ease(rig.torsoPivot.rotation.z, leanSide * 0.38);
  rig.headPivot.rotation.z = ease(rig.headPivot.rotation.z, -leanSide * 0.14);
  rig.headPivot.rotation.y = ease(rig.headPivot.rotation.y, -ready * 0.25 - leanSide * 0.16);

  const reach = rig.role === 'guard' ? 0.71 : 0.63;
  const rightPitch = fallen ? 0.10 : angle * ready + (1 - ready) * swing * 0.22 - kick * 0.35 - grab * 0.9;
  rig.rightArmPivot.rotation.x = shot && !reducedMotion && !fallen ? angle - 0.35 :
    ease(rig.rightArmPivot.rotation.x, rightPitch);
  rig.leftArmPivot.rotation.x = ease(rig.leftArmPivot.rotation.x,
    angle * ready - (1 - ready) * swing * 0.57 - kick * 0.16 - grab * 1.35);
  rig.rightArmPivot.rotation.y = ease(rig.rightArmPivot.rotation.y, reach * ready);
  rig.leftArmPivot.rotation.y = ease(rig.leftArmPivot.rotation.y, -reach * ready);
  rig.rightArmPivot.rotation.z = ease(rig.rightArmPivot.rotation.z, fallen ? -0.46 : -0.065 * (1 - ready));
  rig.leftArmPivot.rotation.z = ease(rig.leftArmPivot.rotation.z, fallen ? 0.60 : 0.065 * (1 - ready));
  rig.weaponAim.rotation.y = -(rig.torsoPivot.rotation.y + rig.rightArmPivot.rotation.y) * ready;
  rig.weaponGroup.position.z = -rig.recoilOffset;
  rig.weaponGroup.visible = !takedown && !rig.civilian;

  rig.chest.material = isHit ? hitMaterial : rig.fabric;
  rig.helmet.material = isHit ? hitMaterial : rig.vest;
  rig.signal.emissive.set(fallen ? rig.accent : staggering ? 0xfecaca : isStunned ? 0xc084fc : guardAccents[aiState] ?? rig.accent);
  const litAccent = rig.role === 'guard' ? 1.7 : rig.civilian ? 1.55 : isInShadow ? 0.18 : 2.8;
  rig.signal.emissiveIntensity = ease(rig.signal.emissiveIntensity,
    fallen ? (isInShadow ? 0.06 : 0.23) : litAccent);
  if (rig.civilian) rig.weaponGroup.visible = false;
}
