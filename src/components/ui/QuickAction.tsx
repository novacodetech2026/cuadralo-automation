import type { ReactNode } from 'react';

interface QuickActionProps {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  priority?: 'primary' | 'default';
  trailing?: ReactNode;
  /** Compact icon tile; needs an `@container` ancestor (switches to a row at 34rem). */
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
      className={`group flex transition-all duration-150 active:scale-[0.985] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/30 focus-visible:ring-offset-1 rounded-[12px] ${
        mobileTile
          ? 'min-h-[74px] flex-col items-center justify-center gap-1.5 px-2.5 py-2.5 text-center @[34rem]:min-h-[48px] @[34rem]:flex-row @[34rem]:items-center @[34rem]:justify-between @[34rem]:gap-2.5 @[34rem]:px-3.5 @[34rem]:py-2.5 @[34rem]:text-left'
          : 'min-h-[48px] items-center justify-between gap-2.5 px-3.5 py-2.5 text-left'
      } ${
        isPrimary
          ? 'bg-[#2F80ED] text-white shadow-[0_1px_2px_rgba(47,128,237,0.2)] hover:bg-[#1D64D8]'
          : 'border border-[#E7E9ED] bg-white text-[#17191C] hover:border-[#D5D9E0] hover:bg-[#F7F8FA]'
      } ${className}`}
    >
      <span
        className={`flex min-w-0 ${
          mobileTile
            ? 'flex-col items-center gap-1.5 @[34rem]:flex-row @[34rem]:gap-2.5'
            : 'items-center gap-2.5'
        }`}
      >
        <span
          className={`flex shrink-0 items-center justify-center rounded-[8px] transition-colors duration-150 ${
            mobileTile
              ? 'h-8 w-8 @[34rem]:h-7 @[34rem]:w-7'
              : 'h-7 w-7'
          } ${
            isPrimary
              ? 'bg-white/15 text-white'
              : 'bg-[#EAF3FF] text-[#2F80ED]'
          }`}
          aria-hidden="true"
        >
          {icon}
        </span>
        <span
          className={`${
            mobileTile
              ? 'text-[12px] leading-[1.2] break-words hyphens-auto @[34rem]:text-[13.5px] @[34rem]:leading-tight'
              : 'truncate text-[13.5px] sm:text-[14px] leading-tight'
          } font-semibold`}
        >
          {label}
        </span>
      </span>
      {trailing && (
        <span
          className={`shrink-0 opacity-85 ${
            mobileTile ? 'hidden @[34rem]:inline-flex' : ''
          }`}
        >
          {trailing}
        </span>
      )}
    </button>
  );
}
