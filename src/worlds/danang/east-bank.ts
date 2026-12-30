import * as THREE from 'three';
import type { ResourceScope } from '@/engine/core/resources';
import type { ElevationSampler } from '@/engine/gis/geometry';

/**
 * East-bank (Sơn Trà side) waterfront landmarks, south of Dragon Bridge:
 * the Love Bridge (Cầu Tình Yêu), the Carp-Dragon statue
 * (Tượng Cá chép hóa rồng) and the moored Marina restaurant ship.
 *
 * EVERYTHING HERE IS STYLISED / APPROXIMATE — a recognisable silhouette
 * built from boxes, cylinders, spheres and cones, not surveyed geometry.
 * World positions are hand-placed approximations in the scene's local
 * metre coordinates (east bank around x ≈ 2895, water surface ≈ y 0):
 *
 * - Love Bridge: a curved pedestrian pier arcing from the bank at
 *   (2895, -980) westward into the river to about (2835, -1010).
 *   The real bridge is ~68 m long and ~6 m wide; the deck here sits
 *   at y = 2.2 over the water, with railings carrying padlock dots
 *   and red heart-shaped lantern posts every ~8 m (the real bridge's
 *   signature heart lamps and love locks).
 * - Carp-Dragon statue: on the bank between the pier and the ship at
 *   about (2898, -945) — pedestal, leaping carp body, dragon head
 *   with horns, gold finish. Real statue ≈ 7.5 m tall.
 * - Marina ship: moored parallel to the bank south of the pier at
 *   about (2865, -900) — white tapered hull, three decks with lit
 *   window strips, funnel, mast and a 'MARINA' sign.
 *
 * No colliders are registered (visual landmarks only). All geometries
 * and materials are owned by the caller's ResourceScope. The heart
 * lantern and ship window materials are exposed so the caller can
 * drive their emissive intensity with the time of day.
 */

export interface EastBankResult {
  group: THREE.Group;
  loveBridge: {
    /** Documented real-world length of the Love Bridge pier. */
    lengthMeters: 68;
    widthMeters: 6;
    /** Approximate centre of the pier arc, world XZ. */
    centre: { x: number; z: number };
  };
  /** Emissive material of the heart lanterns (caller animates at night). */
  heartMaterial: THREE.MeshStandardMaterial;
  /** Emissive material of the Marina window strips. */
  shipWindowMaterial: THREE.MeshStandardMaterial;
  /** Carp-Dragon statue position, world XZ. */
  statuePosition: { x: number; z: number };
  /** Emissive material of the promenade lamps (caller animates at night). */
  promenadeLampMaterial: THREE.MeshStandardMaterial;
  /**
   * Walkable presentation surface Y at (x, z), or null off the
   * east-bank dressing. Integrator: surfaceHeightAt must max() this
   * in (like bridgeDeckHeightAt) or landmark teleports to the Love
   * Bridge / statue / Marina ground on raw DEM/water (~0 m).
   */
  groundYAt: (x: number, z: number) => number | null;
  counts: { meshes: number; padlocks: number; heartPosts: number; promenadeTrees: number };
}

/** Approximate east-bank waterline x in world metres. */
export const EAST_BANK_X = 2895;

/**
 * East-bank quay (Tran Hung Dao promenade) presentation level.
 * Owner QA 2026-12-30: Love Bridge / Carp / Marina read as
 * undressed/floating because there was no quay for them to sit on,
 * the pier deck (y 2.2) never met the bank, and the Marina gangway
 * ended below bank level. The quay slab/wall/railing/steps below
 * tie all three landmarks to one paved waterfront at this level.
 * (APEC Park is on the WEST bank by the Nga 6 junction — see
 * nga6.ts APEC_PARK_DOME — and is deliberately not duplicated here.)
 */
export const EAST_BANK_QUAY = {
  /** Promenade slab top. */
  y: 4.9,
  /** Slab west (water) edge x. */
  westEdgeX: 2886,
  /** Slab east edge x (behind statue / pier entrance). */
  eastEdgeX: 2916,
  minZ: -1045,
  maxZ: -845,
} as const;

const LOVE_BRIDGE = {
  start: { x: 2895, z: -980 },
  control: { x: 2852, z: -1006 },
  end: { x: 2835, z: -1010 },
  deckY: 2.2,
  widthMeters: 6,
  segments: 22,
} as const;

/** Love Bridge pier deck top Y (over water at y ~0). */
export const LOVE_BRIDGE_DECK_Y = LOVE_BRIDGE.deckY;
/** Landmark teleport spawn: promenade just south of the entrance
 * stairwell (the old 2904,-980 viewpoint sits mid-stairwell), feet
 * on the quay slab. Integrator: landmarks.ts cau-tinh-yeu viewpoint
 * should move here. */
export const LOVE_BRIDGE_SPAWN = { x: 2902, z: -970, y: EAST_BANK_QUAY.y } as const;

const STATUE_POSITION = { x: 2898, z: -945 } as const;
const MARINA_POSITION = { x: 2865, z: -900 } as const;

/** Point and tangent on the Love Bridge quadratic arc at t in [0, 1]. */
function loveBridgePoint(t: number): { x: number; z: number; tx: number; tz: number } {
  const { start, control, end } = LOVE_BRIDGE;
  const u = 1 - t;
  const x = u * u * start.x + 2 * u * t * control.x + t * t * end.x;
  const z = u * u * start.z + 2 * u * t * control.z + t * t * end.z;
  const dx = 2 * u * (control.x - start.x) + 2 * t * (end.x - control.x);
  const dz = 2 * u * (control.z - start.z) + 2 * t * (end.z - control.z);
  const length = Math.hypot(dx, dz) || 1;
  return { x, z, tx: dx / length, tz: dz / length };
}

/**
 * Walkable east-bank presentation surface: quay slab (y 4.9),
 * entrance steps ramp down to the pier, the pier deck arc
 * (y 2.2, within the 6 m deck width), statue plaza disc and the
 * Marina gangway. Null elsewhere (river / street keep DEM ground).
 */
export function eastBankGroundYAt(x: number, z: number): number | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const q = EAST_BANK_QUAY;
  let best: number | null = null;
  const offer = (y: number) => {
    best = best === null ? y : Math.max(best, y);
  };
  // Quay slab, minus the Love Bridge entrance stairwell notch
  // (x 2886..2912, z -984..-976) where the steps ramp takes over.
  const inStairwell = x >= q.westEdgeX && x <= 2912 && z >= -984 && z <= -976;
  if (!inStairwell && x >= q.westEdgeX && x <= q.eastEdgeX && z >= q.minZ && z <= q.maxZ) offer(q.y);
  // Entrance steps: x 2894..2912, z -983.2..-976.8, ramp quay -> deck.
  if (x >= 2894 && x <= 2912 && z >= -983.2 && z <= -976.8) {
    const t = Math.min(1, Math.max(0, (2911 - x) / 17));
    offer(q.y - t * (q.y - LOVE_BRIDGE.deckY));
  }
  // Pier deck: distance to the arc polyline within half width.
  let prev = loveBridgePoint(0);
  for (let i = 1; i <= 44; i++) {
    const next = loveBridgePoint(i / 44);
    const vx = next.x - prev.x;
    const vz = next.z - prev.z;
    const len2 = vx * vx + vz * vz || 1;
    const t = Math.min(1, Math.max(0, ((x - prev.x) * vx + (z - prev.z) * vz) / len2));
    const dist = Math.hypot(x - (prev.x + vx * t), z - (prev.z + vz * t));
    if (dist <= LOVE_BRIDGE.widthMeters / 2) {
      offer(LOVE_BRIDGE.deckY);
      break;
    }
    prev = next;
  }
  // Statue plaza disc (top ~quay + 0.16).
  if (Math.hypot(x - STATUE_POSITION.x, z - STATUE_POSITION.z) <= 5.5) offer(q.y + 0.16);
  // Marina gangway + steps (ship-local z 6 -> world z -894).
  if (z >= -895.3 && z <= -892.7 && x >= 2870 && x <= 2892) offer(2.86);
  if (z >= -895.3 && z <= -892.7 && x > 2892 && x <= 2910) {
    offer(3.0 + Math.min(1, (x - 2892) / 14) * (q.y - 3.0));
  }
  return best;
}

/**
 * Box-like prism along +Z whose width tapers from `widthStart` at
 * z = -length/2 to `widthEnd` at z = +length/2 (ship hull sections).
 */
function taperedBoxGeometry(
  widthStart: number,
  widthEnd: number,
  height: number,
  length: number
): THREE.BufferGeometry {
  const a = widthStart / 2;
  const b = widthEnd / 2;
  const h = height / 2;
  const l = length / 2;
  // 8 corners: start face (z=-l) then end face (z=+l), each (-x,-y),(x,-y),(x,y),(-x,y).
  const c: readonly (readonly [number, number, number])[] = [
    [-a, -h, -l],
    [a, -h, -l],
    [a, h, -l],
    [-a, h, -l],
    [-b, -h, l],
    [b, -h, l],
    [b, h, l],
    [-b, h, l],
  ];
  const quads: readonly (readonly [number, number, number, number])[] = [
    [0, 1, 2, 3], // start cap
    [5, 4, 7, 6], // end cap
    [1, 5, 6, 2], // +x side
    [4, 0, 3, 7], // -x side
    [3, 2, 6, 7], // top
    [4, 5, 1, 0], // bottom
  ];
  const positions: number[] = [];
  for (const [p, q, r, s] of quads) {
    for (const index of [p, q, r, p, r, s]) positions.push(...c[index]!);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function marinaSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#123a5c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('MARINA', canvas.width / 2, canvas.height / 2 + 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function textSignTexture(text: string, bg: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    // Auto-fit: 'CẦU TÌNH YÊU · LOVE BRIDGE' at a fixed 58px is
    // ~950px wide on a 768px canvas and clipped both ends.
    let fontPx = 58;
    ctx.font = `bold ${fontPx}px sans-serif`;
    const measured = typeof ctx.measureText === 'function' ? ctx.measureText(text).width : 0;
    if (measured > canvas.width - 48) {
      fontPx = Math.max(24, Math.floor((fontPx * (canvas.width - 48)) / measured));
      ctx.font = `bold ${fontPx}px sans-serif`;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function buildEastBank(scope: ResourceScope, sampleElevation: ElevationSampler): EastBankResult {
  const group = new THREE.Group();
  group.name = 'east-bank-landmarks';
  let meshes = 0;

  const material = (params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial =>
    scope.own(new THREE.MeshStandardMaterial(params));

  const deckMaterial = material({ color: 0x9a7b5f, roughness: 0.9 });
  const steelMaterial = material({ color: 0x8d99a6, roughness: 0.45, metalness: 0.7 });
  const pileMaterial = material({ color: 0x6b7280, roughness: 0.95 });
  const poleMaterial = material({ color: 0x374151, roughness: 0.6, metalness: 0.5 });
  const heartMaterial = material({
    color: 0xb91c1c,
    emissive: 0xef4444,
    emissiveIntensity: 0.6,
    roughness: 0.5,
  });
  const goldMaterial = material({
    color: 0xd4a017,
    emissive: 0x7c5a00,
    emissiveIntensity: 0.45,
    roughness: 0.35,
    metalness: 0.65,
  });
  const stoneMaterial = material({ color: 0xb8b0a4, roughness: 0.95 });
  const hullMaterial = material({ color: 0xf3f4f6, roughness: 0.55 });
  const hullStripeMaterial = material({ color: 0x1d4ed8, roughness: 0.6 });
  const roofMaterial = material({ color: 0x7c2d12, roughness: 0.85 });
  const funnelMaterial = material({ color: 0x111827, roughness: 0.6 });
  const shipWindowMaterial = material({
    color: 0x334155,
    emissive: 0xffc46b,
    emissiveIntensity: 0.4,
    roughness: 0.3,
  });

  let promenadeLampMaterial: THREE.MeshStandardMaterial | null = null;
  let promenadeTrees = 0;
  const add = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    rotationY = 0
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(scope.own(geometry), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotationY;
    parent.add(mesh);
    meshes++;
    return mesh;
  };
  const box = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    rotationY = 0
  ): THREE.Mesh => add(parent, new THREE.BoxGeometry(w, h, d), mat, x, y, z, rotationY);

  // ---- East-bank quay: paved promenade, wall, railing, steps ----
  {
    const q = EAST_BANK_QUAY;
    const quay = new THREE.Group();
    quay.name = 'east-bank-quay';
    group.add(quay);
    const paving = material({ color: 0xa89a8c, roughness: 0.95 });
    const pavingBand = material({ color: 0x8c4a3a, roughness: 0.95 });
    const wallMat = material({ color: 0x6b7278, roughness: 0.95 });
    const copingMat = material({ color: 0xd8dcd8, roughness: 0.85 });
    const railMat = material({ color: 0x2f4f4a, roughness: 0.5, metalness: 0.5 });
    const length = q.maxZ - q.minZ;
    const midZ = (q.minZ + q.maxZ) / 2;
    // Paved slab + brick band + pale coping, split around the
    // Love Bridge entrance stairwell notch (z -984..-976): the
    // solid slab previously buried the entrance steps entirely.
    const slabSeg = (z0: number, z1: number) => {
      box(
        quay,
        q.eastEdgeX - q.westEdgeX,
        0.35,
        z1 - z0,
        paving,
        (q.westEdgeX + q.eastEdgeX) / 2,
        q.y - 0.175,
        (z0 + z1) / 2
      );
      box(quay, 3.2, 0.06, z1 - z0, pavingBand, q.westEdgeX + 4.6, q.y + 0.03, (z0 + z1) / 2);
      box(quay, 0.8, 0.14, z1 - z0, copingMat, q.westEdgeX + 0.4, q.y + 0.05, (z0 + z1) / 2);
    };
    slabSeg(q.minZ, -984);
    slabSeg(-976, q.maxZ);
    // East strip behind the stairwell (spawn terrace).
    box(quay, q.eastEdgeX - 2912, 0.35, 8, paving, (2912 + q.eastEdgeX) / 2, q.y - 0.175, -980);
    // Stairwell side walls.
    for (const wallZ of [-984.2, -975.8]) {
      box(quay, 26, q.y - 2.0, 0.4, wallMat, 2899, (q.y + 2.0) / 2, wallZ);
    }
    // Vertical quay wall down into the water + foam waterline strip.
    box(quay, 0.7, q.y + 0.6, length, wallMat, q.westEdgeX - 0.2, (q.y - 0.6) / 2, midZ);
    const foamMat = material({ color: 0xe8f2ee, roughness: 0.6, emissive: 0x9fc4bb, emissiveIntensity: 0.25 });
    box(quay, 1.1, 0.06, length, foamMat, q.westEdgeX - 0.9, 0.24, midZ);
    // Railing along the water edge, with gaps at the pier entrance
    // (z -988..-972), statue plaza (z -958..-932) and Marina
    // gangway (z -902..-886) so viewpoints/entrances stay open.
    const gaps: readonly (readonly [number, number])[] = [
      [-988, -972],
      [-958, -932],
      [-902, -886],
    ];
    const inGap = (z: number) => gaps.some(([a, b]) => z >= a && z <= b);
    for (let z = q.minZ + 2; z < q.maxZ - 2; z += 4) {
      if (inGap(z)) continue;
      add(quay, new THREE.CylinderGeometry(0.05, 0.05, 1.05, 8), railMat, q.westEdgeX + 0.55, q.y + 0.53, z);
    }
    for (const railY of [q.y + 1.05, q.y + 0.58]) {
      let runStart: number | null = null;
      for (let z = q.minZ; z <= q.maxZ + 4; z += 4) {
        const open = z > q.maxZ || inGap(z);
        if (!open && runStart === null) runStart = z;
        if (open && runStart !== null) {
          box(quay, 0.09, 0.09, z - runStart, railMat, q.westEdgeX + 0.55, railY, (runStart + z) / 2);
          runStart = null;
        }
      }
    }
    // River steps down to a landing beside the statue plaza.
    for (let i = 0; i < 8; i++) {
      box(quay, 0.85, 0.22, 5.5, copingMat, q.westEdgeX - 0.7 - i * 0.82, q.y - 0.35 - i * 0.52, -918);
    }
    box(quay, 3.4, 0.3, 6.5, wallMat, q.westEdgeX - 8.6, 0.85, -918);
    // Paving joints across the slab so the promenade reads paved,
    // not one flat slab, from the west bank.
    const jointMat = material({ color: 0x6f6257, roughness: 0.95 });
    for (let z = q.minZ + 8; z < q.maxZ; z += 8) {
      if (z > -986 && z < -974) continue;
      box(quay, q.eastEdgeX - q.westEdgeX - 1, 0.03, 0.14, jointMat, (q.westEdgeX + q.eastEdgeX) / 2, q.y + 0.015, z);
    }
    // Promenade lamps + benches + planters dressing the slab.
    const lampGlow = material({ color: 0xfff2c4, emissive: 0xffd27a, emissiveIntensity: 1.7, roughness: 0.4 });
    promenadeLampMaterial = lampGlow;
    const benchMat = material({ color: 0x7a5230, roughness: 0.9 });
    const planterMat = material({ color: 0x3f6b3a, roughness: 1 });
    for (let z = q.minZ + 14; z < q.maxZ - 6; z += 24) {
      add(quay, new THREE.CylinderGeometry(0.07, 0.1, 4.4, 8), poleMaterial, q.westEdgeX + 8.5, q.y + 2.2, z);
      add(quay, new THREE.SphereGeometry(0.3, 12, 10), lampGlow, q.westEdgeX + 8.5, q.y + 4.55, z);
      box(quay, 0.6, 0.12, 2.4, benchMat, q.westEdgeX + 6.4, q.y + 0.48, z + 7);
      box(quay, 0.55, 0.45, 0.5, wallMat, q.westEdgeX + 6.4, q.y + 0.22, z + 6.1);
      box(quay, 0.55, 0.45, 0.5, wallMat, q.westEdgeX + 6.4, q.y + 0.22, z + 7.9);
      box(quay, 1.6, 0.7, 1.6, planterMat, q.eastEdgeX - 3.4, q.y + 0.35, z + 12);
      // Shade tree in each planter (Tran Hung Dao promenade row):
      // trunk + two-tone canopy, clear of the railing sightline.
      add(quay, new THREE.CylinderGeometry(0.14, 0.2, 3.2, 8), benchMat, q.eastEdgeX - 3.4, q.y + 2.2, z + 12);
      const canopy = add(quay, new THREE.SphereGeometry(1.9, 14, 12), planterMat, q.eastEdgeX - 3.4, q.y + 4.9, z + 12);
      canopy.scale.set(1, 0.82, 1);
      const canopyTop = add(
        quay,
        new THREE.SphereGeometry(1.25, 12, 10),
        material({ color: 0x4d7c43, roughness: 1 }),
        q.eastEdgeX - 3.9,
        q.y + 5.9,
        z + 11.4
      );
      canopyTop.scale.set(1, 0.85, 1);
      promenadeTrees++;
    }
    // Warm point lights so the promenade/pier entrance read lit at
    // night (emissive globes alone cast no light on the paving).
    for (const [lx, lz, color] of [
      [2896, -980, 0xff9db4],
      [2892, -945, 0xffd27a],
      [2892, -900, 0xffd27a],
    ] as const) {
      const light = new THREE.PointLight(color, 26, 46, 1.8);
      light.position.set(lx, q.y + 5.2, lz);
      quay.add(light);
    }
    // Mooring bollards along the coping.
    for (let z = q.minZ + 10; z < q.maxZ - 4; z += 20) {
      add(quay, new THREE.CylinderGeometry(0.16, 0.2, 0.55, 10), poleMaterial, q.westEdgeX + 1.3, q.y + 0.28, z);
    }
  }

  // ---- Love Bridge pier -------------------------------------------------
  const pier = new THREE.Group();
  pier.name = 'love-bridge';
  group.add(pier);
  const { deckY, widthMeters, segments } = LOVE_BRIDGE;
  const railOffset = widthMeters / 2 - 0.15;
  const runnerMaterial = material({ color: 0xbe185d, roughness: 0.9 });
  const heartInnerMaterial = material({
    color: 0xffd6e0,
    emissive: 0xff7aa8,
    emissiveIntensity: 1.5,
    roughness: 0.4,
  });
  const fasciaMaterial = material({ color: 0xe7dcc8, roughness: 0.8 });

  // Arc samples shared by deck, rails, posts and padlocks.
  const samples = Array.from({ length: segments + 1 }, (_, i) => loveBridgePoint(i / segments));

  for (let i = 0; i < segments; i++) {
    const a = samples[i]!;
    const b = samples[i + 1]!;
    const midX = (a.x + b.x) / 2;
    const midZ = (a.z + b.z) / 2;
    const segLength = Math.hypot(b.x - a.x, b.z - a.z) + 0.12;
    const yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
    // Deck slab, top surface at deckY.
    box(pier, segLength, 0.35, widthMeters, deckMaterial, midX, deckY - 0.175, midZ, yaw);
    // Plank groove + pale edge fascia + pink centre runner so the
    // pier deck reads as a dressed walkway, not a plain slab.
    box(pier, 0.09, 0.03, widthMeters - 0.3, pileMaterial, a.x, deckY + 0.015, a.z, yaw);
    box(pier, segLength, 0.025, 1.7, runnerMaterial, midX, deckY + 0.012, midZ, yaw);
    for (const side of [-1, 1]) {
      const nx = -a.tz * side;
      const nz = a.tx * side;
      box(
        pier,
        segLength,
        0.3,
        0.14,
        fasciaMaterial,
        midX + nx * (widthMeters / 2),
        deckY - 0.12,
        midZ + nz * (widthMeters / 2),
        yaw
      );
    }
    // Top and mid rails on both sides.
    for (const side of [-1, 1]) {
      const nx = -a.tz * side;
      const nz = a.tx * side;
      box(
        pier,
        segLength,
        0.09,
        0.09,
        steelMaterial,
        midX + nx * railOffset,
        deckY + 1.05,
        midZ + nz * railOffset,
        yaw
      );
      box(pier, segLength, 0.06, 0.06, steelMaterial, midX + nx * railOffset, deckY + 0.6, midZ + nz * railOffset, yaw);
    }
    // Support pile pair every few segments, down into the water.
    if (i % 4 === 2) {
      for (const side of [-1, 1]) {
        const nx = -a.tz * side;
        const nz = a.tx * side;
        add(
          pier,
          new THREE.CylinderGeometry(0.28, 0.28, deckY + 1.2, 10),
          pileMaterial,
          midX + nx * (railOffset - 0.4),
          (deckY - 1.2) / 2,
          midZ + nz * (railOffset - 0.4)
        );
      }
    }
  }

  // Railing posts at every sample point, both sides (instanced).
  const postGeometry = scope.own(new THREE.BoxGeometry(0.09, 1.05, 0.09));
  const posts = scope.own(new THREE.InstancedMesh(postGeometry, steelMaterial, samples.length * 2));
  posts.name = 'love-bridge-railing-posts';
  {
    const matrix = new THREE.Matrix4();
    let index = 0;
    for (const sample of samples) {
      for (const side of [-1, 1]) {
        matrix.makeTranslation(
          sample.x - sample.tz * side * railOffset,
          deckY + 0.525,
          sample.z + sample.tx * side * railOffset
        );
        posts.setMatrixAt(index++, matrix);
      }
    }
    posts.instanceMatrix.needsUpdate = true;
  }
  pier.add(posts);
  meshes++;

  // Padlock dots clustered along both rails (instanced, varied colours).
  const padlockSpots: { x: number; y: number; z: number; yaw: number }[] = [];
  for (let i = 0; i < segments; i++) {
    const a = samples[i]!;
    const b = samples[i + 1]!;
    for (const side of [-1, 1]) {
      for (const f of [0.25, 0.55, 0.85]) {
        // Deterministic pseudo-random jitter so locks cluster unevenly.
        const jitter = Math.sin(i * 12.9898 + side * 78.233 + f * 37.7) * 0.5;
        padlockSpots.push({
          x: a.x + (b.x - a.x) * f - a.tz * side * railOffset,
          y: deckY + 0.82 + jitter * 0.22,
          z: a.z + (b.z - a.z) * f + a.tx * side * railOffset,
          yaw: Math.atan2(-a.tz, a.tx),
        });
      }
    }
  }
  const padlockGeometry = scope.own(new THREE.BoxGeometry(0.17, 0.21, 0.07));
  const padlockMaterial = material({ color: 0xffffff, roughness: 0.4, metalness: 0.6 });
  const padlocks = scope.own(new THREE.InstancedMesh(padlockGeometry, padlockMaterial, padlockSpots.length));
  padlocks.name = 'love-bridge-padlocks';
  {
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const palette = [0xd4a017, 0xc0c0c0, 0xef4444, 0x3b82f6, 0xec4899, 0x22c55e, 0xf97316].map(
      (hex) => new THREE.Color(hex)
    );
    padlockSpots.forEach((spot, index) => {
      // Face outward along the rail tangent (axis-aligned locks
      // clipped through the curved railing).
      quaternion.setFromAxisAngle(up, spot.yaw);
      matrix.compose(new THREE.Vector3(spot.x, spot.y, spot.z), quaternion, new THREE.Vector3(1, 1, 1));
      padlocks.setMatrixAt(index, matrix);
      padlocks.setColorAt(index, palette[index % palette.length]!);
    });
    padlocks.instanceMatrix.needsUpdate = true;
    if (padlocks.instanceColor) padlocks.instanceColor.needsUpdate = true;
    // Shackle arcs over each lock body, hooked on the rail.
    const shackleGeometry = scope.own(new THREE.TorusGeometry(0.065, 0.02, 6, 12, Math.PI));
    const shackles = scope.own(new THREE.InstancedMesh(shackleGeometry, steelMaterial, padlockSpots.length));
    shackles.name = 'love-bridge-padlock-shackles';
    padlockSpots.forEach((spot, index) => {
      quaternion.setFromAxisAngle(up, spot.yaw);
      matrix.compose(new THREE.Vector3(spot.x, spot.y + 0.1, spot.z), quaternion, new THREE.Vector3(1, 1, 1));
      shackles.setMatrixAt(index, matrix);
    });
    shackles.instanceMatrix.needsUpdate = true;
    pier.add(shackles);
    meshes++;
  }
  pier.add(padlocks);
  meshes++;

  // Heart lantern posts every ~8 m, alternating sides of the deck.
  let heartPosts = 0;
  for (let i = 2; i < segments; i += 3) {
    const sample = samples[i]!;
    const side = heartPosts % 2 === 0 ? 1 : -1;
    const x = sample.x - sample.tz * side * (railOffset - 0.35);
    const z = sample.z + sample.tx * side * (railOffset - 0.35);
    const post = new THREE.Group();
    post.position.set(x, deckY, z);
    post.rotation.y = Math.atan2(-sample.tz, sample.tx);
    pier.add(post);
    add(post, new THREE.CylinderGeometry(0.07, 0.09, 3.1, 8), poleMaterial, 0, 1.55, 0);
    // Base flange + collar + support bracket under the heart.
    add(post, new THREE.CylinderGeometry(0.3, 0.36, 0.16, 12), poleMaterial, 0, 0.08, 0);
    add(post, new THREE.CylinderGeometry(0.13, 0.13, 0.22, 10), steelMaterial, 0, 2.62, 0);
    box(post, 0.08, 0.7, 0.08, poleMaterial, 0, 2.95, 0);
    // Heart: two lobes over a downward cone, flattened front-to-back.
    for (const lobe of [-1, 1]) {
      const sphere = add(post, new THREE.SphereGeometry(0.42, 14, 12), heartMaterial, lobe * 0.34, 3.55, 0);
      sphere.scale.set(1, 1, 0.45);
    }
    const tip = add(post, new THREE.ConeGeometry(0.62, 0.95, 14), heartMaterial, 0, 2.98, 0);
    tip.rotation.x = Math.PI;
    tip.scale.set(1.15, 1, 0.45);
    // Inner glowing heart on both faces + a small hanging heart
    // below, so the lamp reads detailed (not a red blob) close up.
    for (const face of [-1, 1]) {
      for (const lobe of [-1, 1]) {
        const inner = add(
          post,
          new THREE.SphereGeometry(0.24, 12, 10),
          heartInnerMaterial,
          lobe * 0.19,
          3.58,
          face * 0.2
        );
        inner.scale.set(1, 1, 0.35);
      }
      const innerTip = add(post, new THREE.ConeGeometry(0.35, 0.55, 12), heartInnerMaterial, 0, 3.22, face * 0.2);
      innerTip.rotation.x = Math.PI;
      innerTip.scale.set(1.1, 1, 0.35);
    }
    add(post, new THREE.CylinderGeometry(0.02, 0.02, 0.4, 6), steelMaterial, 0, 2.42, 0);
    const mini = add(post, new THREE.SphereGeometry(0.17, 12, 10), heartInnerMaterial, 0, 2.16, 0);
    mini.scale.set(1.15, 1.1, 0.5);
    heartPosts++;
  }

  // Entrance steps from quay level down to the pier deck (the deck
  // previously ended 2.7 m below the bank with no connection), plus
  // a named entrance arch with readable signs on BOTH faces (two
  // FrontSide planes back to back, never mirrored DoubleSide text).
  {
    const q = EAST_BANK_QUAY;
    const stepMat = material({ color: 0xcbb9a3, roughness: 0.95 });
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      box(pier, 2.1, 0.28, 6.4, stepMat, 2911 - i * 1.95, q.y - 0.25 - t * (q.y - deckY - 0.35), -980);
    }
    for (const side of [-1, 1]) {
      add(pier, new THREE.CylinderGeometry(0.14, 0.18, 5.4, 10), poleMaterial, 2898, deckY + 2.7, -980 + side * 3.6);
      const heart = add(
        pier,
        new THREE.SphereGeometry(0.5, 14, 12),
        heartMaterial,
        2898,
        deckY + 5.75,
        -980 + side * 3.6
      );
      heart.scale.set(1, 1.05, 0.5);
    }
    box(pier, 0.28, 0.28, 7.8, poleMaterial, 2898, deckY + 5.15, -980);
    const archSignMat = scope.own(
      new THREE.MeshStandardMaterial({
        map: scope.own(textSignTexture('CẦU TÌNH YÊU · LOVE BRIDGE', '#9d174d')),
        emissive: 0xffffff,
        emissiveIntensity: 0.22,
        roughness: 0.6,
      })
    );
    // Emissive map = same texture so the sign reads at dusk.
    archSignMat.emissiveMap = archSignMat.map;
    for (const side of [1, -1] as const) {
      const sign = add(pier, new THREE.PlaneGeometry(8.6, 1.25), archSignMat, 2898 + side * 0.18, deckY + 4.35, -980);
      sign.rotation.y = side * (Math.PI / 2);
      sign.name = 'love-bridge-entrance-sign';
    }
  }

  // ---- Carp-Dragon statue ----------------------------------------------
  const statue = new THREE.Group();
  statue.name = 'carp-dragon-statue';
  // Pedestal sits on the quay slab, not raw DSM (a roof/tree cell
  // here floated or sank the statue): clamp the sample to quay level.
  const statueSampleY = sampleElevation(STATUE_POSITION.x, STATUE_POSITION.z);
  const statueGroundY =
    statueSampleY === null
      ? EAST_BANK_QUAY.y
      : Math.min(EAST_BANK_QUAY.y + 0.3, Math.max(EAST_BANK_QUAY.y - 0.3, statueSampleY));
  statue.position.set(STATUE_POSITION.x, statueGroundY, STATUE_POSITION.z);
  // Face WEST toward the river: local +Z (snout) maps to world -X
  // at rotation.y = -PI/2. The previous +PI/2 faced the bank.
  statue.rotation.y = -Math.PI / 2;
  group.add(statue);
  // Stepped pedestal.
  add(statue, new THREE.CylinderGeometry(2.6, 3.0, 0.6, 18), stoneMaterial, 0, 0.3, 0);
  add(statue, new THREE.CylinderGeometry(1.7, 2.1, 1.1, 18), stoneMaterial, 0, 1.15, 0);
  // Leaping carp body: stretched sphere, tail fin cone below, side fins.
  const body = add(statue, new THREE.SphereGeometry(1.05, 18, 14), goldMaterial, 0, 3.6, 0);
  body.scale.set(0.85, 1.9, 0.7);
  const tail = add(statue, new THREE.ConeGeometry(0.85, 1.7, 12), goldMaterial, 0, 1.75, -0.25);
  tail.rotation.x = Math.PI + 0.35;
  tail.scale.set(1.25, 1, 0.35);
  for (const side of [-1, 1]) {
    const fin = add(statue, new THREE.ConeGeometry(0.42, 1.15, 10), goldMaterial, side * 0.95, 3.3, 0);
    fin.rotation.z = side * 1.15;
    fin.scale.set(1, 1, 0.35);
  }
  // Dragon head: skull box, snout, horns, whiskers, crest.
  box(statue, 0.95, 0.85, 1.05, goldMaterial, 0, 5.85, 0.15);
  box(statue, 0.62, 0.45, 0.85, goldMaterial, 0, 5.62, 0.85);
  for (const side of [-1, 1]) {
    const horn = add(statue, new THREE.ConeGeometry(0.14, 0.95, 8), goldMaterial, side * 0.34, 6.55, -0.25);
    horn.rotation.x = -0.55;
    horn.rotation.z = -side * 0.3;
    const whisker = add(
      statue,
      new THREE.CylinderGeometry(0.035, 0.035, 1.15, 6),
      goldMaterial,
      side * 0.62,
      5.55,
      1.05
    );
    whisker.rotation.z = side * 1.25;
    whisker.rotation.x = 0.5;
  }
  const crest = add(statue, new THREE.ConeGeometry(0.4, 0.9, 10), goldMaterial, 0, 6.55, 0.05);
  crest.scale.set(0.4, 1, 1);
  // Plaza disc, fountain jets toward the river (local +Z = west),
  // and a ring of ground lights so the statue reads dressed.
  add(statue, new THREE.CylinderGeometry(5.2, 5.5, 0.16, 24), stoneMaterial, 0, 0.08, 0);
  const jetMaterial = material({
    color: 0xbfe3f2,
    emissive: 0x7cc4e8,
    emissiveIntensity: 0.55,
    roughness: 0.25,
    transparent: true,
    opacity: 0.85,
  });
  for (const spread of [-0.9, -0.45, 0, 0.45, 0.9]) {
    const jet = add(statue, new THREE.CylinderGeometry(0.05, 0.09, 3.4, 8), jetMaterial, spread * 1.6, 1.5, 2.6);
    jet.rotation.x = 0.95;
    jet.rotation.z = -spread * 0.35;
  }
  const groundLight = material({ color: 0xfff2c4, emissive: 0xffd27a, emissiveIntensity: 1.4, roughness: 0.4 });
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    add(statue, new THREE.SphereGeometry(0.16, 10, 8), groundLight, Math.cos(angle) * 4.6, 0.28, Math.sin(angle) * 4.6);
  }

  // ---- Marina restaurant ship ------------------------------------------
  const ship = new THREE.Group();
  ship.name = 'marina-ship';
  ship.position.set(MARINA_POSITION.x, 0, MARINA_POSITION.z);
  group.add(ship);
  // Hull along Z (parallel to the bank), tapered bow/stern sections.
  add(ship, taperedBoxGeometry(11, 11, 3.2, 34), hullMaterial, 0, 0.9, 0);
  add(ship, taperedBoxGeometry(11, 2.5, 3.2, 9), hullMaterial, 0, 0.9, 21.5);
  add(ship, taperedBoxGeometry(3.5, 11, 3.2, 8), hullMaterial, 0, 0.9, -21);
  // Blue waterline stripe and main deck slab.
  box(ship, 11.15, 0.5, 34.2, hullStripeMaterial, 0, 2.15, 0);
  box(ship, 11.4, 0.3, 44, deckMaterial, 0, 2.65, 0);
  // Three superstructure decks, each with a lit window strip both sides.
  const decks = [
    { width: 9.6, length: 36, y: 4.05 },
    { width: 8.8, length: 31, y: 6.35 },
    { width: 7.6, length: 24, y: 8.55 },
  ] as const;
  for (const deck of decks) {
    box(ship, deck.width, 2.3, deck.length, hullMaterial, 0, deck.y, 0);
    for (const side of [-1, 1]) {
      box(ship, 0.12, 0.85, deck.length - 2.5, shipWindowMaterial, side * (deck.width / 2 + 0.04), deck.y + 0.25, 0);
    }
    box(ship, deck.width + 0.7, 0.22, deck.length + 0.7, roofMaterial, 0, deck.y + 1.26, 0);
  }
  // Funnel with a pale band, and a bow mast with a yard.
  add(ship, new THREE.CylinderGeometry(1.15, 1.35, 3.4, 14), funnelMaterial, 0, 11.2, -7);
  add(ship, new THREE.CylinderGeometry(1.22, 1.22, 0.7, 14), hullMaterial, 0, 12.35, -7);
  add(ship, new THREE.CylinderGeometry(0.09, 0.13, 7.5, 8), poleMaterial, 0, 6.4, 19.5);
  const yard = add(ship, new THREE.CylinderGeometry(0.05, 0.05, 4.6, 6), poleMaterial, 0, 8.9, 19.5);
  yard.rotation.z = Math.PI / 2;
  // Life rings on the main deck rails.
  const lifeRingMaterial = material({ color: 0xf97316, roughness: 0.7 });
  for (const z of [-14, -5, 5, 14]) {
    for (const side of [-1, 1]) {
      const ring = add(ship, new THREE.TorusGeometry(0.42, 0.13, 8, 18), lifeRingMaterial, side * 5.55, 3.6, z);
      ring.rotation.y = Math.PI / 2;
    }
  }
  // 'MARINA' signs facing the river (west) and the bank (east).
  const signMaterial = scope.own(
    new THREE.MeshStandardMaterial({
      map: scope.own(marinaSignTexture()),
      emissive: 0xffffff,
      emissiveIntensity: 0.3,
      roughness: 0.6,
    })
  );
  signMaterial.emissiveMap = signMaterial.map;
  const signWest = add(ship, new THREE.PlaneGeometry(11, 2.05), signMaterial, -4.92, 6.35, 0);
  signWest.rotation.y = -Math.PI / 2;
  const signEast = add(ship, new THREE.PlaneGeometry(11, 2.05), signMaterial, 4.92, 6.35, 0);
  signEast.rotation.y = Math.PI / 2;
  // Gangway from the main deck eastward to the bank, then steps up
  // to quay level (the gangway alone ended ~2 m below the bank).
  const gangwayLength = EAST_BANK_X - MARINA_POSITION.x - 4;
  box(ship, gangwayLength, 0.22, 2.2, deckMaterial, 5.7 + gangwayLength / 2, 2.75, 6);
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    box(ship, 2.0, 0.24, 2.6, deckMaterial, 32.5 + i * 1.9, 3.0 + t * (EAST_BANK_QUAY.y - 3.0), 6);
  }
  // String lights along the top deck + a stern flag: the ship reads
  // as a lit restaurant vessel from the west bank, not a white block.
  const bulbMaterial = material({ color: 0xfff2c4, emissive: 0xffc46b, emissiveIntensity: 1.6, roughness: 0.4 });
  for (const side of [-1, 1]) {
    for (let z = -16; z <= 16; z += 4) {
      add(ship, new THREE.SphereGeometry(0.17, 10, 8), bulbMaterial, side * 4.1, 10.35 - Math.abs(z) * 0.012, z);
    }
    add(ship, new THREE.CylinderGeometry(0.05, 0.05, 1.6, 8), poleMaterial, side * 4.1, 9.9, -16);
    add(ship, new THREE.CylinderGeometry(0.05, 0.05, 1.6, 8), poleMaterial, side * 4.1, 9.9, 16);
  }
  add(ship, new THREE.CylinderGeometry(0.05, 0.07, 4.2, 8), poleMaterial, 0, 5.4, -23.5);
  const flagMaterial = material({ color: 0xc62828, emissive: 0x7f1d1d, emissiveIntensity: 0.35, roughness: 0.7 });
  box(ship, 0.06, 0.85, 1.7, flagMaterial, 0, 7.15, -22.6);

  const centreSample = loveBridgePoint(0.5);
  return {
    group,
    loveBridge: {
      lengthMeters: 68,
      widthMeters: 6,
      centre: { x: centreSample.x, z: centreSample.z },
    },
    heartMaterial,
    shipWindowMaterial,
    statuePosition: { x: STATUE_POSITION.x, z: STATUE_POSITION.z },
    promenadeLampMaterial: promenadeLampMaterial ?? heartMaterial,
    groundYAt: eastBankGroundYAt,
    counts: { meshes, padlocks: padlockSpots.length, heartPosts, promenadeTrees },
  };
}
