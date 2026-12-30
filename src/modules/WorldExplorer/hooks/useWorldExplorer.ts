'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from '@/hooks';
import { GAME_CONFIG } from '@/engine/core/const';
import { computeNormalizedJoystickInput, evaluateAdaptiveDeviceProfile } from '@/engine/controls/input';
import type { ActiveInteractionTargetState } from '@/engine/core/type';
import type { WorldCommand } from '@/engine/controls/events';
import { clampMiniMapZoom } from '@/engine/spatial/minimap';
import { getDaNangClockData, calculateDaNangSolarData } from '@/worlds/danang/environment/solar';
import type { NormalizedWeatherState } from '@/integrations/weather/type';
import { isWeatherStale } from '@/integrations/weather/freshness';
import { fetchWeather } from '@/integrations/weather/client';
import type { HUDPanelState, PanelDisplayMode } from '../type';
import {
  createWorldRuntime,
  getActiveTerrainProvider,
  type WorldRuntime,
  type WorldSnapshot,
  type RuntimeStatus,
} from '../runtime/world';
import { resolveTerrainMode } from '@/worlds/danang/terrain-mode';
import { parseEnvironmentOverrides } from '@/worlds/danang/environment/overrides';
import { parseShowOverride } from '@/worlds/danang/dragon-show';
import { resolveGisMode } from '@/worlds/danang/gis-mode';
import {
  loadDanangRealData,
  setRealDataLoadState,
  type DanangRealData,
  type RealDataLoadState,
} from '@/worlds/danang/data-assets';
import type { DaNangLandmark } from '@/worlds/danang/data/danang-landmarks';
import { canTeleportToLandmark, isCorridorLandmark, resolveFlyTarget, type FlyTarget } from '../landmarks';
import {
  copyTextToClipboard,
  landmarkDeepLinkUrl,
  parseLandmarkDeepLink,
  tourReducer,
  tourRouteLandmarks,
  TOUR_DWELL_MS,
  TOUR_IDLE,
  type TourEvent,
  type TourState,
} from '../tour';

export function useWorldExplorer() {
  const { t } = useTranslations('worldExplorer');
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const mapCanvas = useRef<HTMLCanvasElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  const cone = useRef<HTMLDivElement>(null);
  const edge = useRef<HTMLSpanElement>(null);
  const runtime = useRef<WorldRuntime | null>(null);
  const runtimeGeneration = useRef<number | null>(null);
  const [generation, setGeneration] = useState(0);
  const [status, setStatus] = useState<RuntimeStatus>('loading');
  const [realDataState, setRealDataState] = useState<RealDataLoadState>('not-requested');
  const [snapshot, setSnapshot] = useState<WorldSnapshot | null>(null);
  const [profile, setProfile] = useState(() => evaluateAdaptiveDeviceProfile(null));
  const [panels, setPanels] = useState<HUDPanelState>(() => {
    // Playtest 2026-12-30: expanded panels covered a third of the first
    // frame. Default everything collapsed/compact; a remembered layout
    // (localStorage) wins so closing panels sticks across visits.
    const fallback: HUDPanelState = {
      miniMap: 'compact',
      statusWidget: 'compact',
      movementGuide: 'collapsed',
      environmentPanel: 'hidden',
      secondaryInfo: 'hidden',
      playerStatus: 'compact',
    };
    try {
      const saved = window.localStorage.getItem('danang-hud-panels');
      // Diagnostics always start closed, even if a previous session
      // left them open (owner QA: debug panel covered the scene).
      if (saved)
        return { ...fallback, ...(JSON.parse(saved) as Partial<HUDPanelState>), secondaryInfo: 'hidden' as const };
    } catch {
      // Storage unavailable: collapsed defaults still apply.
    }
    return fallback;
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('danang-hud-panels', JSON.stringify(panels));
    } catch {
      // Best-effort persistence only.
    }
  }, [panels]);
  // Minimap follows the player by default at a readable zoom
  // (whole 7.2 km window at 1x made the marker meaningless).
  const [map, setMap] = useState({ zoom: 4, follow: true });
  const [landmarkPanelOpen, setLandmarkPanelOpen] = useState(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('panel') === 'landmarks'
  );
  const [selectedLandmark, setSelectedLandmark] = useState<DaNangLandmark | null>(null);
  const [selectedFlyTarget, setSelectedFlyTarget] = useState<FlyTarget | null>(null);
  const [landmarkMarkersVisible, setLandmarkMarkersVisible] = useState(true);
  const [tour, setTour] = useState<TourState>(TOUR_IDLE);
  const tourRoute = useRef(tourRouteLandmarks()).current;
  const tourRef = useRef(tour);
  tourRef.current = tour;
  // The default entry starts the runtime asynchronously (DEM+GIS chunk
  // load), after the map/dialog/marker effects for that generation
  // already ran against a null runtime. Refs let start() reapply the
  // current values the moment the runtime exists.
  const mapRef = useRef(map);
  mapRef.current = map;
  const landmarkMarkersVisibleRef = useRef(landmarkMarkersVisible);
  landmarkMarkersVisibleRef.current = landmarkMarkersVisible;
  const tourFlownIndex = useRef<number | null>(null);
  const deepLinkApplied = useRef(false);
  const [dialog, setDialog] = useState<'specs' | ActiveInteractionTargetState | null>(null);
  const dialogRef = useRef(dialog);
  dialogRef.current = dialog;
  const [feedback, setFeedback] = useState<boolean | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);
  // QA ?time=HH:MM pins the HUD clock too, so panel and scene agree.
  const [clock, setClock] = useState(() => {
    const base = getDaNangClockData();
    if (typeof window === 'undefined') return base;
    const { timeHours } = parseEnvironmentOverrides(window.location.search);
    if (timeHours === null) return base;
    const hour = Math.floor(timeHours);
    const minute = Math.floor((timeHours - hour) * 60);
    const pad = (value: number) => String(value).padStart(2, '0');
    return {
      ...base,
      hour,
      minute,
      second: 0,
      fractionalHours: timeHours,
      timeString: `${pad(hour)}:${pad(minute)}:00`,
      timeShortString: `${pad(hour)}:${pad(minute)}`,
    };
  });
  const solar = calculateDaNangSolarData(clock);
  const [weather, setWeather] = useState<NormalizedWeatherState | null>(() =>
    typeof window === 'undefined' ? null : parseEnvironmentOverrides(window.location.search).weather
  );
  const [weatherStatus, setWeatherStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [envOverride, setEnvOverride] = useState<{ timeHours: number | null; weatherKey: string | null }>(() => {
    if (typeof window === 'undefined') return { timeHours: null, weatherKey: null };
    const params = new URLSearchParams(window.location.search);
    return {
      timeHours: parseEnvironmentOverrides(window.location.search).timeHours,
      weatherKey: params.get('weather'),
    };
  });
  const envOverrideRef = useRef(envOverride);
  envOverrideRef.current = envOverride;
  // Displayed weather (override or live) vs last live observation.
  const weatherRef = useRef<NormalizedWeatherState | null>(weather);
  const liveWeatherRef = useRef<NormalizedWeatherState | null>(null);
  const refreshRef = useRef<(() => Promise<void>) | null>(null);
  const applyEnvOverride = useCallback((timeHours: number | null, weatherKey: string | null) => {
    setEnvOverride({ timeHours, weatherKey });
    const search = new URLSearchParams(window.location.search);
    if (timeHours === null) search.delete('time');
    else {
      const hour = Math.floor(timeHours);
      const minute = Math.floor((timeHours - hour) * 60);
      search.set('time', `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
    }
    if (weatherKey === null) search.delete('weather');
    else search.set('weather', weatherKey);
    const parsed = parseEnvironmentOverrides(`?${search.toString()}`);
    runtime.current?.setEnvironmentOverride(parsed.timeHours, parsed.weather);
    // Weather values must follow the mode: an override shows its
    // pinned values, clearing back to Live restores the last live
    // observation immediately and refetches fresh values.
    if (parsed.weather) {
      weatherRef.current = parsed.weather;
      setWeather(parsed.weather);
    } else if (envOverrideRef.current.weatherKey !== null) {
      // Returning to Live from a pinned mode (not a time-only change).
      weatherRef.current = liveWeatherRef.current;
      setWeather(liveWeatherRef.current);
      void refreshRef.current?.();
    }
    if (timeHours === null) setClock(getDaNangClockData());
    if (timeHours !== null) {
      const base = getDaNangClockData();
      const hour = Math.floor(timeHours);
      const minute = Math.floor((timeHours - hour) * 60);
      const pad = (value: number) => String(value).padStart(2, '0');
      setClock({
        ...base,
        hour,
        minute,
        second: 0,
        fractionalHours: timeHours,
        timeString: `${pad(hour)}:${pad(minute)}:00`,
        timeShortString: `${pad(hour)}:${pad(minute)}`,
      });
    }
  }, []);
  const weatherRequest = useRef<AbortController | null>(null);
  const [touch, setTouch] = useState({
    x: 0,
    y: 0,
    magnitude: 0,
    active: false,
    sprint: false,
    latched: false,
    jump: false,
  });
  const dispatchTour = useCallback(
    (event: TourEvent) => setTour((current) => tourReducer(current, event, tourRoute.length)),
    [tourRoute.length]
  );
  /** User grabbed control (movement input, joystick, canvas drag): the
   * tour ends immediately, consistent with fly-to cancellation. */
  const cancelTourOnTakeover = useCallback(() => {
    const current = tourRef.current;
    if (current.status === 'playing' || current.status === 'paused') dispatchTour({ type: 'cancel' });
  }, [dispatchTour]);
  const pointer = useRef<number | null>(null);
  const joystickElement = useRef<HTMLElement | null>(null);
  const joystickCenter = useRef({ x: 0, y: 0 });
  const sprintTap = useRef(Number.NEGATIVE_INFINITY);
  const actionPointers = useRef<{ sprint: number | null; jump: number | null }>({ sprint: null, jump: null });
  const toggle = useCallback(
    (name: keyof HUDPanelState) =>
      setPanels((current) => {
        const next = { ...current };
        if (name === 'environmentPanel' || name === 'secondaryInfo') {
          const cycles: Record<PanelDisplayMode, PanelDisplayMode> =
            name === 'environmentPanel'
              ? { expanded: 'compact', compact: 'hidden', hidden: 'compact' }
              : { hidden: 'compact', compact: 'expanded', expanded: 'hidden' };
          next[name] = cycles[current[name]];
        } else if (name === 'movementGuide')
          next.movementGuide = current.movementGuide === 'expanded' ? 'collapsed' : 'expanded';
        else next[name] = current[name] === 'expanded' ? 'compact' : 'expanded';
        return next;
      }),
    []
  );
  const resetTouch = useCallback(() => {
    pointer.current = null;
    actionPointers.current = { sprint: null, jump: null };
    setTouch({ x: 0, y: 0, magnitude: 0, active: false, sprint: false, latched: false, jump: false });
  }, []);
  const interact = useCallback(() => {
    const result = runtime.current?.interact();
    if (result?.status === 'vehicle') return;
    // E with nothing in reach does nothing: it used to toggle the
    // environment panel, which read as E randomly opening panels
    // instead of mounting (owner QA). Shift+E / toolbar opens it.
    if (result?.status === 'no-target') return;
    if (result?.status !== 'executed') return;
    if (result.target.definition?.type === 'activate') setFeedback(result.target.isActivated);
    else setDialog(result.target);
  }, []);
  const onCommand = useCallback(
    (command: WorldCommand) => {
      switch (command) {
        case 'escape':
          setDialog(null);
          cancelTourOnTakeover();
          if (document.pointerLockElement) document.exitPointerLock();
          break;
        case 'reset':
          cancelTourOnTakeover();
          runtime.current?.reset();
          resetTouch();
          // Clear stale landmark card + deep-link; HUD panel layout is
          // deliberately kept as the user left it.
          setSelectedLandmark(null);
          setSelectedFlyTarget(null);
          runtime.current?.setSelectedLandmark(null);
          try {
            window.history.replaceState(null, '', landmarkDeepLinkUrl(window.location.href, null));
          } catch {
            // URL sync is best-effort.
          }
          break;
        case 'interact':
          interact();
          break;
        case 'environment':
          toggle('environmentPanel');
          break;
        case 'debug':
          toggle('secondaryInfo');
          break;
        case 'guide':
          toggle('movementGuide');
          break;
        case 'map':
          toggle('miniMap');
          break;
        case 'follow':
          setMap((value) => ({ ...value, follow: !value.follow }));
          break;
      }
    },
    [interact, toggle, resetTouch, cancelTourOnTakeover]
  );
  const onCommandRef = useRef(onCommand);
  onCommandRef.current = onCommand;
  useEffect(() => {
    if (!canvas.current || !mapCanvas.current || !marker.current || !cone.current || !edge.current) return;
    let active = true;
    let instance: WorldRuntime | null = null;
    runtimeGeneration.current = generation;
    // Default entry (2026-12-28): real-DEM coverage window + real-OSM
    // GIS layer, spawning on the Bach Dang promenade at Dragon Bridge.
    // `?terrain=synthetic` opts back into the synthetic world and
    // `?gis=off` drops the GIS layer; `?terrain=dem&gis=real` keeps
    // working exactly as before (see terrain-mode.ts / gis-mode.ts).
    const terrainMode = resolveTerrainMode(window.location.search);
    const gisMode = resolveGisMode(window.location.search);
    const start = (data: DanangRealData | null) => {
      try {
        instance = createWorldRuntime(
          {
            canvas: canvas.current!,
            mapCanvas: mapCanvas.current!,
            marker: marker.current!,
            cone: cone.current!,
            edge: edge.current!,
            release: () => {
              if (active && runtimeGeneration.current === generation) resetTouch();
            },
            flightEnd: (cancelled) => {
              if (!active || runtimeGeneration.current !== generation) return;
              const current = tourRef.current;
              if ((current.status !== 'playing' && current.status !== 'paused') || current.phase !== 'flying') return;
              dispatchTour(cancelled ? { type: 'cancel' } : { type: 'flight-done' });
            },
            command: (command) => onCommandRef.current(command),
            device: (input) => setProfile(evaluateAdaptiveDeviceProfile(input)),
            snapshot: (value) => {
              if (active && runtimeGeneration.current === generation) setSnapshot(value);
            },
            status: (value) => {
              if (active && runtimeGeneration.current === generation) setStatus(value);
            },
          },
          {
            terrainMode,
            gisMode,
            demGrid: data?.demGrid ?? null,
            gisData: data?.gis ?? null,
            // QA overrides ?time=21:00&weather=clear (default live).
            timeOverrideHours: parseEnvironmentOverrides(window.location.search).timeHours,
            weatherOverride: parseEnvironmentOverrides(window.location.search).weather,
            showOverride: parseShowOverride(window.location.search).show,
            dayOverride: parseShowOverride(window.location.search).dayOfWeek,
          }
        );
        runtime.current = instance;
        // Reapply HUD state that may have changed while the real-data
        // chunks loaded (the per-generation effects ran before this
        // runtime existed).
        instance.setMap(mapRef.current.zoom, mapRef.current.follow);
        instance.setLandmarksVisible(landmarkMarkersVisibleRef.current);
        instance.setBlocked(dialogRef.current !== null);
        if (weatherRef.current) instance.setWeather(weatherRef.current);
        // QA viewpoints (?view=...): documented screenshot positions.
        const qaView = new URLSearchParams(window.location.search).get('view');
        const qaViews: Record<
          string,
          { x: number; z: number; cameraYaw: number; cameraDistanceMeters: number; cameraPitchRadians: number }
        > = {
          businesses: { x: 2368, z: -1000, cameraYaw: Math.PI / 2, cameraDistanceMeters: 26, cameraPitchRadians: 0.22 },
          'love-bridge': {
            x: 2910,
            z: -980,
            cameraYaw: Math.PI / 2,
            cameraDistanceMeters: 18,
            cameraPitchRadians: 0.2,
          },
          'apec-park': { x: 2248, z: -668, cameraYaw: -Math.PI / 2, cameraDistanceMeters: 34, cameraPitchRadians: 0.3 },
          'west-road': {
            x: 2361.6,
            z: -880,
            cameraYaw: Math.PI / 2,
            cameraDistanceMeters: 14,
            cameraPitchRadians: 0.32,
          },
          underpass: { x: 2360, z: -835, cameraYaw: Math.PI, cameraDistanceMeters: 16, cameraPitchRadians: 0.3 },
          'east-bank': {
            x: 2800,
            z: -930,
            cameraYaw: -Math.PI / 2,
            cameraDistanceMeters: 26,
            cameraPitchRadians: 0.34,
          },
          'dragon-head': {
            x: 2920,
            z: -685,
            cameraYaw: 0.5,
            cameraDistanceMeters: 75,
            cameraPitchRadians: 0.3,
          },
          'dragon-profile': {
            x: 2750,
            z: -671,
            cameraYaw: 0,
            cameraDistanceMeters: 330,
            cameraPitchRadians: 0.1,
          },
          'dragon-deck': {
            x: 2720,
            z: -714,
            cameraYaw: -Math.PI / 2,
            cameraDistanceMeters: 30,
            cameraPitchRadians: 0.14,
          },
          bicycle: { x: 2359.4, z: -876.8, cameraYaw: 0.9, cameraDistanceMeters: 4.5, cameraPitchRadians: 0.2 },
          motorbike: { x: 2358.8, z: -871.4, cameraYaw: 0.9, cameraDistanceMeters: 5, cameraPitchRadians: 0.2 },
          intersection: {
            x: 2346,
            z: -745,
            cameraYaw: 0.7,
            cameraDistanceMeters: 48,
            cameraPitchRadians: 0.48,
          },
          'han-profile': {
            x: 2635,
            z: -1964,
            cameraYaw: 0,
            cameraDistanceMeters: 300,
            cameraPitchRadians: 0.08,
          },
          'han-deck': {
            x: 2500,
            z: -1947,
            cameraYaw: -Math.PI / 2,
            cameraDistanceMeters: 30,
            cameraPitchRadians: 0.16,
          },
          'han-aerial': {
            x: 2635,
            z: -1964,
            cameraYaw: 0.6,
            cameraDistanceMeters: 270,
            cameraPitchRadians: 0.8,
          },
          'route-han-junction': {
            x: 2435,
            z: -1905,
            cameraYaw: 2.6,
            cameraDistanceMeters: 55,
            cameraPitchRadians: 0.42,
          },
          'route-bach-dang-north': {
            x: 2445,
            z: -1650,
            cameraYaw: 0.15,
            cameraDistanceMeters: 42,
            cameraPitchRadians: 0.3,
          },
          'route-hung-vuong': {
            x: 2437,
            z: -1573,
            cameraYaw: 0.8,
            cameraDistanceMeters: 48,
            cameraPitchRadians: 0.45,
          },
          'route-curve': {
            x: 2405,
            z: -1320,
            cameraYaw: 0.1,
            cameraDistanceMeters: 42,
            cameraPitchRadians: 0.3,
          },
          'route-dragon-approach': {
            x: 2365,
            z: -745,
            cameraYaw: -1.2,
            cameraDistanceMeters: 45,
            cameraPitchRadians: 0.32,
          },
          'nga6-aerial': {
            x: 2340,
            z: -745,
            cameraYaw: 0.6,
            cameraDistanceMeters: 210,
            cameraPitchRadians: 0.85,
          },
          'nga6-ground': {
            x: 2296,
            z: -692,
            cameraYaw: 2.35,
            cameraDistanceMeters: 62,
            cameraPitchRadians: 0.34,
          },
          'tunnel-portal': {
            x: 2358,
            z: -808,
            cameraYaw: Math.PI - 0.18,
            cameraDistanceMeters: 22,
            cameraPitchRadians: 0.14,
          },
          // Eye-level at the north portal looking through: all 3
          // lanes, columns and railings in frame, character normal
          // scale (owner QA reject 2026-12-30 readability).
          'portal-eye': {
            x: 2362,
            z: -794,
            cameraYaw: Math.PI,
            cameraDistanceMeters: 7,
            cameraPitchRadians: 0.06,
          },
          'tunnel-inside': {
            x: 2360.4,
            z: -772,
            cameraYaw: Math.PI,
            cameraDistanceMeters: 7,
            cameraPitchRadians: 0.08,
          },
          'tunnel-stairs': {
            x: 2355,
            z: -780,
            cameraYaw: Math.PI,
            cameraDistanceMeters: 8,
            cameraPitchRadians: 0.12,
          },
          'tunnel-aerial': {
            x: 2362,
            z: -745,
            cameraYaw: 0.7,
            cameraDistanceMeters: 120,
            cameraPitchRadians: 0.75,
          },
          'han-east': {
            x: 2870,
            z: -1996,
            cameraYaw: Math.PI / 2,
            cameraDistanceMeters: 70,
            cameraPitchRadians: 0.22,
          },
        };
        if (qaView && qaViews[qaView])
          instance.flyTo({ ...qaViews[qaView]!, clamped: false, distanceToLandmarkMeters: 0 }, true);
        // QA seated-rider framing: ?ride=bicycle|motorbike mounts it.
        const qaRide = new URLSearchParams(window.location.search).get('ride');
        if (qaRide === 'bicycle' || qaRide === 'motorbike') instance.interact();
      } catch (error) {
        runtimeGeneration.current = null;
        setStatus(error instanceof Error && /WebGL|context|renderer/i.test(error.message) ? 'unsupported' : 'error');
      }
    };
    if (terrainMode !== 'dem-pilot') {
      // Explicit synthetic opt-out: the ~1.2 MB real-data assets are
      // never fetched (lazy-load, 2026-12-28).
      setRealDataLoadState('not-requested');
      setRealDataState('not-requested');
      start(null);
    } else {
      // Real-data entry: fetch the DEM (and GIS + bridges) chunks
      // first, showing the loading state, then build the world on the
      // real terrain. A failed fetch falls back to the synthetic world
      // with an honest HUD notice + retry — never a dead page.
      setRealDataLoadState('loading');
      setRealDataState('loading');
      setStatus('loading');
      loadDanangRealData({ dem: true, gis: gisMode === 'real' })
        .then((data) => {
          if (!active) return;
          setRealDataLoadState('ready');
          setRealDataState('ready');
          start(data);
        })
        .catch(() => {
          if (!active) return;
          setRealDataLoadState('error');
          setRealDataState('error');
          start(null);
        });
    }
    return () => {
      active = false;
      runtimeGeneration.current = null;
      runtime.current = null;
      instance?.dispose();
    };
  }, [generation, resetTouch, dispatchTour]);
  useEffect(() => {
    if (runtimeGeneration.current === generation) runtime.current?.setMap(map.zoom, map.follow);
  }, [map, generation]);
  useEffect(() => {
    if (runtimeGeneration.current === generation) runtime.current?.setLandmarksVisible(landmarkMarkersVisible);
  }, [landmarkMarkersVisible, generation]);
  /** Reflect the selection in `?landmark=<slug>` without reloading or
   * adding a history entry; other parameters (terrain/gis) survive. */
  const syncLandmarkUrl = useCallback((landmark: DaNangLandmark | null) => {
    if (typeof window === 'undefined') return;
    try {
      window.history.replaceState(null, '', landmarkDeepLinkUrl(window.location.href, landmark));
    } catch {
      // URL sync is best-effort; selection itself must never fail on it.
    }
  }, []);
  const applyLandmarkSelection = useCallback(
    (landmark: DaNangLandmark) => {
      const terrain = getActiveTerrainProvider();
      // Corridor phase: outside-corridor deep-links/selections show
      // the hidden-phase notice card and never teleport (also in
      // synthetic mode). The slug still resolves so the card can name
      // the place honestly.
      if (!isCorridorLandmark(landmark)) {
        setSelectedLandmark(landmark);
        setSelectedFlyTarget(null);
        syncLandmarkUrl(landmark);
        runtime.current?.setSelectedLandmark(null);
        return false;
      }
      const target = resolveFlyTarget(landmark, terrain.coverage, terrain.boundary);
      setSelectedLandmark(landmark);
      setSelectedFlyTarget(target);
      syncLandmarkUrl(landmark);
      // Out-of-coverage corridor entry: card + warning, no teleport.
      if (terrain.metadata.isGeographic && !canTeleportToLandmark(landmark)) return false;
      const instant = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      runtime.current?.setSelectedLandmark(landmark.id);
      runtime.current?.flyTo(target, instant);
      return instant;
    },
    [syncLandmarkUrl]
  );
  const selectLandmark = useCallback(
    (landmark: DaNangLandmark) => {
      // A manual pick ends any running tour — the user chose their own stop.
      cancelTourOnTakeover();
      applyLandmarkSelection(landmark);
    },
    [applyLandmarkSelection, cancelTourOnTakeover]
  );
  const clearLandmark = useCallback(() => {
    cancelTourOnTakeover();
    setSelectedLandmark(null);
    setSelectedFlyTarget(null);
    syncLandmarkUrl(null);
    runtime.current?.setSelectedLandmark(null);
  }, [cancelTourOnTakeover, syncLandmarkUrl]);
  const copyLandmarkLink = useCallback(async (landmark: DaNangLandmark) => {
    if (typeof window === 'undefined') return false;
    return copyTextToClipboard(landmarkDeepLinkUrl(window.location.href, landmark));
  }, []);
  // Deep-link: once the runtime is ready (synthetic immediately, DEM
  // after its lazy chunks land), a valid `?landmark=<slug>` selects and
  // flies to that landmark exactly like a panel pick. An invalid slug
  // parses to null and the page opens untouched.
  useEffect(() => {
    if (status !== 'ready' || deepLinkApplied.current) return;
    deepLinkApplied.current = true;
    const landmark = parseLandmarkDeepLink(window.location.search);
    if (landmark) applyLandmarkSelection(landmark);
  }, [status, applyLandmarkSelection]);
  // Tour: fly to the current stop whenever the machine enters
  // playing+flying for a stop it has not flown to yet. Reduced-motion
  // placement is instant, so it lands straight into the dwell phase.
  useEffect(() => {
    if (tour.status === 'idle' || tour.status === 'finished' || tour.phase === 'dwelling') {
      tourFlownIndex.current = null;
      return;
    }
    if (tour.status !== 'playing' || tourFlownIndex.current === tour.index) return;
    const landmark = tourRoute[tour.index];
    if (!landmark) return;
    tourFlownIndex.current = tour.index;
    setLandmarkPanelOpen(false);
    if (applyLandmarkSelection(landmark)) dispatchTour({ type: 'flight-done' });
  }, [tour, tourRoute, applyLandmarkSelection, dispatchTour]);
  // Tour dwell: a few seconds at each stop, then auto-advance. Pausing
  // clears the timer; resuming restarts the full dwell.
  useEffect(() => {
    if (tour.status !== 'playing' || tour.phase !== 'dwelling') return;
    const timer = setTimeout(() => dispatchTour({ type: 'dwell-done' }), TOUR_DWELL_MS);
    return () => clearTimeout(timer);
  }, [tour, dispatchTour]);
  // Takeover inputs that do not cancel a flight by themselves (canvas
  // drag, movement keys while dwelling) still end the tour at once.
  useEffect(() => {
    if (tour.status !== 'playing' && tour.status !== 'paused') return;
    const movementCodes = new Set([
      'KeyW',
      'KeyA',
      'KeyS',
      'KeyD',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'Space',
    ]);
    const onKeyDown = (event: KeyboardEvent) => {
      if (!movementCodes.has(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      // Typing in search or activating a focused tour button is not a
      // takeover; movement keys from the canvas/body are.
      if (target instanceof HTMLElement && target.closest('input, textarea, select, button')) return;
      cancelTourOnTakeover();
    };
    const canvasElement = canvas.current;
    const onPointerDown = () => cancelTourOnTakeover();
    window.addEventListener('keydown', onKeyDown);
    canvasElement?.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      canvasElement?.removeEventListener('pointerdown', onPointerDown);
    };
  }, [tour.status, cancelTourOnTakeover]);
  const startTour = useCallback(() => dispatchTour({ type: 'start' }), [dispatchTour]);
  const pauseTour = useCallback(() => dispatchTour({ type: 'pause' }), [dispatchTour]);
  const resumeTour = useCallback(() => dispatchTour({ type: 'resume' }), [dispatchTour]);
  const nextTourStop = useCallback(() => dispatchTour({ type: 'next' }), [dispatchTour]);
  const prevTourStop = useCallback(() => dispatchTour({ type: 'prev' }), [dispatchTour]);
  const stopTour = useCallback(() => dispatchTour({ type: 'stop' }), [dispatchTour]);
  useEffect(() => {
    if (runtimeGeneration.current === generation) runtime.current?.setBlocked(dialog !== null);
    if (dialog) resetTouch();
  }, [dialog, generation, resetTouch]);
  useEffect(() => {
    if (runtimeGeneration.current === generation) runtime.current?.setWeather(weather);
  }, [weather, generation]);
  useEffect(() => {
    const update = () => {
      if (envOverrideRef.current.timeHours === null) setClock(getDaNangClockData());
    };
    update();
    const timer = setInterval(update, 1000);
    const visible = () => {
      if (!document.hidden) update();
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
  const refresh = useCallback(async () => {
    weatherRequest.current?.abort();
    const controller = new AbortController();
    weatherRequest.current = controller;
    if (!weatherRef.current) setWeatherStatus('loading');
    try {
      const observation = await fetchWeather(controller.signal);
      if (controller.signal.aborted) return;
      const current = {
        ...observation,
        freshness: isWeatherStale(observation) ? ('stale' as const) : ('live' as const),
      };
      liveWeatherRef.current = current;
      // A pinned weather mode keeps showing its override values; the
      // live observation is cached for when the mode returns to Live.
      if (!envOverrideRef.current.weatherKey) {
        weatherRef.current = current;
        setWeather(current);
      }
      setWeatherStatus('ready');
    } catch {
      if (controller.signal.aborted) return;
      setWeatherStatus('error');
      if (liveWeatherRef.current) {
        const stale = { ...liveWeatherRef.current, freshness: 'stale' as const };
        liveWeatherRef.current = stale;
        if (!envOverrideRef.current.weatherKey) {
          weatherRef.current = stale;
          setWeather(stale);
        }
      }
    }
  }, []);
  refreshRef.current = refresh;
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, GAME_CONFIG.weatherRefreshIntervalMs);
    const visible = () => {
      if (
        !document.hidden &&
        Date.now() - (weatherRef.current?.fetchedAtTimestampMs ?? 0) >= GAME_CONFIG.weatherRefreshIntervalMs
      )
        void refresh();
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(timer);
      weatherRequest.current?.abort();
      document.removeEventListener('visibilitychange', visible);
    };
  }, [refresh]);
  useEffect(() => {
    if (
      !envOverrideRef.current.weatherKey &&
      weatherRef.current &&
      isWeatherStale(weatherRef.current, clock.timestampMs) &&
      weatherRef.current.freshness !== 'stale'
    ) {
      const stale = { ...weatherRef.current, freshness: 'stale' as const };
      weatherRef.current = stale;
      liveWeatherRef.current = stale;
      setWeather(stale);
    }
  }, [clock.timestampMs]);
  useEffect(() => {
    if (feedback === null) return;
    const timer = setTimeout(() => setFeedback(null), 3400);
    return () => clearTimeout(timer);
  }, [feedback]);
  useEffect(() => {
    const release = () => {
      if (document.hidden || !document.hasFocus()) resetTouch();
    };
    const resize = () =>
      setProfile((current) => evaluateAdaptiveDeviceProfile(current.showTouchControls ? 'touch' : 'mouse'));
    const changed = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', changed);
    window.addEventListener('resize', resize);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', release);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      window.removeEventListener('resize', resize);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', release);
    };
  }, [resetTouch]);
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (root.current?.requestFullscreen) await root.current.requestFullscreen();
      else throw new Error('Fullscreen unavailable');
      setFullscreenError(false);
    } catch {
      setFullscreenError(true);
    }
  };
  const setJoystick = (event: React.PointerEvent<HTMLElement>) => {
    const radius = profile.formFactor === 'tablet' ? 54 : 44;
    const result = computeNormalizedJoystickInput(
      event.clientX - joystickCenter.current.x,
      event.clientY - joystickCenter.current.y,
      radius,
      0.12
    );
    runtime.current?.joystick(result.input);
    setTouch((current) => ({
      ...current,
      x: result.thumbOffsetPx.x,
      y: result.thumbOffsetPx.y,
      magnitude: result.input.magnitude,
      active: true,
    }));
  };
  const joystickHandlers = {
    onKeyDown(event: React.KeyboardEvent<HTMLElement>) {
      const directions: Record<string, [number, number]> = {
        ArrowUp: [0, 1],
        ArrowDown: [0, -1],
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
      };
      const direction = directions[event.code];
      if (!direction || dialog) return;
      cancelTourOnTakeover();
      event.preventDefault();
      runtime.current?.joystick({ x: direction[0], y: direction[1], magnitude: 1, active: true });
      setTouch((current) => ({ ...current, x: direction[0] * 44, y: -direction[1] * 44, magnitude: 1, active: true }));
    },
    onKeyUp(event: React.KeyboardEvent<HTMLElement>) {
      if (!event.code.startsWith('Arrow')) return;
      runtime.current?.joystick({ x: 0, y: 0, magnitude: 0, active: false });
      setTouch((current) => ({ ...current, x: 0, y: 0, magnitude: 0, active: false }));
    },
    onPointerDown(event: React.PointerEvent<HTMLElement>) {
      event.preventDefault();
      event.stopPropagation();
      if (dialog || pointer.current !== null) return;
      cancelTourOnTakeover();
      pointer.current = event.pointerId;
      joystickElement.current = event.currentTarget;
      event.currentTarget.setPointerCapture(event.pointerId);
      const rect = event.currentTarget.getBoundingClientRect();
      joystickCenter.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      setJoystick(event);
    },
    onPointerMove(event: React.PointerEvent<HTMLElement>) {
      if (pointer.current === event.pointerId) {
        event.preventDefault();
        setJoystick(event);
      }
    },
    onPointerUp(event: React.PointerEvent<HTMLElement>) {
      if (pointer.current !== event.pointerId) return;
      pointer.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId))
        event.currentTarget.releasePointerCapture(event.pointerId);
      runtime.current?.joystick({ x: 0, y: 0, magnitude: 0, active: false });
      setTouch((current) => ({ ...current, x: 0, y: 0, magnitude: 0, active: false }));
    },
  };
  const actionHandlers = (action: 'sprint' | 'jump') => ({
    onPointerDown(event: React.PointerEvent<HTMLButtonElement>) {
      event.preventDefault();
      event.stopPropagation();
      if (dialog || actionPointers.current[action] !== null) return;
      cancelTourOnTakeover();
      actionPointers.current[action] = event.pointerId;
      event.currentTarget.setPointerCapture(event.pointerId);
      runtime.current?.action(action, true);
      setTouch((current) => ({ ...current, [action]: true }));
      if (action === 'sprint') {
        const now = performance.now();
        if (now - sprintTap.current < 320) {
          setTouch((current) => {
            runtime.current?.action('sprintLatched', !current.latched);
            return { ...current, latched: !current.latched };
          });
          sprintTap.current = Number.NEGATIVE_INFINITY;
        } else sprintTap.current = now;
      }
    },
    onPointerUp(event: React.PointerEvent<HTMLButtonElement>) {
      if (actionPointers.current[action] !== event.pointerId) return;
      actionPointers.current[action] = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId))
        event.currentTarget.releasePointerCapture(event.pointerId);
      runtime.current?.action(action, false);
      setTouch((current) => ({ ...current, [action]: false }));
    },
    onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
      if (event.code === 'Space' || event.code === 'Enter') {
        event.preventDefault();
        runtime.current?.action(action, true);
        setTouch((current) => ({ ...current, [action]: true }));
      }
    },
    onKeyUp() {
      runtime.current?.action(action, false);
      setTouch((current) => ({ ...current, [action]: false }));
    },
  });
  return {
    t,
    root,
    canvas,
    mapCanvas,
    marker,
    cone,
    edge,
    status,
    realDataState,
    generation,
    snapshot,
    profile,
    panels,
    toggle,
    setPanels,
    map,
    setMap,
    landmarkPanelOpen,
    setLandmarkPanelOpen,
    selectedLandmark,
    selectedFlyTarget,
    selectLandmark,
    clearLandmark,
    copyLandmarkLink,
    landmarkMarkersVisible,
    setLandmarkMarkersVisible,
    tour,
    tourRoute,
    startTour,
    pauseTour,
    resumeTour,
    nextTourStop,
    prevTourStop,
    stopTour,
    dialog,
    setDialog,
    feedback,
    fullscreen,
    fullscreenError,
    toggleFullscreen,
    clock,
    solar,
    weather,
    weatherStatus,
    envOverride,
    applyEnvOverride,
    refresh,
    touch,
    joystickHandlers,
    actionHandlers,
    onCommand,
    retry: () => {
      setStatus('loading');
      setGeneration((value) => value + 1);
    },
    // Corridor phase minimap: zooming out past 2x would show mostly
    // hidden-phase city, so clamp the readable corridor range.
    zoom: (delta: number) =>
      setMap((current) => ({ ...current, zoom: Math.max(2, clampMiniMapZoom(current.zoom + delta)) })),
  };
}
export type WorldExplorerModel = ReturnType<typeof useWorldExplorer>;
