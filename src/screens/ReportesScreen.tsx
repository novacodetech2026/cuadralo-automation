import { useMemo, useState } from 'react';
import {
  Banknote,
  Building2,
  CreditCard,
  Download,
  Lock,
  Package,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  FeatureGate,
  PrimaryButton,
  SalesEvolutionChart,
  SecondaryButton,
} from '../components/ui';
import { SalesHistorySection } from '../components/reports/SalesHistorySection';
import { useCuadralo } from '../store/CuadraloContext';
import type { PaymentMethod } from '../types/cuadralo';
import {
  formatCountLabel,
  formatCurrency,
  getDateKeyInTimezone,
} from '../utils/format';
import {
  buildFinancialReportCsv,
  computePaymentMethodBreakdown,
  computePeriodFinancialSummary,
  computeSalesEvolution,
  computeTopProducts,
  downloadReportCsv,
  filterExpensesByPeriod,
  filterSalesByPeriod,
  getReportPeriods,
  isActiveSale,
} from '../utils/reports';

const PAYMENT_ICON: Record<PaymentMethod, typeof Banknote> = {
  Efectivo: Banknote,
  Transferencia: Building2,
  Tarjeta: CreditCard,
};

export function ReportesScreen() {
  const { t, i18n } = useTranslation();
  const {
    canViewFinancials,
    canUseFeature,
    businessMembership,
    openProfileSection,
    currentBusiness,
    sales,
    expenses,
    reportPeriod,
    setReportPeriod,
    navigateTo,
  } = useCuadralo();

  const canExportReport = canViewFinancials && canUseFeature('advanced_export');
  const canViewAdvancedReports =
    canViewFinancials && canUseFeature('advanced_reports');
  const isOwner = businessMembership?.role === 'owner';

  const [showAllProducts, setShowAllProducts] = useState(false);

  const periods = useMemo(() => getReportPeriods(), [i18n.language]);
  const activePeriodMeta =
    periods.find((p) => p.id === reportPeriod) ?? periods[0];

  const timezone = currentBusiness?.timezone;

  const reportData = useMemo(() => {
    const now = new Date();
    const periodSales = filterSalesByPeriod(sales, reportPeriod, now, timezone);
    const periodExpenses = filterExpensesByPeriod(expenses, reportPeriod, now, timezone);

    const summary = computePeriodFinancialSummary(
      sales,
      expenses,
      reportPeriod,
      now,
      timezone
    );
    const activeSales=periodSales.filter(isActiveSale);
    const taxTotal=activeSales.reduce((sum,s)=>sum+(s.taxAmount??0),0);
    const discountTotal=activeSales.reduce((sum,s)=>sum+(s.discount??0),0);
    const evolution = computeSalesEvolution(periodSales, reportPeriod, now, timezone);
    const topProducts = computeTopProducts(periodSales);
    const paymentBreakdown = computePaymentMethodBreakdown(periodSales);

    return {
      periodSales,
      taxTotal, discountTotal,
      periodExpenses,
      summary,
      evolution,
      topProducts,
      paymentBreakdown,
    };
  }, [sales, expenses, reportPeriod, timezone, i18n.language]);

  const handleExportReport = () => {
    if (!canExportReport) return;
    const businessName = currentBusiness?.name || 'Cuadralo';
    const currency = currentBusiness?.currency || 'DOP';
    const csv = buildFinancialReportCsv({
      businessName,
      period: reportPeriod,
      periodLabel: activePeriodMeta.label,
      currency,
      summary: reportData.summary,
      paymentBreakdown: reportData.paymentBreakdown,
      topProducts: reportData.topProducts,
      periodSales: reportData.periodSales,
      periodExpenses: reportData.periodExpenses,
      timezone,
      authorized: canViewFinancials,
    });
    const slug =
      businessName
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-+|-+$/g, '') || 'cuadralo';
    const dateKey = getDateKeyInTimezone(new Date(), timezone);
    downloadReportCsv(`cuadralo-reporte-${slug}-${reportPeriod}-${dateKey}.csv`, csv);
  };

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
            <PrimaryButton onClick={() => navigateTo('inicio')}>
              {t('pos.backHomeBtn')}
            </PrimaryButton>
          </div>
        </div>
      </div>
    );
  }

  const visibleTopProducts = showAllProducts
    ? reportData.topProducts
    : reportData.topProducts.slice(0, 5);
  const hasMoreProducts = reportData.topProducts.length > 5;

  const resultColorClass =
    reportData.summary.estimatedResult > 0
      ? 'text-[#128053]'
      : reportData.summary.estimatedResult < 0
        ? 'text-[#C63237]'
        : 'text-[#17191C]';

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-5 md:px-8">
      <header className="flex flex-col gap-4 pt-6 pb-5 sm:flex-row sm:items-center sm:justify-between md:pt-8 md:pb-6">
        <div className="min-w-0">
          <h1 className="text-[26px] md:text-[30px] font-semibold leading-[1.18] tracking-[-0.025em] text-[#17191C]">
            {t('reports.title')}
          </h1>
          <p className="mt-1 text-[14px] text-[#667085]">
            {t('reports.subtitle')}
          </p>
        </div>

        {canExportReport ? (
          <SecondaryButton
            onClick={handleExportReport}
            className="self-start sm:self-auto shrink-0"
          >
            <Download className="h-4 w-4 shrink-0 text-[#2F80ED]" aria-hidden="true" />
            <span>{t('reports.exportBtn')}</span>
          </SecondaryButton>
        ) : (
          <SecondaryButton
            onClick={() => {
              if (isOwner) openProfileSection('billing');
            }}
            disabled={!isOwner}
            title={t('subscription.gate.planRequiredTitle', { plan: 'Pro' })}
            className="self-start sm:self-auto shrink-0 opacity-85"
          >
            <Lock className="h-4 w-4 shrink-0 text-[#667085]" aria-hidden="true" />
            <span>{t('reports.exportBtn')}</span>
          </SecondaryButton>
        )}
      </header>

      <div className="mb-6">
        <div
          role="tablist"
          aria-label={t('reports.title')}
          className="grid w-full grid-cols-4 gap-1 rounded-[12px] bg-[#ECEEF2] p-1 sm:inline-grid sm:w-auto sm:min-w-[340px]"
        >
          {periods.map((period) => {
            const isSelected = reportPeriod === period.id;
            return (
              <button
                key={period.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setReportPeriod(period.id);
                  setShowAllProducts(false);
                }}
                className={`min-h-[38px] rounded-[9px] px-3 py-1.5 text-[13px] sm:text-[14px] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40 ${
                  isSelected
                    ? 'bg-white font-semibold text-[#17191C] shadow-xs'
                    : 'font-medium text-[#667085] hover:text-[#17191C]'
                }`}
              >
                {period.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-6">
        <section
          aria-label={t('reports.evolutionTitle')}
          className="overflow-hidden rounded-[16px] border border-[#E7E9ED] bg-white"
        >
          <div className="px-5 py-5 md:px-6 md:py-6">
            <div>
              <p className="text-[12px] font-medium text-[#667085]">
                {t('financial.charged')}
              </p>
              <p className="mt-1.5 text-[34px] sm:text-[40px] font-bold leading-[1.05] tracking-[-0.03em] text-[#17191C] tabular-nums">
                {formatCurrency(reportData.summary.salesTotal)}
              </p>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#F0F2F5] pt-4 sm:grid-cols-3">
              {[
                [t('financial.collected'), reportData.taxTotal],
                [t('financial.discounts'), reportData.discountTotal],
                [t('financial.net'), reportData.summary.salesTotal - reportData.taxTotal],
              ].map(([label, amount]) => (
                <div key={String(label)}>
                  <p className="text-[12px] font-medium text-[#667085]">{label}</p>
                  <p className="mt-1 text-[16px] sm:text-[17px] font-semibold text-[#17191C] tabular-nums">
                    {formatCurrency(Number(amount))}
                  </p>
                </div>
              ))}
            </div>
            <div className="mt-5 grid grid-cols-2 gap-4 border-t border-[#F0F2F5] pt-4 sm:grid-cols-4 sm:gap-6">
              <div>
                <p className="text-[12px] font-medium text-[#667085]">
                  {t('reports.expensesTitle')}
                </p>
                <p className="mt-1 text-[17px] sm:text-[19px] font-semibold text-[#17191C] tabular-nums">
                  {formatCurrency(reportData.summary.expensesTotal)}
                </p>
              </div>

              <div>
                <p className="text-[12px] font-medium text-[#667085]">
                  {t('reports.balanceTitle')}
                </p>
                <p
                  className={`mt-1 text-[17px] sm:text-[19px] font-semibold tabular-nums ${resultColorClass}`}
                >
                  {formatCurrency(reportData.summary.estimatedResult)}
                </p>
                <p className="mt-0.5 text-[11px] text-[#667085]">
                  {t('reports.balanceHint')}
                </p>
              </div>

              <div>
                <p className="text-[12px] font-medium text-[#667085]">
                  {t('dashboard.kpiSales')}
                </p>
                <p className="mt-1 text-[17px] sm:text-[19px] font-semibold text-[#17191C] tabular-nums">
                  {reportData.summary.salesCount}
                </p>
              </div>

              <div>
                <p className="text-[12px] font-medium text-[#667085]">
                  {t('reports.avgTicketTitle')}
                </p>
                <p className="mt-1 text-[17px] sm:text-[19px] font-semibold text-[#17191C] tabular-nums">
                  {formatCurrency(reportData.summary.averageTicket)}
                </p>
              </div>
            </div>
          </div>

          <div className="border-t border-[#F0F2F5]">
            <SalesEvolutionChart
              points={reportData.evolution}
              period={reportPeriod}
              granularityLabel={activePeriodMeta.granularityLabel}
            />
          </div>
        </section>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
          <section
            aria-labelledby="top-products-heading"
            className="overflow-hidden rounded-[16px] border border-[#E7E9ED] bg-white"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#F0F2F5] px-5 py-4">
              <h2
                id="top-products-heading"
                className="text-[16px] font-semibold text-[#17191C]"
              >
                {t('reports.topProductsTitle')}
              </h2>

              {hasMoreProducts && canViewAdvancedReports && (
                <button
                  type="button"
                  onClick={() => setShowAllProducts((prev) => !prev)}
                  className="rounded-[8px] px-2 py-1 text-[13px] font-medium text-[#2F80ED] hover:bg-[#EAF3FF]/60 hover:text-[#1D64D8] cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40"
                >
                  {showAllProducts ? t('dashboard.showLess') : t('common.viewAll')}
                </button>
              )}
            </div>

            {reportData.topProducts.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <div
                  className="mx-auto flex h-10 w-10 items-center justify-center rounded-[10px] bg-[#F7F8FA] text-[#667085]"
                  aria-hidden="true"
                >
                  <Package className="h-[18px] w-[18px]" strokeWidth={1.8} />
                </div>
                <p className="mt-3 text-[14px] font-medium text-[#17191C]">
                  {t('dashboard.noTopProducts')}
                </p>
              </div>
            ) : (
              <ol className="divide-y divide-[#F0F2F5]">
                {visibleTopProducts.map((item, idx) => (
                  <li
                    key={`${item.productId}-${item.productName}`}
                    className="flex items-center justify-between gap-3 px-5 py-3.5"
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <span className="w-5 shrink-0 text-[13px] font-semibold text-[#667085] tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[14px] sm:text-[15px] font-medium text-[#17191C]">
                          {item.productName}
                        </p>
                        <p className="mt-0.5 text-[12px] sm:text-[13px] text-[#667085] tabular-nums">
                          {formatCountLabel(
                            item.unitsSold,
                            t('common.unitSingular'),
                            t('common.unitPlural')
                          )}
                        </p>
                      </div>
                    </div>

                    <p className="shrink-0 text-[14px] sm:text-[15px] font-semibold text-[#17191C] tabular-nums">
                      {formatCurrency(item.revenue)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <FeatureGate
            feature="advanced_reports"
            requiredPlanLabel="Pro"
            title={t('subscription.gate.advancedReportsTitle')}
            description={t('subscription.gate.advancedReportsDesc')}
          >
            <section
              aria-labelledby="payment-methods-heading"
              className="overflow-hidden rounded-[16px] border border-[#E7E9ED] bg-white"
            >
              <div className="border-b border-[#F0F2F5] px-5 py-4">
                <h2
                  id="payment-methods-heading"
                  className="text-[16px] font-semibold text-[#17191C]"
                >
                  {t('reports.paymentTitle')}
                </h2>
              </div>

              <div className="divide-y divide-[#F0F2F5]">
                {reportData.paymentBreakdown.map((entry) => {
                  const Icon = PAYMENT_ICON[entry.method];
                  const barWidth =
                    entry.total > 0 ? Math.max(entry.percentage, 3) : 0;

                  return (
                    <div key={entry.method} className="px-5 py-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Icon
                            className="h-4 w-4 shrink-0 text-[#667085]"
                            strokeWidth={1.85}
                            aria-hidden="true"
                          />
                          <span className="text-[14px] sm:text-[15px] font-medium text-[#17191C]">
                            {t(`pos.methods.${entry.method}`, {
                              defaultValue: entry.method,
                            })}
                          </span>
                          {entry.count > 0 && (
                            <span className="text-[12px] text-[#667085] tabular-nums">
                              · {Math.round(entry.percentage)}%
                            </span>
                          )}
                        </div>

                        <span className="shrink-0 text-[14px] sm:text-[15px] font-semibold text-[#17191C] tabular-nums">
                          {formatCurrency(entry.total)}
                        </span>
                      </div>

                      <div
                        aria-hidden="true"
                        className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F0F2F5]"
                      >
                        <div
                          style={{ width: `${barWidth}%` }}
                          className="h-full rounded-full bg-[#2F80ED] transition-all duration-200"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </FeatureGate>
        </div>

        <SalesHistorySection />
      </div>
    </div>
  );
}
