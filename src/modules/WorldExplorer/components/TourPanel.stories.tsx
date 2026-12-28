import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { useTranslations } from '@/hooks';
import type { WorldExplorerModel } from '../hooks/useWorldExplorer';
import { tourRouteLandmarks, type TourState } from '../tour';
import { TourPanel } from './TourPanel';
import '@/styles/world-explorer.css';

function Preview({ variant = 'playing' }: { variant?: 'playing' | 'paused' | 'finished' }) {
  const { t } = useTranslations('worldExplorer');
  const [tour, setTour] = useState<TourState>(
    variant === 'finished'
      ? { status: 'finished', index: 9, phase: 'dwelling' }
      : { status: variant, index: 2, phase: 'dwelling' }
  );
  const noop = () => undefined;
  const model = {
    t,
    tour,
    tourRoute: tourRouteLandmarks(),
    startTour: noop,
    pauseTour: () => setTour((current) => ({ ...current, status: 'paused' })),
    resumeTour: () => setTour((current) => ({ ...current, status: 'playing' })),
    nextTourStop: () => setTour((current) => ({ ...current, index: Math.min(9, current.index + 1) })),
    prevTourStop: () => setTour((current) => ({ ...current, index: Math.max(0, current.index - 1) })),
    stopTour: () => setTour({ status: 'idle', index: -1, phase: 'flying' }),
  } as unknown as WorldExplorerModel;
  return (
    <div className='world-explorer world-root'>
      <div className='world-hud'>
        <div className='world-top-left'>
          <TourPanel model={model} />
        </div>
      </div>
    </div>
  );
}

const meta = {
  title: 'Modules/WorldExplorer/TourPanel',
  component: Preview,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Preview>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Playing: Story = {};
export const Paused: Story = { args: { variant: 'paused' } };
export const Finished: Story = { args: { variant: 'finished' } };
