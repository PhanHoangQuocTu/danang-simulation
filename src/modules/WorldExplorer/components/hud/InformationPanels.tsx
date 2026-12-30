'use client';
import { useId, useMemo } from 'react';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import type { messages } from '@/messages';
import { DANANG_GEO_REFERENCE, danangSourceRegistry, getRealDataLoadState } from '@/worlds/danang';
import { runSystemDiagnosticsSuite } from '../../diagnostics';
import { runGeospatialDiagnosticsSuite } from '../../geospatial-diagnostics';
import { runGisDiagnosticsSuite } from '../../gis-diagnostics';
import { useGeoTelemetry } from '../../hooks/useGeoTelemetry';
import type { WorldExplorerModel } from '../../hooks/useWorldExplorer';
import { getActiveGisLayer, getActiveGisMode, getActiveTerrainProvider } from '../../runtime/world';
import { runTerrainDiagnosticsSuite } from '../../terrain-diagnostics';
import { ChevronUp, X } from '../Icons';
import { ImageryInspector } from '../ImageryInspector';
import { HudBadge, HudButton } from './HudPrimitives';

type CopyKey = keyof typeof messages.en.worldExplorer;
const sourceReadiness = danangSourceRegistry.getReadinessSummary();
const sourceCatalog = danangSourceRegistry.listSources();
const sourceStatusKeys = {
  candidate: 'sourceCandidate',
  'metadata-verified': 'sourceMetadataVerified',
  'approved-for-ingestion': 'sourceApproved',
  ingested: 'sourceIngested',
  blocked: 'sourceBlocked',
  rejected: 'sourceRejected',
} as const;

export function InformationPanels({ model: m }: { model: WorldExplorerModel }) {
  const { t } = m;
  const focusTestId = useId();
  const s = m.snapshot;
  const diagnostics = useMemo(() => runSystemDiagnosticsSuite(), []);
  const geoDiagnostics = useMemo(() => runGeospatialDiagnosticsSuite(), []);
  const activeTerrainProvider = getActiveTerrainProvider();
  const terrainDiagnostics = useMemo(() => runTerrainDiagnosticsSuite(activeTerrainProvider), [activeTerrainProvider]);
  const activeGisLayer = getActiveGisLayer();
  const activeGisMode = getActiveGisMode();
  const realDataLoadState = getRealDataLoadState();
  const gisDiagnostics = useMemo(
    () => runGisDiagnosticsSuite(activeGisLayer, activeGisMode, realDataLoadState),
    [activeGisLayer, activeGisMode, realDataLoadState]
  );
  const checksPassed = [...diagnostics, ...geoDiagnostics, ...terrainDiagnostics, ...gisDiagnostics].filter(
    (check) => check.passed
  ).length;
  const checksTotal = diagnostics.length + geoDiagnostics.length + terrainDiagnostics.length + gisDiagnostics.length;
  const environment = m.panels.environmentPanel;
  const debug = m.panels.secondaryInfo;
  const geo = useGeoTelemetry(s, debug === 'expanded');
  const set = (panel: 'environmentPanel' | 'secondaryInfo', value: 'expanded' | 'compact' | 'hidden') =>
    m.setPanels((current) => ({ ...current, [panel]: value }));
  return (
    <>
      {environment === 'compact' && (
        <div className='world-chips world-env-chips' data-hud-interactive='true'>
          <HudButton expanded={false} onClick={() => set('environmentPanel', 'expanded')}>
            {t('elevation')}: {s?.surface.toFixed(2) ?? '0.00'} m
          </HudButton>
          <HudButton expanded={false} onClick={() => set('environmentPanel', 'expanded')}>
            {t('solarAltitude')}: {m.solar.altitudeDeg.toFixed(1)}°
          </HudButton>
          <HudButton label={t('hide', { panel: t('environment') })} onClick={() => set('environmentPanel', 'hidden')}>
            <X />
          </HudButton>
        </div>
      )}
      {environment === 'expanded' && (
        <section className='ds-surface-card world-environment' data-hud-interactive='true'>
          <header className='world-panel-heading'>
            <strong>{t('environmentTitle')}</strong>
            <HudButton
              expanded
              label={t('collapse', { panel: t('environment') })}
              onClick={() => set('environmentPanel', 'compact')}
            >
              <ChevronUp />
            </HudButton>
            <HudButton label={t('hide', { panel: t('environment') })} onClick={() => set('environmentPanel', 'hidden')}>
              <X />
            </HudButton>
          </header>
          <dl className='world-metrics'>
            <div>
              <dt>{t('position')}</dt>
              <dd>
                {s?.x.toFixed(2)}, {s?.z.toFixed(2)}
              </dd>
            </div>
            <div>
              <dt>{t('elevation')}</dt>
              <dd>{s?.surface.toFixed(2)} m</dd>
            </div>
            <div>
              <dt>{t('solarAltitude')}</dt>
              <dd>
                {m.solar.altitudeDeg.toFixed(1)}° / {m.solar.azimuthDeg.toFixed(1)}°
              </dd>
            </div>
            <div>
              <dt>{t('camera')}</dt>
              <dd>{s?.cameraDistance.toFixed(2)} m</dd>
            </div>
          </dl>
          <small>{t(activeTerrainProvider.metadata.isGeographic ? 'realTerrainNote' : 'synthetic')}</small>
        </section>
      )}
      {debug !== 'hidden' && (
        <section className={`world-debug ${debug === 'expanded' ? 'ds-surface-card' : ''}`} data-hud-interactive='true'>
          {debug === 'compact' ? (
            <div className='world-chips'>
              <HudButton expanded={false} onClick={() => set('secondaryInfo', 'expanded')}>
                {t('fps')}: {s?.perf.fps ?? '--'}
              </HudButton>
              <HudButton expanded={false} onClick={() => set('secondaryInfo', 'expanded')}>
                {t('frameShort')}: {s?.perf.avgFrameTimeMs.toFixed(1) ?? '--'} ms
              </HudButton>
              <HudButton expanded={false} onClick={() => set('secondaryInfo', 'expanded')}>
                {t('checks')}: {checksPassed}/{checksTotal}
              </HudButton>
              <HudButton label={t('hide', { panel: t('debug') })} onClick={() => set('secondaryInfo', 'hidden')}>
                <X />
              </HudButton>
            </div>
          ) : (
            <>
              <header className='world-panel-heading'>
                <strong>{t('debugTitle')}</strong>
                <HudButton
                  expanded
                  label={t('collapse', { panel: t('debug') })}
                  onClick={() => set('secondaryInfo', 'compact')}
                >
                  <ChevronUp />
                </HudButton>
                <HudButton label={t('hide', { panel: t('debug') })} onClick={() => set('secondaryInfo', 'hidden')}>
                  <X />
                </HudButton>
              </header>
              <dl className='world-metrics'>
                <div>
                  <dt>{t('frame')}</dt>
                  <dd>
                    {s?.perf.avgFrameTimeMs.toFixed(1)} / {s?.perf.p95FrameTimeMs.toFixed(1)} ms
                  </dd>
                </div>
                <div>
                  <dt>{t('draws')}</dt>
                  <dd>
                    {s?.perf.drawCalls} / {s?.perf.triangles}
                  </dd>
                </div>
                <div>
                  <dt>{t('resources')}</dt>
                  <dd>
                    {s?.perf.geometriesCount} / {s?.perf.texturesCount}
                  </dd>
                </div>
                <div>
                  <dt>{t('quality')}</dt>
                  <dd>
                    {t(s?.perf.adaptiveQualityTier ?? 'ultra')} / {s?.perf.pixelRatioActive.toFixed(2)}
                  </dd>
                </div>
              </dl>
              <Separator className='world-separator' />
              <div data-testid='geo-telemetry'>
                <strong>{t('geoReference')}</strong>
                <p>{t('geoConvention')}</p>
                <p>{t('geoHeightAssumption')}</p>
                <p className='world-amber'>{t('geoWarning')}</p>
                {geo && (
                  <dl className='world-metrics'>
                    <div>
                      <dt>{t('geoLatitude')}</dt>
                      <dd>{geo.coordinate.latitudeDeg.toFixed(7)}°</dd>
                    </div>
                    <div>
                      <dt>{t('geoLongitude')}</dt>
                      <dd>{geo.coordinate.longitudeDeg.toFixed(7)}°</dd>
                    </div>
                    <div>
                      <dt>{t('geoHeight')}</dt>
                      <dd>{geo.coordinate.ellipsoidalHeightMeters.toFixed(3)} m</dd>
                    </div>
                    <div>
                      <dt>{t('geoHeading')}</dt>
                      <dd>{geo.headingDeg.toFixed(1)}°</dd>
                    </div>
                  </dl>
                )}
              </div>
              <ImageryInspector registry={danangSourceRegistry} reference={DANANG_GEO_REFERENCE.reference} />
              <details>
                <summary>
                  {t('geoDiagnostics')}: {geoDiagnostics.filter((check) => check.passed).length}/{geoDiagnostics.length}
                </summary>
                <ul className='world-diagnostics'>
                  {geoDiagnostics.map((check, index) => (
                    <li key={check.id} title={check.details}>
                      <span>
                        {check.id}: {t(`geoDiag${index + 1}` as CopyKey)}
                      </span>
                      <HudBadge tone={check.passed ? 'success' : 'warning'}>
                        {t(check.passed ? 'passed' : 'failed')}
                      </HudBadge>
                    </li>
                  ))}
                </ul>
              </details>
              <details>
                <summary>
                  {t('terrainDiagnostics')}: {terrainDiagnostics.filter((check) => check.passed).length}/
                  {terrainDiagnostics.length}
                </summary>
                <ul className='world-diagnostics'>
                  {terrainDiagnostics.map((check, index) => (
                    <li key={check.id} title={check.details}>
                      <span>
                        {check.id}: {t(`terrainDiag${index + 1}` as CopyKey)}
                      </span>
                      <HudBadge tone={check.passed ? 'success' : 'warning'}>
                        {t(check.passed ? 'passed' : 'failed')}
                      </HudBadge>
                    </li>
                  ))}
                </ul>
              </details>
              <details>
                <summary>
                  {t('gisDiagnostics')}: {gisDiagnostics.filter((check) => check.passed).length}/{gisDiagnostics.length}
                </summary>
                <ul className='world-diagnostics'>
                  {gisDiagnostics.map((check, index) => (
                    <li key={check.id} title={check.details}>
                      <span>
                        {check.id}: {t(`gisDiag${index + 1}` as CopyKey)}
                      </span>
                      <HudBadge tone={check.passed ? 'success' : 'warning'}>
                        {t(check.passed ? 'passed' : 'failed')}
                      </HudBadge>
                    </li>
                  ))}
                </ul>
              </details>
              <details data-testid='source-registry'>
                <summary>{t('dataSources')}</summary>
                <p>{t('sourceSummary', sourceReadiness)}</p>
                <p className='world-amber'>{t('sourceNotLoaded')}</p>
                <ul>
                  {sourceCatalog.map((source) => (
                    <li key={source.id}>
                      <a href={source.officialUrl} target='_blank' rel='noreferrer'>
                        {source.provider}
                      </a>
                      <p>
                        {t('sourceEntry', {
                          id: source.id,
                          status: t(sourceStatusKeys[source.reviewStatus]),
                          crs: source.horizontalCrs ?? t('sourceUnknown'),
                          license: source.rights.licenseId ?? t('sourceUnknown'),
                        })}
                      </p>
                    </li>
                  ))}
                </ul>
              </details>
              <h3>{t('diagnostics')}</h3>
              <ul className='world-diagnostics'>
                {diagnostics.map((check, index) => (
                  <li key={check.id}>
                    <span>
                      {check.id}: {t(`diag${index + 1}` as CopyKey)}
                    </span>
                    <HudBadge tone={check.passed ? 'success' : 'warning'}>
                      {t(check.passed ? 'passed' : 'failed')}
                    </HudBadge>
                  </li>
                ))}
              </ul>
              <label className='world-focus-test' htmlFor={focusTestId}>
                {t('focusTest')}
                <Input id={focusTestId} className='ds-input' placeholder={t('focusPlaceholder')} />
              </label>
            </>
          )}
        </section>
      )}
    </>
  );
}
