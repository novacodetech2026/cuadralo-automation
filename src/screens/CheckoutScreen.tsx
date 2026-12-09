import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  Building2,
  Check,
  CreditCard,
  Minus,
  Plus,
  ShoppingBag,
  Tag,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AppHeader,
  EmptyState,
  PrimaryButton,
  ProductImage,
  SecondaryButton,
} from '../components/ui';
import { useCuadralo } from '../store/CuadraloContext';
import { useMobileViewport } from '../hooks/useMobileViewport';
import { translateSupabaseError } from '../services/supabaseErrors';
import type { PaymentMethod } from '../types/cuadralo';
import {
  formatCountLabel,
  formatCurrency,
  getCurrencyPrefix,
} from '../utils/format';
import { roundMoney } from '../utils/quantity';
import { CartQuantityInput } from '../components/ui/CartQuantityInput';

const PAYMENT_METHODS: Array<{ id: PaymentMethod; icon: typeof Banknote }> = [
  { id: 'Efectivo', icon: Banknote },
  { id: 'Transferencia', icon: Building2 },
  { id: 'Tarjeta', icon: CreditCard },
];

export function CheckoutScreen() {
  const { t } = useTranslation();
  const {
    cart,
    products,
    cartItemCount,
    cartSubtotal,
    currentBusiness,
    incrementCartItem,
    decrementCartItem,
    setCartItemQuantity,
    isSubmittingSale,
    completeSale,
    navigateTo,
  } = useCuadralo();

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Efectivo');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const { isKeyboardOpen } = useMobileViewport();

  const productById = useMemo(() => {
    const map = new Map<string, (typeof products)[number]>();
    for (const product of products) {
      map.set(product.id, product);
    }
    return map;
  }, [products]);

  const [showDiscount, setShowDiscount] = useState(false);
  const [discountType, setDiscountType] = useState<'fixed' | 'percentage'>('percentage');
  const [discountInput, setDiscountInput] = useState('');

  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const submitLockRef = useRef(false);

  const round = roundMoney;
  const currencyPrefix = getCurrencyPrefix(currentBusiness?.currency);
  const discountsAllowed = Boolean(currentBusiness?.discountsEnabled);
  const taxEnabled = Boolean(currentBusiness?.taxEnabled);
  const resolvedTaxName = currentBusiness?.taxName?.trim() || t('financial.tax');

  const discountValue =
    discountsAllowed && showDiscount
      ? discountInput.trim() === ''
        ? 0
        : Number(discountInput)
      : 0;
  const discountAmount = round(
    discountType === 'percentage'
      ? (cartSubtotal * discountValue) / 100
      : discountValue
  );
  const invalidDiscount =
    !Number.isFinite(discountValue) ||
    discountValue < 0 ||
    discountAmount > cartSubtotal ||
    (discountType === 'percentage' && discountValue > 100);
  const base = round(cartSubtotal - (invalidDiscount ? 0 : discountAmount));
  const rate = taxEnabled ? Number(currentBusiness?.taxRate ?? 18) : 0;
  const inclusive = Boolean(taxEnabled && currentBusiness?.taxInclusive);
  const tax = round(inclusive ? (base * rate) / (100 + rate) : (base * rate) / 100);
  const taxableBase = inclusive ? round(base - tax) : base;
  const cartTotal = round(base + (inclusive ? 0 : tax));

  function handleOpenDiscount() {
    if (isSubmittingSale) return;
    setShowDiscount(true);
    setErrorMessage(null);
  }

  function handleRemoveDiscount() {
    if (isSubmittingSale) return;
    setShowDiscount(false);
    setDiscountInput('');
    setErrorMessage(null);
  }

  function handleSelectDiscountType(nextType: 'fixed' | 'percentage') {
    if (isSubmittingSale || nextType === discountType) return;
    setDiscountType(nextType);
    setErrorMessage(null);
  }

  async function triggerConfirmSale() {
    if (submitLockRef.current || isSubmittingSale || invalidDiscount) return;
    submitLockRef.current = true;
    try {
      await handleConfirmSale();
    } finally {
      submitLockRef.current = false;
    }
  }

  async function handleConfirmSale() {
    if (isSubmittingSale || invalidDiscount) return;
    setErrorMessage(null);
    const signature=JSON.stringify([currentBusiness?.id,paymentMethod,cart.map(i=>[i.productId,i.quantity]),discountValue,discountType]);
    const storageKey='cuadralo:checkout:pending:'+currentBusiness?.id;
    // Never replace an unresolved operation with a different charge.
    const pendingError = () => translateSupabaseError(
      { message: 'IDEMPOTENCY_CONFLICT' }, t('common.errorGeneric')
    );
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
      if (saved !== null) {
        if (typeof saved.signature !== 'string' || typeof saved.key !== 'string' ||
            (attempt.current && attempt.current.key !== saved.key)) {
          setErrorMessage(pendingError());
          return;
        }
        attempt.current = saved;
      }
      if (attempt.current && attempt.current.signature !== signature) {
        setErrorMessage(pendingError());
        return;
      }
      if (!attempt.current) {
        const randomId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
            ? Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('')
            : Date.now() + '-' + Math.random().toString(36).slice(2);
        attempt.current = { signature, key: 'pos:' + randomId };
      }
      // Fail closed if the retry key cannot survive a reload.
      sessionStorage.setItem(storageKey, JSON.stringify(attempt.current));
    } catch {
      setErrorMessage(pendingError());
      return;
    }
    const result = await completeSale(paymentMethod,{discount:discountValue,discountType,idempotencyKey:attempt.current.key});
    if (result.ok) {
      try { sessionStorage.removeItem(storageKey); } catch { /* sale already confirmed */ }
      attempt.current=null;
      navigateTo('sale-success');
    } else {
      setErrorMessage(result.errorMessage ?? t('common.errorGeneric'));
    }
  }

  return (
    <div
      className={`mx-auto w-full max-w-[1160px] px-4 sm:px-6 md:px-8 ${
        cart.length > 0 ? 'pb-24 lg:pb-0' : ''
      }`}
    >
      <AppHeader
        title={t('pos.checkoutTitle')}
        subtitle={t('pos.checkoutSubtitle')}
        onBack={() => navigateTo('ventas')}
        backLabel={t('pos.backToPos')}
      />

      {cart.length === 0 ? (
        <div className="mx-auto max-w-[500px]">
          <EmptyState
            icon={<ShoppingBag className="h-5 w-5" />}
            title={t('pos.cartEmptyTitle')}
            description={t('pos.cartEmptyDesc')}
            action={
              <PrimaryButton onClick={() => navigateTo('ventas')}>
                {t('pos.backToPos')}
              </PrimaryButton>
            }
          />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start lg:gap-7">
            {/* Left column (~60%): Products & Payment methods */}
            <div className="min-w-0 space-y-5 lg:col-span-7">
              <section
                aria-labelledby="checkout-items-heading"
                className="overflow-hidden rounded-[16px] border border-[#E7E9ED] bg-white shadow-[0_1px_3px_rgba(16,24,40,0.04)]"
              >
                <div className="flex items-center justify-between gap-3 border-b border-[#F0F2F5] px-5 py-4">
                  <h2
                    id="checkout-items-heading"
                    className="text-[15px] font-semibold tracking-[-0.01em] text-[#17191C]"
                  >
                    {t('pos.productsSectionTitle')}
                  </h2>
                  <span className="text-[13px] font-medium text-[#667085] tabular-nums">
                    {formatCountLabel(
                      cartItemCount,
                      t('common.productSingular'),
                      t('common.productPlural')
                    )}
                  </span>
                </div>

                <div className="divide-y divide-[#F0F2F5]">
                  {cart.map((item) => {
                    const liveProduct = productById.get(item.productId);
                    const maxStock = liveProduct?.stock ?? item.availableStock;
                    const atLimit = item.quantity >= maxStock;
                    const lineTotal = round(item.unitPrice * item.quantity);

                    return (
                      <div
                        key={item.productId}
                        className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-[#FAFBFD] sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:py-4"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3.5">
                          <ProductImage
                            src={liveProduct?.imageUrl ?? item.imageUrl}
                            alt={item.name}
                            className="h-12 w-12 shrink-0 rounded-[11px] border border-[#E7E9ED]"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[15px] font-medium leading-snug text-[#17191C]">
                              {item.name}
                            </p>
                            <p className="mt-0.5 text-[13px] text-[#667085] tabular-nums">
                              {formatCurrency(item.unitPrice)} {t('pos.unitPriceEach')}
                              {atLimit && (
                                <span className="text-[#98A2B3]">
                                  {' · '}
                                  {t('pos.maxStockHint', { count: maxStock })}
                                </span>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-4 pl-[62px] sm:justify-end sm:gap-5 sm:pl-0">
                          <div className="inline-flex shrink-0 items-center rounded-[10px] border border-[#E2E6EC] bg-[#F8F9FB] p-0.5">
                            <button
                              type="button"
                              disabled={isSubmittingSale}
                              onClick={() => decrementCartItem(item.productId)}
                              aria-label={`${item.name} -`}
                              className="flex h-9 w-9 items-center justify-center rounded-[8px] border border-[#E7E9ED] bg-white text-[#17191C] transition-all hover:border-[#D0D5DD] hover:bg-[#F7F8FA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 active:scale-[0.96] cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 sm:h-8 sm:w-8"
                            >
                              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <CartQuantityInput
                              quantity={item.quantity}
                              disabled={isSubmittingSale}
                              ariaLabel={`${item.name} ${t('pos.quantity', { defaultValue: 'quantity' })}`}
                              onCommit={(q) => setCartItemQuantity(item.productId, q)}
                            />
                            <button
                              type="button"
                              disabled={isSubmittingSale || atLimit}
                              onClick={() => incrementCartItem(item.productId)}
                              aria-label={`${item.name} +`}
                              className={`flex h-9 w-9 items-center justify-center rounded-[8px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 transition-all sm:h-8 sm:w-8 ${
                                isSubmittingSale || atLimit
                                  ? 'bg-[#E7E9ED] text-[#98A2B3] cursor-not-allowed'
                                  : 'bg-[#2F80ED] text-white hover:bg-[#1D64D8] active:scale-[0.96] cursor-pointer'
                              }`}
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>

                          <div className="min-w-[88px] text-right">
                            <p className="text-[15px] font-semibold text-[#17191C] tabular-nums">
                              {formatCurrency(lineTotal)}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section
                aria-labelledby="payment-method-heading"
                className="rounded-[16px] border border-[#E7E9ED] bg-white p-4 shadow-[0_1px_3px_rgba(16,24,40,0.04)] sm:p-6"
              >
                <h2
                  id="payment-method-heading"
                  className="mb-3.5 text-[15px] font-semibold tracking-[-0.01em] text-[#17191C]"
                >
                  {t('pos.paymentMethodTitle')}
                </h2>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {PAYMENT_METHODS.map(({ id, icon: Icon }) => {
                    const isSelected = paymentMethod === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        disabled={isSubmittingSale}
                        onClick={() => setPaymentMethod(id)}
                        aria-pressed={isSelected}
                        className={`group flex min-h-[58px] items-center justify-between gap-3 rounded-[14px] border px-4 py-3 text-left transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 sm:min-h-[104px] sm:flex-col sm:items-stretch sm:justify-between sm:p-4 ${
                          isSelected
                            ? 'border-[#2F80ED] bg-[#F5F9FF] ring-1 ring-[#2F80ED]/15'
                            : 'border-[#E7E9ED] bg-white hover:border-[#CFD5DF] hover:bg-[#FAFBFD]'
                        } disabled:cursor-not-allowed disabled:opacity-60`}
                      >
                        <div className="flex items-center gap-3 sm:w-full sm:justify-between">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] transition-colors ${
                              isSelected
                                ? 'bg-[#2F80ED] text-white'
                                : 'bg-[#F4F6F8] text-[#475467] group-hover:bg-[#ECEFF3] group-hover:text-[#17191C]'
                            }`}
                            aria-hidden="true"
                          >
                            <Icon className="h-[18px] w-[18px]" />
                          </span>
                          <span
                            className={`text-[15px] font-semibold sm:hidden ${
                              isSelected ? 'text-[#1D64D8]' : 'text-[#17191C]'
                            }`}
                          >
                            {t(`pos.methods.${id}`)}
                          </span>
                          <span
                            aria-hidden="true"
                            className={`hidden h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors sm:flex ${
                              isSelected
                                ? 'bg-[#2F80ED] text-white'
                                : 'border-[1.5px] border-[#D0D5DD] bg-white'
                            }`}
                          >
                            {isSelected && <Check className="h-3 w-3" strokeWidth={3} />}
                          </span>
                        </div>

                        <div className="flex items-center justify-between">
                          <span
                            className={`hidden text-[15px] font-semibold sm:block ${
                              isSelected ? 'text-[#1D64D8]' : 'text-[#17191C]'
                            }`}
                          >
                            {t(`pos.methods.${id}`)}
                          </span>
                          <span
                            aria-hidden="true"
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors sm:hidden ${
                              isSelected
                                ? 'bg-[#2F80ED] text-white'
                                : 'border-[1.5px] border-[#D0D5DD] bg-white'
                            }`}
                          >
                            {isSelected && <Check className="h-3 w-3" strokeWidth={3} />}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Right column (~40%): Financial Summary & Checkout Action */}
            <aside className="min-w-0 lg:col-span-5 lg:sticky lg:top-6">
              <section
                aria-labelledby="financial-summary-heading"
                className="rounded-[16px] border border-[#E7E9ED] bg-white p-4 shadow-[0_4px_16px_rgba(16,24,40,0.05)] sm:p-6"
              >
                <h2
                  id="financial-summary-heading"
                  className="text-[16px] font-semibold tracking-[-0.01em] text-[#17191C]"
                >
                  {t('pos.financialSummaryTitle')}
                </h2>

                <div className="mt-4 space-y-3">
                  {/* Subtotal */}
                  <div className="flex items-center justify-between gap-4 text-[14px]">
                    <span className="text-[#667085]">{t('pos.subtotal')}</span>
                    <span className="font-medium text-[#17191C] tabular-nums">
                      {formatCurrency(cartSubtotal)}
                    </span>
                  </div>

                  {/* Optional Discount (Manual sales only) */}
                  {discountsAllowed && (
                    <div className="pt-0.5">
                      {!showDiscount ? (
                        <button
                          type="button"
                          disabled={isSubmittingSale}
                          onClick={handleOpenDiscount}
                          className="inline-flex items-center gap-1.5 rounded-[8px] py-1 text-[13px] font-medium text-[#2F80ED] transition-colors hover:text-[#1D64D8] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t('pos.addDiscount')}</span>
                        </button>
                      ) : (
                        <div className="space-y-2.5 rounded-[12px] border border-[#E7E9ED] bg-[#F8F9FB] p-3">
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor="checkout-discount-input"
                              className="text-[13px] font-medium text-[#17191C]"
                            >
                              {t('financial.discount')}
                            </label>
                            <button
                              type="button"
                              disabled={isSubmittingSale}
                              onClick={handleRemoveDiscount}
                              className="inline-flex min-h-[30px] items-center gap-1 rounded-[7px] px-2 py-1 text-[12px] font-medium text-[#667085] transition-colors hover:bg-[#ECEEF2] hover:text-[#B42328] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{t('pos.removeDiscount')}</span>
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2.5">
                            <div
                              role="group"
                              aria-label={t('pos.discountTypeLabel')}
                              className="inline-flex shrink-0 rounded-[9px] border border-[#E2E6EC] bg-white p-0.5"
                            >
                              <button
                                type="button"
                                disabled={isSubmittingSale}
                                aria-pressed={discountType === 'percentage'}
                                title={t('financial.percentage')}
                                onClick={() => handleSelectDiscountType('percentage')}
                                className={`h-8 min-w-[40px] rounded-[7px] px-2.5 text-[13px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                                  discountType === 'percentage'
                                    ? 'bg-[#2F80ED] text-white'
                                    : 'text-[#475467] hover:text-[#17191C]'
                                }`}
                              >
                                %
                              </button>
                              <button
                                type="button"
                                disabled={isSubmittingSale}
                                aria-pressed={discountType === 'fixed'}
                                title={t('financial.fixed')}
                                onClick={() => handleSelectDiscountType('fixed')}
                                className={`h-8 min-w-[44px] rounded-[7px] px-2.5 text-[13px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                                  discountType === 'fixed'
                                    ? 'bg-[#2F80ED] text-white'
                                    : 'text-[#475467] hover:text-[#17191C]'
                                }`}
                              >
                                {currencyPrefix}
                              </button>
                            </div>

                            <div
                              className={`flex h-9 w-[136px] items-center gap-1.5 rounded-[9px] border bg-white px-2.5 transition-colors focus-within:ring-2 ${
                                invalidDiscount
                                  ? 'border-[#E5484D] focus-within:ring-[#E5484D]/25'
                                  : 'border-[#DCE0E7] focus-within:border-[#2F80ED] focus-within:ring-[#2F80ED]/20'
                              }`}
                            >
                              {discountType === 'fixed' && (
                                <span
                                  aria-hidden="true"
                                  className="shrink-0 text-[13px] font-medium text-[#667085]"
                                >
                                  {currencyPrefix}
                                </span>
                              )}
                              <input
                                id="checkout-discount-input"
                                aria-label={t('financial.discount')}
                                disabled={isSubmittingSale}
                                type="number"
                                inputMode="decimal"
                                min="0"
                                max={discountType === 'percentage' ? '100' : undefined}
                                step="0.01"
                                placeholder="0"
                                value={discountInput}
                                onChange={(e) => setDiscountInput(e.target.value)}
                                className="w-full min-w-0 bg-transparent text-right text-[14px] font-medium text-[#17191C] tabular-nums placeholder:text-[#98A2B3] focus:outline-none disabled:opacity-50"
                              />
                              {discountType === 'percentage' && (
                                <span
                                  aria-hidden="true"
                                  className="shrink-0 text-[13px] font-medium text-[#667085]"
                                >
                                  %
                                </span>
                              )}
                            </div>
                          </div>

                          {invalidDiscount && (
                            <p role="alert" className="text-[12px] font-medium text-[#B42328]">
                              {t('financial.invalid')}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Applied discount line */}
                  {discountsAllowed && showDiscount && !invalidDiscount && discountAmount > 0 && (
                    <div className="flex items-center justify-between gap-4 text-[14px]">
                      <span className="text-[#667085]">
                        {t('financial.discount')}
                        {discountType === 'percentage' ? ` (${discountValue}%)` : ''}
                      </span>
                      <span className="font-medium text-[#16A36A] tabular-nums">
                        − {formatCurrency(discountAmount)}
                      </span>
                    </div>
                  )}

                  {/* Taxable base & configured tax (only when enabled by owner) */}
                  {taxEnabled && (
                    <>
                      <div className="flex items-center justify-between gap-4 border-t border-[#F0F2F5] pt-3 text-[14px]">
                        <span className="text-[#667085]">{t('pos.taxableBase')}</span>
                        <span className="font-medium text-[#17191C] tabular-nums">
                          {formatCurrency(taxableBase)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-4 text-[14px]">
                        <span className="text-[#667085]">
                          {resolvedTaxName} ({rate}%)
                          {inclusive ? ` · ${t('financial.included')}` : ''}
                        </span>
                        <span className="font-medium text-[#17191C] tabular-nums">
                          {formatCurrency(tax)}
                        </span>
                      </div>
                    </>
                  )}
                </div>

                {/* Dominant Total */}
                <div className="mt-5 flex items-baseline justify-between gap-4 border-t border-[#E7E9ED] pt-4">
                  <span className="text-[15px] font-semibold text-[#17191C]">
                    {t('pos.totalToCharge')}
                  </span>
                  <span className="text-[30px] font-bold leading-none tracking-[-0.025em] text-[#17191C] tabular-nums sm:text-[32px]">
                    {formatCurrency(cartTotal)}
                  </span>
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="mt-4 flex items-start gap-2.5 rounded-[12px] border border-[#E5484D]/25 bg-[#FEF3F2] px-3.5 py-3 text-[13px] leading-snug text-[#B42328]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <div className="mt-5 space-y-2.5">
                  <PrimaryButton
                    fullWidth
                    size="lg"
                    disabled={invalidDiscount}
                    loading={isSubmittingSale}
                    onClick={() => void triggerConfirmSale()}
                    className="min-h-[52px] text-[15px] shadow-[0_1px_2px_rgba(47,128,237,0.24)]"
                  >
                    {isSubmittingSale
                      ? t('pos.processingSale')
                      : `${t('pos.completeSaleBtn')} · ${formatCurrency(cartTotal)}`}
                  </PrimaryButton>

                  <SecondaryButton
                    fullWidth
                    size="md"
                    disabled={isSubmittingSale}
                    onClick={() => navigateTo('ventas')}
                  >
                    {t('pos.backToPos')}
                  </SecondaryButton>
                </div>
              </section>
            </aside>
          </div>

          {/* Mobile & Tablet Sticky Bottom Checkout Bar */}
          {!isKeyboardOpen && (
            <div className="fixed bottom-16 left-0 right-0 z-30 border-t border-[#E7E9ED] bg-white/95 px-4 py-3 shadow-[0_-4px_14px_rgba(16,24,40,0.06)] backdrop-blur-md pb-safe md:bottom-0 md:left-[260px] lg:hidden">
              <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#667085]">
                    {t('pos.totalToCharge')}
                  </p>
                  <p className="truncate text-[19px] font-bold leading-tight text-[#17191C] tabular-nums">
                    {formatCurrency(cartTotal)}
                  </p>
                </div>
                <PrimaryButton
                  size="md"
                  disabled={invalidDiscount}
                  loading={isSubmittingSale}
                  onClick={() => void triggerConfirmSale()}
                  className="min-h-[46px] px-5"
                >
                  {isSubmittingSale
                    ? t('pos.processingSale')
                    : t('pos.completeSaleBtn')}
                </PrimaryButton>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
