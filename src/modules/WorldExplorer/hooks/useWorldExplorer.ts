'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { WorldCommand } from '@/engine/controls/events';
import { evaluateAdaptiveDeviceProfile } from '@/engine/controls/input';
import { useTranslations } from '@/hooks';
import {
  loadDanangRealData,
  parseEnvironmentOverrides,
  parseShowOverride,
  resolveGisMode,
  resolveTerrainMode,
  setRealDataLoadState,
  type DanangRealData,
  type RealDataLoadState,
} from '@/worlds/danang';
import { QA_VIEWPOINTS } from '../qa-views';
import { createWorldRuntime, type RuntimeStatus, type WorldRuntime, type WorldSnapshot } from '../runtime/world';
import { createWorldHudStore, HUD_PANELS_STORAGE_KEY } from '../store/useWorldHudStore';
import { useLandmarkTour } from './useLandmarkTour';
import { useTouchControls } from './useTouchControls';
import { useWeatherEnvironment } from './useWeatherEnvironment';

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
  const [feedback, setFeedback] = useState<boolean | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);

  const hudStoreRef = useRef<ReturnType<typeof createWorldHudStore> | null>(null);
  if (!hudStoreRef.current) {
    hudStoreRef.current = createWorldHudStore({
      initialLandmarkPanelOpen:
        typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('panel') === 'landmarks',
    });
  }
  const hudStore = hudStoreRef.current;

  const panels = useStore(hudStore, (state) => state.panels);
  const toggle = useStore(hudStore, (state) => state.togglePanel);
  const setPanels = useStore(hudStore, (state) => state.setPanels);
  const map = useStore(hudStore, (state) => state.map);
  const setMap = useStore(hudStore, (state) => state.setMap);
  const zoom = useStore(hudStore, (state) => state.adjustZoom);
  const dialog = useStore(hudStore, (state) => state.dialog);
  const setDialog = useStore(hudStore, (state) => state.setDialog);
  const landmarkPanelOpen = useStore(hudStore, (state) => state.landmarkPanelOpen);
  const setLandmarkPanelOpen = useStore(hudStore, (state) => state.setLandmarkPanelOpen);
  const landmarkMarkersVisible = useStore(hudStore, (state) => state.landmarkMarkersVisible);
  const setLandmarkMarkersVisible = useStore(hudStore, (state) => state.setLandmarkMarkersVisible);

  useEffect(() => {
    try {
      window.localStorage.setItem(HUD_PANELS_STORAGE_KEY, JSON.stringify(panels));
    } catch {
      // Best-effort persistence only.
    }
  }, [panels]);

  const mapRef = useRef(map);
  mapRef.current = map;
  const landmarkMarkersVisibleRef = useRef(landmarkMarkersVisible);
  landmarkMarkersVisibleRef.current = landmarkMarkersVisible;
  const dialogRef = useRef(dialog);
  dialogRef.current = dialog;

  const weatherEnv = useWeatherEnvironment({
    runtimeRef: runtime,
    runtimeGenerationRef: runtimeGeneration,
    generation,
  });

  const landmarkTour = useLandmarkTour({
    runtimeRef: runtime,
    canvasRef: canvas,
    status,
    setLandmarkPanelOpen,
  });

  const { touch, resetTouch, joystickHandlers, actionHandlers } = useTouchControls({
    runtimeRef: runtime,
    profile,
    dialog,
    cancelTourOnTakeover: landmarkTour.cancelTourOnTakeover,
  });

  const interact = useCallback(() => {
    const result = runtime.current?.interact();
    if (result?.status === 'vehicle' || result?.status === 'no-target') return;
    if (result?.status !== 'executed') return;
    if (result.target.definition?.type === 'activate') setFeedback(result.target.isActivated);
    else setDialog(result.target);
  }, [setDialog]);

  const onCommand = useCallback(
    (command: WorldCommand) => {
      switch (command) {
        case 'escape':
          setDialog(null);
          landmarkTour.cancelTourOnTakeover();
          if (document.pointerLockElement) document.exitPointerLock();
          break;
        case 'reset':
          landmarkTour.cancelTourOnTakeover();
          runtime.current?.reset();
          resetTouch();
          landmarkTour.clearLandmark();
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
    [interact, toggle, resetTouch, setDialog, setMap, landmarkTour]
  );

  const onCommandRef = useRef(onCommand);
  onCommandRef.current = onCommand;

  useEffect(() => {
    if (!canvas.current || !mapCanvas.current || !marker.current || !cone.current || !edge.current) return;
    let active = true;
    let instance: WorldRuntime | null = null;
    runtimeGeneration.current = generation;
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
              const current = landmarkTour.tourRef.current;
              if ((current.status !== 'playing' && current.status !== 'paused') || current.phase !== 'flying') return;
              landmarkTour.dispatchTour(cancelled ? { type: 'cancel' } : { type: 'flight-done' });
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
            timeOverrideHours: parseEnvironmentOverrides(window.location.search).timeHours,
            weatherOverride: parseEnvironmentOverrides(window.location.search).weather,
            showOverride: parseShowOverride(window.location.search).show,
            dayOverride: parseShowOverride(window.location.search).dayOfWeek,
          }
        );
        runtime.current = instance;
        instance.setMap(mapRef.current.zoom, mapRef.current.follow);
        instance.setLandmarksVisible(landmarkMarkersVisibleRef.current);
        instance.setBlocked(dialogRef.current !== null);
        if (weatherEnv.weatherRef.current) instance.setWeather(weatherEnv.weatherRef.current);

        const searchParams = new URLSearchParams(window.location.search);
        const qaView = searchParams.get('view');
        if (qaView && QA_VIEWPOINTS[qaView]) {
          instance.flyTo({ ...QA_VIEWPOINTS[qaView]!, clamped: false, distanceToLandmarkMeters: 0 }, true);
        }
        const qaRide = searchParams.get('ride');
        if (qaRide === 'bicycle' || qaRide === 'motorbike') instance.interact();
      } catch (error) {
        runtimeGeneration.current = null;
        setStatus(error instanceof Error && /WebGL|context|renderer/i.test(error.message) ? 'unsupported' : 'error');
      }
    };

    if (terrainMode !== 'dem-pilot') {
      setRealDataLoadState('not-requested');
      setRealDataState('not-requested');
      start(null);
    } else {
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
  }, [generation, resetTouch, landmarkTour.dispatchTour, landmarkTour.tourRef, weatherEnv.weatherRef]);

  useEffect(() => {
    if (runtimeGeneration.current === generation) runtime.current?.setMap(map.zoom, map.follow);
  }, [map, generation]);

  useEffect(() => {
    if (runtimeGeneration.current === generation) runtime.current?.setLandmarksVisible(landmarkMarkersVisible);
  }, [landmarkMarkersVisible, generation]);

  useEffect(() => {
    if (runtimeGeneration.current === generation) runtime.current?.setBlocked(dialog !== null);
    if (dialog) resetTouch();
  }, [dialog, generation, resetTouch]);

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
    selectedLandmark: landmarkTour.selectedLandmark,
    selectedFlyTarget: landmarkTour.selectedFlyTarget,
    selectLandmark: landmarkTour.selectLandmark,
    clearLandmark: landmarkTour.clearLandmark,
    copyLandmarkLink: landmarkTour.copyLandmarkLink,
    landmarkMarkersVisible,
    setLandmarkMarkersVisible,
    tour: landmarkTour.tour,
    tourRoute: landmarkTour.tourRoute,
    startTour: landmarkTour.startTour,
    pauseTour: landmarkTour.pauseTour,
    resumeTour: landmarkTour.resumeTour,
    nextTourStop: landmarkTour.nextTourStop,
    prevTourStop: landmarkTour.prevTourStop,
    stopTour: landmarkTour.stopTour,
    dialog,
    setDialog,
    feedback,
    fullscreen,
    fullscreenError,
    toggleFullscreen,
    clock: weatherEnv.clock,
    solar: weatherEnv.solar,
    weather: weatherEnv.weather,
    weatherStatus: weatherEnv.weatherStatus,
    envOverride: weatherEnv.envOverride,
    applyEnvOverride: weatherEnv.applyEnvOverride,
    refresh: weatherEnv.refresh,
    touch,
    joystickHandlers,
    actionHandlers,
    onCommand,
    retry: () => {
      setStatus('loading');
      setGeneration((value) => value + 1);
    },
    zoom,
  };
}

export type WorldExplorerModel = ReturnType<typeof useWorldExplorer>;
