import { useEffect, useState } from 'react';
import { Lock, Pencil, Receipt, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AppHeader,
  EmptyState,
  PrimaryButton,
  SecondaryButton,
} from '../components/ui';
import { getLocaleForLanguage } from '../i18n';
import { useCuadralo } from '../store/CuadraloContext';
import {
  formatExpenseDateTime,
  getExpenseCategoryMeta,
  parseLocalDateInput,
} from '../utils/expenses';
import { formatCurrency } from '../utils/format';

export function ExpenseDetailScreen() {
  const { t } = useTranslation();
  const {
    canViewFinancials,
    selectedExpenseId,
    getExpense,
    deleteExpense,
    currentBusiness,
    userLanguage,
    navigateTo,
  } = useCuadralo();

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [receiptFailed, setReceiptFailed] = useState(false);

  useEffect(() => {
    if (!receiptModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setReceiptModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [receiptModalOpen]);

  if (!canViewFinancials) {
    return (
      <div className="mx-auto w-full max-w-[760px] px-4 pt-6 sm:px-5 sm:pt-10 md:px-8">
        <div className="rounded-[16px] border border-border bg-surface p-4 sm:p-6 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[12px] bg-primary-soft text-primary-text">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-[18px] font-semibold text-text-primary">
            {t('expenses.restrictedTitle')}
          </h1>
          <p className="mx-auto max-w-md text-[14px] text-text-secondary">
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

  const expense = selectedExpenseId ? getExpense(selectedExpenseId) : undefined;

  if (!expense) {
    return (
      <div className="mx-auto w-full max-w-[760px] px-4 sm:px-5 md:px-8">
        <AppHeader
          title={t('expenses.detailTitle')}
          onBack={() => navigateTo('gastos')}
          backLabel={t('common.back')}
        />
        <EmptyState
          icon={<Receipt className="h-5 w-5" />}
          title={t('expenses.emptyTitle')}
          description={t('expenses.emptyDesc')}
          action={
            <SecondaryButton onClick={() => navigateTo('gastos')}>
              {t('common.back')}
            </SecondaryButton>
          }
        />
      </div>
    );
  }

  const categoryMeta = getExpenseCategoryMeta(expense.category);
  const CategoryIcon = categoryMeta.icon;
  const parsedDate = parseLocalDateInput(expense.date);
  const locale = getLocaleForLanguage(userLanguage);
  const formattedCalendarDate = parsedDate
    ? parsedDate.toLocaleDateString(locale, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : expense.date;
  const showReceipt = Boolean(expense.receiptImageUrl) && !receiptFailed;

  async function handleConfirmDelete() {
    if (!expense || isDeleting) return;
    setDeleteError(null);
    setIsDeleting(true);
    try {
      await deleteExpense(expense.id);
      setConfirmDeleteOpen(false);
      navigateTo('gastos');
    } catch (error) {
      setDeleteError(
        error instanceof Error ? error.message : t('common.errorGeneric')
      );
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[760px] px-4 sm:px-5 md:px-8">
      <AppHeader
        title={t('expenses.detailTitle')}
        onBack={() => navigateTo('gastos')}
        backLabel={t('common.back')}
      />

      <div className="space-y-6">
        {/* Primary Expense Summary */}
        <section className="overflow-hidden rounded-[16px] border border-border bg-surface">
          <div className="px-5 py-5 sm:px-6 sm:py-6">
            <div className="flex items-center gap-2.5 text-[13px] font-medium text-text-secondary">
              <CategoryIcon className="h-4 w-4 text-primary-text" aria-hidden="true" />
              <span>{categoryMeta.label}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {formatExpenseDateTime(expense, currentBusiness?.timezone)}
              </span>
            </div>

            <p className="mt-3 text-[34px] sm:text-[38px] font-bold leading-[1.08] tracking-[-0.03em] text-text-primary tabular-nums">
              -{formatCurrency(expense.amount)}
            </p>

            <h2 className="mt-2 text-[19px] font-semibold leading-snug text-text-primary">
              {expense.description}
            </h2>
          </div>

          <dl className="divide-y divide-border-subtle border-t border-border-subtle">
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
              <dt className="text-[13px] font-medium text-text-secondary">
                {t('expenses.categoryLabel')}
              </dt>
              <dd className="text-[14px] font-medium text-text-primary">
                {categoryMeta.label}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
              <dt className="text-[13px] font-medium text-text-secondary">
                {t('expenses.dateLabel')}
              </dt>
              <dd className="text-right text-[14px] font-medium capitalize text-text-primary">
                {formattedCalendarDate}
              </dd>
            </div>

            {expense.note && (
              <div className="px-5 py-3.5 sm:px-6">
                <dt className="text-[13px] font-medium text-text-secondary">
                  {t('expenses.noteLabel')}
                </dt>
                <dd className="mt-1 whitespace-pre-wrap text-[14px] leading-relaxed text-text-primary">
                  {expense.note}
                </dd>
              </div>
            )}
          </dl>
        </section>

        {/* Receipt Section */}
        {showReceipt && (
          <section
            aria-label={t('expenses.receiptLabel')}
            className="rounded-[16px] border border-border bg-surface p-4 sm:p-6"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-semibold text-text-primary">
                {t('expenses.receiptLabel')}
              </h3>
              <button
                type="button"
                onClick={() => setReceiptModalOpen(true)}
                className="text-[13px] font-medium text-primary-text hover:text-primary-text cursor-pointer"
              >
                {t('expenses.viewReceiptBtn')}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setReceiptModalOpen(true)}
              aria-label={t('expenses.viewReceiptBtn')}
              className="group block w-full overflow-hidden rounded-[12px] border border-border bg-surface-muted cursor-pointer"
            >
              <img
                src={expense.receiptImageUrl}
                alt={expense.description}
                onError={() => setReceiptFailed(true)}
                className="max-h-72 w-full object-contain transition-transform duration-200 group-hover:scale-[1.01]"
              />
            </button>
          </section>
        )}

        {/* Actions */}
        {!confirmDeleteOpen ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <PrimaryButton
              fullWidth
              size="lg"
              onClick={() => navigateTo('editar-gasto')}
            >
              <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('expenses.editTitle')}</span>
            </PrimaryButton>

            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[12px] border border-border bg-surface px-5 text-[15px] font-medium text-danger-text whitespace-nowrap shrink-0 hover:border-danger/35 hover:bg-danger/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/40 active:scale-[0.985] transition-all duration-150 cursor-pointer"
            >
              <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('expenses.deleteExpenseBtn')}</span>
            </button>
          </div>
        ) : (
          <section
            role="alertdialog"
            aria-labelledby="delete-confirm-heading"
            className="rounded-[16px] border border-danger/30 bg-surface p-4 sm:p-5"
          >
            <h3
              id="delete-confirm-heading"
              className="text-[15px] font-semibold text-text-primary"
            >
              {t('expenses.confirmDeleteTitle')}
            </h3>
            <p className="mt-1 text-[13px] text-text-secondary">
              {t('expenses.confirmDeleteDesc', { description: expense.description })}
            </p>
            {deleteError && (
              <p className="mt-2.5 text-[13px] font-medium text-danger-text">
                {deleteError}
              </p>
            )}
            <div className="mt-4 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
              <SecondaryButton
                disabled={isDeleting}
                onClick={() => {
                  setDeleteError(null);
                  setConfirmDeleteOpen(false);
                }}
                className="w-full sm:w-auto"
              >
                {t('common.cancel')}
              </SecondaryButton>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[12px] bg-danger px-4 text-[14px] font-semibold text-white whitespace-nowrap shrink-0 hover:bg-danger-hover active:scale-[0.985] transition-all duration-150 cursor-pointer disabled:opacity-60 sm:w-auto"
              >
                <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {isDeleting ? t('common.deleting') : t('expenses.confirmDeleteAction')}
                </span>
              </button>
            </div>
          </section>
        )}
      </div>

      {/* Full receipt modal */}
      {receiptModalOpen && showReceipt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('expenses.receiptLabel')}
          onClick={() => setReceiptModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[85dvh] max-w-lg overflow-hidden rounded-[16px] bg-surface p-2"
          >
            <div className="flex items-center justify-between gap-3 px-2 py-1.5">
              <span className="truncate text-[14px] font-medium text-text-primary">
                {expense.description}
              </span>
              <button
                type="button"
                onClick={() => setReceiptModalOpen(false)}
                aria-label={t('common.close')}
                className="flex h-9 w-9 items-center justify-center rounded-[8px] text-text-secondary hover:bg-surface-muted hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={expense.receiptImageUrl}
              alt={expense.description}
              className="max-h-[72dvh] w-full rounded-[12px] object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
