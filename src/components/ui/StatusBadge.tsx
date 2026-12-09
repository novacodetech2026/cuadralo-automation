import type { ReactNode } from 'react';

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'primary';

interface StatusBadgeProps {
  tone?: StatusTone;
  label: string;
  icon?: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<StatusTone, string> = {
  neutral: 'bg-surface-muted text-text-secondary border-border',
  success: 'bg-success/10 text-success-text border-success/20',
  warning: 'bg-warning/12 text-warning-text border-warning/25',
  danger: 'bg-danger/10 text-danger-text border-danger/20',
  primary: 'bg-primary-soft text-primary-text border-primary/20',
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
