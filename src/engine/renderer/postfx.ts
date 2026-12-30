import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing';
import type * as THREE from 'three';

export type AdaptiveQualityTier = 'ultra' | 'balanced' | 'performance';

export interface PostProcessingConfig {
  readonly enabled: boolean;
  readonly bloomIntensity: number;
  readonly luminanceThreshold: number;
  readonly luminanceSmoothing: number;
  readonly mipmapBlur: boolean;
  readonly multisampling: number;
}

export const DEFAULT_POST_PROCESSING_CONFIG: PostProcessingConfig = {
  enabled: true,
  bloomIntensity: 0.45,
  luminanceThreshold: 0.92,
  luminanceSmoothing: 0.2,
  mipmapBlur: true,
  multisampling: 0,
};

/**
 * Computes target selective-bloom intensity from dusk/night factor and Dragon
 * Bridge fire-show activity. Returns `0` in bright daylight so the renderer
 * can bypass the post-FX composer completely at zero GPU cost.
 */
export function computeNightBloomIntensity(duskFactor: number, fireShowActive: boolean): number {
  const clampedDusk = Math.min(Math.max(duskFactor, 0), 1);
  if (clampedDusk <= 0.05 && !fireShowActive) return 0;
  const nightGlow = clampedDusk > 0.05 ? 0.14 + clampedDusk * 0.38 : 0;
  const fireBoost = fireShowActive ? 0.26 : 0;
  return Math.min(0.78, nightGlow + fireBoost);
}

/**
 * Pure quality-tier policy mapping adaptive performance tiers to post-FX state:
 * - `ultra`: full selective bloom (ideal for Da Nang night bridges & fire show)
 * - `balanced`: scaled bloom intensity (55%)
 * - `performance`: bypass composer completely to protect 60 fps
 */
export function resolvePostFxForQualityTier(
  tier: AdaptiveQualityTier,
  baseIntensity: number = DEFAULT_POST_PROCESSING_CONFIG.bloomIntensity
): { readonly enabled: boolean; readonly bloomIntensity: number } {
  if (tier === 'performance' || baseIntensity <= 0.01) return { enabled: false, bloomIntensity: 0 };
  if (tier === 'balanced') return { enabled: true, bloomIntensity: baseIntensity * 0.55 };
  return { enabled: true, bloomIntensity: baseIntensity };
}

export interface PostProcessingPipeline {
  isEnabled(): boolean;
  setEnabled(enabled: boolean): void;
  setBloomIntensity(intensity: number): void;
  syncQualityTier(tier: AdaptiveQualityTier): void;
  resize(width: number, height: number): void;
  render(deltaSeconds?: number): void;
  dispose(): void;
}

/**
 * Opt-in `postprocessing` (pmndrs) selective-bloom + ACES Filmic composer.
 * Automatically bypasses the composer (falling back to direct `renderer.render`)
 * when disabled, throttled to `'performance'`, or during bright daylight
 * (`bloomIntensity <= 0.01`).
 */
export function createPostProcessingPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  overrides: Partial<PostProcessingConfig> = {}
): PostProcessingPipeline {
  const config: PostProcessingConfig = { ...DEFAULT_POST_PROCESSING_CONFIG, ...overrides };
  const composer = new EffectComposer(renderer, { multisampling: config.multisampling });
  const renderPass = new RenderPass(scene, camera);
  const bloomEffect = new BloomEffect({
    intensity: config.bloomIntensity,
    luminanceThreshold: config.luminanceThreshold,
    luminanceSmoothing: config.luminanceSmoothing,
    mipmapBlur: config.mipmapBlur,
  });
  const toneMappingEffect = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  const effectPass = new EffectPass(camera, bloomEffect, toneMappingEffect);

  composer.addPass(renderPass);
  composer.addPass(effectPass);

  let enabled = config.enabled;
  let tier: AdaptiveQualityTier = 'ultra';
  let desiredIntensity = config.bloomIntensity;
  let disposed = false;

  const applyEffectiveState = () => {
    const resolved = resolvePostFxForQualityTier(tier, desiredIntensity);
    bloomEffect.intensity = resolved.bloomIntensity;
    return enabled && resolved.enabled;
  };

  return {
    isEnabled: () => applyEffectiveState(),
    setEnabled(next) {
      enabled = next;
    },
    setBloomIntensity(intensity) {
      desiredIntensity = Math.max(0, intensity);
      applyEffectiveState();
    },
    syncQualityTier(nextTier) {
      tier = nextTier;
      applyEffectiveState();
    },
    resize(width, height) {
      if (disposed) return;
      composer.setSize(width, height, false);
    },
    render(deltaSeconds) {
      if (disposed) throw new Error('PostProcessingPipeline is disposed');
      if (!applyEffectiveState()) {
        renderer.render(scene, camera);
        return;
      }
      composer.render(deltaSeconds);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      composer.dispose();
    },
  };
}
