import {
  AdditiveBlending, BoxGeometry, BufferGeometry, CanvasTexture, Color, DirectionalLight,
  DynamicDrawUsage, ExtrudeGeometry, Float32BufferAttribute, Group, HemisphereLight, LinearFilter,
  LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, PointLight, Shape, Sprite, SpriteMaterial, Vector4,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VISIBILITY } from '../config.js';
import { clamp, segmentAabbTime } from '../core/math.js';
import { doorFootprint, doorLeafPose, movementObstacles } from '../systems/doorSystem.js';
import { linkedLights } from '../systems/lightingSystem.js';
import { canUseAlarm, facilityAlarmActive } from '../systems/securitySystem.js';
import { sightGradient } from '../systems/visibilitySystem.js';
import { createLightPools3D, fixtureColor } from './lightPools3D.js';
import { createCrateTexture, createFloorTexture, createWallTexture } from './textures.js';
import { placeOnGround, UNIT, yawFromHeading } from './tacticalCamera.js';

const MASK_RADIUS = VISIBILITY.fogRadius + 8;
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
  let lastSight;

  function shade(material, mode = 'floor') {
    const batchedWalls = mode === 'walls';
    const architecture = batchedWalls || mode === 'architecture';
    const trimColor = new Color(0x384258);
    material.customProgramCacheKey = () => `slate-sight-${mode}`;
    material.onBeforeCompile = shader => {
      shader.uniforms.slateSight = { value: texture };
      shader.uniforms.slateSightRect = { value: rect };
      shader.vertexShader = `varying vec2 vSlateGround;\n${shader.vertexShader}`.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vSlateGround = (modelMatrix * vec4(transformed, 1.0)).xz;`,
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
          gl_FragColor.rgb *= mix(vec3(0.40, 0.42, 0.54), vec3(1.0), max(visible, edge));
          ` : mode === 'pool' ? 'gl_FragColor.a *= visible;' :
    'gl_FragColor.rgb = mix(diffuseColor.rgb * vec3(0.23, 0.24, 0.35), gl_FragColor.rgb, visible);'}
        `);
      if (batchedWalls) {
        // Cutaways are view-only. The depth pass still sees the full walls.
        shader.vertexShader = `
          attribute float wallScale;
          attribute float wallCap;
          varying float vWallCap;
          ${shader.vertexShader}`
          .replace('#include <beginnormal_vertex>', `
            #include <beginnormal_vertex>
            objectNormal.y /= wallScale;`)
          .replace('#include <begin_vertex>', `
            #include <begin_vertex>
            transformed.y *= wallScale;
            vWallCap = wallCap;`);
        shader.uniforms.wallTrim = { value: trimColor };
        shader.fragmentShader = `
          uniform vec3 wallTrim;
          varying float vWallCap;
          ${shader.fragmentShader}`
          .replace('#include <map_fragment>', `
            #include <map_fragment>
            diffuseColor.rgb = mix(diffuseColor.rgb, wallTrim, vWallCap);`)
          .replace('#include <emissivemap_fragment>', `
            #include <emissivemap_fragment>
            totalEmissiveRadiance = mix(totalEmissiveRadiance, wallTrim * 0.55, vWallCap);`);
      }
    };
    return material;
  }

  function draw(player, sight) {
    if (sight === lastSight) return;
    lastSight = sight;
    const x = player.x - MASK_RADIUS, y = player.y - MASK_RADIUS;
    const diameter = MASK_RADIUS * 2;
    rect.set(x * UNIT, y * UNIT, 1 / (diameter * UNIT), 1 / (diameter * UNIT));
    const scale = canvas.width / diameter;
    ctx.resetTransform();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
    ctx.fillStyle = sightGradient(ctx, player, fade => `rgba(255, 255, 255, ${1 - fade})`);
    ctx.fill(sight);
    texture.needsUpdate = true;
  }

  return { shade, draw };
}

const wallHeight = 1.65;
const cutawayHeight = 0.19;
const bevel = 0.04;
const panelColors = { alarm: 0xffc15c, camera: 0x68e8ff, light: 0xffe6bc };

function wallGeometry({ x, y, w, h }) {
  const width = w * UNIT, depth = h * UNIT;
  const inset = Math.min(bevel, width / 4, depth / 4);
  const shape = new Shape();
  // Rotating the shape's plane flat sends local -y to ground +z and extrusion +z to +y.
  // Inset the outline so the bevel ends at the authored collider, not beyond it.
  shape.moveTo(inset, -inset);
  shape.lineTo(width - inset, -inset);
  shape.lineTo(width - inset, inset - depth);
  shape.lineTo(inset, inset - depth);
  shape.closePath();
  const geometry = new ExtrudeGeometry(shape, {
    depth: wallHeight - 2 * bevel,
    bevelEnabled: true, bevelThickness: bevel, bevelSize: inset, bevelSegments: 3,
  }).rotateX(-Math.PI / 2).translate(x * UNIT, bevel, y * UNIT);
  const count = geometry.attributes.position.count;
  const cap = new Float32BufferAttribute(count, 1);
  for (const group of geometry.groups) {
    if (group.materialIndex === 0) cap.array.fill(1, group.start, group.start + group.count);
  }
  geometry.setAttribute('wallCap', cap);
  return geometry;
}

function wallMount(point, walls) {
  let mount = { point, angle: point.angle ?? 0, wall: null };
  let nearest = 16;
  for (const wall of walls) {
    const { x, y, w, h } = wall;
    const cx = clamp(point.x, x, x + w), cy = clamp(point.y, y, y + h);
    for (const [px, py, angle, outside] of [
      [x + w, cy, 0, point.x >= x + w],
      [cx, y + h, Math.PI / 2, point.y >= y + h],
      [x, cy, Math.PI, point.x <= x],
      [cx, y, -Math.PI / 2, point.y <= y],
    ]) {
      if (!outside || (point.angle != null && point.angle !== angle)) continue;
      const gap = Math.hypot(point.x - px, point.y - py);
      if (gap >= nearest) continue;
      nearest = gap;
      mount = { point: { x: px, y: py }, angle, wall };
    }
  }
  return mount;
}

function freezeTransform(object) {
  object.updateMatrix();
  object.matrixAutoUpdate = false;
}

export function createStage3D(document, scene, { showColliders, glowMap }) {
  const mask = createSightMask(document);
  const root = new Group();
  scene.add(root);
  // These assets are shared by every level; only the level batches are rebuilt.
  // Roughness maps are absolute, so material.roughness stays 1 and the map decides the finish.
  const textures = {
    floor: createFloorTexture(document),
    wall: createWallTexture(document),
    crate: createCrateTexture(document),
  };
  // Measured on the extruded walls: side v = 1 + bevel - y, and u is distance in world units.
  // One tile covers the wall height, with the canvas bottom (the grime) at the floor.
  for (const texture of Object.values(textures.wall)) {
    texture.repeat.set(1 / wallHeight, -1 / wallHeight);
    texture.offset.y = (1 + bevel) / wallHeight;
  }
  const housing = new RoundedBoxGeometry(1, 1, 1, 2, 0.11);
  const box = new BoxGeometry();
  const floorGeometry = new PlaneGeometry();
  const floorMaterial = mask.shade(new MeshStandardMaterial({
    ...textures.floor, color: 0xffffff, roughness: 1, metalness: 0.06, bumpScale: 0.028,
    emissiveMap: textures.floor.map, emissive: 0xaab4cc, emissiveIntensity: 0.24,
  }));
  const wallMaterial = mask.shade(new MeshStandardMaterial({
    ...textures.wall, color: 0xffffff, roughness: 1, metalness: 0.16, bumpScale: 0.022,
    emissiveMap: textures.wall.map, emissive: 0xb9c0d0, emissiveIntensity: 0.42,
  }), 'walls');
  const doorMaterial = mask.shade(new MeshStandardMaterial({
    ...textures.crate, color: 0xffffff, roughness: 1, metalness: 0.42, bumpScale: 0.02,
    emissiveMap: textures.crate.map, emissive: 0x8e97a8, emissiveIntensity: 0.28,
  }), 'architecture');
  const frameMaterial = mask.shade(new MeshStandardMaterial({
    color: 0x738399, metalness: 0.57, roughness: 0.32, emissive: 0x303b4e, emissiveIntensity: 0.55,
  }), 'architecture');
  const thresholdMaterial = mask.shade(new MeshBasicMaterial({ color: 0xabb8ca }), 'architecture');
  const statusMaterial = color => mask.shade(new MeshStandardMaterial({
    color: 0x242a34, emissive: color, emissiveIntensity: 1.65,
  }), 'architecture');
  const doorStatus = {
    unlocked: statusMaterial(0x55e991), YELLOW: statusMaterial(0xffbf55),
    RED: statusMaterial(0xff5d74), CYAN: statusMaterial(0x54dfff),
  };
  for (const material of Object.values(doorStatus)) material.emissiveIntensity = 1.32;
  const activePanel = Object.fromEntries(Object.entries(panelColors).map(([type, color]) => [type, statusMaterial(color)]));
  const idleLight = statusMaterial(panelColors.light);
  idleLight.emissiveIntensity = 0.6;
  const inactivePanel = statusMaterial(0x52617a);
  inactivePanel.emissiveIntensity = 0.58;
  const panelGlows = new Map([...Object.values(activePanel), idleLight, doorStatus.RED].map(material =>
    [material, new SpriteMaterial({
      map: glowMap, color: material.emissive, opacity: material === idleLight ? 0.20 : 0.48,
      transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false,
    })]));
  const floor = new Mesh(floorGeometry, floorMaterial);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);
  const foundationMaterial = new MeshBasicMaterial({ color: 0x10121d });
  const foundation = new Mesh(floorGeometry, foundationMaterial);
  foundation.rotation.x = floor.rotation.x;
  root.add(foundation);
  const lightPools = createLightPools3D(root, mask.shade(new MeshBasicMaterial({
    map: glowMap, vertexColors: true, transparent: true, blending: AdditiveBlending,
    depthWrite: false, opacity: 0.65, toneMapped: false,
  }), 'pool'));
  const colliderLines = showColliders ? new LineSegments(new BufferGeometry(), new LineBasicMaterial({
    color: 0x31d5f0, depthTest: false, transparent: true, opacity: 0.8,
  })) : null;
  if (colliderLines) {
    colliderLines.renderOrder = 20;
    root.add(colliderLines);
  }

  const moon = new DirectionalLight(0x8ea4d2, 0.40);
  moon.name = 'Level sun';
  moon.castShadow = true;
  moon.shadow.normalBias = 0.024;
  moon.shadow.bias = -0.00018;
  scene.add(moon, moon.target, new HemisphereLight(0x8186b5, 0x2a2332, 0.20));

  // Keep the shader's light count stable even as individual fixtures go dark.
  const corridorLights = Array.from({ length: 3 }, () => {
    const light = new PointLight(0xe4eaff, 0, 16, 1.8);
    light.castShadow = false;
    scene.add(light);
    return { light, fixture: null };
  });
  let mobileRef;
  let worldRef, wallRefs = [], wallBatch, wallEntries = new Map();
  let doorMeshes = [], controlMeshes = [], drawnColliders = [];
  // Retint the shared floor/wall materials. Collision footprints stay on the authored rects.
  const themeLooks = {
    facility: { floor: 0xffffff, wall: 0xffffff, floorEmit: 0xaab4cc, wallEmit: 0xb9c0d0, foundation: 0x10121d },
    warehouse: { floor: 0xf0e2cc, wall: 0xe0d0b4, floorEmit: 0xc4b090, wallEmit: 0xc8b89a, foundation: 0x16120e },
    office: { floor: 0xdce6f2, wall: 0xd0dcea, floorEmit: 0xa8bdd4, wallEmit: 0xb4c6d8, foundation: 0x10141c },
    dock: { floor: 0xd4e0de, wall: 0xc8d4d2, floorEmit: 0x9bb8b4, wallEmit: 0xa8c0bc, foundation: 0x0e1414 },
    detention: { floor: 0xb8bcc4, wall: 0xa8acb4, floorEmit: 0x7a8090, wallEmit: 0x848898, foundation: 0x08090e },
    embassy: { floor: 0xf2e4d0, wall: 0xe8d4bc, floorEmit: 0xd0b898, wallEmit: 0xd4c0a4, foundation: 0x16120f },
    checkpoint: { floor: 0xdde0c8, wall: 0xd0d4bc, floorEmit: 0xb4b89a, wallEmit: 0xb8bc9e, foundation: 0x12140e },
    foundry: { floor: 0xe0c8b4, wall: 0xd0b4a0, floorEmit: 0xc09078, wallEmit: 0xc49880, foundation: 0x140e0c },
  };

  function applyTheme(theme) {
    const look = themeLooks[theme] ?? themeLooks.facility;
    floorMaterial.color.set(look.floor);
    wallMaterial.color.set(look.wall);
    floorMaterial.emissive.set(look.floorEmit);
    wallMaterial.emissive.set(look.wallEmit);
    foundationMaterial.color.set(look.foundation);
  }

  function frameShadow({ x, y, w, h }) {
    const radius = Math.hypot(w, h) * UNIT / 2 + 3;
    const distance = Math.max(1, radius / 16);
    const cx = (x + w / 2) * UNIT, cz = (y + h / 2) * UNIT;
    moon.target.position.set(cx, 0, cz);
    moon.position.set(cx - 8 * distance, 21 * distance, cz - 10 * distance);
    Object.assign(moon.shadow.camera, {
      left: -radius, right: radius, top: radius, bottom: -radius,
      near: 0.5, far: Math.hypot(8, 21, 10) * distance + radius + 3,
    });
    moon.shadow.camera.updateProjectionMatrix();
  }

  function drawColliderFootprints(walls) {
    if (!colliderLines || drawnColliders.length === walls.length && drawnColliders.every((wall, i) => wall === walls[i])) return;
    drawnColliders = [...walls];
    const vertices = [];
    for (const wall of walls) {
      const { x, y, w, h } = wall.collisionFrame?.box ?? wall;
      const points = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
      if (wall.collisionFrame) {
        const { x: px, y: py, cos, sin } = wall.collisionFrame;
        points.forEach(([lx, ly], i) => { points[i] = [px + lx * cos - ly * sin, py + lx * sin + ly * cos]; });
      }
      for (let i = 0; i < 4; i++) {
        for (const [px, py] of [points[i], points[(i + 1) % 4]]) vertices.push(px * UNIT, 0.03, py * UNIT);
      }
    }
    colliderLines.geometry.dispose();
    colliderLines.geometry = new BufferGeometry();
    colliderLines.geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  }

  function syncWalls(world, levelChanged) {
    if (!levelChanged && wallRefs.length === world.walls.length &&
        wallRefs.every((wall, i) => wall === world.walls[i])) return false;
    if (wallBatch) {
      root.remove(wallBatch);
      wallBatch.geometry.dispose();
      wallBatch = null;
    }
    wallRefs = [...world.walls];
    wallEntries.clear();
    if (!wallRefs.length) return true;
    let offset = 0;
    const pieces = wallRefs.map(wall => {
      const geometry = wallGeometry(wall);
      const count = geometry.attributes.position.count;
      wallEntries.set(wall, { offset, count, scale: 1 });
      offset += count;
      return geometry;
    });
    const geometry = mergeGeometries(pieces);
    for (const piece of pieces) piece.dispose();
    geometry.setAttribute('wallScale', new Float32BufferAttribute(offset, 1).setUsage(DynamicDrawUsage));
    geometry.attributes.wallScale.array.fill(1);
    wallBatch = new Mesh(geometry, wallMaterial);
    wallBatch.name = 'Level wall batch';
    wallBatch.castShadow = wallBatch.receiveShadow = true;
    freezeTransform(wallBatch);
    root.add(wallBatch);
    return true;
  }

  function part(parent, geometry, material, x, y, z, width, height, depth) {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(width, height, depth);
    freezeTransform(mesh);
    parent.add(mesh);
    return mesh;
  }

  function buildDoors(world) {
    for (const { pivot, frame } of doorMeshes) root.remove(pivot, frame);
    doorMeshes = world.doors.map(door => {
      const pivot = new Group(), frame = new Group(), jambs = new Group();
      const { x, y, angle, box: leaf } = doorLeafPose(door, 0);
      const length = leaf.w * UNIT, thickness = leaf.h * UNIT;
      const opening = Math.min(door.w, door.h) * UNIT;
      const center = (leaf.x + leaf.w / 2) * UNIT;
      placeOnGround(pivot, { x, y });
      frame.position.copy(pivot.position);
      frame.rotation.y = yawFromHeading(angle);
      frame.name = 'Door frame';
      freezeTransform(frame);
      frame.add(jambs);
      const slab = part(pivot, box, doorMaterial, center, 0.72, 0, length, 1.44, thickness);
      slab.name = `Door leaf: ${door.id}`;
      slab.castShadow = slab.receiveShadow = true;
      // Cache the full-height endpoint shadow; the visible mesh tracks the
      // collision pose even while the panel is swinging or cut away.
      const shadowMatrix = new Matrix4();
      slab.onBeforeShadow = (_renderer, object, _camera, shadowCamera) => {
        object.modelViewMatrix.multiplyMatrices(shadowCamera.matrixWorldInverse, shadowMatrix);
      };
      const strip = part(pivot, box, doorStatus.unlocked, center, 1.448, 0, length * 0.84, 0.043, thickness * 0.39);
      strip.name = 'Door status strip';
      for (const offset of [0, length]) {
        part(jambs, housing, frameMaterial, leaf.x * UNIT + offset, 0.75, 0,
          0.14, 1.5, opening).receiveShadow = true;
      }
      for (const side of [-1, 1]) {
        part(frame, box, thresholdMaterial, center, 0.008, side * (opening / 2 + 0.08), length * 0.87, 0.008, 0.048);
        for (const offset of [-0.33, 0.33]) {
          part(frame, box, thresholdMaterial, center + offset * length, 0.008, side * (opening / 2 + 0.16), 0.058, 0.008, 0.14);
        }
      }
      root.add(pivot, frame);
      return { pivot, jambs, slab, frame, shadowMatrix, strip, door, wasOpen: null };
    });
  }

  function buildControls(world) {
    for (const { node } of controlMeshes) root.remove(node);
    controlMeshes = [...(world.security?.panels ?? []), ...(world.lightSwitches ?? [])].map(control => {
      const type = control.targetLightIds ? 'light' : control.linkedCameraId ? 'camera' : 'alarm';
      const node = new Group();
      const mount = wallMount(control, world.walls);
      placeOnGround(node, mount.point, 0.97);
      node.rotation.y = yawFromHeading(mount.angle);
      node.name = `${type} control`;
      const width = type === 'light' ? 0.39 : 0.57;
      part(node, housing, frameMaterial, 0.048, 0, 0, 0.14, 0.36, width);
      part(node, housing, doorMaterial, 0.134, 0.006, 0, 0.16, 0.28, width * 0.84);
      const indicator = part(node, box, activePanel[type], 0.211, 0.089, 0, 0.047, 0.057, width * 0.64);
      const halo = new Sprite(panelGlows.get(indicator.material));
      halo.position.set(0.255, 0.089, 0);
      halo.scale.setScalar(0.58);
      freezeTransform(halo);
      node.add(halo);
      freezeTransform(node);
      root.add(node);
      return { node, control, indicator, halo, type, wall: mount.wall };
    });
  }

  function update(world, options, camera, cutawayTargets, mobile) {
    mask.draw(world.player, options.sight);
    const levelChanged = world !== worldRef;
    if (levelChanged) {
      worldRef = world;
      applyTheme(world.theme ?? 'facility');
      const { x, y, w, h } = world.bounds;
      placeOnGround(floor, { x: x + w / 2, y: y + h / 2 });
      floor.scale.set(w * UNIT, h * UNIT, 1);
      foundation.position.copy(floor.position).setY(-0.15);
      foundation.scale.set(w * UNIT + 46, h * UNIT + 46, 1);
      freezeTransform(floor);
      freezeTransform(foundation);
      for (const texture of Object.values(textures.floor)) texture.repeat.set(w / 112, h / 112);
      buildDoors(world);
      buildControls(world);
      frameShadow(world.bounds);
    }
    const wallsChanged = syncWalls(world, levelChanged);
    let shadowDirty = wallsChanged;
    if (mobile !== mobileRef) {
      mobileRef = mobile;
      moon.shadow.map?.dispose();
      moon.shadow.map = null;
      moon.shadow.mapSize.setScalar(mobile ? 512 : 1024);
      corridorLights[2].light.visible = !mobile;
      shadowDirty = true;
    }
    if (showColliders) drawColliderFootprints(movementObstacles(world));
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
      const { door, pivot, jambs, slab, shadowMatrix, strip } = entry;
      if (door.isOpen !== entry.wasOpen) {
        entry.wasOpen = door.isOpen;
        const yaw = yawFromHeading(doorLeafPose(door, Number(door.isOpen)).angle);
        shadowMatrix.makeRotationY(yaw).setPosition(pivot.position).multiply(slab.matrix);
        shadowDirty = true;
      }
      pivot.rotation.y = yawFromHeading(doorLeafPose(door).angle);
      const heightScale = hidesActor(doorFootprint(door), 1.44) ? 0.2 : 1;
      pivot.scale.y = heightScale;
      jambs.scale.y = heightScale;
      strip.material = door.locked ? doorStatus[door.keyColor] ?? doorStatus.YELLOW : doorStatus.unlocked;
    }

    // Keep an actor readable when a near wall hides it from the steep perspective.
    // The full footprint remains on screen and the 2D collision/sight is untouched.
    const wallScale = wallBatch?.geometry.attributes.wallScale;
    for (const [wall, entry] of wallEntries) {
      const scale = hidesActor(wall, wallHeight) ? cutawayHeight / wallHeight : 1;
      if (entry.scale === scale) continue;
      entry.scale = scale;
      wallScale.array.fill(scale, entry.offset, entry.offset + entry.count);
      wallScale.addUpdateRange(entry.offset, entry.count);
      wallScale.needsUpdate = true;
    }
    for (const { node, control, indicator, halo, type, wall } of controlMeshes) {
      node.visible = options.contains(control);
      if (!node.visible) continue;
      const lift = wallEntries.get(wall)?.scale === 1 ? 0.97 : 0.20;
      if (node.position.y !== lift) {
        node.position.y = lift;
        node.updateMatrix();
      }
      if (type === 'light') {
        const lights = linkedLights(world, control);
        indicator.material = lights.some(light => light.isOn) ? activePanel.light : lights.length ? idleLight : inactivePanel;
      } else if (type === 'alarm') {
        indicator.material = canUseAlarm(world, control) ? activePanel.alarm :
          !control.sabotaged && facilityAlarmActive(world) ? doorStatus.RED : inactivePanel;
      } else {
        const active = !control.sabotaged &&
          (world.security?.cameras ?? []).some(camera => camera.id === control.linkedCameraId && !camera.disabled);
        indicator.material = active ? activePanel.camera : inactivePanel;
      }
      const glow = panelGlows.get(indicator.material);
      halo.visible = !!glow;
      if (glow) halo.material = glow;
    }

    lightPools.update(world.lights, options.walls, levelChanged);

    const active = (world.lights ?? []).filter(fixture => fixture.isOn && fixture.radius > 0)
      .sort((a, b) => distanceSq(a, options.origin) - distanceSq(b, options.origin));
    for (let i = 0; i < corridorLights.length; i++) {
      const entry = corridorLights[i], fixture = i === 2 && mobile ? null : active[i];
      const { light } = entry;
      light.intensity = fixture ? 4.65 : 0;
      if (!fixture) {
        entry.fixture = null;
        continue;
      }
      if (fixture !== entry.fixture) {
        entry.fixture = fixture;
        placeOnGround(light, fixture, 1.23);
        light.color.set(fixtureColor(fixture));
      }
    }
    return shadowDirty;
  }

  return { update };
}

const distanceSq = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
