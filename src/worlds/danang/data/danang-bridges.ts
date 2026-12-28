import type { BridgeStructureKind, BridgeStyleVariant } from '@/engine/gis/bridge';

/**
 * Bridge tag overlay for the Da Nang GIS coverage asset (2026-12-28).
 *
 * The compact coverage asset (`danang-gis-pilot.ts`) already stores the
 * OSM `bridge` flag and road name per run, but not `layer` or
 * `bridge:structure`. This overlay adds exactly those two tags,
 * re-retrieved 2026-12-28 from the official OSM API map call in the
 * same 9 tiles as the coverage asset (lon 108.1875-108.2565, lat
 * 16.0345-16.1015; Overpass times out from this environment). Raw
 * responses (kept outside the repo), SHA-256:
 * - tile-0-0.xml: 2351825 bytes, b997e6d0d06f3c5318ad6a13b0e1ccf39097481d532595f4d8005af80bf78e62
 * - tile-0-1.xml: 3762734 bytes, 7f2812f42c0355b06c01d476732d7464f51efd9a5c5dc8dbf56e133efe42dcdf
 * - tile-0-2.xml: 5374321 bytes, 0715b8d7472afdd28c0edb473844b3db5d8281b785ce028154c904850b5fdaba
 * - tile-1-0.xml: 3726087 bytes, 8da0552b593508cc4d27227d0948344ee7f042fd5e4661ccc811615a02f3fb1d
 * - tile-1-1.xml: 5866380 bytes, a810762c42edb3cc1524652d8c07d6b83da43f47de2afd1676c2c5aefa713127
 * - tile-1-2.xml: 3592394 bytes, a90f3622902c5d08d1a047b47006a64056ab61a1aafcba57825e73026dcb624c
 * - tile-2-0.xml: 196499 bytes, d9c0ba6a84a8c256ec4a511b1dbe1431651afb76a216607e7aa9d8c29e892524
 * - tile-2-1.xml: 2168120 bytes, 8b34142db10712986072570e46384c259ca34e85064b11341d5511d20b86bd5a
 * - tile-2-2.xml: 2024536 bytes, 2d07220d29d66e7f7f0b7a72a111684ebbfa00b21b79b0c2bb43328b915f465d
 * (tile rows south-to-north; byte sizes match the coverage-asset
 * retrieval of the same day, hashes differ because the XML carries a
 * retrieval timestamp). Merged content: 18,846 ways, of which 56 carry
 * a `bridge` tag; the coverage asset keeps 24 of those runs (the rest
 * are footway/service/path/steps ways dropped by the documented
 * simplification). No road or building was added, removed or moved by
 * this overlay — it only annotates kept runs by OSM way id.
 *
 * Licence: Open Database License (ODbL) 1.0. Attribution, required on
 * any display of this data: "© OpenStreetMap contributors"
 * (https://www.openstreetmap.org/copyright).
 *
 * Structure evidence: the four iconic Han River bridges each have an
 * OSM `man_made=bridge` outline way carrying `bridge:structure`:
 * - Cầu Rồng (Dragon Bridge): outline way 694831926, structure=arch
 * - Cầu Trần Thị Lý: outline way 694777714, structure=cable-stayed
 * - Cầu Sông Hàn: outline way 1369549706, structure=cable-stayed
 * - Cầu Thuận Phước: outline way 1369549710, structure=suspension
 * The structure is applied to the longest kept road run whose name
 * matches the outline name and which carries the bridge flag. All
 * structure dimensions are visual estimates (see
 * `src/engine/gis/bridge.ts`); OSM records no tower/arch height here.
 *
 * Building roof tags were checked in the same retrieval: across all
 * 18,846 ways there is exactly one `roof:shape` (value "2.1", not a
 * shape) and no `roof:colour`, `building:colour` or `min_height`.
 * Roofs therefore stay flat with a parapet rim — a gabled/hipped roof
 * would be invented data.
 */

/** OSM `layer` per kept bridge run, by way id (default 1 when absent). */
export const DANANG_BRIDGE_LAYERS: Readonly<Record<number, number>> = {
  118672472: 2, // Cầu Tiên Sơn
  160628033: 1, // Cầu Nguyễn Văn Trỗi
  160628034: 1, // Cầu Trần Thị Lý
  199383480: 2, // Cầu Tiên Sơn
  199383481: 1, // Cầu Rồng
  295386151: 1, // Cầu Rồng
  295390015: 1, // Đường Trần Thị Lý (bridge carriageway)
  295394149: 2, // Ga đi Quốc tế T2 (airport ramp)
  300947935: 1, // Đường Lối vào Ga đi
  303157188: 1, // Đường Đảo Xanh 1
  694741347: 1, // Đường Lối vào Ga đi
  694741348: 1, // Đường Lối vào Ga đi
  694830396: 1, // Cầu Rồng
  695295262: 2, // Ga Đi Quốc tế (airport ramp)
  695295263: 2, // Ga Đi Quốc Tế T2 (airport ramp)
  696348478: 1, // Cầu Sông Hàn
  964171423: 1, // Cầu vượt Đường 2 Tháng 9
  964171424: 1, // Cầu vượt Đường 2 Tháng 9
  1098021709: 1, // Cầu Thuận Phước
  1164109461: 1, // Cầu Sông Hàn
  1164109462: 1, // Cầu Sông Hàn (bridge=movable segment)
  1196056719: 1, // unnamed pedestrian bridge
  1346643363: 1, // Đường 3 Tháng 2
  1346643365: 1, // Đường 3 Tháng 2
};

export interface DanangIconicBridge {
  /** Road-run name in the coverage asset (matches the outline name). */
  readonly name: string;
  readonly structure: BridgeStructureKind;
  /** OSM `man_made=bridge` outline way carrying `bridge:structure`. */
  readonly outlineOsmId: number;
  /** Structure accent colour, linear-ish RGB 0..1 (visual choice). */
  readonly accent: readonly [number, number, number];
  /**
   * Photo-fidelity styling variant (2026-12-28): Dragon Bridge gets
   * the ribbed golden body + head/tail; Han River Bridge gets the
   * blue A-pylon + red cables. Others keep the generic treatment.
   */
  readonly style?: BridgeStyleVariant;
  /**
   * Lateral offset of the structure from the longest run's
   * centreline. Dragon Bridge's body sits on the median between its
   * two carriageways, ~9 m north of the longest (north) run.
   */
  readonly structureLateralOffsetMeters?: number;
  /**
   * Build the structure on a combined profile of all same-name
   * bridge runs (Han River Bridge is three collinear OSM runs; the
   * pylon must stand mid-river, not on the longest segment).
   */
  readonly combineRuns?: boolean;
}

export const DANANG_ICONIC_BRIDGES: readonly DanangIconicBridge[] = [
  {
    name: 'Cầu Rồng',
    structure: 'arch',
    outlineOsmId: 694831926,
    accent: [0.95, 0.66, 0.1],
    style: 'dragon',
    structureLateralOffsetMeters: -9,
  },
  { name: 'Cầu Trần Thị Lý', structure: 'cable-stayed', outlineOsmId: 694777714, accent: [0.2, 0.55, 0.6] },
  {
    name: 'Cầu Sông Hàn',
    structure: 'cable-stayed',
    outlineOsmId: 1369549706,
    accent: [0.05, 0.32, 0.78],
    style: 'han',
    combineRuns: true,
  },
  { name: 'Cầu Thuận Phước', structure: 'suspension', outlineOsmId: 1369549710, accent: [0.75, 0.42, 0.3] },
];
