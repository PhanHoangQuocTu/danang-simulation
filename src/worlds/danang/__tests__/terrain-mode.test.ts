import { describe, expect, it } from 'vitest';
import { resolveTerrainMode } from '../terrain-mode';

describe('terrain mode selection (real-DEM default since 2026-12-28)', () => {
  it('defaults to the DEM coverage window for an empty or missing query', () => {
    expect(resolveTerrainMode('')).toBe('dem-pilot');
    expect(resolveTerrainMode('?foo=bar')).toBe('dem-pilot');
    expect(resolveTerrainMode('?landmark=cau-rong')).toBe('dem-pilot');
  });

  it('keeps ?terrain=dem working and opts out only for the exact ?terrain=synthetic value', () => {
    expect(resolveTerrainMode('?terrain=dem')).toBe('dem-pilot');
    expect(resolveTerrainMode('?terrain=dem&gis=real')).toBe('dem-pilot');
    expect(resolveTerrainMode('?terrain=synthetic')).toBe('synthetic');
    expect(resolveTerrainMode('?terrain=synthetic&landmark=cau-rong')).toBe('synthetic');
    expect(resolveTerrainMode('?terrain=DEM')).toBe('dem-pilot');
    expect(resolveTerrainMode('?terrain=')).toBe('dem-pilot');
  });
});
