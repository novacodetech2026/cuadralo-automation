import type { ReactNode } from 'react';

interface QuickActionProps {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  priority?: 'primary' | 'default';
  trailing?: ReactNode;
  mobileTile?: boolean;
  className?: string;
}

export function QuickAction({
  label,
  icon,
  onClick,
  priority = 'default',
  trailing,
  mobileTile = false,
  className = '',
}: QuickActionProps) {
  const isPrimary = priority === 'primary';

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group flex transition-all duration-150 active:scale-[0.985] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 rounded-[12px] ${
        mobileTile
          ? 'min-h-[76px] flex-col items-center justify-center gap-1.5 px-2 py-2.5 text-center sm:min-h-[46px] sm:flex-row sm:items-center sm:justify-between sm:gap-2 sm:px-3.5 sm:py-2.5 sm:text-left'
          : 'min-h-[46px] items-center justify-between gap-2 px-3.5 py-2.5 text-left'
      } ${
        isPrimary
          ? 'bg-[#2F80ED] text-white hover:bg-[#1D64D8]'
          : 'border border-[#E7E9ED] bg-white text-[#17191C] hover:border-[#D0D5DD] hover:bg-[#F9FAFB]'
      } ${className}`}
    >
      <span
        className={`flex min-w-0 ${
          mobileTile
            ? 'flex-col items-center gap-1.5 sm:flex-row sm:gap-2'
            : 'items-center gap-2'
        }`}
      >
        <span
          className={`flex shrink-0 items-center justify-center transition-transform duration-150 group-hover:scale-[1.04] ${
            mobileTile
              ? `h-8 w-8 rounded-[9px] sm:h-auto sm:w-auto sm:rounded-none sm:bg-transparent ${
                  isPrimary
                    ? 'bg-white/15 text-white'
                    : 'bg-[#EAF3FF] text-[#2F80ED]'
                }`
              : isPrimary
                ? 'text-white'
                : 'text-[#2F80ED]'
          }`}
          aria-hidden="true"
        >
          {icon}
        </span>
        <span
          className={`${
            mobileTile
              ? 'text-[11.5px] leading-[1.2] sm:text-[13.5px] sm:leading-tight'
              : 'truncate text-[13.5px] sm:text-[14px] leading-tight'
          } font-medium`}
        >
          {label}
        </span>
      </span>
      {trailing && (
        <span
          className={`shrink-0 opacity-85 transition-transform duration-150 group-hover:translate-x-0.5 ${
            mobileTile ? 'hidden sm:inline-flex' : ''
          }`}
        >
          {trailing}
        </span>
      )}
    </button>
  );
}
