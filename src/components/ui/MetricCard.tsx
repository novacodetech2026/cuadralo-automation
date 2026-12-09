import { TrendingDown, TrendingUp } from 'lucide-react';
import type { ReactNode } from 'react';

interface SubMetric {
  label: string;
  value: string;
}

interface MetricCardProps {
  label: string;
  value: string;
  deltaPercent?: number | null;
  deltaLabel?: string;
  subMetrics?: SubMetric[];
  footerNote?: ReactNode;
  className?: string;
}

export function MetricCard({
  label,
  value,
  deltaPercent = null,
  deltaLabel = 'vs. ayer',
  subMetrics = [],
  footerNote,
  className = '',
}: MetricCardProps) {
  const hasDelta = typeof deltaPercent === 'number' && Number.isFinite(deltaPercent);
  const isPositive = hasDelta && deltaPercent >= 0;

  return (
    <section
      className={`rounded-[16px] border border-border bg-surface p-4 sm:p-5 ${className}`}
      aria-label={label}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] font-medium text-text-secondary">{label}</p>
        {hasDelta && (
          <span
            className={`inline-flex items-center gap-1 text-[13px] font-semibold tabular-nums whitespace-nowrap shrink-0 ${
              isPositive ? 'text-success' : 'text-danger'
            }`}
          >
            {isPositive ? (
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {isPositive ? '+' : ''}
              {deltaPercent.toFixed(1)}% {deltaLabel}
            </span>
          </span>
        )}
      </div>

      <p className="mt-2 text-[30px] sm:text-[32px] font-bold leading-[1.15] tracking-[-0.025em] text-text-primary tabular-nums">
        {value}
      </p>

      {subMetrics.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border pt-3.5">
          {subMetrics.map((metric, idx) => (
            <div key={idx} className="flex items-baseline gap-1.5">
              <span className="text-[15px] font-semibold text-text-primary tabular-nums">
                {metric.value}
              </span>
              <span className="text-[13px] text-text-secondary">{metric.label}</span>
            </div>
          ))}
        </div>
      )}

      {footerNote && <div className="mt-3 text-[13px] text-text-secondary">{footerNote}</div>}
    </section>
  );
}
