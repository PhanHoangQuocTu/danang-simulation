import type { GisPilotAsset } from '@/engine/gis/decode';
import type { GridDemInput } from '@/world-core/terrain/grid';
import type { DanangIconicBridge } from './data/danang-bridges';
import type { DemPilotStaticPayload } from './data/danang-dem-pilot';

/**
 * Static HTTP URLs for the externalized DEM and GIS payloads under `public/`.
 * Real browser visits fetch these directly (HTTP-cached, outside JS bundles);
 * non-HTTP test environments (jsdom) fall back cleanly to the lazy TS adapter.
 */
export const DANANG_STATIC_DATA_URLS = {
  dem: '/data/danang/dem-pilot.json',
  gis: '/data/danang/gis-pilot.json',
} as const;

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

export type RealDataLoadState = 'not-requested' | 'loading' | 'ready' | 'error';

let loadState: RealDataLoadState = 'not-requested';

export function getRealDataLoadState(): RealDataLoadState {
  return loadState;
}

export function setRealDataLoadState(state: RealDataLoadState): void {
  loadState = state;
}

/** Injectable module/static importers so tests can drive success/failure. */
export interface RealDataImporters {
  loadDemModule(): Promise<{ danangDemPilotGridInput(): GridDemInput }>;
  loadGisModule(): Promise<{ danangGisPilotAsset: GisPilotAsset }>;
  loadBridgesModule(): Promise<{
    DANANG_BRIDGE_LAYERS: Readonly<Record<number, number>>;
    DANANG_ICONIC_BRIDGES: readonly DanangIconicBridge[];
  }>;
}

function canUseBrowserStaticFetch(): boolean {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return false;
  // jsdom has no HTTP server serving `/data/*`; let unit tests use the module path.
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return false;
  return true;
}

export async function fetchStaticJson<T>(url: string, fetchImpl: typeof fetch = fetch): Promise<T> {
  const response = await fetchImpl(url, { cache: 'force-cache' });
  if (!response.ok) {
    throw new Error(`Failed to fetch static world data (${response.status}): ${url}`);
  }
  return (await response.json()) as T;
}

const defaultImporters: RealDataImporters = {
  async loadDemModule() {
    if (canUseBrowserStaticFetch()) {
      const [payload, decoder] = await Promise.all([
        fetchStaticJson<DemPilotStaticPayload>(DANANG_STATIC_DATA_URLS.dem),
        import('./data/danang-dem-pilot'),
      ]);
      return { danangDemPilotGridInput: () => decoder.buildDanangDemGridInput(payload) };
    }
    return import('./data/danang-dem-pilot');
  },
  async loadGisModule() {
    if (canUseBrowserStaticFetch()) {
      const asset = await fetchStaticJson<GisPilotAsset>(DANANG_STATIC_DATA_URLS.gis);
      return { danangGisPilotAsset: asset };
    }
    return import('./data/danang-gis-pilot');
  },
  loadBridgesModule: () => import('./data/danang-bridges'),
};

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
