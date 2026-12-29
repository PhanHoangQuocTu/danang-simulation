/**
 * Pure traffic-light cycle + Bach Dang walking-street rule.
 *
 * Vietnam urban signals run green -> yellow -> red with a countdown
 * display; motorbikes may turn right on red where signed. The cycle
 * here is green 25 s, yellow 3 s, red 28 s (56 s full cycle), with a
 * phase offset so opposing approaches alternate. Countdown shows the
 * seconds left in the current phase, as on Da Nang signals.
 *
 * Bach Dang walking street (owner research): 1.2 km from the Dragon
 * Bridge foot southward, 15:00-24:00; Fri-Sun fully closed to
 * traffic, Mon-Thu one pedestrian lane + three one-way lanes at max
 * 40 km/h. North of Dragon Bridge it is a normal road.
 */

export type TrafficLightPhase = 'green' | 'yellow' | 'red';

export const TRAFFIC_LIGHT_CYCLE = { greenSeconds: 25, yellowSeconds: 3, redSeconds: 28 } as const;

export interface TrafficLightState {
  readonly phase: TrafficLightPhase;
  /** Seconds remaining in this phase (countdown display). */
  readonly countdownSeconds: number;
  /** True when traffic must stop at the stop line. */
  readonly mustStop: boolean;
}

export function trafficLightAt(elapsedSeconds: number, phaseOffsetSeconds = 0): TrafficLightState {
  const { greenSeconds, yellowSeconds, redSeconds } = TRAFFIC_LIGHT_CYCLE;
  const cycle = greenSeconds + yellowSeconds + redSeconds;
  const total = (Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0) + phaseOffsetSeconds;
  const t = ((total % cycle) + cycle) % cycle;
  if (t < greenSeconds) {
    return { phase: 'green', countdownSeconds: Math.ceil(greenSeconds - t), mustStop: false };
  }
  if (t < greenSeconds + yellowSeconds) {
    return { phase: 'yellow', countdownSeconds: Math.ceil(greenSeconds + yellowSeconds - t), mustStop: true };
  }
  return { phase: 'red', countdownSeconds: Math.ceil(cycle - t), mustStop: true };
}

/** Opposing approach runs half a cycle out of phase. */
export function opposingLightAt(elapsedSeconds: number): TrafficLightState {
  const cycle = TRAFFIC_LIGHT_CYCLE.greenSeconds + TRAFFIC_LIGHT_CYCLE.yellowSeconds + TRAFFIC_LIGHT_CYCLE.redSeconds;
  return trafficLightAt(elapsedSeconds, cycle / 2);
}

export interface WalkingStreetState {
  /** Fully closed to traffic (Fri-Sun 15:00-24:00). */
  readonly closedToTraffic: boolean;
  /** Speed limit km/h on the one-way lanes when open. */
  readonly speedLimitKmh: number;
}

/** dayOfWeek: 0 = Sunday .. 6 = Saturday (JS getUTCDay convention). */
export function bachDangWalkingStreet(dayOfWeek: number, fractionalHours: number): WalkingStreetState {
  const evening = fractionalHours >= 15 && fractionalHours < 24;
  const weekend = dayOfWeek === 5 || dayOfWeek === 6 || dayOfWeek === 0;
  return { closedToTraffic: evening && weekend, speedLimitKmh: 40 };
}
