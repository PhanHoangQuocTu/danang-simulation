import { describe, expect, it } from 'vitest';
import { computeNightBloomIntensity, DEFAULT_POST_PROCESSING_CONFIG, resolvePostFxForQualityTier } from '../postfx';

describe('PostProcessing quality-tier policy', () => {
  it('runs full selective bloom on ultra, halves on balanced, and bypasses composer on performance', () => {
    const ultra = resolvePostFxForQualityTier('ultra', 0.5);
    expect(ultra).toEqual({ enabled: true, bloomIntensity: 0.5 });

    const balanced = resolvePostFxForQualityTier('balanced', 0.5);
    expect(balanced.enabled).toBe(true);
    expect(balanced.bloomIntensity).toBeCloseTo(0.275, 5);

    const perf = resolvePostFxForQualityTier('performance', 0.5);
    expect(perf).toEqual({ enabled: false, bloomIntensity: 0 });
  });

  it('uses high luminance threshold by default so only night lights and fire glow', () => {
    expect(DEFAULT_POST_PROCESSING_CONFIG.luminanceThreshold).toBeGreaterThanOrEqual(0.9);
    expect(DEFAULT_POST_PROCESSING_CONFIG.mipmapBlur).toBe(true);
  });

  it('bypasses post-FX in bright daylight and ramps bloom at night and during dragon fire show', () => {
    expect(computeNightBloomIntensity(0, false)).toBe(0);
    expect(resolvePostFxForQualityTier('ultra', computeNightBloomIntensity(0, false)).enabled).toBe(false);

    const night = computeNightBloomIntensity(1, false);
    const nightWithFire = computeNightBloomIntensity(1, true);
    expect(night).toBeGreaterThan(0.45);
    expect(nightWithFire).toBeGreaterThan(night);
    expect(nightWithFire).toBeLessThanOrEqual(0.78);
  });
});
