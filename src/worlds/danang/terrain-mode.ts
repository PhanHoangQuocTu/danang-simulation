/**
 * Terrain mode selection (Phase 16, default flipped 2026-12-28).
 *
 * The production world now opens on the real-DEM coverage window by
 * default: the entry point is the Bach Dang promenade at the foot of
 * Dragon Bridge (see `bach-dang.ts`), so a visitor with no query
 * parameters lands in recognisable Da Nang instead of the synthetic
 * test world. The synthetic world stays reachable with the explicit
 * `?terrain=synthetic` opt-out, and `?terrain=dem` keeps working as
 * before. Any other value (missing, misspelled, empty) means the
 * default real terrain.
 *
 * Trade-off, accepted by the project owner: the default entry now
 * lazy-loads the DEM + GIS chunks (~1.2 MB) that the synthetic default
 * used to skip. The loading state and the synthetic fallback on load
 * failure are unchanged (see `data-assets.ts`).
 */
export type TerrainMode = 'synthetic' | 'dem-pilot';

export function resolveTerrainMode(search: string): TerrainMode {
  try {
    return new URLSearchParams(search).get('terrain') === 'synthetic' ? 'synthetic' : 'dem-pilot';
  } catch {
    return 'dem-pilot';
  }
}
