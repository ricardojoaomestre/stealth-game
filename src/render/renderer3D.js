import {
  Color, FogExp2, PCFShadowMap, ReinhardToneMapping, Scene, WebGLRenderer,
} from 'three';
import { createEntities3D } from './entities3D.js';
import { createGlowTexture } from './proceduralTextures.js';
import { createStage3D } from './stage3D.js';
import { createTacticalCamera } from './tacticalCamera.js';
import { createTacticalOverlay } from './tacticalOverlay.js';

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
  scene.fog = new FogExp2(0x0d0f15, 0.018);
  const rig = createTacticalCamera();
  const document = canvas.ownerDocument;
  const showColliders = new URLSearchParams(document.defaultView.location.search).has('colliders');
  const glowMap = createGlowTexture(document);
  const stage = createStage3D(document, scene, { showColliders, glowMap });
  const actors = createEntities3D(scene, glowMap);
  const decals = createTacticalOverlay(document, mobile);
  scene.add(decals.mesh);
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
    const visibleGuards = world.guards.filter(options.contains);
    const cutaway = [world.player, ...visibleGuards];
    if (stage.update(world, options, rig.camera, cutaway, width < 950) || shadowDirty) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
    }
    actors.sync(world, options, visibleGuards);
    decals.draw(world, options, view, viewport);
    renderer.render(scene, rig.camera);
  }

  return {
    get available() { return !contextLost; },
    prepareView: (view, viewport) => rig.sync(view, viewport, mobile),
    draw, resize,
  };
}
