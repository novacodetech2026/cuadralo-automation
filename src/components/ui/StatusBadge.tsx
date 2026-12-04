import type { ReactNode } from 'react';

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'primary';

interface StatusBadgeProps {
  tone?: StatusTone;
  label: string;
  icon?: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<StatusTone, string> = {
  neutral: 'bg-[#F7F8FA] text-[#667085] border-[#E7E9ED]',
  success: 'bg-[#16A36A]/10 text-[#128053] border-[#16A36A]/20',
  warning: 'bg-[#F5A524]/12 text-[#A86804] border-[#F5A524]/25',
  danger: 'bg-[#E5484D]/10 text-[#C63237] border-[#E5484D]/20',
  primary: 'bg-[#EAF3FF] text-[#1D64D8] border-[#2F80ED]/20',
};

export function StatusBadge({
  tone = 'neutral',
  label,
  icon,
  className = '',
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[12px] font-medium leading-tight whitespace-nowrap shrink-0 ${TONE_CLASSES[tone]} ${className}`}
    >
      {icon && <span className="shrink-0" aria-hidden="true">{icon}</span>}
      <span>{label}</span>
    </span>
  );
}
