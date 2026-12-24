import {
  AdditiveBlending, AmbientLight, BoxGeometry, Color, FogExp2, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  OctahedronGeometry, PCFShadowMap, PMREMGenerator, PointLight, ReinhardToneMapping, RingGeometry, Scene, WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GUARD_FOOTSTEP } from '../config.js';
import { footstepRadius } from '../systems/acoustics.js';
import { isObjectiveAvailable } from '../systems/missionSystem.js';
import { createEntities3D } from './entities3D.js';
import { createGlowTexture } from './proceduralTextures.js';
import { createCrateTexture } from './textures.js';
import { createStage3D } from './stage3D.js';
import { createTacticalCamera, placeOnGround, UNIT, yawFromHeading } from './tacticalCamera.js';
import { createTacticalOverlay } from './tacticalOverlay.js';

function createFootstepFeedback(scene) {
  const groundHeight = 0.02;
  const halfArc = Math.PI / 3;
  // The XY ring faces +z; laying it flat gives an upward normal and keeps +x
  // as the arc's centerline. yawFromHeading then maps game +y to world +z.
  const groundRing = (...args) => new RingGeometry(...args).rotateX(-Math.PI / 2);
  const echoGeometry = groundRing(0.9, 1, 24, 1, -halfArc, 2 * halfArc);
  function makeRing(geometry, color) {
    const material = new MeshBasicMaterial({
      color, blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, opacity: 0,
    });
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = 2;
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  }

  const noiseRing = makeRing(groundRing(0.978, 1, 96), 0xffc857);
  const echoPool = [];
  let previousWorld, loudSince;
  return function sync(world, { now, contains, reducedMotion }) {
    if (previousWorld !== world) {
      previousWorld = world;
      loudSince = undefined;
    }
    const radius = footstepRadius(world.player);
    noiseRing.visible = radius > 0;
    if (noiseRing.visible) {
      loudSince ??= now;
      placeOnGround(noiseRing, world.player, groundHeight);
      noiseRing.scale.setScalar(radius * UNIT);
      noiseRing.material.opacity = reducedMotion ? 0.52 : 0.14 + 0.38 * Math.min(1, (now - loudSince) / 90);
    } else {
      loudSince = undefined;
      noiseRing.material.opacity = 0;
    }

    let active = 0;
    for (const echo of world.guardFootsteps ?? []) {
      if (contains(echo.guard)) continue; // Includes sight gained by peeking.
      const mesh = echoPool[active] ?? (echoPool[active] = makeRing(echoGeometry, 0x9accee));
      active++;
      const t = echo.age / GUARD_FOOTSTEP.lifetime;
      mesh.visible = true;
      placeOnGround(mesh, echo, groundHeight);
      mesh.rotation.y = yawFromHeading(echo.heading);
      mesh.scale.setScalar((reducedMotion ? 22 : 10 + 22 * t) * UNIT);
      mesh.material.opacity = 0.5 * (1 - t);
    }
    for (let i = active; i < echoPool.length; i++) echoPool[i].visible = false;
  };
}

function createObjectiveProps(scene, document) {
  const root = new Group();
  scene.add(root);
  const box = new BoxGeometry();
  const crystal = new OctahedronGeometry(0.10);
  const boundary = new RingGeometry(0.976, 1, 64).rotateX(-Math.PI / 2);
  const metal = (color, emissiveIntensity) => new MeshStandardMaterial({
    color, metalness: 0.62, roughness: 0.38, emissive: color, emissiveIntensity,
  });
  const body = metal(0x293345, 0.28);
  const edge = metal(0x4c6076, 0.32);
  const drive = metal(0x61778e, 0.46);
  const crate = createCrateTexture(document);
  const crateCase = new MeshStandardMaterial({
    ...crate, color: 0xffffff, roughness: 1, metalness: 0.38, bumpScale: 0.018,
    emissiveMap: crate.map, emissive: 0x8e97a8, emissiveIntensity: 0.22,
  });
  const signal = color => new MeshBasicMaterial({ color, toneMapped: false });
  const screen = signal(0x102c38), cyan = signal(0x65eaff), green = signal(0x8befbc);
  const idle = signal(0x304952);
  const floorLine = color => new MeshBasicMaterial({
    color, transparent: true, opacity: 0.45, depthWrite: false,
  });
  const hackLine = floorLine(0x51c4ce), intelLine = floorLine(0x83a9e3);
  const hologram = new MeshBasicMaterial({
    color: 0x7eeaff, transparent: true, opacity: 0.72, depthWrite: false, toneMapped: false,
  });
  let worldRef, props = [];

  function part(parent, material, x, y, z, w, h, d) {
    const mesh = new Mesh(box, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    parent.add(mesh);
    return mesh;
  }

  function build(objective) {
    const { desk, radius, type } = objective;
    const intel = type === 'INTEL';
    const node = new Group();
    node.name = `${intel ? 'Intel briefing table' : 'Hack terminal'}: ${objective.id}`;
    placeOnGround(node, { x: desk.x + desk.w / 2, y: desk.y + desk.h / 2 });
    const width = desk.w * UNIT, depth = desk.h * UNIT;
    const height = 0.68;
    part(node, edge, 0, height, 0, width, 0.085, depth);
    for (const x of [-0.37, 0.37]) {
      part(node, body, x * width, height / 2, -depth * 0.07, width * 0.18, height, depth * 0.80);
    }
    part(node, body, 0, height - 0.12, -depth * 0.24, width * 0.74, 0.16, depth * 0.30);
    const ring = new Mesh(boundary, intel ? intelLine : hackLine);
    ring.position.y = 0.015;
    ring.scale.setScalar(radius * UNIT);
    node.add(ring);

    let indicator, beacon, briefcase;
    if (intel) {
      briefcase = new Group();
      briefcase.position.y = height + 0.11;
      node.add(briefcase);
      part(briefcase, crateCase, 0, 0, 0, 0.49, 0.13, 0.31);
      part(briefcase, edge, 0, 0.003, 0, 0.50, 0.027, 0.32);
      part(briefcase, cyan, 0.06, 0.067, 0, 0.20, 0.009, 0.035);
      for (const x of [-0.16, 0.16]) part(briefcase, drive, x, 0, 0.163, 0.045, 0.075, 0.035);
      for (const x of [-0.065, 0.065]) part(briefcase, edge, x, 0, 0.18, 0.026, 0.028, 0.076);
      part(briefcase, edge, 0, 0, 0.215, 0.15, 0.028, 0.026);
      beacon = new Mesh(crystal, hologram);
      beacon.scale.y = 1.55;
      node.add(beacon);
    } else {
      part(node, screen, 0, height + 0.055, 0.13, 0.43, 0.025, 0.16);
      for (const x of [-0.21, 0.21]) {
        part(node, edge, x, height + 0.11, -0.07, 0.08, 0.15, 0.08);
        const monitor = new Group();
        monitor.position.set(x, height + 0.28, -0.09);
        // Screens face +z (toward the camera), tilted so their faces also point up.
        monitor.rotation.set(-0.49, -Math.sign(x) * 0.19, 0);
        node.add(monitor);
        part(monitor, body, 0, 0, 0, 0.365, 0.28, 0.052);
        part(monitor, screen, 0, 0.009, 0.029, 0.325, 0.229, 0.008);
        for (const [i, length] of [0.20, 0.13, 0.24, 0.16, 0.10].entries()) {
          part(monitor, i % 2 ? green : cyan, -0.118 + length / 2, 0.083 - i * 0.036,
            0.035, length, 0.012, 0.006);
        }
      }
      indicator = part(node, green, width * 0.38, height + 0.046, depth * 0.37, 0.046, 0.014, 0.045);
    }
    root.add(node);
    return { objective, node, ring, beacon, briefcase, indicator };
  }

  return function sync(world, { now, contains, reducedMotion }) {
    if (world !== worldRef) {
      worldRef = world;
      root.clear();
      props = world.mission.objectives.filter(point => point.desk).map(build);
    }
    for (const { objective, node, ring, beacon, briefcase, indicator } of props) {
      node.visible = contains(objective);
      if (!node.visible) continue;
      const active = isObjectiveAvailable(world.mission, objective);
      ring.visible = active;
      if (briefcase) briefcase.visible = !objective.completed;
      if (beacon) {
        beacon.visible = active;
        beacon.position.y = 1.20 + (reducedMotion ? 0 : 0.05 * Math.sin(now / 310));
        beacon.rotation.y = reducedMotion ? Math.PI / 4 : now / 950;
      }
      if (indicator) indicator.material = active && (reducedMotion || now % 1100 < 790) ? green : idle;
    }
  };
}

export function createRenderer3D(canvas, { mobile }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x080910);
  renderer.toneMapping = ReinhardToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new Scene();
  scene.background = new Color(0x080910);
  scene.fog = new FogExp2(0x080a10, 0.013);
  scene.add(new AmbientLight(0x121622, 0.24));
  let environmentMap = null;
  function bindEnvironment() {
    environmentMap?.dispose();
    const pmrem = new PMREMGenerator(renderer);
    environmentMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = environmentMap;
    scene.environmentIntensity = 0.16;
    pmrem.dispose();
  }
  bindEnvironment();
  const playerLighting = new Group();
  const fill = new PointLight(0xc4d8ff, 0.65, 5, 1.6);
  fill.castShadow = false;
  fill.position.y = 1.6;
  playerLighting.add(fill);
  scene.add(playerLighting);
  const rig = createTacticalCamera();
  const document = canvas.ownerDocument;
  const showColliders = new URLSearchParams(document.defaultView.location.search).has('colliders');
  const glowMap = createGlowTexture(document);
  const stage = createStage3D(document, scene, { showColliders, glowMap });
  const actors = createEntities3D(scene, glowMap);
  const decals = createTacticalOverlay(document, mobile);
  scene.add(decals.mesh);
  const syncFootsteps = createFootstepFeedback(scene);
  const syncObjectives = createObjectiveProps(scene, document);
  let ratio = 1;
  let width = 0, height = 0;
  let lastFrame, lastShadowFrame = -Infinity;
  let shadowDirty = true;
  let contextLost = false;
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    contextLost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    Object.assign(renderer.shadowMap, { enabled: true, type: PCFShadowMap, autoUpdate: false });
    bindEnvironment();
    shadowDirty = true;
    contextLost = false;
  });

  function resize(viewport, dpr = document.defaultView.devicePixelRatio) {
    const nextRatio = Math.min(dpr || 1, viewport.width < 950 ? 1.25 : 1.5);
    if (ratio !== nextRatio) {
      ratio = nextRatio;
      renderer.setPixelRatio(ratio);
    }
    if (width === viewport.width && height === viewport.height) return;
    ({ width, height } = viewport);
    renderer.setSize(width, height, false);
  }

  function draw(world, options, view, viewport) {
    const dt = lastFrame === undefined ? 1 / 60 : Math.min(0.05, Math.max(0, (options.now - lastFrame) / 1000));
    lastFrame = options.now;
    placeOnGround(playerLighting, world.player);
    fill.intensity = world.player.isInShadow ? 0.23 : 0.65;
    const visibleGuards = (world.guards ?? []).filter(options.contains);
    const visibleCivilians = [
      ...(world.hostages ?? []).filter(options.contains),
      world.vip && world.vip.state !== 'dead' && options.contains(world.vip) ? world.vip : null,
    ].filter(Boolean);
    const cutaway = [world.player, ...visibleGuards, ...visibleCivilians];
    const stageChanged = stage.update(world, options, rig.camera, cutaway, width < 950);
    actors.sync(world, options, visibleGuards, dt);
    // Keep the batched stage shadow map cached between updates, but refresh it
    // often enough that animated silhouettes follow the actors across the floor.
    if (stageChanged || shadowDirty || options.now - lastShadowFrame >= (mobile ? 50 : 1000 / 30)) {
      renderer.shadowMap.needsUpdate = true;
      lastShadowFrame = options.now;
      shadowDirty = false;
    }
    syncObjectives(world, options);
    decals.draw(world, options, view, viewport);
    syncFootsteps(world, options);
    renderer.render(scene, rig.camera);
  }

  return {
    get available() { return !contextLost; },
    prepareView: (view, viewport) => rig.sync(view, viewport, mobile),
    draw, resize,
  };
}
