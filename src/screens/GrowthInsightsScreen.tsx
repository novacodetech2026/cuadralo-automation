import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  Clock,
  DollarSign,
  Lock,
  Package,
  Receipt,
  RefreshCw,
  RotateCcw,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { growthInsightsRepository } from '../repositories';
import { useCuadralo } from '../store/CuadraloContext';
import type {
  GrowthInsight,
  GrowthInsightCategory,
  GrowthInsightPriority,
  GrowthInsightStatus,
} from '../types/cuadralo';
import {
  formatCurrencyCompact,
  formatRelativeDateTime,
} from '../utils/format';
import { analyzeBusinessGrowthOpportunities } from '../utils/growthInsightsEngine';
import { roundMoney } from '../utils/quantity';

type CategoryFilter = 'all' | GrowthInsightCategory;
type ViewTab = 'active' | 'history';

const CACHE_WINDOW_MS = 12 * 60 * 60 * 1000;

function getCategoryIcon(category: GrowthInsightCategory) {
  switch (category) {
    case 'sales':
      return TrendingUp;
    case 'inventory':
      return Package;
    case 'profitability':
      return BarChart3;
    case 'expenses':
      return Receipt;
  }
}

function getPriorityTone(priority: GrowthInsightPriority): string {
  switch (priority) {
    case 'high':
      return 'text-danger-text';
    case 'medium':
      return 'text-warning-text';
    case 'low':
      return 'text-text-muted';
  }
}

export function GrowthInsightsScreen() {
  const { t } = useTranslation();
  const {
    currentBusiness,
    canViewFinancials,
    isSubscriptionReadOnly,
    isBusinessDataLoading,
    userLanguage,
    products,
    sales,
    expenses,
    inventoryMovements,
    navigateTo,
    openProfileSection,
    exploreInsightWithAI,
    showFeedback,
  } = useCuadralo();

  const [insights, setInsights] = useState<GrowthInsight[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastGeneratedAt, setLastGeneratedAt] = useState<string | null>(null);
  const [aiEnriched, setAiEnriched] = useState(false);
  const [busyInsightId, setBusyInsightId] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<ViewTab>('active');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');

  const currency = currentBusiness?.currency || 'DOP';
  const timezone =
    currentBusiness?.timezone ||
    Intl.DateTimeFormat().resolvedOptions().timeZone ||
    'UTC';

  // Deterministic BI analysis always runs on live business records
  const analysis = useMemo(
    () =>
      analyzeBusinessGrowthOpportunities({
        products,
        sales,
        expenses,
        inventoryMovements,
        currency,
        timezone,
        language: userLanguage,
      }),
    [products, sales, expenses, inventoryMovements, currency, timezone, userLanguage]
  );

  const analysisRef = useRef(analysis);
  analysisRef.current = analysis;
  const loadScopeRef = useRef(0);
  const inFlightKeyRef = useRef<string | null>(null);
  const lastCompletedKeyRef = useRef<string | null>(null);

  const loadOrSyncInsights = useCallback(
    async (forceRefresh: boolean) => {
      if (!currentBusiness?.id || !canViewFinancials) {
        setIsLoading(false);
        return;
      }

      const currentAnalysis = analysisRef.current;
      const syncKey = `${currentBusiness.id}:${userLanguage}:${currentAnalysis.dataSignature}`;

      if (!forceRefresh && (inFlightKeyRef.current === syncKey || lastCompletedKeyRef.current === syncKey)) {
        return;
      }

      inFlightKeyRef.current = syncKey;
      const scope = ++loadScopeRef.current;
      if (forceRefresh) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage(null);

      try {
        const stored = await growthInsightsRepository.listByBusiness(currentBusiness.id);
        if (scope !== loadScopeRef.current) return;

        const storedTs = stored.lastGeneratedAt ? Date.parse(stored.lastGeneratedAt) : 0;
        const storedLang = stored.insights[0]?.language;
        const currentFingerprints = new Set(currentAnalysis.candidates.map((c) => c.fingerprint));
        const storedAllFingerprints = new Set(stored.insights.map((item) => item.fingerprint));
        const hasResolvedActiveInsights = stored.insights.some(
          (item) => item.status === 'active' && !currentFingerprints.has(item.fingerprint)
        );
        const hasNewCandidate = currentAnalysis.candidates.some(
          (candidate) => !storedAllFingerprints.has(candidate.fingerprint)
        );
        const dataChangedSignificantly =
          !stored.lastDataSignature ||
          stored.lastDataSignature !== currentAnalysis.dataSignature ||
          hasResolvedActiveInsights ||
          hasNewCandidate;
        const isFreshCache =
          stored.schemaAvailable &&
          storedTs > 0 &&
          Date.now() - storedTs < CACHE_WINDOW_MS &&
          (!storedLang || storedLang === userLanguage) &&
          !dataChangedSignificantly;

        // Read-only subscriptions or fresh cache (with no significant data change or resolved active items) return stored Supabase rows directly
        if (
          !forceRefresh &&
          ((isSubscriptionReadOnly && stored.schemaAvailable) || isFreshCache)
        ) {
          setInsights(stored.insights);
          setLastGeneratedAt(stored.lastGeneratedAt);
          setAiEnriched(false);
          lastCompletedKeyRef.current = syncKey;
          return;
        }

        // If read-only and no Supabase table exists in preview yet, show deterministic view without mutating
        if (isSubscriptionReadOnly && !stored.schemaAvailable) {
          const synced = await growthInsightsRepository.syncInsights({
            businessId: currentBusiness.id,
            language: userLanguage,
            forceRefresh: false,
            analysis: currentAnalysis,
          });
          if (scope !== loadScopeRef.current) return;
          setInsights(synced.insights);
          setLastGeneratedAt(synced.lastGeneratedAt);
          setAiEnriched(synced.aiEnriched);
          lastCompletedKeyRef.current = syncKey;
          return;
        }

        const synced = await growthInsightsRepository.syncInsights({
          businessId: currentBusiness.id,
          language: userLanguage,
          forceRefresh,
          analysis: currentAnalysis,
        });
        if (scope !== loadScopeRef.current) return;

        setInsights(synced.insights);
        setLastGeneratedAt(synced.lastGeneratedAt);
        setAiEnriched(synced.aiEnriched);
        lastCompletedKeyRef.current = syncKey;

        if (forceRefresh) {
          showFeedback(
            synced.cached
              ? t('growthInsights.feedback.cooldownNotice')
              : t('growthInsights.feedback.refreshed')
          );
        }
      } catch (err) {
        if (scope !== loadScopeRef.current) return;
        setErrorMessage(
          err instanceof Error && err.message
            ? err.message
            : t('growthInsights.states.errorDesc')
        );
      } finally {
        if (inFlightKeyRef.current === syncKey) {
          inFlightKeyRef.current = null;
        }
        if (scope === loadScopeRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [
      currentBusiness?.id,
      canViewFinancials,
      isSubscriptionReadOnly,
      userLanguage,
      showFeedback,
      t,
    ]
  );

  useEffect(() => {
    if (isBusinessDataLoading) return;
    void loadOrSyncInsights(false);
  }, [isBusinessDataLoading, analysis.dataSignature, loadOrSyncInsights]);

  const activeInsights = useMemo(
    () => insights.filter((item) => item.status === 'active'),
    [insights]
  );

  const historyInsights = useMemo(
    () =>
      insights
        .filter((item) => item.status === 'completed' || item.status === 'dismissed')
        .sort((a, b) => {
          const aTime = Date.parse(a.completedAt || a.dismissedAt || a.generatedAt) || 0;
          const bTime = Date.parse(b.completedAt || b.dismissedAt || b.generatedAt) || 0;
          return bTime - aTime;
        }),
    [insights]
  );

  const completedCount = useMemo(
    () => insights.filter((item) => item.status === 'completed').length,
    [insights]
  );

  const totalEstimatedImpact = useMemo(() => {
    const sum = activeInsights.reduce(
      (acc, item) =>
        acc + (typeof item.impactAmount === 'number' && item.impactAmount > 0 ? item.impactAmount : 0),
      0
    );
    return roundMoney(sum);
  }, [activeInsights]);

  const visibleInsights = useMemo(() => {
    const source = activeView === 'active' ? activeInsights : historyInsights;
    if (categoryFilter === 'all') return source;
    return source.filter((item) => item.category === categoryFilter);
  }, [activeView, activeInsights, historyInsights, categoryFilter]);

  const categoryCounts = useMemo(() => {
    const source = activeView === 'active' ? activeInsights : historyInsights;
    const counts: Record<CategoryFilter, number> = {
      all: source.length,
      sales: 0,
      inventory: 0,
      profitability: 0,
      expenses: 0,
    };
    for (const item of source) {
      counts[item.category] += 1;
    }
    return counts;
  }, [activeView, activeInsights, historyInsights]);

  const handleStatusChange = async (
    insight: GrowthInsight,
    nextStatus: GrowthInsightStatus
  ) => {
    if (!currentBusiness?.id || isSubscriptionReadOnly || busyInsightId) return;
    setBusyInsightId(insight.id);
    try {
      const updated = await growthInsightsRepository.updateStatus(
        currentBusiness.id,
        insight,
        nextStatus
      );
      const nowIso = new Date().toISOString();
      setInsights((prev) =>
        prev.map((item) => {
          if (item.id !== insight.id) return item;
          if (updated) return updated;
          return {
            ...item,
            status: nextStatus,
            completedAt: nextStatus === 'completed' ? nowIso : null,
            dismissedAt: nextStatus === 'dismissed' ? nowIso : null,
          };
        })
      );

      if (nextStatus === 'completed') {
        showFeedback(t('growthInsights.feedback.completed'));
      } else if (nextStatus === 'dismissed') {
        showFeedback(t('growthInsights.feedback.dismissed'));
      } else {
        showFeedback(t('growthInsights.feedback.reopened'));
      }
    } catch {
      showFeedback(t('growthInsights.states.errorDesc'));
    } finally {
      setBusyInsightId(null);
    }
  };

  // RBAC guard for employees (owner & admin only)
  if (!canViewFinancials) {
    return (
      <div className="mx-auto w-full max-w-[1160px] px-4 py-6 sm:px-6 lg:px-8 md:py-8">
        <div className="rounded-[16px] border border-border bg-surface px-6 py-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[12px] bg-primary-soft text-primary-text">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-[18px] font-semibold tracking-[-0.02em] text-text-primary">
            {t('growthInsights.states.restrictedTitle')}
          </h1>
          <p className="mx-auto mt-2 max-w-[460px] text-[14px] leading-relaxed text-text-secondary">
            {t('growthInsights.states.restrictedDesc')}
          </p>
        </div>
      </div>
    );
  }

  const filterOptions: Array<{ id: CategoryFilter; label: string }> = [
    { id: 'all', label: t('growthInsights.filters.all') },
    { id: 'sales', label: t('growthInsights.filters.sales') },
    { id: 'inventory', label: t('growthInsights.filters.inventory') },
    { id: 'profitability', label: t('growthInsights.filters.profitability') },
    { id: 'expenses', label: t('growthInsights.filters.expenses') },
  ];

  const showInsufficientState =
    !isLoading &&
    !errorMessage &&
    analysis.dataSufficiency === 'insufficient' &&
    activeInsights.length === 0 &&
    activeView === 'active';
  const hideNavigationControls = showInsufficientState && historyInsights.length === 0;

  return (
    <div className="mx-auto w-full max-w-[1160px] px-4 pt-4 pb-8 sm:px-6 lg:px-8 md:py-8 space-y-5 md:space-y-6">
      {/* Mobile back button to Tu cuenta */}
      <div className="md:hidden">
        <button
          type="button"
          onClick={() => openProfileSection('profile')}
          className="inline-flex items-center gap-1 text-[13.5px] font-medium text-primary-text hover:text-primary-text cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          <span>{t('growthInsights.backToAccount')}</span>
        </button>
      </div>

      {/* Header */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5 min-w-0">
          <h1 className="text-[22px] sm:text-[26px] md:text-[28px] font-semibold leading-tight tracking-[-0.025em] text-text-primary">
            {t('growthInsights.title')}
          </h1>
          <p className="text-[14px] leading-relaxed text-text-secondary max-w-[640px]">
            {t('growthInsights.subtitle')}
          </p>
          {lastGeneratedAt && !isLoading && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[12px] text-text-secondary">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-text-icon" aria-hidden="true" />
                {t('growthInsights.lastUpdated', {
                  time: formatRelativeDateTime(lastGeneratedAt, timezone),
                })}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-text-muted">
                {aiEnriched
                  ? t('growthInsights.aiRefinedLabel')
                  : t('growthInsights.deterministicLabel')}
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={isLoading || isRefreshing || isSubscriptionReadOnly}
          onClick={() => void loadOrSyncInsights(true)}
          className="inline-flex min-h-[40px] items-center justify-center gap-2 self-start sm:self-auto whitespace-nowrap shrink-0 rounded-[10px] border border-border bg-surface px-4 py-2 text-[13.5px] font-semibold text-text-primary hover:bg-surface-muted transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <RefreshCw
            className={`h-4 w-4 text-primary-text ${isRefreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>
            {isRefreshing
              ? t('growthInsights.refreshingBtn')
              : t('growthInsights.refreshBtn')}
          </span>
        </button>
      </header>

      {/* Subscription read-only notice */}
      {isSubscriptionReadOnly && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-[12px] border border-warning-border bg-warning-soft px-4 py-3 text-[13px] leading-relaxed text-warning-text"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          <span>{t('growthInsights.states.readOnlyNotice')}</span>
        </div>
      )}

      {/* Executive Summary Strip (Single Unified Hairline-Divided Card) */}
      <section
        aria-label={t('growthInsights.title')}
        className="overflow-hidden rounded-[16px] border border-border bg-surface"
      >
        <div className="grid grid-cols-1 divide-y divide-border-subtle sm:grid-cols-3 sm:divide-y-0 sm:divide-x">
          <div className="px-5 py-4 sm:px-6 sm:py-5">
            <p className="text-[12.5px] font-medium text-text-secondary">
              {t('growthInsights.summaryActive')}
            </p>
            <p className="mt-1.5 text-[24px] font-semibold tracking-[-0.02em] text-text-primary tabular-nums">
              {isLoading ? '—' : activeInsights.length}
            </p>
          </div>

          <div className="px-5 py-4 sm:px-6 sm:py-5">
            <p className="text-[12.5px] font-medium text-text-secondary">
              {t('growthInsights.summaryImpact')}
            </p>
            <p className="mt-1.5 text-[24px] font-semibold tracking-[-0.02em] text-primary-text tabular-nums">
              {isLoading
                ? '—'
                : totalEstimatedImpact > 0
                  ? formatCurrencyCompact(totalEstimatedImpact, currency, userLanguage)
                  : t('growthInsights.summaryNoImpact')}
            </p>
          </div>

          <div className="px-5 py-4 sm:px-6 sm:py-5">
            <p className="text-[12.5px] font-medium text-text-secondary">
              {t('growthInsights.summaryCompleted')}
            </p>
            <p className="mt-1.5 text-[24px] font-semibold tracking-[-0.02em] text-text-primary tabular-nums">
              {isLoading ? '—' : completedCount}
            </p>
          </div>
        </div>
      </section>

      {/* Tabs + Category Filters */}
      {!hideNavigationControls && (
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          {/* Active / History segmented control */}
          <div
            role="tablist"
            aria-label={t('growthInsights.title')}
            className="inline-flex self-start rounded-[11px] border border-border bg-app-bg p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeView === 'active'}
              onClick={() => setActiveView('active')}
              className={`inline-flex items-center gap-1.5 rounded-[8px] px-3.5 py-1.5 text-[13px] font-semibold transition-colors cursor-pointer ${
                activeView === 'active'
                  ? 'bg-surface text-text-primary shadow-2xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <span>{t('growthInsights.tabs.active')}</span>
              <span className="text-[12px] font-medium text-text-secondary tabular-nums">
                {activeInsights.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeView === 'history'}
              onClick={() => setActiveView('history')}
              className={`inline-flex items-center gap-1.5 rounded-[8px] px-3.5 py-1.5 text-[13px] font-semibold transition-colors cursor-pointer ${
                activeView === 'history'
                  ? 'bg-surface text-text-primary shadow-2xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <span>{t('growthInsights.tabs.history')}</span>
              <span className="text-[12px] font-medium text-text-secondary tabular-nums">
                {historyInsights.length}
              </span>
            </button>
          </div>

          {/* Category filter row */}
          <div
            role="group"
            aria-label={t('growthInsights.filters.all')}
            className="flex flex-wrap items-center gap-1.5"
          >
            {filterOptions.map((option) => {
              const selected = categoryFilter === option.id;
              const count = categoryCounts[option.id];
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setCategoryFilter(option.id)}
                  className={`inline-flex items-center gap-1.5 rounded-[10px] border px-3 py-1.5 text-[13px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                    selected
                      ? 'border-primary-border bg-primary-soft font-semibold text-primary-text'
                      : 'border-border bg-surface font-medium text-text-muted hover:bg-surface-muted hover:text-text-primary'
                  }`}
                >
                  <span>{option.label}</span>
                  <span
                    className={`text-[11.5px] tabular-nums ${
                      selected ? 'text-primary-text/80' : 'text-text-icon'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Loading State */}
      {isLoading && (
        <div className="space-y-4" aria-busy="true" aria-live="polite">
          <p className="text-[13px] font-medium text-text-secondary">
            {t('growthInsights.states.loading')}
          </p>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="rounded-[16px] border border-border bg-surface p-5 sm:p-6 space-y-3.5 animate-pulse motion-reduce:animate-none"
              >
                <div className="h-3.5 w-44 rounded bg-surface-muted" />
                <div className="h-5 w-3/4 rounded bg-surface-control" />
                <div className="space-y-2 pt-1">
                  <div className="h-3.5 w-full rounded bg-surface-muted" />
                  <div className="h-3.5 w-5/6 rounded bg-surface-muted" />
                </div>
                <div className="h-16 w-full rounded-[12px] bg-app-bg" />
                <div className="flex items-center justify-between pt-2">
                  <div className="h-9 w-36 rounded-[10px] bg-primary-soft" />
                  <div className="h-8 w-28 rounded-[8px] bg-surface-muted" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Error State */}
      {!isLoading && errorMessage && (
        <div
          role="alert"
          className="rounded-[16px] border border-danger/25 bg-surface px-6 py-10 text-center"
        >
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[12px] bg-danger-soft text-danger">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-3.5 text-[16px] font-semibold text-text-primary">
            {t('growthInsights.states.errorTitle')}
          </h2>
          <p className="mx-auto mt-1.5 max-w-[420px] text-[13.5px] text-text-secondary">
            {errorMessage}
          </p>
          <button
            type="button"
            onClick={() => void loadOrSyncInsights(false)}
            className="mt-5 inline-flex min-h-[40px] items-center justify-center gap-2 rounded-[10px] bg-primary px-4 py-2 text-[13.5px] font-semibold text-white hover:bg-primary-hover transition-colors cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>{t('growthInsights.states.retryBtn')}</span>
          </button>
        </div>
      )}

      {/* Insufficient Data State */}
      {showInsufficientState && (
        <section className="rounded-[16px] border border-border bg-surface px-5 py-8 sm:px-8 sm:py-10">
          <div className="mx-auto max-w-[580px] text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[12px] bg-primary-soft text-primary-text">
              <TrendingUp className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-[18px] font-semibold tracking-[-0.02em] text-text-primary">
              {t('growthInsights.states.insufficientTitle')}
            </h2>
            <p className="mt-2 text-[14px] leading-relaxed text-text-secondary">
              {t('growthInsights.states.insufficientDesc')}
            </p>
          </div>

          <ul className="mx-auto mt-6 max-w-[540px] divide-y divide-border-subtle rounded-[12px] border border-border bg-app-bg">
            <li className="flex items-start gap-3 px-4 py-3 text-[13.5px] text-text-primary">
              <TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-primary-text" aria-hidden="true" />
              <span>{t('growthInsights.states.insufficientHintSales')}</span>
            </li>
            <li className="flex items-start gap-3 px-4 py-3 text-[13.5px] text-text-primary">
              <Package className="mt-0.5 h-4 w-4 shrink-0 text-primary-text" aria-hidden="true" />
              <span>{t('growthInsights.states.insufficientHintProducts')}</span>
            </li>
            <li className="flex items-start gap-3 px-4 py-3 text-[13.5px] text-text-primary">
              <Receipt className="mt-0.5 h-4 w-4 shrink-0 text-primary-text" aria-hidden="true" />
              <span>{t('growthInsights.states.insufficientHintExpenses')}</span>
            </li>
          </ul>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => navigateTo('ventas')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] bg-primary px-4 py-2 text-[13.5px] font-semibold text-white hover:bg-primary-hover transition-colors cursor-pointer"
            >
              <span>{t('growthInsights.states.actionRecordSale')}</span>
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => navigateTo('agregar-producto')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] border border-border bg-surface px-4 py-2 text-[13.5px] font-semibold text-text-primary hover:bg-surface-muted transition-colors cursor-pointer"
            >
              <span>{t('growthInsights.states.actionAddProduct')}</span>
            </button>
            <button
              type="button"
              onClick={() => navigateTo('registrar-gasto')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] border border-border bg-surface px-4 py-2 text-[13.5px] font-semibold text-text-primary hover:bg-surface-muted transition-colors cursor-pointer"
            >
              <span>{t('growthInsights.states.actionRecordExpense')}</span>
            </button>
          </div>
        </section>
      )}

      {/* Empty States (Active / Filtered / History) */}
      {!isLoading && !errorMessage && !showInsufficientState && visibleInsights.length === 0 && (
        <section className="rounded-[16px] border border-border bg-surface px-6 py-12 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[12px] bg-primary-soft text-primary-text">
            {activeView === 'history' ? (
              <Clock className="h-5 w-5" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <h2 className="mt-3.5 text-[16px] font-semibold text-text-primary">
            {categoryFilter !== 'all'
              ? t('growthInsights.states.emptyFilteredTitle')
              : activeView === 'history'
                ? t('growthInsights.states.emptyHistoryTitle')
                : t('growthInsights.states.emptyActiveTitle')}
          </h2>
          <p className="mx-auto mt-1.5 max-w-[440px] text-[13.5px] leading-relaxed text-text-secondary">
            {categoryFilter !== 'all'
              ? t('growthInsights.states.emptyFilteredDesc')
              : activeView === 'history'
                ? t('growthInsights.states.emptyHistoryDesc')
                : t('growthInsights.states.emptyActiveDesc')}
          </p>
          {categoryFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className="mt-4 inline-flex min-h-[38px] items-center justify-center rounded-[10px] border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold text-text-primary hover:bg-surface-muted transition-colors cursor-pointer"
            >
              {t('growthInsights.states.clearFilterBtn')}
            </button>
          )}
        </section>
      )}

      {/* Recommendation Cards Grid */}
      {!isLoading && !errorMessage && visibleInsights.length > 0 && (
        <section
          aria-label={t('growthInsights.title')}
          className="grid grid-cols-1 gap-4 lg:grid-cols-2"
        >
          {visibleInsights.map((insight) => {
            const CategoryIcon = getCategoryIcon(insight.category);
            const isBusy = busyInsightId === insight.id;
            const hasImpact =
              typeof insight.impactAmount === 'number' &&
              Number.isFinite(insight.impactAmount) &&
              insight.impactAmount > 0;
            const statusTimestamp =
              insight.status === 'completed'
                ? insight.completedAt || insight.generatedAt
                : insight.dismissedAt || insight.generatedAt;

            return (
              <article
                key={insight.id}
                className="flex flex-col justify-between rounded-[16px] border border-border bg-surface p-5 sm:p-6 transition-colors hover:border-border-strong"
              >
                <div>
                  {/* Unboxed inline metadata line */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-primary-text">
                      <CategoryIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{t(`growthInsights.categories.${insight.category}`)}</span>
                    </span>
                    <span className="text-text-icon" aria-hidden="true">
                      ·
                    </span>
                    <span className={`font-semibold ${getPriorityTone(insight.priority)}`}>
                      {t(`growthInsights.priorities.${insight.priority}`)}
                    </span>
                    <span className="text-text-icon" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-text-secondary">{insight.periodLabel}</span>
                  </div>

                  {/* Title */}
                  <h2 className="mt-2.5 text-[16.5px] font-semibold leading-snug tracking-[-0.015em] text-text-primary">
                    {insight.title}
                  </h2>

                  {/* Data-backed finding */}
                  <div className="mt-3 space-y-1">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-text-secondary">
                      {t('growthInsights.card.findingLabel')}
                    </p>
                    <p className="text-[13.5px] leading-relaxed text-text-primary">
                      {insight.finding}
                    </p>
                  </div>

                  {/* Recommended strategy */}
                  <div className="mt-3.5 rounded-[12px] border border-border-subtle bg-app-bg px-3.5 py-3 space-y-1">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-text-muted">
                      {t('growthInsights.card.strategyLabel')}
                    </p>
                    <p className="text-[13.5px] leading-relaxed text-text-primary">
                      {insight.strategy}
                    </p>
                  </div>

                  {/* Calculable potential impact */}
                  {hasImpact && (
                    <div className="mt-3.5 flex items-center justify-between gap-3 rounded-[10px] border border-primary-border bg-primary-soft px-3.5 py-2.5">
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-primary-text min-w-0">
                        <DollarSign className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          {insight.impactLabel || t('growthInsights.card.impactLabel')}
                        </span>
                      </span>
                      <span className="text-[15px] font-semibold text-primary-text tabular-nums shrink-0">
                        {formatCurrencyCompact(
                          insight.impactAmount,
                          insight.currency || currency,
                          userLanguage
                        )}
                      </span>
                    </div>
                  )}
                </div>

                {/* Footer actions */}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5 border-t border-border-subtle pt-4">
                  {insight.status === 'active' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => exploreInsightWithAI(insight)}
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-[10px] bg-primary px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-primary-hover transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                      >
                        <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{t('growthInsights.card.exploreBtn')}</span>
                      </button>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy || isSubscriptionReadOnly}
                          onClick={() => void handleStatusChange(insight, 'completed')}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[9px] border border-border bg-surface px-3 py-1.5 text-[12.5px] font-medium text-text-primary hover:bg-surface-muted transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <CheckCircle2
                            className="h-3.5 w-3.5 text-success"
                            aria-hidden="true"
                          />
                          <span>{t('growthInsights.card.completeBtn')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || isSubscriptionReadOnly}
                          onClick={() => void handleStatusChange(insight, 'dismissed')}
                          aria-label={t('growthInsights.card.dismissBtn')}
                          title={t('growthInsights.card.dismissBtn')}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-[9px] border border-border bg-surface px-2.5 py-1.5 text-[12.5px] font-medium text-text-secondary hover:bg-surface-muted hover:text-text-primary transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="hidden sm:inline">
                            {t('growthInsights.card.dismissBtn')}
                          </span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <span
                        className={`text-[12.5px] font-medium ${
                          insight.status === 'completed'
                            ? 'text-success'
                            : 'text-text-secondary'
                        }`}
                      >
                        {insight.status === 'completed'
                          ? t('growthInsights.card.completedOn', {
                              date: formatRelativeDateTime(statusTimestamp, timezone),
                            })
                          : t('growthInsights.card.dismissedOn', {
                              date: formatRelativeDateTime(statusTimestamp, timezone),
                            })}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => exploreInsightWithAI(insight)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[9px] border border-border bg-surface px-3 py-1.5 text-[12.5px] font-medium text-primary-text hover:bg-primary-soft/60 transition-colors cursor-pointer"
                        >
                          <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{t('growthInsights.card.exploreBtn')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || isSubscriptionReadOnly}
                          onClick={() => void handleStatusChange(insight, 'active')}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[9px] border border-border bg-surface px-3 py-1.5 text-[12.5px] font-medium text-text-primary hover:bg-surface-muted transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <RotateCcw className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
                          <span>{t('growthInsights.card.reopenBtn')}</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
