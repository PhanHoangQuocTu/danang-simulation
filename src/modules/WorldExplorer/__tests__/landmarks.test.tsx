import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import { messages } from '@/messages';
import { DANANG_LANDMARKS } from '@/worlds/danang/data/danang-landmarks';
import {
  ALL_LANDMARKS,
  CORRIDOR_LANDMARKS,
  corridorMinimapLabels,
  easeInOutCubic,
  filterLandmarks,
  flyDurationMs,
  interpolateYaw,
  isInsideCoverage,
  landmarkWorldPosition,
  normalizeSearchText,
  resolveFlyTarget,
  sortLandmarksByDistance,
} from '../landmarks';
import { LandmarkPanel } from '../components/LandmarkPanel';
import type { WorldExplorerModel } from '../hooks/useWorldExplorer';

vi.mock('@/hooks', async () => await import('@/hooks/useTranslations'));

const byId = (id: string) => {
  const landmark = DANANG_LANDMARKS.find((entry) => entry.id === id);
  if (!landmark) throw new Error(`missing landmark ${id}`);
  return landmark;
};

describe('landmark dataset', () => {
  it('carries OSM provenance for every entry and unique ids', () => {
    expect(DANANG_LANDMARKS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(DANANG_LANDMARKS.map((entry) => entry.id)).size).toBe(DANANG_LANDMARKS.length);
    for (const landmark of DANANG_LANDMARKS) {
      expect(landmark.osmId).toBeGreaterThan(0);
      expect(['node', 'way', 'relation']).toContain(landmark.osmType);
      expect(landmark.latitudeDeg).toBeGreaterThan(15.9);
      expect(landmark.latitudeDeg).toBeLessThan(16.2);
      expect(landmark.longitudeDeg).toBeGreaterThan(108.1);
      expect(landmark.longitudeDeg).toBeLessThan(108.35);
    }
  });

  it('derives inside-coverage from the bbox, honestly flagging still-outside landmarks', () => {
    expect(isInsideCoverage(byId('san-bay-quoc-te-da-nang'))).toBe(true);
    expect(isInsideCoverage(byId('cong-vien-29-thang-3'))).toBe(true);
    // Formerly outside the 3 km pilot, inside the 7.2 km coverage window
    // since the 2026-12-28 expansion:
    expect(isInsideCoverage(byId('cau-rong'))).toBe(true);
    expect(isInsideCoverage(byId('bai-bien-my-khe'))).toBe(true);
    expect(isInsideCoverage(byId('cho-con'))).toBe(true);
    expect(isInsideCoverage(byId('cau-thuan-phuoc'))).toBe(true);
    // Still honestly outside the coverage window:
    expect(isInsideCoverage(byId('ngu-hanh-son'))).toBe(false);
    expect(isInsideCoverage(byId('chua-linh-ung'))).toBe(false);
    expect(isInsideCoverage(byId('ban-dao-son-tra'))).toBe(false);
    expect(DANANG_LANDMARKS.filter((entry) => isInsideCoverage(entry))).toHaveLength(34);
  });
});

describe('landmark search filtering', () => {
  it('normalizes Vietnamese diacritics and case', () => {
    expect(normalizeSearchText('Cầu Rồng')).toBe('cau rong');
    expect(normalizeSearchText('Đà Nẵng')).toBe('da nang');
    expect(normalizeSearchText('  CHỢ Hàn ')).toBe('cho han');
  });

  it('matches without diacritics in both languages', () => {
    expect(filterLandmarks('cau rong').map((entry) => entry.id)).toContain('cau-rong');
    expect(filterLandmarks('dragon').map((entry) => entry.id)).toContain('cau-rong');
    // Corridor phase: markets are hidden from default search.
    expect(filterLandmarks('CHO')).toEqual([]);
    expect(filterLandmarks('CHO', ALL_LANDMARKS).length).toBeGreaterThanOrEqual(4);
    expect(filterLandmarks('my khe')).toEqual([]);
    expect(filterLandmarks('tran thi ly')).toEqual([]);
    expect(filterLandmarks('khong-ton-tai-xyz')).toEqual([]);
    // Hand-built waterfront places (playtest 2026-12-30).
    expect(filterLandmarks('apec').map((entry) => entry.id)).toContain('cong-vien-apec');
    expect(filterLandmarks('tinh yeu').map((entry) => entry.id)).toContain('cau-tinh-yeu');
    expect(filterLandmarks('love bridge').map((entry) => entry.id)).toContain('cau-tinh-yeu');
    expect(filterLandmarks('marina').map((entry) => entry.id)).toContain('tau-marina');
    expect(filterLandmarks('ca chep').map((entry) => entry.id)).toContain('tuong-ca-chep-hoa-rong');
    expect(filterLandmarks('')).toHaveLength(CORRIDOR_LANDMARKS.length);
    expect(CORRIDOR_LANDMARKS).toHaveLength(14);
    // New corridor entries are searchable by name and alias.
    expect(filterLandmarks('pho di bo').map((e) => e.id)).toContain('pho-di-bo-bach-dang');
    expect(filterLandmarks('bach dang').map((e) => e.id)).toContain('pho-di-bo-bach-dang');
    expect(filterLandmarks('hilton').map((e) => e.id)).toContain('hilton-da-nang');
    expect(filterLandmarks('marriott').map((e) => e.id)).toContain('courtyard-by-marriott');
    expect(filterLandmarks('green plaza').map((e) => e.id)).toContain('green-plaza');
    expect(filterLandmarks('vtv8').map((e) => e.id)).toContain('vtv8');
  });
});

describe('landmark distance sorting', () => {
  it('sorts nearest first from the player and keeps order without a position', () => {
    const all = filterLandmarks('');
    // Standing at the Love Bridge viewpoint: it must come first.
    const sorted = sortLandmarksByDistance(all, { x: 2910, z: -980 });
    expect(sorted[0].id).toBe('cau-tinh-yeu');
    expect(sorted.map((entry) => entry.id)).toContain('cong-vien-apec');
    expect(sortLandmarksByDistance(all, null).map((entry) => entry.id)).toEqual(all.map((entry) => entry.id));
    // Input not mutated.
    expect(all[0].id).not.toBe('cau-tinh-yeu');
  });
});

describe('landmark world projection and fly target', () => {
  it('projects lat/lon through the WGS84 anchor math', () => {
    const airport = landmarkWorldPosition(byId('san-bay-quoc-te-da-nang'));
    // Airport is south-west of the 16.0544/108.2022 anchor.
    expect(airport.x).toBeLessThan(0);
    expect(airport.z).toBeGreaterThan(0);
    const dragon = landmarkWorldPosition(byId('cau-rong'));
    // Dragon Bridge is ~2.7 km east and ~0.75 km north of the anchor.
    expect(dragon.x).toBeGreaterThan(2600);
    expect(dragon.x).toBeLessThan(2900);
    expect(dragon.z).toBeLessThan(-650);
    expect(dragon.z).toBeGreaterThan(-850);
  });

  it('teleports a bridge landmark onto the deck sidewalk facing along the bridge', () => {
    const coverage = { minXMeters: -1500, maxXMeters: 5700, minZMeters: -5100, maxZMeters: 2100 };
    const boundary = {
      kind: 'rect',
      minXMeters: -1470,
      maxXMeters: 5670,
      minZMeters: -5070,
      maxZMeters: 2070,
    } as const;
    for (const id of ['cau-rong', 'cau-song-han', 'cau-tran-thi-ly', 'cau-thuan-phuoc']) {
      const target = resolveFlyTarget(byId(id), coverage, boundary);
      const point = landmarkWorldPosition(byId(id));
      expect(target.clamped).toBe(false);
      // On the deck: 14 m south of the centreline point (south
      // sidewalk), not 170 m away in the river.
      expect(target.distanceToLandmarkMeters).toBeCloseTo(14, 0);
      expect(target.z).toBeGreaterThan(point.z + 10);
      expect(Math.abs(target.x - point.x)).toBeLessThan(6);
      // Facing east along the deck (camera behind to the west).
      expect(target.cameraYaw).toBeCloseTo(-Math.PI / 2, 5);
    }
    // River landmark stands on the west bank, not mid-river.
    const river = resolveFlyTarget(byId('song-han'), coverage, boundary);
    const riverPoint = landmarkWorldPosition(byId('song-han'));
    expect(river.x).toBeLessThan(riverPoint.x - 150);
  });

  it('frames beach and airport viewpoints by category', () => {
    const coverage = { minXMeters: -1500, maxXMeters: 5700, minZMeters: -5100, maxZMeters: 2100 };
    const boundary = {
      kind: 'rect',
      minXMeters: -1470,
      maxXMeters: 5670,
      minZMeters: -5070,
      maxZMeters: 2070,
    } as const;
    const beach = resolveFlyTarget(byId('bai-bien-my-khe'), coverage, boundary);
    expect(beach.distanceToLandmarkMeters).toBeCloseTo(80, 0);
    // Inland viewpoint: closer to the anchor than the beach point, so
    // the camera looks east across the sand to the sea.
    const beachPoint = landmarkWorldPosition(byId('bai-bien-my-khe'));
    expect(Math.hypot(beach.x, beach.z)).toBeLessThan(Math.hypot(beachPoint.x, beachPoint.z));
    const airport = resolveFlyTarget(byId('san-bay-quoc-te-da-nang'), coverage, boundary);
    expect(airport.distanceToLandmarkMeters).toBeCloseTo(110, 0);
    // Beyond the airfield point looking back north-east, where the
    // terminals actually are (QA rendered 2026-12-28, P2-3).
    const airportPoint = landmarkWorldPosition(byId('san-bay-quoc-te-da-nang'));
    expect(Math.hypot(airport.x, airport.z)).toBeGreaterThan(Math.hypot(airportPoint.x, airportPoint.z));
  });

  it('clamps the viewpoint into the synthetic world and reports it', () => {
    const coverage = { minXMeters: -90, maxXMeters: 90, minZMeters: -90, maxZMeters: 90 };
    const target = resolveFlyTarget(byId('cau-rong'), coverage, { kind: 'circle', radiusMeters: 68 });
    expect(target.clamped).toBe(true);
    expect(Math.hypot(target.x, target.z)).toBeLessThanOrEqual(68.001);
    expect(target.distanceToLandmarkMeters).toBeGreaterThan(2000);
  });

  it('clamps the viewpoint into the DEM rect boundary for a still-outside landmark', () => {
    const coverage = { minXMeters: -1500, maxXMeters: 5700, minZMeters: -5100, maxZMeters: 2100 };
    const boundary = {
      kind: 'rect',
      minXMeters: -1470,
      maxXMeters: 5670,
      minZMeters: -5070,
      maxZMeters: 2070,
    } as const;
    const target = resolveFlyTarget(byId('ngu-hanh-son'), coverage, boundary);
    expect(target.clamped).toBe(true);
    expect(target.x).toBeGreaterThanOrEqual(boundary.minXMeters);
    expect(target.x).toBeLessThanOrEqual(boundary.maxXMeters);
    expect(target.z).toBeLessThanOrEqual(boundary.maxZMeters);
  });

  it('bounds flight duration and eases symmetrically', () => {
    expect(flyDurationMs(10)).toBe(650);
    expect(flyDurationMs(100000)).toBe(4200);
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5);
    expect(easeInOutCubic(1)).toBe(1);
    expect(interpolateYaw(3.1, -3.1, 0.5)).toBeCloseTo(Math.PI, 1);
  });
});

describe('landmark panel interaction', () => {
  const renderPanel = () => {
    const selectLandmark = vi.fn();
    const setLandmarkPanelOpen = vi.fn();
    const model = {
      t: (key: string) => key,
      landmarkPanelOpen: true,
      setLandmarkPanelOpen,
      selectedLandmark: null,
      selectedFlyTarget: null,
      selectLandmark,
      clearLandmark: vi.fn(),
      landmarkMarkersVisible: true,
      setLandmarkMarkersVisible: vi.fn(),
      snapshot: null,
    } as unknown as WorldExplorerModel;
    render(
      <NextIntlClientProvider locale='vi' messages={messages.vi}>
        <LandmarkPanel model={model} />
      </NextIntlClientProvider>
    );
    return { selectLandmark, setLandmarkPanelOpen };
  };

  it('filters by diacritic-free query and selects with Enter', () => {
    const { selectLandmark } = renderPanel();
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'cau rong' } });
    expect(screen.getByRole('option', { name: /Cầu Rồng/ })).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(selectLandmark).toHaveBeenCalledWith(expect.objectContaining({ id: 'cau-rong' }));
  });

  it('moves the highlight with arrow keys and closes with Escape', () => {
    const { selectLandmark, setLandmarkPanelOpen } = renderPanel();
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'cau' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(selectLandmark).toHaveBeenCalledOnce();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(setLandmarkPanelOpen).toHaveBeenCalledWith(false);
  });

  it('shows an honest empty state when nothing matches', () => {
    renderPanel();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'xyz-khong-co' } });
    expect(screen.getByText(messages.vi.worldExplorer.landmarkNoResults)).toBeInTheDocument();
  });
});

describe('corridor minimap labels', () => {
  it('labels only corridor places inside the visible span, clamped to bounds', () => {
    const labels = corridorMinimapLabels({ x: 2361, z: -880 }, 900);
    const ids = labels.map((label) => label.id);
    expect(ids).toContain('pho-di-bo-bach-dang');
    expect(ids).toContain('cau-rong');
    expect(ids).not.toContain('bai-bien-my-khe');
    expect(ids).not.toContain('cau-tran-thi-ly');
    for (const label of labels) {
      expect(label.u).toBeGreaterThanOrEqual(0.02);
      expect(label.u).toBeLessThanOrEqual(0.98);
      expect(label.v).toBeGreaterThanOrEqual(0.02);
      expect(label.v).toBeLessThanOrEqual(0.98);
    }
    // Far outside the corridor: no labels leak in.
    expect(corridorMinimapLabels({ x: 0, z: 0 }, 200)).toEqual([]);
    expect(corridorMinimapLabels({ x: 2361, z: -880 }, 0)).toEqual([]);
  });

  it('shows the hidden-phase notice on an outside-corridor card', () => {
    const model = {
      t: (key: string) => key,
      landmarkPanelOpen: false,
      setLandmarkPanelOpen: vi.fn(),
      selectedLandmark: byId('bai-bien-my-khe'),
      selectedFlyTarget: null,
      selectLandmark: vi.fn(),
      clearLandmark: vi.fn(),
      copyLandmarkLink: vi.fn(async () => true),
      landmarkMarkersVisible: true,
      setLandmarkMarkersVisible: vi.fn(),
      snapshot: null,
    } as unknown as WorldExplorerModel;
    render(
      <NextIntlClientProvider locale='vi' messages={messages.vi}>
        <LandmarkPanel model={model} />
      </NextIntlClientProvider>
    );
    expect(screen.getByText(messages.vi.worldExplorer.landmarkHiddenPhase)).toBeInTheDocument();
  });
});
