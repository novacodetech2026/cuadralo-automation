import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

interface PrimaryButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  loading?: boolean;
  fullWidth?: boolean;
  size?: 'md' | 'lg';
}

export function PrimaryButton({
  children,
  loading = false,
  fullWidth = false,
  size = 'md',
  disabled,
  className = '',
  type = 'button',
  ...props
}: PrimaryButtonProps) {
  const isDisabled = disabled || loading;
  const sizeClasses =
    size === 'lg' ? 'min-h-[48px] px-5 text-[15px]' : 'min-h-[44px] px-4 text-[14px]';

  return (
    <button
      type={type}
      disabled={isDisabled}
      className={`inline-flex items-center justify-center gap-2 rounded-[12px] font-semibold whitespace-nowrap shrink-0 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 focus-visible:ring-offset-2 ${sizeClasses} ${
        fullWidth ? 'w-full' : ''
      } ${
        isDisabled
          ? 'bg-[#2F80ED]/50 text-white cursor-not-allowed'
          : 'bg-[#2F80ED] text-white hover:bg-[#1D64D8] active:scale-[0.985] cursor-pointer'
      } ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
}
