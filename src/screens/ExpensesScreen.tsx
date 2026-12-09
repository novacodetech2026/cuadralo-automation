import { useMemo, useState } from 'react';
import { ChevronDown, Lock, Plus, Receipt, Repeat2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ExpenseRow, PrimaryButton, SecondaryButton } from '../components/ui';
import { useCuadralo } from '../store/CuadraloContext';
import type { ReportPeriod } from '../types/cuadralo';
import { getExpenseCategoryMeta } from '../utils/expenses';
import { formatCurrency } from '../utils/format';
import { filterExpensesByPeriod, getReportPeriods } from '../utils/reports';

export function ExpensesScreen() {
  const { t, i18n } = useTranslation();
  const {
    canViewFinancials,
    isSubscriptionReadOnly,
    currentBusiness,
    expenses,
    navigateTo,
    openExpenseDetail,
  } = useCuadralo();
  const [period, setPeriod] = useState<ReportPeriod>('mes');
  const [category, setCategory] = useState('');

  const periods = useMemo(() => getReportPeriods(), [i18n.language]);
  const categories = useMemo(
    () => [...new Set(expenses.map((e) => e.category))].sort(),
    [expenses]
  );

  const visible = useMemo(
    () =>
      filterExpensesByPeriod(
        expenses,
        period,
        new Date(),
        currentBusiness?.timezone
      )
        .filter((e) => !category || e.category === category)
        .sort(
          (a, b) =>
            b.date.localeCompare(a.date) ||
            b.createdAt.localeCompare(a.createdAt)
        ),
    [expenses, period, category, currentBusiness?.timezone]
  );

  if (!canViewFinancials) {
    return (
      <div className="mx-auto w-full max-w-[760px] px-4 pt-6 sm:px-5 sm:pt-10 md:px-8">
        <div className="rounded-[16px] border border-[#E7E9ED] bg-white p-4 sm:p-6 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[12px] bg-[#EAF3FF] text-[#2F80ED]">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-[18px] font-semibold text-[#17191C]">
            {t('expenses.restrictedTitle')}
          </h1>
          <p className="mx-auto max-w-md text-[14px] text-[#667085]">
            {t('expenses.restrictedDesc')}
          </p>
          <div className="pt-2">
            <PrimaryButton onClick={() => navigateTo('inicio')}>
              {t('pos.backHomeBtn')}
            </PrimaryButton>
          </div>
        </div>
      </div>
    );
  }

  const total = visible.reduce((sum, e) => sum + e.amount, 0);

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-5 md:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4 py-6 md:py-8">
        <div>
          <h1 className="text-[28px] sm:text-[30px] font-semibold tracking-[-0.02em] text-[#17191C]">
            {t('expenses.title')}
          </h1>
          <p className="mt-0.5 text-sm text-[#667085]">{t('expenses.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigateTo('gastos-recurrentes')}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#D8E7FA] bg-white px-4 text-sm font-semibold text-[#1D64D8] hover:bg-[#F5F9FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Repeat2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('recurringExpense.tabRecurring')}</span>
          </button>
          <button
            type="button"
            disabled={isSubscriptionReadOnly}
            onClick={() => navigateTo('registrar-gasto')}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#2F80ED] px-4 text-sm font-semibold text-white hover:bg-[#1D64D8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED] focus-visible:ring-offset-1 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('expenses.newExpenseBtn')}</span>
          </button>
        </div>
      </header>

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div
          role="group"
          className="inline-flex max-w-full overflow-x-auto gap-1 rounded-xl bg-[#ECEEF2] p-1"
          aria-label={t('expenses.dateLabel')}
        >
          {periods.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={period === p.id}
              onClick={() => setPeriod(p.id)}
              className={`min-h-10 rounded-lg px-3.5 text-sm whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 transition-colors cursor-pointer ${
                period === p.id
                  ? 'bg-white font-semibold text-[#17191C] shadow-xs'
                  : 'text-[#667085] hover:text-[#17191C]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <label className="flex flex-col gap-1 text-xs font-medium text-[#667085]">
          {t('expenses.categoryLabel')}
          <div className="relative">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="min-h-11 rounded-xl border border-[#E7E9ED] bg-white w-full appearance-none pl-3.5 pr-11 text-sm text-[#17191C] focus:border-[#2F80ED] focus:outline-none focus:ring-2 focus:ring-[#2F80ED]/15 cursor-pointer"
            >
              <option value="">{t('expenses.allCategories')}</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {getExpenseCategoryMeta(c).label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" aria-hidden="true" />
          </div>
        </label>
      </div>

      <section className="mb-5 rounded-2xl border border-[#E7E9ED] bg-white p-4 sm:p-5">
        <p className="text-sm text-[#667085]">{t('expenses.totalLabel')}</p>
        <p className="mt-2 break-words text-3xl font-bold tabular-nums text-[#17191C]">
          {formatCurrency(total)}
        </p>
        <p className="mt-2 text-sm text-[#667085] tabular-nums">
          {t('expenses.countLabel', { count: visible.length })}
        </p>
      </section>

      <section className="overflow-hidden rounded-2xl border border-[#E7E9ED] bg-white">
        <h2 className="border-b border-[#F0F2F5] px-5 py-4 font-semibold text-[#17191C]">
          {t('expenses.title')}
        </h2>
        {visible.length ? (
          <div className="divide-y divide-[#F0F2F5]">
            {visible.map((expense) => (
              <ExpenseRow
                key={expense.id}
                expense={expense}
                onSelect={(item) => openExpenseDetail(item.id)}
              />
            ))}
          </div>
        ) : (
          <div className="px-5 py-10 text-center text-sm text-[#667085]">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-[12px] bg-[#F7F8FA] text-[#667085]">
              <Receipt className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="font-semibold text-[#17191C]">{t('expenses.emptyTitle')}</p>
            <p className="mt-1">{t('expenses.emptyDesc')}</p>
            <div className="mt-4 flex justify-center">
              {category ? (
                <SecondaryButton onClick={() => setCategory('')}>
                  {t('expenses.allCategories')}
                </SecondaryButton>
              ) : !isSubscriptionReadOnly ? (
                <PrimaryButton onClick={() => navigateTo('registrar-gasto')}>
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('expenses.newExpenseBtn')}</span>
                </PrimaryButton>
              ) : null}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
