import { Suspense, lazy, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { AlertCircle, Check, RefreshCw, Sparkles, WifiOff, X } from 'lucide-react';
import {
  AIInsightCard,
  BottomNavigation,
  CuadraloLogoMark,
  DesktopSidebar,
  ExpiredTrialBanner,
} from './components/ui';
import { CuadraloProvider, useCuadralo } from './store/CuadraloContext';
import { i18n } from './i18n';
import { HomeScreen } from './screens/HomeScreen';
import { AuthScreen } from './screens/AuthScreen';
import { BusinessOnboardingScreen } from './screens/BusinessOnboardingScreen';
import { FirstStepsGuide } from './components/ui/FirstStepsGuide';
import { useMobileViewport } from './hooks/useMobileViewport';

// FASE 5: Route-level code splitting for secondary screens (preserves instant first paint on Home & Auth)
const LegalScreen = lazy(() =>
  import('./screens/LegalScreen').then((m) => ({ default: m.LegalScreen }))
);
const NewSaleScreen = lazy(() =>
  import('./screens/NewSaleScreen').then((m) => ({ default: m.NewSaleScreen }))
);
const CheckoutScreen = lazy(() =>
  import('./screens/CheckoutScreen').then((m) => ({ default: m.CheckoutScreen }))
);
const SaleSuccessScreen = lazy(() =>
  import('./screens/SaleSuccessScreen').then((m) => ({ default: m.SaleSuccessScreen }))
);
const AddProductScreen = lazy(() =>
  import('./screens/AddProductScreen').then((m) => ({ default: m.AddProductScreen }))
);
const InventoryScreen = lazy(() =>
  import('./screens/InventoryScreen').then((m) => ({ default: m.InventoryScreen }))
);
const ProductDetailScreen = lazy(() =>
  import('./screens/ProductDetailScreen').then((m) => ({ default: m.ProductDetailScreen }))
);
const EditProductScreen = lazy(() =>
  import('./screens/EditProductScreen').then((m) => ({ default: m.EditProductScreen }))
);
const AdjustInventoryScreen = lazy(() =>
  import('./screens/AdjustInventoryScreen').then((m) => ({ default: m.AdjustInventoryScreen }))
);
const NotificationsScreen = lazy(() =>
  import('./screens/NotificationsScreen').then((m) => ({ default: m.NotificationsScreen }))
);
const ExpensesScreen = lazy(() =>
  import('./screens/ExpensesScreen').then((m) => ({ default: m.ExpensesScreen }))
);
const RecurringExpensesScreen = lazy(() =>
  import('./screens/RecurringExpensesScreen').then((m) => ({ default: m.RecurringExpensesScreen }))
);
const ReportesScreen = lazy(() =>
  import('./screens/ReportesScreen').then((m) => ({ default: m.ReportesScreen }))
);
const GrowthInsightsScreen = lazy(() =>
  import('./screens/GrowthInsightsScreen').then((m) => ({
    default: m.GrowthInsightsScreen,
  }))
);
const AddExpenseScreen = lazy(() =>
  import('./screens/AddExpenseScreen').then((m) => ({ default: m.AddExpenseScreen }))
);
const ExpenseDetailScreen = lazy(() =>
  import('./screens/ExpenseDetailScreen').then((m) => ({ default: m.ExpenseDetailScreen }))
);
const EditExpenseScreen = lazy(() =>
  import('./screens/EditExpenseScreen').then((m) => ({ default: m.EditExpenseScreen }))
);
const ProfileScreen = lazy(() =>
  import('./screens/ProfileScreen').then((m) => ({ default: m.ProfileScreen }))
);
const SupabaseConfigScreen = lazy(() =>
  import('./screens/SupabaseConfigScreen').then((m) => ({ default: m.SupabaseConfigScreen }))
);

function ScreenFallback() {
  const { t } = useTranslation();
  return (
    <div className="min-h-[50dvh] px-5 flex flex-col items-center justify-center gap-3 text-text-primary">
      <CuadraloLogoMark className="h-10 w-10 animate-pulse motion-reduce:animate-none" />
      <p className="text-[13px] font-medium text-text-muted">{t('common.loading')}</p>
    </div>
  );
}

function FloatingAI({ hidden, lifted = false }: { hidden: boolean; lifted?: boolean }) {
  const { t } = useTranslation();
  const {
    aiMessages, isSendingAI, busyAIActionId, sendAIMessage,
    confirmAIAction, cancelAIAction, editAIAction, executeOwnerPinAIAction,
    selectAIImportMode, reviseAIImport, confirmAIImport, cancelAIImport,
    clearAIConversation, isFloatingAIOpen, setFloatingAIOpen,
  } = useCuadralo();
  const open = isFloatingAIOpen;
  const setOpen = setFloatingAIOpen;
  useEffect(() => {
    if (open && !hidden) {
      const closeOnEscape = (event: KeyboardEvent) => {
        if (event.key === 'Escape') setOpen(false);
      };
      window.addEventListener('keydown', closeOnEscape);
      return () => window.removeEventListener('keydown', closeOnEscape);
    }
  }, [open, hidden, setOpen]);
  if (hidden) return null;
  return createPortal(open ? (
    <aside aria-label={t('ai.title')} className="fixed inset-x-2 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[45] flex h-[min(650px,calc(100dvh-7rem))] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl md:inset-x-auto md:right-6 md:bottom-6 md:w-[420px] lg:h-[min(850px,calc(100dvh-3rem))]">
      <div className="flex shrink-0 justify-end border-b border-border px-2 py-1">
        <button type="button" onClick={() => setOpen(false)} aria-label={t('common.close')} className="grid h-9 w-9 place-items-center rounded-full text-text-muted hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"><X className="h-5 w-5" /></button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <AIInsightCard messages={aiMessages} isSending={isSendingAI} busyActionId={busyAIActionId}
          onSendMessage={sendAIMessage} onConfirmAction={confirmAIAction} onCancelAction={cancelAIAction}
          onEditAction={editAIAction} onExecuteOwnerPinAction={executeOwnerPinAIAction}
          onSelectImportMode={selectAIImportMode} onReviseImport={reviseAIImport}
          onConfirmImport={confirmAIImport} onCancelImport={cancelAIImport}
          onClearConversation={clearAIConversation} mobileFullHeight />
      </div>
    </aside>
  ) : (
    <button type="button" aria-label={t('ai.title')} title={t('ai.title')} aria-expanded={false}
      onClick={() => setOpen(true)}
      className={`fixed ${
        lifted
          ? 'bottom-[calc(9.75rem+env(safe-area-inset-bottom))]'
          : 'bottom-[calc(5.5rem+env(safe-area-inset-bottom))]'
      } right-4 z-[45] grid h-11 w-11 place-items-center rounded-full bg-gradient-to-br from-[#639BFF] via-[#3978ED] to-[#2155CD] text-white shadow-lg transition-all hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 cursor-pointer md:bottom-6 md:right-6 md:h-14 md:w-14`}>
      <Sparkles className="h-5 w-5 md:h-6 md:w-6" aria-hidden="true" />
    </button>
  ), document.body);
}

function CuadraloShell() {
  const { t } = useTranslation();
  const {
    isSupabaseConfigured,
    authUser,
    authRecoveryMode,
    currentBusiness,
    canViewFinancials,
    needsOnboarding,
    isAuthLoading,
    isBusinessDataLoading,
    dataLoadError,
    isOffline,
    retryLoadBusinessData,
    activeRoute,
    activeTab,
    profileSection,
    homeMobileTab,
    selectTab,
    cartItemCount,
    feedbackMessage,
    dismissFeedback,
  } = useCuadralo();
  const { isKeyboardOpen } = useMobileViewport();

  if (!isSupabaseConfigured) {
    return (
      <Suspense fallback={<ScreenFallback />}>
        <SupabaseConfigScreen />
      </Suspense>
    );
  }

  if (isAuthLoading) {
    return (
      <div className="min-h-dvh bg-app-bg px-5 flex flex-col items-center justify-center gap-3 text-text-primary">
        <CuadraloLogoMark className="h-12 w-12 sm:h-14 sm:w-14 animate-pulse motion-reduce:animate-none" />
        <p className="text-[14px] font-medium text-text-muted">{t('common.loading')}</p>
      </div>
    );
  }

  if (!authUser || authRecoveryMode) {
    return <AuthScreen />;
  }

  if (needsOnboarding || !currentBusiness) {
    return <BusinessOnboardingScreen />;
  }

  function renderScreen() {
    switch (activeRoute) {
      case 'inicio':
        return (
          <>
            {canViewFinancials && (
              <div className={homeMobileTab === 'ai' ? 'hidden lg:block' : ''}>
                <FirstStepsGuide />
              </div>
            )}
            <HomeScreen />
          </>
        );
      case 'ventas':
        return <NewSaleScreen />;
      case 'checkout':
        return <CheckoutScreen />;
      case 'sale-success':
        return <SaleSuccessScreen />;
      case 'inventario':
        return <InventoryScreen />;
      case 'producto-detalle':
        return <ProductDetailScreen />;
      case 'editar-producto':
        return <EditProductScreen />;
      case 'ajustar-inventario':
        return <AdjustInventoryScreen />;
      case 'agregar-producto':
        return <AddProductScreen />;
      case 'notificaciones':
        return <NotificationsScreen />;
      case 'gastos':
        return <ExpensesScreen />;
      case 'gastos-recurrentes':
        return <RecurringExpensesScreen />;
      case 'reportes':
        return <ReportesScreen />;
      case 'oportunidades':
        return <GrowthInsightsScreen />;
      case 'registrar-gasto':
        return <AddExpenseScreen />;
      case 'gasto-detalle':
        return <ExpenseDetailScreen />;
      case 'editar-gasto':
        return <EditExpenseScreen />;
      case 'perfil':
        return <ProfileScreen />;
    }
  }

  return (
    <div className="min-h-dvh bg-app-bg text-text-primary md:flex">
      <DesktopSidebar
        activeTab={activeTab}
        onSelectTab={selectTab}
        cartItemCount={cartItemCount}
        canViewFinancials={canViewFinancials}
      />

      <div className="min-w-0 flex-1">
        {(isOffline || dataLoadError) && (
          <div className="mx-auto w-full max-w-[1200px] px-5 pt-4 md:px-8">
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-danger/25 bg-surface px-4 py-2.5 text-[13px] text-text-primary"
            >
              <div className="flex items-center gap-2 text-danger-text">
                {isOffline ? (
                  <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {isOffline ? t('errors.offline') : dataLoadError}
                </span>
              </div>
              {dataLoadError && (
                <button
                  type="button"
                  disabled={isBusinessDataLoading}
                  onClick={() => void retryLoadBusinessData()}
                  className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-[8px] border border-border bg-surface-muted px-3 py-1.5 text-[12px] font-semibold text-text-primary hover:bg-surface-control cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 shrink-0 ${isBusinessDataLoading ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{t('common.retry')}</span>
                </button>
              )}
            </div>
          </div>
        )}

        <ExpiredTrialBanner />

        <main
          className={`w-full ${
            activeRoute === 'inicio' && homeMobileTab === 'ai'
              ? 'pb-0 lg:pb-12'
              : activeRoute === 'perfil'
                ? 'pb-40 md:pb-24'
                : 'pb-24 md:pb-12'
          }`}
        >
          <Suspense fallback={<ScreenFallback />}>
            {renderScreen()}
          </Suspense>
        </main>
      </div>

      {feedbackMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2.5 rounded-[12px] border border-[#2C313A] bg-secondary px-4 py-2.5 text-[13px] font-medium text-secondary-contrast shadow-sm md:bottom-6 md:left-[calc(50%+130px)] lg:left-[calc(50%+136px)]"
        >
          <Check className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
          <span className="truncate">{feedbackMessage}</span>
          <button
            type="button"
            onClick={dismissFeedback}
            aria-label={t('common.close')}
            className="ml-1 text-white/70 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      <FloatingAI
        key={currentBusiness.id}
        lifted={activeRoute === 'ventas' && cartItemCount > 0}
        hidden={
          activeRoute === 'inicio' ||
          activeRoute === 'checkout' ||
          activeRoute === 'sale-success' ||
          (activeRoute === 'perfil' && profileSection === 'billing')
        }
      />

      <BottomNavigation
        activeTab={activeTab}
        onSelectTab={selectTab}
        cartItemCount={cartItemCount}
        canViewFinancials={canViewFinancials}
        hiddenForKeyboard={isKeyboardOpen}
      />
    </div>
  );
}

export default function App() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const change = () => setHash(window.location.hash);
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);

  return (
    <I18nextProvider i18n={i18n}>
      {hash === '#/terminos' || hash === '#/privacidad' ? (
        <Suspense
          fallback={
            <div className="min-h-dvh bg-[#F8FAFC] px-5 flex flex-col items-center justify-center gap-3 text-[#0F172A] [color-scheme:light]">
              <CuadraloLogoMark className="h-10 w-10 animate-pulse motion-reduce:animate-none" />
            </div>
          }
        >
          <LegalScreen kind={hash === '#/terminos' ? 'terms' : 'privacy'} />
        </Suspense>
      ) : (
        <CuadraloProvider>
          <CuadraloShell />
        </CuadraloProvider>
      )}
    </I18nextProvider>
  );
}
