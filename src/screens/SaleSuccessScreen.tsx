import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PrimaryButton, SecondaryButton } from '../components/ui';
import { useCuadralo } from '../store/CuadraloContext';
import { formatCountLabel, formatCurrency } from '../utils/format';

export function SaleSuccessScreen() {
  const { t } = useTranslation();
  const {
    canViewFinancials,
    lastCompletedSale,
    startNewSale,
    navigateTo,
  } = useCuadralo();

  if (!lastCompletedSale) {
    return (
      <div className="mx-auto flex min-h-[70dvh] w-full max-w-md flex-col items-center justify-center px-5 text-center">
        <p className="text-[16px] font-semibold text-text-primary">
          {t('pos.cartEmptyTitle')}
        </p>
        <div className="mt-4 w-full">
          <PrimaryButton fullWidth size="lg" onClick={startNewSale}>
            {t('pos.newSaleBtn')}
          </PrimaryButton>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-[75dvh] w-full max-w-md flex-col justify-center px-5 pt-8">
      <div className="flex flex-col items-center text-center">
        <div
          className="flex h-16 w-16 items-center justify-center rounded-full bg-success/12 text-success ring-4 ring-success/[0.06] transition-transform duration-200"
          aria-hidden="true"
        >
          <Check className="h-8 w-8" strokeWidth={2.5} />
        </div>

        <h1 className="mt-5 text-[24px] font-semibold tracking-[-0.02em] text-text-primary">
          {t('pos.successTitle')}
        </h1>
        <p className="mt-1.5 text-[15px] text-text-secondary">
          {t('pos.successSubtitle')}
        </p>
      </div>

      <div className="mt-7 overflow-hidden rounded-[16px] border border-border bg-surface shadow-[0_1px_3px_rgba(16,24,40,0.04)] divide-y divide-border-subtle">
        <div className="space-y-2 px-5 py-4 text-[14px]">
          <div className="flex items-center justify-between gap-4">
            <span className="text-text-secondary">{t('pos.subtotal')}</span>
            <span className="font-medium text-text-primary tabular-nums">
              {formatCurrency(lastCompletedSale.subtotal)}
            </span>
          </div>
          {(lastCompletedSale.discount ?? 0) > 0 && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-text-secondary">
                {t('reports.salesHistory.discountLabel')}
              </span>
              <span className="font-medium text-success tabular-nums">
                −{formatCurrency(lastCompletedSale.discount ?? 0)}
              </span>
            </div>
          )}
          {(lastCompletedSale.taxAmount ?? 0) > 0 && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-text-secondary">
                {lastCompletedSale.taxName ?? t('financial.tax')} ({lastCompletedSale.taxRate ?? 0}%)
                {lastCompletedSale.taxInclusive ? ` · ${t('financial.included')}` : ''}
              </span>
              <span className="font-medium text-text-primary tabular-nums">
                {formatCurrency(lastCompletedSale.taxAmount ?? 0)}
              </span>
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-4 bg-surface-subtle px-5 py-4">
          <span className="text-[14px] font-semibold text-text-primary">
            {t('pos.totalToCharge')}
          </span>
          <span className="text-[22px] font-bold text-text-primary tabular-nums">
            {formatCurrency(lastCompletedSale.total)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 px-5 py-4">
          <span className="text-[14px] text-text-secondary">
            {t('pos.receiptMethod')}
          </span>
          <span className="text-[15px] font-semibold text-text-primary">
            {t(`pos.methods.${lastCompletedSale.paymentMethod}`, {
              defaultValue: lastCompletedSale.paymentMethod,
            })}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 px-5 py-4">
          <span className="text-[14px] text-text-secondary">
            {t('pos.receiptItems')}
          </span>
          <span className="text-[15px] font-semibold text-text-primary tabular-nums">
            {formatCountLabel(
              lastCompletedSale.itemCount,
              t('common.productSingular'),
              t('common.productPlural')
            )}
          </span>
        </div>
      </div>

      <div className="mt-6 space-y-3">
        <PrimaryButton fullWidth size="lg" onClick={startNewSale}>
          {t('pos.newSaleBtn')}
        </PrimaryButton>
        {canViewFinancials ? (
          <SecondaryButton
            fullWidth
            size="lg"
            onClick={() => navigateTo('reportes')}
          >
            {t('pos.viewReportsBtn')}
          </SecondaryButton>
        ) : (
          <SecondaryButton
            fullWidth
            size="lg"
            onClick={() => navigateTo('inicio')}
          >
            {t('pos.backHomeBtn')}
          </SecondaryButton>
        )}
      </div>
    </div>
  );
}
