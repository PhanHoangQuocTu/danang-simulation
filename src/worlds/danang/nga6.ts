import * as THREE from 'three';
import type { StaticCollider } from '@/engine/character/colliders';
import type { ResourceScope } from '@/engine/core/resources';
import { trafficLightAt, type TrafficLightPhase } from './traffic-lights';

/**
 * Nga 6 (six-way junction) at the west foot of Dragon Bridge
 * (owner correction 2026-12-30: "o cau rong la nga 6 voi nguyen van
 * linh va cac tuyen duong khac ... lam duong chan coming soon ...
 * nang cau cao len, cau cao lam va o bach dang tay thi co duong ham
 * di duoi cau sang").
 *
 * OSM geometry around the node (dataset verified 2026-12-30): the
 * main node (2359,-745) joins Cau Rong east, Nguyen Van Linh west
 * and Bach Dang north; a second cluster ~120 m west (2241,-726)
 * joins Tran Phu (north), Le Dinh Duong (west) and Trung Nu Vuong
 * (south-west), and Duong 2 Thang 9 runs south from (2312,-667).
 * Locally this whole cluster reads as one six-way junction, so the
 * model fans six labelled arms from one centre: arm NAMES and
 * destinations are the OSM ones, arm angles are a readable
 * simplification of the two-node cluster (documented, not surveyed).
 *
 * Arms not yet built/traversable in the world (Tran Phu, Le Dinh
 * Duong / Trung Nu Vuong, 2 Thang 9 beyond the junction, and
 * Nguyen Van Linh beyond a short stub) are blocked with
 * construction barriers + bilingual "DANG THI CONG / COMING SOON"
 * signs + cones + colliders. Bach Dang <-> Dragon Bridge <->
 * Nguyen Van Linh stub stays traversable.
 *
 * Dragon Bridge deck is raised to 15 m above the river surface
 * (datum: water 0.18 m, deck 15.18 m; published navigation
 * clearance 7 m is the minimum under the girder, the deck itself
 * sits well above both banks). The west approach crosses Bach Dang
 * elevated (~11.7 m), so Bach Dang promenade passes UNDER the
 * bridge through a real traversable underpass bore (portals north
 * and south, lit interior, pedestrian + motorbike width) instead
 * of the old solid portal block that sealed the route.
 */

export const NGA6_CENTRE = { x: 2352, z: -745 } as const;
export const NGA6_GROUND_Y = 5.1;
/** Dragon Bridge deck datum: water 0.18 m + 15 m (owner: cau cao lam). */
export const DRAGON_DECK_Y = 15.18;
/** Elevated west-approach deck where it crosses Bach Dang. */
export const DRAGON_WEST_DECK_Y = 11.68;

export interface Nga6Arm {
  readonly id: string;
  readonly label: string;
  /** Unit direction from the junction centre. */
  readonly dx: number;
  readonly dz: number;
  readonly lengthMeters: number;
  readonly widthMeters: number;
  readonly status: 'open' | 'coming-soon';
  /** Barrier distance from centre for blocked arms / NVL stub end. */
  readonly barrierAtMeters: number | null;
  readonly signalGroup: 'ns' | 'ew' | 'diag';
}

const arm = (
  id: string,
  label: string,
  dx: number,
  dz: number,
  lengthMeters: number,
  widthMeters: number,
  status: Nga6Arm['status'],
  barrierAtMeters: number | null,
  signalGroup: Nga6Arm['signalGroup']
): Nga6Arm => {
  const norm = Math.hypot(dx, dz);
  return { id, label, dx: dx / norm, dz: dz / norm, lengthMeters, widthMeters, status, barrierAtMeters, signalGroup };
};

export const NGA6_ARMS: readonly Nga6Arm[] = [
  arm('cau-rong', 'CẦU RỒNG', 1, -0.02, 70, 30, 'open', null, 'ew'),
  arm('nguyen-van-linh', 'NGUYỄN VĂN LINH', -1, 0.04, 150, 24, 'open', 128, 'ew'),
  arm('bach-dang-north', 'BẠCH ĐẰNG', -0.07, -1, 80, 15, 'open', null, 'ns'),
  arm('duong-2-thang-9', 'ĐƯỜNG 2 THÁNG 9', -0.42, 0.91, 110, 20, 'coming-soon', 58, 'ns'),
  arm('tran-phu', 'TRẦN PHÚ', -0.82, -0.57, 130, 16, 'coming-soon', 72, 'diag'),
  arm('le-dinh-duong', 'LÊ ĐÌNH DƯƠNG · TRƯNG NỮ VƯƠNG', -0.84, 0.54, 130, 16, 'coming-soon', 72, 'diag'),
];

/**
 * APEC Park shell pavilion target placement (owner QA 2026-12-30:
 * dome overlapping the junction). The shell geometry is built in
 * bach-dang.ts at (2286, -668) with x-radius 32.5 m, which touches
 * the Tran Phu / Le Dinh Duong / 2 Thang 9 arm edges. The park
 * position below is south-west of the junction, clear of every arm
 * carriageway (arm half-width + dome radius < centreline distance,
 * asserted in nga6.test.ts). scene.ts re-centres/rescales the
 * named shell meshes to this target until bach-dang.ts adopts it;
 * its collider there (2286, -668, r24) must move to match.
 */
export const APEC_PARK_DOME = { x: 2272, z: -652, diameterXMeters: 44 } as const;

export interface Nga6TrafficLightPlacement {
  readonly armId: string;
  readonly signalGroup: Nga6Arm['signalGroup'];
  readonly x: number;
  readonly z: number;
  readonly baseY: number;
  /** Unit direction the signal faces (outward, toward incoming traffic). */
  readonly faceDx: number;
  readonly faceDz: number;
}

/**
 * Signal pole placements: right-hand side of each incoming arm,
 * clear of the elevated Dragon approach ramp footprint
 * (x 2300..2396, z -760..-730) — the Cau Rong signal stands on the
 * ramp deck itself, Nguyen Van Linh's west of the ramp, Bach Dang
 * north of the underpass bore. Previously the junction had arm
 * signalGroup data but no visible signal heads at all.
 */
export function nga6TrafficLightPlacements(): Nga6TrafficLightPlacement[] {
  const plan: Record<string, { distance: number; rightOffset: number; baseY: number }> = {
    'cau-rong': { distance: 34, rightOffset: 13.5, baseY: 11.0 },
    'nguyen-van-linh': { distance: 108, rightOffset: 13.4, baseY: NGA6_GROUND_Y },
    'bach-dang-north': { distance: 92, rightOffset: 8.9, baseY: NGA6_GROUND_Y },
    'duong-2-thang-9': { distance: 42, rightOffset: 11.4, baseY: NGA6_GROUND_Y },
    'tran-phu': { distance: 42, rightOffset: 9.4, baseY: NGA6_GROUND_Y },
    'le-dinh-duong': { distance: 42, rightOffset: 9.4, baseY: NGA6_GROUND_Y },
  };
  return NGA6_ARMS.map((a) => {
    const p = plan[a.id]!;
    // Right-hand side for traffic approaching the junction
    // (heading -arm direction; right = (dz, -dx) in x-east/z-south).
    const rightX = a.dz;
    const rightZ = -a.dx;
    return {
      armId: a.id,
      signalGroup: a.signalGroup,
      x: NGA6_CENTRE.x + a.dx * p.distance + rightX * p.rightOffset,
      z: NGA6_CENTRE.z + a.dz * p.distance + rightZ * p.rightOffset,
      baseY: p.baseY,
      faceDx: a.dx,
      faceDz: a.dz,
    };
  });
}

/** Barrier collider segment across an arm (null when fully open). */
export function nga6BarrierSegment(a: Nga6Arm): StaticCollider | null {
  if (a.barrierAtMeters === null) return null;
  const cx = NGA6_CENTRE.x + a.dx * a.barrierAtMeters;
  const cz = NGA6_CENTRE.z + a.dz * a.barrierAtMeters;
  const px = -a.dz * (a.widthMeters / 2 + 1);
  const pz = a.dx * (a.widthMeters / 2 + 1);
  return { kind: 'segment', ax: cx - px, az: cz - pz, bx: cx + px, bz: cz + pz, radius: 0.55 };
}

/**
 * Bach Dang pedestrian underpass under the Dragon Bridge tail /
 * elevated west approach (owner local description 2026-12-30,
 * authoritative): THREE lanes side by side, north-south through.
 * Middle lane = smooth ramp (no stairs, wheelchair) with a row of
 * bridge support columns down its centre line; two side lanes =
 * stairs with a flat landing at the middle, descending DEEPER than
 * the middle lane; white railings separate middle from side lanes;
 * wide plaza-like openings at both ends spanning all three lanes.
 */
export const BACH_DANG_TUNNEL = {
  centreX: 2362,
  halfWidthMeters: 10.5,
  middleHalfWidthMeters: 3.5,
  northZ: -788,
  southZ: -702,
  /** Street/promenade level at the wide portal plazas. */
  groundY: 5.28,
  middleBottomY: 3.35,
  sideBottomY: 2.15,
  ceilingY: 9.5,
  heightLimitMeters: 1.6,
} as const;

export type TunnelLane = 'middle' | 'west' | 'east';

export function tunnelLaneAt(x: number): TunnelLane {
  const dx = x - BACH_DANG_TUNNEL.centreX;
  if (Math.abs(dx) <= BACH_DANG_TUNNEL.middleHalfWidthMeters) return 'middle';
  return dx < 0 ? 'west' : 'east';
}

export function isInBachDangTunnel(x: number, z: number): boolean {
  return (
    Math.abs(x - BACH_DANG_TUNNEL.centreX) <= BACH_DANG_TUNNEL.halfWidthMeters + 2.5 &&
    z >= BACH_DANG_TUNNEL.northZ - 14 &&
    z <= BACH_DANG_TUNNEL.southZ + 14
  );
}

const smoothstep = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/**
 * Ground height in the underpass by lane. Middle: smooth ramp
 * monotonic down to centre then up (no steps). Sides: flat landing
 * at the centre (deeper than middle), then real stair steps up to
 * each portal plaza.
 */
export function tunnelGroundYAt(z: number, x: number = BACH_DANG_TUNNEL.centreX): number {
  const t = BACH_DANG_TUNNEL;
  const midZ = (t.northZ + t.southZ) / 2;
  const halfLen = (t.southZ - t.northZ) / 2;
  const u = Math.min(1, Math.abs(z - midZ) / halfLen); // 0 centre, 1 portal
  if (tunnelLaneAt(x) === 'middle') {
    return t.middleBottomY + (t.groundY - t.middleBottomY) * smoothstep(u);
  }
  const landingU = 0.24; // flat landing across the middle section
  if (u <= landingU) return t.sideBottomY;
  const rise = (t.groundY - t.sideBottomY) * ((u - landingU) / (1 - landingU));
  const stepH = 0.175;
  return t.sideBottomY + Math.floor(rise / stepH) * stepH;
}

/** Support column centreline positions (middle lane centre). */
export const TUNNEL_COLUMN_ZS: readonly number[] = [-772, -763, -754, -745, -736, -727, -718];

function signTexture(scope: ResourceScope, lines: readonly string[], bg: string, fg = '#ffffff'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 96 * lines.length;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    lines.forEach((line, i) => {
      ctx.font = `bold ${lines.length > 1 && i === 0 ? 54 : 46}px sans-serif`;
      ctx.fillText(line, canvas.width / 2, 66 + i * 96);
    });
  }
  return scope.own(new THREE.CanvasTexture(canvas));
}

export function buildNga6Junction(scope: ResourceScope): {
  group: THREE.Group;
  colliders: readonly StaticCollider[];
} {
  const group = new THREE.Group();
  group.name = 'nga6-dragon-junction';
  const colliders: StaticCollider[] = [];
  const mat = (color: number, roughness = 0.92) =>
    scope.own(new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 }));
  const asphalt = mat(0x2b2f36, 0.95);
  const marking = mat(0xf8fafc, 0.85);
  const concrete = mat(0x9aa0a3, 0.9);
  const islandMat = mat(0xb9bcbe, 0.9);
  const grass = mat(0x4d7c4f, 1);
  const poleMat = scope.own(new THREE.MeshStandardMaterial({ color: 0x3f454d, roughness: 0.6, metalness: 0.4 }));
  const barrierRed = mat(0xc62828, 0.7);
  const barrierWhite = mat(0xf5f5f5, 0.7);
  const coneMat = mat(0xe8641c, 0.8);
  const tunnelWall = mat(0x49525a, 0.95);

  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    rotY = 0
  ) => {
    const mesh = new THREE.Mesh(scope.own(new THREE.BoxGeometry(w, h, d)), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  // Flat quad strip along an arm (local +X = arm direction).
  const armQuad = (a: Nga6Arm, from: number, to: number, halfWidth: number, y: number, material: THREE.Material) => {
    const cx = NGA6_CENTRE.x + a.dx * ((from + to) / 2);
    const cz = NGA6_CENTRE.z + a.dz * ((from + to) / 2);
    return box(to - from, 0.06, halfWidth * 2, cx, y, cz, material, Math.atan2(-a.dz, a.dx));
  };

  // Readable-from-both-sides sign: two FrontSide planes back to
  // back. A single DoubleSide plane shows MIRRORED text from behind
  // (owner QA 2026-12-30), so never use DoubleSide for text signs.
  const makeSign = (
    width: number,
    height: number,
    lines: readonly string[],
    bg: string,
    x: number,
    y: number,
    z: number,
    rotY: number,
    name: string
  ) => {
    const material = scope.own(new THREE.MeshStandardMaterial({ map: signTexture(scope, lines, bg), roughness: 0.6 }));
    const nx = Math.sin(rotY);
    const nz = Math.cos(rotY);
    for (const side of [1, -1] as const) {
      const plane = new THREE.Mesh(scope.own(new THREE.PlaneGeometry(width, height)), material);
      plane.position.set(x + nx * 0.045 * side, y, z + nz * 0.045 * side);
      plane.rotation.y = side === 1 ? rotY : rotY + Math.PI;
      plane.name = name;
      group.add(plane);
    }
  };

  // Central asphalt patch, split around the underpass bore so no
  // asphalt slab roofs/floors the 3-lane tunnel (owner 2026-12-30).
  box(52, 0.1, 84, NGA6_CENTRE.x - 27, NGA6_GROUND_Y + 0.14, NGA6_CENTRE.z, asphalt);
  box(30, 0.1, 16, BACH_DANG_TUNNEL.centreX, NGA6_GROUND_Y + 0.14, BACH_DANG_TUNNEL.northZ - 12, asphalt);
  box(30, 0.1, 16, BACH_DANG_TUNNEL.centreX, NGA6_GROUND_Y + 0.14, BACH_DANG_TUNNEL.southZ + 12, asphalt);

  for (const a of NGA6_ARMS) {
    const rotY = Math.atan2(-a.dz, a.dx);
    // Arm carriageway (east arm is the elevated approach ramp,
    // drawn separately below; its ground strip is the junction apron).
    // Arm carriageways start clear of the underpass bore footprint.
    let armStart = 0;
    if (a.id === 'bach-dang-north') armStart = 52;
    else if (a.id === 'cau-rong') armStart = 26;
    armQuad(a, armStart, a.lengthMeters, a.widthMeters / 2, NGA6_GROUND_Y + 0.16, asphalt);
    // Edge lines + dashed centreline (NVL gets a raised median).
    for (const side of [-1, 1]) {
      const off = side * (a.widthMeters / 2 - 0.5);
      const cx = NGA6_CENTRE.x + a.dx * (a.lengthMeters / 2) - a.dz * off;
      const cz = NGA6_CENTRE.z + a.dz * (a.lengthMeters / 2) + a.dx * off;
      box(a.lengthMeters, 0.05, 0.28, cx, NGA6_GROUND_Y + 0.21, cz, marking, rotY);
    }
    if (a.id === 'nguyen-van-linh') {
      const cx = NGA6_CENTRE.x + a.dx * 70;
      const cz = NGA6_CENTRE.z + a.dz * 70;
      box(110, 0.5, 2.2, cx, NGA6_GROUND_Y + 0.4, cz, concrete, rotY);
      box(110, 0.18, 1.6, cx, NGA6_GROUND_Y + 0.72, cz, grass, rotY);
    } else {
      for (let d = 34; d < a.lengthMeters - 6; d += 9) {
        const cx = NGA6_CENTRE.x + a.dx * d;
        const cz = NGA6_CENTRE.z + a.dz * d;
        box(3.2, 0.05, 0.3, cx, NGA6_GROUND_Y + 0.21, cz, marking, rotY);
      }
    }
    // Lane-direction arrows pointing out of the junction.
    for (const d of [44, 66]) {
      if (d > a.lengthMeters - 8) continue;
      const cx = NGA6_CENTRE.x + a.dx * d;
      const cz = NGA6_CENTRE.z + a.dz * d;
      const arrow = box(3.6, 0.05, 0.8, cx, NGA6_GROUND_Y + 0.22, cz, marking, rotY);
      arrow.name = `nga6-arrow-${a.id}`;
      const headX = cx + a.dx * 2.4;
      const headZ = cz + a.dz * 2.4;
      box(1.8, 0.05, 2.2, headX, NGA6_GROUND_Y + 0.22, headZ, marking, rotY + Math.PI / 4);
    }
    // Zebra crossing across the arm near the junction (not across
    // the Bach Dang underpass bore).
    // Bach Dang crossing sits north of the underpass portal plaza
    // (58 m out), never across the bore; other arms cross at 26 m,
    // clear of the traffic islands at 34 m.
    const crossingAt = a.id === 'bach-dang-north' ? 58 : 26;
    for (let off = -a.widthMeters / 2 + 1.1; off < a.widthMeters / 2 - 0.6; off += 1.9) {
      const cx = NGA6_CENTRE.x + a.dx * crossingAt - a.dz * off;
      const cz = NGA6_CENTRE.z + a.dz * crossingAt + a.dx * off;
      const stripe = box(3.8, 0.06, 1.05, cx, NGA6_GROUND_Y + 0.23, cz, marking, rotY);
      stripe.name = `nga6-crossing-${a.id}`;
    }
    // Stop line on the junction side of the crossing.
    {
      const cx = NGA6_CENTRE.x + a.dx * (crossingAt - 3.4);
      const cz = NGA6_CENTRE.z + a.dz * (crossingAt - 3.4);
      box(0.55, 0.06, a.widthMeters - 1.6, cx, NGA6_GROUND_Y + 0.23, cz, marking, rotY);
    }
    // Arm name sign on the right-hand side.
    const signX = NGA6_CENTRE.x + a.dx * 38 - a.dz * (a.widthMeters / 2 + 2.4);
    const signZ = NGA6_CENTRE.z + a.dz * 38 + a.dx * (a.widthMeters / 2 + 2.4);
    const signInBore =
      Math.abs(signX - BACH_DANG_TUNNEL.centreX) <= BACH_DANG_TUNNEL.halfWidthMeters + 2 &&
      signZ >= BACH_DANG_TUNNEL.northZ - 6 &&
      signZ <= BACH_DANG_TUNNEL.southZ + 6;
    if (!signInBore) {
      // Roadside sign on twin posts with a solid backing board: the
      // old single thin pole read as a floating billboard (owner QA).
      box(9.3, 1.65, 0.12, signX, NGA6_GROUND_Y + 3.1, signZ, poleMat, rotY + Math.PI / 2);
      makeSign(
        9,
        1.35,
        [a.label],
        '#0b4ea2',
        signX,
        NGA6_GROUND_Y + 3.1,
        signZ,
        rotY + Math.PI / 2,
        `nga6-sign-${a.id}`
      );
      for (const alongOff of [-3.4, 3.4]) {
        box(0.18, 3.1, 0.18, signX - a.dz * alongOff, NGA6_GROUND_Y + 1.55, signZ + a.dx * alongOff, poleMat);
      }
    }

    // Coming-soon / stub-end barrier: striped panels, cones, sign.
    const barrier = nga6BarrierSegment(a);
    if (barrier !== null && a.barrierAtMeters !== null) {
      const bx = NGA6_CENTRE.x + a.dx * a.barrierAtMeters;
      const bz = NGA6_CENTRE.z + a.dz * a.barrierAtMeters;
      const panels = Math.max(3, Math.round(a.widthMeters / 3));
      for (let i = 0; i < panels; i++) {
        const off = -a.widthMeters / 2 + ((i + 0.5) * a.widthMeters) / panels;
        const px = bx - a.dz * off;
        const pz = bz + a.dx * off;
        box(
          0.35,
          1.05,
          a.widthMeters / panels - 0.15,
          px,
          NGA6_GROUND_Y + 0.75,
          pz,
          i % 2 === 0 ? barrierRed : barrierWhite,
          rotY
        );
        box(0.5, 0.25, 0.5, px, NGA6_GROUND_Y + 0.28, pz, concrete, rotY);
      }
      for (let i = 0; i < 5; i++) {
        const off = -a.widthMeters / 2 + 1.5 + (i * (a.widthMeters - 3)) / 4;
        const px = bx - a.dx * 4.5 - a.dz * off;
        const pz = bz - a.dz * 4.5 + a.dx * off;
        const cone = new THREE.Mesh(scope.own(new THREE.ConeGeometry(0.34, 0.85, 10)), coneMat);
        cone.position.set(px, NGA6_GROUND_Y + 0.6, pz);
        cone.castShadow = true;
        group.add(cone);
      }
      // Coming-soon sign stands ROADSIDE (same side as the arm name
      // sign), on twin posts with a backing board, facing traffic
      // leaving the junction. It previously floated across the whole
      // carriageway as an unsupported billboard (owner QA).
      const roadsideOff = a.widthMeters / 2 + 2.6;
      const bsx = bx - a.dx * 3 - a.dz * roadsideOff;
      const bsz = bz - a.dz * 3 + a.dx * roadsideOff;
      box(7.3, 2.5, 0.12, bsx, NGA6_GROUND_Y + 2.35, bsz, poleMat, rotY - Math.PI / 2);
      makeSign(
        7,
        2.2,
        ['ĐANG THI CÔNG', 'COMING SOON'],
        '#b45309',
        bsx,
        NGA6_GROUND_Y + 2.35,
        bsz,
        rotY - Math.PI / 2,
        `nga6-barrier-sign-${a.id}`
      );
      for (const alongOff of [-2.6, 2.6]) {
        box(0.18, 2.4, 0.18, bsx - a.dz * alongOff, NGA6_GROUND_Y + 1.2, bsz + a.dx * alongOff, poleMat);
      }
      colliders.push(barrier);
    }
  }

  // Traffic islands between adjacent arms.
  const sorted = [...NGA6_ARMS].sort((p, q) => Math.atan2(p.dz, p.dx) - Math.atan2(q.dz, q.dx));
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]!;
    const b = sorted[(i + 1) % sorted.length]!;
    let mx = a.dx + b.dx;
    let mz = a.dz + b.dz;
    const norm = Math.hypot(mx, mz) || 1;
    mx /= norm;
    mz /= norm;
    const ix = NGA6_CENTRE.x + mx * 34;
    const iz = NGA6_CENTRE.z + mz * 34;
    const island = new THREE.Mesh(scope.own(new THREE.CylinderGeometry(4.6, 5.2, 0.55, 7)), islandMat);
    island.position.set(ix, NGA6_GROUND_Y + 0.42, iz);
    island.castShadow = true;
    island.receiveShadow = true;
    island.name = 'nga6-traffic-island';
    group.add(island);
    const top = new THREE.Mesh(scope.own(new THREE.CylinderGeometry(3.9, 3.9, 0.2, 7)), grass);
    top.position.set(ix, NGA6_GROUND_Y + 0.78, iz);
    group.add(top);
    // Yellow kerb ring + shrub + reflective bollards so each island
    // reads as a raised refuge at driving speed, not a grey smudge.
    const ring = new THREE.Mesh(scope.own(new THREE.TorusGeometry(4.85, 0.17, 6, 28)), mat(0xf5b301, 0.8));
    ring.rotation.x = Math.PI / 2;
    ring.position.set(ix, NGA6_GROUND_Y + 0.62, iz);
    ring.name = 'nga6-island-kerb-ring';
    group.add(ring);
    const shrub = new THREE.Mesh(scope.own(new THREE.IcosahedronGeometry(1.35, 1)), grass);
    shrub.scale.set(1, 0.72, 1);
    shrub.position.set(ix, NGA6_GROUND_Y + 1.55, iz);
    shrub.castShadow = true;
    group.add(shrub);
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2 + i;
      const bollard = new THREE.Mesh(scope.own(new THREE.CylinderGeometry(0.13, 0.13, 0.85, 8)), barrierWhite);
      bollard.position.set(ix + Math.cos(ang) * 4.3, NGA6_GROUND_Y + 1.05, iz + Math.sin(ang) * 4.3);
      group.add(bollard);
    }
    colliders.push({ kind: 'circle', x: ix, z: iz, radius: 4.4 });
  }

  // Elevated Dragon Bridge west-approach ramp over the junction:
  // sloped carriageway from ground west of Bach Dang up to the
  // elevated deck crossing, on concrete piers. The underpass bore
  // passes beneath it.
  {
    const ramp = new THREE.Mesh(scope.own(new THREE.BoxGeometry(96, 1.1, 30)), asphalt);
    ramp.position.set(2348, (NGA6_GROUND_Y + DRAGON_WEST_DECK_Y) / 2 + 0.4, NGA6_CENTRE.z);
    ramp.rotation.z = Math.atan2(DRAGON_WEST_DECK_Y - NGA6_GROUND_Y, 96);
    ramp.castShadow = true;
    ramp.receiveShadow = true;
    ramp.name = 'dragon-west-approach-ramp';
    group.add(ramp);
    for (const px of [2322, 2344]) {
      const deckAtX = NGA6_GROUND_Y + ((px - 2300) / 96) * (DRAGON_WEST_DECK_Y - NGA6_GROUND_Y);
      box(3.2, deckAtX - NGA6_GROUND_Y, 24, px, (NGA6_GROUND_Y + deckAtX) / 2, NGA6_CENTRE.z, concrete);
    }
  }

  // ---- Bach Dang underpass: 3 lanes (owner 2026-12-30) ----
  {
    const t = BACH_DANG_TUNNEL;
    const length = t.southZ - t.northZ;
    const midZ = (t.northZ + t.southZ) / 2;
    // Readability pass (owner QA reject 2026-12-30): strong lane
    // colour contrast so the 3 lanes read instantly in a screenshot.
    // Middle ramp warm dark grey, side stairs pale, yellow edges.
    const floorMat = scope.own(
      new THREE.MeshStandardMaterial({ color: 0x848b91, roughness: 0.95, emissive: 0x14171a, emissiveIntensity: 0.7 })
    );
    const rampMat = scope.own(
      new THREE.MeshStandardMaterial({ color: 0x554a41, roughness: 0.97, emissive: 0x171310, emissiveIntensity: 0.7 })
    );
    const stairMat = scope.own(
      new THREE.MeshStandardMaterial({ color: 0xd9d2c2, roughness: 0.95, emissive: 0x1c1a16, emissiveIntensity: 0.7 })
    );
    const yellowEdge = scope.own(
      new THREE.MeshStandardMaterial({ color: 0xf5b301, roughness: 0.8, emissive: 0x3a2a00, emissiveIntensity: 0.8 })
    );
    const darkKerb = mat(0x2e3338, 0.95);
    const whiteRail = scope.own(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.4,
        metalness: 0.3,
        emissive: 0x555c63,
        emissiveIntensity: 0.55,
      })
    );
    const columnMat = mat(0x7d848a, 0.85);
    const muralMat = mat(0x1463a8, 0.8);
    const lightMat = scope.own(
      new THREE.MeshStandardMaterial({ color: 0xfff2c4, emissive: 0xffd27a, emissiveIntensity: 2.2 })
    );
    // Wide plaza aprons at both ends spanning all 3 lanes + margin.
    for (const endZ of [t.northZ - 8, t.southZ + 8]) {
      box(t.halfWidthMeters * 2 + 7, 0.24, 18, t.centreX, t.groundY - 0.1, endZ, floorMat);
    }
    // Lane floors segmented along z following each lane profile.
    // Middle ramp: tilted slabs (smooth). Sides: flat stair treads.
    const seg = 2.15;
    for (let z = t.northZ; z < t.southZ; z += seg) {
      const zc = z + seg / 2;
      const yMid = tunnelGroundYAt(zc, t.centreX);
      const slope = (tunnelGroundYAt(z + seg, t.centreX) - tunnelGroundYAt(z, t.centreX)) / seg;
      const ramp = box(t.middleHalfWidthMeters * 2, 0.3, seg + 0.25, t.centreX, yMid - 0.13, zc, rampMat);
      ramp.rotation.x = -Math.atan(slope);
      ramp.name = 'tunnel-middle-ramp';
      // Dashed centre guide line on the ramp (between columns) and
      // continuous yellow edge strips at both lane boundaries.
      const dash = box(0.32, 0.05, 1.15, t.centreX, yMid + 0.04, zc, marking);
      dash.rotation.x = -Math.atan(slope);
      dash.name = 'tunnel-centre-line';
      for (const side of [-1, 1]) {
        const edge = box(
          0.42,
          0.06,
          seg + 0.2,
          t.centreX + side * (t.middleHalfWidthMeters - 0.25),
          yMid + 0.03,
          zc,
          yellowEdge
        );
        edge.rotation.x = -Math.atan(slope);
        edge.name = 'tunnel-yellow-edge';
        // Dark kerb shadow strip under each railing line.
        const kerb = box(0.5, 0.16, seg + 0.2, t.centreX + side * t.middleHalfWidthMeters, yMid + 0.02, zc, darkKerb);
        kerb.rotation.x = -Math.atan(slope);
      }
    }
    // Side stair lanes at finer segmentation so individual steps
    // and yellow nosings read clearly; visibly lower than middle.
    const stairSeg = 1.075;
    for (let z = t.northZ; z < t.southZ; z += stairSeg) {
      const zc = z + stairSeg / 2;
      for (const side of [-1, 1]) {
        const laneX = t.centreX + side * (t.middleHalfWidthMeters + 3.5);
        const ySide = tunnelGroundYAt(zc, laneX);
        const tread = box(7, 0.36, stairSeg + 0.1, laneX, ySide - 0.16, zc, stairMat);
        tread.name = side < 0 ? 'tunnel-west-stairs' : 'tunnel-east-stairs';
        if (Math.abs(zc - midZ) > 11) {
          const nosing = box(
            7,
            0.1,
            0.34,
            laneX,
            ySide + 0.03,
            zc + (zc < midZ ? -stairSeg / 2 : stairSeg / 2),
            yellowEdge
          );
          nosing.name = 'tunnel-stair-nosing';
          // Dark riser face under the nosing for step contrast.
          box(7, 0.2, 0.08, laneX, ySide - 0.08, zc + (zc < midZ ? -stairSeg / 2 - 0.1 : stairSeg / 2 + 0.1), darkKerb);
        }
      }
    }
    // Solid concrete base under whole bore: no terrain/grass intrusion.
    box(t.halfWidthMeters * 2 + 3, 0.5, length + 4, t.centreX, t.sideBottomY - 0.45, midZ, floorMat);
    // Outer walls + ceiling slab under elevated approach.
    const wallH = t.ceilingY - t.sideBottomY + 1;
    for (const side of [-1, 1]) {
      box(
        0.9,
        wallH,
        length,
        t.centreX + side * (t.halfWidthMeters + 0.45),
        t.sideBottomY + wallH / 2 - 0.5,
        midZ,
        tunnelWall
      );
      colliders.push({
        kind: 'segment',
        ax: t.centreX + side * (t.halfWidthMeters + 0.45),
        az: t.northZ,
        bx: t.centreX + side * (t.halfWidthMeters + 0.45),
        bz: t.southZ,
        radius: 0.6,
      });
    }
    // Blue mural stripe along both walls at eye height.
    for (const side of [-1, 1]) {
      box(0.12, 1.1, length, t.centreX + side * (t.halfWidthMeters - 0.02), 5.6, midZ, muralMat);
    }
    box(t.halfWidthMeters * 2 + 2.4, 0.8, length, t.centreX, t.ceilingY + 0.4, midZ, mat(0x565e64, 1));
    // Dark ceiling soffit + transverse beams: from either portal the
    // bore now reads as a roofed, shadowed underpass, not an open
    // trench (owner QA). The emissive light rows below carry the
    // interior readability against this darkness.
    const soffit = box(t.halfWidthMeters * 2, 0.14, length, t.centreX, t.ceilingY - 0.05, midZ, mat(0x23282d, 1));
    soffit.name = 'tunnel-ceiling-soffit';
    for (let z = t.northZ + 5; z < t.southZ; z += 9.5) {
      const beam = box(t.halfWidthMeters * 2, 0.55, 0.7, t.centreX, t.ceilingY - 0.35, z, mat(0x31383f, 1));
      beam.name = 'tunnel-ceiling-beam';
    }
    // Dark wainscot band low on both walls deepens the interior shade.
    for (const side of [-1, 1]) {
      box(
        0.14,
        1.5,
        length,
        t.centreX + side * (t.halfWidthMeters - 0.04),
        t.sideBottomY + 0.75,
        midZ,
        mat(0x2c3339, 1)
      );
    }
    // Bridge support columns down the MIDDLE lane centre line.
    for (const cz of TUNNEL_COLUMN_ZS) {
      const baseY = tunnelGroundYAt(cz, t.centreX);
      const h = t.ceilingY - baseY;
      const col = new THREE.Mesh(scope.own(new THREE.CylinderGeometry(0.55, 0.62, h, 16)), columnMat);
      col.position.set(t.centreX, baseY + h / 2, cz);
      col.castShadow = true;
      col.receiveShadow = true;
      col.name = 'tunnel-support-column';
      group.add(col);
      // Blue underwater-mural band + dark plinth so columns read as
      // slim grey piers, not giant white tubes.
      const band = new THREE.Mesh(scope.own(new THREE.CylinderGeometry(0.59, 0.59, 2.1, 16)), muralMat);
      band.position.set(t.centreX, baseY + 1.35, cz);
      group.add(band);
      const plinth = new THREE.Mesh(scope.own(new THREE.CylinderGeometry(0.78, 0.85, 0.32, 16)), darkKerb);
      plinth.position.set(t.centreX, baseY + 0.16, cz);
      group.add(plinth);
      colliders.push({ kind: 'circle', x: t.centreX, z: cz, radius: 0.72 });
    }
    // White railings separating middle lane from both side lanes:
    // posts + two horizontal rails following the middle ramp profile.
    for (const side of [-1, 1]) {
      const rx = t.centreX + side * t.middleHalfWidthMeters;
      for (let z = t.northZ + 1; z < t.southZ; z += 2.15) {
        const y = tunnelGroundYAt(z, t.centreX);
        const post = box(0.16, 1.12, 0.16, rx, y + 0.56, z, whiteRail);
        post.name = 'tunnel-railing-post';
      }
      for (const railH of [1.1, 0.62]) {
        for (let z = t.northZ; z < t.southZ; z += seg) {
          const zc = z + seg / 2;
          const y = tunnelGroundYAt(zc, t.centreX) + railH;
          const slope = (tunnelGroundYAt(z + seg, t.centreX) - tunnelGroundYAt(z, t.centreX)) / seg;
          const rail = box(0.15, 0.15, seg + 0.2, rx, y, zc, whiteRail);
          rail.rotation.x = -Math.atan(slope);
          rail.name = 'tunnel-railing';
        }
      }
      colliders.push({ kind: 'segment', ax: rx, az: t.northZ + 0.5, bx: rx, bz: t.southZ - 0.5, radius: 0.28 });
    }
    // Real point lights so floors/stairs read lit, not black shadow.
    for (const lz of [-772, -745, -718]) {
      const pl = new THREE.PointLight(0xfff1d6, 320, 52, 1.7);
      pl.position.set(t.centreX, t.ceilingY - 0.6, lz);
      group.add(pl);
    }
    // Interior lights: three rows, one per lane — continuous
    // longitudinal strips (read as receding light lines from the
    // portal) plus brighter cross bars every 10 m.
    for (const off of [-7, 0, 7]) {
      const strip = box(0.5, 0.09, length - 6, t.centreX + off, t.ceilingY - 0.16, midZ, lightMat);
      strip.name = 'tunnel-ceiling-light-strip';
    }
    for (let z = t.northZ + 6; z < t.southZ; z += 10) {
      for (const off of [-7, 0, 7]) {
        const bar = box(2.4, 0.1, 0.6, t.centreX + off, t.ceilingY - 0.2, z, lightMat);
        bar.name = 'tunnel-ceiling-light';
      }
    }
    // Wide portal frames + signs (openings span all 3 lanes, clear).
    for (const end of [
      { z: t.northZ, facing: Math.PI },
      { z: t.southZ, facing: 0 },
    ]) {
      for (const side of [-1, 1]) {
        box(
          1.8,
          t.ceilingY - t.groundY + 1.6,
          1.8,
          t.centreX + side * (t.halfWidthMeters + 0.9),
          (t.groundY + t.ceilingY) / 2 + 0.4,
          end.z,
          concrete
        );
      }
      box(t.halfWidthMeters * 2 + 3.6, 1.6, 1.5, t.centreX, t.ceilingY + 0.8, end.z, concrete);
      // Portal framing: dark recessed inner frame just inside the
      // opening + angled wing walls flaring to the plaza, so the
      // mouth reads as a framed tunnel portal from the promenade.
      const inward = end.facing === 0 ? -1 : 1;
      const frameMat = mat(0x272d33, 1);
      const lintelShadow = box(
        t.halfWidthMeters * 2,
        0.9,
        0.5,
        t.centreX,
        t.ceilingY - 0.45,
        end.z + inward * 1.1,
        frameMat
      );
      lintelShadow.name = 'tunnel-portal-shadow-frame';
      for (const side of [-1, 1]) {
        box(
          0.7,
          t.ceilingY - t.groundY,
          0.5,
          t.centreX + side * (t.halfWidthMeters - 0.35),
          (t.groundY + t.ceilingY) / 2,
          end.z + inward * 1.1,
          frameMat
        );
        const wing = box(
          0.7,
          3.4,
          7,
          t.centreX + side * (t.halfWidthMeters + 2.6),
          t.groundY + 1.7,
          end.z - inward * 3.2,
          concrete,
          side * inward * 0.5
        );
        wing.name = 'tunnel-portal-wing-wall';
      }
      // Continuous plaza guard railing along both plaza edges,
      // joining the promenade railing line; gap only at the mouth.
      for (const side of [-1, 1]) {
        const rx = t.centreX + side * (t.halfWidthMeters + 3.4);
        const z0 = end.z - inward * 1;
        const z1 = end.z - inward * 17;
        for (const railH of [1.05, 0.58]) {
          const rail = box(0.12, 0.12, 16, rx, t.groundY + railH, (z0 + z1) / 2, whiteRail);
          rail.name = 'tunnel-plaza-railing';
        }
        for (let d = 0; d <= 16; d += 2.7) {
          box(0.13, 1.1, 0.13, rx, t.groundY + 0.55, z0 - inward * d, whiteRail);
        }
        colliders.push({ kind: 'segment', ax: rx, az: z0, bx: rx, bz: z1, radius: 0.18 });
      }
      const signZ = end.z + (end.facing === 0 ? 0.8 : -0.8);
      makeSign(
        13,
        1.8,
        ['HẦM CHUI BẠCH ĐẰNG'],
        '#0b4ea2',
        t.centreX,
        t.ceilingY + 0.8,
        signZ,
        end.facing,
        'tunnel-portal-sign'
      );
      // Height-limit 1.6 m + wheelchair signs flanking the opening.
      // Height/access signs mount ON the portal pillars, outside the
      // opening: they previously floated inside the mouth and blocked
      // the through-view to the river/promenade (owner QA).
      makeSign(
        2.5,
        1.7,
        ['1,6 m'],
        '#c62828',
        t.centreX - (t.halfWidthMeters + 0.9),
        t.groundY + 3.1,
        signZ + (end.facing === 0 ? 0.35 : -0.35),
        end.facing,
        'tunnel-height-sign'
      );
      makeSign(
        2.5,
        1.7,
        ['♿'],
        '#0b4ea2',
        t.centreX + (t.halfWidthMeters + 0.9),
        t.groundY + 3.1,
        signZ + (end.facing === 0 ? 0.35 : -0.35),
        end.facing,
        'tunnel-access-sign'
      );
    }
  }

  // ---- Frontage buildings + ground-floor shops near the junction ----
  // Generic shophouse rows on the Nguyen Van Linh frontages west of
  // the junction (no invented brands: generic trade descriptors
  // only), so the dead-end arms end against a built street wall
  // instead of green void. Rows clear every arm carriageway and the
  // APEC park dome (asserted in nga6.test.ts via named meshes).
  {
    const facadePalette = [0xe8e2d4, 0xd9e2e8, 0xf0dcc0, 0xcfe0d2, 0xe6d5d5, 0xdde6f2];
    const awningPalette = [0xc62828, 0x00838f, 0xf9a825, 0x2e7d32, 0x1565c0, 0xef6c00];
    const trades = ['CÀ PHÊ', 'NHÀ HÀNG', 'CỬA HÀNG', 'KHÁCH SẠN', 'TIỆM BÁNH', 'TRÀ SỮA'];
    const glassMat = scope.own(
      new THREE.MeshStandardMaterial({ color: 0x8a6f42, roughness: 0.35, emissive: 0x2a1e08, emissiveIntensity: 0.7 })
    );
    const windowMat = mat(0x33475c, 0.4);
    const rows: readonly { z: number; faceDir: 1 | -1; xs: readonly number[] }[] = [
      { z: -768, faceDir: 1, xs: [2206, 2220, 2234, 2248, 2262] },
      { z: -718, faceDir: -1, xs: [2188, 2202, 2216, 2230, 2244] },
    ];
    let shopIndex = 0;
    for (const row of rows) {
      // Pavement strip in front of the shop row.
      const midX = row.xs[Math.floor(row.xs.length / 2)]!;
      box(74, 0.22, 5.5, midX, NGA6_GROUND_Y + 0.24, row.z + row.faceDir * 8.2, islandMat);
      for (const bx of row.xs) {
        const height = 12 + ((shopIndex * 7) % 5) * 3.6;
        const body = box(
          12.4,
          height,
          11,
          bx,
          NGA6_GROUND_Y + height / 2,
          row.z,
          mat(facadePalette[shopIndex % 6]!, 0.9)
        );
        body.name = 'nga6-frontage-building';
        box(13, 0.7, 11.6, bx, NGA6_GROUND_Y + height + 0.35, row.z, concrete);
        const frontZ = row.z + row.faceDir * 5.56;
        // Window strips on the street facade.
        for (let floorY = NGA6_GROUND_Y + 6.4; floorY < NGA6_GROUND_Y + height - 1; floorY += 3.2) {
          box(10.6, 1.5, 0.14, bx, floorY, frontZ, windowMat);
        }
        // Ground-floor shop: warm glass, coloured awning, trade sign.
        const glass = box(10.8, 3.1, 0.16, bx, NGA6_GROUND_Y + 1.75, frontZ, glassMat);
        glass.name = 'nga6-frontage-shopfront';
        const awning = box(
          11.2,
          0.16,
          2.1,
          bx,
          NGA6_GROUND_Y + 3.55,
          row.z + row.faceDir * 6.4,
          mat(awningPalette[shopIndex % 6]!, 0.8)
        );
        awning.rotation.x = row.faceDir * 0.32;
        makeSign(
          7.5,
          1.15,
          [trades[shopIndex % trades.length]!],
          '#12324a',
          bx,
          NGA6_GROUND_Y + 4.55,
          frontZ + row.faceDir * 0.12,
          row.faceDir === 1 ? 0 : Math.PI,
          'nga6-frontage-shop-sign'
        );
        colliders.push({
          kind: 'segment',
          ax: bx - 6.2,
          az: row.z + row.faceDir * 5.5,
          bx: bx + 6.2,
          bz: row.z + row.faceDir * 5.5,
          radius: 0.3,
        });
        shopIndex++;
      }
    }
  }

  // ---- Traffic signals on every branch (visual + live cycle) ----
  // Lamp materials are shared per signal group; each head updates
  // its group's emissive intensities on render from the shared
  // traffic-lights.ts cycle (ew / ns half a cycle apart, diag
  // quarter-offset), so no runtime wiring is needed.
  {
    const phaseOffset: Record<Nga6Arm['signalGroup'], number> = { ew: 0, ns: 28, diag: 14 };
    const lampColors: Record<TrafficLightPhase, number> = { red: 0xff2a1a, yellow: 0xffb300, green: 0x22c55e };
    const lampMaterials = {} as Record<Nga6Arm['signalGroup'], Record<TrafficLightPhase, THREE.MeshStandardMaterial>>;
    for (const signalGroup of ['ew', 'ns', 'diag'] as const) {
      lampMaterials[signalGroup] = {} as Record<TrafficLightPhase, THREE.MeshStandardMaterial>;
      for (const phase of ['red', 'yellow', 'green'] as const) {
        lampMaterials[signalGroup][phase] = scope.own(
          new THREE.MeshStandardMaterial({
            color: 0x1a1d20,
            emissive: lampColors[phase],
            emissiveIntensity: 0.08,
            roughness: 0.35,
          })
        );
      }
    }
    const headMat = mat(0x22262b, 0.7);
    for (const placement of nga6TrafficLightPlacements()) {
      const { x, z, baseY, faceDx, faceDz } = placement;
      const poleHeight = placement.armId === 'cau-rong' ? 4.8 : 6.0;
      const pole = new THREE.Mesh(scope.own(new THREE.CylinderGeometry(0.14, 0.18, poleHeight, 10)), poleMat);
      pole.position.set(x, baseY + poleHeight / 2, z);
      pole.castShadow = true;
      pole.name = `nga6-traffic-light-${placement.armId}`;
      group.add(pole);
      box(0.7, 0.35, 0.7, x, baseY + 0.18, z, concrete);
      if (placement.armId !== 'cau-rong') colliders.push({ kind: 'circle', x, z, radius: 0.4 });
      // Horizontal arm reaching left over the incoming lanes.
      const leftX = -faceDz;
      const leftZ = faceDx;
      const armRotY = Math.atan2(-faceDz, faceDx);
      box(0.16, 0.16, 4.6, x + leftX * 2.1, baseY + poleHeight - 0.15, z + leftZ * 2.1, poleMat, armRotY);
      // Two heads: on the pole and hanging at the arm end.
      for (const headOffset of [0, 4.1]) {
        const hx = x + leftX * headOffset;
        const hz = z + leftZ * headOffset;
        const hy = baseY + poleHeight - 0.95;
        // Yellow backplate makes each head pop against sky/buildings.
        const plate = box(
          0.95,
          2.15,
          0.1,
          hx - faceDx * 0.16,
          hy,
          hz - faceDz * 0.16,
          mat(0xf5b301, 0.7),
          Math.atan2(faceDx, faceDz)
        );
        plate.name = `nga6-signal-backplate-${placement.armId}`;
        const head = box(0.74, 1.95, 0.42, hx, hy, hz, headMat, Math.atan2(faceDx, faceDz));
        head.name = `nga6-signal-head-${placement.armId}`;
        const materials = lampMaterials[placement.signalGroup];
        const offset = phaseOffset[placement.signalGroup];
        head.onBeforeRender = () => {
          const state = trafficLightAt(performance.now() / 1000, offset);
          for (const phase of ['red', 'yellow', 'green'] as const) {
            materials[phase].emissiveIntensity = state.phase === phase ? 2.6 : 0.08;
          }
        };
        (['red', 'yellow', 'green'] as const).forEach((phase, i) => {
          const lamp = new THREE.Mesh(scope.own(new THREE.CircleGeometry(0.27, 20)), materials[phase]);
          lamp.position.set(hx + faceDx * 0.23, hy + 0.62 - i * 0.62, hz + faceDz * 0.23);
          lamp.rotation.y = Math.atan2(faceDx, faceDz);
          lamp.name = `nga6-signal-lamp-${placement.armId}-${phase}`;
          group.add(lamp);
        });
      }
    }
  }

  return { group, colliders };
}
