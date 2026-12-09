import { useMemo, useState } from 'react';
import { CalendarClock, Loader2, Pause, Play, Plus, Repeat2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AppHeader, PrimaryButton } from '../components/ui';
import { useCuadralo } from '../store/CuadraloContext';
import type { RecurringExpense, RecurringExpenseFrequency } from '../types/cuadralo';
import { formatCurrency } from '../utils/format';
import { getExpenseCategories } from '../utils/expenses';

const FREQUENCIES: RecurringExpenseFrequency[] = ['daily', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'];

export function RecurringExpensesScreen() {
  const { t, i18n } = useTranslation();
  const { canViewFinancials, isSubscriptionReadOnly, recurringExpenses, navigateTo, updateRecurringExpense } = useCuadralo();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<RecurringExpense>>({});
  const categories = useMemo(() => getExpenseCategories(), [i18n.language]);
  const frequencyLabel = (frequency: RecurringExpenseFrequency) => t(`recurringExpense.${frequency}`);
  const statusLabel = (status: RecurringExpense['status']) => t(`recurringExpense.status${status[0].toUpperCase()}${status.slice(1)}`);

  function beginEdit(expense: RecurringExpense) {
    setConfirmCancelId(null);
    setEditingId(expense.id);
    setDraft({ ...expense });
    setError(null);
  }

  async function saveEdit(id: string) {
    if (!draft.description?.trim() || !draft.amount || !draft.startDate) return;
    setSavingId(id);
    setError(null);
    try {
      await updateRecurringExpense(id, {
        description: draft.description,
        amount: Number(draft.amount),
        category: draft.category,
        note: draft.note ?? '',
        frequency: draft.frequency,
        startDate: draft.startDate,
        endDate: draft.endDate ?? '',
      });
      setEditingId(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('common.errorGeneric'));
    } finally {
      setSavingId(null);
    }
  }

  async function changeStatus(expense: RecurringExpense, status: 'active' | 'paused' | 'cancelled') {
    setSavingId(expense.id);
    setError(null);
    try {
      await updateRecurringExpense(expense.id, { status });
      if (status === 'cancelled') {
        setConfirmCancelId(null);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('common.errorGeneric'));
    } finally {
      setSavingId(null);
    }
  }

  if (!canViewFinancials) {
    return (
      <div className="mx-auto max-w-[760px] px-4 pt-6 sm:px-5 sm:pt-10 md:px-8">
        <section className="rounded-2xl border border-border bg-surface p-4 sm:p-6 text-center">
          <h1 className="font-semibold text-text-primary">{t('expenses.restrictedTitle')}</h1>
          <p className="mt-2 text-sm text-text-secondary">{t('expenses.restrictedDesc')}</p>
          <button
            type="button"
            onClick={() => navigateTo('gastos')}
            className="mt-4 text-sm font-semibold text-primary-text hover:underline cursor-pointer"
          >
            {t('common.back')}
          </button>
        </section>
      </div>
    );
  }

  const inputCls =
    'mt-1 min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-text-primary transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15';

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-5 md:px-8">
      <AppHeader
        title={t('recurringExpense.sectionTitle')}
        subtitle={t('recurringExpense.sectionDesc')}
        onBack={() => navigateTo('gastos')}
        backLabel={t('common.back')}
        rightSlot={
          !isSubscriptionReadOnly ? (
            <PrimaryButton onClick={() => navigateTo('registrar-gasto')} className="shrink-0 whitespace-nowrap">
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('expenses.newExpenseBtn')}</span>
            </PrimaryButton>
          ) : undefined
        }
      />

      {error && (
        <div role="alert" className="mb-4 rounded-xl border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger-text">
          {error}
        </div>
      )}

      <div className="space-y-3">
        {!recurringExpenses.length && (
          <section className="rounded-2xl border border-dashed border-border bg-surface px-5 py-14 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-primary-soft text-primary-text">
              <Repeat2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="text-[16px] font-semibold text-text-primary">{t('recurringExpense.emptyTitle')}</h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-text-secondary">{t('recurringExpense.emptyDesc')}</p>
            {!isSubscriptionReadOnly && (
              <div className="mt-5 flex justify-center">
                <PrimaryButton onClick={() => navigateTo('registrar-gasto')}>
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('expenses.newExpenseBtn')}</span>
                </PrimaryButton>
              </div>
            )}
          </section>
        )}

        {recurringExpenses.map((item) => {
          const isEditing = editingId === item.id;
          const isConfirmingCancel = confirmCancelId === item.id;
          const isSaving = savingId === item.id;
          return (
            <article key={item.id} className="overflow-hidden rounded-2xl border border-border bg-surface">
              <div className="flex flex-wrap items-start justify-between gap-4 p-5">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-text">
                    <Repeat2 className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="break-words font-semibold text-text-primary">{item.description}</h2>
                    <p className="mt-1 text-sm text-text-secondary tabular-nums">
                      {frequencyLabel(item.frequency)} · {formatCurrency(item.amount)}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('recurringExpense.nextRun')}: {item.nextRunDate}
                      </span>
                      <span>
                        {t('recurringExpense.ends')}: {item.endDate || t('recurringExpense.noEndDate')}
                      </span>
                    </div>
                  </div>
                </div>
                <span
                  className={
                    'rounded-full px-2.5 py-1 text-xs font-semibold ' +
                    (item.status === 'active'
                      ? 'bg-success-soft text-success-text'
                      : 'bg-surface-hover text-text-muted')
                  }
                >
                  {statusLabel(item.status)}
                </span>
              </div>

              {isEditing && (
                <div className="grid gap-3 border-t border-border-subtle bg-surface-subtle p-5 sm:grid-cols-2">
                  <label className="text-xs font-medium text-text-secondary">
                    {t('expenses.descriptionLabel')}
                    <input
                      value={draft.description ?? ''}
                      onChange={(e) => setDraft((v) => ({ ...v, description: e.target.value }))}
                      className={inputCls}
                    />
                  </label>
                  <label className="text-xs font-medium text-text-secondary">
                    {t('expenses.amountLabel')}
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={draft.amount ?? ''}
                      onChange={(e) => setDraft((v) => ({ ...v, amount: Number(e.target.value) }))}
                      className={`${inputCls} tabular-nums`}
                    />
                  </label>
                  <label className="text-xs font-medium text-text-secondary">
                    {t('expenses.categoryLabel')}
                    <select
                      value={draft.category ?? item.category}
                      onChange={(e) => setDraft((v) => ({ ...v, category: e.target.value as RecurringExpense['category'] }))}
                      className={inputCls}
                    >
                      {categories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-medium text-text-secondary">
                    {t('recurringExpense.frequency')}
                    <select
                      value={draft.frequency ?? item.frequency}
                      onChange={(e) => setDraft((v) => ({ ...v, frequency: e.target.value as RecurringExpenseFrequency }))}
                      className={inputCls}
                    >
                      {FREQUENCIES.map((frequency) => (
                        <option key={frequency} value={frequency}>
                          {frequencyLabel(frequency)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-medium text-text-secondary">
                    {t('recurringExpense.startDate')}
                    <input
                      type="date"
                      value={draft.startDate ?? item.startDate}
                      onChange={(e) => setDraft((v) => ({ ...v, startDate: e.target.value }))}
                      className={`${inputCls} tabular-nums`}
                    />
                  </label>
                  <label className="text-xs font-medium text-text-secondary">
                    {t('recurringExpense.endDate')}
                    <input
                      type="date"
                      min={draft.startDate ?? item.startDate}
                      value={draft.endDate ?? ''}
                      onChange={(e) => setDraft((v) => ({ ...v, endDate: e.target.value || undefined }))}
                      className={`${inputCls} tabular-nums`}
                    />
                  </label>
                  <label className="text-xs font-medium text-text-secondary sm:col-span-2">
                    {t('expenses.noteLabel')}
                    <input
                      value={draft.note ?? ''}
                      onChange={(e) => setDraft((v) => ({ ...v, note: e.target.value }))}
                      className={inputCls}
                    />
                  </label>
                  <div className="flex justify-end gap-2 sm:col-span-2">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="min-h-10 rounded-lg border border-border bg-surface px-3.5 text-sm font-medium text-text-muted hover:bg-surface-muted hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-colors cursor-pointer"
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void saveEdit(item.id)}
                      className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                      <span>{t('recurringExpense.saveChanges')}</span>
                    </button>
                  </div>
                </div>
              )}

              {isConfirmingCancel ? (
                <div
                  role="alertdialog"
                  aria-label={t('recurringExpense.cancelRule')}
                  className="flex flex-wrap items-center justify-between gap-3 border-t border-danger/25 bg-danger-soft/70 px-5 py-3.5"
                >
                  <p className="text-[13px] font-medium text-danger-text">
                    {t('recurringExpense.confirmCancel')}
                  </p>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => setConfirmCancelId(null)}
                      className="min-h-9 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-text-primary hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void changeStatus(item, 'cancelled')}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-danger px-3 text-xs font-semibold text-white hover:bg-danger-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/40 cursor-pointer disabled:opacity-60"
                    >
                      {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                      <span>{t('recurringExpense.cancelRule')}</span>
                    </button>
                  </div>
                </div>
              ) : (
                item.status !== 'cancelled' &&
                item.status !== 'completed' && (
                  <div className="flex flex-wrap justify-end gap-2 border-t border-border-subtle px-5 py-3">
                    <button
                      disabled={isSaving}
                      type="button"
                      onClick={() => beginEdit(item)}
                      className="min-h-9 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-text-primary hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {t('recurringExpense.edit')}
                    </button>
                    {item.status === 'active' ? (
                      <button
                        disabled={isSaving}
                        type="button"
                        onClick={() => void changeStatus(item, 'paused')}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-text-primary hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t('recurringExpense.pause')}</span>
                      </button>
                    ) : (
                      <button
                        disabled={isSaving}
                        type="button"
                        onClick={() => void changeStatus(item, 'active')}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-text-primary hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t('recurringExpense.resume')}</span>
                      </button>
                    )}
                    <button
                      disabled={isSaving}
                      type="button"
                      onClick={() => {
                        setEditingId(null);
                        setConfirmCancelId(item.id);
                      }}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-danger-text hover:bg-danger-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/40 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('recurringExpense.cancelRule')}</span>
                    </button>
                    {isSaving && <span className="sr-only">{t('common.saving')}</span>}
                  </div>
                )
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
