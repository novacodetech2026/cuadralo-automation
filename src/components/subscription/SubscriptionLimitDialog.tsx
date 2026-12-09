import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Crown, Lock, Sparkles, X } from 'lucide-react';
import type { SubscriptionResourceUsage } from '../../types/cuadralo';
import { getUsagePercentage } from '../../utils/subscriptionEntitlements';

export interface SubscriptionLimitDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  requiredPlanLabel?: string;
  isOwner: boolean;
  isReadOnly?: boolean;
  onViewPlans?: () => void;
  benefits?: string[];
  usage?: SubscriptionResourceUsage | null;
  usageLabel?: string;
}

export function SubscriptionLimitDialog({
  open,
  onClose,
  title,
  description,
  requiredPlanLabel = 'Pro',
  isOwner,
  isReadOnly = false,
  onViewPlans,
  benefits,
  usage,
  usageLabel,
}: SubscriptionLimitDialogProps) {
  const { t } = useTranslation();

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const percentage = getUsagePercentage(usage);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="subscription-limit-dialog-title"
        className="w-full max-w-[460px] rounded-[18px] border border-border bg-surface p-4 sm:p-6 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.28)] space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] border border-primary-border bg-primary-soft text-primary-text">
              {isReadOnly ? (
                <Lock className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Sparkles className="h-5 w-5" aria-hidden="true" />
              )}
            </div>
            <div className="space-y-1">
              {!isReadOnly && (
                <span className="inline-flex items-center rounded-[6px] border border-primary-border bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary-text">
                  {t('subscription.limitDialog.minPlanBadge', {
                    plan: requiredPlanLabel,
                  })}
                </span>
              )}
              <h3
                id="subscription-limit-dialog-title"
                className="text-[17px] font-semibold leading-snug tracking-[-0.015em] text-text-primary"
              >
                {title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-border text-text-secondary hover:bg-surface-muted hover:text-text-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-[13px] leading-relaxed text-text-muted">
          {isOwner ? description : t('subscription.limitDialog.employeeMessage')}
        </p>

        {/* Optional live usage meter for bounded resource blocks */}
        {usage && !usage.unlimited && percentage !== null && (
          <div className="rounded-[12px] border border-border bg-app-bg p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[13px]">
              <span className="font-medium text-text-primary">
                {usageLabel ?? t('subscription.limitDialog.currentUsageLabel')}
              </span>
              <span className="font-semibold text-danger-text tabular-nums">
                {usage.used} / {usage.limit ?? 0}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-surface-control">
              <div
                className="h-full rounded-full bg-danger"
                style={{ width: `${percentage}%` }}
              />
            </div>
          </div>
        )}

        {/* Owner-facing benefits preview when upgrading unlocks the feature */}
        {isOwner && !isReadOnly && benefits && benefits.length > 0 && (
          <ul className="space-y-2 rounded-[12px] border border-border-subtle bg-surface-subtle p-3.5 text-[13px] text-text-primary">
            {benefits.map((benefit) => (
              <li key={benefit} className="flex items-start gap-2">
                <Check
                  className="mt-0.5 h-4 w-4 shrink-0 text-primary-text"
                  aria-hidden="true"
                />
                <span>{benefit}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[42px] items-center justify-center rounded-[10px] border border-border bg-surface px-4 py-2 text-[13px] font-semibold text-text-primary hover:bg-surface-muted transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {t('common.close')}
          </button>

          {isOwner && onViewPlans && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onViewPlans();
              }}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-[10px] bg-primary px-4 py-2 text-[13px] font-semibold text-white hover:bg-primary-hover transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
            >
              <Crown className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('subscription.viewPlansBtn')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
