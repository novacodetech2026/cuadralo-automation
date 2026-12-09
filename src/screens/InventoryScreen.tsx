import { InventoryImport } from '../components/InventoryImport';
import { useMemo, useState } from 'react';
import { Package, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AppHeader,
  EmptyState,
  PrimaryButton,
  ProductRow,
  SearchInput,
  SecondaryButton,
} from '../components/ui';
import { useCuadralo } from '../store/CuadraloContext';
import type { InventoryFilter } from '../types/cuadralo';
import { formatCurrency } from '../utils/format';

const isLowStock = (product: { stock: number; minStock: number }) => product.stock > 0 && product.stock <= product.minStock;
const isOutOfStock = (product: { stock: number }) => product.stock === 0;

export function InventoryScreen() {
  const { t } = useTranslation();
  const {
    products,
    currentBusiness,
    businessMembership,
    canViewFinancials,
    entitlements,
    isSubscriptionReadOnly,
    openProfileSection,
    inventoryFilter,
    setInventoryFilter,
    openProductDetail,
    navigateTo,
  } = useCuadralo();

  const isOwner = businessMembership?.role === 'owner';
  const productMetric = entitlements?.usage.products;
  const isProductLimitReached = Boolean(
    productMetric &&
      !productMetric.unlimited &&
      (productMetric.overLimit || productMetric.remaining === 0)
  );
  const canAddProduct = canViewFinancials && !isSubscriptionReadOnly && !isProductLimitReached;

  const [searchQuery, setSearchQuery] = useState('');

  const filterOptions: Array<{
    id: Exclude<InventoryFilter, 'attention'>;
    label: string;
  }> = [
    { id: 'all', label: t('inventory.filterAll') },
    { id: 'low_stock', label: t('dashboard.inventoryLow') },
    { id: 'out_of_stock', label: t('inventory.filterOut') },
  ];

  const metrics = useMemo(() => {
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let totalValue = 0;

    for (const product of products) {
      if (isOutOfStock(product)) outOfStockCount += 1;
      if (isLowStock(product)) {
        lowStockCount += 1;
      }
      totalValue += product.price * product.stock;
    }

    return {
      totalProducts: products.length,
      lowStockCount,
      outOfStockCount,
      totalValue,
    };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return products.filter((product) => {
      if (inventoryFilter === 'low_stock') {
        if (!isLowStock(product)) return false;
      } else if (inventoryFilter === 'out_of_stock') {
        if (!isOutOfStock(product)) return false;
      } else if (inventoryFilter === 'attention') {
        if (!isLowStock(product) && !isOutOfStock(product)) return false;
      }

      if (!query) return true;
      const nameMatch = product.name.toLowerCase().includes(query);
      const categoryMatch = product.category?.toLowerCase().includes(query) ?? false;
      const barcodeMatch = product.barcode?.toLowerCase().includes(query) ?? false;
      return nameMatch || categoryMatch || barcodeMatch;
    });
  }, [products, inventoryFilter, searchQuery]);

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-5 md:px-8">
      <AppHeader
        title={t('inventory.title')}
        subtitle={products.length > 0 ? t('inventory.subtitle') : undefined}
        rightSlot={
          canViewFinancials ? (
            products.length > 0 ? (
              <PrimaryButton
                disabled={!canAddProduct}
                onClick={() => navigateTo('agregar-producto')}
                className="shrink-0 whitespace-nowrap"
              >
                <span className="inline-flex flex-nowrap items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap">
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('dashboard.quickAddProduct')}</span>
                </span>
              </PrimaryButton>
            ) : (
              <SecondaryButton
                disabled={!canAddProduct}
                onClick={() => navigateTo('agregar-producto')}
                className="hidden md:inline-flex shrink-0 whitespace-nowrap"
              >
                <span className="inline-flex flex-nowrap items-center justify-center gap-2 whitespace-nowrap">
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('dashboard.quickAddProduct')}</span>
                </span>
              </SecondaryButton>
            )
          ) : undefined
        }
      />

      {canViewFinancials && isProductLimitReached && !isSubscriptionReadOnly && (
        <div
          role="status"
          className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-warning/35 bg-warning-soft px-4 py-3 text-[13px] text-warning-text"
        >
          <span>
            {t('subscription.productLimitBanner', {
              used: productMetric?.used ?? products.length,
              limit: productMetric?.limit ?? 0,
            })}
          </span>
          {isOwner && (
            <button
              type="button"
              onClick={() => openProfileSection('billing')}
              className="inline-flex items-center justify-center whitespace-nowrap rounded-[8px] bg-secondary px-3 py-1.5 text-[12px] font-semibold text-secondary-contrast hover:opacity-90 cursor-pointer"
            >
              {t('subscription.viewPlansBtn')}
            </button>
          )}
        </div>
      )}

      {currentBusiness && ['owner','admin'].includes(businessMembership?.role || '') && <InventoryImport key={currentBusiness.id} businessId={currentBusiness.id} />}

      {products.length === 0 ? (
        <div className="mx-auto mt-6 max-w-[480px] py-10 text-center">
          <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-[12px] border border-border bg-surface text-text-secondary">
            <Package className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="text-[17px] font-semibold text-text-primary">
            {t('inventory.emptyTitle')}
          </h2>
          <p className="mx-auto mt-1.5 max-w-sm text-[14px] leading-relaxed text-text-secondary">
            {t('inventory.emptyDesc')}
          </p>
          {canViewFinancials && (
            <div className="mt-5 flex justify-center">
              <PrimaryButton
                disabled={!canAddProduct}
                onClick={() => navigateTo('agregar-producto')}
              >
                <span className="inline-flex flex-nowrap items-center justify-center gap-2 whitespace-nowrap">
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('dashboard.quickAddProduct')}</span>
                </span>
              </PrimaryButton>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Compact summary strip */}
          <section
            aria-label={t('dashboard.inventorySummaryTitle')}
            className={`grid overflow-hidden rounded-[14px] border border-border bg-surface divide-y divide-border-subtle sm:divide-y-0 sm:divide-x ${
              canViewFinancials ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3 divide-y-0 divide-x'
            }`}
          >
            <button
              type="button"
              aria-pressed={inventoryFilter === 'all'}
              onClick={() => {
                setSearchQuery('');
                setInventoryFilter('all');
              }}
              className={`border-r border-border-subtle px-3.5 py-3.5 sm:border-r-0 sm:px-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40 cursor-pointer ${
                inventoryFilter === 'all'
                  ? 'bg-primary-soft/50'
                  : 'hover:bg-surface-muted'
              }`}
            >
              <p className="text-[12px] font-medium text-text-secondary">
                {t('dashboard.inventoryTotal')}
              </p>
              <p className="mt-0.5 text-[18px] sm:text-[20px] font-bold text-text-primary tabular-nums">
                {metrics.totalProducts}
              </p>
            </button>
            <button
              type="button"
              aria-pressed={inventoryFilter === 'low_stock'}
              onClick={() => {
                setSearchQuery('');
                setInventoryFilter('low_stock');
              }}
              className={`px-3.5 py-3.5 sm:px-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40 cursor-pointer ${
                inventoryFilter === 'low_stock'
                  ? 'bg-primary-soft/50'
                  : 'hover:bg-surface-muted'
              }`}
            >
              <p className="text-[12px] font-medium text-text-secondary">
                {t('dashboard.inventoryLow')}
              </p>
              <p
                className={`mt-0.5 text-[18px] sm:text-[20px] font-bold tabular-nums ${
                  metrics.lowStockCount > 0 ? 'text-warning-text' : 'text-text-primary'
                }`}
              >
                {metrics.lowStockCount}
              </p>
            </button>
            <button
              type="button"
              aria-pressed={inventoryFilter === 'out_of_stock'}
              onClick={() => {
                setSearchQuery('');
                setInventoryFilter('out_of_stock');
              }}
              className={`border-r border-border-subtle px-3.5 py-3.5 sm:border-r-0 sm:px-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40 cursor-pointer ${
                inventoryFilter === 'out_of_stock'
                  ? 'bg-primary-soft/50'
                  : 'hover:bg-surface-muted'
              }`}
            >
              <p className="text-[12px] font-medium text-text-secondary">
                {t('inventory.filterOut')}
              </p>
              <p
                className={`mt-0.5 text-[18px] sm:text-[20px] font-bold tabular-nums ${
                  metrics.outOfStockCount ? 'text-danger-text' : 'text-text-primary'
                }`}
              >
                {metrics.outOfStockCount}
              </p>
            </button>
            {canViewFinancials && (
              <div className="min-w-0 px-3.5 py-3.5 sm:px-5">
                <p className="truncate text-[12px] font-medium text-text-secondary">
                  {t('inventory.inventoryValue')}
                </p>
                <p className="mt-0.5 truncate text-[16px] sm:text-[20px] font-bold text-text-primary tabular-nums">
                  {formatCurrency(metrics.totalValue)}
                </p>
              </div>
            )}
          </section>

          {/* Search and discrete segmented filters */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder={t('inventory.searchPlaceholder')}
              ariaLabel={t('inventory.searchPlaceholder')}
              className="flex-1"
            />

            <div
              role="group"
              aria-label={t('inventory.title')}
              className="inline-flex max-w-full items-center gap-1 self-start overflow-x-auto rounded-[12px] border border-border bg-surface p-1"
            >
              {filterOptions.map((option) => {
                const isActive = inventoryFilter === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setInventoryFilter(option.id)}
                    aria-pressed={isActive}
                    className={`min-h-[36px] rounded-[9px] px-3 text-[13px] font-medium whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-colors duration-150 cursor-pointer ${
                      isActive
                        ? 'bg-primary-soft text-primary-text'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {inventoryFilter === 'attention' && (
            <div className="flex items-center justify-between gap-3 rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-2.5 text-[13px]">
              <span className="font-medium text-text-primary">
                {t('inventory.attentionBanner')}
              </span>
              <button
                type="button"
                onClick={() => setInventoryFilter('all')}
                className="font-semibold text-primary-text hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t('common.viewAll')}
              </button>
            </div>
          )}

          {/* Product List */}
          {filteredProducts.length === 0 ? (
            <div className="mx-auto max-w-[480px]">
              <EmptyState
                icon={<Package className="h-5 w-5" />}
                title={t('inventory.noFilterMatches')}
                description={t('inventory.noFilterMatchesDesc')}
                action={
                  <SecondaryButton
                    onClick={() => {
                      setSearchQuery('');
                      setInventoryFilter('all');
                    }}
                  >
                    {t('common.viewAll')}
                  </SecondaryButton>
                }
              />
            </div>
          ) : (
            <div className="overflow-hidden rounded-[16px] border border-border bg-surface divide-y divide-border-subtle">
              {filteredProducts.map((product) => (
                <ProductRow
                  key={product.id}
                  product={product}
                  mode="inventory"
                  onSelect={(selected) => openProductDetail(selected.id)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
