import * as THREE from 'three';
import { EngineRuntime } from '@/engine/core/runtime';
import { ResourceScope } from '@/engine/core/resources';
import { GAME_CONFIG } from '@/engine/core/const';
import type { PlayerRuntimeState, ActiveInteractionTargetState, KeyboardInputState } from '@/engine/core/type';
import { createCharacterController } from '@/engine/character/controller';
import { updateHumanoidAnimation } from '@/engine/character/humanoid';
import { InteractableRegistry, evaluateInteractionDistanceAndEligibility } from '@/engine/interactions/registry';
import { createWebGlRenderer } from '@/engine/renderer/webgl';
import { bindWorldInput, type WorldCommand } from '@/engine/controls/events';
import { clampMiniMapZoom, projectWorldToMiniMap } from '@/engine/spatial/minimap';
import { createDaNangScene } from '@/worlds/danang/scene';
import { createEnvironmentSystem } from '@/worlds/danang/environment/simulation';
import { syntheticTerrainProvider } from '@/worlds/danang/zones/synthetic-terrain';
import type { DanangGisData } from '@/worlds/danang/data-assets';
import type { GridDemInput } from '@/world-core/terrain/grid';
import { selectTerrainProvider } from '@/world-core/terrain/selection';
import type { TerrainMode } from '@/worlds/danang/terrain-mode';
import type { TerrainProvider } from '@/engine/terrain/type';
import { getDaNangClockData, calculateDaNangSolarData } from '@/worlds/danang/environment/solar';
import type { NormalizedWeatherState } from '@/integrations/weather/type';
import type { GisMode } from '@/worlds/danang/gis-mode';
import type { GisLayerResult } from '@/worlds/danang/gis-layer';
import { DANANG_LANDMARKS } from '@/worlds/danang/data/danang-landmarks';
import { bachDangEntryCameraYaw, bachDangGroundLiftMeters, bachDangSpawnWorld } from '@/worlds/danang/bach-dang';
import { easeInOutCubic, flyDurationMs, interpolateYaw, landmarkWorldPosition, type FlyTarget } from '../landmarks';

export const idleTarget = (): ActiveInteractionTargetState => ({
  targetId: null,
  status: 'idle',
  distanceMeters: Number.POSITIVE_INFINITY,
  definition: null,
  isActivated: false,
  interactionCount: 0,
});
export function createPlayerState(terrain: TerrainProvider = syntheticTerrainProvider): PlayerRuntimeState {
  const spawn = terrain.spawnPosition;
  // Geographic entry (2026-12-28): spawn on the Bach Dang promenade
  // facing the Dragon Bridge arch across the Han River, with a wider
  // initial camera so promenade, river and bridge share the first
  // frame. Synthetic keeps facing north at the default distance.
  const isGeographic = terrain.metadata.isGeographic;
  const cameraYaw = isGeographic ? bachDangEntryCameraYaw() : 0;
  return {
    position: new THREE.Vector3(spawn[0], spawn[1], spawn[2]),
    velocity: new THREE.Vector3(),
    horizontalSpeed: 0,
    rotationY: cameraYaw + Math.PI,
    isGrounded: true,
    surfaceHeight: 0,
    animationState: 'IDLE',
    landingTimer: 0,
    cameraYaw,
    cameraPitch: isGeographic ? 0.16 : GAME_CONFIG.camera.defaultPitch,
    cameraDistance: isGeographic ? 10.5 : GAME_CONFIG.camera.defaultDistance,
    isPointerLocked: false,
    perf: {
      fps: 0,
      avgFrameTimeMs: 0,
      p95FrameTimeMs: 0,
      drawCalls: 0,
      triangles: 0,
      geometriesCount: 0,
      texturesCount: 0,
      jsHeapUsedMb: null,
      pixelRatioActive: 1,
      adaptiveQualityTier: 'ultra',
    },
  };
}
export interface WorldSnapshot {
  x: number;
  y: number;
  z: number;
  rotationY: number;
  speed: number;
  grounded: boolean;
  animation: PlayerRuntimeState['animationState'];
  surface: number;
  cameraDistance: number;
  cameraYaw: number;
  perf: PlayerRuntimeState['perf'];
  target: ActiveInteractionTargetState;
  mapStatus: 'initializing' | 'ready' | 'unavailable';
  /** True while a landmark fly-to is animating the character. */
  flying: boolean;
}
export type RuntimeStatus = 'loading' | 'ready' | 'unsupported' | 'context-lost' | 'error';
export interface WorldBindings {
  canvas: HTMLCanvasElement;
  mapCanvas: HTMLCanvasElement;
  marker: HTMLDivElement;
  cone: HTMLDivElement;
  edge: HTMLSpanElement;
  release?(): void;
  /**
   * A landmark fly-to ended: `cancelled` is true when deliberate user
   * input (movement keys, joystick, jump) or a blocked dialog took
   * control back mid-flight. The guided tour uses this to advance on
   * landing and to cancel itself when the user grabs control.
   */
  flightEnd?(cancelled: boolean): void;
  command(command: WorldCommand): void;
  device(pointer: 'mouse' | 'touch' | 'keyboard'): void;
  snapshot(snapshot: WorldSnapshot): void;
  status(status: RuntimeStatus): void;
}

export interface WorldRuntimeOptions {
  /** Phase 16: 'synthetic' (default production world) or 'dem-pilot' (the
   * real Copernicus DEM pilot, 3 km across). DEM selection is explicit
   * only; an invalid DEM asset fails the runtime instead of silently
   * falling back to synthetic. */
  terrainMode?: TerrainMode;
  /** Lazy-loaded DEM grid (see worlds/danang/data-assets.ts). Required
   * for 'dem-pilot'; when absent (load failed / not fetched) the
   * runtime falls back to the synthetic world and the HUD reports the
   * load state instead of pretending the DEM is active. */
  demGrid?: GridDemInput | null;
  /** 'real' builds the OSM roads & buildings layer (the default
   * entry; `?gis=off` opts out); it only builds on geographic terrain. */
  gisMode?: GisMode;
  /** Lazy-loaded GIS asset + bridge overlay; required to build the
   * layer when gisMode is 'real'. */
  gisData?: DanangGisData | null;
}

/** The provider the most recently created runtime is using (synthetic
 * until the first runtime starts). The HUD diagnostics read it through this
 * getter so F3 shows the world the player is actually standing on. */
let activeTerrainProvider: TerrainProvider = syntheticTerrainProvider;

export function getActiveTerrainProvider(): TerrainProvider {
  return activeTerrainProvider;
}

/** The GIS layer the most recently created runtime built, or null when
 * GIS is off or the terrain is not geographic. The HUD
 * diagnostics read the layer through this getter. */
let activeGisLayer: GisLayerResult | null = null;

export function getActiveGisLayer(): GisLayerResult | null {
  return activeGisLayer;
}

/** The GIS mode the most recently created runtime was asked for.
 * The HUD reads this so a requested
 * layer that was not built (no DEM terrain) reports as a failure
 * instead of silently looking like "GIS off". */
let activeGisMode: GisMode = 'off';

export function getActiveGisMode(): GisMode {
  return activeGisMode;
}

/**
 * Mini Map half-extent for a provider: the synthetic world's 72 m, or half
 * the geographic coverage span for a DEM provider (3600 m for the
 * 7.2 km coverage window).
 * The Mini Map camera and its Span label must both read this one value.
 */
export function resolveMiniMapHalfExtentMeters(terrain: TerrainProvider): number {
  if (!terrain.metadata.isGeographic) return GAME_CONFIG.miniMap.orthoHalfExtent;
  return (
    Math.max(
      terrain.coverage.maxXMeters - terrain.coverage.minXMeters,
      terrain.coverage.maxZMeters - terrain.coverage.minZMeters
    ) / 2
  );
}

export function createWorldRuntime(bindings: WorldBindings, options: WorldRuntimeOptions = {}) {
  const scope = new ResourceScope();
  const registry = new InteractableRegistry();
  const terrainMode = options.terrainMode ?? 'synthetic';
  // One terrain provider instance, shared by scene, controller and
  // camera. The default entry is the DEM coverage window spawning on
  // the Bach Dang promenade; synthetic is the explicit opt-out (see
  // terrain-mode.ts). Without the lazy-loaded grid the runtime falls
  // back to synthetic and the HUD reports the load state.
  const terrain: TerrainProvider =
    terrainMode === 'dem-pilot' && options.demGrid
      ? selectTerrainProvider(
          // Entry spawn: Bach Dang promenade at Dragon Bridge (the
          // provider still samples the spawn elevation itself).
          { kind: 'dem', grid: { ...options.demGrid, spawnMeters: bachDangSpawnWorld() } },
          syntheticTerrainProvider
        )
      : syntheticTerrainProvider;
  activeTerrainProvider = terrain;
  const isDem = terrain.metadata.isGeographic;
  const gisMode = options.gisMode ?? 'off';
  activeGisMode = gisMode;
  const state = createPlayerState(terrain);
  const keyboard: KeyboardInputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
    jump: false,
  };
  const joystick = { x: 0, y: 0, magnitude: 0, active: false };
  const actions = { sprint: false, sprintLatched: false, jump: false };
  let blocked = false;
  let disposed = false;
  let weather: NormalizedWeatherState | null = null;
  let zoom = 1;
  let follow = false;
  let targetDistance = state.cameraDistance;
  let mapDirty = true;
  let mapStatus: WorldSnapshot['mapStatus'] = 'initializing';
  let target = idleTarget();
  let lastInteraction = Number.NEGATIVE_INFINITY;
  const releases: (() => void)[] = [];
  try {
    const renderer = scope.own(createWebGlRenderer(bindings.canvas));
    const world = createDaNangScene(registry, scope, terrain, {
      gisEnabled: gisMode === 'real',
      gisData: options.gisData,
    });
    activeGisLayer = world.gisLayer;
    const { scene, characterRig, dustParticles } = world;
    // Landmark markers: one merged THREE.Points draw call for every
    // (v4 owner report: these rendered as stray cyan squares through
    // the whole map because depthTest was false and size was fixed
    // pixels; now depth-tested, world-sized and raised above roofs
    // so they read as markers and are occluded by buildings).
    // landmark whose representative point lies on the active terrain,
    // plus one ring mesh for the selected landmark. In the synthetic
    // world (180 m, not geographic) no landmark is on-terrain, so the
    // points cloud is empty instead of faking geographic placement.
    const landmarkPositions = new Map<string, { x: number; y: number; z: number }>();
    for (const landmark of DANANG_LANDMARKS) {
      const point = landmarkWorldPosition(landmark);
      const sample = terrain.sampleElevation(point.x, point.z);
      if (sample.status === 'ok' && sample.elevationMeters !== null) {
        landmarkPositions.set(landmark.id, { x: point.x, y: sample.elevationMeters, z: point.z });
      }
    }
    const markerGeometry = scope.own(new THREE.BufferGeometry());
    markerGeometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        Array.from(landmarkPositions.values()).flatMap((point) => [point.x, point.y + 26, point.z]),
        3
      )
    );
    const markerMaterial = scope.own(
      new THREE.PointsMaterial({
        color: 0x38bdf8,
        size: 7,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.9,
        depthTest: true,
      })
    );
    const landmarkMarkers = new THREE.Points(markerGeometry, markerMaterial);
    landmarkMarkers.frustumCulled = false;
    scene.add(landmarkMarkers);
    const selectedRingGeometry = scope.own(new THREE.RingGeometry(4.2, 5.4, 40));
    const selectedRingMaterial = scope.own(
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    const selectedRing = new THREE.Mesh(selectedRingGeometry, selectedRingMaterial);
    selectedRing.rotation.x = -Math.PI / 2;
    selectedRing.visible = false;
    scene.add(selectedRing);
    // Landmark fly-to state. Null when the character is under user control.
    let flight: {
      fromX: number;
      fromZ: number;
      fromYaw: number;
      target: FlyTarget;
      startedAt: number;
      durationMs: number;
    } | null = null;
    // QA rendered 2026-12-28: the smoothed follow camera lagged hundreds
    // of metres behind a kilometre-scale flight on slow frames, leaving
    // the character out of frame and the sky dome (centred on the
    // character) visible as a disc. During a flight — and on the frame
    // after an instant placement/reset — the camera snaps to its framed
    // position instead of lerping.
    let snapCameraNextFrame = false;
    const environment = createEnvironmentSystem(world);
    const camera = new THREE.PerspectiveCamera(
      GAME_CONFIG.camera.fov,
      1,
      GAME_CONFIG.camera.near,
      // A geographic DEM world needs a far plane beyond its coverage
      // diagonal (7.2 km window -> ~10.2 km), or terrain is clipped.
      isDem
        ? Math.hypot(
            terrain.coverage.maxXMeters - terrain.coverage.minXMeters,
            terrain.coverage.maxZMeters - terrain.coverage.minZMeters
          ) * 1.2
        : GAME_CONFIG.camera.far
    );
    camera.position.set(
      terrain.spawnPosition[0] + Math.sin(state.cameraYaw) * state.cameraDistance,
      terrain.spawnPosition[1] + 3,
      terrain.spawnPosition[2] + Math.cos(state.cameraYaw) * state.cameraDistance
    );
    // Mini Map extent follows the provider coverage: 72 m for the synthetic
    // world, half the DEM span (3600 m) for the coverage window. Camera
    // height/far scale with the extent so the whole window stays visible.
    const mapHalfExtent = resolveMiniMapHalfExtentMeters(terrain);
    const mapCameraHeight = isDem ? mapHalfExtent * 1.1 : GAME_CONFIG.miniMap.cameraHeight;
    const mapCamera = new THREE.OrthographicCamera(
      -mapHalfExtent,
      mapHalfExtent,
      mapHalfExtent,
      -mapHalfExtent,
      GAME_CONFIG.miniMap.near,
      isDem ? mapCameraHeight * 2 : GAME_CONFIG.miniMap.far
    );
    mapCamera.up.set(0, 0, -1);
    const mapCenter = new THREE.Vector2();
    const lookAt = new THREE.Vector3(
      terrain.spawnPosition[0],
      terrain.spawnPosition[1] + GAME_CONFIG.camera.lookAtHeightOffset,
      terrain.spawnPosition[2]
    );
    const desired = new THREE.Vector3();
    const cameraPosition = new THREE.Vector3();
    const forward = new THREE.Vector3();
    const toCandidate = new THREE.Vector3();
    const raycaster = new THREE.Raycaster();
    const blockers = new THREE.Raycaster();
    const center = new THREE.Vector2();
    const hits: THREE.Intersection[] = [];
    const blockerHits: THREE.Intersection[] = [];
    const mapProjection = { u: 0, v: 0, clampedU: 0, clampedV: 0, isOutOfBounds: false, screenRotationDeg: 0 };
    const controller = createCharacterController(state, {
      terrain,
      // Bach Dang segment colliders + presentation-surface lift
      // (v4: no walking through railing/furniture/walls, no sunk feet).
      colliders: world.gisLayer?.bachDang?.colliders ?? [],
      groundLiftMeters: world.gisLayer?.bachDang ? bachDangGroundLiftMeters : undefined,
      onLanding(x, y, z) {
        dustParticles.spawnBurst(x, y, z, 6);
      },
    });
    const timers = { cyclePhase: 0, idleTime: 0 };
    const frames = new Float32Array(60);
    const sorted = new Float32Array(60);
    let frameIndex = 0;
    let frameCount = 0;
    let lastFrame: number | null = null;
    let lastHud = Number.NEGATIVE_INFINITY;
    let lastSolar = Number.NEGATIVE_INFINITY;
    let lastRay = Number.NEGATIVE_INFINITY;
    let lastMap = Number.NEGATIVE_INFINITY;
    let dustTimer = 0;
    let solar = calculateDaNangSolarData(getDaNangClockData());
    let qualityCooldown = 0;
    let rainQuality = 1;
    let contextLost = false;
    let failed = false;
    let pageActive = true;
    const baseDpr = Math.min(window.devicePixelRatio || 1, 2);
    let activeDpr = baseDpr;
    let resizePending = false;
    const release = () => {
      Object.assign(joystick, { x: 0, y: 0, magnitude: 0, active: false });
      Object.assign(actions, { sprint: false, sprintLatched: false, jump: false });
      bindings.release?.();
    };
    const input = bindWorldInput(bindings.canvas, state, keyboard, {
      blocked: () => blocked,
      command: bindings.command,
      device: bindings.device,
      release,
      zoom(delta) {
        targetDistance = THREE.MathUtils.clamp(
          targetDistance + delta,
          GAME_CONFIG.camera.minDistance,
          GAME_CONFIG.camera.maxDistance
        );
      },
    });
    releases.push(() => input.dispose());
    const resize = () => {
      const { width, height } = bindings.canvas.getBoundingClientRect();
      if (width <= 0 || height <= 0) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.resize(width, height, activeDpr);
      mapDirty = true;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(bindings.canvas);
    releases.push(() => observer.disconnect());
    window.addEventListener('resize', resize);
    releases.push(() => window.removeEventListener('resize', resize));
    resize();

    const selectTarget = () => {
      camera.updateMatrixWorld();
      scene.updateMatrixWorld();
      raycaster.setFromCamera(center, camera);
      raycaster.near = 0.2;
      raycaster.far = GAME_CONFIG.interaction.maxDetectionDistance;
      hits.length = 0;
      raycaster.intersectObjects(registry.getCandidateMeshes(), false, hits);
      let entry = hits[0] ? registry.get(hits[0].object.userData.interactableId) : undefined;
      if (!entry) {
        camera.getWorldDirection(forward);
        let score = 0.94;
        for (const candidate of registry.getAll()) {
          if (!candidate.definition.enabled || !candidate.object3D.visible) continue;
          toCandidate.copy(candidate.worldAnchor).sub(camera.position);
          const distance = toCandidate.length();
          if (distance < 0.2 || distance > GAME_CONFIG.interaction.maxDetectionDistance) continue;
          const alignment = forward.dot(toCandidate.divideScalar(distance));
          if (alignment > score) {
            score = alignment;
            entry = candidate;
          }
        }
      }
      let next = idleTarget();
      if (entry) {
        toCandidate.copy(entry.worldAnchor).sub(camera.position);
        const distance = toCandidate.length();
        blockerHits.length = 0;
        blockers.set(camera.position, toCandidate.normalize());
        blockers.near = 0.2;
        blockers.far = Math.max(0.25, distance - 0.55);
        blockers.intersectObjects(world.blockerMeshes, false, blockerHits);
        const eligibility = evaluateInteractionDistanceAndEligibility(
          state.position,
          entry,
          distance > 0.3 && blockerHits.length > 0
        );
        next = {
          targetId: entry.definition.id,
          status: eligibility.status,
          distanceMeters: eligibility.distanceMeters,
          definition: entry.definition,
          isActivated: entry.isActivated,
          interactionCount: entry.interactionCount,
        };
      }
      registry.applyHighlight(next.targetId, next.status);
      target = next;
    };
    const captureMap = () => {
      const hidden = [
        world.skyDomeMesh,
        world.starField,
        world.sunOrb,
        world.moonOrb,
        world.cloudsGroup,
        world.rainLines,
        characterRig.root,
      ];
      const visibility = hidden.map((object) => object.visible);
      const fog = scene.fog;
      const ambient = world.ambientLight.intensity;
      const hemi = world.hemiLight.intensity;
      try {
        scene.fog = null;
        for (const object of hidden) object.visible = false;
        world.ambientLight.intensity = Math.max(ambient, 0.72);
        world.hemiLight.intensity = Math.max(hemi, 0.85);
        renderer.captureOverview(scene, mapCamera, bindings.mapCanvas);
        mapStatus = 'ready';
      } catch {
        mapStatus = 'unavailable';
      } finally {
        scene.fog = fog;
        hidden.forEach((object, index) => {
          object.visible = visibility[index];
        });
        world.ambientLight.intensity = ambient;
        world.hemiLight.intensity = hemi;
      }
    };
    const runtime = new EngineRuntime(
      { request: (callback) => requestAnimationFrame(callback), cancel: (handle) => cancelAnimationFrame(handle) },
      [
        {
          update(dt, now) {
            if (resizePending) {
              resize();
              resizePending = false;
            }
            const rawMs = lastFrame === null ? 0 : now - lastFrame;
            lastFrame = now;
            if (rawMs > 0 && rawMs < 250) {
              frames[frameIndex] = rawMs;
              frameIndex = (frameIndex + 1) % 60;
              frameCount = Math.min(60, frameCount + 1);
            }
            if (now - lastSolar >= 1000) {
              solar = calculateDaNangSolarData(getDaNangClockData());
              lastSolar = now;
            }
            if (flight) {
              // Any deliberate movement input cancels the flight and hands
              // control straight back to the user.
              const userInput =
                keyboard.forward ||
                keyboard.backward ||
                keyboard.left ||
                keyboard.right ||
                keyboard.jump ||
                joystick.active ||
                actions.jump;
              if (userInput || blocked) {
                flight = null;
                bindings.flightEnd?.(true);
              } else {
                const progress = Math.min(1, (now - flight.startedAt) / flight.durationMs);
                const eased = easeInOutCubic(progress);
                state.position.x = flight.fromX + (flight.target.x - flight.fromX) * eased;
                state.position.z = flight.fromZ + (flight.target.z - flight.fromZ) * eased;
                const sample = terrain.sampleElevation(state.position.x, state.position.z);
                if (sample.status === 'ok' && sample.elevationMeters !== null) {
                  state.position.y = sample.elevationMeters;
                  state.surfaceHeight = sample.elevationMeters;
                }
                state.velocity.set(0, 0, 0);
                state.horizontalSpeed = 0;
                state.isGrounded = true;
                state.cameraYaw = interpolateYaw(flight.fromYaw, flight.target.cameraYaw, eased);
                state.rotationY = state.cameraYaw + Math.PI;
                if (progress >= 1) {
                  flight = null;
                  bindings.flightEnd?.(false);
                }
              }
            }
            if (!blocked && !flight) controller.update(dt, keyboard, joystick, actions);
            updateHumanoidAnimation(characterRig, state, timers, dt);
            characterRig.root.position.copy(state.position);
            characterRig.root.rotation.y = state.rotationY;
            if (!blocked && state.isGrounded && state.horizontalSpeed > 2.2) {
              dustTimer += dt * (state.animationState === 'RUN' ? 2.2 : 1.2);
              if (dustTimer >= 0.36) {
                dustTimer = 0;
                dustParticles.spawnBurst(
                  state.position.x,
                  state.position.y,
                  state.position.z,
                  state.animationState === 'RUN' ? 3 : 1
                );
              }
            }
            dustParticles.update(dt);
            state.cameraDistance = THREE.MathUtils.damp(
              state.cameraDistance,
              targetDistance,
              GAME_CONFIG.camera.zoomSmoothing,
              dt
            );
            desired.copy(state.position);
            desired.y += GAME_CONFIG.camera.lookAtHeightOffset;
            const smoothing = 1 - Math.exp(-GAME_CONFIG.camera.followSmoothing * dt);
            const snapCamera = flight !== null || snapCameraNextFrame;
            if (snapCamera) {
              lookAt.copy(desired);
            } else {
              lookAt.lerp(desired, smoothing);
            }
            const horizontal = state.cameraDistance * Math.cos(state.cameraPitch);
            cameraPosition.set(
              lookAt.x + Math.sin(state.cameraYaw) * horizontal,
              lookAt.y + state.cameraDistance * Math.sin(state.cameraPitch),
              lookAt.z + Math.cos(state.cameraYaw) * horizontal
            );
            const cameraSample = terrain.sampleElevation(cameraPosition.x, cameraPosition.z);
            if (cameraSample.status === 'ok' && cameraSample.elevationMeters !== null) {
              cameraPosition.y = Math.max(
                cameraPosition.y,
                cameraSample.elevationMeters + GAME_CONFIG.camera.groundClearance
              );
            }
            if (snapCamera) {
              camera.position.copy(cameraPosition);
              snapCameraNextFrame = false;
            } else {
              camera.position.lerp(cameraPosition, smoothing);
            }
            camera.lookAt(lookAt);
            environment.update(dt, now, state, solar, weather, rainQuality);
            // The sky dome is centred on the camera itself, so it can
            // never appear as a disc silhouette however far the camera
            // is from the character (QA rendered 2026-12-28, P1-1).
            world.skyDomeMesh.position.copy(camera.position);
            world.starField.position.set(camera.position.x, camera.position.y, camera.position.z);
            for (const beacon of world.beaconRingGroups) {
              const speed = registry.get(beacon.id)?.isActivated ? 3.4 : 1;
              beacon.ring.rotation.z += dt * 1.1 * speed;
              beacon.ring.rotation.y += dt * 0.7 * speed;
            }
            if (!blocked && now - lastRay >= 50) {
              selectTarget();
              lastRay = now;
            }
            const previousMapX = mapCenter.x;
            const previousMapZ = mapCenter.y;
            mapCenter.x = THREE.MathUtils.damp(
              mapCenter.x,
              follow ? state.position.x : 0,
              GAME_CONFIG.miniMap.followSmoothing,
              dt
            );
            mapCenter.y = THREE.MathUtils.damp(
              mapCenter.y,
              follow ? state.position.z : 0,
              GAME_CONFIG.miniMap.followSmoothing,
              dt
            );
            const mapCenterMoved = Math.hypot(mapCenter.x - previousMapX, mapCenter.y - previousMapZ) > 0.04;
            mapCamera.position.set(mapCenter.x, mapCameraHeight, mapCenter.y);
            mapCamera.lookAt(mapCenter.x, 0, mapCenter.y);
            mapCamera.zoom = zoom;
            mapCamera.updateProjectionMatrix();
            mapCamera.updateMatrixWorld();
            if (mapDirty || now - lastMap >= (follow || mapCenterMoved ? 50 : 2500)) {
              captureMap();
              lastMap = now;
              mapDirty = false;
            }
            const projection = projectWorldToMiniMap(
              state.position.x,
              state.position.z,
              state.rotationY,
              mapCenter.x,
              mapCenter.y,
              zoom,
              mapHalfExtent,
              mapCamera,
              mapProjection
            );
            bindings.marker.style.left = `${projection.clampedU * 100}%`;
            bindings.marker.style.top = `${projection.clampedV * 100}%`;
            bindings.cone.style.transform = `rotate(${projection.screenRotationDeg}deg)`;
            bindings.edge.hidden = !projection.isOutOfBounds;
            renderer.render(scene, camera);
            if (now - lastHud >= 100) {
              const info = renderer.getDiagnostics();
              const perf = state.perf;
              if (frameCount) {
                let sum = 0;
                for (let index = 0; index < frameCount; index++) {
                  sum += frames[index];
                  sorted[index] = frames[index];
                }
                // Sorting happens only at HUD cadence, outside frame-critical simulation calculations.
                const sample = sorted.slice(0, frameCount);
                sample.sort();
                perf.avgFrameTimeMs = sum / frameCount;
                perf.fps = Math.round(1000 / perf.avgFrameTimeMs);
                perf.p95FrameTimeMs = sample[Math.min(frameCount - 1, Math.floor(frameCount * 0.95))];
              }
              qualityCooldown = Math.max(
                0,
                qualityCooldown + (lastHud === Number.NEGATIVE_INFINITY ? 0 : lastHud - now)
              );
              if (frameCount >= 30 && qualityCooldown === 0) {
                const tiers = ['ultra', 'balanced', 'performance'] as const;
                let tier = tiers.indexOf(perf.adaptiveQualityTier);
                if (perf.p95FrameTimeMs > 28 && tier < 2) tier++;
                else if (perf.p95FrameTimeMs < 17.5 && tier > 0) tier--;
                if (tiers[tier] !== perf.adaptiveQualityTier) {
                  perf.adaptiveQualityTier = tiers[tier];
                  activeDpr = tier === 0 ? baseDpr : Math.min(baseDpr, tier === 1 ? 1.35 : 1);
                  rainQuality = [1, 0.75, 0.5][tier];
                  resizePending = true;
                  qualityCooldown = 3500;
                }
              }
              Object.assign(perf, {
                drawCalls: info.calls,
                triangles: info.triangles,
                geometriesCount: info.geometries,
                texturesCount: info.textures,
                pixelRatioActive: info.pixelRatio,
              });
              bindings.snapshot({
                x: state.position.x,
                y: state.position.y,
                z: state.position.z,
                rotationY: state.rotationY,
                speed: state.horizontalSpeed,
                grounded: state.isGrounded,
                animation: state.animationState,
                surface: state.surfaceHeight,
                cameraDistance: state.cameraDistance,
                cameraYaw: state.cameraYaw,
                perf: { ...perf },
                target: { ...target },
                mapStatus,
                flying: flight !== null,
              });
              lastHud = now;
            }
          },
          dispose() {
            registry.clear();
            scope.dispose();
          },
        },
      ],
      () => {
        failed = true;
        bindings.status('error');
      }
    );
    const reconcile = () => {
      if (disposed) return;
      if (document.hidden || !pageActive || contextLost || failed) {
        runtime.stop();
        input.release();
        lastFrame = null;
      } else {
        lastFrame = null;
        lastHud = Number.NEGATIVE_INFINITY;
        runtime.start();
      }
    };
    const lost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      bindings.status('context-lost');
      reconcile();
    };
    const restored = () => {
      contextLost = false;
      mapDirty = true;
      resize();
      bindings.status('ready');
      reconcile();
    };
    const hide = () => {
      pageActive = false;
      reconcile();
    };
    const show = () => {
      pageActive = true;
      reconcile();
    };
    for (const [object, event, callback] of [
      [document, 'visibilitychange', reconcile],
      [window, 'pagehide', hide],
      [window, 'pageshow', show],
      [bindings.canvas, 'webglcontextlost', lost],
      [bindings.canvas, 'webglcontextrestored', restored],
    ] as const) {
      object.addEventListener(event, callback as EventListener);
      releases.push(() => object.removeEventListener(event, callback as EventListener));
    }
    bindings.status('ready');
    reconcile();
    return {
      setWeather(value: NormalizedWeatherState | null) {
        weather = value;
      },
      setBlocked(value: boolean) {
        blocked = value;
        if (value) {
          input.release();
          state.velocity.set(0, 0, 0);
          state.horizontalSpeed = 0;
          if (document.pointerLockElement === bindings.canvas) document.exitPointerLock();
        }
      },
      setMap(nextZoom: number, nextFollow: boolean) {
        zoom = clampMiniMapZoom(nextZoom);
        follow = nextFollow;
        mapDirty = true;
      },
      joystick(value: typeof joystick) {
        Object.assign(joystick, value);
      },
      action(action: 'sprint' | 'sprintLatched' | 'jump', value: boolean) {
        actions[action] = value;
      },
      /**
       * Fly the character to a landmark viewpoint. With `instant` (the
       * prefers-reduced-motion path) the character is placed directly;
       * otherwise the update loop eases position + camera yaw over a
       * distance-scaled duration. Movement input cancels mid-flight.
       */
      flyTo(target: FlyTarget, instant: boolean) {
        input.release();
        // Category presentation framing (landmarks.ts): pull the camera
        // back and raise its pitch so bridges/beaches/airport fill the
        // frame with the character still visible.
        targetDistance = target.cameraDistanceMeters;
        state.cameraPitch = target.cameraPitchRadians;
        if (instant) {
          flight = null;
          state.position.x = target.x;
          state.position.z = target.z;
          const sample = terrain.sampleElevation(target.x, target.z);
          if (sample.status === 'ok' && sample.elevationMeters !== null) {
            state.position.y = sample.elevationMeters;
            state.surfaceHeight = sample.elevationMeters;
          }
          state.velocity.set(0, 0, 0);
          state.horizontalSpeed = 0;
          state.isGrounded = true;
          state.cameraYaw = target.cameraYaw;
          state.rotationY = target.cameraYaw + Math.PI;
          lookAt.set(target.x, state.position.y + GAME_CONFIG.camera.lookAtHeightOffset, target.z);
          snapCameraNextFrame = true;
          mapDirty = true;
          return;
        }
        const distance = Math.hypot(target.x - state.position.x, target.z - state.position.z);
        flight = {
          fromX: state.position.x,
          fromZ: state.position.z,
          fromYaw: state.cameraYaw,
          target,
          startedAt: performance.now(),
          durationMs: flyDurationMs(distance),
        };
      },
      setLandmarksVisible(visible: boolean) {
        landmarkMarkers.visible = visible;
        if (!visible) selectedRing.visible = false;
      },
      setSelectedLandmark(landmarkId: string | null) {
        const point = landmarkId ? landmarkPositions.get(landmarkId) : undefined;
        if (!point) {
          selectedRing.visible = false;
          return;
        }
        selectedRing.position.set(point.x, point.y + 0.35, point.z);
        selectedRing.visible = landmarkMarkers.visible;
      },
      reset() {
        flight = null;
        input.release();
        const { perf, isPointerLocked } = state;
        Object.assign(state, createPlayerState(terrain), { perf, isPointerLocked });
        targetDistance = state.cameraDistance;
        lookAt.set(terrain.spawnPosition[0], terrain.spawnPosition[1] + 1.48, terrain.spawnPosition[2]);
        camera.position.set(
          terrain.spawnPosition[0] + Math.sin(state.cameraYaw) * state.cameraDistance,
          terrain.spawnPosition[1] + 3,
          terrain.spawnPosition[2] + Math.cos(state.cameraYaw) * state.cameraDistance
        );
        snapCameraNextFrame = true;
        mapDirty = true;
      },
      interact() {
        if (blocked) return { status: 'rejected' as const, reason: 'blocked' as const };
        selectTarget();
        const now = performance.now();
        if (!target.targetId) return { status: 'no-target' as const };
        if (target.status !== 'eligible') return { status: 'rejected' as const, reason: 'ineligible' as const };
        if (now - lastInteraction < 320) return { status: 'rejected' as const, reason: 'cooldown' as const };
        const entry = registry.get(target.targetId);
        if (!entry) return { status: 'rejected' as const, reason: 'missing' as const };
        lastInteraction = now;
        if (entry.definition.type === 'activate') registry.toggleActivated(entry.definition.id);
        else registry.recordInteraction(entry.definition.id);
        mapDirty = true;
        selectTarget();
        return { status: 'executed' as const, target: { ...target } };
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        runtime.stop();
        for (const cleanup of releases.reverse()) cleanup();
        runtime.dispose();
        // Phase 16: dispose a runtime-owned DEM provider. The synthetic
        // provider is a shared singleton and must never be disposed here.
        if (terrain !== syntheticTerrainProvider) terrain.dispose();
        if (activeTerrainProvider === terrain) activeTerrainProvider = syntheticTerrainProvider;
        if (activeGisLayer === world.gisLayer) activeGisLayer = null;
        if (activeGisMode === gisMode) activeGisMode = 'off';
      },
    };
  } catch (error) {
    for (const cleanup of releases.reverse()) cleanup();
    registry.clear();
    scope.dispose();
    throw error;
  }
}
export type WorldRuntime = ReturnType<typeof createWorldRuntime>;
