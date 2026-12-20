import { Color, FogExp2, PCFSoftShadowMap, ReinhardToneMapping, Scene, Vector2, WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createEntities3D } from './entities3D.js';
import { createStage3D } from './stage3D.js';
import { createTacticalCamera } from './tacticalCamera.js';
import { createTacticalOverlay } from './tacticalOverlay.js';

export function createRenderer3D(canvas, { mobile }) {
  const context = canvas.getContext('webgl2', { alpha: false, antialias: false });
  if (!context?.getExtension('EXT_color_buffer_float')) return null;
  const renderer = new WebGLRenderer({ canvas, context });
  renderer.setClearColor(0x080910);
  renderer.toneMapping = ReinhardToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  const scene = new Scene();
  scene.background = new Color(0x080910);
  scene.fog = new FogExp2(0x0d0f15, 0.018);
  const rig = createTacticalCamera();
  const composer = new EffectComposer(renderer); // Half-float stays linear until OutputPass.
  composer.addPass(new RenderPass(scene, rig.camera));
  composer.addPass(new UnrealBloomPass(new Vector2(1, 1), 0.65, 0.45, 0.75));
  composer.addPass(new OutputPass());

  const showColliders = new URLSearchParams(canvas.ownerDocument.defaultView.location.search).has('colliders');
  const stage = createStage3D(canvas.ownerDocument, scene, mobile, showColliders);
  const actors = createEntities3D(scene);
  const decals = createTacticalOverlay(canvas.ownerDocument, mobile);
  scene.add(...decals.meshes);
  let ratio = 1;
  let width = 0, height = 0;
  let contextLost = false;
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    contextLost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    stage.invalidateShadows();
    contextLost = false;
  });

  function resize(viewport, dpr) {
    const nextRatio = Math.min(dpr, mobile ? 1.25 : 1.6);
    if (ratio !== nextRatio) {
      ratio = nextRatio;
      renderer.setPixelRatio(ratio);
      composer.setPixelRatio(ratio);
    }
    if (width === viewport.width && height === viewport.height) return;
    ({ width, height } = viewport);
    renderer.setSize(width, height, false);
    composer.setSize(width, height);
  }

  function draw(world, options, view, viewport) {
    const visibleGuards = world.guards.filter(options.contains);
    const cutaway = [world.player, ...visibleGuards];
    stage.update(world, options, rig.camera, cutaway);
    actors.sync(world, options, visibleGuards);
    decals.draw(world, options, view, viewport);
    composer.render();
  }

  return {
    get available() { return !contextLost; },
    prepareView: (view, viewport) => rig.sync(view, viewport, mobile),
    draw, resize,
  };
}
