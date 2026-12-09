import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { getActiveLanguage, getLocaleForLanguage } from '../../i18n';
import { formatCurrency, formatCurrencyCompact } from '../../utils/format';
import {
  computeNiceScale,
  dateKeyToUtcNoon,
  type PerformanceChartPoint,
  type PerformanceChartSeries,
} from '../../utils/reports';

const REVENUE = '#2F80ED';
const EXPENSES = '#F2994A';
const GRID = '#EEF0F3';
const AXIS_TEXT = '#8A94A6';

/** Labels per granularity, built from business dates (no device-timezone shifts). */
function useLabels(series: PerformanceChartSeries) {
  const { t, i18n } = useTranslation();
  const locale = getLocaleForLanguage(i18n.resolvedLanguage ?? getActiveLanguage());

  return useMemo(() => {
    const utc = (key: string) => dateKeyToUtcNoon(key);
    const fmt = (opts: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...opts });
    const time = fmt({ hour: 'numeric', minute: '2-digit' });
    const clock = (h: number, m: number) => time.format(new Date(Date.UTC(2000, 0, 1, h, m)));
    // Axis hours stay short ("3 p. m.", "15 h"); bare numbers get minutes ("15:00").
    const hourOnly = fmt({ hour: 'numeric' });
    const hourAxis = /^\d+$/.test(hourOnly.format(new Date(Date.UTC(2000, 0, 1, 15))))
      ? (h: number) => clock(h, 0)
      : (h: number) => hourOnly.format(new Date(Date.UTC(2000, 0, 1, h)));
    const dayShort = fmt({ day: 'numeric', month: 'short' });
    const dayLong = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
    const rangeFmt = fmt({ day: 'numeric', month: 'short', year: 'numeric' });
    const pts = series.points;
    const multiYear =
      pts.length > 0 && pts[0].startKey.slice(0, 4) !== pts[pts.length - 1].endKey.slice(0, 4);
    const monthShort = fmt(multiYear ? { month: 'short', year: '2-digit' } : { month: 'short' });
    const monthLong = fmt({ month: 'long', year: 'numeric' });
    const lastPlotted = (() => {
      for (let i = pts.length - 1; i >= 0; i -= 1) if (!pts[i].isFuture) return i;
      return -1;
    })();
    const range = (a: string, b: string) => {
      if (a === b) return rangeFmt.format(utc(a));
      const f = rangeFmt as Intl.DateTimeFormat & { formatRange?: (x: Date, y: Date) => string };
      return f.formatRange
        ? f.formatRange(utc(a), utc(b))
        : `${rangeFmt.format(utc(a))} – ${rangeFmt.format(utc(b))}`;
    };

    const axis = (p: PerformanceChartPoint) => {
      switch (series.granularity) {
        case 'hour':
          return hourAxis(p.hour ?? 0);
        case 'day':
        case 'week':
          return dayShort.format(utc(p.startKey));
        default:
          return monthShort.format(utc(`${p.key}-15`));
      }
    };

    const tooltip = (p: PerformanceChartPoint, index: number) => {
      switch (series.granularity) {
        case 'hour': {
          const inProgress = index === lastPlotted && pts.some((x) => x.isFuture);
          const upTo = inProgress
            ? t('dashboard.chart.upToNow')
            : t('dashboard.chart.upTo', { time: clock(p.hour ?? 0, 59) });
          return `${dayShort.format(utc(p.startKey))} · ${upTo}`;
        }
        case 'day': {
          const s = dayLong.format(utc(p.startKey));
          return s.charAt(0).toLocaleUpperCase(locale) + s.slice(1);
        }
        case 'week':
          return range(p.startKey, p.endKey);
        default: {
          const full =
            p.startKey.endsWith('-01') &&
            p.endKey === new Date(Date.UTC(+p.key.slice(0, 4), +p.key.slice(5, 7), 0)).toISOString().slice(0, 10);
          if (!full) return range(p.startKey, p.endKey);
          const s = monthLong.format(utc(`${p.key}-15`));
          return s.charAt(0).toLocaleUpperCase(locale) + s.slice(1);
        }
      }
    };

    // Short money labels for the Y axis: currency prefix + compact number.
    const zero = formatCurrencyCompact(0);
    const prefix = zero.slice(0, zero.lastIndexOf('0'));
    const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
    const yLabel = (v: number) => `${prefix}${compact.format(v)}`;

    return { axis, tooltip, yLabel, lastPlotted, locale };
  }, [series, locale, t]);
}

/** Evenly spaced tick indices that fit the available width. */
function pickTicks(
  series: PerformanceChartSeries,
  plotWidth: number,
  axisLabel: (p: PerformanceChartPoint) => string
): number[] {
  const n = series.points.length;
  if (n === 0) return [];
  const longest = Math.max(...series.points.map((p) => axisLabel(p).length));
  const slot = longest * 6.3 + 16; // ~11px font + breathing room between labels
  if (series.granularity === 'hour') {
    const fit = Math.max(2, Math.floor(plotWidth / slot));
    const step = [1, 2, 3, 4, 6, 12].find((s) => 24 / s <= fit) ?? 12;
    return series.points.map((_, i) => i).filter((i) => i % step === 0);
  }
  const fit = Math.max(2, Math.floor(plotWidth / slot));
  if (n <= fit) return series.points.map((_, i) => i);
  const step = Math.ceil((n - 1) / (fit - 1));
  const ticks: number[] = [];
  // Anchor on the latest bucket so "today" / the current week is always labelled.
  for (let i = n - 1; i >= 0; i -= step) ticks.unshift(i);
  return ticks;
}

export function PerformanceChart({
  series,
  compact,
}: {
  series: PerformanceChartSeries;
  compact: boolean;
}) {
  const { t } = useTranslation();
  const labels = useLabels(series);
  const titleId = useId();
  const hintId = useId();
  const gradientId = useId().replace(/:/g, '');
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setWidth(Math.round(el.getBoundingClientRect().width));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset the selection when the buckets change (period switch), not on every data refresh.
  const shapeKey = `${series.granularity}:${series.points[0]?.key ?? ''}:${series.points.length}`;
  useEffect(() => setActive(null), [shapeKey]);

  const { points, totals } = series;
  const hasData = totals.revenue > 0 || totals.expenses > 0;
  const lastPlotted = labels.lastPlotted;

  const height = width < 640 ? 188 : 232;
  const scale = useMemo(() => {
    let max = 0;
    for (const p of points) if (!p.isFuture) max = Math.max(max, p.revenue, p.expenses);
    return computeNiceScale(max, 4);
  }, [points]);
  const yLabelWidth = Math.max(...scale.ticks.map((v) => labels.yLabel(v).length)) * 7 + 14;
  const padL = Math.ceil(yLabelWidth);
  const padR = 8;
  const padT = 10;
  const padB = 26;
  const plotW = Math.max(0, width - padL - padR);
  const plotH = height - padT - padB;

  const x = useCallback(
    (i: number) =>
      points.length <= 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW,
    [points.length, padL, plotW]
  );
  const y = useCallback(
    (v: number) => padT + plotH - (Math.max(0, v) / scale.max) * plotH,
    [plotH, scale.max]
  );

  const plotted = useMemo(() => points.slice(0, lastPlotted + 1), [points, lastPlotted]);
  const linePath = (pick: (p: PerformanceChartPoint) => number) =>
    plotted.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(pick(p)).toFixed(1)}`).join('');
  const areaPath = (pick: (p: PerformanceChartPoint) => number) =>
    plotted.length === 0
      ? ''
      : `${linePath(pick)}L${x(plotted.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)}L${x(0).toFixed(1)},${(padT + plotH).toFixed(1)}Z`;
  const showDots = plotted.length <= 14;
  const ticks = useMemo(() => pickTicks(series, plotW, labels.axis), [series, plotW, labels]);

  const indexFromClientX = (clientX: number, target: Element) => {
    const rect = target.getBoundingClientRect();
    const rel = clientX - rect.left - padL;
    if (points.length <= 1) return 0;
    const i = Math.round((rel / Math.max(plotW, 1)) * (points.length - 1));
    return Math.min(Math.max(i, 0), Math.max(lastPlotted, 0));
  };
  const onPointer = (e: PointerEvent<SVGSVGElement>) => {
    if (lastPlotted < 0) return;
    if (e.pointerType === 'mouse' || e.type === 'pointerdown' || e.buttons > 0) {
      setActive(indexFromClientX(e.clientX, e.currentTarget));
    }
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (lastPlotted < 0) return;
    const cur = active ?? lastPlotted;
    let next: number | null = cur;
    if (e.key === 'ArrowLeft') next = Math.max(0, cur - 1);
    else if (e.key === 'ArrowRight') next = Math.min(lastPlotted, cur + 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = lastPlotted;
    else if (e.key === 'Escape') next = null;
    else return;
    e.preventDefault();
    setActive(next);
  };

  const activePoint = active !== null ? points[active] : null;
  const salesLabel = (n: number) => t('dashboard.chart.salesCount', { count: n });
  const subtitle = t(
    {
      hour: 'dashboard.chart.subtitleHour',
      day: 'dashboard.chart.subtitleDay',
      week: 'dashboard.chart.subtitleWeek',
      month: 'dashboard.chart.subtitleMonth',
    }[series.granularity]
  );

  const tooltipWidth = 208;
  // Beside the guide line (right, or left near the edge) so it never hides the hovered values.
  const tipLeft = (() => {
    if (active === null) return 0;
    const gx = x(active);
    if (gx + 14 + tooltipWidth <= width) return gx + 14;
    if (gx - 14 - tooltipWidth >= 0) return gx - 14 - tooltipWidth;
    return Math.min(Math.max(gx - tooltipWidth / 2, 0), Math.max(0, width - tooltipWidth));
  })();
  const liveText = activePoint
    ? [
        labels.tooltip(activePoint, active!),
        `${t('dashboard.chartRevenue')}: ${formatCurrency(activePoint.revenue)}`,
        `${t('dashboard.chartExpenses')}: ${formatCurrency(activePoint.expenses)}`,
        salesLabel(activePoint.salesCount),
      ].join('; ')
    : '';

  return (
    <section
      aria-labelledby={titleId}
      data-perf-chart=""
      className={`rounded-[16px] border border-border bg-surface ${
        compact ? 'p-4' : 'p-4 sm:p-5'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 id={titleId} className="text-[15px] font-semibold text-text-primary sm:text-[16px]">
            {t('dashboard.chartTitle')}
          </h2>
          <p className="mt-0.5 text-[12.5px] text-text-secondary">{subtitle}</p>
        </div>
        <dl className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {[
            { label: t('dashboard.chartRevenue'), color: REVENUE, value: totals.revenue },
            { label: t('dashboard.chartExpenses'), color: EXPENSES, value: totals.expenses },
          ].map((item) => (
            <div key={item.label} className="min-w-0">
              <dt className="flex items-center gap-1.5 text-[12px] text-text-secondary">
                <span className="h-[3px] w-3 rounded-full" style={{ background: item.color }} aria-hidden="true" />
                {item.label}
              </dt>
              <dd className="mt-0.5 text-[15px] font-semibold leading-tight text-text-primary tabular-nums">
                {formatCurrency(item.value)}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <div ref={wrapRef} className="relative mt-4">
        {!hasData ? (
          <div
            className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-border bg-app-bg px-4 text-center"
            style={{ height }}
          >
            <p className="max-w-[300px] text-[13px] text-text-secondary">{t('dashboard.chartNoData')}</p>
          </div>
        ) : (
          width > 0 && (
            <div
              tabIndex={0}
              role="group"
              aria-labelledby={titleId}
              aria-describedby={hintId}
              onKeyDown={onKey}
              onFocus={() => active === null && setActive(lastPlotted)}
              onBlur={() => setActive(null)}
              className="rounded-[8px] outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <span id={hintId} className="sr-only">
                {t('dashboard.chart.keyboardHint')}
              </span>
              <svg
                width={width}
                height={height}
                className="block touch-pan-y select-none"
                aria-hidden="true"
                onPointerMove={onPointer}
                onPointerDown={onPointer}
                onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
              >
                <defs>
                  <linearGradient id={`${gradientId}-rev`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={REVENUE} stopOpacity="0.14" />
                    <stop offset="100%" stopColor={REVENUE} stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {scale.ticks.map((v) => (
                  <g key={v}>
                    <line
                      x1={padL}
                      x2={width - padR}
                      y1={y(v)}
                      y2={y(v)}
                      stroke={v === 0 ? '#E7E9ED' : GRID}
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 8}
                      y={y(v)}
                      dy="0.35em"
                      textAnchor="end"
                      fontSize="11"
                      fill={AXIS_TEXT}
                      className="tabular-nums"
                    >
                      {labels.yLabel(v)}
                    </text>
                  </g>
                ))}

                {ticks.map((i) => {
                  const anchor =
                    points.length > 1 && i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle';
                  return (
                    <text
                      key={points[i].key}
                      x={x(i)}
                      y={height - 7}
                      textAnchor={anchor}
                      fontSize="11"
                      fill={AXIS_TEXT}
                    >
                      {labels.axis(points[i])}
                    </text>
                  );
                })}

                <path d={areaPath((p) => p.revenue)} fill={`url(#${gradientId}-rev)`} />
                <path
                  d={linePath((p) => p.expenses)}
                  fill="none"
                  stroke={EXPENSES}
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <path
                  d={linePath((p) => p.revenue)}
                  fill="none"
                  stroke={REVENUE}
                  strokeWidth="2.25"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />

                {showDots &&
                  plotted.map((p, i) => (
                    <g key={p.key}>
                      <circle cx={x(i)} cy={y(p.expenses)} r="2.5" fill={EXPENSES} />
                      <circle cx={x(i)} cy={y(p.revenue)} r="2.75" fill={REVENUE} />
                    </g>
                  ))}

                {activePoint && active !== null && (
                  <g>
                    <line
                      x1={x(active)}
                      x2={x(active)}
                      y1={padT}
                      y2={padT + plotH}
                      stroke="#D0D5DD"
                      strokeWidth="1"
                    />
                    <circle cx={x(active)} cy={y(activePoint.expenses)} r="4.5" fill={EXPENSES} stroke="#fff" strokeWidth="2" />
                    <circle cx={x(active)} cy={y(activePoint.revenue)} r="4.5" fill={REVENUE} stroke="#fff" strokeWidth="2" />
                  </g>
                )}

                {/* Full-size hit area so hovering anywhere over the plot picks the nearest bucket. */}
                <rect x={padL} y={padT} width={plotW} height={plotH} fill="transparent" className="cursor-crosshair" />
              </svg>
            </div>
          )
        )}

        {activePoint && active !== null && (
          <div
            role="presentation"
            className="pointer-events-none absolute top-0 z-10 rounded-[12px] border border-border bg-surface px-3 py-2.5 shadow-lg"
            style={{ left: tipLeft, width: tooltipWidth }}
          >
            <p className="text-[12px] font-semibold text-text-primary">{labels.tooltip(activePoint, active)}</p>
            {series.cumulative && (
              <p className="text-[11px] text-text-secondary">{t('dashboard.chart.cumulativeNote')}</p>
            )}
            <dl className="mt-1.5 space-y-1 text-[12px] tabular-nums">
              {[
                { label: t('dashboard.chartRevenue'), color: REVENUE, value: activePoint.revenue },
                { label: t('dashboard.chartExpenses'), color: EXPENSES, value: activePoint.expenses },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3">
                  <dt className="flex items-center gap-1.5 text-text-secondary">
                    <span className="h-2 w-2 rounded-full" style={{ background: row.color }} aria-hidden="true" />
                    {row.label}
                  </dt>
                  <dd className="font-semibold text-text-primary">{formatCurrency(row.value)}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-1.5 border-t border-border pt-1.5 text-[11.5px] text-text-secondary">
              {salesLabel(activePoint.salesCount)}
            </p>
          </div>
        )}

        <p className="sr-only" aria-live="polite">
          {liveText}
        </p>
      </div>

      {hasData && (
        <table className="sr-only">
          <caption>{`${t('dashboard.chartTitle')} — ${subtitle}`}</caption>
          <thead>
            <tr>
              <th scope="col">{t('dashboard.chart.colPeriod')}</th>
              <th scope="col">{t('dashboard.chartRevenue')}</th>
              <th scope="col">{t('dashboard.chartExpenses')}</th>
            </tr>
          </thead>
          <tbody>
            {plotted.map((p, i) => (
              <tr key={p.key}>
                <th scope="row">{labels.tooltip(p, i)}</th>
                <td>{formatCurrency(p.revenue)}</td>
                <td>{formatCurrency(p.expenses)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
