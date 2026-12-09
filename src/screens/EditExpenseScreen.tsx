import { Lock, Receipt } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AppHeader, EmptyState, PrimaryButton, SecondaryButton } from '../components/ui';
import { ExpenseForm } from '../components/ui/ExpenseForm';
import { useCuadralo } from '../store/CuadraloContext';

export function EditExpenseScreen() {
  const { t } = useTranslation();
  const {
    canViewFinancials,
    selectedExpenseId,
    getExpense,
    updateExpense,
    navigateTo,
  } = useCuadralo();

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
      <div className="mx-auto w-full max-w-[720px] px-4 sm:px-5 md:px-8">
        <AppHeader
          title={t('expenses.editTitle')}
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

  return (
    <div className="mx-auto w-full max-w-[720px] px-4 sm:px-5 md:px-8">
      <AppHeader
        title={t('expenses.editTitle')}
        subtitle={expense.description}
        onBack={() => navigateTo('gasto-detalle')}
        backLabel={t('common.back')}
      />

      <ExpenseForm
        key={expense.id}
        entityId={expense.id}
        initialValues={{
          amount: expense.amount,
          description: expense.description,
          category: expense.category,
          date: expense.date,
          note: expense.note,
          receiptImageUrl: expense.receiptImageUrl,
          receiptStoragePath: expense.receiptStoragePath,
        }}
        submitLabel={t('expenses.updateExpenseBtn')}
        submittingLabel={t('common.saving')}
        onCancel={() => navigateTo('gasto-detalle')}
        onSubmit={async (values) => {
          await updateExpense(expense.id, values);
          navigateTo('gasto-detalle');
        }}
      />
    </div>
  );
}
