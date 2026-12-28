import { describe, expect, it, vi } from 'vitest';
import { createCharacterController, type CharacterEnvironment } from '@/engine/character/controller';
import { createPlayerState } from '../runtime/world';
import { danangDemPilotGridInput } from '@/worlds/danang/data/danang-dem-pilot';
import { GridDemProvider } from '@/world-core/terrain/grid';
import { bachDangSpawnWorld } from '@/worlds/danang/bach-dang';

const noJoystick = { x: 0, y: 0, magnitude: 0, active: false };
const noTouch = { sprint: false, sprintLatched: false, jump: false };
const keys = { forward: false, backward: false, left: false, right: false, sprint: false, jump: false };

function environment(): CharacterEnvironment {
  return {
    terrain: new GridDemProvider({ ...danangDemPilotGridInput(), spawnMeters: bachDangSpawnWorld() }),
    onLanding: vi.fn(),
  };
}

describe('Phase 16 character grounding on real DEM terrain', () => {
  it('spawns grounded at the sampled DEM elevation and walks forward on the terrain', () => {
    const state = createPlayerState(environment().terrain);
    const controller = createCharacterController(state, environment());
    expect(state.isGrounded).toBe(true);
    // Entry spawn: Bach Dang promenade at Dragon Bridge (2026-12-28).
    expect(state.position.x).toBeCloseTo(2361.6, 0);
    expect(state.position.z).toBeCloseTo(-880, 0);
    expect(state.position.y).toBeGreaterThan(2);
    expect(state.position.y).toBeLessThan(8);
    for (let index = 0; index < 120; index++) {
      controller.update(1 / 60, { ...keys, forward: true }, noJoystick, noTouch);
    }
    expect(state.isGrounded).toBe(true);
    // The entry faces east-southeast toward Dragon Bridge, so forward
    // walks +X and +Z (south) from the promenade spawn.
    expect(state.position.x).toBeGreaterThan(2365);
    expect(state.position.z).toBeGreaterThan(-879);
    // The character stays on the terrain surface, not at a fixed Y.
    const support = environment().terrain.sampleSupportSurface(
      state.position.x,
      state.position.z,
      state.position.y,
      0.38
    );
    expect(support.status).toBe('ok');
    if (support.status === 'ok') {
      expect(state.surfaceHeight).toBeCloseTo(support.elevationMeters, 6);
      expect(state.position.y).toBeCloseTo(support.elevationMeters, 6);
    }
  });

  it('jumps and lands back on the DEM surface', () => {
    const state = createPlayerState(environment().terrain);
    const controller = createCharacterController(state, environment());
    const groundY = state.position.y;
    controller.update(1 / 60, { ...keys, jump: true }, noJoystick, noTouch);
    expect(state.isGrounded).toBe(false);
    expect(state.position.y).toBeGreaterThan(groundY);
    for (let index = 0; index < 120; index++) {
      controller.update(1 / 60, keys, noJoystick, noTouch);
    }
    expect(state.isGrounded).toBe(true);
    expect(state.position.y).toBeCloseTo(groundY, 3);
  });

  it('clamps the character to the DEM coverage rect boundary', () => {
    const state = createPlayerState(environment().terrain);
    const controller = createCharacterController(state, environment());
    // East of the window (My Khe is inside at x ~4780; 6000 is beyond).
    state.position.set(6000, state.position.y, -6000);
    controller.update(1 / 60, keys, noJoystick, noTouch);
    expect(state.position.x).toBeLessThanOrEqual(5670);
    expect(state.position.z).toBeGreaterThanOrEqual(-5070);
    // Inside the rect the character is not pulled toward the origin.
    state.position.set(4780, state.position.y, -2280);
    controller.update(1 / 60, keys, noJoystick, noTouch);
    expect(state.position.x).toBeCloseTo(4780, 3);
    expect(state.position.z).toBeCloseTo(-2280, 3);
  });
});
