import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Lock,
  Package,
  PackagePlus,
  Receipt,
  Scale,
  ShoppingBag,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  AIInsightCard,
  LoadingState,
  ProductImage,
  QuickAction,
  SecondaryButton,
  StatusBadge,
} from '../components/ui';
import { useMobileViewport } from '../hooks/useMobileViewport';
import { useCuadralo } from '../store/CuadraloContext';
import type { CustomDateRange, DashboardPeriod } from '../types/cuadralo';
import {
  formatBusinessDate,
  formatCountLabel,
  formatCurrency,
  formatCurrencyCompact,
  formatRelativeDateTime,
  getDateKeyInTimezone,
  getTimeGreeting,
} from '../utils/format';
import {
  addDaysToDateKey,
  buildRecentActivityFeed,
  computePaymentMethodBreakdown,
  computeRevenueVsExpensesSeries,
  computeTopProducts,
  computeTrendPercentage,
  filterExpensesByDateKeyBounds,
  filterSalesByDateKeyBounds,
  getDashboardPeriodBounds,
  type RevenueExpensesPoint,
} from '../utils/reports';

const PAYMENT_COLOR: Record<string, string> = {
  Efectivo: '#2F80ED',
  Transferencia: '#16A36A',
  Tarjeta: '#64748B',
};

function RevenueExpensesChart({
  points,
  compact,
}: {
  points: RevenueExpensesPoint[];
  compact: boolean;
}) {
  const { t } = useTranslation();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const hasAnyData = points.some((p) => p.revenue > 0 || p.expenses > 0);
  const maxVal = Math.max(
    ...points.map((p) => Math.max(p.revenue, p.expenses)),
    1
  );

  const activeIndex =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < points.length
      ? hoveredIdx
      : points.reduce(
          (bestIdx, p, idx, arr) =>
            p.revenue + p.expenses > arr[bestIdx].revenue + arr[bestIdx].expenses
              ? idx
              : bestIdx,
          0
        );

  const activePoint = points[activeIndex] ?? null;

  const width = 640;
  const height = 210;
  const padLeft = 10;
  const padRight = 10;
  const padTop = 14;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xForIndex = (idx: number) => {
    if (points.length <= 1) return padLeft + plotW / 2;
    return padLeft + (idx / (points.length - 1)) * plotW;
  };
  const yForValue = (val: number) =>
    padTop + plotH - Math.min(1, Math.max(0, val / maxVal)) * plotH;

  const buildPolyline = (accessor: (p: RevenueExpensesPoint) => number) =>
    points
      .map((p, idx) => `${xForIndex(idx).toFixed(1)},${yForValue(accessor(p)).toFixed(1)}`)
      .join(' ');

  const buildAreaPath = (accessor: (p: RevenueExpensesPoint) => number) => {
    if (points.length === 0) return '';
    const lineParts = points
      .map(
        (p, idx) =>
          `${idx === 0 ? 'M' : 'L'} ${xForIndex(idx).toFixed(1)} ${yForValue(accessor(p)).toFixed(1)}`
      )
      .join(' ');
    const lastX = xForIndex(points.length - 1).toFixed(1);
    const firstX = xForIndex(0).toFixed(1);
    const baseY = (padTop + plotH).toFixed(1);
    return `${lineParts} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`;
  };

  function handlePointerScrub(clientX: number, svgEl: SVGSVGElement) {
    if (points.length <= 1) {
      setHoveredIdx(0);
      return;
    }
    const rect = svgEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relX = ((clientX - rect.left) / rect.width) * width;
    const normalized = Math.min(1, Math.max(0, (relX - padLeft) / plotW));
    const idx = Math.round(normalized * (points.length - 1));
    setHoveredIdx(Math.min(points.length - 1, Math.max(0, idx)));
  }

  return (
    <section
      aria-label={t('dashboard.chartTitle')}
      className={`rounded-[16px] border border-[#E7E9ED] bg-white ${
        compact ? 'p-3.5 sm:p-4' : 'p-4 sm:p-5 md:p-6'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5 sm:gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] sm:text-[16px] font-semibold tracking-[-0.01em] text-[#17191C]">
            {t('dashboard.chartTitle')}
          </h2>
          <p className="mt-0.5 text-[12px] sm:text-[13px] text-[#667085]">
            {t('dashboard.chartSubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3.5 text-[12px] font-medium text-[#526075]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#2F80ED]" aria-hidden="true" />
            {t('dashboard.chartRevenue')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#EA580C]" aria-hidden="true" />
            {t('dashboard.chartExpenses')}
          </span>
        </div>
      </div>

      {!hasAnyData ? (
        <div className="py-5 sm:py-10 text-center">
          <p className="text-[13px] sm:text-[14px] font-medium text-[#667085]">
            {t('dashboard.chartNoData')}
          </p>
        </div>
      ) : (
        <>
          {activePoint && (
            <div className="mt-3 sm:mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-[10px] border border-[#F0F2F5] bg-[#FAFBFD] px-3 py-2 text-[12px] tabular-nums">
              <span className="font-semibold text-[#17191C]">
                {activePoint.label}
              </span>
              <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                <span className="text-[#2F80ED] font-semibold">
                  {t('dashboard.chartRevenue')}: {formatCurrency(activePoint.revenue)}
                </span>
                <span className="text-[#EA580C] font-semibold">
                  {t('dashboard.chartExpenses')}: {formatCurrency(activePoint.expenses)}
                </span>
              </div>
            </div>
          )}

          <div className="mt-2.5 sm:mt-3 flex gap-2.5">
            <div className="hidden sm:flex w-16 shrink-0 flex-col justify-between pb-7 pt-2 text-right text-[11px] font-medium text-[#667085] tabular-nums">
              <span>{formatCurrencyCompact(maxVal)}</span>
              <span>{formatCurrencyCompact(maxVal / 2)}</span>
              <span>{formatCurrencyCompact(0)}</span>
            </div>

            <div className="min-w-0 flex-1">
              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="w-full h-[168px] sm:h-[210px] overflow-visible select-none touch-pan-y"
                role="img"
                aria-label={t('dashboard.chartTitle')}
                onMouseLeave={() => setHoveredIdx(null)}
                onPointerDown={(e) => handlePointerScrub(e.clientX, e.currentTarget)}
                onPointerMove={(e) => {
                  if (e.buttons > 0 || e.pointerType === 'mouse') {
                    handlePointerScrub(e.clientX, e.currentTarget);
                  }
                }}
              >
                <defs>
                  <linearGradient id="cuadralo-rev-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2F80ED" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="#2F80ED" stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {[0, 0.5, 1].map((ratio) => {
                  const y = padTop + plotH * ratio;
                  return (
                    <line
                      key={ratio}
                      x1={padLeft}
                      x2={width - padRight}
                      y1={y}
                      y2={y}
                      stroke={ratio === 1 ? '#E7E9ED' : '#F0F2F5'}
                      strokeDasharray={ratio === 1 ? undefined : '4 4'}
                      strokeWidth="1"
                    />
                  );
                })}

                <path d={buildAreaPath((p) => p.revenue)} fill="url(#cuadralo-rev-grad)" />
                <polyline
                  fill="none"
                  stroke="#2F80ED"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={buildPolyline((p) => p.revenue)}
                />

                <polyline
                  fill="none"
                  stroke="#EA580C"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray="5 4"
                  points={buildPolyline((p) => p.expenses)}
                />

                {activePoint && (
                  <line
                    x1={xForIndex(activeIndex)}
                    x2={xForIndex(activeIndex)}
                    y1={padTop}
                    y2={padTop + plotH}
                    stroke="#D0D5DD"
                    strokeWidth="1"
                  />
                )}

                {activePoint && (
                  <>
                    <circle
                      cx={xForIndex(activeIndex)}
                      cy={yForValue(activePoint.revenue)}
                      r="4.5"
                      fill="#2F80ED"
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                    <circle
                      cx={xForIndex(activeIndex)}
                      cy={yForValue(activePoint.expenses)}
                      r="4"
                      fill="#EA580C"
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                  </>
                )}

                {points.map((p, idx) =>
                  p.shortLabel ? (
                    <text
                      key={p.key}
                      x={xForIndex(idx)}
                      y={height - 6}
                      textAnchor={
                        idx === 0
                          ? 'start'
                          : idx === points.length - 1
                            ? 'end'
                            : 'middle'
                      }
                      fontSize="11"
                      fill="#667085"
                    >
                      {p.shortLabel}
                    </text>
                  ) : null
                )}

                {points.map((p, idx) => {
                  const colW = plotW / Math.max(points.length, 1);
                  const cx = xForIndex(idx) - colW / 2;
                  return (
                    <rect
                      key={p.key}
                      x={Math.max(0, cx)}
                      y={padTop}
                      width={Math.max(colW, 8)}
                      height={plotH}
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onClick={() => setHoveredIdx(idx)}
                    />
                  );
                })}
              </svg>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

export function HomeScreen() {
  const { t } = useTranslation();
  const {
    isLoading,
    dataLoadError,
    currentBusiness,
    canViewFinancials,
    userLanguage,
    displayPreferences,
    products,
    sales,
    expenses,
    inventoryMovements,
    attentionProducts,
    unreadNotificationsCount,
    homeMobileTab,
    setHomeMobileTab,
    navigateTo,
    openAttentionInventory,
    openProductDetail,
    openExpenseDetail,
    aiMessages,
    isSendingAI,
    busyAIActionId,
    sendAIMessage,
    confirmAIAction,
    cancelAIAction,
    editAIAction,
    executeOwnerPinAIAction,
    selectAIImportMode,
    reviseAIImport,
    confirmAIImport,
    cancelAIImport,
    clearAIConversation,
  } = useCuadralo();

  const { viewportHeight, isKeyboardOpen } = useMobileViewport();
  const aiPanelWrapRef = useRef<HTMLDivElement | null>(null);
  const [mobileChatHeight, setMobileChatHeight] = useState<number | null>(null);

  const [showAllTopProducts, setShowAllTopProducts] = useState(false);
  const [showAllAttention, setShowAllAttention] = useState(false);
  const [showAllActivity, setShowAllActivity] = useState(false);

  const compact = displayPreferences.compactMode;
  const tz = currentBusiness?.timezone;
  const todayKey = getDateKeyInTimezone(new Date(), tz);

  const [period, setPeriod] = useState<DashboardPeriod>('hoy');
  const [customRange, setCustomRange] = useState<CustomDateRange>(() => ({
    startDate: addDaysToDateKey(todayKey, -6),
    endDate: todayKey,
  }));

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;

    function measureChatHeight() {
      if (window.innerWidth >= 1024 || homeMobileTab !== 'ai') {
        setMobileChatHeight(null);
        return;
      }
      const el = aiPanelWrapRef.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top;
      const bottomNav = document.getElementById('cuadralo-bottom-nav');
      const bottomNavHeight =
        !isKeyboardOpen && window.innerWidth < 768
          ? bottomNav?.getBoundingClientRect().height ?? 64
          : 0;
      const bottomPadding = window.innerWidth >= 768 ? 16 : 8;
      const available = Math.floor(
        viewportHeight - top - bottomNavHeight - bottomPadding
      );
      setMobileChatHeight(Math.max(300, available));
    }

    measureChatHeight();
    window.addEventListener('resize', measureChatHeight);
    return () => window.removeEventListener('resize', measureChatHeight);
  }, [homeMobileTab, viewportHeight, isKeyboardOpen]);

  const bounds = useMemo(
    () => getDashboardPeriodBounds(period, customRange, new Date(), tz),
    [period, customRange, tz]
  );

  const periodSales = useMemo(
    () =>
      canViewFinancials ? filterSalesByDateKeyBounds(sales, bounds.current, tz) : [],
    [canViewFinancials, sales, bounds.current, tz]
  );
  const previousSales = useMemo(
    () =>
      canViewFinancials ? filterSalesByDateKeyBounds(sales, bounds.previous, tz) : [],
    [canViewFinancials, sales, bounds.previous, tz]
  );

  const periodExpenses = useMemo(
    () =>
      canViewFinancials
        ? filterExpensesByDateKeyBounds(expenses, bounds.current, tz)
        : [],
    [canViewFinancials, expenses, bounds.current, tz]
  );
  const previousExpenses = useMemo(
    () =>
      canViewFinancials
        ? filterExpensesByDateKeyBounds(expenses, bounds.previous, tz)
        : [],
    [canViewFinancials, expenses, bounds.previous, tz]
  );

  const metrics = useMemo(() => {
    const currentRevenue = periodSales.reduce((acc, s) => acc + s.total, 0);
    const prevRevenue = previousSales.reduce((acc, s) => acc + s.total, 0);
    const currentExpensesTotal = periodExpenses.reduce((acc, e) => acc + e.amount, 0);
    const prevExpensesTotal = previousExpenses.reduce((acc, e) => acc + e.amount, 0);
    const salesCount = periodSales.length;
    const avgTicket = salesCount > 0 ? currentRevenue / salesCount : 0;
    const operatingBalance = currentRevenue - currentExpensesTotal;

    return {
      currentRevenue,
      revenueTrend: computeTrendPercentage(currentRevenue, prevRevenue),
      salesCount,
      avgTicket,
      currentExpensesTotal,
      expensesCount: periodExpenses.length,
      expensesTrend: computeTrendPercentage(currentExpensesTotal, prevExpensesTotal),
      operatingBalance,
    };
  }, [periodSales, previousSales, periodExpenses, previousExpenses]);

  const chartSeries = useMemo(
    () =>
      canViewFinancials
        ? computeRevenueVsExpensesSeries(
            periodSales,
            periodExpenses,
            bounds.current,
            period,
            tz
          )
        : [],
    [canViewFinancials, periodSales, periodExpenses, bounds.current, period, tz]
  );

  const paymentBreakdown = useMemo(
    () => (canViewFinancials ? computePaymentMethodBreakdown(periodSales) : []),
    [canViewFinancials, periodSales]
  );

  const topProducts = useMemo(
    () => (canViewFinancials ? computeTopProducts(periodSales).slice(0, 5) : []),
    [canViewFinancials, periodSales]
  );

  const recentActivity = useMemo(
    () =>
      buildRecentActivityFeed({
        sales,
        expenses,
        products,
        movements: inventoryMovements,
        includeFinancials: canViewFinancials,
        limit: 7,
      }),
    [sales, expenses, products, inventoryMovements, canViewFinancials]
  );

  const outOfStockCount = useMemo(
    () => attentionProducts.filter((p) => p.stock <= 0).length,
    [attentionProducts]
  );
  const lowStockCount = useMemo(
    () => attentionProducts.filter((p) => p.stock > 0 && p.stock <= p.minStock).length,
    [attentionProducts]
  );

  const businessName = currentBusiness?.name;
  const greetingPrefix = getTimeGreeting(new Date(), tz);
  const greetingTitle = businessName
    ? `${greetingPrefix}, ${businessName}`
    : greetingPrefix;
  const formattedDate = formatBusinessDate(new Date(), tz, userLanguage);

  const periodTabs: Array<{ id: DashboardPeriod; label: string }> = [
    { id: 'hoy', label: t('dashboard.periodToday') },
    { id: '7d', label: t('dashboard.period7d') },
    { id: '30d', label: t('dashboard.period30d') },
    { id: 'custom', label: t('dashboard.periodCustom') },
  ];

  const totalPaymentRevenue = paymentBreakdown.reduce((sum, item) => sum + item.total, 0);
  const donutRadius = 38;
  const donutCircumference = 2 * Math.PI * donutRadius;

  const isAnalyticsMobile = homeMobileTab === 'analytics';
  const isAiMobile = homeMobileTab === 'ai';

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 sm:px-5 md:px-8">
      {/* Mobile & Tablet Top Segmented Navigation (hidden on Desktop >= 1024px) */}
      <div className="sticky top-0 z-20 -mx-4 bg-[#F7F8FA]/95 px-4 pt-2.5 pb-2.5 backdrop-blur-md sm:-mx-5 sm:px-5 md:-mx-8 md:px-8 md:pt-4 md:pb-3 lg:hidden">
        <div
          role="tablist"
          aria-label={t('nav.home')}
          className="relative grid grid-cols-2 rounded-[12px] border border-[#E7E9ED] bg-white p-1"
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute bottom-1 top-1 w-[calc(50%-4px)] rounded-[9px] bg-[#2F80ED] transition-transform duration-200 ease-out ${
              isAiMobile ? 'translate-x-[calc(100%+2px)]' : 'translate-x-0'
            }`}
          />
          <button
            type="button"
            role="tab"
            aria-selected={isAnalyticsMobile}
            onClick={() => setHomeMobileTab('analytics')}
            className={`relative z-10 flex min-h-[40px] items-center justify-center gap-1.5 rounded-[9px] px-3 text-[13.5px] font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap ${
              isAnalyticsMobile
                ? 'text-white'
                : 'text-[#526075] hover:text-[#17191C]'
            }`}
          >
            <BarChart3 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('dashboard.tabAnalytics')}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={isAiMobile}
            onClick={() => setHomeMobileTab('ai')}
            className={`relative z-10 flex min-h-[40px] items-center justify-center gap-1.5 rounded-[9px] px-3 text-[13.5px] font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap ${
              isAiMobile ? 'text-white' : 'text-[#526075] hover:text-[#17191C]'
            }`}
          >
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('dashboard.tabAi')}</span>
          </button>
        </div>
      </div>

      {/* Header (shown in Analytics tab on mobile/tablet, always shown on desktop) */}
      <header
        className={`${
          isAiMobile ? 'hidden lg:flex' : 'flex'
        } flex-col gap-3 pt-1.5 pb-4 sm:gap-4 sm:pt-4 sm:pb-5 lg:pt-8 lg:pb-6`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[19px] min-[375px]:text-[21px] sm:text-[26px] lg:text-[28px] font-semibold leading-[1.2] tracking-[-0.02em] text-[#17191C] text-balance">
              {greetingTitle}
            </h1>
            <p className="mt-0.5 text-[12px] sm:text-[13.5px] capitalize text-[#667085]">
              {formattedDate}
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigateTo('notificaciones')}
            aria-label={
              unreadNotificationsCount > 0
                ? `${t('dashboard.notificationsLabel')} (${t('dashboard.unreadLabel', {
                    count: unreadNotificationsCount,
                  })})`
                : t('dashboard.notificationsLabel')
            }
            className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border border-[#E7E9ED] bg-white text-[#17191C] hover:border-[#D0D5DD] hover:bg-[#F9FAFB] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F80ED]/40"
          >
            <Bell className="h-[19px] w-[19px]" strokeWidth={1.85} aria-hidden="true" />
            {unreadNotificationsCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2F80ED] px-1 text-[10px] font-semibold leading-none text-white tabular-nums">
                {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
              </span>
            )}
          </button>
        </div>

        {/* Period Selector + Custom Date Inputs */}
        {canViewFinancials && (
          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div
              role="tablist"
              aria-label={t('reports.title')}
              className="flex w-full overflow-x-auto rounded-[11px] border border-[#E7E9ED] bg-white p-1 sm:inline-flex sm:w-auto"
            >
              {periodTabs.map((tab) => {
                const active = period === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPeriod(tab.id)}
                    className={`flex-1 sm:flex-initial whitespace-nowrap shrink-0 rounded-[8px] px-2.5 py-1.5 text-[12px] sm:px-3.5 sm:text-[13px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#2F80ED] text-white'
                        : 'text-[#526075] hover:bg-[#F7F8FA] hover:text-[#17191C]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {period === 'custom' && (
              <div className="grid grid-cols-2 gap-2 text-[12.5px] sm:flex sm:flex-wrap sm:items-center sm:text-[13px]">
                <label className="flex flex-col gap-1 text-[#526075] sm:flex-row sm:items-center sm:gap-1.5">
                  <span className="font-medium">{t('dashboard.fromDate')}</span>
                  <input
                    type="date"
                    value={customRange.startDate}
                    max={customRange.endDate || todayKey}
                    onChange={(e) =>
                      setCustomRange((prev) => ({
                        ...prev,
                        startDate: e.target.value,
                      }))
                    }
                    className="w-full min-h-[38px] rounded-[9px] border border-[#E7E9ED] bg-white px-2.5 py-1.5 text-[12.5px] sm:text-[13px] text-[#17191C] focus:border-[#2F80ED] focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[#526075] sm:flex-row sm:items-center sm:gap-1.5">
                  <span className="font-medium">{t('dashboard.toDate')}</span>
                  <input
                    type="date"
                    value={customRange.endDate}
                    min={customRange.startDate}
                    max={todayKey}
                    onChange={(e) =>
                      setCustomRange((prev) => ({
                        ...prev,
                        endDate: e.target.value,
                      }))
                    }
                    className="w-full min-h-[38px] rounded-[9px] border border-[#E7E9ED] bg-white px-2.5 py-1.5 text-[12.5px] sm:text-[13px] text-[#17191C] focus:border-[#2F80ED] focus:outline-none"
                  />
                </label>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Main Layout: Analytics Column + Cuadralo AI Column */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(410px,1fr)] xl:grid-cols-[minmax(0,1.2fr)_minmax(480px,1fr)] lg:items-start lg:gap-5">
        {/* Analytics Content */}
        <div
          className={`${
            isAiMobile ? 'hidden lg:flex' : 'flex'
          } min-w-0 flex-col gap-4 sm:gap-5 lg:gap-6`}
        >
          {/* 1. Financial KPIs: strict 2x2 on mobile/tablet/1024px, 1x4 on desktop xl */}
          {isLoading ? (
            <LoadingState variant="card" />
          ) : dataLoadError ? null : canViewFinancials ? (
            <section
              aria-label={t('reports.title')}
              className="order-1 grid grid-cols-2 gap-2.5 sm:gap-3.5 xl:grid-cols-4"
            >
              {/* Row 1 Col 1: Ingresos */}
              <div
                className={`rounded-[14px] sm:rounded-[16px] border border-[#E7E9ED] bg-white ${
                  compact ? 'p-3 sm:p-4' : 'p-3.5 sm:p-4 xl:p-4'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-[12px] font-semibold uppercase tracking-[0.04em] text-[#667085] truncate">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] bg-[#EAF3FF] text-[#2F80ED]">
                      <Wallet className="h-3 w-3" aria-hidden="true" />
                    </span>
                    <span className="truncate">{t('dashboard.kpiRevenue')}</span>
                  </span>
                  {metrics.revenueTrend !== null ? (
                    <span
                      className={`inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold tabular-nums ${
                        metrics.revenueTrend >= 0
                          ? 'text-[#16A36A]'
                          : 'text-[#E5484D]'
                      }`}
                    >
                      {metrics.revenueTrend >= 0 ? (
                        <TrendingUp className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <TrendingDown className="h-3 w-3" aria-hidden="true" />
                      )}
                      {metrics.revenueTrend >= 0 ? '+' : ''}
                      {metrics.revenueTrend}%
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 truncate text-[17px] min-[375px]:text-[19px] sm:text-[24px] xl:text-[21px] font-bold tracking-[-0.02em] text-[#17191C] tabular-nums">
                  {formatCurrency(metrics.currentRevenue)}
                </p>
                <p className="mt-0.5 break-words text-[11px] sm:text-[12px] text-[#667085]">
                  {metrics.revenueTrend !== null
                    ? t('dashboard.vsPriorPeriod')
                    : t('dashboard.noPriorComparison')}
                </p>
              </div>

              {/* Row 1 Col 2: Ventas */}
              <div
                className={`rounded-[14px] sm:rounded-[16px] border border-[#E7E9ED] bg-white ${
                  compact ? 'p-3 sm:p-4' : 'p-3.5 sm:p-4 xl:p-4'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] bg-[#F2F4F7] text-[#526075]">
                    <ShoppingBag className="h-3 w-3" aria-hidden="true" />
                  </span>
                  <span className="break-words text-[11px] sm:text-[12px] font-semibold uppercase tracking-[0.04em] text-[#667085]">
                    {t('dashboard.kpiSales')}
                  </span>
                </div>
                <p className="mt-2 text-[17px] min-[375px]:text-[19px] sm:text-[24px] xl:text-[21px] font-bold tracking-[-0.02em] text-[#17191C] tabular-nums">
                  {metrics.salesCount}
                </p>
                <p className="mt-0.5 break-words text-[11px] sm:text-[12px] text-[#667085] tabular-nums">
                  {t('dashboard.kpiAverageTicket', {
                    amount: formatCurrencyCompact(metrics.avgTicket),
                  })}
                </p>
              </div>

              {/* Row 2 Col 1: Gastos */}
              <div
                className={`rounded-[14px] sm:rounded-[16px] border border-[#E7E9ED] bg-white ${
                  compact ? 'p-3 sm:p-4' : 'p-3.5 sm:p-4 xl:p-4'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-[12px] font-semibold uppercase tracking-[0.04em] text-[#667085] truncate">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] bg-[#FFF4ED] text-[#EA580C]">
                      <Receipt className="h-3 w-3" aria-hidden="true" />
                    </span>
                    <span className="truncate">{t('dashboard.kpiExpenses')}</span>
                  </span>
                  {metrics.expensesTrend !== null ? (
                    <span
                      className={`inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold tabular-nums ${
                        metrics.expensesTrend <= 0
                          ? 'text-[#16A36A]'
                          : 'text-[#EA580C]'
                      }`}
                    >
                      {metrics.expensesTrend >= 0 ? '+' : ''}
                      {metrics.expensesTrend}%
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 truncate text-[17px] min-[375px]:text-[19px] sm:text-[24px] xl:text-[21px] font-bold tracking-[-0.02em] text-[#17191C] tabular-nums">
                  {formatCurrency(metrics.currentExpensesTotal)}
                </p>
                <p className="mt-0.5 break-words text-[11px] sm:text-[12px] text-[#667085] tabular-nums">
                  {t('dashboard.kpiExpensesCount', { count: metrics.expensesCount })}
                </p>
              </div>

              {/* Row 2 Col 2: Balance operativo */}
              <div
                className={`rounded-[14px] sm:rounded-[16px] border border-[#E7E9ED] bg-white ${
                  compact ? 'p-3 sm:p-4' : 'p-3.5 sm:p-4 xl:p-4'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] bg-[#EAF8F1] text-[#16A36A]">
                    <Scale className="h-3 w-3" aria-hidden="true" />
                  </span>
                  <span className="break-words text-[11px] sm:text-[12px] font-semibold uppercase tracking-[0.04em] text-[#667085]">
                    {t('dashboard.kpiOperatingBalance')}
                  </span>
                </div>
                <p
                  className={`mt-2 truncate text-[17px] min-[375px]:text-[19px] sm:text-[24px] xl:text-[21px] font-bold tracking-[-0.02em] tabular-nums ${
                    metrics.operatingBalance >= 0
                      ? 'text-[#17191C]'
                      : 'text-[#E5484D]'
                  }`}
                >
                  {formatCurrency(metrics.operatingBalance)}
                </p>
                <p className="mt-0.5 break-words text-[11px] sm:text-[12px] text-[#667085]">
                  {t('dashboard.kpiOperatingBalanceHint')}
                </p>
              </div>
            </section>
          ) : (
            <section
              aria-label={t('dashboard.restrictedTitle')}
              className="order-1 flex items-start gap-3.5 rounded-[16px] border border-[#E7E9ED] bg-white p-4 sm:p-5"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[#EAF3FF] text-[#2F80ED]">
                <Lock className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-[#17191C]">
                  {t('dashboard.restrictedTitle')}
                </h2>
                <p className="mt-1 text-[13px] leading-relaxed text-[#667085]">
                  {t('dashboard.restrictedDesc')}
                </p>
              </div>
            </section>
          )}

          {/* 2. Quick Actions (3 compact icon actions, never truncated on mobile) */}
          <section aria-labelledby="quick-actions-heading" className="order-2">
            <h2
              id="quick-actions-heading"
              className="mb-2 text-[11.5px] sm:text-[12px] font-semibold uppercase tracking-[0.05em] text-[#667085]"
            >
              {t('dashboard.quickActionsTitle')}
            </h2>

            <div
              className={`grid gap-2 sm:gap-3 ${
                canViewFinancials ? 'grid-cols-3' : 'grid-cols-2'
              }`}
            >
              <QuickAction
                mobileTile
                label={t('dashboard.quickNewSale')}
                priority="primary"
                icon={<ShoppingBag className="h-[18px] w-[18px]" />}
                trailing={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                onClick={() => navigateTo('ventas')}
              />
              <QuickAction
                mobileTile
                label={t('dashboard.quickAddProduct')}
                icon={<PackagePlus className="h-[18px] w-[18px]" />}
                onClick={() => navigateTo('agregar-producto')}
              />
              {canViewFinancials && (
                <QuickAction
                  mobileTile
                  label={t('dashboard.quickAddExpense')}
                  icon={<Receipt className="h-[18px] w-[18px]" />}
                  onClick={() => navigateTo('registrar-gasto')}
                />
              )}
            </div>
          </section>

          {/* 3. Business Performance Chart */}
          {canViewFinancials && !isLoading && !dataLoadError && (
            <div className="order-3">
              <RevenueExpensesChart points={chartSeries} compact={compact} />
            </div>
          )}

          {/* 4 (mobile) / 5 (desktop): Inventory Summary & Attention Items */}
          <section
            aria-labelledby="inventory-summary-heading"
            className={`order-4 lg:order-5 rounded-[16px] border border-[#E7E9ED] bg-white ${
              compact ? 'p-4' : 'p-4 sm:p-5'
            }`}
          >
            <div className="flex items-center justify-between gap-2.5">
              <h2
                id="inventory-summary-heading"
                className="text-[15px] sm:text-[16px] font-semibold tracking-[-0.01em] text-[#17191C]"
              >
                {t('dashboard.inventorySummaryTitle')}
              </h2>

              <SecondaryButton
                onClick={
                  attentionProducts.length > 0
                    ? openAttentionInventory
                    : () => navigateTo('inventario')
                }
                className="min-h-[36px] px-3 text-[12.5px] sm:text-[13px] whitespace-nowrap shrink-0"
              >
                {t('dashboard.goToInventory')}
              </SecondaryButton>
            </div>

            {/* 3 compact inventory indicators */}
            <div className="mt-3 grid grid-cols-3 gap-2 sm:gap-3 tabular-nums">
              <div className="rounded-[11px] border border-[#F0F2F5] bg-[#FAFBFD] px-2.5 py-2 sm:px-3 sm:py-2.5">
                <p className="break-words text-[11px] font-medium text-[#667085]">
                  {t('dashboard.inventoryTotal')}
                </p>
                <p className="mt-0.5 text-[16px] sm:text-[18px] font-bold text-[#17191C]">
                  {products.length}
                </p>
              </div>
              <div className="rounded-[11px] border border-[#F0F2F5] bg-[#FAFBFD] px-2.5 py-2 sm:px-3 sm:py-2.5">
                <p className="break-words text-[11px] font-medium text-[#667085]">
                  {t('dashboard.inventoryLow')}
                </p>
                <p className="mt-0.5 text-[16px] sm:text-[18px] font-bold text-[#B45309]">
                  {lowStockCount}
                </p>
              </div>
              <div className="rounded-[11px] border border-[#F0F2F5] bg-[#FAFBFD] px-2.5 py-2 sm:px-3 sm:py-2.5">
                <p className="break-words text-[11px] font-medium text-[#667085]">
                  {t('dashboard.inventoryOut')}
                </p>
                <p className="mt-0.5 text-[16px] sm:text-[18px] font-bold text-[#E5484D]">
                  {outOfStockCount}
                </p>
              </div>
            </div>

            {attentionProducts.length === 0 ? (
              <div className="mt-3 flex items-center gap-2 border-t border-[#F0F2F5] pt-3 text-[13px] text-[#17191C]">
                <span
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#16A36A]/12 text-[#16A36A]"
                  aria-hidden="true"
                >
                  <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
                </span>
                <span className="font-medium">{t('dashboard.inventoryHealthy')}</span>
              </div>
            ) : (
              <>
                <div className="mt-3 divide-y divide-[#F0F2F5] rounded-[12px] border border-[#E7E9ED]">
                  {attentionProducts.slice(0, 6).map((product, idx) => {
                    const isOut = product.stock <= 0;
                    const hiddenOnMobile = !showAllAttention && idx >= 3;
                    return (
                      <div
                        key={product.id}
                        onClick={() => openProductDetail(product.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openProductDetail(product.id);
                          }
                        }}
                        className={`${
                          hiddenOnMobile ? 'hidden md:flex' : 'flex'
                        } items-center justify-between gap-3 px-3.5 sm:px-4 ${
                          compact ? 'py-2' : 'py-2.5 sm:py-3'
                        } hover:bg-[#FAFBFD] transition-colors cursor-pointer`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                          <ProductImage
                            src={product.imageUrl}
                            alt={product.name}
                            className="h-9 w-9 sm:h-10 sm:w-10 shrink-0 rounded-[9px] border border-[#E7E9ED]"
                          />

                          <div className="min-w-0">
                            <p className="truncate text-[13.5px] sm:text-[14px] font-medium text-[#17191C]">
                              {product.name}
                            </p>
                            <p className="mt-0.5 text-[11.5px] sm:text-[12px] text-[#667085] tabular-nums">
                              {isOut
                                ? t('pos.outOfStock')
                                : formatCountLabel(
                                    product.stock,
                                    t('common.unitSingular'),
                                    t('common.unitPlural')
                                  )}
                            </p>
                          </div>
                        </div>

                        <StatusBadge
                          tone={isOut ? 'danger' : 'warning'}
                          label={
                            isOut ? t('dashboard.inventoryOut') : t('dashboard.inventoryLow')
                          }
                        />
                      </div>
                    );
                  })}
                </div>

                {attentionProducts.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setShowAllAttention((prev) => !prev)}
                    className="mt-2.5 flex min-h-[38px] w-full items-center justify-center gap-1 rounded-[10px] bg-[#F7F8FA] text-[12.5px] font-semibold text-[#2F80ED] whitespace-nowrap hover:bg-[#EAF3FF] transition-colors cursor-pointer md:hidden"
                  >
                    <span>
                      {showAllAttention ? t('dashboard.showLess') : t('dashboard.showMore')}
                    </span>
                    {showAllAttention ? (
                      <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                )}
              </>
            )}
          </section>

          {/* 5 (mobile) / 4 (desktop): Complementary Cards (Top Products & Payment Methods) */}
          {canViewFinancials && !isLoading && !dataLoadError && (
            <div className="order-5 lg:order-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:gap-6">
              {/* Top Products (first on mobile, second on md+ tablet/desktop) */}
              <section
                aria-label={t('dashboard.topProductsTitle')}
                className={`order-1 md:order-2 rounded-[16px] border border-[#E7E9ED] bg-white ${
                  compact ? 'p-4' : 'p-4 sm:p-5'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-[15px] font-semibold text-[#17191C]">
                      {t('dashboard.topProductsTitle')}
                    </h2>
                    <p className="mt-0.5 text-[12px] text-[#667085]">
                      {t('dashboard.topProductsSubtitle')}
                    </p>
                  </div>
                  <Package
                    className="h-4 w-4 shrink-0 text-[#667085]"
                    aria-hidden="true"
                  />
                </div>

                {topProducts.length === 0 ? (
                  <p className="py-4 sm:py-8 text-center text-[13px] text-[#667085]">
                    {t('dashboard.noTopProducts')}
                  </p>
                ) : (
                  <>
                    <div className="mt-3.5 divide-y divide-[#F0F2F5]">
                      {topProducts.map((item, idx) => {
                        const hiddenOnMobile = !showAllTopProducts && idx >= 3;
                        return (
                          <div
                            key={item.productId || item.productName}
                            className={`${
                              hiddenOnMobile ? 'hidden md:flex' : 'flex'
                            } items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0`}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-[#F7F8FA] text-[11px] font-semibold text-[#667085] tabular-nums">
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-[13px] font-medium text-[#17191C]">
                                  {item.productName}
                                </p>
                                <p className="text-[11px] text-[#667085] tabular-nums">
                                  {t('dashboard.unitsSold', { count: item.unitsSold })}
                                </p>
                              </div>
                            </div>
                            <span className="shrink-0 text-[13px] font-semibold text-[#17191C] tabular-nums">
                              {formatCurrencyCompact(item.revenue)}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {topProducts.length > 3 && (
                      <button
                        type="button"
                        onClick={() => setShowAllTopProducts((prev) => !prev)}
                        className="mt-2.5 flex min-h-[38px] w-full items-center justify-center gap-1 rounded-[10px] bg-[#F7F8FA] text-[12.5px] font-semibold text-[#2F80ED] whitespace-nowrap hover:bg-[#EAF3FF] transition-colors cursor-pointer md:hidden"
                      >
                        <span>
                          {showAllTopProducts
                            ? t('dashboard.showLess')
                            : t('dashboard.showMore')}
                        </span>
                        {showAllTopProducts ? (
                          <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </>
                )}
              </section>

              {/* Payment Methods Donut (second on mobile, first on md+ tablet/desktop) */}
              <section
                aria-label={t('dashboard.paymentMethodsTitle')}
                className={`order-2 md:order-1 rounded-[16px] border border-[#E7E9ED] bg-white ${
                  compact ? 'p-4' : 'p-4 sm:p-5'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-[15px] font-semibold text-[#17191C]">
                      {t('dashboard.paymentMethodsTitle')}
                    </h2>
                    <p className="mt-0.5 text-[12px] text-[#667085]">
                      {t('dashboard.paymentMethodsSubtitle')}
                    </p>
                  </div>
                  <CreditCard
                    className="h-4 w-4 shrink-0 text-[#667085]"
                    aria-hidden="true"
                  />
                </div>

                {totalPaymentRevenue <= 0 ? (
                  <p className="py-4 sm:py-8 text-center text-[13px] text-[#667085]">
                    {t('dashboard.paymentNoData')}
                  </p>
                ) : (
                  <div className="mt-4 grid min-w-0 grid-cols-1 items-center gap-4">
                    <div className="relative mx-auto h-28 w-28 shrink-0">
                      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                        <circle
                          cx="50"
                          cy="50"
                          r={donutRadius}
                          fill="transparent"
                          stroke="#F0F2F5"
                          strokeWidth="12"
                        />
                        {
                          paymentBreakdown.reduce<{
                            offset: number;
                            nodes: React.ReactNode[];
                          }>(
                            (acc, item) => {
                              const fraction =
                                totalPaymentRevenue > 0
                                  ? item.total / totalPaymentRevenue
                                  : 0;
                              const length = fraction * donutCircumference;
                              if (length > 0) {
                                acc.nodes.push(
                                  <circle
                                    key={item.method}
                                    cx="50"
                                    cy="50"
                                    r={donutRadius}
                                    fill="transparent"
                                    stroke={PAYMENT_COLOR[item.method] || '#2F80ED'}
                                    strokeWidth="12"
                                    strokeDasharray={`${length} ${donutCircumference}`}
                                    strokeDashoffset={-acc.offset}
                                  />
                                );
                              }
                              acc.offset += length;
                              return acc;
                            },
                            { offset: 0, nodes: [] }
                          ).nodes
                        }
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className="text-[15px] sm:text-[16px] font-bold text-[#17191C] tabular-nums">
                          {metrics.salesCount}
                        </span>
                        <span className="text-[10px] font-medium text-[#667085]">
                          {t('dashboard.kpiSales')}
                        </span>
                      </div>
                    </div>

                    <div className="w-full min-w-0 flex-1 space-y-2">
                      {paymentBreakdown.map((item) => (
                        <div
                          key={item.method}
                          className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 text-[13px]"
                        >
                          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor:
                                  PAYMENT_COLOR[item.method] || '#2F80ED',
                              }}
                              aria-hidden="true"
                            />
                            <span className="min-w-0 [overflow-wrap:anywhere] font-medium text-[#17191C]">
                              {t(`pos.methods.${item.method}`)}
                            </span>
                          </div>
                          <div className="min-w-0 text-right tabular-nums">
                            <span className="font-semibold text-[#17191C]">
                              {formatCurrencyCompact(item.total)}
                            </span>
                            <span className="block text-[11px] text-[#667085]">
                              {Math.round(item.percentage)}%
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* 6. Recent Activity Feed */}
          <section
            aria-label={t('dashboard.recentActivityTitle')}
            className={`order-6 rounded-[16px] border border-[#E7E9ED] bg-white ${
              compact ? 'p-4' : 'p-4 sm:p-5'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-[15px] sm:text-[16px] font-semibold tracking-[-0.01em] text-[#17191C]">
                  {t('dashboard.recentActivityTitle')}
                </h2>
                <p className="mt-0.5 text-[12px] text-[#667085]">
                  {t('dashboard.recentActivitySubtitle')}
                </p>
              </div>
              <Activity className="h-4 w-4 shrink-0 text-[#667085]" aria-hidden="true" />
            </div>

            {recentActivity.length === 0 ? (
              <p className="py-4 sm:py-8 text-center text-[13px] text-[#667085]">
                {t('dashboard.noRecentActivity')}
              </p>
            ) : (
              <>
                <div className="mt-3.5 divide-y divide-[#F0F2F5]">
                  {recentActivity.map((item, idx) => {
                    const hiddenOnMobile = !showAllActivity && idx >= 3;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (item.targetRoute === 'producto-detalle' && item.targetId) {
                            openProductDetail(item.targetId);
                          } else if (
                            item.targetRoute === 'gasto-detalle' &&
                            item.targetId
                          ) {
                            openExpenseDetail(item.targetId);
                          } else if (item.targetRoute) {
                            navigateTo(item.targetRoute);
                          }
                        }}
                        className={`${
                          hiddenOnMobile ? 'hidden md:flex' : 'flex'
                        } w-full items-center justify-between gap-3 text-left ${
                          compact ? 'py-2' : 'py-2.5 sm:py-3'
                        } hover:bg-[#FAFBFD] -mx-2 px-2 rounded-[10px] transition-colors cursor-pointer`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-[#17191C]">
                            {item.title}
                          </p>
                          <p className="mt-0.5 truncate text-[12px] text-[#667085]">
                            {item.subtitle} · {formatRelativeDateTime(item.createdAt, tz)}
                          </p>
                        </div>
                        {typeof item.amount === 'number' && (
                          <span
                            className={`shrink-0 text-[13px] font-semibold tabular-nums ${
                              item.amountTone === 'positive'
                                ? 'text-[#16A36A]'
                                : item.amountTone === 'negative'
                                  ? 'text-[#E5484D]'
                                  : 'text-[#17191C]'
                            }`}
                          >
                            {item.amountTone === 'negative' ? '−' : '+'}
                            {formatCurrencyCompact(item.amount)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {recentActivity.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setShowAllActivity((prev) => !prev)}
                    className="mt-2.5 flex min-h-[38px] w-full items-center justify-center gap-1 rounded-[10px] bg-[#F7F8FA] text-[12.5px] font-semibold text-[#2F80ED] whitespace-nowrap hover:bg-[#EAF3FF] transition-colors cursor-pointer md:hidden"
                  >
                    <span>
                      {showAllActivity ? t('dashboard.showLess') : t('dashboard.showMore')}
                    </span>
                    {showAllActivity ? (
                      <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                )}
              </>
            )}
          </section>
        </div>

        {/* Cuadralo AI Column (Full-height native chat tab on mobile/tablet, Sticky right panel on desktop) */}
        <div
          ref={aiPanelWrapRef}
          style={
            isAiMobile && mobileChatHeight !== null
              ? { height: `${mobileChatHeight}px` }
              : undefined
          }
          className={`${
            isAiMobile ? 'flex flex-col min-h-0' : 'hidden lg:block'
          } min-w-0 lg:sticky lg:top-6 lg:block lg:h-auto`}
        >
          <AIInsightCard
            messages={aiMessages}
            isSending={isSendingAI}
            busyActionId={busyAIActionId}
            onSendMessage={sendAIMessage}
            onConfirmAction={confirmAIAction}
            onCancelAction={cancelAIAction}
            onEditAction={editAIAction}
            onExecuteOwnerPinAction={executeOwnerPinAIAction}
            onSelectImportMode={selectAIImportMode}
            onReviseImport={reviseAIImport}
            onConfirmImport={confirmAIImport}
            onCancelImport={cancelAIImport}
            onClearConversation={clearAIConversation}
            mobileFullHeight={isAiMobile}
          />
        </div>
      </div>
    </div>
  );
}
