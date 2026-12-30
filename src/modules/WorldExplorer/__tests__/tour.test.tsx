import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { messages } from '@/messages';
import { DANANG_LANDMARKS } from '@/worlds/danang/data/danang-landmarks';
import { isInsideCoverage } from '../landmarks';
import {
  copyTextToClipboard,
  findLandmarkBySlug,
  landmarkDeepLinkUrl,
  landmarkSlug,
  parseLandmarkDeepLink,
  tourReducer,
  tourNarration,
  tourRouteLandmarks,
  TOUR_DWELL_MS,
  TOUR_IDLE,
  TOUR_ROUTE_IDS,
  type TourState,
} from '../tour';
import { LandmarkPanel } from '../components/LandmarkPanel';
import { TourPanel } from '../components/TourPanel';
import type { WorldExplorerModel } from '../hooks/useWorldExplorer';

vi.mock('@/hooks', async () => await import('@/hooks/useTranslations'));

const byId = (id: string) => {
  const landmark = DANANG_LANDMARKS.find((entry) => entry.id === id);
  if (!landmark) throw new Error(`missing landmark ${id}`);
  return landmark;
};

describe('landmark slugs and deep-links', () => {
  it('uses the stable diacritic-free dataset id as the canonical slug', () => {
    expect(landmarkSlug(byId('cau-rong'))).toBe('cau-rong');
    expect(landmarkSlug(byId('nha-tho-chinh-toa'))).toBe('nha-tho-chinh-toa');
    for (const landmark of DANANG_LANDMARKS) {
      expect(landmarkSlug(landmark)).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
  });

  it('resolves canonical slugs, short aliases and case variants', () => {
    expect(findLandmarkBySlug('cau-rong')?.id).toBe('cau-rong');
    expect(findLandmarkBySlug('my-khe')?.id).toBe('bai-bien-my-khe');
    expect(findLandmarkBySlug('CAU-RONG')?.id).toBe('cau-rong');
    expect(findLandmarkBySlug('  cho-han  ')?.id).toBe('cho-han');
  });

  it('parses ?landmark= combined with terrain/gis parameters', () => {
    expect(parseLandmarkDeepLink('?terrain=dem&gis=real&landmark=cau-rong')?.id).toBe('cau-rong');
    expect(parseLandmarkDeepLink('?landmark=my-khe&terrain=dem')?.id).toBe('bai-bien-my-khe');
    // Still-outside-coverage landmarks deep-link like any other; the
    // info card keeps its honest outside-coverage note.
    expect(parseLandmarkDeepLink('?landmark=ngu-hanh-son')?.id).toBe('ngu-hanh-son');
  });

  it('ignores invalid or missing slugs safely', () => {
    expect(parseLandmarkDeepLink('?landmark=khong-ton-tai')).toBeNull();
    expect(parseLandmarkDeepLink('?landmark=')).toBeNull();
    expect(parseLandmarkDeepLink('?terrain=dem&gis=real')).toBeNull();
    expect(parseLandmarkDeepLink('')).toBeNull();
    expect(findLandmarkBySlug(null)).toBeNull();
    expect(findLandmarkBySlug(undefined)).toBeNull();
  });

  it('builds deep-link URLs preserving other parameters and the hash', () => {
    const url = landmarkDeepLinkUrl('https://example.test/vi?terrain=dem&gis=real#map', byId('cau-rong'));
    expect(url).toBe('https://example.test/vi?terrain=dem&gis=real&landmark=cau-rong#map');
    const replaced = landmarkDeepLinkUrl(url, byId('cho-han'));
    expect(replaced).toContain('landmark=cho-han');
    expect(replaced).not.toContain('cau-rong');
    const cleared = landmarkDeepLinkUrl(replaced, null);
    expect(cleared).toBe('https://example.test/vi?terrain=dem&gis=real#map');
  });
});

describe('copy link clipboard fallback', () => {
  it('uses the async Clipboard API when available', async () => {
    const writeText = vi.fn(async () => undefined);
    await expect(copyTextToClipboard('https://example.test/?landmark=cau-rong', { writeText })).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('https://example.test/?landmark=cau-rong');
  });

  it('falls back when the Clipboard API is blocked', async () => {
    const writeText = vi.fn(async () => {
      throw new Error('denied');
    });
    const fallbackCopy = vi.fn(() => true);
    await expect(copyTextToClipboard('x', { writeText, fallbackCopy })).resolves.toBe(true);
    expect(fallbackCopy).toHaveBeenCalledWith('x');
  });

  it('reports failure honestly when both paths fail', async () => {
    await expect(copyTextToClipboard('x', { fallbackCopy: () => false })).resolves.toBe(false);
  });
});

describe('tour route', () => {
  it('is a curated built-places loop, every stop inside the coverage window', () => {
    const route = tourRouteLandmarks();
    expect(route.map((entry) => entry.id)).toEqual([...TOUR_ROUTE_IDS]);
    expect(route).toHaveLength(10);
    for (const stop of route) expect(isInsideCoverage(stop)).toBe(true);
    expect(route[0].id).toBe('cau-song-han');
    expect(route[route.length - 1].id).toBe('cau-tinh-yeu');
    expect(route.map((e) => e.id)).not.toContain('bai-bien-my-khe');
    expect(route.map((e) => e.id)).not.toContain('cau-tran-thi-ly');
    expect(TOUR_DWELL_MS).toBeGreaterThanOrEqual(4000);
    expect(route.map((entry) => entry.id)).toContain('cong-vien-apec');
    expect(route.map((entry) => entry.id)).toContain('cau-tinh-yeu');
    // Every stop carries a bilingual narration card with real facts.
    for (const stop of route) {
      const narration = tourNarration(stop.id);
      expect(narration?.vi.length).toBeGreaterThan(40);
      expect(narration?.en.length).toBeGreaterThan(40);
    }
    expect(tourNarration('cau-rong')?.vi).toContain('666');
    expect(tourNarration('cau-song-han')?.vi).toContain('23:00');
    expect(tourNarration('khong-co')).toBeNull();
    expect(findLandmarkBySlug('apec')?.id).toBe('cong-vien-apec');
    expect(findLandmarkBySlug('love-bridge')?.id).toBe('cau-tinh-yeu');
    expect(findLandmarkBySlug('marina')?.id).toBe('tau-marina');
    expect(findLandmarkBySlug('ca-chep')?.id).toBe('tuong-ca-chep-hoa-rong');
  });
});

describe('tour state machine', () => {
  const length = TOUR_ROUTE_IDS.length;
  const run = (events: Parameters<typeof tourReducer>[1][], from: TourState = TOUR_IDLE) =>
    events.reduce((state, event) => tourReducer(state, event, length), from);

  it('plays through stops: fly, dwell, advance, finish on the last dwell', () => {
    let state = run([{ type: 'start' }]);
    expect(state).toEqual({ status: 'playing', index: 0, phase: 'flying' });
    state = run([{ type: 'flight-done' }], state);
    expect(state.phase).toBe('dwelling');
    state = run([{ type: 'dwell-done' }], state);
    expect(state).toEqual({ status: 'playing', index: 1, phase: 'flying' });
    const lastDwell: TourState = { status: 'playing', index: length - 1, phase: 'dwelling' };
    expect(run([{ type: 'dwell-done' }], lastDwell).status).toBe('finished');
  });

  it('pauses and resumes without advancing', () => {
    const dwelling: TourState = { status: 'playing', index: 3, phase: 'dwelling' };
    const paused = run([{ type: 'pause' }], dwelling);
    expect(paused.status).toBe('paused');
    // A dwell timer firing while paused must not advance the tour.
    expect(run([{ type: 'dwell-done' }], paused)).toEqual(paused);
    expect(run([{ type: 'resume' }], paused)).toEqual(dwelling);
    // Landing while paused records the dwell phase for resume.
    const pausedFlying: TourState = { status: 'paused', index: 3, phase: 'flying' };
    expect(run([{ type: 'flight-done' }], pausedFlying).phase).toBe('dwelling');
  });

  it('next/prev move between stops and clamp at the ends', () => {
    const middle: TourState = { status: 'playing', index: 4, phase: 'dwelling' };
    expect(run([{ type: 'next' }], middle)).toEqual({ status: 'playing', index: 5, phase: 'flying' });
    expect(run([{ type: 'prev' }], middle)).toEqual({ status: 'playing', index: 3, phase: 'flying' });
    const first: TourState = { status: 'paused', index: 0, phase: 'dwelling' };
    expect(run([{ type: 'prev' }], first)).toEqual({ status: 'paused', index: 0, phase: 'flying' });
    const last: TourState = { status: 'playing', index: length - 1, phase: 'dwelling' };
    expect(run([{ type: 'next' }], last).status).toBe('finished');
  });

  it('stop and user-takeover cancel return to idle from any active state', () => {
    for (const status of ['playing', 'paused'] as const) {
      const active: TourState = { status, index: 2, phase: 'flying' };
      expect(run([{ type: 'stop' }], active)).toEqual(TOUR_IDLE);
      expect(run([{ type: 'cancel' }], active)).toEqual(TOUR_IDLE);
    }
    // Stale events in idle/finished states are ignored.
    expect(run([{ type: 'dwell-done' }, { type: 'next' }, { type: 'pause' }])).toEqual(TOUR_IDLE);
  });
});

describe('tour panel and copy-link UI', () => {
  const baseModel = (overrides: Record<string, unknown>) =>
    ({
      t: (key: string) => key,
      landmarkPanelOpen: false,
      setLandmarkPanelOpen: vi.fn(),
      selectedLandmark: null,
      selectedFlyTarget: null,
      selectLandmark: vi.fn(),
      clearLandmark: vi.fn(),
      copyLandmarkLink: vi.fn(async () => true),
      landmarkMarkersVisible: true,
      setLandmarkMarkersVisible: vi.fn(),
      snapshot: null,
      tour: TOUR_IDLE,
      tourRoute: tourRouteLandmarks(),
      startTour: vi.fn(),
      pauseTour: vi.fn(),
      resumeTour: vi.fn(),
      nextTourStop: vi.fn(),
      prevTourStop: vi.fn(),
      stopTour: vi.fn(),
      ...overrides,
    }) as unknown as WorldExplorerModel;

  it('shows progress with aria-live and wired pause/next/prev/exit controls', () => {
    const pauseTour = vi.fn();
    const nextTourStop = vi.fn();
    const stopTour = vi.fn();
    const model = baseModel({
      tour: { status: 'playing', index: 2, phase: 'dwelling' },
      pauseTour,
      nextTourStop,
      stopTour,
    });
    render(
      <NextIntlClientProvider locale='vi' messages={messages.vi}>
        <TourPanel model={model} />
      </NextIntlClientProvider>
    );
    const progress = screen.getByText(/Điểm 3\/10: Phố đi bộ Bạch Đằng/);
    expect(screen.getByText(/lát gạch đỏ/)).toBeInTheDocument();
    expect(progress).toHaveAttribute('aria-live', 'polite');
    fireEvent.click(screen.getByRole('button', { name: messages.vi.worldExplorer.tourPause }));
    expect(pauseTour).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: messages.vi.worldExplorer.tourNext }));
    expect(nextTourStop).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: messages.vi.worldExplorer.tourStop }));
    expect(stopTour).toHaveBeenCalledOnce();
  });

  it('shows the completion notice when finished and nothing when idle', () => {
    const { rerender } = render(
      <NextIntlClientProvider locale='vi' messages={messages.vi}>
        <TourPanel model={baseModel({ tour: { status: 'finished', index: 9, phase: 'dwelling' } })} />
      </NextIntlClientProvider>
    );
    expect(screen.getByText(messages.vi.worldExplorer.tourFinished)).toBeInTheDocument();
    expect(screen.getByText(messages.vi.worldExplorer.tourFinishedHint)).toBeInTheDocument();
    rerender(
      <NextIntlClientProvider locale='vi' messages={messages.vi}>
        <TourPanel model={baseModel({})} />
      </NextIntlClientProvider>
    );
    expect(screen.queryByText(messages.vi.worldExplorer.tourFinished)).not.toBeInTheDocument();
  });

  it('copies the deep link from the info card and reports the result', async () => {
    const copyLandmarkLink = vi.fn(async () => true);
    const model = baseModel({ selectedLandmark: byId('cau-rong'), copyLandmarkLink });
    render(
      <NextIntlClientProvider locale='vi' messages={messages.vi}>
        <LandmarkPanel model={model} />
      </NextIntlClientProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: messages.vi.worldExplorer.landmarkCopyLink }));
    expect(copyLandmarkLink).toHaveBeenCalledWith(expect.objectContaining({ id: 'cau-rong' }));
    expect(await screen.findByText(messages.vi.worldExplorer.landmarkLinkCopied)).toBeInTheDocument();
  });
});
