import * as THREE from 'three';
import { MAX_RIBBON_SEGMENT_METERS, ROAD_LIFT_METERS, type ElevationSampler } from './geometry';
import type { GisPoint, GisRoad } from './type';

/**
 * Bridge geometry for GIS roads carrying a real OSM `bridge` tag.
 *
 * Honesty contract: the bridge flag, name and (via the Da Nang overlay
 * asset) `layer` / `bridge:structure` come from OpenStreetMap. Deck
 * clearance, pier spacing, tower/arch heights and every other vertical
 * dimension below are VISUAL ESTIMATES chosen so a bridge reads as a
 * bridge over water or land — OSM carries no deck elevation for these
 * ways and nothing here is a surveyed height. The estimates are named
 * constants, recorded in diagnostics/docs, never presented as data.
 *
 * Deck profile: both ends meet the terrain (so the deck joins the
 * draped road network), then the deck ramps up to
 * `maxTerrainAlongRun + clearance` and stays level across the middle.
 * Clearance scales with run length (long river crossings sit higher
 * than a short overpass) plus a per-`layer` allowance for stacked
 * ramps. All geometry is vertex-coloured and merged by the caller, so
 * every bridge in the coverage window costs a fixed number of draw
 * calls regardless of count.
 */

/** Stylised structure families, from OSM `bridge:structure` values. */
export type BridgeStructureKind = 'arch' | 'cable-stayed' | 'suspension';

/**
 * Recognisable-bridge styling (2026-12-28 fidelity overhaul, from real
 * photos of the Han River bridges). The city layer names the variant;
 * every dimension/colour below stays a visual estimate:
 * - `dragon`: thick ribbed golden arch body with two humps, a massive
 *   golden head at the east (sea) end, tapered tail at the west end,
 *   green railings, red-brick side walkways, fish-shaped lamps.
 * - `han`: blue A-frame pylon, red stay cables, crown/sail finial,
 *   circular central pier, pale deck.
 * - `generic`: the previous neutral treatment for every other bridge.
 */
export type BridgeStyleVariant = 'dragon' | 'han' | 'generic';

export interface BridgeStyleOptions {
  readonly variant?: BridgeStyleVariant;
  /** Lateral offset of the structure from the run centreline, metres. */
  readonly lateralOffsetMeters?: number;
  /**
   * Han River Bridge run role (2026-12-29 rebuild): the OSM dataset
   * splits the bridge into west approach / movable (bridge=movable)
   * / east approach runs. The movable run's static deck and piers
   * are omitted — the rotating swing assembly fills the gap flush —
   * and approach piers sit on the published 33 m span grid anchored
   * at the swing-span ends.
   */
  readonly hanRole?: 'approach-west' | 'swing' | 'approach-east';
  /**
   * Arc-length distance of the swing pivot along the combined Han
   * profile (west approach length + half the swing span). The
   * approaches are asymmetric in OSM, so the pivot is NOT the
   * profile midpoint.
   */
  readonly hanPivotDistanceMeters?: number;
}

/**
 * Dragon Bridge published dimensions (fidelity v3, 2026-12-29;
 * verified research facts supplied by the project owner). These are
 * the REAL spec the stylised structure is proportioned to; the OSM
 * run length in the dataset is not exactly 666 m, so longitudinal
 * dimensions scale by runLength / totalLengthMeters and the result
 * stays a recognisable silhouette, not a surveyed model. Span order
 * is west (tail) to east (head): tail approach span, side span,
 * 200 m main span, side span, head span. The five spans sum to
 * 592.15 m; the remainder of the 666 m is approach roadway.
 */
export const DRAGON_BRIDGE_SPEC = {
  totalLengthMeters: 666,
  widthMeters: 37.5,
  lanes: 6,
  medianWidthMeters: 6,
  sidewalkWidthMeters: 2.5,
  spansMeters: [64.15, 128, 200, 128, 72],
  structureHeightMeters: 53,
  navigationClearanceMeters: 7,
  /** Deck height above river surface (owner 2026-12-30: cau cao lam;
   * 7 m is the minimum navigation clearance under the girder). */
  deckHeightAboveWaterMeters: 15,
  bodyLengthMeters: 568,
  bodyTubeCount: 5,
  bodyTubeDiameterMeters: 1.2,
  headLengthMeters: 18.24,
  headHeightAboveDeckMeters: 18,
  tailLengthMeters: 19.37,
  /** Eastern (taller, narrower) hump peak above deck, photo profile. */
  bodyPeakAboveDeckMeters: 32,
  /** Western (broader, lower) hump peak above deck, photo profile. */
  bodySecondHumpAboveDeckMeters: 29,
  /** Head crown above deck: disproportionately large, above both humps. */
  headCrownAboveDeckMeters: 34,
  /** Central arch-rib width across the median (~1/8 deck width;
   * widened 2026-12-30 so the body reads from spawn, not a ribbon). */
  bodyRibWidthMeters: 4.6,
  /** Vertical depth of the rib: mass comes from depth, not width. */
  bodyRibDepthMeters: 6.2,
} as const;

/**
 * Han River Bridge (Cầu Sông Hàn) published dimensions (rebuild
 * 2026-12-29; verified research facts supplied by the project
 * owner). A NARROW two-lane swing bridge — 12.9 m wide, not the
 * 14 m OSM estimate — linking Lê Duẩn (west) to Phạm Văn Đồng
 * (east): 11 fixed approach spans of 33 m prestressed concrete on
 * concrete piers plus a central 122.7 m swing span (two
 * cable-stayed half-spans, steel girder + tower, concrete deck)
 * rotating as ONE assembly (deck + A-pylon + stay cables) 90°
 * around a single circular central pier with a rim-bearing
 * turntable and circular control house. Pylon height, crown size,
 * cable count and pier diameters are photo-proportioned visual
 * estimates, named as such; length/width/span dimensions are the
 * published spec the model is built to. The OSM runs in the dataset
 * measure 153 + 123 + 219 = 495 m, so the swing assembly is built
 * at the exact 122.7 m spec centred on the OSM movable run and the
 * approaches keep their OSM centrelines.
 */
export const HAN_BRIDGE_SPEC = {
  totalLengthMeters: 487.7,
  widthMeters: 12.9,
  lanes: 2,
  approachSpanCount: 11,
  approachSpanMeters: 33,
  swingSpanMeters: 122.7,
  navigationClearanceMeters: 25,
  /** Cross-section: 2 x 3.5 m lanes + 2 x 2.7 m sidewalks + railings. */
  carriagewayWidthMeters: 7,
  sidewalkWidthMeters: 2.7,
  /** Authentic streamlined A-pylon apex above deck (photo-calibrated vs 122.7 m swing span). */
  pylonHeightAboveDeckMeters: 34,
  /** Sculpted lotus/flame crown above the apex. */
  crownHeightMeters: 5,
  /** Circular central pier radius (visual estimate). */
  centralPierRadiusMeters: 11,
  /** Stay-cable deck anchor distances from the pivot, per half-span. */
  stayAnchorDistancesMeters: [12, 20, 28, 36, 44, 52, 59],
} as const;

/** One stay cable: deck anchor + pylon anchor, pivot-centred metres. */
export interface HanStayCable {
  /** Signed distance along the deck from the pivot (+ east). */
  readonly deckAlongMeters: number;
  /** Lateral offset of the deck anchor (+ south edge). */
  readonly deckLateralMeters: number;
  /** Pylon anchor height above deck. */
  readonly pylonHeightMeters: number;
}

/**
 * Symmetric stay-cable fan: every anchor distance appears on both
 * half-spans and both deck edges with the same pylon height, the
 * outermost cable anchoring highest on the pylon (photo fan).
 */
export function hanStayCables(): HanStayCable[] {
  const edge = HAN_BRIDGE_SPEC.widthMeters / 2 - 0.55;
  const cables: HanStayCable[] = [];
  const minAnchorHeight = 11;
  const maxAnchorHeight = HAN_BRIDGE_SPEC.pylonHeightAboveDeckMeters - 2.5;
  for (const reach of HAN_BRIDGE_SPEC.stayAnchorDistancesMeters) {
    const height = minAnchorHeight + (reach / 59) * (maxAnchorHeight - minAnchorHeight);
    for (const dir of [1, -1] as const) {
      for (const side of [1, -1] as const) {
        cables.push({ deckAlongMeters: dir * reach, deckLateralMeters: side * edge, pylonHeightMeters: height });
      }
    }
  }
  return cables;
}

/**
 * Approach pier distances along one fixed approach run, on the
 * published 33 m span grid anchored at the swing-span end (the end
 * where the approach meets the rotating span), so no pier ever
 * stands under the swing span. `swingEnd` says which run end that
 * is. The bank-end span is whatever remains (OSM runs extend onto
 * the bank roads, so it is shorter than 33 m).
 */
export function hanApproachPierDistances(runLengthMeters: number, swingEnd: 'start' | 'end'): number[] {
  const distances: number[] = [];
  for (let d = HAN_BRIDGE_SPEC.approachSpanMeters; d < runLengthMeters - 12; d += HAN_BRIDGE_SPEC.approachSpanMeters) {
    distances.push(swingEnd === 'end' ? runLengthMeters - d : d);
  }
  return distances.sort((a, b) => a - b);
}

/** Cumulative span-support fractions of the spanned length (0..1). */
export function dragonSpanSupportFractions(): number[] {
  const total = DRAGON_BRIDGE_SPEC.spansMeters.reduce((sum, span) => sum + span, 0);
  const fractions = [0];
  let cumulative = 0;
  for (const span of DRAGON_BRIDGE_SPEC.spansMeters) {
    cumulative += span;
    fractions.push(cumulative / total);
  }
  return fractions;
}

/**
 * Dragon body centreline rise above deck at spanned-length fraction
 * t (0 = tail west, 1 = head east). Owner correction 2026-12-29:
 * the body undulates up and down like a sine wave with CLEAR
 * amplitude — peaks 25–32 m above deck, troughs 3–4 m above deck
 * where the rib nearly touches the median (yellow segments also
 * pass below the deck edge between piers at the troughs), four
 * visible rises/falls along the span, then the neck dip before the
 * huge head. Cosine interpolation between keys gives the smooth
 * sine-like curve.
 */
export const DRAGON_PROFILE_KEYS: readonly (readonly [number, number])[] = [
  [0, 3], // tail base, low in the median
  [0.07, 15], // first rise behind the tail fin cluster
  [0.15, 3.2], // trough: body dives to near the deck
  [0.29, 25], // second hump
  [0.42, 3.4], // trough
  [0.56, DRAGON_BRIDGE_SPEC.bodySecondHumpAboveDeckMeters], // third hump
  [0.68, 3.6], // trough
  [0.8, DRAGON_BRIDGE_SPEC.bodyPeakAboveDeckMeters], // eastern hump, tallest
  [0.9, 3], // neck dip: plunges to near the deck before the head
  [0.96, 9], // neck sweeping up into the head struts
  [1, 12], // neck base under the head
];

export function dragonBodyRiseAt(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  for (let i = 1; i < DRAGON_PROFILE_KEYS.length; i++) {
    const [t1, y1] = DRAGON_PROFILE_KEYS[i]!;
    if (clamped <= t1) {
      const [t0, y0] = DRAGON_PROFILE_KEYS[i - 1]!;
      const span = t1 - t0;
      const k = span === 0 ? 0 : (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, (clamped - t0) / span)))) / 2;
      return y0 + (y1 - y0) * k;
    }
  }
  return DRAGON_PROFILE_KEYS[DRAGON_PROFILE_KEYS.length - 1]![1];
}

/** Visual-estimate deck clearance above the highest terrain on the run. */
export function bridgeClearanceMeters(lengthMeters: number, layer: number): number {
  let clearance: number;
  if (lengthMeters >= 400) clearance = 12;
  else if (lengthMeters >= 150) clearance = 8;
  else if (lengthMeters >= 60) clearance = 6;
  else clearance = 4.5;
  // Stacked ramps (OSM layer >= 2) clear the road below them.
  return clearance + Math.max(0, layer - 1) * 5;
}

/** Deck fascia depth below the driving surface (visual estimate). */
export const DECK_SKIRT_METERS = 1.4;
/** Parapet height above the deck (visual estimate). */
export const PARAPET_HEIGHT_METERS = 0.9;
/** Target pier spacing along the deck (visual estimate). */
export const PIER_SPACING_METERS = 55;

export interface BridgeProfilePoint {
  readonly x: number;
  readonly z: number;
  /** Terrain elevation under this point (sampled, never invented). */
  readonly terrainY: number;
  /** Deck driving-surface elevation (visual-estimate profile). */
  readonly deckY: number;
  /** Arc length from the run start, metres. */
  readonly distance: number;
}

export interface BridgeProfile {
  readonly points: readonly BridgeProfilePoint[];
  readonly lengthMeters: number;
  readonly clearanceMeters: number;
  readonly maxDeckY: number;
}

function subdivide(points: readonly GisPoint[]): GisPoint[] {
  const out: GisPoint[] = [points[0]!];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(length / MAX_RIBBON_SEGMENT_METERS));
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  return out;
}

function smoothstep(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/**
 * Deck elevation profile for one bridge run, or null when any terrain
 * sample is missing (the bridge is skipped, never floated at an
 * invented height — same policy as road ribbons).
 */
export interface BridgeProfileOptions {
  /** Override the length-based clearance estimate, metres. */
  readonly clearanceMeters?: number;
  /**
   * Absolute deck target elevation (e.g. Dragon Bridge: water level
   * + 7 m navigation clearance). Ends still land on the terrain and
   * the deck never drops below the draped-road surface.
   */
  readonly targetDeckYMeters?: number;
  /**
   * Flat iconic deck (Dragon / Han River bridges): deck elevation is
   * a constant target with gentle approach ramps only, ignoring DEM
   * bumps under the span (owner report 2026-12-29: Han deck wavy).
   */
  readonly flatDeck?: boolean;
  /**
   * Deck elevation overrides at the run ends (Han Bridge approach
   * runs: the swing-span end must meet the rotating deck flush at
   * deck height, not ramp down to the water terrain sample).
   */
  readonly startDeckYMeters?: number;
  readonly endDeckYMeters?: number;
}

export function bridgeDeckProfile(
  road: GisRoad,
  layer: number,
  sampleElevation: ElevationSampler,
  options: BridgeProfileOptions = {}
): BridgeProfile | null {
  const points = subdivide(road.points);
  const terrain: number[] = [];
  const distances: number[] = [0];
  for (let i = 0; i < points.length; i++) {
    const elevation = sampleElevation(points[i]!.x, points[i]!.z);
    if (elevation === null) return null;
    terrain.push(elevation);
    if (i > 0) {
      distances.push(distances[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z));
    }
  }
  const length = distances[distances.length - 1]!;
  if (length === 0) return null;
  const clearance = options.clearanceMeters ?? bridgeClearanceMeters(length, layer);
  const targetY = options.targetDeckYMeters ?? Math.max(...terrain) + clearance;
  const rampMeters = options.flatDeck ? Math.min(length * 0.16, 110) : Math.min(length * 0.35, 180);
  const startY = options.startDeckYMeters ?? terrain[0]! + ROAD_LIFT_METERS;
  const endY = options.endDeckYMeters ?? terrain[terrain.length - 1]! + ROAD_LIFT_METERS;
  const profilePoints: BridgeProfilePoint[] = points.map((point, i) => {
    const d = distances[i]!;
    const rampIn = smoothstep(d / rampMeters);
    const rampOut = smoothstep((length - d) / rampMeters);
    const raised = Math.min(startY + (targetY - startY) * rampIn, endY + (targetY - endY) * rampOut, targetY);
    // Never below the draped-road surface: on a bank higher than the
    // target the deck simply follows the terrain like a normal road.
    // Flat iconic decks ignore mid-span terrain bumps entirely.
    const deckY = options.flatDeck ? raised : Math.max(terrain[i]! + ROAD_LIFT_METERS, raised);
    return { x: point.x, z: point.z, terrainY: terrain[i]!, deckY, distance: d };
  });
  return {
    points: profilePoints,
    lengthMeters: length,
    clearanceMeters: clearance,
    maxDeckY: Math.max(...profilePoints.map((p) => p.deckY)),
  };
}

/** Interpolate the profile at an arc-length distance. */
export function profileAt(profile: BridgeProfile, distance: number): BridgeProfilePoint {
  const points = profile.points;
  const d = Math.min(Math.max(distance, 0), profile.lengthMeters);
  let i = 1;
  while (i < points.length - 1 && points[i]!.distance < d) i++;
  const a = points[i - 1]!;
  const b = points[i]!;
  const span = b.distance - a.distance;
  const t = span === 0 ? 0 : (d - a.distance) / span;
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    terrainY: a.terrainY + (b.terrainY - a.terrainY) * t,
    deckY: a.deckY + (b.deckY - a.deckY) * t,
    distance: d,
  };
}

/** Walkable bridge deck surface for character grounding. */
export interface BridgeDeckSurface {
  readonly points: readonly BridgeProfilePoint[];
  readonly halfWidthMeters: number;
}

/**
 * Deck elevation at a world position, or null off-deck. Nearest
 * centreline segment within the deck half width (plus a small
 * median/sidewalk tolerance) wins; used so landmark teleports and
 * walking on a bridge stand ON the deck, never in the river below
 * (owner report 2026-12-29).
 */
export function bridgeDeckHeightAt(surfaces: readonly BridgeDeckSurface[], x: number, z: number): number | null {
  let best: number | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const surface of surfaces) {
    const limit = surface.halfWidthMeters + 3;
    const points = surface.points;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!;
      const b = points[i]!;
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const lengthSq = abx * abx + abz * abz;
      const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((x - a.x) * abx + (z - a.z) * abz) / lengthSq));
      const px = a.x + abx * t;
      const pz = a.z + abz * t;
      const distance = Math.hypot(x - px, z - pz);
      if (distance <= limit && distance < bestDistance) {
        bestDistance = distance;
        best = a.deckY + (b.deckY - a.deckY) * t;
      }
    }
  }
  return best;
}

/**
 * Snap a bridge-landmark viewpoint onto the nearest deck sidewalk:
 * landmark representative points can sit tens of metres off the
 * carriageway centreline (Han Bridge point is east of mid-span), so
 * a fixed offset from the point can land under the deck. Returns
 * null when no deck segment is within maxDistanceMeters.
 */
export function bridgeDeckSnap(
  surfaces: readonly BridgeDeckSurface[],
  x: number,
  z: number,
  maxDistanceMeters = 160
): { x: number; z: number; deckY: number } | null {
  let best: { x: number; z: number; deckY: number } | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const surface of surfaces) {
    const points = surface.points;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!;
      const b = points[i]!;
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const lengthSq = abx * abx + abz * abz;
      const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((x - a.x) * abx + (z - a.z) * abz) / lengthSq));
      const px = a.x + abx * t;
      const pz = a.z + abz * t;
      const centreDistance = Math.hypot(x - px, z - pz);
      if (centreDistance > maxDistanceMeters) continue;
      // South sidewalk: normal with positive z, inset from the edge.
      const length = Math.sqrt(lengthSq) || 1;
      let nx = -abz / length;
      let nz = abx / length;
      if (nz < 0) {
        nx = -nx;
        nz = -nz;
      }
      const offset = Math.max(0, surface.halfWidthMeters - 1.6);
      const snappedX = px + nx * offset;
      const snappedZ = pz + nz * offset;
      // Score by snapped-point distance: parallel carriageways
      // (Dragon Bridge) must not snap across the median gap.
      // Prefer a deck section standing clear of the terrain (over
      // water): approach sections can be buried in DSM bank terrain.
      const clearance = a.deckY + (b.deckY - a.deckY) * t - (a.terrainY + (b.terrainY - a.terrainY) * t);
      const distance = Math.hypot(x - snappedX, z - snappedZ) + (clearance < 8 ? 500 : 0);
      if (distance >= bestDistance) continue;
      bestDistance = distance;
      best = { x: snappedX, z: snappedZ, deckY: a.deckY + (b.deckY - a.deckY) * t };
    }
  }
  return best;
}

/** Unit direction (dx, dz) of the centreline at an arc-length distance. */
function directionAt(profile: BridgeProfile, distance: number): { dx: number; dz: number } {
  const a = profileAt(profile, Math.max(0, distance - 5));
  const b = profileAt(profile, Math.min(profile.lengthMeters, distance + 5));
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  if (length === 0) return { dx: 1, dz: 0 };
  return { dx: (b.x - a.x) / length, dz: (b.z - a.z) / length };
}

type Rgb = readonly [number, number, number];

const DECK_COLOR: Rgb = [0.25, 0.28, 0.34];
const CONCRETE_COLOR: Rgb = [0.62, 0.65, 0.69];
const PARAPET_COLOR: Rgb = [0.76, 0.79, 0.83];
const PIER_COLOR: Rgb = [0.5, 0.52, 0.55];
const STEEL_COLOR: Rgb = [0.72, 0.75, 0.78];
/** Dragon Bridge photo colours (visual estimates): matte mustard-gold. */
const DRAGON_GOLD: Rgb = [0.8, 0.56, 0.13];
const DRAGON_GOLD_DARK: Rgb = [0.66, 0.42, 0.09];
const DRAGON_GOLD_LIGHT: Rgb = [0.88, 0.64, 0.2];
const DRAGON_MANE: Rgb = [0.76, 0.4, 0.1];
const DRAGON_DECK: Rgb = [0.16, 0.17, 0.19]; // dark asphalt
const DRAGON_FASCIA: Rgb = [0.32, 0.34, 0.37]; // deep grey deck fascia
const DRAGON_RAILING_GREEN: Rgb = [0.05, 0.16, 0.12]; // dark green/black railing
const BRICK_WALKWAY: Rgb = [0.76, 0.44, 0.36]; // salmon-pink/red tiles
const MEDIAN_GREY: Rgb = [0.4, 0.42, 0.45]; // grey concrete median, never a walkable plank
const MEDIAN_KERB: Rgb = [0.62, 0.64, 0.66];
const KERB_PALE: Rgb = [0.82, 0.8, 0.74];
const LAMP_POLE: Rgb = [0.72, 0.74, 0.76];
const MARKING_WHITE: Rgb = [0.92, 0.93, 0.94];
const TEETH_WHITE: Rgb = [0.96, 0.95, 0.9];
const MOUTH_RED: Rgb = [0.55, 0.12, 0.1];
const EYE_DARK: Rgb = [0.08, 0.08, 0.1];
/** Han River Bridge photo colours (architectural steel-blue pylon + crimson cables). */
const HAN_BLUE: Rgb = [0.1, 0.36, 0.76];
const HAN_BLUE_DARK: Rgb = [0.08, 0.26, 0.58];
const HAN_RED_CABLE: Rgb = [0.78, 0.16, 0.18];
const HAN_DECK: Rgb = [0.3, 0.32, 0.35]; // grey asphalt carriageway
const HAN_SIDEWALK: Rgb = [0.74, 0.72, 0.68]; // pale concrete sidewalks
const HAN_RAILING_WHITE: Rgb = [0.92, 0.93, 0.94];
const HAN_GIRDER: Rgb = [0.42, 0.5, 0.6]; // blue-grey steel girder fascia
const HAN_PIER_WHITE: Rgb = [0.8, 0.81, 0.8]; // white concrete approach piers
const FLAG_RED: Rgb = [0.78, 0.1, 0.1];
const FLAG_YELLOW: Rgb = [0.95, 0.78, 0.1];

class GeometryBuilder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: Rgb): void {
    // Two triangles a-b-c, a-c-d with a flat normal.
    const ab = new THREE.Vector3().subVectors(b, a);
    const ac = new THREE.Vector3().subVectors(c, a);
    const normal = new THREE.Vector3().crossVectors(ab, ac);
    if (normal.lengthSq() === 0) return;
    normal.normalize();
    for (const vertex of [a, b, c, a, c, d]) {
      this.positions.push(vertex.x, vertex.y, vertex.z);
      this.normals.push(normal.x, normal.y, normal.z);
      this.colors.push(color[0], color[1], color[2]);
    }
  }

  /** Horizontal quad with guaranteed up-facing normal (deck surfaces). */
  flatQuad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: Rgb): void {
    const ab = new THREE.Vector3().subVectors(b, a);
    const ac = new THREE.Vector3().subVectors(c, a);
    const normalY = ab.z * ac.x - ab.x * ac.z;
    if (normalY < 0) this.quad(a, d, c, b, color);
    else this.quad(a, b, c, d, color);
  }

  /** Axis-aligned-in-plan box: centre, plan direction, sizes, y range. */
  box(
    cx: number,
    cz: number,
    dx: number,
    dz: number,
    alongMeters: number,
    acrossMeters: number,
    yBottom: number,
    yTop: number,
    color: Rgb
  ): void {
    const nx = -dz;
    const nz = dx;
    const corner = (along: number, across: number, y: number) =>
      new THREE.Vector3(cx + dx * along + nx * across, y, cz + dz * along + nz * across);
    const ha = alongMeters / 2;
    const hc = acrossMeters / 2;
    const b0 = corner(-ha, -hc, yBottom);
    const b1 = corner(ha, -hc, yBottom);
    const b2 = corner(ha, hc, yBottom);
    const b3 = corner(-ha, hc, yBottom);
    const t0 = corner(-ha, -hc, yTop);
    const t1 = corner(ha, -hc, yTop);
    const t2 = corner(ha, hc, yTop);
    const t3 = corner(-ha, hc, yTop);
    this.quad(b0, b1, t1, t0, color);
    this.quad(b1, b2, t2, t1, color);
    this.quad(b2, b3, t3, t2, color);
    this.quad(b3, b0, t0, t3, color);
    this.quad(t0, t1, t2, t3, color);
  }

  /** Square-section beam between two 3D points (cables, arch segments). */
  beam(from: THREE.Vector3, to: THREE.Vector3, thickness: number, color: Rgb): void {
    const axis = new THREE.Vector3().subVectors(to, from);
    const length = axis.length();
    if (length === 0) return;
    axis.normalize();
    const helper = Math.abs(axis.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3()
      .crossVectors(axis, helper)
      .normalize()
      .multiplyScalar(thickness / 2);
    const up = new THREE.Vector3()
      .crossVectors(side, axis)
      .normalize()
      .multiplyScalar(thickness / 2);
    const corner = (base: THREE.Vector3, s: number, u: number) =>
      new THREE.Vector3().copy(base).addScaledVector(side, s).addScaledVector(up, u);
    const a0 = corner(from, -1, -1);
    const a1 = corner(from, 1, -1);
    const a2 = corner(from, 1, 1);
    const a3 = corner(from, -1, 1);
    const b0 = corner(to, -1, -1);
    const b1 = corner(to, 1, -1);
    const b2 = corner(to, 1, 1);
    const b3 = corner(to, -1, 1);
    this.quad(a0, a1, b1, b0, color);
    this.quad(a1, a2, b2, b1, color);
    this.quad(a2, a3, b3, b2, color);
    this.quad(a3, a0, b0, b3, color);
  }

  /**
   * Rectangular rib segment between two centreline points: `width`
   * across (lateral), `depth` in the vertical plane of travel. The
   * Dragon Bridge body is a thin deep arch-rib, not a round tube.
   */
  ribSegment(from: THREE.Vector3, to: THREE.Vector3, width: number, depth: number, color: Rgb): void {
    const axis = new THREE.Vector3().subVectors(to, from);
    if (axis.length() === 0) return;
    axis.normalize();
    const helper = Math.abs(axis.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3()
      .crossVectors(axis, helper)
      .normalize()
      .multiplyScalar(width / 2);
    const up = new THREE.Vector3()
      .crossVectors(side, axis)
      .normalize()
      .multiplyScalar(depth / 2);
    const corner = (base: THREE.Vector3, s: number, u: number) =>
      new THREE.Vector3().copy(base).addScaledVector(side, s).addScaledVector(up, u);
    const a0 = corner(from, -1, -1);
    const a1 = corner(from, 1, -1);
    const a2 = corner(from, 1, 1);
    const a3 = corner(from, -1, 1);
    const b0 = corner(to, -1, -1);
    const b1 = corner(to, 1, -1);
    const b2 = corner(to, 1, 1);
    const b3 = corner(to, -1, 1);
    this.quad(a0, a1, b1, b0, color);
    this.quad(a1, a2, b2, b1, color);
    this.quad(a2, a3, b3, b2, color);
    this.quad(a3, a0, b0, b3, color);
  }

  /** Tapered box (pier shafts): wider at the base than at the top. */
  taperedBox(
    cx: number,
    cz: number,
    dx: number,
    dz: number,
    alongBottom: number,
    acrossBottom: number,
    alongTop: number,
    acrossTop: number,
    yBottom: number,
    yTop: number,
    color: Rgb
  ): void {
    const nx = -dz;
    const nz = dx;
    const corner = (along: number, across: number, y: number) =>
      new THREE.Vector3(cx + dx * along + nx * across, y, cz + dz * along + nz * across);
    const b0 = corner(-alongBottom / 2, -acrossBottom / 2, yBottom);
    const b1 = corner(alongBottom / 2, -acrossBottom / 2, yBottom);
    const b2 = corner(alongBottom / 2, acrossBottom / 2, yBottom);
    const b3 = corner(-alongBottom / 2, acrossBottom / 2, yBottom);
    const t0 = corner(-alongTop / 2, -acrossTop / 2, yTop);
    const t1 = corner(alongTop / 2, -acrossTop / 2, yTop);
    const t2 = corner(alongTop / 2, acrossTop / 2, yTop);
    const t3 = corner(-alongTop / 2, acrossTop / 2, yTop);
    this.quad(b0, b1, t1, t0, color);
    this.quad(b1, b2, t2, t1, color);
    this.quad(b2, b3, t3, t2, color);
    this.quad(b3, b0, t0, t3, color);
    this.quad(t0, t1, t2, t3, color);
  }

  /** Vertical cylinder (circular piers), flat-shaded segments. */
  cylinder(cx: number, cz: number, radius: number, yBottom: number, yTop: number, color: Rgb, segments = 20): void {
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const p = (angle: number, y: number) =>
        new THREE.Vector3(cx + Math.cos(angle) * radius, y, cz + Math.sin(angle) * radius);
      this.quad(p(a0, yBottom), p(a1, yBottom), p(a1, yTop), p(a0, yTop), color);
      const centre = new THREE.Vector3(cx, yTop, cz);
      this.quad(centre, p(a1, yTop), p(a0, yTop), p(a0, yTop), color);
    }
  }

  /** Pyramid / fin: rectangular base in plan, apex offset along direction. */
  pyramid(
    cx: number,
    cz: number,
    dx: number,
    dz: number,
    alongMeters: number,
    acrossMeters: number,
    yBase: number,
    apexAlong: number,
    yApex: number,
    color: Rgb
  ): void {
    const nx = -dz;
    const nz = dx;
    const corner = (along: number, across: number, y: number) =>
      new THREE.Vector3(cx + dx * along + nx * across, y, cz + dz * along + nz * across);
    const ha = alongMeters / 2;
    const hc = acrossMeters / 2;
    const b0 = corner(-ha, -hc, yBase);
    const b1 = corner(ha, -hc, yBase);
    const b2 = corner(ha, hc, yBase);
    const b3 = corner(-ha, hc, yBase);
    const apex = corner(apexAlong, 0, yApex);
    this.quad(b0, b1, apex, apex, color);
    this.quad(b1, b2, apex, apex, color);
    this.quad(b2, b3, apex, apex, color);
    this.quad(b3, b0, apex, apex, color);
  }

  build(): THREE.BufferGeometry | null {
    if (this.positions.length === 0) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    const uv = new Float32Array((this.positions.length / 3) * 2);
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geometry;
  }
}

/**
 * Deck slab for one bridge run: driving surface, side fascia skirts
 * and parapet rails on both edges, all vertex-coloured.
 */
export function buildBridgeDeckGeometry(
  road: GisRoad,
  profile: BridgeProfile,
  style: BridgeStyleOptions = {}
): THREE.BufferGeometry | null {
  // Han swing run: no static deck — the rotating assembly is the deck.
  if (style.variant === 'han' && style.hanRole === 'swing') return null;
  const builder = new GeometryBuilder();
  const variant = style.variant ?? 'generic';
  // Han Bridge deck is built at the published 12.9 m width, narrower
  // than the 14 m OSM width estimate (owner-verified spec).
  const half = variant === 'han' ? HAN_BRIDGE_SPEC.widthMeters / 2 : road.widthMeters / 2;
  const parapetInset = 0.35;
  const deckColors: Record<BridgeStyleVariant, Rgb> = { dragon: DRAGON_DECK, han: HAN_DECK, generic: DECK_COLOR };
  const parapetColors: Record<BridgeStyleVariant, Rgb> = {
    dragon: DRAGON_RAILING_GREEN,
    han: HAN_RAILING_WHITE,
    generic: PARAPET_COLOR,
  };
  const deckColor = deckColors[variant];
  const parapetColor = parapetColors[variant];
  const fasciaColors: Record<BridgeStyleVariant, Rgb> = {
    dragon: DRAGON_FASCIA,
    han: HAN_GIRDER,
    generic: CONCRETE_COLOR,
  };
  const fasciaColor = fasciaColors[variant];
  const points = profile.points;
  const edge = (index: number, side: 1 | -1, inset: number, yOffset: number): THREE.Vector3 => {
    const point = points[index]!;
    const prev = points[Math.max(0, index - 1)]!;
    const next = points[Math.min(points.length - 1, index + 1)]!;
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const length = Math.hypot(dx, dz) || 1;
    const nx = (-dz / length) * side;
    const nz = (dx / length) * side;
    const offset = half - inset;
    return new THREE.Vector3(point.x + nx * offset, point.deckY + yOffset, point.z + nz * offset);
  };
  for (let i = 1; i < points.length; i++) {
    const a = i - 1;
    const b = i;
    // Driving surface.
    builder.flatQuad(edge(a, 1, 0, 0), edge(a, -1, 0, 0), edge(b, -1, 0, 0), edge(b, 1, 0, 0), deckColor);
    if (variant === 'han') {
      // Spec cross-section: 7 m two-lane carriageway, 2.7 m pale
      // sidewalks, dashed centre line, solid edge lines (photos).
      const sidewalk = HAN_BRIDGE_SPEC.sidewalkWidthMeters;
      for (const side of [1, -1] as const) {
        builder.flatQuad(
          edge(a, side, 0.25, 0.03),
          edge(a, side, 0.25 + sidewalk, 0.03),
          edge(b, side, 0.25 + sidewalk, 0.03),
          edge(b, side, 0.25, 0.03),
          HAN_SIDEWALK
        );
        builder.flatQuad(
          edge(a, side, 0.25 + sidewalk + 0.08, 0.035),
          edge(a, side, 0.25 + sidewalk + 0.26, 0.035),
          edge(b, side, 0.25 + sidewalk + 0.26, 0.035),
          edge(b, side, 0.25 + sidewalk + 0.08, 0.035),
          MARKING_WHITE
        );
      }
      if (points[a]!.distance % 12 < 6) {
        builder.flatQuad(
          edge(a, 1, half - 0.09, 0.035),
          edge(a, 1, half + 0.09, 0.035),
          edge(b, 1, half + 0.09, 0.035),
          edge(b, 1, half - 0.09, 0.035),
          MARKING_WHITE
        );
      }
    }
    if (variant === 'dragon') {
      // Spec cross-section per carriageway run (two runs = 6 lanes):
      // 2.5 m red-brick sidewalk ONLY at the outer edge inside the
      // green railing, then three lanes. The median side is a grey
      // concrete shoulder — painting brick on both sides made a pink
      // walkable plank beside the dragon (owner QA 2026-12-30). The
      // median side is the side the structure offset points to
      // (lateralOffsetMeters sign; the two carriageways run opposite
      // directions, so this is the median side on both). With no
      // offset (standalone deck) both edges keep the sidewalk.
      const sidewalk = DRAGON_BRIDGE_SPEC.sidewalkWidthMeters;
      const medianSide = Math.sign(style.lateralOffsetMeters ?? 0);
      for (const side of [1, -1] as const) {
        builder.flatQuad(
          edge(a, side, 0.3, 0.03),
          edge(a, side, 0.3 + sidewalk, 0.03),
          edge(b, side, 0.3 + sidewalk, 0.03),
          edge(b, side, 0.3, 0.03),
          medianSide !== 0 && side === medianSide ? MEDIAN_GREY : BRICK_WALKWAY
        );
      }
      // Lane dividers: carriageway between the two sidewalks split
      // into three lanes (this run's half of the 6-lane spec).
      const carriagewayHalf = Math.max(1, half - 0.3 - sidewalk);
      const dashPhase = points[a]!.distance % 12;
      for (const fraction of [-1 / 3, 1 / 3]) {
        if (dashPhase >= 6) continue;
        const lateral = fraction * carriagewayHalf;
        const inset = half - lateral;
        builder.flatQuad(
          edge(a, 1, inset - 0.09, 0.035),
          edge(a, 1, inset + 0.09, 0.035),
          edge(b, 1, inset + 0.09, 0.035),
          edge(b, 1, inset - 0.09, 0.035),
          MARKING_WHITE
        );
      }
      for (const side of [1, -1] as const) {
        builder.flatQuad(
          edge(a, side, 0.3 + sidewalk + 0.1, 0.035),
          edge(a, side, 0.3 + sidewalk + 0.28, 0.035),
          edge(b, side, 0.3 + sidewalk + 0.28, 0.035),
          edge(b, side, 0.3 + sidewalk + 0.1, 0.035),
          MARKING_WHITE
        );
      }
    }
    for (const side of [1, -1] as const) {
      // Fascia skirt below the deck edge (deep grey on Dragon Bridge,
      // blue-grey steel girder on Han Bridge).
      builder.quad(
        edge(a, side, 0, -DECK_SKIRT_METERS),
        edge(b, side, 0, -DECK_SKIRT_METERS),
        edge(b, side, 0, 0),
        edge(a, side, 0, 0),
        fasciaColor
      );
      if (variant === 'dragon' || variant === 'han') {
        // Photo railing: low concrete parapet + pale kerb, top rail
        // (dark green Dragon / white Han) on dense vertical balusters.
        builder.quad(
          edge(a, side, 0, 0),
          edge(b, side, 0, 0),
          edge(b, side, 0, 0.32),
          edge(a, side, 0, 0.32),
          KERB_PALE
        );
        builder.quad(
          edge(a, side, 0.05, 1.08),
          edge(b, side, 0.05, 1.08),
          edge(b, side, 0.05, 1.24),
          edge(a, side, 0.05, 1.24),
          parapetColor
        );
        for (const frac of [0.25, 0.75]) {
          const p0 = edge(a, side, 0.05, 0.32);
          const p1 = edge(b, side, 0.05, 0.32);
          const base = p0.lerp(p1, frac);
          const top = base.clone();
          top.y += 0.76;
          builder.beam(base, top, 0.09, parapetColor);
        }
        continue;
      }
      // Parapet: outer face, top, inner face.
      builder.quad(
        edge(a, side, 0, 0),
        edge(b, side, 0, 0),
        edge(b, side, 0, PARAPET_HEIGHT_METERS),
        edge(a, side, 0, PARAPET_HEIGHT_METERS),
        parapetColor
      );
      builder.quad(
        edge(a, side, 0, PARAPET_HEIGHT_METERS),
        edge(b, side, 0, PARAPET_HEIGHT_METERS),
        edge(b, side, parapetInset, PARAPET_HEIGHT_METERS),
        edge(a, side, parapetInset, PARAPET_HEIGHT_METERS),
        parapetColor
      );
      builder.quad(
        edge(b, side, parapetInset, 0),
        edge(a, side, parapetInset, 0),
        edge(a, side, parapetInset, PARAPET_HEIGHT_METERS),
        edge(b, side, parapetInset, PARAPET_HEIGHT_METERS),
        parapetColor
      );
    }
  }
  return builder.build();
}

/**
 * Piers under one bridge run: a column plus crossbeam wherever the
 * deck stands clear of the terrain. Returns the geometry and count.
 */
export function buildBridgePiers(
  road: GisRoad,
  profile: BridgeProfile,
  style: BridgeStyleOptions = {}
): { geometry: THREE.BufferGeometry | null; piers: number } {
  const builder = new GeometryBuilder();
  let piers = 0;
  // Han swing run: the only support is the circular central pier
  // (built with the static structure); nothing stands under the
  // rotating span or it could not swing.
  if (style.variant === 'han' && style.hanRole === 'swing') return { geometry: null, piers: 0 };
  // Modest tapered concrete piers (photo proportions): the previous
  // wide white blocks read as giant slabs in the river. Iconic river
  // bridges get slimmer shafts and wider spacing than generic runs.
  const spacing = style.variant === 'dragon' ? 72 : PIER_SPACING_METERS;
  const acrossTop = Math.min(road.widthMeters * 0.34, 4.6);
  // Dragon Bridge piers stand ONLY at the published span supports
  // (64.15 / 128 / 200 / 128 / 72 m), mapped onto the OSM run length;
  // Han Bridge approach piers sit on the published 33 m span grid
  // anchored at the swing-span end; other bridges keep the regular
  // visual-estimate spacing.
  let pierDistances: number[];
  if (style.variant === 'dragon') {
    pierDistances = dragonSpanSupportFractions()
      .slice(1, -1)
      .map((fraction) => fraction * profile.lengthMeters);
  } else if (style.variant === 'han') {
    pierDistances = hanApproachPierDistances(profile.lengthMeters, style.hanRole === 'approach-east' ? 'start' : 'end');
  } else {
    pierDistances = Array.from(
      { length: Math.max(0, Math.floor((profile.lengthMeters - 30 - spacing / 2) / spacing) + 1) },
      (_, index) => spacing / 2 + index * spacing
    ).filter((d) => d < profile.lengthMeters - 30);
  }
  for (const d of pierDistances) {
    const point = profileAt(profile, d);
    // Dragon span-support piers stand even where the approach deck
    // is still ramping up from the bank.
    const minClearance = style.variant === 'dragon' ? 0.8 : 3.5;
    if (point.deckY - DECK_SKIRT_METERS - point.terrainY < minClearance) continue;
    const { dx, dz } = directionAt(profile, d);
    if (style.variant === 'dragon') {
      // Massive light-grey pier elongated across the deck, tapered
      // with rounded-nose ends (photo), under the profile low points.
      const across = Math.min(road.widthMeters * 0.92, 16);
      builder.taperedBox(
        point.x,
        point.z,
        dx,
        dz,
        5.2,
        across,
        3.4,
        across * 0.86,
        point.terrainY - 2.5,
        point.deckY - DECK_SKIRT_METERS - 0.8,
        [0.68, 0.7, 0.72]
      );
      for (const end of [1, -1] as const) {
        builder.cylinder(
          point.x - dz * end * (across / 2 - 0.4),
          point.z + dx * end * (across / 2 - 0.4),
          2.2,
          point.terrainY - 2.5,
          point.deckY - DECK_SKIRT_METERS - 0.8,
          [0.68, 0.7, 0.72],
          12
        );
      }
    } else if (style.variant === 'han') {
      // Thick white concrete approach pier (photos): twin-shaft look
      // via a wide tapered wall pier under the narrow deck.
      builder.taperedBox(
        point.x,
        point.z,
        dx,
        dz,
        4.6,
        9.6,
        3.2,
        8.2,
        point.terrainY - 2.5,
        point.deckY - DECK_SKIRT_METERS - 0.8,
        HAN_PIER_WHITE
      );
    } else {
      builder.taperedBox(
        point.x,
        point.z,
        dx,
        dz,
        3.4,
        acrossTop + 1.6,
        2.0,
        acrossTop,
        point.terrainY - 2.5,
        point.deckY - DECK_SKIRT_METERS - 0.8,
        PIER_COLOR
      );
    }
    builder.box(
      point.x,
      point.z,
      dx,
      dz,
      2.6,
      style.variant === 'han' ? HAN_BRIDGE_SPEC.widthMeters * 0.82 : Math.min(road.widthMeters * 0.7, 9),
      point.deckY - DECK_SKIRT_METERS - 0.8,
      point.deckY - DECK_SKIRT_METERS,
      style.variant === 'han' ? HAN_PIER_WHITE : CONCRETE_COLOR
    );
    piers++;
  }
  return { geometry: builder.build(), piers };
}

function deckEdgePoint(profile: BridgeProfile, distance: number, sideOffset: number, yOffset: number): THREE.Vector3 {
  const point = profileAt(profile, distance);
  const { dx, dz } = directionAt(profile, distance);
  return new THREE.Vector3(point.x - dz * sideOffset, point.deckY + yOffset, point.z + dx * sideOffset);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Dragon Bridge body to published spec (fidelity v3, 2026-12-29):
 * the Ly-dragon body is FIVE steel tubes of 1.2 m diameter bundled
 * in the 6 m central median, undulating with dips at the span
 * supports (64.15 / 128 / 200 / 128 / 72 m) and a 38 m peak above
 * deck over the main span (53 m structure, ~7 m navigation
 * clearance). Head at the east (sea) end scaled to the published
 * 18.24 m length / ~18 m above deck, open mouth, mane, whiskers,
 * horns; tail at the west end ~19.37 m. Longitudinal dimensions
 * scale by OSM run length / 666 m. Silhouette-first: tube bundle,
 * fins and head are primitives, not a sculpted model.
 */
function buildDragonStructure(
  builder: GeometryBuilder,
  road: GisRoad,
  inputProfile: BridgeProfile,
  inputLateralOffset: number
): void {
  // Head east / tail west regardless of OSM way direction: a
  // westbound-digitised run would otherwise put the head at the
  // Bach Dang (west) foot. Reversing the profile flips the lateral
  // normal, so the offset sign flips with it to stay on the median.
  const first = inputProfile.points[0]!;
  const last = inputProfile.points[inputProfile.points.length - 1]!;
  const reversed = first.x > last.x;
  const profile: BridgeProfile = reversed
    ? {
        ...inputProfile,
        points: [...inputProfile.points]
          .reverse()
          .map((point) => ({ ...point, distance: inputProfile.lengthMeters - point.distance })),
      }
    : inputProfile;
  const lateralOffset = reversed ? -inputLateralOffset : inputLateralOffset;
  const length = profile.lengthMeters;
  const half = road.widthMeters / 2;
  const scale = length / DRAGON_BRIDGE_SPEC.totalLengthMeters;
  // Body occupies the spanned length (592.15 / 666 of the total),
  // centred on the run; approaches stay clear at both ends.
  const spannedFraction =
    DRAGON_BRIDGE_SPEC.spansMeters.reduce((sum, span) => sum + span, 0) / DRAGON_BRIDGE_SPEC.totalLengthMeters;
  const spanStart = (length * (1 - spannedFraction)) / 2;
  const spanEnd = spanStart + length * spannedFraction;
  const archPoint = (t: number, lateral: number, yOffset: number): THREE.Vector3 => {
    const d = spanStart + (spanEnd - spanStart) * t;
    return deckEdgePoint(profile, d, lateralOffset + lateral, dragonBodyRiseAt(t) + yOffset);
  };
  // 6 m central median the body sits on (spec width): raised grey
  // concrete with pale kerb faces and yellow edge lines where it
  // meets the carriageways — reads as a non-walkable median, not a
  // pink plank (owner QA 2026-12-30).
  const medianHalf = DRAGON_BRIDGE_SPEC.medianWidthMeters / 2;
  for (let i = 1; i < profile.points.length; i++) {
    const a = profile.points[i - 1]!.distance;
    const b = profile.points[i]!.distance;
    builder.flatQuad(
      deckEdgePoint(profile, a, lateralOffset - medianHalf, 0.16),
      deckEdgePoint(profile, a, lateralOffset + medianHalf, 0.16),
      deckEdgePoint(profile, b, lateralOffset + medianHalf, 0.16),
      deckEdgePoint(profile, b, lateralOffset - medianHalf, 0.16),
      MEDIAN_GREY
    );
    for (const side of [1, -1] as const) {
      builder.quad(
        deckEdgePoint(profile, a, lateralOffset + side * medianHalf, 0),
        deckEdgePoint(profile, b, lateralOffset + side * medianHalf, 0),
        deckEdgePoint(profile, b, lateralOffset + side * medianHalf, 0.16),
        deckEdgePoint(profile, a, lateralOffset + side * medianHalf, 0.16),
        MEDIAN_KERB
      );
      builder.flatQuad(
        deckEdgePoint(profile, a, lateralOffset + side * (medianHalf - 0.35), 0.17),
        deckEdgePoint(profile, a, lateralOffset + side * medianHalf, 0.17),
        deckEdgePoint(profile, b, lateralOffset + side * medianHalf, 0.17),
        deckEdgePoint(profile, b, lateralOffset + side * (medianHalf - 0.35), 0.17),
        MEDIAN_KERB
      );
    }
    for (const side of [1, -1] as const) {
      builder.flatQuad(
        deckEdgePoint(profile, a, lateralOffset + side * (medianHalf + 0.12), 0.04),
        deckEdgePoint(profile, a, lateralOffset + side * (medianHalf + 0.3), 0.04),
        deckEdgePoint(profile, b, lateralOffset + side * (medianHalf + 0.3), 0.04),
        deckEdgePoint(profile, b, lateralOffset + side * (medianHalf + 0.12), 0.04),
        [0.95, 0.75, 0.2]
      );
    }
  }
  // Real Da Nang Dragon Bridge 5-pipe steel arch bundle (5 parallel
  // 1.2 m diameter steel tubes arranged in an arched pentagon cross-section)
  // with transverse structural diaphragm collars + vertical stay hangers
  // anchoring the undulating arch down to both median deck edges.
  const ribWidth = DRAGON_BRIDGE_SPEC.bodyRibWidthMeters;
  const ribDepth = DRAGON_BRIDGE_SPEC.bodyRibDepthMeters;
  const pipeDiameter = DRAGON_BRIDGE_SPEC.bodyTubeDiameterMeters;
  // 5-tube cross-section offsets (lateral m, vertical m) inside the 4.6 x 6.2 m envelope.
  const pipeOffsets: readonly (readonly [number, number, Rgb])[] = [
    [0, 2.25, DRAGON_GOLD_LIGHT], // crown spine tube
    [-1.45, 0.65, DRAGON_GOLD], // north upper tube
    [1.45, 0.65, DRAGON_GOLD], // south upper tube
    [-1.15, -1.65, DRAGON_GOLD_DARK], // north lower belly tube
    [1.15, -1.65, DRAGON_GOLD_DARK], // south lower belly tube
  ];
  const segments = 96;
  const prevPipes: (THREE.Vector3 | null)[] = pipeOffsets.map(() => null);
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const d = spanStart + (spanEnd - spanStart) * t;
    const spine = archPoint(t, 0, 0);
    // Taper cross-section gently near tail & neck so the dragon silhouette flows naturally.
    let taper = 1;
    if (t < 0.08) taper = 0.62 + (t / 0.08) * 0.38;
    else if (t > 0.92) taper = 0.72 + ((1 - t) / 0.08) * 0.28;

    for (let p = 0; p < pipeOffsets.length; p++) {
      const [latOff, yOff, pipeColor] = pipeOffsets[p]!;
      const pt = archPoint(t, latOff * taper, yOff * taper);
      const prev = prevPipes[p];
      if (prev !== null) {
        builder.beam(prev, pt, pipeDiameter * taper, pipeColor);
      }
      prevPipes[p] = pt;
    }

    // Transverse steel diaphragm rings tying the 5 pipes into one cohesive truss.
    if (i > 0 && i < segments && i % 3 === 0) {
      const ringPts = pipeOffsets.map(([latOff, yOff]) => archPoint(t, latOff * taper, yOff * taper));
      for (let p = 0; p < ringPts.length; p++) {
        const a = ringPts[p]!;
        const b = ringPts[(p + 1) % ringPts.length]!;
        builder.beam(a, b, 0.55 * taper, DRAGON_GOLD_DARK);
      }
      // Internal cross-brace linking crown tube to lower tubes
      builder.beam(ringPts[0]!, ringPts[3]!, 0.42 * taper, DRAGON_GOLD_DARK);
      builder.beam(ringPts[0]!, ringPts[4]!, 0.42 * taper, DRAGON_GOLD_DARK);
    }

    // Refined dorsal flame crest along the crown spine tube (sleek raked silhouette).
    if (i > 2 && i < segments - 2 && i % 4 === 0) {
      const { dx, dz } = directionAt(profile, d);
      const endBoost = t > 0.88 || t < 0.08 ? 0.9 : 0;
      const crestH = 1.45 + endBoost * 0.8;
      builder.pyramid(
        spine.x,
        spine.z,
        dx,
        dz,
        3.1,
        0.55,
        spine.y + 2.4 * taper,
        -2.2,
        spine.y + 2.4 * taper + crestH,
        DRAGON_MANE
      );
    }

    // Real bridge structural stay hangers (cáp treo đỡ dầm) connecting the
    // lower arch tubes down to both median deck edges across elevated spans.
    const rise = dragonBodyRiseAt(t);
    if (i > 2 && i < segments - 2 && i % 3 === 0) {
      if (rise >= 7.5) {
        for (const side of [-1, 1] as const) {
          const archAnchor = archPoint(t, side * 1.15 * taper, -1.65 * taper);
          const deckAnchor = deckEdgePoint(profile, d, lateralOffset + side * (medianHalf - 0.65), 0.16);
          builder.beam(archAnchor, deckAnchor, 0.2, STEEL_COLOR);
        }
      } else if (i % 6 === 0) {
        // Short steel pier struts where the undulating arch dips to the median
        builder.beam(spine, deckEdgePoint(profile, d, lateralOffset, 0), 1.35, DRAGON_GOLD_DARK);
      }
    }
  }
  // Tall slender pale-grey lamp poles, curved arms over the
  // carriageways, evenly spaced on both outer edges.
  for (let d = 40; d < length - 30; d += 52) {
    for (const lateral of [lateralOffset - half - 5.2, lateralOffset + half + 5.2]) {
      const base = deckEdgePoint(profile, d, lateral, 0);
      const top = base.clone();
      top.y += 10.5;
      builder.beam(base, top, 0.3, LAMP_POLE);
      const inward = lateral < lateralOffset ? 1 : -1;
      const midArm = deckEdgePoint(profile, d, lateral + inward * 1.6, 11.1);
      const armEnd = deckEdgePoint(profile, d, lateral + inward * 3.6, 11.3);
      builder.beam(top, midArm, 0.22, LAMP_POLE);
      builder.beam(midArm, armEnd, 0.2, LAMP_POLE);
      const { dx, dz } = directionAt(profile, d);
      builder.box(armEnd.x, armEnd.z, dx, dz, 2.2, 0.5, armEnd.y - 0.22, armEnd.y + 0.22, DRAGON_GOLD_LIGHT);
    }
  }
  // ---- Head at the east end: disproportionately large, elongated
  // horizontal Ly-dragon head pointing east, slightly down-tilted,
  // overhanging on twin inclined neck struts (V/A in side view,
  // open space between) standing on a concrete plinth. Crown
  // ~34 m above deck, above both humps; narrower than long.
  const headLength = DRAGON_BRIDGE_SPEC.headLengthMeters * scale;
  const headDistance = Math.min(length - headLength * 0.2, spanEnd + headLength * 0.75);
  const headBase = profileAt(profile, headDistance);
  const headDir = directionAt(profile, headDistance);
  const headCentre = deckEdgePoint(profile, headDistance, lateralOffset, 0);
  const deckY = headBase.deckY;
  const P = (along: number, across: number, y: number): THREE.Vector3 =>
    new THREE.Vector3(
      headCentre.x + headDir.dx * along * scale - headDir.dz * across,
      deckY + y,
      headCentre.z + headDir.dz * along * scale + headDir.dx * across
    );
  const boxAt = (
    along: number,
    across: number,
    alongSize: number,
    acrossSize: number,
    y0: number,
    y1: number,
    color: Rgb
  ) => {
    const c = P(along, across, 0);
    builder.box(c.x, c.z, headDir.dx, headDir.dz, alongSize * scale, acrossSize, deckY + y0, deckY + y1, color);
  };
  // Concrete plinth in the median + twin inclined struts.
  boxAt(-7, 0, 13, 6.4, 0, 2.2, CONCRETE_COLOR);
  for (const side of [1, -1] as const) {
    // Rear diagonal strut and near-vertical front strut: open V.
    builder.ribSegment(P(-12.5, side * 1.9, 2), P(-4.5, side * 1.6, 22), 2.3, 3.4, DRAGON_GOLD);
    builder.ribSegment(P(-3.2, side * 1.9, 2), P(-1.2, side * 1.6, 23), 2.3, 3.4, DRAGON_GOLD_DARK);
  }
  // Neck mass sweeping smoothly from the 5-pipe dip up into the sculpted Lý-dragon skull.
  builder.ribSegment(archPoint(1, 0, 0), P(-7.5, 0, 16.5), ribWidth * 0.92, ribDepth * 0.88, DRAGON_GOLD);
  builder.ribSegment(P(-7.5, 0, 16.5), P(-4.0, 0, 25.5), ribWidth * 1.05, ribDepth * 1.05, DRAGON_GOLD);
  // Sculpted tapered cranium (beveled silhouette instead of flat cube) + heavy brow ridge.
  {
    const cranium = P(-1.2, 0, 0);
    builder.taperedBox(
      cranium.x,
      cranium.z,
      headDir.dx,
      headDir.dz,
      13.6 * scale,
      7.4,
      10.2 * scale,
      5.8,
      deckY + 22.5,
      deckY + 34.5,
      DRAGON_GOLD
    );
    const brow = P(2.4, 0, 0);
    builder.taperedBox(
      brow.x,
      brow.z,
      headDir.dx,
      headDir.dz,
      6.4 * scale,
      8.4,
      4.4 * scale,
      6.6,
      deckY + 30.2,
      deckY + 35.6,
      DRAGON_GOLD_DARK
    );
  }
  {
    const c = P(8.8, 0, 0);
    builder.taperedBox(
      c.x,
      c.z,
      headDir.dx,
      headDir.dz,
      13.4 * scale,
      6.8,
      7.6 * scale,
      4.2,
      deckY + 24.4,
      deckY + 30.8,
      DRAGON_GOLD
    );
  }
  // Curved Lý-dynasty upturned snout crest (S-curve nose finial).
  {
    const c = P(13.8, 0, 0);
    builder.pyramid(
      c.x,
      c.z,
      headDir.dx,
      headDir.dz,
      4.4 * scale,
      3.4,
      deckY + 29.4,
      2.6 * scale,
      deckY + 36.2,
      DRAGON_GOLD_LIGHT
    );
  }
  // Open mouth: dark orange-red interior, tongue, small lower jaw.
  boxAt(7.6, 0, 11.5, 5.2, 20.2, 24.4, MOUTH_RED);
  boxAt(9, 0, 8, 3.0, 19.8, 21.4, DRAGON_MANE);
  builder.ribSegment(P(-2.5, 0, 21.5), P(14.6, 0, 18.2), 4.6, 2.9, DRAGON_GOLD_DARK);
  builder.ribSegment(P(13.2, 0, 18.4), P(15.6, 0, 20.2), 3.4, 2.2, DRAGON_GOLD);
  // Small teeth: upper row down, lower row up.
  for (let i = 0; i < 6; i++) {
    for (const side of [1, -1] as const) {
      const upper = P(5.2 + i * 1.6, side * 2.35, 0);
      builder.pyramid(
        upper.x,
        upper.z,
        headDir.dx,
        headDir.dz,
        1.1 * scale,
        0.95,
        deckY + 24.6,
        0,
        deckY + 22.7,
        TEETH_WHITE
      );
      const lower = P(6 + i * 1.45, side * 2.0, 0);
      builder.pyramid(
        lower.x,
        lower.z,
        headDir.dx,
        headDir.dz,
        0.9 * scale,
        0.8,
        deckY + 19.9,
        0,
        deckY + 21.5,
        TEETH_WHITE
      );
    }
  }
  // Bulging eyes under heavy brows, short back-swept horns,
  // whiskers, side fins.
  for (const side of [1, -1] as const) {
    boxAt(2.6, side * 4.1, 4.2, 1.9, 31.2, 33.6, DRAGON_GOLD_DARK);
    boxAt(3.1, side * 4.15, 3.0, 1.8, 27.8, 31.2, TEETH_WHITE);
    boxAt(4.0, side * 5.0, 1.5, 1.0, 28.6, 30.4, EYE_DARK);
    builder.beam(P(-3.6, side * 2.6, 33), P(-10.5, side * 4.6, 37.5), 1.6, DRAGON_GOLD_DARK);
    builder.beam(P(-7, side * 3.8, 35.6), P(-10.8, side * 6.4, 38.4), 0.95, DRAGON_GOLD_DARK);
    builder.beam(P(13.8, side * 2.6, 25.8), P(18.6, side * 7.4, 24.2), 0.42, TEETH_WHITE);
    builder.beam(P(18.6, side * 7.4, 24.2), P(21.6, side * 10.6, 26.6), 0.34, TEETH_WHITE);
    const fin = P(-4.6, side * 4.3, 0);
    builder.pyramid(
      fin.x,
      fin.z,
      headDir.dx,
      headDir.dz,
      7.5 * scale,
      0.85,
      deckY + 22.5,
      -4.2 * scale,
      deckY + 34.5,
      DRAGON_MANE
    );
  }
  // Mane: layered flame plates sweeping back and down the neck.
  for (let row = 0; row < 3; row++) {
    for (let i = -2; i <= 2; i++) {
      const c = P(-6.4 - row * 2.6, i * 2.1, 0);
      builder.pyramid(
        c.x,
        c.z,
        headDir.dx,
        headDir.dz,
        7.6 * scale,
        0.95,
        deckY + 23.5 - row * 3.6,
        -4.8 * scale,
        deckY + 36.5 - row * 3.4 - Math.abs(i) * 1.8,
        DRAGON_MANE
      );
    }
  }
  // Beard under the chin.
  builder.beam(P(12.4, 0, 18.6), P(15, 0, 14.8), 1.15, TEETH_WHITE);
  // ---- Tail at the west end: small low fin/flame cluster upright
  // in the median, not a long pointed or curled tail.
  const tailDistance = Math.max(10, spanStart - 6);
  {
    const tip = profileAt(profile, tailDistance);
    const { dx, dz } = directionAt(profile, tailDistance);
    const centre = deckEdgePoint(profile, tailDistance, lateralOffset, 0);
    boxAtTailPlinth(builder, centre, dx, dz, tip.deckY);
    for (let i = -2; i <= 2; i++) {
      builder.pyramid(
        centre.x - dz * i * 1.15,
        centre.z + dx * i * 1.15,
        dx,
        dz,
        6.8 * scale,
        0.85,
        tip.deckY + 3.2,
        -3.4 * scale,
        tip.deckY + 14.5 - Math.abs(i) * 1.9,
        i === 0 ? DRAGON_MANE : DRAGON_GOLD_DARK
      );
    }
    // Short low rib stub from the body into the fin cluster.
    builder.ribSegment(
      archPoint(0, 0, 0),
      deckEdgePoint(profile, tailDistance, lateralOffset, 3.6),
      ribWidth * 0.9,
      ribDepth * 0.85,
      DRAGON_GOLD
    );
  }
}

function boxAtTailPlinth(builder: GeometryBuilder, centre: THREE.Vector3, dx: number, dz: number, deckY: number): void {
  builder.box(centre.x, centre.z, dx, dz, 9, 6.2, deckY, deckY + 1.9, MEDIAN_GREY);
}

/**
 * Han River Bridge swing assembly (rebuild 2026-12-29), built in
 * LOCAL pivot-centred coordinates: origin at the circular pier axis
 * on the deck surface, +X east along the deck, +Z south, deck top
 * y=0. The WHOLE assembly — 122.7 m deck, blue A-pylon, red stay
 * cables, crown, lamps, flags, turntable — rotates as one group
 * around the pier axis, exactly like the real swing span. The
 * caller positions/orients the group on the OSM movable run.
 */
export function buildHanSwingAssemblyGeometry(): THREE.BufferGeometry {
  const builder = new GeometryBuilder();
  const spec = HAN_BRIDGE_SPEC;
  const halfLength = spec.swingSpanMeters / 2;
  const halfWidth = spec.widthMeters / 2;
  const box = (
    cx: number,
    cz: number,
    along: number,
    across: number,
    yBottom: number,
    yTop: number,
    color: Rgb
  ): void => builder.box(cx, cz, 1, 0, along, across, yBottom, yTop, color);
  // Steel girder + concrete deck cross-section (spec widths).
  box(0, 0, spec.swingSpanMeters, spec.widthMeters, -1.6, -0.15, HAN_GIRDER);
  box(0, 0, spec.swingSpanMeters, spec.carriagewayWidthMeters, -0.15, 0, HAN_DECK);
  for (const side of [1, -1] as const) {
    const sidewalkCentre = spec.carriagewayWidthMeters / 2 + spec.sidewalkWidthMeters / 2;
    box(0, side * sidewalkCentre, spec.swingSpanMeters, spec.sidewalkWidthMeters, -0.15, 0.03, HAN_SIDEWALK);
    // Solid edge line + night deck-edge light strip on the fascia.
    box(0, side * (spec.carriagewayWidthMeters / 2 + 0.17), spec.swingSpanMeters, 0.18, 0, 0.035, MARKING_WHITE);
    box(0, side * (halfWidth + 0.03), spec.swingSpanMeters, 0.08, -0.62, -0.42, [0.75, 0.9, 1]);
    // White railing: kerb, top rail, dense balusters (photos).
    box(0, side * (halfWidth - 0.18), spec.swingSpanMeters, 0.36, 0, 0.32, KERB_PALE);
    box(0, side * (halfWidth - 0.18), spec.swingSpanMeters, 0.22, 1.08, 1.26, HAN_RAILING_WHITE);
    for (let x = -halfLength + 1.5; x < halfLength; x += 3) {
      builder.beam(
        new THREE.Vector3(x, 0.32, side * (halfWidth - 0.18)),
        new THREE.Vector3(x, 1.08, side * (halfWidth - 0.18)),
        0.09,
        HAN_RAILING_WHITE
      );
    }
  }
  // Dashed centre line between the two lanes.
  for (let x = -halfLength + 3; x < halfLength - 3; x += 12) {
    box(x + 3, 0, 6, 0.18, 0, 0.035, MARKING_WHITE);
  }
  // Expansion-joint end plates where the span meets the approaches.
  for (const end of [1, -1] as const) {
    box(end * (halfLength - 0.3), 0, 0.6, spec.widthMeters, -1.6, 0.04, HAN_BLUE_DARK);
  }
  // Turntable disc under the deck centre, riding the pier rim.
  builder.cylinder(0, 0, 8.6, -3.3, -1.6, HAN_BLUE_DARK, 28);
  builder.cylinder(0, 0, 9.4, -3.3, -2.7, HAN_BLUE, 28);
  // Blue A-frame pylon: legs spread across the deck width at the
  // sidewalks, converging to one apex over the centreline.
  const apex = new THREE.Vector3(0, spec.pylonHeightAboveDeckMeters, 0);
  const legPoint = (side: 1 | -1, fraction: number): THREE.Vector3 =>
    new THREE.Vector3(0, -1, side * (halfWidth - 1.65)).lerp(apex, fraction);
  for (const side of [1, -1] as const) {
    builder.beam(legPoint(side, 0), legPoint(side, 1), 2.4, HAN_BLUE);
    // Secondary inner leg so the A reads solid in elevation.
    builder.beam(new THREE.Vector3(0, -1, side * (halfWidth - 3.7)), legPoint(side, 0.55), 1.7, HAN_BLUE);
    // Leg foot block on the sidewalk edge, inside the spec width.
    box(0, side * (halfWidth - 1.65), 3.4, 1.7, -0.15, 1.1, HAN_BLUE_DARK);
  }
  for (const fraction of [0.3, 0.52, 0.74]) {
    builder.beam(legPoint(-1, fraction), legPoint(1, fraction), 1.6, HAN_BLUE);
  }
  // Lotus/flame crown sculpture above the apex (photos): central
  // spike, layered petals sweeping up, red tip light.
  builder.beam(apex, new THREE.Vector3(0, spec.pylonHeightAboveDeckMeters + spec.crownHeightMeters, 0), 1.3, HAN_BLUE);
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const px = Math.cos(angle) * 2.1;
    const pz = Math.sin(angle) * 2.1;
    builder.pyramid(
      px,
      pz,
      Math.cos(angle),
      Math.sin(angle),
      4.6,
      0.8,
      spec.pylonHeightAboveDeckMeters + 0.4,
      1.6,
      spec.pylonHeightAboveDeckMeters + spec.crownHeightMeters - 1.2,
      i % 2 === 0 ? HAN_BLUE : HAN_BLUE_DARK
    );
  }
  box(
    0,
    0,
    1.7,
    1.7,
    spec.pylonHeightAboveDeckMeters + spec.crownHeightMeters - 0.4,
    spec.pylonHeightAboveDeckMeters + spec.crownHeightMeters + 0.9,
    HAN_RED_CABLE
  );
  // Red stay cables: symmetric fan to both deck edges (hanStayCables).
  for (const cable of hanStayCables()) {
    builder.beam(
      new THREE.Vector3(0, cable.pylonHeightMeters, 0),
      new THREE.Vector3(cable.deckAlongMeters, 0.4, cable.deckLateralMeters),
      0.24,
      HAN_RED_CABLE
    );
    box(cable.deckAlongMeters, cable.deckLateralMeters, 1.1, 0.7, 0, 0.55, HAN_BLUE_DARK);
  }
  // Streetlights both sides + small flags/banners on the railing.
  for (const x of [-58, -42, -18, 18, 42, 58]) {
    for (const side of [1, -1] as const) {
      const z = side * (halfWidth - 0.85);
      builder.beam(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, 7, z), 0.16, LAMP_POLE);
      builder.beam(new THREE.Vector3(x, 7, z), new THREE.Vector3(x, 7.45, z - side * 1.9), 0.13, LAMP_POLE);
      box(x, z - side * 2.1, 0.9, 0.42, 7.3, 7.58, [1, 0.93, 0.75]);
    }
  }
  let flagIndex = 0;
  for (let x = -halfLength + 6; x < halfLength - 4; x += 8) {
    for (const side of [1, -1] as const) {
      const z = side * (halfWidth - 0.18);
      const color = flagIndex % 2 === 0 ? FLAG_RED : FLAG_YELLOW;
      builder.quad(
        new THREE.Vector3(x, 1.26, z),
        new THREE.Vector3(x + 1.15, 1.05, z),
        new THREE.Vector3(x, 0.72, z),
        new THREE.Vector3(x, 0.72, z),
        color
      );
      flagIndex++;
    }
  }
  return builder.build()!;
}

/** Swing pivot on a combined Han profile: centre point + heading. */
export function hanSwingPivot(
  profile: BridgeProfile,
  pivotDistanceMeters?: number
): {
  x: number;
  z: number;
  deckY: number;
  dx: number;
  dz: number;
  centreDistance: number;
} {
  const centreDistance = pivotDistanceMeters ?? profile.lengthMeters / 2;
  const point = profileAt(profile, centreDistance);
  const { dx, dz } = directionAt(profile, centreDistance);
  return { x: point.x, z: point.z, deckY: point.deckY, dx, dz, centreDistance };
}

/** Barrier post anchors at both swing-span ends (approach side). */
export function hanBarrierAnchors(
  profile: BridgeProfile,
  pivotDistanceMeters?: number
): readonly {
  x: number;
  z: number;
  deckY: number;
  dx: number;
  dz: number;
  side: 1 | -1;
  end: 1 | -1;
}[] {
  const pivot = hanSwingPivot(profile, pivotDistanceMeters);
  const anchors = [];
  for (const end of [1, -1] as const) {
    const d = pivot.centreDistance + end * (HAN_BRIDGE_SPEC.swingSpanMeters / 2 + 2.2);
    for (const side of [1, -1] as const) {
      const point = deckEdgePoint(profile, d, side * (HAN_BRIDGE_SPEC.widthMeters / 2 - 0.85), 0);
      const { dx, dz } = directionAt(profile, d);
      anchors.push({ x: point.x, z: point.z, deckY: point.y, dx, dz, side, end });
    }
  }
  return anchors;
}

/**
 * Han River Bridge STATIC structure on the combined profile:
 * circular central pier with rim-bearing ring + circular control
 * house, approach streetlights/flags, barrier posts. The pylon,
 * cables and swing deck live in buildHanSwingAssemblyGeometry and
 * rotate; nothing here may intrude into the swing swept volume.
 */
function buildHanStaticStructure(builder: GeometryBuilder, profile: BridgeProfile, pivotDistanceMeters?: number): void {
  const pivot = hanSwingPivot(profile, pivotDistanceMeters);
  const base = profileAt(profile, pivot.centreDistance);
  const radius = HAN_BRIDGE_SPEC.centralPierRadiusMeters;
  // Circular central pier, partly submerged, with rim-bearing ring
  // the turntable rides on and a blue band (photos).
  builder.cylinder(base.x, base.z, radius, base.terrainY - 2.5, base.deckY - 3.3, PIER_COLOR, 28);
  builder.cylinder(base.x, base.z, radius + 1.3, base.deckY - 4.1, base.deckY - 3.3, CONCRETE_COLOR, 28);
  builder.cylinder(base.x, base.z, radius + 0.35, base.deckY - 6.8, base.deckY - 5.2, HAN_BLUE, 28);
  // Circular control house on the pier, south of the turntable,
  // clear of the rotating deck (top below the deck skirt).
  const houseX = base.x - pivot.dz * 7.4;
  const houseZ = base.z + pivot.dx * 7.4;
  builder.cylinder(houseX, houseZ, 3.6, base.deckY - 6.4, base.deckY - 3.1, HAN_PIER_WHITE, 20);
  builder.cylinder(houseX, houseZ, 3.75, base.deckY - 4.3, base.deckY - 3.55, [0.16, 0.22, 0.3], 20);
  builder.pyramid(houseX, houseZ, pivot.dx, pivot.dz, 8.6, 8.6, base.deckY - 3.1, 0, base.deckY - 1.9, HAN_BLUE);
  // Approach streetlights + railing flags outside the swing zone.
  const halfWidth = HAN_BRIDGE_SPEC.widthMeters / 2;
  const swingHalf = HAN_BRIDGE_SPEC.swingSpanMeters / 2;
  for (let d = 16; d < profile.lengthMeters - 8; d += 33) {
    if (Math.abs(d - pivot.centreDistance) < swingHalf + 4) continue;
    for (const side of [1, -1] as const) {
      const foot = deckEdgePoint(profile, d, side * (halfWidth - 0.85), 0);
      const head = deckEdgePoint(profile, d, side * (halfWidth - 2.75), 7.45);
      builder.beam(foot, new THREE.Vector3(foot.x, foot.y + 7, foot.z), 0.16, LAMP_POLE);
      builder.beam(new THREE.Vector3(foot.x, foot.y + 7, foot.z), head, 0.13, LAMP_POLE);
      const { dx, dz } = directionAt(profile, d);
      builder.box(head.x, head.z, dx, dz, 0.9, 0.42, head.y - 0.14, head.y + 0.14, [1, 0.93, 0.75]);
    }
  }
  let flagIndex = 0;
  for (let d = 10; d < profile.lengthMeters - 6; d += 16) {
    if (Math.abs(d - pivot.centreDistance) < swingHalf + 2) continue;
    for (const side of [1, -1] as const) {
      const a = deckEdgePoint(profile, d, side * (halfWidth - 0.18), 1.26);
      const b = deckEdgePoint(profile, d + 1.15, side * (halfWidth - 0.18), 1.05);
      const c = deckEdgePoint(profile, d, side * (halfWidth - 0.18), 0.72);
      builder.quad(a, b, c, c, flagIndex % 2 === 0 ? FLAG_RED : FLAG_YELLOW);
      flagIndex++;
    }
  }
  // Barrier posts at both swing ends (arms are runtime meshes).
  for (const anchor of hanBarrierAnchors(profile, pivotDistanceMeters)) {
    builder.box(anchor.x, anchor.z, anchor.dx, anchor.dz, 0.55, 0.55, anchor.deckY, anchor.deckY + 1.15, HAN_BLUE_DARK);
    builder.box(anchor.x, anchor.z, anchor.dx, anchor.dz, 0.7, 0.7, anchor.deckY + 1.15, anchor.deckY + 1.38, FLAG_RED);
  }
}

/**
 * Stylised recognisable structure for an iconic bridge, placed on its
 * longest run. The family comes from the real OSM `bridge:structure`
 * tag; every dimension is a visual estimate (see file header).
 * `accent` is the structure colour (e.g. Dragon Bridge gold).
 */
export function buildBridgeStructure(
  kind: BridgeStructureKind,
  road: GisRoad,
  profile: BridgeProfile,
  accent: Rgb,
  style: BridgeStyleOptions = {}
): THREE.BufferGeometry | null {
  const builder = new GeometryBuilder();
  const length = profile.lengthMeters;
  const half = road.widthMeters / 2;
  if (style.variant === 'dragon') {
    buildDragonStructure(builder, road, profile, style.lateralOffsetMeters ?? 0);
    return builder.build();
  }
  if (style.variant === 'han') {
    // Static part only; the swing assembly is a separate rotating
    // group (buildHanSwingAssemblyGeometry) placed by the caller.
    buildHanStaticStructure(builder, profile, style.hanPivotDistanceMeters);
    return builder.build();
  }
  if (kind === 'arch') {
    const spanStart = length * 0.19;
    const spanEnd = length * 0.81;
    const peak = clamp(length * 0.055, 18, 42);
    const segments = 28;
    let prev: THREE.Vector3 | null = null;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const d = spanStart + (spanEnd - spanStart) * t;
      const rise = peak * (1 - (2 * t - 1) ** 2);
      const point = deckEdgePoint(profile, d, 0, rise);
      if (prev !== null) builder.beam(prev, point, 1.7, accent);
      prev = point;
      // Hangers from the arch down to both deck edges.
      if (i > 0 && i < segments && rise > 3) {
        for (const side of [1, -1] as const) {
          builder.beam(point, deckEdgePoint(profile, d, side * (half - 0.4), 0), 0.18, STEEL_COLOR);
        }
      }
    }
  } else if (kind === 'cable-stayed') {
    const towerDistance = length / 2;
    const towerHeight = clamp(length * 0.09, 30, 70);
    const base = profileAt(profile, towerDistance);
    const { dx, dz } = directionAt(profile, towerDistance);
    builder.box(base.x, base.z, dx, dz, 3, 3, base.deckY - DECK_SKIRT_METERS, base.deckY + towerHeight, accent);
    const top = new THREE.Vector3(base.x, base.deckY + towerHeight, base.z);
    const reach = length * 0.42;
    for (let offset = 45; offset <= reach; offset += 45) {
      for (const dir of [1, -1] as const) {
        for (const side of [1, -1] as const) {
          builder.beam(
            top,
            deckEdgePoint(profile, towerDistance + dir * offset, side * (half - 0.4), 0),
            0.16,
            STEEL_COLOR
          );
        }
      }
    }
  } else {
    // Suspension: two towers, main cables at both edges, hangers.
    const towerHeight = clamp(length * 0.035, 35, 60);
    const towerDistances = [length * 0.32, length * 0.68];
    for (const towerDistance of towerDistances) {
      const base = profileAt(profile, towerDistance);
      const { dx, dz } = directionAt(profile, towerDistance);
      for (const side of [1, -1] as const) {
        const leg = deckEdgePoint(profile, towerDistance, side * (half - 0.6), 0);
        builder.box(leg.x, leg.z, dx, dz, 2.6, 2.6, base.terrainY - 1.5, base.deckY + towerHeight, accent);
      }
      builder.box(
        base.x,
        base.z,
        dx,
        dz,
        2.2,
        road.widthMeters,
        base.deckY + towerHeight - 2,
        base.deckY + towerHeight,
        accent
      );
    }
    const cableY = (d: number): number => {
      const [t1, t2] = towerDistances as [number, number];
      const deckY = profileAt(profile, d).deckY;
      if (d < t1) return deckY + towerHeight * (d / t1) ** 1.5;
      if (d > t2) return deckY + towerHeight * ((length - d) / (length - t2)) ** 1.5;
      const t = (d - t1) / (t2 - t1);
      return deckY + 6 + (towerHeight - 6) * (2 * t - 1) ** 2;
    };
    for (const side of [1, -1] as const) {
      const segments = 48;
      let prev: THREE.Vector3 | null = null;
      for (let i = 0; i <= segments; i++) {
        const d = (length * i) / segments;
        const point = deckEdgePoint(profile, d, side * (half - 0.6), 0);
        point.y = cableY(d);
        if (prev !== null) builder.beam(prev, point, 0.35, STEEL_COLOR);
        prev = point;
        if (i > 0 && i < segments && cableY(d) - profileAt(profile, d).deckY > 3) {
          builder.beam(point, deckEdgePoint(profile, d, side * (half - 0.4), 0), 0.14, STEEL_COLOR);
        }
      }
    }
  }
  return builder.build();
}
