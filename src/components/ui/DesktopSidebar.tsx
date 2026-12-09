import { BarChart3, Home, Package, Receipt, ShoppingBag, TrendingUp, User } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { MainTab } from '../../types/cuadralo';

interface DesktopSidebarProps {
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  cartItemCount?: number;
  canViewFinancials?: boolean;
}

export function CuadraloLogoMark({
  className = 'h-12 w-12',
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 48 48"
      preserveAspectRatio="xMidYMid meet"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`aspect-square shrink-0 ${className}`}
    >
      <path
        d="M24 5.5L40 14.25V31.75L24 40.5L8 31.75V14.25L24 5.5Z"
        fill="#FFFFFF"
        stroke="#2F80ED"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M24 5.5L40 14.25L24 23L8 14.25L24 5.5Z"
        fill="#EAF3FF"
        stroke="#2F80ED"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M24 23V40.5"
        stroke="#2F80ED"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M16 9.88L32 18.62"
        stroke="#2F80ED"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <circle
        cx="35.5"
        cy="34.5"
        r="9.5"
        fill="#2F80ED"
        stroke="#FFFFFF"
        strokeWidth="2.5"
      />
      <path
        d="M31.6 34.6L34.3 37.3L39.6 31.9"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function DesktopSidebar({
  activeTab,
  onSelectTab,
  cartItemCount = 0,
  canViewFinancials = true,
}: DesktopSidebarProps) {
  const { t } = useTranslation();
  const isProfileActive = activeTab === 'perfil';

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
    {
      id: 'oportunidades',
      label: t('growthInsights.navLabel'),
      icon: TrendingUp,
      financialOnly: true,
    },
  ];

  const visibleItems = navItems.filter(
    (item) => canViewFinancials || !item.financialOnly
  );

  return (
    <aside
      aria-label={t('nav.home')}
      className="hidden md:flex md:w-[260px] lg:w-[272px] md:shrink-0 md:flex-col md:justify-between md:border-r md:border-border md:bg-surface md:sticky md:top-0 md:h-dvh"
    >
      <div className="px-5 pt-6">
        <button
          type="button"
          onClick={() => onSelectTab('inicio')}
          className="flex w-full items-center gap-3.5 rounded-[12px] px-2.5 py-2.5 text-left hover:bg-surface-muted transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <CuadraloLogoMark className="h-[48px] w-[48px] lg:h-[56px] lg:w-[56px]" />
          <span className="text-[24px] lg:text-[26px] font-semibold leading-none tracking-[-0.025em] text-text-primary">
            Cuadralo
          </span>
        </button>

        <nav aria-label={t('nav.home')} className="mt-9 flex flex-col gap-2">
          {visibleItems.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex w-full min-h-[50px] items-center justify-between gap-3 rounded-[12px] px-3.5 py-2.5 text-[16px] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                  isActive
                    ? 'bg-primary-soft font-semibold text-primary-text'
                    : 'font-medium text-text-secondary hover:bg-surface-muted hover:text-text-primary'
                }`}
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <Icon
                    className={`h-[21px] w-[21px] shrink-0 ${
                      isActive ? 'text-primary-text' : 'text-text-secondary'
                    }`}
                    strokeWidth={isActive ? 2.1 : 1.85}
                    aria-hidden="true"
                  />
                  <span className="truncate">{label}</span>
                </span>

                {id === 'ventas' && cartItemCount > 0 && (
                  <span className="flex h-5 min-w-[22px] items-center justify-center rounded-full bg-primary px-1.5 text-[12px] font-semibold text-white tabular-nums">
                    {cartItemCount > 99 ? '99+' : cartItemCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-border-subtle px-5 py-5">
        <button
          type="button"
          onClick={() => onSelectTab('perfil')}
          aria-current={isProfileActive ? 'page' : undefined}
          className={`flex w-full min-h-[50px] items-center gap-3.5 rounded-[12px] px-3.5 py-2.5 text-[16px] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
            isProfileActive
              ? 'bg-primary-soft font-semibold text-primary-text'
              : 'font-medium text-text-secondary hover:bg-surface-muted hover:text-text-primary'
          }`}
        >
          <User
            className={`h-[21px] w-[21px] shrink-0 ${
              isProfileActive ? 'text-primary-text' : 'text-text-secondary'
            }`}
            strokeWidth={isProfileActive ? 2.1 : 1.85}
            aria-hidden="true"
          />
          <span className="truncate">{t('nav.account')}</span>
        </button>
      </div>
    </aside>
  );
}
