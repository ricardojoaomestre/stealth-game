import {
  AmbientLight, BoxGeometry, BufferGeometry, CanvasTexture, Color, DirectionalLight, Float32BufferAttribute,
  Group, HemisphereLight, InstancedMesh, LinearFilter, LineBasicMaterial, LineSegments,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, PointLight, Vector4,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { VISIBILITY } from '../config.js';
import { segmentAabbTime } from '../core/math.js';
import { visibilityPath } from '../systems/visibilitySystem.js';
import { createProceduralTextures, seededRandom } from './proceduralTextures.js';
import { placeOnGround, UNIT, yawFromHeading } from './tacticalCamera.js';

const MASK_RADIUS = VISIBILITY.forwardRange + VISIBILITY.peekOffset + 8;
const maskRead = `
  vec2 sightUv = (vSlateGround - slateSightRect.xy) * slateSightRect.zw;
  float visible = texture2D(slateSight, clamp(sightUv, 0.0, 1.0)).r;
`;

function createSightMask(document) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const texture = new CanvasTexture(canvas);
  texture.flipY = false; // Image top and game north are both minimum world z.
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  const rect = new Vector4();

  function shade(material, architecture = false) {
    material.customProgramCacheKey = () => `slate-sight-${architecture}`;
    material.onBeforeCompile = shader => {
      shader.uniforms.slateSight = { value: texture };
      shader.uniforms.slateSightRect = { value: rect };
      shader.vertexShader = `varying vec2 vSlateGround;\n${shader.vertexShader}`.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vec4 slatePosition = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           slatePosition = instanceMatrix * slatePosition;
         #endif
         vSlateGround = (modelMatrix * slatePosition).xz;`,
      );
      shader.fragmentShader = `
        uniform sampler2D slateSight;
        uniform vec4 slateSightRect;
        varying vec2 vSlateGround;
        ${shader.fragmentShader}`.replace('#include <opaque_fragment>', `
          #include <opaque_fragment>
          ${maskRead}
          ${architecture ? `
          // A wall samples a narrow fringe of adjacent visible floor, not the
          // hidden room beyond it. Keep the rest of the block silhouette dim.
          vec2 lip = slateSightRect.zw * 0.46;
          float edge = max(
            max(texture2D(slateSight, sightUv + vec2(lip.x, 0.0)).r,
                texture2D(slateSight, sightUv - vec2(lip.x, 0.0)).r),
            max(texture2D(slateSight, sightUv + vec2(0.0, lip.y)).r,
                texture2D(slateSight, sightUv - vec2(0.0, lip.y)).r));
          gl_FragColor.rgb *= mix(vec3(0.48, 0.49, 0.62), vec3(1.0), max(visible, edge));
          ` : 'gl_FragColor.rgb = mix(diffuseColor.rgb * vec3(0.27, 0.28, 0.41), gl_FragColor.rgb, visible);'}
        `);
    };
    return material;
  }

  function draw(player, { forward, peripheral }) {
    const x = player.x - MASK_RADIUS, y = player.y - MASK_RADIUS;
    const diameter = MASK_RADIUS * 2;
    rect.set(x * UNIT, y * UNIT, 1 / (diameter * UNIT), 1 / (diameter * UNIT));
    const scale = canvas.width / diameter;
    ctx.resetTransform();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
    const falloff = ctx.createRadialGradient(player.x, player.y, 0, player.x, player.y, VISIBILITY.peripheralRadius);
    falloff.addColorStop(0.62, '#fff');
    falloff.addColorStop(0.9, '#ababab');
    falloff.addColorStop(1, '#222');
    ctx.fillStyle = falloff;
    ctx.fill(visibilityPath(peripheral));
    const distance = ctx.createRadialGradient(player.x, player.y, 0, player.x, player.y, MASK_RADIUS);
    distance.addColorStop(0.67, '#fff');
    distance.addColorStop(0.90, '#c2c2c2');
    distance.addColorStop(1, '#373737');
    ctx.fillStyle = distance;
    ctx.fill(visibilityPath(forward));
    texture.needsUpdate = true;
  }

  return { shade, draw };
}

function blocksFor({ x, y, w, h, opensAfter }) {
  const random = seededRandom(Math.round(x * 151 + y * 313 + w * 647 + h * 97));
  const rows = Math.max(1, Math.round(h / 29));
  const columns = Math.max(1, Math.round(w / 31));
  const blocks = [];
  for (let row = 0; row < rows; row++) {
    const top = y + h * row / rows, bottom = y + h * (row + 1) / rows;
    let left = x;
    for (let col = 0; col < columns; col++) {
      const joint = col === columns - 1 ? 0 : (random() - 0.5) * 0.66;
      const right = x + w * (col + 1 + joint) / columns;
      blocks.push({
        x: left, y: top, w: right - left, h: bottom - top,
        height: 1.55 + random() * 0.4,
        tone: random() ** 1.55,
        barrier: Boolean(opensAfter),
      });
      left = right;
    }
  }
  return blocks;
}

const shadowFraming = 17;

export function createStage3D(document, scene, mobile, showColliders) {
  const mask = createSightMask(document);
  const root = new Group();
  scene.add(root);
  const textures = createProceduralTextures(document);
  const slab = new RoundedBoxGeometry(1, 1, 1, 1, 0.037);
  const box = new BoxGeometry();
  const floorGeometry = new PlaneGeometry();
  const floorMaterial = mask.shade(new MeshStandardMaterial({
    ...textures.floor, roughness: 0.55, metalness: 0.18, bumpScale: 0.016,
    emissiveMap: textures.floor.map, emissive: 0xaab4cc, emissiveIntensity: 1.02,
  }));
  const wallMaterial = mask.shade(new MeshStandardMaterial({
    ...textures.wall, roughness: 0.78, metalness: 0.12, bumpScale: 0.035,
    emissiveMap: textures.wall.map, emissive: 0xb9c0d0, emissiveIntensity: 1.38,
  }), true);
  const doorMaterial = mask.shade(new MeshStandardMaterial({
    color: 0x30374a, metalness: 0.36, roughness: 0.73,
    emissive: 0x151b29, emissiveIntensity: 0.48,
  }), true);
  const floor = new Mesh(floorGeometry, floorMaterial);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);
  const foundation = new Mesh(floorGeometry, new MeshBasicMaterial({ color: 0x10121d }));
  foundation.rotation.x = floor.rotation.x;
  root.add(foundation);
  const colliderLines = showColliders ? new LineSegments(new BufferGeometry(), new LineBasicMaterial({
    color: 0x31d5f0, depthTest: false, transparent: true, opacity: 0.8,
  })) : null;
  if (colliderLines) {
    colliderLines.renderOrder = 20;
    root.add(colliderLines);
  }

  const moon = new DirectionalLight(0x8ea4d2, 1.15);
  moon.castShadow = true;
  moon.shadow.mapSize.setScalar(mobile ? 1024 : 2048);
  Object.assign(moon.shadow.camera, {
    left: -shadowFraming, right: shadowFraming, top: shadowFraming, bottom: -shadowFraming, near: 0.5, far: 58,
  });
  moon.shadow.camera.updateProjectionMatrix();
  moon.shadow.normalBias = 0.024;
  moon.shadow.bias = -0.00018;
  moon.shadow.autoUpdate = false;
  scene.add(moon, moon.target, new AmbientLight(0x181c28, 0.55), new HemisphereLight(0x8186b5, 0x2a2332, 0.76));

  // A point shadow needs six views. Reuse a fixed budget of cached cube maps;
  // the clipped floor haze still picks up every authored fixture in the view.
  const corridorLights = Array.from({ length: mobile ? 2 : 3 }, () => {
    const light = new PointLight(0xe4eaff, 0, 1, 2);
    light.castShadow = true;
    light.shadow.mapSize.setScalar(mobile ? 256 : 384);
    light.shadow.normalBias = 0.035;
    light.shadow.bias = -0.0008;
    light.shadow.camera.near = 0.12;
    light.shadow.autoUpdate = false;
    scene.add(light);
    return { light, fixture: null };
  });

  const transform = new Object3D();
  const wallBase = new Color('#1e212d');
  const dark = new Color('#1c1f2b'), pale = new Color('#262a38');
  const barrier = new Color('#342d39');
  const tint = new Color();
  let worldRef, wallRefs = [], wallMesh, blocks = [], doorMeshes = [], drawnColliders = [];

  function drawColliderFootprints(walls) {
    if (!colliderLines || drawnColliders.length === walls.length && drawnColliders.every((wall, i) => wall === walls[i])) return;
    drawnColliders = [...walls];
    const vertices = [];
    for (const { x, y, w, h } of walls) {
      const points = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
      for (let i = 0; i < 4; i++) {
        for (const [px, py] of [points[i], points[(i + 1) % 4]]) vertices.push(px * UNIT, 0.03, py * UNIT);
      }
    }
    colliderLines.geometry.dispose();
    colliderLines.geometry = new BufferGeometry();
    colliderLines.geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  }

  function syncWalls(world) {
    if (wallRefs.length === world.walls.length && wallRefs.every((wall, i) => wall === world.walls[i])) return false;
    wallRefs = [...world.walls];
    if (wallMesh) {
      root.remove(wallMesh);
      wallMesh.dispose();
    }
    blocks = world.walls.flatMap(blocksFor);
    wallMesh = new InstancedMesh(slab, wallMaterial, blocks.length);
    wallMesh.castShadow = wallMesh.receiveShadow = true;
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      writeBlock(block, i, block.height);
      tint.copy(dark).lerp(block.barrier ? barrier : pale, block.tone);
      tint.setRGB(tint.r / wallBase.r, tint.g / wallBase.g, tint.b / wallBase.b);
      wallMesh.setColorAt(i, tint);
    }
    wallMesh.computeBoundingSphere();
    root.add(wallMesh);
    return true;
  }

  function writeBlock(block, index, height) {
    const width = block.w * UNIT, depth = block.h * UNIT;
    transform.position.set(block.x * UNIT + width / 2, height / 2, block.y * UNIT + depth / 2);
    // Narrow joints sit inside authored rectangles; nothing extends into walkable space.
    transform.scale.set(width * 0.989, height, depth * 0.989);
    transform.updateMatrix();
    wallMesh.setMatrixAt(index, transform.matrix);
    block.drawnHeight = height;
  }

  function buildDoors(world) {
    for (const { pivot, trim } of doorMeshes) {
      root.remove(pivot);
      trim.material.dispose();
    }
    doorMeshes = world.doors.map(door => {
      const pivot = new Group();
      const vertical = door.hinge === 'top';
      const length = (vertical ? door.h : door.w) * UNIT;
      const thickness = (vertical ? door.w : door.h) * UNIT;
      placeOnGround(pivot, { x: door.x + (vertical ? door.w / 2 : 0), y: door.y + (vertical ? 0 : door.h / 2) });
      const slab = new Mesh(box, doorMaterial);
      slab.position.set(length / 2, 0.72, 0);
      slab.scale.set(length, 1.44, thickness);
      slab.castShadow = slab.receiveShadow = true;
      const trim = new Mesh(box, new MeshStandardMaterial({ roughness: 0.6, metalness: 0.42 }));
      trim.position.set(length / 2, 1.44, 0);
      trim.scale.set(length * 0.96, 0.045, thickness * 0.72);
      trim.receiveShadow = true;
      mask.shade(trim.material, true);
      pivot.add(slab, trim);
      root.add(pivot);
      return { pivot, trim, door, vertical, swing: null };
    });
  }

  function update(world, options, camera, cutawayTargets) {
    const { reducedMotion } = options;
    mask.draw(world.player, options);
    if (world !== worldRef) {
      worldRef = world;
      const { x, y, w, h } = world.bounds;
      placeOnGround(floor, { x: x + w / 2, y: y + h / 2 });
      floor.scale.set(w * UNIT, h * UNIT, 1);
      foundation.position.copy(floor.position).setY(-0.15);
      foundation.scale.set(w * UNIT + 46, h * UNIT + 46, 1);
      for (const texture of Object.values(textures.floor)) texture.repeat.set(w / 112, h / 112);
      buildDoors(world);
    }
    let shadowDirty = syncWalls(world);
    drawColliderFootprints(options.walls);
    const cameraX = camera.position.x / UNIT, cameraY = camera.position.z / UNIT;
    function hidesActor(rect, height) {
      for (const target of cutawayTargets) {
        const distanceToBlock = Math.hypot(
          Math.max(rect.x - target.x, target.x - rect.x - rect.w, 0),
          Math.max(rect.y - target.y, target.y - rect.y - rect.h, 0),
        );
        if (distanceToBlock > 60) continue;
        const entry = segmentAabbTime(target.x, target.y, cameraX, cameraY, rect);
        if (entry < 1 && 0.32 + (camera.position.y - 0.32) * entry < height) return true;
      }
      return false;
    }

    for (const entry of doorMeshes) {
      const { door, pivot, trim, vertical } = entry;
      const swing = reducedMotion ? Number(door.isOpen) : door.swing;
      if (swing !== entry.swing) shadowDirty = true;
      entry.swing = swing;
      const eased = swing ** 2 * (3 - 2 * swing);
      pivot.rotation.y = yawFromHeading((vertical ? 1 - eased : eased) * Math.PI / 2);
      const heightScale = !door.isOpen && hidesActor(door, 1.44) ? 0.2 : 1;
      if (pivot.scale.y !== heightScale) shadowDirty = true;
      pivot.scale.y = heightScale;
      trim.material.color.set(door.locked ? ({ CYAN: '#55d6ef', RED: '#e65e75', YELLOW: '#e9c665' }[door.keyColor] ?? '#e9c665') : '#9aafca');
    }

    // Keep an actor readable when a near wall hides it from the steep perspective.
    // The full footprint remains on screen and the 2D collision/sight is untouched.
    let cutawayChanged = false;
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      const height = hidesActor(block, block.height) ? 0.19 : block.height;
      if (height === block.drawnHeight) continue;
      writeBlock(block, i, height);
      cutawayChanged = true;
    }
    if (cutawayChanged) {
      wallMesh.instanceMatrix.needsUpdate = true;
      shadowDirty = true;
    }

    const moonX = Math.round(camera.position.x / 3) * 3;
    const moonZ = Math.round((camera.position.z - 6.5) / 3) * 3;
    if (moon.target.position.x !== moonX || moon.target.position.z !== moonZ || !moon.shadow.map) {
      moon.target.position.set(moonX, 0, moonZ);
      moon.position.set(moonX - 8, 21, moonZ - 10);
      moon.shadow.needsUpdate = true;
    }
    if (shadowDirty) moon.shadow.needsUpdate = true;

    const active = (world.lights ?? []).filter(fixture => fixture.isOn && fixture.radius > 0)
      .sort((a, b) => distanceSq(a, options.origin) - distanceSq(b, options.origin));
    for (let i = 0; i < corridorLights.length; i++) {
      const entry = corridorLights[i], fixture = active[i];
      const { light } = entry;
      light.intensity = fixture ? 21 : 0;
      if (!fixture) {
        entry.fixture = null;
        continue;
      }
      if (fixture !== entry.fixture) {
        entry.fixture = fixture;
        placeOnGround(light, fixture, 1.23);
        light.distance = fixture.radius * UNIT;
        light.color.set(fixture.color ?? (Math.round(fixture.x) % 2 ? 0xffe6d0 : 0xe4eaff));
        light.shadow.needsUpdate = true;
      }
      if (shadowDirty) light.shadow.needsUpdate = true;
    }
  }

  return {
    update,
    invalidateShadows() {
      moon.shadow.needsUpdate = true;
      for (const { light } of corridorLights) light.shadow.needsUpdate = true;
    },
  };
}

const distanceSq = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
