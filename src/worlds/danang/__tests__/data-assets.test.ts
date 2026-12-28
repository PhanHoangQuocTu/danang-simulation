import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getRealDataLoadState,
  loadDanangRealData,
  resetDanangRealDataCacheForTests,
  setRealDataLoadState,
  type RealDataImporters,
} from '../data-assets';

function fakeImporters(overrides: Partial<RealDataImporters> = {}): RealDataImporters {
  return {
    loadDemModule: vi.fn(async () => ({ danangDemPilotGridInput: () => ({ fake: 'dem' }) as never })),
    loadGisModule: vi.fn(async () => ({ danangGisPilotAsset: { datasetId: 'fake-gis' } as never })),
    loadBridgesModule: vi.fn(async () => ({ DANANG_BRIDGE_LAYERS: { 1: 2 }, DANANG_ICONIC_BRIDGES: [] })),
    ...overrides,
  };
}

describe('lazy real-data loader', () => {
  beforeEach(() => {
    resetDanangRealDataCacheForTests();
  });

  it('loads nothing when neither DEM nor GIS is requested', async () => {
    const importers = fakeImporters();
    const data = await loadDanangRealData({ dem: false, gis: false }, importers);
    expect(data).toEqual({ demGrid: null, gis: null });
    expect(importers.loadDemModule).not.toHaveBeenCalled();
    expect(importers.loadGisModule).not.toHaveBeenCalled();
    expect(importers.loadBridgesModule).not.toHaveBeenCalled();
  });

  it('loads only the DEM chunk for terrain=dem without gis=real', async () => {
    const importers = fakeImporters();
    const data = await loadDanangRealData({ dem: true, gis: false }, importers);
    expect(data.demGrid).toEqual({ fake: 'dem' });
    expect(data.gis).toBeNull();
    expect(importers.loadGisModule).not.toHaveBeenCalled();
    expect(importers.loadBridgesModule).not.toHaveBeenCalled();
  });

  it('loads GIS asset and bridge overlay together when GIS is requested', async () => {
    const importers = fakeImporters();
    const data = await loadDanangRealData({ dem: true, gis: true }, importers);
    expect(data.gis?.asset).toEqual({ datasetId: 'fake-gis' });
    expect(data.gis?.bridgeLayers).toEqual({ 1: 2 });
    expect(data.gis?.iconicBridges).toEqual([]);
  });

  it('caches one load per request shape across repeated calls', async () => {
    const importers = fakeImporters();
    const first = loadDanangRealData({ dem: true, gis: true }, importers);
    const second = loadDanangRealData({ dem: true, gis: true }, importers);
    expect(second).toBe(first);
    await first;
    const third = loadDanangRealData({ dem: true, gis: true }, importers);
    expect(third).toBe(first);
    expect(importers.loadDemModule).toHaveBeenCalledTimes(1);
    expect(importers.loadGisModule).toHaveBeenCalledTimes(1);
  });

  it('evicts a failed load so a retry really refetches', async () => {
    const failing = fakeImporters({
      loadDemModule: vi.fn(async () => {
        throw new Error('chunk fetch failed');
      }),
    });
    await expect(loadDanangRealData({ dem: true, gis: false }, failing)).rejects.toThrow('chunk fetch failed');
    const working = fakeImporters();
    const data = await loadDanangRealData({ dem: true, gis: false }, working);
    expect(data.demGrid).toEqual({ fake: 'dem' });
    expect(working.loadDemModule).toHaveBeenCalledTimes(1);
  });

  it('reports the load lifecycle for HUD/diagnostics', () => {
    expect(getRealDataLoadState()).toBe('not-requested');
    setRealDataLoadState('loading');
    expect(getRealDataLoadState()).toBe('loading');
    setRealDataLoadState('error');
    expect(getRealDataLoadState()).toBe('error');
  });
});
