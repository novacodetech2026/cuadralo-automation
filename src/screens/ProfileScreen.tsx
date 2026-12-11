import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowRightLeft,
  Bell,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  HelpCircle,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  Send,
  Settings,
  Shield,
  Sliders,
  Trash2,
  TrendingUp,
  User,
  Users,
  X,
} from 'lucide-react';
import { HelpChat } from '../components/account/HelpChat';
import { ThemeSelector } from '../components/account/ThemeSelector';
import { SubscriptionSection } from '../components/subscription/SubscriptionSection';
import { useTheme } from '../theme/ThemeProvider';
import type { ThemeId } from '../theme/themes';
import {
  arePreferencesDraftsEqual,
  validatePreferencesDraft,
  type PreferencesDraft,
  type PreferencesFieldErrors,
} from '../utils/preferencesDraft';
import {
  currencies,
  deviceTimezone,
  languages,
  timezoneLabel,
  timezones,
  type AccountLanguage,
} from '../i18n/account';
import {
  countrySearchKey,
  localizedCountryName,
  localizedCountryOptions,
} from '../i18n/countries';
import { getLocaleForLanguage } from '../i18n';
import { useCuadralo } from '../store/CuadraloContext';
import type {
  AccountDeletionEligibility,
  BusinessType,
  OwnerPinStatus,
  TeamMemberRecord,
} from '../types/cuadralo';
import { evaluateNewPassword } from '../utils/passwordPolicy';

type AccountSectionId =
  | 'profile'
  | 'business'
  | 'team'
  | 'billing'
  | 'security'
  | 'preferences'
  | 'help'
  | 'danger';

const BUSINESS_TYPE_KEYS: BusinessType[] = [
  'ropa',
  'colmado',
  'restaurante',
  'tecnologia',
  'belleza',
  'ecommerce',
  'otro',
];

export function ProfileScreen() {
  const { t } = useTranslation();
  const {
    authUser,
    profile,
    currentBusiness,
    businessMembership,
    userLanguage,
    notificationPreference,
    displayPreferences,
    teamMembers,
    businessInvitations,
    isTeamLoading,
    refreshTeamData,
    inviteTeamMember,
    resendInvitation,
    cancelInvitation,
    updateTeamMemberRole,
    removeTeamMember,
    transferOwnership,
    updateUserProfile,
    updateUserEmail,
    updateUserPassword,
    requestPasswordReset,
    revokeOtherSessions,
    updateCurrentBusinessDetails,
    updateUserPreferences,
    notificationPreferences,
    updateNotificationPreferences,
    profileSection,
    setProfileSection,
    registerNavigationGuard,
    navigateTo,
    getAccountDeletionEligibility,
    deleteOwnAccount,
    getOwnerPinStatus,
    setOwnerSecurityPin,
    signOut,
  } = useCuadralo();
  const { theme, themes } = useTheme();

  const owner = businessMembership?.role === 'owner';
  const manager =
    businessMembership?.role === 'owner' || businessMembership?.role === 'admin';

  const activeSection = profileSection;
  const setActiveSection = setProfileSection;
  // Phone only (< md): entering "Tu cuenta" shows a compact list of sections;
  // a deep link to a specific section (e.g. billing) opens that section directly.
  const [mobileView, setMobileView] = useState<'menu' | 'section'>(() =>
    profileSection === 'profile' ? 'menu' : 'section'
  );
  const showingMobileMenu = mobileView === 'menu';
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  // 1. Mi perfil state
  const [fullNameInput, setFullNameInput] = useState(profile.fullName);
  const [emailInput, setEmailInput] = useState(authUser?.email || '');

  useEffect(() => {
    setFullNameInput(profile.fullName);
    setEmailInput(authUser?.email || '');
  }, [profile.fullName, authUser?.email]);

  // 2. Mi negocio state
  const [bizName, setBizName] = useState(currentBusiness?.name || '');
  const [bizType, setBizType] = useState<string>(
    currentBusiness?.businessType || 'otro'
  );
  const [bizCountry, setBizCountry] = useState(currentBusiness?.country || '');
  const [countrySearch, setCountrySearch] = useState('');
  const [bizCurrency, setBizCurrency] = useState(currentBusiness?.currency || 'DOP');
  const [bizTimezone, setBizTimezone] = useState(
    currentBusiness?.timezone || deviceTimezone()
  );
  const [zoneSearch, setZoneSearch] = useState('');
  const [taxEnabled,setTaxEnabled]=useState(false);
  const [taxName,setTaxName]=useState('ITBIS');
  const [taxRate,setTaxRate]=useState('18');
  const [taxInclusive,setTaxInclusive]=useState(false);
  const [discountsEnabled,setDiscountsEnabled]=useState(false);
  const [defaultPaymentMethod, setDefaultPaymentMethod] = useState<'' | 'Efectivo' | 'Transferencia' | 'Tarjeta'>(
    currentBusiness?.defaultPaymentMethod || ''
  );

  useEffect(() => {
    setTaxEnabled(currentBusiness?.taxEnabled ?? false); setTaxName(currentBusiness?.taxName ?? 'ITBIS'); setTaxRate(String(currentBusiness?.taxRate ?? 18)); setTaxInclusive(currentBusiness?.taxInclusive ?? false); setDiscountsEnabled(currentBusiness?.discountsEnabled ?? false);
    setDefaultPaymentMethod(currentBusiness?.defaultPaymentMethod || '');
    setBizName(currentBusiness?.name || '');
    setBizType(currentBusiness?.businessType || 'otro');
    setBizCountry(currentBusiness?.country || '');
    setBizCurrency(currentBusiness?.currency || 'DOP');
    setBizTimezone(currentBusiness?.timezone || deviceTimezone());
  }, [currentBusiness]);

  // 3. Equipo y permisos state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'employee'>('employee');
  const [memberToRemove, setMemberToRemove] = useState<TeamMemberRecord | null>(null);
  const [transferTargetId, setTransferTargetId] = useState('');
  const [transferModalOpen, setTransferModalOpen] = useState(false);

  useEffect(() => {
    if (activeSection === 'team' && currentBusiness?.id) {
      void refreshTeamData();
    }
  }, [activeSection, currentBusiness?.id, refreshTeamData]);

  // 5. Seguridad state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [ownerPinStatus, setOwnerPinStatus] = useState<OwnerPinStatus | null>(null);
  const [isLoadingPinStatus, setIsLoadingPinStatus] = useState(false);
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');

  useEffect(() => {
    if (activeSection !== 'security' || !owner || !currentBusiness?.id) return;
    let active = true;
    setIsLoadingPinStatus(true);
    void getOwnerPinStatus()
      .then((status) => {
        if (active) setOwnerPinStatus(status);
      })
      .catch(() => {
        if (active) setOwnerPinStatus(null);
      })
      .finally(() => {
        if (active) setIsLoadingPinStatus(false);
      });
    return () => {
      active = false;
    };
  }, [activeSection, owner, currentBusiness?.id, getOwnerPinStatus]);

  // 6. Preferencias state (draft separated from saved values; nothing applies until saved)
  const savedTheme: ThemeId = displayPreferences.theme ?? 'default';
  const savedPreferencesDraft = useMemo<PreferencesDraft>(
    () => ({
      language: userLanguage,
      theme: savedTheme,
      notificationPreference,
      compactMode: displayPreferences.compactMode,
      showCurrencyCode: displayPreferences.showCurrencyCode,
      categories: {
        inventory: notificationPreferences?.inventory ?? true,
        sales: notificationPreferences?.sales ?? true,
        finances: notificationPreferences?.finances ?? manager,
        team: notificationPreferences?.team ?? true,
        security: notificationPreferences?.security ?? true,
        subscription: notificationPreferences?.subscription ?? owner,
      },
    }),
    [
      userLanguage,
      savedTheme,
      notificationPreference,
      displayPreferences.compactMode,
      displayPreferences.showCurrencyCode,
      notificationPreferences?.inventory,
      notificationPreferences?.sales,
      notificationPreferences?.finances,
      notificationPreferences?.team,
      notificationPreferences?.security,
      notificationPreferences?.subscription,
      manager,
      owner,
    ]
  );

  const [prefLanguage, setPrefLanguage] = useState<AccountLanguage>(userLanguage);
  const [prefTheme, setPrefTheme] = useState<ThemeId>(savedTheme);
  const [prefNotifications, setPrefNotifications] = useState(notificationPreference);
  const [prefCompact, setPrefCompact] = useState(displayPreferences.compactMode);
  const [prefCurrencyCode, setPrefCurrencyCode] = useState(
    displayPreferences.showCurrencyCode
  );
  const [catInventory, setCatInventory] = useState(
    notificationPreferences?.inventory ?? true
  );
  const [catSales, setCatSales] = useState(notificationPreferences?.sales ?? true);
  const [catFinances, setCatFinances] = useState(
    notificationPreferences?.finances ?? manager
  );
  const [catTeam, setCatTeam] = useState(notificationPreferences?.team ?? true);
  const [catSecurity, setCatSecurity] = useState(
    notificationPreferences?.security ?? true
  );
  const [catSubscription, setCatSubscription] = useState(
    notificationPreferences?.subscription ?? owner
  );
  const [prefFieldErrors, setPrefFieldErrors] = useState<PreferencesFieldErrors>({});
  const [prefSaveError, setPrefSaveError] = useState<string | null>(null);
  const [pendingLeaveAction, setPendingLeaveAction] = useState<(() => void) | null>(null);
  const savingPreferencesRef = useRef(false);

  const currentPreferencesDraft = useMemo<PreferencesDraft>(
    () => ({
      language: prefLanguage,
      theme: prefTheme,
      notificationPreference: prefNotifications,
      compactMode: prefCompact,
      showCurrencyCode: prefCurrencyCode,
      categories: {
        inventory: catInventory,
        sales: catSales,
        finances: catFinances,
        team: catTeam,
        security: catSecurity,
        subscription: catSubscription,
      },
    }),
    [
      prefLanguage,
      prefTheme,
      prefNotifications,
      prefCompact,
      prefCurrencyCode,
      catInventory,
      catSales,
      catFinances,
      catTeam,
      catSecurity,
      catSubscription,
    ]
  );

  const isPreferencesDirty = useMemo(
    () =>
      !arePreferencesDraftsEqual(currentPreferencesDraft, savedPreferencesDraft, {
        includeBusinessCategories: Boolean(currentBusiness),
        isManager: manager,
        isOwner: owner,
      }),
    [currentPreferencesDraft, savedPreferencesDraft, currentBusiness, manager, owner]
  );

  const resetPreferencesDraft = useCallback(() => {
    setPrefLanguage(savedPreferencesDraft.language as AccountLanguage);
    setPrefTheme(savedPreferencesDraft.theme as ThemeId);
    setPrefNotifications(savedPreferencesDraft.notificationPreference);
    setPrefCompact(savedPreferencesDraft.compactMode);
    setPrefCurrencyCode(savedPreferencesDraft.showCurrencyCode);
    setCatInventory(savedPreferencesDraft.categories.inventory);
    setCatSales(savedPreferencesDraft.categories.sales);
    setCatFinances(savedPreferencesDraft.categories.finances);
    setCatTeam(savedPreferencesDraft.categories.team);
    setCatSecurity(savedPreferencesDraft.categories.security);
    setCatSubscription(savedPreferencesDraft.categories.subscription);
    setPrefFieldErrors({});
    setPrefSaveError(null);
  }, [savedPreferencesDraft]);

  useEffect(() => {
    setPrefLanguage(userLanguage);
    setPrefTheme(savedTheme);
    setPrefNotifications(notificationPreference);
    setPrefCompact(displayPreferences.compactMode);
    setPrefCurrencyCode(displayPreferences.showCurrencyCode);
  }, [
    userLanguage,
    savedTheme,
    notificationPreference,
    displayPreferences.compactMode,
    displayPreferences.showCurrencyCode,
  ]);

  useEffect(() => {
    if (!notificationPreferences) return;
    setCatInventory(notificationPreferences.inventory);
    setCatSales(notificationPreferences.sales);
    setCatFinances(notificationPreferences.finances);
    setCatTeam(notificationPreferences.team);
    setCatSecurity(notificationPreferences.security);
    setCatSubscription(notificationPreferences.subscription);
  }, [notificationPreferences]);

  // Warn before leaving Preferences with unsaved changes (app navigation + browser reload/close)
  const hasActiveUnsavedPreferences =
    activeSection === 'preferences' && !showingMobileMenu && isPreferencesDirty;

  useEffect(() => {
    if (!hasActiveUnsavedPreferences) {
      registerNavigationGuard(null);
      return;
    }

    registerNavigationGuard((proceed) => {
      setPendingLeaveAction(() => () => {
        resetPreferencesDraft();
        registerNavigationGuard(null);
        proceed();
      });
      return true;
    });

    return () => {
      registerNavigationGuard(null);
    };
  }, [hasActiveUnsavedPreferences, registerNavigationGuard, resetPreferencesDraft]);

  useEffect(() => {
    if (!hasActiveUnsavedPreferences) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasActiveUnsavedPreferences]);

  // 8. Account management state
  const [deletionEligibility, setDeletionEligibility] =
    useState<AccountDeletionEligibility | null>(null);
  const [isLoadingEligibility, setIsLoadingEligibility] = useState(false);
  const [eligibilityCheckFailed, setEligibilityCheckFailed] = useState(false);
  const [eligibilityReload, setEligibilityReload] = useState(0);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteKeywordInput, setDeleteKeywordInput] = useState('');

  useEffect(() => {
    if (activeSection !== 'danger') return;
    let active = true;
    setIsLoadingEligibility(true);
    setEligibilityCheckFailed(false);
    setDeletionEligibility(null);
    void getAccountDeletionEligibility()
      .then((res) => {
        if (active) setDeletionEligibility(res);
      })
      .catch(() => {
        // Fail closed: never assume deletion is safe when the ownership check fails.
        if (active) setEligibilityCheckFailed(true);
      })
      .finally(() => {
        if (active) setIsLoadingEligibility(false);
      });
    return () => {
      active = false;
    };
  }, [activeSection, getAccountDeletionEligibility, eligibilityReload]);

  useEffect(() => {
    if (!memberToRemove && !transferModalOpen && !deleteModalOpen && !pendingLeaveAction) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || busyAction) return;
      if (pendingLeaveAction) {
        setPendingLeaveAction(null);
      } else if (deleteModalOpen) {
        setDeleteModalOpen(false);
      } else if (transferModalOpen) {
        setTransferModalOpen(false);
      } else if (memberToRemove) {
        setMemberToRemove(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [memberToRemove, transferModalOpen, deleteModalOpen, pendingLeaveAction, busyAction]);

  const zonesList = useMemo(() => timezones(bizTimezone), [bizTimezone]);
  const filteredZones = useMemo(() => {
    const query = countrySearchKey(zoneSearch.trim());
    return zonesList.filter((zone) => {
      if (!query || zone === bizTimezone) return true;
      return countrySearchKey(timezoneLabel(zone, userLanguage)).includes(query);
    });
  }, [zonesList, zoneSearch, bizTimezone, userLanguage]);

  const localizedCountries = useMemo(
    () => localizedCountryOptions(bizCountry, userLanguage),
    [bizCountry, userLanguage]
  );
  const filteredCountries = useMemo(() => {
    const query = countrySearchKey(countrySearch.trim());
    return localizedCountries.filter((entry) => {
      if (!query || entry.value === bizCountry) return true;
      return countrySearchKey(`${entry.name} ${entry.value} ${entry.code}`).includes(
        query
      );
    });
  }, [localizedCountries, countrySearch, bizCountry]);

  const roleLabel = owner
    ? t('roles.owner')
    : manager
      ? t('roles.admin')
      : t('roles.employee');

  const navigationGroups: Array<{
    category: string;
    items: Array<{ id: AccountSectionId; label: string; icon: typeof User }>;
  }> = [
    {
      category: t('account.categories.personal'),
      items: [{ id: 'profile', label: t('account.sections.profile'), icon: User }],
    },
    {
      category: t('account.categories.workspace'),
      items: [
        { id: 'business', label: t('account.sections.business'), icon: Building2 },
        { id: 'team', label: t('account.sections.team'), icon: Users },
        { id: 'billing', label: t('account.sections.billing'), icon: CreditCard },
      ],
    },
    {
      category: t('account.categories.access'),
      items: [
        { id: 'security', label: t('account.sections.security'), icon: Shield },
        { id: 'preferences', label: t('account.sections.preferences'), icon: Sliders },
      ],
    },
    {
      category: t('account.categories.support'),
      items: [
        { id: 'help', label: t('account.sections.help'), icon: HelpCircle },
        { id: 'danger', label: t('account.sections.danger'), icon: Settings },
      ],
    },
  ];

  const allNavItems = navigationGroups.flatMap((g) => g.items);

  async function runAction(
    key: string,
    fn: () => Promise<void>,
    successText?: string
  ) {
    if (busyAction) return;
    setBusyAction(key);
    setStatusBanner(null);
    try {
      await fn();
      if (successText) {
        setStatusBanner({ tone: 'success', text: successText });
      }
    } catch (err) {
      setStatusBanner({
        tone: 'error',
        text: err instanceof Error ? err.message : t('common.errorGeneric'),
      });
    } finally {
      setBusyAction(null);
    }
  }

  const locale = getLocaleForLanguage(userLanguage);
  const currencyDisplayNames = useMemo(() => {
    try {
      return new Intl.DisplayNames([locale], { type: 'currency' });
    } catch {
      return null;
    }
  }, [locale]);

  const passwordValidation = evaluateNewPassword(newPassword);
  const transferableMembers = teamMembers.filter(
    (m) => m.userId !== authUser?.id && m.role !== 'owner'
  );
  const selectedTransferMember = transferableMembers.find(
    (m) => m.userId === transferTargetId
  );

  const faqsRaw = t('account.helpSection.faqs', { returnObjects: true });
  const faqs = Array.isArray(faqsRaw)
    ? (faqsRaw as Array<{ q: string; a: string }>)
    : [];

  const requiredKeyword = t('account.dangerSection.modalKeyword');
  const cardCls =
    'rounded-[16px] border border-border bg-surface p-4 sm:p-6 space-y-4 md:space-y-5';
  const inputCls =
    'mt-1.5 w-full min-h-[42px] rounded-[10px] border border-border bg-surface px-3.5 py-2 text-[14px] text-text-primary placeholder:text-text-subtle focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 disabled:bg-surface-muted disabled:text-text-secondary read-only:bg-surface-muted';
  const primaryBtnCls =
    'inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-[10px] bg-primary px-4 py-2 text-[13px] font-semibold text-white hover:bg-primary-hover transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-50 disabled:cursor-not-allowed';
  const secondaryBtnCls =
    'inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-[10px] border border-border bg-surface px-4 py-2 text-[13px] font-semibold text-text-primary hover:bg-surface-muted transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-50 disabled:cursor-not-allowed';

  function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    const trimmed = fullNameInput.trim();
    if (!trimmed) {
      setStatusBanner({
        tone: 'error',
        text: t('account.profileSection.missingNameError'),
      });
      return;
    }
    void runAction(
      'save-profile',
      async () => {
        await updateUserProfile({ displayName: trimmed });
      },
      t('account.profileSection.savedSuccess')
    );
  }

  function handleRequestEmailChange() {
    const trimmed = emailInput.trim().toLowerCase();
    if (!trimmed || !trimmed.includes('@')) {
      setStatusBanner({
        tone: 'error',
        text: t('account.profileSection.invalidEmailError'),
      });
      return;
    }
    void runAction(
      'change-email',
      async () => {
        await updateUserEmail(trimmed);
      },
      t('account.profileSection.emailConfirmationSent', { email: trimmed })
    );
  }

  function handleSaveBusiness(e: FormEvent) {
    e.preventDefault();
    if (!owner) return;
    if (taxEnabled && (!taxName.trim() || !taxRate.trim() || !Number.isFinite(Number(taxRate)) || Number(taxRate)<0 || Number(taxRate)>100)) { setStatusBanner({tone:'error',text:t('financial.invalidTax')}); return; }
    if (!bizName.trim()) {
      setStatusBanner({
        tone: 'error',
        text: t('account.businessSection.missingBusinessName'),
      });
      return;
    }
    void runAction(
      'save-business',
      async () => {
        await updateCurrentBusinessDetails({
          name: bizName.trim(),
          businessType: bizType,
          country: bizCountry.trim(),
          currency: bizCurrency,
          timezone: bizTimezone,
          taxEnabled, taxName: taxName.trim() || 'ITBIS', taxRate: taxEnabled ? Number(taxRate) : (currentBusiness?.taxRate ?? 18), taxInclusive, discountsEnabled,
          defaultPaymentMethod: defaultPaymentMethod || null,
        });
      },
      t('account.businessSection.savedSuccess')
    );
  }

  function handleInviteMember(e: FormEvent) {
    e.preventDefault();
    const trimmed = inviteEmail.trim().toLowerCase();
    if (!trimmed || !trimmed.includes('@')) {
      setStatusBanner({
        tone: 'error',
        text: t('errors.invalidInvitationEmail'),
      });
      return;
    }
    const targetRole: 'admin' | 'employee' = owner ? inviteRole : 'employee';
    void runAction(
      'invite-member',
      async () => {
        await inviteTeamMember(trimmed, targetRole);
        setInviteEmail('');
      },
      t('account.teamSection.inviteSentSuccess', { email: trimmed })
    );
  }

  function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (!passwordValidation.valid && passwordValidation.firstError) {
      setStatusBanner({ tone: 'error', text: passwordValidation.firstError });
      return;
    }
    if (newPassword !== confirmPassword) {
      setStatusBanner({
        tone: 'error',
        text: t('auth.errors.passwordMismatch'),
      });
      return;
    }
    void runAction(
      'change-password',
      async () => {
        await updateUserPassword(newPassword);
        setNewPassword('');
        setConfirmPassword('');
      },
      t('account.securitySection.passwordUpdatedSuccess')
    );
  }

  function handleSaveOwnerPin(e: FormEvent) {
    e.preventDefault();
    if (!owner) return;
    const cleanNew = newPinInput.trim();
    const cleanConfirm = confirmPinInput.trim();
    const cleanCurrent = currentPinInput.trim();
    if (!/^\d{4,6}$/.test(cleanNew)) {
      setStatusBanner({
        tone: 'error',
        text: t('inventory.deleteProduct.errors.invalidPinFormat'),
      });
      return;
    }
    if (cleanNew !== cleanConfirm) {
      setStatusBanner({
        tone: 'error',
        text: t('inventory.deleteProduct.errors.pinMismatch'),
      });
      return;
    }
    if (ownerPinStatus?.hasPin && !/^\d{4,6}$/.test(cleanCurrent)) {
      setStatusBanner({
        tone: 'error',
        text: t('inventory.deleteProduct.errors.invalidPinFormat'),
      });
      return;
    }

    void runAction('save-owner-pin', async () => {
      const res = await setOwnerSecurityPin(
        cleanNew,
        ownerPinStatus?.hasPin ? cleanCurrent : undefined
      );
      if (!res.ok) {
        if (res.code === 'PIN_LOCKED') {
          const minutes = Math.max(1, Math.ceil((res.retryAfterSeconds ?? 60) / 60));
          throw new Error(
            t('inventory.deleteProduct.errors.pinLockedWait', { minutes })
          );
        }
        if (res.code === 'INVALID_PIN') {
          if (typeof res.remainingAttempts === 'number') {
            throw new Error(
              t('inventory.deleteProduct.errors.invalidPinRemaining', {
                count: res.remainingAttempts,
              })
            );
          }
          throw new Error(t('inventory.deleteProduct.errors.invalidPinGeneric'));
        }
        throw new Error(t('inventory.deleteProduct.errors.invalidPinFormat'));
      }
      setCurrentPinInput('');
      setNewPinInput('');
      setConfirmPinInput('');
      setOwnerPinStatus({
        hasPin: true,
        isLocked: false,
        retryAfterSeconds: 0,
        updatedAt: res.updatedAt ?? new Date().toISOString(),
      });
    });
  }

  async function executeSavePreferences() {
    if (savingPreferencesRef.current || busyAction || !isPreferencesDirty) return;

    const validation = validatePreferencesDraft(currentPreferencesDraft);
    if (!validation.valid) {
      setPrefFieldErrors(validation.errors);
      setPrefSaveError(null);
      return;
    }

    savingPreferencesRef.current = true;
    setBusyAction('save-preferences');
    setPrefFieldErrors({});
    setPrefSaveError(null);
    setStatusBanner(null);

    try {
      // Save to DB first; CuadraloContext applies theme/language/localStorage ONLY after DB succeeds
      await updateUserPreferences({
        language: prefLanguage,
        notificationPreference: prefNotifications,
        displayPreferences: {
          compactMode: prefCompact,
          showCurrencyCode: prefCurrencyCode,
          theme: prefTheme,
        },
      });
      if (currentBusiness?.id) {
        await updateNotificationPreferences({
          inventory: prefNotifications && catInventory,
          sales: prefNotifications && catSales,
          finances: manager && prefNotifications && catFinances,
          team: prefNotifications && catTeam,
          security: prefNotifications && catSecurity,
          subscription: owner && prefNotifications && catSubscription,
        });
      }
      setStatusBanner({
        tone: 'success',
        text: t('account.preferencesSection.savedSuccess'),
      });
    } catch (err) {
      setPrefSaveError(
        err instanceof Error && err.message
          ? err.message
          : t('theme.form.saveErrorFallback')
      );
    } finally {
      savingPreferencesRef.current = false;
      setBusyAction(null);
    }
  }

  function handleSavePreferences(e: FormEvent) {
    e.preventDefault();
    void executeSavePreferences();
  }

  function requestSectionChange(nextSection: AccountSectionId) {
    if (
      activeSection === 'preferences' &&
      nextSection !== 'preferences' &&
      isPreferencesDirty
    ) {
      setPendingLeaveAction(() => () => {
        resetPreferencesDraft();
        setActiveSection(nextSection);
        setStatusBanner(null);
      });
      return;
    }
    if (nextSection === 'preferences') {
      resetPreferencesDraft();
    }
    setActiveSection(nextSection);
    setStatusBanner(null);
  }

  function requestMobileBackToMenu() {
    if (activeSection === 'preferences' && isPreferencesDirty) {
      setPendingLeaveAction(() => () => {
        resetPreferencesDraft();
        setMobileView('menu');
        setStatusBanner(null);
        window.scrollTo({ top: 0 });
      });
      return;
    }
    setMobileView('menu');
    setStatusBanner(null);
    window.scrollTo({ top: 0 });
  }

  return (
    <div
      className={`mx-auto w-full ${
        activeSection === 'billing' ? 'max-w-[1360px]' : 'max-w-[1160px]'
      } px-4 pt-3 pb-6 sm:px-5 sm:py-6 md:px-6 lg:px-8 md:py-8 space-y-3 sm:space-y-4 md:space-y-6`}
    >
      {/* Breadcrumb + Header */}
      <header className={`${showingMobileMenu ? 'block' : 'hidden'} space-y-1.5 md:block`}>
        <div className="hidden items-center gap-1.5 text-[13px] font-medium text-text-secondary md:flex">
          <Settings className="h-3.5 w-3.5 text-primary-text" aria-hidden="true" />
          <span className="text-primary-text">{t('account.breadcrumbSettings')}</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="text-text-primary">{t('account.breadcrumbAccount')}</span>
        </div>
        <h1 className="text-[21px] md:text-[28px] font-semibold leading-tight tracking-[-0.025em] text-text-primary">
          {t('account.breadcrumbAccount')}
        </h1>
        <p className="hidden text-[14px] text-text-secondary md:block">{t('account.headerSubtitle')}</p>
      </header>

      {/* Top Identity Strip */}
      <section
        className={`${
          showingMobileMenu ? 'block' : 'hidden'
        } rounded-[16px] border border-border bg-surface p-3.5 sm:p-5 md:block md:p-6`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 md:gap-5">
          <div className="flex min-w-0 flex-1 items-center gap-3 md:gap-4">
            <div className="relative h-12 w-12 shrink-0 md:h-16 md:w-16">
              {profile.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt={profile.fullName || authUser?.email || ''}
                  className="h-12 w-12 rounded-full border border-border object-cover md:h-16 md:w-16"
                />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-[16px] font-semibold text-white md:h-16 md:w-16 md:text-[20px]">
                  {(profile.fullName || authUser?.email || 'U')
                    .trim()
                    .slice(0, 2)
                    .toUpperCase()}
                </div>
              )}

              <label
                aria-label={t('account.profileSection.uploadPhoto')}
                className="absolute -bottom-1.5 -right-1.5 flex h-6 w-6 md:-bottom-1 md:-right-1 md:h-7 md:w-7 cursor-pointer items-center justify-center rounded-full border border-border bg-surface text-text-primary shadow-xs hover:bg-surface-muted"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  disabled={Boolean(busyAction)}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) {
                      void runAction('upload-avatar', () =>
                        updateUserProfile({ avatarFile: file })
                      );
                    }
                  }}
                />
              </label>
            </div>

            <div className="min-w-0">
              <h2 className="text-[16px] font-semibold leading-snug text-text-primary [overflow-wrap:anywhere] md:text-[18px]">
                {profile.fullName || authUser?.email}
              </h2>
              <p className="text-[13px] text-text-secondary [overflow-wrap:anywhere]">{authUser?.email}</p>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-text-muted md:mt-1.5 md:gap-x-3 md:text-[12px]">
                <span className="min-w-0 break-words font-semibold text-text-primary md:font-medium">
                  {currentBusiness?.name || t('account.noBusinessAssigned')}
                </span>
                <span className="hidden md:inline" aria-hidden="true">·</span>
                <span className="font-semibold text-primary-text">{roleLabel}</span>
              </div>
            </div>
          </div>

          <div className="hidden flex-wrap items-center gap-4 text-[12px] font-medium md:flex">
            <span
              className={`inline-flex items-center gap-1.5 ${
                authUser?.emailConfirmed !== false
                  ? 'text-success'
                  : 'text-warning-text'
              }`}
            >
              {authUser?.emailConfirmed !== false ? (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Clock className="h-4 w-4" aria-hidden="true" />
              )}
              {authUser?.emailConfirmed !== false
                ? t('account.statusVerified')
                : t('account.statusUnverified')}
            </span>
            <span className="inline-flex items-center gap-1.5 text-text-muted">
              <Shield className="h-4 w-4 text-primary-text" aria-hidden="true" />
              {t('account.statusActiveMember')}
            </span>
          </div>
        </div>
      </section>

      {/* Mobile section list (phones only): icon, name and chevron per row */}
      {showingMobileMenu && (
        <nav aria-label={t('account.breadcrumbAccount')} className="space-y-3 md:hidden">
          {navigationGroups.map((group) => (
            <div key={group.category}>
              <p className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-text-secondary">
                {group.category}
              </p>
              <ul className="divide-y divide-border-subtle overflow-hidden rounded-[14px] border border-border bg-surface">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const danger = item.id === 'danger';
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          if (item.id === 'preferences') {
                            resetPreferencesDraft();
                          }
                          setActiveSection(item.id);
                          setStatusBanner(null);
                          setMobileView('section');
                          window.scrollTo({ top: 0 });
                        }}
                        className="flex min-h-[50px] w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-surface-muted active:bg-surface-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
                      >
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] ${
                            danger ? 'bg-danger-soft text-danger' : 'bg-primary-soft text-primary-text'
                          }`}
                        >
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span
                          className={`min-w-0 flex-1 break-words text-[14.5px] font-medium ${
                            danger ? 'text-danger-text' : 'text-text-primary'
                          }`}
                        >
                          {item.label}
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-text-icon" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
                {manager && group.category === t('account.categories.workspace') && (
                  <li key="oportunidades">
                    <button
                      type="button"
                      onClick={() => navigateTo('oportunidades')}
                      className="flex min-h-[50px] w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-surface-muted active:bg-surface-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-primary-soft text-primary-text">
                        <TrendingUp className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 break-words text-[14.5px] font-medium text-text-primary">
                        {t('growthInsights.navLabel')}
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-text-icon" aria-hidden="true" />
                    </button>
                  </li>
                )}
              </ul>
            </div>
          ))}
        </nav>
      )}

      {/* Desktop Categorized Sidebar + Main Content */}
      <div
        className={`grid grid-cols-1 gap-3 md:gap-6 ${
          activeSection === 'billing'
            ? 'md:grid-cols-[216px_minmax(0,1fr)]'
            : 'md:grid-cols-[248px_minmax(0,1fr)]'
        } md:items-start`}
      >
        {/* Desktop Sidebar */}
        <aside className="hidden md:block rounded-[16px] border border-border bg-surface p-3 space-y-5">
          {navigationGroups.map((group) => (
            <div key={group.category} className="space-y-1">
              <p className="px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-text-secondary">
                {group.category}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => requestSectionChange(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-[13px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                        active ? 'bg-primary-soft text-primary-text font-semibold' : 'text-text-muted hover:bg-surface-muted hover:text-text-primary'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </aside>

        {/* Active Section Column */}
        <div
          className={`${
            showingMobileMenu ? 'hidden md:block' : ''
          } min-w-0 space-y-3 sm:space-y-4 md:space-y-5`}
        >
          <button
            type="button"
            onClick={requestMobileBackToMenu}
            className="-ml-1.5 inline-flex min-h-[44px] items-center gap-1 rounded-[10px] px-1.5 text-[14px] font-semibold text-primary-text hover:bg-primary-soft cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 md:hidden"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            {t('account.breadcrumbAccount')}
          </button>
          {statusBanner && (
            <div
              role={statusBanner.tone === 'error' ? 'alert' : 'status'}
              className={`flex items-start justify-between gap-3 rounded-[12px] border px-4 py-3 text-[13px] ${
                statusBanner.tone === 'error'
                  ? 'border-danger/25 bg-danger-soft text-danger-text'
                  : 'border-success/25 bg-success-soft text-success-text'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {statusBanner.tone === 'error' ? (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{statusBanner.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusBanner(null)}
                aria-label={t('common.close')}
                className="shrink-0 rounded-[6px] p-1 opacity-70 hover:opacity-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* 1. MI PERFIL */}
          {activeSection === 'profile' && (
            <form onSubmit={handleSaveProfile} className={cardCls}>
              <div>
                <h2 className="text-[17px] font-semibold text-text-primary">
                  {t('account.profileSection.title')}
                </h2>
                <p className="mt-0.5 text-[13px] text-text-secondary">
                  {t('account.profileSection.subtitle')}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4 border-t border-border-subtle pt-4">
                {profile.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={profile.fullName || ''}
                    className="h-14 w-14 rounded-full border border-border object-cover"
                  />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary-soft text-[16px] font-semibold text-primary-text">
                    {(profile.fullName || authUser?.email || 'U')
                      .trim()
                      .slice(0, 2)
                      .toUpperCase()}
                  </div>
                )}

                <div className="space-y-1.5">
                  <p className="text-[13px] font-medium text-text-primary">
                    {t('account.profileSection.photoLabel')}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className={secondaryBtnCls}>
                      <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t('account.profileSection.uploadPhoto')}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        disabled={Boolean(busyAction)}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) {
                            void runAction('upload-avatar', () =>
                              updateUserProfile({ avatarFile: file })
                            );
                          }
                        }}
                      />
                    </label>
                    {profile.avatarUrl && (
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() =>
                          void runAction('remove-avatar', () =>
                            updateUserProfile({ removeAvatar: true })
                          )
                        }
                        className={secondaryBtnCls}
                      >
                        {t('account.profileSection.removePhoto')}
                      </button>
                    )}
                  </div>
                  <p className="text-[12px] text-text-secondary">
                    {t('account.profileSection.photoHint')}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 border-t border-border-subtle pt-4 md:grid-cols-2">
                <label className="block text-[13px] font-medium text-text-primary md:col-span-2">
                  {t('account.profileSection.fullNameLabel')}
                  <input
                    type="text"
                    value={fullNameInput}
                    onChange={(e) => setFullNameInput(e.target.value)}
                    placeholder={t('account.profileSection.fullNamePlaceholder')}
                    maxLength={100}
                    className={inputCls}
                  />
                </label>

                <div className="md:col-span-2 space-y-2">
                  <label className="block text-[13px] font-medium text-text-primary">
                    {t('account.profileSection.emailLabel')}
                    <div className="mt-1.5 flex flex-wrap gap-2.5">
                      <input
                        type="email"
                        value={emailInput}
                        onChange={(e) => setEmailInput(e.target.value)}
                        className="min-w-0 flex-1 min-h-[42px] rounded-[10px] border border-border bg-surface px-3.5 py-2 text-[14px] text-text-primary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                      />
                      <button
                        type="button"
                        disabled={
                          Boolean(busyAction) ||
                          !emailInput.trim() ||
                          emailInput.trim().toLowerCase() ===
                            (authUser?.email || '').toLowerCase()
                        }
                        onClick={handleRequestEmailChange}
                        className={secondaryBtnCls}
                      >
                        <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{t('common.saveChanges')}</span>
                      </button>
                    </div>
                  </label>
                  <p className="text-[12px] text-text-secondary">
                    {t('account.profileSection.emailHint')}
                  </p>
                </div>
              </div>

              <div className="flex justify-end border-t border-border-subtle pt-4">
                <button
                  type="submit"
                  disabled={Boolean(busyAction) || !fullNameInput.trim()}
                  className={primaryBtnCls}
                >
                  {busyAction === 'save-profile' && (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                  )}
                  <span>{t('account.profileSection.saveProfileBtn')}</span>
                </button>
              </div>
            </form>
          )}

          {/* 2. MI NEGOCIO */}
          {activeSection === 'business' && (
            <form onSubmit={handleSaveBusiness} className={cardCls}>
              <div>
                <h2 className="text-[17px] font-semibold text-text-primary">
                  {t('account.businessSection.title')}
                </h2>
                <p className="mt-0.5 text-[13px] text-text-secondary">
                  {t('account.businessSection.subtitle')}
                </p>
              </div>

              {!owner && (
                <div className="rounded-[12px] border border-border bg-surface-subtle px-4 py-3 text-[13px] text-text-muted">
                  {t('account.businessSection.ownerOnlyNotice')}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-4 border-t border-border-subtle pt-4">
                {currentBusiness?.logoUrl ? (
                  <img
                    src={currentBusiness.logoUrl}
                    alt={currentBusiness.name}
                    className="h-14 w-14 rounded-[12px] border border-border object-cover"
                  />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-[12px] border border-border bg-surface-muted text-text-secondary">
                    <Building2 className="h-6 w-6" aria-hidden="true" />
                  </div>
                )}

                <div className="space-y-1.5">
                  <p className="text-[13px] font-medium text-text-primary">
                    {t('account.businessSection.logoLabel')}
                  </p>
                  {owner && (
                    <div className="flex flex-wrap items-center gap-2">
                      <label className={secondaryBtnCls}>
                        <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{t('account.businessSection.uploadLogo')}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="sr-only"
                          disabled={Boolean(busyAction)}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file) {
                              void runAction('upload-logo', () =>
                                updateCurrentBusinessDetails({ logoFile: file }).then(
                                  () => undefined
                                )
                              );
                            }
                          }}
                        />
                      </label>
                      {currentBusiness?.logoUrl && (
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void runAction('remove-logo', () =>
                              updateCurrentBusinessDetails({ removeLogo: true }).then(
                                () => undefined
                              )
                            )
                          }
                          className={secondaryBtnCls}
                        >
                          {t('account.businessSection.removeLogo')}
                        </button>
                      )}
                    </div>
                  )}
                  <p className="text-[12px] text-text-secondary">
                    {t('account.businessSection.logoHint')}
                  </p>
                </div>
              </div>

              <fieldset
                disabled={!owner || Boolean(busyAction)}
                className="grid grid-cols-1 gap-4 border-t border-border-subtle pt-4 md:grid-cols-2"
              >
                <label className="block text-[13px] font-medium text-text-primary">
                  {t('account.businessSection.commercialNameLabel')}
                  <input
                    type="text"
                    value={bizName}
                    onChange={(e) => setBizName(e.target.value)}
                    placeholder={t('account.businessSection.commercialNamePlaceholder')}
                    maxLength={120}
                    className={inputCls}
                  />
                </label>

                <label className="block text-[13px] font-medium text-text-primary">
                  {t('account.businessSection.businessTypeLabel')}
                  <select
                    value={bizType}
                    onChange={(e) => setBizType(e.target.value)}
                    className={inputCls}
                  >
                    {BUSINESS_TYPE_KEYS.map((key) => (
                      <option key={key} value={key}>
                        {t(`onboarding.businessTypes.${key}.label`)}
                      </option>
                    ))}
                  </select>
                </label>

                <section className="md:col-span-2 rounded-[14px] border border-border bg-surface-subtle/50 p-4 space-y-4">
                  <div>
                    <h3 className="text-[14px] font-semibold text-text-primary">
                      {t('financial.title')}
                    </h3>
                    <p className="mt-0.5 text-[13px] text-text-secondary">
                      {t('financial.manual')}
                    </p>
                  </div>
                  <label className="flex items-center justify-between gap-3 text-[13.5px] font-medium text-text-primary cursor-pointer">
                    <span>{t('financial.enable')}</span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={taxEnabled}
                      onChange={(e) => setTaxEnabled(e.target.checked)}
                      className="h-5 w-5 cursor-pointer accent-primary"
                    />
                  </label>
                  {taxEnabled && (
                    <div className="grid gap-3 md:grid-cols-2">
                      <label className="block text-[13px] font-medium text-text-primary">
                        {t('financial.name')}
                        <input
                          className={inputCls}
                          value={taxName}
                          maxLength={40}
                          onChange={(e) => setTaxName(e.target.value)}
                          required
                        />
                      </label>
                      <label className="block text-[13px] font-medium text-text-primary">
                        {t('financial.rate')}
                        <input
                          className={inputCls}
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          value={taxRate}
                          onChange={(e) => setTaxRate(e.target.value)}
                          required
                        />
                      </label>
                      <label className="md:col-span-2 flex items-center gap-2.5 text-[13px] font-medium text-text-primary cursor-pointer">
                        <input
                          type="checkbox"
                          checked={taxInclusive}
                          onChange={(e) => setTaxInclusive(e.target.checked)}
                          className="h-4 w-4 cursor-pointer accent-primary"
                        />
                        <span>{t('financial.inclusive')}</span>
                      </label>
                    </div>
                  )}
                  <label className="flex items-center justify-between gap-3 border-t border-border-subtle pt-4 text-[13.5px] font-medium text-text-primary cursor-pointer">
                    <span>{t('financial.allow')}</span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={discountsEnabled}
                      onChange={(e) => setDiscountsEnabled(e.target.checked)}
                      className="h-5 w-5 cursor-pointer accent-primary"
                    />
                  </label>
                </section>
                {/* Country with live search */}
                <div className="space-y-2">
                  <label className="block text-[13px] font-medium text-text-primary">
                    {t('account.businessSection.countryLabel')}
                    <input
                      type="search"
                      value={countrySearch}
                      onChange={(e) => setCountrySearch(e.target.value)}
                      placeholder={t('account.businessSection.searchCountryPlaceholder')}
                      className={inputCls}
                    />
                  </label>
                  <select
                    aria-label={t('account.businessSection.countryLabel')}
                    value={bizCountry}
                    onChange={(e) => setBizCountry(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">
                      {bizCountry
                        ? localizedCountryName(bizCountry, userLanguage)
                        : '—'}
                    </option>
                    {filteredCountries.map((c) => (
                      <option key={c.code} value={c.value}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Primary currency */}
                <div className="space-y-1.5">
                  <label className="block text-[13px] font-medium text-text-primary">
                    {t('account.businessSection.currencyLabel')}
                    <select
                      value={bizCurrency}
                      onChange={(e) => setBizCurrency(e.target.value)}
                      className={inputCls}
                    >
                      {[...new Set([bizCurrency, ...currencies])].map((code) => (
                        <option key={code} value={code}>
                          {code} — {currencyDisplayNames?.of(code) || code}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="text-[12px] text-text-secondary">
                    {t('account.businessSection.currencyHint')}
                  </p>
                </div>

                {/* Timezone with live search */}
                <div className="md:col-span-2 space-y-2">
                  <label className="block text-[13px] font-medium text-text-primary">
                    {t('account.businessSection.timezoneLabel')}
                    <input
                      type="search"
                      value={zoneSearch}
                      onChange={(e) => setZoneSearch(e.target.value)}
                      placeholder={t('account.businessSection.searchTimezonePlaceholder')}
                      className={inputCls}
                    />
                  </label>
                  <select
                    aria-label={t('account.businessSection.timezoneLabel')}
                    value={bizTimezone}
                    onChange={(e) => setBizTimezone(e.target.value)}
                    className={inputCls}
                  >
                    {filteredZones.map((zone) => (
                      <option key={zone} value={zone}>
                        {timezoneLabel(zone, userLanguage)}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Default payment method (optional) */}
                <div className="md:col-span-2 space-y-1.5">
                  <label className="block text-[13px] font-medium text-text-primary">
                    {t('financial.defaultPaymentLabel')}
                    <select
                      aria-label={t('financial.defaultPaymentLabel')}
                      value={defaultPaymentMethod}
                      onChange={(e) =>
                        setDefaultPaymentMethod(
                          e.target.value as '' | 'Efectivo' | 'Transferencia' | 'Tarjeta'
                        )
                      }
                      className={inputCls}
                    >
                      <option value="">{t('financial.defaultPaymentNone')}</option>
                      <option value="Efectivo">{t('pos.methods.Efectivo')}</option>
                      <option value="Transferencia">{t('pos.methods.Transferencia')}</option>
                      <option value="Tarjeta">{t('pos.methods.Tarjeta')}</option>
                    </select>
                  </label>
                  <p className="text-[12px] text-text-secondary">
                    {t('financial.defaultPaymentHint')}
                  </p>
                </div>
              </fieldset>

              {owner && (
                <div className="flex flex-wrap justify-end gap-2.5 border-t border-border-subtle pt-4">
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => {
                      setBizName(currentBusiness?.name || '');
                      setBizType(currentBusiness?.businessType || 'otro');
                      setBizCountry(currentBusiness?.country || '');
                      setBizCurrency(currentBusiness?.currency || 'DOP');
                      setBizTimezone(currentBusiness?.timezone || deviceTimezone());
                      setDefaultPaymentMethod(currentBusiness?.defaultPaymentMethod || '');
                      setCountrySearch('');
                      setZoneSearch('');
                    }}
                    className={secondaryBtnCls}
                  >
                    {t('common.discardChanges')}
                  </button>
                  <button
                    type="submit"
                    disabled={Boolean(busyAction) || !bizName.trim()}
                    className={primaryBtnCls}
                  >
                    {busyAction === 'save-business' && (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                    )}
                    <span>{t('account.businessSection.saveBusinessBtn')}</span>
                  </button>
                </div>
              )}
            </form>
          )}

          {/* 3. EQUIPO Y PERMISOS */}
          {activeSection === 'team' && (
            <div className="space-y-5">
              {manager ? (
                <form onSubmit={handleInviteMember} className={cardCls}>
                  <div>
                    <h2 className="text-[17px] font-semibold text-text-primary">
                      {t('account.teamSection.inviteTitle')}
                    </h2>
                    <p className="mt-0.5 text-[13px] text-text-secondary">
                      {t('account.teamSection.inviteSubtitle', {
                        business: currentBusiness?.name || '',
                      })}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_180px_auto] md:items-end">
                    <label className="block text-[13px] font-medium text-text-primary">
                      {t('account.teamSection.inviteEmailLabel')}
                      <input
                        type="email"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        placeholder={t('account.teamSection.inviteEmailPlaceholder')}
                        className={inputCls}
                      />
                    </label>

                    <label className="block text-[13px] font-medium text-text-primary">
                      {t('account.teamSection.inviteRoleLabel')}
                      <select
                        value={owner ? inviteRole : 'employee'}
                        onChange={(e) =>
                          setInviteRole(e.target.value as 'admin' | 'employee')
                        }
                        disabled={!owner}
                        className={inputCls}
                      >
                        <option value="employee">{t('roles.employee')}</option>
                        {owner && <option value="admin">{t('roles.admin')}</option>}
                      </select>
                    </label>

                    <button
                      type="submit"
                      disabled={Boolean(busyAction) || !inviteEmail.trim()}
                      className={primaryBtnCls}
                    >
                      {busyAction === 'invite-member' ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>{t('account.teamSection.sendInviteBtn')}</span>
                    </button>
                  </div>

                  {!owner && (
                    <p className="text-[12px] text-text-secondary">
                      {t('account.teamSection.adminOnlyEmployeeHint')}
                    </p>
                  )}
                </form>
              ) : (
                <section className={cardCls}>
                  <p className="text-[14px] text-text-muted">
                    {t('account.teamSection.employeeRestrictedNotice', {
                      role: roleLabel,
                    })}
                  </p>
                </section>
              )}

              {/* Pending Invitations (Managers only) */}
              {manager && (
                <section className={cardCls}>
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-[15px] font-semibold text-text-primary">
                      {t('account.teamSection.pendingInvitesTitle')}
                    </h3>
                    <button
                      type="button"
                      disabled={isTeamLoading}
                      onClick={() => void refreshTeamData()}
                      className={secondaryBtnCls}
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 shrink-0 ${isTeamLoading ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  {businessInvitations.length === 0 ? (
                    <p className="text-[13px] text-text-secondary">
                      {t('account.teamSection.pendingInvitesEmpty')}
                    </p>
                  ) : (
                    <div className="divide-y divide-border-subtle">
                      {businessInvitations.map((inv) => {
                        const expiration = new Date(inv.expiresAt);
                        const formattedExp = Number.isFinite(expiration.getTime())
                          ? new Intl.DateTimeFormat(locale, {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            }).format(expiration)
                          : '—';
                        const canManageInvite = owner || inv.role === 'employee';
                        return (
                          <div
                            key={inv.id}
                            className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[14px] font-medium text-text-primary">
                                {inv.email}
                              </p>
                              <p className="mt-0.5 text-[12px] text-text-secondary">
                                {t(`roles.${inv.role}`)} ·{' '}
                                {inv.status === 'expired'
                                  ? t('common.expired')
                                  : t('account.teamSection.expiresAt', {
                                      date: formattedExp,
                                    })}
                              </p>
                            </div>

                            {canManageInvite && (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() =>
                                    void runAction(`resend-${inv.id}`, () =>
                                      resendInvitation(inv.id).then(() => undefined)
                                    )
                                  }
                                  className={secondaryBtnCls}
                                >
                                  {t('account.teamSection.resendBtn')}
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() =>
                                    void runAction(`cancel-${inv.id}`, () =>
                                      cancelInvitation(inv.id)
                                    )
                                  }
                                  className="inline-flex min-h-[40px] items-center justify-center whitespace-nowrap shrink-0 rounded-[10px] border border-danger/30 bg-surface px-3.5 text-[13px] font-semibold text-danger-text hover:bg-danger-soft cursor-pointer disabled:opacity-50"
                                >
                                  {t('account.teamSection.cancelInviteBtn')}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* Team Directory */}
              <section className={cardCls}>
                <h3 className="text-[15px] font-semibold text-text-primary">
                  {t('account.teamSection.directoryTitle')}
                </h3>

                {isTeamLoading && teamMembers.length === 0 ? (
                  <div className="flex items-center gap-2 py-4 text-[13px] text-text-secondary">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>{t('common.loading')}</span>
                  </div>
                ) : teamMembers.length === 0 ? (
                  <p className="text-[13px] text-text-secondary">
                    {t('account.teamSection.directoryEmpty')}
                  </p>
                ) : (
                  <div className="divide-y divide-border-subtle">
                    {teamMembers.map((member) => {
                      const isSelf = member.userId === authUser?.id;
                      const canRemove =
                        !isSelf &&
                        member.role !== 'owner' &&
                        (owner || (manager && member.role === 'employee'));
                      const labelName = member.displayName || member.email || member.userId;

                      return (
                        <div
                          key={member.id}
                          className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            {member.avatarUrl ? (
                              <img
                                src={member.avatarUrl}
                                alt={labelName}
                                className="h-10 w-10 shrink-0 rounded-full border border-border object-cover"
                              />
                            ) : (
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[13px] font-semibold text-primary-text">
                                {labelName.trim().slice(0, 2).toUpperCase()}
                              </div>
                            )}

                            <div className="min-w-0">
                              <p className="truncate text-[14px] font-medium text-text-primary">
                                {labelName}{' '}
                                {isSelf && (
                                  <span className="ml-1 text-[12px] font-semibold text-primary-text">
                                    ({t('account.teamSection.youBadge')})
                                  </span>
                                )}
                              </p>
                              {member.email && (
                                <p className="truncate text-[12px] text-text-secondary">
                                  {member.email}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2.5">
                            {owner && !isSelf && member.role !== 'owner' ? (
                              <select
                                aria-label={t(`roles.${member.role}`)}
                                value={member.role}
                                disabled={Boolean(busyAction)}
                                onChange={(e) => {
                                  const nextRole = e.target.value as 'admin' | 'employee';
                                  void runAction(`role-${member.id}`, () =>
                                    updateTeamMemberRole(member.id, nextRole)
                                  );
                                }}
                                className="min-h-[36px] rounded-[9px] border border-border bg-surface px-2.5 text-[13px] font-medium text-text-primary focus:border-primary focus:outline-none"
                              >
                                <option value="employee">{t('roles.employee')}</option>
                                <option value="admin">{t('roles.admin')}</option>
                              </select>
                            ) : (
                              <span className="text-[13px] font-semibold text-primary-text">
                                {t(`roles.${member.role}`)}
                              </span>
                            )}

                            {canRemove && (
                              <button
                                type="button"
                                disabled={Boolean(busyAction)}
                                onClick={() => setMemberToRemove(member)}
                                className="inline-flex min-h-[36px] items-center justify-center whitespace-nowrap shrink-0 rounded-[9px] border border-danger/30 bg-surface px-3 text-[12px] font-semibold text-danger-text hover:bg-danger-soft cursor-pointer disabled:opacity-50"
                              >
                                {t('account.teamSection.removeMemberBtn')}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Ownership Transfer (Owner only, when another member exists) */}
              {owner && transferableMembers.length > 0 && (
                <section className={cardCls}>
                  <div>
                    <h3 className="text-[15px] font-semibold text-text-primary">
                      {t('account.teamSection.transferTitle')}
                    </h3>
                    <p className="mt-0.5 text-[13px] text-text-secondary">
                      {t('account.teamSection.transferDesc')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <select
                      value={transferTargetId}
                      onChange={(e) => setTransferTargetId(e.target.value)}
                      className="min-w-[220px] flex-1 min-h-[42px] rounded-[10px] border border-border bg-surface px-3.5 text-[14px] text-text-primary focus:border-primary focus:outline-none"
                    >
                      <option value="">—</option>
                      {transferableMembers.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.displayName || m.email} ({t(`roles.${m.role}`)})
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      disabled={!selectedTransferMember || Boolean(busyAction)}
                      onClick={() => setTransferModalOpen(true)}
                      className={secondaryBtnCls}
                    >
                      <ArrowRightLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t('account.teamSection.transferBtn')}</span>
                    </button>
                  </div>
                </section>
              )}
            </div>
          )}

          {/* 4. SUSCRIPCIÓN Y FACTURACIÓN (S01 & S02) */}
          {activeSection === 'billing' && <SubscriptionSection />}

          {/* 5. SEGURIDAD */}
          {activeSection === 'security' && (
            <div className="space-y-5">
              <form onSubmit={handleChangePassword} className={cardCls}>
                <div>
                  <h2 className="text-[17px] font-semibold text-text-primary">
                    {t('account.securitySection.changePasswordTitle')}
                  </h2>
                  <p className="mt-0.5 text-[13px] text-text-secondary">
                    {t('account.securitySection.changePasswordDesc')}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <label className="block text-[13px] font-medium text-text-primary">
                    {t('account.securitySection.newPasswordLabel')}
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      autoComplete="new-password"
                      className={inputCls}
                    />
                  </label>
                  <label className="block text-[13px] font-medium text-text-primary">
                    {t('account.securitySection.confirmPasswordLabel')}
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      autoComplete="new-password"
                      className={inputCls}
                    />
                  </label>
                </div>

                {newPassword.length > 0 && (
                  <div className="grid grid-cols-1 gap-1.5 md:grid-cols-3 text-[12px]">
                    <span
                      className={
                        passwordValidation.checks.minLength
                          ? 'text-success font-medium'
                          : 'text-text-secondary'
                      }
                    >
                      • {t('passwordPolicy.minLength', { min: 8 })}
                    </span>
                    <span
                      className={
                        passwordValidation.checks.hasLowercase &&
                        passwordValidation.checks.hasUppercase
                          ? 'text-success font-medium'
                          : 'text-text-secondary'
                      }
                    >
                      • {t('passwordPolicy.upperLower')}
                    </span>
                    <span
                      className={
                        passwordValidation.checks.hasNumber
                          ? 'text-success font-medium'
                          : 'text-text-secondary'
                      }
                    >
                      • {t('passwordPolicy.number')}
                    </span>
                  </div>
                )}

                <div className="flex justify-end border-t border-border-subtle pt-4">
                  <button
                    type="submit"
                    disabled={
                      Boolean(busyAction) ||
                      !passwordValidation.valid ||
                      newPassword !== confirmPassword
                    }
                    className={primaryBtnCls}
                  >
                    {busyAction === 'change-password' ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                    ) : (
                      <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>{t('account.securitySection.updatePasswordBtn')}</span>
                  </button>
                </div>
              </form>

              {owner && (
                <form onSubmit={handleSaveOwnerPin} className={cardCls}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="flex items-center gap-2 text-[15px] font-semibold text-text-primary">
                        <Lock className="h-4 w-4 text-primary-text" aria-hidden="true" />
                        <span>{t('account.securitySection.pinTitle')}</span>
                      </h3>
                      <p className="mt-0.5 text-[13px] text-text-secondary">
                        {t('account.securitySection.pinDesc')}
                      </p>
                    </div>
                    {!isLoadingPinStatus && ownerPinStatus && (
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-medium ${
                          ownerPinStatus.hasPin
                            ? 'bg-success-soft text-success-text'
                            : 'bg-warning-soft text-warning-text'
                        }`}
                      >
                        {ownerPinStatus.hasPin
                          ? t('account.securitySection.pinConfiguredBadge')
                          : t('account.securitySection.pinNotConfiguredBadge')}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {ownerPinStatus?.hasPin && (
                      <label className="block text-[13px] font-medium text-text-primary md:col-span-2 md:max-w-[260px]">
                        {t('account.securitySection.pinCurrentLabel')}
                        <input
                          type="password"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={6}
                          autoComplete="off"
                          value={currentPinInput}
                          onChange={(e) =>
                            setCurrentPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                          }
                          placeholder={t('account.securitySection.pinPlaceholder')}
                          className={inputCls}
                          disabled={Boolean(busyAction) || isLoadingPinStatus}
                        />
                      </label>
                    )}

                    <label className="block text-[13px] font-medium text-text-primary">
                      {t('account.securitySection.pinNewLabel')}
                      <input
                        type="password"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={6}
                        autoComplete="off"
                        value={newPinInput}
                        onChange={(e) =>
                          setNewPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                        }
                        placeholder={t('account.securitySection.pinPlaceholder')}
                        className={inputCls}
                        disabled={Boolean(busyAction) || isLoadingPinStatus}
                      />
                    </label>

                    <label className="block text-[13px] font-medium text-text-primary">
                      {t('account.securitySection.pinConfirmLabel')}
                      <input
                        type="password"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={6}
                        autoComplete="off"
                        value={confirmPinInput}
                        onChange={(e) =>
                          setConfirmPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                        }
                        placeholder={t('account.securitySection.pinPlaceholder')}
                        className={inputCls}
                        disabled={Boolean(busyAction) || isLoadingPinStatus}
                      />
                    </label>
                  </div>

                  <p className="text-[12px] text-text-secondary">
                    {t('account.securitySection.pinFormatHint')}
                  </p>

                  <div className="flex justify-end border-t border-border-subtle pt-4">
                    <button
                      type="submit"
                      disabled={
                        Boolean(busyAction) ||
                        isLoadingPinStatus ||
                        newPinInput.length < 4 ||
                        newPinInput !== confirmPinInput ||
                        (Boolean(ownerPinStatus?.hasPin) && currentPinInput.length < 4)
                      }
                      className={primaryBtnCls}
                    >
                      {busyAction === 'save-owner-pin' ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                      ) : (
                        <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {busyAction === 'save-owner-pin'
                          ? t('account.securitySection.pinSaving')
                          : ownerPinStatus?.hasPin
                            ? t('account.securitySection.pinUpdateBtn')
                            : t('account.securitySection.pinSaveBtn')}
                      </span>
                    </button>
                  </div>
                </form>
              )}

              <section className={cardCls}>
                <div>
                  <h3 className="text-[15px] font-semibold text-text-primary">
                    {t('account.securitySection.resetEmailTitle')}
                  </h3>
                  <p className="mt-0.5 text-[13px] text-text-secondary">
                    {t('account.securitySection.resetEmailDesc', {
                      email: authUser?.email || '',
                    })}
                  </p>
                </div>

                <div>
                  <button
                    type="button"
                    disabled={Boolean(busyAction) || !authUser?.email}
                    onClick={() =>
                      void runAction(
                        'send-reset',
                        () => requestPasswordReset(authUser!.email),
                        t('account.securitySection.resetEmailSent', {
                          email: authUser?.email || '',
                        })
                      )
                    }
                    className={secondaryBtnCls}
                  >
                    <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('account.securitySection.sendResetBtn')}</span>
                  </button>
                </div>
              </section>

              <section className={cardCls}>
                <div>
                  <h3 className="text-[15px] font-semibold text-text-primary">
                    {t('account.securitySection.sessionsTitle')}
                  </h3>
                  <p className="mt-0.5 text-[13px] text-text-secondary">
                    {t('account.securitySection.sessionsDesc')}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() =>
                      void runAction('revoke-others', revokeOtherSessions)
                    }
                    className={secondaryBtnCls}
                  >
                    <Shield className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('account.securitySection.revokeOthersBtn')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => void runAction('sign-out', signOut)}
                    className="inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-[10px] border border-danger/30 bg-surface px-4 py-2 text-[13px] font-semibold text-danger-text hover:bg-danger-soft cursor-pointer disabled:opacity-50"
                  >
                    <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('account.securitySection.signOutBtn')}</span>
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* 6. PREFERENCIAS */}
          {activeSection === 'preferences' && (
            <form onSubmit={handleSavePreferences} noValidate className={cardCls}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-[17px] font-semibold text-text-primary">
                    {t('account.preferencesSection.title')}
                  </h2>
                  <p className="mt-0.5 text-[13px] text-text-secondary">
                    {t('account.preferencesSection.subtitle')}
                  </p>
                </div>
                {isPreferencesDirty && (
                  <span className="inline-flex items-center gap-1.5 rounded-[8px] border border-warning-border bg-warning-soft px-2.5 py-1 text-[12px] font-medium text-warning-text">
                    {t('theme.form.pendingBadge')}
                  </span>
                )}
              </div>

              {prefSaveError && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-danger-border bg-danger-soft px-4 py-3 text-[13px] text-danger-text"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="font-semibold">{t('theme.form.saveErrorTitle')}</p>
                      <p className="mt-0.5 text-[12.5px] opacity-90">{prefSaveError}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => void executeSavePreferences()}
                    className="inline-flex min-h-[36px] items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-[8px] border border-danger/30 bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-danger-text hover:bg-danger-soft cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('theme.form.retryBtn')}</span>
                  </button>
                </div>
              )}

              <div className="space-y-4 border-t border-border-subtle pt-4">
                <label className="block text-[13px] font-medium text-text-primary">
                  {t('account.preferencesSection.languageLabel')}
                  <select
                    value={prefLanguage}
                    disabled={Boolean(busyAction)}
                    aria-invalid={Boolean(prefFieldErrors.language)}
                    onChange={(e) => {
                      const nextLang = e.target.value as AccountLanguage;
                      setPrefLanguage(nextLang);
                      setPrefFieldErrors((prev) => ({ ...prev, language: undefined }));
                      setPrefSaveError(null);
                    }}
                    className={inputCls}
                  >
                    {languages.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.name}
                      </option>
                    ))}
                  </select>
                  {prefFieldErrors.language && (
                    <span
                      role="alert"
                      className="mt-1.5 block text-[12px] font-medium text-danger-text"
                    >
                      {t(`theme.form.${prefFieldErrors.language}`)}
                    </span>
                  )}
                  <span className="mt-1.5 block text-[12px] font-normal text-text-secondary">
                    {t('account.preferencesSection.languageHint')}
                  </span>
                </label>

                <ThemeSelector
                  themes={themes}
                  value={prefTheme}
                  disabled={Boolean(busyAction)}
                  error={
                    prefFieldErrors.theme
                      ? t(`theme.form.${prefFieldErrors.theme}`)
                      : undefined
                  }
                  onChange={(nextTheme) => {
                    setPrefTheme(nextTheme);
                    setPrefFieldErrors((prev) => ({ ...prev, theme: undefined }));
                    setPrefSaveError(null);
                  }}
                />

                <div className="rounded-[12px] border border-border bg-surface-subtle overflow-hidden">
                  <label className="flex items-start gap-3 p-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={prefNotifications}
                      onChange={(e) => setPrefNotifications(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-primary"
                    />
                    <div className="min-w-0">
                      <span className="flex items-center gap-1.5 text-[14px] font-medium text-text-primary">
                        <Bell className="h-4 w-4 text-primary-text" aria-hidden="true" />
                        {t('account.preferencesSection.notificationsLabel')}
                      </span>
                      <span className="mt-0.5 block text-[12px] text-text-secondary">
                        {t('account.preferencesSection.notificationsHint')}
                      </span>
                    </div>
                  </label>

                  {currentBusiness && (
                    <div className="border-t border-border bg-surface divide-y divide-border-subtle">
                      <div className="px-4 py-2.5">
                        <p className="text-[12px] font-semibold uppercase tracking-[0.04em] text-text-secondary">
                          {t('notifications.prefsSectionTitle')}
                        </p>
                      </div>

                      {/* Inventory (all roles) */}
                      <label className="flex items-start justify-between gap-3 px-4 py-3 cursor-pointer">
                        <div className="min-w-0">
                          <span className="block text-[13px] font-medium text-text-primary">
                            {t('notifications.categories.inventory')}
                          </span>
                          <span className="mt-0.5 block text-[12px] text-text-secondary">
                            {manager
                              ? t('notifications.prefsInventoryManagerHint')
                              : t('notifications.prefsInventoryEmployeeHint')}
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          disabled={!prefNotifications}
                          checked={prefNotifications && catInventory}
                          onChange={(e) => setCatInventory(e.target.checked)}
                          className="mt-1 h-4 w-4 shrink-0 accent-primary disabled:opacity-40"
                        />
                      </label>

                      {/* Sales (all roles: managers see business sales; employees see only own sales) */}
                      <label className="flex items-start justify-between gap-3 px-4 py-3 cursor-pointer">
                        <div className="min-w-0">
                          <span className="block text-[13px] font-medium text-text-primary">
                            {t('notifications.categories.sales')}
                          </span>
                          <span className="mt-0.5 block text-[12px] text-text-secondary">
                            {manager
                              ? t('notifications.prefsSalesManagerHint')
                              : t('notifications.prefsSalesEmployeeHint')}
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          disabled={!prefNotifications}
                          checked={prefNotifications && catSales}
                          onChange={(e) => setCatSales(e.target.checked)}
                          className="mt-1 h-4 w-4 shrink-0 accent-primary disabled:opacity-40"
                        />
                      </label>

                      {/* Finances (owner + admin only) */}
                      {manager && (
                        <label className="flex items-start justify-between gap-3 px-4 py-3 cursor-pointer">
                          <div className="min-w-0">
                            <span className="block text-[13px] font-medium text-text-primary">
                              {t('notifications.categories.finances')}
                            </span>
                            <span className="mt-0.5 block text-[12px] text-text-secondary">
                              {t('notifications.prefsFinancesHint')}
                            </span>
                          </div>
                          <input
                            type="checkbox"
                            disabled={!prefNotifications}
                            checked={prefNotifications && catFinances}
                            onChange={(e) => setCatFinances(e.target.checked)}
                            className="mt-1 h-4 w-4 shrink-0 accent-primary disabled:opacity-40"
                          />
                        </label>
                      )}

                      {/* Team (managers see team activity; employees see own account/role notices) */}
                      <label className="flex items-start justify-between gap-3 px-4 py-3 cursor-pointer">
                        <div className="min-w-0">
                          <span className="block text-[13px] font-medium text-text-primary">
                            {t('notifications.categories.team')}
                          </span>
                          <span className="mt-0.5 block text-[12px] text-text-secondary">
                            {manager
                              ? t('notifications.prefsTeamManagerHint')
                              : t('notifications.prefsTeamEmployeeHint')}
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          disabled={!prefNotifications}
                          checked={prefNotifications && catTeam}
                          onChange={(e) => setCatTeam(e.target.checked)}
                          className="mt-1 h-4 w-4 shrink-0 accent-primary disabled:opacity-40"
                        />
                      </label>

                      {/* Security (mandatory critical alerts always remain active) */}
                      <label className="flex items-start justify-between gap-3 px-4 py-3 cursor-pointer">
                        <div className="min-w-0">
                          <span className="block text-[13px] font-medium text-text-primary">
                            {t('notifications.categories.security')}
                          </span>
                          <span className="mt-0.5 block text-[12px] text-text-secondary">
                            {t('notifications.prefsSecurityHint')}
                          </span>
                          <span className="mt-1 block text-[11px] font-medium text-primary-text">
                            {t('notifications.prefsMandatorySecurityNote')}
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          disabled={!prefNotifications}
                          checked={prefNotifications && catSecurity}
                          onChange={(e) => setCatSecurity(e.target.checked)}
                          className="mt-1 h-4 w-4 shrink-0 accent-primary disabled:opacity-40"
                        />
                      </label>

                      {/* Subscription (owner only) */}
                      {owner && (
                        <label className="flex items-start justify-between gap-3 px-4 py-3 cursor-pointer">
                          <div className="min-w-0">
                            <span className="block text-[13px] font-medium text-text-primary">
                              {t('notifications.categories.subscription')}
                            </span>
                            <span className="mt-0.5 block text-[12px] text-text-secondary">
                              {t('notifications.prefsSubscriptionHint')}
                            </span>
                          </div>
                          <input
                            type="checkbox"
                            disabled={!prefNotifications}
                            checked={prefNotifications && catSubscription}
                            onChange={(e) => setCatSubscription(e.target.checked)}
                            className="mt-1 h-4 w-4 shrink-0 accent-primary disabled:opacity-40"
                          />
                        </label>
                      )}
                    </div>
                  )}
                </div>

                <label className="flex items-start gap-3 rounded-[12px] border border-border bg-surface-subtle p-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefCompact}
                    onChange={(e) => setPrefCompact(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-primary"
                  />
                  <div className="min-w-0">
                    <span className="block text-[14px] font-medium text-text-primary">
                      {t('account.preferencesSection.compactModeLabel')}
                    </span>
                    <span className="mt-0.5 block text-[12px] text-text-secondary">
                      {t('account.preferencesSection.compactModeHint')}
                    </span>
                  </div>
                </label>

                <label className="flex items-start gap-3 rounded-[12px] border border-border bg-surface-subtle p-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefCurrencyCode}
                    onChange={(e) => setPrefCurrencyCode(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-primary"
                  />
                  <div className="min-w-0">
                    <span className="block text-[14px] font-medium text-text-primary">
                      {t('account.preferencesSection.showCurrencyCodeLabel')}
                    </span>
                    <span className="mt-0.5 block text-[12px] text-text-secondary">
                      {t('account.preferencesSection.showCurrencyCodeHint')}
                    </span>
                  </div>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border-subtle pt-4">
                <button
                  type="button"
                  disabled={!isPreferencesDirty || Boolean(busyAction)}
                  onClick={() => {
                    resetPreferencesDraft();
                    setStatusBanner(null);
                  }}
                  className={secondaryBtnCls}
                >
                  <span>{t('theme.form.discardBtn')}</span>
                </button>
                <button
                  type="submit"
                  disabled={!isPreferencesDirty || Boolean(busyAction)}
                  className={primaryBtnCls}
                >
                  {busyAction === 'save-preferences' && (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                  )}
                  <span>
                    {busyAction === 'save-preferences'
                      ? t('theme.form.saving')
                      : t('account.preferencesSection.savePreferencesBtn')}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* 7. AYUDA Y LEGAL */}
          {activeSection === 'help' && (
            <div className="space-y-5">
              {currentBusiness && <HelpChat businessId={currentBusiness.id} />}

              <section className={cardCls}>
                <h2 className="text-[16px] font-semibold text-text-primary">
                  {t('account.helpSection.faqTitle')}
                </h2>
                <div className="divide-y divide-border-subtle">
                  {faqs.map((faq) => (
                    <details key={faq.q} className="py-3 first:pt-0 last:pb-0">
                      <summary className="cursor-pointer text-[14px] font-medium text-text-primary">
                        {faq.q}
                      </summary>
                      <p className="mt-2 text-[13px] leading-relaxed text-text-muted">
                        {faq.a}
                      </p>
                    </details>
                  ))}
                </div>
              </section>

              <section className={cardCls}>
                <h3 className="text-[15px] font-semibold text-text-primary">
                  {t('account.helpSection.supportTitle')}
                </h3>
                <p className="text-[13px] text-text-secondary">
                  {t('account.helpSection.supportDesc')}
                </p>
                <a
                  href="mailto:info@novacodetech.com"
                  className="inline-flex items-center gap-2 text-[13px] font-semibold text-primary-text hover:underline"
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  <span>info@novacodetech.com</span>
                </a>

                <div className="border-t border-border-subtle pt-4">
                  <p className="mb-2 text-[12px] font-semibold uppercase tracking-[0.05em] text-text-secondary">
                    {t('account.helpSection.legalTitle')}
                  </p>
                  <div className="flex flex-wrap gap-5 text-[13px] font-semibold text-primary-text">
                    <a href="#/terminos" className="hover:underline">
                      {t('account.helpSection.termsBtn')}
                    </a>
                    <a href="#/privacidad" className="hover:underline">
                      {t('account.helpSection.privacyBtn')}
                    </a>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* 8. ACCOUNT MANAGEMENT */}
          {activeSection === 'danger' && (
            <section className="rounded-[16px] border border-border bg-surface p-4 sm:p-6 space-y-4">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-primary-text">
                  <Settings className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-[17px] font-semibold text-text-primary">
                    {t('account.dangerSection.title')}
                  </h2>
                  <p className="mt-0.5 text-[13px] text-text-secondary">
                    {t('account.dangerSection.subtitle')}
                  </p>
                </div>
              </div>

              {isLoadingEligibility && (
                <div className="flex items-center gap-2 text-[13px] text-text-secondary">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>{t('common.loading')}</span>
                </div>
              )}

              {eligibilityCheckFailed && !isLoadingEligibility && (
                <div className="rounded-[12px] border border-warning/30 bg-warning-soft p-4 space-y-3">
                  <p className="text-[13px] text-warning-text">
                    {t('common.errorGeneric')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setEligibilityReload((value) => value + 1)}
                    className={secondaryBtnCls}
                  >
                    <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('common.retry')}</span>
                  </button>
                </div>
              )}

              {deletionEligibility && !deletionEligibility.canDelete && (
                <div className="rounded-[12px] border border-warning/30 bg-warning-soft p-4 space-y-3">
                  <p className="text-[14px] font-semibold text-warning-text">
                    {t('account.dangerSection.blockedTitle')}
                  </p>
                  <p className="text-[13px] text-warning-text">
                    {t('account.dangerSection.blockedDesc')}
                  </p>
                  <ul className="list-disc pl-5 text-[13px] font-medium text-warning-text">
                    {deletionEligibility.blockedBusinesses.map((b) => (
                      <li key={b.businessId}>
                        {b.businessName} ({b.otherMembersCount}{' '}
                        {t('common.memberPlural')})
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={() => setActiveSection('team')}
                    className={secondaryBtnCls}
                  >
                    <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('account.sections.team')}</span>
                  </button>
                </div>
              )}

              <div className="rounded-[12px] border border-danger/20 bg-danger-soft/50 p-4 space-y-3">
                <p className="text-[14px] font-semibold text-text-primary">
                  {t('account.dangerSection.deleteTitle')}
                </p>
                <p className="text-[13px] leading-relaxed text-text-muted">
                  {t('account.dangerSection.deleteDesc')}
                </p>
                <button
                  type="button"
                  disabled={Boolean(busyAction) || isLoadingEligibility}
                  onClick={() => {
                    setDeleteKeywordInput('');
                    setDeleteModalOpen(true);
                  }}
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-[10px] bg-danger px-4 py-2 text-[13px] font-semibold text-white hover:bg-danger-hover transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('account.dangerSection.openDeleteModalBtn')}</span>
                </button>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Modal: Confirm Remove Team Member (No window.confirm) */}
      {memberToRemove && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-member-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyAction) {
              setMemberToRemove(null);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#17191C]/50 px-5 backdrop-blur-xs"
        >
          <div className="w-full max-w-[440px] rounded-[16px] border border-border bg-surface p-4 sm:p-6 space-y-4 shadow-xl">
            <h3 id="remove-member-title" className="text-[17px] font-semibold text-text-primary">
              {t('account.teamSection.confirmRemoveTitle')}
            </h3>
            <p className="text-[13px] leading-relaxed text-text-muted">
              {t('account.teamSection.confirmRemoveDesc', {
                name: memberToRemove.displayName || memberToRemove.email,
                email: memberToRemove.email,
                business: currentBusiness?.name || '',
              })}
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                autoFocus
                onClick={() => setMemberToRemove(null)}
                className={secondaryBtnCls}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => {
                  const targetId = memberToRemove.id;
                  setMemberToRemove(null);
                  void runAction(`remove-${targetId}`, () =>
                    removeTeamMember(targetId)
                  );
                }}
                className="inline-flex min-h-[40px] items-center justify-center whitespace-nowrap shrink-0 rounded-[10px] bg-danger px-4 py-2 text-[13px] font-semibold text-white hover:bg-danger-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/40 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {t('account.teamSection.confirmRemoveAction')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirm Ownership Transfer */}
      {transferModalOpen && selectedTransferMember && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="transfer-owner-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyAction) {
              setTransferModalOpen(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#17191C]/50 px-5 backdrop-blur-xs"
        >
          <div className="w-full max-w-[460px] rounded-[16px] border border-border bg-surface p-4 sm:p-6 space-y-4 shadow-xl">
            <h3 id="transfer-owner-title" className="text-[17px] font-semibold text-text-primary">
              {t('account.teamSection.transferModalTitle')}
            </h3>
            <p className="text-[13px] leading-relaxed text-text-muted">
              {t('account.teamSection.transferModalDesc', {
                business: currentBusiness?.name || '',
                name: selectedTransferMember.displayName || selectedTransferMember.email,
                email: selectedTransferMember.email,
              })}
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                autoFocus
                onClick={() => setTransferModalOpen(false)}
                className={secondaryBtnCls}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => {
                  const targetUserId = selectedTransferMember.userId;
                  setTransferModalOpen(false);
                  setTransferTargetId('');
                  void runAction('transfer-ownership', () =>
                    transferOwnership(targetUserId)
                  );
                }}
                className={primaryBtnCls}
              >
                {t('account.teamSection.transferConfirmAction')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirm Direct Permanent Account Deletion */}
      {deleteModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyAction) {
              setDeleteModalOpen(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#17191C]/55 px-5 backdrop-blur-xs"
        >
          <div className="w-full max-w-[460px] rounded-[16px] border border-border bg-surface p-4 sm:p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h3
                id="delete-account-modal-title"
                className="text-[17px] font-semibold text-danger-text"
              >
                {t('account.dangerSection.modalTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setDeleteModalOpen(false)}
                aria-label={t('common.close')}
                className="rounded-[6px] p-1 text-text-secondary hover:bg-surface-muted hover:text-text-primary cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="text-[13px] leading-relaxed text-text-muted">
              {t('account.dangerSection.modalWarning')}
            </p>

            {deletionEligibility && !deletionEligibility.canDelete && (
              <div className="rounded-[12px] border border-warning/30 bg-warning-soft p-3 space-y-2">
                <p className="text-[13px] font-semibold text-warning-text">
                  {t('account.dangerSection.blockedTitle')}
                </p>
                <p className="text-[12px] leading-relaxed text-warning-text">
                  {t('account.dangerSection.blockedDesc')}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteModalOpen(false);
                    setActiveSection('team');
                  }}
                  className={secondaryBtnCls}
                >
                  <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('account.sections.team')}</span>
                </button>
              </div>
            )}

            {eligibilityCheckFailed && (
              <p className="text-[12px] text-danger-text">{t('common.errorGeneric')}</p>
            )}

            <label className="block text-[13px] font-medium text-text-primary">
              {t('account.dangerSection.modalConfirmInstruction', {
                keyword: requiredKeyword,
              })}
              <input
                type="text"
                value={deleteKeywordInput}
                onChange={(e) => setDeleteKeywordInput(e.target.value)}
                placeholder={t('account.dangerSection.modalPlaceholder')}
                className={inputCls}
                autoFocus
              />
            </label>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteModalOpen(false)}
                className={secondaryBtnCls}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={
                  Boolean(busyAction) ||
                  isLoadingEligibility ||
                  eligibilityCheckFailed ||
                  !deletionEligibility?.canDelete ||
                  deleteKeywordInput.trim() !== requiredKeyword
                }
                onClick={() => {
                  setDeleteModalOpen(false);
                  void runAction('delete-account', deleteOwnAccount);
                }}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-[10px] bg-danger px-4 py-2 text-[13px] font-semibold text-white hover:bg-danger-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/40 disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {busyAction === 'delete-account' && (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                )}
                <span>{t('account.dangerSection.modalConfirmBtn')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Preferences Leave Confirmation Modal */}
      {pendingLeaveAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="unsaved-prefs-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyAction) {
              setPendingLeaveAction(null);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#17191C]/55 px-5 backdrop-blur-xs"
        >
          <div className="w-full max-w-[440px] rounded-[16px] border border-border bg-surface p-4 sm:p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h3
                id="unsaved-prefs-modal-title"
                className="text-[17px] font-semibold text-text-primary"
              >
                {t('theme.form.leaveModalTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setPendingLeaveAction(null)}
                aria-label={t('common.close')}
                className="rounded-[6px] p-1 text-text-secondary hover:bg-surface-muted hover:text-text-primary cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="text-[13px] leading-relaxed text-text-muted">
              {t('theme.form.leaveModalDescription')}
            </p>

            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPendingLeaveAction(null)}
                className={secondaryBtnCls}
              >
                {t('theme.form.stayBtn')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = pendingLeaveAction;
                  setPendingLeaveAction(null);
                  action();
                }}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-[10px] bg-danger px-4 py-2 text-[13px] font-semibold text-white hover:bg-danger-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/40"
              >
                <span>{t('theme.form.leaveConfirmBtn')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
