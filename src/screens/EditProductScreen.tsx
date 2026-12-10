import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Image as ImageIcon,
  Loader2,
  Lock,
  Package,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AppHeader,
  EmptyState,
  PrimaryButton,
  ProductImage,
  SecondaryButton,
} from '../components/ui';
import { storageService } from '../services/storageService';
import { useCuadralo } from '../store/CuadraloContext';
import { formatQuantity, parseQuantityInput, quantityOrZero } from '../utils/quantity';

interface EditErrors {
  name?: string;
  price?: string;
  costPrice?: string;
  minStock?: string;
}

export function EditProductScreen() {
  const { t } = useTranslation();
  const {
    selectedProductId,
    getProduct,
    updateProduct,
    currentBusiness,
    canViewFinancials,
    navigateTo,
  } = useCuadralo();
  const product = selectedProductId ? getProduct(selectedProductId) : undefined;

  const [name, setName] = useState(product?.name ?? '');
  const [price, setPrice] = useState(product ? String(product.price) : '');
  const [costPrice, setCostPrice] = useState(
    product?.costPrice != null ? String(product.costPrice) : ''
  );
  const [minStock, setMinStock] = useState(product ? String(product.minStock) : '0');
  const [unit, setUnit] = useState(product?.unit ?? '');
  const [category, setCategory] = useState(product?.category ?? '');
  const [barcode, setBarcode] = useState(product?.barcode ?? '');

  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | undefined>(
    product?.imageUrl
  );
  const [imageStoragePath, setImageStoragePath] = useState<string | undefined>(
    product?.imageStoragePath
  );
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);

  const [errors, setErrors] = useState<EditErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const submitLock = useRef(false);

  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const currencyCode = currentBusiness?.currency || 'DOP';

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
      <div className="mx-auto w-full max-w-2xl px-4 pb-28 sm:px-5">
        <AppHeader
          title={t('inventory.editTitle')}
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

  async function handleImageSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !product || isSaving || isUploadingImage || submitLock.current) return;

    setImageError(null);
    setIsUploadingImage(true);

    try {
      const upload = await storageService.uploadProductImage(file, product.id);
      if (imageStoragePath && imageStoragePath !== product.imageStoragePath) {
        void storageService.deleteFile(imageStoragePath).catch(() => undefined);
      }
      setImagePreviewUrl(upload.url);
      setImageStoragePath(upload.storagePath);
    } catch (error) {
      setImageError(
        error instanceof Error ? error.message : t('common.errorGeneric')
      );
    } finally {
      setIsUploadingImage(false);
    }
  }

  async function handleRemoveImage() {
    if (isSaving || isUploadingImage || submitLock.current) return;
    if (
      product &&
      imageStoragePath &&
      imageStoragePath !== product.imageStoragePath
    ) {
      await storageService.deleteFile(imageStoragePath);
    }
    setImagePreviewUrl(undefined);
    setImageStoragePath(undefined);
    setImageError(null);
  }

  function validateForm(): EditErrors {
    const nextErrors: EditErrors = {};
    if (!name.trim()) {
      nextErrors.name = t('inventory.errors.missingName');
    }

    const parsedPrice = Number(price);
    if (price.trim() === '' || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      nextErrors.price = t('inventory.errors.invalidPrice');
    }

    if (canViewFinancials && costPrice.trim() !== '') {
      const parsedCostPrice = Number(costPrice);
      if (!Number.isFinite(parsedCostPrice) || parsedCostPrice < 0) {
        nextErrors.costPrice = t('inventory.errors.invalidPrice');
      }
    }

    const parsedMinStock = parseQuantityInput(minStock);
    if (!parsedMinStock.ok) {
      nextErrors.minStock =
        parsedMinStock.reason === 'precision'
          ? t('inventory.errors.invalidQuantityPrecision')
          : parsedMinStock.reason === 'ambiguous'
            ? t('inventory.errors.ambiguousQuantity', { v: minStock.trim() })
            : t('inventory.errors.invalidStock');
    }

    return nextErrors;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!product || isSaving || isUploadingImage || submitLock.current) return;

    const validationErrors = validateForm();
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      const firstId = validationErrors.name
        ? 'edit-product-name'
        : validationErrors.price
          ? 'edit-product-price'
          : validationErrors.costPrice
            ? 'edit-product-cost-price'
            : 'edit-product-min-stock';
      document.getElementById(firstId)?.focus();
      return;
    }

    const previousStoragePath = product.imageStoragePath;
    const trimmedCost = costPrice.trim();
    const nextCostPrice = canViewFinancials
      ? trimmedCost !== ''
        ? Number(trimmedCost)
        : product.costPrice != null
          ? null
          : undefined
      : undefined;

    setSubmitError(null);
    submitLock.current = true;
    setIsSaving(true);
    try {
      await updateProduct(product.id, {
        name: name.trim(),
        price: Number(price),
        costPrice: nextCostPrice,
        minStock: quantityOrZero(minStock),
        unit: unit.trim() || undefined,
        category: category.trim() || undefined,
        barcode: barcode.trim() || undefined,
        imageUrl: imagePreviewUrl,
        imageStoragePath,
      });

      if (previousStoragePath && previousStoragePath !== imageStoragePath) {
        void storageService.deleteFile(previousStoragePath);
      }

      navigateTo('producto-detalle');
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : t('common.errorGeneric')
      );
    } finally {
      submitLock.current = false;
      setIsSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[720px] px-4 sm:px-5 md:px-8">
      <AppHeader
        title={t('inventory.editTitle')}
        subtitle={t('inventory.formSubtitle')}
        onBack={() => navigateTo('producto-detalle')}
        backLabel={t('common.back')}
      />

      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-6">
        {/* Photo Uploader */}
        <section aria-labelledby="edit-photo-heading">
          <div className="mb-2 flex items-center justify-between">
            <label
              id="edit-photo-heading"
              className="text-[14px] font-semibold text-text-primary"
            >
              {t('inventory.productPhotoLabel')}
            </label>
            <span className="text-[12px] text-text-secondary">{t('common.optional')}</span>
          </div>

          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*,.heic,.heif,.avif,.tif,.tiff,.bmp,.gif,.ico"
            onChange={(e) => void handleImageSelected(e)}
            className="hidden"
            aria-hidden="true"
          />

          {imagePreviewUrl ? (
            <div className="rounded-[14px] border border-border bg-surface p-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <ProductImage
                  src={imagePreviewUrl}
                  alt={name.trim() || product.name}
                  className="h-28 w-28 sm:h-32 sm:w-32 shrink-0 rounded-[12px] border border-border"
                />
                <div className="flex-1 space-y-2.5">
                  <p className="text-[14px] font-medium text-text-primary">
                    {t('inventory.productPhotoLabel')}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <SecondaryButton
                      onClick={() => galleryInputRef.current?.click()}
                      className="min-h-[38px] px-3 text-[13px]"
                    >
                      <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('inventory.uploadPhotoBtn')}</span>
                    </SecondaryButton>
                    <button
                      type="button"
                      onClick={() => void handleRemoveImage()}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 text-[13px] font-medium text-danger-text whitespace-nowrap shrink-0 hover:bg-danger/5 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('inventory.removePhotoBtn')}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex min-h-[152px] sm:min-h-[172px] flex-col items-center justify-center rounded-[14px] border border-dashed border-border-strong bg-surface px-5 py-5 text-center">
              <div className="mb-2.5 flex items-center justify-center">
                {isUploadingImage ? (
                  <div className="flex h-12 w-12 items-center justify-center rounded-[10px] bg-primary-soft text-primary-text">
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  </div>
                ) : (
                  <ProductImage
                    alt={name.trim() || product.name}
                    className="h-16 w-16 rounded-[12px] border border-border"
                  />
                )}
              </div>
              <p className="text-[14px] font-semibold text-text-primary">
                {t('inventory.uploadPhotoBtn')}
              </p>
              <p className="mt-0.5 text-[12px] text-text-secondary">{t('inventory.photoHint')}</p>
              <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5">
                <SecondaryButton
                  disabled={isUploadingImage}
                  onClick={() => galleryInputRef.current?.click()}
                  className="min-h-[38px] px-3.5 text-[13px]"
                >
                  <ImageIcon className="h-4 w-4 shrink-0 text-primary-text" aria-hidden="true" />
                  <span>{t('inventory.uploadPhotoBtn')}</span>
                </SecondaryButton>
              </div>
            </div>
          )}

          {imageError && (
            <p className="mt-2 text-[13px] font-medium text-danger-text">{imageError}</p>
          )}
        </section>

        {/* Editable fields */}
        <div className="rounded-[16px] border border-border bg-surface p-4 sm:p-6 space-y-5">
          <div>
            <label
              htmlFor="edit-product-name"
              className="block text-[14px] font-medium text-text-primary"
            >
              {t('inventory.productNameLabel')}
            </label>
            <input
              id="edit-product-name"
              type="text"
              value={name}
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? 'edit-product-name-error' : undefined}
              onChange={(e) => {
                setName(e.target.value);
                if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
              }}
              className={`mt-1.5 w-full min-h-[46px] rounded-[11px] border bg-surface px-3.5 text-[15px] text-text-primary placeholder:text-text-subtle transition-colors focus:outline-none focus:ring-2 ${
                errors.name
                  ? 'border-danger focus:ring-danger/20'
                  : 'border-border focus:border-primary focus:ring-primary/15'
              }`}
            />
            {errors.name && (
              <p id="edit-product-name-error" className="mt-1.5 text-[13px] text-danger-text">{errors.name}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="edit-product-price"
                className="block text-[14px] font-medium text-text-primary"
              >
                {t('inventory.priceLabel')} ({currencyCode})
              </label>
              <input
                id="edit-product-price"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={price}
                aria-invalid={Boolean(errors.price)}
                aria-describedby={errors.price ? 'edit-product-price-error' : undefined}
                onChange={(e) => {
                  setPrice(e.target.value);
                  if (errors.price) setErrors((prev) => ({ ...prev, price: undefined }));
                }}
                className={`mt-1.5 w-full min-h-[46px] rounded-[11px] border bg-surface px-3.5 text-[15px] text-text-primary tabular-nums placeholder:text-text-subtle transition-colors focus:outline-none focus:ring-2 ${
                  errors.price
                    ? 'border-danger focus:ring-danger/20'
                    : 'border-border focus:border-primary focus:ring-primary/15'
                }`}
              />
              {errors.price && (
                <p id="edit-product-price-error" className="mt-1.5 text-[13px] text-danger-text">{errors.price}</p>
              )}
            </div>

            {canViewFinancials && (
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <label
                    htmlFor="edit-product-cost-price"
                    className="block text-[14px] font-medium text-text-primary"
                  >
                    {t('inventory.costLabel')} ({currencyCode})
                  </label>
                  <span className="text-[12px] text-text-secondary">{t('common.optional')}</span>
                </div>
                <input
                  id="edit-product-cost-price"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={costPrice}
                  aria-invalid={Boolean(errors.costPrice)}
                  aria-describedby={errors.costPrice ? 'edit-product-cost-price-error' : undefined}
                  onChange={(e) => {
                    setCostPrice(e.target.value);
                    if (errors.costPrice) setErrors((prev) => ({ ...prev, costPrice: undefined }));
                  }}
                  placeholder="0.00"
                  className={`mt-1.5 w-full min-h-[46px] rounded-[11px] border bg-surface px-3.5 text-[15px] text-text-primary tabular-nums placeholder:text-text-subtle transition-colors focus:outline-none focus:ring-2 ${
                    errors.costPrice
                      ? 'border-danger focus:ring-danger/20'
                      : 'border-border focus:border-primary focus:ring-primary/15'
                  }`}
                />
                {errors.costPrice && (
                  <p id="edit-product-cost-price-error" className="mt-1.5 text-[13px] text-danger-text">
                    {errors.costPrice}
                  </p>
                )}
              </div>
            )}

            <div>
              <label
                htmlFor="edit-product-min-stock"
                className="block text-[14px] font-medium text-text-primary"
              >
                {t('inventory.minStockInputLabel')}
              </label>
              <input
                id="edit-product-min-stock"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={minStock}
                aria-invalid={Boolean(errors.minStock)}
                aria-describedby={errors.minStock ? 'edit-product-min-stock-error' : undefined}
                onChange={(e) => {
                  setMinStock(e.target.value);
                  if (errors.minStock)
                    setErrors((prev) => ({ ...prev, minStock: undefined }));
                }}
                className={`mt-1.5 w-full min-h-[46px] rounded-[11px] border bg-surface px-3.5 text-[15px] text-text-primary tabular-nums placeholder:text-text-subtle transition-colors focus:outline-none focus:ring-2 ${
                  errors.minStock
                    ? 'border-danger focus:ring-danger/20'
                    : 'border-border focus:border-primary focus:ring-primary/15'
                }`}
              />
              {errors.minStock && (
                <p id="edit-product-min-stock-error" className="mt-1.5 text-[13px] text-danger-text">{errors.minStock}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="edit-product-unit"
                className="block text-[14px] font-medium text-text-primary"
              >
                {t('inventory.unitLabel')}
              </label>
              <input
                id="edit-product-unit"
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder={t('inventory.unitPlaceholder')}
                className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-border bg-surface px-3.5 text-[15px] text-text-primary placeholder:text-text-subtle transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </div>

            <div>
              <label
                htmlFor="edit-product-category"
                className="block text-[14px] font-medium text-text-primary"
              >
                {t('inventory.categoryLabel')}
              </label>
              <input
                id="edit-product-category"
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder={t('inventory.categoryPlaceholder')}
                className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-border bg-surface px-3.5 text-[15px] text-text-primary placeholder:text-text-subtle transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </div>

            <div>
              <label
                htmlFor="edit-product-barcode"
                className="block text-[14px] font-medium text-text-primary"
              >
                {t('inventory.barcodeLabel')}
              </label>
              <input
                id="edit-product-barcode"
                type="text"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder={t('inventory.barcodePlaceholder')}
                className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-border bg-surface px-3.5 text-[15px] text-text-primary placeholder:text-text-subtle transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-[12px] bg-surface-muted px-3.5 py-2.5 text-[13px] text-text-secondary">
            <span>
              {t('inventory.currentStock')}:{' '}
              <strong className="text-text-primary tabular-nums">{formatQuantity(product.stock)}</strong>
            </span>
            <button
              type="button"
              onClick={() => navigateTo('ajustar-inventario')}
              className="font-semibold text-primary-text hover:underline cursor-pointer"
            >
              {t('inventory.adjustStockBtn')}
            </button>
          </div>
        </div>

        {submitError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[12px] border border-danger/25 bg-danger/10 px-4 py-3 text-[14px] text-danger-text"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{submitError}</span>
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
            loading={isSaving || isUploadingImage}
            className="w-full sm:w-auto sm:min-w-[200px]"
          >
            {isSaving ? t('common.saving') : t('inventory.updateProductBtn')}
          </PrimaryButton>
        </div>
      </form>
    </div>
  );
}
