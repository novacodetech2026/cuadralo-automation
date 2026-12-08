import { useTranslation } from 'react-i18next';

interface LoadingStateProps {
  variant?: 'card' | 'list';
  rows?: number;
}

export function LoadingState({ variant = 'list', rows = 4 }: LoadingStateProps) {
  const { t } = useTranslation();

  if (variant === 'card') {
    return (
      <div
        className="rounded-[16px] border border-[#E7E9ED] bg-white p-4 sm:p-5 animate-pulse"
        aria-busy="true"
        aria-label={t('common.loading')}
      >
        <div className="h-3.5 w-28 rounded bg-[#E7E9ED]" />
        <div className="mt-3 h-8 w-44 rounded bg-[#E7E9ED]" />
        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-[#F0F2F5] pt-4">
          <div className="h-4 w-24 rounded bg-[#E7E9ED]" />
          <div className="h-4 w-28 rounded bg-[#E7E9ED]" />
        </div>
      </div>
    );
  }

  return (
    <div
      className="overflow-hidden rounded-[16px] border border-[#E7E9ED] bg-white divide-y divide-[#F0F2F5]"
      aria-busy="true"
      aria-label={t('common.loading')}
    >
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex items-center justify-between gap-4 px-4 py-3.5 animate-pulse">
          <div className="space-y-2 flex-1">
            <div className="h-4 w-40 rounded bg-[#E7E9ED]" />
            <div className="h-3 w-24 rounded bg-[#F0F2F5]" />
          </div>
          <div className="h-10 w-10 rounded-[10px] bg-[#E7E9ED]" />
        </div>
      ))}
    </div>
  );
}
