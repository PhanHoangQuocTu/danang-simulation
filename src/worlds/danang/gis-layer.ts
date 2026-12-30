import * as THREE from 'three';
import type { ResourceScope } from '@/engine/core/resources';
import type { TerrainProvider } from '@/engine/terrain/type';
import {
  bridgeDeckProfile,
  buildBridgeDeckGeometry,
  buildBridgePiers,
  buildBridgeStructure,
  buildHanSwingAssemblyGeometry,
  DRAGON_BRIDGE_SPEC,
  HAN_BRIDGE_SPEC,
  hanBarrierAnchors,
  hanSwingPivot,
  type BridgeDeckSurface,
  type BridgeStyleOptions,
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
import {
  buildBachDangSegment,
  HAN_RIVER_WATER,
  selectBachDangFrontage,
  selectEastBankWaterfront,
  selectNamedBachDangHotels,
  type BachDangSegmentResult,
} from './bach-dang';
import type { DanangGisData } from './data-assets';
import { buildTrafficSystem, type TrafficSystem } from './traffic-scene';
import { buildEastBank } from './east-bank';
import { bachDangCentreline, BACH_DANG_LEVEL_Y } from './bach-dang';
import { buildRouteCompletion } from './route';
import type { StaticCollider } from '@/engine/character/colliders';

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
 * known/estimated heights extrude with procedural window bands. The
 * one documented exception is the Bach Dang entry segment
 * (`bach-dang.ts`): its west-frontage buildings extrude at a
 * deterministic visual-estimate height when OSM has none, labelled
 * in diagnostics, so the default entry reads as a real street.
 *
 * Ownership: every geometry and material is registered on the caller's
 * `ResourceScope` before it is attached, so runtime disposal frees the
 * layer exactly once. The generic layer builds at most 7 meshes
 * (roads, junction discs, bridge decks+piers, bridge structures,
 * extruded buildings, footprint-only buildings, footprint outlines);
 * the Bach Dang segment adds a fixed merged/instanced set on top, so
 * the GIS layer costs a fixed number of draw calls, not one per
 * feature.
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
  /**
   * Detailed Bach Dang entry segment (2026-12-28), or null when the
   * Bach Dang centreline is absent from the dataset. Its frontage
   * buildings are counted in extrudedBuildings; the subset extruded
   * at the documented visual-estimate height is reported separately
   * so GIS-07 stays honest about the one exception to the flat
   * unknown-height rule.
   */
  readonly bachDang: BachDangSegmentResult | null;
  /** Moving ambient traffic on real centrelines, or null without routes. */
  readonly traffic: TrafficSystem | null;
  /**
   * Night LED materials (2026-12-29): Dragon Bridge body and Han
   * River Bridge pylon/cables get their own emissive materials so
   * the runtime can cycle colours after dark like the real ~2,500
   * LED installation; reflection streaks tint the river below.
   */
  readonly bridgeNight: {
    readonly dragonMaterial: THREE.MeshStandardMaterial | null;
    readonly hanMaterial: THREE.MeshStandardMaterial | null;
    readonly dragonReflection: THREE.MeshBasicMaterial | null;
    readonly hanReflection: THREE.MeshBasicMaterial | null;
    /** Dragon head mouth world position (fire/water show origin). */
    readonly dragonHead: { x: number; y: number; z: number } | null;
    /** Han Bridge swing assembly group (deck+pylon+cables, rotates as one). */
    readonly hanSwing: THREE.Group | null;
    /** Group rotation.y when the swing span is closed (aligned). */
    readonly hanSwingBaseRotationY: number;
    /** Swing pivot world position + deck elevation (player carry). */
    readonly hanSwingPivot: { x: number; z: number; deckY: number } | null;
    /** Barrier arm groups at both swing ends (runtime raises/lowers). */
    readonly hanBarriers: readonly THREE.Group[];
  };
  /** Walkable bridge deck surfaces (character grounding on decks). */
  readonly bridgeDeckSurfaces: readonly BridgeDeckSurface[];
  /** East-bank Love Bridge / Marina ship / carp-dragon statue. */
  readonly eastBank: import('./east-bank').EastBankResult | null;
  /** Han-Bach Dang-Dragon route railing colliders (north stretch). */
  readonly routeColliders: readonly import('@/engine/character/colliders').StaticCollider[];
  /** Bach Dang underpass (ham chui) wall colliders. */
  readonly underpassColliders: readonly import('@/engine/character/colliders').StaticCollider[];
}

function triangleCount(geometry: THREE.BufferGeometry): number {
  return (geometry.index?.count ?? geometry.attributes.position!.count) / 3;
}

export function buildGisLayer(scope: ResourceScope, terrain: TerrainProvider, data: DanangGisData): GisLayerResult {
  const roads = decodeGisRoads(data.asset);
  const buildings = decodeGisBuildings(data.asset);
  const normalized = normalizeGisFeatures(data.asset.datasetId, data.asset.sourceId, roads, buildings);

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
  const structureGeometries: { geometry: THREE.BufferGeometry; style: string | undefined }[] = [];
  const iconicBridges: string[] = [];

  // Iconic structures go on the longest bridge run of each named
  // bridge (parallel carriageways would otherwise double the tower).
  const iconicRunByName = new Map<string, number>();
  for (const iconic of data.iconicBridges) {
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

  // Flat iconic deck elevations (owner report 2026-12-29: Han deck
  // wavy, dragon body sine): constant deck + gentle approach ramps.
  const dragonDeckY = HAN_RIVER_WATER.levelMeters + DRAGON_BRIDGE_SPEC.navigationClearanceMeters;
  const hanDeckY = HAN_RIVER_WATER.levelMeters + 11; // above east-bank DSM terrain
  // Han Bridge OSM runs west-to-east: approach / movable swing /
  // approach (153 + 123 + 219 m in the dataset, spec 487.7 m total
  // with a 122.7 m swing span). Roles drive deck/piers/structure;
  // the pivot sits at the movable run's midpoint, which is NOT the
  // combined-profile midpoint (asymmetric approaches).
  const hanRuns = normalized.roads
    .filter((road) => road.bridge && road.name === 'Cầu Sông Hàn')
    .map((road) => {
      let length = 0;
      for (let i = 1; i < road.points.length; i++) {
        length += Math.hypot(road.points[i]!.x - road.points[i - 1]!.x, road.points[i]!.z - road.points[i - 1]!.z);
      }
      const midX = road.points.reduce((sum, point) => sum + point.x, 0) / road.points.length;
      return { road, length, midX };
    })
    .sort((a, b) => a.midX - b.midX);
  const hanRoleByOsmId = new Map<number, NonNullable<BridgeStyleOptions['hanRole']>>();
  hanRuns.forEach((entry, index) => {
    let role: NonNullable<BridgeStyleOptions['hanRole']> = 'approach-east';
    if (hanRuns.length === 3 && index === 1) role = 'swing';
    else if (index === 0) role = 'approach-west';
    hanRoleByOsmId.set(entry.road.osmId, role);
  });
  const hanWestLength = hanRuns[0]?.length ?? 0;
  const hanPivotDistance = hanWestLength + HAN_BRIDGE_SPEC.swingSpanMeters / 2;
  const bridgeDeckSurfaces: BridgeDeckSurface[] = [];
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
    const layer = data.bridgeLayers[road.osmId] ?? 1;
    const iconicEntry = data.iconicBridges.find((entry) => entry.name === road.name);
    // Dragon Bridge deck sits at the published 7 m navigation
    // clearance above the river surface (fidelity v3 spec), not the
    // generic length-based clearance estimate.
    const hanRole = iconicEntry?.style === 'han' ? hanRoleByOsmId.get(road.osmId) : undefined;
    const profileOptions =
      iconicEntry?.style === 'dragon'
        ? { targetDeckYMeters: dragonDeckY, flatDeck: true }
        : {
            targetDeckYMeters: hanDeckY,
            flatDeck: true,
            // Approach runs meet the swing deck flush; only the bank
            // end ramps down to the terrain.
            startDeckYMeters: hanRole === 'approach-east' || hanRole === 'swing' ? hanDeckY : undefined,
            endDeckYMeters: hanRole === 'approach-west' || hanRole === 'swing' ? hanDeckY : undefined,
          };
    const profile = bridgeDeckProfile(
      road,
      layer,
      sampleElevation,
      iconicEntry?.style === 'dragon' || iconicEntry?.style === 'han' ? profileOptions : {}
    );
    if (profile === null) {
      skippedRoads++;
      continue;
    }
    bridgeRuns++;
    bridgeDeckSurfaces.push({
      points: profile.points,
      halfWidthMeters: iconicEntry?.style === 'han' ? HAN_BRIDGE_SPEC.widthMeters / 2 : road.widthMeters / 2,
    });
    const style: BridgeStyleOptions =
      iconicEntry?.style !== undefined
        ? {
            variant: iconicEntry.style,
            lateralOffsetMeters: iconicEntry.structureLateralOffsetMeters ?? 0,
            hanRole: iconicEntry.style === 'han' ? hanRoleByOsmId.get(road.osmId) : undefined,
            hanPivotDistanceMeters: iconicEntry.style === 'han' ? hanPivotDistance : undefined,
          }
        : {};
    const deck = buildBridgeDeckGeometry(road, profile, style);
    if (deck !== null) bridgeGeometries.push(deck);
    // Dragon Bridge has two parallel carriageway runs: one pier row
    // under the median reads correctly; two rows read as a forest of
    // white blocks. Other bridges keep piers on every run.
    const skipPiers = iconicEntry?.style === 'dragon' && iconicRunByName.get(iconicEntry.name) !== road.osmId;
    if (!skipPiers) {
      const piers = buildBridgePiers(road, profile, style);
      bridgePiers += piers.piers;
      if (piers.geometry !== null) bridgeGeometries.push(piers.geometry);
    }
    const iconic =
      iconicEntry !== undefined && iconicRunByName.get(iconicEntry.name) === road.osmId ? iconicEntry : undefined;
    if (iconic !== undefined) {
      // Han River Bridge is three collinear OSM runs: build its
      // structure on a combined profile so the A-pylon stands
      // mid-river. Other iconic bridges use their longest run.
      let structureRoad = road;
      let structureProfile = profile;
      if (iconic.combineRuns === true) {
        const points = normalized.roads
          .filter((candidate) => candidate.bridge && candidate.name === iconic.name)
          .flatMap((candidate) => candidate.points)
          .sort((a, b) => a.x - b.x)
          .filter(
            (point, index, all) =>
              index === 0 || Math.hypot(point.x - all[index - 1]!.x, point.z - all[index - 1]!.z) > 4
          );
        if (points.length >= 2) {
          structureRoad = { ...road, points };
          structureProfile =
            bridgeDeckProfile(structureRoad, layer, sampleElevation, {
              targetDeckYMeters: hanDeckY,
              flatDeck: true,
            }) ?? profile;
        }
      }
      const structure = buildBridgeStructure(iconic.structure, structureRoad, structureProfile, iconic.accent, style);
      if (structure !== null) {
        structureGeometries.push({ geometry: structure, style: iconic.style });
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
  // Dragon / Han structures get dedicated emissive materials for the
  // night LED colour cycle; other iconic bridges keep the shared one.
  const dragonMaterial = scope.own(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.5,
      metalness: 0.25,
      emissive: 0xf5b921,
      emissiveIntensity: 0,
    })
  );
  const hanMaterial = scope.own(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.5,
      metalness: 0.25,
      emissive: 0x38bdf8,
      emissiveIntensity: 0,
    })
  );
  let hasDragon = false;
  let hasHan = false;
  for (const entry of structureGeometries) {
    bridgeStructureTriangles += triangleCount(entry.geometry);
    const owned = scope.own(entry.geometry);
    let material = bridgeMaterial;
    if (entry.style === 'dragon') material = dragonMaterial;
    // Han static structure (pier/lamps/flags) keeps the shared
    // material; only the rotating swing assembly carries the night
    // LED emissive material.
    if (entry.style === 'dragon') hasDragon = true;
    if (entry.style === 'han') hasHan = true;
    const mesh = new THREE.Mesh(owned, material);
    mesh.castShadow = true;
    mesh.name = `gis-bridge-structure-${entry.style ?? 'generic'}`;
    group.add(mesh);
  }
  // Night reflection streaks on the river under each lit bridge:
  // additive translucent planes just above the water surface, colour
  // synced to the bridge LED cycle by the runtime (opacity 0 by day).
  const reflectionMaterial = () =>
    scope.own(
      new THREE.MeshBasicMaterial({
        color: 0xf5b921,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
  const dragonReflection = hasDragon ? reflectionMaterial() : null;
  const hanReflection = hasHan ? reflectionMaterial() : null;
  const addReflection = (name: string, material: THREE.MeshBasicMaterial | null, width: number) => {
    if (!material) return;
    const runs = normalized.roads.filter((road) => road.bridge && road.name === name);
    const points = runs.flatMap((road) => road.points);
    if (points.length === 0) return;
    const xs = points.map((point) => point.x);
    const zs = points.map((point) => point.z);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const midZ = zs.reduce((sum, z) => sum + z, 0) / zs.length;
    const geometry = scope.own(new THREE.PlaneGeometry(Math.max(60, maxX - minX), width));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set((minX + maxX) / 2, HAN_RIVER_WATER.levelMeters + 0.12, midZ);
    mesh.name = `night-reflection-${name}`;
    group.add(mesh);
  };
  addReflection('Cầu Rồng', dragonReflection, 46);
  addReflection('Cầu Sông Hàn', hanReflection, 38);

  // Bach Dang frontage buildings are built by the detailed segment
  // builder (extruded, with the documented height estimate where OSM
  // has none); skip them here so they are never drawn twice.
  // West frontage plus the named Bach Dang hotels north of the
  // segment (Hilton / Courtyard / Luxury Hotel): all extrude + sign
  // in the segment builder at their real OSM footprints and are
  // excluded from the generic pass below, so nothing draws twice
  // and GIS-07 counts stay exact.
  const frontageBase = selectBachDangFrontage(normalized.buildings);
  const frontageIdsBase = new Set(frontageBase.map((building) => building.osmId));
  const frontage = [
    ...frontageBase,
    ...selectNamedBachDangHotels(normalized.buildings).filter((building) => !frontageIdsBase.has(building.osmId)),
  ];
  const eastBank = selectEastBankWaterfront(normalized.buildings);
  const frontageIds = new Set([...frontage, ...eastBank].map((building) => building.osmId));
  let skippedBuildings = 0;
  const extrudedGeometries: THREE.BufferGeometry[] = [];
  const footprintGeometries: THREE.BufferGeometry[] = [];
  const footprintOutlines: { building: GisBuilding; baseY: number }[] = [];
  for (const building of normalized.buildings) {
    if (frontageIds.has(building.osmId)) continue;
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

  const bachDang = buildBachDangSegment(scope, normalized.roads, frontage, eastBank, sampleElevation);
  if (bachDang !== null) group.add(bachDang.group);

  const routeCompletion = buildRouteCompletion(scope);
  group.add(routeCompletion.group);

  const traffic = buildTrafficSystem(scope, normalized.roads, sampleElevation);
  if (traffic !== null) group.add(traffic.group);

  const eastBankScene = buildEastBank(scope, sampleElevation);
  group.add(eastBankScene.group);

  // Bach Dang underpass (ham chui) under the Dragon Bridge west
  // approach: Bach Dang road + promenade pass beneath the approach
  // deck. Concrete portal + dark interior + sign + interior lights;
  // position from the OSM Bach Dang centreline at the bridge
  // junction, dimensions approximate/documented.
  const underpassColliders: StaticCollider[] = [];
  {
    const centreline = bachDangCentreline(normalized.roads);
    const junction = centreline.reduce(
      (best, sample) => (Math.abs(sample.z + 752) < Math.abs(best.z + 752) ? sample : best),
      centreline[0] ?? { x: 2346, z: -752, dx: 0, dz: -1, distance: 0 }
    );
    const concrete = scope.own(new THREE.MeshStandardMaterial({ color: 0x9aa0a3, roughness: 0.9 }));
    const dark = scope.own(new THREE.MeshStandardMaterial({ color: 0x14171a, roughness: 1 }));
    const baseY = BACH_DANG_LEVEL_Y + 0.18;
    const portal = new THREE.Group();
    portal.name = 'bach-dang-underpass';
    const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material) => {
      const mesh = new THREE.Mesh(scope.own(new THREE.BoxGeometry(w, h, d)), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      portal.add(mesh);
      return mesh;
    };
    // Side walls (west of road, east of promenade) + lintel slab the
    // approach deck rests on; opening spans road + promenade.
    addBox(2.2, 6.4, 26, junction.x - 13.5, baseY + 3.2, junction.z, concrete);
    addBox(2.2, 6.4, 26, junction.x + 25.5, baseY + 3.2, junction.z, concrete);
    addBox(42, 2.6, 26, junction.x + 6, baseY + 7.6, junction.z, concrete);
    // Dark tunnel interior back/side shading + ceiling lights.
    addBox(38, 6.2, 0.4, junction.x + 6, baseY + 3.1, junction.z - 12.6, dark);
    const lightMaterial = scope.own(
      new THREE.MeshStandardMaterial({ color: 0xfff2c4, emissive: 0xffd27a, emissiveIntensity: 1.6 })
    );
    for (let i = 0; i < 5; i++) {
      addBox(1.6, 0.12, 0.5, junction.x - 6 + i * 6, baseY + 6.25, junction.z, lightMaterial);
    }
    // Portal sign.
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0b4ea2';
      ctx.fillRect(0, 0, 512, 96);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 44px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('HẦM ĐI BỘ BẠCH ĐẰNG', 256, 62);
    }
    const signTexture = scope.own(new THREE.CanvasTexture(canvas));
    const sign = new THREE.Mesh(
      scope.own(new THREE.PlaneGeometry(11, 2.05)),
      scope.own(new THREE.MeshStandardMaterial({ map: signTexture, roughness: 0.6 }))
    );
    sign.position.set(junction.x + 6, baseY + 7.6, junction.z + 13.15);
    portal.add(sign);
    group.add(portal);
    underpassColliders.push(
      {
        kind: 'segment',
        ax: junction.x - 13.5,
        az: junction.z - 13,
        bx: junction.x - 13.5,
        bz: junction.z + 13,
        radius: 1.1,
      },
      {
        kind: 'segment',
        ax: junction.x + 25.5,
        az: junction.z - 13,
        bx: junction.x + 25.5,
        bz: junction.z + 13,
        radius: 1.1,
      }
    );
  }
  // Han Bridge swing assembly (rebuild 2026-12-29): the WHOLE
  // central span — 122.7 m deck at spec 12.9 m width, blue A-pylon,
  // red stay cables, crown, lamps, flags, turntable — is one group
  // pivoting on the circular pier axis, like the real bridge.
  // Runtime rotates it per han-bridge.ts schedule (weekend 23:00 /
  // weekday 01:00, ?show=swing / ?swing=0..1 QA overrides) and
  // carries a player standing on the span. Barrier arms at both
  // ends lower while the span is closed to traffic.
  let hanSwing: THREE.Group | null = null;
  let hanSwingBaseRotationY = 0;
  let hanSwingPivotWorld: { x: number; z: number; deckY: number } | null = null;
  const hanBarriers: THREE.Group[] = [];
  {
    const points = hanRuns
      .flatMap((entry) => entry.road.points)
      .sort((a, b) => a.x - b.x)
      .filter(
        (point, index, all) => index === 0 || Math.hypot(point.x - all[index - 1]!.x, point.z - all[index - 1]!.z) > 4
      );
    const combinedRoad = hanRuns[0] ? { ...hanRuns[0].road, points } : null;
    const combinedProfile = combinedRoad
      ? bridgeDeckProfile(combinedRoad, 1, sampleElevation, { targetDeckYMeters: hanDeckY, flatDeck: true })
      : null;
    if (combinedProfile !== null) {
      const pivot = hanSwingPivot(combinedProfile, hanPivotDistance);
      hanSwingPivotWorld = { x: pivot.x, z: pivot.z, deckY: pivot.deckY };
      // Local +X (east along deck) onto the OSM heading.
      hanSwingBaseRotationY = Math.atan2(-pivot.dz, pivot.dx);
      hanSwing = new THREE.Group();
      hanSwing.name = 'han-bridge-swing-span';
      hanSwing.position.set(pivot.x, pivot.deckY, pivot.z);
      hanSwing.rotation.y = hanSwingBaseRotationY;
      const assembly = new THREE.Mesh(scope.own(buildHanSwingAssemblyGeometry()), hanMaterial);
      assembly.castShadow = true;
      assembly.receiveShadow = true;
      assembly.name = 'han-bridge-swing-assembly';
      hanSwing.add(assembly);
      group.add(hanSwing);
      // Barrier arms: striped red/white, pivoting at the posts the
      // static structure built; runtime sets the lift angle.
      const armRed = scope.own(new THREE.MeshStandardMaterial({ color: 0xc62828, roughness: 0.6 }));
      const armWhite = scope.own(new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.6 }));
      for (const anchor of hanBarrierAnchors(combinedProfile, hanPivotDistance)) {
        const arm = new THREE.Group();
        arm.name = 'han-bridge-barrier-arm';
        arm.position.set(anchor.x, anchor.deckY + 1.05, anchor.z);
        // Arm reaches from the sidewalk post toward the centreline.
        const armDirX = anchor.dz * anchor.side;
        const armDirZ = -anchor.dx * anchor.side;
        arm.rotation.y = Math.atan2(-armDirZ, armDirX);
        for (let segment = 0; segment < 4; segment++) {
          const part = new THREE.Mesh(
            scope.own(new THREE.BoxGeometry(1.55, 0.16, 0.3)),
            segment % 2 === 0 ? armRed : armWhite
          );
          part.position.set(0.85 + segment * 1.55, 0, 0);
          part.castShadow = true;
          arm.add(part);
        }
        arm.rotation.z = 1.25; // raised while traffic flows
        group.add(arm);
        hanBarriers.push(arm);
      }
    }
  }
  const dragonPoints = normalized.roads
    .filter((road) => road.bridge && road.name === 'Cầu Rồng')
    .flatMap((road) => road.points);
  const dragonHeadPoint =
    dragonPoints.length > 0 ? dragonPoints.reduce((best, point) => (point.x > best.x ? point : best)) : null;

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
    iconicBridges: data.iconicBridges.map((entry) => entry.name).filter((name) => iconicBridges.includes(name)),
    extrudedBuildings:
      extrudedGeometries.length + (bachDang?.frontageBuildings ?? 0) + (bachDang?.eastBankBuildings ?? 0),
    footprintBuildings: footprintGeometries.length,
    bachDang,
    traffic,
    bridgeDeckSurfaces,
    bridgeNight: {
      dragonMaterial: hasDragon ? dragonMaterial : null,
      hanMaterial: hasHan ? hanMaterial : null,
      dragonReflection,
      hanReflection,
      dragonHead: dragonHeadPoint
        ? { x: dragonHeadPoint.x, y: HAN_RIVER_WATER.levelMeters + 7 + 23, z: dragonHeadPoint.z }
        : null,
      hanSwing,
      hanSwingBaseRotationY,
      hanSwingPivot: hanSwingPivotWorld,
      hanBarriers,
    },
    eastBank: eastBankScene,
    underpassColliders,
    routeColliders: routeCompletion.colliders,
  };
}
