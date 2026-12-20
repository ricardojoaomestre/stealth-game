import {
  AdditiveBlending, AmbientLight, Color, FogExp2, Group, Mesh, MeshBasicMaterial, PCFShadowMap,
  PointLight, ReinhardToneMapping, RingGeometry, Scene, SpotLight, WebGLRenderer,
} from 'three';
import { GUARD_FOOTSTEP } from '../config.js';
import { footstepRadius } from '../systems/acoustics.js';
import { createEntities3D } from './entities3D.js';
import { createGlowTexture } from './proceduralTextures.js';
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
  scene.fog = new FogExp2(0x0d1018, 0.011);
  scene.add(new AmbientLight(0x1e2433, 0.85));
  const playerLighting = new Group();
  const fill = new PointLight(0xc4d8ff, 9, 14, 1.6);
  const accent = new SpotLight(0xc4d8ff, 1.4, 7, Math.PI / 3, 1, 1.6);
  fill.castShadow = accent.castShadow = false;
  fill.position.y = accent.position.y = 2.4;
  // Same local +x nose as the player mesh: a +π/2 game heading aims at +z.
  accent.target.position.x = 90 * UNIT;
  playerLighting.add(fill, accent, accent.target);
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
  let ratio = 1;
  let width = 0, height = 0;
  let shadowDirty = true;
  let contextLost = false;
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    contextLost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    Object.assign(renderer.shadowMap, { enabled: true, type: PCFShadowMap, autoUpdate: false });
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
    placeOnGround(playerLighting, world.player);
    playerLighting.rotation.y = yawFromHeading(world.player.angle);
    const visibleGuards = world.guards.filter(options.contains);
    const cutaway = [world.player, ...visibleGuards];
    if (stage.update(world, options, rig.camera, cutaway, width < 950) || shadowDirty) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
    }
    actors.sync(world, options, visibleGuards);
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
