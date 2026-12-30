import type { DaNangLandmark } from '@/worlds/danang/data/danang-landmarks';
import { ALL_LANDMARKS, isBuiltLandmark, isCorridorLandmark } from './landmarks';

/**
 * Pure guided-tour + landmark deep-link logic. No React, no Three.js —
 * unit-testable. The hook (useWorldExplorer) owns timers and the runtime;
 * this module owns slugs, URL shape, the curated route and the tour
 * state machine transitions.
 */

/**
 * A landmark's deep-link slug is its dataset id: already stable,
 * diacritic-free kebab-case (e.g. `cau-rong`, `nha-tho-chinh-toa`,
 * `bai-bien-my-khe`). A few short aliases are accepted on read so
 * hand-typed links like `?landmark=my-khe` work; generated links always
 * use the canonical id.
 */
export const LANDMARK_SLUG_ALIASES: Readonly<Record<string, string>> = {
  'my-khe': 'bai-bien-my-khe',
  'san-bay': 'nha-ga-quoc-te-t2',
  'cong-vien-29-3': 'cong-vien-29-thang-3',
  'bao-tang-cham': 'bao-tang-dieu-khac-cham',
  'linh-ung': 'chua-linh-ung',
  'son-tra': 'ban-dao-son-tra',
  nga6: 'nga-6-cau-rong',
  'nga-6': 'nga-6-cau-rong',
  ham: 'ham-bach-dang',
  underpass: 'ham-bach-dang',
  tunnel: 'ham-bach-dang',
  apec: 'cong-vien-apec',
  'tinh-yeu': 'cau-tinh-yeu',
  'love-bridge': 'cau-tinh-yeu',
  marina: 'tau-marina',
  'ca-chep': 'tuong-ca-chep-hoa-rong',
  'bach-dang': 'pho-di-bo-bach-dang',
  'pho-di-bo': 'pho-di-bo-bach-dang',
  'walking-street': 'pho-di-bo-bach-dang',
  hilton: 'hilton-da-nang',
  courtyard: 'courtyard-by-marriott',
  marriott: 'courtyard-by-marriott',
  'green-plaza': 'green-plaza',
  vtv8: 'vtv8',
};

export function landmarkSlug(landmark: DaNangLandmark): string {
  return landmark.id;
}

/** Resolve a slug (canonical id or alias, case-insensitive) to a landmark. */
export function findLandmarkBySlug(
  slug: string | null | undefined,
  landmarks: readonly DaNangLandmark[] = ALL_LANDMARKS
): DaNangLandmark | null {
  if (!slug) return null;
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return null;
  const canonical = LANDMARK_SLUG_ALIASES[normalized] ?? normalized;
  return landmarks.find((landmark) => landmark.id === canonical) ?? null;
}

/**
 * Parse `?landmark=<slug>` from a query string. An unknown or malformed
 * slug resolves to null — the page simply opens without a selection,
 * never an error. Other parameters (`terrain`, `gis`, …) are untouched.
 */
export function parseLandmarkDeepLink(
  search: string,
  landmarks: readonly DaNangLandmark[] = ALL_LANDMARKS
): DaNangLandmark | null {
  try {
    return findLandmarkBySlug(new URLSearchParams(search).get('landmark'), landmarks);
  } catch {
    return null;
  }
}

/**
 * Build the URL for a landmark selection (or clear it with null),
 * preserving every other parameter — notably `terrain=dem&gis=real` —
 * and the hash. Used with history.replaceState so selecting landmarks
 * never reloads the page or piles up history entries.
 */
export function landmarkDeepLinkUrl(currentHref: string, landmark: DaNangLandmark | null): string {
  const url = new URL(currentHref);
  if (landmark) url.searchParams.set('landmark', landmarkSlug(landmark));
  else url.searchParams.delete('landmark');
  return url.toString();
}

/**
 * Copy text to the clipboard, falling back to a temporary textarea +
 * execCommand when the async Clipboard API is unavailable or blocked
 * (non-secure context, denied permission). Returns whether the copy
 * succeeded so the HUD can report honestly instead of faking success.
 * The environment is injectable for tests.
 */
export interface ClipboardEnvironment {
  writeText?: (text: string) => Promise<void>;
  fallbackCopy?: (text: string) => boolean;
}

function domFallbackCopy(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

export async function copyTextToClipboard(text: string, env: ClipboardEnvironment = {}): Promise<boolean> {
  const writeText =
    env.writeText ??
    (typeof navigator !== 'undefined' && navigator.clipboard?.writeText
      ? (value: string) => navigator.clipboard.writeText(value)
      : undefined);
  if (writeText) {
    try {
      await writeText(text);
      return true;
    } catch {
      // Blocked — fall through to the legacy path.
    }
  }
  return (env.fallbackCopy ?? domFallbackCopy)(text);
}

/**
 * Curated tour route, corridor phase only (2026-12-30): Han River
 * Bridge → Green Plaza → Bach Dang walking street → underpass →
 * nga 6 → Dragon Bridge → APEC Park → Marina → Carp-Dragon statue →
 * Love Bridge. My Khe / Tran Thi Ly and every other outside-corridor
 * landmark are hidden until their phase: not tour stops, not in
 * search, and deep-links to them show a notice without teleporting.
 */
export const TOUR_ROUTE_IDS: readonly string[] = [
  'cau-song-han',
  'green-plaza',
  'pho-di-bo-bach-dang',
  'ham-bach-dang',
  'nga-6-cau-rong',
  'cau-rong',
  'cong-vien-apec',
  'tau-marina',
  'tuong-ca-chep-hoa-rong',
  'cau-tinh-yeu',
];

/**
 * Narration card per tour stop (and the other hand-built waterfront
 * places, shown on their info card). Facts are the documented ones
 * the scene was built from — Dragon Bridge 666 m / 37.5 m wide
 * (DRAGON_BRIDGE_SPEC), Han swing span 122.7 m rotating 23:00 on
 * Sat/Sun and 01:00 Mon–Fri (han-bridge.ts schedule), Love Bridge
 * pier ~68 m × 6 m with heart lamps and love locks, Carp-Dragon
 * statue ~7.5 m (east-bank.ts), APEC park shell pavilion on the
 * Bach Dang walking street (bach-dang.ts) — not invented copy.
 * Bilingual data lives here because the message catalogues are
 * outside this change's file scope; move to messages when touched.
 */
export interface TourNarration {
  readonly vi: string;
  readonly en: string;
}

export const TOUR_NARRATION: Readonly<Record<string, TourNarration>> = {
  'cau-song-han': {
    vi: 'Cầu Sông Hàn dài 487,7 m, rộng 12,9 m. Nhịp quay giữa cầu dài 122,7 m xoay 90° quanh trụ tròn để tàu qua: 23:00 thứ Bảy/Chủ Nhật, 01:00 các ngày thường.',
    en: 'Han River Bridge is 487.7 m long and 12.9 m wide. Its 122.7 m central span swings 90° around the circular pier for boats: 23:00 on Sat/Sun, 01:00 on weekdays.',
  },
  'song-han': {
    vi: 'Sông Hàn chảy qua trung tâm Đà Nẵng, hai bờ nối bằng các cầu biểu tượng. Bờ tây là phố đi bộ Bạch Đằng, bờ đông là đường Trần Hưng Đạo phía Sơn Trà.',
    en: 'The Han River runs through central Da Nang, crossed by its landmark bridges. The west bank is the Bach Dang walking street; the east bank is Tran Hung Dao street in Son Tra.',
  },
  'ham-bach-dang': {
    vi: 'Hầm chui Bạch Đằng đưa người đi bộ qua đường xuống phố đi bộ ven sông Hàn — tuyến đi bộ, ngắm cầu Rồng và lễ hội bên bờ tây.',
    en: 'The Bach Dang underpass takes pedestrians under the road to the Han River walking street — the west-bank promenade for strolling and watching Dragon Bridge.',
  },
  'nga-6-cau-rong': {
    vi: 'Ngã 6 chân cầu Rồng: nút giao sáu hướng ở đầu tây cầu Rồng, nơi đường Bạch Đằng, Trần Phú và Nguyễn Văn Linh gặp nhau.',
    en: 'The six-way junction at the west foot of Dragon Bridge, where Bach Dang, Tran Phu and Nguyen Van Linh streets meet.',
  },
  'cau-rong': {
    vi: 'Cầu Rồng dài 666 m, rộng 37,5 m, 6 làn xe. Thân rồng thép vươn qua sông Hàn, đầu rồng hướng ra biển Đông ở phía đông.',
    en: 'Dragon Bridge is 666 m long and 37.5 m wide with 6 traffic lanes. The steel dragon arches over the Han River, its head facing the East Sea to the east.',
  },
  'cong-vien-apec': {
    vi: 'Công viên APEC bên phố đi bộ Bạch Đằng, dấu ấn của Tuần lễ Cấp cao APEC 2017 tại Đà Nẵng, nổi bật với mái vòm trắng hình sóng/cánh diều.',
    en: 'APEC Park on the Bach Dang walking street, a legacy of the 2017 APEC Summit week in Da Nang, known for its white wave/kite-shaped canopy.',
  },
  'cau-tinh-yeu': {
    vi: 'Cầu Tình Yêu là cầu đi bộ cong dài khoảng 68 m, rộng 6 m vươn ra sông Hàn ở bờ đông, với đèn hình trái tim và hàng nghìn ổ khóa tình yêu.',
    en: 'The Love Bridge is a curved pedestrian pier about 68 m long and 6 m wide reaching into the Han River from the east bank, with heart-shaped lamps and thousands of love locks.',
  },
  'tuong-ca-chep-hoa-rong': {
    vi: 'Tượng Cá chép hóa rồng cao khoảng 7,5 m bên bờ đông sông Hàn, gần cầu Tình Yêu — biểu tượng vượt khó hóa rồng.',
    en: 'The Carp-Dragon statue, about 7.5 m tall, stands on the east bank near the Love Bridge — a symbol of perseverance transforming into a dragon.',
  },
  'tau-marina': {
    vi: 'Tàu Marina là nhà hàng nổi neo bên bờ đông sông Hàn, cạnh cầu Tình Yêu và tượng Cá chép hóa rồng.',
    en: 'The Marina is a floating restaurant moored on the east bank of the Han River, beside the Love Bridge and the Carp-Dragon statue.',
  },
  'pho-di-bo-bach-dang': {
    vi: 'Phố đi bộ Bạch Đằng chạy dọc bờ tây sông Hàn, lát gạch đỏ, là nơi đi dạo, ngắm cầu Rồng và xem lễ hội bên sông.',
    en: 'The Bach Dang walking street runs along the west bank of the Han River, brick-paved, for strolling, Dragon Bridge views and riverside festivals.',
  },
  'green-plaza': {
    vi: 'Khách sạn Green Plaza trên đường Bạch Đằng, mặt tiền xanh lá đặc trưng nhìn ra sông Hàn và phố đi bộ.',
    en: 'Green Plaza Hotel on Bach Dang street, its green facade facing the Han River and the walking street.',
  },
  vtv8: {
    vi: 'Trụ sở VTV8 trên đường Bạch Đằng, đài truyền hình khu vực miền Trung – Tây Nguyên bên bờ sông Hàn.',
    en: 'The VTV8 television station headquarters on Bach Dang street, the central-region broadcaster on the Han River bank.',
  },
  'hilton-da-nang': {
    vi: 'Hilton Đà Nẵng tại 50 Bạch Đằng, phía bắc cầu Sông Hàn, nhìn ra sông Hàn và bờ đông Sơn Trà.',
    en: 'Hilton Da Nang at 50 Bach Dang, north of Han River Bridge, overlooking the Han River and the Son Tra east bank.',
  },
  'courtyard-by-marriott': {
    vi: 'Courtyard by Marriott tại 58 Bạch Đằng, gần cầu Sông Hàn, mặt tiền nhìn ra sông Hàn.',
    en: 'Courtyard by Marriott at 58 Bach Dang, near Han River Bridge, facing the Han River.',
  },
  'bai-bien-my-khe': {
    vi: 'Bãi biển Mỹ Khê ở phía đông Sơn Trà, bờ cát dài dọc đường Võ Nguyên Giáp hướng ra biển Đông.',
    en: 'My Khe Beach in eastern Son Tra, a long sandy shore along Vo Nguyen Giap street facing the East Sea.',
  },
};

/** Narration for a landmark id, or null when none is curated. */
export function tourNarration(landmarkId: string): TourNarration | null {
  return TOUR_NARRATION[landmarkId] ?? null;
}

export function tourRouteLandmarks(landmarks: readonly DaNangLandmark[] = ALL_LANDMARKS): DaNangLandmark[] {
  return TOUR_ROUTE_IDS.flatMap((id) => {
    const landmark = landmarks.find((entry) => entry.id === id);
    return landmark && isBuiltLandmark(landmark) && isCorridorLandmark(landmark) ? [landmark] : [];
  });
}

/** How long the tour dwells at each stop after the flight lands (long enough to read the narration card). */
export const TOUR_DWELL_MS = 8000;

export type TourStatus = 'idle' | 'playing' | 'paused' | 'finished';
export type TourPhase = 'flying' | 'dwelling';

export interface TourState {
  readonly status: TourStatus;
  /** Index into the route; -1 when idle. */
  readonly index: number;
  readonly phase: TourPhase;
}

export const TOUR_IDLE: TourState = { status: 'idle', index: -1, phase: 'flying' };

export type TourEvent =
  | { type: 'start' }
  | { type: 'flight-done' }
  | { type: 'dwell-done' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'stop' }
  | { type: 'cancel' };

/**
 * Tour state machine. `cancel` (user grabbed control: movement keys,
 * joystick, canvas drag) and `stop` (explicit exit button) both return
 * to idle from any active state; only finishing the last dwell reaches
 * `finished`, which the HUD turns into the completion notice.
 */
export function tourReducer(state: TourState, event: TourEvent, routeLength: number): TourState {
  switch (event.type) {
    case 'start':
      return routeLength > 0 ? { status: 'playing', index: 0, phase: 'flying' } : TOUR_IDLE;
    case 'stop':
    case 'cancel':
      return TOUR_IDLE;
    case 'pause':
      return state.status === 'playing' ? { ...state, status: 'paused' } : state;
    case 'resume':
      return state.status === 'paused' ? { ...state, status: 'playing' } : state;
    case 'flight-done':
      // Landing while paused still records the dwell phase; the dwell
      // timer only runs once resumed.
      if ((state.status !== 'playing' && state.status !== 'paused') || state.phase !== 'flying') return state;
      return { ...state, phase: 'dwelling' };
    case 'dwell-done': {
      if (state.status !== 'playing' || state.phase !== 'dwelling') return state;
      if (state.index >= routeLength - 1) return { status: 'finished', index: state.index, phase: 'dwelling' };
      return { status: 'playing', index: state.index + 1, phase: 'flying' };
    }
    case 'next': {
      if (state.status !== 'playing' && state.status !== 'paused') return state;
      if (state.index >= routeLength - 1) return { status: 'finished', index: state.index, phase: 'dwelling' };
      return { ...state, index: state.index + 1, phase: 'flying' };
    }
    case 'prev': {
      if (state.status !== 'playing' && state.status !== 'paused') return state;
      if (state.index <= 0) return { ...state, phase: 'flying' };
      return { ...state, index: state.index - 1, phase: 'flying' };
    }
  }
}
