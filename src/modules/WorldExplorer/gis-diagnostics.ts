import type { DiagnosticCheckResult } from '@/engine/core/type';
import type { GisMode } from '@/worlds/danang/gis-mode';
import type { GisLayerResult } from '@/worlds/danang/gis-layer';
import type { RealDataLoadState } from '@/worlds/danang/data-assets';

/**
 * Deterministic GIS diagnostics (Phase 17), in the same style as the
 * terrain suite. When the GIS layer is off, GIS-02..GIS-08 pass
 * vacuously with "not applicable" details — the established TER-09
 * pattern — so the default world never reports GIS failures for a
 * layer nobody asked for; GIS-01 always names the actual mode.
 */
export function runGisDiagnosticsSuite(
  layer: GisLayerResult | null,
  mode: GisMode,
  loadState: RealDataLoadState = 'not-requested'
): DiagnosticCheckResult[] {
  const results: DiagnosticCheckResult[] = [];
  const add = (id: number, passed: boolean, details: string) => {
    results.push({
      id: `GIS-${String(id).padStart(2, '0')}`,
      domain: 'GIS Roads & Buildings',
      name: `GIS-${id}`,
      passed,
      details,
    });
  };
  const stats = layer?.normalized.stats;
  let modeDetails: string;
  if (mode === 'off') {
    modeDetails = 'GIS off (?gis=off or ?terrain=synthetic — the default entry loads the real coverage layer)';
  } else if (layer !== null) {
    const segment = layer.bachDang;
    modeDetails =
      `GIS real — ${stats?.datasetId ?? 'unknown dataset'}` +
      (segment === null
        ? '; Bach Dang entry segment MISSING (centreline absent)'
        : `; Bach Dang segment ${segment.segmentLengthMeters} m, ${segment.trees} trees / ${segment.lamps} lamps / ` +
          `${segment.benches} benches / ${segment.lightArches} light arches (procedural placement), ` +
          `${segment.frontageBuildings} frontage + ${segment.eastBankBuildings} east-bank buildings, ` +
          `brick promenade + flower beds + stylised Dragon/Han bridge structures and mountain backdrop (visual estimates)`);
  } else if (loadState === 'loading') {
    modeDetails = 'GIS requested (default entry) — real-data assets still loading (lazy chunk)';
  } else if (loadState === 'error') {
    modeDetails = 'GIS requested (default entry) but the real-data assets failed to load — synthetic fallback active';
  } else {
    modeDetails =
      'GIS requested (?gis=real) but the layer was not built (needs geographic terrain, not ?terrain=synthetic)';
  }
  add(1, mode === 'off' ? layer === null : layer !== null, modeDetails);
  const na = 'Not applicable — GIS layer off';
  add(
    2,
    layer === null || (stats !== undefined && stats.roadRuns > 0 && stats.buildings > 0),
    layer === null
      ? na
      : `${stats!.roadRuns} road runs / ${stats!.buildings} buildings decoded from ${stats!.datasetId}`
  );
  add(
    3,
    layer === null || stats!.rejected === 0,
    layer === null
      ? na
      : `Runtime normalization rejected ${stats!.rejected} features (ingest rejections recorded in the asset header)`
  );
  add(
    4,
    layer === null || stats!.junctions > 0,
    layer === null ? na : `${stats!.junctions} junctions merged from coincident road endpoints`
  );
  add(
    5,
    layer === null || layer.skippedRoads === 0,
    layer === null
      ? na
      : `${stats!.roadRuns - layer.skippedRoads}/${stats!.roadRuns} road runs placed (${layer.bridgeRuns} OSM bridge runs as decks on ${layer.bridgePiers} piers, clearance visual estimate; structures: ${layer.iconicBridges.join(', ') || 'none'})`
  );
  add(
    6,
    layer === null || layer.skippedBuildings === 0,
    layer === null ? na : `${stats!.buildings - layer.skippedBuildings}/${stats!.buildings} buildings placed on terrain`
  );
  const known = stats?.buildingHeightProvenance.known ?? 0;
  const estimated = stats?.buildingHeightProvenance.estimated ?? 0;
  const unknown = stats?.buildingHeightProvenance.unknown ?? 0;
  // Bach Dang segment exception (documented in bach-dang.ts): its
  // frontage buildings with unknown OSM height extrude at a visual
  // estimate, so they move from footprint-only to extruded. Every
  // other unknown-height building must stay flat.
  const segmentEstimated = layer?.bachDang?.estimatedHeightBuildings ?? 0;
  add(
    7,
    layer === null ||
      (layer.extrudedBuildings === known + estimated + segmentEstimated &&
        layer.footprintBuildings === unknown - segmentEstimated),
    layer === null
      ? na
      : `Heights known ${known} / estimated ${estimated} / unknown ${unknown} (footprint-only ${layer.footprintBuildings}; ` +
          `${segmentEstimated} Bach Dang frontage + east-bank view-corridor buildings at documented visual-estimate height)`
  );
  const sourceWidths = stats?.roadWidthProvenance.source ?? 0;
  const estimatedWidths = stats?.roadWidthProvenance.estimated ?? 0;
  add(
    8,
    layer === null || sourceWidths + estimatedWidths === stats!.roadRuns,
    layer === null ? na : `Road widths: source ${sourceWidths} / estimated (class default) ${estimatedWidths}`
  );
  return results;
}
