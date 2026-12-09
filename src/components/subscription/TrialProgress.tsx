import { useTranslation } from 'react-i18next';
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
      ? 'bg-danger'
      : remaining <= 1
        ? 'bg-[#D97706]'
        : 'bg-primary';

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px] tabular-nums">
        <span className="font-medium text-text-primary">
          {t('subscription.trialDaysLeftShort', { count: remaining })}
        </span>
        <span className="text-text-secondary">
          {t('subscription.trialEndsOn', {
            date: formatSubscriptionDate(trialEndsAt, locale),
          })}
        </span>
      </div>

      <div
        role="progressbar"
        aria-label={t('subscription.trialProgressAria')}
        aria-valuenow={progress.elapsedDays}
        aria-valuemin={0}
        aria-valuemax={progress.totalDays}
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-control"
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${barToneClass}`}
          style={{ width: `${Math.max(6, progress.percentElapsed)}%` }}
        />
      </div>
    </div>
  );
}
