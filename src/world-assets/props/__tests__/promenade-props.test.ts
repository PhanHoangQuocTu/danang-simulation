import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  appendBachDangNorthLandmarks,
  appendStaticPedestrian,
  appendTropicalPalm,
  COASTAL_CLOTHING_PALETTE,
  createStylizedPedestrianParts,
} from '../promenade-props';

describe('Centralized Da Nang promenade props and north landmarks', () => {
  it('separates pedestrian body (skin/hair/trousers) from tintable garment geometry', () => {
    const parts = createStylizedPedestrianParts();
    parts.bodyGeometry.computeBoundingBox();
    parts.garmentGeometry.computeBoundingBox();

    expect(parts.bodyGeometry.attributes.position!.count).toBeGreaterThan(100);
    expect(parts.garmentGeometry.attributes.position!.count).toBeGreaterThan(40);
    // Human-scale standing height (~1.72–1.78 m) with feet grounded at y=0.
    expect(parts.bodyGeometry.boundingBox!.min.y).toBeCloseTo(0, 2);
    expect(parts.bodyGeometry.boundingBox!.max.y).toBeGreaterThan(1.65);
    expect(parts.bodyGeometry.boundingBox!.max.y).toBeLessThan(1.85);
    expect(COASTAL_CLOTHING_PALETTE.length).toBeGreaterThanOrEqual(6);

    parts.bodyGeometry.dispose();
    parts.garmentGeometry.dispose();
  });

  it('builds natural arching tropical palms and static pedestrians without empty buffers', () => {
    const geos: THREE.BufferGeometry[] = [];
    appendTropicalPalm(geos, 2400, 5.1, -1500, 2);
    appendStaticPedestrian(geos, 2405, 5.1, -1500, 0.5, [0.9, 0.9, 0.92]);

    expect(geos.length).toBeGreaterThan(16);
    for (const geo of geos) {
      expect(geo.attributes.position!.count).toBeGreaterThan(0);
      expect(geo.attributes.color!.count).toBe(geo.attributes.position!.count);
      geo.dispose();
    }
  });

  it('builds Cau Chu T, Cho Han, and Da Nang General Science Library along Bach Dang north', () => {
    const geos: THREE.BufferGeometry[] = [];
    appendBachDangNorthLandmarks(geos, 5.1);

    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const geo of geos) {
      geo.computeBoundingBox();
      maxX = Math.max(maxX, geo.boundingBox!.max.x);
      minZ = Math.min(minZ, geo.boundingBox!.min.z);
      maxZ = Math.max(maxZ, geo.boundingBox!.max.z);
      geo.dispose();
    }
    // T-pier extends east into Han River past x=2495; landmarks span Cho Han (-1575) to Library (-1756).
    expect(maxX).toBeGreaterThan(2495);
    expect(minZ).toBeLessThan(-1740);
    expect(maxZ).toBeGreaterThan(-1560);
  });
});
