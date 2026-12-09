import { Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Product } from '../../types/cuadralo';
import { formatCountLabel, formatCurrencyCompact, safeDisplayText } from '../../utils/format';
import { ProductImage } from './ProductImage';
import { StatusBadge } from './StatusBadge';

interface ProductRowProps {
  product: Product;
  mode?: 'pos' | 'inventory';
  quantityInCart?: number;
  onAdd?: (product: Product) => void;
  onIncrement?: (productId: string) => void;
  onDecrement?: (productId: string) => void;
  onSelect?: (product: Product) => void;
}

export function ProductRow({
  product,
  mode = 'pos',
  quantityInCart = 0,
  onAdd,
  onIncrement,
  onDecrement,
  onSelect,
}: ProductRowProps) {
  const { t } = useTranslation();
  const isOutOfStock = product.stock <= 0;
  const isLowStock = !isOutOfStock && product.stock <= product.minStock;
  const atStockLimit = quantityInCart >= product.stock;
  const unitText = safeDisplayText(product.unit);
  const categoryText = safeDisplayText(product.category);

  return (
    <div
      onClick={onSelect ? () => onSelect(product) : undefined}
      role={onSelect ? 'button' : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onKeyDown={
        onSelect
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelect(product);
              }
            }
          : undefined
      }
      className={`flex items-center justify-between gap-3.5 px-4 py-3.5 bg-surface transition-colors duration-150 ${
        onSelect
          ? 'hover:bg-surface-subtle cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40'
          : ''
      }`}
    >
      {/* Product thumbnail (48x48) + info */}
      <div className="flex min-w-0 flex-1 items-center gap-3.5">
        <ProductImage
          src={product.imageUrl}
          alt={product.name}
          dimmed={isOutOfStock}
          className="h-12 w-12 shrink-0 rounded-[11px] border border-border"
        />

        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-[15px] font-medium leading-snug ${
              isOutOfStock ? 'text-text-secondary' : 'text-text-primary'
            }`}
          >
            {product.name}
          </p>

          {mode === 'inventory' ? (
            (categoryText || unitText) && (
              <p className="mt-0.5 truncate text-[13px] text-text-secondary">
                {categoryText && unitText
                  ? `${categoryText} · ${unitText}`
                  : categoryText || unitText}
              </p>
            )
          ) : (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-text-secondary">
              <span className="font-semibold text-text-primary tabular-nums">
                {formatCurrencyCompact(product.price)}
              </span>
              {unitText && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{unitText}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              {isOutOfStock ? (
                <span className="font-medium text-danger-text">{t('pos.outOfStock')}</span>
              ) : isLowStock ? (
                <span className="font-medium text-warning-text tabular-nums">
                  {t('pos.lowStock', { count: product.stock })}
                </span>
              ) : (
                <span className="tabular-nums">
                  {t('pos.inStock', { count: product.stock })}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right side: Inventory price + availability OR POS actions */}
      {mode === 'inventory' ? (
        <div className="flex shrink-0 flex-col items-end gap-1 text-right">
          <span className="text-[14px] font-semibold text-text-primary tabular-nums">
            {formatCurrencyCompact(product.price)}
          </span>
          {isOutOfStock ? (
            <StatusBadge tone="danger" label={t('pos.outOfStock')} />
          ) : isLowStock ? (
            <StatusBadge
              tone="warning"
              label={t('pos.lowStock', { count: product.stock })}
            />
          ) : (
            <span className="text-[12px] text-text-secondary tabular-nums">
              {formatCountLabel(
                product.stock,
                t('common.unitSingular'),
                t('common.unitPlural')
              )}
            </span>
          )}
        </div>
      ) : (
        <div className="shrink-0">
          {isOutOfStock ? (
            <button
              type="button"
              disabled
              aria-label={`${product.name} — ${t('pos.outOfStock')}`}
              className="min-h-[40px] rounded-[10px] border border-border bg-surface-muted px-3 text-[12px] font-medium text-text-secondary cursor-not-allowed whitespace-nowrap shrink-0"
            >
              {t('pos.outOfStock')}
            </button>
          ) : quantityInCart > 0 ? (
            <div className="inline-flex items-center rounded-[12px] border border-border bg-surface-muted p-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDecrement?.(product.id);
                }}
                aria-label={`- ${product.name}`}
                className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-surface text-text-primary border border-border hover:bg-surface-muted active:scale-[0.96] transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span
                aria-label={`${quantityInCart}`}
                className="min-w-[30px] px-1 text-center text-[14px] font-semibold text-text-primary tabular-nums"
              >
                {quantityInCart}
              </span>
              <button
                type="button"
                disabled={atStockLimit}
                onClick={(e) => {
                  e.stopPropagation();
                  onIncrement?.(product.id);
                }}
                aria-label={`+ ${product.name}`}
                className={`flex h-10 w-10 items-center justify-center rounded-[10px] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                  atStockLimit
                    ? 'bg-surface-control text-text-secondary cursor-not-allowed'
                    : 'bg-primary text-white hover:bg-primary-hover active:scale-[0.96] cursor-pointer'
                }`}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAdd?.(product);
              }}
              aria-label={`${t('pos.addToCart')} ${product.name}`}
              className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-primary-soft text-primary-text hover:bg-primary hover:text-white active:scale-[0.96] transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <Plus className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
