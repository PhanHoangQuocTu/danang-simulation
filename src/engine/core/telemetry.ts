import type { PerformanceMetricsSnapshot } from './type';

export interface RendererDiagnosticsInput {
  readonly calls: number;
  readonly triangles: number;
  readonly geometries: number;
  readonly textures: number;
  readonly pixelRatio: number;
}

export interface AdaptiveQualitySampleResult {
  readonly activeDpr: number;
  readonly rainQuality: number;
  readonly resizeNeeded: boolean;
}

const QUALITY_TIERS = ['ultra', 'balanced', 'performance'] as const;
const RAIN_QUALITY_BY_TIER = [1, 0.75, 0.5] as const;

/**
 * Tracks a 60-frame rolling window, updates EMA FPS / p95 frame time at HUD
 * cadence, and steps adaptive DPR / rain quality with hysteresis.
 * Pure TypeScript — zero DOM, React or Three.js dependencies.
 */
export class AdaptiveQualitySampler {
  private readonly frames = new Float32Array(60);
  private readonly sorted = new Float32Array(60);
  private frameIndex = 0;
  private frameCount = 0;
  private lastFrameMs: number | null = null;
  private lastHudMs = Number.NEGATIVE_INFINITY;
  private qualityCooldownMs = 0;
  private activeDpr: number;
  private rainQuality = 1;

  constructor(private readonly baseDpr: number) {
    this.activeDpr = baseDpr;
  }

  getActiveDpr(): number {
    return this.activeDpr;
  }

  getRainQuality(): number {
    return this.rainQuality;
  }

  resetClock(): void {
    this.lastFrameMs = null;
  }

  resetHudCadence(): void {
    this.lastHudMs = Number.NEGATIVE_INFINITY;
  }

  recordFrame(nowMs: number): void {
    const rawMs = this.lastFrameMs === null ? 0 : nowMs - this.lastFrameMs;
    this.lastFrameMs = nowMs;
    if (rawMs > 0 && rawMs < 250) {
      this.frames[this.frameIndex] = rawMs;
      this.frameIndex = (this.frameIndex + 1) % 60;
      this.frameCount = Math.min(60, this.frameCount + 1);
    }
  }

  shouldEmitHud(nowMs: number, intervalMs = 100): boolean {
    return nowMs - this.lastHudMs >= intervalMs;
  }

  sampleHud(
    nowMs: number,
    perf: PerformanceMetricsSnapshot,
    rendererInfo: RendererDiagnosticsInput
  ): AdaptiveQualitySampleResult {
    if (this.frameCount > 0) {
      let sum = 0;
      for (let index = 0; index < this.frameCount; index++) {
        sum += this.frames[index]!;
        this.sorted[index] = this.frames[index]!;
      }
      const sample = this.sorted.slice(0, this.frameCount);
      sample.sort();
      const meanMs = sum / this.frameCount;
      perf.avgFrameTimeMs = perf.avgFrameTimeMs > 0 ? perf.avgFrameTimeMs * 0.65 + meanMs * 0.35 : meanMs;
      perf.fps = Math.round(1000 / perf.avgFrameTimeMs);
      perf.p95FrameTimeMs = sample[Math.min(this.frameCount - 1, Math.floor(this.frameCount * 0.95))]!;
    }

    this.qualityCooldownMs = Math.max(
      0,
      this.qualityCooldownMs + (this.lastHudMs === Number.NEGATIVE_INFINITY ? 0 : this.lastHudMs - nowMs)
    );

    let resizeNeeded = false;
    if (this.frameCount >= 30 && this.qualityCooldownMs === 0) {
      let tier = QUALITY_TIERS.indexOf(perf.adaptiveQualityTier);
      if (perf.p95FrameTimeMs > 28 && tier < 2) tier++;
      else if (perf.p95FrameTimeMs < 17.5 && tier > 0) tier--;
      const nextTier = QUALITY_TIERS[tier]!;
      if (nextTier !== perf.adaptiveQualityTier) {
        perf.adaptiveQualityTier = nextTier;
        if (tier === 0) this.activeDpr = this.baseDpr;
        else if (tier === 1) this.activeDpr = Math.min(this.baseDpr, 1.35);
        else this.activeDpr = Math.min(this.baseDpr, 1);
        this.rainQuality = RAIN_QUALITY_BY_TIER[tier]!;
        resizeNeeded = true;
        this.qualityCooldownMs = 3500;
      }
    }

    Object.assign(perf, {
      drawCalls: rendererInfo.calls,
      triangles: rendererInfo.triangles,
      geometriesCount: rendererInfo.geometries,
      texturesCount: rendererInfo.textures,
      pixelRatioActive: rendererInfo.pixelRatio,
    });

    this.lastHudMs = nowMs;
    return {
      activeDpr: this.activeDpr,
      rainQuality: this.rainQuality,
      resizeNeeded,
    };
  }
}
