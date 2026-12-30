/**
 * Pure drivable two-wheeler physics (bicycle / motorbike). No THREE, no React,
 * no city content: the renderer integrates position from `speedMs`/`headingRad`
 * and tilts the model by `leanRad`.
 *
 * Heading convention (shared with the traffic model): `headingRad` 0 faces +Z,
 * positive heading turns toward +X, so the forward vector in XZ is
 * `(sin(headingRad), cos(headingRad))`. Positive steer input turns left
 * (heading increases) and positive `leanRad` leans left, into that turn.
 */

export type VehicleKind = 'bicycle' | 'motorbike';

export interface VehicleSpec {
  kind: VehicleKind;
  /** Hard forward speed cap in m/s (bicycle 55 km/h, motorbike 130 km/h). */
  topSpeedMs: number;
  /** Engine/pedal acceleration at standstill in m/s²; fades to 0 at top speed. */
  maxAccelMs2: number;
  /** Full-brake deceleration in m/s², on top of coast-down losses. */
  brakeDecelMs2: number;
  wheelbaseMeters: number;
  /** Front-wheel steer angle at full lock at low speed, in radians. */
  maxSteerRad: number;
  /** Reverse speed cap in m/s; 0 means the vehicle cannot reverse. */
  maxReverseMs: number;
  /** Acceleration while reversing (or braking toward reverse), in m/s². */
  reverseAccelMs2: number;
  /** Constant coast-down loss (rolling resistance) in m/s². */
  rollingDecelMs2: number;
  /** Extra coast-down loss with the throttle closed (engine braking), m/s². */
  engineBrakeDecelMs2: number;
  /** Quadratic air-drag coefficient: decel = coeff * speed². */
  dragCoeff: number;
  /** Turn scrub: decel = coeff * steerInput² * |speed| (lateral friction). */
  turnScrubCoeff: number;
  /** Max lean into a turn in radians (motorbike ~45 deg, bicycle ~35 deg). */
  maxLeanRad: number;
}

export interface VehicleState {
  /** Signed forward speed in m/s; negative only when reversing a motorbike. */
  speedMs: number;
  headingRad: number;
  /** Body roll into the turn in radians; positive leans left. */
  leanRad: number;
  /** Actual front-wheel steer angle in radians; positive steers left. */
  steerRad: number;
}

export interface VehicleInput {
  /** 0..1 */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** -1 (full right) .. 1 (full left) */
  steer: number;
  reverse: boolean;
  /** Space handbrake: strong rear brake + sharper turn-in, no reverse. */
  handbrake?: boolean;
  /** 1 = paved, <1 off-road grass: less drive, more drag, lower cap. */
  surfaceFactor?: number;
}

export const MAX_LEAN_RAD = Math.PI / 4;
const GRAVITY_MS2 = 9.81;
/** A single physics step never integrates more than this, however large dt is. */
export const MAX_STEP_SECONDS = 0.1;

export const VEHICLE_SPECS: Record<VehicleKind, VehicleSpec> = {
  bicycle: {
    kind: 'bicycle',
    // Owner spec 2026-12-30: bicycle 50-60 km/h, clearly faster than
    // walking (~5 km/h) and running (~12 km/h).
    topSpeedMs: 55 / 3.6,
    maxAccelMs2: 2.6,
    brakeDecelMs2: 4.5,
    wheelbaseMeters: 1.05,
    maxSteerRad: 0.55,
    maxReverseMs: 0,
    reverseAccelMs2: 0,
    rollingDecelMs2: 0.25,
    engineBrakeDecelMs2: 0,
    dragCoeff: 0.003,
    turnScrubCoeff: 0.06,
    maxLeanRad: 0.61,
  },
  motorbike: {
    kind: 'motorbike',
    // Owner spec 2026-12-30: very fast acceleration, 120-140 km/h
    // top speed on a straight (0-60 km/h in about 4 s).
    topSpeedMs: 130 / 3.6,
    maxAccelMs2: 5.6,
    brakeDecelMs2: 7.5,
    wheelbaseMeters: 1.3,
    maxSteerRad: 0.5,
    maxReverseMs: 2,
    reverseAccelMs2: 1.6,
    rollingDecelMs2: 0.35,
    engineBrakeDecelMs2: 0.45,
    dragCoeff: 0.0016,
    turnScrubCoeff: 0.08,
    maxLeanRad: MAX_LEAN_RAD,
  },
};

export function createVehicleState(headingRad = 0): VehicleState {
  return { speedMs: 0, headingRad: wrapAngle(headingRad), leanRad: 0, steerRad: 0 };
}

/** Signed speed in km/h; accepts a state or a raw m/s value. */
export function speedKmh(state: VehicleState): number;
export function speedKmh(speedMs: number): number;
export function speedKmh(stateOrSpeedMs: VehicleState | number): number {
  const speedMs = typeof stateOrSpeedMs === 'number' ? stateOrSpeedMs : stateOrSpeedMs.speedMs;
  return speedMs * 3.6;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function wrapAngle(angleRad: number): number {
  let wrapped = angleRad % (Math.PI * 2);
  if (wrapped > Math.PI) wrapped -= Math.PI * 2;
  if (wrapped < -Math.PI) wrapped += Math.PI * 2;
  return wrapped;
}

/**
 * Advance one step. Pure: returns a new state and never mutates its inputs.
 * `dt` is clamped to [0, MAX_STEP_SECONDS] so a frame hitch cannot teleport
 * the vehicle; callers wanting a longer horizon step repeatedly.
 */
export function stepVehicle(
  state: VehicleState,
  input: VehicleInput,
  spec: VehicleSpec,
  dtSeconds: number
): VehicleState {
  const dt = clamp(dtSeconds, 0, MAX_STEP_SECONDS);
  const throttle = clamp(input.throttle, 0, 1);
  const brake = clamp(input.brake, 0, 1);
  const steerInput = clamp(input.steer, -1, 1);
  const reversing = input.reverse && spec.maxReverseMs > 0;
  const surfaceFactor = clamp(input.surfaceFactor ?? 1, 0.25, 1);
  const speed = state.speedMs;

  // Steering: full lock is only available at low speed. The usable steer
  // angle shrinks as speed rises, so heading change per metre travelled is
  // sharpest at walking pace and gentle at top speed (bicycle-model yaw:
  // headingRate = speed / wheelbase * tan(steerAngle)).
  const speedFactor = 1 / (1 + (Math.abs(speed) / 4) ** 1.3);
  // Progressive curve: fine control near centre (joystick), full lock
  // still available at the edge. Binary keys reach full input either way.
  const curvedSteer = Math.sign(steerInput) * Math.abs(steerInput) ** 1.35;
  const targetSteerRad = curvedSteer * spec.maxSteerRad * speedFactor;
  // Fast attack (responsive turn-in), slightly slower return to centre
  // so releasing A/D does not snap the bike upright.
  const steerRate = Math.abs(targetSteerRad) > Math.abs(state.steerRad) ? 14 : 9;
  const steerRad = state.steerRad + (targetSteerRad - state.steerRad) * (1 - Math.exp(-dt * steerRate));

  let accelMs2 = 0;
  if (reversing) {
    // Reverse first brakes any forward motion, then backs up slowly with
    // acceleration fading out at the reverse cap.
    accelMs2 =
      speed > 0
        ? -spec.brakeDecelMs2 * 0.7
        : -spec.reverseAccelMs2 * clamp(1 - Math.abs(speed) / spec.maxReverseMs, 0, 1);
  } else if (throttle > 0) {
    // Progressive drive: full shove from standstill, diminishing toward the
    // top-speed cap where engine force and losses balance.
    const headroom = clamp(1 - Math.max(speed, 0) / spec.topSpeedMs, 0, 1);
    accelMs2 += throttle * spec.maxAccelMs2 * headroom * surfaceFactor;
  }

  if (speed !== 0) {
    const direction = Math.sign(speed);
    // Coast-down (engine braking + rolling + drag) applies in proportion to
    // how far the throttle is closed, so releasing the throttle at top speed
    // decays gradually over several seconds instead of stopping abruptly.
    // While reversing the drive force above already accounts for losses.
    const coastShare = reversing ? 0 : 1 - throttle;
    const coastDecel =
      (spec.rollingDecelMs2 + spec.engineBrakeDecelMs2) / surfaceFactor + spec.dragCoeff * speed * speed;
    accelMs2 -= direction * coastShare * coastDecel;
    // Braking is much stronger than coasting and opposes current motion.
    accelMs2 -= direction * brake * spec.brakeDecelMs2;
    if (input.handbrake) accelMs2 -= direction * spec.brakeDecelMs2 * 0.85;
    // Turning scrubs speed through lateral tyre friction.
    accelMs2 -= direction * spec.turnScrubCoeff * steerInput * steerInput * Math.abs(speed);
  }

  let nextSpeedMs = speed + accelMs2 * dt;
  // Coast/brake/scrub may stop the vehicle but never push it backwards;
  // only an explicit reverse input on a motorbike crosses zero.
  if (!reversing && speed > 0 && nextSpeedMs < 0) nextSpeedMs = 0;
  if (speed < 0 && throttle === 0 && nextSpeedMs > 0) nextSpeedMs = 0;
  nextSpeedMs = clamp(nextSpeedMs, -spec.maxReverseMs, spec.topSpeedMs * (0.35 + 0.65 * surfaceFactor));

  // Yaw from the bicycle model. Zero speed means zero heading change even at
  // full lock; reversing naturally steers the heading the other way.
  const headingRateRadPerSecond = (nextSpeedMs / spec.wheelbaseMeters) * Math.tan(steerRad);
  const headingRad = wrapAngle(state.headingRad + headingRateRadPerSecond * dt);

  // Lean INTO the turn from real two-wheeler physics:
  // lean = atan(v^2 / (g * R)) with turn radius R = v / yawRate, i.e.
  // atan(|v * yawRate| / g), signed by steer (left turn leans left).
  // Capped per vehicle; eases back upright going straight/stopped.
  const lateralAccelMs2 = Math.abs(nextSpeedMs * headingRateRadPerSecond);
  const targetLeanRad = clamp(Math.atan(lateralAccelMs2 / GRAVITY_MS2), 0, spec.maxLeanRad) * Math.sign(steerInput);
  const leanRad = state.leanRad + (targetLeanRad - state.leanRad) * (1 - Math.exp(-dt * 8));

  return { speedMs: nextSpeedMs, headingRad, leanRad, steerRad };
}

/** Steady-state turn radius (m) at a speed with full steer input. */
export function turnRadiusMeters(spec: VehicleSpec, speedMs: number): number {
  const speedFactor = 1 / (1 + (Math.abs(speedMs) / 4) ** 1.3);
  const steerRad = spec.maxSteerRad * speedFactor;
  return spec.wheelbaseMeters / Math.tan(steerRad);
}

/** Distance to stop from a speed under full brake (m), simulated. */
export function stoppingDistanceMeters(spec: VehicleSpec, speedMs: number): number {
  let state: VehicleState = { speedMs, headingRad: 0, leanRad: 0, steerRad: 0 };
  let distance = 0;
  const dt = 1 / 120;
  for (let i = 0; i < 120 * 30 && state.speedMs > 0.01; i++) {
    distance += state.speedMs * dt;
    state = stepVehicle(state, { throttle: 0, brake: 1, steer: 0, reverse: false }, spec, dt);
  }
  return distance;
}
