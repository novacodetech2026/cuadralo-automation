import { useEffect, useState } from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { LegalScreen } from './screens/LegalScreen';
import { AlertCircle, Check, RefreshCw, WifiOff, X } from 'lucide-react';
import { BottomNavigation, CuadraloLogoMark, DesktopSidebar } from './components/ui';
import { CuadraloProvider, useCuadralo } from './store/CuadraloContext';
import { i18n } from './i18n';
import { HomeScreen } from './screens/HomeScreen';
import { NewSaleScreen } from './screens/NewSaleScreen';
import { CheckoutScreen } from './screens/CheckoutScreen';
import { SaleSuccessScreen } from './screens/SaleSuccessScreen';
import { AddProductScreen } from './screens/AddProductScreen';
import { InventoryScreen } from './screens/InventoryScreen';
import { ProductDetailScreen } from './screens/ProductDetailScreen';
import { EditProductScreen } from './screens/EditProductScreen';
import { AdjustInventoryScreen } from './screens/AdjustInventoryScreen';
import { NotificationsScreen } from './screens/NotificationsScreen';
import { ExpensesScreen } from './screens/ExpensesScreen';
import { RecurringExpensesScreen } from './screens/RecurringExpensesScreen';
import { ReportesScreen } from './screens/ReportesScreen';
import { AddExpenseScreen } from './screens/AddExpenseScreen';
import { ExpenseDetailScreen } from './screens/ExpenseDetailScreen';
import { EditExpenseScreen } from './screens/EditExpenseScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { SupabaseConfigScreen } from './screens/SupabaseConfigScreen';
import { AuthScreen } from './screens/AuthScreen';
import { BusinessOnboardingScreen } from './screens/BusinessOnboardingScreen';
import { FirstStepsGuide } from './components/ui/FirstStepsGuide';
import { useMobileViewport } from './hooks/useMobileViewport';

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
    homeMobileTab,
    selectTab,
    cartItemCount,
    feedbackMessage,
    dismissFeedback,
  } = useCuadralo();
  const { isKeyboardOpen } = useMobileViewport();

  if (!isSupabaseConfigured) {
    return <SupabaseConfigScreen />;
  }

  if (isAuthLoading) {
    return (
      <div className="min-h-dvh bg-[#F8FAFC] px-5 flex flex-col items-center justify-center gap-3 text-[#17191C]">
        <CuadraloLogoMark className="h-12 w-12 sm:h-14 sm:w-14 animate-pulse motion-reduce:animate-none" />
        <p className="text-[14px] font-medium text-[#526075]">{t('common.loading')}</p>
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
    <div className="min-h-dvh bg-[#F7F8FA] text-[#17191C] md:flex">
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
              className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#E5484D]/25 bg-white px-4 py-2.5 text-[13px] text-[#17191C]"
            >
              <div className="flex items-center gap-2 text-[#B42328]">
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
                  className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-[8px] border border-[#E7E9ED] bg-[#F7F8FA] px-3 py-1.5 text-[12px] font-semibold text-[#17191C] hover:bg-[#ECEEF2] cursor-pointer disabled:opacity-50"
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

        <main
          className={`w-full ${
            activeRoute === 'inicio' && homeMobileTab === 'ai'
              ? 'pb-0 lg:pb-12'
              : 'pb-24 md:pb-12'
          }`}
        >
          {/* Never render empty/stale financial totals as a successful query. */}
          {dataLoadError && !['notificaciones', 'perfil'].includes(activeRoute)
            ? null
            : renderScreen()}
        </main>
      </div>

      {feedbackMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2.5 rounded-[12px] border border-[#2C313A] bg-[#17191C] px-4 py-2.5 text-[13px] font-medium text-white shadow-sm md:bottom-6 md:left-[calc(50%+130px)] lg:left-[calc(50%+136px)]"
        >
          <Check className="h-4 w-4 text-[#16A36A] shrink-0" aria-hidden="true" />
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
        <LegalScreen kind={hash === '#/terminos' ? 'terms' : 'privacy'} />
      ) : (
        <CuadraloProvider>
          <CuadraloShell />
        </CuadraloProvider>
      )}
    </I18nextProvider>
  );
}
