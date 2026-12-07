import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Package,
  Users,
} from 'lucide-react';
import type {
  SubscriptionResourceUsage,
  SubscriptionUsageSummary,
} from '../../types/cuadralo';
import {
  formatSubscriptionDate,
  getUsagePercentage,
  getUsageTone,
  type SubscriptionUsageTone,
} from '../../utils/subscriptionEntitlements';

interface SubscriptionUsageCardProps {
  usage: SubscriptionUsageSummary;
  locale: string;
}

interface ResourceMeterConfig {
  id: string;
  label: string;
  metric: SubscriptionResourceUsage;
  detail?: string;
  icon: typeof Package;
}

const TONE_STYLES: Record<
  SubscriptionUsageTone,
  { bar: string; badge: string; text: string }
> = {
  unlimited: {
    bar: 'bg-[#2F80ED]',
    badge: 'border-[#CFE2FF] bg-[#EAF3FF] text-[#1D64D8]',
    text: 'text-[#1D64D8]',
  },
  normal: {
    bar: 'bg-[#2F80ED]',
    badge: 'border-[#E5E7EB] bg-[#F8FAFC] text-[#475569]',
    text: 'text-[#475569]',
  },
  warning: {
    bar: 'bg-[#D97706]',
    badge: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
    text: 'text-[#B45309]',
  },
  near_limit: {
    bar: 'bg-[#EA580C]',
    badge: 'border-[#FED7AA] bg-[#FFF7ED] text-[#C2410C]',
    text: 'text-[#C2410C]',
  },
  danger: {
    bar: 'bg-[#DC2626]',
    badge: 'border-[#FECACA] bg-[#FEF2F2] text-[#B42328]',
    text: 'text-[#B42328]',
  },
};

export function SubscriptionUsageCard({
  usage,
  locale,
}: SubscriptionUsageCardProps) {
  const { t } = useTranslation();

  const teamDetail = t('subscription.usage.teamDetail', {
    members: usage.teamMembers.activeMembers ?? usage.teamMembers.used,
    pending: usage.teamMembers.pendingInvitations ?? 0,
  });

  const aiDetail = usage.aiQueries.periodEnd
    ? t('subscription.usage.aiResetDate', {
        date: formatSubscriptionDate(usage.aiQueries.periodEnd, locale),
      })
    : undefined;

  const resources: ResourceMeterConfig[] = [
    {
      id: 'products',
      label: t('subscription.usage.products'),
      metric: usage.products,
      detail: usage.products.unlimited
        ? t('subscription.usage.productsUnlimitedDetail')
        : t('subscription.usage.remainingCount', {
            count: Math.max(0, usage.products.remaining ?? 0),
          }),
      icon: Package,
    },
    {
      id: 'teamMembers',
      label: t('subscription.usage.teamMembers'),
      metric: usage.teamMembers,
      detail: teamDetail,
      icon: Users,
    },
    {
      id: 'aiQueries',
      label: t('subscription.usage.aiQueries'),
      metric: usage.aiQueries,
      detail: aiDetail,
      icon: Bot,
    },
  ];

  return (
    <section
      aria-labelledby="subscription-usage-heading"
      className="space-y-3"
    >
      <div>
        <h3
          id="subscription-usage-heading"
          className="text-[15px] font-semibold tracking-[-0.01em] text-[#17191C]"
        >
          {t('subscription.usage.title')}
        </h3>
        <p className="mt-0.5 text-[13px] text-[#667085]">
          {t('subscription.usage.subtitle')}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {resources.map(({ id, label, metric, detail, icon: Icon }) => {
          const percentage = getUsagePercentage(metric);
          const tone = getUsageTone(metric);
          const styles = TONE_STYLES[tone];

          const statusLabel =
            tone === 'unlimited'
              ? t('subscription.unlimited')
              : tone === 'danger'
                ? metric.overLimit
                  ? t('subscription.usage.stateOverLimit')
                  : t('subscription.usage.stateLimitReached')
                : tone === 'near_limit'
                  ? t('subscription.usage.stateNearLimit')
                  : tone === 'warning'
                    ? t('subscription.usage.stateWarning')
                    : t('subscription.usage.stateNormal');

          return (
            <article
              key={id}
              className="flex flex-col justify-between rounded-[14px] border border-[#E5E7EB] bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-[#E5E7EB] bg-[#F7F8FA] text-[#475569]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="text-[13px] font-semibold text-[#17191C] leading-snug">
                      {label}
                    </span>
                  </div>

                  <span
                    className={`inline-flex shrink-0 items-center rounded-[6px] border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${styles.badge}`}
                  >
                    {statusLabel}
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-1.5 tabular-nums">
                    <span className="text-[24px] font-bold tracking-[-0.02em] text-[#17191C]">
                      {metric.used.toLocaleString(locale)}
                    </span>
                    {!metric.unlimited && metric.limit !== null && (
                      <span className="text-[13px] font-medium text-[#667085]">
                        / {metric.limit.toLocaleString(locale)}
                      </span>
                    )}
                  </div>

                  {!metric.unlimited && percentage !== null && (
                    <span
                      className={`text-[12px] font-semibold tabular-nums ${styles.text}`}
                    >
                      {percentage}%
                    </span>
                  )}
                </div>

                {/* Unlimited resources NEVER display an artificial percentage progress bar */}
                {!metric.unlimited && percentage !== null ? (
                  <div
                    role="progressbar"
                    aria-label={label}
                    aria-valuenow={metric.used}
                    aria-valuemin={0}
                    aria-valuemax={metric.limit ?? 0}
                    className="h-2 w-full overflow-hidden rounded-full bg-[#ECEEF2]"
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${styles.bar}`}
                      style={{ width: `${percentage}%` }}
                    />
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#1D64D8]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('subscription.usage.noLimitApplied')}</span>
                  </div>
                )}
              </div>

              <div className="mt-3 space-y-1.5 border-t border-[#F1F3F6] pt-3">
                {detail && (
                  <p className="text-[12px] text-[#667085] leading-snug tabular-nums">
                    {detail}
                  </p>
                )}

                {!metric.unlimited && metric.overLimit && (
                  <p className="flex items-start gap-1.5 text-[12px] font-medium text-[#B42328] leading-snug">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('subscription.overLimitNotice')}</span>
                  </p>
                )}

                {!metric.unlimited && !metric.overLimit && tone === 'danger' && (
                  <p className="text-[12px] font-medium text-[#B42328] leading-snug">
                    {t('subscription.limitReachedNotice')}
                  </p>
                )}

                {!metric.unlimited && tone === 'near_limit' && (
                  <p className="text-[12px] font-medium text-[#C2410C] leading-snug">
                    {t('subscription.usage.nearLimitHint')}
                  </p>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
