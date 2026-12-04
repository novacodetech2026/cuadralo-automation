import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

interface SecondaryButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  loading?: boolean;
  fullWidth?: boolean;
  size?: 'md' | 'lg';
}

export function SecondaryButton({
  children,
  loading = false,
  fullWidth = false,
  size = 'md',
  disabled,
  className = '',
  type = 'button',
  ...props
}: SecondaryButtonProps) {
  const isDisabled = disabled || loading;
  const sizeClasses =
    size === 'lg' ? 'min-h-[48px] px-5 text-[15px]' : 'min-h-[44px] px-4 text-[14px]';

  return (
    <button
      type={type}
      disabled={isDisabled}
      className={`inline-flex items-center justify-center gap-2 rounded-[12px] border border-[#E7E9ED] bg-white font-semibold text-[#17191C] whitespace-nowrap shrink-0 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/30 focus-visible:ring-offset-2 ${sizeClasses} ${
        fullWidth ? 'w-full' : ''
      } ${
        isDisabled
          ? 'opacity-50 cursor-not-allowed'
          : 'hover:bg-[#F7F8FA] hover:border-[#D5D9E0] active:scale-[0.985] cursor-pointer'
      } ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
}
