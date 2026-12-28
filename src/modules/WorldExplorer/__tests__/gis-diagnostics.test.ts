import { describe, expect, it } from 'vitest';
import { ResourceScope } from '@/engine/core/resources';
import { danangDemPilotGridInput } from '@/worlds/danang/data/danang-dem-pilot';
import { GridDemProvider } from '@/world-core/terrain/grid';
import { buildGisLayer } from '@/worlds/danang/gis-layer';
import { runGisDiagnosticsSuite } from '../gis-diagnostics';
import { danangGisPilotAsset } from '@/worlds/danang/data/danang-gis-pilot';
import { DANANG_BRIDGE_LAYERS, DANANG_ICONIC_BRIDGES } from '@/worlds/danang/data/danang-bridges';

// Lazy-load architecture (2026-12-28): production passes loader data;
// tests assemble the same shape from static imports.
const gisData = {
  asset: danangGisPilotAsset,
  bridgeLayers: DANANG_BRIDGE_LAYERS,
  iconicBridges: DANANG_ICONIC_BRIDGES,
};

describe('GIS diagnostics', () => {
  it('passes all 8 checks when the layer is off, naming the mode', () => {
    const checks = runGisDiagnosticsSuite(null, 'off');
    expect(checks).toHaveLength(8);
    expect(checks.map((check) => check.id)).toEqual([
      'GIS-01',
      'GIS-02',
      'GIS-03',
      'GIS-04',
      'GIS-05',
      'GIS-06',
      'GIS-07',
      'GIS-08',
    ]);
    expect(checks.every((check) => check.passed)).toBe(true);
    expect(checks[0]!.details).toContain('GIS off');
  });

  it('fails GIS-01 when GIS was requested but the layer was not built', () => {
    const checks = runGisDiagnosticsSuite(null, 'real');
    expect(checks[0]!.passed).toBe(false);
    expect(checks[0]!.details).toContain('not built');
    expect(checks.slice(1).every((check) => check.passed)).toBe(true);
  });

  it('distinguishes loading and failed lazy-load states in GIS-01', () => {
    const loading = runGisDiagnosticsSuite(null, 'real', 'loading');
    expect(loading[0]!.passed).toBe(false);
    expect(loading[0]!.details).toContain('still loading');
    const failed = runGisDiagnosticsSuite(null, 'real', 'error');
    expect(failed[0]!.passed).toBe(false);
    expect(failed[0]!.details).toContain('failed to load');
    expect(failed[0]!.details).toContain('synthetic fallback');
  });

  it('passes all 8 checks for the real pilot layer and names the dataset', () => {
    const scope = new ResourceScope();
    const terrain = new GridDemProvider(danangDemPilotGridInput());
    const layer = buildGisLayer(scope, terrain, gisData);
    const checks = runGisDiagnosticsSuite(layer, 'real');
    expect(checks).toHaveLength(8);
    expect(checks.every((check) => check.passed)).toBe(true);
    expect(checks[0]!.details).toContain('osm-vector-danang-coverage-v2');
    expect(checks[1]!.details).toContain('3849 road runs / 5847 buildings');
    expect(checks[6]!.details).toContain('known 26 / estimated 156 / unknown 5665');
    terrain.dispose();
    scope.dispose();
  });
});
