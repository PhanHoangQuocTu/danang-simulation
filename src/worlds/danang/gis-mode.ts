/**
 * GIS mode selection (Phase 17, default flipped 2026-12-28).
 *
 * Real OSM roads and buildings are now part of the default entry
 * (Bach Dang promenade at Dragon Bridge, see `bach-dang.ts`), so GIS
 * is on unless the visitor opts out with `?gis=off`. `?gis=real`
 * keeps working as before. Any other value means the default.
 *
 * The GIS layer is geographic (7.2 km coverage window): it is only
 * built when the active terrain is geographic (the DEM coverage
 * window). With `?terrain=synthetic` the layer is not built; an
 * explicit `?gis=real` there still reports as requested-but-not-built
 * in the diagnostics instead of placing kilometre-scale features on
 * the 180 m synthetic world, while the implicit default stays quiet.
 */
export type GisMode = 'off' | 'real';

export function resolveGisMode(search: string): GisMode {
  try {
    const params = new URLSearchParams(search);
    if (params.get('gis') === 'off') return 'off';
    if (params.get('gis') === 'real') return 'real';
    // Implicit default: GIS follows the terrain default — on for the
    // real-DEM entry, off for the explicit synthetic opt-out.
    return params.get('terrain') === 'synthetic' ? 'off' : 'real';
  } catch {
    return 'real';
  }
}
