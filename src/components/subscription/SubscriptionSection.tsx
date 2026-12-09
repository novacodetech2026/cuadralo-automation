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
import { SubscriptionFaq } from './SubscriptionFaq';
import { SubscriptionPlanCard } from './SubscriptionPlanCard';
import { SubscriptionStatusCard } from './SubscriptionStatusCard';

export function SubscriptionSection() {
  const { t } = useTranslation();
  const {
    currentBusiness,
    businessMembership,
    userLanguage,
    subscriptionPlans,
    entitlements,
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
  const isLegacyMigration = Boolean(entitlements?.isLegacyMigration);

  const plansSectionRef = useRef<HTMLElement | null>(null);

  const [selectedInterval, setSelectedInterval] =
    useState<SubscriptionBillingInterval>(sub?.billingInterval ?? 'monthly');

  // Dialog confirmation state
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
    isOwner && sub?.status === 'trialing' && !isLegacyMigration;
  const canStartTrial =
    isOwner &&
    sub != null &&
    !sub.trialUsed &&
    sub.status === 'inactive' &&
    !isLegacyMigration;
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
  }, [
    canSwitchTrialPlan,
    getDowngradePreview,
    pendingTargetPlanCode,
    sub?.planCode,
  ]);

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
      <section className="rounded-[16px] border border-border bg-surface p-4 sm:p-6 space-y-4">
        <div>
          <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-text-primary">
            {t('account.billingSection.title')}
          </h2>
          <p className="mt-0.5 text-[13px] text-text-secondary">
            {t('subscription.employeeSummarySubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-border bg-app-bg px-4 py-3.5">
          <div>
            <p className="text-[12px] font-medium text-text-secondary">
              {t('subscription.currentPlanLabel')}
            </p>
            <p className="mt-0.5 text-[15px] font-semibold text-text-primary">
              {isLegacyMigration
                ? t('subscription.status.legacy_migration')
                : sub?.planName ?? t('subscription.noPlanSelected')}
            </p>
          </div>
          {sub && (
            <SubscriptionStatusBadge
              status={sub.status}
              isLegacyMigration={isLegacyMigration}
            />
          )}
        </div>

        <p className="text-[12px] text-text-secondary">
          {t('subscription.ownerOnlyNote')}
        </p>
      </section>
    );
  }

  const maxDiscount = sortedPlans[0]?.annualDiscountPercentage ?? 20;

  return (
    <div className="@container space-y-8 pb-8 overflow-x-clip">
      {/* Inline confirmation feedback */}
      {actionSuccess && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-[12px] border border-success-border bg-success-soft px-4 py-3 text-[13px] font-medium text-success-text"
        >
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {actionError && !pendingTargetPlanCode && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[12px] border border-danger-border bg-danger-soft px-4 py-3 text-[13px] text-danger-text"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>{actionError}</span>
        </div>
      )}

      {/* 1. Compact Subscription Status Card */}
      <SubscriptionStatusCard
        businessName={currentBusiness?.name ?? ''}
        subscription={sub}
        currentPlan={currentPlan}
        isLegacyMigration={isLegacyMigration}
        isReadOnly={Boolean(entitlements?.isReadOnly)}
        isOwner={isOwner}
        locale={locale}
        onScrollToPlans={() => scrollToElement(plansSectionRef.current)}
      />

      {!isOwner && (
        <p className="text-[12px] text-text-secondary">
          {t('subscription.ownerOnlyNote')}
        </p>
      )}

      {/* 2. Owner-only Plans Grid & Minimalist FAQ */}
      {isOwner && (
        <section
          ref={plansSectionRef}
          aria-labelledby="subscription-plans-heading"
          className="space-y-6"
        >
          <div className="flex flex-col gap-3.5 @[600px]:flex-row @[600px]:items-center @[600px]:justify-between">
            <div className="space-y-0.5">
              <h3
                id="subscription-plans-heading"
                className="text-[18px] font-semibold tracking-[-0.02em] text-text-primary"
              >
                {canSwitchTrialPlan
                  ? t('subscription.switchTrialPlanTitle')
                  : t('subscription.availablePlansTitle')}
              </h3>
              <p className="text-[13px] text-text-secondary">
                {canSwitchTrialPlan
                  ? t('subscription.switchTrialPlanNote')
                  : t('subscription.trialNoCardNote')}
              </p>
            </div>

            <div className="shrink-0">
              <BillingIntervalToggle
                value={selectedInterval}
                onChange={setSelectedInterval}
                discountPercentage={maxDiscount}
              />
            </div>
          </div>

          {sortedPlans.length === 0 ? (
            <div className="flex items-center justify-center gap-2 rounded-[16px] border border-border bg-surface py-12 text-[13px] text-text-secondary">
              <Loader2
                className="h-4 w-4 animate-spin text-primary-text"
                aria-hidden="true"
              />
              <span>{t('common.loading')}</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 @[520px]:grid-cols-2 @[700px]:grid-cols-3 items-stretch">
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
                } else if (isLegacyMigration) {
                  ctaLabel = t('subscription.selectPlanBtn');
                  ctaDisabled = true;
                }

                return (
                  <SubscriptionPlanCard
                    key={plan.code}
                    plan={plan}
                    billingInterval={selectedInterval}
                    locale={locale}
                    isCurrent={isSamePlan && !isLegacyMigration}
                    ctaLabel={ctaLabel}
                    ctaDisabled={ctaDisabled}
                    onSelect={() => handleOpenPlanConfirmation(plan.code)}
                  />
                );
              })}
            </div>
          )}

          {/* 3. Minimalist FAQ Accordion */}
          <SubscriptionFaq />
        </section>
      )}

      {/* Controlled Plan Change / Trial Activation Confirmation Modal */}
      <ChangePlanDialog
        open={Boolean(pendingTargetPlanCode)}
        mode={canSwitchTrialPlan ? 'switch_trial' : 'start_trial'}
        currentPlan={isLegacyMigration ? null : currentPlan}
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
