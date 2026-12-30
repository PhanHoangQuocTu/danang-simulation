import { describe, expect, it } from 'vitest';
import { MeshStandardMaterial } from 'three';
import { ResourceScope } from '@/engine/core/resources';
import { buildTerrainMesh, deckCorridorCappedHeight, isRiverChannelVertex } from '../terrain-mesh';
import { HAN_BRIDGE_DECK_CORRIDOR, HAN_RIVER_CORRIDOR } from '../bach-dang';
import { syntheticTerrainProvider } from '../zones/synthetic-terrain';
import { danangDemPilotGridInput } from '../data/danang-dem-pilot';
import { GridDemProvider } from '@/world-core/terrain/grid';
import { syntheticElevation } from '../zones/synthetic-terrain';

function vertexY(mesh: ReturnType<typeof buildTerrainMesh>['mesh'], index: number): number {
  return (mesh.geometry.attributes.position as { getY: (i: number) => number }).getY(index);
}

describe('Phase 16 terrain mesh from the active provider', () => {
  it('builds the synthetic 180 m / 128-segment mesh with provider elevations', () => {
    const scope = new ResourceScope();
    try {
      const { mesh, sizeXMeters, sizeZMeters, segmentsX, segmentsZ } = buildTerrainMesh(
        scope,
        syntheticTerrainProvider,
        scope.own(new MeshStandardMaterial())
      );
      expect(sizeXMeters).toBe(180);
      expect(sizeZMeters).toBe(180);
      expect(segmentsX).toBe(128);
      expect(segmentsZ).toBe(128);
      const positions = mesh.geometry.attributes.position;
      expect(positions.count).toBe(129 * 129);
      // Vertex at the centre of the plane is the synthetic spawn: Y = 0.
      const centreIndex = 64 * 129 + 64;
      expect(vertexY(mesh, centreIndex)).toBeCloseTo(syntheticElevation(0, 0), 6);
      // A vertex on the north-east rim follows the synthetic formula.
      const cornerIndex = 128 * 129 + 128;
      expect(vertexY(mesh, cornerIndex)).toBeCloseTo(syntheticElevation(90, 90), 4);
      expect(mesh.geometry.attributes.normal.count).toBe(129 * 129);
      expect(mesh.receiveShadow).toBe(true);
    } finally {
      scope.dispose();
    }
  });

  it('builds the DEM mesh from the real coverage grid: 7200 m, 239x239 segments, sampled heights', () => {
    const scope = new ResourceScope();
    try {
      const provider = new GridDemProvider(danangDemPilotGridInput());
      const { mesh, sizeXMeters, sizeZMeters, segmentsX, segmentsZ } = buildTerrainMesh(
        scope,
        provider,
        scope.own(new MeshStandardMaterial())
      );
      expect(sizeXMeters).toBe(7200);
      expect(sizeZMeters).toBe(7200);
      expect(segmentsX).toBe(239);
      expect(segmentsZ).toBe(239);
      const positions = mesh.geometry.attributes.position;
      expect(positions.count).toBe(240 * 240);
      // Vertex Y range matches the coverage stats (sea/river cells are
      // the source 0 m; bilinear resampling stays inside min/max).
      let min = Number.POSITIVE_INFINITY;
      let max = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < positions.count; i++) {
        const y = vertexY(mesh, i);
        if (!Number.isFinite(y)) throw new Error(`non-finite vertex Y at ${i}`);
        if (y < min) min = y;
        if (y > max) max = y;
      }
      expect(min).toBeGreaterThanOrEqual(0);
      expect(max).toBeLessThanOrEqual(25.4);
      // A centre vertex of the 239-segment / 7200 m grid: its Y is the
      // provider sample at that world position (coverage offset applied).
      const centreIndex = 120 * 240 + 120;
      const centreX = -1500 + 120 * (7200 / 239);
      const centreZ = -5100 + 120 * (7200 / 239);
      const centre = provider.sampleElevation(centreX, centreZ);
      expect(centre.status).toBe('ok');
      if (centre.status === 'ok') expect(vertexY(mesh, centreIndex)).toBeCloseTo(centre.elevationMeters, 4);
      // No vertical exaggeration: mesh Y equals sampled elevation.
      expect(mesh.position.y).toBe(0);
      // Water tinting (fidelity v4 2026-12-29): source 0 m cells
      // (sea + Han river) render sky-reflective water; the near-zero
      // shore band is muted wet stone, never beach-sand tan (owner
      // report: tan strip below the Han River read as land).
      const colors = mesh.geometry.attributes.color as unknown as {
        getX: (i: number) => number;
        getY: (i: number) => number;
        getZ: (i: number) => number;
      };
      let water = 0;
      let sand = 0;
      for (let i = 0; i < positions.count; i++) {
        const r = colors.getX(i);
        const g = colors.getY(i);
        const b = colors.getZ(i);
        // Blue-green water (2026-12-30): green AND blue above red,
        // never the old green-dominant tint that read as grass.
        if (g > r * 1.4 && b > r * 1.4) water += 1;
        if (r > 0.45 && g > 0.3 && r > b * 1.8) sand += 1;
      }
      expect(water).toBeGreaterThan(1000);
      expect(sand).toBe(0);
    } finally {
      scope.dispose();
    }
  });
});

describe('river channel carve vs route flattening (2026-12-30 levee)', () => {
  const corridor = {
    ...HAN_RIVER_CORRIDOR,
    westShoreXMeters: () => 2370,
    eastShoreXMeters: () => 2888,
  };

  it('carves only between the shores, never the promenade or east bank', () => {
    expect(isRiverChannelVertex(2600, -900, 0, corridor)).toBe(true); // channel
    expect(isRiverChannelVertex(2385, -900, 2, corridor)).toBe(true); // bank slope east of railing
    expect(isRiverChannelVertex(2360, -900, 5, corridor)).toBe(false); // promenade
    expect(isRiverChannelVertex(2900, -900, 5, corridor)).toBe(false); // east bank
    expect(isRiverChannelVertex(2600, -900, 9, corridor)).toBe(false); // above bank height
    expect(isRiverChannelVertex(2600, -300, 0, corridor)).toBe(false); // outside corridor z
  });

  it('flattening cannot raise channel vertices back into a levee', () => {
    const scope = new ResourceScope();
    try {
      const provider = new GridDemProvider(danangDemPilotGridInput());
      const { mesh } = buildTerrainMesh(
        scope,
        provider,
        scope.own(new MeshStandardMaterial()),
        corridor,
        undefined,
        // Route flattening to promenade level everywhere: the carve
        // must still win east of the west shore.
        () => 5.1
      );
      const positions = mesh.geometry.attributes.position as unknown as {
        count: number;
        getX: (i: number) => number;
        getY: (i: number) => number;
        getZ: (i: number) => number;
      };
      let channelVertices = 0;
      let promenadeVertices = 0;
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i) + mesh.position.x;
        const z = positions.getZ(i) + mesh.position.z;
        if (z < -1100 || z > -750) continue;
        const raw = provider.sampleElevation(x, z);
        if (x > 2400 && x < 2850 && raw.status === 'ok' && raw.elevationMeters < corridor.bankHeightMeters) {
          channelVertices++;
          expect(positions.getY(i)).toBeLessThan(0.18); // under water plane
        }
        if (x > 2335 && x < 2365) {
          promenadeVertices++;
          expect(positions.getY(i)).toBeCloseTo(5.1, 5); // street level kept
        }
      }
      expect(channelVertices).toBeGreaterThan(50);
      expect(promenadeVertices).toBeGreaterThan(5);
    } finally {
      scope.dispose();
    }
  });
});

describe('Han Bridge terrain carve (rebuild 2026-12-29)', () => {
  it('river corridor covers the Han Bridge latitude', () => {
    expect(HAN_RIVER_CORRIDOR.minZMeters).toBeLessThan(-1965);
    expect(HAN_RIVER_CORRIDOR.maxZMeters).toBeGreaterThan(-1965);
  });

  it('deck corridor caps DSM height under the approach deck, blends at edges', () => {
    const corridor = HAN_BRIDGE_DECK_CORRIDOR;
    // On the centreline east of the river corridor: capped below deck.
    expect(deckCorridorCappedHeight(2930, -2004, 9.5, corridor)).toBe(corridor.maxHeightMeters);
    expect(corridor.maxHeightMeters).toBeLessThan(11.18 - 1.6);
    // Far away: untouched.
    expect(deckCorridorCappedHeight(2930, -1800, 9.5, corridor)).toBe(9.5);
    // Low terrain stays low (cap only lowers).
    expect(deckCorridorCappedHeight(2700, -1973, 0, corridor)).toBe(0);
    // Blend band: between capped and raw.
    const blended = deckCorridorCappedHeight(
      2930,
      -2004 + corridor.halfWidthMeters + corridor.blendMeters / 2,
      9.5,
      corridor
    );
    expect(blended).toBeGreaterThan(corridor.maxHeightMeters);
    expect(blended).toBeLessThan(9.5);
  });
});
