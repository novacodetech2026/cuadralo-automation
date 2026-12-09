import { useRef, useState, type FormEvent } from 'react';
import { AlertCircle, ArrowRight, Lock, Minus, Package, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AppHeader,
  EmptyState,
  PrimaryButton,
  SecondaryButton,
} from '../components/ui';
import { useCuadralo } from '../store/CuadraloContext';
import type {
  AdjustmentReason,
  InventoryMovementType,
} from '../types/cuadralo';
import { formatCountLabel } from '../utils/format';
import { formatQuantity, parseQuantityInput, roundQuantity } from '../utils/quantity';

const REASONS: AdjustmentReason[] = [
  'Compra / Reposición',
  'Corrección',
  'Producto dañado',
  'Uso interno',
  'Otro',
];

export function AdjustInventoryScreen() {
  const { t } = useTranslation();
  const { selectedProductId, getProduct, adjustInventory, canViewFinancials, navigateTo } =
    useCuadralo();
  const product = selectedProductId ? getProduct(selectedProductId) : undefined;

  const [type, setType] = useState<InventoryMovementType>('add');
  const [quantityInput, setQuantityInput] = useState('1');
  const [reason, setReason] = useState<AdjustmentReason>('Compra / Reposición');
  const [customNote, setCustomNote] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const submitLock = useRef(false);

  const reasonLabels: Record<AdjustmentReason, string> = {
    'Compra / Reposición': t('inventory.reasonsAdd.0'),
    'Corrección': t('inventory.reasonsAdd.2'),
    'Producto dañado': t('inventory.reasonsRemove.0'),
    'Uso interno': t('inventory.reasonsRemove.1'),
    'Otro': t('inventory.reasonsAdd.3'),
  };

  if (!canViewFinancials) {
    return (
      <div className="mx-auto w-full max-w-[760px] px-4 pt-6 sm:px-5 sm:pt-10 md:px-8">
        <div className="rounded-[16px] border border-border bg-surface p-4 sm:p-6 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[12px] bg-primary-soft text-primary-text">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-[18px] font-semibold text-text-primary">
            {t('reports.restrictedTitle')}
          </h1>
          <p className="mx-auto max-w-md text-[14px] text-text-secondary">
            {t('reports.restrictedDesc')}
          </p>
          <div className="pt-2">
            <PrimaryButton onClick={() => navigateTo('inventario')}>
              {t('pos.goToInventory')}
            </PrimaryButton>
          </div>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="mx-auto w-full max-w-[720px] px-4 sm:px-5 md:px-8">
        <AppHeader
          title={t('inventory.adjustTitle')}
          onBack={() => navigateTo('inventario')}
          backLabel={t('common.back')}
        />
        <EmptyState
          icon={<Package className="h-5 w-5" />}
          title={t('errors.productNotFound')}
          description={t('inventory.emptyDesc')}
          action={
            <SecondaryButton onClick={() => navigateTo('inventario')}>
              {t('pos.goToInventory')}
            </SecondaryButton>
          }
        />
      </div>
    );
  }

  const quantityParse = parseQuantityInput(quantityInput);
  const parsedQuantity = quantityParse.ok ? quantityParse.value : 0;
  const isQuantityValid = quantityParse.ok && parsedQuantity > 0;

  const previewStock = isQuantityValid
    ? roundQuantity(type === 'add' ? product.stock + parsedQuantity : product.stock - parsedQuantity)
    : product.stock;

  const wouldBeNegative = isQuantityValid && previewStock < 0;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!product || isSaving || submitLock.current) return;
    setErrorMessage(null);

    if (!isQuantityValid) {
      setErrorMessage(
        !quantityParse.ok && quantityParse.reason === 'precision'
          ? t('inventory.errors.invalidQuantityPrecision')
          : !quantityParse.ok && quantityParse.reason === 'ambiguous'
            ? t('inventory.errors.ambiguousQuantity', { v: quantityInput.trim() })
            : t('inventory.errors.invalidQuantity')
      );
      return;
    }

    if (wouldBeNegative) {
      setErrorMessage(
        t('errors.negativeStock', {
          requested: formatQuantity(parsedQuantity),
          current: formatQuantity(product.stock),
        })
      );
      return;
    }

    submitLock.current = true;
    setIsSaving(true);
    try {
      const result = await adjustInventory({
        productId: product.id,
        type,
        quantity: parsedQuantity,
        reason,
        customNote,
      });

      if (result.ok) {
        navigateTo('producto-detalle');
      } else {
        setErrorMessage(result.errorMessage ?? t('common.errorGeneric'));
      }
    } finally {
      submitLock.current = false;
      setIsSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[720px] px-4 sm:px-5 md:px-8">
      <AppHeader
        title={t('inventory.adjustTitle')}
        subtitle={product.name}
        onBack={() => navigateTo('producto-detalle')}
        backLabel={t('common.back')}
      />

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
        {/* Current stock + add/remove toggle */}
        <section className="rounded-[16px] border border-border bg-surface p-4 sm:p-6 space-y-5">
          <div className="flex items-baseline justify-between border-b border-border-subtle pb-4">
            <span className="text-[14px] font-medium text-text-secondary">
              {t('inventory.currentStock')}
            </span>
            <span className="text-[24px] font-bold text-text-primary tabular-nums">
              {formatCountLabel(
                product.stock,
                t('common.unitSingular'),
                t('common.unitPlural')
              )}
            </span>
          </div>

          <div
            className="grid grid-cols-2 gap-3"
            role="group"
            aria-label={t('inventory.adjustTitle')}
          >
            <button
              type="button"
              onClick={() => {
                setType('add');
                setErrorMessage(null);
                if (reason === 'Producto dañado' || reason === 'Uso interno') {
                  setReason('Compra / Reposición');
                }
              }}
              aria-pressed={type === 'add'}
              className={`inline-flex min-h-[52px] items-center justify-center gap-2 rounded-[12px] border px-3 text-[15px] font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-all duration-150 cursor-pointer ${
                type === 'add'
                  ? 'border-primary bg-primary-soft text-primary-text'
                  : 'border-border bg-surface text-text-primary hover:bg-surface-muted'
              }`}
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('inventory.adjustTypeAdd')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setType('remove');
                setErrorMessage(null);
                if (reason === 'Compra / Reposición') {
                  setReason('Corrección');
                }
              }}
              aria-pressed={type === 'remove'}
              className={`inline-flex min-h-[52px] items-center justify-center gap-2 rounded-[12px] border px-3 text-[15px] font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-all duration-150 cursor-pointer ${
                type === 'remove'
                  ? 'border-primary bg-primary-soft text-primary-text'
                  : 'border-border bg-surface text-text-primary hover:bg-surface-muted'
              }`}
            >
              <Minus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('inventory.adjustTypeRemove')}</span>
            </button>
          </div>

          {/* Quantity input */}
          <div>
            <label
              htmlFor="adjust-quantity"
              className="block text-[14px] font-medium text-text-primary"
            >
              {t('inventory.quantityLabel')}
            </label>
            <input
              id="adjust-quantity"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              aria-invalid={wouldBeNegative || Boolean(errorMessage)}
              value={quantityInput}
              onChange={(e) => {
                setQuantityInput(e.target.value);
                setErrorMessage(null);
              }}
              placeholder="10"
              className={`mt-1.5 w-full min-h-[48px] rounded-[11px] border bg-surface px-4 text-[18px] font-semibold text-text-primary tabular-nums placeholder:text-text-subtle transition-colors focus:outline-none focus:ring-2 ${
                wouldBeNegative || errorMessage
                  ? 'border-danger focus:ring-danger/20'
                  : 'border-border focus:border-primary focus:ring-primary/15'
              }`}
            />
          </div>

          {/* Reason selection */}
          <div>
            <p className="mb-2 text-[14px] font-medium text-text-primary">
              {t('inventory.reasonLabel')}
            </p>
            <div className="flex flex-wrap gap-2">
              {REASONS.map((item) => {
                const isSelected = reason === item;
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setReason(item)}
                    aria-pressed={isSelected}
                    className={`min-h-[38px] rounded-[10px] border px-3 py-1.5 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-colors duration-150 cursor-pointer ${
                      isSelected
                        ? 'border-primary bg-primary-soft text-primary-text'
                        : 'border-border bg-surface-muted text-text-primary hover:bg-surface'
                    }`}
                  >
                    {reasonLabels[item]}
                  </button>
                );
              })}
            </div>

            {reason === 'Otro' && (
              <input
                type="text"
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder={t('inventory.customReasonPlaceholder')}
                aria-label={t('inventory.customReasonLabel')}
                className="mt-3 w-full min-h-[46px] rounded-[11px] border border-border bg-surface px-3.5 text-[14px] text-text-primary placeholder:text-text-subtle focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            )}
          </div>
        </section>

        {/* Live stock preview */}
        <section
          aria-label={t('inventory.currentStock')}
          className={`flex items-center justify-between gap-4 rounded-[14px] border px-5 py-4 ${
            wouldBeNegative
              ? 'border-danger/35 bg-danger/8'
              : 'border-border bg-surface'
          }`}
        >
          <span className="text-[14px] font-medium text-text-secondary">
            {t('inventory.currentStock')}
          </span>
          <div className="flex items-center gap-2 text-[16px] font-bold tabular-nums text-text-primary">
            <span>{formatQuantity(product.stock)}</span>
            <ArrowRight className="h-4 w-4 text-text-secondary" aria-hidden="true" />
            <span
              className={
                wouldBeNegative
                  ? 'text-danger-text'
                  : type === 'add' && isQuantityValid
                    ? 'text-success'
                    : 'text-text-primary'
              }
            >
              {formatCountLabel(
                previewStock,
                t('common.unitSingular'),
                t('common.unitPlural')
              )}
            </span>
          </div>
        </section>

        {(wouldBeNegative || errorMessage) && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[12px] border border-danger/25 bg-danger/10 px-4 py-3 text-[14px] text-danger-text"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {errorMessage ??
                t('errors.negativeStock', {
                  requested: formatQuantity(parsedQuantity),
                  current: formatQuantity(product.stock),
                })}
            </span>
          </div>
        )}

        <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end">
          <SecondaryButton
            disabled={isSaving}
            onClick={() => navigateTo('producto-detalle')}
            className="w-full sm:w-auto"
          >
            {t('common.cancel')}
          </SecondaryButton>
          <PrimaryButton
            type="submit"
            size="lg"
            loading={isSaving}
            disabled={!isQuantityValid || wouldBeNegative}
            className="w-full sm:w-auto sm:min-w-[200px]"
          >
            {isSaving ? t('common.saving') : t('inventory.saveAdjustmentBtn')}
          </PrimaryButton>
        </div>
      </form>
    </div>
  );
}
