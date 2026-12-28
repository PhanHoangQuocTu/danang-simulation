import * as THREE from 'three';
import type { ResourceScope } from '@/engine/core/resources';
import type { TerrainProvider } from '@/engine/terrain/type';
import {
  bridgeDeckProfile,
  buildBridgeDeckGeometry,
  buildBridgePiers,
  buildBridgeStructure,
} from '@/engine/gis/bridge';
import { decodeGisBuildings, decodeGisRoads } from '@/engine/gis/decode';
import {
  buildBuildingGeometry,
  buildFootprintOutlines,
  buildJunctionDiscs,
  buildRoadRibbon,
  mergeGeometries,
} from '@/engine/gis/geometry';
import { normalizeGisFeatures, type NormalizedGis } from '@/engine/gis/normalize';
import type { GisBuilding } from '@/engine/gis/type';
import { DANANG_BRIDGE_LAYERS, DANANG_ICONIC_BRIDGES } from './data/danang-bridges';
import { danangGisPilotAsset } from './data/danang-gis-pilot';

/**
 * Real GIS layer for the Da Nang world (Phase 17 + bridge/building
 * readability pass 2026-12-28).
 *
 * Additive only: the Phase 1–10 synthetic content (plaza, platforms,
 * rocks, trees, bushes, grass, fixtures) is untouched by this layer.
 * There are no synthetic buildings or roads in the scene to hide — the
 * GIS layer adds real OSM roads and buildings on top of the DEM terrain
 * when `?terrain=dem&gis=real` is active. With any other combination the
 * layer is not built (see `gis-mode.ts`).
 *
 * Roads carrying a real OSM `bridge` tag are built as bridges (deck,
 * parapet, piers) instead of terrain-draped ribbons; the four iconic
 * Han River bridges also get the stylised structure family recorded
 * in their OSM `bridge:structure` tag (see `data/danang-bridges.ts`).
 * Deck clearance and structure dimensions are visual estimates, never
 * surveyed heights. Buildings keep the Phase 17 honesty rule:
 * unknown heights stay flat footprints (now coloured + outlined),
 * known/estimated heights extrude with procedural window bands.
 *
 * Ownership: every geometry and material is registered on the caller's
 * `ResourceScope` before it is attached, so runtime disposal frees the
 * layer exactly once. The layer builds at most 7 meshes (roads,
 * junction discs, bridge decks+piers, bridge structures, extruded
 * buildings, footprint-only buildings, footprint outlines), so the GIS
 * layer costs 7 draw calls, not one per feature.
 */
export interface GisLayerResult {
  readonly group: THREE.Group;
  readonly normalized: NormalizedGis;
  /** Road runs skipped because a draped elevation was missing (never invented). */
  readonly skippedRoads: number;
  /** Buildings skipped because a foundation elevation was missing. */
  readonly skippedBuildings: number;
  readonly roadTriangles: number;
  readonly buildingTriangles: number;
  readonly junctionTriangles: number;
  readonly footprintTriangles: number;
  /** Bridge deck + pier triangles (visual-estimate clearance). */
  readonly bridgeTriangles: number;
  /** Iconic bridge structure triangles (arch/towers/cables). */
  readonly bridgeStructureTriangles: number;
  /** Kept road runs carrying a real OSM bridge tag, built as bridges. */
  readonly bridgeRuns: number;
  /** Piers placed under bridge decks. */
  readonly bridgePiers: number;
  /** Iconic bridges whose OSM structure was built, by name. */
  readonly iconicBridges: readonly string[];
  /** Extruded buildings (known or estimated height). */
  readonly extrudedBuildings: number;
  /** Footprint-only buildings (unknown height). */
  readonly footprintBuildings: number;
}

function triangleCount(geometry: THREE.BufferGeometry): number {
  return (geometry.index?.count ?? geometry.attributes.position!.count) / 3;
}

export function buildGisLayer(scope: ResourceScope, terrain: TerrainProvider): GisLayerResult {
  const roads = decodeGisRoads(danangGisPilotAsset);
  const buildings = decodeGisBuildings(danangGisPilotAsset);
  const normalized = normalizeGisFeatures(
    danangGisPilotAsset.datasetId,
    danangGisPilotAsset.sourceId,
    roads,
    buildings
  );

  // GIS clip and DEM coverage share the same rectangle; clamping keeps
  // edge vertices on the edge cell instead of outside-coverage.
  const coverage = terrain.coverage;
  const sampleElevation = (x: number, z: number): number | null => {
    const cx = Math.min(Math.max(x, coverage.minXMeters), coverage.maxXMeters);
    const cz = Math.min(Math.max(z, coverage.minZMeters), coverage.maxZMeters);
    const sample = terrain.sampleElevation(cx, cz);
    return sample.status === 'ok' ? sample.elevationMeters : null;
  };

  const group = new THREE.Group();
  group.name = 'danang-gis-pilot';

  const roadMaterial = scope.own(new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.9, metalness: 0.0 }));
  const junctionMaterial = scope.own(
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.9, metalness: 0.0 })
  );
  const bridgeMaterial = scope.own(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 })
  );
  const buildingMaterial = scope.own(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 })
  );
  const footprintMaterial = scope.own(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0 })
  );
  const outlineMaterial = scope.own(new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.55 }));

  let skippedRoads = 0;
  let bridgeRuns = 0;
  let bridgePiers = 0;
  const ribbonGeometries: THREE.BufferGeometry[] = [];
  const bridgeGeometries: THREE.BufferGeometry[] = [];
  const structureGeometries: THREE.BufferGeometry[] = [];
  const iconicBridges: string[] = [];

  // Iconic structures go on the longest bridge run of each named
  // bridge (parallel carriageways would otherwise double the tower).
  const iconicRunByName = new Map<string, number>();
  for (const iconic of DANANG_ICONIC_BRIDGES) {
    let bestLength = -1;
    for (const road of normalized.roads) {
      if (!road.bridge || road.name !== iconic.name) continue;
      let length = 0;
      for (let i = 1; i < road.points.length; i++) {
        length += Math.hypot(road.points[i]!.x - road.points[i - 1]!.x, road.points[i]!.z - road.points[i - 1]!.z);
      }
      if (length > bestLength) {
        bestLength = length;
        iconicRunByName.set(iconic.name, road.osmId);
      }
    }
  }

  for (const road of normalized.roads) {
    if (!road.bridge) {
      const ribbon = buildRoadRibbon(road, sampleElevation);
      if (ribbon === null) {
        skippedRoads++;
        continue;
      }
      ribbonGeometries.push(ribbon);
      continue;
    }
    const layer = DANANG_BRIDGE_LAYERS[road.osmId] ?? 1;
    const profile = bridgeDeckProfile(road, layer, sampleElevation);
    if (profile === null) {
      skippedRoads++;
      continue;
    }
    bridgeRuns++;
    const deck = buildBridgeDeckGeometry(road, profile);
    if (deck !== null) bridgeGeometries.push(deck);
    const piers = buildBridgePiers(road, profile);
    bridgePiers += piers.piers;
    if (piers.geometry !== null) bridgeGeometries.push(piers.geometry);
    const iconic = DANANG_ICONIC_BRIDGES.find(
      (entry) => entry.name === road.name && iconicRunByName.get(entry.name) === road.osmId
    );
    if (iconic !== undefined) {
      const structure = buildBridgeStructure(iconic.structure, road, profile, iconic.accent);
      if (structure !== null) {
        structureGeometries.push(structure);
        iconicBridges.push(iconic.name);
      }
    }
  }

  let roadTriangles = 0;
  if (ribbonGeometries.length > 0) {
    const merged = scope.own(mergeGeometries(ribbonGeometries));
    for (const geometry of ribbonGeometries) geometry.dispose();
    roadTriangles = triangleCount(merged);
    const mesh = new THREE.Mesh(merged, roadMaterial);
    mesh.receiveShadow = true;
    mesh.name = 'gis-roads';
    group.add(mesh);
  }

  let junctionTriangles = 0;
  const discs = buildJunctionDiscs(normalized.junctions, sampleElevation);
  if (discs !== null) {
    const owned = scope.own(discs);
    junctionTriangles = triangleCount(owned);
    const mesh = new THREE.Mesh(owned, junctionMaterial);
    mesh.receiveShadow = true;
    mesh.name = 'gis-junctions';
    group.add(mesh);
  }

  let bridgeTriangles = 0;
  if (bridgeGeometries.length > 0) {
    const merged = scope.own(mergeGeometries(bridgeGeometries));
    for (const geometry of bridgeGeometries) geometry.dispose();
    bridgeTriangles = triangleCount(merged);
    const mesh = new THREE.Mesh(merged, bridgeMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'gis-bridges';
    group.add(mesh);
  }

  let bridgeStructureTriangles = 0;
  if (structureGeometries.length > 0) {
    const merged = scope.own(mergeGeometries(structureGeometries));
    for (const geometry of structureGeometries) geometry.dispose();
    bridgeStructureTriangles = triangleCount(merged);
    const mesh = new THREE.Mesh(merged, bridgeMaterial);
    mesh.castShadow = true;
    mesh.name = 'gis-bridge-structures';
    group.add(mesh);
  }

  let skippedBuildings = 0;
  const extrudedGeometries: THREE.BufferGeometry[] = [];
  const footprintGeometries: THREE.BufferGeometry[] = [];
  const footprintOutlines: { building: GisBuilding; baseY: number }[] = [];
  for (const building of normalized.buildings) {
    const built = buildBuildingGeometry(building, sampleElevation);
    if (built === null) {
      skippedBuildings++;
      continue;
    }
    if (built.extruded) {
      extrudedGeometries.push(built.geometry);
    } else {
      footprintGeometries.push(built.geometry);
      footprintOutlines.push({ building, baseY: built.baseY });
    }
  }
  let buildingTriangles = 0;
  if (extrudedGeometries.length > 0) {
    const merged = scope.own(mergeGeometries(extrudedGeometries));
    for (const geometry of extrudedGeometries) geometry.dispose();
    buildingTriangles = triangleCount(merged);
    const mesh = new THREE.Mesh(merged, buildingMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'gis-buildings';
    group.add(mesh);
  }
  let footprintTriangles = 0;
  if (footprintGeometries.length > 0) {
    const merged = scope.own(mergeGeometries(footprintGeometries));
    for (const geometry of footprintGeometries) geometry.dispose();
    footprintTriangles = triangleCount(merged);
    const mesh = new THREE.Mesh(merged, footprintMaterial);
    mesh.receiveShadow = true;
    mesh.name = 'gis-footprints';
    group.add(mesh);
  }
  const outlines = buildFootprintOutlines(footprintOutlines);
  if (outlines !== null) {
    const owned = scope.own(outlines);
    const lines = new THREE.LineSegments(owned, outlineMaterial);
    lines.name = 'gis-footprint-outlines';
    group.add(lines);
  }

  return {
    group,
    normalized,
    skippedRoads,
    skippedBuildings,
    roadTriangles,
    buildingTriangles,
    junctionTriangles,
    footprintTriangles,
    bridgeTriangles,
    bridgeStructureTriangles,
    bridgeRuns,
    bridgePiers,
    iconicBridges: DANANG_ICONIC_BRIDGES.map((entry) => entry.name).filter((name) => iconicBridges.includes(name)),
    extrudedBuildings: extrudedGeometries.length,
    footprintBuildings: footprintGeometries.length,
  };
}
