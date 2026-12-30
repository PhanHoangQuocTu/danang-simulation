import { describe, expect, it } from 'vitest';
import {
  createVehicleState,
  MAX_LEAN_RAD,
  speedKmh,
  stepVehicle,
  stoppingDistanceMeters,
  turnRadiusMeters,
  VEHICLE_SPECS,
  type VehicleInput,
  type VehicleSpec,
  type VehicleState,
} from '../physics';

const MOTORBIKE = VEHICLE_SPECS.motorbike;
const BICYCLE = VEHICLE_SPECS.bicycle;

function input(partial: Partial<VehicleInput> = {}): VehicleInput {
  return { throttle: 0, brake: 0, steer: 0, reverse: false, ...partial };
}

function run(state: VehicleState, vehicleInput: VehicleInput, spec: VehicleSpec, seconds: number): VehicleState {
  let current = state;
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    current = stepVehicle(current, vehicleInput, spec, dt);
  }
  return current;
}

describe('vehicle physics', () => {
  it('builds speed progressively under throttle and travels straight', () => {
    const after1s = run(createVehicleState(), input({ throttle: 1 }), MOTORBIKE, 1);
    const after3s = run(createVehicleState(), input({ throttle: 1 }), MOTORBIKE, 3);
    expect(after1s.speedMs).toBeGreaterThan(1.5);
    expect(after1s.speedMs).toBeLessThan(MOTORBIKE.topSpeedMs);
    expect(after3s.speedMs).toBeGreaterThan(after1s.speedMs);
    expect(after3s.headingRad).toBeCloseTo(0, 10);
    expect(after3s.leanRad).toBeCloseTo(0, 10);
  });

  it('accelerates less near top speed than from standstill', () => {
    const fromStop = run(createVehicleState(), input({ throttle: 1 }), MOTORBIKE, 1);
    const nearTopStart: VehicleState = { ...createVehicleState(), speedMs: 15 };
    const nearTop = run(nearTopStart, input({ throttle: 1 }), MOTORBIKE, 1);
    expect(nearTop.speedMs - 15).toBeLessThan(fromStop.speedMs);
    expect(nearTop.speedMs - 15).toBeGreaterThan(0);
  });

  it('caps speed at 55 km/h for a bicycle and 130 km/h for a motorbike', () => {
    const bicycle = run(createVehicleState(), input({ throttle: 1 }), BICYCLE, 40);
    const motorbike = run(createVehicleState(), input({ throttle: 1 }), MOTORBIKE, 60);
    expect(bicycle.speedMs).toBeLessThanOrEqual(BICYCLE.topSpeedMs);
    expect(bicycle.speedMs).toBeGreaterThan(BICYCLE.topSpeedMs * 0.95);
    expect(speedKmh(bicycle)).toBeCloseTo(55, 0);
    expect(motorbike.speedMs).toBeLessThanOrEqual(MOTORBIKE.topSpeedMs);
    expect(motorbike.speedMs).toBeGreaterThan(MOTORBIKE.topSpeedMs * 0.95);
    expect(speedKmh(motorbike.speedMs)).toBeCloseTo(130, 0);
  });

  it('scrubs speed while turning compared with going straight', () => {
    const start: VehicleState = { ...createVehicleState(), speedMs: 12 };
    const straight = run(start, input({ throttle: 1, steer: 0 }), MOTORBIKE, 3);
    const turning = run(start, input({ throttle: 1, steer: 1 }), MOTORBIKE, 3);
    expect(turning.speedMs).toBeLessThan(straight.speedMs - 1);
    expect(Math.abs(turning.headingRad)).toBeGreaterThan(0.3);
  });

  it('coasts down gradually after releasing the throttle at top speed', () => {
    const start: VehicleState = { ...createVehicleState(), speedMs: MOTORBIKE.topSpeedMs };
    const afterHalfSecond = run(start, input(), MOTORBIKE, 0.5);
    const after3s = run(start, input(), MOTORBIKE, 3);
    expect(afterHalfSecond.speedMs).toBeGreaterThan(MOTORBIKE.topSpeedMs * 0.85);
    expect(after3s.speedMs).toBeGreaterThan(MOTORBIKE.topSpeedMs * 0.4);
    expect(after3s.speedMs).toBeLessThan(MOTORBIKE.topSpeedMs * 0.85);
  });

  it('brakes much stronger than coasting and stops without rolling backwards', () => {
    const start: VehicleState = { ...createVehicleState(), speedMs: MOTORBIKE.topSpeedMs };
    const coasted = run(start, input(), MOTORBIKE, 1);
    const braked = run(start, input({ brake: 1 }), MOTORBIKE, 1);
    expect(braked.speedMs).toBeLessThan(coasted.speedMs - 2);
    const stopped = run(start, input({ brake: 1 }), MOTORBIKE, 8);
    expect(stopped.speedMs).toBe(0);
  });

  it('reverses a motorbike slowly but never reverses a bicycle', () => {
    const motorbike = run(createVehicleState(), input({ reverse: true }), MOTORBIKE, 3);
    expect(motorbike.speedMs).toBeLessThan(-1.5);
    expect(motorbike.speedMs).toBeGreaterThanOrEqual(-2);
    expect(speedKmh(motorbike)).toBeGreaterThanOrEqual(-7.2);

    const bicycle = run(createVehicleState(), input({ reverse: true }), BICYCLE, 3);
    expect(bicycle.speedMs).toBe(0);

    // A bicycle coasting/braking to a halt clamps at zero, never negative.
    const rolling: VehicleState = { ...createVehicleState(), speedMs: 0.5 };
    expect(run(rolling, input({ brake: 1 }), BICYCLE, 2).speedMs).toBe(0);
    expect(run(rolling, input(), BICYCLE, 5).speedMs).toBe(0);
  });

  it('brakes through zero into reverse on a motorbike', () => {
    const start: VehicleState = { ...createVehicleState(), speedMs: 5 };
    const after = run(start, input({ reverse: true }), MOTORBIKE, 4);
    expect(after.speedMs).toBeLessThan(0);
    expect(after.speedMs).toBeGreaterThanOrEqual(-2);
  });

  it('leans into the turn with the steer sign, capped, and returns upright', () => {
    const start: VehicleState = { ...createVehicleState(), speedMs: 10 };
    const left = run(start, input({ throttle: 1, steer: 1 }), MOTORBIKE, 1);
    const right = run(start, input({ throttle: 1, steer: -1 }), MOTORBIKE, 1);
    expect(left.leanRad).toBeGreaterThan(0.2);
    expect(right.leanRad).toBeLessThan(-0.2);

    const fastStart: VehicleState = { ...createVehicleState(), speedMs: MOTORBIKE.topSpeedMs };
    const fullLock = run(fastStart, input({ throttle: 1, steer: 1 }), MOTORBIKE, 2);
    expect(fullLock.leanRad).toBeLessThanOrEqual(MAX_LEAN_RAD);

    const straightened = run(left, input({ throttle: 1, steer: 0 }), MOTORBIKE, 2);
    expect(Math.abs(straightened.leanRad)).toBeLessThan(0.02);
  });

  it('does not change heading when steering at a standstill', () => {
    const after = run(createVehicleState(0.7), input({ steer: 1 }), MOTORBIKE, 2);
    expect(after.speedMs).toBe(0);
    expect(after.headingRad).toBeCloseTo(0.7, 10);
  });

  it('turns sharper per metre at low speed than at high speed', () => {
    const dt = 0.1;
    const slowStart: VehicleState = { ...createVehicleState(), speedMs: 2 };
    const fastStart: VehicleState = { ...createVehicleState(), speedMs: 14 };
    const slow = stepVehicle(slowStart, input({ throttle: 1, steer: 1 }), MOTORBIKE, dt);
    const fast = stepVehicle(fastStart, input({ throttle: 1, steer: 1 }), MOTORBIKE, dt);
    const slowPerMetre = Math.abs(slow.headingRad) / (slow.speedMs * dt);
    const fastPerMetre = Math.abs(fast.headingRad) / (fast.speedMs * dt);
    expect(slowPerMetre).toBeGreaterThan(fastPerMetre);
    expect(Math.abs(slow.steerRad)).toBeGreaterThan(Math.abs(fast.steerRad));
  });

  it('clamps dt and does not mutate the input state', () => {
    const start = createVehicleState();
    const hugeStep = stepVehicle(start, input({ throttle: 1 }), MOTORBIKE, 10);
    const clampedStep = stepVehicle(start, input({ throttle: 1 }), MOTORBIKE, 0.1);
    expect(hugeStep).toEqual(clampedStep);
    expect(stepVehicle(start, input({ throttle: 1 }), MOTORBIKE, -1)).toEqual(start);
    expect(start).toEqual(createVehicleState());
  });

  it('motorbike accelerates very fast: 0-60 km/h in about 4 s, bicycle beats running', () => {
    const motorbike4s = run(createVehicleState(), input({ throttle: 1 }), MOTORBIKE, 4);
    expect(speedKmh(motorbike4s)).toBeGreaterThan(52);
    expect(speedKmh(motorbike4s)).toBeLessThan(75);
    const bicycle10s = run(createVehicleState(), input({ throttle: 1 }), BICYCLE, 10);
    expect(speedKmh(bicycle10s)).toBeGreaterThan(30); // >> run ~12 km/h
  });

  it('turn radius grows with speed: tight in town, stable fast', () => {
    const r30 = turnRadiusMeters(MOTORBIKE, 30 / 3.6);
    const r60 = turnRadiusMeters(MOTORBIKE, 60 / 3.6);
    const r100 = turnRadiusMeters(MOTORBIKE, 100 / 3.6);
    expect(r30).toBeGreaterThan(8);
    expect(r30).toBeLessThan(15);
    expect(r60).toBeGreaterThan(r30);
    expect(r100).toBeGreaterThan(r60);
    expect(r100).toBeLessThan(45);
  });

  it('stopping distance from 60 and 100 km/h is sane', () => {
    const d60 = stoppingDistanceMeters(MOTORBIKE, 60 / 3.6);
    const d100 = stoppingDistanceMeters(MOTORBIKE, 100 / 3.6);
    expect(d60).toBeGreaterThan(8);
    expect(d60).toBeLessThan(22);
    expect(d100).toBeGreaterThan(d60 * 2);
    expect(d100).toBeLessThan(60);
  });

  it('handbrake stops harder than coasting and never reverses', () => {
    const start: VehicleState = { ...createVehicleState(), speedMs: 15 };
    const coasted = run(start, input(), MOTORBIKE, 1);
    const handbraked = run(start, input({ handbrake: true }), MOTORBIKE, 1);
    expect(handbraked.speedMs).toBeLessThan(coasted.speedMs - 3);
    expect(run(start, input({ handbrake: true }), MOTORBIKE, 6).speedMs).toBe(0);
  });

  it('steer returns toward centre when input released', () => {
    const turned = run({ ...createVehicleState(), speedMs: 10 }, input({ throttle: 1, steer: 1 }), MOTORBIKE, 0.5);
    const released = run(turned, input({ throttle: 1, steer: 0 }), MOTORBIKE, 0.5);
    expect(Math.abs(released.steerRad)).toBeLessThan(Math.abs(turned.steerRad) * 0.3);
  });

  it('S held: brakes to stop then continues into reverse (motorbike)', () => {
    let state: VehicleState = { ...createVehicleState(), speedMs: 8 };
    for (let i = 0; i < 120 * 6; i++) {
      state = stepVehicle(
        state,
        input({ brake: state.speedMs > 0.4 ? 1 : 0, reverse: state.speedMs <= 0.4 }),
        MOTORBIKE,
        1 / 120
      );
    }
    expect(state.speedMs).toBeLessThan(-1);
  });

  it('off-road surface factor slows drive and caps speed', () => {
    const paved = run(createVehicleState(), input({ throttle: 1 }), MOTORBIKE, 4);
    const grass = run(createVehicleState(), input({ throttle: 1, surfaceFactor: 0.45 }), MOTORBIKE, 4);
    expect(grass.speedMs).toBeLessThan(paved.speedMs * 0.75);
  });

  it('low-speed steering is strong', () => {
    expect(turnRadiusMeters(MOTORBIKE, 10 / 3.6)).toBeLessThan(9);
  });

  it('lean magnitude follows atan(v^2/(gR)) and grows with speed', () => {
    const slow: VehicleState = { ...createVehicleState(), speedMs: 6 };
    const fast: VehicleState = { ...createVehicleState(), speedMs: 20 };
    const slowLean = run(slow, input({ throttle: 1, steer: 1 }), MOTORBIKE, 1.5).leanRad;
    const fastLean = run(fast, input({ throttle: 1, steer: 1 }), MOTORBIKE, 1.5).leanRad;
    expect(slowLean).toBeGreaterThan(0.05);
    expect(fastLean).toBeGreaterThan(slowLean);
    expect(fastLean).toBeLessThanOrEqual(MAX_LEAN_RAD);
  });
});
