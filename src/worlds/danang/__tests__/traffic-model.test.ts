import { describe, expect, it } from 'vitest';
import {
  routeLength,
  sampleRoute,
  stepTraffic,
  TRAFFIC_ACCEL_MS2,
  TRAFFIC_CRUISE_MS,
  TRAFFIC_LENGTH_METERS,
  type TrafficKind,
  type TrafficRoute,
  type TrafficVehicle,
} from '../traffic-model';

// Square loop: +Z along x=0, then +X along z=100, back down x=100, then -X.
const LOOP_ROUTE: TrafficRoute = {
  id: 'loop',
  loop: true,
  points: [
    { x: 0, z: 0, y: 0 },
    { x: 0, z: 100, y: 0 },
    { x: 100, z: 100, y: 10 },
    { x: 100, z: 0, y: 10 },
  ],
};

const OPEN_ROUTE: TrafficRoute = {
  id: 'open',
  loop: false,
  points: [
    { x: 0, z: 0, y: 0 },
    { x: 0, z: 50, y: 5 },
    { x: 50, z: 50, y: 5 },
  ],
};

function vehicle(partial: Partial<TrafficVehicle> & { id: string }): TrafficVehicle {
  const kind: TrafficKind = partial.kind ?? 'car';
  return {
    kind,
    routeId: 'loop',
    laneOffsetMeters: 0,
    distanceMeters: 0,
    speedMs: 0,
    cruiseSpeedMs: 10,
    lengthMeters: TRAFFIC_LENGTH_METERS[kind],
    ...partial,
  };
}

function runTraffic(
  vehicles: TrafficVehicle[],
  routes: Record<string, TrafficRoute>,
  seconds: number,
  onStep?: (current: TrafficVehicle[]) => void
): TrafficVehicle[] {
  let current = vehicles;
  const dt = 0.05;
  for (let t = 0; t < seconds; t += dt) {
    current = stepTraffic(current, routes, dt);
    onStep?.(current);
  }
  return current;
}

describe('traffic routes', () => {
  it('measures route length with and without the closing segment', () => {
    // Two flat 100 m sides plus two sides that climb/descend 10 m (the
    // closing segment drops from y=10 back to y=0).
    const climbingSide = Math.hypot(100, 10);
    expect(routeLength(LOOP_ROUTE)).toBeCloseTo(100 + climbingSide + 100 + climbingSide, 6);
    expect(routeLength(OPEN_ROUTE)).toBeCloseTo(Math.hypot(50, 5) + 50, 6);
  });

  it('samples position, elevation and heading along a route', () => {
    const start = sampleRoute(LOOP_ROUTE, 0);
    expect(start).toMatchObject({ x: 0, z: 0, y: 0 });
    expect(start.headingRad).toBeCloseTo(0, 10);

    const halfway = sampleRoute(LOOP_ROUTE, 50);
    expect(halfway.x).toBeCloseTo(0, 10);
    expect(halfway.z).toBeCloseTo(50, 10);
    expect(halfway.headingRad).toBeCloseTo(0, 10);

    // Second side runs toward +X, so heading is +90 degrees, climbing to y=10.
    const secondSide = sampleRoute(LOOP_ROUTE, 100 + Math.hypot(100, 10) / 2);
    expect(secondSide.x).toBeCloseTo(50, 6);
    expect(secondSide.z).toBeCloseTo(100, 6);
    expect(secondSide.y).toBeCloseTo(5, 6);
    expect(secondSide.headingRad).toBeCloseTo(Math.PI / 2, 10);
  });

  it('wraps distance on loop routes and clamps it on open routes', () => {
    const length = routeLength(LOOP_ROUTE);
    expect(sampleRoute(LOOP_ROUTE, length + 50)).toEqual(sampleRoute(LOOP_ROUTE, 50));
    expect(sampleRoute(LOOP_ROUTE, -50)).toEqual(sampleRoute(LOOP_ROUTE, length - 50));

    const beyondEnd = sampleRoute(OPEN_ROUTE, 10_000);
    expect(beyondEnd.x).toBeCloseTo(50, 10);
    expect(beyondEnd.z).toBeCloseTo(50, 10);
    const beforeStart = sampleRoute(OPEN_ROUTE, -10);
    expect(beforeStart).toMatchObject({ x: 0, z: 0, y: 0 });
  });

  it('offsets the sampled point to the right of travel for a positive lane offset', () => {
    // Travelling toward +Z, the right-hand side is -X.
    const offset = sampleRoute(LOOP_ROUTE, 50, 3);
    expect(offset.x).toBeCloseTo(-3, 10);
    expect(offset.z).toBeCloseTo(50, 10);
  });
});

describe('traffic stepping', () => {
  it('accelerates toward cruise speed under the kind accel limit and caps there', () => {
    const routes = { loop: LOOP_ROUTE };
    const start = [vehicle({ id: 'car-1', speedMs: 0, cruiseSpeedMs: 10 })];
    const firstStep = stepTraffic(start, routes, 0.05);
    expect(firstStep[0].speedMs).toBeLessThanOrEqual(TRAFFIC_ACCEL_MS2.car * 0.05 + 1e-9);

    const settled = runTraffic(start, routes, 12);
    expect(settled[0].speedMs).toBeLessThanOrEqual(10);
    expect(settled[0].speedMs).toBeGreaterThan(9.9);
  });

  it('caps cruise speed at the kind maximum from the exported ranges', () => {
    expect(TRAFFIC_CRUISE_MS.motorbike).toEqual({ min: 7, max: 11 });
    expect(TRAFFIC_CRUISE_MS.car).toEqual({ min: 8, max: 14 });
    expect(TRAFFIC_CRUISE_MS.bus).toEqual({ min: 7, max: 10 });
    const routes = { loop: LOOP_ROUTE };
    const start = [vehicle({ id: 'bus-1', kind: 'bus', speedMs: 0, cruiseSpeedMs: 99 })];
    const settled = runTraffic(start, routes, 20);
    expect(settled[0].speedMs).toBeLessThanOrEqual(TRAFFIC_CRUISE_MS.bus.max);
    expect(settled[0].speedMs).toBeGreaterThan(9.9);
  });

  it('keeps a follow gap behind a slower vehicle without overlapping', () => {
    const routes = { loop: LOOP_ROUTE };
    const leader = vehicle({ id: 'leader', distanceMeters: 60, speedMs: 7, cruiseSpeedMs: 7 });
    const follower = vehicle({ id: 'follower', distanceMeters: 30, speedMs: 11, cruiseSpeedMs: 11 });
    const minSpacing = (leader.lengthMeters + follower.lengthMeters) / 2 + 1;

    let smallestGap = Number.POSITIVE_INFINITY;
    const settled = runTraffic([leader, follower], routes, 25, (current) => {
      const gap = current[0].distanceMeters - current[1].distanceMeters;
      smallestGap = Math.min(smallestGap, gap);
    });

    expect(smallestGap).toBeGreaterThanOrEqual(minSpacing - 1e-9);
    expect(settled[1].speedMs).toBeLessThanOrEqual(settled[0].speedMs + 0.5);
    expect(settled[0].distanceMeters - settled[1].distanceMeters).toBeGreaterThanOrEqual(minSpacing - 1e-9);
  });

  it('queues behind a stopped vehicle without overlapping', () => {
    const routes = { loop: LOOP_ROUTE };
    const stopped = vehicle({ id: 'stopped', distanceMeters: 80, speedMs: 0, cruiseSpeedMs: 0 });
    const follower = vehicle({ id: 'follower', distanceMeters: 40, speedMs: 11, cruiseSpeedMs: 11 });
    const minSpacing = (stopped.lengthMeters + follower.lengthMeters) / 2 + 1;

    let smallestGap = Number.POSITIVE_INFINITY;
    const settled = runTraffic([stopped, follower], routes, 15, (current) => {
      smallestGap = Math.min(smallestGap, current[0].distanceMeters - current[1].distanceMeters);
    });

    expect(smallestGap).toBeGreaterThanOrEqual(minSpacing - 1e-9);
    expect(settled[1].speedMs).toBeLessThan(0.5);
    expect(settled[0].distanceMeters - settled[1].distanceMeters).toBeLessThan(minSpacing + 4);
  });

  it('does not follow a vehicle in a different lane', () => {
    const routes = { loop: LOOP_ROUTE };
    const slow = vehicle({ id: 'slow', laneOffsetMeters: 0, distanceMeters: 60, speedMs: 7, cruiseSpeedMs: 7 });
    const fast = vehicle({ id: 'fast', laneOffsetMeters: 3.5, distanceMeters: 30, speedMs: 11, cruiseSpeedMs: 11 });
    const settled = runTraffic([slow, fast], routes, 10);
    expect(settled[1].speedMs).toBeGreaterThan(10.9);
    expect(settled[1].distanceMeters).toBeGreaterThan(settled[0].distanceMeters);
  });

  it('wraps vehicle distance around a loop route', () => {
    const routes = { loop: LOOP_ROUTE };
    const length = routeLength(LOOP_ROUTE);
    const start = [vehicle({ id: 'looper', distanceMeters: length - 5, speedMs: 10, cruiseSpeedMs: 10 })];
    const settled = runTraffic(start, routes, 2);
    expect(settled[0].distanceMeters).toBeGreaterThanOrEqual(0);
    expect(settled[0].distanceMeters).toBeLessThan(length);
    expect(settled[0].distanceMeters).toBeCloseTo(15, 0);
  });

  it('stops at the end of an open route', () => {
    const routes = { open: OPEN_ROUTE };
    const start = [vehicle({ id: 'finisher', routeId: 'open', distanceMeters: 0, speedMs: 10, cruiseSpeedMs: 10 })];
    const settled = runTraffic(start, routes, 30);
    expect(settled[0].distanceMeters).toBeCloseTo(routeLength(OPEN_ROUTE), 6);
    expect(settled[0].speedMs).toBe(0);
  });

  it('is deterministic and does not mutate its inputs', () => {
    const routes = new Map([['loop', LOOP_ROUTE]]);
    const start = [
      vehicle({ id: 'a', distanceMeters: 60, speedMs: 7, cruiseSpeedMs: 7 }),
      vehicle({ id: 'b', distanceMeters: 30, speedMs: 11, cruiseSpeedMs: 11 }),
    ];
    const snapshot = JSON.parse(JSON.stringify(start)) as TrafficVehicle[];
    const first = runTraffic(start, Object.fromEntries(routes), 5);
    const second = stepTraffic(start, routes, 0.05);
    const secondAgain = stepTraffic(start, routes, 0.05);
    expect(second).toEqual(secondAgain);
    expect(first).not.toEqual(start);
    expect(start).toEqual(snapshot);
  });
});
