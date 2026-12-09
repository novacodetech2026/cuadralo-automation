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

const FLAT_THRESHOLD = 0.0005;

function useLocale() {
  const { i18n } = useTranslation();
  return getLocaleForLanguage(i18n.resolvedLanguage ?? getActiveLanguage());
}

function formatPercent(ratio: number, locale: string) {
  const abs = Math.abs(ratio);
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: 0,
    maximumFractionDigits: abs < 0.1 ? 1 : 0,
  }).format(abs);
}

function formatClock(minutes: number, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(2000, 0, 1, Math.floor(minutes / 60), minutes % 60)));
}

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
        className="grid h-7 w-7 place-items-center rounded-full text-text-icon transition-colors hover:bg-primary-soft hover:text-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-help"
      >
        <Info className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <span id={id} role="tooltip" className={`absolute top-[calc(100%+7px)] z-30 w-[min(256px,72vw)] rounded-xl border border-border bg-surface px-3.5 py-3 text-left text-[12px] font-normal normal-case leading-[1.55] tracking-normal text-text-muted shadow-[0_16px_40px_-12px_rgba(15,23,42,0.20)] ${alignClass}`}>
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
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-subtle px-2.5 py-1 text-[11px] font-medium text-text-secondary">
        <span className="h-1.5 w-1.5 rounded-full bg-text-subtle" aria-hidden="true" />
        {t('dashboard.perf.noActivity')}
      </span>
    );
  }
  if (ratio === null) {
    return <span className="text-[11px] font-medium text-text-secondary">{t('dashboard.perf.noBaseline')}</span>;
  }

  const direction: Direction = Math.abs(ratio) < FLAT_THRESHOLD ? 'flat' : ratio > 0 ? 'up' : 'down';
  const good = direction === 'flat' ? null : (direction === 'up') === upIsGood;
  const tone = good === null
    ? 'border-border bg-surface-subtle text-text-secondary'
    : good
      ? 'border-success-border bg-success-soft text-success-text'
      : 'border-danger-border bg-danger-soft text-danger-text';
  const value = formatPercent(ratio, locale);
  const spoken = direction === 'flat'
    ? t('dashboard.perf.srFlat', { compare: compareLabel })
    : t(direction === 'up' ? 'dashboard.perf.srUp' : 'dashboard.perf.srDown', { value, compare: compareLabel });

  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none tabular-nums ${tone}`} title={spoken}>
      <span className="sr-only">{spoken}</span>
      <span aria-hidden="true" className="inline-flex items-center gap-1">
        {direction === 'up' && <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2.4} />}
        {direction === 'down' && <ArrowDownRight className="h-3.5 w-3.5" strokeWidth={2.4} />}
        {direction === 'flat' ? formatPercent(0, locale) : value}
      </span>
    </span>
  );
}

function ComparisonSparkline({ current, previous, color }: { current: number; previous: number | null; color: string }) {
  const hasActivity = current !== 0 || (previous ?? 0) !== 0;
  const max = Math.max(current, previous ?? 0, 1);
  const y1 = previous === null ? 27 - (current / max) * 18 : 27 - (previous / max) * 18;
  const y2 = 27 - (current / max) * 18;
  const path = hasActivity
    ? previous === null
      ? `M 42 ${y2.toFixed(1)}`
      : `M 2 ${y1.toFixed(1)} C 18 ${y1.toFixed(1)}, 27 ${y2.toFixed(1)}, 42 ${y2.toFixed(1)}`
    : 'M 2 24 L 42 24';

  return (
    <svg viewBox="0 0 44 32" className="h-8 w-11 shrink-0" fill="none" aria-hidden="true">
      <path d="M 2 29 H 42" stroke="currentColor" className="text-border" strokeWidth="1" strokeDasharray={hasActivity ? '0' : '2 3'} />
      <path d={path} stroke={hasActivity ? color : 'var(--theme-text-subtle)'} strokeWidth="2.2" strokeLinecap="round" />
      {hasActivity && <circle cx="42" cy={y2} r="2.4" fill={color} />}
    </svg>
  );
}

const METRIC_CONFIG = [
  { icon: Wallet, accent: 'var(--theme-primary)', iconBg: 'bg-primary-soft text-primary-text', value: 'text-primary-text' },
  { icon: ShoppingCart, accent: 'var(--theme-success)', iconBg: 'bg-success-soft text-success', value: 'text-text-primary' },
  { icon: ReceiptText, accent: 'var(--theme-danger)', iconBg: 'bg-danger-soft text-danger', value: 'text-text-primary' },
  { icon: Scale, accent: 'var(--theme-primary)', iconBg: 'bg-primary-soft text-primary-text', value: 'text-primary-text' },
] as const;

function MetricCell({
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
  previous: number | null;
}) {
  const { t } = useTranslation();
  const config = METRIC_CONFIG[index];
  const Icon = config.icon;

  return (
    <article
      className={`group relative grid row-span-3 grid-rows-subgrid min-h-[174px] min-w-0 overflow-visible rounded-2xl border bg-surface p-4 text-text-primary shadow-[0_2px_8px_rgba(15,23,42,0.035)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary-border hover:shadow-[0_12px_28px_-16px_rgba(47,128,237,0.20)] sm:min-h-[190px] sm:p-5 ${
        index === 0 ? 'border-primary-border' : 'border-border'
      } ${index >= 2 ? 'mt-3 sm:mt-4' : ''}`}
    >
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${config.iconBg}`}>
            <Icon className="h-[17px] w-[17px]" strokeWidth={1.9} aria-hidden="true" />
          </span>
          <span className="min-w-0 break-words text-[13px] font-semibold leading-snug tracking-[-0.01em] text-text-muted">{label}</span>
        </div>
        <InfoTip label={t('dashboard.perf.moreInfo', { metric: label })} text={info} alignClass={index % 2 === 0 ? 'left-0' : 'right-0'} />
      </div>

      <div className="mt-5 min-w-0">
        <p className={`break-words text-[clamp(18px,5.2cqi,32px)] font-bold leading-none tracking-[-0.045em] tabular-nums ${valueClassName}`}>{value}</p>
        <div className="mt-3 flex min-h-[25px] flex-wrap items-center">{delta}</div>
      </div>

      <div className="mt-4 flex min-w-0 items-end justify-between gap-3 self-end border-t border-border-subtle pt-3">
        <p title={footer} className="min-w-0 text-[11.5px] leading-[1.45] text-text-secondary">{footer}</p>
        <ComparisonSparkline current={current} previous={previous} color={config.accent} />
      </div>
    </article>
  );
}

export function PerformanceBarSkeleton({ label }: { label: string }) {
  return (
    <section aria-label={label} aria-busy="true" className="order-1 space-y-3">
      <div className="h-7 w-36 rounded-lg bg-surface-hover motion-safe:animate-pulse" />
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="min-h-[174px] rounded-2xl border border-border bg-surface p-4 sm:p-5">
            <div className="h-9 w-28 rounded-lg bg-surface-muted motion-safe:animate-pulse" />
            <div className="mt-6 h-8 w-32 max-w-full rounded-md bg-surface-muted motion-safe:animate-pulse" />
            <div className="mt-4 h-4 w-24 rounded-full bg-surface-muted motion-safe:animate-pulse" />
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
  const margin = metrics.operatingMargin;

  return (
    <section aria-label={ariaLabel} data-perf-bar="" className="order-1 min-w-0 space-y-3.5">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-gradient-to-r from-primary to-success shadow-[0_0_0_4px_rgba(47,128,237,0.10)]" aria-hidden="true" />
          <h2 className="text-[15px] font-bold tracking-[-0.025em] text-text-primary">{t('dashboard.perf.title')}</h2>
        </div>
        <div className="flex min-w-0 items-center gap-1.5 text-[12px] font-medium text-text-secondary">
          <span className="break-words">{compareLabel}</span>
          <InfoTip label={t('dashboard.perf.moreInfo', { metric: t('dashboard.perf.title') })} text={t('dashboard.perf.compareInfo')} alignClass="right-0" />
        </div>
      </header>

      <div className="@container/perf">
        <div className="grid grid-cols-2 grid-rows-[auto_auto_auto_auto_auto_auto] gap-x-3 sm:gap-x-4">
          <MetricCell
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
          <MetricCell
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
          <MetricCell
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
          <MetricCell
            index={3}
            label={t('dashboard.kpiOperatingBalance')}
            info={t('dashboard.perf.balanceInfo')}
            value={money(metrics.operatingBalance)}
            valueClassName={metrics.operatingBalance < 0 ? 'text-danger' : METRIC_CONFIG[3].value}
            current={metrics.operatingBalance}
            previous={null}
            delta={margin !== null ? (
              <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none tabular-nums ${margin < 0 ? 'border-danger-border bg-danger-soft text-danger-text' : 'border-primary-border bg-primary-soft text-primary-text'}`}>
                {t('dashboard.perf.margin', { value: new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(margin) })}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-subtle px-2.5 py-1 text-[11px] font-medium text-text-secondary">
                <span className="h-1.5 w-1.5 rounded-full bg-text-subtle" aria-hidden="true" />
                {t('dashboard.perf.noNetRevenue')}
              </span>
            )}
            footer={t('dashboard.perf.balanceFooter')}
          />
        </div>
      </div>
    </section>
  );
}
