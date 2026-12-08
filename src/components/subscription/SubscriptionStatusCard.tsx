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
        className="rounded-[16px] border border-[#E5E7EB] bg-white px-5 py-5 sm:px-6 sm:py-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[#BBF7D0] bg-[#ECFDF5] text-[#15803D]">
              <InfinityIcon className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="subscription-status-heading"
                  className="text-[18px] font-semibold tracking-[-0.02em] text-[#0F172A]"
                >
                  {t('subscription.status.legacy_migration')}
                </h2>
                {businessName && (
                  <span className="text-[12px] text-[#64748B] truncate">
                    · {businessName}
                  </span>
                )}
              </div>
              <p className="text-[13px] text-[#475569]">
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
        className="rounded-[16px] border border-[#E5E7EB] bg-white px-5 py-5 sm:px-6 sm:py-5 space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="subscription-status-heading"
                className="text-[18px] font-semibold tracking-[-0.02em] text-[#0F172A]"
              >
                {t('subscription.trialActiveTitle')}
              </h2>
              <SubscriptionStatusBadge status="trialing" />
            </div>
            <p className="text-[13px] text-[#64748B]">
              {planName
                ? `${planName} · ${t('subscription.trialNoAutoChargeAssurance')}`
                : t('subscription.trialNoAutoChargeAssurance')}
            </p>
          </div>

          {isOwner && (
            <button
              type="button"
              onClick={onScrollToPlans}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-[#2F80ED] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#1D64D8] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] focus-visible:ring-offset-1"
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
        className="rounded-[16px] border border-[#E5E7EB] bg-white px-5 py-5 sm:px-6 sm:py-5 space-y-3"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="subscription-status-heading"
                className="text-[18px] font-semibold tracking-[-0.02em] text-[#0F172A]"
              >
                {planName ?? t('account.billingSection.title')}
              </h2>
              <SubscriptionStatusBadge status="active" />
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-[#64748B] tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-[#15803D] font-medium">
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
                <span className="text-[22px] font-semibold tracking-[-0.02em] text-[#0F172A]">
                  {formatUsdCents(displayedPriceCents, locale)}
                </span>
                <span className="text-[12px] font-medium text-[#64748B]">
                  {t('subscription.perMonth')} USD
                </span>
              </div>
              <p className="text-[12px] text-[#64748B]">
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
          ? 'border-[#FDE68A] bg-[#FFFDF7]'
          : 'border-[#E5E7EB] bg-white'
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${
              isWarningTone
                ? 'bg-[#FEF3C7] text-[#B45309]'
                : 'bg-[#F1F5F9] text-[#475569]'
            }`}
          >
            <AlertTriangle className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="subscription-status-heading"
                className="text-[16px] font-semibold tracking-[-0.015em] text-[#0F172A]"
              >
                {status === 'expired'
                  ? t('subscription.expiredBannerTitle')
                  : t(`subscription.statusMessages.${status}`)}
              </h2>
              <SubscriptionStatusBadge status={status} />
            </div>
            <p className="text-[13px] leading-relaxed text-[#475569]">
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
