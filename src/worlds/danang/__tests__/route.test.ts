import { describe, expect, it } from 'vitest';
import { ResourceScope } from '@/engine/core/resources';
import {
  buildRouteCompletion,
  ROUTE_CROSS_STREETS,
  ROUTE_LEVEL_Y,
  ROUTE_WAYPOINTS,
  routeCorridorFactor,
  routeFlattenedElevation,
  routeLengthMeters,
  routeMaxSlope,
  routeProfileAt,
  sampleRoute,
} from '../route';

describe('Han-Bach Dang-Dragon route', () => {
  it('spans Han Bridge to Dragon Bridge east bank, ~2 km', () => {
    expect(routeLengthMeters()).toBeGreaterThan(1900);
    expect(routeLengthMeters()).toBeLessThan(2300);
    expect(ROUTE_WAYPOINTS[0]!.label).toBe('han-bridge-west-deck');
    expect(ROUTE_WAYPOINTS[ROUTE_WAYPOINTS.length - 1]!.label).toBe('dragon-bridge-east');
  });

  it('T1 audit: centreline elevation continuous every 10 m, slope bounded', () => {
    const samples = sampleRoute(10);
    expect(samples.length).toBeGreaterThan(180);
    for (let i = 1; i < samples.length; i++) {
      const dy = Math.abs(samples[i]!.y - samples[i - 1]!.y);
      // No step/cliff: at most 0.8 m rise per 10 m sample.
      expect(dy).toBeLessThan(0.8);
    }
    expect(routeMaxSlope(10)).toBeLessThan(0.08);
  });

  it('profile: Han deck 11.18, Bach Dang level, raised Dragon deck 15.18', () => {
    expect(routeProfileAt(2500, -1945).y).toBeCloseTo(11.18, 1);
    expect(routeProfileAt(2449.7, -1746.5).y).toBeCloseTo(ROUTE_LEVEL_Y, 5);
    expect(routeProfileAt(2345.5, -1034.7).y).toBeCloseTo(ROUTE_LEVEL_Y, 5);
    expect(routeProfileAt(2700, -752).y).toBeCloseTo(15.18, 1);
    // Approach ramp stays gentle (<8% by the slope audit above).
  });

  it('corridor flattens DSM noise on the road, leaves far terrain alone', () => {
    // Noisy DSM 9 m on Bach Dang north -> designed level.
    expect(routeFlattenedElevation(2449.7, -1746.5, 9)).toBeCloseTo(ROUTE_LEVEL_Y, 5);
    expect(routeFlattenedElevation(2437, -1573.2, 2)).toBeCloseTo(ROUTE_LEVEL_Y, 5);
    expect(routeCorridorFactor(2000, -1500)).toBe(0);
    expect(routeFlattenedElevation(2000, -1500, 6.8)).toBe(6.8);
  });

  it('T4 traversal simulation both directions: no stuck/fall/teleport', () => {
    for (const samples of [sampleRoute(10), [...sampleRoute(10)].reverse()]) {
      let prev = samples[0]!;
      for (const sample of samples.slice(1)) {
        const step = Math.hypot(sample.x - prev.x, sample.z - prev.z);
        expect(step).toBeGreaterThan(0);
        expect(step).toBeLessThan(15);
        // Ground under the traveller equals the designed profile.
        expect(routeFlattenedElevation(sample.x, sample.z, 9)).toBeCloseTo(sample.y, 1);
        prev = sample;
      }
    }
  });

  it('cross streets are the real OSM junctions between the bridges', () => {
    const names = ROUTE_CROSS_STREETS.map((cross) => cross.name);
    expect(names).toContain('Đường Lê Duẩn');
    expect(names).toContain('Đường Hùng Vương');
    expect(names).toContain('Đường Nguyễn Văn Linh');
    for (const cross of ROUTE_CROSS_STREETS) {
      expect(routeProfileAt(cross.x, cross.z).distanceMeters).toBeLessThan(30);
    }
  });
});

describe('route promenade life (owner QA)', () => {
  it('north stretch builds merged with promenade furniture colliders', () => {
    const scope = new ResourceScope();
    try {
      const built = buildRouteCompletion(scope);
      expect(built.triangles).toBeGreaterThan(1000);
      expect(built.triangles).toBeLessThan(60_000);
      // Palm/bench/cafe/people colliders on the promenade (east of
      // the carriageway) in addition to the railing line.
      const promenadeColliders = built.colliders.filter((c) => c.kind === 'circle' && c.z < -1100 && c.z > -1900);
      expect(promenadeColliders.length).toBeGreaterThan(20);
    } finally {
      scope.dispose();
    }
  });
});
