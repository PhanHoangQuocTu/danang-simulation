'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { DaNangLandmark } from '@/worlds/danang';
import { canTeleportToLandmark, isCorridorLandmark, resolveFlyTarget, type FlyTarget } from '../landmarks';
import { getActiveTerrainProvider, type RuntimeStatus, type WorldRuntime } from '../runtime/world';
import {
  copyTextToClipboard,
  landmarkDeepLinkUrl,
  parseLandmarkDeepLink,
  TOUR_DWELL_MS,
  TOUR_IDLE,
  tourReducer,
  tourRouteLandmarks,
  type TourEvent,
  type TourState,
} from '../tour';

export interface UseLandmarkTourOptions {
  readonly runtimeRef: RefObject<WorldRuntime | null>;
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly status: RuntimeStatus;
  readonly setLandmarkPanelOpen: (open: boolean) => void;
}

/**
 * Manages landmark selection, `?landmark=` deep-link synchronization,
 * guided-tour state machine transitions, dwell timer, and user takeover.
 */
export function useLandmarkTour({ runtimeRef, canvasRef, status, setLandmarkPanelOpen }: UseLandmarkTourOptions) {
  const [selectedLandmark, setSelectedLandmark] = useState<DaNangLandmark | null>(null);
  const [selectedFlyTarget, setSelectedFlyTarget] = useState<FlyTarget | null>(null);
  const [tour, setTour] = useState<TourState>(TOUR_IDLE);
  const tourRoute = useRef(tourRouteLandmarks()).current;
  const tourRef = useRef(tour);
  tourRef.current = tour;
  const tourFlownIndex = useRef<number | null>(null);
  const deepLinkApplied = useRef(false);

  const dispatchTour = useCallback(
    (event: TourEvent) => setTour((current) => tourReducer(current, event, tourRoute.length)),
    [tourRoute.length]
  );

  const cancelTourOnTakeover = useCallback(() => {
    const current = tourRef.current;
    if (current.status === 'playing' || current.status === 'paused') dispatchTour({ type: 'cancel' });
  }, [dispatchTour]);

  const syncLandmarkUrl = useCallback((landmark: DaNangLandmark | null) => {
    if (typeof window === 'undefined') return;
    try {
      window.history.replaceState(null, '', landmarkDeepLinkUrl(window.location.href, landmark));
    } catch {
      // URL sync is best-effort.
    }
  }, []);

  const applyLandmarkSelection = useCallback(
    (landmark: DaNangLandmark) => {
      const terrain = getActiveTerrainProvider();
      if (!isCorridorLandmark(landmark)) {
        setSelectedLandmark(landmark);
        setSelectedFlyTarget(null);
        syncLandmarkUrl(landmark);
        runtimeRef.current?.setSelectedLandmark(null);
        return false;
      }
      const target = resolveFlyTarget(landmark, terrain.coverage, terrain.boundary);
      setSelectedLandmark(landmark);
      setSelectedFlyTarget(target);
      syncLandmarkUrl(landmark);
      if (terrain.metadata.isGeographic && !canTeleportToLandmark(landmark)) return false;
      const instant = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      runtimeRef.current?.setSelectedLandmark(landmark.id);
      runtimeRef.current?.flyTo(target, instant);
      return instant;
    },
    [runtimeRef, syncLandmarkUrl]
  );

  const selectLandmark = useCallback(
    (landmark: DaNangLandmark) => {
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
    runtimeRef.current?.setSelectedLandmark(null);
  }, [cancelTourOnTakeover, runtimeRef, syncLandmarkUrl]);

  const copyLandmarkLink = useCallback(async (landmark: DaNangLandmark) => {
    if (typeof window === 'undefined') return false;
    return copyTextToClipboard(landmarkDeepLinkUrl(window.location.href, landmark));
  }, []);

  useEffect(() => {
    if (status !== 'ready' || deepLinkApplied.current) return;
    deepLinkApplied.current = true;
    const landmark = parseLandmarkDeepLink(window.location.search);
    if (landmark) applyLandmarkSelection(landmark);
  }, [status, applyLandmarkSelection]);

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
  }, [tour, tourRoute, applyLandmarkSelection, dispatchTour, setLandmarkPanelOpen]);

  useEffect(() => {
    if (tour.status !== 'playing' || tour.phase !== 'dwelling') return;
    const timer = setTimeout(() => dispatchTour({ type: 'dwell-done' }), TOUR_DWELL_MS);
    return () => clearTimeout(timer);
  }, [tour, dispatchTour]);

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
      if (target instanceof HTMLElement && target.closest('input, textarea, select, button')) return;
      cancelTourOnTakeover();
    };
    const canvasElement = canvasRef.current;
    const onPointerDown = () => cancelTourOnTakeover();
    window.addEventListener('keydown', onKeyDown);
    canvasElement?.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      canvasElement?.removeEventListener('pointerdown', onPointerDown);
    };
  }, [tour.status, cancelTourOnTakeover, canvasRef]);

  const startTour = useCallback(() => dispatchTour({ type: 'start' }), [dispatchTour]);
  const pauseTour = useCallback(() => dispatchTour({ type: 'pause' }), [dispatchTour]);
  const resumeTour = useCallback(() => dispatchTour({ type: 'resume' }), [dispatchTour]);
  const nextTourStop = useCallback(() => dispatchTour({ type: 'next' }), [dispatchTour]);
  const prevTourStop = useCallback(() => dispatchTour({ type: 'prev' }), [dispatchTour]);
  const stopTour = useCallback(() => dispatchTour({ type: 'stop' }), [dispatchTour]);

  return {
    selectedLandmark,
    selectedFlyTarget,
    selectLandmark,
    clearLandmark,
    copyLandmarkLink,
    tour,
    tourRef,
    tourRoute,
    dispatchTour,
    cancelTourOnTakeover,
    startTour,
    pauseTour,
    resumeTour,
    nextTourStop,
    prevTourStop,
    stopTour,
  };
}
