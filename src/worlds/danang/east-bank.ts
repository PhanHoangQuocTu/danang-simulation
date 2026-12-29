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
  counts: { meshes: number; padlocks: number; heartPosts: number };
}

/** Approximate east-bank waterline x in world metres. */
export const EAST_BANK_X = 2895;

const LOVE_BRIDGE = {
  start: { x: 2895, z: -980 },
  control: { x: 2852, z: -1006 },
  end: { x: 2835, z: -1010 },
  deckY: 2.2,
  widthMeters: 6,
  segments: 22,
} as const;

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
    emissiveIntensity: 0.35,
    roughness: 0.5,
  });
  const goldMaterial = material({
    color: 0xd4a017,
    emissive: 0x7c5a00,
    emissiveIntensity: 0.25,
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

  // ---- Love Bridge pier -------------------------------------------------
  const pier = new THREE.Group();
  pier.name = 'love-bridge';
  group.add(pier);
  const { deckY, widthMeters, segments } = LOVE_BRIDGE;
  const railOffset = widthMeters / 2 - 0.15;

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
  const padlockSpots: { x: number; y: number; z: number }[] = [];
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
        });
      }
    }
  }
  const padlockGeometry = scope.own(new THREE.BoxGeometry(0.14, 0.18, 0.06));
  const padlockMaterial = material({ color: 0xffffff, roughness: 0.4, metalness: 0.6 });
  const padlocks = scope.own(new THREE.InstancedMesh(padlockGeometry, padlockMaterial, padlockSpots.length));
  padlocks.name = 'love-bridge-padlocks';
  {
    const matrix = new THREE.Matrix4();
    const palette = [0xd4a017, 0xc0c0c0, 0xef4444, 0x3b82f6, 0xec4899].map((hex) => new THREE.Color(hex));
    padlockSpots.forEach((spot, index) => {
      matrix.makeTranslation(spot.x, spot.y, spot.z);
      padlocks.setMatrixAt(index, matrix);
      padlocks.setColorAt(index, palette[index % palette.length]!);
    });
    padlocks.instanceMatrix.needsUpdate = true;
    if (padlocks.instanceColor) padlocks.instanceColor.needsUpdate = true;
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
    // Heart: two lobes over a downward cone, flattened front-to-back.
    for (const lobe of [-1, 1]) {
      const sphere = add(post, new THREE.SphereGeometry(0.42, 14, 12), heartMaterial, lobe * 0.34, 3.55, 0);
      sphere.scale.set(1, 1, 0.45);
    }
    const tip = add(post, new THREE.ConeGeometry(0.62, 0.95, 14), heartMaterial, 0, 2.98, 0);
    tip.rotation.x = Math.PI;
    tip.scale.set(1.15, 1, 0.45);
    heartPosts++;
  }

  // ---- Carp-Dragon statue ----------------------------------------------
  const statue = new THREE.Group();
  statue.name = 'carp-dragon-statue';
  const statueGroundY = sampleElevation(STATUE_POSITION.x, STATUE_POSITION.z) ?? 0;
  statue.position.set(STATUE_POSITION.x, statueGroundY, STATUE_POSITION.z);
  statue.rotation.y = Math.PI / 2; // face west, toward the river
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
    new THREE.MeshStandardMaterial({ map: scope.own(marinaSignTexture()), roughness: 0.6 })
  );
  const signWest = add(ship, new THREE.PlaneGeometry(11, 2.05), signMaterial, -4.92, 6.35, 0);
  signWest.rotation.y = -Math.PI / 2;
  const signEast = add(ship, new THREE.PlaneGeometry(11, 2.05), signMaterial, 4.92, 6.35, 0);
  signEast.rotation.y = Math.PI / 2;
  // Gangway from the main deck eastward to the bank.
  const gangwayLength = EAST_BANK_X - MARINA_POSITION.x - 4;
  box(ship, gangwayLength, 0.22, 2.2, deckMaterial, 5.7 + gangwayLength / 2, 2.75, 6);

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
    counts: { meshes, padlocks: padlockSpots.length, heartPosts },
  };
}
