import { describe, expect, it } from 'vitest';
import { hanSwingAngleAt } from '../dragon-show';
import { stepTraffic, type TrafficRoute, type TrafficVehicle } from '../traffic-model';
import { bachDangWalkingStreet, opposingLightAt, trafficLightAt } from '../traffic-lights';

describe('traffic light cycle', () => {
  it('runs green 25s, yellow 3s, red 28s with countdown', () => {
    expect(trafficLightAt(0)).toEqual({ phase: 'green', countdownSeconds: 25, mustStop: false });
    expect(trafficLightAt(24.2).phase).toBe('green');
    expect(trafficLightAt(25).phase).toBe('yellow');
    expect(trafficLightAt(27.9).mustStop).toBe(true);
    expect(trafficLightAt(28)).toEqual({ phase: 'red', countdownSeconds: 28, mustStop: true });
    expect(trafficLightAt(55.5).countdownSeconds).toBe(1);
    expect(trafficLightAt(56).phase).toBe('green');
  });

  it('opposing approach is out of phase', () => {
    expect(opposingLightAt(0).phase).toBe('red');
    expect(opposingLightAt(28).phase).toBe('green');
  });
});

describe('Bach Dang walking street rule', () => {
  it('closed Fri-Sun 15:00-24:00, open otherwise at 40 km/h', () => {
    expect(bachDangWalkingStreet(5, 16).closedToTraffic).toBe(true);
    expect(bachDangWalkingStreet(6, 23.5).closedToTraffic).toBe(true);
    expect(bachDangWalkingStreet(0, 15).closedToTraffic).toBe(true);
    expect(bachDangWalkingStreet(1, 16).closedToTraffic).toBe(false);
    expect(bachDangWalkingStreet(5, 14).closedToTraffic).toBe(false);
    expect(bachDangWalkingStreet(5, 16).speedLimitKmh).toBe(40);
  });
});

describe('traffic stops at red stop line', () => {
  const route: TrafficRoute = {
    id: 'bach-dang-northbound',
    loop: false,
    points: [
      { x: 0, z: 200, y: 5 },
      { x: 0, z: -200, y: 5 },
    ],
  };
  const car: TrafficVehicle = {
    id: 'car-1',
    kind: 'car',
    routeId: route.id,
    laneOffsetMeters: 0,
    distanceMeters: 150,
    speedMs: 10,
    cruiseSpeedMs: 10,
    lengthMeters: 4.4,
  };

  it('brakes to a halt before an active line and proceeds when inactive', () => {
    const routes = new Map([[route.id, route]]);
    let vehicles = [car];
    for (let i = 0; i < 200; i++) {
      vehicles = stepTraffic(vehicles, routes, 0.1, [{ routeId: route.id, distanceMeters: 200, active: true }]);
    }
    // Front bumper at the line: centre = 200 - length/2 - 0.8.
    expect(vehicles[0]!.distanceMeters).toBeLessThanOrEqual(200 - 4.4 / 2 - 0.8 + 0.01);
    expect(vehicles[0]!.distanceMeters).toBeGreaterThan(190);
    expect(vehicles[0]!.speedMs).toBeLessThan(0.5);
    for (let i = 0; i < 100; i++) {
      vehicles = stepTraffic(vehicles, routes, 0.1, [{ routeId: route.id, distanceMeters: 200, active: false }]);
    }
    expect(vehicles[0]!.distanceMeters).toBeGreaterThan(210);
  });
});

describe('Han Bridge swing span', () => {
  it('opens ~23:00 weekends only, override forces open', () => {
    expect(hanSwingAngleAt(6, 22.5)).toBe(0);
    expect(hanSwingAngleAt(6, 23.2)).toBeGreaterThan(1.2);
    expect(hanSwingAngleAt(0, 23.35)).toBeLessThan(1.35);
    expect(hanSwingAngleAt(1, 23.2)).toBe(0);
    expect(hanSwingAngleAt(2, 12, 'swing')).toBeCloseTo(1.35, 5);
  });
});
