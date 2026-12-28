import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { useTranslations } from '@/hooks';
import { DANANG_LANDMARKS, type DaNangLandmark } from '@/worlds/danang/data/danang-landmarks';
import type { WorldExplorerModel } from '../hooks/useWorldExplorer';
import type { FlyTarget } from '../landmarks';
import { LandmarkPanel } from './LandmarkPanel';
import '@/styles/world-explorer.css';

function Preview({ variant = 'search' }: { variant?: 'search' | 'selected' }) {
  const { t } = useTranslations('worldExplorer');
  const [open, setOpen] = useState(variant === 'search');
  const [selected, setSelected] = useState<DaNangLandmark | null>(
    variant === 'selected' ? (DANANG_LANDMARKS.find((entry) => entry.id === 'cau-rong') ?? null) : null
  );
  const [markersVisible, setMarkersVisible] = useState(true);
  const flyTarget: FlyTarget | null = selected
    ? {
        x: 60,
        z: -20,
        cameraYaw: 1.2,
        clamped: true,
        distanceToLandmarkMeters: 2740,
        cameraDistanceMeters: 16,
        cameraPitchRadians: 0.42,
      }
    : null;
  const model = {
    t,
    landmarkPanelOpen: open,
    setLandmarkPanelOpen: setOpen,
    selectedLandmark: selected,
    selectedFlyTarget: flyTarget,
    selectLandmark: (landmark: DaNangLandmark) => {
      setSelected(landmark);
      setOpen(false);
    },
    clearLandmark: () => setSelected(null),
    copyLandmarkLink: async () => true,
    landmarkMarkersVisible: markersVisible,
    setLandmarkMarkersVisible: setMarkersVisible,
    snapshot: null,
  } as unknown as WorldExplorerModel;
  return (
    <div className='world-explorer world-root'>
      <div className='world-hud'>
        <div className='world-top-left'>
          <LandmarkPanel model={model} />
        </div>
      </div>
    </div>
  );
}

const meta = {
  title: 'Modules/WorldExplorer/LandmarkPanel',
  component: Preview,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Preview>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Search: Story = {};
export const SelectedOutsidePilot: Story = { args: { variant: 'selected' } };
