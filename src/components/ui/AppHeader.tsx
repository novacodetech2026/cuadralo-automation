import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface AppHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  backLabel?: string;
  rightSlot?: ReactNode;
  className?: string;
}

export function AppHeader({
  title,
  subtitle,
  onBack,
  backLabel,
  rightSlot,
  className = '',
}: AppHeaderProps) {
  const { t } = useTranslation();
  const resolvedBackLabel = backLabel ?? t('common.back');

  return (
    <header
      className={`flex items-start justify-between gap-3 pt-4 pb-3.5 sm:gap-4 sm:pt-6 sm:pb-5 sm:items-center md:pt-8 md:pb-6 ${className}`}
    >
      <div className="flex items-start gap-3 min-w-0">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label={resolvedBackLabel}
            className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-[11px] text-text-primary hover:bg-surface-control/60 active:scale-[0.97] transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
        <div className="min-w-0">
          <h1 className="text-[22px] sm:text-[28px] lg:text-[30px] font-semibold leading-[1.2] tracking-[-0.025em] text-text-primary text-balance">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-0.5 text-[13.5px] sm:mt-1 sm:text-[15px] leading-snug text-text-secondary">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {rightSlot && <div className="shrink-0">{rightSlot}</div>}
    </header>
  );
}
