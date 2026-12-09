import { useTranslation } from 'react-i18next';
import type { SubscriptionBillingInterval } from '../../types/cuadralo';

interface BillingIntervalToggleProps {
  value: SubscriptionBillingInterval;
  onChange: (interval: SubscriptionBillingInterval) => void;
  discountPercentage?: number;
  disabled?: boolean;
}

export function BillingIntervalToggle({
  value,
  onChange,
  discountPercentage = 20,
  disabled = false,
}: BillingIntervalToggleProps) {
  const { t } = useTranslation();

  return (
    <div
      role="group"
      aria-label={t('subscription.billingIntervalLabel')}
      className="inline-flex max-w-full items-center rounded-[12px] border border-border bg-surface-hover p-1 gap-1"
    >
      <button
        type="button"
        disabled={disabled}
        aria-pressed={value === 'monthly'}
        onClick={() => onChange('monthly')}
        className={`inline-flex min-h-[38px] items-center justify-center whitespace-nowrap rounded-[9px] px-4 py-1.5 text-[13px] font-semibold transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60 ${
          value === 'monthly'
            ? 'bg-surface text-text-primary shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
            : 'text-text-secondary hover:text-text-primary'
        }`}
      >
        {t('subscription.interval.monthly')}
      </button>

      <button
        type="button"
        disabled={disabled}
        aria-pressed={value === 'annual'}
        onClick={() => onChange('annual')}
        className={`inline-flex min-h-[38px] items-center justify-center gap-2 whitespace-nowrap rounded-[9px] px-4 py-1.5 text-[13px] font-semibold transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60 ${
          value === 'annual'
            ? 'bg-surface text-text-primary shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
            : 'text-text-secondary hover:text-text-primary'
        }`}
      >
        <span>{t('subscription.interval.annual')}</span>
        <span
          className={`rounded-[6px] px-2 py-0.5 text-[11px] font-semibold tabular-nums transition-colors ${
            value === 'annual'
              ? 'bg-[#DCFCE7] text-success-text'
              : 'bg-[#E2E8F0] text-text-primary'
          }`}
        >
          {t('subscription.interval.savePercentTag', {
            discount: discountPercentage,
          })}
        </span>
      </button>
    </div>
  );
}
