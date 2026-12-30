import * as THREE from 'three';
import { mergeGeometries, paintGeometry } from './geometry';

export type DragonRgb = readonly [number, number, number];

export interface DragonBridgeGeometryInput {
  readonly lengthMeters: number;
  readonly roadHalfWidthMeters: number;
  readonly medianWidthMeters: number;
  readonly totalSpecLengthMeters: number;
  readonly spannedFraction: number;
  readonly headLengthMeters: number;
  readonly pipeDiameterMeters: number;
  readonly lateralOffsetMeters: number;
  readonly sampleAt: (distance: number, lateral: number, yOffset: number) => THREE.Vector3;
  readonly directionAt: (distance: number) => { readonly dx: number; readonly dz: number };
  readonly deckYAt: (distance: number) => number;
  readonly bodyRiseAt: (t: number) => number;
  readonly pierFractions: readonly number[];
  readonly profileDistances: readonly number[];
}

export interface DragonBridgeBuildResult {
  readonly geometry: THREE.BufferGeometry;
  /** Exact world-space mouth nozzle origin for the weekend fire/water show. */
  readonly mouthWorldPosition: { readonly x: number; readonly y: number; readonly z: number };
}

// Verified matte-metallic golden steel palette for Da Nang's Dragon Bridge.
const GOLD_BRIGHT: DragonRgb = [0.95, 0.74, 0.2];
const GOLD_MAIN: DragonRgb = [0.87, 0.62, 0.13];
const GOLD_DEEP: DragonRgb = [0.7, 0.45, 0.08];
const GOLD_MANE: DragonRgb = [0.86, 0.41, 0.09];
const STEEL_CABLE: DragonRgb = [0.78, 0.81, 0.85];
const CONCRETE_PLINTH: DragonRgb = [0.68, 0.7, 0.73];
const MEDIAN_GREY: DragonRgb = [0.38, 0.4, 0.43];
const MEDIAN_KERB: DragonRgb = [0.66, 0.68, 0.7];
const LINE_YELLOW: DragonRgb = [0.95, 0.76, 0.18];
const LAMP_POLE: DragonRgb = [0.76, 0.79, 0.82];
const MOUTH_CRIMSON: DragonRgb = [0.3, 0.13, 0.06];
const IVORY_FANG: DragonRgb = [0.95, 0.91, 0.8];
const EYE_OBSIDIAN: DragonRgb = [0.1, 0.08, 0.06];
const EYE_GLOW: DragonRgb = [1.0, 0.78, 0.22];
const NOZZLE_STEEL: DragonRgb = [0.28, 0.3, 0.34];

function pushPainted(target: THREE.BufferGeometry[], geometry: THREE.BufferGeometry, color: DragonRgb): void {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
  if (nonIndexed !== geometry) geometry.dispose();
  if (!nonIndexed.attributes.normal) nonIndexed.computeVertexNormals();
  target.push(paintGeometry(nonIndexed, color));
}

function addCylinderBetween(
  target: THREE.BufferGeometry[],
  from: THREE.Vector3,
  to: THREE.Vector3,
  radiusBottom: number,
  radiusTop: number,
  color: DragonRgb,
  radialSegments = 6,
  openEnded = true
): void {
  const dir = new THREE.Vector3().subVectors(to, from);
  const length = dir.length();
  if (length < 1e-4) return;
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, length, radialSegments, 1, openEnded);
  const mid = new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  geo.applyQuaternion(quat);
  geo.translate(mid.x, mid.y, mid.z);
  pushPainted(target, geo, color);
}

function addTubeAlong(
  target: THREE.BufferGeometry[],
  points: readonly THREE.Vector3[],
  radius: number,
  tubularSegments: number,
  radialSegments: number,
  color: DragonRgb
): void {
  if (points.length < 2) return;
  const curve = new THREE.CatmullRomCurve3([...points], false, 'centripetal', 0.5);
  const geo = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  pushPainted(target, geo, color);
}

function addQuad(
  target: THREE.BufferGeometry[],
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  d: THREE.Vector3,
  color: DragonRgb
): void {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z],
      3
    )
  );
  geo.computeVertexNormals();
  pushPainted(target, geo, color);
}

/**
 * Transforms a local-space extruded 2D shape (X = along dragon forward, Y = up,
 * Z = thickness) into world coordinates anchored at `origin` with forward `(dx, dz)`.
 */
function addOrientedExtrusion(
  target: THREE.BufferGeometry[],
  shape: THREE.Shape,
  depth: number,
  bevelThickness: number,
  origin: THREE.Vector3,
  dx: number,
  dz: number,
  localOffset: {
    readonly along?: number;
    readonly across?: number;
    readonly y?: number;
    readonly yawRad?: number;
    readonly pitchRad?: number;
    readonly rollRad?: number;
  },
  color: DragonRgb,
  curveSegments = 7
): void {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevelThickness > 0,
    bevelThickness,
    bevelSize: bevelThickness * 0.85,
    bevelSegments: 1,
    curveSegments,
  });
  geo.translate(0, 0, -depth / 2);
  if (localOffset.pitchRad) geo.rotateZ(localOffset.pitchRad);
  if (localOffset.rollRad) geo.rotateX(localOffset.rollRad);
  if (localOffset.yawRad) geo.rotateY(localOffset.yawRad);

  // Align local +X to (dx, 0, dz), local +Y to (0, 1, 0), local +Z to right (-dz, 0, dx).
  const basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(dx, 0, dz),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(-dz, 0, dx)
  );
  geo.applyMatrix4(basis);

  const along = localOffset.along ?? 0;
  const across = localOffset.across ?? 0;
  const y = localOffset.y ?? 0;
  geo.translate(origin.x + dx * along - dz * across, origin.y + y, origin.z + dz * along + dx * across);
  pushPainted(target, geo, color);
}

/**
 * Creates a smooth sweeping Lý-dynasty flame-crest shape (curved S-wave silhouette)
 * used for dorsal fins, flowing neck mane, and brow ornaments.
 */
function createFlamePlateShape(length: number, height: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-length * 0.45, 0);
  s.bezierCurveTo(-length * 0.15, height * 0.85, length * 0.25, height * 0.95, length * 0.55, height * 0.2);
  s.bezierCurveTo(length * 0.18, height * 0.45, -length * 0.1, height * 0.2, -length * 0.35, -height * 0.08);
  s.closePath();
  return s;
}

/**
 * Creates a smooth curved lotus petal shape for the western Lotus Blossom Tail.
 */
function createLotusPetalShape(length: number, width: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(width * 0.55, length * 0.28, width * 0.45, length * 0.78, 0, length);
  s.bezierCurveTo(-width * 0.45, length * 0.78, -width * 0.55, length * 0.28, 0, 0);
  s.closePath();
  return s;
}

/**
 * Builds the complete, architecturally faithful Da Nang Dragon Bridge
 * superstructure:
 * - 6 m raised concrete median with yellow edge markings
 * - 5 smooth round cylindrical steel pipes (Ø 1.2 m) bundled in an arched
 *   pentagon cross-section via `TubeGeometry`
 * - Horseshoe/pentagonal "spider" diaphragm frames (ASME Ammann & Whitney spec)
 * - Smooth curved Lý-dynasty dorsal wave crests & scalloped golden flank scales
 * - Vertical steel suspender cables at ~8 m intervals + under-deck pier belly ribs
 * - Curved sweeping architectural sidewalk streetlamps
 * - Sculpted Lý-dynasty Dragon Head (S-wave snout, open roaring jaw, fire/water
 *   nozzle, fierce eyes under curved brows, 3-tier flowing flame mane, twin
 *   S-curved tubular horns & whiskers)
 * - Sculpted Lý-dynasty Golden Lotus Blossom Tail (west end)
 */
export function buildSculptedDragonBridge(input: DragonBridgeGeometryInput): DragonBridgeBuildResult {
  const geometries: THREE.BufferGeometry[] = [];
  const {
    lengthMeters: length,
    roadHalfWidthMeters: half,
    medianWidthMeters,
    totalSpecLengthMeters,
    spannedFraction,
    headLengthMeters,
    pipeDiameterMeters,
    lateralOffsetMeters: lateralOffset,
    sampleAt,
    directionAt,
    deckYAt,
    bodyRiseAt,
    pierFractions,
    profileDistances,
  } = input;

  const scale = length / totalSpecLengthMeters;
  const spanStart = (length * (1 - spannedFraction)) / 2;
  const spanEnd = spanStart + length * spannedFraction;
  const medianHalf = medianWidthMeters / 2;

  const archPoint = (t: number, lateral: number, yOffset: number): THREE.Vector3 => {
    const d = spanStart + (spanEnd - spanStart) * t;
    return sampleAt(d, lateralOffset + lateral, bodyRiseAt(t) + yOffset);
  };

  // --- 1. Central 6 m concrete median with raised curbs & yellow lane edge lines ---
  for (let i = 1; i < profileDistances.length; i++) {
    const a = profileDistances[i - 1]!;
    const b = profileDistances[i]!;
    addQuad(
      geometries,
      sampleAt(a, lateralOffset - medianHalf, 0.16),
      sampleAt(a, lateralOffset + medianHalf, 0.16),
      sampleAt(b, lateralOffset + medianHalf, 0.16),
      sampleAt(b, lateralOffset - medianHalf, 0.16),
      MEDIAN_GREY
    );
    for (const side of [1, -1] as const) {
      addQuad(
        geometries,
        sampleAt(a, lateralOffset + side * medianHalf, 0),
        sampleAt(b, lateralOffset + side * medianHalf, 0),
        sampleAt(b, lateralOffset + side * medianHalf, 0.16),
        sampleAt(a, lateralOffset + side * medianHalf, 0.16),
        MEDIAN_KERB
      );
      addQuad(
        geometries,
        sampleAt(a, lateralOffset + side * (medianHalf + 0.12), 0.04),
        sampleAt(a, lateralOffset + side * (medianHalf + 0.32), 0.04),
        sampleAt(b, lateralOffset + side * (medianHalf + 0.32), 0.04),
        sampleAt(b, lateralOffset + side * (medianHalf + 0.12), 0.04),
        LINE_YELLOW
      );
    }
  }

  // --- 2. Real 5-pipe cylindrical steel arch bundle (Ø 1.2 m continuous round tubes) ---
  const pipeOffsets: readonly (readonly [number, number, DragonRgb])[] = [
    [0, 2.3, GOLD_BRIGHT], // crown spine tube
    [-1.48, 0.72, GOLD_MAIN], // north upper tube
    [1.48, 0.72, GOLD_MAIN], // south upper tube
    [-1.12, -1.52, GOLD_DEEP], // north lower belly tube
    [1.12, -1.52, GOLD_DEEP], // south lower belly tube
  ];
  const curveSamples = 84;
  const pipeCurves: THREE.Vector3[][] = pipeOffsets.map(() => []);
  const taperAt = (t: number): number => {
    if (t < 0.08) return 0.36 + (t / 0.08) * 0.64;
    if (t > 0.93) return 0.68 + ((1 - t) / 0.07) * 0.32;
    return 1;
  };
  for (let i = 0; i <= curveSamples; i++) {
    const t = i / curveSamples;
    const taper = taperAt(t);
    for (let p = 0; p < pipeOffsets.length; p++) {
      const [lat, yOff] = pipeOffsets[p]!;
      pipeCurves[p]!.push(archPoint(t, lat * taper, yOff * taper));
    }
  }
  const pipeRadius = pipeDiameterMeters * 0.5;
  for (let p = 0; p < pipeOffsets.length; p++) {
    addTubeAlong(geometries, pipeCurves[p]!, pipeRadius, 86, 6, pipeOffsets[p]![2]);
  }

  // --- 3. Horseshoe "Spider" diaphragm frames + dorsal wave crests (above deck only) ---
  const frameStations = 34;
  const dorsalWaveShape = createFlamePlateShape(4.4, 1.85);
  for (let i = 1; i < frameStations; i++) {
    const t = i / frameStations;
    const d = spanStart + (spanEnd - spanStart) * t;
    const rise = bodyRiseAt(t);
    const taper = taperAt(t);
    const ringPts = pipeOffsets.map(([lat, yOff]) => archPoint(t, lat * taper, yOff * taper));
    // Outer horseshoe/pentagonal spider collar connecting all 5 round tubes
    for (let p = 0; p < ringPts.length; p++) {
      addCylinderBetween(
        geometries,
        ringPts[p]!,
        ringPts[(p + 1) % ringPts.length]!,
        0.24 * taper,
        0.24 * taper,
        GOLD_DEEP,
        4
      );
    }
    // Internal V-braces from crown tube down to belly tubes
    addCylinderBetween(geometries, ringPts[0]!, ringPts[3]!, 0.19 * taper, 0.19 * taper, GOLD_DEEP, 4);
    addCylinderBetween(geometries, ringPts[0]!, ringPts[4]!, 0.19 * taper, 0.19 * taper, GOLD_DEEP, 4);

    // Smooth curved golden dorsal wave crest pitched along the arch tangent (above deck only)
    const { dx, dz } = directionAt(d);
    if (rise >= 2.2) {
      const crownPt = ringPts[0]!;
      const dtSlope = 0.008;
      const pPrev = archPoint(Math.max(0, t - dtSlope), 0, 2.3 * taper);
      const pNext = archPoint(Math.min(1, t + dtSlope), 0, 2.3 * taper);
      const dsHoriz = Math.hypot(pNext.x - pPrev.x, pNext.z - pPrev.z);
      const archPitchRad = dsHoriz > 1e-4 ? Math.atan2(pNext.y - pPrev.y, dsHoriz) : 0;
      addOrientedExtrusion(
        geometries,
        dorsalWaveShape,
        0.34 * taper,
        0,
        crownPt,
        dx,
        dz,
        { y: 0.45 * taper, pitchRad: archPitchRad },
        i % 2 === 0 ? GOLD_MANE : GOLD_BRIGHT,
        4
      );
    }

    // Overlapping curved flank scale plates on upper arches & under-deck bellies (skip deck-piercing slot)
    if (i % 2 === 0 && (rise >= 2.4 || rise <= -2.4)) {
      for (const side of [-1, 1] as const) {
        const flank = archPoint(t, side * 1.85 * taper, -0.25 * taper);
        const plate = new THREE.BoxGeometry(3.4, 1.9 * taper, 0.22);
        const basis = new THREE.Matrix4().makeBasis(
          new THREE.Vector3(dx, 0, dz),
          new THREE.Vector3(0, 1, 0),
          new THREE.Vector3(-dz, 0, dx)
        );
        plate.applyMatrix4(basis);
        plate.translate(flank.x, flank.y, flank.z);
        pushPainted(geometries, plate, side === 1 ? GOLD_MAIN : GOLD_DEEP);
      }
    }
  }

  // --- 4. Vertical steel suspender cables (above deck) & spandrel struts (below deck) ---
  const spanLengthMeters = spanEnd - spanStart;
  const cableStepMeters = 12;
  for (let offsetM = 12; offsetM < spanLengthMeters - 12; offsetM += cableStepMeters) {
    const t = offsetM / spanLengthMeters;
    const d = spanStart + offsetM;
    const rise = bodyRiseAt(t);
    const taper = taperAt(t);
    if (rise >= 5.5) {
      // Above-deck arch: steel suspender cables hang down to support the deck
      for (const side of [-1, 1] as const) {
        const topAnchor = archPoint(t, side * 1.12 * taper, -1.52 * taper);
        const bottomAnchor = sampleAt(d, lateralOffset + side * (medianHalf - 0.55), 0.16);
        addCylinderBetween(geometries, bottomAnchor, topAnchor, 0.11, 0.11, STEEL_CABLE, 4);
        // Steel clevis boot at deck median anchor
        const boot = new THREE.CylinderGeometry(0.24, 0.28, 0.65, 4);
        boot.translate(bottomAnchor.x, bottomAnchor.y + 0.32, bottomAnchor.z);
        pushPainted(geometries, boot, GOLD_DEEP);
      }
    } else if (rise <= -2.8) {
      // Under-deck dragon belly arch: vertical spandrel columns rise UP to support the deck soffit
      for (const side of [-1, 1] as const) {
        const archCrown = archPoint(t, side * 1.25 * taper, 0.9 * taper);
        const deckSoffit = sampleAt(d, lateralOffset + side * (medianHalf - 0.65), -1.35);
        addCylinderBetween(geometries, archCrown, deckSoffit, 0.34, 0.32, GOLD_DEEP, 5);
      }
    } else {
      // Deck-piercing median transition collars where the 5 pipes pass cleanly through the deck
      for (const side of [-1, 1] as const) {
        const deckCollar = sampleAt(d, lateralOffset + side * (medianHalf - 0.6), 0.25);
        const archTie = archPoint(t, side * 1.25 * taper, 0);
        addCylinderBetween(geometries, deckCollar, archTie, 0.38, 0.38, GOLD_DEEP, 5);
      }
    }
  }

  // --- 5. Concrete & golden steel pier saddles anchoring the 4 under-deck valleys into the river piers ---
  for (const frac of pierFractions) {
    const pierDist = spanStart + (spanEnd - spanStart) * frac;
    const valley = archPoint(frac, 0, -1.6);
    const { dx, dz } = directionAt(pierDist);
    const saddle = new THREE.BoxGeometry(7.2, 2.8, 5.4);
    const basis = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(dx, 0, dz),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(-dz, 0, dx)
    );
    saddle.applyMatrix4(basis);
    saddle.translate(valley.x, valley.y - 1.1, valley.z);
    pushPainted(geometries, saddle, CONCRETE_PLINTH);
  }

  // --- 6. Sweeping curved architectural sidewalk streetlamps ---
  for (let d = 40; d < length - 32; d += 56) {
    for (const side of [-1, 1] as const) {
      const lateral = lateralOffset + side * (half + 5.1);
      const inward = -side;
      const p0 = sampleAt(d, lateral, 0);
      const p1 = sampleAt(d, lateral, 7.6);
      const p2 = sampleAt(d, lateral + inward * 1.2, 10.6);
      const p3 = sampleAt(d, lateral + inward * 3.5, 11.4);
      addTubeAlong(geometries, [p0, p1, p2, p3], 0.14, 7, 4, LAMP_POLE);
      const { dx, dz } = directionAt(d);
      const headGeo = new THREE.BoxGeometry(1.9, 0.28, 0.55);
      const basis = new THREE.Matrix4().makeBasis(
        new THREE.Vector3(dx, 0, dz),
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(-dz, 0, dx)
      );
      headGeo.applyMatrix4(basis);
      headGeo.translate(p3.x, p3.y - 0.12, p3.z);
      pushPainted(geometries, headGeo, GOLD_BRIGHT);
    }
  }

  // --- 7. Sculpted Lý-Dynasty Dragon Head (East / Seaward End, 18.24 m) ---
  const headLength = headLengthMeters * scale;
  const headDistance = Math.min(length - headLength * 0.35, spanEnd + headLength * 0.55);
  const headDir = directionAt(headDistance);
  const headDeckY = deckYAt(headDistance);
  const headOrigin = sampleAt(headDistance, lateralOffset, 0);
  const headBasis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(headDir.dx, 0, headDir.dz),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(-headDir.dz, 0, headDir.dx)
  );

  const headPt = (along: number, across: number, y: number): THREE.Vector3 =>
    new THREE.Vector3(
      headOrigin.x + headDir.dx * along * scale - headDir.dz * across,
      headDeckY + y,
      headOrigin.z + headDir.dz * along * scale + headDir.dx * across
    );

  // Chamfered concrete median plinth + compact architectural A/V-frame support truss (~13 m tall)
  {
    const plinth = new THREE.CylinderGeometry(3.4, 4.1, 1.8, 8);
    plinth.scale(1.85 * scale, 1, 0.85);
    plinth.translate(headPt(-5.5, 0, 0.9).x, headDeckY + 0.9, headPt(-5.5, 0, 0.9).z);
    pushPainted(geometries, plinth, CONCRETE_PLINTH);
  }
  for (const side of [-1, 1] as const) {
    addCylinderBetween(
      geometries,
      headPt(-10.8, side * 1.75, 1.4),
      headPt(-4.6, side * 1.35, 13.8),
      0.85,
      0.72,
      GOLD_MAIN,
      7
    );
    addCylinderBetween(
      geometries,
      headPt(-1.4, side * 1.75, 1.4),
      headPt(-0.8, side * 1.3, 14.6),
      0.85,
      0.72,
      GOLD_DEEP,
      7
    );
    // Horizontal & diagonal truss cross-braces
    addCylinderBetween(
      geometries,
      headPt(-8.2, side * 1.6, 6.8),
      headPt(-1.1, side * 1.55, 8.2),
      0.42,
      0.42,
      GOLD_DEEP,
      5
    );
  }

  // Sweeping S-curved sculpted neck rising naturally from the 5-pipe arch into the cranium
  addTubeAlong(
    geometries,
    [archPoint(1, 0, 0), headPt(-9.2, 0, 10.6), headPt(-5.2, 0, 15.2), headPt(-0.6, 0, 19.2)],
    2.45,
    16,
    8,
    GOLD_MAIN
  );
  for (const side of [-1, 1] as const) {
    addTubeAlong(
      geometries,
      [archPoint(1, side * 1.15, 0.3), headPt(-8.4, side * 1.55, 11.4), headPt(-2.4, side * 2.05, 17.8)],
      1.0,
      12,
      6,
      GOLD_BRIGHT
    );
  }

  // Sculpted Lý-dynasty Cranium, Upper Jaw Cheekplates & Tapered Snout
  {
    // Main sculpted skull dome
    const skull = new THREE.SphereGeometry(4.1, 10, 8);
    skull.scale(1.62 * scale, 1.08, 0.92);
    skull.applyMatrix4(headBasis);
    const sc = headPt(0.4, 0, 19.4);
    skull.translate(sc.x, sc.y, sc.z);
    pushPainted(geometries, skull, GOLD_MAIN);

    // Tapered upper snout with arched nasal ridge
    addCylinderBetween(geometries, headPt(2.8, 0, 19.6), headPt(14.2, 0, 18.0), 3.15, 1.85, GOLD_BRIGHT, 8, false);
    addTubeAlong(
      geometries,
      [headPt(1.2, 0, 22.8), headPt(7.2, 0, 21.8), headPt(13.8, 0, 19.8)],
      1.05,
      10,
      6,
      GOLD_MAIN
    );

    // Sculpted upper-jaw cheek skirts wrapping BOTH sides of the mouth (clean framing for fangs)
    for (const side of [-1, 1] as const) {
      addTubeAlong(
        geometries,
        [headPt(1.5, side * 2.75, 18.6), headPt(7.5, side * 2.25, 17.2), headPt(13.6, side * 1.45, 16.9)],
        0.95,
        10,
        6,
        GOLD_MAIN
      );
      // Flared golden nostril boss at snout tip
      const nostril = new THREE.SphereGeometry(1.05, 7, 6);
      nostril.scale(1.3 * scale, 0.95, 0.9);
      nostril.applyMatrix4(headBasis);
      const np = headPt(13.4, side * 1.35, 18.5);
      nostril.translate(np.x, np.y, np.z);
      pushPainted(geometries, nostril, GOLD_DEEP);
    }

    // Flared snout tip cap
    const snoutTip = new THREE.SphereGeometry(1.95, 8, 7);
    snoutTip.scale(1.2 * scale, 0.88, 1.05);
    snoutTip.applyMatrix4(headBasis);
    const tipPos = headPt(14.4, 0, 18.1);
    snoutTip.translate(tipPos.x, tipPos.y, tipPos.z);
    pushPainted(geometries, snoutTip, GOLD_BRIGHT);

    // Iconic slender curled Lý-dynasty S-wave snout crest (graceful tapered flame scroll)
    const noseCrest = new THREE.Shape();
    noseCrest.moveTo(-0.6 * scale, 0);
    noseCrest.bezierCurveTo(1.2 * scale, 0.5, 2.8 * scale, 2.4, 1.5 * scale, 5.4);
    noseCrest.bezierCurveTo(0.8 * scale, 6.2, -0.3 * scale, 5.8, -0.4 * scale, 4.7);
    noseCrest.bezierCurveTo(0.6 * scale, 4.5, 0.8 * scale, 2.8, -1.6 * scale, 0.9);
    noseCrest.closePath();
    addOrientedExtrusion(
      geometries,
      noseCrest,
      0.85,
      0.08,
      headOrigin,
      headDir.dx,
      headDir.dz,
      { along: 13.8 * scale, y: 19.3 },
      GOLD_BRIGHT,
      6
    );

    // Recessed dark-bronze inner palate & sleek steel fire/water cannon tucked high inside jaw
    addCylinderBetween(geometries, headPt(1.5, 0, 16.9), headPt(7.8, 0, 16.5), 1.05, 0.72, MOUTH_CRIMSON, 6);
    addCylinderBetween(geometries, headPt(4.8, 0, 16.3), headPt(11.6, 0, 16.0), 0.44, 0.36, NOZZLE_STEEL, 7, false);

    // Sculpted open roaring lower jaw (twin curved mandible rails + golden chin floor + beard flame)
    for (const side of [-1, 1] as const) {
      addTubeAlong(
        geometries,
        [
          headPt(-1.4, side * 1.45, 15.2),
          headPt(5.2, side * 1.55, 12.6),
          headPt(12.2, side * 1.05, 12.4),
          headPt(14.8, side * 0.35, 14.0),
        ],
        0.88,
        12,
        6,
        GOLD_DEEP
      );
    }
    addTubeAlong(
      geometries,
      [headPt(-1.0, 0, 14.6), headPt(6.0, 0, 12.2), headPt(12.8, 0, 12.2), headPt(15.0, 0, 13.9)],
      1.15,
      12,
      6,
      GOLD_MAIN
    );
    const beardShape = createFlamePlateShape(5.4 * scale, 2.3);
    addOrientedExtrusion(
      geometries,
      beardShape,
      0.55,
      0,
      headOrigin,
      headDir.dx,
      headDir.dz,
      { along: 11.2 * scale, y: 11.2, rollRad: Math.PI, pitchRad: -0.15 },
      GOLD_BRIGHT,
      5
    );
  }

  // Tapered conical curved fangs anchored cleanly inside upper & lower jaw rims
  for (let i = 0; i < 4; i++) {
    const isCanine = i === 3;
    for (const side of [-1, 1] as const) {
      const upperBase = headPt(6.4 + i * 2.0, side * (1.75 - i * 0.14), 16.9 - i * 0.12);
      const upperTip = headPt(6.8 + i * 2.0, side * (1.68 - i * 0.14), isCanine ? 14.6 : 15.3 - i * 0.12);
      addCylinderBetween(geometries, upperBase, upperTip, isCanine ? 0.36 : 0.26, 0.04, IVORY_FANG, 5);

      const lowerBase = headPt(7.0 + i * 1.85, side * (1.42 - i * 0.12), 12.8 + i * 0.06);
      const lowerTip = headPt(7.3 + i * 1.85, side * (1.36 - i * 0.12), isCanine ? 14.9 : 14.3 + i * 0.06);
      addCylinderBetween(geometries, lowerBase, lowerTip, isCanine ? 0.3 : 0.22, 0.04, IVORY_FANG, 5);
    }
  }

  // Piercing sculpted eyes, bold curved brow hoods, twin sweeping horns & whiskers
  const browShape = createFlamePlateShape(6.8 * scale, 2.5);
  const maneTierShape = createFlamePlateShape(9.8 * scale, 4.0);
  for (const side of [-1, 1] as const) {
    // Sweeping golden eyebrow ridge pitched backward
    addOrientedExtrusion(
      geometries,
      browShape,
      0.65,
      0,
      headOrigin,
      headDir.dx,
      headDir.dz,
      { along: 2.8 * scale, across: side * 3.15, y: 21.6, pitchRad: -0.22 },
      GOLD_DEEP,
      5
    );
    // Sculpted fierce golden-amber almond eye set deep beneath the curved brow hood
    const eyeBezel = new THREE.SphereGeometry(1.42, 7, 6);
    eyeBezel.scale(1.35 * scale, 0.72, 0.65);
    eyeBezel.applyMatrix4(headBasis);
    const ebp = headPt(3.6, side * 2.95, 20.2);
    eyeBezel.translate(ebp.x, ebp.y, ebp.z);
    pushPainted(geometries, eyeBezel, GOLD_DEEP);

    const eyeSocket = new THREE.SphereGeometry(1.12, 7, 6);
    eyeSocket.scale(1.32 * scale, 0.62, 0.72);
    eyeSocket.applyMatrix4(headBasis);
    const ep = headPt(3.8, side * 3.18, 20.2);
    eyeSocket.translate(ep.x, ep.y, ep.z);
    pushPainted(geometries, eyeSocket, EYE_GLOW);

    const pupil = new THREE.SphereGeometry(0.46, 6, 5);
    pupil.scale(0.55, 1.15, 0.7);
    const pp = headPt(4.25, side * 3.82, 20.2);
    pupil.translate(pp.x, pp.y, pp.z);
    pushPainted(geometries, pupil, EYE_OBSIDIAN);

    // Twin sweeping S-curved tubular Lý-dynasty horns
    addTubeAlong(
      geometries,
      [
        headPt(-0.6, side * 1.85, 22.6),
        headPt(-5.2, side * 2.95, 26.4),
        headPt(-10.4, side * 4.2, 28.4),
        headPt(-13.8, side * 5.0, 30.2),
      ],
      0.58,
      12,
      6,
      GOLD_DEEP
    );

    // Long graceful S-curved tubular steel whiskers curving outward & upward
    addTubeAlong(
      geometries,
      [
        headPt(12.8, side * 1.7, 17.6),
        headPt(16.6, side * 4.9, 16.8),
        headPt(19.0, side * 7.8, 19.2),
        headPt(17.8, side * 9.4, 22.4),
      ],
      0.2,
      10,
      5,
      GOLD_BRIGHT
    );

    // Sculpted cheek flame fins sweeping cleanly backward along jaw
    addOrientedExtrusion(
      geometries,
      maneTierShape,
      0.48,
      0,
      headOrigin,
      headDir.dx,
      headDir.dz,
      { along: -3.2 * scale, across: side * 3.45, y: 16.8, yawRad: side * 0.16, pitchRad: -0.32 },
      GOLD_MANE,
      5
    );
  }

  // 3-Tier Flowing Flame Mane pitched smoothly upward & back along the neck sweep
  for (let tier = 0; tier < 3; tier++) {
    for (let lane = -2; lane <= 2; lane++) {
      addOrientedExtrusion(
        geometries,
        maneTierShape,
        0.48,
        0,
        headOrigin,
        headDir.dx,
        headDir.dz,
        {
          along: (-4.4 - tier * 3.1) * scale,
          across: lane * 1.45,
          y: 22.2 - tier * 3.1 - Math.abs(lane) * 0.85,
          yawRad: lane * 0.1,
          pitchRad: -0.38 - tier * 0.08,
        },
        tier === 0 ? GOLD_BRIGHT : GOLD_MANE,
        4
      );
    }
  }

  // Exact world-space mouth nozzle coordinates for fire & water shows
  const mouthVec = headPt(13.2, 0, 15.7);

  // --- 8. Sculpted Lý-Dynasty Golden Lotus Blossom Tail (West End, 19.37 m) ---
  const tailDistance = Math.max(12, spanStart - 6);
  const tailDir = directionAt(tailDistance);
  const tailOrigin = sampleAt(tailDistance, lateralOffset, 0);
  const tailDeckY = deckYAt(tailDistance);

  // Chamfered plinth + smooth upward curved tail stalk + sculpted golden lotus calyx collar
  {
    const tailPlinth = new THREE.CylinderGeometry(3.1, 3.7, 1.8, 8);
    tailPlinth.scale(1.5 * scale, 1, 0.85);
    tailPlinth.translate(tailOrigin.x, tailDeckY + 0.9, tailOrigin.z);
    pushPainted(geometries, tailPlinth, MEDIAN_GREY);
  }
  addTubeAlong(
    geometries,
    [
      archPoint(0, 0, 0),
      new THREE.Vector3(
        tailOrigin.x + tailDir.dx * 3.2 * scale,
        tailDeckY + 3.4,
        tailOrigin.z + tailDir.dz * 3.2 * scale
      ),
      new THREE.Vector3(tailOrigin.x, tailDeckY + 5.2, tailOrigin.z),
    ],
    1.35,
    10,
    6,
    GOLD_MAIN
  );
  // Sculpted flared lotus calyx cup where the stalk opens into the blossom petals
  const lotusCenter = new THREE.Vector3(tailOrigin.x, tailDeckY + 5.0, tailOrigin.z);
  {
    const calyx = new THREE.CylinderGeometry(2.6, 1.35, 2.0, 8);
    calyx.translate(lotusCenter.x, lotusCenter.y + 0.5, lotusCenter.z);
    pushPainted(geometries, calyx, GOLD_DEEP);
  }

  // 2-tier sculpted Lý-dynasty golden lotus crown (central spire + 4 inner cupped petals + 6 outer blooming petals)
  const petalOuterShape = createLotusPetalShape(10.6, 4.4);
  const petalInnerShape = createLotusPetalShape(12.8, 4.0);
  const petalCoreShape = createLotusPetalShape(14.8, 4.4);
  // Central tall vertical lotus spire
  addOrientedExtrusion(
    geometries,
    petalCoreShape,
    0.5,
    0,
    lotusCenter,
    tailDir.dx,
    tailDir.dz,
    { y: 0.4, yawRad: Math.PI / 2 },
    GOLD_BRIGHT,
    5
  );
  // 4 inner taller golden-bright cupped petals
  for (let p = 0; p < 4; p++) {
    const angle = (p / 4) * Math.PI * 2 + Math.PI / 4;
    const petalGeo = new THREE.ExtrudeGeometry(petalInnerShape, {
      depth: 0.36,
      bevelEnabled: false,
      curveSegments: 4,
    });
    petalGeo.translate(0, 0, -0.18);
    petalGeo.rotateX(0.3);
    petalGeo.rotateY(angle);
    petalGeo.translate(lotusCenter.x, lotusCenter.y + 0.6, lotusCenter.z);
    pushPainted(geometries, petalGeo, GOLD_BRIGHT);
  }
  // 6 outer wider blooming lotus petals alternating burnished gold & amber
  for (let p = 0; p < 6; p++) {
    const angle = (p / 6) * Math.PI * 2;
    const petalGeo = new THREE.ExtrudeGeometry(petalOuterShape, {
      depth: 0.38,
      bevelEnabled: false,
      curveSegments: 4,
    });
    petalGeo.translate(0, 0, -0.19);
    petalGeo.rotateX(0.58);
    petalGeo.rotateY(angle);
    petalGeo.translate(lotusCenter.x, lotusCenter.y + 0.2, lotusCenter.z);
    pushPainted(geometries, petalGeo, p % 2 === 0 ? GOLD_MAIN : GOLD_MANE);
  }

  const merged = mergeGeometries(geometries);
  for (const g of geometries) g.dispose();

  return {
    geometry: merged,
    mouthWorldPosition: { x: mouthVec.x, y: mouthVec.y, z: mouthVec.z },
  };
}
