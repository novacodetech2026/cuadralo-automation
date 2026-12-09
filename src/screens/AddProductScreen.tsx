import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Image as ImageIcon,
  Loader2,
  Lock,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AppHeader, PrimaryButton, ProductImage, SecondaryButton } from '../components/ui';
import { storageService } from '../services/storageService';
import { useCuadralo } from '../store/CuadraloContext';
import { parseQuantityInput, quantityOrZero } from '../utils/quantity';

interface FormErrors {
  name?: string;
  price?: string;
  stock?: string;
  minStock?: string;
}

export function AddProductScreen() {
  const { t } = useTranslation();
  const { addProduct, currentBusiness, canViewFinancials, navigateTo } = useCuadralo();

  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('');
  const [minStock, setMinStock] = useState('5');
  const [unit, setUnit] = useState('');
  const [category, setCategory] = useState('');
  const [barcode, setBarcode] = useState('');

  const [draftProductId] = useState(() => crypto.randomUUID());

  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | undefined>(undefined);
  const [imageStoragePath, setImageStoragePath] = useState<string | undefined>(undefined);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);

  const [errors, setErrors] = useState<FormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const submitLock = useRef(false);

  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const currencyCode = currentBusiness?.currency || 'DOP';

  if (!canViewFinancials) {
    return (
      <div className="mx-auto w-full max-w-[760px] px-4 pt-6 sm:px-5 sm:pt-10 md:px-8">
        <div className="rounded-[16px] border border-[#E7E9ED] bg-white p-4 sm:p-6 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[12px] bg-[#EAF3FF] text-[#2F80ED]">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-[18px] font-semibold text-[#17191C]">
            {t('reports.restrictedTitle')}
          </h1>
          <p className="mx-auto max-w-md text-[14px] text-[#667085]">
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

  async function handleImageSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isSaving || isUploadingImage || submitLock.current) return;

    setImageError(null);
    setIsUploadingImage(true);

    try {
      const upload = await storageService.uploadProductImage(file, draftProductId);
      if (imageStoragePath) {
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
    if (imageStoragePath) {
      await storageService.deleteFile(imageStoragePath);
    }
    setImagePreviewUrl(undefined);
    setImageStoragePath(undefined);
    setImageError(null);
  }

  function quantityErrorMessage(
    result: ReturnType<typeof parseQuantityInput>,
    raw: string
  ): string {
    if (!result.ok && result.reason === 'precision') return t('inventory.errors.invalidQuantityPrecision');
    if (!result.ok && result.reason === 'ambiguous') return t('inventory.errors.ambiguousQuantity', { v: raw.trim() });
    return t('inventory.errors.invalidStock');
  }

  function validateForm(): FormErrors {
    const nextErrors: FormErrors = {};
    if (!name.trim()) {
      nextErrors.name = t('inventory.errors.missingName');
    }

    const parsedPrice = Number(price);
    if (price.trim() === '' || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      nextErrors.price = t('inventory.errors.invalidPrice');
    }

    const parsedStock = parseQuantityInput(stock);
    if (!parsedStock.ok) {
      nextErrors.stock = quantityErrorMessage(parsedStock, stock);
    }

    const parsedMinStock = parseQuantityInput(minStock);
    if (!parsedMinStock.ok) {
      nextErrors.minStock = quantityErrorMessage(parsedMinStock, minStock);
    }

    return nextErrors;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (isSaving || isUploadingImage || submitLock.current) return;

    const validationErrors = validateForm();
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      const firstId = validationErrors.name
        ? 'product-name'
        : validationErrors.price
          ? 'product-price'
          : validationErrors.stock
            ? 'product-stock'
            : 'product-min-stock';
      document.getElementById(firstId)?.focus();
      return;
    }

    setSubmitError(null);
    submitLock.current = true;
    setIsSaving(true);
    try {
      await addProduct({
        id: draftProductId,
        name: name.trim(),
        price: Number(price),
        stock: quantityOrZero(stock),
        minStock: quantityOrZero(minStock),
        unit: unit.trim() || undefined,
        category: category.trim() || undefined,
        barcode: barcode.trim() || undefined,
        imageUrl: imagePreviewUrl,
        imageStoragePath,
      });
      navigateTo('inventario');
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
        title={t('inventory.addTitle')}
        subtitle={t('inventory.formSubtitle')}
        onBack={() => navigateTo('inventario')}
        backLabel={t('common.back')}
      />

      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-6">
        {/* Compact Product Photo Uploader */}
        <section aria-labelledby="product-photo-heading">
          <div className="mb-2 flex items-center justify-between">
            <label
              id="product-photo-heading"
              className="text-[14px] font-semibold text-[#17191C]"
            >
              {t('inventory.productPhotoLabel')}
            </label>
            <span className="text-[12px] text-[#667085]">{t('common.optional')}</span>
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
            <div className="rounded-[14px] border border-[#E7E9ED] bg-white p-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <ProductImage
                  src={imagePreviewUrl}
                  alt={name.trim() || t('inventory.productPhotoLabel')}
                  className="h-28 w-28 sm:h-32 sm:w-32 shrink-0 rounded-[12px] border border-[#E7E9ED]"
                />
                <div className="flex-1 space-y-2">
                  <p className="text-[14px] font-medium text-[#17191C]">
                    {t('inventory.productPhotoLabel')}
                  </p>
                  <p className="text-[12px] leading-relaxed text-[#667085]">
                    {t('inventory.photoHint')}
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
                      className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-[#E7E9ED] bg-white px-3 text-[13px] font-medium text-[#C63237] whitespace-nowrap shrink-0 hover:bg-[#E5484D]/5 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('inventory.removePhotoBtn')}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex min-h-[152px] sm:min-h-[172px] flex-col items-center justify-center rounded-[14px] border border-dashed border-[#D0D5DD] bg-white px-5 py-5 text-center">
              <div className="mb-2.5 flex items-center justify-center">
                {isUploadingImage ? (
                  <div className="flex h-12 w-12 items-center justify-center rounded-[10px] bg-[#EAF3FF] text-[#2F80ED]">
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  </div>
                ) : (
                  <ProductImage
                    alt={t('inventory.productPhotoLabel')}
                    className="h-16 w-16 rounded-[12px] border border-[#E7E9ED]"
                  />
                )}
              </div>
              <p className="text-[14px] font-semibold text-[#17191C]">
                {t('inventory.uploadPhotoBtn')}
              </p>
              <p className="mt-0.5 text-[12px] text-[#667085]">{t('inventory.photoHint')}</p>

              <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5">
                <SecondaryButton
                  disabled={isUploadingImage}
                  onClick={() => galleryInputRef.current?.click()}
                  className="min-h-[38px] px-3.5 text-[13px]"
                >
                  <ImageIcon className="h-4 w-4 shrink-0 text-[#2F80ED]" aria-hidden="true" />
                  <span>{t('inventory.uploadPhotoBtn')}</span>
                </SecondaryButton>
              </div>
            </div>
          )}

          {imageError && (
            <p className="mt-2 text-[13px] font-medium text-[#C63237]">{imageError}</p>
          )}
        </section>

        {/* Product Form Fields */}
        <div className="rounded-[16px] border border-[#E7E9ED] bg-white p-4 sm:p-6 space-y-5">
          <div>
            <label
              htmlFor="product-name"
              className="block text-[14px] font-medium text-[#17191C]"
            >
              {t('inventory.productNameLabel')}
            </label>
            <input
              id="product-name"
              type="text"
              value={name}
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? 'product-name-error' : undefined}
              onChange={(e) => {
                setName(e.target.value);
                if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
              }}
              placeholder={t('inventory.productNamePlaceholder')}
              className={`mt-1.5 w-full min-h-[46px] rounded-[11px] border bg-white px-3.5 text-[15px] text-[#17191C] placeholder:text-[#7B8494] transition-colors focus:outline-none focus:ring-2 ${
                errors.name
                  ? 'border-[#E5484D] focus:ring-[#E5484D]/20'
                  : 'border-[#E7E9ED] focus:border-[#2F80ED] focus:ring-[#2F80ED]/15'
              }`}
            />
            {errors.name && (
              <p id="product-name-error" className="mt-1.5 text-[13px] text-[#C63237]">{errors.name}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="product-price"
                className="block text-[14px] font-medium text-[#17191C]"
              >
                {t('inventory.priceLabel')} ({currencyCode})
              </label>
              <input
                id="product-price"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={price}
                aria-invalid={Boolean(errors.price)}
                aria-describedby={errors.price ? 'product-price-error' : undefined}
                onChange={(e) => {
                  setPrice(e.target.value);
                  if (errors.price) setErrors((prev) => ({ ...prev, price: undefined }));
                }}
                placeholder="0.00"
                className={`mt-1.5 w-full min-h-[46px] rounded-[11px] border bg-white px-3.5 text-[15px] text-[#17191C] tabular-nums placeholder:text-[#7B8494] transition-colors focus:outline-none focus:ring-2 ${
                  errors.price
                    ? 'border-[#E5484D] focus:ring-[#E5484D]/20'
                    : 'border-[#E7E9ED] focus:border-[#2F80ED] focus:ring-[#2F80ED]/15'
                }`}
              />
              {errors.price && (
                <p id="product-price-error" className="mt-1.5 text-[13px] text-[#C63237]">{errors.price}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="product-stock"
                className="block text-[14px] font-medium text-[#17191C]"
              >
                {t('inventory.initialStockLabel')}
              </label>
              <input
                id="product-stock"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={stock}
                aria-invalid={Boolean(errors.stock)}
                aria-describedby={errors.stock ? 'product-stock-error' : undefined}
                onChange={(e) => {
                  setStock(e.target.value);
                  if (errors.stock) setErrors((prev) => ({ ...prev, stock: undefined }));
                }}
                placeholder="0"
                className={`mt-1.5 w-full min-h-[46px] rounded-[11px] border bg-white px-3.5 text-[15px] text-[#17191C] tabular-nums placeholder:text-[#7B8494] transition-colors focus:outline-none focus:ring-2 ${
                  errors.stock
                    ? 'border-[#E5484D] focus:ring-[#E5484D]/20'
                    : 'border-[#E7E9ED] focus:border-[#2F80ED] focus:ring-[#2F80ED]/15'
                }`}
              />
              {errors.stock && (
                <p id="product-stock-error" className="mt-1.5 text-[13px] text-[#C63237]">{errors.stock}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="product-min-stock"
                className="block text-[14px] font-medium text-[#17191C]"
              >
                {t('inventory.minStockInputLabel')}
              </label>
              <input
                id="product-min-stock"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={minStock}
                aria-invalid={Boolean(errors.minStock)}
                aria-describedby={errors.minStock ? 'product-min-stock-error' : undefined}
                onChange={(e) => {
                  setMinStock(e.target.value);
                  if (errors.minStock)
                    setErrors((prev) => ({ ...prev, minStock: undefined }));
                }}
                placeholder="5"
                className={`mt-1.5 w-full min-h-[46px] rounded-[11px] border bg-white px-3.5 text-[15px] text-[#17191C] tabular-nums placeholder:text-[#7B8494] transition-colors focus:outline-none focus:ring-2 ${
                  errors.minStock
                    ? 'border-[#E5484D] focus:ring-[#E5484D]/20'
                    : 'border-[#E7E9ED] focus:border-[#2F80ED] focus:ring-[#2F80ED]/15'
                }`}
              />
              {errors.minStock && (
                <p id="product-min-stock-error" className="mt-1.5 text-[13px] text-[#C63237]">{errors.minStock}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="product-unit"
                className="block text-[14px] font-medium text-[#17191C]"
              >
                {t('inventory.unitLabel')}
              </label>
              <input
                id="product-unit"
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder={t('inventory.unitPlaceholder')}
                className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-[#E7E9ED] bg-white px-3.5 text-[15px] text-[#17191C] placeholder:text-[#7B8494] transition-colors focus:border-[#2F80ED] focus:outline-none focus:ring-2 focus:ring-[#2F80ED]/15"
              />
            </div>

            <div>
              <label
                htmlFor="product-category"
                className="block text-[14px] font-medium text-[#17191C]"
              >
                {t('inventory.categoryLabel')}
              </label>
              <input
                id="product-category"
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder={t('inventory.categoryPlaceholder')}
                className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-[#E7E9ED] bg-white px-3.5 text-[15px] text-[#17191C] placeholder:text-[#7B8494] transition-colors focus:border-[#2F80ED] focus:outline-none focus:ring-2 focus:ring-[#2F80ED]/15"
              />
            </div>

            <div>
              <label
                htmlFor="product-barcode"
                className="block text-[14px] font-medium text-[#17191C]"
              >
                {t('inventory.barcodeLabel')}
              </label>
              <input
                id="product-barcode"
                type="text"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder={t('inventory.barcodePlaceholder')}
                className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-[#E7E9ED] bg-white px-3.5 text-[15px] text-[#17191C] placeholder:text-[#7B8494] transition-colors focus:border-[#2F80ED] focus:outline-none focus:ring-2 focus:ring-[#2F80ED]/15"
              />
            </div>
          </div>
        </div>

        {submitError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[12px] border border-[#E5484D]/25 bg-[#E5484D]/10 px-4 py-3 text-[14px] text-[#B42328]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        )}

        <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end">
          <SecondaryButton
            disabled={isSaving}
            onClick={() => navigateTo('inventario')}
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
            {isSaving ? t('common.saving') : t('inventory.saveProductBtn')}
          </PrimaryButton>
        </div>
      </form>
    </div>
  );
}
