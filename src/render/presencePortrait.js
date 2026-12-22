import {
  AmbientLight, Color, DirectionalLight, PerspectiveCamera, Scene, WebGLRenderer,
} from 'three';
import { createHumanoidMesh, updateHumanoidAnimation } from './humanoidFactory.js';

// The player rig faces +x after its mount rotation, so the visor looks toward +x.
// The portrait camera sits on that side and looks back at the helmet.
const PORTRAIT_WIDTH = 128;
const PORTRAIT_HEIGHT = 176;

export function paintPresencePortrait(canvas) {
  if (!canvas?.getContext) return false;
  let renderer;
  let rig;
  try {
    renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(PORTRAIT_WIDTH, PORTRAIT_HEIGHT, false);
    renderer.setClearColor(new Color(0x000000), 0);

    const scene = new Scene();
    scene.add(new AmbientLight(0xf2f7ff, 1.7));
    const key = new DirectionalLight(0xffffff, 2.4);
    key.position.set(2.2, 2.6, 1.2);
    scene.add(key);
    const rim = new DirectionalLight(0x8fd4ff, 1.1);
    rim.position.set(-1.2, 1.4, -1.1);
    scene.add(rim);

    rig = createHumanoidMesh({ role: 'player', hasSuppressor: false });
    rig.weaponGroup.visible = false;
    updateHumanoidAnimation(rig, { speed: 0, reducedMotion: true }, 1);
    scene.add(rig);

    const camera = new PerspectiveCamera(26, PORTRAIT_WIDTH / PORTRAIT_HEIGHT, 0.05, 12);
    // Visor faces +x, so a camera on +x sees the helmet front used in the game model.
    camera.position.set(2.35, 1.2, 0.55);
    camera.lookAt(0, 0.74, 0);
    renderer.render(scene, camera);

    const context = canvas.getContext('2d');
    canvas.width = PORTRAIT_WIDTH;
    canvas.height = PORTRAIT_HEIGHT;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(renderer.domElement, 0, 0);
    canvas.closest?.('#presence-status')?.setAttribute('data-portrait', 'ready');
    return true;
  } catch {
    return false;
  } finally {
    rig?.dispose();
    renderer?.dispose();
  }
}
