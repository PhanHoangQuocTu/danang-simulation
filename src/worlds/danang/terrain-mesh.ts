import * as THREE from 'three';
import type { ResourceScope } from '@/engine/core/resources';
import type { TerrainProvider } from '@/engine/terrain/type';
import { requireElevation } from '@/engine/terrain/type';
import { SYNTHETIC_TERRAIN_SEGMENTS, SYNTHETIC_TERRAIN_SIZE_METERS } from './zones/synthetic-terrain';

/**
 * Terrain mesh construction (Phase 16).
 *
 * The mesh is built from the active provider only — never from a duplicated
 * elevation formula. For the synthetic provider the size/segments stay the
 * Phase 1–10 values (180 m / 128) with the original path/rock colouring.
 * For a geographic DEM provider the size comes from the provider coverage
 * and the segments from the raster dimensions, so a 100x100 DEM grid
 * becomes a 99x99-segment mesh; colours are hypsometric (elevation-based)
 * because no synthetic path exists on real terrain.
 *
 * Vertical exaggeration is 1.0: vertex Y is the sampled elevation, unchanged.
 */
export interface RiverCorridor {
  readonly minXMeters: number;
  readonly maxXMeters: number;
  readonly minZMeters: number;
  readonly maxZMeters: number;
  readonly bankHeightMeters: number;
  /**
   * Shore lines (world X at a given Z). When supplied, only vertices
   * BETWEEN the shores are carved under the water plane, and the carve
   * runs AFTER route flattening: flattening a carved vertex back to
   * promenade level (5.1 m) east of the railing built a giant grass
   * levee in the river (owner QA 2026-12-30), while carving the whole
   * rectangle would sink the promenade itself. Without shores the
   * legacy rectangle carve applies.
   */
  readonly westShoreXMeters?: (zMeters: number) => number;
  readonly eastShoreXMeters?: (zMeters: number) => number;
}

/** True when (x, z) is river channel that must sit under the water plane. */
export function isRiverChannelVertex(
  x: number,
  z: number,
  rawHeightMeters: number,
  corridor: RiverCorridor | undefined
): boolean {
  if (corridor === undefined) return false;
  if (x < corridor.minXMeters || x > corridor.maxXMeters) return false;
  if (z < corridor.minZMeters || z > corridor.maxZMeters) return false;
  if (rawHeightMeters >= corridor.bankHeightMeters) return false;
  if (corridor.westShoreXMeters && x <= corridor.westShoreXMeters(z)) return false;
  if (corridor.eastShoreXMeters && x >= corridor.eastShoreXMeters(z)) return false;
  return true;
}

/** Bridge deck corridor: cap DSM vertices near a deck centreline. */
export interface DeckCorridor {
  readonly axMeters: number;
  readonly azMeters: number;
  readonly bxMeters: number;
  readonly bzMeters: number;
  readonly halfWidthMeters: number;
  readonly blendMeters: number;
  readonly maxHeightMeters: number;
}

/** Terrain height capped under a bridge deck corridor (blended edge). */
export function deckCorridorCappedHeight(x: number, z: number, height: number, corridor: DeckCorridor): number {
  const abx = corridor.bxMeters - corridor.axMeters;
  const abz = corridor.bzMeters - corridor.azMeters;
  const lengthSq = abx * abx + abz * abz;
  const t =
    lengthSq === 0
      ? 0
      : Math.min(1, Math.max(0, ((x - corridor.axMeters) * abx + (z - corridor.azMeters) * abz) / lengthSq));
  const px = corridor.axMeters + abx * t;
  const pz = corridor.azMeters + abz * t;
  const distance = Math.hypot(x - px, z - pz);
  if (distance >= corridor.halfWidthMeters + corridor.blendMeters) return height;
  const capped = Math.min(height, corridor.maxHeightMeters);
  if (distance <= corridor.halfWidthMeters) return capped;
  const k = (distance - corridor.halfWidthMeters) / corridor.blendMeters;
  const blend = k * k * (3 - 2 * k);
  return capped + (height - capped) * blend;
}

export function buildTerrainMesh(
  scope: ResourceScope,
  terrain: TerrainProvider,
  material: THREE.Material,
  riverCorridor?: RiverCorridor,
  deckCorridors?: readonly DeckCorridor[],
  flattenElevation?: (x: number, z: number, height: number) => number
): { mesh: THREE.Mesh; sizeXMeters: number; sizeZMeters: number; segmentsX: number; segmentsZ: number } {
  const isDem = terrain.metadata.isGeographic;
  const spanX = terrain.coverage.maxXMeters - terrain.coverage.minXMeters;
  const spanZ = terrain.coverage.maxZMeters - terrain.coverage.minZMeters;
  const sizeXMeters = isDem ? spanX : SYNTHETIC_TERRAIN_SIZE_METERS;
  const sizeZMeters = isDem ? spanZ : SYNTHETIC_TERRAIN_SIZE_METERS;
  const segmentsX = isDem ? Math.max(1, (terrain.metadata.widthCells ?? 2) - 1) : SYNTHETIC_TERRAIN_SEGMENTS;
  const segmentsZ = isDem ? Math.max(1, (terrain.metadata.heightCells ?? 2) - 1) : SYNTHETIC_TERRAIN_SEGMENTS;
  const centreX = (terrain.coverage.minXMeters + terrain.coverage.maxXMeters) / 2;
  const centreZ = (terrain.coverage.minZMeters + terrain.coverage.maxZMeters) / 2;

  const terrainGeo = scope.own(new THREE.PlaneGeometry(sizeXMeters, sizeZMeters, segmentsX, segmentsZ));
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  const heights: number[] = new Array(posAttr.count);
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i) + centreX;
    const vz = posAttr.getZ(i) + centreZ;
    const vy = requireElevation(terrain.sampleElevation(vx, vz), vx, vz);
    heights[i] = vy;
    let meshY = vy;
    // Route corridor flattening (Han-Bach Dang-Dragon): terrain under
    // the traversable route follows the designed profile so DSM noise
    // cannot poke through road/promenade ribbons.
    if (flattenElevation) meshY = flattenElevation(vx, vz, meshY);
    if (deckCorridors) {
      for (const corridor of deckCorridors) meshY = deckCorridorCappedHeight(vx, vz, meshY, corridor);
    }
    // River-channel carve LAST (see RiverCorridor shore note): the
    // previous carve-then-flatten order let the route profile raise
    // channel vertices east of the Bach Dang railing back to 5.1 m,
    // a grass levee standing in the river. Shore-aware carving keeps
    // the promenade (west of the west shore) at street level.
    if (isRiverChannelVertex(vx, vz, vy, riverCorridor)) meshY = -0.6;
    posAttr.setY(i, meshY);
    if (vy < minY) minY = vy;
    if (vy > maxY) maxY = vy;
  }

  const colors: number[] = [];
  const cGrassLight = new THREE.Color(0x4d8b31);
  const cGrassLush = new THREE.Color(0x3b7523);
  const cPathDirt = new THREE.Color(0x948268);
  const cRockSlope = new THREE.Color(0x64748b);
  // Han River / sea cells: sky-reflective BLUE-green water (blue
  // channel above red, owner QA 2026-12-30: the previous 0x74a39a
  // multiplied by the grass texture in scene.ts read as a flat
  // green grid; scene.ts no longer maps grass over the DEM and the
  // base tint itself is now unmistakably water). DEM lowland is
  // mostly built-up city, so its tint is muted urban grey-tan with
  // only a hint of green, never lawn.
  const cWater = new THREE.Color(0x2e7f8c);
  const cUrbanLowland = new THREE.Color(0x8b8d7d);
  const cUrbanGreen = new THREE.Color(0x6d7f60);
  // Muted wet-stone, not beach sand: the <=0.6 m band is mostly
  // riverbank/embankment in the city window (v4 owner report:
  // tan strip below the Han River read as land in the river).
  const cSand = new THREE.Color(0x6f7d7a);
  const tempColor = new THREE.Color();
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i) + centreX;
    const vz = posAttr.getZ(i) + centreZ;
    const vy = heights[i]!;
    const carved = isRiverChannelVertex(vx, vz, vy, riverCorridor);
    const underDeck =
      deckCorridors?.some((corridor) => {
        const abx = corridor.bxMeters - corridor.axMeters;
        const abz = corridor.bzMeters - corridor.azMeters;
        const lengthSq = abx * abx + abz * abz;
        const t =
          lengthSq === 0
            ? 0
            : Math.min(1, Math.max(0, ((vx - corridor.axMeters) * abx + (vz - corridor.azMeters) * abz) / lengthSq));
        return (
          Math.hypot(vx - (corridor.axMeters + abx * t), vz - (corridor.azMeters + abz * t)) <= corridor.halfWidthMeters
        );
      }) ?? false;
    const nearQuayWall =
      isDem &&
      riverCorridor !== undefined &&
      vz >= riverCorridor.minZMeters &&
      vz <= riverCorridor.maxZMeters &&
      ((riverCorridor.westShoreXMeters !== undefined &&
        vx >= riverCorridor.westShoreXMeters(vz) - 7 &&
        vx <= riverCorridor.westShoreXMeters(vz) + 2) ||
        (riverCorridor.eastShoreXMeters !== undefined &&
          vx >= riverCorridor.eastShoreXMeters(vz) - 2 &&
          vx <= riverCorridor.eastShoreXMeters(vz) + 7));
    if (isDem && underDeck) {
      // Asphalt-grey under decks/roads: never grass-green on carriageway.
      tempColor.setHex(0x5b6066);
    } else if (nearQuayWall && !carved) {
      // Paved quay/embankment band along both shores: concrete, so
      // the bank slope can never read as a grass levee (2026-12-30).
      tempColor.setHex(0x969da0);
    } else if (isDem && (carved || vy <= 0.35)) {
      // Copernicus GLO-30 marks sea/river cells as exactly 0 m: render them
      // as water instead of green plain (My Khe / Han river, QA 2026-12-28).
      tempColor.copy(cWater);
    } else if (isDem && vy <= 0.6) {
      tempColor.copy(cSand);
    } else if (isDem) {
      // Hypsometric tint: lowland green, higher ground trending to rock.
      const t = maxY > minY ? (vy - minY) / (maxY - minY) : 0;
      const noiseMix = (Math.sin(vx * 0.14) * Math.cos(vz * 0.14) + 1) * 0.5;
      if (t < 0.4) {
        tempColor.copy(cUrbanLowland).lerp(cUrbanGreen, t / 0.4);
      } else if (t < 0.8) {
        tempColor.copy(cUrbanGreen).lerp(cRockSlope, ((t - 0.4) / 0.4) * 0.7);
      } else {
        tempColor.copy(cRockSlope);
      }
      tempColor.lerp(cUrbanGreen, noiseMix * 0.12);
    } else {
      const pathCenterX = Math.sin(vz * 0.08) * 3.5;
      const distToPath = Math.abs(vx - pathCenterX);
      const distFromOrigin = Math.hypot(vx, vz);
      if (distFromOrigin < 4.5) {
        tempColor.copy(cPathDirt).lerp(cRockSlope, 0.45);
      } else if (distToPath < 2.1 && Math.abs(vz) < 58) {
        const pathBlend = THREE.MathUtils.smoothstep(distToPath, 1.1, 2.1);
        tempColor.copy(cPathDirt).lerp(cGrassLight, pathBlend);
      } else if (vy > 1.35) {
        const rockBlend = THREE.MathUtils.clamp((vy - 1.35) / 1.8, 0, 0.85);
        tempColor.copy(cGrassLush).lerp(cRockSlope, rockBlend);
      } else {
        const noiseMix = (Math.sin(vx * 0.14) * Math.cos(vz * 0.14) + 1) * 0.5;
        tempColor.copy(cGrassLight).lerp(cGrassLush, noiseMix);
      }
    }
    colors.push(tempColor.r, tempColor.g, tempColor.b);
  }

  terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMesh = new THREE.Mesh(terrainGeo, material);
  terrainMesh.position.set(centreX, 0, centreZ);
  terrainMesh.receiveShadow = true;
  return { mesh: terrainMesh, sizeXMeters, sizeZMeters, segmentsX, segmentsZ };
}
