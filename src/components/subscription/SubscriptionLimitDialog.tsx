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
        className="w-full max-w-[460px] rounded-[18px] border border-[#E5E7EB] bg-white p-4 sm:p-6 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.28)] space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] border border-[#CFE2FF] bg-[#EAF3FF] text-[#2F80ED]">
              {isReadOnly ? (
                <Lock className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Sparkles className="h-5 w-5" aria-hidden="true" />
              )}
            </div>
            <div className="space-y-1">
              {!isReadOnly && (
                <span className="inline-flex items-center rounded-[6px] border border-[#CFE2FF] bg-[#EAF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D64D8]">
                  {t('subscription.limitDialog.minPlanBadge', {
                    plan: requiredPlanLabel,
                  })}
                </span>
              )}
              <h3
                id="subscription-limit-dialog-title"
                className="text-[17px] font-semibold leading-snug tracking-[-0.015em] text-[#17191C]"
              >
                {title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[#E5E7EB] text-[#667085] hover:bg-[#F7F8FA] hover:text-[#17191C] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-[13px] leading-relaxed text-[#526075]">
          {isOwner ? description : t('subscription.limitDialog.employeeMessage')}
        </p>

        {/* Optional live usage meter for bounded resource blocks */}
        {usage && !usage.unlimited && percentage !== null && (
          <div className="rounded-[12px] border border-[#E5E7EB] bg-[#F8FAFC] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[13px]">
              <span className="font-medium text-[#334155]">
                {usageLabel ?? t('subscription.limitDialog.currentUsageLabel')}
              </span>
              <span className="font-semibold text-[#B42328] tabular-nums">
                {usage.used} / {usage.limit ?? 0}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#ECEEF2]">
              <div
                className="h-full rounded-full bg-[#DC2626]"
                style={{ width: `${percentage}%` }}
              />
            </div>
          </div>
        )}

        {/* Owner-facing benefits preview when upgrading unlocks the feature */}
        {isOwner && !isReadOnly && benefits && benefits.length > 0 && (
          <ul className="space-y-2 rounded-[12px] border border-[#ECEEF2] bg-[#FAFBFD] p-3.5 text-[13px] text-[#334155]">
            {benefits.map((benefit) => (
              <li key={benefit} className="flex items-start gap-2">
                <Check
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#2F80ED]"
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
            className="inline-flex min-h-[42px] items-center justify-center rounded-[10px] border border-[#E5E7EB] bg-white px-4 py-2 text-[13px] font-semibold text-[#17191C] hover:bg-[#F7F8FA] transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]"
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
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-[10px] bg-[#2F80ED] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[#1D64D8] transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] focus-visible:ring-offset-1"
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
