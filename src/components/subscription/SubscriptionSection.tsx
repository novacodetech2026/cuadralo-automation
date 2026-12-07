import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Check, Loader2 } from 'lucide-react';
import { SubscriptionStatusBadge } from '../ui/SubscriptionGate';
import { getLocaleForLanguage } from '../../i18n';
import { useCuadralo } from '../../store/CuadraloContext';
import type {
  PlanDowngradePreview,
  SubscriptionBillingInterval,
  SubscriptionPlan,
  SubscriptionPlanCode,
} from '../../types/cuadralo';
import { BillingIntervalToggle } from './BillingIntervalToggle';
import { ChangePlanDialog } from './ChangePlanDialog';
import { PlanComparisonTable } from './PlanComparisonTable';
import { SubscriptionFaq } from './SubscriptionFaq';
import { SubscriptionPlanCard } from './SubscriptionPlanCard';
import { SubscriptionStatusCard } from './SubscriptionStatusCard';
import { SubscriptionUsageCard } from './SubscriptionUsageCard';

export function SubscriptionSection() {
  const { t } = useTranslation();
  const {
    currentBusiness,
    businessMembership,
    userLanguage,
    subscriptionPlans,
    entitlements,
    isSubscriptionLoading,
    refreshSubscription,
    refreshSubscriptionPlans,
    startBusinessTrial,
    changeTrialPlan,
    getDowngradePreview,
  } = useCuadralo();

  const isOwner = businessMembership?.role === 'owner';
  const isManager =
    businessMembership?.role === 'owner' || businessMembership?.role === 'admin';
  const locale = getLocaleForLanguage(userLanguage);
  const sub = entitlements?.subscription ?? null;

  const plansSectionRef = useRef<HTMLElement | null>(null);
  const comparisonSectionRef = useRef<HTMLDivElement | null>(null);

  const [selectedInterval, setSelectedInterval] =
    useState<SubscriptionBillingInterval>(sub?.billingInterval ?? 'monthly');
  const [comparisonExpanded, setComparisonExpanded] = useState(false);

  // Dialog confirmation state (S03.07)
  const [pendingTargetPlanCode, setPendingTargetPlanCode] =
    useState<SubscriptionPlanCode | null>(null);
  const [downgradePreview, setDowngradePreview] =
    useState<PlanDowngradePreview | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (currentBusiness?.id) {
      void refreshSubscription(currentBusiness.id);
    }
    if (subscriptionPlans.length === 0) {
      void refreshSubscriptionPlans().catch(() => undefined);
    }
  }, [
    currentBusiness?.id,
    refreshSubscription,
    refreshSubscriptionPlans,
    subscriptionPlans.length,
  ]);

  useEffect(() => {
    if (sub?.billingInterval) {
      setSelectedInterval(sub.billingInterval);
    }
  }, [sub?.billingInterval]);

  const sortedPlans = useMemo(
    () => [...subscriptionPlans].sort((a, b) => a.sortOrder - b.sortOrder),
    [subscriptionPlans]
  );

  const currentPlan = useMemo<SubscriptionPlan | null>(() => {
    if (!sub?.planCode) return null;
    return sortedPlans.find((p) => p.code === sub.planCode) ?? null;
  }, [sortedPlans, sub?.planCode]);

  const pendingTargetPlan = useMemo<SubscriptionPlan | null>(() => {
    if (!pendingTargetPlanCode) return null;
    return sortedPlans.find((p) => p.code === pendingTargetPlanCode) ?? null;
  }, [sortedPlans, pendingTargetPlanCode]);

  const canSwitchTrialPlan =
    isOwner && sub?.status === 'trialing' && !entitlements?.isLegacyMigration;
  const canStartTrial =
    isOwner &&
    sub != null &&
    !sub.trialUsed &&
    (sub.status === 'inactive' || Boolean(entitlements?.isLegacyMigration));
  const isPaidCheckoutPending =
    isOwner &&
    !canSwitchTrialPlan &&
    !canStartTrial &&
    (sub?.status === 'expired' ||
      sub?.status === 'canceled' ||
      sub?.status === 'past_due' ||
      sub?.status === 'suspended' ||
      sub?.status === 'active');

  // Load real backend downgrade preview whenever owner opens dialog for another plan during trial
  useEffect(() => {
    if (
      !pendingTargetPlanCode ||
      !canSwitchTrialPlan ||
      pendingTargetPlanCode === sub?.planCode
    ) {
      setDowngradePreview(null);
      setIsLoadingPreview(false);
      return;
    }

    let cancelled = false;
    setIsLoadingPreview(true);
    void getDowngradePreview(pendingTargetPlanCode)
      .then((preview) => {
        if (!cancelled) {
          setDowngradePreview(preview);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDowngradePreview(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingPreview(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [canSwitchTrialPlan, getDowngradePreview, pendingTargetPlanCode, sub?.planCode]);

  const scrollToElement = (el: HTMLElement | null) => {
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleOpenPlanConfirmation = (planCode: SubscriptionPlanCode) => {
    if (!isOwner) return;
    setActionError(null);
    setActionSuccess(null);

    if (canSwitchTrialPlan || canStartTrial) {
      setPendingTargetPlanCode(planCode);
    }
  };

  const handleConfirmPlanAction = async () => {
    if (!isOwner || !pendingTargetPlanCode || isMutating) return;
    setActionError(null);
    setActionSuccess(null);
    setIsMutating(true);
    try {
      if (canSwitchTrialPlan) {
        await changeTrialPlan(pendingTargetPlanCode, selectedInterval);
        setActionSuccess(t('subscription.planUpdatedSuccess'));
      } else if (canStartTrial) {
        await startBusinessTrial(pendingTargetPlanCode, selectedInterval);
        setActionSuccess(t('subscription.trialStartedSuccess'));
      }
      setPendingTargetPlanCode(null);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : t('common.errorGeneric')
      );
    } finally {
      setIsMutating(false);
    }
  };

  // Employee view: strictly minimal operational status (no pricing, no billing details, no upgrade CTAs)
  if (!isManager) {
    return (
      <section className="rounded-[16px] border border-[#E5E7EB] bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
        <div>
          <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[#17191C]">
            {t('account.billingSection.title')}
          </h2>
          <p className="mt-0.5 text-[13px] text-[#667085]">
            {t('subscription.employeeSummarySubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#E5E7EB] bg-[#FAFBFD] px-4 py-3.5">
          <div>
            <p className="text-[12px] font-medium text-[#667085]">
              {t('subscription.currentPlanLabel')}
            </p>
            <p className="mt-0.5 text-[15px] font-semibold text-[#17191C]">
              {sub?.planName ?? t('subscription.noPlanSelected')}
            </p>
          </div>
          {sub && (
            <SubscriptionStatusBadge
              status={sub.status}
              isLegacyMigration={entitlements?.isLegacyMigration}
            />
          )}
        </div>

        <p className="text-[12px] text-[#667085]">
          {t('subscription.ownerOnlyNote')}
        </p>
      </section>
    );
  }

  const maxDiscount =
    sortedPlans[0]?.annualDiscountPercentage ?? 20;

  return (
    <div className="space-y-6">
      {/* Inline confirmation feedback */}
      {actionSuccess && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-[12px] border border-[#BBF7D0] bg-[#ECFDF5] px-4 py-3 text-[13px] font-medium text-[#15803D]"
        >
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {actionError && !pendingTargetPlanCode && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#B42328]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {/* 1. Primary Subscription Status Card */}
      <SubscriptionStatusCard
        businessName={currentBusiness?.name ?? ''}
        subscription={sub}
        currentPlan={currentPlan}
        isLegacyMigration={Boolean(entitlements?.isLegacyMigration)}
        isReadOnly={Boolean(entitlements?.isReadOnly)}
        isOwner={isOwner}
        isLoading={isSubscriptionLoading}
        locale={locale}
        onRefresh={() => void refreshSubscription()}
        onScrollToPlans={() => scrollToElement(plansSectionRef.current)}
        onComparePlans={() => {
          setComparisonExpanded(true);
          requestAnimationFrame(() =>
            scrollToElement(comparisonSectionRef.current)
          );
        }}
      />

      {/* 2. Real-time Plan Usage Meters (Products, Team, Cuadralo AI) */}
      {entitlements && (
        <SubscriptionUsageCard usage={entitlements.usage} locale={locale} />
      )}

      {!isOwner && (
        <p className="text-[12px] text-[#667085]">
          {t('subscription.ownerOnlyNote')}
        </p>
      )}

      {/* 3. Owner-only Commercial Plans Showcase, Billing Toggle & Comparison */}
      {isOwner && (
        <section
          ref={plansSectionRef}
          aria-labelledby="subscription-plans-heading"
          className="space-y-5 pt-1"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1">
              <h3
                id="subscription-plans-heading"
                className="text-[17px] font-semibold tracking-[-0.015em] text-[#17191C]"
              >
                {canSwitchTrialPlan
                  ? t('subscription.switchTrialPlanTitle')
                  : t('subscription.availablePlansTitle')}
              </h3>
              <p className="text-[13px] text-[#526075]">
                {canSwitchTrialPlan
                  ? t('subscription.switchTrialPlanNote')
                  : t('subscription.trialNoCardNote')}
              </p>
            </div>

            <BillingIntervalToggle
              value={selectedInterval}
              onChange={setSelectedInterval}
              discountPercentage={maxDiscount}
            />
          </div>

          {sortedPlans.length === 0 ? (
            <div className="flex items-center justify-center gap-2 rounded-[16px] border border-[#E5E7EB] bg-white py-10 text-[13px] text-[#667085]">
              <Loader2 className="h-4 w-4 animate-spin text-[#2F80ED]" aria-hidden="true" />
              <span>{t('common.loading')}</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {sortedPlans.map((plan) => {
                const isSamePlan = sub?.planCode === plan.code;
                const isSamePlanAndInterval =
                  isSamePlan &&
                  (sub?.billingInterval ?? 'monthly') === selectedInterval;

                let ctaLabel = t('subscription.selectPlanBtn');
                let ctaDisabled = false;

                if (canSwitchTrialPlan) {
                  if (isSamePlanAndInterval) {
                    ctaLabel = t('subscription.currentPlanBtn');
                    ctaDisabled = true;
                  } else if (isSamePlan) {
                    ctaLabel =
                      selectedInterval === 'annual'
                        ? t('subscription.switchToAnnualBtn')
                        : t('subscription.switchToMonthlyBtn');
                  } else {
                    ctaLabel = t('subscription.switchToPlanBtn', {
                      plan: plan.name,
                    });
                  }
                } else if (canStartTrial) {
                  ctaLabel = t('subscription.startFreeTrialBtn');
                } else if (isPaidCheckoutPending) {
                  ctaLabel = isSamePlan
                    ? t('subscription.currentPlanBtn')
                    : t('subscription.checkoutComingSoonBtn');
                  ctaDisabled = true;
                }

                return (
                  <SubscriptionPlanCard
                    key={plan.code}
                    plan={plan}
                    billingInterval={selectedInterval}
                    locale={locale}
                    isCurrent={isSamePlan && !entitlements?.isLegacyMigration}
                    ctaLabel={ctaLabel}
                    ctaDisabled={ctaDisabled}
                    onSelect={() => handleOpenPlanConfirmation(plan.code)}
                  />
                );
              })}
            </div>
          )}

          {isPaidCheckoutPending && (
            <p className="text-[12px] text-[#667085]">
              {t('subscription.paidCheckoutUnavailableNotice')}
            </p>
          )}

          {/* Expandable 6-category Plan Comparison Table */}
          <div ref={comparisonSectionRef}>
            <PlanComparisonTable
              plans={sortedPlans}
              currentPlanCode={
                entitlements?.isLegacyMigration ? null : sub?.planCode ?? null
              }
              locale={locale}
              expanded={comparisonExpanded}
              onExpandedChange={setComparisonExpanded}
            />
          </div>

          {/* 8 Real-world Subscription FAQs */}
          <SubscriptionFaq />
        </section>
      )}

      {/* Controlled Plan Change / Trial Activation Confirmation Modal */}
      <ChangePlanDialog
        open={Boolean(pendingTargetPlanCode)}
        mode={canSwitchTrialPlan ? 'switch_trial' : 'start_trial'}
        currentPlan={entitlements?.isLegacyMigration ? null : currentPlan}
        targetPlan={pendingTargetPlan}
        currentInterval={sub?.billingInterval ?? 'monthly'}
        targetInterval={selectedInterval}
        trialEndsAt={sub?.trialEndsAt}
        downgradePreview={downgradePreview}
        isLoadingPreview={isLoadingPreview}
        isSubmitting={isMutating}
        errorMessage={actionError}
        locale={locale}
        onClose={() => {
          if (!isMutating) {
            setPendingTargetPlanCode(null);
            setActionError(null);
          }
        }}
        onConfirm={() => void handleConfirmPlanAction()}
      />
    </div>
  );
}
