/**
 * Da Nang landmark asset (real named places for HUD search + fly-to).
 *
 * Source: OpenStreetMap, retrieved 2026-12-28.
 * - `osm-api-pilot`: named features inside the Phase 17 pilot bbox
 *   (lon 108.188181-108.216217, lat 16.040844-16.067955), from the official
 *   OSM API map call:
 *   GET https://api.openstreetmap.org/api/0.6/map?bbox=108.188181,16.040844,108.216217,16.067955
 *   Way coordinates are the centroid of the way's nodes in that response
 *   (a representative point, not a surveyed entrance).
 * - `nominatim`: famous Da Nang landmarks, most of them OUTSIDE the pilot
 *   bbox, looked up one query at a time on
 *   https://nominatim.openstreetmap.org/search with an explicit
 *   User-Agent, respecting the Nominatim usage policy. Coordinates are
 *   the representative point Nominatim returns for the OSM element.
 *
 * Licence: Open Database License (ODbL) 1.0. Attribution, required on any
 * display of this data: "© OpenStreetMap contributors"
 * (https://www.openstreetmap.org/copyright).
 *
 * Honesty rules (same as the GIS pilot asset):
 * - Every entry carries its OSM element type + id; nothing here is
 *   invented. `nameEn` is the OSM `name:en` tag when one exists,
 *   otherwise a plain display translation of the Vietnamese name.
 * - `insidePilot` is DERIVED from the pilot bbox at runtime
 *   (see src/modules/WorldExplorer/landmarks.ts), never stored, so the
 *   flag cannot drift from the coordinates. Landmarks outside the pilot
 *   have no DEM/GIS terrain under them yet; the HUD says so instead of
 *   pretending the 3 km pilot covers the whole city.
 * - OSM positional accuracy is unknown and NOT certified (no GCPs).
 */

export type LandmarkCategory =
  | 'airport'
  | 'beach'
  | 'bridge'
  | 'cinema'
  | 'hospital'
  | 'lake'
  | 'mall'
  | 'market'
  | 'mountain'
  | 'museum'
  | 'park'
  | 'peninsula'
  | 'river'
  | 'stadium'
  | 'station'
  | 'university'
  | 'worship';

export type LandmarkSource = 'osm-api-pilot' | 'nominatim';

export interface DaNangLandmark {
  readonly id: string;
  readonly nameVi: string;
  readonly nameEn: string;
  readonly category: LandmarkCategory;
  readonly latitudeDeg: number;
  readonly longitudeDeg: number;
  readonly osmType: 'node' | 'way' | 'relation';
  readonly osmId: number;
  readonly source: LandmarkSource;
}

export const DANANG_LANDMARKS_METADATA = {
  datasetId: 'osm-landmarks-danang-v1',
  retrievedAt: '2026-12-28',
  license: 'ODbL-1.0',
  attribution: '© OpenStreetMap contributors',
  // DEM/GIS coverage window (7.2 km x 7.2 km ENU rect, expanded
  // 2026-12-28): geographic corners of world x -1500..5700, z -5100..2100.
  coverageBbox: {
    minLongitudeDeg: 108.1881787876,
    maxLongitudeDeg: 108.2554805927,
    minLatitudeDeg: 16.0354161947,
    maxLatitudeDeg: 16.1004868576,
  },
} as const;

export const DANANG_LANDMARKS: readonly DaNangLandmark[] = [
  // --- Inside the 7.2 km DEM/GIS coverage window ------------------------
  {
    id: 'san-bay-quoc-te-da-nang',
    nameVi: 'Sân bay quốc tế Đà Nẵng',
    nameEn: 'Da Nang International Airport',
    category: 'airport',
    latitudeDeg: 16.042704,
    longitudeDeg: 108.197796,
    osmType: 'way',
    osmId: 217476265,
    source: 'osm-api-pilot',
  },
  {
    id: 'nha-ga-quoc-noi-t1',
    nameVi: 'Nhà ga Quốc nội T1',
    nameEn: 'Domestic Terminal (T1)',
    category: 'airport',
    latitudeDeg: 16.053091,
    longitudeDeg: 108.202898,
    osmType: 'way',
    osmId: 295394150,
    source: 'osm-api-pilot',
  },
  {
    id: 'nha-ga-quoc-te-t2',
    nameVi: 'Nhà ga Quốc tế T2',
    nameEn: 'International Terminal (T2)',
    category: 'airport',
    latitudeDeg: 16.056166,
    longitudeDeg: 108.202268,
    osmType: 'way',
    osmId: 685141051,
    source: 'osm-api-pilot',
  },
  {
    id: 'ben-xe-buyt-san-bay',
    nameVi: 'Bến xe buýt Sân bay',
    nameEn: 'Airport Bus Station',
    category: 'station',
    latitudeDeg: 16.056809,
    longitudeDeg: 108.205728,
    osmType: 'node',
    osmId: 11886977630,
    source: 'osm-api-pilot',
  },
  {
    id: 'cong-vien-29-thang-3',
    nameVi: 'Công viên 29 tháng 3',
    nameEn: 'March 29 Park',
    category: 'park',
    latitudeDeg: 16.0632427,
    longitudeDeg: 108.2055438,
    osmType: 'way',
    osmId: 35950948,
    source: 'nominatim',
  },
  {
    id: 'ho-thac-gian',
    nameVi: 'Hồ Thạc Gián',
    nameEn: 'Thac Gian Lake',
    category: 'lake',
    latitudeDeg: 16.063508,
    longitudeDeg: 108.20989,
    osmType: 'way',
    osmId: 118566588,
    source: 'osm-api-pilot',
  },
  {
    id: 'ho-vinh-trung',
    nameVi: 'Hồ Vĩnh Trung',
    nameEn: 'Vinh Trung Lake',
    category: 'lake',
    latitudeDeg: 16.063492,
    longitudeDeg: 108.211015,
    osmType: 'way',
    osmId: 118566590,
    source: 'osm-api-pilot',
  },
  {
    id: 'dai-hoc-duy-tan',
    nameVi: 'Đại học Duy Tân',
    nameEn: 'Duy Tan University',
    category: 'university',
    latitudeDeg: 16.060017,
    longitudeDeg: 108.209656,
    osmType: 'way',
    osmId: 1044435586,
    source: 'osm-api-pilot',
  },
  {
    id: 'chua-phap-lam',
    nameVi: 'Chùa Pháp Lâm',
    nameEn: 'Phap Lam Temple',
    category: 'worship',
    latitudeDeg: 16.062286,
    longitudeDeg: 108.215534,
    osmType: 'node',
    osmId: 3763846156,
    source: 'osm-api-pilot',
  },
  {
    id: 'chua-ky-vien',
    nameVi: 'Chùa Kỳ Viên',
    nameEn: 'Ky Vien Temple',
    category: 'worship',
    latitudeDeg: 16.056478,
    longitudeDeg: 108.211215,
    osmType: 'way',
    osmId: 1378265221,
    source: 'osm-api-pilot',
  },
  {
    id: 'chua-bao-an',
    nameVi: 'Chùa Báo Ân',
    nameEn: 'Bao An Temple',
    category: 'worship',
    latitudeDeg: 16.052938,
    longitudeDeg: 108.2095,
    osmType: 'way',
    osmId: 1329689890,
    source: 'osm-api-pilot',
  },
  {
    id: 'nha-tho-hoa-cuong',
    nameVi: 'Nhà thờ Hoà Cường',
    nameEn: 'Hoa Cuong Catholic Church',
    category: 'worship',
    latitudeDeg: 16.044099,
    longitudeDeg: 108.209793,
    osmType: 'node',
    osmId: 5432701004,
    source: 'osm-api-pilot',
  },
  {
    id: 'nha-tho-tin-lanh-tan-an',
    nameVi: 'Nhà thờ Tin lành Tân An',
    nameEn: 'Tan An Protestant Church',
    category: 'worship',
    latitudeDeg: 16.066372,
    longitudeDeg: 108.203011,
    osmType: 'way',
    osmId: 694479601,
    source: 'osm-api-pilot',
  },
  {
    id: 'benh-vien-hoan-my',
    nameVi: 'Bệnh viện Hoàn Mỹ Đà Nẵng',
    nameEn: 'Hoan My Da Nang Hospital',
    category: 'hospital',
    latitudeDeg: 16.059401,
    longitudeDeg: 108.209875,
    osmType: 'node',
    osmId: 729405662,
    source: 'osm-api-pilot',
  },
  {
    id: 'benh-vien-quan-y-17',
    nameVi: 'Bệnh viện Quân y 17',
    nameEn: 'Military Hospital 17',
    category: 'hospital',
    latitudeDeg: 16.054779,
    longitudeDeg: 108.207217,
    osmType: 'way',
    osmId: 118673887,
    source: 'osm-api-pilot',
  },
  {
    id: 'cho-tan-lap',
    nameVi: 'Chợ Tân Lập',
    nameEn: 'Tan Lap Market',
    category: 'market',
    latitudeDeg: 16.056344,
    longitudeDeg: 108.210131,
    osmType: 'way',
    osmId: 429019192,
    source: 'osm-api-pilot',
  },
  {
    id: 'cho-nguyen-tri-phuong',
    nameVi: 'Chợ Nguyễn Tri Phương',
    nameEn: 'Nguyen Tri Phuong Market',
    category: 'market',
    latitudeDeg: 16.042628,
    longitudeDeg: 108.211851,
    osmType: 'way',
    osmId: 1326232560,
    source: 'osm-api-pilot',
  },
  {
    id: 'cho-nam-duong',
    nameVi: 'Chợ Nam Dương',
    nameEn: 'Nam Duong Market',
    category: 'market',
    latitudeDeg: 16.061276,
    longitudeDeg: 108.215139,
    osmType: 'way',
    osmId: 1326236834,
    source: 'osm-api-pilot',
  },
  {
    id: 'sieu-thi-go',
    nameVi: 'Siêu thị GO!',
    nameEn: 'GO! Supermarket',
    category: 'mall',
    latitudeDeg: 16.066729,
    longitudeDeg: 108.213446,
    osmType: 'way',
    osmId: 118674592,
    source: 'osm-api-pilot',
  },
  {
    id: 'vinh-trung-plaza',
    nameVi: 'Vinh Trung Plaza',
    nameEn: 'Vinh Trung Plaza',
    category: 'mall',
    latitudeDeg: 16.066222,
    longitudeDeg: 108.213484,
    osmType: 'way',
    osmId: 204836910,
    source: 'osm-api-pilot',
  },
  {
    id: 'aeon-mall-da-nang',
    nameVi: 'AEON Mall Đà Nẵng',
    nameEn: 'AEON Mall Da Nang',
    category: 'mall',
    latitudeDeg: 16.066613,
    longitudeDeg: 108.204394,
    osmType: 'way',
    osmId: 1369663882,
    source: 'osm-api-pilot',
  },
  {
    id: 'cgv-vinh-trung',
    nameVi: 'CGV Vĩnh Trung Đà Nẵng',
    nameEn: 'CGV Cinema',
    category: 'cinema',
    latitudeDeg: 16.066777,
    longitudeDeg: 108.213738,
    osmType: 'node',
    osmId: 2148666607,
    source: 'osm-api-pilot',
  },
  // --- Famous landmarks, mostly OUTSIDE the pilot bbox -------------------
  {
    id: 'cho-con',
    nameVi: 'Chợ Cồn',
    nameEn: 'Con Market',
    category: 'market',
    latitudeDeg: 16.068133,
    longitudeDeg: 108.214379,
    osmType: 'way',
    osmId: 204790989,
    source: 'osm-api-pilot',
  },
  {
    id: 'san-van-dong-quan-khu-5',
    nameVi: 'SVĐ Quân khu 5',
    nameEn: 'Military Zone 5 Stadium',
    category: 'stadium',
    latitudeDeg: 16.04749,
    longitudeDeg: 108.216478,
    osmType: 'way',
    osmId: 136259540,
    source: 'osm-api-pilot',
  },
  {
    id: 'ga-da-nang',
    nameVi: 'Ga Đà Nẵng',
    nameEn: 'Da Nang Railway Station',
    category: 'station',
    latitudeDeg: 16.0715831,
    longitudeDeg: 108.2092693,
    osmType: 'way',
    osmId: 303615117,
    source: 'nominatim',
  },
  {
    id: 'cau-rong',
    nameVi: 'Cầu Rồng',
    nameEn: 'Dragon Bridge',
    category: 'bridge',
    latitudeDeg: 16.0611682,
    longitudeDeg: 108.2278968,
    osmType: 'way',
    osmId: 694831926,
    source: 'nominatim',
  },
  {
    id: 'cau-song-han',
    nameVi: 'Cầu Sông Hàn',
    nameEn: 'Han River Bridge',
    category: 'bridge',
    latitudeDeg: 16.0723604,
    longitudeDeg: 108.2284106,
    osmType: 'way',
    osmId: 1164109461,
    source: 'nominatim',
  },
  {
    id: 'cau-tran-thi-ly',
    nameVi: 'Cầu Trần Thị Lý',
    nameEn: 'Tran Thi Ly Bridge',
    category: 'bridge',
    latitudeDeg: 16.0502245,
    longitudeDeg: 108.2300162,
    osmType: 'way',
    osmId: 295390015,
    source: 'nominatim',
  },
  {
    id: 'cau-thuan-phuoc',
    nameVi: 'Cầu Thuận Phước',
    nameEn: 'Thuan Phuoc Bridge',
    category: 'bridge',
    latitudeDeg: 16.0951418,
    longitudeDeg: 108.2205974,
    osmType: 'way',
    osmId: 1098021709,
    source: 'nominatim',
  },
  {
    id: 'song-han',
    nameVi: 'Sông Hàn',
    nameEn: 'Han River',
    category: 'river',
    latitudeDeg: 16.0644165,
    longitudeDeg: 108.2269904,
    osmType: 'relation',
    osmId: 19756034,
    source: 'nominatim',
  },
  {
    id: 'nha-tho-chinh-toa',
    nameVi: 'Nhà thờ Chính tòa Đà Nẵng',
    nameEn: 'Da Nang Cathedral',
    category: 'worship',
    latitudeDeg: 16.0666827,
    longitudeDeg: 108.2230584,
    osmType: 'way',
    osmId: 404714309,
    source: 'nominatim',
  },
  {
    id: 'cho-han',
    nameVi: 'Chợ Hàn',
    nameEn: 'Han Market',
    category: 'market',
    latitudeDeg: 16.0683525,
    longitudeDeg: 108.224283,
    osmType: 'way',
    osmId: 204885903,
    source: 'nominatim',
  },
  {
    id: 'bao-tang-dieu-khac-cham',
    nameVi: 'Bảo tàng Nghệ thuật Điêu khắc Chăm Đà Nẵng',
    nameEn: 'Da Nang Museum of Cham Sculpture',
    category: 'museum',
    latitudeDeg: 16.0601209,
    longitudeDeg: 108.223084,
    osmType: 'way',
    osmId: 302872188,
    source: 'nominatim',
  },
  {
    id: 'bai-bien-my-khe',
    nameVi: 'Bãi biển Mỹ Khê',
    nameEn: 'My Khe Beach',
    category: 'beach',
    latitudeDeg: 16.0756254,
    longitudeDeg: 108.2468784,
    osmType: 'relation',
    osmId: 19000664,
    source: 'nominatim',
  },
  {
    id: 'chua-linh-ung',
    nameVi: 'Chùa Linh Ứng',
    nameEn: 'Linh Ung Pagoda',
    category: 'worship',
    latitudeDeg: 16.1001567,
    longitudeDeg: 108.2784112,
    osmType: 'way',
    osmId: 486703049,
    source: 'nominatim',
  },
  {
    id: 'ban-dao-son-tra',
    nameVi: 'Bán đảo Sơn Trà',
    nameEn: 'Son Tra Peninsula',
    category: 'peninsula',
    latitudeDeg: 16.12049,
    longitudeDeg: 108.2647075,
    osmType: 'node',
    osmId: 1623183634,
    source: 'nominatim',
  },
  {
    id: 'ngu-hanh-son',
    nameVi: 'Ngũ Hành Sơn',
    nameEn: 'Marble Mountains',
    category: 'mountain',
    latitudeDeg: 16.00402,
    longitudeDeg: 108.2627745,
    osmType: 'relation',
    osmId: 8552348,
    source: 'nominatim',
  },
];
