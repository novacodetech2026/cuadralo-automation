import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Crown, Lock, Sparkles } from 'lucide-react';
import { useCuadralo } from '../../store/CuadraloContext';
import type {
  SubscriptionFeatureKey,
  SubscriptionResourceUsage,
  SubscriptionStatus,
} from '../../types/cuadralo';
import {
  getUsagePercentage,
  getUsageTone,
} from '../../utils/subscriptionEntitlements';
import { SubscriptionLimitDialog } from '../subscription/SubscriptionLimitDialog';

export function SubscriptionStatusBadge({
  status,
  isLegacyMigration = false,
}: {
  status: SubscriptionStatus;
  isLegacyMigration?: boolean;
}) {
  const { t } = useTranslation();

  if (isLegacyMigration) {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-[6px] border border-[#BBF7D0] bg-[#ECFDF5] px-2.5 py-0.5 text-[12px] font-medium text-[#15803D]">
        {t('subscription.status.legacy_migration')}
      </span>
    );
  }

  const styles: Record<SubscriptionStatus, string> = {
    trialing: 'border-[#CFE2FF] bg-[#EFF6FF] text-[#1D64D8]',
    active: 'border-[#BBF7D0] bg-[#ECFDF5] text-[#15803D]',
    past_due: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
    expired: 'border-[#FECACA] bg-[#FEF2F2] text-[#B42328]',
    canceled: 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]',
    suspended: 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]',
    inactive: 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]',
    legacy_migration: 'border-[#BBF7D0] bg-[#ECFDF5] text-[#15803D]',
  };

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-[6px] border px-2.5 py-0.5 text-[12px] font-medium ${styles[status]}`}
    >
      {t(`subscription.status.${status}`)}
    </span>
  );
}

export function ExpiredTrialBanner() {
  const { t } = useTranslation();
  const {
    isSubscriptionReadOnly,
    businessMembership,
    entitlements,
    openProfileSection,
  } = useCuadralo();

  if (!isSubscriptionReadOnly) return null;

  const isOwner = businessMembership?.role === 'owner';
  const status = entitlements?.subscription?.status ?? 'expired';
  const isExpired = status === 'expired';

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pt-3 sm:px-5 sm:pt-4 md:px-8">
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-[14px] border border-[#F59E0B]/40 bg-[#FFFBEB] px-3.5 py-2.5 text-[12.5px] text-[#78350F] sm:px-4 sm:py-3.5 sm:text-[13px]"
      >
        <div className="flex min-w-[min(100%,15rem)] flex-1 items-start gap-2.5">
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]"
            aria-hidden="true"
          />
          <div className="space-y-0.5 leading-snug">
            <p className="font-semibold text-[#78350F]">
              {isExpired
                ? t('subscription.expiredBannerTitle')
                : t(`subscription.statusMessages.${status}`)}
            </p>
            <p className="text-[#92400E]">
              {isExpired
                ? t('subscription.expiredBannerDesc')
                : t('subscription.expiredReadOnlyMessage')}
            </p>
          </div>
        </div>
        {isOwner && (
          <button
            type="button"
            onClick={() => openProfileSection('billing')}
            className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-[10px] bg-[#17191C] px-4 py-2 sm:w-auto text-[12px] font-semibold text-white hover:bg-[#2C313A] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]"
          >
            <Crown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t('subscription.viewPlansBtn')}</span>
          </button>
        )}
      </div>
    </div>
  );
}

interface UsageProgressRowProps {
  label: string;
  metric: SubscriptionResourceUsage;
  detailText?: string;
}

export function UsageProgressRow({
  label,
  metric,
  detailText,
}: UsageProgressRowProps) {
  const { t } = useTranslation();
  const percentage = getUsagePercentage(metric);
  const tone = getUsageTone(metric);

  const barColor =
    tone === 'danger'
      ? 'bg-[#DC2626]'
      : tone === 'near_limit'
        ? 'bg-[#EA580C]'
        : tone === 'warning'
          ? 'bg-[#D97706]'
          : 'bg-[#2F80ED]';

  const countText = metric.unlimited
    ? `${metric.used}`
    : `${metric.used} / ${metric.limit ?? 0}`;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[13px]">
        <span className="font-medium text-[#17191C]">{label}</span>
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[#17191C] tabular-nums">
            {countText}
          </span>
          {metric.unlimited && (
            <span className="rounded-[6px] border border-[#CFE2FF] bg-[#EAF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D64D8]">
              {t('subscription.unlimited')}
            </span>
          )}
        </div>
      </div>

      {/* Never render a percentage progress bar for unlimited resources */}
      {!metric.unlimited && percentage !== null && (
        <div
          className="h-2 w-full overflow-hidden rounded-full bg-[#ECEEF2]"
          role="progressbar"
          aria-valuenow={metric.used}
          aria-valuemin={0}
          aria-valuemax={metric.limit ?? 0}
          aria-label={label}
        >
          <div
            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
            style={{ width: `${percentage}%` }}
          />
        </div>
      )}

      {detailText && (
        <p className="text-[12px] text-[#667085]">{detailText}</p>
      )}

      {!metric.unlimited && metric.overLimit && (
        <p className="text-[12px] font-medium text-[#B42328]">
          {t('subscription.overLimitNotice')}
        </p>
      )}

      {!metric.unlimited && !metric.overLimit && tone === 'danger' && (
        <p className="text-[12px] font-medium text-[#B42328]">
          {t('subscription.limitReachedNotice')}
        </p>
      )}

      {!metric.unlimited && tone === 'near_limit' && (
        <p className="text-[12px] font-medium text-[#C2410C]">
          {t('subscription.usage.nearLimitHint')}
        </p>
      )}
    </div>
  );
}

interface FeatureGateProps {
  feature: SubscriptionFeatureKey;
  title?: string;
  description?: string;
  requiredPlanLabel?: string;
  benefits?: string[];
  children: ReactNode;
  compact?: boolean;
}

export function FeatureGate({
  feature,
  title,
  description,
  requiredPlanLabel = 'Pro',
  benefits,
  children,
  compact = false,
}: FeatureGateProps) {
  const { t } = useTranslation();
  const {
    canUseFeature,
    isSubscriptionReadOnly,
    businessMembership,
    openProfileSection,
  } = useCuadralo();
  const [dialogOpen, setDialogOpen] = useState(false);

  if (canUseFeature(feature)) {
    return <>{children}</>;
  }

  const isOwner = businessMembership?.role === 'owner';

  const resolvedTitle =
    title ??
    (isSubscriptionReadOnly
      ? t('subscription.gate.readOnlyTitle')
      : t('subscription.gate.planRequiredTitle', {
          plan: requiredPlanLabel,
        }));

  const resolvedDescription =
    description ??
    (isSubscriptionReadOnly
      ? t('subscription.expiredReadOnlyMessage')
      : t('subscription.gate.planRequiredDesc', {
          plan: requiredPlanLabel,
        }));

  return (
    <>
      <div
        className={`rounded-[14px] border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${
          compact ? 'p-4' : 'p-6'
        }`}
      >
        <div className="flex items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[#E5E7EB] bg-[#F7F8FA] text-[#526075]">
            {isSubscriptionReadOnly ? (
              <Lock className="h-4.5 w-4.5" aria-hidden="true" />
            ) : (
              <Sparkles
                className="h-4.5 w-4.5 text-[#2F80ED]"
                aria-hidden="true"
              />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            {!isSubscriptionReadOnly && (
              <span className="inline-flex items-center rounded-[6px] border border-[#CFE2FF] bg-[#EAF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D64D8]">
                {t('subscription.limitDialog.minPlanBadge', {
                  plan: requiredPlanLabel,
                })}
              </span>
            )}
            <h3 className="text-[15px] font-semibold text-[#17191C]">
              {resolvedTitle}
            </h3>
            <p className="text-[13px] leading-relaxed text-[#526075]">
              {isOwner
                ? resolvedDescription
                : t('subscription.limitDialog.employeeMessage')}
            </p>
            {/* Never show upgrade CTA to employees or non-owner roles */}
            {isOwner && (
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => openProfileSection('billing')}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-[#2F80ED] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#1D64D8] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]"
                >
                  <Crown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('subscription.viewPlansBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDialogOpen(true)}
                  className="inline-flex min-h-[40px] items-center justify-center whitespace-nowrap rounded-[10px] border border-[#E5E7EB] bg-white px-3.5 py-2 text-[13px] font-semibold text-[#17191C] hover:bg-[#F7F8FA] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]"
                >
                  {t('subscription.limitDialog.learnMoreBtn')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <SubscriptionLimitDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={resolvedTitle}
        description={resolvedDescription}
        requiredPlanLabel={requiredPlanLabel}
        isOwner={isOwner}
        isReadOnly={isSubscriptionReadOnly}
        benefits={benefits}
        onViewPlans={() => openProfileSection('billing')}
      />
    </>
  );
}
