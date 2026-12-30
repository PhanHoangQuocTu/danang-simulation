import { describe, expect, it } from 'vitest';
import { cameraFeel, dampFactor, dampYaw } from '../camera-feel';

describe('camera feel', () => {
  it('walking camera is calm and unchanged', () => {
    const feel = cameraFeel(3, false);
    expect(feel.distanceScale).toBe(1);
    expect(feel.fovDeg).toBe(55);
    expect(feel.lookAheadMeters).toBe(0);
  });

  it('fast riding pulls back, widens FOV and looks ahead', () => {
    const town = cameraFeel(8, true);
    const fast = cameraFeel(36, true);
    expect(fast.distanceScale).toBeGreaterThan(town.distanceScale);
    expect(fast.fovDeg).toBeGreaterThan(town.fovDeg);
    expect(fast.fovDeg).toBeLessThanOrEqual(65);
    expect(fast.lookAheadMeters).toBeGreaterThan(4);
    expect(fast.yawAlignLambda).toBeGreaterThan(town.yawAlignLambda);
  });

  it('steering makes yaw alignment more urgent', () => {
    expect(cameraFeel(15, true, 1).yawAlignLambda).toBeGreaterThan(cameraFeel(15, true, 0).yawAlignLambda);
  });

  it('damping is frame-rate independent', () => {
    const oneStep = dampFactor(6, 1 / 30);
    const twoSteps = 1 - (1 - dampFactor(6, 1 / 60)) ** 2;
    expect(twoSteps).toBeCloseTo(oneStep, 10);
  });

  it('dampYaw takes the shortest arc', () => {
    const next = dampYaw(3.1, -3.1, 5, 1 / 60);
    expect(next).toBeGreaterThan(3.1);
  });
});
