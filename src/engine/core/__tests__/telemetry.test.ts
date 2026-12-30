import { describe, expect, it } from 'vitest';
import { AdaptiveQualitySampler } from '../telemetry';
import type { PerformanceMetricsSnapshot } from '../type';

function createPerf(): PerformanceMetricsSnapshot {
  return {
    fps: 0,
    avgFrameTimeMs: 0,
    p95FrameTimeMs: 0,
    drawCalls: 0,
    triangles: 0,
    geometriesCount: 0,
    texturesCount: 0,
    jsHeapUsedMb: null,
    pixelRatioActive: 2,
    adaptiveQualityTier: 'ultra',
  };
}

const rendererInfo = { calls: 42, triangles: 12000, geometries: 18, textures: 6, pixelRatio: 2 };

describe('AdaptiveQualitySampler', () => {
  it('computes EMA FPS and p95 frame time and degrades quality when p95 > 28ms', () => {
    const sampler = new AdaptiveQualitySampler(2);
    const perf = createPerf();

    // Feed 35 slow frames (40ms each -> 25 fps, p95 = 40ms > 28ms).
    let t = 1000;
    sampler.recordFrame(t);
    for (let i = 0; i < 35; i++) {
      t += 40;
      sampler.recordFrame(t);
    }

    expect(sampler.shouldEmitHud(t)).toBe(true);
    const res = sampler.sampleHud(t, perf, rendererInfo);

    expect(perf.fps).toBe(25);
    expect(perf.p95FrameTimeMs).toBe(40);
    expect(perf.adaptiveQualityTier).toBe('balanced');
    expect(res.activeDpr).toBe(1.35);
    expect(res.rainQuality).toBe(0.75);
    expect(res.resizeNeeded).toBe(true);
    expect(perf.drawCalls).toBe(42);
  });

  it('recovers quality tier after cooldown once frames drop below 17.5ms', () => {
    const sampler = new AdaptiveQualitySampler(2);
    const perf = createPerf();
    perf.adaptiveQualityTier = 'balanced';

    let t = 1000;
    sampler.recordFrame(t);
    for (let i = 0; i < 60; i++) {
      t += 12;
      sampler.recordFrame(t);
    }

    const res = sampler.sampleHud(t, perf, rendererInfo);
    expect(perf.adaptiveQualityTier).toBe('ultra');
    expect(res.activeDpr).toBe(2);
    expect(res.rainQuality).toBe(1);
    expect(res.resizeNeeded).toBe(true);
  });

  it('ignores huge frame gaps (>= 250ms, e.g. backgrounded tab) and resets cleanly', () => {
    const sampler = new AdaptiveQualitySampler(1.5);
    const perf = createPerf();

    sampler.recordFrame(1000);
    sampler.recordFrame(5000); // tab was hidden for 4s
    sampler.resetClock();
    sampler.recordFrame(5016);
    sampler.recordFrame(5032);

    sampler.sampleHud(5032, perf, rendererInfo);
    expect(perf.avgFrameTimeMs).toBeCloseTo(16, 1);
    expect(perf.fps).toBe(63);
  });
});
