import * as THREE from 'three';
import type { ResourceScope } from '@/engine/core/resources';
import type { InteractableDefinition } from '@/engine/core/type';
import type { InteractableRegistry } from '@/engine/interactions/registry';
import { GAME_CONFIG } from '@/engine/core/const';
import { createCasualExplorerRig } from '@/engine/character/humanoid';
import { createFootstepParticleSystem } from '@/engine/environment/dust';
import { createOrganicGrassTexture, createStoneTexture } from '@/engine/materials/textures';
import { createPbrWaterMaterial, type PbrWaterHandle } from '@/engine/renderer/water';
import {
  createDaNangPbrMaterialCatalog,
  createSyntheticRockCatalog,
  type DaNangPbrMaterialCatalog,
} from '@/world-assets';
import { PrefabRegistry } from '@/world-core/registries/prefabs';
import { syntheticManifest } from './zones/manifest';
import { INITIAL_INTERACTABLE_FIXTURES } from './zones/fixtures';
import type { TerrainProvider } from '@/engine/terrain/type';
import { requireElevation } from '@/engine/terrain/type';
import {
  bachDangFlattenedElevation,
  DRAGON_BRIDGE_DECK_CORRIDOR,
  HAN_BRIDGE_DECK_CORRIDOR,
  HAN_RIVER_CORRIDOR,
  NGA6_ROAD_CORRIDOR,
} from './bach-dang';
import { buildTerrainMesh } from './terrain-mesh';
import { ROUTE_WAYPOINTS } from './route';
import { APEC_PARK_DOME } from './nga6';
import { PLATFORM_COLLIDERS, TREE_COLLIDERS, syntheticTerrainProvider } from './zones/synthetic-terrain';
import { buildGisLayer, type GisLayerResult } from './gis-layer';
import type { DanangGisData } from './data-assets';

/**
 * Sky dome radius by world scale (QA rendered 2026-12-28, P1-1): the
 * 225 m synthetic dome sat inside the 7.2 km DEM window, so from any
 * viewpoint where the camera was not inside it the sky rendered as a
 * blue disc cutting the scene. The DEM dome must stay inside the
 * camera far plane (~12.2 km diagonal × 1.2) while enclosing the whole
 * coverage window; the runtime also centres it on the camera.
 */
export function resolveSkyDomeRadiusMeters(isGeographic: boolean): number {
  return isGeographic ? 6000 : 225;
}

/**
 * West shore line of the Han River along Bach Dang: route
 * centreline x (interpolated over the Bach Dang waypoints) plus
 * the 23.5 m promenade edge, +0.5 m. Terrain vertices east of
 * this line are river channel and are carved under the water
 * plane (terrain-mesh.ts); west of it is street/promenade.
 */
export function bachDangWestShoreX(zMeters: number): number {
  const points = ROUTE_WAYPOINTS.filter((p) => p.z >= -1930 && p.z <= -740 && p.x < 2500).sort((a, b) => a.z - b.z);
  if (points.length === 0) return 2370;
  if (zMeters <= points[0]!.z) return points[0]!.x + 24;
  const last = points[points.length - 1]!;
  if (zMeters >= last.z) return last.x + 24;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (zMeters <= b.z) {
      const t = (zMeters - a.z) / (b.z - a.z || 1);
      return a.x + (b.x - a.x) * t + 24;
    }
  }
  return last.x + 24;
}

/** East shore line (Tran Hung Dao quay edge, see east-bank.ts). */
export function hanEastShoreX(): number {
  return 2888;
}

/** Procedural blue-green ripple texture for the Han River surface. */
function riverRippleTexture(scope: ResourceScope): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx && typeof ctx.beginPath === 'function') {
    ctx.fillStyle = '#2e7f8c';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 220; i++) {
      const y = (i * 37) % 256;
      const x = (i * 91) % 256;
      const len = 18 + ((i * 29) % 64);
      const streakPalette = ['rgba(191,232,228,0.5)', 'rgba(31,95,110,0.45)', 'rgba(120,190,196,0.4)'];
      ctx.strokeStyle = streakPalette[i % 3]!;
      ctx.lineWidth = i % 5 === 0 ? 2.4 : 1.3;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + len / 2, y + ((i % 5) - 2) * 1.6, x + len, y);
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(42, 72);
  texture.anisotropy = 8;
  return scope.own(texture);
}

/**
 * Riverfront dressing for the DEM world (owner QA 2026-12-30:
 * flat green river, grass levee, no visible quay/boats): a
 * blue-green reflective ripple water surface, a paved vertical
 * quay wall + coping + foam line along the Bach Dang shore
 * (covering the DEM bank slope), river steps with landings, and
 * moored cruise boats alongside the quay. The detailed segment /
 * route builders already draw promenade, railing and embankment;
 * this layer makes the water edge itself read as a city quay.
 * If the GIS layer built its own water plane it is re-materialled
 * in place; otherwise a channel plane is added here.
 */
function buildRiverfrontDressing(
  scope: ResourceScope,
  gisGroup: THREE.Group | null,
  pbrCatalog: DaNangPbrMaterialCatalog
): { readonly group: THREE.Group; readonly pbrWater: PbrWaterHandle } {
  const group = new THREE.Group();
  group.name = 'han-riverfront-dressing';
  const waterTexture = riverRippleTexture(scope);
  const pbrWater = createPbrWaterMaterial(scope, {
    normalMap: pbrCatalog.waterNormalMap,
    albedoMap: waterTexture,
    dayColorHex: 0x3b848c,
    sunsetColorHex: 0x365468,
    nightColorHex: 0x091622,
    repeatX: 22,
    repeatY: 44,
  });
  let waterMesh: THREE.Mesh | null = null;
  gisGroup?.traverse((object) => {
    if (object.name === 'han-river-water' && object instanceof THREE.Mesh) waterMesh = object;
  });
  if (waterMesh !== null) {
    (waterMesh as THREE.Mesh).material = pbrWater.material;
    (waterMesh as THREE.Mesh).receiveShadow = true;
    (waterMesh as THREE.Mesh).onBeforeRender = () => undefined;
  } else {
    const geometry = scope.own(new THREE.PlaneGeometry(620, 1780, 1, 1));
    geometry.rotateX(-Math.PI / 2);
    waterMesh = new THREE.Mesh(geometry, pbrWater.material);
    waterMesh.position.set(2620, 0.18, -1285);
    waterMesh.name = 'han-river-water';
    waterMesh.receiveShadow = true;
    group.add(waterMesh);
  }

  // APEC shell: re-centre/rescale to the park position clear of
  // the Nga 6 arms (nga6.ts APEC_PARK_DOME) until bach-dang.ts
  // adopts those coordinates for geometry + collider.
  gisGroup?.traverse((object) => {
    if (
      (object.name === 'apec-shell-pavilion' || object.name === 'apec-shell-lattice') &&
      object instanceof THREE.Mesh
    ) {
      const geometry = object.geometry as THREE.BufferGeometry;
      geometry.computeBoundingBox();
      const bounds = geometry.boundingBox;
      if (!bounds) return;
      const sizeX = bounds.max.x - bounds.min.x;
      if (sizeX <= 0) return;
      const targetDiameter = APEC_PARK_DOME.diameterXMeters + (object.name.includes('lattice') ? 1.2 : 0);
      const scale = targetDiameter / sizeX;
      const centreX = (bounds.min.x + bounds.max.x) / 2;
      const centreZ = (bounds.min.z + bounds.max.z) / 2;
      geometry.translate(-centreX, -bounds.min.y, -centreZ);
      geometry.scale(scale, scale, scale);
      geometry.translate(APEC_PARK_DOME.x, bounds.min.y, APEC_PARK_DOME.z);
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
    }
  });

  // Quay wall / coping / foam as vertex-coloured quads along shore.
  const positions: number[] = [];
  const colors: number[] = [];
  const quad = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    d: readonly [number, number, number],
    rgb: readonly [number, number, number]
  ) => {
    for (const p of [a, b, c, a, c, d]) {
      positions.push(p[0], p[1], p[2]);
      colors.push(rgb[0], rgb[1], rgb[2]);
    }
  };
  const wallRgb: readonly [number, number, number] = [0.42, 0.45, 0.46];
  const copingRgb: readonly [number, number, number] = [0.85, 0.87, 0.84];
  const foamRgb: readonly [number, number, number] = [0.88, 0.94, 0.92];
  for (let z = -1900; z < -780; z += 25) {
    const z2 = z + 25;
    const x1 = bachDangWestShoreX(z);
    const x2 = bachDangWestShoreX(z2);
    // Vertical-ish paved wall: promenade edge down to the water.
    quad([x1 - 0.5, 5.32, z], [x2 - 0.5, 5.32, z2], [x2 + 3.0, 0.05, z2], [x1 + 3.0, 0.05, z], wallRgb);
    // Pale coping strip on top of the wall.
    quad([x1 - 1.4, 5.38, z], [x2 - 1.4, 5.38, z2], [x2 + 0.4, 5.38, z2], [x1 + 0.4, 5.38, z], copingRgb);
    // Foam/waterline strip at the toe.
    quad([x1 + 2.4, 0.26, z], [x2 + 2.4, 0.26, z2], [x2 + 4.4, 0.22, z2], [x1 + 4.4, 0.22, z], foamRgb);
  }
  const quayGeometry = scope.own(new THREE.BufferGeometry());
  quayGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  quayGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  quayGeometry.computeVertexNormals();
  const quayMesh = new THREE.Mesh(
    quayGeometry,
    scope.own(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        bumpMap: pbrCatalog.concrete.bumpMap,
        bumpScale: 0.08,
        roughnessMap: pbrCatalog.concrete.roughnessMap,
        roughness: 0.88,
        metalness: 0.04,
        side: THREE.DoubleSide,
      })
    )
  );
  quayMesh.name = 'bach-dang-quay-wall';
  quayMesh.receiveShadow = true;
  group.add(quayMesh);

  // River steps + landings + moored cruise boats.
  const stepMaterial = scope.own(new THREE.MeshStandardMaterial({ color: 0xc9c2b4, roughness: 0.95 }));
  const hullMaterial = scope.own(new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.5 }));
  const stripeMaterial = scope.own(new THREE.MeshStandardMaterial({ color: 0x0b5fa5, roughness: 0.55 }));
  const glassMaterial = scope.own(
    new THREE.MeshStandardMaterial({ color: 0x1e3a4c, emissive: 0xffc46b, emissiveIntensity: 0.35, roughness: 0.3 })
  );
  const canopyMaterial = scope.own(new THREE.MeshStandardMaterial({ color: 0x9d2c2c, roughness: 0.8 }));
  const bulbMaterial = scope.own(
    new THREE.MeshStandardMaterial({ color: 0xfff2c4, emissive: 0xffc46b, emissiveIntensity: 1.5, roughness: 0.4 })
  );
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(scope.own(new THREE.BoxGeometry(w, h, d)), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  for (const boatZ of [-980, -1350, -1700]) {
    const shoreX = bachDangWestShoreX(boatZ);
    for (let i = 0; i < 8; i++) {
      box(0.9, 0.24, 5.5, stepMaterial, shoreX + 0.9 + i * 0.85, 4.95 - i * 0.52, boatZ);
    }
    box(3.6, 0.35, 7, stepMaterial, shoreX + 8.8, 0.85, boatZ);
    for (const bollardZ of [boatZ - 15, boatZ + 15]) {
      const bollard = new THREE.Mesh(scope.own(new THREE.CylinderGeometry(0.16, 0.2, 0.55, 10)), stripeMaterial);
      bollard.position.set(shoreX - 0.9, 5.6, bollardZ);
      group.add(bollard);
    }
    // Moored cruise boat parallel to the quay, bow north.
    const bx = shoreX + 17;
    const hull = box(7.6, 1.9, 38, hullMaterial, bx, 0.95, boatZ);
    hull.name = 'moored-cruise-boat';
    box(7.8, 0.55, 38.2, stripeMaterial, bx, 1.75, boatZ);
    box(6.4, 2.1, 30, glassMaterial, bx, 3.05, boatZ + 1);
    box(6.8, 0.3, 32, hullMaterial, bx, 4.25, boatZ + 1);
    box(5.6, 1.9, 22, hullMaterial, bx, 5.35, boatZ + 2);
    box(6.2, 0.35, 25, canopyMaterial, bx, 6.5, boatZ + 2);
    box(5.8, 0.9, 5, hullMaterial, bx, 2.3, boatZ - 18.5);
    const mast = new THREE.Mesh(scope.own(new THREE.CylinderGeometry(0.07, 0.1, 5.5, 8)), stripeMaterial);
    mast.position.set(bx, 8.6, boatZ - 8);
    group.add(mast);
    for (let z = -14; z <= 14; z += 4) {
      for (const side of [-1, 1]) {
        const bulb = new THREE.Mesh(scope.own(new THREE.SphereGeometry(0.16, 10, 8)), bulbMaterial);
        bulb.position.set(bx + side * 3.3, 6.15, boatZ + 2 + z * 0.8);
        group.add(bulb);
      }
    }
  }
  return { group, pbrWater };
}

/**
 * Han swing pivot dressing (owner QA: pivot/operator house not
 * visible, deck furniture inside railing): a lit circular operator
 * annex south of the pivot with window band + sign + roof beacon,
 * a pale pivot bearing ring on the pier, and — added INTO the
 * rotating swing group so they travel with the span — sidewalk
 * benches and globe lamps inside the railing (lateral 5.15 m <
 * railing 6.27 m; see han-bridge.ts HAN_DECK_FURNITURE).
 */
function buildHanPivotDressing(scope: ResourceScope, gisLayer: GisLayerResult): THREE.Group {
  const group = new THREE.Group();
  group.name = 'han-pivot-dressing';
  const pivot = gisLayer.bridgeNight.hanSwingPivot;
  if (!pivot) return group;
  const wall = scope.own(new THREE.MeshStandardMaterial({ color: 0xe8edf2, roughness: 0.7 }));
  const blue = scope.own(new THREE.MeshStandardMaterial({ color: 0x1d5fa8, roughness: 0.55 }));
  const glass = scope.own(
    new THREE.MeshStandardMaterial({ color: 0x1e3a4c, emissive: 0xffc46b, emissiveIntensity: 1.1, roughness: 0.3 })
  );
  const beacon = scope.own(
    new THREE.MeshStandardMaterial({ color: 0xffdddd, emissive: 0xef4444, emissiveIntensity: 2.2, roughness: 0.4 })
  );
  const add = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number
  ) => {
    const mesh = new THREE.Mesh(scope.own(geo), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  // Operator annex on the pier south of the turntable: taller than
  // the buried control house so its lit windows/roof read from the
  // promenade and deck, still clear of the rotating deck skirt
  // (centre 11.5 m south of pivot, deck half width 6.45 m).
  const house = new THREE.Group();
  house.position.set(pivot.x, pivot.deckY, pivot.z + 11.5);
  house.name = 'han-operator-house';
  group.add(house);
  add(house, new THREE.CylinderGeometry(3.4, 3.7, 5.6, 20), wall, 0, -6.4, 0);
  add(house, new THREE.CylinderGeometry(3.55, 3.55, 1.5, 20), glass, 0, -4.6, 0);
  add(house, new THREE.CylinderGeometry(3.9, 3.5, 0.5, 20), blue, 0, -3.35, 0);
  add(house, new THREE.ConeGeometry(3.2, 1.7, 20), blue, 0, -2.25, 0);
  add(house, new THREE.SphereGeometry(0.32, 12, 10), beacon, 0, -1.15, 0);
  add(house, new THREE.BoxGeometry(4.6, 0.9, 0.18), blue, 0, -5.9, 3.62);
  // Pivot bearing ring: pale disc + blue rim under the turntable,
  // visible in the gap between pier top and rotating deck.
  add(group, new THREE.CylinderGeometry(10.6, 10.6, 0.55, 36), wall, pivot.x, pivot.deckY - 3.55, pivot.z);
  add(group, new THREE.CylinderGeometry(10.9, 10.9, 0.3, 36), blue, pivot.x, pivot.deckY - 3.95, pivot.z);
  // Deck furniture inside the railing, riding the swing span.
  const swing = gisLayer.bridgeNight.hanSwing;
  if (swing) {
    const benchMat = scope.own(new THREE.MeshStandardMaterial({ color: 0x7a5230, roughness: 0.9 }));
    const globeMat = scope.own(
      new THREE.MeshStandardMaterial({ color: 0xfff2c4, emissive: 0xffd27a, emissiveIntensity: 1.9, roughness: 0.4 })
    );
    const poleMat = scope.own(new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.55, metalness: 0.5 }));
    for (const side of [-1, 1]) {
      for (const along of [-44, -24, 24, 44]) {
        const bench = add(swing, new THREE.BoxGeometry(2.2, 0.14, 0.62), benchMat, along, 0.55, side * 5.15);
        bench.name = 'han-deck-bench';
        add(swing, new THREE.BoxGeometry(2.2, 0.5, 0.12), benchMat, along, 0.85, side * 5.48);
        add(swing, new THREE.BoxGeometry(0.5, 0.5, 0.5), poleMat, along - 0.8, 0.28, side * 5.15);
        add(swing, new THREE.BoxGeometry(0.5, 0.5, 0.5), poleMat, along + 0.8, 0.28, side * 5.15);
      }
      for (const along of [-34, 0, 34]) {
        if (along === 0) continue; // pylon legs occupy the centre
        add(swing, new THREE.CylinderGeometry(0.06, 0.09, 3.4, 8), poleMat, along, 1.73, side * 5.6);
        const globe = add(swing, new THREE.SphereGeometry(0.3, 14, 12), globeMat, along, 3.62, side * 5.6);
        globe.name = 'han-deck-globe-lamp';
      }
    }
  }
  return group;
}

/** The archived test environment uses synthetic local meters, not surveyed city geometry. */
export function createDaNangScene(
  registry: InteractableRegistry,
  scope: ResourceScope,
  terrain: TerrainProvider = syntheticTerrainProvider,
  options: { gisEnabled?: boolean; gisData?: DanangGisData | null } = {}
) {
  const scene = new THREE.Scene();
  // Phase 16: a geographic DEM world is kilometres across, so its fog must
  // be far thinner than the 180 m synthetic world's, or the terrain would
  // be fully fogged a few hundred metres from the player.
  const isDem = terrain.metadata.isGeographic;
  const fog = new THREE.FogExp2(0xbae6fd, isDem ? 0.00025 : 0.0055);
  scene.fog = fog;
  // 4. Dynamic Atmospheric Sky Dome
  // Initial uniforms match the bright clear-day palette (sky-mapping.ts),
  // never navy: the environment system lerps from these, so a dark seed
  // showed as a dark steel-blue upper sky for the first seconds / after
  // reload at midday (live defect 2026-12-29 13:12, 100% overcast).
  const skyUniforms = {
    uTopColor: { value: new THREE.Color(0x4f9be0) },
    uHorizonColor: { value: new THREE.Color(0xd9f0fb) },
    uSunGlowColor: { value: new THREE.Color(0xfde047) },
    uSunDirection: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
    uTwilightWeight: { value: 0.0 },
  };

  const skyDomeGeo = scope.own(new THREE.SphereGeometry(resolveSkyDomeRadiusMeters(isDem), 32, 24));
  const skyDomeMat = scope.own(
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      // Palette hexes are authored as final sRGB sky colours (asserted by
      // luminance in sky-mapping tests), so skip ACES tone mapping; the
      // colorspace_fragment include below still converts the linear
      // working-space uniform values back to sRGB for display. Without
      // that include the raw linear values hit the framebuffer and a
      // light grey-blue overcast top (0x93aec2) rendered as dark steel
      // blue (~0x4d6e8c) — the 2026-12-29 midday defect.
      toneMapped: false,
      vertexShader: `
        varying vec3 vWorldDirection;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldDirection = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunGlowColor;
        uniform vec3 uSunDirection;
        uniform float uTwilightWeight;
        varying vec3 vWorldDirection;
        void main() {
          vec3 dir = normalize(vWorldDirection);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 baseSky = mix(uHorizonColor, uTopColor, pow(h, 0.55));
          float sunCos = max(dot(dir, normalize(uSunDirection)), 0.0);
          float halo = pow(sunCos, 8.0) * (0.28 + 0.45 * uTwilightWeight);
          float horizonBand = pow(1.0 - h, 4.0) * max(sunCos, 0.15) * uTwilightWeight * 0.65;
          vec3 finalColor = baseSky + uSunGlowColor * (halo + horizonBand);
          gl_FragColor = vec4(finalColor, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );
  const skyDomeMesh = new THREE.Mesh(skyDomeGeo, skyDomeMat);
  skyDomeMesh.frustumCulled = false;
  scene.add(skyDomeMesh);

  // 5. Night Starfield
  const starCount = 450;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(0.12 + Math.random() * 0.88);
    const r = 205;
    starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = r * Math.cos(phi);
    starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = scope.own(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starMat = scope.own(
    new THREE.PointsMaterial({
      color: 0xf8fafc,
      size: 1.45,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      fog: false,
    })
  );
  const starField = new THREE.Points(starGeo, starMat);
  scene.add(starField);

  // 6. Celestial Sun Disc & Night Moon Disc
  const sunOrbGeo = scope.own(new THREE.SphereGeometry(5.5, 20, 20));
  const sunOrbMat = scope.own(
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      fog: false,
    })
  );
  const sunOrb = new THREE.Mesh(sunOrbGeo, sunOrbMat);
  scene.add(sunOrb);

  const moonOrbGeo = scope.own(new THREE.SphereGeometry(4.0, 16, 16));
  const moonOrbMat = scope.own(
    new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.0,
      fog: false,
    })
  );
  const moonOrb = new THREE.Mesh(moonOrbGeo, moonOrbMat);
  scene.add(moonOrb);

  // 7. Dynamic Cloud System
  const cloudsGroup = new THREE.Group();
  const cloudGeo = scope.own(new THREE.DodecahedronGeometry(1, 1));
  const cloudMat = scope.own(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.0,
      transparent: true,
      opacity: 0.78,
    })
  );

  const cloudClusters: {
    group: THREE.Group;
    baseX: number;
    baseZ: number;
    baseScale: number;
  }[] = [];

  for (let i = 0; i < 24; i++) {
    const cluster = new THREE.Group();
    const angle = (i / 24) * Math.PI * 2 + (i % 3) * 0.2;
    const dist = 28 + (i % 6) * 24;
    const baseX = Math.cos(angle) * dist;
    const baseZ = Math.sin(angle) * dist;
    // Higher + smaller puffs: y 34-52 m with ~9 m puffs read as
    // low grey boulders over the promenade (owner QA).
    cluster.position.set(baseX, 95 + (i % 5) * 16, baseZ);

    const puffCount = 4 + (i % 3);
    for (let p = 0; p < puffCount; p++) {
      const puff = new THREE.Mesh(cloudGeo, cloudMat);
      puff.position.set((p - 1.5) * 5.2, (p % 2) * 1.6, ((p + i) % 2) * 3.2);
      puff.scale.set(3.1 + (p % 2) * 1.2, 1.35, 2.6 + (p % 3) * 0.8);
      cluster.add(puff);
    }
    cloudsGroup.add(cluster);
    cloudClusters.push({
      group: cluster,
      baseX,
      baseZ,
      baseScale: 0.85 + (i % 4) * 0.15,
    });
  }
  scene.add(cloudsGroup);

  // 8. Dynamic Rain Particle System
  const maxRainDrops = GAME_CONFIG.maxRainParticles;
  const rainPositions = new Float32Array(maxRainDrops * 6);
  const rainDropMeta: {
    x: number;
    y: number;
    z: number;
    speedMult: number;
  }[] = [];

  for (let i = 0; i < maxRainDrops; i++) {
    const rx = (Math.random() - 0.5) * 52;
    const ry = Math.random() * 26;
    const rz = (Math.random() - 0.5) * 52;
    rainDropMeta.push({
      x: rx,
      y: ry,
      z: rz,
      speedMult: 0.85 + Math.random() * 0.35,
    });
  }

  const rainGeo = scope.own(new THREE.BufferGeometry());
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  rainGeo.setDrawRange(0, 0);
  const rainMat = scope.own(
    new THREE.LineBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    })
  );
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  scene.add(rainLines);

  // Rain splash rings on the ground around the player (animated by
  // environment/simulation.ts only while it is raining; wet ground
  // itself is the terrain roughness/metalness lerp there).
  const splashCount = 140;
  const splashGeo = scope.own(new THREE.RingGeometry(0.32, 0.42, 18));
  splashGeo.rotateX(-Math.PI / 2);
  const splashMat = scope.own(
    new THREE.MeshBasicMaterial({ color: 0xdff3ff, transparent: true, opacity: 0, depthWrite: false })
  );
  const splashMesh = scope.own(new THREE.InstancedMesh(splashGeo, splashMat, splashCount));
  splashMesh.frustumCulled = false;
  splashMesh.name = 'rain-splash-rings';
  const splashSeeds = Array.from({ length: splashCount }, (_, i) => ({
    dx: ((i * 37) % 41) - 20 + ((i * 13) % 7) * 0.3,
    dz: ((i * 53) % 41) - 20 + ((i * 17) % 7) * 0.3,
    phase: (i % 20) / 20,
  }));
  scene.add(splashMesh);

  // 9. Dynamic Lighting Setup
  const ambientLight = new THREE.AmbientLight(0xdbeafe, 0.38);
  scene.add(ambientLight);

  const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x3f6212, 0.65);
  hemiLight.position.set(0, 60, 0);
  scene.add(hemiLight);

  const mainDirLight = new THREE.DirectionalLight(0xfffbeb, 1.85);
  mainDirLight.position.set(55, 72, 42);
  mainDirLight.castShadow = true;
  mainDirLight.shadow.mapSize.width = 2048;
  mainDirLight.shadow.mapSize.height = 2048;
  mainDirLight.shadow.camera.near = 2;
  mainDirLight.shadow.camera.far = 185;
  const shadowExtent = 44;
  mainDirLight.shadow.camera.left = -shadowExtent;
  mainDirLight.shadow.camera.right = shadowExtent;
  mainDirLight.shadow.camera.top = shadowExtent;
  mainDirLight.shadow.camera.bottom = -shadowExtent;
  mainDirLight.shadow.bias = -0.0004;
  mainDirLight.shadow.normalBias = 0.04;
  scope.own(mainDirLight.shadow);
  scene.add(mainDirLight);
  scene.add(mainDirLight.target);

  // 10. Sculpted 3D Terrain Mesh — built from the active provider only.
  // Synthetic keeps the 180 m / 128-segment mesh; a DEM provider sizes
  // the mesh from its coverage and raster dimensions (Phase 16).
  const grassTexture = scope.own(createOrganicGrassTexture());
  const stoneTexture = scope.own(createStoneTexture());

  // DEM terrain must NOT carry the grass texture: map × vertex
  // colour turned blue-green water cells and grey urban lowland
  // into a flat green grid (owner QA 2026-12-30). The synthetic
  // world keeps its grass map; the DEM reads from vertex colours.
  const terrainMat = scope.own(
    new THREE.MeshStandardMaterial({
      ...(isDem ? {} : { map: grassTexture }),
      vertexColors: true,
      roughness: isDem ? 0.96 : 0.88,
      metalness: 0.0,
    })
  );
  const { mesh: terrainMesh } = buildTerrainMesh(
    scope,
    terrain,
    terrainMat,
    isDem
      ? { ...HAN_RIVER_CORRIDOR, westShoreXMeters: bachDangWestShoreX, eastShoreXMeters: hanEastShoreX }
      : undefined,
    isDem ? [HAN_BRIDGE_DECK_CORRIDOR, DRAGON_BRIDGE_DECK_CORRIDOR, NGA6_ROAD_CORRIDOR] : undefined,
    isDem ? bachDangFlattenedElevation : undefined
  );
  scene.add(terrainMesh);

  // 10.5 Real GIS roads & buildings (Phase 17, additive only; part of
  // the default entry since 2026-12-28). Built only when GIS is on
  // AND the terrain is geographic: kilometre-scale OSM features have no
  // meaning on the 180 m synthetic world. No synthetic content is
  // hidden or removed for GIS — there are no synthetic buildings or
  // roads in the scene; the layer adds real features on top.
  let gisLayer: GisLayerResult | null = null;
  // The GIS asset is lazy-loaded (see data-assets.ts): without the
  // loaded data there is nothing honest to build, so the layer stays
  // absent and the HUD/diagnostics report the load state instead.
  if (options.gisEnabled === true && terrain.metadata.isGeographic && options.gisData) {
    gisLayer = buildGisLayer(scope, terrain, options.gisData);
    scene.add(gisLayer.group);
  }
  // Riverfront dressing (PBR normal-mapped reflective water, quay wall,
  // moored cruise boats, APEC dome placement) for every DEM scene.
  let pbrWater: PbrWaterHandle | null = null;
  if (isDem) {
    const pbrCatalog = gisLayer?.pbrCatalog ?? createDaNangPbrMaterialCatalog(scope);
    const riverfront = buildRiverfrontDressing(scope, gisLayer?.group ?? null, pbrCatalog);
    pbrWater = riverfront.pbrWater;
    scene.add(riverfront.group);
  }
  if (isDem && gisLayer) scene.add(buildHanPivotDressing(scope, gisLayer));

  // 11. Origin Compass Plaza & Winding Cobblestone Trail
  const envGroup = new THREE.Group();

  const spawnPlazaGeo = scope.own(new THREE.CylinderGeometry(3.4, 3.8, 0.12, 32));
  const spawnPlazaMat = scope.own(
    new THREE.MeshStandardMaterial({
      map: stoneTexture,
      color: 0x94a3b8,
      roughness: 0.72,
    })
  );
  const spawnPlaza = new THREE.Mesh(spawnPlazaGeo, spawnPlazaMat);
  // The plaza marks the synthetic origin spawn. In the DEM world the
  // spawn is the Bach Dang promenade (detailed segment in
  // bach-dang.ts), where a synthetic plaza disc would read as a fake
  // prop on the real street, so plaza + ring are synthetic-only.
  spawnPlaza.position.set(terrain.spawnPosition[0], terrain.spawnPosition[1] + 0.02, terrain.spawnPosition[2]);
  spawnPlaza.receiveShadow = true;
  if (!isDem) envGroup.add(spawnPlaza);

  const spawnRingGeo = scope.own(new THREE.RingGeometry(2.6, 2.85, 36));
  spawnRingGeo.rotateX(-Math.PI / 2);
  const spawnRingMat = scope.own(
    new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      roughness: 0.4,
    })
  );
  const spawnRing = new THREE.Mesh(spawnRingGeo, spawnRingMat);
  spawnRing.position.set(terrain.spawnPosition[0], terrain.spawnPosition[1] + 0.09, terrain.spawnPosition[2]);
  if (!isDem) envGroup.add(spawnRing);

  const stepStoneGeo = scope.own(new THREE.CylinderGeometry(0.65, 0.72, 0.08, 10));
  const stepStoneMat = scope.own(
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.8,
    })
  );
  // The winding step-stone path is synthetic-scene dressing; a DEM world
  // has no synthetic path, so the stones are omitted there.
  if (!isDem) {
    for (let z = -48; z <= 48; z += 2.6) {
      if (Math.abs(z) < 4) continue;
      const sx = Math.sin(z * 0.08) * 3.5 + (((z * 13) % 3) - 1) * 0.25;
      const sy = requireElevation(terrain.sampleElevation(sx, z), sx, z);
      const stone = new THREE.Mesh(stepStoneGeo, stepStoneMat);
      stone.position.set(sx, sy + 0.03, z);
      stone.rotation.y = z * 0.5;
      stone.scale.set(1.1, 1, 0.85);
      stone.receiveShadow = true;
      stone.castShadow = true;
      envGroup.add(stone);
    }
  }

  // 11.5 Automatic Night Pathway Lanterns
  const lanternPositions: [number, number][] = [
    [-4.2, -3.5],
    [4.2, -3.5],
    [-4.5, -16],
    [3.8, -28],
    [-3.5, 16],
    [4.5, 28],
  ];
  const lanternPostMat = scope.own(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.5,
      metalness: 0.5,
    })
  );
  const lanternBulbMat = scope.own(
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.0,
      roughness: 0.2,
    })
  );
  const lanternLights: THREE.PointLight[] = [];

  // Lanterns/bushes/fixtures/grass below are synthetic-scene dressing
  // placed around the origin plaza; in a DEM/GIS world they read as
  // fake props mixed into the real city (QA rendered 2026-12-28,
  // P2-2), so they are omitted there like trees/platforms/rocks.
  // The DEM spawn needs no marker: it is the Bach Dang promenade.
  (isDem ? [] : lanternPositions).forEach(([lx, lz], idx) => {
    const ly = requireElevation(terrain.sampleElevation(lx, lz), lx, lz);
    const lanternGroup = new THREE.Group();
    lanternGroup.position.set(lx, ly, lz);

    const post = new THREE.Mesh(scope.own(new THREE.CylinderGeometry(0.08, 0.11, 2.8, 10)), lanternPostMat);
    post.position.y = 1.4;
    post.castShadow = true;
    lanternGroup.add(post);

    const cap = new THREE.Mesh(scope.own(new THREE.ConeGeometry(0.32, 0.22, 8)), lanternPostMat);
    cap.position.y = 2.95;
    lanternGroup.add(cap);

    const bulb = new THREE.Mesh(scope.own(new THREE.SphereGeometry(0.16, 12, 12)), lanternBulbMat);
    bulb.position.y = 2.75;
    lanternGroup.add(bulb);

    if (idx < 3) {
      const ptLight = new THREE.PointLight(0xfbbf24, 0, 16, 1.6);
      ptLight.position.set(0, 2.7, 0);
      lanternGroup.add(ptLight);
      lanternLights.push(ptLight);
    }

    envGroup.add(lanternGroup);
  });

  // 12. Stepped Stone Platforms — synthetic colliders only. A DEM provider
  // has no platforms (its support surface is the terrain itself), so
  // visual-only platforms the character would fall through are omitted.
  if (!isDem) {
    PLATFORM_COLLIDERS.forEach((plat) => {
      const height = plat.topY - plat.baseY;
      const pGeo = scope.own(new THREE.BoxGeometry(plat.width, height, plat.depth));
      const pMat = scope.own(
        new THREE.MeshStandardMaterial({
          map: stoneTexture,
          color: plat.color,
          roughness: 0.72,
          metalness: 0.08,
        })
      );
      const pMesh = new THREE.Mesh(pGeo, pMat);
      pMesh.position.set(plat.x, plat.baseY + height / 2, plat.z);
      pMesh.castShadow = true;
      pMesh.receiveShadow = true;
      envGroup.add(pMesh);

      const trimGeo = scope.own(new THREE.BoxGeometry(plat.width + 0.16, 0.12, plat.depth + 0.16));
      const trimMat = scope.own(
        new THREE.MeshStandardMaterial({
          color: 0xcbd5e1,
          roughness: 0.6,
        })
      );
      const trimMesh = new THREE.Mesh(trimGeo, trimMat);
      trimMesh.position.set(plat.x, plat.topY - 0.06, plat.z);
      trimMesh.castShadow = true;
      trimMesh.receiveShadow = true;
      envGroup.add(trimMesh);
    });
  }

  const rockCatalog = scope.own(createSyntheticRockCatalog(envGroup, stoneTexture));
  const prefabs = new PrefabRegistry();
  prefabs.register('rock', rockCatalog.factory);
  // The Phase 10 rock manifest places rocks on synthetic heights via the
  // synthetic singleton; in a DEM world the rocks would sit on the wrong
  // surface, so they are omitted there (Phase 17 will add real placement).
  if (!isDem) scope.own(prefabs.loadZone(syntheticManifest, 'phase-10'));

  // 14. Multi-Species Trees with Wind-Responsive Crown Groups
  const trunkMat = scope.own(
    new THREE.MeshStandardMaterial({
      color: 0x5c4033,
      roughness: 0.9,
    })
  );
  const pineLeafMat1 = scope.own(
    new THREE.MeshStandardMaterial({
      color: 0x2d6a4f,
      roughness: 0.78,
    })
  );
  const pineLeafMat2 = scope.own(
    new THREE.MeshStandardMaterial({
      color: 0x40916c,
      roughness: 0.75,
    })
  );
  const oakLeafMat = scope.own(
    new THREE.MeshStandardMaterial({
      color: 0x3a7d44,
      roughness: 0.8,
    })
  );

  const treeCrownGroups: {
    crown: THREE.Group;
    phaseOffset: number;
    x: number;
    z: number;
  }[] = [];

  // Trees are synthetic colliders; a DEM provider has no tree collision,
  // so visual-only trees the character would walk through are omitted.
  if (!isDem) {
    TREE_COLLIDERS.forEach((tree, idx) => {
      const ty = requireElevation(terrain.sampleElevation(tree.x, tree.z), tree.x, tree.z);
      const treeGroup = new THREE.Group();
      treeGroup.position.set(tree.x, ty, tree.z);

      const scale = 0.85 + (idx % 4) * 0.22;
      const trunkGeo = scope.own(new THREE.CylinderGeometry(0.22 * scale, 0.36 * scale, 2.4 * scale, 10));
      const trunkMesh = new THREE.Mesh(trunkGeo, trunkMat);
      trunkMesh.position.y = 1.2 * scale;
      trunkMesh.castShadow = true;
      trunkMesh.receiveShadow = true;
      treeGroup.add(trunkMesh);

      const crownGroup = new THREE.Group();
      crownGroup.position.y = 2.2 * scale;

      if (idx % 3 === 0) {
        const crownGeo = scope.own(new THREE.IcosahedronGeometry(1.65 * scale, 1));
        const c1 = new THREE.Mesh(crownGeo, oakLeafMat);
        c1.position.set(0, 1.1 * scale, 0);
        c1.castShadow = true;
        c1.receiveShadow = true;
        crownGroup.add(c1);

        const c2 = new THREE.Mesh(crownGeo, pineLeafMat2);
        c2.position.set(0.8 * scale, 0.6 * scale, 0.5 * scale);
        c2.scale.setScalar(0.72);
        c2.castShadow = true;
        crownGroup.add(c2);

        const c3 = new THREE.Mesh(crownGeo, pineLeafMat1);
        c3.position.set(-0.75 * scale, 0.7 * scale, -0.45 * scale);
        c3.scale.setScalar(0.68);
        c3.castShadow = true;
        crownGroup.add(c3);
      } else {
        for (let layer = 0; layer < 3; layer++) {
          const coneRadius = (1.85 - layer * 0.42) * scale;
          const coneHeight = (2.2 - layer * 0.3) * scale;
          const coneGeo = scope.own(new THREE.ConeGeometry(coneRadius, coneHeight, 9));
          const coneMesh = new THREE.Mesh(coneGeo, layer % 2 === 0 ? pineLeafMat1 : pineLeafMat2);
          coneMesh.position.y = (0.8 + layer * 1.15) * scale;
          coneMesh.castShadow = true;
          coneMesh.receiveShadow = true;
          crownGroup.add(coneMesh);
        }
      }

      treeGroup.add(crownGroup);
      envGroup.add(treeGroup);
      treeCrownGroups.push({
        crown: crownGroup,
        phaseOffset: idx * 0.75,
        x: tree.x,
        z: tree.z,
      });
    });
  }

  // 15. Decorative Shrubs & Bushes
  const bushGeo = scope.own(new THREE.DodecahedronGeometry(0.55, 1));
  const bushMat = scope.own(
    new THREE.MeshStandardMaterial({
      color: 0x4d903e,
      roughness: 0.82,
    })
  );
  for (let i = 0; !isDem && i < 48; i++) {
    const angle = i * 2.39996;
    const radius = 8 + Math.sqrt(i) * 6.8;
    const bx = Math.cos(angle) * radius;
    const bz = Math.sin(angle) * radius;
    const by = requireElevation(terrain.sampleElevation(bx, bz), bx, bz);

    const bush = new THREE.Mesh(bushGeo, bushMat);
    const s = 0.7 + (i % 4) * 0.25;
    bush.position.set(bx, by + 0.25 * s, bz);
    bush.scale.set(s * 1.2, s * 0.85, s);
    bush.castShadow = true;
    bush.receiveShadow = true;
    envGroup.add(bush);
  }

  // 15.5 PHASE 10: Build & Register 3 Interactive World Test Fixtures around Origin Plaza
  registry.clear();
  const beaconRingGroups: { id: string; ring: THREE.Mesh }[] = [];
  const blockerMeshes: THREE.Object3D[] = [terrainMesh];

  (isDem ? [] : INITIAL_INTERACTABLE_FIXTURES).forEach((def) => {
    const [fxX, , fxZ] = def.worldPosition;
    const groundY = requireElevation(terrain.sampleElevation(fxX, fxZ), fxX, fxZ);
    const fixtureGroup = new THREE.Group();
    fixtureGroup.position.set(fxX, groundY, fxZ);
    fixtureGroup.name = def.id;

    const highlightTargets: THREE.Mesh[] = [];

    const baseMesh = new THREE.Mesh(
      scope.own(new THREE.CylinderGeometry(0.58, 0.7, 0.28, 16)),
      scope.own(
        new THREE.MeshStandardMaterial({
          map: stoneTexture,
          color: 0x334155,
          roughness: 0.65,
          metalness: 0.2,
        })
      )
    );
    baseMesh.position.y = 0.14;
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    fixtureGroup.add(baseMesh);

    const pillarMat = scope.own(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        emissive: new THREE.Color(def.accentColorHex),
        emissiveIntensity: 0.16,
        roughness: 0.45,
        metalness: 0.35,
      })
    );
    const pillarMesh = new THREE.Mesh(scope.own(new THREE.CylinderGeometry(0.32, 0.38, 1.35, 16)), pillarMat);
    pillarMesh.position.y = 0.82;
    pillarMesh.castShadow = true;
    pillarMesh.receiveShadow = true;
    fixtureGroup.add(pillarMesh);
    highlightTargets.push(pillarMesh);

    const coreMat = scope.own(
      new THREE.MeshStandardMaterial({
        color: def.accentColorHex,
        emissive: new THREE.Color(def.accentColorHex),
        emissiveIntensity: 0.45,
        roughness: 0.25,
        metalness: 0.4,
      })
    );
    let coreGeo: THREE.BufferGeometry;
    if (def.type === 'inspect') coreGeo = scope.own(new THREE.OctahedronGeometry(0.32, 0));
    else if (def.type === 'information') coreGeo = scope.own(new THREE.BoxGeometry(0.46, 0.46, 0.46));
    else coreGeo = scope.own(new THREE.SphereGeometry(0.32, 16, 16));
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.position.y = 1.82;
    coreMesh.castShadow = true;
    fixtureGroup.add(coreMesh);
    highlightTargets.push(coreMesh);

    const ringMesh = new THREE.Mesh(
      scope.own(new THREE.TorusGeometry(0.48, 0.04, 10, 28)),
      scope.own(
        new THREE.MeshStandardMaterial({
          color: 0xe2e8f0,
          emissive: new THREE.Color(def.accentColorHex),
          emissiveIntensity: 0.25,
          roughness: 0.3,
          metalness: 0.6,
        })
      )
    );
    ringMesh.position.y = 1.82;
    ringMesh.rotation.x = Math.PI / 3;
    fixtureGroup.add(ringMesh);
    highlightTargets.push(ringMesh);
    beaconRingGroups.push({ id: def.id, ring: ringMesh });

    envGroup.add(fixtureGroup);

    const anchoredDef: InteractableDefinition = {
      ...def,
      worldPosition: [fxX, groundY + 1.2, fxZ],
    };
    registry.register(anchoredDef, fixtureGroup, highlightTargets);
  });

  scene.add(envGroup);

  // 16. Instanced Grass Blades with Real-Time Wind Sway
  const grassCount = 2600;
  const bladeGeo = scope.own(new THREE.ConeGeometry(0.065, 0.42, 4));
  bladeGeo.translate(0, 0.21, 0);
  const bladeMat = scope.own(
    new THREE.MeshStandardMaterial({
      color: 0x5ca938,
      roughness: 0.75,
    })
  );
  const instancedGrass = scope.own(new THREE.InstancedMesh(bladeGeo, bladeMat, grassCount));
  instancedGrass.receiveShadow = true;

  const grassBaseData: {
    x: number;
    y: number;
    z: number;
    scaleY: number;
    rotY: number;
  }[] = [];
  const dummy = new THREE.Object3D();

  let gIdx = 0;
  for (let i = 0; !isDem && i < grassCount * 2 && gIdx < grassCount; i++) {
    const r = 4.5 + Math.random() ** 0.75 * 58;
    const theta = Math.random() * Math.PI * 2;
    const gx = Math.cos(theta) * r;
    const gz = Math.sin(theta) * r;

    const pathCenterX = Math.sin(gz * 0.08) * 3.5;
    if (Math.abs(gx - pathCenterX) < 2.2) continue;

    const gy = requireElevation(terrain.sampleElevation(gx, gz), gx, gz);
    const scaleY = 0.75 + Math.random() * 0.85;
    const rotY = Math.random() * Math.PI;

    grassBaseData.push({ x: gx, y: gy, z: gz, scaleY, rotY });
    dummy.position.set(gx, gy, gz);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(1, scaleY, 1);
    dummy.updateMatrix();
    instancedGrass.setMatrixAt(gIdx, dummy.matrix);
    gIdx++;
  }
  instancedGrass.count = gIdx;
  instancedGrass.instanceMatrix.needsUpdate = true;
  scene.add(instancedGrass);

  // 17. Build Main Player 3D Human Character & Footstep Dust Particles
  const characterRig = createCasualExplorerRig(scope);
  scene.add(characterRig.root);

  const dustParticles = createFootstepParticleSystem(scene, scope);

  return {
    scene,
    fog,
    skyUniforms,
    skyDomeMesh,
    starField,
    starMat,
    sunOrb,
    sunOrbMat,
    moonOrb,
    moonOrbMat,
    cloudsGroup,
    cloudMat,
    cloudClusters,
    rainGeo,
    rainDropMeta,
    rainLines,
    splashMesh,
    splashMat,
    splashSeeds,
    ambientLight,
    hemiLight,
    mainDirLight,
    terrainMat,
    lanternBulbMat,
    lanternLights,
    treeCrownGroups,
    grassBaseData,
    instancedGrass,
    dummy,
    characterRig,
    dustParticles,
    beaconRingGroups,
    blockerMeshes,
    gisLayer,
    pbrWater,
  };
}
