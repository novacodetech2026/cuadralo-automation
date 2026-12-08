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
function InfoTip({
  label,
  text,
  alignClass,
}: {
  label: string;
  text: string;
  alignClass: string;
}) {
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
        className="grid h-5 w-5 place-items-center rounded-full text-[#98A2B3] transition-colors hover:bg-[#EAF3FF] hover:text-[#2F80ED] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 cursor-help"
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className={`absolute top-[calc(100%+6px)] z-30 w-[min(256px,72vw)] rounded-[10px] bg-[#17191C] px-3 py-2.5 text-left text-[12px] font-normal normal-case leading-[1.5] tracking-normal text-white shadow-[0_10px_28px_-6px_rgba(15,23,42,0.28)] ${alignClass}`}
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
      <span className="text-[11.5px] font-medium text-[#98A2B3]">
        {t('dashboard.perf.noActivity')}
      </span>
    );
  }
  if (ratio === null) {
    return (
      <span className="text-[11.5px] font-medium text-[#98A2B3]">
        {t('dashboard.perf.noBaseline')}
      </span>
    );
  }

  const direction: Direction =
    Math.abs(ratio) < FLAT_THRESHOLD ? 'flat' : ratio > 0 ? 'up' : 'down';
  const good = direction === 'flat' ? null : (direction === 'up') === upIsGood;
  const tone =
    good === null
      ? 'bg-[#F2F4F7] text-[#475467]'
      : good
        ? 'bg-[#ECFDF3] text-[#15803D]'
        : 'bg-[#FEF2F2] text-[#D92D20]';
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
      className={`inline-flex items-center gap-0.5 rounded-[6px] px-1.5 py-[3px] text-[11.5px] font-semibold leading-none tabular-nums ${tone}`}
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

const CELL_STYLES = [
  'border-b border-r',
  'border-b',
  'border-r rounded-bl-[15px]',
  'rounded-br-[15px]',
];

const TIP_ALIGN = [
  'left-0',
  'right-0',
  'left-0',
  'right-0',
];

function MetricCell({
  index,
  label,
  info,
  value,
  valueClassName = 'text-[#17191C]',
  fitLength,
  delta,
  footer,
}: {
  index: number;
  label: string;
  info: string;
  value: string;
  valueClassName?: string;
  fitLength: number;
  delta: ReactNode;
  footer: string;
}) {
  const { t } = useTranslation();
  return (
    <div
      className={`row-span-4 grid min-w-0 grid-rows-subgrid gap-y-1.5 border-[#EEF1F5] px-3.5 py-3.5 sm:px-5 sm:py-4 transition-colors duration-150 hover:bg-[#F8FBFF]/75 ${CELL_STYLES[index]}`}
    >
      <div className="flex min-w-0 items-start justify-between gap-2">
        <span className="text-[12.5px] sm:text-[13px] font-medium leading-[1.35] text-[#667085] break-words">
          {label}
        </span>
        <InfoTip
          label={t('dashboard.perf.moreInfo', { metric: label })}
          text={info}
          alignClass={TIP_ALIGN[index]}
        />
      </div>

      <div className="@container min-w-0 self-end pt-0.5">
        <p
          className={`min-w-0 whitespace-nowrap font-semibold leading-[1.12] tracking-[-0.025em] tabular-nums [--perf-max:22px] sm:[--perf-max:27px] ${valueClassName}`}
          style={{
            // Scales long currency amounts smoothly to fit each 2x2 cell without wrapping or clipping.
            fontSize: `clamp(16px, calc(100cqi / ${Math.max(fitLength, 6) * 0.56}), var(--perf-max))`,
          }}
        >
          {value}
        </p>
      </div>

      <div className="flex min-h-[22px] min-w-0 items-center">{delta}</div>

      <p
        title={footer}
        className="min-w-0 text-[11.5px] sm:text-[12px] leading-[1.35] text-[#667085] tabular-nums break-words"
      >
        {footer}
      </p>
    </div>
  );
}

export function PerformanceBarSkeleton({ label }: { label: string }) {
  return (
    <section
      aria-label={label}
      aria-busy="true"
      className="order-1 overflow-hidden rounded-[16px] border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
    >
      <div className="h-[42px] border-b border-[#EEF1F5] bg-[#FAFBFD]/70" />
      <div className="grid grid-cols-2 @container/perf">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className={`space-y-2 border-[#EEF1F5] px-3.5 py-3.5 sm:px-5 sm:py-4 ${CELL_STYLES[i]}`}
          >
            <div className="h-3.5 w-16 rounded-full bg-[#F2F4F7] motion-safe:animate-pulse" />
            <div className="h-7 w-28 max-w-full rounded-md bg-[#F2F4F7] motion-safe:animate-pulse" />
            <div className="h-4 w-16 rounded-[6px] bg-[#F2F4F7] motion-safe:animate-pulse" />
            <div className="h-3 w-24 max-w-full rounded-full bg-[#F2F4F7] motion-safe:animate-pulse" />
          </div>
        ))}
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
  const fitLength = Math.max(
    money(metrics.revenue).length,
    money(metrics.expenses).length,
    money(metrics.operatingBalance).length,
    String(metrics.salesCount).length
  );

  const margin = metrics.operatingMargin;

  return (
    <section
      aria-label={ariaLabel}
      data-perf-bar=""
      className="order-1 rounded-[16px] border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-t-[15px] border-b border-[#EEF1F5] bg-[#FAFBFD]/70 px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2">
          <span
            className="h-2 w-2 shrink-0 rounded-full bg-[#2F80ED]"
            aria-hidden="true"
          />
          <h2 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[#17191C]">
            {t('dashboard.perf.title')}
          </h2>
        </div>

        <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-[#667085]">
          <span className="break-words">{compareLabel}</span>
          <InfoTip
            label={t('dashboard.perf.moreInfo', { metric: t('dashboard.perf.title') })}
            text={t('dashboard.perf.compareInfo')}
            alignClass="right-0"
          />
        </div>
      </div>

      <div className="@container/perf">
        <div className="grid grid-cols-2">
          {/* Row 1: Ingresos | Ventas */}
          <MetricCell
            index={0}
            label={t('dashboard.kpiRevenue')}
            info={t('dashboard.perf.revenueInfo')}
            value={money(metrics.revenue)}
            fitLength={fitLength}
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
            fitLength={fitLength}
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

          {/* Row 2: Gastos | Balance operativo */}
          <MetricCell
            index={2}
            label={t('dashboard.kpiExpenses')}
            info={t('dashboard.perf.expensesInfo')}
            value={money(metrics.expenses)}
            fitLength={fitLength}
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
            valueClassName={metrics.operatingBalance < 0 ? 'text-[#D92D20]' : 'text-[#17191C]'}
            fitLength={fitLength}
            delta={
              margin !== null ? (
                <span
                  className={`inline-flex items-center rounded-[6px] px-1.5 py-[3px] text-[11.5px] font-semibold leading-none tabular-nums ${
                    margin < 0
                      ? 'bg-[#FEF2F2] text-[#D92D20]'
                      : 'bg-[#EAF3FF] text-[#1D64D8]'
                  }`}
                >
                  {t('dashboard.perf.margin', { value: formatPercent(margin, locale, 'raw') })}
                </span>
              ) : (
                <span className="text-[11.5px] font-medium text-[#98A2B3]">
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
