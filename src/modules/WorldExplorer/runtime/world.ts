import * as THREE from 'three';
import { accelerateObjectListRaycast } from '@/engine/assets/bvh';
import { createCharacterController } from '@/engine/character/controller';
import { updateHumanoidAnimation } from '@/engine/character/humanoid';
import { createCameraFollowRig } from '@/engine/controls/camera-rig';
import { bindWorldInput, type WorldCommand } from '@/engine/controls/events';
import { GAME_CONFIG } from '@/engine/core/const';
import { ResourceScope } from '@/engine/core/resources';
import { EngineRuntime } from '@/engine/core/runtime';
import { AdaptiveQualitySampler } from '@/engine/core/telemetry';
import type { ActiveInteractionTargetState, KeyboardInputState, PlayerRuntimeState } from '@/engine/core/type';
import { InteractableRegistry } from '@/engine/interactions/registry';
import { createIdleInteractionTarget, createInteractionTargetSelector } from '@/engine/interactions/targeting';
import { createProceduralSkyEnvironment } from '@/engine/renderer/ibl';
import { computeNightBloomIntensity } from '@/engine/renderer/postfx';
import { createWebGlRenderer } from '@/engine/renderer/webgl';
import { clampMiniMapZoom, projectWorldToMiniMap } from '@/engine/spatial/minimap';
import type { TerrainProvider } from '@/engine/terrain/type';
import type { VehicleKind } from '@/engine/vehicles/physics';
import type { NormalizedWeatherState } from '@/integrations/weather/type';
import type { GridDemInput } from '@/world-core/terrain/grid';
import { selectTerrainProvider } from '@/world-core/terrain/selection';
import {
  bachDangEntryCameraYaw,
  bachDangGroundLiftMeters,
  bachDangSpawnWorld,
  buildRideables,
  calculateDaNangSolarData,
  createDaNangCityPipeline,
  createDaNangScene,
  createDaNangSurfaceResolver,
  createEnvironmentSystem,
  getDaNangClockData,
  HAN_RIVER_WATER,
  isDaNangOffRoad,
  mountDaNangUpgradedAssets,
  nightFactorFromAltitude,
  sampleDaNangSurfaceHeight,
  syntheticTerrainProvider,
  type AssetMountStatus,
  type DanangGisData,
  type DragonShowPhase,
  type GisLayerResult,
  type GisMode,
  type RideableVehicle,
  type TerrainMode,
} from '@/worlds/danang';
import type { FlyTarget } from '../landmarks';
import { createLandmarkFlightController, createRoundSpriteTexture } from './landmark-flight';
import { createVehicleRideController } from './ride-controller';

export const idleTarget = createIdleInteractionTarget;

export function createPlayerState(terrain: TerrainProvider = syntheticTerrainProvider): PlayerRuntimeState {
  const spawn = terrain.spawnPosition;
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
  flying: boolean;
  vehicle: {
    riding: VehicleKind | null;
    near: VehicleKind | null;
    speedKmh: number;
  };
  showPhase: DragonShowPhase;
}

export type RuntimeStatus = 'loading' | 'ready' | 'unsupported' | 'context-lost' | 'error';

export interface WorldBindings {
  canvas: HTMLCanvasElement;
  mapCanvas: HTMLCanvasElement;
  marker: HTMLDivElement;
  cone: HTMLDivElement;
  edge: HTMLSpanElement;
  release?(): void;
  flightEnd?(cancelled: boolean): void;
  snapshot(snapshot: WorldSnapshot): void;
  status(status: RuntimeStatus): void;
  command(command: WorldCommand): void;
  device(pointer: 'mouse' | 'touch' | 'keyboard'): void;
}

export interface WorldRuntimeOptions {
  terrainMode?: TerrainMode;
  demGrid?: GridDemInput | null;
  gisMode?: GisMode;
  gisData?: DanangGisData | null;
  timeOverrideHours?: number | null;
  weatherOverride?: NormalizedWeatherState | null;
  showOverride?: 'fire' | 'water' | null;
  dayOverride?: number | null;
}

let activeTerrainProvider: TerrainProvider = syntheticTerrainProvider;
export function getActiveTerrainProvider(): TerrainProvider {
  return activeTerrainProvider;
}

let activeGisLayer: GisLayerResult | null = null;
export function getActiveGisLayer(): GisLayerResult | null {
  return activeGisLayer;
}

let activeGisMode: GisMode = 'off';
export function getActiveGisMode(): GisMode {
  return activeGisMode;
}

let activeAssetStatuses: readonly AssetMountStatus[] = [];
export function getActiveAssetStatuses(): readonly AssetMountStatus[] {
  return activeAssetStatuses;
}

export function resolveMiniMapHalfExtentMeters(terrain: TerrainProvider): number {
  if (!terrain.metadata.isGeographic) return GAME_CONFIG.miniMap.orthoHalfExtent;
  return (
    Math.max(
      terrain.coverage.maxXMeters - terrain.coverage.minXMeters,
      terrain.coverage.maxZMeters - terrain.coverage.minZMeters
    ) / 2
  );
}

/**
 * Browser-side runtime orchestrator: wires the renderer, city scene, layered
 * surfaces, city simulation pipeline, vehicle/flight/camera controllers, and
 * throttled HUD telemetry into `EngineRuntime`.
 */
export function createWorldRuntime(bindings: WorldBindings, options: WorldRuntimeOptions = {}) {
  const scope = new ResourceScope();
  const registry = new InteractableRegistry();
  const terrainMode = options.terrainMode ?? 'synthetic';
  const terrain: TerrainProvider =
    terrainMode === 'dem-pilot' && options.demGrid
      ? selectTerrainProvider(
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
  let timeOverrideHours: number | null = options.timeOverrideHours ?? null;
  let weatherOverride: NormalizedWeatherState | null = options.weatherOverride ?? null;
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
    const skyEnv = createProceduralSkyEnvironment(renderer.getRawRenderer?.(), scene, scope);
    // Accelerate 20 Hz occlusion & interaction raycasting over the 115k-triangle DEM mesh.
    scope.own(accelerateObjectListRaycast([...world.blockerMeshes, ...registry.getCandidateMeshes()]));
    const assetMounts = mountDaNangUpgradedAssets({
      scene,
      terrain,
      gisLayer: world.gisLayer,
      renderer: renderer.getRawRenderer?.(),
      onStatusChange(statuses) {
        activeAssetStatuses = statuses;
      },
    });
    activeAssetStatuses = assetMounts.getStatuses();
    releases.push(() => {
      assetMounts.dispose();
      activeAssetStatuses = [];
    });
    const roundSprite = createRoundSpriteTexture(scope);

    const clockNow = () => {
      const clock = getDaNangClockData();
      if (timeOverrideHours === null) return clock;
      const hours = timeOverrideHours;
      return {
        ...clock,
        hour: Math.floor(hours),
        minute: Math.floor((hours % 1) * 60),
        second: 0,
        fractionalHours: hours,
      };
    };
    let solar = calculateDaNangSolarData(clockNow());

    const rideables: readonly RideableVehicle[] = isDem
      ? buildRideables(scope, (x, z) => {
          const sample = terrain.sampleElevation(x, z);
          const base =
            sample.status === 'ok' && sample.elevationMeters !== null ? sample.elevationMeters : state.position.y;
          return base + bachDangGroundLiftMeters(x, z, base);
        })
      : [];
    for (const rideable of rideables) scene.add(rideable.group);

    const citySystems = createDaNangCityPipeline({
      scene,
      scope,
      spriteTexture: roundSprite,
      terrainMat: world.terrainMat,
      gisLayer: world.gisLayer,
      pbrWater: world.pbrWater,
      rideables,
      player: state,
      showOverride: options.showOverride ?? null,
      getClock: () => {
        const clock = clockNow();
        const dayOfWeek = options.dayOverride ?? new Date(Date.UTC(clock.year, clock.month - 1, clock.day)).getUTCDay();
        return { dayOfWeek, fractionalHours: clock.fractionalHours };
      },
      getLightingState: () => {
        const nightFactor = nightFactorFromAltitude(solar.altitudeDeg);
        return {
          nightFactor,
          duskFactor: Math.max(nightFactor, solar.twilightFactor * 0.9),
          wetness: (weatherOverride ?? weather)?.mapped.effects.groundWetness ?? 0,
        };
      },
      getUrlParams: () => (typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null),
    });

    const surfaceResolver = createDaNangSurfaceResolver({
      terrain,
      gisLayer: world.gisLayer,
      getHanSwingAngleRad: () => citySystems.getHanSwingAngleRad(),
    });
    const surfaceHeightAt = (x: number, z: number): number | null =>
      sampleDaNangSurfaceHeight(surfaceResolver, x, z, state.position.y);
    const isOffRoad = (x: number, z: number): boolean => isDaNangOffRoad(surfaceResolver, terrain, x, z);

    const staticColliders = [
      ...(world.gisLayer?.bachDang?.colliders ?? []),
      ...(world.gisLayer?.nga6Colliders ?? []),
      ...(world.gisLayer?.routeColliders ?? []),
    ];

    const flightController = createLandmarkFlightController({
      scene,
      scope,
      terrain,
      spriteTexture: roundSprite,
      bridgeDeckSurfaces: world.gisLayer?.bridgeDeckSurfaces ?? [],
      surfaceHeightAt,
      onFlightEnd: bindings.flightEnd,
    });

    const rideController = createVehicleRideController({
      rideables,
      colliders: staticColliders,
      terrain,
      surfaceHeightAt,
      isOffRoad,
      getTrafficPositions: () => world.gisLayer?.traffic?.positions() ?? [],
    });

    const environment = createEnvironmentSystem(world);
    const camera = new THREE.PerspectiveCamera(
      GAME_CONFIG.camera.fov,
      1,
      GAME_CONFIG.camera.near,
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
    const cameraRig = createCameraFollowRig({
      camera,
      terrain,
      surfaceHeightAt,
      waterFloorMeters: isDem ? HAN_RIVER_WATER.levelMeters + 0.7 : null,
    });
    renderer.configurePostProcessing?.(scene, camera);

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
    const mapProjection = { u: 0, v: 0, clampedU: 0, clampedV: 0, isOutOfBounds: false, screenRotationDeg: 0 };

    const targetSelector = createInteractionTargetSelector(registry, world.blockerMeshes);
    const controller = createCharacterController(state, {
      terrain,
      colliders: staticColliders,
      groundLiftMeters: world.gisLayer
        ? (x: number, z: number) => {
            const sample = terrain.sampleElevation(x, z);
            if (sample.status !== 'ok' || sample.elevationMeters === null) return 0;
            const surface = surfaceHeightAt(x, z);
            return surface === null ? 0 : surface - sample.elevationMeters;
          }
        : undefined,
      onLanding(x, y, z) {
        dustParticles.spawnBurst(x, y, z, 6);
      },
    });

    const timers = { cyclePhase: 0, idleTime: 0 };
    const telemetry = new AdaptiveQualitySampler(Math.min(window.devicePixelRatio || 1, 2));
    let lastSolar = Number.NEGATIVE_INFINITY;
    let lastRay = Number.NEGATIVE_INFINITY;
    let lastMap = Number.NEGATIVE_INFINITY;
    let dustTimer = 0;
    let contextLost = false;
    let failed = false;
    let pageActive = true;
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
      renderer.resize(width, height, telemetry.getActiveDpr());
      mapDirty = true;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(bindings.canvas);
    releases.push(() => observer.disconnect());
    window.addEventListener('resize', resize);
    releases.push(() => window.removeEventListener('resize', resize));
    resize();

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
            telemetry.recordFrame(now);
            if (now - lastSolar >= 1000) {
              solar = calculateDaNangSolarData(clockNow());
              lastSolar = now;
            }

            const isFlying = flightController.step(now, state, keyboard, joystick.active, actions.jump, blocked);
            if (!blocked && !isFlying && rideController.isRiding()) {
              rideController.step(dt, state, keyboard, joystick, actions);
            } else if (!blocked && !isFlying) {
              controller.update(dt, keyboard, joystick, actions);
            }

            if (rideController.isRiding()) {
              rideController.applyRiderPose(characterRig, state);
            } else {
              updateHumanoidAnimation(characterRig, state, timers, dt);
              characterRig.root.position.copy(state.position);
              characterRig.root.rotation.set(0, state.rotationY, 0, 'YXZ');
            }

            citySystems.pipeline.update(dt, now);
            const nightFactorNow = nightFactorFromAltitude(solar.altitudeDeg);
            const duskFactorNow = Math.max(nightFactorNow, solar.twilightFactor * 0.9);
            skyEnv.syncLighting(solar.daylightFactor, solar.twilightFactor, nightFactorNow);
            renderer.setPostFxBloomIntensity?.(
              computeNightBloomIntensity(duskFactorNow, citySystems.getShowPhase() === 'fire')
            );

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

            cameraRig.update({
              dt,
              nowMs: now,
              state,
              targetDistance,
              riding: rideController.getRidingMotion(),
              isOffRoad: isOffRoad(state.position.x, state.position.z),
              forceSnap: flightController.isFlying(),
            });

            environment.update(dt, now, state, solar, weatherOverride ?? weather, telemetry.getRainQuality());
            world.skyDomeMesh.position.copy(camera.position);
            world.starField.position.copy(camera.position);
            world.scene.background = world.skyUniforms.uHorizonColor.value;

            for (const beacon of world.beaconRingGroups) {
              const speed = registry.get(beacon.id)?.isActivated ? 3.4 : 1;
              beacon.ring.rotation.z += dt * 1.1 * speed;
              beacon.ring.rotation.y += dt * 0.7 * speed;
            }
            if (!blocked && now - lastRay >= 50) {
              target = targetSelector.select(camera, scene, state.position);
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

            if (telemetry.shouldEmitHud(now)) {
              const sample = telemetry.sampleHud(now, state.perf, renderer.getDiagnostics());
              if (sample.resizeNeeded) {
                resizePending = true;
                renderer.setPostFxQualityTier?.(state.perf.adaptiveQualityTier);
              }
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
                perf: { ...state.perf },
                target: { ...target },
                mapStatus,
                flying: flightController.isFlying(),
                vehicle: rideController.getSnapshot(state),
                showPhase: citySystems.getShowPhase(),
              });
            }
          },
          dispose() {
            citySystems.pipeline.dispose();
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
        telemetry.resetClock();
      } else {
        telemetry.resetClock();
        telemetry.resetHudCadence();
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
      setEnvironmentOverride(nextTimeHours: number | null, nextWeather: NormalizedWeatherState | null) {
        timeOverrideHours = nextTimeHours;
        weatherOverride = nextWeather;
        solar = calculateDaNangSolarData(clockNow());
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
      flyTo(rawTarget: FlyTarget, instant: boolean) {
        const follower = rideController.dismount(state) ?? rideController.findNearest(state);
        input.release();
        const { target: resolvedTarget, appliedInstant } = flightController.startFlight(
          rawTarget,
          instant,
          state,
          performance.now()
        );
        rideController.followTeleport(follower, resolvedTarget);
        targetDistance = resolvedTarget.cameraDistanceMeters;
        if (appliedInstant) {
          cameraRig.setLookAt(
            resolvedTarget.x,
            state.position.y + GAME_CONFIG.camera.lookAtHeightOffset,
            resolvedTarget.z
          );
          cameraRig.snapNextFrame();
          mapDirty = true;
        }
      },
      setLandmarksVisible(visible: boolean) {
        flightController.setLandmarksVisible(visible);
      },
      setSelectedLandmark(landmarkId: string | null) {
        flightController.setSelectedLandmark(landmarkId);
      },
      reset() {
        flightController.cancel();
        rideController.resetAll(state);
        input.release();
        const { perf, isPointerLocked } = state;
        Object.assign(state, createPlayerState(terrain), { perf, isPointerLocked });
        targetDistance = state.cameraDistance;
        cameraRig.resetToSpawn(state, terrain.spawnPosition);
        mapDirty = true;
      },
      interact() {
        if (blocked) return { status: 'rejected' as const, reason: 'blocked' as const };
        const vehicleResult = rideController.tryInteract(state, (minDistance) => {
          targetDistance = Math.max(targetDistance, minDistance);
        });
        if (vehicleResult) return vehicleResult;

        target = targetSelector.select(camera, scene, state.position);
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
        target = targetSelector.select(camera, scene, state.position);
        return { status: 'executed' as const, target: { ...target } };
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        runtime.stop();
        for (const cleanup of releases.reverse()) cleanup();
        runtime.dispose();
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
