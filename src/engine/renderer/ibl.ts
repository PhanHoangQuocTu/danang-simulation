import * as THREE from 'three';
import type { ResourceScope } from '../core/resources';

export interface ProceduralSkyEnvironmentOptions {
  readonly zenithHex?: number;
  readonly horizonHex?: number;
  readonly groundHex?: number;
  readonly sunHex?: number;
}

export interface ProceduralSkyEnvironmentHandle {
  readonly texture: THREE.Texture | null;
  syncLighting(daylightFactor: number, twilightFactor: number, nightFactor: number): void;
  dispose(): void;
}

/**
 * Computes physical environment reflection intensity across day/twilight/night.
 * Pure helper kept deterministic for unit testing.
 */
export function computeEnvironmentIntensity(
  daylightFactor: number,
  twilightFactor: number,
  nightFactor: number
): number {
  const day = Math.min(1, Math.max(0, Number.isFinite(daylightFactor) ? daylightFactor : 0));
  const twilight = Math.min(1, Math.max(0, Number.isFinite(twilightFactor) ? twilightFactor : 0));
  const night = Math.min(1, Math.max(0, Number.isFinite(nightFactor) ? nightFactor : 0));
  // Crisp sky reflections in daylight (~0.92), warm golden-hour bounce (~0.58),
  // and very subtle moonlight ambiance at night (~0.09) so night water stays dark.
  const dayAndDusk = 0.09 + day * 0.83 + twilight * 0.24 * (1 - day * 0.6);
  return Math.max(0.08, Math.min(1.05, dayAndDusk * (1 - night * 0.55)));
}

/**
 * Builds a one-shot PMREM environment map from a lightweight procedural sky
 * hemisphere + sun highlight scene and binds it to `scene.environment`.
 *
 * Gracefully degrades to a no-op when WebGL is mocked or unavailable (unit
 * tests / headless DOM environments) so runtime initialization never throws.
 */
export function createProceduralSkyEnvironment(
  renderer: THREE.WebGLRenderer | undefined,
  scene: THREE.Scene,
  scope: ResourceScope,
  options: ProceduralSkyEnvironmentOptions = {}
): ProceduralSkyEnvironmentHandle {
  let renderTarget: THREE.WebGLRenderTarget | null = null;
  let disposed = false;

  if (renderer && typeof renderer.getContext === 'function' && renderer.getContext()) {
    let pmrem: THREE.PMREMGenerator | null = null;
    const envScene = new THREE.Scene();
    const domeGeo = new THREE.SphereGeometry(20, 24, 16);
    const domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uZenith: { value: new THREE.Color(options.zenithHex ?? 0x3b82c4) },
        uHorizon: { value: new THREE.Color(options.horizonHex ?? 0xd8eefb) },
        uGround: { value: new THREE.Color(options.groundHex ?? 0x2c3c42) },
        uSun: { value: new THREE.Color(options.sunHex ?? 0xfff3d1) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        uniform vec3 uSun;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 sky = mix(uHorizon, uZenith, pow(max(h, 0.0), 0.55));
          vec3 col = h >= 0.0 ? sky : mix(uHorizon * 0.72, uGround, pow(min(-h * 2.4, 1.0), 0.65));
          vec3 sunDir = normalize(vec3(0.45, 0.52, -0.72));
          float sunDisk = pow(max(dot(d, sunDir), 0.0), 28.0);
          col += uSun * sunDisk * 1.45;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    envScene.add(dome);

    try {
      pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      renderTarget = pmrem.fromScene(envScene, 0.04);
      scene.environment = renderTarget.texture;
      scene.environmentIntensity = 0.85;
    } catch {
      renderTarget?.dispose();
      renderTarget = null;
    } finally {
      domeGeo.dispose();
      domeMat.dispose();
      pmrem?.dispose();
    }
  }

  const handle: ProceduralSkyEnvironmentHandle = {
    get texture() {
      return renderTarget?.texture ?? null;
    },
    syncLighting(daylightFactor: number, twilightFactor: number, nightFactor: number) {
      if (disposed || !renderTarget) return;
      scene.environmentIntensity = computeEnvironmentIntensity(daylightFactor, twilightFactor, nightFactor);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (renderTarget) {
        if (scene.environment === renderTarget.texture) scene.environment = null;
        renderTarget.dispose();
        renderTarget = null;
      }
    },
  };

  return scope.own(handle);
}
