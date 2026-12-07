import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bot,
  Building2,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  Laptop,
  Loader2,
  LogOut,
  Package,
  PackagePlus,
  Receipt,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CuadraloLogoMark } from '../components/ui';
import { getLocaleForLanguage, i18n, languages, type AccountLanguage } from '../i18n';
import { timezoneLabel } from '../i18n/account';
import { localizedCountryName, localizedCountryOptions } from '../i18n/countries';
import { businessRepository } from '../repositories';
import { useCuadralo } from '../store/CuadraloContext';
import type {
  BusinessType,
  OnboardingFocusArea,
  OnboardingInventoryChoice,
  SubscriptionBillingInterval,
  SubscriptionPlan,
  SubscriptionPlanCode,
} from '../types/cuadralo';
import {
  clampOnboardingStep,
  resolveHydratedOnboardingStep,
  type OnboardingHydrationTracker,
} from '../utils/onboardingNavigation';
import {
  computeAnnualMonthlyEquivalentCents,
  formatUsdCents,
} from '../utils/subscriptionEntitlements';

export const BUSINESS_TYPE_OPTIONS: Array<{
  id: BusinessType;
  label: string;
  description: string;
  icon: typeof Store;
}> = [
  { id: 'ropa', label: 'Tienda de ropa', description: 'Moda, calzado y accesorios', icon: Shirt },
  { id: 'colmado', label: 'Colmado o supermercado', description: 'Abarrotes, bebidas y consumo diario', icon: ShoppingCart },
  { id: 'restaurante', label: 'Restaurante', description: 'Comidas, cafetería o delivery', icon: UtensilsCrossed },
  { id: 'tecnologia', label: 'Tienda de tecnología', description: 'Electrónica, celulares y soporte', icon: Laptop },
  { id: 'belleza', label: 'Belleza y cuidado personal', description: 'Salón, cosméticos o barbería', icon: Sparkles },
  { id: 'ecommerce', label: 'Comercio electrónico', description: 'Ventas online y catálogos digitales', icon: ShoppingBag },
  { id: 'otro', label: 'Otro', description: 'Servicios, ferretería u otro giro', icon: Store },
];

export const COUNTRY_OPTIONS = [
  { value: 'República Dominicana', defaultCurrency: 'DOP' },
  { value: 'Estados Unidos', defaultCurrency: 'USD' },
  { value: 'México', defaultCurrency: 'MXN' },
  { value: 'Colombia', defaultCurrency: 'COP' },
  { value: 'España', defaultCurrency: 'EUR' },
  { value: 'Puerto Rico', defaultCurrency: 'USD' },
  { value: 'Otro', defaultCurrency: 'USD' },
];

const CURRENCY_CODES = ['DOP', 'USD', 'EUR', 'MXN', 'COP'] as const;

const FOCUS_AREA_ICONS: Record<OnboardingFocusArea, typeof ShoppingBag> = {
  ventas: ShoppingBag,
  inventario: Package,
  gastos: Receipt,
  reportes: BarChart3,
  ia: Bot,
};

const FOCUS_AREA_IDS: OnboardingFocusArea[] = [
  'ventas',
  'inventario',
  'gastos',
  'reportes',
  'ia',
];

function detectDefaultTimezone(): string {
  try {
    return (
      Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Santo_Domingo'
    );
  } catch {
    return 'America/Santo_Domingo';
  }
}

function isValidTimezone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function timezoneOptions(selected: string): string[] {
  const common = [
    'UTC',
    'America/Santo_Domingo',
    'America/Puerto_Rico',
    'America/New_York',
    'America/Chicago',
    'America/Denver',
    'America/Los_Angeles',
    'America/Phoenix',
    'America/Anchorage',
    'Pacific/Honolulu',
    'America/Mexico_City',
    'America/Tijuana',
    'America/Bogota',
    'America/Lima',
    'America/Caracas',
    'America/Panama',
    'America/Costa_Rica',
    'America/Guatemala',
    'America/Santiago',
    'America/Argentina/Buenos_Aires',
    'America/Sao_Paulo',
    'Europe/Madrid',
    'Atlantic/Canary',
    'Europe/London',
    'Europe/Paris',
    'Asia/Tokyo',
    'Australia/Sydney',
  ];
  const intl = Intl as typeof Intl & {
    supportedValuesOf?: (key: 'timeZone') => string[];
  };
  let all: string[] = [];
  try {
    all = intl.supportedValuesOf?.('timeZone') ?? [];
  } catch {
    // fallback
  }
  return [...new Set([selected, detectDefaultTimezone(), ...common, ...all])].filter(
    isValidTimezone
  );
}

export function getBusinessTypeLabel(type?: string): string {
  if (!type) return i18n.t('onboarding.businessTypes.otro.label');
  return i18n.t(`onboarding.businessTypes.${type}.label`, {
    defaultValue: i18n.t('onboarding.businessTypes.otro.label'),
  });
}

export function BusinessOnboardingScreen() {
  const { t } = useTranslation();
  const {
    authUser,
    profile,
    currentBusiness,
    onboardingState,
    dataLoadError,
    userLanguage,
    setUserLanguage,
    retryLoadBusinessData,
    saveOnboardingStep,
    saveOnboardingBusiness,
    finishOnboarding,
    subscriptionPlans,
    entitlements,
    refreshSubscriptionPlans,
    startBusinessTrial,
    signOut,
  } = useCuadralo();

  const initialStep = onboardingState?.onboardingStep ?? 1;
  const draft = onboardingState?.onboardingData ?? {};

  const [step, setStep] = useState<number>(() =>
    clampOnboardingStep(initialStep)
  );
  const hydrationTrackerRef = useRef<OnboardingHydrationTracker>({
    hydratedUserId: authUser?.id && onboardingState ? authUser.id : null,
  });

  // Step 1
  const [displayName, setDisplayName] = useState<string>(
    () =>
      draft.displayName ||
      onboardingState?.displayName ||
      profile.fullName ||
      authUser?.displayName ||
      ''
  );

  // Step 2
  const [businessName, setBusinessName] = useState<string>(
    () => currentBusiness?.name || draft.businessName || ''
  );
  const [businessType, setBusinessType] = useState<BusinessType | undefined>(
    () =>
      (currentBusiness?.businessType as BusinessType | undefined) ||
      draft.businessType
  );
  const [country, setCountry] = useState<string>(
    () => currentBusiness?.country || draft.country || 'República Dominicana'
  );
  const [currency, setCurrency] = useState<string>(
    () => currentBusiness?.currency || draft.currency || 'DOP'
  );
  const [currencyTouched, setCurrencyTouched] = useState<boolean>(
    Boolean(currentBusiness?.currency || draft.currency)
  );
  const [timezone, setTimezone] = useState<string>(
    () => currentBusiness?.timezone || draft.timezone || detectDefaultTimezone()
  );

  const zones = useMemo(() => timezoneOptions(timezone), [timezone]);
  const localizedCountries = useMemo(
    () => localizedCountryOptions(country, userLanguage),
    [country, userLanguage]
  );

  // Step 3
  const [focusAreas, setFocusAreas] = useState<OnboardingFocusArea[]>(() => {
    if (currentBusiness?.focusAreas && currentBusiness.focusAreas.length > 0) {
      return currentBusiness.focusAreas;
    }
    if (draft.focusAreas && draft.focusAreas.length > 0) {
      return draft.focusAreas;
    }
    return ['ventas', 'inventario'];
  });

  // Step 4
  const [inventoryChoice, setInventoryChoice] =
    useState<OnboardingInventoryChoice>(
      () => draft.inventoryChoice || 'add_first_product'
    );

  // Step 5 — Plan selection & 7-day trial
  const [selectedPlanCode, setSelectedPlanCode] = useState<SubscriptionPlanCode>(
    () => draft.selectedPlanCode || 'pro'
  );
  const [selectedBillingInterval, setSelectedBillingInterval] =
    useState<SubscriptionBillingInterval>(
      () => draft.selectedBillingInterval || 'monthly'
    );
  const [isLoadingPlans, setIsLoadingPlans] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (subscriptionPlans.length === 0) {
      setIsLoadingPlans(true);
      void refreshSubscriptionPlans()
        .catch(() => undefined)
        .finally(() => setIsLoadingPlans(false));
    }
  }, [refreshSubscriptionPlans, subscriptionPlans.length]);

  const sortedPlans = useMemo(
    () => [...subscriptionPlans].sort((a, b) => a.sortOrder - b.sortOrder),
    [subscriptionPlans]
  );

  // Hydrate saved step at most once per authenticated user session so manual
  // back/forward navigation is never overridden by state updates.
  useEffect(() => {
    const hydratedStep = resolveHydratedOnboardingStep(
      hydrationTrackerRef.current,
      authUser?.id,
      onboardingState?.onboardingStep
    );
    if (hydratedStep !== null) {
      setStep(hydratedStep);
    }
  }, [authUser?.id, onboardingState?.onboardingStep]);

  const progressPercent = useMemo(() => (step / 5) * 100, [step]);

  function handleCountryChange(nextCountry: string) {
    setCountry(nextCountry);
    if (!currencyTouched) {
      const match = COUNTRY_OPTIONS.find((c) => c.value === nextCountry);
      if (match?.defaultCurrency) {
        setCurrency(match.defaultCurrency);
      }
    }
  }

  function toggleFocusArea(area: OnboardingFocusArea) {
    setErrorMessage(null);
    setFocusAreas((prev) =>
      prev.includes(area) ? prev.filter((item) => item !== area) : [...prev, area]
    );
  }

  async function handleStep1Submit(e: FormEvent) {
    e.preventDefault();
    if (isSaving) return;

    const cleanName = displayName.trim();
    if (!cleanName) {
      setErrorMessage(t('onboarding.errors.missingName'));
      return;
    }

    setErrorMessage(null);
    setIsSaving(true);
    try {
      await saveOnboardingStep(2, { displayName: cleanName }, cleanName, userLanguage);
      setStep(2);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t('onboarding.errors.saveFailed')
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleStep2Submit(e: FormEvent) {
    e.preventDefault();
    if (isSaving) return;

    const cleanBusinessName = businessName.trim();
    if (!cleanBusinessName) {
      setErrorMessage(t('onboarding.errors.missingBusinessName'));
      return;
    }

    if (!isValidTimezone(timezone)) {
      setErrorMessage(t('onboarding.errors.invalidTimezone'));
      return;
    }

    if (!businessType) {
      setErrorMessage(t('onboarding.errors.missingBusinessType'));
      return;
    }

    setErrorMessage(null);
    setIsSaving(true);
    try {
      await saveOnboardingBusiness({
        name: cleanBusinessName,
        businessType,
        country: country.trim() || 'República Dominicana',
        currency,
        timezone: timezone.trim() || 'America/Santo_Domingo',
        focusAreas,
        displayName: displayName.trim() || undefined,
      });
      setStep(3);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t('onboarding.errors.saveFailed')
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleStep3Submit(e: FormEvent) {
    e.preventDefault();
    if (isSaving) return;

    if (focusAreas.length === 0) {
      setErrorMessage(t('onboarding.errors.missingFocusArea'));
      return;
    }

    setErrorMessage(null);
    setIsSaving(true);
    try {
      if (currentBusiness?.id) {
        await businessRepository.updateBusinessDetails(currentBusiness.id, {
          focusAreas,
        });
      }
      await saveOnboardingStep(4, { focusAreas });
      setStep(4);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t('onboarding.errors.saveFailed')
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleStep4Submit(e: FormEvent) {
    e.preventDefault();
    if (isSaving) return;

    if (inventoryChoice === 'import_csv') {
      setErrorMessage(t('onboarding.errors.csvNotAvailable'));
      return;
    }

    setErrorMessage(null);
    setIsSaving(true);
    try {
      await saveOnboardingStep(5, {
        inventoryChoice,
        selectedPlanCode,
        selectedBillingInterval,
      });
      setStep(5);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t('onboarding.errors.saveFailed')
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleEnterCuadralo() {
    if (isSaving) return;
    setErrorMessage(null);
    setIsSaving(true);
    try {
      const businessId = currentBusiness?.id ?? draft.businessId;
      if (
        businessId &&
        (!entitlements ||
          (entitlements.subscription.status === 'inactive' &&
            !entitlements.subscription.trialUsed))
      ) {
        await startBusinessTrial(
          selectedPlanCode,
          selectedBillingInterval,
          businessId
        );
      }
      await finishOnboarding({
        targetRoute:
          inventoryChoice === 'add_first_product' ? 'agregar-producto' : 'inicio',
        inventoryChoice,
      });
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t('onboarding.errors.saveFailed')
      );
      setIsSaving(false);
    }
  }

  function goBackToStep(targetStep: number) {
    setErrorMessage(null);
    setStep(targetStep);
  }

  return (
    <div className="relative min-h-dvh bg-[#F8FAFC] text-[#17191C] overflow-x-clip flex flex-col">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'linear-gradient(180deg, #FFFFFF 0%, #F7F9FC 55%, #F4F7FB 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          backgroundImage:
            'radial-gradient(rgba(15, 23, 42, 0.068) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-36 left-1/2 h-[480px] w-[620px] -translate-x-1/2 rounded-full blur-[120px]"
        style={{
          background:
            'radial-gradient(circle, rgba(234,243,255,0.95) 0%, rgba(47,128,237,0.08) 45%, rgba(255,255,255,0) 75%)',
        }}
      />

      <header className="relative z-10 border-b border-[#E6EAF2] bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[920px] items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <CuadraloLogoMark className="h-10 w-10 sm:h-11 sm:w-11" />
            <span className="text-[21px] sm:text-[22px] font-semibold leading-none tracking-[-0.02em] text-[#17191C]">
              Cuadralo
            </span>
          </div>

          <div className="flex items-center gap-4">
            <span className="text-[12px] font-semibold text-[#526075] tabular-nums">
              {t('onboarding.stepOf', { step, total: 5 })}
            </span>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center justify-center gap-1.5 rounded-[9px] border border-[#DCE2EC] bg-white px-3 py-1.5 text-[12px] font-medium text-[#475569] hover:bg-[#F8FAFC] hover:text-[#17191C] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{t('onboarding.signOut')}</span>
            </button>
          </div>
        </div>

        <div className="h-[2.5px] w-full bg-[#E9EEF5]">
          <div
            className="h-full bg-[#2F80ED] transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-[720px] flex-1 flex-col justify-center px-5 py-8 sm:px-8 sm:py-12">
        {dataLoadError ? (
          <section className="rounded-[22px] border border-[#E4E9F1] bg-white p-6 sm:p-8 space-y-5 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_24px_56px_-22px_rgba(15,23,42,0.12)]">
            <div
              role="alert"
              className="flex items-start gap-3 rounded-[12px] border border-[#E5484D]/25 bg-[#FEF2F2] px-4 py-3.5 text-[14px] text-[#B42328]"
            >
              <AlertCircle
                className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#DC2626]"
                aria-hidden="true"
              />
              <span>{dataLoadError}</span>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => void retryLoadBusinessData()}
                className="flex flex-1 min-h-[46px] items-center justify-center rounded-[12px] bg-[#2F80ED] px-4 text-[14px] font-semibold text-white hover:bg-[#1D64D8] cursor-pointer whitespace-nowrap"
              >
                {t('onboarding.retryConnection')}
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex min-h-[46px] items-center justify-center gap-2 rounded-[12px] border border-[#DCE2EC] bg-white px-4 text-[14px] font-medium text-[#17191C] hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap"
              >
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('onboarding.signOut')}</span>
              </button>
            </div>
          </section>
        ) : (
          <section className="rounded-[22px] border border-[#E4E9F1] bg-white p-6 sm:p-8 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_24px_56px_-22px_rgba(15,23,42,0.12)]">
            {step === 1 && (
              <form
                onSubmit={(e) => void handleStep1Submit(e)}
                noValidate
                className="space-y-6"
              >
                <div className="space-y-2">
                  <span className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#2F80ED]/20 bg-[#EAF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D64D8]">
                    {t('onboarding.welcomeBadge')}
                  </span>
                  <h1 className="text-[28px] sm:text-[32px] font-semibold leading-[1.15] tracking-[-0.03em] text-[#17191C]">
                    {t('onboarding.welcomeTitle')}
                  </h1>
                  <p className="text-[15px] leading-relaxed text-[#526075]">
                    {t('onboarding.welcomeSubtitle')}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="onboarding-display-name"
                    className="block text-[13px] font-medium text-[#1E293B]"
                  >
                    {t('onboarding.namePrompt')}
                  </label>
                  <input
                    id="onboarding-display-name"
                    type="text"
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder={t('onboarding.namePlaceholder')}
                    className="mt-1.5 w-full min-h-[48px] rounded-[12px] border border-[#DCE2EC] bg-[#FCFDFF] px-3.5 text-[15px] text-[#17191C] placeholder:text-[#94A3B8] transition-colors hover:border-[#CBD5E1] focus:border-[#2F80ED] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#2F80ED]/12"
                  />
                  <p className="mt-1.5 text-[12px] text-[#64748B]">
                    {t('onboarding.nameHint', { email: authUser?.email || '' })}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="onboarding-language"
                    className="block text-[13px] font-medium text-[#1E293B]"
                  >
                    {t('onboarding.languageLabel')}
                  </label>
                  <select
                    id="onboarding-language"
                    value={userLanguage}
                    onChange={(e) =>
                      void setUserLanguage(e.target.value as AccountLanguage)
                    }
                    className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-[#DCE2EC] bg-[#FCFDFF] px-3.5 text-[14px] text-[#17191C] transition-colors hover:border-[#CBD5E1] focus:border-[#2F80ED] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#2F80ED]/12"
                  >
                    {languages.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.name}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1.5 text-[12px] text-[#64748B]">
                    {t('onboarding.languageHint')}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 pt-1">
                  <div className="rounded-[12px] border border-[#E6EAF2] bg-[#F8FAFC] p-3.5">
                    <p className="text-[12px] font-semibold text-[#17191C]">
                      {t('onboarding.summary1Title')}
                    </p>
                    <p className="mt-1 text-[12px] text-[#526075]">
                      {t('onboarding.summary1Desc')}
                    </p>
                  </div>
                  <div className="rounded-[12px] border border-[#E6EAF2] bg-[#F8FAFC] p-3.5">
                    <p className="text-[12px] font-semibold text-[#17191C]">
                      {t('onboarding.summary2Title')}
                    </p>
                    <p className="mt-1 text-[12px] text-[#526075]">
                      {t('onboarding.summary2Desc')}
                    </p>
                  </div>
                  <div className="rounded-[12px] border border-[#E6EAF2] bg-[#F8FAFC] p-3.5">
                    <p className="text-[12px] font-semibold text-[#17191C]">
                      {t('onboarding.summary3Title')}
                    </p>
                    <p className="mt-1 text-[12px] text-[#526075]">
                      {t('onboarding.summary3Desc')}
                    </p>
                  </div>
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-[12px] border border-[#E5484D]/25 bg-[#FEF2F2] px-3.5 py-3 text-[13px] text-[#B42328]"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]"
                      aria-hidden="true"
                    />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex w-full min-h-[48px] items-center justify-center gap-2 rounded-[12px] bg-[#2F80ED] px-5 text-[15px] font-semibold text-white shadow-[0_1px_2px_rgba(15,23,42,0.08),0_8px_20px_-8px_rgba(47,128,237,0.55)] hover:bg-[#1D64D8] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {isSaving && (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                  )}
                  <span>{t('onboarding.startBtn')}</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              </form>
            )}

            {step === 2 && (
              <form
                onSubmit={(e) => void handleStep2Submit(e)}
                noValidate
                className="space-y-6"
              >
                <div className="space-y-1.5">
                  <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] text-[#17191C]">
                    {t('onboarding.businessSetupTitle')}
                  </h1>
                  <p className="text-[14px] text-[#526075]">
                    {t('onboarding.businessSetupSubtitle')}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="onboarding-business-name"
                    className="block text-[13px] font-medium text-[#1E293B]"
                  >
                    {t('onboarding.commercialName')}
                  </label>
                  <input
                    id="onboarding-business-name"
                    type="text"
                    value={businessName}
                    onChange={(e) => {
                      setBusinessName(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder={t('onboarding.commercialNamePlaceholder')}
                    className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-[#DCE2EC] bg-[#FCFDFF] px-3.5 text-[15px] text-[#17191C] placeholder:text-[#94A3B8] transition-colors hover:border-[#CBD5E1] focus:border-[#2F80ED] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#2F80ED]/12"
                  />
                </div>

                <div className="space-y-2.5">
                  <span className="block text-[13px] font-medium text-[#1E293B]">
                    {t('onboarding.businessTypeLabel')}
                  </span>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {BUSINESS_TYPE_OPTIONS.map((item) => {
                      const Icon = item.icon;
                      const isSelected = businessType === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setBusinessType(item.id);
                            if (errorMessage) setErrorMessage(null);
                          }}
                          aria-pressed={isSelected}
                          className={`flex items-start gap-3 rounded-[13px] border p-3.5 text-left transition-all cursor-pointer ${
                            isSelected
                              ? 'border-[#2F80ED] bg-[#EAF3FF]/75 shadow-[0_0_0_1px_rgba(47,128,237,0.18)]'
                              : 'border-[#E4E9F1] bg-[#F8FAFC]/80 hover:border-[#CBD5E1] hover:bg-white'
                          }`}
                        >
                          <div
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border ${
                              isSelected
                                ? 'border-[#CFE2FF] bg-white text-[#2F80ED]'
                                : 'border-[#E4E9F1] bg-white text-[#64748B]'
                            }`}
                          >
                            <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-semibold text-[#17191C]">
                              {t(`onboarding.businessTypes.${item.id}.label`)}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#526075]">
                              {t(`onboarding.businessTypes.${item.id}.description`)}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="onboarding-country"
                      className="block text-[13px] font-medium text-[#1E293B]"
                    >
                      {t('onboarding.countryLabel')}
                    </label>
                    <select
                      id="onboarding-country"
                      value={country}
                      onChange={(e) => handleCountryChange(e.target.value)}
                      className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-[#DCE2EC] bg-[#FCFDFF] px-3.5 text-[14px] text-[#17191C] transition-colors hover:border-[#CBD5E1] focus:border-[#2F80ED] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#2F80ED]/12"
                    >
                      {localizedCountries.map((opt) => (
                        <option key={opt.code} value={opt.value}>
                          {opt.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="onboarding-currency"
                      className="block text-[13px] font-medium text-[#1E293B]"
                    >
                      {t('onboarding.mainCurrencyLabel')}
                    </label>
                    <select
                      id="onboarding-currency"
                      value={currency}
                      onChange={(e) => {
                        setCurrency(e.target.value);
                        setCurrencyTouched(true);
                      }}
                      className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-[#DCE2EC] bg-[#FCFDFF] px-3.5 text-[14px] text-[#17191C] transition-colors hover:border-[#CBD5E1] focus:border-[#2F80ED] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#2F80ED]/12"
                    >
                      {CURRENCY_CODES.map((code) => (
                        <option key={code} value={code}>
                          {t(`onboarding.currencies.${code}`)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="onboarding-timezone"
                    className="block text-[13px] font-medium text-[#1E293B]"
                  >
                    {t('onboarding.timezoneLabel')}
                  </label>
                  <select
                    id="onboarding-timezone"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="mt-1.5 w-full min-h-[46px] rounded-[11px] border border-[#DCE2EC] bg-[#FCFDFF] px-3.5 text-[14px] text-[#17191C] placeholder:text-[#94A3B8] transition-colors hover:border-[#CBD5E1] focus:border-[#2F80ED] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#2F80ED]/12"
                  >
                    {zones.map((zone) => (
                      <option key={zone} value={zone}>
                        {timezoneLabel(zone, userLanguage)}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1.5 text-[12px] text-[#64748B]">
                    {t('onboarding.timezoneDetectedHint', {
                      zone: timezoneLabel(detectDefaultTimezone(), userLanguage),
                    })}
                  </p>
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-[12px] border border-[#E5484D]/25 bg-[#FEF2F2] px-3.5 py-3 text-[13px] text-[#B42328]"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]"
                      aria-hidden="true"
                    />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => goBackToStep(1)}
                    className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-[12px] border border-[#DCE2EC] bg-white px-4 text-[14px] font-medium text-[#475569] hover:bg-[#F8FAFC] hover:text-[#17191C] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('common.back')}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isSaving}
                    className="inline-flex flex-1 min-h-[46px] items-center justify-center gap-2 rounded-[12px] bg-[#2F80ED] px-5 text-[15px] font-semibold text-white shadow-[0_1px_2px_rgba(15,23,42,0.08),0_8px_20px_-8px_rgba(47,128,237,0.55)] hover:bg-[#1D64D8] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    {isSaving && (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                    )}
                    <span>{isSaving ? t('common.saving') : t('common.continue')}</span>
                    {!isSaving && <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  </button>
                </div>
              </form>
            )}

            {step === 3 && (
              <form
                onSubmit={(e) => void handleStep3Submit(e)}
                noValidate
                className="space-y-6"
              >
                <div className="space-y-1.5">
                  <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] text-[#17191C]">
                    {t('onboarding.focusTitle')}
                  </h1>
                  <p className="text-[14px] text-[#526075]">
                    {t('onboarding.focusSubtitle')}
                  </p>
                </div>

                <div className="space-y-2.5">
                  {FOCUS_AREA_IDS.map((areaId) => {
                    const Icon = FOCUS_AREA_ICONS[areaId];
                    const selected = focusAreas.includes(areaId);
                    return (
                      <button
                        key={areaId}
                        type="button"
                        onClick={() => toggleFocusArea(areaId)}
                        aria-pressed={selected}
                        className={`flex w-full items-center justify-between gap-4 rounded-[14px] border p-4 text-left transition-all cursor-pointer ${
                          selected
                            ? 'border-[#2F80ED] bg-[#EAF3FF]/75 shadow-[0_0_0_1px_rgba(47,128,237,0.18)]'
                            : 'border-[#E4E9F1] bg-[#F8FAFC]/80 hover:border-[#CBD5E1] hover:bg-white'
                        }`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] border ${
                              selected
                                ? 'border-[#CFE2FF] bg-white text-[#2F80ED]'
                                : 'border-[#E4E9F1] bg-white text-[#64748B]'
                            }`}
                          >
                            <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[14px] font-semibold text-[#17191C]">
                              {t(`onboarding.focusAreas.${areaId}.label`)}
                            </p>
                            <p className="mt-0.5 text-[12px] text-[#526075]">
                              {t(`onboarding.focusAreas.${areaId}.description`)}
                            </p>
                          </div>
                        </div>

                        <div
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border transition-colors ${
                            selected
                              ? 'border-[#2F80ED] bg-[#2F80ED] text-white'
                              : 'border-[#CBD5E1] bg-white'
                          }`}
                        >
                          {selected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-[12px] border border-[#E5484D]/25 bg-[#FEF2F2] px-3.5 py-3 text-[13px] text-[#B42328]"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]"
                      aria-hidden="true"
                    />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => goBackToStep(2)}
                    className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-[12px] border border-[#DCE2EC] bg-white px-4 text-[14px] font-medium text-[#475569] hover:bg-[#F8FAFC] hover:text-[#17191C] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('common.back')}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isSaving}
                    className="inline-flex flex-1 min-h-[46px] items-center justify-center gap-2 rounded-[12px] bg-[#2F80ED] px-5 text-[15px] font-semibold text-white shadow-[0_1px_2px_rgba(15,23,42,0.08),0_8px_20px_-8px_rgba(47,128,237,0.55)] hover:bg-[#1D64D8] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    {isSaving && (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                    )}
                    <span>{isSaving ? t('common.saving') : t('common.continue')}</span>
                    {!isSaving && <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  </button>
                </div>
              </form>
            )}

            {step === 4 && (
              <form
                onSubmit={(e) => void handleStep4Submit(e)}
                noValidate
                className="space-y-6"
              >
                <div className="space-y-1.5">
                  <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] text-[#17191C]">
                    {t('onboarding.inventoryTitle')}
                  </h1>
                  <p className="text-[14px] text-[#526075]">
                    {t('onboarding.inventorySubtitle')}
                  </p>
                </div>

                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => {
                      setInventoryChoice('add_first_product');
                      setErrorMessage(null);
                    }}
                    aria-pressed={inventoryChoice === 'add_first_product'}
                    className={`flex w-full items-start gap-4 rounded-[14px] border p-4 text-left transition-all cursor-pointer ${
                      inventoryChoice === 'add_first_product'
                        ? 'border-[#2F80ED] bg-[#EAF3FF]/75 shadow-[0_0_0_1px_rgba(47,128,237,0.18)]'
                        : 'border-[#E4E9F1] bg-[#F8FAFC]/80 hover:border-[#CBD5E1] hover:bg-white'
                    }`}
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] border ${
                        inventoryChoice === 'add_first_product'
                          ? 'border-[#CFE2FF] bg-white text-[#2F80ED]'
                          : 'border-[#E4E9F1] bg-white text-[#64748B]'
                      }`}
                    >
                      <PackagePlus className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[14px] font-semibold text-[#17191C]">
                          {t('onboarding.addFirstProductTitle')}
                        </p>
                        <span className="rounded-[6px] bg-[#EAF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D64D8] whitespace-nowrap shrink-0">
                          {t('common.recommended')}
                        </span>
                      </div>
                      <p className="mt-1 text-[12px] text-[#526075]">
                        {t('onboarding.addFirstProductDesc')}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setInventoryChoice('import_csv');
                      setErrorMessage(null);
                    }}
                    aria-pressed={inventoryChoice === 'import_csv'}
                    className={`flex w-full items-start gap-4 rounded-[14px] border p-4 text-left transition-all cursor-pointer ${
                      inventoryChoice === 'import_csv'
                        ? 'border-[#F59E0B]/40 bg-[#FFFBEB]'
                        : 'border-[#E4E9F1] bg-[#F8FAFC]/60 hover:border-[#CBD5E1] hover:bg-white'
                    }`}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] border border-[#E4E9F1] bg-white text-[#64748B]">
                      <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[14px] font-semibold text-[#334155]">
                          {t('onboarding.importCsvTitle')}
                        </p>
                        <span className="rounded-[6px] border border-[#DCE2EC] bg-white px-2 py-0.5 text-[11px] font-medium text-[#64748B] whitespace-nowrap shrink-0">
                          {t('common.soon')}
                        </span>
                      </div>
                      <p className="mt-1 text-[12px] text-[#526075]">
                        {t('onboarding.importCsvDesc')}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setInventoryChoice('configure_later');
                      setErrorMessage(null);
                    }}
                    aria-pressed={inventoryChoice === 'configure_later'}
                    className={`flex w-full items-start gap-4 rounded-[14px] border p-4 text-left transition-all cursor-pointer ${
                      inventoryChoice === 'configure_later'
                        ? 'border-[#2F80ED] bg-[#EAF3FF]/75 shadow-[0_0_0_1px_rgba(47,128,237,0.18)]'
                        : 'border-[#E4E9F1] bg-[#F8FAFC]/80 hover:border-[#CBD5E1] hover:bg-white'
                    }`}
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] border ${
                        inventoryChoice === 'configure_later'
                          ? 'border-[#CFE2FF] bg-white text-[#2F80ED]'
                          : 'border-[#E4E9F1] bg-white text-[#64748B]'
                      }`}
                    >
                      <Building2 className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[14px] font-semibold text-[#17191C]">
                        {t('onboarding.configureLaterTitle')}
                      </p>
                      <p className="mt-1 text-[12px] text-[#526075]">
                        {t('onboarding.configureLaterDesc')}
                      </p>
                    </div>
                  </button>
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-[12px] border border-[#F59E0B]/30 bg-[#FFFBEB] px-3.5 py-3 text-[13px] text-[#92400E]"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]"
                      aria-hidden="true"
                    />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => goBackToStep(3)}
                    className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-[12px] border border-[#DCE2EC] bg-white px-4 text-[14px] font-medium text-[#475569] hover:bg-[#F8FAFC] hover:text-[#17191C] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('common.back')}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isSaving || inventoryChoice === 'import_csv'}
                    className="inline-flex flex-1 min-h-[46px] items-center justify-center gap-2 rounded-[12px] bg-[#2F80ED] px-5 text-[15px] font-semibold text-white shadow-[0_1px_2px_rgba(15,23,42,0.08),0_8px_20px_-8px_rgba(47,128,237,0.55)] hover:bg-[#1D64D8] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    {isSaving && (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                    )}
                    <span>
                      {inventoryChoice === 'add_first_product'
                        ? t('onboarding.addFirstProductTitle')
                        : t('common.continue')}
                    </span>
                    {!isSaving && <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  </button>
                </div>
              </form>
            )}

            {step === 5 && (
              <div className="space-y-6">
                <div className="space-y-2 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[#CFE2FF] bg-[#EAF3FF] text-[#2F80ED]">
                    <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h1 className="text-[24px] sm:text-[28px] font-semibold tracking-[-0.03em] text-[#17191C]">
                    {t('subscription.onboarding.title')}
                  </h1>
                  <p className="mx-auto max-w-[500px] text-[14px] leading-relaxed text-[#526075]">
                    {t('subscription.onboarding.subtitle', {
                      business: currentBusiness?.name || businessName,
                    })}
                  </p>
                  <p className="text-[13px] font-medium text-[#1D64D8]">
                    {t('subscription.trialNoCardNote')}
                  </p>
                </div>

                {/* Billing interval toggle */}
                <div className="flex justify-center">
                  <div
                    role="group"
                    aria-label={t('subscription.billingIntervalLabel')}
                    className="inline-flex rounded-[11px] border border-[#DCE2EC] bg-[#F1F5F9] p-1"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedBillingInterval('monthly')}
                      className={`rounded-[8px] px-4 py-1.5 text-[13px] font-semibold transition-colors cursor-pointer ${
                        selectedBillingInterval === 'monthly'
                          ? 'bg-white text-[#17191C] shadow-xs'
                          : 'text-[#526075] hover:text-[#17191C]'
                      }`}
                    >
                      {t('subscription.interval.monthly')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedBillingInterval('annual')}
                      className={`rounded-[8px] px-4 py-1.5 text-[13px] font-semibold transition-colors cursor-pointer ${
                        selectedBillingInterval === 'annual'
                          ? 'bg-white text-[#17191C] shadow-xs'
                          : 'text-[#526075] hover:text-[#17191C]'
                      }`}
                    >
                      {t('subscription.interval.annualSave20')}
                    </button>
                  </div>
                </div>

                {/* Plans rendered strictly from backend subscription_plans */}
                {isLoadingPlans && sortedPlans.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-[13px] text-[#526075]">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>{t('common.loading')}</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                    {sortedPlans.map((plan: SubscriptionPlan) => {
                      const selected = selectedPlanCode === plan.code;
                      const locale = getLocaleForLanguage(userLanguage);
                      const monthlyEquiv = computeAnnualMonthlyEquivalentCents(
                        plan.annualPriceCents
                      );
                      const prodFeature = plan.features.products;
                      const teamFeature = plan.features.team_members;
                      const aiFeature = plan.features.ai_queries;

                      return (
                        <button
                          key={plan.code}
                          type="button"
                          onClick={() => {
                            setSelectedPlanCode(plan.code);
                            setErrorMessage(null);
                          }}
                          aria-pressed={selected}
                          className={`flex flex-col justify-between rounded-[14px] border p-4 text-left transition-all cursor-pointer ${
                            selected
                              ? 'border-[#2F80ED] bg-[#EAF3FF]/65 shadow-[0_0_0_1px_rgba(47,128,237,0.2)]'
                              : 'border-[#E4E9F1] bg-white hover:border-[#CBD5E1]'
                          }`}
                        >
                          <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[15px] font-semibold text-[#17191C]">
                                {plan.name}
                              </span>
                              {plan.code === 'pro' && (
                                <span className="rounded-[6px] bg-[#EAF3FF] px-2 py-0.5 text-[10px] font-semibold text-[#1D64D8]">
                                  {t('common.recommended')}
                                </span>
                              )}
                            </div>

                            <div>
                              <div className="flex items-baseline gap-1">
                                <span className="text-[22px] font-bold tracking-[-0.02em] text-[#17191C] tabular-nums">
                                  {formatUsdCents(
                                    selectedBillingInterval === 'annual'
                                      ? monthlyEquiv
                                      : plan.monthlyPriceCents,
                                    locale
                                  )}
                                </span>
                                <span className="text-[11px] text-[#64748B]">
                                  {t('subscription.perMonth')}
                                </span>
                              </div>
                              {selectedBillingInterval === 'annual' && (
                                <p className="mt-0.5 text-[11px] font-medium text-[#15803D]">
                                  {t('subscription.billedAnnuallyTotal', {
                                    total: formatUsdCents(
                                      plan.annualPriceCents,
                                      locale
                                    ),
                                    discount: plan.annualDiscountPercentage,
                                  })}
                                </p>
                              )}
                            </div>

                            <ul className="space-y-1.5 text-[12px] text-[#334155]">
                              {prodFeature && (
                                <li className="flex items-start gap-1.5">
                                  <Check
                                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2F80ED]"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {prodFeature.unlimited
                                      ? t('subscription.planHighlights.productsUnlimited')
                                      : t('subscription.planHighlights.productsLimited', {
                                          count: prodFeature.limit ?? 0,
                                        })}
                                  </span>
                                </li>
                              )}
                              {teamFeature && (
                                <li className="flex items-start gap-1.5">
                                  <Check
                                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2F80ED]"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {teamFeature.unlimited
                                      ? t('subscription.planHighlights.teamUnlimited')
                                      : t('subscription.planHighlights.teamLimited', {
                                          count: teamFeature.limit ?? 1,
                                        })}
                                  </span>
                                </li>
                              )}
                              {aiFeature && (
                                <li className="flex items-start gap-1.5">
                                  <Check
                                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2F80ED]"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {aiFeature.unlimited
                                      ? t('subscription.planHighlights.aiUnlimited')
                                      : t('subscription.planHighlights.aiLimited', {
                                          count: aiFeature.limit ?? 0,
                                        })}
                                  </span>
                                </li>
                              )}
                              {plan.features.advanced_reports?.enabled && (
                                <li className="flex items-start gap-1.5">
                                  <Check
                                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2F80ED]"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {t('subscription.planHighlights.advancedReports')}
                                  </span>
                                </li>
                              )}
                              {plan.features.bulk_import?.enabled && (
                                <li className="flex items-start gap-1.5">
                                  <Check
                                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2F80ED]"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {t('subscription.planHighlights.bulkImport')}
                                  </span>
                                </li>
                              )}
                              {plan.features.priority_support?.enabled && (
                                <li className="flex items-start gap-1.5">
                                  <Check
                                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2F80ED]"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {t('subscription.planHighlights.prioritySupport')}
                                  </span>
                                </li>
                              )}
                            </ul>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="rounded-[12px] border border-[#E6EAF2] bg-[#F8FAFC] px-4 py-3 text-[12px] text-[#526075] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong className="text-[#17191C]">
                      {currentBusiness?.name || businessName}
                    </strong>{' '}
                    ·{' '}
                    {localizedCountryName(
                      currentBusiness?.country || country,
                      userLanguage
                    )}{' '}
                    · {currentBusiness?.currency || currency}
                  </span>
                  <span>
                    {timezoneLabel(
                      currentBusiness?.timezone || timezone,
                      userLanguage
                    )}
                  </span>
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-[12px] border border-[#E5484D]/25 bg-[#FEF2F2] px-3.5 py-3 text-[13px] text-[#B42328]"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]"
                      aria-hidden="true"
                    />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => goBackToStep(4)}
                    className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-[12px] border border-[#DCE2EC] bg-white px-4 text-[14px] font-medium text-[#475569] hover:bg-[#F8FAFC] hover:text-[#17191C] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('common.back')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSaving || sortedPlans.length === 0}
                    onClick={() => void handleEnterCuadralo()}
                    className="inline-flex flex-1 min-h-[48px] items-center justify-center gap-2 rounded-[12px] bg-[#2F80ED] px-5 text-[15px] font-semibold text-white shadow-[0_1px_2px_rgba(15,23,42,0.08),0_8px_20px_-8px_rgba(47,128,237,0.55)] hover:bg-[#1D64D8] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    {isSaving && (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                    )}
                    <span>{t('subscription.startFreeTrialBtn')}</span>
                    {!isSaving && <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  </button>
                </div>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
