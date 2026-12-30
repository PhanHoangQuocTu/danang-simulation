import * as THREE from 'three';
import type { StaticCollider } from '@/engine/character/colliders';
import type { ResourceScope } from '@/engine/core/resources';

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
 * Bach Dang underpass bore under the elevated Dragon Bridge west
 * approach: north-south passage (promenade side), portals at both
 * ends, clear height ~4.2 m (pedestrian + motorbike).
 */
export const BACH_DANG_TUNNEL = {
  centreX: 2362,
  halfWidthMeters: 6.5,
  northZ: -774,
  southZ: -716,
  groundY: 5.28,
  ceilingY: 9.5,
} as const;

export function isInBachDangTunnel(x: number, z: number): boolean {
  return (
    Math.abs(x - BACH_DANG_TUNNEL.centreX) <= BACH_DANG_TUNNEL.halfWidthMeters + 2 &&
    z >= BACH_DANG_TUNNEL.northZ - 3 &&
    z <= BACH_DANG_TUNNEL.southZ + 3
  );
}

/** Ground height along the tunnel centreline: flat, continuous. */
export function tunnelGroundYAt(z: number): number {
  void z;
  return BACH_DANG_TUNNEL.groundY;
}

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
  const tunnelWall = mat(0x8f979c, 0.95);
  const tunnelDark = mat(0x3a4046, 1);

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

  // Central asphalt patch (hexagonal read via a wide disc).
  const patch = new THREE.Mesh(scope.own(new THREE.CylinderGeometry(40, 40, 0.1, 6)), asphalt);
  patch.position.set(NGA6_CENTRE.x, NGA6_GROUND_Y + 0.14, NGA6_CENTRE.z);
  patch.rotation.y = Math.PI / 6;
  patch.receiveShadow = true;
  group.add(patch);

  for (const a of NGA6_ARMS) {
    const rotY = Math.atan2(-a.dz, a.dx);
    // Arm carriageway (east arm is the elevated approach ramp,
    // drawn separately below; its ground strip is the junction apron).
    armQuad(a, 0, a.lengthMeters, a.widthMeters / 2, NGA6_GROUND_Y + 0.16, asphalt);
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
    // Zebra crossing across the arm near the junction.
    for (let off = -a.widthMeters / 2 + 1.2; off < a.widthMeters / 2 - 0.6; off += 1.7) {
      const cx = NGA6_CENTRE.x + a.dx * 30 - a.dz * off;
      const cz = NGA6_CENTRE.z + a.dz * 30 + a.dx * off;
      box(3.4, 0.05, 0.8, cx, NGA6_GROUND_Y + 0.22, cz, marking, rotY);
    }
    // Arm name sign on the right-hand side.
    const signX = NGA6_CENTRE.x + a.dx * 38 - a.dz * (a.widthMeters / 2 + 2.4);
    const signZ = NGA6_CENTRE.z + a.dz * 38 + a.dx * (a.widthMeters / 2 + 2.4);
    const sign = new THREE.Mesh(
      scope.own(new THREE.PlaneGeometry(9, 1.35)),
      scope.own(
        new THREE.MeshStandardMaterial({
          map: signTexture(scope, [a.label], '#0b4ea2'),
          roughness: 0.6,
          side: THREE.DoubleSide,
        })
      )
    );
    sign.position.set(signX, NGA6_GROUND_Y + 3.1, signZ);
    sign.rotation.y = rotY + Math.PI / 2;
    group.add(sign);
    box(0.14, 3.1, 0.14, signX, NGA6_GROUND_Y + 1.55, signZ, poleMat);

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
      const bSign = new THREE.Mesh(
        scope.own(new THREE.PlaneGeometry(11, 3.3)),
        scope.own(
          new THREE.MeshStandardMaterial({
            map: signTexture(scope, ['ĐANG THI CÔNG', 'COMING SOON'], '#b45309'),
            roughness: 0.6,
            side: THREE.DoubleSide,
          })
        )
      );
      bSign.position.set(bx - a.dx * 1.2, NGA6_GROUND_Y + 2.9, bz - a.dz * 1.2);
      bSign.rotation.y = rotY - Math.PI / 2;
      group.add(bSign);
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
    group.add(island);
    const top = new THREE.Mesh(scope.own(new THREE.CylinderGeometry(3.9, 3.9, 0.2, 7)), grass);
    top.position.set(ix, NGA6_GROUND_Y + 0.78, iz);
    group.add(top);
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

  // ---- Bach Dang underpass bore (traversable, lit) ----
  {
    const t = BACH_DANG_TUNNEL;
    const length = t.southZ - t.northZ;
    const midZ = (t.northZ + t.southZ) / 2;
    const wallH = t.ceilingY - t.groundY;
    // Path surface + centre dashes + side walkway strips.
    box(t.halfWidthMeters * 2 + 3, 0.22, length + 30, t.centreX, t.groundY - 0.02, midZ, asphalt);
    for (let z = t.northZ - 10; z <= t.southZ + 10; z += 6) {
      box(0.3, 0.05, 2.6, t.centreX, t.groundY + 0.03, z, marking);
    }
    for (const side of [-1, 1]) {
      box(1.8, 0.14, length + 26, t.centreX + side * (t.halfWidthMeters - 0.9), t.groundY + 0.02, midZ, concrete);
    }
    // Side walls + ceiling slab under the elevated approach.
    for (const side of [-1, 1]) {
      box(0.9, wallH, length, t.centreX + side * (t.halfWidthMeters + 0.45), t.groundY + wallH / 2, midZ, tunnelWall);
      colliders.push({
        kind: 'segment',
        ax: t.centreX + side * (t.halfWidthMeters + 0.45),
        az: t.northZ,
        bx: t.centreX + side * (t.halfWidthMeters + 0.45),
        bz: t.southZ,
        radius: 0.6,
      });
    }
    box(t.halfWidthMeters * 2 + 2.4, 0.8, length, t.centreX, t.ceilingY + 0.4, midZ, tunnelDark);
    // Interior ceiling light strips.
    const lightMat = scope.own(
      new THREE.MeshStandardMaterial({ color: 0xfff2c4, emissive: 0xffd27a, emissiveIntensity: 2.2 })
    );
    for (let z = t.northZ + 5; z < t.southZ; z += 9) {
      box(2.6, 0.1, 0.6, t.centreX, t.ceilingY - 0.08, z, lightMat);
    }
    // Portal frames + signs at both ends (openings stay clear).
    for (const end of [
      { z: t.northZ, facing: Math.PI },
      { z: t.southZ, facing: 0 },
    ]) {
      for (const side of [-1, 1]) {
        box(
          1.6,
          wallH + 1.2,
          1.6,
          t.centreX + side * (t.halfWidthMeters + 0.8),
          t.groundY + (wallH + 1.2) / 2,
          end.z,
          concrete
        );
      }
      box(t.halfWidthMeters * 2 + 3.2, 1.5, 1.4, t.centreX, t.ceilingY + 0.75, end.z, concrete);
      const sign = new THREE.Mesh(
        scope.own(new THREE.PlaneGeometry(11.5, 1.7)),
        scope.own(
          new THREE.MeshStandardMaterial({
            map: signTexture(scope, ['HẦM CHUI BẠCH ĐẰNG'], '#0b4ea2'),
            roughness: 0.6,
            side: THREE.DoubleSide,
          })
        )
      );
      sign.position.set(t.centreX, t.ceilingY + 0.75, end.z + (end.facing === 0 ? 0.75 : -0.75));
      sign.rotation.y = end.facing;
      group.add(sign);
    }
  }

  return { group, colliders };
}
