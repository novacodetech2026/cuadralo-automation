import { Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AppHeader, PrimaryButton } from '../components/ui';
import { ExpenseForm } from '../components/ui/ExpenseForm';
import { useCuadralo } from '../store/CuadraloContext';

export function AddExpenseScreen() {
  const { t } = useTranslation();
  const { canViewFinancials, addExpense, addRecurringExpense, expenseReturnRoute, navigateTo } = useCuadralo();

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

  return (
    <div className="mx-auto w-full max-w-[720px] px-4 sm:px-5 md:px-8">
      <AppHeader
        title={t('expenses.addTitle')}
        subtitle={t('expenses.subtitle')}
        onBack={() => navigateTo(expenseReturnRoute)}
        backLabel={t('common.back')}
      />

      <ExpenseForm
        allowRecurring
        submitLabel={t('expenses.saveExpenseBtn')}
        submittingLabel={t('common.saving')}
        onCancel={() => navigateTo(expenseReturnRoute)}
        onSubmit={async (values) => {
          if (values.recurring) await addRecurringExpense(values.recurring);
          else await addExpense(values);
          navigateTo(expenseReturnRoute);
        }}
      />
    </div>
  );
}
