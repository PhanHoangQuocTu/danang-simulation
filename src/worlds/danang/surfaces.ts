import { bridgeDeckHeightAt, HAN_BRIDGE_SPEC } from '@/engine/gis/bridge';
import { SurfaceResolver } from '@/engine/spatial/surface';
import type { TerrainProvider } from '@/engine/terrain/type';
import { bachDangGroundLiftMeters } from './bach-dang';
import type { GisLayerResult } from './gis-layer';
import { isInBachDangTunnel, tunnelGroundYAt } from './nga6';

export interface DaNangSurfaceOptions {
  readonly terrain: TerrainProvider;
  readonly gisLayer: GisLayerResult | null;
  readonly getHanSwingAngleRad: () => number;
}

/**
 * Builds the layered Da Nang `SurfaceResolver` (base DEM/synthetic terrain +
 * Bach Dang presentation lift + 3-lane underpass + bridge decks + rotating
 * Han swing span + east bank quay).
 */
export function createDaNangSurfaceResolver(options: DaNangSurfaceOptions): SurfaceResolver {
  const { terrain, gisLayer, getHanSwingAngleRad } = options;
  const resolver = new SurfaceResolver(terrain);

  resolver.registerLayer({
    id: 'danang:bach-dang-lift',
    priority: 10,
    kind: 'corridor',
    sample(query, baseTerrainY) {
      if (baseTerrainY === null) return null;
      const lift = bachDangGroundLiftMeters(query.x, query.z, baseTerrainY);
      if (lift === 0) return null;
      return {
        elevationMeters: baseTerrainY + lift,
        kind: 'corridor',
        mode: 'override',
      };
    },
  });

  resolver.registerLayer({
    id: 'danang:bach-dang-tunnel',
    priority: 20,
    kind: 'tunnel-floor',
    sample(query, baseTerrainY) {
      if (baseTerrainY === null || !isInBachDangTunnel(query.x, query.z)) return null;
      return {
        elevationMeters: tunnelGroundYAt(query.z, query.x),
        kind: 'tunnel-floor',
        mode: 'override',
      };
    },
  });

  if (gisLayer) {
    resolver.registerLayer({
      id: 'danang:bridge-decks',
      priority: 30,
      kind: 'bridge-deck',
      sample(query, baseTerrainY) {
        if (baseTerrainY === null || isInBachDangTunnel(query.x, query.z)) return null;
        const deckY = bridgeDeckHeightAt(gisLayer.bridgeDeckSurfaces, query.x, query.z);
        if (deckY === null) return null;
        return {
          elevationMeters: deckY,
          kind: 'bridge-deck',
          mode: 'raise',
        };
      },
    });

    resolver.registerLayer({
      id: 'danang:han-swing-deck',
      priority: 40,
      kind: 'bridge-deck',
      sample(query, baseTerrainY) {
        if (baseTerrainY === null || isInBachDangTunnel(query.x, query.z)) return null;
        const pivot = gisLayer.bridgeNight.hanSwingPivot;
        const angleRad = getHanSwingAngleRad();
        if (!pivot || angleRad === 0) return null;
        const theta = gisLayer.bridgeNight.hanSwingBaseRotationY + angleRad;
        const dx = query.x - pivot.x;
        const dz = query.z - pivot.z;
        const localX = dx * Math.cos(theta) - dz * Math.sin(theta);
        const localZ = dx * Math.sin(theta) + dz * Math.cos(theta);
        if (
          Math.abs(localX) > HAN_BRIDGE_SPEC.swingSpanMeters / 2 ||
          Math.abs(localZ) > HAN_BRIDGE_SPEC.widthMeters / 2
        ) {
          return null;
        }
        return {
          elevationMeters: pivot.deckY,
          kind: 'bridge-deck',
          mode: 'raise',
        };
      },
    });

    resolver.registerLayer({
      id: 'danang:east-bank',
      priority: 50,
      kind: 'corridor',
      sample(query, baseTerrainY) {
        if (baseTerrainY === null || isInBachDangTunnel(query.x, query.z)) return null;
        const eastY = gisLayer.eastBank?.groundYAt(query.x, query.z) ?? null;
        if (eastY === null) return null;
        return {
          elevationMeters: eastY,
          kind: 'corridor',
          mode: 'raise',
        };
      },
    });
  }

  return resolver;
}

/** Convenience elevation query returning `null` outside coverage or on NoData. */
export function sampleDaNangSurfaceHeight(
  resolver: SurfaceResolver,
  x: number,
  z: number,
  currentY = 0
): number | null {
  const resolved = resolver.resolve({ x, z, currentY, actorRadiusMeters: 0 });
  return resolved.status === 'ok' ? resolved.elevationMeters : null;
}

/**
 * Off-road detection for vehicles: paved corridors, tunnels, bridge decks and
 * east-bank decks resolve to non-terrain surface layers; raw DEM grass/soil
 * resolves as `'terrain'` (or outside coverage).
 */
export function isDaNangOffRoad(resolver: SurfaceResolver, terrain: TerrainProvider, x: number, z: number): boolean {
  if (!terrain.metadata.isGeographic) return false;
  const resolved = resolver.resolve({ x, z, currentY: 0, actorRadiusMeters: 0 });
  if (resolved.status !== 'ok') return true;
  if (resolved.kind !== 'terrain') return false;
  return true;
}
