import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowDown, CheckCircle2, Infinity as InfinityIcon } from 'lucide-react';
import type {
  BusinessSubscriptionSummary,
  SubscriptionPlan,
} from '../../types/cuadralo';
import { SubscriptionStatusBadge } from '../ui/SubscriptionGate';
import {
  computeAnnualMonthlyEquivalentCents,
  formatSubscriptionDate,
  formatUsdCents,
} from '../../utils/subscriptionEntitlements';
import { TrialProgress } from './TrialProgress';

interface SubscriptionStatusCardProps {
  businessName: string;
  subscription: BusinessSubscriptionSummary | null;
  currentPlan: SubscriptionPlan | null;
  isLegacyMigration: boolean;
  isReadOnly: boolean;
  isOwner: boolean;
  locale: string;
  onScrollToPlans: () => void;
}

export function SubscriptionStatusCard({
  businessName,
  subscription,
  currentPlan,
  isLegacyMigration,
  isReadOnly,
  isOwner,
  locale,
  onScrollToPlans,
}: SubscriptionStatusCardProps) {
  const { t } = useTranslation();

  const status = subscription?.status ?? 'inactive';
  const interval = subscription?.billingInterval ?? 'monthly';
  const isTrialing = status === 'trialing' && !isLegacyMigration;
  const isActivePaid = status === 'active' && !isLegacyMigration;

  // Derive price strictly from backend plan or subscription fields (never hardcoded)
  const monthlyPriceCents =
    currentPlan?.monthlyPriceCents ?? subscription?.monthlyPriceCents ?? null;
  const annualPriceCents =
    currentPlan?.annualPriceCents ?? subscription?.annualPriceCents ?? null;

  const hasPlanPrice =
    isActivePaid &&
    subscription?.planCode != null &&
    monthlyPriceCents != null &&
    annualPriceCents != null;

  const displayedPriceCents = hasPlanPrice
    ? interval === 'annual'
      ? computeAnnualMonthlyEquivalentCents(annualPriceCents)
      : monthlyPriceCents
    : null;

  const planName = subscription?.planName ?? currentPlan?.name ?? null;

  // Special non-expiring access (existing exempt business): clean "Acceso ilimitado"
  if (isLegacyMigration) {
    return (
      <section
        aria-labelledby="subscription-status-heading"
        className="rounded-[16px] border border-border bg-surface px-5 py-5 sm:px-6 sm:py-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-success-border bg-success-soft text-success-text">
              <InfinityIcon className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="subscription-status-heading"
                  className="text-[18px] font-semibold tracking-[-0.02em] text-text-primary"
                >
                  {t('subscription.status.legacy_migration')}
                </h2>
                {businessName && (
                  <span className="text-[12px] text-text-secondary truncate">
                    · {businessName}
                  </span>
                )}
              </div>
              <p className="text-[13px] text-text-secondary">
                {t('subscription.statusMessages.legacy_migration')}
              </p>
            </div>
          </div>

          <SubscriptionStatusBadge status={status} isLegacyMigration />
        </div>
      </section>
    );
  }

  // Active free trial: compact, calm, conversion-focused summary
  if (isTrialing && subscription) {
    return (
      <section
        aria-labelledby="subscription-status-heading"
        className="rounded-[16px] border border-border bg-surface px-5 py-5 sm:px-6 sm:py-5 space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="subscription-status-heading"
                className="text-[18px] font-semibold tracking-[-0.02em] text-text-primary"
              >
                {t('subscription.trialActiveTitle')}
              </h2>
              <SubscriptionStatusBadge status="trialing" />
            </div>
            <p className="text-[13px] text-text-secondary">
              {planName
                ? `${planName} · ${t('subscription.trialNoAutoChargeAssurance')}`
                : t('subscription.trialNoAutoChargeAssurance')}
            </p>
          </div>

          {isOwner && (
            <button
              type="button"
              onClick={onScrollToPlans}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-primary px-4 py-2 text-[13px] font-semibold text-white hover:bg-primary-hover transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
            >
              <span>{t('subscription.choosePlanBtn')}</span>
              <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          )}
        </div>

        <TrialProgress
          trialStartedAt={subscription.trialStartedAt}
          trialEndsAt={subscription.trialEndsAt}
          trialDaysRemaining={subscription.trialDaysRemaining}
          locale={locale}
        />
      </section>
    );
  }

  // Active paid subscription: clean plan + status + real billing cycle
  if (isActivePaid && subscription) {
    return (
      <section
        aria-labelledby="subscription-status-heading"
        className="rounded-[16px] border border-border bg-surface px-5 py-5 sm:px-6 sm:py-5 space-y-3"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="subscription-status-heading"
                className="text-[18px] font-semibold tracking-[-0.02em] text-text-primary"
              >
                {planName ?? t('account.billingSection.title')}
              </h2>
              <SubscriptionStatusBadge status="active" />
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-text-secondary tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-success-text font-medium">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t('subscription.statusMessages.active')}</span>
              </span>
              {subscription.currentPeriodEnd && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {t('subscription.periodEndLabel', {
                      date: formatSubscriptionDate(subscription.currentPeriodEnd, locale),
                    })}
                  </span>
                </>
              )}
            </div>
          </div>

          {displayedPriceCents !== null && (
            <div className="text-left sm:text-right tabular-nums">
              <div className="flex items-baseline gap-1 sm:justify-end">
                <span className="text-[22px] font-semibold tracking-[-0.02em] text-text-primary">
                  {formatUsdCents(displayedPriceCents, locale)}
                </span>
                <span className="text-[12px] font-medium text-text-secondary">
                  {t('subscription.perMonth')} USD
                </span>
              </div>
              <p className="text-[12px] text-text-secondary">
                {interval === 'annual' && annualPriceCents !== null
                  ? t('subscription.statusCard.annualCycleSummary', {
                      total: formatUsdCents(annualPriceCents, locale),
                    })
                  : t('subscription.statusCard.monthlyCycleSummary')}
              </p>
            </div>
          )}
        </div>
      </section>
    );
  }

  // Expired, Past Due, Canceled, Suspended, or Inactive: compact alert state (plans are directly below)
  const isWarningTone = status === 'past_due' || status === 'expired' || isReadOnly;

  return (
    <section
      aria-labelledby="subscription-status-heading"
      role="alert"
      className={`rounded-[16px] border px-5 py-5 sm:px-6 sm:py-5 ${
        isWarningTone
          ? 'border-warning-border bg-warning-soft'
          : 'border-border bg-surface'
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${
              isWarningTone
                ? 'bg-warning-soft text-warning-text'
                : 'bg-surface-hover text-text-secondary'
            }`}
          >
            <AlertTriangle className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="subscription-status-heading"
                className="text-[16px] font-semibold tracking-[-0.015em] text-text-primary"
              >
                {status === 'expired'
                  ? t('subscription.expiredBannerTitle')
                  : t(`subscription.statusMessages.${status}`)}
              </h2>
              <SubscriptionStatusBadge status={status} />
            </div>
            <p className="text-[13px] leading-relaxed text-text-secondary">
              {status === 'expired'
                ? t('subscription.expiredBannerDesc')
                : t('subscription.dataAlwaysSafeNote')}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
