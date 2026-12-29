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
   * World-space box where static deck segments are omitted (Han
   * Bridge swing span: the rotating span fills the gap, so the
   * closed state is one flush deck, never a double deck).
   */
  readonly deckSkipBox?: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number };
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
  /** Thin central arch-rib width across the median (~1/10 deck width). */
  bodyRibWidthMeters: 3.6,
  /** Vertical depth of the rib: mass comes from depth, not width. */
  bodyRibDepthMeters: 4.4,
} as const;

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
  const startY = terrain[0]! + ROAD_LIFT_METERS;
  const endY = terrain[terrain.length - 1]! + ROAD_LIFT_METERS;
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
      const offset = Math.max(0, surface.halfWidthMeters - 1.2);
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
const KERB_PALE: Rgb = [0.82, 0.8, 0.74];
const LAMP_POLE: Rgb = [0.72, 0.74, 0.76];
const MARKING_WHITE: Rgb = [0.92, 0.93, 0.94];
const TEETH_WHITE: Rgb = [0.96, 0.95, 0.9];
const MOUTH_RED: Rgb = [0.55, 0.12, 0.1];
const EYE_DARK: Rgb = [0.08, 0.08, 0.1];
/** Han River Bridge photo colours (visual estimates). */
const HAN_BLUE: Rgb = [0.05, 0.32, 0.78];
const HAN_RED_CABLE: Rgb = [0.82, 0.12, 0.14];
const HAN_DECK: Rgb = [0.78, 0.8, 0.82];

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
  const builder = new GeometryBuilder();
  const half = road.widthMeters / 2;
  const parapetInset = 0.35;
  const variant = style.variant ?? 'generic';
  const deckColors: Record<BridgeStyleVariant, Rgb> = { dragon: DRAGON_DECK, han: HAN_DECK, generic: DECK_COLOR };
  const parapetColors: Record<BridgeStyleVariant, Rgb> = {
    dragon: DRAGON_RAILING_GREEN,
    han: HAN_BLUE,
    generic: PARAPET_COLOR,
  };
  const deckColor = deckColors[variant];
  const parapetColor = parapetColors[variant];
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
    const skip = style.deckSkipBox;
    if (skip) {
      const midX = (points[a]!.x + points[b]!.x) / 2;
      const midZ = (points[a]!.z + points[b]!.z) / 2;
      if (midX >= skip.minX && midX <= skip.maxX && midZ >= skip.minZ && midZ <= skip.maxZ) continue;
    }
    // Driving surface.
    builder.quad(edge(a, 1, 0, 0), edge(a, -1, 0, 0), edge(b, -1, 0, 0), edge(b, 1, 0, 0), deckColor);
    if (variant === 'dragon') {
      // Spec cross-section per carriageway run (two runs = 6 lanes):
      // 2.5 m red-brick sidewalk inside the green railing, then three
      // lanes with dashed white dividers and solid edge lines. The
      // 6 m central median carrying the dragon body is drawn with the
      // structure, between the two carriageway runs.
      const sidewalk = DRAGON_BRIDGE_SPEC.sidewalkWidthMeters;
      for (const side of [1, -1] as const) {
        builder.quad(
          edge(a, side, 0.3, 0.03),
          edge(a, side, 0.3 + sidewalk, 0.03),
          edge(b, side, 0.3 + sidewalk, 0.03),
          edge(b, side, 0.3, 0.03),
          BRICK_WALKWAY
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
        builder.quad(
          edge(a, 1, inset - 0.09, 0.035),
          edge(a, 1, inset + 0.09, 0.035),
          edge(b, 1, inset + 0.09, 0.035),
          edge(b, 1, inset - 0.09, 0.035),
          MARKING_WHITE
        );
      }
      for (const side of [1, -1] as const) {
        builder.quad(
          edge(a, side, 0.3 + sidewalk + 0.1, 0.035),
          edge(a, side, 0.3 + sidewalk + 0.28, 0.035),
          edge(b, side, 0.3 + sidewalk + 0.28, 0.035),
          edge(b, side, 0.3 + sidewalk + 0.1, 0.035),
          MARKING_WHITE
        );
      }
    }
    for (const side of [1, -1] as const) {
      // Fascia skirt below the deck edge (deep grey on Dragon Bridge).
      builder.quad(
        edge(a, side, 0, -DECK_SKIRT_METERS),
        edge(b, side, 0, -DECK_SKIRT_METERS),
        edge(b, side, 0, 0),
        edge(a, side, 0, 0),
        variant === 'dragon' ? DRAGON_FASCIA : CONCRETE_COLOR
      );
      if (variant === 'dragon') {
        // Photo railing: low concrete parapet + pale kerb, dark
        // green/black top rail on dense vertical balusters.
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
  // Modest tapered concrete piers (photo proportions): the previous
  // wide white blocks read as giant slabs in the river. Iconic river
  // bridges get slimmer shafts and wider spacing than generic runs.
  const iconic = style.variant === 'dragon' || style.variant === 'han';
  const spacing = iconic ? 72 : PIER_SPACING_METERS;
  const acrossTop = Math.min(road.widthMeters * 0.34, 4.6);
  // Dragon Bridge piers stand ONLY at the published span supports
  // (64.15 / 128 / 200 / 128 / 72 m), mapped onto the OSM run length;
  // other bridges keep the regular visual-estimate spacing.
  const pierDistances: number[] =
    style.variant === 'dragon'
      ? dragonSpanSupportFractions()
          .slice(1, -1)
          .map((fraction) => fraction * profile.lengthMeters)
      : Array.from(
          { length: Math.max(0, Math.floor((profile.lengthMeters - 30 - spacing / 2) / spacing) + 1) },
          (_, index) => spacing / 2 + index * spacing
        ).filter((d) => d < profile.lengthMeters - 30);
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
      Math.min(road.widthMeters * 0.7, 9),
      point.deckY - DECK_SKIRT_METERS - 0.8,
      point.deckY - DECK_SKIRT_METERS,
      CONCRETE_COLOR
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
  profile: BridgeProfile,
  lateralOffset: number
): void {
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
  // 6 m central median deck strip the body sits on (spec width),
  // with yellow edge lines where it meets the carriageways.
  const medianHalf = DRAGON_BRIDGE_SPEC.medianWidthMeters / 2;
  for (let i = 1; i < profile.points.length; i++) {
    const a = profile.points[i - 1]!.distance;
    const b = profile.points[i]!.distance;
    builder.quad(
      deckEdgePoint(profile, a, lateralOffset - medianHalf, 0.02),
      deckEdgePoint(profile, a, lateralOffset + medianHalf, 0.02),
      deckEdgePoint(profile, b, lateralOffset + medianHalf, 0.02),
      deckEdgePoint(profile, b, lateralOffset - medianHalf, 0.02),
      CONCRETE_COLOR
    );
    for (const side of [1, -1] as const) {
      builder.quad(
        deckEdgePoint(profile, a, lateralOffset + side * (medianHalf + 0.12), 0.04),
        deckEdgePoint(profile, a, lateralOffset + side * (medianHalf + 0.3), 0.04),
        deckEdgePoint(profile, b, lateralOffset + side * (medianHalf + 0.3), 0.04),
        deckEdgePoint(profile, b, lateralOffset + side * (medianHalf + 0.12), 0.04),
        [0.95, 0.75, 0.2]
      );
    }
  }
  // Thin central arch-rib (photo profile): ~3.6 m across the median
  // (about 1/10 of the 37.5 m deck), 4.4 m deep vertically, matte
  // mustard-gold with transverse ribbing collars and overlapping
  // scale plates on both flanks. One rib only — no legs/claws/wings.
  const ribWidth = DRAGON_BRIDGE_SPEC.bodyRibWidthMeters;
  const ribDepth = DRAGON_BRIDGE_SPEC.bodyRibDepthMeters;
  const segments = 150;
  let prevSpine: THREE.Vector3 | null = null;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const d = spanStart + (spanEnd - spanStart) * t;
    const spine = archPoint(t, 0, 0);
    if (prevSpine !== null) {
      const band = Math.floor(i / 3) % 2 === 0;
      builder.ribSegment(prevSpine, spine, ribWidth, ribDepth, band ? DRAGON_GOLD : DRAGON_GOLD_LIGHT);
      // Transverse ribbing collar every ~12 m.
      if (i % 3 === 0) {
        const collarFrom = prevSpine.clone().lerp(spine, 0.72);
        builder.ribSegment(collarFrom, spine, ribWidth + 0.35, ribDepth + 0.35, DRAGON_GOLD_DARK);
      }
      // Overlapping scale plates on both flanks, staggered.
      if (i % 2 === 0) {
        const { dx, dz } = directionAt(profile, d);
        for (const side of [1, -1] as const) {
          const mid = archPoint(t, side * (ribWidth / 2 + 0.07), -0.5);
          const along = 1.35;
          const p = (a: number, y: number) => new THREE.Vector3(mid.x + dx * a, mid.y + y, mid.z + dz * a);
          builder.quad(
            p(-along, -0.85),
            p(along, -0.85),
            p(along * 0.7, 0.85),
            p(-along * 0.7, 0.85),
            band ? DRAGON_GOLD_DARK : DRAGON_GOLD
          );
        }
      }
    }
    prevSpine = spine;
    // Dorsal crest: single central row of small triangular flame
    // plates raked back (west), larger near neck and tail, never
    // doubling the body height.
    if (i > 1 && i < segments - 1 && i % 4 === 0) {
      const { dx, dz } = directionAt(profile, d);
      const endBoost = t > 0.9 || t < 0.08 ? 1.15 : 0;
      const crestH = 0.85 + endBoost * 0.7;
      builder.pyramid(
        spine.x,
        spine.z,
        dx,
        dz,
        2.4,
        0.5,
        spine.y + ribDepth / 2 - 0.35,
        -1.7,
        spine.y + ribDepth / 2 + crestH,
        DRAGON_MANE
      );
    }
    // Short support struts where the rib dips toward the deck.
    const rise = dragonBodyRiseAt(t);
    if (i > 0 && i < segments && i % 6 === 0 && rise < 9) {
      builder.beam(spine, deckEdgePoint(profile, d, lateralOffset, 0), 1.1, DRAGON_GOLD_DARK);
    }
  }
  // Yellow body segments BELOW the deck edge between piers at each
  // sine trough: the body weaves over and under the deck.
  for (let i = 4; i < segments - 4; i += 6) {
    if (dragonBodyRiseAt((i + 2) / segments) > 6) continue;
    const t0 = i / segments;
    const t1 = (i + 4) / segments;
    const d0 = spanStart + (spanEnd - spanStart) * t0;
    const d1 = spanStart + (spanEnd - spanStart) * t1;
    builder.ribSegment(
      deckEdgePoint(profile, d0, lateralOffset, -2.7),
      deckEdgePoint(profile, d1, lateralOffset, -2.7),
      ribWidth * 0.92,
      1.9,
      i % 12 === 4 ? DRAGON_GOLD : DRAGON_GOLD_DARK
    );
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
    builder.ribSegment(P(-12.5, side * 1.5, 2), P(-4.5, side * 1.3, 22), 1.7, 2.6, DRAGON_GOLD);
    builder.ribSegment(P(-3.2, side * 1.5, 2), P(-1.2, side * 1.3, 23), 1.7, 2.6, DRAGON_GOLD_DARK);
  }
  // Neck mass sweeping from the dip up into the skull back.
  builder.ribSegment(archPoint(1, 0, 0), P(-7, 0, 17), ribWidth, ribDepth + 0.8, DRAGON_GOLD);
  builder.ribSegment(P(-7, 0, 17), P(-3.5, 0, 25), ribWidth + 0.4, ribDepth + 1.2, DRAGON_GOLD);
  // Skull (crown 34 m), heavy brow, long tapered snout down-tilted.
  boxAt(-1, 0, 11, 5.8, 23, 32.5, DRAGON_GOLD);
  boxAt(2.6, 0, 5, 6.6, 29.5, 33.6, DRAGON_GOLD_DARK);
  {
    const c = P(8.5, 0, 0);
    builder.taperedBox(
      c.x,
      c.z,
      headDir.dx,
      headDir.dz,
      11 * scale,
      5.2,
      7 * scale,
      3.6,
      deckY + 24.6,
      deckY + 29.6,
      DRAGON_GOLD
    );
  }
  // Upturned nose / brow horn at the snout tip.
  {
    const c = P(13.6, 0, 0);
    builder.pyramid(
      c.x,
      c.z,
      headDir.dx,
      headDir.dz,
      3.6 * scale,
      3.2,
      deckY + 28.6,
      1.8 * scale,
      deckY + 33.2,
      DRAGON_GOLD_DARK
    );
  }
  // Open mouth: dark orange-red interior, tongue, small lower jaw.
  boxAt(7.6, 0, 10, 3.8, 20.6, 24.6, MOUTH_RED);
  boxAt(9, 0, 7, 2.2, 20.2, 21.6, DRAGON_MANE);
  builder.ribSegment(P(-2.5, 0, 21.5), P(13.8, 0, 18.6), 3.4, 2.2, DRAGON_GOLD_DARK);
  builder.ribSegment(P(12.4, 0, 18.8), P(14.6, 0, 20.2), 2.6, 1.7, DRAGON_GOLD);
  // Small teeth: upper row down, lower row up.
  for (let i = 0; i < 6; i++) {
    for (const side of [1, -1] as const) {
      const upper = P(5.2 + i * 1.5, side * 1.75, 0);
      builder.pyramid(
        upper.x,
        upper.z,
        headDir.dx,
        headDir.dz,
        0.85 * scale,
        0.75,
        deckY + 24.6,
        0,
        deckY + 22.7,
        TEETH_WHITE
      );
      const lower = P(6 + i * 1.35, side * 1.5, 0);
      builder.pyramid(
        lower.x,
        lower.z,
        headDir.dx,
        headDir.dz,
        0.7 * scale,
        0.6,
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
    boxAt(2.6, side * 3.15, 3.2, 1.5, 30.4, 32.2, DRAGON_GOLD_DARK);
    boxAt(3.1, side * 3.2, 2.3, 1.4, 27.6, 30.2, TEETH_WHITE);
    boxAt(3.9, side * 3.85, 1.15, 0.8, 28.3, 29.6, EYE_DARK);
    builder.beam(P(-3.6, side * 2.1, 31.6), P(-9.2, side * 3.6, 35.4), 1.15, DRAGON_GOLD_DARK);
    builder.beam(P(-6.4, side * 3, 33.8), P(-9.4, side * 5, 36.2), 0.7, DRAGON_GOLD_DARK);
    builder.beam(P(13.2, side * 2, 25.6), P(17.6, side * 6, 24.2), 0.28, TEETH_WHITE);
    builder.beam(P(17.6, side * 6, 24.2), P(20.2, side * 8.8, 26.2), 0.22, TEETH_WHITE);
    const fin = P(-4.6, side * 3.4, 0);
    builder.pyramid(
      fin.x,
      fin.z,
      headDir.dx,
      headDir.dz,
      5 * scale,
      0.6,
      deckY + 23.5,
      -3 * scale,
      deckY + 31.5,
      DRAGON_MANE
    );
  }
  // Mane: layered flame plates sweeping back and down the neck.
  for (let row = 0; row < 3; row++) {
    for (let i = -2; i <= 2; i++) {
      const c = P(-6.4 - row * 2.4, i * 1.65, 0);
      builder.pyramid(
        c.x,
        c.z,
        headDir.dx,
        headDir.dz,
        5.4 * scale,
        0.7,
        deckY + 24.5 - row * 3.4,
        -3.6 * scale,
        deckY + 34 - row * 3.2 - Math.abs(i) * 1.5,
        DRAGON_MANE
      );
    }
  }
  // Beard under the chin.
  builder.beam(P(11.8, 0, 19), P(14, 0, 15.8), 0.8, TEETH_WHITE);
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
        centre.x - dz * i * 0.85,
        centre.z + dx * i * 0.85,
        dx,
        dz,
        4.6 * scale,
        0.6,
        tip.deckY + 3.4,
        -2.4 * scale,
        tip.deckY + 9.8 - Math.abs(i) * 1.35,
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
  builder.box(centre.x, centre.z, dx, dz, 7, 5.6, deckY, deckY + 1.6, CONCRETE_COLOR);
}

/**
 * Han River Bridge (photo fidelity pass): blue A-frame pylon with
 * cross beams, red stay cables fanning to both deck edges, a
 * crown/sail finial, and the circular central pier in the river.
 */
function buildHanStructure(builder: GeometryBuilder, road: GisRoad, profile: BridgeProfile): void {
  const length = profile.lengthMeters;
  const half = road.widthMeters / 2;
  const towerDistance = length / 2;
  const towerHeight = clamp(length * 0.13, 46, 68);
  const base = profileAt(profile, towerDistance);
  const { dx, dz } = directionAt(profile, towerDistance);
  const legPoint = (side: 1 | -1, fraction: number): THREE.Vector3 => {
    const foot = deckEdgePoint(profile, towerDistance, side * (half - 0.3), -2);
    const top = new THREE.Vector3(base.x, base.deckY + towerHeight, base.z);
    return foot.lerp(top, fraction);
  };
  for (const side of [1, -1] as const) {
    builder.beam(legPoint(side, 0), legPoint(side, 1), 3.1, HAN_BLUE);
    // Secondary inner leg so the A reads in elevation as well.
    const footInner = deckEdgePoint(profile, towerDistance + side * 0, side * (half - 3.4), -2);
    builder.beam(footInner, legPoint(side, 0.62), 1.9, HAN_BLUE);
  }
  for (const fraction of [0.34, 0.58, 0.8]) {
    builder.beam(legPoint(-1, fraction), legPoint(1, fraction), 1.7, HAN_BLUE);
  }
  // Crown / sail finial above the A apex.
  const apex = new THREE.Vector3(base.x, base.deckY + towerHeight, base.z);
  builder.beam(apex, new THREE.Vector3(base.x, base.deckY + towerHeight + 10, base.z), 1.5, HAN_BLUE);
  builder.pyramid(
    base.x,
    base.z,
    dx,
    dz,
    9,
    0.9,
    base.deckY + towerHeight + 1,
    -2.5,
    base.deckY + towerHeight + 12.5,
    HAN_BLUE
  );
  builder.box(
    base.x,
    base.z,
    dx,
    dz,
    2.6,
    2.6,
    base.deckY + towerHeight + 11.4,
    base.deckY + towerHeight + 13.6,
    HAN_RED_CABLE
  );
  // Red stay cables: fan from rising anchor heights to deck edges.
  // Numerous red cables fanning symmetrically to both deck edges
  // (photo: dense fan, blue pylon / red cables by day).
  const anchors: readonly (readonly [number, number])[] = [
    [0.3, 34],
    [0.4, 58],
    [0.5, 82],
    [0.6, 106],
    [0.69, 130],
    [0.78, 154],
    [0.86, 178],
    [0.93, 198],
    [0.98, 216],
  ];
  for (const [fraction, reach] of anchors) {
    const anchor = new THREE.Vector3(base.x, base.deckY + towerHeight * fraction, base.z);
    for (const dir of [1, -1] as const) {
      const d = towerDistance + dir * reach;
      if (d < 12 || d > length - 12) continue;
      for (const side of [1, -1] as const) {
        builder.beam(anchor, deckEdgePoint(profile, d, side * (half - 0.4), 0.4), 0.26, HAN_RED_CABLE);
      }
    }
  }
  // Circular central pier + cap + blue band, partly submerged.
  builder.cylinder(base.x, base.z, 11.5, base.terrainY - 2.5, base.deckY - DECK_SKIRT_METERS, PIER_COLOR, 24);
  builder.cylinder(
    base.x,
    base.z,
    13.2,
    base.deckY - DECK_SKIRT_METERS - 1.6,
    base.deckY - DECK_SKIRT_METERS,
    CONCRETE_COLOR,
    24
  );
  builder.cylinder(base.x, base.z, 11.85, base.deckY - 6.5, base.deckY - 4.6, HAN_BLUE, 24);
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
    buildHanStructure(builder, road, profile);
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
