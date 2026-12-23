import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { geoToWorld } from '@/engine/geospatial/core';
import { ellipsoidalToOrthometricMeters } from '@/engine/geospatial/egm2008';
import { GridDemProvider } from '@/world-core/terrain/grid';
import { danangDemPilotGridInput } from '../danang-dem-pilot';
import { DANANG_GEO_REFERENCE } from '../../georeference';

interface OpenAltimetryAtl08Response {
  product: string;
  trackId: number;
  series: {
    beam: string;
    beam_number: number;
    isStrongBeam: boolean;
    lat_lon_elev_canopy: [number, number, number, number][];
  }[];
}

const ARCHIVE_FILES = [
  { date: '2021-11-04', file: 'docs/audit/verification-2026-12-23/icesat2/atl08-659-2021-11-04.json' },
  { date: '2022-02-03', file: 'docs/audit/verification-2026-12-23/icesat2/atl08-659-2022-02-03.json' },
  { date: '2023-05-03', file: 'docs/audit/verification-2026-12-23/icesat2/atl08-659-2023-05-03.json' },
] as const;

function computeStats(residuals: number[]) {
  const n = residuals.length;
  const meanBias = residuals.reduce((a, b) => a + b, 0) / n;
  const abs = residuals.map((r) => Math.abs(r)).sort((a, b) => a - b);
  const mae = abs.reduce((a, b) => a + b, 0) / n;
  const rmse = Math.sqrt(residuals.reduce((a, b) => a + b * b, 0) / n);
  const medianAbs = abs[Math.floor(n / 2)];
  const le90 = abs[Math.min(n - 1, Math.floor(n * 0.9))];
  const min = Math.min(...residuals);
  const max = Math.max(...residuals);
  return { n, meanBias, mae, rmse, medianAbs, le90, min, max };
}

describe('independent NASA ICESat-2 ATL08 vertical validation against Copernicus GLO-30 pilot', () => {
  it('validates all 104 archived ATL08 laser checkpoints using GridDemProvider + EGM2008', () => {
    const provider = new GridDemProvider(danangDemPilotGridInput());
    try {
      const allResiduals: number[] = [];
      const strongResiduals: number[] = [];
      const perDateCounts: Record<string, number> = {};

      for (const entry of ARCHIVE_FILES) {
        const raw = readFileSync(resolve(process.cwd(), entry.file), 'utf8');
        const payload = JSON.parse(raw) as OpenAltimetryAtl08Response;
        expect(payload.product).toBe('ATL08');
        expect(payload.trackId).toBe(659);
        let dateCount = 0;

        for (const beam of payload.series) {
          for (const [lat, lon, hEllipsoid] of beam.lat_lon_elev_canopy) {
            const world = geoToWorld(
              {
                latitudeDeg: lat,
                longitudeDeg: lon,
                ellipsoidalHeightMeters: hEllipsoid,
              },
              DANANG_GEO_REFERENCE.reference
            );
            const sample = provider.sampleElevation(world.x, world.z);
            if (sample.status !== 'ok' || sample.elevationMeters === null) continue;
            // Convert ICESat-2 WGS84 ellipsoidal terrain elevation to orthometric EGM2008
            // so both datasets are compared on the same vertical datum (EGM2008).
            const atl08Orthometric = ellipsoidalToOrthometricMeters(hEllipsoid, lat, lon);
            const residual = sample.elevationMeters - atl08Orthometric;
            allResiduals.push(residual);
            if (beam.isStrongBeam) strongResiduals.push(residual);
            dateCount++;
          }
        }
        perDateCounts[entry.date] = dateCount;
      }

      const allStats = computeStats(allResiduals);
      const strongStats = computeStats(strongResiduals);

      console.info('ICESat-2 ATL08 vs Copernicus GLO-30 (EGM2008):', {
        perDateCounts,
        allBeams: Object.fromEntries(Object.entries(allStats).map(([k, v]) => [k, Number(v.toFixed(3))])),
        strongBeams: Object.fromEntries(Object.entries(strongStats).map(([k, v]) => [k, Number(v.toFixed(3))])),
      });

      expect(allStats.n).toBe(104);
      expect(strongStats.n).toBeGreaterThan(50);
      // Copernicus GLO-30 published spec is <4 m absolute vertical accuracy (90% LE) on bare terrain;
      // on urban DSM vs bare-earth ATL08 terrain, assert realistic measured bounds.
      expect(allStats.rmse).toBeLessThan(6);
      expect(strongStats.rmse).toBeLessThan(6);
    } finally {
      provider.dispose();
    }
  });
});
