import * as THREE from 'three';
import { mergeGeometries, paintGeometry } from '@/engine/gis/geometry';

export type PropRgb = readonly [number, number, number];

/**
 * Tasteful coastal Da Nang pedestrian outfit palette applied ONLY to the
 * garment mesh via `InstancedMesh.setColorAt`, keeping skin/hair/trousers
 * naturally colored.
 */
export const COASTAL_CLOTHING_PALETTE: readonly number[] = [
  0xf1f5f9, // white linen
  0x3b82f6, // sky-blue polo
  0xe07a5f, // warm terracotta
  0x3d5a80, // coastal navy
  0x81b29a, // soft sage
  0xf2cc8f, // sand beige
  0xd66853, // coral tee
  0x64748b, // slate jacket
];

export interface StylizedPedestrianParts {
  /** Skin, hair, trousers, and shoes (never tinted by instanceColor). */
  readonly bodyGeometry: THREE.BufferGeometry;
  /** Shirt/top and short sleeves (white vertex color; tinted by instanceColor). */
  readonly garmentGeometry: THREE.BufferGeometry;
}

const SKIN_TONE: PropRgb = [0.87, 0.68, 0.54];
const HAIR_DARK: PropRgb = [0.12, 0.11, 0.12];
const TROUSER_DARK: PropRgb = [0.18, 0.22, 0.29];
const SHOE_COLOR: PropRgb = [0.24, 0.24, 0.26];
const GARMENT_BASE: PropRgb = [1, 1, 1];

function makePaintedPart(geometry: THREE.BufferGeometry, color: PropRgb): THREE.BufferGeometry {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
  if (nonIndexed !== geometry) geometry.dispose();
  return paintGeometry(nonIndexed, color);
}

/**
 * Builds a clean, naturally proportioned two-part stylized pedestrian
 * (facing +X, feet at y=0, total height ~1.72 m).
 *
 * Separating `bodyGeometry` (skin/hair/trousers/shoes) from `garmentGeometry`
 * (torso/sleeves) prevents `InstancedMesh` color tinting from turning faces
 * and trousers neon colors.
 */
export function createStylizedPedestrianParts(): StylizedPedestrianParts {
  const bodyParts: THREE.BufferGeometry[] = [];
  const garmentParts: THREE.BufferGeometry[] = [];

  for (const side of [-1, 1] as const) {
    // Shoes
    const shoe = new THREE.BoxGeometry(0.24, 0.08, 0.12);
    shoe.translate(0.03, 0.04, side * 0.11);
    bodyParts.push(makePaintedPart(shoe, SHOE_COLOR));

    // Tapered cylindrical legs (natural stance)
    const leg = new THREE.CylinderGeometry(0.075, 0.06, 0.78, 5);
    leg.translate(0, 0.46, side * 0.11);
    bodyParts.push(makePaintedPart(leg, TROUSER_DARK));

    // Lower arms (skin forearms + hands)
    const forearm = new THREE.CylinderGeometry(0.045, 0.038, 0.34, 5);
    forearm.translate(0.02, 1.0, side * 0.27);
    bodyParts.push(makePaintedPart(forearm, SKIN_TONE));

    // Short sleeves (garment)
    const sleeve = new THREE.CylinderGeometry(0.062, 0.052, 0.24, 5);
    sleeve.translate(0, 1.27, side * 0.26);
    garmentParts.push(makePaintedPart(sleeve, GARMENT_BASE));
  }

  // Pelvis / waistband
  const hips = new THREE.CylinderGeometry(0.18, 0.16, 0.16, 6);
  hips.scale(0.72, 1, 1.15);
  hips.translate(0, 0.87, 0);
  bodyParts.push(makePaintedPart(hips, TROUSER_DARK));

  // Tapered torso (shirt/top)
  const torso = new THREE.CylinderGeometry(0.2, 0.16, 0.52, 6);
  torso.scale(0.72, 1, 1.18);
  torso.translate(0, 1.19, 0);
  garmentParts.push(makePaintedPart(torso, GARMENT_BASE));

  // Neck + rounded head + hair cap
  const neck = new THREE.CylinderGeometry(0.055, 0.065, 0.09, 5);
  neck.translate(0, 1.48, 0);
  bodyParts.push(makePaintedPart(neck, SKIN_TONE));

  const head = new THREE.SphereGeometry(0.125, 6, 5);
  head.scale(0.95, 1.08, 0.92);
  head.translate(0.01, 1.61, 0);
  bodyParts.push(makePaintedPart(head, SKIN_TONE));

  const hair = new THREE.SphereGeometry(0.132, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.58);
  hair.scale(0.98, 1.04, 0.95);
  hair.translate(-0.01, 1.63, 0);
  bodyParts.push(makePaintedPart(hair, HAIR_DARK));

  const bodyGeometry = mergeGeometries(bodyParts);
  const garmentGeometry = mergeGeometries(garmentParts);
  for (const part of bodyParts) part.dispose();
  for (const part of garmentParts) part.dispose();

  return { bodyGeometry, garmentGeometry };
}

/**
 * Appends a single merged stylized pedestrian (specific outfit color) into a
 * static geometry array (for merged corridor geometry like `route.ts`).
 */
export function appendStaticPedestrian(
  target: THREE.BufferGeometry[],
  x: number,
  y: number,
  z: number,
  yawRad: number,
  shirtRgb: PropRgb
): void {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1] as const) {
    const leg = new THREE.CylinderGeometry(0.072, 0.058, 0.78, 6);
    leg.translate(0, 0.43, side * 0.11);
    parts.push(makePaintedPart(leg, TROUSER_DARK));

    const arm = new THREE.CylinderGeometry(0.048, 0.04, 0.48, 5);
    arm.translate(0, 1.12, side * 0.26);
    parts.push(makePaintedPart(arm, SKIN_TONE));
  }
  const torso = new THREE.CylinderGeometry(0.19, 0.16, 0.54, 7);
  torso.scale(0.72, 1, 1.15);
  torso.translate(0, 1.18, 0);
  parts.push(makePaintedPart(torso, shirtRgb));

  const head = new THREE.SphereGeometry(0.12, 7, 6);
  head.translate(0, 1.6, 0);
  parts.push(makePaintedPart(head, SKIN_TONE));

  const hair = new THREE.SphereGeometry(0.128, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.55);
  hair.translate(-0.01, 1.62, 0);
  parts.push(makePaintedPart(hair, HAIR_DARK));

  for (const part of parts) {
    part.rotateY(yawRad);
    part.translate(x, y, z);
    target.push(part);
  }
}

/**
 * Appends a natural arching Da Nang waterfront coconut/royal palm with a
 * granite planter, segmented slightly curved trunk, and 6 arching fronds
 * (replaces blocky green ConeGeometry trees).
 */
export function appendTropicalPalm(target: THREE.BufferGeometry[], x: number, y: number, z: number, seed = 0): void {
  const planterColor: PropRgb = [0.68, 0.67, 0.64];
  const soilColor: PropRgb = [0.3, 0.25, 0.2];
  const trunkColor: PropRgb = [0.44, 0.36, 0.29];
  const frondBright: PropRgb = [0.22, 0.54, 0.24];
  const frondDeep: PropRgb = [0.16, 0.44, 0.19];

  const planter = new THREE.BoxGeometry(1.45, 0.46, 1.45);
  planter.translate(x, y + 0.23, z);
  target.push(makePaintedPart(planter, planterColor));

  const soil = new THREE.BoxGeometry(1.22, 0.08, 1.22);
  soil.translate(x, y + 0.47, z);
  target.push(makePaintedPart(soil, soilColor));

  const leanAngle = ((seed % 7) - 3) * 0.45;
  const leanX = Math.cos(leanAngle) * 0.22;
  const leanZ = Math.sin(leanAngle) * 0.22;

  // Two-segment subtly curved trunk
  const lowerTrunk = new THREE.CylinderGeometry(0.16, 0.23, 2.8, 7);
  lowerTrunk.translate(x + leanX * 0.35, y + 1.85, z + leanZ * 0.35);
  target.push(makePaintedPart(lowerTrunk, trunkColor));

  const upperTrunk = new THREE.CylinderGeometry(0.11, 0.16, 2.7, 7);
  upperTrunk.translate(x + leanX, y + 4.55, z + leanZ);
  target.push(makePaintedPart(upperTrunk, trunkColor));

  const crownX = x + leanX * 1.15;
  const crownY = y + 5.85;
  const crownZ = z + leanZ * 1.15;

  // 6 arching palm fronds
  const frondCount = 6;
  for (let i = 0; i < frondCount; i++) {
    const angle = (i / frondCount) * Math.PI * 2 + (seed % 5) * 0.3;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const color = i % 2 === 0 ? frondBright : frondDeep;

    // Inner rising frond segment
    const inner = new THREE.BoxGeometry(1.35, 0.07, 0.44);
    inner.rotateZ(0.28);
    inner.rotateY(-angle);
    inner.translate(crownX + cos * 0.65, crownY + 0.24, crownZ + sin * 0.65);
    target.push(makePaintedPart(inner, color));

    // Outer drooping frond tip
    const outer = new THREE.BoxGeometry(1.45, 0.06, 0.32);
    outer.rotateZ(-0.42);
    outer.rotateY(-angle);
    outer.translate(crownX + cos * 1.85, crownY + 0.08, crownZ + sin * 1.85);
    target.push(makePaintedPart(outer, color));
  }
}

/**
 * Appends iconic Bach Dang north-corridor architectural landmarks at their
 * real-world OSM-aligned locations between Dragon Bridge and Han River Bridge:
 * 1. Cầu Chữ T (T-Pier Waterfront Deck) jutting into the Han River (~z -1730)
 * 2. Chợ Hàn (Han Market) two-story ochre hall & pitched roof (~x 2400, z -1575)
 * 3. Thư viện Khoa học Tổng hợp Đà Nẵng (46 Bạch Đằng) modernist civic pavilion (~x 2414, z -1755)
 */
export function appendBachDangNorthLandmarks(target: THREE.BufferGeometry[], groundY: number): void {
  const pushBox = (w: number, h: number, d: number, x: number, y: number, z: number, color: PropRgb, rotY = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rotY !== 0) g.rotateY(rotY);
    g.translate(x, y, z);
    target.push(makePaintedPart(g, color));
  };

  // --- 1. Cầu Chữ T (T-Pier jutting east into the Han River opposite 42-46 Bach Dang,
  // clear of the moored cruise boat at z=-1700) ---
  const pierX = 2472;
  const pierZ = -1785;
  const deckY = groundY + 0.14;
  const timberColor: PropRgb = [0.56, 0.41, 0.28];
  const stoneTrim: PropRgb = [0.84, 0.84, 0.82];
  const pierPiling: PropRgb = [0.46, 0.48, 0.5];
  const railMetal: PropRgb = [0.22, 0.3, 0.34];

  // Stem of the T extending 24 m east from promenade
  pushBox(24, 0.45, 7.2, pierX + 12, deckY - 0.15, pierZ, timberColor);
  pushBox(24.4, 0.14, 7.6, pierX + 12, deckY - 0.42, pierZ, stoneTrim);
  // Crossbar of the T (34 m north-south × 9 m wide)
  pushBox(9.2, 0.48, 34, pierX + 27.5, deckY - 0.14, pierZ, timberColor);
  pushBox(9.6, 0.16, 34.4, pierX + 27.5, deckY - 0.42, pierZ, stoneTrim);

  // Concrete pilings into river
  for (const [px, pz] of [
    [pierX + 8, pierZ - 2.6],
    [pierX + 8, pierZ + 2.6],
    [pierX + 18, pierZ - 2.6],
    [pierX + 18, pierZ + 2.6],
    [pierX + 27.5, pierZ - 13],
    [pierX + 27.5, pierZ],
    [pierX + 27.5, pierZ + 13],
  ] as const) {
    const pile = new THREE.CylinderGeometry(0.42, 0.48, deckY + 1.2, 8);
    pile.translate(px, (deckY - 1.2) / 2, pz);
    target.push(makePaintedPart(pile, pierPiling));
  }

  // T-Pier safety railings + lamp posts
  pushBox(0.14, 1.0, 34, pierX + 32, deckY + 0.55, pierZ, railMetal);
  pushBox(9.2, 1.0, 0.14, pierX + 27.5, deckY + 0.55, pierZ - 16.9, railMetal);
  pushBox(9.2, 1.0, 0.14, pierX + 27.5, deckY + 0.55, pierZ + 16.9, railMetal);
  for (const lz of [-13, 0, 13]) {
    const pole = new THREE.CylinderGeometry(0.08, 0.1, 4.2, 6);
    pole.translate(pierX + 31.2, deckY + 2.1, pierZ + lz);
    target.push(makePaintedPart(pole, railMetal));
    pushBox(0.36, 0.42, 0.36, pierX + 31.2, deckY + 4.35, pierZ + lz, [0.98, 0.9, 0.65]);
  }

  // --- 2. Chợ Hàn (Han Market) — iconic two-story ochre hall facing Bach Dang at Hung Vuong ---
  const marketX = 2401;
  const marketZ = -1575;
  const marketWall: PropRgb = [0.9, 0.82, 0.64];
  const marketTrim: PropRgb = [0.96, 0.95, 0.91];
  const marketRoof: PropRgb = [0.22, 0.46, 0.42];
  const marketGlass: PropRgb = [0.2, 0.28, 0.36];

  pushBox(32, 10.2, 42, marketX, groundY + 5.1, marketZ, marketWall);
  // Second-floor cornice & entrance canopy facing Bach Dang (+X)
  pushBox(33.2, 0.65, 43.2, marketX, groundY + 5.2, marketZ, marketTrim);
  pushBox(33.6, 0.8, 43.6, marketX, groundY + 10.4, marketZ, marketTrim);
  // Iconic tiered hipped/clerestory market roof crown
  pushBox(26, 2.2, 34, marketX, groundY + 11.8, marketZ, marketRoof);
  pushBox(18, 1.8, 24, marketX, groundY + 13.5, marketZ, marketRoof);
  // Front entrance portal + dark arcade bays on east facade
  pushBox(2.2, 5.4, 14, marketX + 16.2, groundY + 2.7, marketZ, marketTrim);
  pushBox(0.5, 4.2, 10.5, marketX + 17.2, groundY + 2.1, marketZ, marketGlass);
  // Upper window band
  pushBox(0.4, 2.0, 36, marketX + 16.05, groundY + 7.6, marketZ, marketGlass);

  // --- 3. Thư viện Khoa học Tổng hợp Đà Nẵng (46 Bạch Đằng) — white modernist waterfront pavilion ---
  const libX = 2412;
  const libZ = -1756;
  const libWhite: PropRgb = [0.93, 0.94, 0.95];
  const libGlass: PropRgb = [0.24, 0.42, 0.56];
  const libAccent: PropRgb = [0.76, 0.62, 0.42];

  // Landscaped plinth + two-story horizontal white cantilevered wings
  pushBox(26, 0.6, 38, libX, groundY + 0.3, libZ, stoneTrim);
  pushBox(20, 8.6, 32, libX - 1.5, groundY + 4.9, libZ, libWhite);
  // Recessed curtain glass overlooking Han River
  pushBox(0.6, 6.4, 26, libX + 8.6, groundY + 4.8, libZ, libGlass);
  // Iconic horizontal sun-louvre canopy & vertical colonnade fins
  pushBox(23, 0.75, 35, libX, groundY + 9.4, libZ, libWhite);
  pushBox(3.5, 0.45, 32, libX + 9.2, groundY + 5.1, libZ, libAccent);
  for (let i = -3; i <= 3; i++) {
    pushBox(0.45, 8.6, 0.45, libX + 10.2, groundY + 4.9, libZ + i * 4.4, libWhite);
  }
}
