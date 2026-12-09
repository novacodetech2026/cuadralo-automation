import { useTranslation } from 'react-i18next';
import { Building2, Check, Store, Zap } from 'lucide-react';
import type {
  SubscriptionBillingInterval,
  SubscriptionPlan,
  SubscriptionPlanCode,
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

const PLAN_ICONS: Record<SubscriptionPlanCode, typeof Store> = {
  starter: Store,
  pro: Zap,
  business: Building2,
};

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
  const PlanIcon = PLAN_ICONS[plan.code] ?? Store;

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

  // Crisp white SaaS cards; Pro highlighted via elegant Cuadralo blue border (#2F80ED)
  const cardSurfaceCls = isSelected
    ? 'border-2 border-primary bg-primary-soft shadow-[0_10px_28px_-14px_rgba(47,128,237,0.28)]'
    : isPro
      ? 'border-2 border-primary bg-surface shadow-[0_10px_28px_-14px_rgba(47,128,237,0.24)]'
      : 'border border-border bg-surface hover:border-border-strong';

  const iconFrameCls = isPro || isSelected
    ? 'border-primary-border bg-primary-soft text-primary-text'
    : 'border-border bg-app-bg text-text-secondary';

  const buttonCls = isCurrent && ctaDisabled
    ? 'border border-border bg-app-bg text-text-secondary cursor-default'
    : isPro || isSelected
      ? 'bg-primary text-white hover:bg-primary-hover shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
      : 'bg-secondary text-secondary-contrast hover:opacity-90 shadow-[0_1px_2px_rgba(15,23,42,0.06)]';

  const content = (
    <>
      <div className="flex flex-1 flex-col">
        {/* 1. Header: Minimalist plan icon + name + discreet label (uniform height across cards) */}
        <div className="flex min-h-[36px] items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border ${iconFrameCls}`}
            >
              <PlanIcon className="h-4.5 w-4.5" strokeWidth={1.85} aria-hidden="true" />
            </span>
            <h4 className="truncate text-[17px] font-semibold tracking-[-0.02em] text-text-primary">
              {plan.name}
            </h4>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {isCurrent ? (
              <span className="rounded-[6px] border border-border bg-app-bg px-2 py-0.5 text-[11px] font-medium text-text-secondary whitespace-nowrap">
                {t('subscription.currentBadge')}
              </span>
            ) : isPro ? (
              <span className="rounded-[6px] border border-primary-border bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary-text whitespace-nowrap">
                {t('common.recommended')}
              </span>
            ) : null}
          </div>
        </div>

        {/* 2. Description (aligned baseline across desktop columns) */}
        <p className="mt-3 min-h-[42px] text-[13px] leading-[1.55] text-text-secondary">
          {t(`subscription.planDescriptions.${plan.code}`)}
        </p>

        {/* 3. Pricing block — uniform height, tabular numerals, zero US$/USD duplication */}
        <div className="mt-5 min-h-[92px] border-y border-border-subtle py-4 flex flex-col justify-center">
          <div className="flex items-baseline gap-1.5 tabular-nums">
            <span className="text-[28px] 2xl:text-[32px] font-semibold leading-none tracking-[-0.03em] text-text-primary">
              {formatUsdCents(displayedPriceCents, locale)}
            </span>
            <span className="text-[13px] font-medium text-text-secondary whitespace-nowrap">
              {t('subscription.perMonth')}
            </span>
            <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-text-subtle whitespace-nowrap">
              USD
            </span>
          </div>

          {isAnnual ? (
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] tabular-nums">
              <span className="text-text-secondary">
                {t('subscription.billedAnnuallyExact', {
                  total: formatUsdCents(plan.annualPriceCents, locale),
                })}
              </span>
              <span className="font-semibold text-success-text">
                ·{' '}
                {t('subscription.annualSavingsExact', {
                  savings: formatUsdCents(annualSavingsCents, locale),
                  discount: plan.annualDiscountPercentage,
                })}
              </span>
            </div>
          ) : (
            <p className="mt-2 text-[12px] text-text-secondary tabular-nums">
              {t('subscription.monthlyBillingHint', {
                trialDays: plan.trialDays,
              })}
            </p>
          )}
        </div>

        {/* 4. Benefits list — strictly from backend features */}
        <ul className="mt-5 flex-1 space-y-2.5 text-[13px] text-text-primary">
          {features.map((item) => (
            <li key={item} className="flex items-start gap-2.5 leading-[1.45]">
              <Check
                className="mt-0.5 h-4 w-4 shrink-0 text-primary-text"
                strokeWidth={2.2}
                aria-hidden="true"
              />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* 5. Bottom-aligned CTA button */}
      <div className="mt-6 pt-1">
        {selectableCard ? (
          <div
            className={`flex min-h-[44px] w-full items-center justify-center rounded-[10px] px-4 py-2.5 text-[13px] font-semibold transition-colors whitespace-nowrap ${buttonCls}`}
          >
            {ctaLabel}
          </div>
        ) : (
          <button
            type="button"
            disabled={ctaDisabled}
            onClick={onSelect}
            className={`flex min-h-[44px] w-full items-center justify-center rounded-[10px] px-4 py-2.5 text-[13px] font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60 ${buttonCls}`}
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
        className={`flex h-full w-full flex-col justify-between rounded-[16px] p-5 2xl:p-6 text-left transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${cardSurfaceCls}`}
      >
        {content}
      </button>
    );
  }

  return (
    <article
      className={`flex h-full flex-col justify-between rounded-[16px] p-5 2xl:p-6 transition-colors duration-150 ${cardSurfaceCls}`}
    >
      {content}
    </article>
  );
}
