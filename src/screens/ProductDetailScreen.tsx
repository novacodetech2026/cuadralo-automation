import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Package, Pencil, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { DeleteProductModal } from '../components/inventory/DeleteProductModal';
import {
  AppHeader,
  EmptyState,
  ProductImage,
  SecondaryButton,
  StatusBadge,
} from '../components/ui';
import { useCuadralo } from '../store/CuadraloContext';
import {
  formatCurrencyCompact,
  formatRelativeDateTime,
  safeDisplayText,
} from '../utils/format';
import { formatQuantity } from '../utils/quantity';

export function ProductDetailScreen() {
  const { t } = useTranslation();
  const {
    currentBusiness,
    businessMembership,
    canViewFinancials,
    selectedProductId,
    getProduct,
    getProductMovements,
    navigateTo,
  } = useCuadralo();

  const [imageModalOpen, setImageModalOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const isOwner = businessMembership?.role === 'owner';

  useEffect(() => {
    if (!imageModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setImageModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [imageModalOpen]);

  const product = selectedProductId ? getProduct(selectedProductId) : undefined;

  if (!product) {
    return (
      <div className="mx-auto w-full max-w-[760px] px-4 sm:px-5 md:px-8">
        <AppHeader
          title={t('inventory.detailTitle')}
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

  const movements = getProductMovements(product.id);
  const isOut = product.stock <= 0;
  const isLow = !isOut && product.stock <= product.minStock;

  const statusBadge = isOut ? (
    <StatusBadge tone="danger" label={t('pos.outOfStock')} />
  ) : isLow ? (
    <StatusBadge tone="warning" label={t('dashboard.inventoryLow')} />
  ) : (
    <StatusBadge tone="success" label={t('common.active')} />
  );

  const categoryText = safeDisplayText(product.category);
  const unitText = safeDisplayText(product.unit);

  return (
    <div className="mx-auto w-full max-w-[760px] px-4 sm:px-5 md:px-8">
      <AppHeader
        title={t('inventory.detailTitle')}
        onBack={() => navigateTo('inventario')}
        backLabel={t('common.back')}
      />

      <div className="space-y-4 pb-4">
        <section className="rounded-[16px] border border-border bg-surface p-4 sm:p-5">
          <div className="flex items-center gap-4 sm:gap-5">
            {product.imageUrl ? (
              <button
                type="button"
                onClick={() => setImageModalOpen(true)}
                aria-label={product.name}
                className="group relative h-24 w-24 shrink-0 overflow-hidden rounded-[14px] border border-border bg-surface-muted sm:h-32 sm:w-32 cursor-pointer"
              >
                <ProductImage
                  src={product.imageUrl}
                  alt={product.name}
                  className="h-full w-full"
                />
              </button>
            ) : (
              <ProductImage
                src={product.imageUrl}
                alt={product.name}
                className="h-24 w-24 shrink-0 rounded-[14px] border border-border sm:h-32 sm:w-32"
              />
            )}

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {statusBadge}
              </div>

              <h2 className="mt-2 break-words text-[22px] font-semibold leading-snug tracking-[-0.015em] text-text-primary">
                {product.name}
              </h2>

              {(categoryText || unitText) && (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[14px] text-text-secondary">
                  {categoryText && <span>{categoryText}</span>}
                  {categoryText && unitText && <span aria-hidden="true">·</span>}
                  {unitText && <span>{unitText}</span>}
                </div>
              )}

              <p className="mt-3 text-[28px] font-bold leading-none tracking-[-0.025em] text-text-primary tabular-nums">
                {formatCurrencyCompact(product.price)}
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="min-w-0 rounded-[12px] bg-surface-muted px-3 py-3">
              <p className="text-[12px] font-medium text-text-secondary">
                {t('inventory.currentStock')}
              </p>
              <p className="mt-0.5 text-[20px] font-bold text-text-primary tabular-nums">
                {formatQuantity(product.stock)}
              </p>
            </div>
            <div className="min-w-0 rounded-[12px] bg-surface-muted px-3 py-3">
              <p className="text-[12px] font-medium text-text-secondary">
                {t('inventory.minStock')}
              </p>
              <p className="mt-0.5 text-[20px] font-bold text-text-primary tabular-nums">
                {formatQuantity(product.minStock)}
              </p>
            </div>
          </div>
        </section>

        {canViewFinancials && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-[12px] bg-primary px-4 py-3 text-[14px] font-semibold text-white hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 cursor-pointer"
              onClick={() => navigateTo('ajustar-inventario')}
            >
              <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('inventory.adjustStockBtn')}</span>
            </button>
            <button
              type="button"
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-[12px] border border-border bg-surface px-4 py-3 text-[14px] font-semibold text-text-primary hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
              onClick={() => navigateTo('editar-producto')}
            >
              <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('inventory.editProductBtn')}</span>
            </button>
          </div>
        )}

        {isOwner && (
          <button
            type="button"
            onClick={() => setDeleteModalOpen(true)}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-[12px] border border-danger-border bg-surface px-4 py-2.5 text-[14px] font-medium text-danger-text transition-colors hover:border-danger/50 hover:bg-danger-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/40 cursor-pointer"
          >
            <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('inventory.deleteProduct.btn')}</span>
          </button>
        )}

        <section aria-labelledby="activity-heading">
          <h3
            id="activity-heading"
            className="mb-3 text-[16px] font-semibold tracking-[-0.01em] text-text-primary"
          >
            {t('inventory.movementsTitle')}
          </h3>

          {movements.length === 0 ? (
            <div className="rounded-[14px] border border-border bg-surface px-4 py-4 text-[14px] text-text-secondary">
              {t('inventory.noMovements')}
            </div>
          ) : (
            <div className="overflow-hidden rounded-[16px] border border-border bg-surface divide-y divide-border-subtle">
              {movements.map((movement) => {
                const isAdd = movement.type === 'add';
                return (
                  <div
                    key={movement.id}
                    className="flex items-center justify-between gap-4 px-4 py-3.5"
                  >
                    <div className="min-w-0">
                      <p className="break-words text-[14px] font-medium text-text-primary">
                        {movement.reason}
                      </p>
                      <p className="mt-0.5 text-[12px] text-text-secondary tabular-nums">
                        {formatRelativeDateTime(
                          movement.createdAt,
                          currentBusiness?.timezone
                        )}{' '}
                        ·{' '}
                        {t('inventory.movementStock', {
                          prev: movement.previousStock,
                          next: movement.newStock,
                        })}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-lg px-2.5 py-1 text-[14px] font-semibold tabular-nums ${
                        isAdd
                          ? 'text-success-text bg-success-soft'
                          : 'text-text-muted bg-surface-muted'
                      }`}
                    >
                      {isAdd ? `+${formatQuantity(movement.quantity)}` : `−${formatQuantity(movement.quantity)}`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {imageModalOpen && product.imageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={product.name}
          onClick={() => setImageModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[85dvh] max-w-lg overflow-hidden rounded-[16px] bg-surface p-2"
          >
            <div className="flex items-center justify-between gap-3 px-2 py-1.5">
              <span className="truncate text-[14px] font-medium text-text-primary">
                {product.name}
              </span>
              <button
                type="button"
                onClick={() => setImageModalOpen(false)}
                aria-label={t('common.close')}
                className="flex h-9 w-9 items-center justify-center rounded-[8px] text-text-secondary hover:bg-surface-muted hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={product.imageUrl}
              alt={product.name}
              className="max-h-[72dvh] w-full rounded-[12px] object-contain"
            />
          </div>
        </div>
      )}

      {isOwner && (
        <DeleteProductModal
          product={product}
          open={deleteModalOpen}
          onClose={() => setDeleteModalOpen(false)}
        />
      )}
    </div>
  );
}
