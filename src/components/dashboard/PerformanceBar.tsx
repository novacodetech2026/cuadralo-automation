import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowDownRight,
  ArrowUpRight,
  Info,
  Wallet,
  ShoppingCart,
  ReceiptText,
  Scale,
} from 'lucide-react';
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
    <span ref={ref} className="relative inline-flex shrink-0" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className="grid h-7 w-7 place-items-center rounded-full text-[#98A2B3] transition-colors hover:bg-[#EEF4FF] hover:text-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40 cursor-help"
      >
        <Info className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <span id={id} role="tooltip" className={`absolute top-[calc(100%+7px)] z-30 w-[min(256px,72vw)] rounded-xl border border-white/10 bg-[#111827] px-3.5 py-3 text-left text-[12px] font-normal normal-case leading-[1.55] tracking-normal text-white shadow-[0_16px_40px_-12px_rgba(15,23,42,0.45)] ${alignClass}`}>
          {text}
        </span>
      )}
    </span>
  );
}

type Direction = 'up' | 'down' | 'flat';

function DeltaBadge({
  ratio, current, previous, upIsGood, compareLabel,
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
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
        <span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden="true" />
        {t('dashboard.perf.noActivity')}
      </span>
    );
  }
  if (ratio === null) {
    return <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{t('dashboard.perf.noBaseline')}</span>;
  }

  const direction: Direction = Math.abs(ratio) < FLAT_THRESHOLD ? 'flat' : ratio > 0 ? 'up' : 'down';
  const good = direction === 'flat' ? null : (direction === 'up') === upIsGood;
  const tone = good === null
    ? 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
    : good
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300'
      : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300';
  const value = formatPercent(ratio, locale, 'abs');
  const spoken = direction === 'flat'
    ? t('dashboard.perf.srFlat', { compare: compareLabel })
    : t(direction === 'up' ? 'dashboard.perf.srUp' : 'dashboard.perf.srDown', { value, compare: compareLabel });

  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none tabular-nums ${tone}`} title={spoken}>
      <span className="sr-only">{spoken}</span>
      <span aria-hidden="true" className="inline-flex items-center gap-1">
        {direction === 'up' && <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2.4} />}
        {direction === 'down' && <ArrowDownRight className="h-3.5 w-3.5" strokeWidth={2.4} />}
        {direction === 'flat' ? formatPercent(0, locale, 'abs') : value}
      </span>
    </span>
  );
}

/** Two-point sparkline uses the real current/previous comparison values; empty data stays neutral. */
function ComparisonSparkline({
  current, previous, color, id,
}: { current: number; previous: number; color: string; id: string }) {
  const hasActivity = current !== 0 || previous !== 0;
  const max = Math.max(current, previous, 1);
  const y1 = 27 - (previous / max) * 18;
  const y2 = 27 - (current / max) * 18;
  const path = hasActivity
    ? `M 2 ${y1.toFixed(1)} C 18 ${y1.toFixed(1)}, 27 ${y2.toFixed(1)}, 42 ${y2.toFixed(1)}`
    : 'M 2 24 L 42 24';
  return (
    <svg viewBox="0 0 44 32" className="h-8 w-11 shrink-0" fill="none" aria-hidden="true">
      <path d="M 2 29 H 42" stroke="currentColor" className="text-slate-200 dark:text-slate-700" strokeWidth="1" strokeDasharray={hasActivity ? '0' : '2 3'} />
      <path d={path} stroke={hasActivity ? color : '#94A3B8'} strokeWidth="2.2" strokeLinecap="round" />
      {hasActivity && <circle cx="42" cy={y2} r="2.4" fill={color} />}
    </svg>
  );
}

const METRIC_CONFIG = [
  { icon: Wallet, accent: '#4F46E5', iconBg: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300', value: 'text-indigo-700 dark:text-indigo-300' },
  { icon: ShoppingCart, accent: '#0284C7', iconBg: 'bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-300', value: 'text-slate-950 dark:text-white' },
  { icon: ReceiptText, accent: '#E11D48', iconBg: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300', value: 'text-slate-950 dark:text-white' },
  { icon: Scale, accent: '#2563EB', iconBg: 'bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300', value: 'text-blue-700 dark:text-blue-300' },
] as const;

function MetricCard({
  index, label, info, value, valueClassName, delta, footer, current, previous,
}: {
  index: number;
  label: string;
  info: string;
  value: string;
  valueClassName: string;
  delta: ReactNode;
  footer: string;
  current: number;
  previous: number;
}) {
  const { t } = useTranslation();
  const config = METRIC_CONFIG[index];
  const Icon = config.icon;
  return (
    <article className={`group relative flex min-h-[174px] min-w-0 flex-col overflow-visible rounded-2xl border bg-white p-4 shadow-[0_2px_8px_rgba(15,23,42,0.035)] transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-[0_12px_28px_-16px_rgba(37,99,235,0.22)] dark:border-slate-800 dark:bg-[#111827] dark:shadow-none dark:hover:border-blue-500/30 sm:min-h-[190px] sm:p-5 ${index === 0 ? 'border-indigo-100 dark:border-indigo-500/20' : 'border-slate-200'}`}>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${config.iconBg}`}>
            <Icon className="h-[17px] w-[17px]" strokeWidth={1.9} aria-hidden="true" />
          </span>
          <span className="truncate text-[13px] font-semibold tracking-[-0.01em] text-slate-700 dark:text-slate-200">{label}</span>
        </div>
        <InfoTip label={t('dashboard.perf.moreInfo', { metric: label })} text={info} alignClass={index % 2 === 0 ? 'left-0' : 'right-0'} />
      </div>

      <div className="mt-5 min-w-0">
        <p className={`truncate text-[clamp(25px,4vw,32px)] font-bold leading-none tracking-[-0.045em] tabular-nums ${valueClassName}`}>{value}</p>
        <div className="mt-3 flex min-h-[25px] items-center">{delta}</div>
      </div>

      <div className="mt-auto flex min-w-0 items-end justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
        <p title={footer} className="min-w-0 text-[11.5px] leading-[1.45] text-slate-500 dark:text-slate-400">{footer}</p>
        <ComparisonSparkline current={current} previous={previous} color={config.accent} id={`perf-${index}`} />
      </div>
    </article>
  );
}

export function PerformanceBarSkeleton({ label }: { label: string }) {
  return (
    <section aria-label={label} aria-busy="true" className="order-1 space-y-3">
      <div className="h-7 w-36 rounded-lg bg-slate-200 motion-safe:animate-pulse dark:bg-slate-800" />
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="min-h-[174px] rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
            <div className="h-9 w-28 rounded-lg bg-slate-100 motion-safe:animate-pulse dark:bg-slate-800" />
            <div className="mt-6 h-8 w-32 max-w-full rounded-md bg-slate-100 motion-safe:animate-pulse dark:bg-slate-800" />
            <div className="mt-4 h-4 w-24 rounded-full bg-slate-100 motion-safe:animate-pulse dark:bg-slate-800" />
          </div>
        ))}
      </div>
    </section>
  );
}

export function PerformanceBar({
  metrics, window, period, ariaLabel,
}: {
  metrics: PerformanceMetrics;
  window: PerformanceComparisonWindow;
  period: DashboardPeriod;
  ariaLabel: string;
}) {
  const { t } = useTranslation();
  const locale = useLocale();

  const compareLabel = period === 'hoy' && window.cutoffMinutes !== null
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
    <section aria-label={ariaLabel} data-perf-bar="" className="order-1 min-w-0 space-y-3.5">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-gradient-to-r from-indigo-500 to-blue-500 shadow-[0_0_0_4px_rgba(79,70,229,0.09)]" aria-hidden="true" />
          <h2 className="text-[15px] font-bold tracking-[-0.025em] text-slate-900 dark:text-white">{t('dashboard.perf.title')}</h2>
        </div>
        <div className="flex min-w-0 items-center gap-1.5 text-[12px] font-medium text-slate-500 dark:text-slate-400">
          <span className="break-words">{compareLabel}</span>
          <InfoTip label={t('dashboard.perf.moreInfo', { metric: t('dashboard.perf.title') })} text={t('dashboard.perf.compareInfo')} alignClass="right-0" />
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <MetricCard
          index={0}
          label={t('dashboard.kpiRevenue')}
          info={t('dashboard.perf.revenueInfo')}
          value={money(metrics.revenue)}
          valueClassName={METRIC_CONFIG[0].value}
          current={metrics.revenue}
          previous={metrics.previousRevenue}
          delta={<DeltaBadge ratio={metrics.revenueChange} current={metrics.revenue} previous={metrics.previousRevenue} upIsGood compareLabel={compareLabel} />}
          footer={metrics.taxCollected > 0 ? t('dashboard.perf.taxIncluded', { amount: money(metrics.taxCollected) }) : t('dashboard.perf.revenueFooter')}
        />
        <MetricCard
          index={1}
          label={t('dashboard.kpiSales')}
          info={t('dashboard.perf.salesInfo')}
          value={new Intl.NumberFormat(locale).format(metrics.salesCount)}
          valueClassName={METRIC_CONFIG[1].value}
          current={metrics.salesCount}
          previous={metrics.previousSalesCount}
          delta={<DeltaBadge ratio={metrics.salesCountChange} current={metrics.salesCount} previous={metrics.previousSalesCount} upIsGood compareLabel={compareLabel} />}
          footer={metrics.averageTicket !== null ? t('dashboard.perf.averageTicket', { amount: money(metrics.averageTicket) }) : t('dashboard.perf.noSales')}
        />
        <MetricCard
          index={2}
          label={t('dashboard.kpiExpenses')}
          info={t('dashboard.perf.expensesInfo')}
          value={money(metrics.expenses)}
          valueClassName={METRIC_CONFIG[2].value}
          current={metrics.expenses}
          previous={metrics.previousExpenses}
          delta={<DeltaBadge ratio={metrics.expensesChange} current={metrics.expenses} previous={metrics.previousExpenses} upIsGood={false} compareLabel={compareLabel} />}
          footer={metrics.expensesCount > 0 ? t('dashboard.perf.expensesCount', { count: metrics.expensesCount }) : t('dashboard.perf.noExpenses')}
        />
        <MetricCard
          index={3}
          label={t('dashboard.kpiOperatingBalance')}
          info={t('dashboard.perf.balanceInfo')}
          value={money(metrics.operatingBalance)}
          valueClassName={metrics.operatingBalance < 0 ? 'text-rose-600 dark:text-rose-400' : METRIC_CONFIG[3].value}
          current={metrics.operatingBalance}
          previous={metrics.netRevenue - metrics.previousExpenses}
          delta={margin !== null ? (
            <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none tabular-nums ${margin < 0 ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300' : 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-300'}`}>
              {t('dashboard.perf.margin', { value: formatPercent(margin, locale, 'raw') })}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
              <span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden="true" />
              {t('dashboard.perf.noNetRevenue')}
            </span>
          )}
          footer={t('dashboard.perf.balanceFooter')}
        />
      </div>
    </section>
  );
}
