import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '@/messages';
import { useWorldExplorer } from '../hooks/useWorldExplorer';
import type { WorldBindings } from '../runtime/world';

const mocks = vi.hoisted(() => ({ create: vi.fn(), fetch: vi.fn(), loadRealData: vi.fn(), setLoadState: vi.fn() }));
vi.mock('@/hooks', async () => await import('@/hooks/useTranslations'));
vi.mock('../runtime/world', () => ({ createWorldRuntime: mocks.create }));
vi.mock('@/integrations/weather/client', () => ({ fetchWeather: mocks.fetch }));
vi.mock('@/worlds/danang/data-assets', () => ({
  loadDanangRealData: mocks.loadRealData,
  setRealDataLoadState: mocks.setLoadState,
}));

function Harness() {
  const model = useWorldExplorer();
  return (
    <>
      <canvas ref={model.canvas} key={model.generation} />
      <canvas ref={model.mapCanvas} />
      <div ref={model.marker} />
      <div ref={model.cone} />
      <span ref={model.edge} />
      <output>{model.status}</output>
      <div data-testid='real-data-state'>{model.realDataState}</div>
      <div data-testid='env-mode'>{model.panels.environmentPanel}</div>
      <div data-testid='dialog-open'>{String(model.dialog !== null)}</div>
      <button type='button' onClick={model.retry}>
        Retry
      </button>
      <button type='button' onClick={() => model.setMap({ zoom: 2, follow: true })}>
        Map
      </button>
      <button type='button' onClick={() => model.setDialog('specs')}>
        Dialog
      </button>
    </>
  );
}
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale='en' messages={messages.en}>
    {children}
  </NextIntlClientProvider>
);
function instance() {
  return {
    dispose: vi.fn(),
    setMap: vi.fn(),
    setWeather: vi.fn(),
    setBlocked: vi.fn(),
    setLandmarksVisible: vi.fn(),
    setSelectedLandmark: vi.fn(),
    flyTo: vi.fn(),
    joystick: vi.fn(),
    action: vi.fn(),
    interact: vi.fn(),
    reset: vi.fn(),
  };
}
beforeEach(() => {
  mocks.create.mockReset();
  mocks.fetch.mockReset();
  mocks.loadRealData.mockReset();
  mocks.setLoadState.mockReset();
  window.history.replaceState(null, '', '/');
  mocks.fetch.mockRejectedValue(new Error('offline'));
  // Default entry loads DEM+GIS chunks before starting (2026-12-28).
  mocks.loadRealData.mockResolvedValue({ demGrid: { fake: 'dem' }, gis: { fake: 'gis' } });
});
describe('runtime retry lifecycle', () => {
  it('IMG-49 consumes a cooldown rejection without toggling Env', async () => {
    const runtime = instance();
    runtime.interact.mockReturnValue({ status: 'rejected', reason: 'cooldown' });
    mocks.create.mockImplementation((bindings: WorldBindings) => {
      bindings.status('ready');
      return runtime;
    });
    render(<Harness />, { wrapper });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('ready'));
    const before = screen.getByTestId('env-mode').textContent;
    act(() => (mocks.create.mock.calls[0][0] as WorldBindings).command('interact'));
    expect(screen.getByTestId('env-mode')).toHaveTextContent(before!);
    expect(screen.getByTestId('dialog-open')).toHaveTextContent('false');
    act(() => (mocks.create.mock.calls[0][0] as WorldBindings).command('environment'));
    expect(screen.getByTestId('env-mode').textContent).not.toBe(before);
  });
  it('creates one runtime under Strict Mode: the disposed mount never starts after the async load', async () => {
    const lifetimes: ReturnType<typeof instance>[] = [];
    mocks.create.mockImplementation((bindings: WorldBindings) => {
      const runtime = instance();
      lifetimes.push(runtime);
      bindings.status('ready');
      return runtime;
    });
    render(<Harness />, { wrapper, reactStrictMode: true });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('ready'));
    // The first Strict Mode mount is cleaned up while the DEM+GIS
    // chunks load, so its start() is suppressed; only the live mount
    // creates a runtime, and it is not disposed.
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(lifetimes[0].dispose).not.toHaveBeenCalled();
  });
  it('retries failed initialization and disposes the replacement on unmount', async () => {
    const replacement = instance();
    mocks.create.mockImplementationOnce(() => {
      throw new Error('WebGL unavailable');
    });
    mocks.create.mockImplementationOnce((bindings: WorldBindings) => {
      bindings.status('ready');
      return replacement;
    });
    const view = render(<Harness />, { wrapper });
    await screen.findByText('unsupported');
    fireEvent.click(screen.getByText('Retry'));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('ready'));
    expect(mocks.create.mock.calls[0][0].canvas).not.toBe(mocks.create.mock.calls[1][0].canvas);
    view.unmount();
    expect(replacement.dispose).toHaveBeenCalledTimes(1);
  });

  it('never fetches real-data assets for the explicit synthetic opt-out', async () => {
    window.history.replaceState(null, '', '/?terrain=synthetic');
    mocks.create.mockImplementation((bindings: WorldBindings) => {
      bindings.status('ready');
      return instance();
    });
    render(<Harness />, { wrapper });
    await screen.findByText('ready');
    expect(mocks.loadRealData).not.toHaveBeenCalled();
    expect(screen.getByTestId('real-data-state')).toHaveTextContent('not-requested');
    expect(mocks.create.mock.calls[0][1]).toMatchObject({ terrainMode: 'synthetic', demGrid: null, gisData: null });
  });

  it('loads DEM+GIS chunks before starting the runtime on the default entry', async () => {
    window.history.replaceState(null, '', '/');
    let resolveLoad: (value: unknown) => void = () => undefined;
    mocks.loadRealData.mockReturnValue(
      new Promise((resolve) => {
        resolveLoad = resolve;
      })
    );
    mocks.create.mockImplementation((bindings: WorldBindings) => {
      bindings.status('ready');
      return instance();
    });
    render(<Harness />, { wrapper });
    expect(screen.getByTestId('real-data-state')).toHaveTextContent('loading');
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.loadRealData).toHaveBeenCalledWith({ dem: true, gis: true });
    await act(async () => {
      resolveLoad({ demGrid: { fake: 'dem' }, gis: { fake: 'gis' } });
    });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('ready'));
    expect(screen.getByTestId('real-data-state')).toHaveTextContent('ready');
    expect(mocks.create.mock.calls[0][1]).toMatchObject({
      terrainMode: 'dem-pilot',
      gisMode: 'real',
      demGrid: { fake: 'dem' },
      gisData: { fake: 'gis' },
    });
  });

  it('falls back to the synthetic world with an error state when the chunk load fails, then retries', async () => {
    window.history.replaceState(null, '', '/?terrain=dem&gis=real');
    mocks.loadRealData.mockRejectedValueOnce(new Error('chunk fetch failed'));
    mocks.create.mockImplementation((bindings: WorldBindings) => {
      bindings.status('ready');
      return instance();
    });
    render(<Harness />, { wrapper });
    await waitFor(() => expect(screen.getByTestId('real-data-state')).toHaveTextContent('error'));
    // Synthetic fallback still starts (demGrid/gisData null) — no dead page.
    expect(mocks.create.mock.calls[0][1]).toMatchObject({ demGrid: null, gisData: null });
    mocks.loadRealData.mockResolvedValueOnce({ demGrid: { fake: 'dem' }, gis: { fake: 'gis' } });
    fireEvent.click(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByTestId('real-data-state')).toHaveTextContent('ready'));
    expect(mocks.loadRealData).toHaveBeenCalledTimes(2);
    expect(mocks.create.mock.calls.at(-1)?.[1]).toMatchObject({ demGrid: { fake: 'dem' } });
  });

  it('disposes a lost runtime before rebuilding and reapplies map, weather and dialog state', async () => {
    const first = instance();
    const second = instance();
    const observation = { temperature: 28, fetchedAtTimestampMs: Date.now(), apiObservationTimestampMs: Date.now() };
    mocks.fetch.mockResolvedValue(observation);
    mocks.create.mockImplementationOnce((bindings: WorldBindings) => {
      bindings.status('ready');
      return first;
    });
    mocks.create.mockImplementationOnce((bindings: WorldBindings) => {
      expect(first.dispose).toHaveBeenCalledTimes(1);
      bindings.status('ready');
      return second;
    });
    render(<Harness />, { wrapper });
    await waitFor(() =>
      expect(first.setWeather).toHaveBeenLastCalledWith(expect.objectContaining({ temperature: 28 }))
    );
    fireEvent.click(screen.getByText('Map'));
    fireEvent.click(screen.getByText('Dialog'));
    act(() => (mocks.create.mock.calls[0][0] as WorldBindings).status('context-lost'));
    fireEvent.click(screen.getByText('Retry'));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
    expect(second.setMap).toHaveBeenLastCalledWith(2, true);
    expect(second.setBlocked).toHaveBeenLastCalledWith(true);
    expect(second.setWeather).toHaveBeenLastCalledWith(expect.objectContaining({ temperature: 28 }));
    act(() => (mocks.create.mock.calls[0][0] as WorldBindings).status('error'));
    expect(screen.getByRole('status')).toHaveTextContent('ready');
  });
});
