import type { DaNangLandmark } from '@/worlds/danang/data/danang-landmarks';
import { ALL_LANDMARKS, isBuiltLandmark } from './landmarks';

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
 * Curated tour route: 10 highlight landmarks, all inside the 7.2 km
 * DEM/GIS coverage window, ordered as a geographic loop — airport
 * terminal (the airfield representative point itself is empty grass,
 * QA rendered 2026-12-28 P2-3, so the tour stops at the T2 terminal
 * building) → park → Con Market → cathedral → Han Market → Han River Bridge →
 * Dragon Bridge → Cham Museum → Tran Thi Ly Bridge → My Khe Beach.
 * The three still-outside-coverage landmarks (Ngu Hanh Son, Linh Ung,
 * Son Tra) are deliberately not tour stops; they stay reachable by
 * search and deep-link with their honest outside-coverage note.
 */
export const TOUR_ROUTE_IDS: readonly string[] = [
  'cau-song-han',
  'song-han',
  'ham-bach-dang',
  'nga-6-cau-rong',
  'cau-rong',
  'bai-bien-my-khe',
];

export function tourRouteLandmarks(landmarks: readonly DaNangLandmark[] = ALL_LANDMARKS): DaNangLandmark[] {
  return TOUR_ROUTE_IDS.flatMap((id) => {
    const landmark = landmarks.find((entry) => entry.id === id);
    return landmark && isBuiltLandmark(landmark) ? [landmark] : [];
  });
}

/** How long the tour dwells at each stop after the flight lands. */
export const TOUR_DWELL_MS = 6000;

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
