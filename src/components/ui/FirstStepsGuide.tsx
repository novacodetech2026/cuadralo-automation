import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Bot,
  Building2,
  Check,
  ChevronRight,
  Loader2,
  PackagePlus,
  Receipt,
  ShoppingBag,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { localizedCountryOptions } from '../../i18n/countries';
import { BUSINESS_TYPE_OPTIONS } from '../../screens/BusinessOnboardingScreen';
import { useCuadralo } from '../../store/CuadraloContext';
import type { BusinessType } from '../../types/cuadralo';

export function FirstStepsGuide() {
  const { t } = useTranslation();
  const {
    isLoading,
    onboardingState,
    currentBusiness,
    businessMembership,
    userLanguage,
    products,
    sales,
    expenses,
    aiMessages,
    navigateTo,
    setHomeMobileTab,
    dismissFirstSteps,
    markAIExploredForChecklist,
    updateCurrentBusinessDetails,
  } = useCuadralo();

  const isOwner = businessMembership?.role === 'owner' || !businessMembership;
  const [isBusinessModalOpen, setIsBusinessModalOpen] = useState(false);
  const [editBusinessName, setEditBusinessName] = useState(
    () => currentBusiness?.name ?? ''
  );
  const [editBusinessType, setEditBusinessType] = useState<string>(
    () => currentBusiness?.businessType ?? 'otro'
  );
  const [editCountry, setEditCountry] = useState<string>(
    () => currentBusiness?.country ?? 'República Dominicana'
  );
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const countryOpts = useMemo(
    () => localizedCountryOptions(editCountry, userLanguage),
    [editCountry, userLanguage]
  );

  useEffect(() => {
    if (!isBusinessModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSavingProfile) {
        setIsBusinessModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isBusinessModalOpen, isSavingProfile]);

  const hasExploredAI =
    aiMessages.length > 0 || Boolean(onboardingState?.firstStepsExploredAi);
  const hasCompleteBusinessProfile = Boolean(
    currentBusiness?.name?.trim() &&
      currentBusiness?.businessType?.trim() &&
      currentBusiness?.country?.trim()
  );

  const items = useMemo(() => {
    const base = [
      {
        id: 'product',
        label: t('dashboard.firstSteps.stepProductTitle'),
        done: products.length > 0,
        icon: PackagePlus,
        action: () => navigateTo('agregar-producto'),
      },
      {
        id: 'sale',
        label: t('dashboard.firstSteps.stepSaleTitle'),
        done: sales.length > 0,
        icon: ShoppingBag,
        action: () => navigateTo('ventas'),
      },
      {
        id: 'expense',
        label: t('expenses.newExpenseBtn'),
        done: expenses.length > 0,
        icon: Receipt,
        action: () => navigateTo('registrar-gasto'),
      },
      {
        id: 'ai',
        label: t('dashboard.firstSteps.stepAiTitle'),
        done: hasExploredAI,
        icon: Bot,
        action: () => {
          void markAIExploredForChecklist();
          if (typeof window !== 'undefined' && window.innerWidth < 1024) {
            setHomeMobileTab('ai');
          }
          window.requestAnimationFrame(() => {
            const el =
              document.querySelector(`[aria-label*="${t('ai.title')}"]`) ||
              document.querySelector('textarea');
            if (el instanceof HTMLElement) {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              const input = el.querySelector('textarea, input');
              if (input instanceof HTMLElement) {
                input.focus();
              } else {
                el.focus();
              }
            }
          });
        },
      },
    ];

    if (isOwner) {
      base.push({
        id: 'business',
        label: t('account.sections.business'),
        done: hasCompleteBusinessProfile,
        icon: Building2,
        action: () => {
          setEditBusinessName(currentBusiness?.name ?? '');
          setEditBusinessType(currentBusiness?.businessType ?? 'otro');
          setEditCountry(currentBusiness?.country ?? 'República Dominicana');
          setModalError(null);
          setIsBusinessModalOpen(true);
        },
      });
    }

    return base;
  }, [
    currentBusiness?.businessType,
    currentBusiness?.country,
    currentBusiness?.name,
    expenses.length,
    hasCompleteBusinessProfile,
    hasExploredAI,
    isOwner,
    markAIExploredForChecklist,
    navigateTo,
    products.length,
    sales.length,
    setHomeMobileTab,
    t,
  ]);

  if (
    isLoading ||
    !onboardingState ||
    onboardingState.firstStepsDismissed ||
    !currentBusiness
  ) {
    return null;
  }

  const completedCount = items.filter((item) => item.done).length;
  const progressPercent = (completedCount / items.length) * 100;

  async function handleSaveBusinessModal(e: FormEvent) {
    e.preventDefault();
    if (isSavingProfile || !isOwner) return;

    if (!editBusinessName.trim()) {
      setModalError(t('account.businessSection.missingBusinessName'));
      return;
    }

    setModalError(null);
    setIsSavingProfile(true);
    try {
      await updateCurrentBusinessDetails({
        name: editBusinessName.trim(),
        businessType: editBusinessType as BusinessType,
        country: editCountry.trim(),
      });
      setIsBusinessModalOpen(false);
    } catch (error) {
      setModalError(
        error instanceof Error ? error.message : t('common.errorGeneric')
      );
    } finally {
      setIsSavingProfile(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 pt-3 sm:px-5 sm:pt-5 md:px-8">
      <section
        aria-label={t('dashboard.firstSteps.title')}
        className="rounded-[16px] border border-border bg-surface p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-text-primary">
                {t('dashboard.firstSteps.title')}
              </h2>
              <span className="rounded-[7px] bg-primary-soft px-2 py-0.5 text-[12px] font-semibold text-primary-text tabular-nums">
                {t('dashboard.firstSteps.progress', {
                  done: completedCount,
                  total: items.length,
                })}
              </span>
            </div>
            <p className="text-[13px] text-text-secondary">
              {t('dashboard.firstSteps.subtitle')}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void dismissFirstSteps()}
            aria-label={t('dashboard.firstSteps.dismiss')}
            className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-[8px] border border-border bg-surface-muted px-2.5 py-1.5 text-[12px] font-medium text-text-secondary hover:bg-surface-control hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t('dashboard.firstSteps.dismiss')}</span>
          </button>
        </div>

        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
          <div
            className="h-full rounded-full bg-primary transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        <div
          className={`mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 ${
            items.length >= 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
          }`}
        >
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.action}
                className={`group flex items-center justify-between gap-2.5 rounded-[12px] border px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer ${
                  item.done
                    ? 'border-success/25 bg-success/[0.05] text-text-primary'
                    : 'border-border bg-surface-muted/70 text-text-primary hover:border-primary/40 hover:bg-primary-soft/40'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <div
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                      item.done
                        ? 'bg-success text-white'
                        : 'border border-border bg-surface text-text-secondary group-hover:border-primary group-hover:text-primary-text'
                    }`}
                  >
                    {item.done ? (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </div>
                  <span
                    className={`truncate text-[13px] font-medium ${
                      item.done ? 'text-success-text' : 'text-text-primary'
                    }`}
                  >
                    {item.label}
                  </span>
                </div>

                {!item.done && (
                  <ChevronRight
                    className="h-3.5 w-3.5 shrink-0 text-text-icon group-hover:text-primary-text"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </section>

      {isBusinessModalOpen && isOwner && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="business-profile-modal-title"
          onClick={() => {
            if (!isSavingProfile) setIsBusinessModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#17191C]/50 px-5 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[440px] rounded-[18px] border border-border bg-surface p-4 sm:p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <h3
                id="business-profile-modal-title"
                className="text-[18px] font-semibold text-text-primary"
              >
                {t('account.sections.business')}
              </h3>
              <button
                type="button"
                onClick={() => setIsBusinessModalOpen(false)}
                aria-label={t('common.close')}
                className="flex h-9 w-9 items-center justify-center rounded-[8px] text-text-secondary hover:bg-surface-muted hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveBusinessModal(e)}
              noValidate
              className="space-y-4"
            >
              <div>
                <label
                  htmlFor="guide-business-name"
                  className="block text-[13px] font-medium text-text-primary"
                >
                  {t('account.businessSection.commercialNameLabel')}
                </label>
                <input
                  id="guide-business-name"
                  type="text"
                  value={editBusinessName}
                  onChange={(e) => setEditBusinessName(e.target.value)}
                  className="mt-1.5 w-full min-h-[44px] rounded-[11px] border border-border bg-surface px-3.5 text-[14px] text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
              </div>

              <div>
                <label
                  htmlFor="guide-business-type"
                  className="block text-[13px] font-medium text-text-primary"
                >
                  {t('account.businessSection.businessTypeLabel')}
                </label>
                <select
                  id="guide-business-type"
                  value={editBusinessType}
                  onChange={(e) => setEditBusinessType(e.target.value)}
                  className="mt-1.5 w-full min-h-[44px] rounded-[11px] border border-border bg-surface px-3.5 text-[14px] text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                >
                  {BUSINESS_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {t(`onboarding.businessTypes.${opt.id}.label`)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="guide-business-country"
                  className="block text-[13px] font-medium text-text-primary"
                >
                  {t('account.businessSection.countryLabel')}
                </label>
                <select
                  id="guide-business-country"
                  value={editCountry}
                  onChange={(e) => setEditCountry(e.target.value)}
                  className="mt-1.5 w-full min-h-[44px] rounded-[11px] border border-border bg-surface px-3.5 text-[14px] text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                >
                  {countryOpts.map((opt) => (
                    <option key={opt.code} value={opt.value}>
                      {opt.name}
                    </option>
                  ))}
                </select>
              </div>

              {modalError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-[10px] border border-danger/25 bg-danger/10 px-3 py-2.5 text-[13px] text-danger-text"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setIsBusinessModalOpen(false)}
                  className="min-h-[42px] rounded-[10px] border border-border bg-surface px-4 text-[13px] font-medium text-text-primary hover:bg-surface-muted cursor-pointer whitespace-nowrap"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-[13px] font-semibold text-white hover:bg-primary-hover cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {isSavingProfile && (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                  )}
                  <span>{t('common.saveChanges')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
