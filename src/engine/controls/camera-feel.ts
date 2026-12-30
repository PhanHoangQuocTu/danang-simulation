/**
 * Pure chase-camera feel model (2026-12-30 movement overhaul).
 * The old camera used one stiff smoothing (lambda 16) at a fixed
 * distance/FOV and aligned behind a vehicle at dt*1.6, so it jittered
 * at walking pace yet lagged badly in fast turns. These helpers give
 * the runtime speed-aware targets; all damping stays frame-rate
 * independent (exponential), so 30 Hz and 144 Hz feel the same.
 */

export interface CameraFeel {
  /** Effective follow distance multiplier vs the user zoom distance. */
  distanceScale: number;
  /** Target vertical FOV in degrees. */
  fovDeg: number;
  /** Exponential damping lambda for the look-at point. */
  followLambda: number;
  /** Exponential lambda aligning camera yaw behind vehicle heading. */
  yawAlignLambda: number;
  /** Look-ahead distance (m) in front of the vehicle. */
  lookAheadMeters: number;
}

const BASE_FOV_DEG = 55;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Speed-aware camera targets. Walking: close, calm. Riding fast:
 * camera pulls back, FOV widens subtly (+10 deg at top speed),
 * yaw aligns faster and the look-at point leads into the turn.
 */
export function cameraFeel(speedMs: number, riding: boolean, steerInput = 0): CameraFeel {
  const speed = Math.abs(speedMs);
  const speedShare = clamp(speed / 36, 0, 1); // 130 km/h = 1
  if (!riding) {
    return {
      distanceScale: 1,
      fovDeg: BASE_FOV_DEG,
      followLambda: 7.5,
      yawAlignLambda: 0,
      lookAheadMeters: 0,
    };
  }
  return {
    distanceScale: 1 + speedShare * 0.55,
    fovDeg: BASE_FOV_DEG + speedShare * 10,
    followLambda: 6 + speedShare * 3,
    // Align briskly even at town speed; steering adds urgency so the
    // camera swings into the turn instead of trailing across it.
    yawAlignLambda: 2.6 + speedShare * 2.2 + Math.abs(clamp(steerInput, -1, 1)) * 1.4,
    lookAheadMeters: clamp(speed * 0.22, 0, 7),
  };
}

/** Frame-rate independent exponential damp factor for one frame. */
export function dampFactor(lambda: number, dtSeconds: number): number {
  return 1 - Math.exp(-lambda * clamp(dtSeconds, 0, 0.1));
}

/** Shortest-arc yaw step toward a target yaw, damped. */
export function dampYaw(currentRad: number, targetRad: number, lambda: number, dtSeconds: number): number {
  let delta = ((targetRad - currentRad + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return currentRad + delta * dampFactor(lambda, dtSeconds);
}
