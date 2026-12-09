import { BarChart3, Home, Package, Receipt, ShoppingBag, User } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { MainTab } from '../../types/cuadralo';

interface BottomNavigationProps {
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  cartItemCount?: number;
  canViewFinancials?: boolean;
  hiddenForKeyboard?: boolean;
}

export function BottomNavigation({
  activeTab,
  onSelectTab,
  cartItemCount = 0,
  canViewFinancials = true,
  hiddenForKeyboard = false,
}: BottomNavigationProps) {
  const { t } = useTranslation();

  const navItems: Array<{
    id: MainTab;
    label: string;
    icon: typeof Home;
    financialOnly?: boolean;
  }> = [
    { id: 'inicio', label: t('nav.home'), icon: Home },
    { id: 'ventas', label: t('nav.sales'), icon: ShoppingBag },
    { id: 'inventario', label: t('nav.inventory'), icon: Package },
    { id: 'gastos', label: t('nav.expenses'), icon: Receipt, financialOnly: true },
    { id: 'reportes', label: t('nav.reports'), icon: BarChart3, financialOnly: true },
    { id: 'perfil', label: t('nav.account'), icon: User },
  ];

  const visibleItems = navItems.filter(
    (item) => canViewFinancials || !item.financialOnly
  );

  if (hiddenForKeyboard) {
    return null;
  }

  return (
    <nav
      id="cuadralo-bottom-nav"
      aria-label={t('nav.home')}
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-border bg-surface/95 backdrop-blur-md pb-safe md:hidden"
    >
      <div
        className={`mx-auto grid h-16 max-w-lg items-center px-2 ${
          visibleItems.length === 4 ? 'grid-cols-4' : 'grid-cols-6'
        }`}
      >
        {visibleItems.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-[10px] px-1 py-1.5 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                isActive
                  ? 'text-primary-text'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <Icon
                  className="h-[20px] w-[20px]"
                  strokeWidth={isActive ? 2.15 : 1.8}
                  aria-hidden="true"
                />
                {id === 'ventas' && cartItemCount > 0 && (
                  <span
                    aria-label={`${cartItemCount}`}
                    className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-white tabular-nums"
                  >
                    {cartItemCount > 99 ? '99+' : cartItemCount}
                  </span>
                )}
              </span>
              <span
                className={`text-[10px] leading-none whitespace-nowrap shrink-0 truncate max-w-full ${
                  isActive ? 'font-semibold text-primary-text' : 'font-medium text-text-secondary'
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
