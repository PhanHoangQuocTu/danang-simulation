import { describe, expect, it } from 'vitest';
import { createWorldHudStore, DEFAULT_HUD_PANELS, HUD_PANELS_STORAGE_KEY } from '../useWorldHudStore';

describe('createWorldHudStore', () => {
  it('starts with collapsed/compact defaults and cycles panels deterministically', () => {
    window.localStorage.removeItem(HUD_PANELS_STORAGE_KEY);
    const store = createWorldHudStore();

    expect(store.getState().panels).toEqual(DEFAULT_HUD_PANELS);

    store.getState().togglePanel('environmentPanel');
    expect(store.getState().panels.environmentPanel).toBe('compact');
    store.getState().togglePanel('environmentPanel');
    expect(store.getState().panels.environmentPanel).toBe('hidden');

    store.getState().togglePanel('secondaryInfo');
    expect(store.getState().panels.secondaryInfo).toBe('compact');
    store.getState().togglePanel('secondaryInfo');
    expect(store.getState().panels.secondaryInfo).toBe('expanded');
    store.getState().togglePanel('secondaryInfo');
    expect(store.getState().panels.secondaryInfo).toBe('hidden');

    store.getState().togglePanel('movementGuide');
    expect(store.getState().panels.movementGuide).toBe('expanded');
  });

  it('keeps diagnostics closed on reload even if saved open in localStorage', () => {
    window.localStorage.setItem(
      HUD_PANELS_STORAGE_KEY,
      JSON.stringify({ miniMap: 'expanded', secondaryInfo: 'expanded' })
    );
    const store = createWorldHudStore();
    expect(store.getState().panels.miniMap).toBe('expanded');
    expect(store.getState().panels.secondaryInfo).toBe('hidden');
    window.localStorage.removeItem(HUD_PANELS_STORAGE_KEY);
  });

  it('clamps minimap zoom to the corridor readable range and isolates instances', () => {
    const a = createWorldHudStore();
    const b = createWorldHudStore();

    a.getState().adjustZoom(-50);
    expect(a.getState().map.zoom).toBe(2);
    expect(b.getState().map.zoom).toBe(4);

    a.getState().setDialog('specs');
    expect(a.getState().dialog).toBe('specs');
    expect(b.getState().dialog).toBeNull();
  });
});
