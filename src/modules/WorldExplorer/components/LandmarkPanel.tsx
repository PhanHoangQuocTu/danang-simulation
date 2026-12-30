'use client';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { useTranslations } from '@/hooks';
import type { messages } from '@/messages';
import type { DaNangLandmark, LandmarkCategory } from '@/worlds/danang';
import {
  canTeleportToLandmark,
  filterLandmarks,
  isCorridorLandmark,
  isInsideCoverage,
  landmarkDistanceMeters,
  sortLandmarksByDistance,
} from '../landmarks';
import { tourNarration } from '../tour';
import type { WorldExplorerModel } from '../hooks/useWorldExplorer';
import { getActiveTerrainProvider } from '../runtime/world';
import { HudBadge, HudButton } from './WorldHud';
import { Link2, MapPin, Search, X } from './Icons';

type CopyKey = keyof typeof messages.en.worldExplorer;

const categoryKeys: Record<LandmarkCategory, CopyKey> = {
  airport: 'landmarkCatAirport',
  beach: 'landmarkCatBeach',
  bridge: 'landmarkCatBridge',
  cinema: 'landmarkCatCinema',
  hospital: 'landmarkCatHospital',
  lake: 'landmarkCatLake',
  mall: 'landmarkCatMall',
  market: 'landmarkCatMarket',
  mountain: 'landmarkCatMountain',
  museum: 'landmarkCatMuseum',
  park: 'landmarkCatPark',
  peninsula: 'landmarkCatPeninsula',
  river: 'landmarkCatRiver',
  stadium: 'landmarkCatStadium',
  station: 'landmarkCatStation',
  university: 'landmarkCatUniversity',
  worship: 'landmarkCatWorship',
};

/**
 * Landmark search panel: diacritic-insensitive combobox over the real
 * OpenStreetMap landmark asset, plus the selected landmark's info card.
 * Selecting a result flies the character to a viewpoint near it (the
 * runtime handles animation, reduced-motion and cancellation).
 */
export function LandmarkPanel({ model: m }: { model: WorldExplorerModel }) {
  const { t, locale } = useTranslations('worldExplorer');
  const [query, setQuery] = useState('');
  const [highlighted, setHighlighted] = useState(0);
  // Feedback is keyed by landmark id so it never leaks onto the next
  // selection (tour stops change the card every few seconds).
  const [copyFeedback, setCopyFeedback] = useState<{ id: string; result: 'copied' | 'failed' } | null>(null);
  const listId = useId();
  const markersId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  // Nearest-first from where the player stood when the panel opened /
  // the query changed — not re-sorted every frame, so the highlight
  // never jumps under the cursor while walking.
  const snapshotRef = useRef(m.snapshot);
  snapshotRef.current = m.snapshot;
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-sort on open/query only, by design (see above)
  const results = useMemo(
    () => sortLandmarksByDistance(filterLandmarks(query), snapshotRef.current),
    [query, m.landmarkPanelOpen]
  );
  const selected = m.selectedLandmark;
  const isGeographic = getActiveTerrainProvider().metadata.isGeographic;

  useEffect(() => {
    if (m.landmarkPanelOpen) inputRef.current?.focus();
  }, [m.landmarkPanelOpen]);

  if (!m.landmarkPanelOpen && !selected) return null;

  const choose = (landmark: DaNangLandmark) => {
    m.selectLandmark(landmark);
    m.setLandmarkPanelOpen(false);
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!results.length) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setHighlighted((current) => (current + delta + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const landmark = results[highlighted];
      if (landmark) choose(landmark);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      m.setLandmarkPanelOpen(false);
    }
  };
  const selectedNarration = selected ? tourNarration(selected.id) : null;
  const categoryLabel = (landmark: DaNangLandmark) => {
    if (landmark.id === 'pho-di-bo-bach-dang') return t('landmarkCatPromenade');
    if (landmark.id === 'vtv8') return t('landmarkCatMedia');
    if (['hilton-da-nang', 'courtyard-by-marriott', 'green-plaza'].includes(landmark.id)) return t('landmarkCatHotel');
    return t(categoryKeys[landmark.category]);
  };
  const displayName = (landmark: DaNangLandmark) => (locale === 'vi' ? landmark.nameVi : landmark.nameEn);
  const secondaryName = (landmark: DaNangLandmark) => (locale === 'vi' ? landmark.nameEn : landmark.nameVi);

  return (
    <div className='world-landmarks' data-hud-interactive='true'>
      {m.landmarkPanelOpen && (
        <section className='ds-surface-card world-landmark-panel' aria-label={t('landmarks')}>
          <header className='world-panel-heading'>
            <strong>
              <Search />
              {t('landmarks')}
            </strong>
            <HudButton label={t('close')} onClick={() => m.setLandmarkPanelOpen(false)}>
              <X />
            </HudButton>
          </header>
          <label className='world-landmark-search-label' htmlFor={`${listId}-input`}>
            {t('landmarkSearchLabel')}
          </label>
          <p className='world-landmark-note'>{t('landmarkCorridorNote')}</p>
          <Input
            ref={inputRef}
            id={`${listId}-input`}
            className='ds-input world-landmark-input'
            type='text'
            role='combobox'
            aria-expanded='true'
            aria-controls={listId}
            aria-activedescendant={results[highlighted] ? `${listId}-${results[highlighted].id}` : undefined}
            aria-autocomplete='list'
            autoComplete='off'
            placeholder={t('landmarkSearchPlaceholder')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setHighlighted(0);
            }}
            onKeyDown={onKeyDown}
          />
          {results.length ? (
            <div className='world-landmark-list' id={listId} role='listbox' aria-label={t('landmarks')}>
              {results.map((landmark, index) => (
                // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/useFocusableInteractive: ARIA combobox pattern — the input owns focus via aria-activedescendant, keyboard selection is arrows + Enter on the input
                <div
                  key={landmark.id}
                  id={`${listId}-${landmark.id}`}
                  role='option'
                  aria-selected={index === highlighted}
                  className={`world-landmark-option ${index === highlighted ? 'world-landmark-highlighted' : ''}`}
                  onMouseEnter={() => setHighlighted(index)}
                  onClick={() => choose(landmark)}
                >
                  <MapPin />
                  <span className='world-landmark-option-text'>
                    <strong title={displayName(landmark)}>{displayName(landmark)}</strong>
                    <small>
                      {categoryLabel(landmark)} · {secondaryName(landmark)}
                    </small>
                  </span>
                  {landmarkDistanceMeters(landmark, m.snapshot) !== null && (
                    <HudBadge tone='success' className='world-landmark-badge world-inside'>
                      {t('landmarkDistance', {
                        distance: String(Math.round(landmarkDistanceMeters(landmark, m.snapshot)!)),
                      })}
                    </HudBadge>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className='world-landmark-empty' role='status'>
              {t('landmarkNoResults')}
            </p>
          )}
          <Separator className='world-separator' />
          <label className='world-landmark-markers-toggle' htmlFor={markersId}>
            <Checkbox
              id={markersId}
              checked={m.landmarkMarkersVisible}
              onCheckedChange={(checked) => m.setLandmarkMarkersVisible(checked === true)}
            />
            {t('landmarkMarkers')}
          </label>
          <p className='world-landmark-attribution'>{t('landmarkAttribution')}</p>
        </section>
      )}
      {selected && (
        <section className='ds-surface-card world-landmark-card' aria-label={displayName(selected)}>
          <header className='world-panel-heading'>
            <strong>
              <MapPin />
              {displayName(selected)}
            </strong>
            <HudButton label={t('close')} onClick={m.clearLandmark}>
              <X />
            </HudButton>
          </header>
          <p className='world-landmark-card-meta'>
            {categoryLabel(selected)} · {secondaryName(selected)}
          </p>
          {selectedNarration && (
            <p className='world-landmark-narration'>{locale === 'vi' ? selectedNarration.vi : selectedNarration.en}</p>
          )}
          <p className='world-landmark-card-meta'>
            {t('landmarkCoordinates', {
              lat: selected.latitudeDeg.toFixed(6),
              lon: selected.longitudeDeg.toFixed(6),
            })}
          </p>
          <p className='world-landmark-card-meta'>
            {t('landmarkSource', { type: selected.osmType, id: String(selected.osmId) })} · {t('landmarkAttribution')}
          </p>
          {m.snapshot?.flying && (
            <p className='world-landmark-note' role='status'>
              {t('landmarkFlying')}
            </p>
          )}
          {!isCorridorLandmark(selected) ? (
            <p className='world-landmark-note' role='alert'>
              {t('landmarkHiddenPhase')}
            </p>
          ) : (
            <>
              {!isGeographic && <p className='world-landmark-note'>{t('landmarkSyntheticNote')}</p>}
              {isGeographic && !isInsideCoverage(selected) && (
                <p className='world-landmark-note'>{t('landmarkOutsideNote')}</p>
              )}
              {isGeographic && !canTeleportToLandmark(selected) && (
                <p className='world-landmark-note' role='alert'>
                  {t('landmarkNoTeleport')}
                </p>
              )}
            </>
          )}
          {m.selectedFlyTarget?.clamped && (
            <p className='world-landmark-note'>
              {t('landmarkClampedNote', { distance: String(Math.round(m.selectedFlyTarget.distanceToLandmarkMeters)) })}
            </p>
          )}
          <div className='world-landmark-actions'>
            <HudButton
              label={t('landmarkCopyLink')}
              onClick={() => {
                void m
                  .copyLandmarkLink(selected)
                  .then((ok) => setCopyFeedback({ id: selected.id, result: ok ? 'copied' : 'failed' }));
              }}
            >
              <Link2 />
              {t('landmarkCopyLink')}
            </HudButton>
          </div>
          {copyFeedback?.id === selected.id && (
            <p className='world-landmark-note' role='status' aria-live='polite'>
              {t(copyFeedback.result === 'copied' ? 'landmarkLinkCopied' : 'landmarkLinkCopyFailed')}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
