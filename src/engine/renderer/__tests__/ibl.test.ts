import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ResourceScope } from '@/engine/core/resources';
import { computeEnvironmentIntensity, createProceduralSkyEnvironment } from '../ibl';

describe('Procedural IBL sky environment', () => {
  it('computes higher specular environment intensity in daylight than at night', () => {
    const day = computeEnvironmentIntensity(1, 0, 0);
    const sunset = computeEnvironmentIntensity(0.3, 0.9, 0.1);
    const night = computeEnvironmentIntensity(0, 0, 1);

    expect(day).toBeGreaterThan(sunset);
    expect(sunset).toBeGreaterThan(night);
    expect(night).toBeGreaterThanOrEqual(0.08);
    expect(night).toBeLessThan(0.2);
    expect(day).toBeLessThanOrEqual(1.05);
  });

  it('clamps non-finite and out-of-range inputs safely', () => {
    expect(computeEnvironmentIntensity(Number.NaN, Number.POSITIVE_INFINITY, -5)).toBeGreaterThanOrEqual(0.08);
    expect(computeEnvironmentIntensity(5, 5, -2)).toBeLessThanOrEqual(1.05);
  });

  it('degrades gracefully when renderer or WebGL context is unavailable', () => {
    const scene = new THREE.Scene();
    const scope = new ResourceScope();
    const env = createProceduralSkyEnvironment(undefined, scene, scope);

    expect(env.texture).toBeNull();
    expect(scene.environment).toBeNull();
    expect(() => env.syncLighting(1, 0, 0)).not.toThrow();
    expect(() => scope.dispose()).not.toThrow();
  });
});
