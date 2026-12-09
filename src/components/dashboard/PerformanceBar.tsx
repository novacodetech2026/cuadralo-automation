import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDownRight, ArrowUpRight, Info } from 'lucide-react';
import { getActiveLanguage, getLocaleForLanguage } from '../../i18n';
import type { DashboardPeriod } from '../../types/cuadralo';
import { formatCurrency } from '../../utils/format';
import type { PerformanceComparisonWindow, PerformanceMetrics } from '../../utils/reports';

/** Changes smaller than this (0.05 %) read as "no change". */
const FLAT_THRESHOLD = 0.0005;

function useLocale() {
  const { i18n } = useTranslation();
  return getLocaleForLanguage(i18n.resolvedLanguage ?? getActiveLanguage());
}

/** 'abs' for change badges (the arrow carries the sign), 'raw' keeps a minus sign. */
function formatPercent(ratio: number, locale: string, mode: 'abs' | 'raw') {
  const abs = Math.abs(ratio);
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: 0,
    maximumFractionDigits: abs < 0.1 ? 1 : 0,
  }).format(mode === 'abs' ? abs : ratio);
}

function formatClock(minutes: number, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(2000, 0, 1, Math.floor(minutes / 60), minutes % 60)));
}

/** Accessible info tooltip: hover, keyboard focus and tap all open it. */
function InfoTip({ label, text, alignClass }: { label: string; text: string; alignClass: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
      if (event.type === 'pointerdown' && ref.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return (
    <span
      ref={ref}
      className="relative inline-flex shrink-0"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className="grid h-6 w-6 place-items-center rounded-full text-text-icon transition-colors hover:bg-primary-soft hover:text-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-help"
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className={`absolute top-[calc(100%+7px)] z-30 w-[min(256px,72vw)] rounded-xl border border-border-strong bg-secondary px-3.5 py-2.5 text-left text-[12px] font-normal normal-case leading-[1.5] tracking-normal text-secondary-contrast shadow-[0_16px_40px_-12px_rgba(15,23,42,0.45)] ${alignClass}`}
        >
          {text}
        </span>
      )}
    </span>
  );
}

type Direction = 'up' | 'down' | 'flat';

function DeltaBadge({
  ratio,
  current,
  previous,
  upIsGood,
  compareLabel,
}: {
  ratio: number | null;
  current: number;
  previous: number;
  upIsGood: boolean;
  compareLabel: string;
}) {
  const { t } = useTranslation();
  const locale = useLocale();

  if (current === 0 && previous === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-text-subtle">
        {t('dashboard.perf.noActivity')}
      </span>
    );
  }
  if (ratio === null) {
    return (
      <span className="text-[11px] font-medium text-text-subtle">
        {t('dashboard.perf.noBaseline')}
      </span>
    );
  }

  const direction: Direction =
    Math.abs(ratio) < FLAT_THRESHOLD ? 'flat' : ratio > 0 ? 'up' : 'down';
  const good = direction === 'flat' ? null : (direction === 'up') === upIsGood;
  const tone =
    good === null
      ? 'bg-surface-muted text-text-secondary'
      : good
        ? 'bg-success-soft text-success-text'
        : 'bg-danger-soft text-danger-text';
  const value = formatPercent(ratio, locale, 'abs');
  const spoken =
    direction === 'flat'
      ? t('dashboard.perf.srFlat', { compare: compareLabel })
      : t(direction === 'up' ? 'dashboard.perf.srUp' : 'dashboard.perf.srDown', {
          value,
          compare: compareLabel,
        });

  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-[6px] px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums ${tone}`}
      title={spoken}
    >
      <span className="sr-only">{spoken}</span>
      <span aria-hidden="true" className="inline-flex items-center gap-0.5">
        {direction === 'up' && <ArrowUpRight className="h-3 w-3" strokeWidth={2.4} />}
        {direction === 'down' && <ArrowDownRight className="h-3 w-3" strokeWidth={2.4} />}
        {direction === 'flat' ? formatPercent(0, locale, 'abs') : value}
      </span>
    </span>
  );
}

function MetricCell({
  index,
  label,
  info,
  value,
  valueClassName,
  delta,
  footer,
}: {
  index: number;
  label: string;
  info: string;
  value: string;
  valueClassName: string;
  delta: ReactNode;
  footer: string;
}) {
  const { t } = useTranslation();
  const isRightCol = index % 2 === 1;
  const isBottomRow = index >= 2;

  return (
    <div
      className={`grid row-span-3 grid-rows-subgrid gap-y-1.5 min-w-0 px-3.5 py-3.5 sm:px-5 sm:py-4 ${
        isRightCol ? 'border-l border-border-subtle' : ''
      } ${isBottomRow ? 'border-t border-border-subtle' : ''}`}
    >
      <div className="flex min-w-0 items-start justify-between gap-1.5">
        <span className="text-[12.5px] sm:text-[13px] font-medium leading-[1.3] text-text-secondary break-words">
          {label}
        </span>
        <InfoTip
          label={t('dashboard.perf.moreInfo', { metric: label })}
          text={info}
          alignClass={isRightCol ? 'right-0' : 'left-0'}
        />
      </div>

      <div className="min-w-0 space-y-1.5">
        <p
          className={`text-[clamp(20px,3.2vw,26px)] font-semibold leading-[1.15] tracking-[-0.025em] tabular-nums break-words ${valueClassName}`}
        >
          {value}
        </p>
        <div className="flex min-h-[20px] flex-wrap items-center">{delta}</div>
      </div>

      <p className="min-w-0 self-end text-[11.5px] leading-[1.4] text-text-secondary break-words">
        {footer}
      </p>
    </div>
  );
}

export function PerformanceBarSkeleton({ label }: { label: string }) {
  return (
    <section aria-label={label} aria-busy="true" className="order-1 space-y-2.5">
      <div className="h-5 w-36 rounded-md bg-surface-hover motion-safe:animate-pulse" />
      <div className="overflow-hidden rounded-[14px] border border-border bg-surface">
        <div className="grid grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className={`min-h-[124px] p-4 sm:p-5 ${i % 2 === 1 ? 'border-l border-border-subtle' : ''} ${
                i >= 2 ? 'border-t border-border-subtle' : ''
              }`}
            >
              <div className="h-3.5 w-20 rounded bg-surface-muted motion-safe:animate-pulse" />
              <div className="mt-3 h-7 w-28 max-w-full rounded bg-surface-muted motion-safe:animate-pulse" />
              <div className="mt-2.5 h-3.5 w-24 rounded bg-surface-muted motion-safe:animate-pulse" />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function PerformanceBar({
  metrics,
  window,
  period,
  ariaLabel,
}: {
  metrics: PerformanceMetrics;
  window: PerformanceComparisonWindow;
  period: DashboardPeriod;
  ariaLabel: string;
}) {
  const { t } = useTranslation();
  const locale = useLocale();

  const compareLabel =
    period === 'hoy' && window.cutoffMinutes !== null
      ? t('dashboard.perf.compareTodayAt', { time: formatClock(window.cutoffMinutes, locale) })
      : period === 'hoy'
        ? t('dashboard.perf.compareYesterday')
        : t('dashboard.perf.comparePrevDays', { count: window.spanDays });

  const money = (n: number) => formatCurrency(n);
  const margin = metrics.operatingMargin;

  return (
    <section aria-label={ariaLabel} data-perf-bar="" className="order-1 min-w-0 space-y-2.5">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5">
        <h2 className="text-[14px] font-semibold tracking-[-0.015em] text-text-primary">
          {t('dashboard.perf.title')}
        </h2>
        <div className="flex min-w-0 items-center gap-1 text-[12px] font-medium text-text-secondary">
          <span className="break-words">{compareLabel}</span>
          <InfoTip
            label={t('dashboard.perf.moreInfo', { metric: t('dashboard.perf.title') })}
            text={t('dashboard.perf.compareInfo')}
            alignClass="right-0"
          />
        </div>
      </header>

      <div className="@container/perf overflow-visible rounded-[14px] border border-border bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="grid grid-cols-2 grid-rows-[auto_auto_auto_auto_auto_auto]">
          <MetricCell
            index={0}
            label={t('dashboard.kpiRevenue')}
            info={t('dashboard.perf.revenueInfo')}
            value={money(metrics.revenue)}
            valueClassName="text-primary-text"
            delta={
              <DeltaBadge
                ratio={metrics.revenueChange}
                current={metrics.revenue}
                previous={metrics.previousRevenue}
                upIsGood
                compareLabel={compareLabel}
              />
            }
            footer={
              metrics.taxCollected > 0
                ? t('dashboard.perf.taxIncluded', { amount: money(metrics.taxCollected) })
                : t('dashboard.perf.revenueFooter')
            }
          />

          <MetricCell
            index={1}
            label={t('dashboard.kpiSales')}
            info={t('dashboard.perf.salesInfo')}
            value={new Intl.NumberFormat(locale).format(metrics.salesCount)}
            valueClassName="text-text-primary"
            delta={
              <DeltaBadge
                ratio={metrics.salesCountChange}
                current={metrics.salesCount}
                previous={metrics.previousSalesCount}
                upIsGood
                compareLabel={compareLabel}
              />
            }
            footer={
              metrics.averageTicket !== null
                ? t('dashboard.perf.averageTicket', { amount: money(metrics.averageTicket) })
                : t('dashboard.perf.noSales')
            }
          />

          <MetricCell
            index={2}
            label={t('dashboard.kpiExpenses')}
            info={t('dashboard.perf.expensesInfo')}
            value={money(metrics.expenses)}
            valueClassName="text-text-primary"
            delta={
              <DeltaBadge
                ratio={metrics.expensesChange}
                current={metrics.expenses}
                previous={metrics.previousExpenses}
                upIsGood={false}
                compareLabel={compareLabel}
              />
            }
            footer={
              metrics.expensesCount > 0
                ? t('dashboard.perf.expensesCount', { count: metrics.expensesCount })
                : t('dashboard.perf.noExpenses')
            }
          />

          <MetricCell
            index={3}
            label={t('dashboard.kpiOperatingBalance')}
            info={t('dashboard.perf.balanceInfo')}
            value={money(metrics.operatingBalance)}
            valueClassName={metrics.operatingBalance < 0 ? 'text-danger' : 'text-primary-text'}
            delta={
              margin !== null ? (
                <span
                  className={`inline-flex items-center rounded-[6px] px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums ${
                    margin < 0
                      ? 'bg-danger-soft text-danger-text'
                      : 'bg-primary-soft text-primary-text'
                  }`}
                >
                  {t('dashboard.perf.margin', { value: formatPercent(margin, locale, 'raw') })}
                </span>
              ) : (
                <span className="text-[11px] font-medium text-text-subtle">
                  {t('dashboard.perf.noNetRevenue')}
                </span>
              )
            }
            footer={t('dashboard.perf.balanceFooter')}
          />
        </div>
      </div>
    </section>
  );
}
