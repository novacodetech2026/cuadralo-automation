import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Calendar,
  Check,
  Crown,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  SubscriptionStatusBadge,
  UsageProgressRow,
} from '../ui';
import { getLocaleForLanguage } from '../../i18n';
import { useCuadralo } from '../../store/CuadraloContext';
import type {
  PlanDowngradePreview,
  SubscriptionBillingInterval,
  SubscriptionPlan,
  SubscriptionPlanCode,
} from '../../types/cuadralo';
import {
  computeAnnualMonthlyEquivalentCents,
  formatUsdCents,
} from '../../utils/subscriptionEntitlements';

function formatShortDate(iso: string | null | undefined, locale: string): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
    }).format(parsed);
  } catch {
    return parsed.toISOString().slice(0, 10);
  }
}

function getPlanFeatureSummary(
  plan: SubscriptionPlan,
  t: (key: string, opts?: Record<string, unknown>) => string
): string[] {
  const f = plan.features;
  const lines: string[] = [];

  if (f.products) {
    lines.push(
      f.products.unlimited
        ? t('subscription.planHighlights.productsUnlimited')
        : t('subscription.planHighlights.productsLimited', {
            count: f.products.limit ?? 0,
          })
    );
  }

  if (f.team_members) {
    lines.push(
      f.team_members.unlimited
        ? t('subscription.planHighlights.teamUnlimited')
        : t('subscription.planHighlights.teamLimited', {
            count: f.team_members.limit ?? 1,
          })
    );
  }

  if (f.ai_queries) {
    lines.push(
      f.ai_queries.unlimited
        ? t('subscription.planHighlights.aiUnlimited')
        : t('subscription.planHighlights.aiLimited', {
            count: f.ai_queries.limit ?? 0,
          })
    );
  }

  lines.push(t('subscription.planHighlights.unlimitedOperations'));

  if (f.advanced_reports?.enabled) {
    lines.push(t('subscription.planHighlights.advancedReports'));
  }
  if (f.bulk_import?.enabled) {
    lines.push(t('subscription.planHighlights.bulkImport'));
  }
  if (f.advanced_export?.enabled) {
    lines.push(t('subscription.planHighlights.advancedExport'));
  }
  if (f.priority_support?.enabled) {
    lines.push(t('subscription.planHighlights.prioritySupport'));
  }

  return lines;
}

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

  const [showPlansPanel, setShowPlansPanel] = useState(false);
  const [selectedInterval, setSelectedInterval] =
    useState<SubscriptionBillingInterval>(sub?.billingInterval ?? 'monthly');
  const [selectedPlanCode, setSelectedPlanCode] = useState<SubscriptionPlanCode>(
    sub?.planCode ?? 'pro'
  );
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
    if (sub?.planCode) {
      setSelectedPlanCode(sub.planCode);
    }
    if (sub?.billingInterval) {
      setSelectedInterval(sub.billingInterval);
    }
  }, [sub?.planCode, sub?.billingInterval]);

  useEffect(() => {
    if (
      !showPlansPanel ||
      !isOwner ||
      !sub ||
      sub.status !== 'trialing' ||
      selectedPlanCode === sub.planCode
    ) {
      setDowngradePreview(null);
      return;
    }

    let cancelled = false;
    setIsLoadingPreview(true);
    void getDowngradePreview(selectedPlanCode)
      .then((preview) => {
        if (!cancelled) {
          setDowngradePreview(preview);
        }
      })
      .catch(() => {
        if (!cancelled) setDowngradePreview(null);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingPreview(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    getDowngradePreview,
    isOwner,
    selectedPlanCode,
    showPlansPanel,
    sub,
  ]);

  const sortedPlans = useMemo(
    () => [...subscriptionPlans].sort((a, b) => a.sortOrder - b.sortOrder),
    [subscriptionPlans]
  );

  const cardCls =
    'rounded-[14px] border border-[#E7E9ED] bg-white p-5 sm:p-6 space-y-5';
  const primaryBtnCls =
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[10px] bg-[#2F80ED] px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-[#1D64D8] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
  const secondaryBtnCls =
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border border-[#E7E9ED] bg-white px-4 py-2.5 text-[13px] font-semibold text-[#17191C] hover:bg-[#F7F8FA] transition-colors cursor-pointer disabled:opacity-50';

  // Employee view: strictly minimal operational status (no pricing, no billing details, no upgrade CTAs)
  if (!isManager) {
    return (
      <section className={cardCls}>
        <div>
          <h2 className="text-[17px] font-semibold text-[#17191C]">
            {t('account.billingSection.title')}
          </h2>
          <p className="mt-0.5 text-[13px] text-[#667085]">
            {t('subscription.employeeSummarySubtitle')}
          </p>
        </div>

        <div className="rounded-[12px] border border-[#E7E9ED] bg-[#FAFBFD] p-4 flex flex-wrap items-center justify-between gap-3">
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

  const canSwitchTrialPlan = isOwner && sub?.status === 'trialing';
  const canStartTrial =
    isOwner &&
    sub != null &&
    !sub.trialUsed &&
    (sub.status === 'inactive' || Boolean(entitlements?.isLegacyMigration));

  const hasDowngradeConflicts = Boolean(
    downgradePreview &&
      (downgradePreview.productsExceedLimit || downgradePreview.membersExceedLimit)
  );

  async function handleConfirmPlanAction() {
    if (!isOwner || isMutating) return;
    setActionError(null);
    setActionSuccess(null);
    setIsMutating(true);
    try {
      if (canSwitchTrialPlan) {
        await changeTrialPlan(selectedPlanCode, selectedInterval);
        setActionSuccess(t('subscription.planUpdatedSuccess'));
      } else if (canStartTrial) {
        await startBusinessTrial(selectedPlanCode, selectedInterval);
        setActionSuccess(t('subscription.trialStartedSuccess'));
      }
      setShowPlansPanel(false);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : t('common.errorGeneric')
      );
    } finally {
      setIsMutating(false);
    }
  }

  const teamDetailText = entitlements
    ? t('subscription.usage.teamDetail', {
        members: entitlements.usage.teamMembers.activeMembers ?? 0,
        pending: entitlements.usage.teamMembers.pendingInvitations ?? 0,
      })
    : undefined;

  const aiDetailText = entitlements?.usage.aiQueries.periodEnd
    ? t('subscription.usage.aiResetDate', {
        date: formatShortDate(entitlements.usage.aiQueries.periodEnd, locale),
      })
    : undefined;

  return (
    <div className="space-y-5">
      <section className={cardCls}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-semibold text-[#17191C]">
              {t('account.billingSection.title')}
            </h2>
            <p className="mt-0.5 text-[13px] text-[#667085]">
              {t('account.billingSection.subtitle')}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isSubscriptionLoading}
              onClick={() => void refreshSubscription()}
              className={secondaryBtnCls}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 shrink-0 ${
                  isSubscriptionLoading ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              />
              <span>{t('subscription.refreshBtn')}</span>
            </button>
            {isOwner && (
              <button
                type="button"
                onClick={() => {
                  setActionError(null);
                  setActionSuccess(null);
                  setShowPlansPanel((prev) => !prev);
                }}
                className={primaryBtnCls}
              >
                <Crown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {showPlansPanel
                    ? t('common.close')
                    : t('subscription.viewPlansBtn')}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Status summary card */}
        <div className="rounded-[12px] border border-[#E7E9ED] bg-[#FAFBFD] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-[0.05em] text-[#667085]">
                {t('subscription.currentPlanLabel')}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2.5">
                <p className="text-[18px] font-semibold text-[#17191C]">
                  {sub?.planName ?? t('subscription.noPlanSelected')}
                </p>
                {sub && (
                  <SubscriptionStatusBadge
                    status={sub.status}
                    isLegacyMigration={entitlements?.isLegacyMigration}
                  />
                )}
              </div>
            </div>

            {sub?.billingInterval && (
              <div className="text-left sm:text-right">
                <p className="text-[12px] text-[#667085]">
                  {t('subscription.billingIntervalLabel')}
                </p>
                <p className="text-[14px] font-semibold text-[#17191C]">
                  {sub.billingInterval === 'annual'
                    ? t('subscription.interval.annual')
                    : t('subscription.interval.monthly')}
                </p>
              </div>
            )}
          </div>

          {sub?.status === 'trialing' && (
            <div className="grid grid-cols-1 gap-3 border-t border-[#E7E9ED] pt-3.5 sm:grid-cols-2">
              <div className="flex items-center gap-2.5 text-[13px] text-[#334155]">
                <Sparkles
                  className="h-4 w-4 shrink-0 text-[#2F80ED]"
                  aria-hidden="true"
                />
                <span>
                  {t('subscription.trialRemainingDays', {
                    count: sub.trialDaysRemaining ?? 0,
                  })}
                </span>
              </div>
              <div className="flex items-center gap-2.5 text-[13px] text-[#334155]">
                <Calendar
                  className="h-4 w-4 shrink-0 text-[#667085]"
                  aria-hidden="true"
                />
                <span>
                  {t('subscription.trialEndsOn', {
                    date: formatShortDate(sub.trialEndsAt, locale),
                  })}
                </span>
              </div>
            </div>
          )}

          {entitlements?.isReadOnly && (
            <div className="flex items-start gap-2.5 rounded-[10px] border border-[#F59E0B]/35 bg-[#FFFBEB] px-3.5 py-3 text-[13px] text-[#78350F]">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]"
                aria-hidden="true"
              />
              <span>{t('subscription.expiredReadOnlyMessage')}</span>
            </div>
          )}

          {entitlements?.isLegacyMigration && (
            <div className="flex items-start gap-2.5 rounded-[10px] border border-[#CBD5E1] bg-white px-3.5 py-3 text-[13px] text-[#475569]">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-[#2F80ED]"
                aria-hidden="true"
              />
              <span>{t('subscription.legacyMigrationNotice')}</span>
            </div>
          )}

          <p className="text-[12px] text-[#667085]">
            {t('subscription.stripePendingNote')}
          </p>
        </div>

        {actionSuccess && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-[10px] border border-[#BBF7D0] bg-[#ECFDF5] px-3.5 py-2.5 text-[13px] font-medium text-[#15803D]"
          >
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{actionSuccess}</span>
          </div>
        )}

        {actionError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-[13px] text-[#B42328]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{actionError}</span>
          </div>
        )}

        {/* Usage meters */}
        {entitlements && (
          <div className="space-y-4 pt-1">
            <div>
              <h3 className="text-[15px] font-semibold text-[#17191C]">
                {t('subscription.usage.title')}
              </h3>
              <p className="text-[12px] text-[#667085]">
                {t('subscription.usage.subtitle')}
              </p>
            </div>

            <div className="space-y-4 rounded-[12px] border border-[#E7E9ED] bg-white p-4">
              <UsageProgressRow
                label={t('subscription.usage.products')}
                metric={entitlements.usage.products}
              />
              <div className="border-t border-[#F1F3F6]" />
              <UsageProgressRow
                label={t('subscription.usage.teamMembers')}
                metric={entitlements.usage.teamMembers}
                detailText={teamDetailText}
              />
              <div className="border-t border-[#F1F3F6]" />
              <UsageProgressRow
                label={t('subscription.usage.aiQueries')}
                metric={entitlements.usage.aiQueries}
                detailText={aiDetailText}
              />
            </div>
          </div>
        )}

        {!isOwner && (
          <p className="text-[12px] text-[#667085]">
            {t('subscription.ownerOnlyNote')}
          </p>
        )}
      </section>

      {/* Owner-only inline plans comparison & trial plan switcher */}
      {isOwner && showPlansPanel && (
        <section className={cardCls}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-[16px] font-semibold text-[#17191C]">
                {canSwitchTrialPlan
                  ? t('subscription.switchTrialPlanTitle')
                  : t('subscription.availablePlansTitle')}
              </h3>
              <p className="mt-0.5 text-[13px] text-[#667085]">
                {canSwitchTrialPlan
                  ? t('subscription.switchTrialPlanNote')
                  : t('subscription.trialNoCardNote')}
              </p>
            </div>

            <div
              role="group"
              aria-label={t('subscription.billingIntervalLabel')}
              className="inline-flex rounded-[10px] border border-[#E7E9ED] bg-[#F7F8FA] p-1"
            >
              <button
                type="button"
                onClick={() => setSelectedInterval('monthly')}
                className={`rounded-[8px] px-3 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                  selectedInterval === 'monthly'
                    ? 'bg-white text-[#17191C] shadow-xs'
                    : 'text-[#667085] hover:text-[#17191C]'
                }`}
              >
                {t('subscription.interval.monthly')}
              </button>
              <button
                type="button"
                onClick={() => setSelectedInterval('annual')}
                className={`rounded-[8px] px-3 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                  selectedInterval === 'annual'
                    ? 'bg-white text-[#17191C] shadow-xs'
                    : 'text-[#667085] hover:text-[#17191C]'
                }`}
              >
                {t('subscription.interval.annualSave20')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {sortedPlans.map((plan) => {
              const isSelected = selectedPlanCode === plan.code;
              const isCurrent = sub?.planCode === plan.code;
              const monthlyEquivCents = computeAnnualMonthlyEquivalentCents(
                plan.annualPriceCents
              );
              const highlights = getPlanFeatureSummary(plan, (key, opts) =>
                opts ? String(t(key, opts)) : String(t(key))
              );

              return (
                <button
                  key={plan.code}
                  type="button"
                  onClick={() => setSelectedPlanCode(plan.code)}
                  className={`flex flex-col justify-between rounded-[14px] border p-4 text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#2F80ED] bg-[#EAF3FF]/45 shadow-[0_0_0_1px_rgba(47,128,237,0.2)]'
                      : 'border-[#E7E9ED] bg-white hover:border-[#CBD5E1]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[16px] font-semibold text-[#17191C]">
                        {plan.name}
                      </span>
                      {isCurrent && (
                        <span className="rounded-[6px] bg-[#EAF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D64D8]">
                          {t('subscription.currentBadge')}
                        </span>
                      )}
                    </div>

                    <div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-[24px] font-bold tracking-[-0.02em] text-[#17191C] tabular-nums">
                          {formatUsdCents(
                            selectedInterval === 'annual'
                              ? monthlyEquivCents
                              : plan.monthlyPriceCents,
                            locale
                          )}
                        </span>
                        <span className="text-[12px] text-[#667085]">
                          {t('subscription.perMonth')}
                        </span>
                      </div>
                      {selectedInterval === 'annual' && (
                        <p className="mt-0.5 text-[12px] font-medium text-[#15803D]">
                          {t('subscription.billedAnnuallyTotal', {
                            total: formatUsdCents(plan.annualPriceCents, locale),
                            discount: plan.annualDiscountPercentage,
                          })}
                        </p>
                      )}
                    </div>

                    <p className="text-[12px] text-[#526075]">
                      {t(`subscription.planDescriptions.${plan.code}`)}
                    </p>

                    <ul className="space-y-1.5 pt-1">
                      {highlights.map((item) => (
                        <li
                          key={item}
                          className="flex items-start gap-2 text-[12px] text-[#334155]"
                        >
                          <Check
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2F80ED]"
                            aria-hidden="true"
                          />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Downgrade warning preview when switching to a lower plan */}
          {isLoadingPreview && (
            <div className="flex items-center gap-2 text-[12px] text-[#667085]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>{t('common.loading')}</span>
            </div>
          )}

          {downgradePreview && hasDowngradeConflicts && (
            <div className="rounded-[12px] border border-[#F59E0B]/35 bg-[#FFFBEB] p-4 space-y-2 text-[13px] text-[#78350F]">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
                <span>{t('subscription.downgradeWarningTitle')}</span>
              </div>
              {downgradePreview.productsExceedLimit && (
                <p>
                  {t('subscription.downgradeProductsWarning', {
                    current: downgradePreview.productsUsed,
                    limit: downgradePreview.productsLimit ?? 0,
                  })}
                </p>
              )}
              {downgradePreview.membersExceedLimit && (
                <p>
                  {t('subscription.downgradeTeamWarning', {
                    current: downgradePreview.occupiedSeats,
                    limit: downgradePreview.teamMembersLimit ?? 1,
                  })}
                </p>
              )}
              <p className="text-[12px]">
                {t('subscription.downgradePreservedDataNote')}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E7E9ED] pt-4">
            <p className="text-[12px] text-[#667085]">
              {canSwitchTrialPlan
                ? t('subscription.switchTrialNoResetNote')
                : t('subscription.stripePendingNote')}
            </p>
            {(canSwitchTrialPlan || canStartTrial) && (
              <button
                type="button"
                disabled={
                  isMutating ||
                  (canSwitchTrialPlan &&
                    selectedPlanCode === sub?.planCode &&
                    selectedInterval === sub?.billingInterval)
                }
                onClick={() => void handleConfirmPlanAction()}
                className={primaryBtnCls}
              >
                {isMutating && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                <span>
                  {canSwitchTrialPlan
                    ? t('subscription.applyTrialPlanBtn')
                    : t('subscription.startFreeTrialBtn')}
                </span>
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
