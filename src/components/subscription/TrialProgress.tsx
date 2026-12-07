import { useTranslation } from 'react-i18next';
import { Calendar } from 'lucide-react';
import {
  computeTrialProgress,
  formatSubscriptionDate,
} from '../../utils/subscriptionEntitlements';

interface TrialProgressProps {
  trialStartedAt?: string | null;
  trialEndsAt?: string | null;
  trialDaysRemaining?: number;
  locale: string;
}

export function TrialProgress({
  trialStartedAt,
  trialEndsAt,
  trialDaysRemaining,
  locale,
}: TrialProgressProps) {
  const { t } = useTranslation();
  const progress = computeTrialProgress(trialStartedAt, trialEndsAt, 7);
  const remaining =
    typeof trialDaysRemaining === 'number'
      ? Math.max(0, trialDaysRemaining)
      : progress.daysRemaining;

  const barToneClass =
    remaining <= 0
      ? 'bg-[#DC2626]'
      : remaining <= 1
        ? 'bg-[#D97706]'
        : 'bg-[#2F80ED]';

  return (
    <div className="space-y-2.5 border-t border-[#ECEEF2] pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
        <span className="font-medium text-[#17191C]">
          {t('subscription.trialProgressLabel', {
            elapsed: progress.elapsedDays,
            total: progress.totalDays,
          })}
        </span>
        <span className="font-semibold text-[#1D64D8] tabular-nums">
          {t('subscription.trialRemainingDays', { count: remaining })}
        </span>
      </div>

      <div
        role="progressbar"
        aria-label={t('subscription.trialProgressAria')}
        aria-valuenow={progress.elapsedDays}
        aria-valuemin={0}
        aria-valuemax={progress.totalDays}
        className="h-2 w-full overflow-hidden rounded-full bg-[#ECEEF2]"
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${barToneClass}`}
          style={{ width: `${Math.max(4, progress.percentElapsed)}%` }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#667085] tabular-nums">
        <span className="inline-flex items-center gap-1.5">
          <Calendar className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" aria-hidden="true" />
          <span>
            {t('subscription.trialStartedOn', {
              date: formatSubscriptionDate(trialStartedAt, locale),
            })}
          </span>
        </span>
        <span>
          {t('subscription.trialEndsOn', {
            date: formatSubscriptionDate(trialEndsAt, locale),
          })}
        </span>
      </div>
    </div>
  );
}
