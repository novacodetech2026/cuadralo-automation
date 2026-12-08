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
      className="inline-flex max-w-full items-center rounded-[12px] border border-[#E2E8F0] bg-[#F1F5F9] p-1 gap-1"
    >
      <button
        type="button"
        disabled={disabled}
        aria-pressed={value === 'monthly'}
        onClick={() => onChange('monthly')}
        className={`inline-flex min-h-[38px] items-center justify-center whitespace-nowrap rounded-[9px] px-4 py-1.5 text-[13px] font-semibold transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60 ${
          value === 'monthly'
            ? 'bg-white text-[#0F172A] shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
            : 'text-[#64748B] hover:text-[#0F172A]'
        }`}
      >
        {t('subscription.interval.monthly')}
      </button>

      <button
        type="button"
        disabled={disabled}
        aria-pressed={value === 'annual'}
        onClick={() => onChange('annual')}
        className={`inline-flex min-h-[38px] items-center justify-center gap-2 whitespace-nowrap rounded-[9px] px-4 py-1.5 text-[13px] font-semibold transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60 ${
          value === 'annual'
            ? 'bg-white text-[#0F172A] shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
            : 'text-[#64748B] hover:text-[#0F172A]'
        }`}
      >
        <span>{t('subscription.interval.annual')}</span>
        <span
          className={`rounded-[6px] px-2 py-0.5 text-[11px] font-semibold tabular-nums transition-colors ${
            value === 'annual'
              ? 'bg-[#DCFCE7] text-[#15803D]'
              : 'bg-[#E2E8F0] text-[#334155]'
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
