import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { normalizeAccountLanguage } from '../i18n';
import {
  ArrowRight,
  BarChart3,
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  Lock,
  PackagePlus,
  Receipt,
  ShoppingBag,
  Sparkles,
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
  formatCurrencyCompact,
  formatRelativeDateTime,
  getDateKeyInTimezone,
  getTimeGreeting,
} from '../utils/format';
import {
  addDaysToDateKey,
  buildRecentActivityFeed,
  computePaymentMethodBreakdown,
  computePerformanceChartSeries,
  computePerformanceMetrics,
  computeTopProducts,
  filterExpensesByDateKeyBounds,
  filterPreviousExpensesForComparison,
  filterPreviousSalesForComparison,
  filterSalesByDateKeyBounds,
  getPerformanceComparisonWindow,
} from '../utils/reports';
import { PerformanceBar, PerformanceBarSkeleton } from '../components/dashboard/PerformanceBar';
import { PerformanceChart } from '../components/dashboard/PerformanceChart';

const PAYMENT_COLOR: Record<string, string> = {
  Efectivo: '#2F80ED',
  Transferencia: '#16A36A',
  Tarjeta: '#64748B',
};

export function HomeScreen() {
  const { t, i18n } = useTranslation();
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

  // Live minute-aligned clock: updates greeting ("Buenos días" / "Buenas tardes" /
  // "Buenas noches"), business date, and same-time-of-day comparison automatically
  // at exact minute boundaries and immediately when returning to an open tab.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    let intervalId: number | undefined;
    const syncNow = () => setNowMs(Date.now());
    const msUntilNextMinute = 60_000 - (Date.now() % 60_000) + 50;

    const timeoutId = window.setTimeout(() => {
      syncNow();
      intervalId = window.setInterval(syncNow, 60_000);
    }, msUntilNextMinute);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncNow();
      }
    };

    window.addEventListener('focus', syncNow);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearTimeout(timeoutId);
      if (intervalId !== undefined) window.clearInterval(intervalId);
      window.removeEventListener('focus', syncNow);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const nowDate = useMemo(() => new Date(nowMs), [nowMs]);
  const nowMinute = Math.floor(nowMs / 60_000);
  const todayKey = getDateKeyInTimezone(nowDate, tz);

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

  const comparisonWindow = useMemo(
    () => getPerformanceComparisonWindow(period, customRange, new Date(nowMinute * 60_000), tz),
    [period, customRange, tz, nowMinute]
  );
  const bounds = comparisonWindow;

  const periodSales = useMemo(
    () =>
      canViewFinancials ? filterSalesByDateKeyBounds(sales, bounds.current, tz) : [],
    [canViewFinancials, sales, bounds.current, tz]
  );
  const previousSales = useMemo(
    () =>
      canViewFinancials ? filterPreviousSalesForComparison(sales, comparisonWindow, tz) : [],
    [canViewFinancials, sales, comparisonWindow, tz]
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
        ? filterPreviousExpensesForComparison(expenses, comparisonWindow, tz)
        : [],
    [canViewFinancials, expenses, comparisonWindow, tz]
  );

  const metrics = useMemo(
    () =>
      computePerformanceMetrics({
        currentSales: periodSales,
        previousSales,
        currentExpenses: periodExpenses,
        previousExpenses,
      }),
    [periodSales, previousSales, periodExpenses, previousExpenses]
  );

  const chartSeries = useMemo(
    () =>
      computePerformanceChartSeries({
        sales: periodSales,
        expenses: periodExpenses,
        bounds: bounds.current,
        timezone: tz,
        now: new Date(nowMinute * 60_000),
      }),
    [periodSales, periodExpenses, bounds.current, tz, nowMinute]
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
  const activeLanguage = normalizeAccountLanguage(
    i18n.resolvedLanguage ?? i18n.language,
    userLanguage
  );
  const greetingPrefix = getTimeGreeting(nowDate, tz);
  const formattedDate = formatBusinessDate(nowDate, tz, activeLanguage);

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
      <div className="sticky top-0 z-20 -mx-4 bg-app-bg/95 px-4 pt-2 pb-2.5 backdrop-blur-md sm:-mx-5 sm:px-5 md:-mx-8 md:px-8 md:pt-4 md:pb-3 lg:hidden">
        <div
          role="tablist"
          aria-label={t('nav.home')}
          className="relative grid grid-cols-2 rounded-[12px] border border-border bg-surface-hover p-1"
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute bottom-1 left-1 top-1 w-[calc(50%-4px)] rounded-[9px] bg-surface shadow-xs transition-transform duration-200 ease-out ${
              isAiMobile ? 'translate-x-full' : 'translate-x-0'
            }`}
          />
          <button
            type="button"
            role="tab"
            aria-selected={isAnalyticsMobile}
            onClick={() => setHomeMobileTab('analytics')}
            className={`relative z-10 flex min-h-[40px] items-center justify-center gap-1.5 rounded-[9px] px-3 text-[13.5px] font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap ${
              isAnalyticsMobile
                ? 'text-primary-text'
                : 'text-text-secondary hover:text-text-primary'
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
              isAiMobile
                ? 'text-primary-text'
                : 'text-text-secondary hover:text-text-primary'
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
        } flex-col gap-3.5 pt-2 pb-4 sm:gap-4 sm:pt-5 sm:pb-5 lg:pt-8 lg:pb-6`}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[22px] sm:text-[26px] lg:text-[28px] font-semibold leading-[1.2] tracking-[-0.02em] text-text-primary">
              {businessName ? `${greetingPrefix}, ${businessName}` : greetingPrefix}
            </h1>
            <p className="mt-1 text-[13px] sm:text-[14px] text-text-secondary">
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
            className="relative flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-[12px] border border-border bg-surface text-text-primary hover:bg-surface-muted transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            <Bell className="h-[19px] w-[19px]" strokeWidth={1.85} aria-hidden="true" />
            {unreadNotificationsCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4.5 min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-white ring-2 ring-app-bg tabular-nums">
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
              className="flex w-full overflow-x-auto rounded-[12px] border border-border bg-surface p-1 sm:inline-flex sm:w-auto"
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
                    className={`flex-1 sm:flex-initial whitespace-nowrap shrink-0 rounded-[9px] px-3 py-1.5 text-[12.5px] sm:px-3.5 sm:text-[13px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${
                      active
                        ? 'bg-primary font-semibold text-white'
                        : 'font-medium text-text-secondary hover:bg-surface-muted hover:text-text-primary'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {period === 'custom' && (
              <div className="grid grid-cols-2 gap-2.5 text-[12.5px] sm:flex sm:flex-wrap sm:items-center sm:text-[13px]">
                <label className="flex flex-col gap-1 text-text-secondary sm:flex-row sm:items-center sm:gap-2">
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
                    className="w-full min-h-[38px] rounded-[10px] border border-border bg-surface px-2.5 py-1.5 text-[12.5px] sm:text-[13px] text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                  />
                </label>
                <label className="flex flex-col gap-1 text-text-secondary sm:flex-row sm:items-center sm:gap-2">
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
                    className="w-full min-h-[38px] rounded-[10px] border border-border bg-surface px-2.5 py-1.5 text-[12.5px] sm:text-[13px] text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                  />
                </label>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Main Layout: Analytics Column + Cuadralo AI Column */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.82fr)] xl:grid-cols-[minmax(0,1.2fr)_minmax(480px,1fr)] lg:items-start lg:gap-6">
        {/* Analytics Content */}
        <div
          className={`${
            isAiMobile ? 'hidden lg:flex' : 'flex'
          } min-w-0 flex-col gap-4 sm:gap-5 lg:gap-6`}
        >
          {/* 1. Financial KPIs: strict 2x2 across mobile and desktop; never show zero metrics when core reads fail */}
          {dataLoadError ? null : isLoading ? (
            canViewFinancials ? (
              <PerformanceBarSkeleton label={t('reports.title')} />
            ) : (
              <LoadingState variant="card" />
            )
          ) : canViewFinancials ? (
            <PerformanceBar
              ariaLabel={t('reports.title')}
              metrics={metrics}
              window={comparisonWindow}
              period={period}
            />
          ) : (
            <section
              aria-label={t('dashboard.restrictedTitle')}
              className="order-1 flex items-start gap-3.5 rounded-[16px] border border-border bg-surface p-4 sm:p-5"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-primary-text">
                <Lock className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-text-primary">
                  {t('dashboard.restrictedTitle')}
                </h2>
                <p className="mt-1 text-[13px] leading-relaxed text-text-secondary">
                  {t('dashboard.restrictedDesc')}
                </p>
              </div>
            </section>
          )}

          {/* 2. Quick Actions (3 compact icon actions, never truncated on mobile) */}
          <section aria-labelledby="quick-actions-heading" className="order-2 @container">
            <h2
              id="quick-actions-heading"
              className="mb-2.5 text-[13px] font-semibold text-text-secondary"
            >
              {t('dashboard.quickActionsTitle')}
            </h2>

            <div
              className={`grid gap-2.5 sm:gap-3 ${
                canViewFinancials ? 'grid-cols-3' : 'grid-cols-2'
              }`}
            >
              <QuickAction
                mobileTile
                label={t('dashboard.quickNewSale')}
                priority="primary"
                icon={<ShoppingBag className="h-[17px] w-[17px]" />}
                trailing={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                onClick={() => navigateTo('ventas')}
              />
              <QuickAction
                mobileTile
                label={t('dashboard.quickAddProduct')}
                icon={<PackagePlus className="h-[17px] w-[17px]" />}
                onClick={() => navigateTo('agregar-producto')}
              />
              {canViewFinancials && (
                <QuickAction
                  mobileTile
                  label={t('dashboard.quickAddExpense')}
                  icon={<Receipt className="h-[17px] w-[17px]" />}
                  onClick={() => navigateTo('registrar-gasto')}
                />
              )}
            </div>
          </section>

          {/* 3. Business Performance Chart */}
          {canViewFinancials && !isLoading && !dataLoadError && (
            <div className="order-3">
              <PerformanceChart series={chartSeries} compact={compact} />
            </div>
          )}

          {/* 4 (mobile) / 5 (desktop): Inventory Summary & Attention Items */}
          <section
            aria-labelledby="inventory-summary-heading"
            className={`order-4 lg:order-5 rounded-[16px] border border-border bg-surface ${
              compact ? 'p-4' : 'p-4 sm:p-5'
            }`}
          >
            <div className="flex items-center justify-between gap-2.5">
              <h2
                id="inventory-summary-heading"
                className="text-[15px] sm:text-[16px] font-semibold text-text-primary"
              >
                {t('dashboard.inventorySummaryTitle')}
              </h2>

              <SecondaryButton
                onClick={
                  attentionProducts.length > 0
                    ? openAttentionInventory
                    : () => navigateTo('inventario')
                }
                className="min-h-[34px] px-3 text-[12.5px] sm:text-[13px] whitespace-nowrap shrink-0"
              >
                {t('dashboard.goToInventory')}
              </SecondaryButton>
            </div>

            <div className="mt-3.5 grid grid-cols-3 gap-2.5 tabular-nums">
              <div className="rounded-[12px] border border-border bg-app-bg px-3 py-2.5 sm:px-3.5 sm:py-3">
                <p className="break-words text-[11.5px] font-medium text-text-secondary">
                  {t('dashboard.inventoryTotal')}
                </p>
                <p className="mt-0.5 text-[17px] sm:text-[19px] font-semibold text-text-primary">
                  {products.length}
                </p>
              </div>
              <div className="rounded-[12px] border border-border bg-app-bg px-3 py-2.5 sm:px-3.5 sm:py-3">
                <p className="break-words text-[11.5px] font-medium text-text-secondary">
                  {t('dashboard.inventoryLow')}
                </p>
                <p className="mt-0.5 text-[17px] sm:text-[19px] font-semibold text-warning-text">
                  {lowStockCount}
                </p>
              </div>
              <div className="rounded-[12px] border border-border bg-app-bg px-3 py-2.5 sm:px-3.5 sm:py-3">
                <p className="break-words text-[11.5px] font-medium text-text-secondary">
                  {t('dashboard.inventoryOut')}
                </p>
                <p className="mt-0.5 text-[17px] sm:text-[19px] font-semibold text-danger">
                  {outOfStockCount}
                </p>
              </div>
            </div>

            {attentionProducts.length === 0 ? (
              <div className="mt-3.5 flex items-center gap-2 border-t border-border pt-3 text-[13px] text-text-primary">
                <span
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success-soft text-success"
                  aria-hidden="true"
                >
                  <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
                </span>
                <span className="font-medium">{t('dashboard.inventoryHealthy')}</span>
              </div>
            ) : (
              <>
                <div className="mt-3.5 divide-y divide-border-subtle border-t border-border">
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
                        } -mx-2 items-center justify-between gap-3 rounded-[10px] px-2 ${
                          compact ? 'py-2' : 'py-2.5 sm:py-3'
                        } hover:bg-surface-muted transition-colors cursor-pointer`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                          <ProductImage
                            src={product.imageUrl}
                            alt={product.name}
                            className="h-9 w-9 sm:h-10 sm:w-10 shrink-0 rounded-[9px] border border-border"
                          />

                          <div className="min-w-0">
                            <p className="line-clamp-2 break-words text-[13.5px] sm:text-[14px] font-medium text-text-primary">
                              {product.name}
                            </p>
                            <p className="mt-0.5 text-[11.5px] sm:text-[12px] text-text-secondary tabular-nums">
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
                    className="mt-2.5 flex min-h-[38px] w-full items-center justify-center gap-1 rounded-[10px] bg-surface-muted text-[12.5px] font-semibold text-primary-text whitespace-nowrap hover:bg-primary-soft transition-colors cursor-pointer md:hidden"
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
          {canViewFinancials && !isLoading && (
            <div className="order-5 lg:order-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:gap-5">
              {/* Top Products (first on mobile, second on md+ tablet/desktop) */}
              <section
                aria-label={t('dashboard.topProductsTitle')}
                className={`order-1 md:order-2 rounded-[16px] border border-border bg-surface ${
                  compact ? 'p-4' : 'p-4 sm:p-5'
                }`}
              >
                <h2 className="text-[15px] font-semibold text-text-primary">
                  {t('dashboard.topProductsTitle')}
                </h2>
                <p className="mt-0.5 text-[12px] text-text-secondary">
                  {t('dashboard.topProductsSubtitle')}
                </p>

                {topProducts.length === 0 ? (
                  <p className="py-6 sm:py-8 text-center text-[13px] text-text-secondary">
                    {t('dashboard.noTopProducts')}
                  </p>
                ) : (
                  <>
                    <div className="mt-3.5 divide-y divide-border-subtle">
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
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-surface-hover text-[11px] font-semibold text-text-secondary tabular-nums">
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <p className="line-clamp-2 break-words text-[13px] font-medium text-text-primary">
                                  {item.productName}
                                </p>
                                <p className="text-[11.5px] text-text-secondary tabular-nums">
                                  {t('dashboard.unitsSold', { count: item.unitsSold })}
                                </p>
                              </div>
                            </div>
                            <span className="shrink-0 text-[13px] font-semibold text-text-primary tabular-nums">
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
                        className="mt-2.5 flex min-h-[38px] w-full items-center justify-center gap-1 rounded-[10px] bg-surface-muted text-[12.5px] font-semibold text-primary-text whitespace-nowrap hover:bg-primary-soft transition-colors cursor-pointer md:hidden"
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
                className={`order-2 md:order-1 rounded-[16px] border border-border bg-surface ${
                  compact ? 'p-4' : 'p-4 sm:p-5'
                }`}
              >
                <h2 className="text-[15px] font-semibold text-text-primary">
                  {t('dashboard.paymentMethodsTitle')}
                </h2>
                <p className="mt-0.5 text-[12px] text-text-secondary">
                  {t('dashboard.paymentMethodsSubtitle')}
                </p>

                {totalPaymentRevenue <= 0 ? (
                  <p className="py-6 sm:py-8 text-center text-[13px] text-text-secondary">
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
                          stroke="#EEF0F3"
                          strokeWidth="11"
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
                                    strokeWidth="11"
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
                        <span className="text-[16px] font-semibold text-text-primary tabular-nums">
                          {metrics.salesCount}
                        </span>
                        <span className="text-[10.5px] font-medium text-text-secondary">
                          {t('dashboard.kpiSales')}
                        </span>
                      </div>
                    </div>

                    <div className="w-full min-w-0 flex-1 space-y-2.5">
                      {paymentBreakdown.map((item) => (
                        <div
                          key={item.method}
                          className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 text-[13px]"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor:
                                  PAYMENT_COLOR[item.method] || '#2F80ED',
                              }}
                              aria-hidden="true"
                            />
                            <span className="min-w-0 break-words font-medium text-text-primary">
                              {t(`pos.methods.${item.method}`)}
                            </span>
                          </div>
                          <div className="flex items-baseline gap-2 text-right tabular-nums">
                            <span className="font-semibold text-text-primary">
                              {formatCurrencyCompact(item.total)}
                            </span>
                            <span className="text-[11.5px] text-text-secondary">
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
            className={`order-6 rounded-[16px] border border-border bg-surface ${
              compact ? 'p-4' : 'p-4 sm:p-5'
            }`}
          >
            <h2 className="text-[15px] sm:text-[16px] font-semibold text-text-primary">
              {t('dashboard.recentActivityTitle')}
            </h2>
            <p className="mt-0.5 text-[12px] text-text-secondary">
              {t('dashboard.recentActivitySubtitle')}
            </p>

            {recentActivity.length === 0 ? (
              <p className="py-6 sm:py-8 text-center text-[13px] text-text-secondary">
                {t('dashboard.noRecentActivity')}
              </p>
            ) : (
              <>
                <div className="mt-3.5 divide-y divide-border-subtle">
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
                        } hover:bg-surface-muted -mx-2 px-2 rounded-[10px] transition-colors cursor-pointer`}
                      >
                        <div className="min-w-0">
                          <p className="line-clamp-2 break-words text-[13.5px] font-medium text-text-primary">
                            {item.title}
                          </p>
                          <p className="mt-0.5 break-words text-[12px] text-text-secondary">
                            {item.subtitle} · {formatRelativeDateTime(item.createdAt, tz)}
                          </p>
                        </div>
                        {typeof item.amount === 'number' && (
                          <span
                            className={`shrink-0 text-[13px] font-semibold tabular-nums ${
                              item.amountTone === 'positive'
                                ? 'text-success'
                                : item.amountTone === 'negative'
                                  ? 'text-danger'
                                  : 'text-text-primary'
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
                    className="mt-2.5 flex min-h-[38px] w-full items-center justify-center gap-1 rounded-[10px] bg-surface-muted text-[12.5px] font-semibold text-primary-text whitespace-nowrap hover:bg-primary-soft transition-colors cursor-pointer md:hidden"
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
