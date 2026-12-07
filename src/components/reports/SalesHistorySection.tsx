import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Eye,
  FilterX,
  History,
  Loader2,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  ReceiptText,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCuadralo } from '../../store/CuadraloContext';
import type {
  PaymentMethod,
  Sale,
  SaleAuditLog,
  SaleStatus,
} from '../../types/cuadralo';
import {
  formatCurrency,
  formatRelativeDateTime,
  getDateKeyInTimezone,
} from '../../utils/format';
import { PrimaryButton, ProductImage, SecondaryButton } from '../ui';

const PAYMENT_METHODS: PaymentMethod[] = ['Efectivo', 'Transferencia', 'Tarjeta'];

function formatSaleNumber(sale: Sale): string {
  if (typeof sale.saleNumber === 'number' && sale.saleNumber > 0) {
    return `#${String(sale.saleNumber).padStart(4, '0')}`;
  }
  return `#${sale.id.slice(0, 6).toUpperCase()}`;
}

function isSaleLocked(sale: Sale): boolean {
  return Boolean(sale.externalPaymentRef || sale.fiscalDocumentNumber);
}

interface EditLineItem {
  productId: string;
  productName: string;
  imageUrl?: string | null;
  quantity: number;
  unitPriceText: string;
}

export function SalesHistorySection() {
  const { t } = useTranslation();
  const {
    sales,
    products,
    teamMembers,
    currentBusiness,
    businessMembership,
    updateSale,
    voidSale,
    getSaleAuditLogs,
  } = useCuadralo();

  const timezone = currentBusiness?.timezone;
  const canManageSales =
    businessMembership?.role === 'owner' || businessMembership?.role === 'admin';

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [productFilter, setProductFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentMethod>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SaleStatus>('all');

  // Active row action menu & modals
  const [openMenuSaleId, setOpenMenuSaleId] = useState<string | null>(null);
  const [detailSale, setDetailSale] = useState<Sale | null>(null);
  const [editSale, setEditSale] = useState<Sale | null>(null);
  const [voidTargetSale, setVoidTargetSale] = useState<Sale | null>(null);

  // Close action dropdown on outside click
  useEffect(() => {
    if (!openMenuSaleId) return;
    const handlePointer = () => setOpenMenuSaleId(null);
    window.addEventListener('click', handlePointer);
    return () => window.removeEventListener('click', handlePointer);
  }, [openMenuSaleId]);

  const productImageById = useMemo(
    () => new Map(products.map((p) => [p.id, p.imageUrl ?? null])),
    [products]
  );

  const memberNameByUserId = useMemo(
    () => new Map(teamMembers.map((m) => [m.userId, m.displayName])),
    [teamMembers]
  );

  const resolveResponsibleName = (sale: Sale): string => {
    if (sale.createdByName && sale.createdByName.trim()) {
      return sale.createdByName.trim();
    }
    if (sale.createdBy && memberNameByUserId.has(sale.createdBy)) {
      return memberNameByUserId.get(sale.createdBy)!;
    }
    return t('reports.salesHistory.unknownUser');
  };

  // Distinct products present in sales or catalog for filter dropdown
  const filterProductOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      map.set(p.id, p.name);
    }
    for (const s of sales) {
      for (const item of s.items) {
        if (item.productId && !map.has(item.productId)) {
          map.set(item.productId, item.productName);
        }
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [products, sales]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      dateFrom ||
      dateTo ||
      productFilter !== 'all' ||
      paymentFilter !== 'all' ||
      statusFilter !== 'all'
  );

  const clearFilters = () => {
    setSearchQuery('');
    setDateFrom('');
    setDateTo('');
    setProductFilter('all');
    setPaymentFilter('all');
    setStatusFilter('all');
  };

  const filteredSales = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sales.filter((sale) => {
      const effectiveStatus: SaleStatus = sale.status ?? 'completed';
      if (statusFilter !== 'all' && effectiveStatus !== statusFilter) {
        return false;
      }
      if (paymentFilter !== 'all' && sale.paymentMethod !== paymentFilter) {
        return false;
      }
      if (
        productFilter !== 'all' &&
        !sale.items.some((item) => item.productId === productFilter)
      ) {
        return false;
      }
      if (dateFrom || dateTo) {
        const parsed = new Date(sale.createdAt);
        if (Number.isNaN(parsed.getTime())) return false;
        const saleDateKey = getDateKeyInTimezone(parsed, timezone);
        if (dateFrom && saleDateKey < dateFrom) return false;
        if (dateTo && saleDateKey > dateTo) return false;
      }
      if (q) {
        const numLabel = formatSaleNumber(sale).toLowerCase();
        const responsible = resolveResponsibleName(sale).toLowerCase();
        const productsText = sale.items
          .map((i) => i.productName.toLowerCase())
          .join(' ');
        const notesText = (sale.notes ?? '').toLowerCase();
        if (
          !numLabel.includes(q) &&
          !responsible.includes(q) &&
          !productsText.includes(q) &&
          !notesText.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [
    sales,
    searchQuery,
    dateFrom,
    dateTo,
    productFilter,
    paymentFilter,
    statusFilter,
    timezone,
    memberNameByUserId,
  ]);

  const renderStatusIndicator = (status: SaleStatus = 'completed') => {
    if (status === 'voided') {
      return (
        <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#B42318] whitespace-nowrap">
          <span className="h-1.5 w-1.5 rounded-full bg-[#E5484D]" aria-hidden="true" />
          <span>{t('reports.salesHistory.statusVoided')}</span>
        </span>
      );
    }
    if (status === 'edited') {
      return (
        <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#B45309] whitespace-nowrap">
          <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" aria-hidden="true" />
          <span>{t('reports.salesHistory.statusEdited')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#15803D] whitespace-nowrap">
        <span className="h-1.5 w-1.5 rounded-full bg-[#16A34A]" aria-hidden="true" />
        <span>{t('reports.salesHistory.statusCompleted')}</span>
      </span>
    );
  };

  return (
    <section
      aria-labelledby="sales-history-heading"
      className="overflow-hidden rounded-[16px] border border-[#E7E9ED] bg-white"
    >
      {/* Header */}
      <div className="flex flex-col gap-2 border-b border-[#F0F2F5] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2
              id="sales-history-heading"
              className="text-[16px] font-semibold text-[#17191C]"
            >
              {t('reports.salesHistory.title')}
            </h2>
            <span className="text-[12.5px] font-medium text-[#667085] tabular-nums">
              · {t('reports.salesHistory.countLabel', { count: filteredSales.length })}
            </span>
          </div>
          <p className="mt-0.5 text-[13px] text-[#667085]">
            {t('reports.salesHistory.subtitle')}
          </p>
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center justify-center gap-1.5 self-start sm:self-auto rounded-[9px] border border-[#E7E9ED] bg-[#FAFBFD] px-3 py-1.5 text-[12.5px] font-medium text-[#526075] hover:bg-[#F2F4F7] hover:text-[#17191C] transition-colors cursor-pointer whitespace-nowrap"
          >
            <FilterX className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t('reports.salesHistory.clearFilters')}</span>
          </button>
        )}
      </div>

      {/* Search & Filters Bar */}
      <div className="border-b border-[#F0F2F5] bg-[#FAFBFD] px-5 py-3.5">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
          {/* Search */}
          <div className="relative sm:col-span-2 lg:col-span-4">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('reports.salesHistory.searchPlaceholder')}
              aria-label={t('reports.salesHistory.searchPlaceholder')}
              className="h-[38px] w-full rounded-[9px] border border-[#DCE1E8] bg-white pl-9 pr-3 text-[13px] text-[#17191C] placeholder:text-[#98A2B3] focus:border-[#2F80ED] focus:outline-none"
            />
          </div>

          {/* Date From */}
          <div className="lg:col-span-2">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label={t('reports.salesHistory.filterFrom')}
              title={t('reports.salesHistory.filterFrom')}
              className="h-[38px] w-full rounded-[9px] border border-[#DCE1E8] bg-white px-2.5 text-[12.5px] text-[#17191C] tabular-nums focus:border-[#2F80ED] focus:outline-none"
            />
          </div>

          {/* Date To */}
          <div className="lg:col-span-2">
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label={t('reports.salesHistory.filterTo')}
              title={t('reports.salesHistory.filterTo')}
              className="h-[38px] w-full rounded-[9px] border border-[#DCE1E8] bg-white px-2.5 text-[12.5px] text-[#17191C] tabular-nums focus:border-[#2F80ED] focus:outline-none"
            />
          </div>

          {/* Product Filter */}
          <div className="lg:col-span-2">
            <select
              value={productFilter}
              onChange={(e) => setProductFilter(e.target.value)}
              aria-label={t('reports.salesHistory.filterProduct')}
              className="h-[38px] w-full rounded-[9px] border border-[#DCE1E8] bg-white px-2.5 text-[12.5px] text-[#17191C] focus:border-[#2F80ED] focus:outline-none"
            >
              <option value="all">{t('reports.salesHistory.allProducts')}</option>
              {filterProductOptions.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          {/* Payment + Status compact split */}
          <div className="grid grid-cols-2 gap-2 sm:col-span-2 lg:col-span-2">
            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value as 'all' | PaymentMethod)}
              aria-label={t('reports.salesHistory.filterPayment')}
              className="h-[38px] w-full rounded-[9px] border border-[#DCE1E8] bg-white px-2 text-[12.5px] text-[#17191C] focus:border-[#2F80ED] focus:outline-none"
            >
              <option value="all">{t('reports.salesHistory.allPayments')}</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {t(`pos.methods.${m}`, { defaultValue: m })}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | SaleStatus)}
              aria-label={t('reports.salesHistory.filterStatus')}
              className="h-[38px] w-full rounded-[9px] border border-[#DCE1E8] bg-white px-2 text-[12.5px] text-[#17191C] focus:border-[#2F80ED] focus:outline-none"
            >
              <option value="all">{t('reports.salesHistory.allStatuses')}</option>
              <option value="completed">{t('reports.salesHistory.statusCompleted')}</option>
              <option value="edited">{t('reports.salesHistory.statusEdited')}</option>
              <option value="voided">{t('reports.salesHistory.statusVoided')}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Empty States */}
      {sales.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <div
            className="mx-auto flex h-11 w-11 items-center justify-center rounded-[12px] bg-[#F7F8FA] text-[#667085]"
            aria-hidden="true"
          >
            <ReceiptText className="h-5 w-5" strokeWidth={1.8} />
          </div>
          <p className="mt-3 text-[14.5px] font-semibold text-[#17191C]">
            {t('reports.salesHistory.emptyTitle')}
          </p>
          <p className="mx-auto mt-1 max-w-sm text-[13px] text-[#667085]">
            {t('reports.salesHistory.emptyDesc')}
          </p>
        </div>
      ) : filteredSales.length === 0 ? (
        <div className="px-5 py-10 text-center">
          <p className="text-[14.5px] font-semibold text-[#17191C]">
            {t('reports.salesHistory.noMatchesTitle')}
          </p>
          <p className="mt-1 text-[13px] text-[#667085]">
            {t('reports.salesHistory.noMatchesDesc')}
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[#F0F2F5] bg-[#FAFBFD] text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#667085]">
                  <th className="py-3 pl-5 pr-3 whitespace-nowrap">
                    {t('reports.salesHistory.colNumber')}
                  </th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    {t('reports.salesHistory.colDate')}
                  </th>
                  <th className="px-3 py-3">{t('reports.salesHistory.colProducts')}</th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    {t('reports.salesHistory.colPayment')}
                  </th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">
                    {t('reports.salesHistory.colTotal')}
                  </th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    {t('reports.salesHistory.colUser')}
                  </th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    {t('reports.salesHistory.colStatus')}
                  </th>
                  <th className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                    {t('reports.salesHistory.colActions')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2F5] text-[13.5px]">
                {filteredSales.map((sale) => {
                  const status: SaleStatus = sale.status ?? 'completed';
                  const isVoided = status === 'voided';
                  const locked = isSaleLocked(sale);
                  const canMutate = canManageSales && !isVoided && !locked;
                  const firstItem = sale.items[0];
                  const firstImg =
                    firstItem?.imageUrl ??
                    (firstItem ? productImageById.get(firstItem.productId) : null);
                  const extraItemsCount = Math.max(0, sale.items.length - 1);

                  return (
                    <tr
                      key={sale.id}
                      onClick={() => {
                        setOpenMenuSaleId(null);
                        setDetailSale(sale);
                      }}
                      className={`cursor-pointer transition-colors hover:bg-[#FAFBFD] ${
                        isVoided ? 'bg-[#FCFDFE]/70' : ''
                      }`}
                    >
                      <td className="py-3.5 pl-5 pr-3 align-middle whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-[#17191C] tabular-nums">
                            {formatSaleNumber(sale)}
                          </span>
                          {locked && (
                            <span
                              title={t('reports.salesHistory.lockedTooltip')}
                              className="text-[#667085]"
                            >
                              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-middle text-[12.5px] text-[#526075] tabular-nums whitespace-nowrap">
                        {formatRelativeDateTime(sale.createdAt)}
                      </td>

                      <td className="max-w-[260px] px-3 py-3.5 align-middle">
                        <div className="flex items-center gap-2.5">
                          {firstItem && (
                            <ProductImage
                              src={firstImg}
                              alt={firstItem.productName}
                              className="h-8 w-8 shrink-0 rounded-[7px] border border-[#E7E9ED]"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-medium text-[#17191C]">
                              {firstItem
                                ? `${firstItem.productName} ×${firstItem.quantity}`
                                : `${sale.itemCount} ${t('common.units')}`}
                              {extraItemsCount > 0 ? ` +${extraItemsCount}` : ''}
                            </p>
                            <p className="text-[11.5px] text-[#667085] tabular-nums">
                              {sale.itemCount} {t('common.units')}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-middle text-[13px] text-[#526075] whitespace-nowrap">
                        {t(`pos.methods.${sale.paymentMethod}`, {
                          defaultValue: sale.paymentMethod,
                        })}
                      </td>

                      <td className="px-3 py-3.5 align-middle text-right whitespace-nowrap">
                        <span
                          className={`font-semibold tabular-nums ${
                            isVoided
                              ? 'text-[#98A2B3] line-through'
                              : 'text-[#17191C]'
                          }`}
                        >
                          {formatCurrency(sale.total)}
                        </span>
                        {(sale.discount ?? 0) > 0 && (
                          <p className="text-[11px] text-[#667085] tabular-nums">
                            −{formatCurrency(sale.discount ?? 0)}
                          </p>
                        )}
                      </td>

                      <td className="px-3 py-3.5 align-middle text-[13px] text-[#526075] whitespace-nowrap">
                        <span className="inline-block max-w-[140px] truncate">
                          {resolveResponsibleName(sale)}
                        </span>
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        {renderStatusIndicator(status)}
                      </td>

                      <td className="relative py-3.5 pl-3 pr-5 align-middle text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuSaleId((prev) =>
                              prev === sale.id ? null : sale.id
                            );
                          }}
                          aria-label={t('reports.salesHistory.colActions')}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-transparent text-[#526075] hover:border-[#E7E9ED] hover:bg-[#F7F8FA] hover:text-[#17191C] transition-colors cursor-pointer"
                        >
                          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                        </button>

                        {openMenuSaleId === sale.id && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-5 top-11 z-30 w-44 overflow-hidden rounded-[11px] border border-[#E7E9ED] bg-white py-1 shadow-[0_8px_24px_rgba(16,24,40,0.10)]"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuSaleId(null);
                                setDetailSale(sale);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] font-medium text-[#17191C] hover:bg-[#F7F8FA] cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5 text-[#526075]" aria-hidden="true" />
                              <span>{t('reports.salesHistory.actionViewDetails')}</span>
                            </button>

                            {canManageSales && (
                              <>
                                <button
                                  type="button"
                                  disabled={!canMutate}
                                  title={
                                    locked
                                      ? t('reports.salesHistory.lockedTooltip')
                                      : undefined
                                  }
                                  onClick={() => {
                                    setOpenMenuSaleId(null);
                                    setEditSale(sale);
                                  }}
                                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] font-medium text-[#17191C] hover:bg-[#F7F8FA] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                                >
                                  <Pencil
                                    className="h-3.5 w-3.5 text-[#526075]"
                                    aria-hidden="true"
                                  />
                                  <span>{t('reports.salesHistory.actionEdit')}</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={!canMutate}
                                  title={
                                    locked
                                      ? t('reports.salesHistory.lockedTooltip')
                                      : undefined
                                  }
                                  onClick={() => {
                                    setOpenMenuSaleId(null);
                                    setVoidTargetSale(sale);
                                  }}
                                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] font-medium text-[#C63237] hover:bg-[#FEF2F2] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                                >
                                  <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{t('reports.salesHistory.actionVoid')}</span>
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="divide-y divide-[#F0F2F5] md:hidden">
            {filteredSales.map((sale) => {
              const status: SaleStatus = sale.status ?? 'completed';
              const isVoided = status === 'voided';
              const locked = isSaleLocked(sale);
              const canMutate = canManageSales && !isVoided && !locked;
              const firstItem = sale.items[0];
              const firstImg =
                firstItem?.imageUrl ??
                (firstItem ? productImageById.get(firstItem.productId) : null);

              return (
                <div key={sale.id} className="space-y-2.5 px-4 py-4 cursor-pointer hover:bg-[#FAFBFD] transition-colors" onClick={() => setDetailSale(sale)}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-semibold text-[#17191C] tabular-nums">
                          {formatSaleNumber(sale)}
                        </span>
                        {renderStatusIndicator(status)}
                      </div>
                      <p className="mt-0.5 text-[12px] text-[#667085] tabular-nums">
                        {formatRelativeDateTime(sale.createdAt)} · {resolveResponsibleName(sale)}
                      </p>
                    </div>
                    <p
                      className={`shrink-0 text-[15px] font-bold tabular-nums ${
                        isVoided ? 'text-[#98A2B3] line-through' : 'text-[#17191C]'
                      }`}
                    >
                      {formatCurrency(sale.total)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 rounded-[10px] border border-[#F0F2F5] bg-[#FAFBFD] px-2.5 py-2">
                    {firstItem && (
                      <ProductImage
                        src={firstImg}
                        alt={firstItem.productName}
                        className="h-9 w-9 shrink-0 rounded-[8px] border border-[#E7E9ED]"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-[#17191C]">
                        {sale.items
                          .map((i) => `${i.productName} ×${i.quantity}`)
                          .join(', ')}
                      </p>
                      <p className="text-[11.5px] text-[#667085]">
                        {t(`pos.methods.${sale.paymentMethod}`, {
                          defaultValue: sale.paymentMethod,
                        })}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setDetailSale(sale)}
                      className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-[8px] border border-[#E7E9ED] bg-white px-2.5 text-[12px] font-medium text-[#17191C] hover:bg-[#F7F8FA] cursor-pointer whitespace-nowrap"
                    >
                      <Eye className="h-3.5 w-3.5 text-[#526075]" aria-hidden="true" />
                      <span>{t('reports.salesHistory.actionViewDetails')}</span>
                    </button>

                    {canManageSales && (
                      <>
                        <button
                          type="button"
                          disabled={!canMutate}
                          onClick={() => setEditSale(sale)}
                          className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-[8px] border border-[#E7E9ED] bg-white px-2.5 text-[12px] font-medium text-[#17191C] hover:bg-[#F7F8FA] disabled:opacity-45 cursor-pointer whitespace-nowrap"
                        >
                          <Pencil className="h-3.5 w-3.5 text-[#526075]" aria-hidden="true" />
                          <span>{t('reports.salesHistory.actionEdit')}</span>
                        </button>

                        <button
                          type="button"
                          disabled={!canMutate}
                          onClick={() => setVoidTargetSale(sale)}
                          className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-[8px] border border-[#E7E9ED] bg-white px-2.5 text-[12px] font-medium text-[#C63237] hover:bg-[#FEF2F2] disabled:opacity-45 cursor-pointer whitespace-nowrap"
                        >
                          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t('reports.salesHistory.actionVoid')}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Sale Details + Audit Trail Modal */}
      {detailSale && (
        <SaleDetailModal
          sale={sales.find((s) => s.id === detailSale.id) ?? detailSale}
          responsibleName={resolveResponsibleName(
            sales.find((s) => s.id === detailSale.id) ?? detailSale
          )}
          productImageById={productImageById}
          getSaleAuditLogs={getSaleAuditLogs}
          onClose={() => setDetailSale(null)}
          canManage={canManageSales}
          onRequestEdit={(s) => {
            setDetailSale(null);
            setEditSale(s);
          }}
          onRequestVoid={(s) => {
            setDetailSale(null);
            setVoidTargetSale(s);
          }}
        />
      )}

      {/* Edit Sale Modal */}
      {editSale && (
        <EditSaleModal
          sale={sales.find((s) => s.id === editSale.id) ?? editSale}
          products={products}
          updateSale={updateSale}
          onClose={() => setEditSale(null)}
        />
      )}

      {/* Void Sale Modal */}
      {voidTargetSale && (
        <VoidSaleModal
          sale={sales.find((s) => s.id === voidTargetSale.id) ?? voidTargetSale}
          voidSale={voidSale}
          onClose={() => setVoidTargetSale(null)}
        />
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Sale Detail & Audit Trail Modal                                            */
/* -------------------------------------------------------------------------- */

function SaleDetailModal({
  sale,
  responsibleName,
  productImageById,
  getSaleAuditLogs,
  onClose,
  canManage,
  onRequestEdit,
  onRequestVoid,
}: {
  sale: Sale;
  responsibleName: string;
  productImageById: Map<string, string | null>;
  getSaleAuditLogs: (saleId: string) => Promise<SaleAuditLog[]>;
  onClose: () => void;
  canManage: boolean;
  onRequestEdit: (sale: Sale) => void;
  onRequestVoid: (sale: Sale) => void;
}) {
  const { t } = useTranslation();
  const [auditLogs, setAuditLogs] = useState<SaleAuditLog[]>([]);
  const [isLoadingAudit, setIsLoadingAudit] = useState(true);

  const status: SaleStatus = sale.status ?? 'completed';
  const locked = isSaleLocked(sale);
  const canMutate = canManage && status !== 'voided' && !locked;

  useEffect(() => {
    let mounted = true;
    setIsLoadingAudit(true);
    void getSaleAuditLogs(sale.id)
      .then((logs) => {
        if (mounted) setAuditLogs(logs);
      })
      .finally(() => {
        if (mounted) setIsLoadingAudit(false);
      });
    return () => {
      mounted = false;
    };
  }, [sale.id, getSaleAuditLogs]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const subtotal =
    typeof sale.subtotal === 'number'
      ? sale.subtotal
      : sale.items.reduce((sum, i) => sum + i.lineTotal, 0);
  const discount = sale.discount ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#101828]/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sale-detail-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-[600px] flex-col overflow-hidden rounded-[16px] border border-[#E7E9ED] bg-white shadow-[0_20px_48px_rgba(16,24,40,0.18)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#F0F2F5] px-5 py-4">
          <div>
            <h3
              id="sale-detail-modal-title"
              className="text-[16px] font-semibold text-[#17191C]"
            >
              {t('reports.salesHistory.detailsTitle')} {formatSaleNumber(sale)}
            </h3>
            <p className="mt-0.5 text-[12.5px] text-[#667085] tabular-nums">
              {formatRelativeDateTime(sale.createdAt)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] text-[#667085] hover:bg-[#F2F4F7] hover:text-[#17191C] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {locked && (
            <div className="flex items-start gap-2.5 rounded-[10px] border border-[#F59E0B]/30 bg-[#FFFBEB] px-3 py-2.5 text-[12.5px] text-[#B45309]">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('reports.salesHistory.lockedNotice')}</span>
            </div>
          )}

          {/* Metadata grid */}
          <div className="grid grid-cols-2 gap-3 rounded-[12px] border border-[#F0F2F5] bg-[#FAFBFD] p-3.5 text-[13px]">
            <div>
              <p className="text-[11.5px] text-[#667085]">
                {t('reports.salesHistory.responsibleLabel')}
              </p>
              <p className="mt-0.5 font-medium text-[#17191C]">{responsibleName}</p>
            </div>
            <div>
              <p className="text-[11.5px] text-[#667085]">
                {t('reports.salesHistory.paymentLabel')}
              </p>
              <p className="mt-0.5 font-medium text-[#17191C]">
                {t(`pos.methods.${sale.paymentMethod}`, {
                  defaultValue: sale.paymentMethod,
                })}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-[#667085]">
                {t('reports.salesHistory.statusLabel')}
              </p>
              <p className="mt-0.5 font-medium text-[#17191C]">
                {status === 'voided'
                  ? t('reports.salesHistory.statusVoided')
                  : status === 'edited'
                    ? t('reports.salesHistory.statusEdited')
                    : t('reports.salesHistory.statusCompleted')}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-[#667085]">
                {t('reports.salesHistory.saleNumberLabel')}
              </p>
              <p className="mt-0.5 font-semibold text-[#17191C] tabular-nums">
                {formatSaleNumber(sale)}
              </p>
            </div>
          </div>

          {/* Items */}
          <div>
            <h4 className="mb-2 text-[12.5px] font-semibold uppercase tracking-[0.04em] text-[#667085]">
              {t('reports.salesHistory.itemsTitle')}
            </h4>
            <div className="divide-y divide-[#F0F2F5] rounded-[12px] border border-[#E7E9ED]">
              {sale.items.map((item) => (
                <div
                  key={item.id || `${item.productId}-${item.productName}`}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ProductImage
                      src={item.imageUrl ?? productImageById.get(item.productId)}
                      alt={item.productName}
                      className="h-9 w-9 shrink-0 rounded-[8px] border border-[#E7E9ED]"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-medium text-[#17191C]">
                        {item.productName}
                      </p>
                      <p className="text-[12px] text-[#667085] tabular-nums">
                        {item.quantity} × {formatCurrency(item.unitPrice)}
                      </p>
                    </div>
                  </div>
                  <p className="shrink-0 text-[13.5px] font-semibold text-[#17191C] tabular-nums">
                    {formatCurrency(item.lineTotal)}
                  </p>
                </div>
              ))}
            </div>

            {(sale.taxAmount??0)>0 && <div className="flex justify-between text-sm px-1 py-2"><span>{sale.taxName??t('financial.tax')} ({sale.taxRate??0}%){sale.taxInclusive?' · '+t('financial.included'):''}</span><span>{formatCurrency(sale.taxAmount??0)}</span></div>}
            {/* Totals */}
            <div className="mt-3 space-y-1.5 rounded-[12px] bg-[#FAFBFD] px-3.5 py-3 text-[13px]">
              <div className="flex items-center justify-between text-[#526075]">
                <span>{t('reports.salesHistory.subtotalLabel')}</span>
                <span className="tabular-nums">{formatCurrency(subtotal)}</span>
              </div>
              {discount > 0 && (
                <div className="flex items-center justify-between text-[#526075]">
                  <span>{t('reports.salesHistory.discountLabel')}</span>
                  <span className="tabular-nums">−{formatCurrency(discount)}</span>
                </div>
              )}
              <div className="flex items-center justify-between border-t border-[#E7E9ED] pt-2 text-[14.5px] font-bold text-[#17191C]">
                <span>{t('reports.salesHistory.totalLabel')}</span>
                <span className="tabular-nums">{formatCurrency(sale.total)}</span>
              </div>
            </div>
          </div>

          {sale.notes && (
            <div className="rounded-[10px] border border-[#E7E9ED] px-3.5 py-2.5 text-[13px]">
              <p className="text-[11.5px] font-medium text-[#667085]">
                {t('reports.salesHistory.notesLabel')}
              </p>
              <p className="mt-1 text-[#17191C]">{sale.notes}</p>
            </div>
          )}

          {sale.voidReason && (
            <div className="rounded-[10px] border border-[#E5484D]/25 bg-[#FEF2F2] px-3.5 py-2.5 text-[13px]">
              <p className="text-[11.5px] font-medium text-[#B42318]">
                {t('reports.salesHistory.voidReasonLabel')}
              </p>
              <p className="mt-1 text-[#7A271A]">{sale.voidReason}</p>
            </div>
          )}

          {/* Audit Trail */}
          <div>
            <div className="mb-2 flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-[#667085]" aria-hidden="true" />
              <h4 className="text-[12.5px] font-semibold uppercase tracking-[0.04em] text-[#667085]">
                {t('reports.salesHistory.auditTitle')}
              </h4>
            </div>

            {isLoadingAudit ? (
              <div className="flex items-center gap-2 py-3 text-[13px] text-[#667085]">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>{t('reports.salesHistory.auditLoading')}</span>
              </div>
            ) : auditLogs.length === 0 ? (
              <p className="text-[13px] text-[#667085]">
                {t('reports.salesHistory.auditEmpty')}
              </p>
            ) : (
              <ol className="space-y-2.5">
                {auditLogs.map((log) => {
                  const actionLabel =
                    log.actionType === 'voided'
                      ? t('reports.salesHistory.auditVoided')
                      : log.actionType === 'edited'
                        ? t('reports.salesHistory.auditEdited')
                        : t('reports.salesHistory.auditCreated');
                  const prevTotal =
                    typeof log.previousValues?.total === 'number'
                      ? Number(log.previousValues.total)
                      : null;
                  const nextTotal =
                    typeof log.newValues?.total === 'number'
                      ? Number(log.newValues.total)
                      : null;
                  const prevPay =
                    typeof log.previousValues?.paymentMethod === 'string'
                      ? log.previousValues.paymentMethod
                      : typeof log.previousValues?.payment_method === 'string'
                        ? log.previousValues.payment_method
                        : null;
                  const nextPay =
                    typeof log.newValues?.paymentMethod === 'string'
                      ? log.newValues.paymentMethod
                      : typeof log.newValues?.payment_method === 'string'
                        ? log.newValues.payment_method
                        : null;

                  return (
                    <li
                      key={log.id}
                      className="rounded-[10px] border border-[#E7E9ED] bg-[#FAFBFD] px-3.5 py-2.5 text-[12.5px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#17191C]">
                          {actionLabel}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11.5px] text-[#667085] tabular-nums">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {formatRelativeDateTime(log.changedAt)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12px] text-[#526075]">
                        {log.changedByName || t('reports.salesHistory.unknownUser')}
                      </p>

                      {log.actionType === 'edited' &&
                        prevTotal !== null &&
                        nextTotal !== null &&
                        prevTotal !== nextTotal && (
                          <p className="mt-1.5 text-[12px] text-[#526075] tabular-nums">
                            {t('reports.salesHistory.auditPreviousTotal')}:{' '}
                            <span className="font-medium text-[#17191C]">
                              {formatCurrency(prevTotal)}
                            </span>{' '}
                            → {t('reports.salesHistory.auditNewTotal')}:{' '}
                            <span className="font-semibold text-[#17191C]">
                              {formatCurrency(nextTotal)}
                            </span>
                          </p>
                        )}

                      {log.actionType === 'edited' &&
                        prevPay &&
                        nextPay &&
                        prevPay !== nextPay && (
                          <p className="mt-1 text-[12px] text-[#526075]">
                            {t('reports.salesHistory.auditPreviousPayment')}:{' '}
                            {t(`pos.methods.${prevPay}`, { defaultValue: prevPay })} →{' '}
                            {t(`pos.methods.${nextPay}`, { defaultValue: nextPay })}
                          </p>
                        )}

                      {log.reason && (
                        <p className="mt-1 text-[12px] text-[#667085]">
                          {t('reports.salesHistory.auditReasonLabel')}: {log.reason}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#F0F2F5] bg-[#FAFBFD] px-5 py-3">
          {canMutate && (
            <>
              <SecondaryButton onClick={() => onRequestVoid(sale)}>
                <Ban className="h-3.5 w-3.5 text-[#C63237]" aria-hidden="true" />
                <span className="text-[#C63237]">{t('reports.salesHistory.actionVoid')}</span>
              </SecondaryButton>
              <PrimaryButton onClick={() => onRequestEdit(sale)}>
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('reports.salesHistory.actionEdit')}</span>
              </PrimaryButton>
            </>
          )}
          {!canMutate && (
            <SecondaryButton onClick={onClose}>{t('common.close')}</SecondaryButton>
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Edit Sale Modal                                                            */
/* -------------------------------------------------------------------------- */

function EditSaleModal({
  sale,
  products,
  updateSale,
  onClose,
}: {
  sale: Sale;
  products: ReturnType<typeof useCuadralo>['products'];
  updateSale: ReturnType<typeof useCuadralo>['updateSale'];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const inFlightRef = useRef(false);

  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  // Original quantities per productId in this sale (needed for max available stock calculation)
  const originalQtyByProductId = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of sale.items) {
      map.set(item.productId, (map.get(item.productId) ?? 0) + item.quantity);
    }
    return map;
  }, [sale.items]);

  const [items, setItems] = useState<EditLineItem[]>(() =>
    sale.items.map((item) => ({
      productId: item.productId,
      productName: item.productName,
      imageUrl: item.imageUrl ?? productById.get(item.productId)?.imageUrl ?? null,
      quantity: item.quantity,
      unitPriceText: String(item.unitPrice),
    }))
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(sale.paymentMethod);
  const [discountText, setDiscountText] = useState(String(sale.discount ?? 0));
  const [notes, setNotes] = useState(sale.notes ?? '');
  const [reason, setReason] = useState('');
  const [selectedAddProductId, setSelectedAddProductId] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, isSaving]);

  const availableProductsToAdd = useMemo(() => {
    const existingIds = new Set(items.map((i) => i.productId));
    return products
      .filter((p) => !existingIds.has(p.id) && p.stock > 0)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, items]);

  const subtotal = useMemo(() => {
    return items.reduce((sum, item) => {
      const price = Number(item.unitPriceText);
      const safePrice = Number.isFinite(price) && price >= 0 ? price : 0;
      return sum + item.quantity * safePrice;
    }, 0);
  }, [items]);

  const parsedDiscount = Number(discountText);
  const safeDiscount =
    Number.isFinite(parsedDiscount) && parsedDiscount >= 0 ? parsedDiscount : 0;
  const computedTotal = Math.max(0, Number((subtotal - safeDiscount).toFixed(2)));

  const handleAddProduct = () => {
    if (!selectedAddProductId) return;
    const product = productById.get(selectedAddProductId);
    if (!product) return;
    setItems((prev) => [
      ...prev,
      {
        productId: product.id,
        productName: product.name,
        imageUrl: product.imageUrl ?? null,
        quantity: 1,
        unitPriceText: String(product.price),
      },
    ]);
    setSelectedAddProductId('');
    setErrorMsg(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || isSaving) return;

    if (items.length === 0) {
      setErrorMsg(t('reports.salesHistory.errEmptyItems'));
      return;
    }

    const normalizedItems = [];
    for (const item of items) {
      const qty = Math.trunc(Number(item.quantity));
      const price = Number(item.unitPriceText);
      if (!Number.isInteger(qty) || qty <= 0) {
        setErrorMsg(t('errors.invalidQuantity'));
        return;
      }
      if (!Number.isFinite(price) || price < 0) {
        setErrorMsg(t('errors.invalidPrice'));
        return;
      }
      normalizedItems.push({
        productId: item.productId,
        quantity: qty,
        unitPrice: Number(price.toFixed(2)),
      });
    }

    if (!Number.isFinite(parsedDiscount) || parsedDiscount < 0 || parsedDiscount > subtotal + 0.001) {
      setErrorMsg(t('reports.salesHistory.errInvalidDiscount'));
      return;
    }

    inFlightRef.current = true;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const result = await updateSale({
        saleId: sale.id,
        paymentMethod,
        items: normalizedItems,
        discount: Number(parsedDiscount.toFixed(2)),
        notes: notes.trim() || undefined,
        reason: reason.trim() || undefined,
      });

      if (!result.ok) {
        setErrorMsg(result.errorMessage || t('common.errorGeneric'));
        return;
      }
      onClose();
    } finally {
      inFlightRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#101828]/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-sale-modal-title"
      onClick={() => !isSaving && onClose()}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex max-h-[92vh] w-full max-w-[640px] flex-col overflow-hidden rounded-[16px] border border-[#E7E9ED] bg-white shadow-[0_20px_48px_rgba(16,24,40,0.18)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#F0F2F5] px-5 py-4">
          <div>
            <h3
              id="edit-sale-modal-title"
              className="text-[16px] font-semibold text-[#17191C]"
            >
              {t('reports.salesHistory.editTitle')} {formatSaleNumber(sale)}
            </h3>
            <p className="mt-0.5 text-[12.5px] text-[#667085]">
              {t('reports.salesHistory.editSubtitle')}
            </p>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            aria-label={t('common.close')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] text-[#667085] hover:bg-[#F2F4F7] hover:text-[#17191C] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-[10px] border border-[#E5484D]/30 bg-[#FEF2F2] px-3 py-2.5 text-[13px] text-[#B42318]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Editable Line Items */}
          <div className="space-y-2.5">
            {items.map((item, idx) => {
              const catalogProduct = productById.get(item.productId);
              const maxAllowed =
                (catalogProduct?.stock ?? 0) +
                (originalQtyByProductId.get(item.productId) ?? 0);
              const unitPriceNum = Number(item.unitPriceText);
              const lineTotal =
                item.quantity *
                (Number.isFinite(unitPriceNum) && unitPriceNum >= 0 ? unitPriceNum : 0);

              return (
                <div
                  key={item.productId}
                  className="rounded-[12px] border border-[#E7E9ED] bg-[#FAFBFD] p-3"
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ProductImage
                        src={item.imageUrl}
                        alt={item.productName}
                        className="h-9 w-9 shrink-0 rounded-[8px] border border-[#E7E9ED]"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-semibold text-[#17191C]">
                          {item.productName}
                        </p>
                        <p className="text-[11.5px] text-[#667085] tabular-nums">
                          {t('reports.salesHistory.availableStockHint', {
                            max: Math.max(1, maxAllowed),
                          })}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={items.length <= 1 || isSaving}
                      onClick={() =>
                        setItems((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={t('reports.salesHistory.removeItemLabel')}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[#667085] hover:bg-[#FEF2F2] hover:text-[#C63237] disabled:opacity-35 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="mt-2.5 grid grid-cols-3 items-end gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11.5px] font-medium text-[#526075]">
                        {t('inventory.quantityLabel')}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={Math.max(1, maxAllowed)}
                        required
                        value={item.quantity}
                        onChange={(e) => {
                          const next = Math.max(1, Math.trunc(Number(e.target.value) || 1));
                          setItems((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, quantity: next } : row
                            )
                          );
                        }}
                        className="h-[36px] w-full rounded-[8px] border border-[#D0D5DD] bg-white px-2.5 text-right text-[13px] font-medium text-[#17191C] tabular-nums focus:border-[#2F80ED] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[11.5px] font-medium text-[#526075]">
                        {t('ai.actionCard.unitPriceLabel')}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        required
                        value={item.unitPriceText}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setItems((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, unitPriceText: raw } : row
                            )
                          );
                        }}
                        className="h-[36px] w-full rounded-[8px] border border-[#D0D5DD] bg-white px-2.5 text-right text-[13px] font-medium text-[#17191C] tabular-nums focus:border-[#2F80ED] focus:outline-none"
                      />
                    </div>

                    <div className="pb-1.5 text-right">
                      <p className="text-[11px] text-[#667085]">
                        {t('reports.salesHistory.subtotalLabel')}
                      </p>
                      <p className="text-[13.5px] font-semibold text-[#17191C] tabular-nums">
                        {formatCurrency(lineTotal)}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add another product */}
          {availableProductsToAdd.length > 0 && (
            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-[#526075]">
                {t('reports.salesHistory.addProductLabel')}
              </label>
              <div className="flex items-center gap-2">
                <select
                  value={selectedAddProductId}
                  onChange={(e) => setSelectedAddProductId(e.target.value)}
                  className="h-[38px] flex-1 rounded-[9px] border border-[#D0D5DD] bg-white px-3 text-[13px] text-[#17191C] focus:border-[#2F80ED] focus:outline-none"
                >
                  <option value="">
                    {t('reports.salesHistory.addProductPlaceholder')}
                  </option>
                  {availableProductsToAdd.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {formatCurrency(p.price)} ({p.stock} {t('common.units')})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!selectedAddProductId || isSaving}
                  onClick={handleAddProduct}
                  className="inline-flex h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-[9px] border border-[#2F80ED] bg-[#EAF3FF] px-3 text-[13px] font-semibold text-[#1D64D8] hover:bg-[#DCEBFF] disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('reports.salesHistory.addProductBtn')}</span>
                </button>
              </div>
            </div>
          )}

          {/* Payment method & Discount */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <p className="mb-1.5 text-[12px] font-medium text-[#526075]">
                {t('pos.paymentMethodTitle')}
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {PAYMENT_METHODS.map((method) => {
                  const selected = paymentMethod === method;
                  return (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPaymentMethod(method)}
                      className={`h-[38px] rounded-[9px] border px-2 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        selected
                          ? 'border-[#2F80ED] bg-[#EAF3FF] text-[#1D64D8]'
                          : 'border-[#DCE1E8] bg-white text-[#526075] hover:bg-[#F7F8FA]'
                      }`}
                    >
                      {t(`pos.methods.${method}`)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-[#526075]">
                {t('reports.salesHistory.discountInputLabel')}
              </label>
              <input
                type="number"
                min={0}
                max={subtotal}
                step="0.01"
                value={discountText}
                onChange={(e) => setDiscountText(e.target.value)}
                className="h-[38px] w-full rounded-[9px] border border-[#D0D5DD] bg-white px-3 text-right text-[13.5px] font-medium text-[#17191C] tabular-nums focus:border-[#2F80ED] focus:outline-none"
              />
            </div>
          </div>

          {/* Notes & Audit reason */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#526075]">
                {t('reports.salesHistory.notesInputLabel')}{' '}
                <span className="text-[#98A2B3]">({t('common.optional')})</span>
              </label>
              <input
                type="text"
                maxLength={300}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('reports.salesHistory.notesPlaceholder')}
                className="h-[38px] w-full rounded-[9px] border border-[#D0D5DD] bg-white px-3 text-[13px] text-[#17191C] focus:border-[#2F80ED] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium text-[#526075]">
                {t('reports.salesHistory.reasonInputLabel')}{' '}
                <span className="text-[#98A2B3]">({t('common.optional')})</span>
              </label>
              <input
                type="text"
                maxLength={240}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('reports.salesHistory.reasonPlaceholder')}
                className="h-[38px] w-full rounded-[9px] border border-[#D0D5DD] bg-white px-3 text-[13px] text-[#17191C] focus:border-[#2F80ED] focus:outline-none"
              />
            </div>
          </div>

          {/* Live Summary */}
          <div className="space-y-1.5 rounded-[12px] border border-[#E7E9ED] bg-[#FAFBFD] px-4 py-3 text-[13px]">
            <div className="flex items-center justify-between text-[#526075]">
              <span>{t('reports.salesHistory.subtotalLabel')}</span>
              <span className="tabular-nums">{formatCurrency(subtotal)}</span>
            </div>
            {safeDiscount > 0 && (
              <div className="flex items-center justify-between text-[#526075]">
                <span>{t('reports.salesHistory.discountLabel')}</span>
                <span className="tabular-nums">−{formatCurrency(safeDiscount)}</span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-[#E7E9ED] pt-2 text-[15px] font-bold text-[#17191C]">
              <span>{t('reports.salesHistory.totalLabel')}</span>
              <span className="tabular-nums">{formatCurrency(computedTotal)}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#F0F2F5] bg-[#FAFBFD] px-5 py-3">
          <SecondaryButton type="button" disabled={isSaving} onClick={onClose}>
            {t('common.cancel')}
          </SecondaryButton>
          <PrimaryButton type="submit" disabled={isSaving}>
            {isSaving ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {isSaving
                ? t('reports.salesHistory.savingSale')
                : t('reports.salesHistory.saveSaleBtn')}
            </span>
          </PrimaryButton>
        </div>
      </form>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Void Sale Modal                                                            */
/* -------------------------------------------------------------------------- */

function VoidSaleModal({
  sale,
  voidSale,
  onClose,
}: {
  sale: Sale;
  voidSale: ReturnType<typeof useCuadralo>['voidSale'];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const inFlightRef = useRef(false);
  const [reason, setReason] = useState('');
  const [isVoiding, setIsVoiding] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isVoiding) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, isVoiding]);

  const handleConfirmVoid = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || isVoiding) return;

    inFlightRef.current = true;
    setIsVoiding(true);
    setErrorMsg(null);
    try {
      const result = await voidSale(sale.id, reason.trim() || undefined);
      if (!result.ok) {
        setErrorMsg(result.errorMessage || t('common.errorGeneric'));
        return;
      }
      onClose();
    } finally {
      inFlightRef.current = false;
      setIsVoiding(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#101828]/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="void-sale-modal-title"
      onClick={() => !isVoiding && onClose()}
    >
      <form
        onSubmit={(e) => void handleConfirmVoid(e)}
        className="w-full max-w-[480px] overflow-hidden rounded-[16px] border border-[#E7E9ED] bg-white shadow-[0_20px_48px_rgba(16,24,40,0.18)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#F0F2F5] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#FEF2F2] text-[#C63237]">
              <Ban className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <div>
              <h3
                id="void-sale-modal-title"
                className="text-[16px] font-semibold text-[#17191C]"
              >
                {t('reports.salesHistory.voidTitle')} {formatSaleNumber(sale)}
              </h3>
              <p className="text-[12.5px] font-medium text-[#667085] tabular-nums">
                {formatCurrency(sale.total)} ·{' '}
                {t(`pos.methods.${sale.paymentMethod}`, {
                  defaultValue: sale.paymentMethod,
                })}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isVoiding}
            onClick={onClose}
            aria-label={t('common.close')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] text-[#667085] hover:bg-[#F2F4F7] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-[10px] border border-[#E5484D]/30 bg-[#FEF2F2] px-3 py-2.5 text-[13px] text-[#B42318]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          <p className="text-[13.5px] leading-relaxed text-[#526075]">
            {t('reports.salesHistory.voidWarning')}
          </p>

          <div className="rounded-[11px] border border-[#E7E9ED] bg-[#FAFBFD] px-3.5 py-3">
            <p className="mb-2 text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#667085]">
              {t('reports.salesHistory.voidRestoreTitle')}
            </p>
            <ul className="space-y-1 text-[13px] text-[#17191C]">
              {sale.items.map((item) => (
                <li
                  key={item.id || item.productId}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="truncate">{item.productName}</span>
                  <span className="shrink-0 font-semibold text-[#15803D] tabular-nums">
                    +{item.quantity} {t('common.units')}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <label className="mb-1.5 block text-[12.5px] font-medium text-[#526075]">
              {t('reports.salesHistory.voidReasonInputLabel')}{' '}
              <span className="text-[#98A2B3]">({t('common.optional')})</span>
            </label>
            <input
              type="text"
              maxLength={240}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('reports.salesHistory.voidReasonPlaceholder')}
              className="h-[40px] w-full rounded-[9px] border border-[#D0D5DD] bg-white px-3 text-[13.5px] text-[#17191C] focus:border-[#2F80ED] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#F0F2F5] bg-[#FAFBFD] px-5 py-3">
          <SecondaryButton type="button" disabled={isVoiding} onClick={onClose}>
            {t('common.cancel')}
          </SecondaryButton>
          <button
            type="submit"
            disabled={isVoiding}
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-[10px] bg-[#C63237] px-4 text-[13.5px] font-semibold text-white hover:bg-[#A6262B] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            {isVoiding ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <Ban className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {isVoiding
                ? t('reports.salesHistory.voiding')
                : t('reports.salesHistory.voidConfirmBtn')}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}
