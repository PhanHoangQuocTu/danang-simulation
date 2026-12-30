import type { Camera, Scene, WebGLRenderer } from 'three';
import type { AdaptiveQualityTier } from './postfx';

/** Renderer-specific setup stays behind the browser boundary. */
export interface WorldRenderer {
  readonly canvas: HTMLCanvasElement;
  render(scene: Scene, camera: Camera): void;
  resize(width: number, height: number, pixelRatio: number): void;
  captureOverview(scene: Scene, camera: Camera, target: HTMLCanvasElement): void;
  configurePostProcessing?(scene: Scene, camera: Camera): boolean;
  setPostFxQualityTier?(tier: AdaptiveQualityTier): void;
  setPostFxBloomIntensity?(intensity: number): void;
  getRawRenderer?(): WebGLRenderer;
  getDiagnostics(): { calls: number; triangles: number; geometries: number; textures: number; pixelRatio: number };
  dispose(): void;
}
