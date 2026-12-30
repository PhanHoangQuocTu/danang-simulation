'use client';
import { useRef } from 'react';
import type { ReactNode } from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { Dialog, DialogPortal, DialogTitle } from '@/components/ui/dialog';
import { useTranslations } from '@/hooks';
import type { WorldExplorerModel } from '../../hooks/useWorldExplorer';
import { Cloud, CloudFog, CloudLightning, CloudRain, Moon, Sun, X } from '../Icons';

export function HudButton({
  children,
  onClick,
  label,
  active,
  expanded,
  disabled = false,
}: {
  children: ReactNode;
  onClick(): void;
  label?: string;
  active?: boolean;
  expanded?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type='button'
      className={`ds-btn world-button ${active ? 'world-active' : ''}`}
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      aria-expanded={expanded}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

export function WeatherIcon({ model }: { model: WorldExplorerModel }) {
  const { weather, solar } = model;
  if (!weather) return <Cloud className='world-weather-icon world-muted' />;
  if (weather.mapped.category === 'thunderstorm') return <CloudLightning className='world-weather-icon world-amber' />;
  if (['rain', 'heavy-rain', 'showers', 'drizzle', 'snow'].includes(weather.mapped.category))
    return <CloudRain className='world-weather-icon world-sky' />;
  if (weather.mapped.category === 'fog') return <CloudFog className='world-weather-icon' />;
  if (['clear', 'mainly-clear'].includes(weather.mapped.category))
    return solar.phase === 'NIGHT' ? (
      <Moon className='world-weather-icon' />
    ) : (
      <Sun className='world-weather-icon world-amber' />
    );
  return <Cloud className='world-weather-icon world-sky' />;
}

export function WorldDialog({
  title,
  children,
  onClose,
  container,
}: {
  title: string;
  children: ReactNode;
  onClose(): void;
  container?: HTMLElement | null;
}) {
  const { t } = useTranslations('worldExplorer');
  const returnFocus = useRef(
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal container={container}>
        <DialogPrimitive.Overlay className='world-dialog-overlay' />
        <DialogPrimitive.Content
          className='world-explorer world-dialog ds-surface-card'
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (returnFocus.current?.isConnected) returnFocus.current.focus();
            else container?.querySelector('canvas')?.focus();
          }}
        >
          <header className='world-panel-heading'>
            <DialogTitle>{title}</DialogTitle>
            <HudButton label={t('close')} onClick={onClose}>
              <X />
            </HudButton>
          </header>
          {children}
          <footer className='world-dialog-footer'>
            <HudButton onClick={onClose}>{t('close')}</HudButton>
          </footer>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
