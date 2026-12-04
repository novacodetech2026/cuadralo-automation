import { useTranslation } from 'react-i18next';
import { useCuadralo } from '../../store/CuadraloContext';
import type { Expense } from '../../types/cuadralo';
import { formatExpenseDateTime, getExpenseCategoryMeta } from '../../utils/expenses';
import { formatCurrency } from '../../utils/format';

interface ExpenseRowProps {
  expense: Expense;
  onSelect?: (expense: Expense) => void;
}

export function ExpenseRow({ expense, onSelect }: ExpenseRowProps) {
  const { i18n } = useTranslation();
  const { currentBusiness } = useCuadralo();

  void i18n.language;
  const categoryMeta = getExpenseCategoryMeta(expense.category);
  const CategoryIcon = categoryMeta.icon;
  const dateTimeLabel = formatExpenseDateTime(expense, currentBusiness?.timezone);

  return (
    <div
      onClick={onSelect ? () => onSelect(expense) : undefined}
      role={onSelect ? 'button' : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onKeyDown={
        onSelect
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelect(expense);
              }
            }
          : undefined
      }
      className={`flex items-center justify-between gap-3 px-4 py-3.5 bg-white ${
        onSelect
          ? 'hover:bg-[#FAFBFD] active:bg-[#F7F8FA] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2F80ED]/40'
          : ''
      }`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[#E7E9ED] bg-[#F7F8FA] text-[#667085]"
          aria-hidden="true"
        >
          <CategoryIcon className="h-[18px] w-[18px]" strokeWidth={1.8} />
        </div>

        <div className="min-w-0">
          <p className="truncate text-[14px] sm:text-[15px] font-medium text-[#17191C]">
            {expense.description}
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12px] sm:text-[13px] text-[#667085]">
            <span>{categoryMeta.shortLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{dateTimeLabel}</span>
          </div>
        </div>
      </div>

      <p className="shrink-0 text-[14px] sm:text-[15px] font-semibold text-[#17191C] tabular-nums">
        -{formatCurrency(expense.amount)}
      </p>
    </div>
  );
}
