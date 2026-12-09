import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  PackagePlus,
  Pencil,
  Receipt,
  RotateCcw,
  ShoppingBag,
  SlidersHorizontal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  AIActionKind,
  AIPendingActionCard,
  ArchiveProductResult,
  ExpenseCategory,
  PaymentMethod,
  RestoreProductResult,
} from '../../types/cuadralo';
import { formatCurrencyCompact } from '../../utils/format';
import { ProductImage } from './ProductImage';
import { formatQuantity, parseQuantityInput, roundMoney } from '../../utils/quantity';

interface AIActionCardProps {
  card: AIPendingActionCard;
  isBusy: boolean;
  onConfirm: (actionId: string) => Promise<void>;
  onCancel: (actionId: string) => Promise<void>;
  onEdit: (actionId: string, updatedFields: Record<string, unknown>) => Promise<boolean>;
  onExecuteOwnerPinAction?: (params: {
    actionId: string;
    kind: 'archive_product' | 'restore_product';
    productId: string;
    pin: string;
    reason?: string;
  }) => Promise<ArchiveProductResult | RestoreProductResult>;
}

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'compras',
  'servicios',
  'transporte',
  'alquiler',
  'nomina',
  'impuestos',
  'marketing',
  'otros',
];

const PAYMENT_METHODS: PaymentMethod[] = ['Efectivo', 'Transferencia', 'Tarjeta'];

function getKindIcon(kind: AIActionKind) {
  switch (kind) {
    case 'sale':
      return ShoppingBag;
    case 'expense':
      return Receipt;
    case 'product':
      return PackagePlus;
    case 'archive_product':
      return Trash2;
    case 'restore_product':
      return RotateCcw;
    case 'stock':
    case 'edit_product':
      return SlidersHorizontal;
  }
}

interface EditableSaleRow {
  productId: string;
  productName: string;
  imageUrl?: string | null;
  quantity: number;
  unitPrice: number;
  unitPriceText: string;
  quantityText: string;
  availableStock: number;
}

export function AIActionCard({
  card,
  isBusy,
  onConfirm,
  onCancel,
  onEdit,
  onExecuteOwnerPinAction,
}: AIActionCardProps) {
  const { t } = useTranslation();
  const [isEditing, setIsEditing] = useState(false);
  const [qtyError, setQtyError] = useState<string | null>(null);
  const [ownerPin, setOwnerPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  // Local editable draft state (synced with card.editableData)
  const [salePayment, setSalePayment] = useState<PaymentMethod>('Efectivo');
  const [saleItems, setSaleItems] = useState<EditableSaleRow[]>([]);
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expCat, setExpCat] = useState<ExpenseCategory>('otros');
  const [expDate, setExpDate] = useState('');
  const [stockType, setStockType] = useState<'add' | 'remove'>('add');
  const [stockQty, setStockQty] = useState('1');
  const [stockReason, setStockReason] = useState('');
  const [prodName, setProdName] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodStock, setProdStock] = useState('0');
  const [prodMinStock, setProdMinStock] = useState('5');
  const [prodCategory, setProdCategory] = useState('General');

  useEffect(() => {
    const d = card.editableData;
    if (d.kind === 'sale') {
      setSalePayment(d.paymentMethod);
      setSaleItems(
        d.items.map((item) => ({
          ...item,
          unitPriceText: String(item.unitPrice),
          quantityText: String(item.quantity),
        }))
      );
    } else if (d.kind === 'expense') {
      setExpDesc(d.description);
      setExpAmount(String(d.amount));
      setExpCat(d.category);
      setExpDate(d.date);
    } else if (d.kind === 'stock') {
      setStockType(d.type);
      setStockQty(String(d.quantity));
      setStockReason(d.reason);
    } else if (d.kind === 'product') {
      setProdName(d.name);
      setProdPrice(String(d.price));
      setProdStock(String(d.stock));
      setProdMinStock(String(d.minStock));
      setProdCategory(d.category);
    } else if (d.kind === 'edit_product') {
      setProdName(d.name);
      setProdPrice(String(d.price));
      setProdMinStock(String(d.minStock));
      setProdCategory(d.category ?? 'General');
    }
    if (card.status !== 'pending') {
      setIsEditing(false);
    }
  }, [card]);

  const Icon = getKindIcon(card.kind);
  const isPending = card.status === 'pending';
  const isConfirmed = card.status === 'confirmed';
  const isCancelled = card.status === 'cancelled';

  const statusMeta = isConfirmed
    ? {
        label: t('ai.actionCard.statusConfirmed'),
        badgeClass: 'bg-success-soft text-success-text border-success/20',
        iconWrapClass: 'bg-success-soft text-success-text',
        StatusIcon: CheckCircle2,
      }
    : isCancelled
      ? {
          label: t('ai.actionCard.statusCancelled'),
          badgeClass: 'bg-surface-hover text-text-secondary border-border',
          iconWrapClass: 'bg-surface-hover text-text-secondary',
          StatusIcon: XCircle,
        }
      : card.status === 'expired'
        ? {
            label: t('ai.actionCard.statusExpired'),
            badgeClass: 'bg-warning-soft text-warning-text border-warning/30',
            iconWrapClass: 'bg-warning-soft text-warning-text',
            StatusIcon: Clock,
          }
        : {
            label: t('ai.actionCard.statusPending'),
            badgeClass: 'bg-primary-soft text-primary-text border-primary/20',
            iconWrapClass: 'bg-primary-soft text-primary-text',
            StatusIcon: Clock,
          };

  const StatusIcon = statusMeta.StatusIcon;

  async function runGuarded(action: () => Promise<void>) {
    if (inFlightRef.current || isBusy || !isPending) return;
    inFlightRef.current = true;
    try {
      await action();
    } finally {
      inFlightRef.current = false;
    }
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!isPending || isBusy || inFlightRef.current) return;

    const d = card.editableData;
    let updatedFields: Record<string, unknown> = {};
    setQtyError(null);

    // Quantities keep their exact decimals (max 3); invalid/ambiguous text is reported, never coerced.
    const readQty = (raw: string, allowZero: boolean): number | null => {
      const r = parseQuantityInput(raw);
      if (r.ok && (allowZero || r.value > 0)) return r.value;
      setQtyError(
        !r.ok && r.reason === 'precision'
          ? t('inventory.errors.invalidQuantityPrecision')
          : !r.ok && r.reason === 'ambiguous'
            ? t('inventory.errors.ambiguousQuantity', { v: raw.trim() })
            : t(allowZero ? 'inventory.errors.invalidStock' : 'inventory.errors.invalidQuantity')
      );
      return null;
    };

    if (d.kind === 'sale') {
      const parsedQuantities = saleItems.map((i) => readQty(i.quantityText, false));
      if (parsedQuantities.some((q) => q === null)) return;
      updatedFields = {
        paymentMethod: salePayment,
        items: saleItems.map((i, qi) => {
          const parsedPrice = Number(i.unitPriceText);
          const safePrice =
            Number.isFinite(parsedPrice) && parsedPrice >= 0
              ? roundMoney(parsedPrice)
              : i.unitPrice;
          return {
            productId: i.productId,
            productName: i.productName,
            imageUrl: i.imageUrl ?? null,
            quantity: parsedQuantities[qi] as number,
            unitPrice: safePrice,
            availableStock: i.availableStock,
          };
        }),
      };
    } else if (d.kind === 'expense') {
      updatedFields = {
        description: expDesc.trim(),
        amount: Number(expAmount),
        category: expCat,
        date: expDate,
      };
    } else if (d.kind === 'stock') {
      const stockQtyValue = readQty(stockQty, false);
      if (stockQtyValue === null) return;
      updatedFields = {
        type: stockType,
        quantity: stockQtyValue,
        reason: stockReason.trim(),
      };
    } else if (d.kind === 'product') {
      const stockValue = readQty(prodStock, true);
      const minStockValue = readQty(prodMinStock, true);
      if (stockValue === null || minStockValue === null) return;
      updatedFields = {
        name: prodName.trim(),
        price: Number(prodPrice),
        stock: stockValue,
        minStock: minStockValue,
        category: prodCategory.trim() || 'General',
      };
    } else if (d.kind === 'edit_product') {
      const editMinStockValue = readQty(prodMinStock, true);
      if (editMinStockValue === null) return;
      updatedFields = {
        name: prodName.trim(),
        price: Number(prodPrice),
        minStock: editMinStockValue,
      };
    }

    inFlightRef.current = true;
    try {
      const ok = await onEdit(card.actionId, updatedFields);
      if (ok) {
        setIsEditing(false);
      }
    } finally {
      inFlightRef.current = false;
    }
  }

  const estimatedSaleTotal =
    card.editableData.kind === 'sale'
      ? saleItems.reduce((sum, item) => {
          const parsed = Number(item.unitPriceText);
          const price = Number.isFinite(parsed) && parsed >= 0 ? parsed : item.unitPrice;
          const q = parseQuantityInput(item.quantityText);
          return sum + roundMoney((q.ok ? q.value : item.quantity) * price);
        }, 0)
      : 0;

  const saleEditableData = card.editableData.kind === 'sale' ? card.editableData : null;
  const saleSummaryTotal = saleEditableData
    ? saleEditableData.items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0)
    : 0;
  const pinActionData =
    card.editableData.kind === 'archive_product' ||
    card.editableData.kind === 'restore_product'
      ? card.editableData
      : null;
  const editProductData =
    card.editableData.kind === 'edit_product' ? card.editableData : null;

  async function handleOwnerPinSubmit(e: FormEvent) {
    e.preventDefault();
    if (!pinActionData || !onExecuteOwnerPinAction || !isPending || isBusy || inFlightRef.current) {
      return;
    }
    const cleanPin = ownerPin.replace(/\D/g, '').trim();
    if (cleanPin.length < 4 || cleanPin.length > 6) {
      setPinError(t('inventory.deleteProduct.errors.invalidPinFormat'));
      return;
    }
    setPinError(null);
    inFlightRef.current = true;
    try {
      const res = await onExecuteOwnerPinAction({
        actionId: card.actionId,
        kind: pinActionData.kind,
        productId: pinActionData.productId,
        pin: cleanPin,
        reason: pinActionData.reason,
      });
      if (res.ok) {
        setOwnerPin('');
        setPinError(null);
      } else if (res.code === 'PIN_NOT_CONFIGURED') {
        setPinError(t('inventory.deleteProduct.errors.pinNotConfigured'));
      } else if (res.code === 'PIN_LOCKED') {
        setPinError(
          t('inventory.deleteProduct.errors.pinLocked', {
            minutes: Math.max(1, Math.ceil((res.retryAfterSeconds ?? 60) / 60)),
          })
        );
      } else if (res.code === 'INVALID_PIN') {
        setPinError(
          t('inventory.deleteProduct.errors.invalidPin', {
            remaining: res.remainingAttempts ?? 0,
          })
        );
      } else {
        setPinError(res.errorMessage || t('ai.errorFallback'));
      }
    } finally {
      inFlightRef.current = false;
    }
  }

  return (
    <div
      className={`mt-2.5 overflow-hidden rounded-[12px] border bg-surface transition-colors ${
        isConfirmed
          ? 'border-success/30'
          : isCancelled || card.status === 'expired'
            ? 'border-border opacity-90'
            : 'border-border shadow-[0_1px_3px_rgba(16,24,40,0.04)]'
      }`}
    >
      {/* Card Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface-subtle px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] ${statusMeta.iconWrapClass}`}
            aria-hidden="true"
          >
            <Icon className="h-3.5 w-3.5" strokeWidth={2} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-text-primary">
              {card.title}
            </p>
          </div>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-[7px] border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${statusMeta.badgeClass}`}
        >
          <StatusIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{statusMeta.label}</span>
        </span>
      </div>

      {/* Body: Summary View or Inline Editor */}
      {isEditing && isPending ? (
        <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-3 p-3">
          {qtyError && (
            <p role="alert" className="text-[12px] font-medium text-danger-text">
              {qtyError}
            </p>
          )}
          {card.editableData.kind === 'sale' && (
            <>
              <div className="space-y-2">
                {saleItems.map((item, idx) => (
                  <div
                    key={item.productId}
                    className="rounded-[10px] border border-border bg-surface-subtle p-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <ProductImage
                        src={item.imageUrl}
                        alt={item.productName}
                        className="h-9 w-9 shrink-0 rounded-[8px] border border-border"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-semibold text-text-primary">
                          {item.productName}
                        </p>
                        <p className="text-[11px] text-text-secondary tabular-nums">
                          {t('reports.salesHistory.availableStockHint', {
                            max: Math.max(1, item.availableStock),
                          })}
                        </p>
                      </div>
                    </div>

                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor={`ai-qty-${card.actionId}-${idx}`}
                          className="mb-1 block text-[11px] font-medium text-text-muted"
                        >
                          {t('ai.actionCard.quantityShort')}
                        </label>
                        <input
                          id={`ai-qty-${card.actionId}-${idx}`}
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          value={item.quantityText}
                          onChange={(e) => {
                            const text = e.target.value;
                            const parsed = parseQuantityInput(text);
                            setSaleItems((prev) =>
                              prev.map((row, rowIdx) =>
                                rowIdx === idx
                                  ? {
                                      ...row,
                                      quantityText: text,
                                      quantity: parsed.ok && parsed.value > 0 ? parsed.value : row.quantity,
                                    }
                                  : row
                              )
                            );
                          }}
                          className="w-full rounded-[8px] border border-border-strong bg-surface px-2.5 py-1.5 text-right text-[13px] font-medium text-text-primary tabular-nums focus:border-primary focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`ai-price-${card.actionId}-${idx}`}
                          className="mb-1 block text-[11px] font-medium text-text-muted"
                        >
                          {t('ai.actionCard.unitPriceLabel')}
                        </label>
                        <input
                          id={`ai-price-${card.actionId}-${idx}`}
                          type="number"
                          min={0}
                          step="0.01"
                          value={item.unitPriceText}
                          onChange={(e) => {
                            const raw = e.target.value;
                            const parsed = Number(raw);
                            setSaleItems((prev) =>
                              prev.map((row, rowIdx) =>
                                rowIdx === idx
                                  ? {
                                      ...row,
                                      unitPriceText: raw,
                                      unitPrice:
                                        Number.isFinite(parsed) && parsed >= 0
                                          ? parsed
                                          : row.unitPrice,
                                    }
                                  : row
                              )
                            );
                          }}
                          className="w-full rounded-[8px] border border-border-strong bg-surface px-2.5 py-1.5 text-right text-[13px] font-medium text-text-primary tabular-nums focus:border-primary focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <p className="mb-1 text-[11.5px] font-medium text-text-muted">
                  {t('pos.paymentMethodTitle')}
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {PAYMENT_METHODS.map((method) => {
                    const selected = salePayment === method;
                    return (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setSalePayment(method)}
                        className={`min-h-[34px] rounded-[8px] border px-2 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          selected
                            ? 'border-primary bg-primary-soft text-primary-text'
                            : 'border-border bg-surface text-text-muted hover:border-border-strong'
                        }`}
                      >
                        {t(`pos.methods.${method}`)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-[8px] bg-surface-muted px-2.5 py-2 text-[12.5px]">
                <span className="text-text-secondary">{t('ai.actionCard.previewTotal')}</span>
                <span className="font-semibold text-text-primary tabular-nums">
                  {formatCurrencyCompact(estimatedSaleTotal)}
                </span>
              </div>
            </>
          )}

          {card.editableData.kind === 'expense' && (
            <div className="space-y-2">
              <div>
                <label className="mb-1 block text-[11.5px] font-medium text-text-muted">
                  {t('expenses.descriptionLabel')}
                </label>
                <input
                  type="text"
                  required
                  value={expDesc}
                  onChange={(e) => setExpDesc(e.target.value)}
                  className="w-full rounded-[8px] border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-text-primary focus:border-primary focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11.5px] font-medium text-text-muted">
                    {t('expenses.amountLabel')}
                  </label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    className="w-full rounded-[8px] border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-text-primary tabular-nums focus:border-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-medium text-text-muted">
                    {t('expenses.dateLabel')}
                  </label>
                  <input
                    type="date"
                    required
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="w-full rounded-[8px] border border-border-strong bg-surface px-2 py-1.5 text-[12.5px] text-text-primary tabular-nums focus:border-primary focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-medium text-text-muted">
                  {t('expenses.categoryLabel')}
                </label>
                <select
                  value={expCat}
                  onChange={(e) => setExpCat(e.target.value as ExpenseCategory)}
                  className="w-full rounded-[8px] border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-text-primary focus:border-primary focus:outline-none"
                >
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {t(`expenses.categories.${cat}.label`)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {card.editableData.kind === 'stock' && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setStockType('add')}
                  className={`min-h-[34px] rounded-[8px] border px-2 text-[12px] font-medium cursor-pointer whitespace-nowrap ${
                    stockType === 'add'
                      ? 'border-primary bg-primary-soft text-primary-text'
                      : 'border-border bg-surface text-text-muted'
                  }`}
                >
                  {t('inventory.adjustTypeAdd')}
                </button>
                <button
                  type="button"
                  onClick={() => setStockType('remove')}
                  className={`min-h-[34px] rounded-[8px] border px-2 text-[12px] font-medium cursor-pointer whitespace-nowrap ${
                    stockType === 'remove'
                      ? 'border-primary bg-primary-soft text-primary-text'
                      : 'border-border bg-surface text-text-muted'
                  }`}
                >
                  {t('inventory.adjustTypeRemove')}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11.5px] font-medium text-text-muted">
                    {t('inventory.quantityLabel')}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    required
                    value={stockQty}
                    onChange={(e) => setStockQty(e.target.value)}
                    className="w-full rounded-[8px] border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-text-primary tabular-nums focus:border-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-medium text-text-muted">
                    {t('inventory.reasonLabel')}
                  </label>
                  <input
                    type="text"
                    value={stockReason}
                    onChange={(e) => setStockReason(e.target.value)}
                    className="w-full rounded-[8px] border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-text-primary focus:border-primary focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {(card.editableData.kind === 'product' ||
            card.editableData.kind === 'edit_product') && (
            <div className="space-y-2">
              <div>
                <label className="mb-1 block text-[11.5px] font-medium text-text-muted">
                  {t('inventory.productNameLabel')}
                </label>
                <input
                  type="text"
                  required
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  className="w-full rounded-[8px] border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-text-primary focus:border-primary focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11.5px] font-medium text-text-muted">
                    {t('inventory.priceLabel')}
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    value={prodPrice}
                    onChange={(e) => setProdPrice(e.target.value)}
                    className="w-full rounded-[8px] border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-text-primary tabular-nums focus:border-primary focus:outline-none"
                  />
                </div>
                {card.editableData.kind === 'product' ? (
                  <div>
                    <label className="mb-1 block text-[11.5px] font-medium text-text-muted">
                      {t('inventory.initialStockLabel')}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      required
                      value={prodStock}
                      onChange={(e) => setProdStock(e.target.value)}
                      className="w-full rounded-[8px] border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-text-primary tabular-nums focus:border-primary focus:outline-none"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-[11.5px] font-medium text-text-muted">
                      {t('inventory.minStock')}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      required
                      value={prodMinStock}
                      onChange={(e) => setProdMinStock(e.target.value)}
                      className="w-full rounded-[8px] border border-border-strong bg-surface px-2.5 py-1.5 text-[13px] text-text-primary tabular-nums focus:border-primary focus:outline-none"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-primary px-3 text-[12.5px] font-semibold text-white hover:bg-primary-hover disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              {isBusy ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{t('ai.actionCard.saveChangesBtn')}</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setIsEditing(false)}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 text-[12.5px] font-medium text-text-muted hover:bg-surface-muted transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>{t('ai.actionCard.backBtn')}</span>
            </button>
          </div>
        </form>
      ) : (
        <div className="px-3 py-2.5">
          {saleEditableData ? (
            <div className="space-y-2.5">
              {/* Visual itemized product cards with ProductImage */}
              <div className="space-y-1.5">
                {saleEditableData.items.map((item) => (
                  <div
                    key={item.productId}
                    className="flex items-center gap-2.5 rounded-[10px] border border-border-subtle bg-surface-subtle px-2.5 py-2"
                  >
                    <ProductImage
                      src={item.imageUrl}
                      alt={item.productName}
                      className="h-10 w-10 shrink-0 rounded-[9px] border border-border"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-text-primary">
                        {item.productName}
                      </p>
                      <p className="mt-0.5 text-[12px] text-text-secondary tabular-nums">
                        {formatQuantity(item.quantity)} × {formatCurrencyCompact(item.unitPrice)}
                      </p>
                    </div>
                    <p className="shrink-0 text-[13px] font-semibold text-text-primary tabular-nums">
                      {formatCurrencyCompact(item.quantity * item.unitPrice)}
                    </p>
                  </div>
                ))}
              </div>

              {/* Clean payment method & total summary */}
              <div className="divide-y divide-border-subtle border-t border-border-subtle pt-2">
                <div className="flex items-center justify-between gap-3 py-1.5 first:pt-0">
                  <span className="text-[12.5px] text-text-secondary">
                    {t('pos.paymentMethodTitle')}
                  </span>
                  <span className="text-[12.5px] font-medium text-text-primary">
                    {t(`pos.methods.${saleEditableData.paymentMethod}`, {
                      defaultValue: saleEditableData.paymentMethod,
                    })}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 py-1.5 last:pb-0">
                  <span className="text-[12.5px] font-medium text-text-muted">
                    {t('reports.salesHistory.totalLabel')}
                  </span>
                  <span className="text-[15px] font-bold text-text-primary tabular-nums">
                    {formatCurrencyCompact(saleSummaryTotal)}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {(pinActionData || editProductData) && (
                <div className="flex items-center gap-2.5 rounded-[10px] border border-border-subtle bg-surface-subtle px-2.5 py-2">
                  <ProductImage
                    src={pinActionData ? pinActionData.imageUrl : editProductData?.imageUrl}
                    alt={pinActionData ? pinActionData.productName : editProductData?.originalName || ''}
                    className="h-10 w-10 shrink-0 rounded-[9px] border border-border"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-text-primary">
                      {pinActionData ? pinActionData.productName : editProductData?.originalName}
                    </p>
                    {pinActionData && (
                      <p className="mt-0.5 text-[12px] text-text-secondary tabular-nums">
                        {formatCurrencyCompact(pinActionData.price)} · {pinActionData.currentStock}{' '}
                        {pinActionData.unit || t('common.units')}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div className="divide-y divide-border-subtle">
                {card.summaryRows.map((row, idx) => (
                  <div
                    key={`${row.label}-${idx}`}
                    className="flex items-center justify-between gap-3 py-1.5 first:pt-0 last:pb-0"
                  >
                    <span className="text-[12.5px] text-text-secondary">{row.label}</span>
                    {row.beforeValue && row.afterValue ? (
                      <span className="inline-flex flex-wrap items-center justify-end gap-1.5 text-right text-[12.5px] tabular-nums">
                        <span className="text-text-icon line-through">{row.beforeValue}</span>
                        <ArrowRight className="h-3 w-3 shrink-0 text-text-secondary" aria-hidden="true" />
                        <span className="font-semibold text-success-text">{row.afterValue}</span>
                      </span>
                    ) : (
                      <span
                        className={`text-right tabular-nums ${
                          row.emphasize
                            ? 'text-[13.5px] font-semibold text-text-primary'
                            : 'text-[12.5px] font-medium text-text-primary'
                        }`}
                      >
                        {row.value}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {isConfirmed && (
            <div className="mt-2.5 flex items-center gap-2 rounded-[9px] border border-success/20 bg-success-soft px-2.5 py-2 text-[12px] font-medium text-success-text">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {card.kind === 'sale'
                  ? t('ai.actionCard.saleRecordedBanner')
                  : card.subtitle || t('ai.actionCard.statusConfirmed')}
              </span>
            </div>
          )}

          {card.warnings && card.warnings.length > 0 && isPending && (
            <div className="mt-2.5 flex items-start gap-2 rounded-[9px] border border-warning/30 bg-warning-soft px-2.5 py-2 text-[12px] text-warning-text">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <div className="space-y-0.5">
                {card.warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </div>
            </div>
          )}

          {isPending && pinActionData ? (
            <form
              onSubmit={(e) => void handleOwnerPinSubmit(e)}
              className="mt-3 space-y-2.5 border-t border-border-subtle pt-2.5"
            >
              <div>
                <label
                  htmlFor={`ai-owner-pin-${card.actionId}`}
                  className="mb-1 flex items-center gap-1.5 text-[11.5px] font-medium text-text-muted"
                >
                  <Lock className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
                  <span>{t('ai.actionCard.ownerPinLabel')}</span>
                </label>
                <input
                  id={`ai-owner-pin-${card.actionId}`}
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  value={ownerPin}
                  onChange={(e) => {
                    setOwnerPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                    if (pinError) setPinError(null);
                  }}
                  placeholder={t('ai.actionCard.ownerPinPlaceholder')}
                  className="w-full rounded-[9px] border border-border-strong bg-surface px-3 py-2 text-[14px] font-semibold tracking-[0.22em] text-text-primary placeholder:tracking-normal placeholder:font-normal focus:border-primary focus:outline-none"
                />
                {pinError && (
                  <p role="alert" className="mt-1 text-[11.5px] font-medium text-danger-text">
                    {pinError}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={isBusy || ownerPin.length < 4}
                  className={`inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-3 text-[12.5px] font-semibold text-white transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                    pinActionData.kind === 'archive_product'
                      ? 'bg-danger hover:bg-danger-hover'
                      : 'bg-primary hover:bg-primary-hover'
                  }`}
                >
                  {isBusy ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                  ) : pinActionData.kind === 'archive_product' ? (
                    <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {pinActionData.kind === 'archive_product'
                      ? t('ai.actionCard.archiveWithPinBtn')
                      : t('ai.actionCard.restoreWithPinBtn')}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void runGuarded(() => onCancel(card.actionId))}
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 text-[12.5px] font-medium text-text-secondary hover:border-border-strong hover:text-text-primary disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('ai.actionCard.cancelBtn')}</span>
                </button>
              </div>
            </form>
          ) : (
            isPending && (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border-subtle pt-2.5">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void runGuarded(() => onConfirm(card.actionId))}
                  className="inline-flex min-h-[40px] sm:min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-primary px-3 text-[12.5px] font-semibold text-white hover:bg-primary-hover active:scale-[0.99] disabled:opacity-60 transition-all cursor-pointer whitespace-nowrap"
                >
                  {isBusy ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                  ) : (
                    <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {card.kind === 'sale'
                      ? t('ai.actionCard.registerSaleBtn')
                      : t('ai.actionCard.confirmBtn')}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setIsEditing(true)}
                  className="inline-flex min-h-[40px] sm:min-h-[36px] items-center justify-center gap-1.5 rounded-[10px] border border-border-strong bg-surface px-3 text-[12.5px] font-medium text-text-primary hover:bg-surface-muted disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Pencil className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden="true" />
                  <span>{t('ai.actionCard.editBtn')}</span>
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void runGuarded(() => onCancel(card.actionId))}
                  aria-label={t('ai.actionCard.cancelBtn')}
                  className="inline-flex min-h-[40px] sm:min-h-[36px] items-center justify-center gap-1.5 rounded-[10px] border border-border bg-surface px-2.5 text-[12.5px] font-medium text-text-secondary hover:border-danger/40 hover:text-danger disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('ai.actionCard.cancelBtn')}</span>
                </button>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
