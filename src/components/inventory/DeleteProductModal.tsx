import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Loader2,
  Lock,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { ProductImage } from '../ui';
import { useCuadralo } from '../../store/CuadraloContext';
import type { OwnerPinStatus, Product } from '../../types/cuadralo';
import { safeDisplayText } from '../../utils/format';
import { formatQuantity } from '../../utils/quantity';

interface DeleteProductModalProps {
  product: Product;
  open: boolean;
  onClose: () => void;
}

export function DeleteProductModal({
  product,
  open,
  onClose,
}: DeleteProductModalProps) {
  const { t } = useTranslation();
  const { getOwnerPinStatus, setOwnerSecurityPin, archiveProduct } = useCuadralo();

  const [pinStatus, setPinStatus] = useState<OwnerPinStatus | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);

  const [pin, setPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const submitLockRef = useRef(false);

  useEffect(() => {
    if (!open) return;

    let active = true;
    setPin('');
    setNewPin('');
    setConfirmPin('');
    setErrorMessage(null);
    setIsSubmitting(false);
    submitLockRef.current = false;
    setIsLoadingStatus(true);

    void getOwnerPinStatus()
      .then((status) => {
        if (!active) return;
        setPinStatus(status);
        if (status.isLocked && status.retryAfterSeconds > 0) {
          const minutes = Math.max(1, Math.ceil(status.retryAfterSeconds / 60));
          setErrorMessage(
            t('inventory.deleteProduct.errors.pinLockedWait', { minutes })
          );
        }
      })
      .catch((err) => {
        if (!active) return;
        setErrorMessage(
          err instanceof Error
            ? err.message
            : t('inventory.deleteProduct.errors.ownerOnly')
        );
      })
      .finally(() => {
        if (active) setIsLoadingStatus(false);
      });

    return () => {
      active = false;
    };
  }, [open, getOwnerPinStatus, t]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, isSubmitting, onClose]);

  if (!open) return null;

  const needsSetup = pinStatus !== null && !pinStatus.hasPin;
  const isLocked = Boolean(pinStatus?.isLocked);
  const unitText = safeDisplayText(product.unit);

  async function handleSetupPin(e: FormEvent) {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;

    const cleanNew = newPin.trim();
    const cleanConfirm = confirmPin.trim();

    if (!/^\d{4,6}$/.test(cleanNew)) {
      setErrorMessage(t('inventory.deleteProduct.errors.invalidPinFormat'));
      return;
    }
    if (cleanNew !== cleanConfirm) {
      setErrorMessage(t('inventory.deleteProduct.errors.pinMismatch'));
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await setOwnerSecurityPin(cleanNew);
      if (!res.ok) {
        setErrorMessage(t('inventory.deleteProduct.errors.invalidPinFormat'));
        return;
      }
      setPinStatus({
        hasPin: true,
        isLocked: false,
        retryAfterSeconds: 0,
        updatedAt: res.updatedAt ?? new Date().toISOString(),
      });
      setPin(cleanNew);
      setNewPin('');
      setConfirmPin('');
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : t('inventory.deleteProduct.errors.ownerOnly')
      );
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  }

  async function handleConfirmDelete(e: FormEvent) {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;

    const cleanPin = pin.trim();
    if (!/^\d{4,6}$/.test(cleanPin)) {
      setErrorMessage(t('inventory.deleteProduct.errors.invalidPinFormat'));
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await archiveProduct(product.id, cleanPin);
      if (!res.ok) {
        if (res.code === 'PIN_NOT_CONFIGURED') {
          setPinStatus({
            hasPin: false,
            isLocked: false,
            retryAfterSeconds: 0,
            updatedAt: null,
          });
          setErrorMessage(t('inventory.deleteProduct.errors.pinNotConfigured'));
          return;
        }
        if (res.code === 'PIN_LOCKED') {
          const retrySec = Number(res.retryAfterSeconds ?? 900);
          const minutes = Math.max(1, Math.ceil(retrySec / 60));
          setPinStatus((prev) => ({
            hasPin: prev?.hasPin ?? true,
            isLocked: true,
            retryAfterSeconds: retrySec,
            updatedAt: prev?.updatedAt ?? null,
          }));
          setErrorMessage(
            t('inventory.deleteProduct.errors.pinLockedWait', { minutes })
          );
          return;
        }
        if (res.code === 'INVALID_PIN') {
          setPin('');
          if (typeof res.remainingAttempts === 'number') {
            setErrorMessage(
              t('inventory.deleteProduct.errors.invalidPinRemaining', {
                count: res.remainingAttempts,
              })
            );
          } else {
            setErrorMessage(t('inventory.deleteProduct.errors.invalidPinGeneric'));
          }
          return;
        }
        setErrorMessage(t('inventory.deleteProduct.errors.invalidPinFormat'));
        return;
      }

      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : t('inventory.deleteProduct.errors.ownerOnly')
      );
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-product-modal-title"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#17191C]/50 p-0 sm:items-center sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[480px] overflow-hidden rounded-t-[20px] border border-border bg-surface shadow-xl sm:rounded-[18px]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-danger-soft text-danger-text">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2
              id="delete-product-modal-title"
              className="truncate text-[17px] font-semibold text-text-primary"
            >
              {t('inventory.deleteProduct.modalTitle')}
            </h2>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label={t('common.close')}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] text-text-secondary hover:bg-surface-muted hover:text-text-primary cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[78dvh] overflow-y-auto px-5 py-4 space-y-4">
          {/* Product summary */}
          <div className="flex items-center gap-3.5 rounded-[12px] border border-border bg-surface-subtle p-3">
            <ProductImage
              src={product.imageUrl}
              alt={product.name}
              className="h-14 w-14 shrink-0 rounded-[10px] border border-border"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold text-text-primary">
                {product.name}
              </p>
              <p className="mt-0.5 text-[13px] text-text-secondary tabular-nums">
                {t('inventory.deleteProduct.availableStockLabel')}:{' '}
                <span className="font-semibold text-text-primary">
                  {formatQuantity(product.stock)}
                  {unitText ? ` ${unitText}` : ''}
                </span>
              </p>
            </div>
          </div>

          {/* Warning & Historical integrity */}
          <div className="space-y-2.5">
            <div className="flex items-start gap-2.5 rounded-[12px] border border-danger-border bg-danger-soft p-3.5">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-danger-text"
                aria-hidden="true"
              />
              <div className="min-w-0 text-[13px] leading-relaxed">
                <p className="font-semibold text-danger-text">
                  {t('inventory.deleteProduct.catalogWarningTitle')}
                </p>
                <p className="mt-0.5 text-[#7F1D1D]">
                  {t('inventory.deleteProduct.catalogWarningDesc')}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded-[12px] border border-border bg-surface-muted p-3.5">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-success-text"
                aria-hidden="true"
              />
              <p className="text-[13px] leading-relaxed text-text-secondary">
                {t('inventory.deleteProduct.historyPreservedNote')}
              </p>
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="rounded-[10px] border border-danger-border bg-danger-soft px-3.5 py-2.5 text-[13px] font-medium text-danger-text"
            >
              {errorMessage}
            </div>
          )}

          {isLoadingStatus ? (
            <div className="flex items-center justify-center gap-2 py-5 text-[13px] text-text-secondary">
              <Loader2 className="h-4 w-4 animate-spin text-primary-text" />
              <span>{t('inventory.deleteProduct.loadingPinStatus')}</span>
            </div>
          ) : needsSetup ? (
            <form onSubmit={handleSetupPin} className="space-y-3.5 pt-1">
              <div className="rounded-[12px] border border-[#DBEAFE] bg-primary-soft p-3.5">
                <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[#1E3A8A]">
                  <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('inventory.deleteProduct.setupPinTitle')}</span>
                </p>
                <p className="mt-1 text-[12px] leading-relaxed text-[#1E40AF]">
                  {t('inventory.deleteProduct.setupPinDesc')}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-[13px] font-medium text-text-primary">
                  {t('inventory.deleteProduct.newPinLabel')}
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    autoComplete="off"
                    value={newPin}
                    onChange={(e) => {
                      setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                      setErrorMessage(null);
                    }}
                    placeholder={t('account.securitySection.pinPlaceholder')}
                    disabled={isSubmitting}
                    className="mt-1.5 w-full min-h-[42px] rounded-[10px] border border-border bg-surface px-3.5 py-2 text-[14px] text-text-primary tracking-widest placeholder:tracking-normal placeholder:text-text-subtle focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 disabled:bg-surface-muted"
                  />
                </label>

                <label className="block text-[13px] font-medium text-text-primary">
                  {t('inventory.deleteProduct.confirmPinLabel')}
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    autoComplete="off"
                    value={confirmPin}
                    onChange={(e) => {
                      setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                      setErrorMessage(null);
                    }}
                    placeholder={t('account.securitySection.pinPlaceholder')}
                    disabled={isSubmitting}
                    className="mt-1.5 w-full min-h-[42px] rounded-[10px] border border-border bg-surface px-3.5 py-2 text-[14px] text-text-primary tracking-widest placeholder:tracking-normal placeholder:text-text-subtle focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 disabled:bg-surface-muted"
                  />
                </label>
              </div>

              <div className="flex flex-col-reverse gap-2.5 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={onClose}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-[10px] border border-border bg-surface px-4 py-2.5 text-[14px] font-semibold text-text-primary hover:bg-surface-muted cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed sm:w-auto"
                >
                  {t('inventory.deleteProduct.cancelBtn')}
                </button>
                <button
                  type="submit"
                  disabled={
                    isSubmitting || newPin.length < 4 || newPin !== confirmPin
                  }
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-primary px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-primary-hover cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed sm:w-auto"
                >
                  {isSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Lock className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {isSubmitting
                      ? t('inventory.deleteProduct.savingPin')
                      : t('inventory.deleteProduct.savePinBtn')}
                  </span>
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleConfirmDelete} className="space-y-4 pt-1">
              <label className="block text-[13px] font-medium text-text-primary">
                <span className="flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-text-secondary" aria-hidden="true" />
                  <span>{t('inventory.deleteProduct.pinSectionLabel')}</span>
                </span>
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  autoComplete="off"
                  autoFocus
                  value={pin}
                  onChange={(e) => {
                    setPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                    if (!isLocked) setErrorMessage(null);
                  }}
                  placeholder={t('inventory.deleteProduct.pinPlaceholder')}
                  disabled={isSubmitting || isLocked}
                  className="mt-1.5 w-full min-h-[44px] rounded-[10px] border border-border bg-surface px-3.5 py-2 text-[15px] text-text-primary tracking-widest placeholder:tracking-normal placeholder:text-text-subtle focus:border-[#C62828] focus:outline-none focus:ring-2 focus:ring-[#C62828]/15 disabled:bg-surface-muted disabled:text-text-secondary"
                />
              </label>

              <div className="flex flex-col-reverse gap-2.5 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={onClose}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-[10px] border border-border bg-surface px-4 py-2.5 text-[14px] font-semibold text-text-primary hover:bg-surface-muted cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed sm:w-auto"
                >
                  {t('inventory.deleteProduct.cancelBtn')}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || isLocked || pin.length < 4}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[#C62828] px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-[#B42328] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed sm:w-auto"
                >
                  {isSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {isSubmitting
                      ? t('inventory.deleteProduct.deleting')
                      : t('inventory.deleteProduct.confirmBtn')}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
