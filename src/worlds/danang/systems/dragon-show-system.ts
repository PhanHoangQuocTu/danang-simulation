import * as THREE from 'three';
import type { SimulationSystem } from '@/engine/core/pipeline';
import type { ResourceScope } from '@/engine/core/resources';
import { dragonShowPhaseAt, type DragonShowOverride, type DragonShowPhase } from '../dragon-show';

const SHOW_PARTICLES = 700;

export interface DragonShowClockSnapshot {
  readonly dayOfWeek: number;
  readonly fractionalHours: number;
}

export interface DragonShowSystemOptions {
  readonly scene: THREE.Scene;
  readonly scope: ResourceScope;
  readonly spriteTexture: THREE.Texture;
  readonly getDragonHead: () => { x: number; y: number; z: number } | null;
  readonly getClock: () => DragonShowClockSnapshot;
  readonly showOverride: DragonShowOverride | null;
}

export interface DragonShowSystemHandle extends SimulationSystem {
  getPhase(): DragonShowPhase;
}

/**
 * Pooled fire/water particle simulation originating from the Dragon Bridge
 * head on Fri–Sun 21:00 (or when forced via `?show=fire|water`).
 */
export function createDragonShowSystem(options: DragonShowSystemOptions): DragonShowSystemHandle {
  const positions = new Float32Array(SHOW_PARTICLES * 3);
  const colors = new Float32Array(SHOW_PARTICLES * 3);
  const velocities = new Float32Array(SHOW_PARTICLES * 3);
  const life = new Float32Array(SHOW_PARTICLES);

  const geometry = options.scope.own(new THREE.BufferGeometry());
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const material = options.scope.own(
    new THREE.PointsMaterial({
      map: options.spriteTexture,
      alphaTest: 0.05,
      size: 2.6,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    })
  );

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.visible = false;
  options.scene.add(points);

  let phase: DragonShowPhase = 'none';
  let cursor = 0;

  return {
    id: 'danang:dragon-show',
    priority: 40,
    getPhase() {
      return phase;
    },
    update(dt: number) {
      const clock = options.getClock();
      phase = dragonShowPhaseAt(clock.dayOfWeek, clock.fractionalHours, options.showOverride);
      const head = options.getDragonHead();
      points.visible = (phase === 'fire' || phase === 'water') && head !== null;
      if (!points.visible || !head) return;

      const spawnCount = Math.min(SHOW_PARTICLES, Math.max(24, Math.ceil(dt * (phase === 'fire' ? 420 : 520))));
      for (let n = 0; n < spawnCount; n++) {
        const i = cursor;
        cursor = (cursor + 1) % SHOW_PARTICLES;
        positions[i * 3] = head.x;
        positions[i * 3 + 1] = head.y;
        positions[i * 3 + 2] = head.z;
        const spread = () => (Math.random() - 0.5) * 2;
        if (phase === 'fire') {
          velocities[i * 3] = 13 + Math.random() * 7;
          velocities[i * 3 + 1] = 3.5 + Math.random() * 4;
          velocities[i * 3 + 2] = spread() * 2.2;
          const heat = Math.random();
          colors[i * 3] = 1;
          colors[i * 3 + 1] = 0.35 + heat * 0.5;
          colors[i * 3 + 2] = heat * 0.18;
          life[i] = 0.7 + Math.random() * 0.7;
        } else {
          velocities[i * 3] = 10 + Math.random() * 5;
          velocities[i * 3 + 1] = 6 + Math.random() * 4;
          velocities[i * 3 + 2] = spread() * 3;
          colors[i * 3] = 0.55;
          colors[i * 3 + 1] = 0.8;
          colors[i * 3 + 2] = 1;
          life[i] = 1.4 + Math.random() * 0.8;
        }
      }
      for (let i = 0; i < SHOW_PARTICLES; i++) {
        if (life[i]! <= 0) {
          positions[i * 3 + 1] = -50;
          continue;
        }
        life[i] -= dt;
        velocities[i * 3 + 1] -= (phase === 'fire' ? 2.2 : 9.8) * dt;
        positions[i * 3] += velocities[i * 3]! * dt;
        positions[i * 3 + 1] += velocities[i * 3 + 1]! * dt;
        positions[i * 3 + 2] += velocities[i * 3 + 2]! * dt;
      }
      geometry.attributes.position!.needsUpdate = true;
      geometry.attributes.color!.needsUpdate = true;
    },
    dispose() {
      points.removeFromParent();
    },
  };
}
