import * as THREE from 'three';
import { EngineRuntime } from '@/engine/core/runtime';
import { ResourceScope } from '@/engine/core/resources';
import { GAME_CONFIG } from '@/engine/core/const';
import type { PlayerRuntimeState, ActiveInteractionTargetState, KeyboardInputState } from '@/engine/core/type';
import { createCharacterController } from '@/engine/character/controller';
import { applySeatedRiderPose, updateHumanoidAnimation } from '@/engine/character/humanoid';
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
import { CORRIDOR_LANDMARKS } from '../landmarks';
import {
  bachDangEntryCameraYaw,
  bachDangGroundLiftMeters,
  bachDangSpawnWorld,
  HAN_RIVER_WATER,
} from '@/worlds/danang/bach-dang';
import { isInBachDangTunnel, tunnelGroundYAt } from '@/worlds/danang/nga6';
import { easeInOutCubic, flyDurationMs, interpolateYaw, landmarkWorldPosition, type FlyTarget } from '../landmarks';
import { stepVehicle, VEHICLE_SPECS, type VehicleKind, type VehicleState } from '@/engine/vehicles/physics';
import { resolveStaticColliders } from '@/engine/character/colliders';
import { cameraFeel, dampFactor, dampYaw } from '@/engine/controls/camera-feel';
import { buildRideables, type RideableVehicle } from '@/worlds/danang/rideables';
import { bridgeNightColorHex, nightFactorFromAltitude } from '@/worlds/danang/environment/sky-mapping';
import { dragonShowPhaseAt, type DragonShowPhase } from '@/worlds/danang/dragon-show';
import { hanSwingStateAt, parseSwingFraction } from '@/worlds/danang/han-bridge';
import { bridgeDeckHeightAt, bridgeDeckSnap, HAN_BRIDGE_SPEC } from '@/engine/gis/bridge';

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
  /** Drivable bicycle/motorbike state for the HUD prompt + speed. */
  vehicle: {
    riding: VehicleKind | null;
    near: VehicleKind | null;
    speedKmh: number;
  };
  /** Dragon Bridge fire/water show phase for the HUD notice. */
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
  /** QA override `?time=HH:MM`: pin solar clock (fractional hours). */
  timeOverrideHours?: number | null;
  /** QA override `?weather=clear|...`: pin weather mapping. */
  weatherOverride?: NormalizedWeatherState | null;
  /** QA overrides ?show=fire|water and ?day=fri for the dragon show. */
  showOverride?: 'fire' | 'water' | null;
  dayOverride?: number | null;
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
    // Walkable surface height: terrain + Bach Dang presentation lift,
    // raised to bridge deck height on a deck footprint so landmark
    // teleports and walking a bridge stand ON the deck, never in the
    // river below (owner report 2026-12-29).
    // Current Han swing angle (radians from closed); the deck
    // surface and a carried player follow the rotating assembly.
    let hanSwingAngleRad = 0;
    const surfaceHeightAt = (x: number, z: number): number | null => {
      const sample = terrain.sampleElevation(x, z);
      if (sample.status !== 'ok' || sample.elevationMeters === null) return null;
      let surface = sample.elevationMeters + bachDangGroundLiftMeters(x, z, sample.elevationMeters);
      // 3-lane underpass: lane profile is authoritative (middle ramp,
      // deeper side stairs); terrain/grass never pokes through.
      if (isInBachDangTunnel(x, z)) return tunnelGroundYAt(z, x);
      // Inside the Bach Dang underpass bore the player is UNDER the
      // elevated approach: never snap up onto the deck above.
      const deckY =
        world.gisLayer && !isInBachDangTunnel(x, z)
          ? bridgeDeckHeightAt(world.gisLayer.bridgeDeckSurfaces, x, z)
          : null;
      if (deckY !== null) surface = Math.max(surface, deckY);
      const pivot = world.gisLayer?.bridgeNight.hanSwingPivot;
      if (pivot && hanSwingAngleRad !== 0) {
        const theta = (world.gisLayer?.bridgeNight.hanSwingBaseRotationY ?? 0) + hanSwingAngleRad;
        const dx = x - pivot.x;
        const dz = z - pivot.z;
        const localX = dx * Math.cos(theta) - dz * Math.sin(theta);
        const localZ = dx * Math.sin(theta) + dz * Math.cos(theta);
        if (
          Math.abs(localX) <= HAN_BRIDGE_SPEC.swingSpanMeters / 2 &&
          Math.abs(localZ) <= HAN_BRIDGE_SPEC.widthMeters / 2
        ) {
          surface = Math.max(surface, pivot.deckY);
        }
      }
      const eastY = world.gisLayer?.eastBank?.groundYAt(x, z) ?? null;
      if (eastY !== null) surface = Math.max(surface, eastY);
      return surface;
    };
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
    for (const landmark of CORRIDOR_LANDMARKS) {
      const point = landmark.viewpoint ?? landmarkWorldPosition(landmark);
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
    // Round sprite so points never render as cyan squares in the sky
    // (playtest 2026-12-30 cyan rectangle artifact).
    const spriteCanvas = document.createElement('canvas');
    spriteCanvas.width = 64;
    spriteCanvas.height = 64;
    const spriteCtx = spriteCanvas.getContext('2d');
    if (spriteCtx && typeof spriteCtx.createRadialGradient === 'function') {
      const grad = spriteCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.7, 'rgba(255,255,255,0.9)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      spriteCtx.fillStyle = grad;
      spriteCtx.fillRect(0, 0, 64, 64);
    }
    const roundSprite = scope.own(new THREE.CanvasTexture(spriteCanvas));
    const markerMaterial = scope.own(
      new THREE.PointsMaterial({
        map: roundSprite,
        alphaTest: 0.05,
        color: 0x38bdf8,
        size: 2.2,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.55,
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
      colliders: [
        ...(world.gisLayer?.bachDang?.colliders ?? []),
        ...(world.gisLayer?.nga6Colliders ?? []),
        ...(world.gisLayer?.routeColliders ?? []),
      ],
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
    // Drivable bicycle + motorbike by the spawn (geographic entry
    // only; synthetic world keeps its fixtures). Riding state is
    // runtime-owned; physics is the pure model in engine/vehicles.
    const rideables: readonly RideableVehicle[] = isDem
      ? buildRideables(scope, (x, z) => {
          const sample = terrain.sampleElevation(x, z);
          const base =
            sample.status === 'ok' && sample.elevationMeters !== null ? sample.elevationMeters : state.position.y;
          return base + bachDangGroundLiftMeters(x, z, base);
        })
      : [];
    for (const rideable of rideables) scene.add(rideable.group);
    let riding: { vehicle: RideableVehicle; physics: VehicleState; wheelSpin: number } | null = null;
    let impactCooldownSeconds = 0;
    const nearRideable = (): RideableVehicle | null => {
      // Nearest vehicle within a generous 6.5 m, any facing: E must
      // mount reliably without pixel-perfect positioning (the old
      // 4.2 m radius missed from the spawn promenade edge). Height
      // guard stops mounting through a deck/underpass level change.
      let best: RideableVehicle | null = null;
      let bestDistance = 6.5;
      for (const rideable of rideables) {
        if (Math.abs(rideable.group.position.y - state.position.y) > 3) continue;
        const distance = Math.hypot(
          rideable.group.position.x - state.position.x,
          rideable.group.position.z - state.position.z
        );
        if (distance < bestDistance) {
          best = rideable;
          bestDistance = distance;
        }
      }
      return best;
    };
    // Off-road = no designed surface under the wheels (grass/DEM).
    // Paved route/deck/promenade/tunnel all report a surface height
    // above raw terrain or sit in the flattened corridor.
    const isOffRoad = (x: number, z: number): boolean => {
      if (!isDem) return false;
      if (isInBachDangTunnel(x, z)) return false;
      const sample = terrain.sampleElevation(x, z);
      if (sample.status !== 'ok' || sample.elevationMeters === null) return true;
      const surface = surfaceHeightAt(x, z);
      if (surface === null) return true;
      return (
        Math.abs(surface - sample.elevationMeters) < 0.05 &&
        bachDangGroundLiftMeters(x, z, sample.elevationMeters) === 0
      );
    };
    const dismount = () => {
      if (!riding) return;
      const { vehicle } = riding;
      vehicle.setParked(true);
      riding = null;
      // Step off to the left side of the vehicle.
      const heading = vehicle.group.rotation.y;
      state.position.x = vehicle.group.position.x + Math.cos(heading) * 0.9;
      state.position.z = vehicle.group.position.z - Math.sin(heading) * 0.9;
      const surface = surfaceHeightAt(state.position.x, state.position.z);
      if (surface !== null) {
        state.position.y = surface;
        state.surfaceHeight = surface;
      }
      state.velocity.set(0, 0, 0);
      state.horizontalSpeed = 0;
      state.isGrounded = true;
    };
    // Dragon fire/water show particles: one pooled Points cloud.
    const SHOW_PARTICLES = 700;
    const showPositions = new Float32Array(SHOW_PARTICLES * 3);
    const showColors = new Float32Array(SHOW_PARTICLES * 3);
    const showVelocities = new Float32Array(SHOW_PARTICLES * 3);
    const showLife = new Float32Array(SHOW_PARTICLES);
    const showGeometry = scope.own(new THREE.BufferGeometry());
    showGeometry.setAttribute('position', new THREE.BufferAttribute(showPositions, 3));
    showGeometry.setAttribute('color', new THREE.BufferAttribute(showColors, 3));
    const showMaterial = scope.own(
      new THREE.PointsMaterial({
        map: roundSprite,
        alphaTest: 0.05,
        size: 2.6,
        sizeAttenuation: true,
        vertexColors: true,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      })
    );
    const showPoints = new THREE.Points(showGeometry, showMaterial);
    showPoints.frustumCulled = false;
    showPoints.visible = false;
    scene.add(showPoints);
    let showPhase: DragonShowPhase = 'none';
    let showCursor = 0;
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
              solar = calculateDaNangSolarData(clockNow());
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
                const surface = surfaceHeightAt(state.position.x, state.position.z);
                const landed =
                  progress >= 1 && flight.target.groundYMeters !== undefined
                    ? Math.max(surface ?? flight.target.groundYMeters, flight.target.groundYMeters)
                    : surface;
                if (landed !== null) {
                  state.position.y = landed;
                  state.surfaceHeight = landed;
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
            if (!blocked && !flight && riding) {
              // Riding: W/joystick-up throttle, S/joystick-down
              // brake then reverse (motorbike), A/D or joystick-x
              // steer, Space brake. Physics: progressive accel,
              // turn scrub, gradual coast-down (engine/vehicles).
              const joyThrottle = joystick.active ? Math.max(0, joystick.y) : 0;
              const joyBrake = joystick.active ? Math.max(0, -joystick.y) : 0;
              const throttle = keyboard.forward || actions.sprint ? 1 : joyThrottle;
              const brakeInput = joyBrake;
              const handbrake = keyboard.jump || actions.jump;
              // Physics steer: positive = left (heading increases).
              const steer = (keyboard.left ? 1 : 0) + (keyboard.right ? -1 : 0) - (joystick.active ? joystick.x : 0);
              const reverse = keyboard.backward || joyBrake > 0.55;
              const spec = VEHICLE_SPECS[riding.vehicle.kind];
              riding.physics = stepVehicle(
                riding.physics,
                {
                  throttle,
                  brake: keyboard.backward && riding.physics.speedMs > 0.4 ? 1 : brakeInput,
                  steer: THREE.MathUtils.clamp(steer, -1, 1),
                  reverse: reverse && riding.physics.speedMs <= 0.4,
                  handbrake,
                  surfaceFactor: isOffRoad(state.position.x, state.position.z) ? 0.45 : 1,
                },
                spec,
                dt
              );
              const physics = riding.physics;
              const dirX = Math.sin(physics.headingRad);
              const dirZ = Math.cos(physics.headingRad);
              const colliders = [
                ...(world.gisLayer?.bachDang?.colliders ?? []),
                ...(world.gisLayer?.nga6Colliders ?? []),
                ...(world.gisLayer?.routeColliders ?? []),
              ];
              // Substep so a fast bike (36 m/s) cannot tunnel through
              // railings/trees in one frame, and SLIDE along obstacles:
              // only the into-wall speed share is lost, tangential
              // motion survives (old code dead-stopped on any touch).
              let nextX = state.position.x;
              let nextZ = state.position.z;
              impactCooldownSeconds = Math.max(0, impactCooldownSeconds - dt);
              const travel = Math.abs(physics.speedMs) * dt;
              const substeps = Math.max(1, Math.ceil(travel / 0.35));
              for (let step = 0; step < substeps; step++) {
                const fromX = nextX;
                const fromZ = nextZ;
                nextX += (dirX * physics.speedMs * dt) / substeps;
                nextZ += (dirZ * physics.speedMs * dt) / substeps;
                if (colliders.length > 0) {
                  const resolved = resolveStaticColliders(nextX, nextZ, 0.55, colliders);
                  const pushX = resolved.x - nextX;
                  const pushZ = resolved.z - nextZ;
                  const push = Math.hypot(pushX, pushZ);
                  if (push > 0.005) {
                    // Impact angle: head-on loses most speed, a graze
                    // keeps rolling along the railing/wall.
                    const intoWall = Math.abs((pushX / push) * dirX + (pushZ / push) * dirZ);
                    // Scale by penetration depth: a continuous graze must not
                    // crush speed every frame (snagging at spawn props).
                    if (impactCooldownSeconds <= 0) {
                      physics.speedMs *= Math.max(0, 1 - intoWall * 0.85 * Math.min(1, push / 0.18));
                      if (Math.abs(physics.speedMs) < 0.4) physics.speedMs = 0;
                      impactCooldownSeconds = 0.5;
                    }
                  }
                  nextX = resolved.x;
                  nextZ = resolved.z;
                }
                // Cliff/wall guard: a surface jump far above ramp
                // grade blocks forward motion instead of teleporting
                // the bike up a wall; kerbs (<=0.25 m) roll over.
                const aheadSurface = surfaceHeightAt(nextX, nextZ);
                if (aheadSurface !== null && aheadSurface - state.position.y > 0.55) {
                  nextX = fromX;
                  nextZ = fromZ;
                  physics.speedMs *= 0.4;
                  break;
                }
              }
              // Ambient traffic: slow/stop instead of passing through.
              for (const other of world.gisLayer?.traffic?.positions() ?? []) {
                // Only traffic AHEAD in our lane slows us; the old
                // radius check capped speed near any passing vehicle
                // (spawn promenade sat inside a traffic radius).
                const relX = other.x - nextX;
                const relZ = other.z - nextZ;
                const ahead = relX * dirX + relZ * dirZ;
                const lateral = Math.abs(relX * dirZ - relZ * dirX);
                if (ahead > 0 && ahead < other.radius + 2.2 && lateral < 1.3) {
                  physics.speedMs = Math.min(physics.speedMs, 1.2);
                  break;
                }
              }
              state.position.x = nextX;
              state.position.z = nextZ;
              const surface = surfaceHeightAt(nextX, nextZ);
              if (surface !== null) {
                state.position.y = surface;
                state.surfaceHeight = surface;
              }
              state.velocity.set(dirX * physics.speedMs, 0, dirZ * physics.speedMs);
              state.horizontalSpeed = Math.abs(physics.speedMs);
              state.isGrounded = true;
              state.animationState = Math.abs(physics.speedMs) > 0.3 ? 'RUN' : 'IDLE';
              state.rotationY = physics.headingRad;
              // Camera swings behind the vehicle; alignment urgency
              // grows with speed and steering (camera-feel model).
              const feel = cameraFeel(physics.speedMs, true, steer);
              state.cameraYaw = dampYaw(state.cameraYaw, physics.headingRad + Math.PI, feel.yawAlignLambda, dt);
              riding.wheelSpin =
                (riding.wheelSpin + (physics.speedMs * dt) / (riding.vehicle.kind === 'bicycle' ? 0.34 : 0.31)) %
                (Math.PI * 2);
              riding.vehicle.setWheelSpin(riding.wheelSpin);
              riding.vehicle.group.position.set(state.position.x, state.position.y, state.position.z);
              // Lean sign: physics leanRad>0 = lean left; three.js rotation.z>0
              // tilts the top toward -X (right when facing +Z), so negate.
              riding.vehicle.group.rotation.set(0, physics.headingRad, -physics.leanRad, 'YXZ');
            } else if (!blocked && !flight) {
              controller.update(dt, keyboard, joystick, actions);
            }
            if (riding) {
              // Seated rider: hips on saddle/seat, hands on grips,
              // feet on pedals/floorboard, lean with the vehicle.
              applySeatedRiderPose(characterRig, riding.vehicle.kind, riding.wheelSpin * 0.55);
              const heading = riding.physics.headingRad;
              characterRig.root.position.set(
                state.position.x + Math.sin(heading) * riding.vehicle.seatForwardMeters,
                state.position.y + riding.vehicle.seatHeightMeters - 0.85,
                state.position.z + Math.cos(heading) * riding.vehicle.seatForwardMeters
              );
              characterRig.root.rotation.set(0, state.rotationY, -riding.physics.leanRad, 'YXZ');
            } else {
              updateHumanoidAnimation(characterRig, state, timers, dt);
              characterRig.root.position.copy(state.position);
              characterRig.root.rotation.set(0, state.rotationY, 0, 'YXZ');
            }
            // Ambient traffic + night bridge LEDs.
            const nightFactor = nightFactorFromAltitude(solar.altitudeDeg);
            const clock = clockNow();
            const dayOfWeek =
              options.dayOverride ?? new Date(Date.UTC(clock.year, clock.month - 1, clock.day)).getUTCDay();
            showPhase = dragonShowPhaseAt(dayOfWeek, clock.fractionalHours, options.showOverride ?? null);
            const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
            world.gisLayer?.traffic?.update(
              dt,
              Math.max(nightFactor, solar.twilightFactor * 0.9),
              showPhase !== 'none',
              {
                fractionalHours: clock.fractionalHours,
                dayOfWeek,
                lightOverride: (urlParams?.get('light') as 'red' | 'green' | null) ?? null,
                swingOverride: urlParams?.get('show') ?? null,
                swingFraction: urlParams ? parseSwingFraction(urlParams) : null,
              }
            );
            // Fire/water particle simulation from the dragon mouth.
            const head = world.gisLayer?.bridgeNight.dragonHead;
            showPoints.visible = (showPhase === 'fire' || showPhase === 'water') && head !== null;
            if (showPoints.visible && head) {
              const spawnCount = Math.min(
                SHOW_PARTICLES,
                Math.max(24, Math.ceil(dt * (showPhase === 'fire' ? 420 : 520)))
              );
              for (let n = 0; n < spawnCount; n++) {
                const i = showCursor;
                showCursor = (showCursor + 1) % SHOW_PARTICLES;
                showPositions[i * 3] = head.x;
                showPositions[i * 3 + 1] = head.y;
                showPositions[i * 3 + 2] = head.z;
                const spread = () => (Math.random() - 0.5) * 2;
                if (showPhase === 'fire') {
                  showVelocities[i * 3] = 13 + Math.random() * 7;
                  showVelocities[i * 3 + 1] = 3.5 + Math.random() * 4;
                  showVelocities[i * 3 + 2] = spread() * 2.2;
                  const heat = Math.random();
                  showColors[i * 3] = 1;
                  showColors[i * 3 + 1] = 0.35 + heat * 0.5;
                  showColors[i * 3 + 2] = heat * 0.18;
                  showLife[i] = 0.7 + Math.random() * 0.7;
                } else {
                  showVelocities[i * 3] = 10 + Math.random() * 5;
                  showVelocities[i * 3 + 1] = 6 + Math.random() * 4;
                  showVelocities[i * 3 + 2] = spread() * 3;
                  showColors[i * 3] = 0.55;
                  showColors[i * 3 + 1] = 0.8;
                  showColors[i * 3 + 2] = 1;
                  showLife[i] = 1.4 + Math.random() * 0.8;
                }
              }
              for (let i = 0; i < SHOW_PARTICLES; i++) {
                if (showLife[i]! <= 0) {
                  showPositions[i * 3 + 1] = -50;
                  continue;
                }
                showLife[i] -= dt;
                showVelocities[i * 3 + 1] -= (showPhase === 'fire' ? 2.2 : 9.8) * dt;
                showPositions[i * 3] += showVelocities[i * 3]! * dt;
                showPositions[i * 3 + 1] += showVelocities[i * 3 + 1]! * dt;
                showPositions[i * 3 + 2] += showVelocities[i * 3 + 2]! * dt;
              }
              showGeometry.attributes.position!.needsUpdate = true;
              showGeometry.attributes.color!.needsUpdate = true;
            }
            // Dusk factor: lights come ON at sunset (twilight), not
            // only once fully dark; nightFactor alone lagged behind
            // the warm sky so sunset read unlit (owner QA).
            const duskFactor = Math.max(nightFactor, solar.twilightFactor * 0.9);
            const wetness = (weatherOverride ?? weather)?.mapped.effects.groundWetness ?? 0;
            // Rain wet darkening: terrain + water darken and shine
            // (roughness is handled by the environment system).
            world.terrainMat.color.setScalar(1 - wetness * 0.38);
            // Segment/east-bank night materials.
            const segmentNight = world.gisLayer?.bachDang?.nightMaterials;
            if (segmentNight?.water) {
              segmentNight.water.color
                .setHex(0xcfe0d8)
                .lerp(new THREE.Color(0x1d3a44), nightFactor)
                // Night reflection tint: pick up the bridge LED hue.
                .lerp(new THREE.Color(bridgeNightColorHex(now / 1000 + 9, 0)), nightFactor * 0.16)
                .multiplyScalar(1 - wetness * 0.25);
            }
            if (segmentNight?.lampHead) segmentNight.lampHead.emissiveIntensity = 0.15 + duskFactor * 3;
            if (segmentNight?.lampGlow) segmentNight.lampGlow.opacity = duskFactor * 0.38;
            if (segmentNight?.archStrip) segmentNight.archStrip.emissiveIntensity = 0.35 + duskFactor * 1.3;
            if (segmentNight?.windowGlow) segmentNight.windowGlow.color.setScalar(0.5 + duskFactor * 0.85);
            if (segmentNight?.shopGlow) segmentNight.shopGlow.color.setScalar(0.6 + duskFactor * 0.75);
            if (segmentNight) {
              for (const sign of segmentNight.signGlow) sign.emissiveIntensity = duskFactor * 1.5;
            }
            const eastBank = world.gisLayer?.eastBank;
            if (eastBank) {
              eastBank.heartMaterial.emissiveIntensity = 0.25 + duskFactor * 2.6;
              eastBank.shipWindowMaterial.emissiveIntensity = 0.15 + duskFactor * 2.2;
            }
            const bridgeNight = world.gisLayer?.bridgeNight;
            if (bridgeNight?.hanSwing) {
              const swing = hanSwingStateAt(
                dayOfWeek,
                clock.fractionalHours,
                urlParams?.get('show') ?? null,
                urlParams ? parseSwingFraction(urlParams) : null
              );
              const delta = swing.angleRad - hanSwingAngleRad;
              const pivot = bridgeNight.hanSwingPivot;
              if (delta !== 0 && pivot) {
                // Carry a player standing on the swing span with the
                // rotating assembly (documented choice over blocking).
                const theta = bridgeNight.hanSwingBaseRotationY + hanSwingAngleRad;
                const dx = state.position.x - pivot.x;
                const dz = state.position.z - pivot.z;
                const localX = dx * Math.cos(theta) - dz * Math.sin(theta);
                const localZ = dx * Math.sin(theta) + dz * Math.cos(theta);
                if (
                  Math.abs(localX) <= HAN_BRIDGE_SPEC.swingSpanMeters / 2 &&
                  Math.abs(localZ) <= HAN_BRIDGE_SPEC.widthMeters / 2 &&
                  Math.abs(state.position.y - pivot.deckY) < 3
                ) {
                  state.position.x = pivot.x + dx * Math.cos(delta) + dz * Math.sin(delta);
                  state.position.z = pivot.z - dx * Math.sin(delta) + dz * Math.cos(delta);
                  state.rotationY += delta;
                  state.cameraYaw += delta;
                }
              }
              hanSwingAngleRad = swing.angleRad;
              bridgeNight.hanSwing.rotation.y = bridgeNight.hanSwingBaseRotationY + swing.angleRad;
              // Barrier arms lower while the span is closed to traffic.
              const armLift = swing.barriersClosed ? 0 : 1.25;
              for (const arm of bridgeNight.hanBarriers) {
                arm.rotation.z += (armLift - arm.rotation.z) * Math.min(1, dt * 2.5);
              }
            }
            if (bridgeNight) {
              // +9 s phase: the cycle starts in blue/green, not the
              // gold palette entry that flooded the whole dragon
              // yellow on the first night frame. Lower emissive so
              // vertex colours survive; reflections carry the hue.
              const elapsed = now / 1000 + 9;
              if (bridgeNight.dragonMaterial) {
                bridgeNight.dragonMaterial.emissive.setHex(bridgeNightColorHex(elapsed, 0));
                bridgeNight.dragonMaterial.emissiveIntensity = duskFactor * 0.5;
              }
              if (bridgeNight.hanMaterial) {
                bridgeNight.hanMaterial.emissive.setHex(bridgeNightColorHex(elapsed, 17));
                bridgeNight.hanMaterial.emissiveIntensity = duskFactor * 0.42;
              }
              if (bridgeNight.dragonReflection) {
                bridgeNight.dragonReflection.color.setHex(bridgeNightColorHex(elapsed, 0));
                bridgeNight.dragonReflection.opacity = nightFactor * 0.42;
              }
              if (bridgeNight.hanReflection) {
                bridgeNight.hanReflection.color.setHex(bridgeNightColorHex(elapsed, 17));
                bridgeNight.hanReflection.opacity = nightFactor * 0.36;
              }
            }
            for (const rideable of rideables) {
              rideable.headlightMaterial.emissiveIntensity = 0.1 + duskFactor * 2.2;
            }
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
            const feelNow = cameraFeel(state.horizontalSpeed, riding !== null);
            state.cameraDistance = THREE.MathUtils.damp(
              state.cameraDistance,
              targetDistance * feelNow.distanceScale,
              GAME_CONFIG.camera.zoomSmoothing,
              dt
            );
            if (Math.abs(camera.fov - feelNow.fovDeg) > 0.05) {
              camera.fov = THREE.MathUtils.damp(camera.fov, feelNow.fovDeg, 3.5, dt);
              camera.updateProjectionMatrix();
            }
            desired.copy(state.position);
            if (riding && feelNow.lookAheadMeters > 0) {
              desired.x += Math.sin(riding.physics.headingRad) * feelNow.lookAheadMeters;
              desired.z += Math.cos(riding.physics.headingRad) * feelNow.lookAheadMeters;
            }
            desired.y += GAME_CONFIG.camera.lookAtHeightOffset;
            const smoothing = dampFactor(feelNow.followLambda, dt);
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
            if (snapCamera) {
              camera.position.copy(cameraPosition);
              snapCameraNextFrame = false;
            } else {
              camera.position.lerp(cameraPosition, smoothing);
            }
            if (riding && Math.abs(riding.physics.speedMs) > 3 && isOffRoad(state.position.x, state.position.z)) {
              camera.position.y += Math.sin(now * 0.09) * 0.045;
            }
            // Camera floor clamp LAST (after lerp + bob, which used
            // to drag it back under): above raw terrain, above the
            // walkable surface (deck/promenade/tunnel), and above
            // the river surface — never under ground or water.
            {
              const sample = terrain.sampleElevation(camera.position.x, camera.position.z);
              let floor = Number.NEGATIVE_INFINITY;
              if (sample.status === 'ok' && sample.elevationMeters !== null) {
                floor = Math.max(floor, sample.elevationMeters + GAME_CONFIG.camera.groundClearance);
              }
              const surface = surfaceHeightAt(camera.position.x, camera.position.z);
              if (surface !== null) floor = Math.max(floor, surface + GAME_CONFIG.camera.groundClearance);
              if (isDem) floor = Math.max(floor, HAN_RIVER_WATER.levelMeters + 0.7);
              if (Number.isFinite(floor)) camera.position.y = Math.max(camera.position.y, floor);
            }
            camera.lookAt(lookAt);
            environment.update(dt, now, state, solar, weatherOverride ?? weather, rainQuality);
            // Centre sky/stars on the camera AFTER the environment
            // update (it re-centres them on the player at y=0, which
            // left a horizon seam / disc silhouette — owner QA).
            world.skyDomeMesh.position.copy(camera.position);
            world.starField.position.copy(camera.position);
            // Below-horizon dome colour = horizon colour; match the
            // clear colour to it so no seam line shows at the edge
            // of the terrain.
            world.scene.background = world.skyUniforms.uHorizonColor.value;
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
                const meanMs = sum / frameCount;
                // EMA so the pill is a real measured rate, stable and
                // consistent with the displayed frame ms (1000/ms).
                perf.avgFrameTimeMs = perf.avgFrameTimeMs > 0 ? perf.avgFrameTimeMs * 0.65 + meanMs * 0.35 : meanMs;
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
                vehicle: {
                  riding: riding?.vehicle.kind ?? null,
                  near: riding ? null : (nearRideable()?.kind ?? null),
                  speedKmh: riding ? riding.physics.speedMs * 3.6 : 0,
                },
                showPhase,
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
      /**
       * Fly the character to a landmark viewpoint. With `instant` (the
       * prefers-reduced-motion path) the character is placed directly;
       * otherwise the update loop eases position + camera yaw over a
       * distance-scaled duration. Movement input cancels mid-flight.
       */
      flyTo(rawTarget: FlyTarget, instant: boolean) {
        const wasRiding = riding?.vehicle ?? null;
        dismount();
        // Bridge landmarks snap onto the nearest deck sidewalk: the
        // representative point can be off-centreline, and a fixed
        // offset landed under the Han Bridge deck (2026-12-29).
        let target = rawTarget;
        if (rawTarget.snapToBridgeDeck && world.gisLayer) {
          const snapped = bridgeDeckSnap(world.gisLayer.bridgeDeckSurfaces, rawTarget.x, rawTarget.z - 14);
          if (snapped) target = { ...rawTarget, x: snapped.x, z: snapped.z };
        }
        input.release();
        // Vehicle follows the teleport: park the ridden (or nearest)
        // vehicle beside the viewpoint on the safe side, never left
        // kilometres behind or dropped in median traffic.
        const follower = wasRiding ?? nearRideable();
        if (follower) {
          const sideX = Math.cos(target.cameraYaw);
          const sideZ = -Math.sin(target.cameraYaw);
          const vx = target.x + sideX * 2.4;
          const vz = target.z + sideZ * 2.4;
          const followerSurface = surfaceHeightAt(vx, vz);
          const vy =
            followerSurface === null && target.groundYMeters === undefined
              ? follower.group.position.y
              : Math.max(followerSurface ?? Number.NEGATIVE_INFINITY, target.groundYMeters ?? Number.NEGATIVE_INFINITY);
          follower.group.position.set(vx, vy, vz);
          follower.group.rotation.set(0, target.cameraYaw + Math.PI, 0);
          follower.setParked(true);
        }
        // Category presentation framing (landmarks.ts): pull the camera
        // back and raise its pitch so bridges/beaches/airport fill the
        // frame with the character still visible.
        targetDistance = target.cameraDistanceMeters;
        state.cameraPitch = target.cameraPitchRadians;
        if (instant) {
          flight = null;
          state.position.x = target.x;
          state.position.z = target.z;
          const rawSurface = surfaceHeightAt(target.x, target.z);
          const surface =
            target.groundYMeters !== undefined
              ? Math.max(rawSurface ?? target.groundYMeters, target.groundYMeters)
              : rawSurface;
          if (surface !== null) {
            state.position.y = surface;
            state.surfaceHeight = surface;
          }
          state.velocity.set(0, 0, 0);
          state.horizontalSpeed = 0;
          state.isGrounded = true;
          state.cameraYaw = target.cameraYaw;
          state.cameraDistance = target.cameraDistanceMeters;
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
        riding = null;
        for (const rideable of rideables) {
          const sample = terrain.sampleElevation(rideable.home.x, rideable.home.z);
          const y =
            (sample.status === 'ok' && sample.elevationMeters !== null ? sample.elevationMeters : state.position.y) +
            bachDangGroundLiftMeters(
              rideable.home.x,
              rideable.home.z,
              sample.status === 'ok' && sample.elevationMeters !== null ? sample.elevationMeters : undefined
            );
          rideable.group.position.set(rideable.home.x, y, rideable.home.z);
          rideable.group.rotation.set(0, rideable.home.headingRad, 0);
          rideable.setParked(true);
        }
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
        // E mounts/dismounts a nearby bicycle/motorbike first.
        if (riding) {
          // No bailing out at speed: brake below ~7 km/h first.
          if (Math.abs(riding.physics.speedMs) > 2)
            return { status: 'rejected' as const, reason: 'ineligible' as const };
          const kind = riding.vehicle.kind;
          dismount();
          return { status: 'vehicle' as const, kind, riding: false };
        }
        const near = nearRideable();
        if (near) {
          near.setParked(false);
          riding = {
            vehicle: near,
            physics: { speedMs: 0, headingRad: near.group.rotation.y, leanRad: 0, steerRad: 0 },
            wheelSpin: 0,
          };
          state.position.x = near.group.position.x;
          state.position.z = near.group.position.z;
          state.position.y = near.group.position.y;
          state.rotationY = near.group.rotation.y;
          targetDistance = Math.max(targetDistance, 8);
          return { status: 'vehicle' as const, kind: near.kind, riding: true };
        }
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
