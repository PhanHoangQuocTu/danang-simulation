import type { GisPilotAsset } from '@/engine/gis/decode';
import type { GridDemInput } from '@/world-core/terrain/grid';
import type { DanangIconicBridge } from './data/danang-bridges';

/**
 * Lazy loading for the real-data assets (2026-12-28).
 *
 * The DEM grid (~339 KB), GIS coverage asset (~865 KB) and bridge
 * overlay (~5 KB) used to be static imports, so every visitor paid for
 * ~1.2 MB of real-data payload even in the synthetic world. They are
 * fetched with dynamic `import()` only when the real-data entry is
 * active — which, since the Bach Dang default entry (2026-12-28), is
 * the no-parameter visit; the explicit `?terrain=synthetic` opt-out
 * still fetches nothing. The landmark catalogue (~13 KB) stays
 * static: the HUD search uses it in the synthetic world too.
 *
 * This module itself must never statically import the asset modules —
 * only `import type`, which is erased — or the bundler would pull the
 * payload back into the main chunk.
 */
export interface DanangGisData {
  readonly asset: GisPilotAsset;
  readonly bridgeLayers: Readonly<Record<number, number>>;
  readonly iconicBridges: readonly DanangIconicBridge[];
}

export interface DanangRealData {
  /** Decoded DEM grid input, or null when DEM was not requested. */
  readonly demGrid: GridDemInput | null;
  /** GIS asset + bridge overlay, or null when GIS was not requested. */
  readonly gis: DanangGisData | null;
}

export interface RealDataRequest {
  readonly dem: boolean;
  readonly gis: boolean;
}

/**
 * Load lifecycle of the real-data assets, surfaced in the HUD and in
 * the F3 GIS diagnostics so "not requested", "still loading", "ready"
 * and "failed (synthetic fallback)" are never conflated.
 */
export type RealDataLoadState = 'not-requested' | 'loading' | 'ready' | 'error';

let loadState: RealDataLoadState = 'not-requested';

export function getRealDataLoadState(): RealDataLoadState {
  return loadState;
}

export function setRealDataLoadState(state: RealDataLoadState): void {
  loadState = state;
}

/** Injectable module importers so tests can drive success/failure. */
export interface RealDataImporters {
  loadDemModule(): Promise<{ danangDemPilotGridInput(): GridDemInput }>;
  loadGisModule(): Promise<{ danangGisPilotAsset: GisPilotAsset }>;
  loadBridgesModule(): Promise<{
    DANANG_BRIDGE_LAYERS: Readonly<Record<number, number>>;
    DANANG_ICONIC_BRIDGES: readonly DanangIconicBridge[];
  }>;
}

const defaultImporters: RealDataImporters = {
  loadDemModule: () => import('./data/danang-dem-pilot'),
  loadGisModule: () => import('./data/danang-gis-pilot'),
  loadBridgesModule: () => import('./data/danang-bridges'),
};

/**
 * One in-flight/resolved promise per request shape: repeated mounts
 * (React strict-mode double effects, runtime retries) reuse the same
 * fetch instead of re-downloading the chunks. A rejected load is
 * evicted so an explicit retry really refetches.
 */
const cache = new Map<string, Promise<DanangRealData>>();

export function loadDanangRealData(
  request: RealDataRequest,
  importers: RealDataImporters = defaultImporters
): Promise<DanangRealData> {
  const key = `${request.dem ? 'dem' : '-'}:${request.gis ? 'gis' : '-'}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const promise = (async (): Promise<DanangRealData> => {
    const [demGrid, gis] = await Promise.all([
      request.dem ? importers.loadDemModule().then((module) => module.danangDemPilotGridInput()) : null,
      request.gis
        ? Promise.all([importers.loadGisModule(), importers.loadBridgesModule()]).then(([gisModule, bridges]) => ({
            asset: gisModule.danangGisPilotAsset,
            bridgeLayers: bridges.DANANG_BRIDGE_LAYERS,
            iconicBridges: bridges.DANANG_ICONIC_BRIDGES,
          }))
        : null,
    ]);
    return { demGrid, gis };
  })();
  cache.set(key, promise);
  promise.catch(() => {
    if (cache.get(key) === promise) cache.delete(key);
  });
  return promise;
}

/** Test-only: drop cached loads and reset the reported state. */
export function resetDanangRealDataCacheForTests(): void {
  cache.clear();
  loadState = 'not-requested';
}
