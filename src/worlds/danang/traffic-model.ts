/**
 * Pure ambient-traffic model for Da Nang streets: vehicles follow polyline
 * routes at a cruise speed and keep a follow gap behind the vehicle ahead in
 * the same lane. No THREE and no randomness inside the step — spawning (route,
 * lane, cruise speed within TRAFFIC_CRUISE_MS) is the caller's job, so a given
 * initial state always evolves identically.
 *
 * Heading convention matches the vehicle physics: `headingRad` 0 faces +Z and
 * the forward vector in XZ is `(sin(headingRad), cos(headingRad))`.
 * `distanceMeters` is measured along the route to the vehicle's centre;
 * `laneOffsetMeters` shifts the sampled position to the right of travel
 * (positive) or left (negative) when rendering.
 */

export type TrafficKind = 'motorbike' | 'car' | 'bus' | 'truck';

export interface TrafficPoint {
  x: number;
  z: number;
  y: number;
}

export interface TrafficRoute {
  id: string;
  points: TrafficPoint[];
  /** Loop routes wrap distance modulo the route length (last point joins first). */
  loop: boolean;
}

export interface RouteSample {
  x: number;
  z: number;
  y: number;
  headingRad: number;
}

export interface TrafficVehicle {
  id: string;
  kind: TrafficKind;
  routeId: string;
  laneOffsetMeters: number;
  distanceMeters: number;
  speedMs: number;
  cruiseSpeedMs: number;
  lengthMeters: number;
}

export type TrafficRoutesById = ReadonlyMap<string, TrafficRoute> | Readonly<Record<string, TrafficRoute>>;

/** Cruise-speed ranges to spawn within, in m/s (≈25–40 / 29–50 / 25–36 / 22–32 km/h). */
export const TRAFFIC_CRUISE_MS: Record<TrafficKind, { min: number; max: number }> = {
  motorbike: { min: 7, max: 11 },
  car: { min: 8, max: 14 },
  bus: { min: 7, max: 10 },
  truck: { min: 6, max: 9 },
};

/** Acceleration limit toward cruise speed, per kind, in m/s². */
export const TRAFFIC_ACCEL_MS2: Record<TrafficKind, number> = {
  motorbike: 2.2,
  car: 2,
  bus: 1.2,
  truck: 1,
};

/** Braking limit when closing on a slower vehicle ahead, per kind, in m/s². */
export const TRAFFIC_BRAKE_MS2: Record<TrafficKind, number> = {
  motorbike: 4.5,
  car: 4,
  bus: 3,
  truck: 2.8,
};

/** Typical vehicle lengths to spawn with, in metres. */
export const TRAFFIC_LENGTH_METERS: Record<TrafficKind, number> = {
  motorbike: 2,
  car: 4.5,
  bus: 11,
  truck: 8,
};

/** A single traffic step never integrates more than this, however large dt is. */
export const MAX_TRAFFIC_STEP_SECONDS = 0.25;

/** Minimum bumper-to-bumper clearance kept between queued vehicles. */
const MIN_BUMPER_GAP_METERS = 1;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function segmentLength(a: TrafficPoint, b: TrafficPoint): number {
  return Math.hypot(b.x - a.x, b.z - a.z, b.y - a.y);
}

/** Total route length in metres, including the closing segment on loop routes. */
export function routeLength(route: TrafficRoute): number {
  const { points } = route;
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    total += segmentLength(points[i], points[i + 1]);
  }
  if (route.loop) total += segmentLength(points[points.length - 1], points[0]);
  return total;
}

function normalizeDistance(route: TrafficRoute, distanceMeters: number): number {
  const length = routeLength(route);
  if (length <= 0) return 0;
  if (!route.loop) return clamp(distanceMeters, 0, length);
  const wrapped = distanceMeters % length;
  return wrapped < 0 ? wrapped + length : wrapped;
}

/**
 * Position and heading at `distanceMeters` along the route. Loop routes wrap
 * (negative distances wrap too); open routes clamp to the ends. The optional
 * lane offset shifts the point sideways, positive to the right of travel.
 */
export function sampleRoute(route: TrafficRoute, distanceMeters: number, laneOffsetMeters = 0): RouteSample {
  const { points } = route;
  if (points.length === 0) throw new Error(`Traffic route "${route.id}" has no points`);
  if (points.length === 1) {
    return { x: points[0].x, z: points[0].z, y: points[0].y, headingRad: 0 };
  }

  let remaining = normalizeDistance(route, distanceMeters);
  const segmentCount = route.loop ? points.length : points.length - 1;

  for (let i = 0; i < segmentCount; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const segLength = segmentLength(a, b);
    const isLast = i === segmentCount - 1;
    if (segLength <= 0) continue;
    if (remaining <= segLength || isLast) {
      const t = clamp(remaining / segLength, 0, 1);
      const headingRad = Math.atan2(b.x - a.x, b.z - a.z);
      // Right of travel for forward (sin h, cos h) in XZ is (-cos h, sin h).
      const rightX = -Math.cos(headingRad);
      const rightZ = Math.sin(headingRad);
      return {
        x: a.x + (b.x - a.x) * t + rightX * laneOffsetMeters,
        z: a.z + (b.z - a.z) * t + rightZ * laneOffsetMeters,
        y: a.y + (b.y - a.y) * t,
        headingRad,
      };
    }
    remaining -= segLength;
  }

  // Unreachable for a route with a non-zero segment; kept for total safety.
  const last = points[points.length - 1];
  return { x: last.x, z: last.z, y: last.y, headingRad: 0 };
}

function lookupRoute(routesById: TrafficRoutesById, routeId: string): TrafficRoute | undefined {
  if (routesById instanceof Map) return routesById.get(routeId);
  return (routesById as Readonly<Record<string, TrafficRoute>>)[routeId];
}

/** Signed distance from `from` to `to` along the route, wrapped on loop routes. */
function aheadDelta(route: TrafficRoute, fromMeters: number, toMeters: number): number {
  if (!route.loop) return toMeters - fromMeters;
  const length = routeLength(route);
  if (length <= 0) return 0;
  const delta = (toMeters - fromMeters) % length;
  return delta < 0 ? delta + length : delta;
}

function sameLane(a: TrafficVehicle, b: TrafficVehicle): boolean {
  return a.routeId === b.routeId && Math.abs(a.laneOffsetMeters - b.laneOffsetMeters) < 0.01;
}

/** Centre-to-centre spacing below which two vehicles would overlap (plus clearance). */
function minSpacingMeters(a: TrafficVehicle, b: TrafficVehicle): number {
  return (a.lengthMeters + b.lengthMeters) / 2 + MIN_BUMPER_GAP_METERS;
}

/**
 * Advance all vehicles one step. Pure and deterministic: returns a new array
 * of new vehicle objects in the input order and never mutates its inputs.
 * Vehicles whose route is missing from `routesById` are returned unchanged.
 *
 * Each vehicle accelerates toward its cruise speed (capped at the kind's
 * cruise maximum) under its kind's accel limit. When the nearest vehicle
 * ahead in the same route and lane is inside the follow gap
 * (`ahead.length + speed * 0.8 + 4` metres, centre to centre), the target
 * speed drops to match that vehicle, scaled down further as the gap closes
 * toward the minimum spacing. A final positional pass guarantees queued
 * vehicles never overlap, even if braking alone could not stop in time.
 */
export interface TrafficStopLine {
  readonly routeId: string;
  /** Distance along the route of the stop line, metres. */
  readonly distanceMeters: number;
  /** When true (red/yellow light, closure), traffic stops before it. */
  readonly active: boolean;
}

export function stepTraffic(
  vehicles: TrafficVehicle[],
  routesById: TrafficRoutesById,
  dtSeconds: number,
  stopLines: readonly TrafficStopLine[] = []
): TrafficVehicle[] {
  const dt = clamp(dtSeconds, 0, MAX_TRAFFIC_STEP_SECONDS);
  const next = vehicles.map((vehicle) => ({ ...vehicle }));

  for (let i = 0; i < vehicles.length; i++) {
    const vehicle = vehicles[i];
    const route = lookupRoute(routesById, vehicle.routeId);
    if (!route || routeLength(route) <= 0) continue;

    let targetSpeedMs = clamp(vehicle.cruiseSpeedMs, 0, TRAFFIC_CRUISE_MS[vehicle.kind].max);

    // Active stop lines (red light / closure): brake to a halt with
    // the front bumper at the line; target speed scales with the
    // remaining gap so vehicles queue instead of overshooting.
    for (const line of stopLines) {
      if (!line.active || line.routeId !== vehicle.routeId) continue;
      const delta = aheadDelta(route, vehicle.distanceMeters, line.distanceMeters);
      const stopGap = vehicle.lengthMeters / 2 + 0.8;
      if (delta > 0 && delta < 60) {
        const openness = clamp((delta - stopGap) / 40, 0, 1);
        targetSpeedMs = Math.min(targetSpeedMs, vehicle.cruiseSpeedMs * openness);
        if (delta <= stopGap + 0.05) targetSpeedMs = 0;
      }
    }

    // Nearest vehicle ahead in the same lane.
    let ahead: TrafficVehicle | undefined;
    let aheadGap = Number.POSITIVE_INFINITY;
    for (let j = 0; j < vehicles.length; j++) {
      if (j === i || !sameLane(vehicle, vehicles[j])) continue;
      const delta = aheadDelta(route, vehicle.distanceMeters, vehicles[j].distanceMeters);
      if (delta > 0 && delta < aheadGap) {
        aheadGap = delta;
        ahead = vehicles[j];
      }
    }

    if (ahead) {
      const followGapMeters = ahead.lengthMeters + vehicle.speedMs * 0.8 + 4;
      if (aheadGap < followGapMeters) {
        const minSpacing = minSpacingMeters(vehicle, ahead);
        const openness = clamp((aheadGap - minSpacing) / Math.max(followGapMeters - minSpacing, 0.001), 0, 1);
        targetSpeedMs = Math.min(targetSpeedMs, ahead.speedMs * openness);
      }
    }

    const speedChange =
      targetSpeedMs >= vehicle.speedMs
        ? Math.min(targetSpeedMs - vehicle.speedMs, TRAFFIC_ACCEL_MS2[vehicle.kind] * dt)
        : -Math.min(vehicle.speedMs - targetSpeedMs, TRAFFIC_BRAKE_MS2[vehicle.kind] * dt);
    const speedMs = Math.max(0, vehicle.speedMs + speedChange);

    let distanceMeters = vehicle.distanceMeters + speedMs * dt;
    let finalSpeedMs = speedMs;
    for (const line of stopLines) {
      if (!line.active || line.routeId !== vehicle.routeId) continue;
      const before = aheadDelta(route, vehicle.distanceMeters, line.distanceMeters);
      const after = aheadDelta(route, distanceMeters, line.distanceMeters);
      const stopGap = vehicle.lengthMeters / 2 + 0.8;
      if (before > stopGap && after < stopGap && before < 60) {
        distanceMeters = vehicle.distanceMeters + (before - stopGap);
        finalSpeedMs = 0;
      }
    }
    if (route.loop) {
      distanceMeters = normalizeDistance(route, distanceMeters);
    } else if (distanceMeters >= routeLength(route)) {
      distanceMeters = routeLength(route);
      finalSpeedMs = 0;
    }
    next[i] = { ...vehicle, distanceMeters, speedMs: finalSpeedMs };
  }

  // No-overlap pass: if a follower's tentative position would intrude on the
  // minimum spacing behind the vehicle ahead, hold it back at that spacing
  // and cap its speed to the leader's. Repeated front-to-back passes settle
  // whole queues within one step.
  let passesLeft = next.length;
  while (passesLeft > 0) {
    passesLeft -= 1;
    let adjusted = false;
    const order = next
      .map((vehicle, index) => ({ vehicle, index }))
      .sort((a, b) => b.vehicle.distanceMeters - a.vehicle.distanceMeters);
    for (const { vehicle, index } of order) {
      const route = lookupRoute(routesById, vehicle.routeId);
      if (!route || routeLength(route) <= 0) continue;
      for (let j = 0; j < next.length; j++) {
        if (j === index || !sameLane(vehicle, next[j])) continue;
        const delta = aheadDelta(route, vehicle.distanceMeters, next[j].distanceMeters);
        const minSpacing = minSpacingMeters(vehicle, next[j]);
        if (delta >= 0 && delta < minSpacing) {
          const heldBack = vehicle.distanceMeters - (minSpacing - delta);
          next[index] = {
            ...vehicle,
            distanceMeters: route.loop ? normalizeDistance(route, heldBack) : Math.max(0, heldBack),
            speedMs: Math.min(vehicle.speedMs, next[j].speedMs),
          };
          adjusted = true;
          break;
        }
      }
    }
    if (!adjusted) break;
  }

  return next;
}
