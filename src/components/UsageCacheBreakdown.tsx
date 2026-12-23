import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import { useI18n } from '../i18n';
import { usePrivacyMask } from '../privacy';
import type { UsageCacheBackend, UsageOverview } from '../services/usage';
import { formatUsageNumber } from '../services/usageNumber';
import { SegmentedControl } from './SegmentedControl';
import './UsageCacheBreakdown.css';

const clampPercent = (ratio: number) => {
  if (!Number.isFinite(ratio) || ratio <= 0) return 0;
  return Math.min(100, Math.max(0, ratio * 100));
};

function CacheStackedTrack({
  hitRate,
  writeRate,
  benchmarkPercent,
  compact = false,
}: {
  hitRate: number;
  writeRate: number;
  benchmarkPercent: number | null;
  compact?: boolean;
}) {
  const readPct = clampPercent(hitRate);
  const rawWritePct = clampPercent(writeRate);
  // Keep read + write visually bounded within 100% of the input bar.
  const writePct = Math.min(Math.max(0, 100 - readPct), rawWritePct);
  const hasBoth = readPct > 0 && writePct > 0;

  return (
    <span className={`usage-cache-track${compact ? ' is-compact' : ''}`} aria-hidden="true">
      <span className="usage-cache-track-segments">
        {readPct > 0 ? (
          <span
            className="usage-cache-seg-read"
            style={{ width: `${readPct}%` }}
          />
        ) : null}
        {hasBoth ? <span className="usage-cache-seg-gap" /> : null}
        {writePct > 0 ? (
          <span
            className="usage-cache-seg-write"
            style={{ width: `${writePct}%` }}
          />
        ) : null}
      </span>
      {benchmarkPercent !== null && benchmarkPercent > 0 && benchmarkPercent < 100 ? (
        <span
          className="usage-cache-benchmark"
          style={{ left: `${benchmarkPercent}%` }}
        />
      ) : null}
    </span>
  );
}

type CacheHitStatCardProps = {
  overview: UsageOverview;
  label: string;
  value: string;
  metaTitle: string;
  activeBackendKey?: string;
  onSelectBackend?: (key: string) => void;
};

export function CacheHitStatCard({
  overview,
  label,
  value,
  metaTitle,
  activeBackendKey = '',
  onSelectBackend,
}: CacheHitStatCardProps) {
  const { t, locale, formatNumber } = useI18n();
  const privacy = usePrivacyMask();
  const popoverId = useId();
  const cardRef = useRef<HTMLElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null);

  const backends = overview.cacheBackends ?? [];
  const interactive = backends.length > 0;
  const overallPercent = clampPercent(overview.cacheHitRate);
  const isFilteredToBackend = Boolean(activeBackendKey);
  const showBenchmark = backends.length > 1 && !isFilteredToBackend;
  const formatRate = (pct: number) =>
    `${formatNumber(pct, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    if (pinned) return;
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 150);
  };

  const updatePosition = () => {
    const card = cardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const width = Math.min(368, Math.max(288, window.innerWidth - 24));
    const preferredLeft = rect.right - width;
    const left = Math.max(12, Math.min(window.innerWidth - width - 12, preferredLeft));
    const estimatedHeight = Math.min(470, 128 + Math.min(backends.length, 6) * 56);
    const fitsBelow = rect.bottom + 8 + estimatedHeight <= window.innerHeight - 12;
    const top = fitsBelow
      ? rect.bottom + 8
      : Math.max(12, rect.top - estimatedHeight - 8);
    setCoords({ top, left, width });
  };

  useLayoutEffect(() => {
    if (!open || !interactive) return;
    updatePosition();
    const handleReposition = () => updatePosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, interactive, backends.length]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPinned(false);
        setOpen(false);
        cardRef.current?.focus();
      }
    };
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (cardRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setPinned(false);
      setOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [open]);

  useEffect(() => () => clearCloseTimer(), []);

  const handleCardKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!interactive) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      clearCloseTimer();
      setOpen((prev) => {
        const next = !prev;
        setPinned(next);
        return next;
      });
    }
  };

  const handlePickBackend = (key: string) => {
    if (!onSelectBackend) return;
    const next = activeBackendKey === key ? '' : key;
    onSelectBackend(next);
    setPinned(false);
    setOpen(false);
  };

  return (
    <>
      <article
        ref={cardRef}
        className={`panel usage-stat-card tone-cache${interactive ? ' is-cache-interactive' : ''}${open ? ' is-popover-open' : ''}`}
        title={interactive ? undefined : metaTitle}
        tabIndex={interactive ? 0 : undefined}
        role={interactive ? 'button' : undefined}
        aria-expanded={interactive ? open : undefined}
        aria-controls={interactive && open ? popoverId : undefined}
        aria-haspopup={interactive ? 'dialog' : undefined}
        onMouseEnter={() => {
          if (!interactive) return;
          clearCloseTimer();
          setOpen(true);
        }}
        onMouseLeave={scheduleClose}
        onClick={() => {
          if (!interactive) return;
          clearCloseTimer();
          if (pinned && open) {
            setPinned(false);
            setOpen(false);
          } else {
            setPinned(true);
            setOpen(true);
          }
        }}
        onKeyDown={handleCardKeyDown}
      >
        <span className="usage-stat-card-label">
          <span>{label}</span>
          {backends.length > 1 || isFilteredToBackend ? (
            <ChevronDown size={12} className="usage-cache-card-chevron" aria-hidden="true" />
          ) : null}
        </span>
        <strong className="usage-stat-card-value">{value}</strong>
      </article>

      {open && interactive && coords
        ? createPortal(
            <div
              ref={popoverRef}
              id={popoverId}
              role="dialog"
              aria-label={t('usage.cache.breakdownTitle')}
              className="usage-cache-popover"
              data-theme-surface="overlay"
              style={{ top: `${coords.top}px`, left: `${coords.left}px`, width: `${coords.width}px` } as CSSProperties}
              onMouseEnter={clearCloseTimer}
              onMouseLeave={scheduleClose}
            >
              <header className="usage-cache-popover-header">
                <div className="usage-cache-popover-title">
                  <strong>{t('usage.cache.breakdownTitle')}</strong>
                  <span>{t('usage.cache.backendCount', { count: backends.length })}</span>
                </div>
                <div className="usage-cache-popover-overall">
                  {isFilteredToBackend && onSelectBackend ? (
                    <button
                      type="button"
                      className="secondary-button tiny-button usage-cache-reset-chip"
                      onClick={() => handlePickBackend('')}
                    >
                      <RotateCcw size={11} aria-hidden="true" />
                      <span>{t('usage.cache.allBackends')}</span>
                    </button>
                  ) : null}
                  <span className="usage-cache-overall-pill">
                    <span>{t(isFilteredToBackend ? 'usage.cache.filteredSummary' : 'usage.cache.overall')}</span>
                    <b>{formatRate(overallPercent)}</b>
                  </span>
                </div>
              </header>

              <div
                className="usage-cache-popover-list"
                role="list"
                aria-label={t('usage.cache.breakdownTitle')}
              >
                {backends.map((backend) => {
                  const displayLabel = privacy.text(backend.label);
                  const hitPct = clampPercent(backend.cacheHitRate);
                  const active = activeBackendKey === backend.key;
                  const tokenDetail = backend.cacheCreationTokens > 0
                    ? t('usage.cache.tokenDetailWithWrite', {
                        read: formatUsageNumber(backend.cacheReadTokens, locale),
                        write: formatUsageNumber(backend.cacheCreationTokens, locale),
                        input: formatUsageNumber(backend.inputTokens, locale),
                      })
                    : t('usage.cache.tokenDetail', {
                        read: formatUsageNumber(backend.cacheReadTokens, locale),
                        input: formatUsageNumber(backend.inputTokens, locale),
                      });
                  const interactiveRow = Boolean(onSelectBackend);
                  return (
                    <div key={backend.key} role="listitem">
                      <div
                        role={interactiveRow ? 'button' : undefined}
                        tabIndex={interactiveRow ? 0 : undefined}
                        className={`usage-cache-popover-row${interactiveRow ? ' is-interactive' : ''}${active ? ' is-active' : ''}`}
                        onClick={interactiveRow ? () => handlePickBackend(backend.key) : undefined}
                        onKeyDown={
                          interactiveRow
                            ? (event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  handlePickBackend(backend.key);
                                }
                              }
                            : undefined
                        }
                        aria-pressed={interactiveRow ? active : undefined}
                      >
                        <div className="usage-cache-row-top">
                          <span className="usage-cache-row-name" title={displayLabel}>
                            <span>{displayLabel}</span>
                            <small>{t('usage.analysis.requestCount', { count: formatUsageNumber(backend.requests, locale) })}</small>
                            {active ? <Check size={12} className="usage-cache-row-check" aria-hidden="true" /> : null}
                          </span>
                          <strong className="usage-cache-row-rate">
                            {formatRate(hitPct)}
                          </strong>
                        </div>
                        <CacheStackedTrack
                          hitRate={backend.cacheHitRate}
                          writeRate={backend.cacheWriteRate}
                          benchmarkPercent={showBenchmark ? overallPercent : null}
                          compact
                        />
                        <div className="usage-cache-row-meta">
                          <span>{tokenDetail}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <footer className="usage-cache-popover-footer">
                <div className="usage-cache-legend">
                  <span><i className="swatch-read" aria-hidden="true" />{t('usage.token.cacheRead')}</span>
                  {overview.cacheCreationTokens > 0 ? (
                    <span><i className="swatch-write" aria-hidden="true" />{t('usage.token.cacheWrite')}</span>
                  ) : null}
                  {showBenchmark ? (
                    <span><i className="swatch-benchmark" aria-hidden="true" />{t('usage.cache.overallAvg')}</span>
                  ) : null}
                </div>
                {onSelectBackend && backends.length > 1 ? (
                  <span className="usage-cache-filter-hint">{t('usage.cache.clickToFilter')}</span>
                ) : null}
              </footer>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

type UsageCacheAnalysisCardProps = {
  overview: {
    totalRequests: number;
    inputTokens: number;
    cacheReadTokens: number;
    cacheCreationTokens: number;
    cacheHitRate: number;
    cacheBackends?: UsageCacheBackend[];
  };
  activeBackendKey?: string;
  onSelectBackend?: (key: string) => void;
};

export function UsageCacheAnalysisCard({
  overview,
  activeBackendKey = '',
  onSelectBackend,
}: UsageCacheAnalysisCardProps) {
  const { t, locale, formatNumber } = useI18n();
  const privacy = usePrivacyMask();
  const [sortBy, setSortBy] = useState<'input' | 'hitRate'>('input');
  const [expanded, setExpanded] = useState(false);

  const backends = overview.cacheBackends ?? [];

  const ranked = useMemo(() => {
    const items = [...backends];
    items.sort((left, right) => {
      if (sortBy === 'hitRate') {
        return (
          right.cacheHitRate - left.cacheHitRate
          || right.inputTokens - left.inputTokens
          || left.label.localeCompare(right.label)
        );
      }
      return (
        right.inputTokens - left.inputTokens
        || right.requests - left.requests
        || left.label.localeCompare(right.label)
      );
    });
    return items;
  }, [backends, sortBy]);

  if (backends.length === 0) return null;

  const overallHitPct = clampPercent(overview.cacheHitRate);
  const overallWriteRate = overview.inputTokens > 0
    ? Math.min(1, overview.cacheCreationTokens / overview.inputTokens)
    : 0;
  const visible = !expanded && ranked.length > 6 ? ranked.slice(0, 5) : ranked;
  const isFilteredToBackend = Boolean(activeBackendKey);
  const showBenchmark = ranked.length > 1 && !isFilteredToBackend;
  const formatRate = (pct: number) =>
    `${formatNumber(pct, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

  const handleToggleBackend = (key: string) => {
    if (!onSelectBackend) return;
    onSelectBackend(activeBackendKey === key ? '' : key);
  };

  const overallTokenDetail = overview.cacheCreationTokens > 0
    ? t('usage.cache.tokenDetailWithWrite', {
        read: formatUsageNumber(overview.cacheReadTokens, locale),
        write: formatUsageNumber(overview.cacheCreationTokens, locale),
        input: formatUsageNumber(overview.inputTokens, locale),
      })
    : t('usage.cache.tokenDetail', {
        read: formatUsageNumber(overview.cacheReadTokens, locale),
        input: formatUsageNumber(overview.inputTokens, locale),
      });

  return (
    <section className="surface-card usage-analysis-card usage-cache-analysis" aria-labelledby="usage-cache-analysis-title">
      <header className="usage-analysis-heading">
        <div>
          <h2 id="usage-cache-analysis-title">{t('usage.cache.analysisTitle')}</h2>
          <p>{t('usage.cache.analysisHint')}</p>
        </div>
        <div className="usage-cache-analysis-controls">
          {isFilteredToBackend && onSelectBackend ? (
            <button
              type="button"
              className="secondary-button tiny-button usage-cache-reset-chip"
              onClick={() => onSelectBackend('')}
            >
              <RotateCcw size={12} aria-hidden="true" />
              <span>{t('usage.cache.allBackends')}</span>
            </button>
          ) : null}
          {ranked.length > 1 ? (
            <SegmentedControl
              className="usage-analysis-metric"
              aria-label={t('usage.cache.sortLabel')}
              value={sortBy}
              onChange={setSortBy}
              items={[
                { value: 'input', label: t('usage.cache.sortByInput') },
                { value: 'hitRate', label: t('usage.cache.sortByRate') },
              ]}
            />
          ) : null}
        </div>
      </header>

      <div className="surface-sunken usage-cache-summary-band">
        <div className="usage-cache-summary-info">
          <div className="usage-cache-summary-name">
            <strong>{t(isFilteredToBackend ? 'usage.cache.filteredSummary' : 'usage.cache.overallSummary')}</strong>
            <span>{t('usage.analysis.requestCount', { count: formatUsageNumber(overview.totalRequests, locale) })}</span>
          </div>
          <span className="usage-cache-summary-tokens" title={`${formatNumber(overview.cacheReadTokens)} / ${formatNumber(overview.inputTokens)}`}>
            {overallTokenDetail}
          </span>
        </div>
        <div className="usage-cache-summary-meter">
          <CacheStackedTrack
            hitRate={overview.cacheHitRate}
            writeRate={overallWriteRate}
            benchmarkPercent={null}
          />
          <strong className="usage-cache-summary-rate">
            {formatRate(overallHitPct)}
          </strong>
        </div>
      </div>

      <div className="usage-cache-backend-list" role="list">
        {visible.map((backend) => {
          const displayLabel = privacy.text(backend.label);
          const hitPct = clampPercent(backend.cacheHitRate);
          const writePct = clampPercent(backend.cacheWriteRate);
          const active = activeBackendKey === backend.key;
          const interactiveRow = Boolean(onSelectBackend);
          const tokenDetail = backend.cacheCreationTokens > 0
            ? t('usage.cache.tokenDetailWithWrite', {
                read: formatUsageNumber(backend.cacheReadTokens, locale),
                write: formatUsageNumber(backend.cacheCreationTokens, locale),
                input: formatUsageNumber(backend.inputTokens, locale),
              })
            : t('usage.cache.tokenDetail', {
                read: formatUsageNumber(backend.cacheReadTokens, locale),
                input: formatUsageNumber(backend.inputTokens, locale),
              });
          const rowTitle = `${displayLabel} · ${formatNumber(hitPct, { maximumFractionDigits: 1 })}% (${formatNumber(backend.cacheReadTokens)} / ${formatNumber(backend.inputTokens)})${backend.cacheCreationTokens > 0 ? ` · ${t('usage.token.cacheWrite')} ${formatNumber(backend.cacheCreationTokens)} (${formatNumber(writePct, { maximumFractionDigits: 1 })}%)` : ''}`;
          return (
            <div key={backend.key} role="listitem">
              <div
                role={interactiveRow ? 'button' : undefined}
                tabIndex={interactiveRow ? 0 : undefined}
                data-backend-key={backend.key}
                data-hit-rate={hitPct.toFixed(1)}
                className={`usage-cache-backend-row${interactiveRow ? ' is-interactive' : ''}${active ? ' is-active' : ''}`}
                title={rowTitle}
                aria-pressed={interactiveRow ? active : undefined}
                onClick={interactiveRow ? () => handleToggleBackend(backend.key) : undefined}
                onKeyDown={
                  interactiveRow
                    ? (event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          handleToggleBackend(backend.key);
                        }
                      }
                    : undefined
                }
              >
                <div className="usage-cache-backend-top">
                  <span className="usage-cache-backend-label">
                    <span className="usage-cache-backend-name">{displayLabel}</span>
                    <span className="usage-cache-backend-reqs">
                      {t('usage.analysis.requestCount', { count: formatUsageNumber(backend.requests, locale) })}
                    </span>
                    {active ? <Check size={13} className="usage-cache-row-check" aria-hidden="true" /> : null}
                  </span>
                  <strong className="usage-cache-backend-rate">
                    {formatRate(hitPct)}
                  </strong>
                </div>
                <div className="usage-cache-backend-detail">
                  <span className="usage-cache-backend-tokens">{tokenDetail}</span>
                  <CacheStackedTrack
                    hitRate={backend.cacheHitRate}
                    writeRate={backend.cacheWriteRate}
                    benchmarkPercent={showBenchmark ? overallHitPct : null}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {ranked.length > 6 ? (
        <div className="usage-analysis-expand-row">
          <button
            type="button"
            className="link-button muted usage-analysis-expand"
            aria-expanded={expanded}
            onClick={() => setExpanded((current) => !current)}
          >
            {t(expanded ? 'usage.analysis.showLess' : 'usage.cache.showAllBackends', { count: ranked.length })}
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      ) : null}

      <footer className="usage-cache-analysis-footer">
        <div className="usage-cache-legend">
          <span><i className="swatch-read" aria-hidden="true" />{t('usage.cache.legendRead')}</span>
          {overview.cacheCreationTokens > 0 ? (
            <span><i className="swatch-write" aria-hidden="true" />{t('usage.token.cacheWrite')}</span>
          ) : null}
          {showBenchmark ? (
            <span>
              <i className="swatch-benchmark" aria-hidden="true" />
              {t('usage.cache.overallAvgValue', { rate: formatNumber(overallHitPct, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}
            </span>
          ) : null}
        </div>
        {onSelectBackend && ranked.length > 1 ? (
          <span className="usage-cache-filter-hint">{t('usage.cache.clickToFilter')}</span>
        ) : null}
      </footer>
    </section>
  );
}
