import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  Crown,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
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
  isLoading: boolean;
  locale: string;
  onRefresh: () => void;
  onScrollToPlans: () => void;
  onComparePlans: () => void;
}

export function SubscriptionStatusCard({
  businessName,
  subscription,
  currentPlan,
  isLegacyMigration,
  isReadOnly,
  isOwner,
  isLoading,
  locale,
  onRefresh,
  onScrollToPlans,
  onComparePlans,
}: SubscriptionStatusCardProps) {
  const { t } = useTranslation();

  const status = subscription?.status ?? 'inactive';
  const interval = subscription?.billingInterval ?? 'monthly';
  const isTrialing = status === 'trialing' && !isLegacyMigration;

  // Derive price strictly from backend plan or subscription fields (never hardcoded)
  const monthlyPriceCents =
    currentPlan?.monthlyPriceCents ?? subscription?.monthlyPriceCents ?? null;
  const annualPriceCents =
    currentPlan?.annualPriceCents ?? subscription?.annualPriceCents ?? null;

  const hasPlanPrice =
    !isLegacyMigration &&
    subscription?.planCode != null &&
    monthlyPriceCents != null &&
    annualPriceCents != null;

  const displayedPriceCents = hasPlanPrice
    ? interval === 'annual'
      ? computeAnnualMonthlyEquivalentCents(annualPriceCents)
      : monthlyPriceCents
    : null;

  const planDisplayName =
    subscription?.planName ?? currentPlan?.name ?? t('subscription.noPlanSelected');

  const secondaryBtnCls =
    'inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border border-[#E5E7EB] bg-white px-3.5 py-2 text-[13px] font-semibold text-[#17191C] hover:bg-[#F7F8FA] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] disabled:opacity-50';
  const primaryBtnCls =
    'inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-[#2F80ED] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#1D64D8] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] focus-visible:ring-offset-1 disabled:opacity-50';

  return (
    <section
      aria-labelledby="subscription-status-heading"
      className="rounded-[16px] border border-[#E5E7EB] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-5"
    >
      {/* Top row: identity + plan + actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#667085]">
            <Building2 className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" aria-hidden="true" />
            <span className="truncate">{businessName}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="subscription-status-heading"
              className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-[#17191C]"
            >
              {planDisplayName}
            </h2>
            {subscription && (
              <SubscriptionStatusBadge
                status={status}
                isLegacyMigration={isLegacyMigration}
              />
            )}
          </div>

          {isTrialing && subscription?.planName && (
            <p className="text-[14px] font-medium text-[#334155]">
              {t('subscription.enjoyingPlanHeading', {
                plan: subscription.planName,
              })}
            </p>
          )}
        </div>

        {/* Right side: USD billing price & interval (only when an actual plan exists) */}
        <div className="flex flex-wrap items-center gap-3 sm:flex-col sm:items-end">
          {displayedPriceCents !== null && (
            <div className="text-left sm:text-right">
              <div className="flex items-baseline gap-1 tabular-nums sm:justify-end">
                <span className="text-[24px] font-bold tracking-[-0.02em] text-[#17191C]">
                  {formatUsdCents(displayedPriceCents, locale)}
                </span>
                <span className="text-[12px] font-medium text-[#667085]">
                  USD {t('subscription.perMonth')}
                </span>
              </div>
              <p className="mt-0.5 text-[12px] text-[#667085] tabular-nums">
                {interval === 'annual' && annualPriceCents !== null
                  ? t('subscription.statusCard.annualCycleSummary', {
                      total: formatUsdCents(annualPriceCents, locale),
                    })
                  : t('subscription.statusCard.monthlyCycleSummary')}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Trial progress + reassuring no-card assurances */}
      {isTrialing && subscription && (
        <div className="space-y-4">
          <TrialProgress
            trialStartedAt={subscription.trialStartedAt}
            trialEndsAt={subscription.trialEndsAt}
            trialDaysRemaining={subscription.trialDaysRemaining}
            locale={locale}
          />

          <div className="flex items-start gap-2.5 rounded-[12px] border border-[#CFE2FF] bg-[#F5F9FF] px-4 py-3 text-[13px] text-[#1E3A5F]">
            <Sparkles
              className="mt-0.5 h-4 w-4 shrink-0 text-[#2F80ED]"
              aria-hidden="true"
            />
            <p className="leading-relaxed">
              {t('subscription.trialNoAutoChargeAssurance')}
            </p>
          </div>
        </div>
      )}

      {/* Active subscription dates (only real backend period dates, never invented) */}
      {status === 'active' && !isLegacyMigration && subscription && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[#ECEEF2] pt-4 text-[13px] text-[#475569] tabular-nums">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#15803D]">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('subscription.statusMessages.active')}</span>
          </span>
          {subscription.currentPeriodStart && (
            <span>
              {t('subscription.periodStartLabel', {
                date: formatSubscriptionDate(subscription.currentPeriodStart, locale),
              })}
            </span>
          )}
          {subscription.currentPeriodEnd && (
            <span>
              {t('subscription.periodEndLabel', {
                date: formatSubscriptionDate(subscription.currentPeriodEnd, locale),
              })}
            </span>
          )}
        </div>
      )}

      {/* Legacy migration notice */}
      {isLegacyMigration && (
        <div className="flex items-start gap-2.5 rounded-[12px] border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-3 text-[13px] text-[#334155]">
          <ShieldCheck
            className="mt-0.5 h-4 w-4 shrink-0 text-[#2F80ED]"
            aria-hidden="true"
          />
          <p className="leading-relaxed">{t('subscription.legacyMigrationNotice')}</p>
        </div>
      )}

      {/* Past due notice */}
      {status === 'past_due' && !isLegacyMigration && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[12px] border border-[#F59E0B]/40 bg-[#FFFBEB] px-4 py-3 text-[13px] text-[#78350F]"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]"
            aria-hidden="true"
          />
          <p className="leading-relaxed">{t('subscription.statusMessages.past_due')}</p>
        </div>
      )}

      {/* Read-only / Expired / Canceled / Suspended / Inactive notices */}
      {!isLegacyMigration &&
        (isReadOnly ||
          status === 'expired' ||
          status === 'canceled' ||
          status === 'suspended' ||
          status === 'inactive') && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[12px] border border-[#F59E0B]/40 bg-[#FFFBEB] px-4 py-3 text-[13px] text-[#78350F]"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]"
              aria-hidden="true"
            />
            <div className="space-y-1 leading-relaxed">
              <p className="font-semibold text-[#78350F]">
                {status === 'expired'
                  ? t('subscription.expiredBannerTitle')
                  : t(`subscription.statusMessages.${status}`)}
              </p>
              <p>
                {status === 'expired'
                  ? t('subscription.expiredBannerDesc')
                  : t('subscription.dataAlwaysSafeNote')}
              </p>
            </div>
          </div>
        )}

      {/* Footer action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECEEF2] pt-4">
        <p className="text-[12px] leading-relaxed text-[#667085] max-w-[460px]">
          {t('subscription.stripePendingNote')}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isLoading}
            onClick={onRefresh}
            className={secondaryBtnCls}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 shrink-0 ${isLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{t('subscription.refreshBtn')}</span>
          </button>

          {isOwner && (
            <>
              <button
                type="button"
                onClick={onComparePlans}
                className={secondaryBtnCls}
              >
                <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t('subscription.comparePlansBtn')}</span>
              </button>

              <button
                type="button"
                onClick={onScrollToPlans}
                className={primaryBtnCls}
              >
                <Crown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {isTrialing
                    ? t('subscription.changePlanBtn')
                    : t('subscription.viewPlansBtn')}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
