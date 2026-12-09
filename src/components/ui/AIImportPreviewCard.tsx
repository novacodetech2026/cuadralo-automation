import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Loader2,
  Pencil,
  X,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  AIImportJobPreview,
  AIImportMode,
  AIImportModePrompt,
} from '../../types/cuadralo';

interface AIImportModeSelectorProps {
  prompt: AIImportModePrompt;
  isBusy: boolean;
  onSelectMode: (mode: AIImportMode) => Promise<void>;
}

const IMPORT_MODES: AIImportMode[] = [
  'create_only',
  'update_stock_delta',
  'set_stock_absolute',
  'upsert_catalog',
];

export function AIImportModeSelector({
  prompt,
  isBusy,
  onSelectMode,
}: AIImportModeSelectorProps) {
  const { t } = useTranslation();
  const lockRef = useRef(false);

  async function handleSelect(mode: AIImportMode) {
    if (lockRef.current || isBusy) return;
    lockRef.current = true;
    try {
      await onSelectMode(mode);
    } finally {
      lockRef.current = false;
    }
  }

  return (
    <div className="mt-2.5 overflow-hidden rounded-[12px] border border-border bg-surface shadow-[0_1px_3px_rgba(16,24,40,0.04)]">
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface-subtle px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-primary-soft text-primary-text">
            <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={2} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-text-primary">
              {prompt.fileName}
            </p>
            <p className="text-[11px] text-text-secondary tabular-nums">
              {t('ai.import.rowsDetected', { count: prompt.rowCount })}
            </p>
          </div>
        </div>
      </div>

      <div className="p-3 space-y-2">
        <p className="text-[12px] font-medium text-text-muted">
          {t('ai.import.chooseModeTitle')}
        </p>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {IMPORT_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              disabled={isBusy}
              onClick={() => void handleSelect(mode)}
              className="flex flex-col items-start rounded-[10px] border border-border bg-surface-subtle px-3 py-2 text-left transition-colors hover:border-primary hover:bg-primary-soft disabled:opacity-60 cursor-pointer"
            >
              <span className="text-[12.5px] font-semibold text-text-primary">
                {t(`ai.import.modes.${mode}.title`)}
              </span>
              <span className="mt-0.5 text-[11px] leading-snug text-text-secondary">
                {t(`ai.import.modes.${mode}.desc`)}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

interface AIImportPreviewCardProps {
  job: AIImportJobPreview;
  isBusy: boolean;
  onRevise: (
    jobId: string,
    updates: Array<{
      row_index: number;
      name?: string;
      barcode?: string;
      price?: number | string | null;
      quantity?: number | string;
    }>
  ) => Promise<boolean>;
  onConfirm: (jobId: string) => Promise<void>;
  onCancel: (jobId: string) => Promise<void>;
}

export function AIImportPreviewCard({
  job,
  isBusy,
  onRevise,
  onConfirm,
  onCancel,
}: AIImportPreviewCardProps) {
  const { t } = useTranslation();
  const inFlightRef = useRef(false);
  const [editingRowIndex, setEditingRowIndex] = useState<number | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftBarcode, setDraftBarcode] = useState('');
  const [draftPrice, setDraftPrice] = useState('');
  const [draftQty, setDraftQty] = useState('');

  const isStaged = job.status === 'staged';
  const isConfirmed = job.status === 'confirmed';
  const isCancelled = job.status === 'cancelled';

  const statusMeta = isConfirmed
    ? {
        label: t('ai.actionCard.statusConfirmed'),
        badgeClass: 'bg-success-soft text-success-text border-success/20',
        StatusIcon: CheckCircle2,
      }
    : isCancelled
      ? {
          label: t('ai.actionCard.statusCancelled'),
          badgeClass: 'bg-surface-hover text-text-secondary border-border',
          StatusIcon: XCircle,
        }
      : job.status === 'expired'
        ? {
            label: t('ai.actionCard.statusExpired'),
            badgeClass: 'bg-warning-soft text-warning-text border-warning/30',
            StatusIcon: Clock,
          }
        : {
            label: t('ai.actionCard.statusPending'),
            badgeClass: 'bg-primary-soft text-primary-text border-primary/20',
            StatusIcon: Clock,
          };

  const StatusIcon = statusMeta.StatusIcon;

  async function runGuarded(fn: () => Promise<void>) {
    if (inFlightRef.current || isBusy || !isStaged) return;
    inFlightRef.current = true;
    try {
      await fn();
    } finally {
      inFlightRef.current = false;
    }
  }

  function startEditRow(rowIndex: number) {
    const row = job.rows.find((r) => r.rowIndex === rowIndex);
    if (!row) return;
    setEditingRowIndex(rowIndex);
    setDraftName(row.name);
    setDraftBarcode(row.barcode ?? '');
    setDraftPrice(row.price !== null && row.price !== undefined ? String(row.price) : '');
    setDraftQty(row.quantity !== null && row.quantity !== undefined ? String(row.quantity) : '');
  }

  async function saveRowEdit(rowIndex: number) {
    if (inFlightRef.current || isBusy || !isStaged) return;
    inFlightRef.current = true;
    try {
      const ok = await onRevise(job.id, [
        {
          row_index: rowIndex,
          name: draftName.trim(),
          barcode: draftBarcode.trim(),
          price: draftPrice.trim() ? draftPrice.trim() : null,
          quantity: draftQty.trim(),
        },
      ]);
      if (ok) setEditingRowIndex(null);
    } finally {
      inFlightRef.current = false;
    }
  }

  return (
    <div
      className={`mt-2.5 overflow-hidden rounded-[12px] border bg-surface ${
        isConfirmed
          ? 'border-success/30'
          : isCancelled || job.status === 'expired'
            ? 'border-border opacity-90'
            : 'border-border shadow-[0_1px_3px_rgba(16,24,40,0.04)]'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface-subtle px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-primary-soft text-primary-text">
            <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={2} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-text-primary">
              {job.fileName || t('ai.import.previewTitle')}
            </p>
            <p className="truncate text-[11px] text-text-secondary">
              {t(`ai.import.modes.${job.mode}.title`)}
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

      {/* Summary bar */}
      <div className="flex flex-wrap items-center gap-3 border-b border-border-subtle px-3 py-2 text-[11.5px] tabular-nums">
        <span className="font-medium text-text-primary">
          {t('ai.import.totalLabel', { count: job.summary.total })}
        </span>
        <span className="font-medium text-success-text">
          {t('ai.import.validLabel', { count: job.summary.valid })}
        </span>
        {job.summary.invalid > 0 && (
          <span className="inline-flex items-center gap-1 font-medium text-warning-text">
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            {t('ai.import.invalidLabel', { count: job.summary.invalid })}
          </span>
        )}
      </div>

      {/* Preview Rows */}
      <div className="max-h-56 overflow-y-auto divide-y divide-border-subtle px-3 py-1">
        {job.rows.slice(0, 25).map((row) => {
          const hasErrors = row.errors.length > 0;
          const isRowEditing = editingRowIndex === row.rowIndex;

          if (isRowEditing && isStaged) {
            return (
              <div key={row.rowIndex} className="space-y-2 py-2.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder={t('inventory.productNameLabel')}
                    className="col-span-2 rounded-[8px] border border-border-strong px-2 py-1 text-[12px] text-text-primary focus:border-primary focus:outline-none"
                  />
                  <input
                    type="number"
                    step="0.01"
                    value={draftPrice}
                    onChange={(e) => setDraftPrice(e.target.value)}
                    placeholder={t('inventory.priceLabel')}
                    className="rounded-[8px] border border-border-strong px-2 py-1 text-[12px] text-text-primary tabular-nums focus:border-primary focus:outline-none"
                  />
                  <input
                    type="number"
                    value={draftQty}
                    onChange={(e) => setDraftQty(e.target.value)}
                    placeholder={t('inventory.quantityLabel')}
                    className="rounded-[8px] border border-border-strong px-2 py-1 text-[12px] text-text-primary tabular-nums focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void saveRowEdit(row.rowIndex)}
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-[8px] bg-primary px-2.5 text-[11.5px] font-semibold text-white hover:bg-primary-hover cursor-pointer disabled:opacity-60"
                  >
                    <Check className="h-3 w-3" />
                    <span>{t('ai.actionCard.saveChangesBtn')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setEditingRowIndex(null)}
                    className="inline-flex min-h-[30px] items-center rounded-[8px] border border-border px-2.5 text-[11.5px] font-medium text-text-muted hover:bg-surface-muted cursor-pointer"
                  >
                    {t('ai.actionCard.cancelBtn')}
                  </button>
                </div>
              </div>
            );
          }

          return (
            <div
              key={row.rowIndex}
              className={`flex items-start justify-between gap-2 py-2 ${
                hasErrors ? 'bg-warning-soft/60 -mx-3 px-3' : ''
              }`}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12.5px] font-medium text-text-primary">
                  {row.name || '—'}
                </p>
                <p className="text-[11px] text-text-secondary tabular-nums">
                  {t('ai.actionCard.quantityShort')}: {row.quantity ?? '—'}
                  {row.price !== null && row.price !== undefined
                    ? ` · ${t('ai.actionCard.unitPriceLabel')}: ${row.price}`
                    : ''}
                  {row.barcode ? ` · ${row.barcode}` : ''}
                </p>
                {hasErrors && (
                  <p className="mt-0.5 text-[11px] font-medium text-warning-text">
                    {row.errors.join(', ')}
                  </p>
                )}
              </div>

              {isStaged && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => startEditRow(row.rowIndex)}
                  aria-label={t('ai.actionCard.editBtn')}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-border bg-surface text-text-muted hover:border-primary hover:text-primary-text cursor-pointer"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Footer actions */}
      {isStaged && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle px-3 py-2.5">
          <button
            type="button"
            disabled={isBusy || job.summary.invalid > 0 || job.summary.valid === 0}
            onClick={() => void runGuarded(() => onConfirm(job.id))}
            className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-primary px-3 text-[12.5px] font-semibold text-white hover:bg-primary-hover disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{t('ai.import.confirmBtn')}</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void runGuarded(() => onCancel(job.id))}
            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 text-[12.5px] font-medium text-text-secondary hover:border-danger/40 hover:text-danger disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <X className="h-3.5 w-3.5 shrink-0" />
            <span>{t('ai.actionCard.cancelBtn')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
