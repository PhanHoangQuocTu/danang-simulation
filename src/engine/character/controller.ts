import { Vector3 } from 'three';
import * as THREE from 'three';
import { GAME_CONFIG } from '../core/const';
import type { PlayerRuntimeState, KeyboardInputState, JoystickInput } from '../core/type';
import type { TerrainProvider } from '../terrain/type';
import { resolveStaticColliders, type StaticCollider } from './colliders';

export interface CharacterEnvironment {
  /** Single elevation owner: mesh, grounding and collision read it, never a formula. */
  terrain: TerrainProvider;
  /**
   * Static XZ colliders registered by the scene builder (railings,
   * benches, trees, walls). Ground walking only: fly-to/tour set the
   * position directly and never reach this controller.
   */
  colliders?: readonly StaticCollider[];
  /**
   * Presentation-surface lift above raw terrain at (x, z), e.g. the
   * Bach Dang brick promenade ribbon floats 0.18 m over the DEM so
   * terrain triangles do not poke through; without this the feet
   * sank that far into the paving. Zero outside detailed segments.
   */
  groundLiftMeters?(x: number, z: number): number;
  onLanding?(x: number, y: number, z: number): void;
}

/** Phase 1 controller; world geometry is injected rather than imported. */
export function createCharacterController(state: PlayerRuntimeState, environment: CharacterEnvironment) {
  const boundary = environment.terrain.boundary;
  const boundaryValid =
    boundary.kind === 'circle'
      ? Number.isFinite(boundary.radiusMeters) && boundary.radiusMeters > 0
      : [boundary.minXMeters, boundary.maxXMeters, boundary.minZMeters, boundary.maxZMeters].every(Number.isFinite) &&
        boundary.maxXMeters > boundary.minXMeters &&
        boundary.maxZMeters > boundary.minZMeters;
  if (!boundaryValid) {
    throw new Error('Invalid movement boundary');
  }
  const forwardVec = new Vector3();
  const rightVec = new Vector3();
  const moveDir = new Vector3();
  const upAxis = new Vector3(0, 1, 0);
  const physics = GAME_CONFIG.physics;
  // Jump feel: coyote time (jump shortly after leaving a ledge) and
  // input buffering (press slightly before landing still jumps).
  let coyoteTimer = 0;
  let jumpBufferTimer = 0;
  let jumpWasHeld = false;
  return {
    update(
      rawDelta: number,
      kb: KeyboardInputState,
      joy: JoystickInput,
      touchAct: { sprint: boolean; sprintLatched: boolean; jump: boolean }
    ) {
      if (!Number.isFinite(rawDelta) || rawDelta <= 0) return;
      const dt = Math.min(rawDelta, physics.maxDeltaTime);
      forwardVec.set(0, 0, -1).applyAxisAngle(upAxis, state.cameraYaw);
      rightVec.set(1, 0, 0).applyAxisAngle(upAxis, state.cameraYaw);

      let inputX = 0;
      let inputZ = 0;
      let analogMagnitude = 0;

      const hasKeyboardInput = kb.forward || kb.backward || kb.left || kb.right;
      if (hasKeyboardInput) {
        if (kb.right) inputX += 1;
        if (kb.left) inputX -= 1;
        if (kb.forward) inputZ += 1;
        if (kb.backward) inputZ -= 1;
        analogMagnitude = 1.0;
      } else if (joy.active && joy.magnitude > 0) {
        inputX = joy.x;
        inputZ = joy.y;
        analogMagnitude = THREE.MathUtils.clamp(joy.magnitude, 0, 1);
      }

      moveDir.set(0, 0, 0);
      if (Math.abs(inputX) > 0.001 || Math.abs(inputZ) > 0.001) {
        moveDir.addScaledVector(forwardVec, inputZ);
        moveDir.addScaledVector(rightVec, inputX);
      }

      const hasMoveInput = moveDir.lengthSq() > 0.0004;
      if (hasMoveInput) {
        moveDir.normalize();
      }

      const isSprinting = kb.sprint || touchAct.sprint || touchAct.sprintLatched;
      const isJumping = kb.jump || touchAct.jump;

      const maxTargetSpeed = isSprinting ? physics.runSpeed : physics.walkSpeed;
      const targetSpeed = hasMoveInput ? maxTargetSpeed * analogMagnitude : 0;

      const targetVelX = moveDir.x * targetSpeed;
      const targetVelZ = moveDir.z * targetSpeed;

      const accelRate = hasMoveInput ? physics.acceleration : physics.deceleration;
      const effectiveAccel = state.isGrounded ? accelRate : accelRate * physics.airControlMultiplier;

      const velLerp = 1 - Math.exp(-effectiveAccel * dt);
      state.velocity.x = THREE.MathUtils.lerp(state.velocity.x, targetVelX, velLerp);
      state.velocity.z = THREE.MathUtils.lerp(state.velocity.z, targetVelZ, velLerp);

      if (!hasMoveInput && state.velocity.x * state.velocity.x + state.velocity.z * state.velocity.z < 0.0008) {
        state.velocity.x = 0;
        state.velocity.z = 0;
      }

      state.horizontalSpeed = Math.hypot(state.velocity.x, state.velocity.z);

      if (hasMoveInput) {
        const desiredRotY = Math.atan2(moveDir.x, moveDir.z);
        state.rotationY = dampAngle(state.rotationY, desiredRotY, physics.rotationSmoothing, dt);
      }

      const wasGrounded = state.isGrounded;
      coyoteTimer = state.isGrounded ? 0.12 : Math.max(0, coyoteTimer - dt);
      if (isJumping && !jumpWasHeld) jumpBufferTimer = 0.15;
      else jumpBufferTimer = Math.max(0, jumpBufferTimer - dt);
      jumpWasHeld = isJumping;
      if (jumpBufferTimer > 0 && (state.isGrounded || coyoteTimer > 0)) {
        state.velocity.y = physics.jumpVelocity;
        state.isGrounded = false;
        state.landingTimer = 0;
        coyoteTimer = 0;
        jumpBufferTimer = 0;
      }

      if (!state.isGrounded) {
        state.velocity.y += physics.gravity * dt;
      }

      const prevY = state.position.y;
      let nextX = state.position.x + state.velocity.x * dt;
      let nextZ = state.position.z + state.velocity.z * dt;
      let nextY = state.position.y + state.velocity.y * dt;

      const resolvedXZ = environment.terrain.resolveHorizontalCollisions(nextX, nextZ, nextY, physics.playerRadius);
      nextX = resolvedXZ.x;
      nextZ = resolvedXZ.z;
      if (environment.colliders && environment.colliders.length > 0) {
        const resolvedStatic = resolveStaticColliders(nextX, nextZ, physics.playerRadius, environment.colliders);
        nextX = resolvedStatic.x;
        nextZ = resolvedStatic.z;
      }

      if (boundary.kind === 'circle') {
        const distFromCenter = Math.hypot(nextX, nextZ);
        if (distFromCenter > boundary.radiusMeters) {
          const clampScale = boundary.radiusMeters / distFromCenter;
          nextX *= clampScale;
          nextZ *= clampScale;
        }
      } else {
        nextX = Math.min(Math.max(nextX, boundary.minXMeters), boundary.maxXMeters);
        nextZ = Math.min(Math.max(nextZ, boundary.minZMeters), boundary.maxZMeters);
      }

      // One elevation evaluation per tick: the support sample carries both
      // the walkable surface and the raw terrain height underneath it.
      const support = environment.terrain.sampleSupportSurface(nextX, nextZ, prevY, physics.playerRadius);
      if (support.status !== 'ok' || support.elevationMeters === null) {
        throw new Error(`No terrain support surface at (${nextX}, ${nextZ}): ${support.status}`);
      }
      const surfaceY = support.elevationMeters + (environment.groundLiftMeters?.(nextX, nextZ) ?? 0);
      const terrainY = support.terrainElevationMeters ?? surfaceY;
      state.surfaceHeight = surfaceY;

      if (nextY <= surfaceY + 0.04 && state.velocity.y <= 0 && prevY >= surfaceY - 0.55) {
        // Kerb/step-up (<=0.25 m) eases up over a few frames instead
        // of snapping; bigger rises (ramps) still track the surface.
        const rise = surfaceY - prevY;
        nextY = wasGrounded && rise > 0 && rise <= 0.25 ? prevY + rise * (1 - Math.exp(-dt * 18)) : surfaceY;
        if (!wasGrounded && state.velocity.y < -3.2) {
          state.landingTimer = physics.landingDuration;
          environment.onLanding?.(nextX, surfaceY, nextZ);
        }
        state.velocity.y = 0;
        state.isGrounded = true;
      } else if (nextY < terrainY) {
        nextY = terrainY;
        state.velocity.y = 0;
        state.isGrounded = true;
      } else {
        state.isGrounded = false;
      }

      state.position.set(nextX, nextY, nextZ);

      if (!state.isGrounded) {
        state.animationState = state.velocity.y > 0.6 ? 'JUMP' : 'FALL';
      } else if (state.landingTimer > 0) {
        state.landingTimer = Math.max(0, state.landingTimer - dt);
        if (hasMoveInput && state.horizontalSpeed > physics.walkSpeedThreshold * 1.6) {
          state.landingTimer = 0;
          state.animationState = state.horizontalSpeed >= physics.runSpeedThreshold ? 'RUN' : 'WALK';
        } else {
          state.animationState = 'LANDING';
        }
      } else if (state.horizontalSpeed > physics.walkSpeedThreshold) {
        state.animationState = state.horizontalSpeed >= physics.runSpeedThreshold ? 'RUN' : 'WALK';
      } else {
        state.animationState = 'IDLE';
      }
    },
  };
}

function dampAngle(current: number, target: number, lambda: number, dt: number) {
  let delta = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta * (1 - Math.exp(-lambda * dt));
}
