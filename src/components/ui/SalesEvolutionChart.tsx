import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BarChart3 } from 'lucide-react';
import type { ReportPeriod, SalesEvolutionPoint } from '../../types/cuadralo';
import { formatCountLabel, formatCurrency, formatCurrencyCompact } from '../../utils/format';

interface SalesEvolutionChartProps {
  points: SalesEvolutionPoint[];
  period: ReportPeriod;
  granularityLabel: string;
}

export function SalesEvolutionChart({
  points,
  period,
  granularityLabel,
}: SalesEvolutionChartProps) {
  const { t } = useTranslation();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => {
    setSelectedKey(null);
  }, [period, points.length]);

  const hasSales = points.some((p) => p.total > 0 || p.count > 0);

  if (!hasSales) {
    return (
      <div className="px-5 py-10 text-center md:px-6">
        <div
          className="mx-auto flex h-10 w-10 items-center justify-center rounded-[10px] bg-surface-muted text-text-secondary"
          aria-hidden="true"
        >
          <BarChart3 className="h-[18px] w-[18px]" strokeWidth={1.8} />
        </div>
        <p className="mt-3 text-[14px] font-medium text-text-primary">
          {t('reports.noSalesPeriod')}
        </p>
        <p className="mt-1 text-[13px] text-text-secondary">{granularityLabel}</p>
      </div>
    );
  }

  const maxTotal = Math.max(...points.map((p) => p.total), 1);

  const activePoint =
    (selectedKey ? points.find((p) => p.key === selectedKey) : null) ??
    points.reduce<SalesEvolutionPoint | null>((best, curr) => {
      if (!best || curr.total > best.total) return curr;
      return best;
    }, null);

  const midValue = maxTotal / 2;

  return (
    <div className="px-5 py-5 md:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-text-primary">
            {t('reports.evolutionTitle')}
          </h2>
          <p className="mt-0.5 text-[12px] text-text-secondary">{granularityLabel}</p>
        </div>

        {activePoint && (
          <div className="text-right tabular-nums">
            <span className="text-[12px] font-medium text-text-secondary">
              {activePoint.label} ·{' '}
              {formatCountLabel(
                activePoint.count,
                t('common.saleSingular'),
                t('common.salePlural')
              )}
            </span>
            <span className="ml-2 text-[14px] font-semibold text-text-primary">
              {formatCurrency(activePoint.total)}
            </span>
          </div>
        )}
      </div>

      <div className="mt-5 flex gap-3">
        <div className="hidden sm:flex w-16 shrink-0 flex-col justify-between pb-6 text-right text-[11px] font-medium text-text-secondary tabular-nums">
          <span>{formatCurrencyCompact(maxTotal)}</span>
          <span>{formatCurrencyCompact(midValue)}</span>
          <span>{formatCurrencyCompact(0)}</span>
        </div>

        <div className="relative min-w-0 flex-1">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 bottom-6 flex flex-col justify-between"
          >
            <div className="border-t border-dashed border-border" />
            <div className="border-t border-dashed border-border-subtle" />
            <div className="border-t border-border" />
          </div>

          <div
            role="list"
            aria-label={t('reports.evolutionTitle')}
            className={`relative flex h-40 items-end pb-6 ${
              points.length > 20 ? 'gap-[2px] sm:gap-1' : 'gap-1.5 sm:gap-2.5'
            }`}
          >
            {points.map((point) => {
              const heightPercent =
                point.total > 0 ? Math.max((point.total / maxTotal) * 100, 5) : 0;
              const isSelected = activePoint?.key === point.key;

              return (
                <div
                  key={point.key}
                  role="listitem"
                  className="relative flex h-full min-w-0 flex-1 flex-col items-center justify-end"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedKey(point.key)}
                    onMouseEnter={() => setSelectedKey(point.key)}
                    aria-label={`${point.label}: ${formatCurrency(point.total)} (${formatCountLabel(
                      point.count,
                      t('common.saleSingular'),
                      t('common.salePlural')
                    )})`}
                    className="group flex h-full w-full items-end justify-center pt-1 focus-visible:outline-none cursor-pointer"
                  >
                    {point.total > 0 ? (
                      <span
                        style={{ height: `${heightPercent}%` }}
                        className={`w-full max-w-[26px] rounded-t-[4px] transition-colors duration-150 ${
                          isSelected
                            ? 'bg-primary-hover'
                            : 'bg-primary/80 group-hover:bg-primary'
                        }`}
                      />
                    ) : (
                      <span
                        className={`h-[2px] w-full max-w-[26px] rounded-full ${
                          isSelected ? 'bg-border-strong' : 'bg-surface-muted'
                        }`}
                      />
                    )}
                  </button>

                  {point.shortLabel && (
                    <span className="pointer-events-none absolute -bottom-0.5 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] sm:text-[11px] font-medium text-text-secondary tabular-nums">
                      {point.shortLabel}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
