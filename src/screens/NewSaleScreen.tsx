import { useMemo, useState, type KeyboardEvent } from 'react';
import { Minus, Package, Plus, ShoppingBag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AppHeader,
  EmptyState,
  LoadingState,
  PrimaryButton,
  ProductImage,
  ProductRow,
  SearchInput,
  SecondaryButton,
} from '../components/ui';
import { useCuadralo } from '../store/CuadraloContext';
import { formatCountLabel, formatCurrency } from '../utils/format';
import { roundMoney } from '../utils/quantity';
import { CartQuantityInput } from '../components/ui/CartQuantityInput';

export function NewSaleScreen() {
  const { t } = useTranslation();
  const {
    isLoading,
    products,
    cart,
    cartItemCount,
    cartTotal,
    addToCart,
    incrementCartItem,
    decrementCartItem,
    setCartItemQuantity,
    clearCart,
    navigateTo,
  } = useCuadralo();

  const [searchQuery, setSearchQuery] = useState('');

  const productById = useMemo(() => {
    const map = new Map<string, (typeof products)[number]>();
    for (const product of products) {
      map.set(product.id, product);
    }
    return map;
  }, [products]);

  const cartQuantityMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart) {
      map.set(item.productId, item.quantity);
    }
    return map;
  }, [cart]);

  const filteredProducts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return products;
    return products.filter((product) => {
      const nameMatch = product.name.toLowerCase().includes(query);
      const categoryMatch = product.category?.toLowerCase().includes(query) ?? false;
      const unitMatch = product.unit?.toLowerCase().includes(query) ?? false;
      const barcodeMatch = product.barcode?.toLowerCase().includes(query) ?? false;
      return nameMatch || categoryMatch || unitMatch || barcodeMatch;
    });
  }, [products, searchQuery]);

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    if (!searchQuery.trim() || filteredProducts.length !== 1) return;
    const match = filteredProducts[0];
    if (match.stock <= 0) return;
    const currentQty = cartQuantityMap.get(match.id) ?? 0;
    if (currentQty >= match.stock) return;
    event.preventDefault();
    addToCart(match);
    setSearchQuery('');
  }

  const hasCartItems = cartItemCount > 0;

  return (
    <div
      className={`mx-auto w-full max-w-[1200px] px-4 sm:px-5 md:px-8 ${
        hasCartItems ? 'pb-20 lg:pb-0' : ''
      }`}
    >
      <AppHeader
        title={t('pos.title')}
        subtitle={t('pos.subtitle')}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(320px,1fr)] lg:items-start lg:gap-8">
        <div className="min-w-0 space-y-4">
          <SearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            onKeyDown={handleSearchKeyDown}
            placeholder={t('pos.searchPlaceholder')}
            ariaLabel={t('pos.searchPlaceholder')}
          />

          {isLoading ? (
            <LoadingState variant="list" rows={5} />
          ) : products.length === 0 ? (
            <EmptyState
              icon={<Package className="h-5 w-5" />}
              title={t('pos.emptyCatalogTitle')}
              description={t('pos.emptyCatalogDesc')}
              action={
                <PrimaryButton onClick={() => navigateTo('agregar-producto')}>
                  {t('inventory.addProductBtn')}
                </PrimaryButton>
              }
            />
          ) : filteredProducts.length === 0 ? (
            <EmptyState
              icon={<Package className="h-5 w-5" />}
              title={t('pos.noMatchesTitle')}
              description={t('pos.noMatchesDesc')}
              action={
                <SecondaryButton onClick={() => setSearchQuery('')}>
                  {t('common.clear')}
                </SecondaryButton>
              }
            />
          ) : (
            <div className="overflow-hidden rounded-[16px] border border-border bg-surface divide-y divide-border-subtle">
              {filteredProducts.map((product) => (
                <ProductRow
                  key={product.id}
                  product={product}
                  mode="pos"
                  quantityInCart={cartQuantityMap.get(product.id) ?? 0}
                  onAdd={addToCart}
                  onIncrement={incrementCartItem}
                  onDecrement={decrementCartItem}
                />
              ))}
            </div>
          )}
        </div>

        <aside className="hidden lg:block lg:sticky lg:top-6">
          <div className="rounded-[16px] border border-border bg-surface p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[17px] font-semibold text-text-primary">
                {t('pos.orderSummary')}
              </h2>
              {hasCartItems && (
                <button
                  type="button"
                  onClick={clearCart}
                  className="text-[13px] font-medium text-text-secondary hover:text-danger transition-colors cursor-pointer"
                >
                  {t('pos.clearCart')}
                </button>
              )}
            </div>

            {!hasCartItems ? (
              <div className="py-8 text-center">
                <div className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-[10px] bg-surface-muted text-text-secondary">
                  <ShoppingBag className="h-5 w-5" aria-hidden="true" />
                </div>
                <p className="text-[14px] font-medium text-text-primary">
                  {t('pos.cartEmptyTitle')}
                </p>
                <p className="mt-1 text-[13px] text-text-secondary">
                  {t('pos.cartEmptyDesc')}
                </p>
              </div>
            ) : (
              <>
                <div className="mt-4 max-h-[340px] overflow-y-auto divide-y divide-border-subtle border-t border-b border-border">
                  {cart.map((item) => {
                    const liveProduct = productById.get(item.productId);
                    const maxStock = liveProduct?.stock ?? item.availableStock;
                    const atLimit = item.quantity >= maxStock;

                    return (
                      <div
                        key={item.productId}
                        className="flex items-center justify-between gap-3 py-3"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <ProductImage
                            src={liveProduct?.imageUrl ?? item.imageUrl}
                            alt={item.name}
                            className="h-9 w-9 shrink-0 rounded-[8px] border border-border"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14px] font-medium text-text-primary">
                              {item.name}
                            </p>
                            <p className="mt-0.5 text-[13px] text-text-secondary tabular-nums">
                              {formatCurrency(roundMoney(item.unitPrice * item.quantity))}
                            </p>
                          </div>
                        </div>

                        <div className="inline-flex items-center rounded-[10px] border border-border bg-surface-muted p-0.5">
                          <button
                            type="button"
                            onClick={() => decrementCartItem(item.productId)}
                            aria-label={`${item.name} -`}
                            className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-surface text-text-primary border border-border hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <CartQuantityInput
                            quantity={item.quantity}
                            ariaLabel={`${item.name} ${t('pos.quantity', { defaultValue: 'quantity' })}`}
                            onCommit={(q) => setCartItemQuantity(item.productId, q)}
                          />
                          <button
                            type="button"
                            disabled={atLimit}
                            onClick={() => incrementCartItem(item.productId)}
                            aria-label={`${item.name} +`}
                            className={`flex h-9 w-9 items-center justify-center rounded-[8px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                              atLimit
                                ? 'bg-surface-control text-text-secondary cursor-not-allowed'
                                : 'bg-primary text-white hover:bg-primary-hover cursor-pointer'
                            }`}
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 flex items-baseline justify-between">
                  <span className="text-[14px] text-text-secondary">
                    {formatCountLabel(
                      cartItemCount,
                      t('common.productSingular'),
                      t('common.productPlural')
                    )}
                  </span>
                  <span className="text-[22px] font-bold text-text-primary tabular-nums">
                    {formatCurrency(cartTotal)}
                  </span>
                </div>

                <div className="mt-4">
                  <PrimaryButton
                    fullWidth
                    size="lg"
                    onClick={() => navigateTo('checkout')}
                  >
                    {t('pos.viewOrder')}
                  </PrimaryButton>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>

      {hasCartItems && (
        <div className="fixed bottom-16 left-0 right-0 z-30 border-t border-border bg-surface px-5 py-3 pb-safe md:bottom-0 md:left-[260px] lg:hidden">
          <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-text-secondary tabular-nums">
                {t('pos.cartBarItems', { count: cartItemCount })}
              </p>
              <p className="text-[18px] font-bold leading-tight text-text-primary tabular-nums">
                {formatCurrency(cartTotal)}
              </p>
            </div>
            <PrimaryButton onClick={() => navigateTo('checkout')}>
              {t('pos.viewOrder')}
            </PrimaryButton>
          </div>
        </div>
      )}
    </div>
  );
}
