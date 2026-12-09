import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  Calendar,
  Check,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  PlanDowngradePreview,
  SubscriptionBillingInterval,
  SubscriptionFeatureKey,
  SubscriptionPlan,
} from '../../types/cuadralo';
import {
  computeAnnualMonthlyEquivalentCents,
  computeAnnualSavingsCents,
  formatSubscriptionDate,
  formatUsdCents,
} from '../../utils/subscriptionEntitlements';
import { DowngradePreview } from './DowngradePreview';

interface ChangePlanDialogProps {
  open: boolean;
  mode: 'switch_trial' | 'start_trial';
  currentPlan: SubscriptionPlan | null;
  targetPlan: SubscriptionPlan | null;
  currentInterval?: SubscriptionBillingInterval;
  targetInterval: SubscriptionBillingInterval;
  trialEndsAt?: string | null;
  downgradePreview: PlanDowngradePreview | null;
  isLoadingPreview: boolean;
  isSubmitting: boolean;
  errorMessage?: string | null;
  locale: string;
  onClose: () => void;
  onConfirm: () => void;
}

const CAPABILITY_KEYS: Array<{
  key: SubscriptionFeatureKey;
  i18nKey: string;
}> = [
  { key: 'advanced_reports', i18nKey: 'subscription.planHighlights.advancedReports' },
  { key: 'bulk_import', i18nKey: 'subscription.planHighlights.bulkImport' },
  { key: 'advanced_export', i18nKey: 'subscription.planHighlights.advancedExport' },
  { key: 'priority_support', i18nKey: 'subscription.planHighlights.prioritySupport' },
];

export function ChangePlanDialog({
  open,
  mode,
  currentPlan,
  targetPlan,
  currentInterval = 'monthly',
  targetInterval,
  trialEndsAt,
  downgradePreview,
  isLoadingPreview,
  isSubmitting,
  errorMessage,
  locale,
  onClose,
  onConfirm,
}: ChangePlanDialogProps) {
  const { t } = useTranslation();

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, isSubmitting, onClose]);

  if (!open || !targetPlan) return null;

  const isAnnual = targetInterval === 'annual';
  const targetMonthlyEquiv = computeAnnualMonthlyEquivalentCents(
    targetPlan.annualPriceCents
  );
  const targetSavings = computeAnnualSavingsCents(
    targetPlan.monthlyPriceCents,
    targetPlan.annualPriceCents
  );

  const addedCapabilities = currentPlan
    ? CAPABILITY_KEYS.filter(
        ({ key }) =>
          Boolean(targetPlan.features[key]?.enabled) &&
          !Boolean(currentPlan.features[key]?.enabled)
      )
    : [];

  const formatLimit = (
    plan: SubscriptionPlan | null,
    key: 'products' | 'team_members' | 'ai_queries'
  ): string => {
    if (!plan) return '—';
    const spec = plan.features[key];
    if (!spec) return '—';
    if (spec.unlimited) return t('subscription.unlimited');
    return (spec.limit ?? 0).toLocaleString(locale);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-plan-dialog-title"
        className="w-full max-w-[580px] max-h-[90vh] overflow-y-auto rounded-[18px] border border-border bg-surface p-4 sm:p-6 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.28)] space-y-5"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h3
              id="change-plan-dialog-title"
              className="text-[18px] font-semibold tracking-[-0.02em] text-text-primary"
            >
              {mode === 'switch_trial'
                ? t('subscription.changeDialog.switchTitle', {
                    plan: targetPlan.name,
                  })
                : t('subscription.changeDialog.startTrialTitle', {
                    plan: targetPlan.name,
                  })}
            </h3>
            <p className="text-[13px] text-text-muted">
              {mode === 'switch_trial'
                ? t('subscription.changeDialog.switchSubtitle')
                : t('subscription.changeDialog.startTrialSubtitle', {
                    days: targetPlan.trialDays,
                  })}
            </p>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label={t('common.close')}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-border text-text-secondary hover:bg-surface-muted hover:text-text-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Side-by-side plan transition summary */}
        <div className="rounded-[12px] border border-border bg-app-bg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-[15px] font-semibold text-text-primary">
              {currentPlan && (
                <>
                  <span className="text-text-secondary">{currentPlan.name}</span>
                  <ArrowRight
                    className="h-4 w-4 shrink-0 text-text-subtle"
                    aria-hidden="true"
                  />
                </>
              )}
              <span className="text-primary-text">{targetPlan.name}</span>
            </div>

            <div className="text-right tabular-nums">
              <p className="text-[15px] font-bold text-text-primary">
                {formatUsdCents(
                  isAnnual ? targetMonthlyEquiv : targetPlan.monthlyPriceCents,
                  locale
                )}{' '}
                <span className="text-[12px] font-medium text-text-secondary">
                  USD {t('subscription.perMonth')}
                </span>
              </p>
              <p className="text-[11px] font-medium text-text-muted">
                {isAnnual
                  ? t('subscription.changeDialog.annualDetail', {
                      total: formatUsdCents(targetPlan.annualPriceCents, locale),
                      savings: formatUsdCents(targetSavings, locale),
                    })
                  : t('subscription.interval.monthly')}
              </p>
            </div>
          </div>

          {/* Limits comparison grid */}
          <div className="grid grid-cols-3 gap-2 border-t border-border pt-3 text-[12px]">
            <div className="space-y-0.5">
              <p className="text-text-secondary">{t('subscription.usage.products')}</p>
              <p className="font-semibold text-text-primary tabular-nums">
                {currentPlan && currentPlan.code !== targetPlan.code
                  ? `${formatLimit(currentPlan, 'products')} → ${formatLimit(targetPlan, 'products')}`
                  : formatLimit(targetPlan, 'products')}
              </p>
            </div>
            <div className="space-y-0.5">
              <p className="text-text-secondary">{t('subscription.usage.teamMembers')}</p>
              <p className="font-semibold text-text-primary tabular-nums">
                {currentPlan && currentPlan.code !== targetPlan.code
                  ? `${formatLimit(currentPlan, 'team_members')} → ${formatLimit(targetPlan, 'team_members')}`
                  : formatLimit(targetPlan, 'team_members')}
              </p>
            </div>
            <div className="space-y-0.5">
              <p className="text-text-secondary">{t('subscription.comparison.groups.ai')}</p>
              <p className="font-semibold text-text-primary tabular-nums">
                {currentPlan && currentPlan.code !== targetPlan.code
                  ? `${formatLimit(currentPlan, 'ai_queries')} → ${formatLimit(targetPlan, 'ai_queries')}`
                  : formatLimit(targetPlan, 'ai_queries')}
              </p>
            </div>
          </div>

          {currentPlan &&
            currentPlan.code === targetPlan.code &&
            currentInterval !== targetInterval && (
              <p className="border-t border-border pt-2.5 text-[12px] text-text-secondary">
                {t('subscription.changeDialog.intervalOnlyChangeNote', {
                  interval: isAnnual
                    ? t('subscription.interval.annual')
                    : t('subscription.interval.monthly'),
                })}
              </p>
            )}
        </div>

        {/* Newly unlocked capabilities on upgrade */}
        {addedCapabilities.length > 0 && (
          <div className="rounded-[12px] border border-success-border bg-success-soft p-3.5 space-y-2 text-[13px] text-[#14532D]">
            <p className="font-semibold">
              {t('subscription.changeDialog.addedFeaturesTitle')}
            </p>
            <ul className="space-y-1">
              {addedCapabilities.map(({ key, i18nKey }) => (
                <li key={key} className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 shrink-0 text-success-text" aria-hidden="true" />
                  <span>{t(i18nKey)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Downgrade impact preview (products, members, disabled features) */}
        {mode === 'switch_trial' && (
          <DowngradePreview
            preview={downgradePreview}
            loading={isLoadingPreview}
            locale={locale}
          />
        )}

        {/* Preserved trial date & no-charge guarantees */}
        <div className="space-y-2 rounded-[12px] border border-border bg-surface p-3.5 text-[12px] text-text-secondary">
          {mode === 'switch_trial' && trialEndsAt && (
            <div className="flex items-start gap-2">
              <Calendar
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary-text"
                aria-hidden="true"
              />
              <span className="tabular-nums">
                {t('subscription.changeDialog.preservedTrialEnd', {
                  date: formatSubscriptionDate(trialEndsAt, locale),
                })}
              </span>
            </div>
          )}
          <div className="flex items-start gap-2">
            <ShieldCheck
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success-text"
              aria-hidden="true"
            />
            <span>
              {mode === 'switch_trial'
                ? t('subscription.switchTrialNoResetNote')
                : t('subscription.trialNoAutoChargeAssurance')}
            </span>
          </div>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-[10px] border border-danger-border bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger-text"
          >
            {errorMessage}
          </div>
        )}

        {/* Footer actions */}
        <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end pt-1">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center justify-center rounded-[10px] border border-border bg-surface px-4 py-2 text-[13px] font-semibold text-text-primary hover:bg-surface-muted transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={isSubmitting || isLoadingPreview}
            onClick={onConfirm}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] bg-primary px-5 py-2 text-[13px] font-semibold text-white hover:bg-primary-hover transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 disabled:opacity-55 disabled:cursor-not-allowed"
          >
            {isSubmitting && (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            )}
            <span>
              {mode === 'switch_trial'
                ? t('subscription.changeDialog.confirmSwitchBtn')
                : t('subscription.startFreeTrialBtn')}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
