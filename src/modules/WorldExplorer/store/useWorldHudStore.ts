import { createStore, type StoreApi } from 'zustand/vanilla';
import type { ActiveInteractionTargetState } from '@/engine/core/type';
import { clampMiniMapZoom } from '@/engine/spatial/minimap';
import type { HUDPanelState, PanelDisplayMode } from '../type';

export type HudDialogState = 'specs' | ActiveInteractionTargetState | null;

export interface WorldMapViewState {
  readonly zoom: number;
  readonly follow: boolean;
}

export interface WorldHudStoreState {
  panels: HUDPanelState;
  map: WorldMapViewState;
  dialog: HudDialogState;
  landmarkPanelOpen: boolean;
  landmarkMarkersVisible: boolean;
  togglePanel(name: keyof HUDPanelState): void;
  setPanels(updater: HUDPanelState | ((current: HUDPanelState) => HUDPanelState)): void;
  setMap(updater: WorldMapViewState | ((current: WorldMapViewState) => WorldMapViewState)): void;
  adjustZoom(delta: number): void;
  setDialog(dialog: HudDialogState): void;
  setLandmarkPanelOpen(open: boolean): void;
  setLandmarkMarkersVisible(visible: boolean): void;
}

export const HUD_PANELS_STORAGE_KEY = 'danang-hud-panels';

export const DEFAULT_HUD_PANELS: HUDPanelState = {
  miniMap: 'compact',
  statusWidget: 'compact',
  movementGuide: 'collapsed',
  environmentPanel: 'hidden',
  secondaryInfo: 'hidden',
  playerStatus: 'compact',
};

export function readInitialHudPanels(): HUDPanelState {
  if (typeof window === 'undefined') return { ...DEFAULT_HUD_PANELS };
  try {
    const saved = window.localStorage.getItem(HUD_PANELS_STORAGE_KEY);
    if (saved) {
      return {
        ...DEFAULT_HUD_PANELS,
        ...(JSON.parse(saved) as Partial<HUDPanelState>),
        secondaryInfo: 'hidden',
      };
    }
  } catch {
    // Storage unavailable: collapsed defaults still apply.
  }
  return { ...DEFAULT_HUD_PANELS };
}

export function cycleHudPanel(current: HUDPanelState, name: keyof HUDPanelState): HUDPanelState {
  const next = { ...current };
  if (name === 'environmentPanel' || name === 'secondaryInfo') {
    const cycles: Record<PanelDisplayMode, PanelDisplayMode> =
      name === 'environmentPanel'
        ? { expanded: 'compact', compact: 'hidden', hidden: 'compact' }
        : { hidden: 'compact', compact: 'expanded', expanded: 'hidden' };
    next[name] = cycles[current[name]];
  } else if (name === 'movementGuide') {
    next.movementGuide = current.movementGuide === 'expanded' ? 'collapsed' : 'expanded';
  } else {
    next[name] = current[name] === 'expanded' ? 'compact' : 'expanded';
  }
  return next;
}

export interface CreateWorldHudStoreOptions {
  readonly initialPanels?: HUDPanelState;
  readonly initialLandmarkPanelOpen?: boolean;
}

/**
 * Per-session Zustand vanilla store (SSR-safe & test-isolated) owning HUD
 * panel layout, minimap controls, modal dialog, and landmark panel visibility.
 */
export function createWorldHudStore(options: CreateWorldHudStoreOptions = {}): StoreApi<WorldHudStoreState> {
  return createStore<WorldHudStoreState>((set) => ({
    panels: options.initialPanels ?? readInitialHudPanels(),
    map: { zoom: 4, follow: true },
    dialog: null,
    landmarkPanelOpen: options.initialLandmarkPanelOpen ?? false,
    landmarkMarkersVisible: true,
    togglePanel(name) {
      set((state) => ({ panels: cycleHudPanel(state.panels, name) }));
    },
    setPanels(updater) {
      set((state) => ({ panels: typeof updater === 'function' ? updater(state.panels) : updater }));
    },
    setMap(updater) {
      set((state) => ({ map: typeof updater === 'function' ? updater(state.map) : updater }));
    },
    adjustZoom(delta) {
      set((state) => ({
        map: { ...state.map, zoom: Math.max(2, clampMiniMapZoom(state.map.zoom + delta)) },
      }));
    },
    setDialog(dialog) {
      set({ dialog });
    },
    setLandmarkPanelOpen(open) {
      set({ landmarkPanelOpen: open });
    },
    setLandmarkMarkersVisible(visible) {
      set({ landmarkMarkersVisible: visible });
    },
  }));
}
