import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import type {
  SubscriptionBillingInterval,
  SubscriptionPlan,
} from '../../types/cuadralo';
import {
  computeAnnualMonthlyEquivalentCents,
  computeAnnualSavingsCents,
  formatUsdCents,
} from '../../utils/subscriptionEntitlements';

interface SubscriptionPlanCardProps {
  plan: SubscriptionPlan;
  billingInterval: SubscriptionBillingInterval;
  locale: string;
  isCurrent?: boolean;
  isSelected?: boolean;
  ctaLabel: string;
  ctaDisabled?: boolean;
  onSelect: () => void;
  /** When true, the entire card acts as a selectable choice (ideal for onboarding). */
  selectableCard?: boolean;
}

export function buildPlanFeatureLines(
  plan: SubscriptionPlan,
  t: (key: string, opts?: Record<string, unknown>) => string,
  locale: string
): string[] {
  const f = plan.features;
  const lines: string[] = [];

  if (f.products) {
    lines.push(
      f.products.unlimited
        ? t('subscription.planHighlights.productsUnlimited')
        : t('subscription.planHighlights.productsLimited', {
            count: (f.products.limit ?? 0).toLocaleString(locale),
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
            count: (f.ai_queries.limit ?? 0).toLocaleString(locale),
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

export function SubscriptionPlanCard({
  plan,
  billingInterval,
  locale,
  isCurrent = false,
  isSelected = false,
  ctaLabel,
  ctaDisabled = false,
  onSelect,
  selectableCard = false,
}: SubscriptionPlanCardProps) {
  const { t } = useTranslation();
  const isPro = plan.code === 'pro';
  const isAnnual = billingInterval === 'annual';

  const monthlyEquivCents = computeAnnualMonthlyEquivalentCents(
    plan.annualPriceCents
  );
  const annualSavingsCents = computeAnnualSavingsCents(
    plan.monthlyPriceCents,
    plan.annualPriceCents
  );

  const displayedPriceCents = isAnnual
    ? monthlyEquivCents
    : plan.monthlyPriceCents;

  const features = buildPlanFeatureLines(
    plan,
    (key, opts) => (opts ? String(t(key, opts)) : String(t(key))),
    locale
  );

  // Pro uses Cuadralo corporate blue border (#2F80ED) + discreet "Recomendado" tag
  const cardBorderCls = isSelected
    ? 'border-[#2F80ED] bg-[#F7FAFF] ring-1 ring-[#2F80ED]'
    : isPro
      ? 'border-[#2F80ED] bg-white shadow-[0_2px_10px_-4px_rgba(47,128,237,0.18)]'
      : 'border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

  const buttonCls = isCurrent
    ? 'border border-[#E5E7EB] bg-[#F8FAFC] text-[#64748B] cursor-default'
    : isSelected || isPro
      ? 'bg-[#2F80ED] text-white hover:bg-[#1D64D8] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
      : 'border border-[#D5DCE6] bg-white text-[#17191C] hover:border-[#94A3B8] hover:bg-[#F8FAFC]';

  const content = (
    <>
      <div className="space-y-4">
        {/* Header: Plan Name + Discreet Tag */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-[17px] font-semibold tracking-[-0.015em] text-[#17191C]">
              {plan.name}
            </h4>
            <div className="flex items-center gap-1.5">
              {isCurrent && (
                <span className="rounded-[6px] border border-[#CFE2FF] bg-[#EAF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D64D8] whitespace-nowrap">
                  {t('subscription.currentBadge')}
                </span>
              )}
              {isPro && (
                <span className="rounded-[6px] border border-[#2F80ED]/30 bg-[#EAF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D64D8] whitespace-nowrap">
                  {t('common.recommended')}
                </span>
              )}
            </div>
          </div>

          <p className="min-h-[36px] text-[13px] leading-snug text-[#526075]">
            {t(`subscription.planDescriptions.${plan.code}`)}
          </p>
        </div>

        {/* Pricing block — strictly tabular-nums, dynamic USD from backend */}
        <div className="border-y border-[#ECEEF2] py-4 space-y-1.5">
          <div className="flex items-baseline gap-1.5 tabular-nums">
            <span className="text-[30px] font-bold leading-none tracking-[-0.03em] text-[#17191C]">
              {formatUsdCents(displayedPriceCents, locale)}
            </span>
            <span className="text-[13px] font-medium text-[#667085]">
              USD {t('subscription.perMonth')}
            </span>
          </div>

          {isAnnual ? (
            <div className="space-y-0.5 text-[12px] tabular-nums">
              <p className="font-medium text-[#475569]">
                {t('subscription.billedAnnuallyExact', {
                  total: formatUsdCents(plan.annualPriceCents, locale),
                })}
              </p>
              <p className="font-semibold text-[#15803D]">
                {t('subscription.annualSavingsExact', {
                  savings: formatUsdCents(annualSavingsCents, locale),
                  discount: plan.annualDiscountPercentage,
                })}
              </p>
            </div>
          ) : (
            <p className="text-[12px] text-[#667085] tabular-nums">
              {t('subscription.monthlyBillingHint', {
                trialDays: plan.trialDays,
              })}
            </p>
          )}
        </div>

        {/* Feature highlights */}
        <ul className="space-y-2.5 text-[13px] text-[#334155]">
          {features.map((item) => (
            <li key={item} className="flex items-start gap-2.5 leading-snug">
              <Check
                className="mt-0.5 h-4 w-4 shrink-0 text-[#2F80ED]"
                aria-hidden="true"
              />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Aligned Footer CTA */}
      <div className="mt-6 pt-2">
        {selectableCard ? (
          <div
            className={`flex min-h-[42px] w-full items-center justify-center rounded-[10px] px-4 py-2 text-[13px] font-semibold transition-colors whitespace-nowrap ${buttonCls}`}
          >
            {ctaLabel}
          </div>
        ) : (
          <button
            type="button"
            disabled={ctaDisabled}
            onClick={onSelect}
            className={`flex min-h-[44px] w-full items-center justify-center rounded-[10px] px-4 py-2.5 text-[13px] font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-65 ${buttonCls}`}
          >
            {ctaLabel}
          </button>
        )}
      </div>
    </>
  );

  if (selectableCard) {
    return (
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={isSelected}
        className={`flex h-full w-full flex-col justify-between rounded-[16px] border p-5 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] focus-visible:ring-offset-2 ${cardBorderCls}`}
      >
        {content}
      </button>
    );
  }

  return (
    <article
      className={`flex h-full flex-col justify-between rounded-[16px] border p-5 transition-colors ${cardBorderCls}`}
    >
      {content}
    </article>
  );
}
