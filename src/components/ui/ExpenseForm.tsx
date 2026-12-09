import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Camera,
  Eye,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { storageService } from '../../services/storageService';
import { useCuadralo } from '../../store/CuadraloContext';
import type { CreateExpenseInput, ExpenseCategory, RecurringExpenseFrequency } from '../../types/cuadralo';
import { getExpenseCategories, getTodayDateInputValue } from '../../utils/expenses';
import { getCurrencyPrefix } from '../../utils/format';
import { PrimaryButton } from './PrimaryButton';
import { SecondaryButton } from './SecondaryButton';
import { roundMoney } from '../../utils/quantity';

interface ExpenseFormProps {
  entityId?: string;
  initialValues?: {
    amount?: number;
    description?: string;
    category?: ExpenseCategory;
    date?: string;
    note?: string;
    receiptImageUrl?: string;
    receiptStoragePath?: string;
  };
  submitLabel: string;
  submittingLabel?: string;
  onSubmit: (values: CreateExpenseInput) => Promise<void> | void;
  onCancel: () => void;
  allowRecurring?: boolean;
}

interface FormErrors {
  amount?: string;
  description?: string;
  category?: string;
  date?: string;
}

export function ExpenseForm({
  entityId,
  initialValues,
  submitLabel,
  submittingLabel,
  onSubmit,
  onCancel,
  allowRecurring = false,
}: ExpenseFormProps) {
  const { t, i18n } = useTranslation();
  const { currentBusiness, displayPreferences } = useCuadralo();

  const timezone = currentBusiness?.timezone;
  const currencyPrefix = getCurrencyPrefix(
    currentBusiness?.currency,
    displayPreferences.showCurrencyCode
  );
  const categories = useMemo(() => getExpenseCategories(), [i18n.language]);

  const [resolvedEntityId] = useState(() => entityId ?? crypto.randomUUID());
  const [amountInput, setAmountInput] = useState(
    initialValues?.amount !== undefined ? String(initialValues.amount) : ''
  );
  const [description, setDescription] = useState(initialValues?.description ?? '');
  const [category, setCategory] = useState<ExpenseCategory>(
    initialValues?.category ?? 'compras'
  );
  const [date, setDate] = useState(
    initialValues?.date ?? getTodayDateInputValue(new Date(), timezone)
  );
  const [note, setNote] = useState(initialValues?.note ?? '');
  const [recurringEnabled, setRecurringEnabled] = useState(false);
  const [frequency, setFrequency] = useState<RecurringExpenseFrequency>('monthly');
  const [endDate, setEndDate] = useState('');

  const [receiptImageUrl, setReceiptImageUrl] = useState<string | undefined>(
    initialValues?.receiptImageUrl
  );
  const [receiptStoragePath, setReceiptStoragePath] = useState<string | undefined>(
    initialValues?.receiptStoragePath
  );
  const [isUploadingReceipt, setIsUploadingReceipt] = useState(false);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);

  const [errors, setErrors] = useState<FormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const submittingLockRef = useRef(false);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const isTodaySelected = date === getTodayDateInputValue(new Date(), timezone);

  useEffect(() => {
    if (!previewModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreviewModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewModalOpen]);

  async function handleReceiptSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setReceiptError(null);
    setIsUploadingReceipt(true);

    try {
      if (
        receiptStoragePath &&
        receiptStoragePath !== initialValues?.receiptStoragePath
      ) {
        await storageService.deleteFile(receiptStoragePath);
      }

      const upload = await storageService.uploadExpenseReceipt(file, resolvedEntityId);
      setReceiptImageUrl(upload.url);
      setReceiptStoragePath(upload.storagePath);
    } catch (error) {
      setReceiptError(
        error instanceof Error ? error.message : t('common.errorGeneric')
      );
    } finally {
      setIsUploadingReceipt(false);
    }
  }

  async function handleRemoveReceipt() {
    if (
      receiptStoragePath &&
      receiptStoragePath !== initialValues?.receiptStoragePath
    ) {
      await storageService.deleteFile(receiptStoragePath);
    }
    setReceiptImageUrl(undefined);
    setReceiptStoragePath(undefined);
    setReceiptError(null);
  }

  function validateForm(): FormErrors {
    const nextErrors: FormErrors = {};
    const parsedAmount = Number(amountInput);

    if (amountInput.trim() === '' || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      nextErrors.amount = t('expenses.errors.invalidAmount');
    }

    if (!description.trim()) {
      nextErrors.description = t('expenses.errors.missingDescription');
    }

    if (!category) {
      nextErrors.category = t('expenses.categoryLabel');
    }

    if (!date) {
      nextErrors.date = t('expenses.errors.missingDate');
    }

    if (recurringEnabled && endDate && endDate < date) {
      nextErrors.date = t('recurringExpense.invalidEndDate');
    }

    return nextErrors;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submittingLockRef.current || isSaving || isUploadingReceipt) return;

    const validationErrors = validateForm();
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      const firstId = validationErrors.amount
        ? 'expense-amount'
        : validationErrors.description
          ? 'expense-description'
          : 'expense-date';
      document.getElementById(firstId)?.focus();
      return;
    }

    submittingLockRef.current = true;
    setSubmitError(null);
    setIsSaving(true);

    try {
      await onSubmit({
        id: resolvedEntityId,
        amount: roundMoney(Number(amountInput)),
        description: description.trim(),
        category,
        date,
        note: note.trim() || undefined,
        receiptImageUrl,
        receiptStoragePath,
        ...(recurringEnabled ? {
          recurring: {
            description: description.trim(),
            amount: roundMoney(Number(amountInput)),
            category,
            note: note.trim() || undefined,
            frequency,
            startDate: date,
            endDate: endDate || undefined,
          },
        } : {}),
      });

      if (
        initialValues?.receiptStoragePath &&
        initialValues.receiptStoragePath !== receiptStoragePath
      ) {
        void storageService.deleteFile(initialValues.receiptStoragePath);
      }
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : t('common.errorGeneric')
      );
    } finally {
      submittingLockRef.current = false;
      setIsSaving(false);
    }
  }

  return (
    <>
      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-6">
        {/* Dominant Amount Input */}
        <section className="rounded-[16px] border border-border bg-surface p-4 sm:p-6">
          <label
            htmlFor="expense-amount"
            className="block text-[13px] font-medium text-text-secondary"
          >
            {t('expenses.amountLabel')}
          </label>

          <div
            className={`mt-2 flex items-baseline gap-2.5 rounded-[12px] border bg-surface-subtle px-4 py-3 transition-colors focus-within:bg-surface focus-within:ring-2 ${
              errors.amount
                ? 'border-danger focus-within:ring-danger/20'
                : 'border-border focus-within:border-primary focus-within:ring-primary/15'
            }`}
          >
            <span className="text-[24px] sm:text-[28px] font-semibold text-text-secondary select-none shrink-0">
              {currencyPrefix}
            </span>
            <input
              id="expense-amount"
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              value={amountInput}
              aria-invalid={Boolean(errors.amount)}
              aria-describedby={errors.amount ? 'expense-amount-error' : undefined}
              onChange={(e) => {
                setAmountInput(e.target.value);
                if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }));
              }}
              placeholder="0.00"
              className="min-w-0 flex-1 bg-transparent text-[32px] sm:text-[36px] font-bold leading-none tracking-[-0.025em] text-text-primary tabular-nums placeholder:text-text-icon focus:outline-none"
            />
          </div>
          {errors.amount && (
            <p id="expense-amount-error" className="mt-2 text-[13px] text-danger-text">{errors.amount}</p>
          )}
        </section>

        {/* Core Details */}
        <section className="rounded-[16px] border border-border bg-surface p-4 sm:p-6 space-y-5">
          <div>
            <label
              htmlFor="expense-description"
              className="block text-[14px] font-medium text-text-primary"
            >
              {t('expenses.descriptionLabel')}
            </label>
            <input
              id="expense-description"
              type="text"
              value={description}
              aria-invalid={Boolean(errors.description)}
              aria-describedby={errors.description ? 'expense-description-error' : undefined}
              onChange={(e) => {
                setDescription(e.target.value);
                if (errors.description)
                  setErrors((prev) => ({ ...prev, description: undefined }));
              }}
              placeholder={t('expenses.descriptionPlaceholder')}
              className={`mt-1.5 w-full min-h-[46px] rounded-[11px] border bg-surface px-3.5 text-[15px] text-text-primary placeholder:text-text-subtle transition-colors focus:outline-none focus:ring-2 ${
                errors.description
                  ? 'border-danger focus:ring-danger/20'
                  : 'border-border focus:border-primary focus:ring-primary/15'
              }`}
            />
            {errors.description && (
              <p id="expense-description-error" className="mt-1.5 text-[13px] text-danger-text">{errors.description}</p>
            )}
          </div>

          <div>
            <p className="mb-2 text-[14px] font-medium text-text-primary">
              {t('expenses.categoryLabel')}
            </p>
            <div
              role="radiogroup"
              aria-label={t('expenses.categoryLabel')}
              className="grid grid-cols-2 gap-2 sm:grid-cols-4"
            >
              {categories.map((item) => {
                const Icon = item.icon;
                const isSelected = category === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => {
                      setCategory(item.id);
                      if (errors.category)
                        setErrors((prev) => ({ ...prev, category: undefined }));
                    }}
                    className={`flex min-h-[44px] items-center gap-2 rounded-[11px] border px-3 py-2 text-left text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-all duration-150 cursor-pointer ${
                      isSelected
                        ? 'border-primary bg-primary-soft font-semibold text-primary-text'
                        : 'border-border bg-surface font-medium text-text-primary hover:bg-surface-muted'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isSelected ? 'text-primary-text' : 'text-text-secondary'
                      }`}
                      strokeWidth={1.85}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.shortLabel}</span>
                  </button>
                );
              })}
            </div>
            {errors.category && (
              <p className="mt-1.5 text-[13px] text-danger-text">{errors.category}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="expense-date"
                  className="block text-[14px] font-medium text-text-primary"
                >
                      {recurringEnabled ? t('recurringExpense.startDate') : t('expenses.dateLabel')}
                </label>
                {isTodaySelected && (
                  <span className="text-[12px] font-medium text-primary-text">
                    {t('common.today')}
                  </span>
                )}
              </div>
              <input
                id="expense-date"
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  if (errors.date) setErrors((prev) => ({ ...prev, date: undefined }));
                }}
                className={`mt-1.5 w-full min-h-[46px] rounded-[11px] border bg-surface px-3.5 text-[15px] text-text-primary tabular-nums transition-colors focus:outline-none focus:ring-2 ${
                  errors.date
                    ? 'border-danger focus:ring-danger/20'
                    : 'border-border focus:border-primary focus:ring-primary/15'
                }`}
              />
              {errors.date && (
                <p className="mt-1.5 text-[13px] text-danger-text">{errors.date}</p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="expense-note"
                  className="block text-[14px] font-medium text-text-primary"
                >
                  {t('expenses.noteLabel')}
                </label>
                <span className="text-[12px] text-text-secondary">{t('common.optional')}</span>
              </div>
              <input
                id="expense-note"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('expenses.notePlaceholder')}
                className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-border bg-surface px-3.5 text-[15px] text-text-primary placeholder:text-text-subtle transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </div>
          </div>

          {allowRecurring && (
            <section className="rounded-[14px] border border-border bg-surface-subtle p-4 sm:p-5">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  role="switch"
                  checked={recurringEnabled}
                  onChange={(event) => {
                    const enabled = event.target.checked;
                    setRecurringEnabled(enabled);
                    if (enabled && receiptStoragePath) {
                      void storageService.deleteFile(receiptStoragePath);
                      setReceiptStoragePath(undefined);
                      setReceiptImageUrl(undefined);
                    }
                  }}
                  className="mt-1 h-4 w-4 accent-primary"
                />
                <span>
                  <span className="block text-[14px] font-semibold text-text-primary">{t('recurringExpense.switchLabel')}</span>
                  <span className="mt-1 block text-[13px] text-text-secondary">{t('recurringExpense.switchHint')}</span>
                </span>
              </label>
              {recurringEnabled && (
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-[13px] font-medium text-text-primary">
                    {t('recurringExpense.frequency')}
                    <select value={frequency} onChange={(event) => setFrequency(event.target.value as RecurringExpenseFrequency)} className="min-h-[46px] rounded-[11px] border border-border bg-surface px-3.5 text-[15px] text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15">
                      {(['daily','weekly','biweekly','monthly','quarterly','yearly'] as const).map((value) => <option key={value} value={value}>{t(`recurringExpense.${value}`)}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 text-[13px] font-medium text-text-primary">
                    {t('recurringExpense.endDate')} <span className="font-normal text-text-secondary">({t('common.optional')})</span>
                    <input type="date" min={date} value={endDate} onChange={(event) => setEndDate(event.target.value)} className="min-h-[46px] rounded-[11px] border border-border bg-surface px-3.5 text-[15px] text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15" />
                  </label>
                </div>
              )}
            </section>
          )}
        </section>

        {/* Receipt Upload */}
        {!recurringEnabled && <section aria-labelledby="receipt-heading">
          <div className="mb-2 flex items-center justify-between">
            <span
              id="receipt-heading"
              className="text-[14px] font-semibold text-text-primary"
            >
              {t('expenses.receiptLabel')}
            </span>
            <span className="text-[12px] text-text-secondary">{t('common.optional')}</span>
          </div>

          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => void handleReceiptSelected(e)}
            className="hidden"
            aria-hidden="true"
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => void handleReceiptSelected(e)}
            className="hidden"
            aria-hidden="true"
          />

          {receiptImageUrl ? (
            <div className="rounded-[14px] border border-border bg-surface p-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={() => setPreviewModalOpen(true)}
                  aria-label={t('expenses.viewReceiptBtn')}
                  className="h-28 w-28 sm:h-32 sm:w-32 shrink-0 overflow-hidden rounded-[12px] border border-border bg-surface-muted cursor-pointer"
                >
                  <img
                    src={receiptImageUrl}
                    alt={t('expenses.receiptLabel')}
                    className="h-full w-full object-cover"
                  />
                </button>

                <div className="flex-1 space-y-2">
                  <p className="text-[14px] font-medium text-text-primary">
                    {t('expenses.receiptLabel')}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <SecondaryButton
                      onClick={() => setPreviewModalOpen(true)}
                      className="min-h-[38px] px-3 text-[13px]"
                    >
                      <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('expenses.viewReceiptBtn')}</span>
                    </SecondaryButton>
                    <SecondaryButton
                      onClick={() => galleryInputRef.current?.click()}
                      className="min-h-[38px] px-3 text-[13px]"
                    >
                      <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('expenses.uploadReceiptBtn')}</span>
                    </SecondaryButton>
                    <button
                      type="button"
                      onClick={() => void handleRemoveReceipt()}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 text-[13px] font-medium text-danger-text whitespace-nowrap shrink-0 hover:bg-danger/5 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('expenses.removeReceiptBtn')}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex min-h-[144px] flex-col items-center justify-center rounded-[14px] border border-dashed border-border-strong bg-surface px-5 py-5 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-primary-soft text-primary-text">
                {isUploadingReceipt ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : (
                  <Camera className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <p className="mt-2.5 text-[14px] font-semibold text-text-primary">
                {t('expenses.uploadReceiptBtn')}
              </p>
              <p className="mt-0.5 text-[12px] text-text-secondary">JPG / PNG / WEBP</p>

              <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5">
                <SecondaryButton
                  disabled={isUploadingReceipt}
                  onClick={() => cameraInputRef.current?.click()}
                  className="min-h-[38px] px-3.5 text-[13px]"
                >
                  <Camera className="h-4 w-4 shrink-0 text-primary-text" aria-hidden="true" />
                  <span>{t('ai.takePhoto', { defaultValue: 'Tomar foto' })}</span>
                </SecondaryButton>
                <SecondaryButton
                  disabled={isUploadingReceipt}
                  onClick={() => galleryInputRef.current?.click()}
                  className="min-h-[38px] px-3.5 text-[13px]"
                >
                  <ImageIcon className="h-4 w-4 shrink-0 text-primary-text" aria-hidden="true" />
                  <span>{t('ai.chooseImage', { defaultValue: 'Elegir imagen' })}</span>
                </SecondaryButton>
              </div>
            </div>
          )}

          {receiptError && (
            <p className="mt-2 text-[13px] font-medium text-danger-text">{receiptError}</p>
          )}
        </section>}

        {submitError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[12px] border border-danger/25 bg-danger/10 px-4 py-3 text-[14px] text-danger-text"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end">
          <SecondaryButton
            disabled={isSaving}
            onClick={onCancel}
            className="w-full sm:w-auto"
          >
            {t('common.cancel')}
          </SecondaryButton>
          <PrimaryButton
            type="submit"
            size="lg"
            loading={isSaving || isUploadingReceipt}
            className="w-full sm:w-auto sm:min-w-[200px]"
          >
            {isSaving ? (submittingLabel ?? t('common.saving')) : submitLabel}
          </PrimaryButton>
        </div>
      </form>

      {/* Receipt Preview Lightbox */}
      {previewModalOpen && receiptImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('expenses.receiptLabel')}
          onClick={() => setPreviewModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[85dvh] max-w-lg overflow-hidden rounded-[16px] bg-surface p-2"
          >
            <div className="flex items-center justify-between gap-3 px-2 py-1.5">
              <span className="text-[14px] font-medium text-text-primary">
                {t('expenses.receiptLabel')}
              </span>
              <button
                type="button"
                onClick={() => setPreviewModalOpen(false)}
                aria-label={t('common.close')}
                className="flex h-9 w-9 items-center justify-center rounded-[8px] text-text-secondary hover:bg-surface-muted hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={receiptImageUrl}
              alt={t('expenses.receiptLabel')}
              className="max-h-[72dvh] w-full rounded-[12px] object-contain"
            />
          </div>
        </div>
      )}
    </>
  );
}
