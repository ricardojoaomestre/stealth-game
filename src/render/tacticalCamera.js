import { PerspectiveCamera, Plane, Raycaster, Vector2, Vector3 } from 'three';
import { cameraTarget, perspectiveFraming } from '../core/camera.js';

// Game +x is screen-right; game +y is ground +z (toward the camera/down-screen).
// Models are built with their nose on local +x: a game heading of +π/2 faces +z.
export const UNIT = 1 / 36;
export const yawFromHeading = heading => -heading;

export function placeOnGround(node, point, lift = 0) {
  node.position.set(point.x * UNIT, lift, point.y * UNIT);
}

export function createTacticalCamera() {
  const camera = new PerspectiveCamera(36, 1, 0.1, 180);
  const ground = new Plane(new Vector3(0, 1, 0), 0);
  const raycaster = new Raycaster();
  const ndc = new Vector2();
  const projected = new Vector3();
  const groundHit = new Vector3();
  let width = 1, height = 1;

  function projectGround(x, y) {
    projected.set(x * UNIT, 0, y * UNIT).project(camera);
    return { x: (projected.x + 1) * width / 2, y: (1 - projected.y) * height / 2 };
  }

  function unprojectGround(x, y) {
    ndc.set(2 * x / width - 1, 1 - 2 * y / height);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.ray.intersectPlane(ground, groundHit);
    return hit && { x: hit.x / UNIT, y: hit.z / UNIT };
  }

  function sync(view, viewport, mobile) {
    width = viewport.width;
    height = viewport.height;
    const aspect = width / height;
    if (camera.aspect !== aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    const { x, y } = cameraTarget(view, viewport);
    const { offsetY, offsetZ } = perspectiveFraming(viewport, mobile);
    camera.position.set(x * UNIT, offsetY, y * UNIT + offsetZ);
    camera.lookAt(x * UNIT, 0, y * UNIT);
    camera.updateMatrixWorld();
    return { ...view, projectGround, unprojectGround };
  }

  return { camera, sync, unprojectGround };
}
