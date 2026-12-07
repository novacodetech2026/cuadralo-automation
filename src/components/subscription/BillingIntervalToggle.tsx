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
      className="inline-flex max-w-full flex-wrap items-center rounded-[12px] border border-[#E5E7EB] bg-[#F3F5F8] p-1 gap-1"
    >
      <button
        type="button"
        disabled={disabled}
        aria-pressed={value === 'monthly'}
        onClick={() => onChange('monthly')}
        className={`inline-flex min-h-[38px] items-center justify-center whitespace-nowrap rounded-[9px] px-3.5 py-1.5 text-[13px] font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60 ${
          value === 'monthly'
            ? 'bg-white text-[#17191C] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
            : 'text-[#526075] hover:text-[#17191C]'
        }`}
      >
        {t('subscription.interval.monthly')}
      </button>

      <button
        type="button"
        disabled={disabled}
        aria-pressed={value === 'annual'}
        onClick={() => onChange('annual')}
        className={`inline-flex min-h-[38px] items-center justify-center gap-2 whitespace-nowrap rounded-[9px] px-3.5 py-1.5 text-[13px] font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60 ${
          value === 'annual'
            ? 'bg-white text-[#17191C] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
            : 'text-[#526075] hover:text-[#17191C]'
        }`}
      >
        <span>{t('subscription.interval.annual')}</span>
        <span
          className={`rounded-[6px] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
            value === 'annual'
              ? 'bg-[#ECFDF5] text-[#15803D]'
              : 'bg-[#E2E8F0]/80 text-[#334155]'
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
