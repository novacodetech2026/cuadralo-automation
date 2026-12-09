import { useTranslation } from 'react-i18next';
import { AlertTriangle, Info, Loader2, ShieldCheck } from 'lucide-react';
import type {
  PlanDowngradePreview,
  SubscriptionFeatureKey,
} from '../../types/cuadralo';

interface DowngradePreviewProps {
  preview: PlanDowngradePreview | null;
  loading?: boolean;
  locale: string;
}

const FEATURE_LABEL_KEYS: Partial<Record<SubscriptionFeatureKey, string>> = {
  advanced_reports: 'subscription.planHighlights.advancedReports',
  bulk_import: 'subscription.planHighlights.bulkImport',
  advanced_export: 'subscription.planHighlights.advancedExport',
  priority_support: 'subscription.planHighlights.prioritySupport',
};

export function DowngradePreview({
  preview,
  loading = false,
  locale,
}: DowngradePreviewProps) {
  const { t } = useTranslation();

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-[12px] border border-border bg-app-bg px-4 py-3 text-[13px] text-text-muted">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary-text" aria-hidden="true" />
        <span>{t('subscription.downgradePreviewLoading')}</span>
      </div>
    );
  }

  if (!preview) return null;

  const hasLimitConflicts =
    preview.productsExceedLimit || preview.membersExceedLimit;
  const disabledFeatureLabels = (preview.disabledFeatures ?? [])
    .map((key) => {
      const i18nKey = FEATURE_LABEL_KEYS[key];
      return i18nKey ? t(i18nKey) : null;
    })
    .filter((label): label is string => Boolean(label));

  if (!hasLimitConflicts && disabledFeatureLabels.length === 0) {
    return null;
  }

  return (
    <div
      className={`rounded-[12px] border p-4 space-y-3 text-[13px] ${
        hasLimitConflicts
          ? 'border-warning/40 bg-warning-soft text-warning-text'
          : 'border-border-strong bg-app-bg text-text-primary'
      }`}
    >
      <div className="flex items-start gap-2.5 font-semibold">
        {hasLimitConflicts ? (
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-warning"
            aria-hidden="true"
          />
        ) : (
          <Info
            className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary"
            aria-hidden="true"
          />
        )}
        <span>
          {hasLimitConflicts
            ? t('subscription.downgradeWarningTitle')
            : t('subscription.downgradeFeaturesNoticeTitle')}
        </span>
      </div>

      <div className="space-y-2 leading-relaxed">
        {preview.productsExceedLimit && (
          <p className="tabular-nums">
            {t('subscription.downgradeProductsWarning', {
              current: preview.productsUsed.toLocaleString(locale),
              limit: (preview.productsLimit ?? 0).toLocaleString(locale),
            })}
          </p>
        )}

        {preview.membersExceedLimit && (
          <p className="tabular-nums">
            {t('subscription.downgradeTeamWarning', {
              current: preview.occupiedSeats.toLocaleString(locale),
              limit: (preview.teamMembersLimit ?? 1).toLocaleString(locale),
            })}
          </p>
        )}

        {disabledFeatureLabels.length > 0 && (
          <div className="space-y-1">
            <p className="font-medium">
              {t('subscription.downgradeDisabledFeaturesLabel')}
            </p>
            <ul className="list-disc pl-5 space-y-0.5">
              {disabledFeatureLabels.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="flex items-start gap-2 border-t border-current/15 pt-2.5 text-[12px]">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{t('subscription.downgradePreservedDataNote')}</span>
      </div>
    </div>
  );
}
