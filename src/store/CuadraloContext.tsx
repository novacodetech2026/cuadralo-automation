import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  changeAppLanguage,
  getActiveLanguage,
  i18n,
  type AccountLanguage,
} from '../i18n';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';
import {
  businessRepository,
  expenseRepository,
  recurringExpenseRepository,
  inventoryRepository,
  notificationRepository,
  productRepository,
  saleRepository,
  subscriptionRepository,
} from '../repositories';
import { aiService, loadAIHistory } from '../services/aiService';
import { authService } from '../services/authService';
import { storageService } from '../services/storageService';
import { translateSupabaseError } from '../services/supabaseErrors';
import { useOptionalTheme } from '../theme/ThemeProvider';
import {
  DEFAULT_THEME_ID,
  applyThemeToDocument,
  clearActiveThemeSession,
  isValidThemeId,
  normalizeThemeId,
  persistStoredTheme,
  readStoredTheme,
} from '../theme/themes';
import { isAllowedLanguage } from '../utils/preferencesDraft';
import type {
  AIAttachment,
  AIImportMode,
  AIMessage,
  AIMutatedDomain,
  AIQueryContext,
  AccountDeletionEligibility,
  AdjustInventoryInput,
  AppNotification,
  AppRoute,
  ArchiveProductResult,
  AuthUser,
  Business,
  BusinessEntitlements,
  BusinessInvitationRecord,
  BusinessMembership,
  BusinessRole,
  BusinessType,
  CartItem,
  CheckoutResult,
  CreateBusinessInput,
  CreateExpenseInput,
  CreateRecurringExpenseInput,
  CreateProductInput,
  DisplayPreferences,
  Expense,
  GrowthInsight,
  GrowthInsightAIContext,
  RecurringExpense,
  HomeMobileTab,
  InventoryFilter,
  InventoryMovement,
  MainTab,
  NotificationCategory,
  NotificationPreferences,
  OAuthProvider,
  OnboardingDraftData,
  OnboardingFocusArea,
  OnboardingInventoryChoice,
  OwnerPinStatus,
  PaymentMethod,
  PlanDowngradePreview,
  Product,
  ProfileSectionId,
  ReportPeriod,
  RestoreProductResult,
  Sale,
  SaleAuditLog,
  SaleMutationResult,
  SalesSummary,
  SetOwnerPinResult,
  SubscriptionBillingInterval,
  SubscriptionFeatureKey,
  SubscriptionPlan,
  SubscriptionPlanCode,
  TeamMemberRecord,
  UpdateExpenseInput,
  UpdateRecurringExpenseInput,
  UpdateNotificationPreferencesInput,
  UpdateProductInput,
  UpdateSaleInput,
  UserProfile,
  UserProfileRecord,
} from '../types/cuadralo';
import {
  configureFormatting,
  getDateKeyInTimezone,
} from '../utils/format';
import { addDaysToDateKey, buildAIQueryContext, isActiveSale } from '../utils/reports';
import { isValidQuantity, roundMoney, roundQuantity } from '../utils/quantity';
import {
  hasFeatureEntitlement,
  isReadOnlySubscription,
} from '../utils/subscriptionEntitlements';

interface AdjustInventoryResult {
  ok: boolean;
  movement?: InventoryMovement;
  errorMessage?: string;
}

interface CuadraloContextValue {
  isSupabaseConfigured: boolean;
  authUser: AuthUser | null;
  authRecoveryMode: boolean;
  clearAuthRecoveryMode: () => void;
  currentBusiness: Business | null;
  businessMembership: BusinessMembership | null;
  memberships: BusinessMembership[];
  canViewFinancials: boolean;
  subscriptionPlans: SubscriptionPlan[];
  entitlements: BusinessEntitlements | null;
  isSubscriptionLoading: boolean;
  isSubscriptionReadOnly: boolean;
  canUseFeature: (featureKey: SubscriptionFeatureKey) => boolean;
  refreshSubscriptionPlans: () => Promise<SubscriptionPlan[]>;
  refreshSubscription: (businessIdOverride?: string) => Promise<BusinessEntitlements | null>;
  startBusinessTrial: (
    planCode: SubscriptionPlanCode,
    billingInterval?: SubscriptionBillingInterval,
    businessIdOverride?: string
  ) => Promise<BusinessEntitlements>;
  changeTrialPlan: (
    planCode: SubscriptionPlanCode,
    billingInterval?: SubscriptionBillingInterval
  ) => Promise<BusinessEntitlements>;
  getDowngradePreview: (
    targetPlanCode: SubscriptionPlanCode
  ) => Promise<PlanDowngradePreview | null>;
  onboardingState: UserProfileRecord | null;
  needsOnboarding: boolean;
  isAuthLoading: boolean;
  isBusinessDataLoading: boolean;
  dataLoadError: string | null;
  isOffline: boolean;
  userLanguage: AccountLanguage;
  setUserLanguage: (language: AccountLanguage) => Promise<void>;
  notificationPreference: boolean;
  notificationPreferences: NotificationPreferences | null;
  updateNotificationPreferences: (
    input: UpdateNotificationPreferencesInput
  ) => Promise<NotificationPreferences>;
  profileSection: ProfileSectionId;
  setProfileSection: (section: ProfileSectionId) => void;
  openProfileSection: (section: ProfileSectionId) => void;
  registerNavigationGuard: (
    guard: ((proceed: () => void) => boolean) | null
  ) => void;
  displayPreferences: DisplayPreferences;
  updateUserPreferences: (patch: {
    language?: AccountLanguage;
    notificationPreference?: boolean;
    displayPreferences?: DisplayPreferences;
  }) => Promise<void>;
  updateUserProfile: (updates: {
    displayName?: string;
    avatarFile?: File | null;
    removeAvatar?: boolean;
  }) => Promise<void>;
  updateUserEmail: (newEmail: string) => Promise<void>;
  updateUserPassword: (newPassword: string) => Promise<void>;
  revokeOtherSessions: () => Promise<void>;
  deleteOwnAccount: () => Promise<void>;
  getAccountDeletionEligibility: () => Promise<AccountDeletionEligibility>;
  teamMembers: TeamMemberRecord[];
  businessInvitations: BusinessInvitationRecord[];
  isTeamLoading: boolean;
  refreshTeamData: () => Promise<void>;
  inviteTeamMember: (
    email: string,
    role: 'admin' | 'employee'
  ) => Promise<BusinessInvitationRecord>;
  resendInvitation: (invitationId: string) => Promise<BusinessInvitationRecord>;
  cancelInvitation: (invitationId: string) => Promise<void>;
  updateTeamMemberRole: (membershipId: string, role: BusinessRole) => Promise<void>;
  removeTeamMember: (membershipId: string) => Promise<void>;
  transferOwnership: (newOwnerUserId: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (
    email: string,
    password: string,
    displayName?: string,
    language?: AccountLanguage
  ) => Promise<{ needsEmailConfirmation: boolean }>;
  signInWithOAuth: (provider: OAuthProvider) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  completePasswordReset: (newPassword: string) => Promise<void>;
  resendVerificationEmail: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  createBusiness: (input: CreateBusinessInput) => Promise<Business>;
  saveOnboardingStep: (
    step: number,
    dataPatch?: Partial<OnboardingDraftData>,
    displayName?: string,
    language?: AccountLanguage
  ) => Promise<void>;
  saveOnboardingBusiness: (input: {
    name: string;
    businessType?: BusinessType;
    country?: string;
    currency: string;
    timezone: string;
    focusAreas?: OnboardingFocusArea[];
    displayName?: string;
  }) => Promise<Business>;
  finishOnboarding: (options?: {
    targetRoute?: AppRoute;
    inventoryChoice?: OnboardingInventoryChoice;
  }) => Promise<void>;
  updateCurrentBusinessDetails: (updates: {
    name?: string;
    businessType?: BusinessType | string;
    country?: string;
    currency?: string;
    timezone?: string;
    language?: AccountLanguage;
    taxEnabled?: boolean; taxName?: string; taxRate?: number; taxInclusive?: boolean; discountsEnabled?: boolean;
    defaultPaymentMethod?: PaymentMethod | null;
    logoFile?: File | null;
    removeLogo?: boolean;
  }) => Promise<Business>;
  dismissFirstSteps: () => Promise<void>;
  markAIExploredForChecklist: () => Promise<void>;
  retryLoadBusinessData: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  activeRoute: AppRoute;
  activeTab: MainTab;
  homeMobileTab: HomeMobileTab;
  setHomeMobileTab: (tab: HomeMobileTab) => void;
  navigateTo: (route: AppRoute) => void;
  selectTab: (tab: MainTab) => void;
  isLoading: boolean;
  profile: UserProfile;
  products: Product[];
  selectedProductId: string | null;
  inventoryFilter: InventoryFilter;
  setInventoryFilter: (filter: InventoryFilter) => void;
  openAttentionInventory: () => void;
  openProductDetail: (productId: string) => void;
  getProduct: (productId: string) => Product | undefined;
  addProduct: (input: CreateProductInput) => Promise<Product>;
  updateProduct: (productId: string, updates: UpdateProductInput) => Promise<Product>;
  getOwnerPinStatus: () => Promise<OwnerPinStatus>;
  setOwnerSecurityPin: (newPin: string, currentPin?: string) => Promise<SetOwnerPinResult>;
  archiveProduct: (
    productId: string,
    pin: string,
    reason?: string
  ) => Promise<ArchiveProductResult>;
  restoreArchivedProduct: (
    productId: string,
    pin: string,
    reason?: string
  ) => Promise<RestoreProductResult>;
  adjustInventory: (input: AdjustInventoryInput) => Promise<AdjustInventoryResult>;
  inventoryMovements: InventoryMovement[];
  getProductMovements: (productId: string) => InventoryMovement[];
  sales: Sale[];
  salesSummary: SalesSummary;
  expenses: Expense[];
  recurringExpenses: RecurringExpense[];
  selectedExpenseId: string | null;
  expenseReturnRoute: 'inicio' | 'gastos';
  openExpenseDetail: (expenseId: string) => void;
  getExpense: (expenseId: string) => Expense | undefined;
  addExpense: (input: CreateExpenseInput) => Promise<Expense>;
  addRecurringExpense: (input: CreateRecurringExpenseInput) => Promise<RecurringExpense>;
  updateRecurringExpense: (id: string, input: UpdateRecurringExpenseInput) => Promise<RecurringExpense>;
  updateExpense: (expenseId: string, updates: UpdateExpenseInput) => Promise<Expense>;
  deleteExpense: (expenseId: string) => Promise<boolean>;
  reportPeriod: ReportPeriod;
  setReportPeriod: (period: ReportPeriod) => void;
  aiQueryContext: AIQueryContext;
  attentionProducts: Product[];
  notifications: AppNotification[];
  unreadNotificationsCount: number;
  isNotificationsLoading: boolean;
  notificationsError: string | null;
  notificationsHasMore: boolean;
  fetchNotifications: (options?: {
    category?: NotificationCategory | null;
    unreadOnly?: boolean;
    append?: boolean;
  }) => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  markAllNotificationsRead: (category?: NotificationCategory | null) => Promise<void>;
  openNotificationTarget: (notification: AppNotification) => void;
  cart: CartItem[];
  cartItemCount: number;
  cartSubtotal: number;
  cartTotal: number;
  addToCart: (product: Product) => void;
  incrementCartItem: (productId: string) => void;
  decrementCartItem: (productId: string) => void;
  setCartItemQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  isSubmittingSale: boolean;
  lastCompletedSale: Sale | null;
  completeSale: (paymentMethod: PaymentMethod, options?: {discount: number; discountType: 'fixed' | 'percentage'; idempotencyKey: string}) => Promise<CheckoutResult>;
  updateSale: (input: UpdateSaleInput) => Promise<SaleMutationResult>;
  voidSale: (saleId: string, reason?: string) => Promise<SaleMutationResult>;
  getSaleAuditLogs: (saleId: string) => Promise<SaleAuditLog[]>;
  startNewSale: () => void;
  aiMessages: AIMessage[];
  isSendingAI: boolean;
  busyAIActionId: string | null;
  sendAIMessage: (payload: {
    text?: string;
    attachments: AIAttachment[];
    preserveOnError?: boolean;
    insightContext?: GrowthInsightAIContext;
  }) => Promise<void>;
  confirmAIAction: (actionId: string) => Promise<void>;
  cancelAIAction: (actionId: string) => Promise<void>;
  editAIAction: (
    actionId: string,
    updatedFields: Record<string, unknown>
  ) => Promise<boolean>;
  executeOwnerPinAIAction: (params: {
    actionId: string;
    kind: 'archive_product' | 'restore_product';
    productId: string;
    pin: string;
    reason?: string;
  }) => Promise<ArchiveProductResult | RestoreProductResult>;
  selectAIImportMode: (importMode: AIImportMode) => Promise<void>;
  reviseAIImport: (
    jobId: string,
    updates: Array<{
      row_index: number;
      name?: string;
      barcode?: string;
      price?: number | string | null;
      quantity?: number | string;
    }>
  ) => Promise<boolean>;
  confirmAIImport: (jobId: string) => Promise<void>;
  cancelAIImport: (jobId: string) => Promise<void>;
  clearAIConversation: () => void;
  isFloatingAIOpen: boolean;
  setFloatingAIOpen: (open: boolean) => void;
  exploreInsightWithAI: (insightOrPrompt: GrowthInsight | string) => void;
  feedbackMessage: string | null;
  showFeedback: (message: string) => void;
  dismissFeedback: () => void;
}

const CuadraloContext = createContext<CuadraloContextValue | null>(null);

function getTabForRoute(route: AppRoute): MainTab {
  switch (route) {
    case 'inicio':
    case 'notificaciones':
      return 'inicio';
    case 'ventas':
    case 'checkout':
    case 'sale-success':
      return 'ventas';
    case 'inventario':
    case 'agregar-producto':
    case 'producto-detalle':
    case 'editar-producto':
    case 'ajustar-inventario':
      return 'inventario';
    case 'reportes':
      return 'reportes';
    case 'oportunidades':
      return 'oportunidades';
    case 'gastos':
    case 'registrar-gasto':
    case 'gasto-detalle':
    case 'editar-gasto':
    case 'gastos-recurrentes':
      return 'gastos';
    case 'perfil':
      return 'perfil';
  }
}

function getPreferredBusinessKey(userId: string): string {
  return `cuadralo_active_business_${userId}`;
}

function readPreferredBusinessId(userId: string): string | null {
  try {
    return window.localStorage.getItem(getPreferredBusinessKey(userId));
  } catch {
    return null;
  }
}

function writePreferredBusinessId(userId: string, businessId: string | null): void {
  try {
    if (businessId) {
      window.localStorage.setItem(getPreferredBusinessKey(userId), businessId);
    } else {
      window.localStorage.removeItem(getPreferredBusinessKey(userId));
    }
  } catch {
    // Ignore storage unavailability
  }
}

function deriveUserProfile(
  user: AuthUser | null,
  profileData: UserProfileRecord | null,
  business: Business | null,
  language: AccountLanguage
): UserProfile {
  if (!user) {
    return {
      firstName: '',
      fullName: '',
      email: '',
      businessName: '',
      language,
    };
  }

  const fullName = (
    profileData?.displayName ||
    profileData?.onboardingData?.displayName ||
    user.displayName ||
    ''
  ).trim();
  const firstName = fullName ? fullName.split(/\s+/)[0] : '';

  return {
    id: user.id,
    firstName,
    fullName,
    email: user.email,
    businessName: business?.name ?? '',
    avatarUrl: profileData?.avatarUrl || user.avatarUrl,
    language,
  };
}

function prependUniqueById<T extends { id: string }>(items: T[], item: T): T[] {
  return [item, ...items.filter((existing) => existing.id !== item.id)];
}

export function CuadraloProvider({ children }: { children: ReactNode }) {
  const [activeRoute, setActiveRoute] = useState<AppRoute>('inicio');
  const [homeMobileTab, setHomeMobileTab] = useState<HomeMobileTab>('analytics');

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authRecoveryMode, setAuthRecoveryMode] = useState(false);
  const [profileRecord, setProfileRecord] = useState<UserProfileRecord | null>(null);
  const [memberships, setMemberships] = useState<BusinessMembership[]>([]);
  const [currentBusiness, setCurrentBusiness] = useState<Business | null>(null);
  const [businessMembership, setBusinessMembership] =
    useState<BusinessMembership | null>(null);

  const [teamMembers, setTeamMembers] = useState<TeamMemberRecord[]>([]);
  const [businessInvitations, setBusinessInvitations] = useState<
    BusinessInvitationRecord[]
  >([]);
  const [isTeamLoading, setIsTeamLoading] = useState(false);

  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(isSupabaseConfigured);
  const [isBusinessDataLoading, setIsBusinessDataLoading] = useState(false);
  const [dataLoadError, setDataLoadError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [guestLanguage, setGuestLanguage] = useState<AccountLanguage>(() =>
    getActiveLanguage()
  );

  const [products, setProducts] = useState<Product[]>([]);
  const [inventoryMovements, setInventoryMovements] = useState<InventoryMovement[]>([]);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [inventoryFilter, setInventoryFilter] = useState<InventoryFilter>('all');

  const [sales, setSales] = useState<Sale[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [recurringExpenses, setRecurringExpenses] = useState<RecurringExpense[]>([]);
  const [selectedExpenseId, setSelectedExpenseId] = useState<string | null>(null);
  const [expenseReturnRoute, setExpenseReturnRoute] = useState<'inicio' | 'gastos'>(
    'gastos'
  );
  const [reportPeriod, setReportPeriod] = useState<ReportPeriod>('hoy');
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [notificationPreferences, setNotificationPreferences] =
    useState<NotificationPreferences | null>(null);
  const [isNotificationsLoading, setIsNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  const [notificationsHasMore, setNotificationsHasMore] = useState(false);
  const [profileSection, setProfileSection] = useState<ProfileSectionId>('profile');
  const notificationFilterRef = useRef<{
    category: NotificationCategory | null;
    unreadOnly: boolean;
  }>({ category: null, unreadOnly: false });
  const NOTIFICATIONS_PAGE_SIZE = 30;
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isSubmittingSale, setIsSubmittingSale] = useState(false);
  const [lastCompletedSale, setLastCompletedSale] = useState<Sale | null>(null);

  const [aiMessages, setAiMessages] = useState<AIMessage[]>([]);
  const [isSendingAI, setIsSendingAI] = useState(false);
  const [busyAIActionId, setBusyAIActionId] = useState<string | null>(null);
  const [isFloatingAIOpen, setFloatingAIOpen] = useState(false);
  const aiConversationRef = useRef<string | undefined>(undefined);
  const aiScopeRef = useRef(0);
  const aiBusyRef = useRef(false);

  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const submittingLockRef = useRef(false);
  const activeUserIdRef = useRef<string | null>(null);
  const activeBusinessIdRef = useRef<string | null>(null);

  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlan[]>([]);
  const [entitlements, setEntitlements] = useState<BusinessEntitlements | null>(null);
  const [isSubscriptionLoading, setIsSubscriptionLoading] = useState(false);

  const canViewFinancials =
    businessMembership?.role === 'owner' || businessMembership?.role === 'admin';
  const isSubscriptionReadOnly = useMemo(
    () => isReadOnlySubscription(entitlements),
    [entitlements]
  );

  const canUseFeature = useCallback(
    (featureKey: SubscriptionFeatureKey) =>
      hasFeatureEntitlement(entitlements, featureKey),
    [entitlements]
  );

  const themeContext = useOptionalTheme();
  const themeContextRef = useRef(themeContext);
  themeContextRef.current = themeContext;
  const userLanguage: AccountLanguage = profileRecord?.language ?? guestLanguage;
  const notificationPreference = profileRecord?.notificationPreference ?? true;
  const displayPreferences: DisplayPreferences = useMemo(
    () =>
      profileRecord?.displayPreferences ?? {
        compactMode: false,
        showCurrencyCode: false,
      },
    [profileRecord?.displayPreferences]
  );

  const lastSyncedProfileThemeRef = useRef<string | undefined>(undefined);

  // Sync account-saved theme preference strictly to the signed-in user; reset to default when signed out
  useEffect(() => {
    const tc = themeContextRef.current;
    if (!authUser) {
      lastSyncedProfileThemeRef.current = undefined;
      if (tc) {
        tc.resetThemeToDefault({ animate: false });
      } else {
        clearActiveThemeSession();
        applyThemeToDocument(DEFAULT_THEME_ID, { animate: false });
      }
      return;
    }

    if (!profileRecord) return;

    const rawProfileTheme = profileRecord.displayPreferences?.theme;
    const authoritativeTheme =
      rawProfileTheme && isValidThemeId(rawProfileTheme)
        ? rawProfileTheme
        : DEFAULT_THEME_ID;
    const syncKey = `${authUser.id}:${authoritativeTheme}`;
    if (lastSyncedProfileThemeRef.current === syncKey) return;
    lastSyncedProfileThemeRef.current = syncKey;

    if (tc) {
      tc.activateUserTheme(authUser.id, authoritativeTheme, {
        animate: false,
      });
    } else {
      persistStoredTheme(authoritativeTheme, authUser.id);
      applyThemeToDocument(authoritativeTheme, { animate: false });
    }
  }, [authUser, profileRecord]);

  // Keep global i18n and currency/timezone formatting synced reactively
  useEffect(() => {
    void changeAppLanguage(userLanguage);
    configureFormatting({
      currency: currentBusiness?.currency || 'DOP',
      language: userLanguage,
      timezone: currentBusiness?.timezone,
      showCurrencyCode: displayPreferences.showCurrencyCode,
    });
  }, [
    userLanguage,
    currentBusiness?.currency,
    currentBusiness?.timezone,
    displayPreferences.showCurrencyCode,
  ]);

  const showFeedback = useCallback((message: string) => {
    setFeedbackMessage(message);
    if (feedbackTimerRef.current) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedbackMessage(null);
      feedbackTimerRef.current = null;
    }, 3200);
  }, []);

  const dismissFeedback = useCallback(() => {
    if (feedbackTimerRef.current) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    setFeedbackMessage(null);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    function handleOnline() {
      setIsOffline(false);
    }
    function handleOffline() {
      setIsOffline(true);
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const resetBusinessOperationalState = useCallback(() => {
    setProducts([]);
    setInventoryMovements([]);
    setSales([]);
    setExpenses([]);
    setRecurringExpenses([]);
    setNotifications([]);
    setUnreadNotificationsCount(0);
    setNotificationPreferences(null);
    setNotificationsError(null);
    setNotificationsHasMore(false);
    notificationFilterRef.current = { category: null, unreadOnly: false };
    setCart([]);
    setLastCompletedSale(null);
    setSelectedProductId(null);
    setSelectedExpenseId(null);
    setInventoryFilter('all');
    setAiMessages([]);
    setTeamMembers([]);
    setBusinessInvitations([]);
    setEntitlements(null);
    setDataLoadError(null);
  }, []);

  const refreshSubscriptionPlans = useCallback(async (): Promise<SubscriptionPlan[]> => {
    const plans = await subscriptionRepository.getSubscriptionPlans();
    setSubscriptionPlans(plans);
    return plans;
  }, []);

  const refreshSubscription = useCallback(
    async (businessIdOverride?: string): Promise<BusinessEntitlements | null> => {
      const targetBusinessId = businessIdOverride ?? activeBusinessIdRef.current ?? currentBusiness?.id;
      if (!targetBusinessId) {
        setEntitlements(null);
        return null;
      }
      setIsSubscriptionLoading(true);
      try {
        const [loadedEntitlements, loadedPlans] = await Promise.all([
          subscriptionRepository.getBusinessEntitlements(targetBusinessId),
          subscriptionRepository.getSubscriptionPlans().catch(() => [] as SubscriptionPlan[]),
        ]);
        if (loadedPlans.length > 0) {
          setSubscriptionPlans(loadedPlans);
        }
        if (activeBusinessIdRef.current === targetBusinessId || businessIdOverride) {
          setEntitlements(loadedEntitlements);
        }
        return loadedEntitlements;
      } catch {
        return null;
      } finally {
        setIsSubscriptionLoading(false);
      }
    },
    [currentBusiness?.id]
  );

  const startBusinessTrial = useCallback(
    async (
      planCode: SubscriptionPlanCode,
      billingInterval: SubscriptionBillingInterval = 'monthly',
      businessIdOverride?: string
    ): Promise<BusinessEntitlements> => {
      const targetBusinessId = businessIdOverride ?? currentBusiness?.id ?? activeBusinessIdRef.current;
      if (!targetBusinessId) {
        throw new Error(i18n.t('errors.businessNotFound'));
      }
      const idempotencyKey = `trial:${targetBusinessId}:${planCode}:${billingInterval}`;
      const rpcResult = await subscriptionRepository.startBusinessTrial({
        businessId: targetBusinessId,
        planCode,
        billingInterval,
        idempotencyKey,
      });
      const updated = (await subscriptionRepository.getBusinessEntitlements(targetBusinessId)) ?? rpcResult;
      if (activeBusinessIdRef.current === targetBusinessId || businessIdOverride) {
        setEntitlements(updated);
      }
      return updated;
    },
    [currentBusiness?.id]
  );

  const changeTrialPlan = useCallback(
    async (
      planCode: SubscriptionPlanCode,
      billingInterval?: SubscriptionBillingInterval
    ): Promise<BusinessEntitlements> => {
      const targetBusinessId = currentBusiness?.id ?? activeBusinessIdRef.current;
      if (!targetBusinessId) {
        throw new Error(i18n.t('errors.businessNotFound'));
      }
      const rpcResult = await subscriptionRepository.changeTrialPlan({
        businessId: targetBusinessId,
        planCode,
        billingInterval,
      });
      const updated = (await subscriptionRepository.getBusinessEntitlements(targetBusinessId)) ?? rpcResult;
      if (activeBusinessIdRef.current === targetBusinessId) {
        setEntitlements(updated);
      }
      showFeedback(i18n.t('subscription.planUpdatedSuccess'));
      return updated;
    },
    [currentBusiness?.id, showFeedback]
  );

  const getDowngradePreview = useCallback(
    async (targetPlanCode: SubscriptionPlanCode): Promise<PlanDowngradePreview | null> => {
      const targetBusinessId = currentBusiness?.id ?? activeBusinessIdRef.current;
      if (!targetBusinessId) return null;
      return subscriptionRepository.getDowngradePreview(targetBusinessId, targetPlanCode);
    },
    [currentBusiness?.id]
  );

  const refreshNotificationsState = useCallback(async (businessId: string) => {
    try {
      const { category, unreadOnly } = notificationFilterRef.current;
      const [latestNotifications, exactUnreadCount] = await Promise.all([
        notificationRepository.listByBusiness(businessId, {
          limit: NOTIFICATIONS_PAGE_SIZE,
          offset: 0,
          category,
          unreadOnly,
        }),
        notificationRepository.getUnreadCount(businessId),
      ]);
      if (activeBusinessIdRef.current !== businessId) return;
      setNotifications(latestNotifications);
      setUnreadNotificationsCount(exactUnreadCount);
      setNotificationsHasMore(latestNotifications.length >= NOTIFICATIONS_PAGE_SIZE);
      setNotificationsError(null);
    } catch (error) {
      if (activeBusinessIdRef.current !== businessId) return;
      setNotificationsError(error instanceof Error ? error.message : i18n.t('common.errorGeneric'));
    }
  }, []);

  const loadBusinessData = useCallback(
    async (
      businessId: string,
      includeFinancials: boolean,
      role: BusinessRole = includeFinancials ? 'owner' : 'employee'
    ) => {
      setIsBusinessDataLoading(true);
      setDataLoadError(null);

      // Secondary modules settle independently; failed financial reads never become zeros.
      const core = Promise.all([
        productRepository.listByBusiness(businessId),
        includeFinancials ? saleRepository.listByBusiness(businessId) : Promise.resolve([] as Sale[]),
        includeFinancials ? expenseRepository.listByBusiness(businessId) : Promise.resolve([] as Expense[]),
        inventoryRepository.listByBusiness(businessId),
      ]).then(([loadedProducts, loadedSales, loadedExpenses, loadedMovements]) => {
        if (activeBusinessIdRef.current !== businessId) return;
        setProducts(loadedProducts);
        setSales(loadedSales);
        setExpenses(loadedExpenses);
        setInventoryMovements(loadedMovements);
      }).catch((error: unknown) => {
        if (activeBusinessIdRef.current !== businessId) return;
        setDataLoadError(error instanceof Error ? error.message : i18n.t('common.errorGeneric'));
      });
      const secondary = Promise.all([
        notificationRepository.listByBusiness(businessId, { limit: NOTIFICATIONS_PAGE_SIZE, offset: 0 }),
        notificationRepository.getUnreadCount(businessId),
        notificationRepository.getPreferences(businessId, role),
        subscriptionRepository.getBusinessEntitlements(businessId).catch(() => null),
        subscriptionRepository.getSubscriptionPlans().catch(() => [] as SubscriptionPlan[]),
        includeFinancials
          ? recurringExpenseRepository.listByBusiness(businessId, { optional: true }).catch(() => [] as RecurringExpense[])
          : Promise.resolve([] as RecurringExpense[]),
      ]).then(([loadedNotifications, loadedUnreadCount, loadedNotifPrefs, loadedEntitlements, loadedPlans, loadedRecurringExpenses]) => {
        if (activeBusinessIdRef.current !== businessId) return;
        setNotifications(loadedNotifications);
        setUnreadNotificationsCount(loadedUnreadCount);
        setNotificationPreferences(loadedNotifPrefs);
        setNotificationsHasMore(loadedNotifications.length >= NOTIFICATIONS_PAGE_SIZE);
        setNotificationsError(null);
        setRecurringExpenses(loadedRecurringExpenses);
        if (loadedEntitlements) {
          setEntitlements(loadedEntitlements);
        }
        if (loadedPlans.length > 0) {
          setSubscriptionPlans(loadedPlans);
        }
        if (role === 'owner') {
          void subscriptionRepository
            .syncTrialNotifications(businessId)
            .then((syncResult) => {
              if (
                activeBusinessIdRef.current === businessId &&
                Boolean(syncResult.notificationId)
              ) {
                void refreshNotificationsState(businessId);
              }
            })
            .catch(() => undefined);
        }
      }).catch((error: unknown) => {
        if (activeBusinessIdRef.current !== businessId) return;
        setNotificationsError(error instanceof Error ? error.message : i18n.t('common.errorGeneric'));
      });
      await core;
      if (activeBusinessIdRef.current === businessId) setIsBusinessDataLoading(false);
      await secondary;
    },
    [refreshNotificationsState]
  );

  const hydrateSessionForUser = useCallback(
    async (user: AuthUser | null, options?: { silent?: boolean }) => {
      if (!user) {
        activeUserIdRef.current = null;
        activeBusinessIdRef.current = null;
        lastSyncedProfileThemeRef.current = undefined;
        storageService.setActiveBusiness(null);
        const tc = themeContextRef.current;
        if (tc) {
          tc.resetThemeToDefault({ animate: false });
        } else {
          clearActiveThemeSession();
          applyThemeToDocument(DEFAULT_THEME_ID, { animate: false });
        }
        setAuthUser(null);
        setProfileRecord(null);
        setMemberships([]);
        setCurrentBusiness(null);
        setBusinessMembership(null);
        resetBusinessOperationalState();
        setActiveRoute('inicio');
        setIsAuthLoading(false);
        setIsBusinessDataLoading(false);
        return;
      }

      const userChanged = activeUserIdRef.current !== user.id;
      activeUserIdRef.current = user.id;
      setAuthUser(user);

      if (userChanged) {
        lastSyncedProfileThemeRef.current = undefined;
        const cachedUserTheme = readStoredTheme(user.id);
        const tc = themeContextRef.current;
        if (tc) {
          tc.activateUserTheme(user.id, cachedUserTheme, {
            animate: false,
          });
        } else {
          persistStoredTheme(cachedUserTheme, user.id);
          applyThemeToDocument(cachedUserTheme, { animate: false });
        }
        activeBusinessIdRef.current = null;
        storageService.setActiveBusiness(null);
        setCurrentBusiness(null);
        setBusinessMembership(null);
        resetBusinessOperationalState();
      }

      // Re-validating the same signed-in user (tab refocus, re-sign-in) must not replace the
      // whole app with the loading screen: that unmounts the current screen and loses
      // anything the person was typing.
      const silent = Boolean(options?.silent) && !userChanged && activeBusinessIdRef.current !== null;
      if (!silent) setIsAuthLoading(true);
      setDataLoadError(null);

      try {
        // Automatically accept any pending email invitations matching the authenticated user
        await businessRepository.acceptPendingInvitations().catch(() => 0);

        const [userMemberships, loadedProfile] = await Promise.all([
          businessRepository.getMembershipsForUser(user.id),
          businessRepository.getProfileById(user.id),
        ]);

        if (activeUserIdRef.current !== user.id) return;

        let normalizedProfile = loadedProfile;
        if (
          normalizedProfile &&
          userMemberships.length > 0 &&
          !normalizedProfile.supportsOnboardingColumns &&
          normalizedProfile.onboardingStep === 1 &&
          !normalizedProfile.onboardingData.businessId
        ) {
          normalizedProfile = {
            ...normalizedProfile,
            onboardingCompleted: true,
            onboardingStep: 5,
          };
        }

        // Invited team members who joined a workspace via invitation should land directly inside it
        if (
          normalizedProfile &&
          !normalizedProfile.onboardingCompleted &&
          userMemberships.some((m) => m.role !== 'owner')
        ) {
          normalizedProfile = {
            ...normalizedProfile,
            onboardingCompleted: true,
            onboardingStep: 5,
          };
          void businessRepository
            .saveOnboardingProgress(user.id, {
              onboardingCompleted: true,
              onboardingStep: 5,
            })
            .catch(() => undefined);
        }

        setMemberships(userMemberships);
        setProfileRecord(normalizedProfile);
        if (normalizedProfile?.language) {
          setGuestLanguage(normalizedProfile.language);
        }

        if (userMemberships.length === 0) {
          activeBusinessIdRef.current = null;
          storageService.setActiveBusiness(null);
          setCurrentBusiness(null);
          setBusinessMembership(null);
          resetBusinessOperationalState();
          setIsAuthLoading(false);
          return;
        }

        const preferredId = readPreferredBusinessId(user.id);
        const activeMembership =
          userMemberships.find((m) => m.businessId === preferredId) ?? userMemberships[0];

        const business = await businessRepository.getBusinessById(
          activeMembership.businessId
        );

        if (activeUserIdRef.current !== user.id) return;

        if (!business) {
          activeBusinessIdRef.current = null;
          storageService.setActiveBusiness(null);
          setCurrentBusiness(null);
          setBusinessMembership(null);
          resetBusinessOperationalState();
          setIsAuthLoading(false);
          return;
        }

        const businessChanged = activeBusinessIdRef.current !== business.id;
        activeBusinessIdRef.current = business.id;
        storageService.setActiveBusiness(business.id);
        writePreferredBusinessId(user.id, business.id);
        setCurrentBusiness(business);
        setBusinessMembership(activeMembership);
        setIsAuthLoading(false);

        const includeFinancials =
          activeMembership.role === 'owner' || activeMembership.role === 'admin';

        if (businessChanged) {
          resetBusinessOperationalState();
          await loadBusinessData(business.id, includeFinancials, activeMembership.role);
        }
      } catch (error) {
        if (activeUserIdRef.current !== user.id) return;
        setIsAuthLoading(false);
        setDataLoadError(translateSupabaseError(error, i18n.t('common.errorGeneric')));
      }
    },
    [loadBusinessData, resetBusinessOperationalState]
  );

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setIsAuthLoading(false);
      return;
    }

    let isMounted = true;

    void authService
      .getSession()
      .then(({ user }) => {
        if (!isMounted) return;
        void hydrateSessionForUser(user);
      })
      .catch(() => {
        if (!isMounted) return;
        void hydrateSessionForUser(null);
      });

    const unsubscribe = authService.onAuthStateChange(({ event, user }) => {
      if (!isMounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setAuthRecoveryMode(true);
      } else if (event === 'SIGNED_OUT') {
        setAuthRecoveryMode(false);
      }
      // Hourly token refreshes and profile/email updates keep the same user and data:
      // only refresh the user object, never re-run the whole session bootstrap.
      if (
        (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') &&
        user &&
        activeUserIdRef.current === user.id
      ) {
        setAuthUser(user);
        return;
      }
      void hydrateSessionForUser(user, { silent: event === 'SIGNED_IN' });
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [hydrateSessionForUser]);

  // Keep latest authUser in a ref so JWT token refreshes do not tear down & recreate Realtime channels
  const authUserRef = useRef<AuthUser | null>(authUser);
  authUserRef.current = authUser;

  // Selective Supabase Realtime for active business products & notifications (FASE 5: coalesced & storm-safe)
  useEffect(() => {
    const businessId = currentBusiness?.id;
    const currentUserId = authUser?.id;
    if (!isSupabaseConfigured || !businessId || !currentUserId) return;

    let productsTimer: ReturnType<typeof setTimeout> | null = null;
    let notificationsTimer: ReturnType<typeof setTimeout> | null = null;
    let preferencesTimer: ReturnType<typeof setTimeout> | null = null;
    let productsFetchInFlight = false;
    let productsRefetchQueued = false;

    const executeProductsRefresh = () => {
      if (productsFetchInFlight) {
        productsRefetchQueued = true;
        return;
      }
      productsFetchInFlight = true;
      void productRepository
        .listByBusiness(businessId)
        .then((latestProducts) => {
          if (activeBusinessIdRef.current !== businessId) return;
          setProducts(latestProducts);

          setCart((prevCart) =>
            prevCart
              .map((item): CartItem | null => {
                const live = latestProducts.find((p) => p.id === item.productId);
                if (!live || live.stock <= 0) return null;
                return {
                  ...item,
                  name: live.name,
                  unitPrice: live.price,
                  unit: live.unit,
                  imageUrl: live.imageUrl,
                  availableStock: live.stock,
                  quantity: Math.min(item.quantity, live.stock),
                };
              })
              .filter((item): item is CartItem => item !== null)
          );
        })
        .catch(() => undefined)
        .finally(() => {
          productsFetchInFlight = false;
          if (productsRefetchQueued && activeBusinessIdRef.current === businessId) {
            productsRefetchQueued = false;
            executeProductsRefresh();
          }
        });
    };

    const refreshProducts = () => {
      if (productsTimer) clearTimeout(productsTimer);
      productsTimer = setTimeout(() => {
        productsTimer = null;
        executeProductsRefresh();
      }, 250);
    };

    const refreshNotifications = () => {
      if (notificationsTimer) clearTimeout(notificationsTimer);
      notificationsTimer = setTimeout(() => {
        notificationsTimer = null;
        void refreshNotificationsState(businessId);
      }, 250);
    };

    const refreshPreferences = () => {
      if (preferencesTimer) clearTimeout(preferencesTimer);
      preferencesTimer = setTimeout(() => {
        preferencesTimer = null;
        const role = businessMembership?.role ?? 'employee';
        void notificationRepository
          .getPreferences(businessId, role)
          .then((prefs) => {
            if (activeBusinessIdRef.current === businessId) {
              setNotificationPreferences(prefs);
            }
          })
          .catch(() => undefined);
      }, 250);
    };

    const unsubProducts = productRepository.subscribeToBusinessProducts(
      businessId,
      refreshProducts
    );
    const unsubNotifications =
      notificationRepository.subscribeToBusinessNotifications(
        businessId,
        refreshNotifications,
        currentUserId,
        refreshPreferences
      );

    let membershipChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    if (supabase) {
      membershipChannel = supabase
        .channel(`membership:${businessId}:${currentUserId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'business_members',
            filter: `business_id=eq.${businessId}`,
          },
          (payload) => {
            const newUid = (payload.new as { user_id?: string } | null)?.user_id;
            const oldUid = (payload.old as { user_id?: string } | null)?.user_id;
            // Only re-hydrate session immediately if THIS user's membership changed (or payload omits user_id)
            if (!newUid && !oldUid) {
              if (authUserRef.current) void hydrateSessionForUser(authUserRef.current);
              return;
            }
            if (newUid === currentUserId || oldUid === currentUserId) {
              if (authUserRef.current) void hydrateSessionForUser(authUserRef.current);
            }
          }
        )
        .subscribe();
    }

    return () => {
      if (productsTimer) clearTimeout(productsTimer);
      if (notificationsTimer) clearTimeout(notificationsTimer);
      if (preferencesTimer) clearTimeout(preferencesTimer);
      unsubProducts();
      unsubNotifications();
      if (membershipChannel) {
        void supabase?.removeChannel(membershipChannel);
      }
    };
  }, [
    currentBusiness?.id,
    businessMembership?.role,
    authUser?.id,
    refreshNotificationsState,
    hydrateSessionForUser,
  ]);

  // FASE 2 & FASE 3 defense-in-depth: immediately purge in-memory financial state & refresh notifications if role changes
  useEffect(() => {
    if (!canViewFinancials) {
      setSales([]);
      setExpenses([]);
    setRecurringExpenses([]);
      if (currentBusiness?.id) {
        void refreshNotificationsState(currentBusiness.id);
      }
    }
  }, [canViewFinancials, currentBusiness?.id, refreshNotificationsState]);

  const clearAuthRecoveryMode = useCallback(() => {
    setAuthRecoveryMode(false);
  }, []);

  const setUserLanguage = useCallback(
    async (language: AccountLanguage) => {
      setGuestLanguage(language);
      await changeAppLanguage(language);
      setProfileRecord((prev) => (prev ? { ...prev, language } : prev));
      if (authUser) {
        await businessRepository.updateUserProfileAndPreferences(authUser.id, {
          language,
        });
      }
    },
    [authUser]
  );

  const updateUserPreferences = useCallback(
    async (patch: {
      language?: AccountLanguage;
      notificationPreference?: boolean;
      displayPreferences?: DisplayPreferences;
    }) => {
      // 1. Validate inputs before touching database, localStorage, or live UI
      if (patch.language !== undefined && !isAllowedLanguage(patch.language)) {
        throw new Error(i18n.t('theme.form.invalidLanguageError'));
      }
      if (
        patch.displayPreferences?.theme !== undefined &&
        !isValidThemeId(patch.displayPreferences.theme)
      ) {
        throw new Error(i18n.t('theme.form.invalidThemeError'));
      }

      let mergedDisplayPreferences: DisplayPreferences | undefined;
      if (patch.displayPreferences !== undefined) {
        const currentTheme =
          patch.displayPreferences.theme ??
          profileRecord?.displayPreferences?.theme ??
          DEFAULT_THEME_ID;
        mergedDisplayPreferences = {
          compactMode: Boolean(patch.displayPreferences.compactMode),
          showCurrencyCode: Boolean(patch.displayPreferences.showCurrencyCode),
          ...(currentTheme ? { theme: normalizeThemeId(currentTheme) } : {}),
        };
      }

      // 2. Persist to database FIRST when signed in; if this fails, nothing is applied
      if (authUser) {
        await businessRepository.updateUserProfileAndPreferences(authUser.id, {
          ...patch,
          ...(mergedDisplayPreferences
            ? { displayPreferences: mergedDisplayPreferences }
            : {}),
        });
      }

      // 3. Only AFTER persistence succeeds, update user-scoped localStorage and apply globally
      if (mergedDisplayPreferences?.theme && authUser) {
        lastSyncedProfileThemeRef.current = `${authUser.id}:${mergedDisplayPreferences.theme}`;
        if (themeContext) {
          themeContext.setTheme(mergedDisplayPreferences.theme, {
            animate: true,
            userId: authUser.id,
          });
        } else {
          persistStoredTheme(mergedDisplayPreferences.theme, authUser.id);
          applyThemeToDocument(mergedDisplayPreferences.theme, { animate: true });
        }
      }

      if (patch.language) {
        setGuestLanguage(patch.language);
        await changeAppLanguage(patch.language);
      }

      setProfileRecord((prev) =>
        prev
          ? {
              ...prev,
              language: patch.language ?? prev.language,
              notificationPreference:
                patch.notificationPreference ?? prev.notificationPreference,
              displayPreferences: mergedDisplayPreferences ?? prev.displayPreferences,
            }
          : prev
      );

      showFeedback(i18n.t('account.preferencesSection.savedSuccess'));
    },
    [authUser, profileRecord?.displayPreferences?.theme, showFeedback, themeContext]
  );

  const updateUserProfile = useCallback(
    async (updates: {
      displayName?: string;
      avatarFile?: File | null;
      removeAvatar?: boolean;
    }) => {
      if (!authUser) throw new Error(i18n.t('errors.authRequired'));

      let nextAvatarUrl: string | null | undefined;
      const oldAvatarUrl = profileRecord?.avatarUrl;

      if (updates.avatarFile) {
        const uploaded = await storageService.uploadUserAvatar(
          authUser.id,
          updates.avatarFile
        );
        nextAvatarUrl = uploaded.url;
      } else if (updates.removeAvatar) {
        nextAvatarUrl = null;
      }

      await businessRepository.updateUserProfileAndPreferences(authUser.id, {
        displayName: updates.displayName,
        avatarUrl: nextAvatarUrl,
      });

      if ((updates.avatarFile || updates.removeAvatar) && oldAvatarUrl) {
        void storageService.deleteAccountAssetByUrl(oldAvatarUrl).catch(() => undefined);
      }

      setProfileRecord((prev) =>
        prev
          ? {
              ...prev,
              displayName:
                updates.displayName !== undefined
                  ? updates.displayName.trim()
                  : prev.displayName,
              avatarUrl:
                nextAvatarUrl === null
                  ? undefined
                  : nextAvatarUrl !== undefined
                    ? nextAvatarUrl
                    : prev.avatarUrl,
            }
          : prev
      );

      if (updates.avatarFile) {
        showFeedback(i18n.t('account.profileSection.photoUpdated'));
      } else if (updates.removeAvatar) {
        showFeedback(i18n.t('account.profileSection.photoRemoved'));
      } else {
        showFeedback(i18n.t('account.profileSection.savedSuccess'));
      }
    },
    [authUser, profileRecord?.avatarUrl, showFeedback]
  );

  const updateUserEmail = useCallback(async (newEmail: string) => {
    const updatedUser = await authService.updateEmail(newEmail);
    if (updatedUser) {
      setAuthUser(updatedUser);
    }
  }, []);

  const updateUserPassword = useCallback(
    async (newPassword: string) => {
      await authService.updatePassword(newPassword);
      if (currentBusiness?.id) {
        void notificationRepository
          .recordPasswordChanged(currentBusiness.id)
          .then(() => {
            if (activeBusinessIdRef.current === currentBusiness.id) {
              void refreshNotificationsState(currentBusiness.id);
            }
          })
          .catch(() => undefined);
      }
      showFeedback(i18n.t('account.securitySection.passwordUpdatedSuccess'));
    },
    [currentBusiness?.id, refreshNotificationsState, showFeedback]
  );

  const revokeOtherSessions = useCallback(async () => {
    await authService.revokeOtherSessions();
    showFeedback(i18n.t('account.securitySection.othersRevokedSuccess'));
  }, [showFeedback]);

  const deleteOwnAccount = useCallback(async () => {
    await authService.deleteOwnAccount();
    setAuthRecoveryMode(false);
    await hydrateSessionForUser(null);
  }, [hydrateSessionForUser]);

  const getAccountDeletionEligibility = useCallback(async () => {
    return businessRepository.getAccountDeletionEligibility();
  }, []);

  const refreshTeamData = useCallback(async () => {
    const businessId = currentBusiness?.id;
    if (!businessId) {
      setTeamMembers([]);
      setBusinessInvitations([]);
      return;
    }

    setIsTeamLoading(true);
    try {
      const canManageInvites =
        businessMembership?.role === 'owner' || businessMembership?.role === 'admin';
      const [members, invites] = await Promise.all([
        businessRepository.getTeamDirectory(businessId),
        canManageInvites
          ? businessRepository.listBusinessInvitations(businessId)
          : Promise.resolve([] as BusinessInvitationRecord[]),
      ]);
      if (activeBusinessIdRef.current !== businessId) return;
      setTeamMembers(members);
      setBusinessInvitations(invites);
    } finally {
      if (activeBusinessIdRef.current === businessId) {
        setIsTeamLoading(false);
      }
    }
  }, [currentBusiness?.id, businessMembership?.role]);

  const inviteTeamMember = useCallback(
    async (
      email: string,
      role: 'admin' | 'employee'
    ): Promise<BusinessInvitationRecord> => {
      if (!currentBusiness) throw new Error(i18n.t('errors.businessNotFound'));
      const invite = await businessRepository.inviteBusinessMember({
        businessId: currentBusiness.id,
        email,
        role,
      });
      setBusinessInvitations((prev) => prependUniqueById(prev, invite));
      void refreshSubscription(currentBusiness.id);
      showFeedback(i18n.t('account.teamSection.inviteSentSuccess', { email: invite.email }));
      return invite;
    },
    [currentBusiness, refreshSubscription, showFeedback]
  );

  const resendInvitation = useCallback(
    async (invitationId: string): Promise<BusinessInvitationRecord> => {
      const updated = await businessRepository.resendBusinessInvitation(invitationId);
      setBusinessInvitations((prev) =>
        prev.map((inv) => (inv.id === invitationId ? updated : inv))
      );
      showFeedback(i18n.t('account.teamSection.inviteResentSuccess'));
      return updated;
    },
    [showFeedback]
  );

  const cancelInvitation = useCallback(
    async (invitationId: string): Promise<void> => {
      await businessRepository.cancelBusinessInvitation(invitationId);
      setBusinessInvitations((prev) => prev.filter((inv) => inv.id !== invitationId));
      void refreshSubscription();
      showFeedback(i18n.t('account.teamSection.inviteCancelledSuccess'));
    },
    [refreshSubscription, showFeedback]
  );

  const updateTeamMemberRole = useCallback(
    async (membershipId: string, role: BusinessRole) => {
      await businessRepository.updateMemberRole(membershipId, role);
      setTeamMembers((prev) =>
        prev.map((m) => (m.id === membershipId ? { ...m, role } : m))
      );
      showFeedback(i18n.t('account.teamSection.roleUpdatedSuccess'));
    },
    [showFeedback]
  );

  const removeTeamMember = useCallback(
    async (membershipId: string) => {
      await businessRepository.removeBusinessMember(membershipId);
      setTeamMembers((prev) => prev.filter((m) => m.id !== membershipId));
      void refreshSubscription();
      showFeedback(i18n.t('account.teamSection.memberRemovedSuccess'));
    },
    [refreshSubscription, showFeedback]
  );

  const transferOwnership = useCallback(
    async (newOwnerUserId: string) => {
      if (!currentBusiness || !authUser) {
        throw new Error(i18n.t('errors.businessNotFound'));
      }
      await businessRepository.transferBusinessOwnership(
        currentBusiness.id,
        newOwnerUserId
      );
      setBusinessMembership((prev) => (prev ? { ...prev, role: 'admin' } : prev));
      setMemberships((prev) =>
        prev.map((m) =>
          m.businessId === currentBusiness.id && m.userId === authUser.id
            ? { ...m, role: 'admin' }
            : m
        )
      );
      setTeamMembers((prev) =>
        prev.map((m) => {
          if (m.userId === newOwnerUserId) return { ...m, role: 'owner' };
          if (m.userId === authUser.id) return { ...m, role: 'admin' };
          return m;
        })
      );
      showFeedback(i18n.t('account.teamSection.transferSuccess'));
    },
    [authUser, currentBusiness, showFeedback]
  );

  const signIn = useCallback(
    async (email: string, password: string) => {
      const user = await authService.signIn(email, password);
      setAuthRecoveryMode(false);
      await hydrateSessionForUser(user);
    },
    [hydrateSessionForUser]
  );

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      displayName?: string,
      language?: AccountLanguage
    ) => {
      const result = await authService.signUp(
        email,
        password,
        displayName,
        language || userLanguage
      );
      if (result.user && !result.needsEmailConfirmation) {
        await hydrateSessionForUser(result.user);
      }
      return { needsEmailConfirmation: result.needsEmailConfirmation };
    },
    [hydrateSessionForUser, userLanguage]
  );

  const signInWithOAuth = useCallback(async (provider: OAuthProvider) => {
    await authService.signInWithOAuth(provider);
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    await authService.resetPasswordForEmail(email);
  }, []);

  const completePasswordReset = useCallback(
    async (newPassword: string) => {
      const user = await authService.updatePassword(newPassword);
      setAuthRecoveryMode(false);
      await hydrateSessionForUser(user);
      showFeedback(i18n.t('auth.passwordUpdatedSuccess'));
    },
    [hydrateSessionForUser, showFeedback]
  );

  const resendVerificationEmail = useCallback(async (email: string) => {
    await authService.resendVerificationEmail(email);
  }, []);

  const signOut = useCallback(async () => {
    setAuthRecoveryMode(false);
    await authService.signOut();
    await hydrateSessionForUser(null);
  }, [hydrateSessionForUser]);

  const createBusiness = useCallback(
    async (input: CreateBusinessInput): Promise<Business> => {
      if (!authUser) {
        throw new Error(i18n.t('errors.authRequired'));
      }

      const { business, membership } =
        await businessRepository.createBusinessWithOwner(input);

      activeBusinessIdRef.current = business.id;
      storageService.setActiveBusiness(business.id);
      writePreferredBusinessId(authUser.id, business.id);
      setMemberships((prev) => prependUniqueById(prev, membership));
      setCurrentBusiness(business);
      setBusinessMembership(membership);
      resetBusinessOperationalState();
      setActiveRoute('inicio');
      await loadBusinessData(business.id, true);
      showFeedback(i18n.t('account.businessSection.savedSuccess'));
      return business;
    },
    [authUser, loadBusinessData, resetBusinessOperationalState, showFeedback]
  );

  const saveOnboardingStep = useCallback(
    async (
      step: number,
      dataPatch?: Partial<OnboardingDraftData>,
      displayName?: string,
      language?: AccountLanguage
    ) => {
      if (!authUser) return;
      const nextStep = Math.min(5, Math.max(1, step));
      const mergedData: OnboardingDraftData = {
        ...(profileRecord?.onboardingData ?? {}),
        ...(dataPatch ?? {}),
      };
      const cleanName = displayName?.trim();

      if (language) {
        setGuestLanguage(language);
        await changeAppLanguage(language);
      }

      setProfileRecord((prev) =>
        prev
          ? {
              ...prev,
              displayName: cleanName ?? prev.displayName,
              language: language ?? prev.language,
              onboardingStep: nextStep,
              onboardingData: mergedData,
            }
          : {
              displayName: cleanName ?? authUser.displayName ?? '',
              avatarUrl: authUser.avatarUrl,
              language: language ?? userLanguage,
              notificationPreference: true,
              displayPreferences: { compactMode: false, showCurrencyCode: false },
              onboardingStep: nextStep,
              onboardingCompleted: false,
              onboardingData: mergedData,
              firstStepsDismissed: false,
              firstStepsExploredAi: false,
              supportsOnboardingColumns: true,
            }
      );

      await businessRepository.saveOnboardingProgress(authUser.id, {
        displayName: cleanName,
        language,
        onboardingStep: nextStep,
        onboardingData: mergedData,
      });
    },
    [authUser, profileRecord?.onboardingData, userLanguage]
  );

  const saveOnboardingBusiness = useCallback(
    async (input: {
      name: string;
      businessType?: BusinessType;
      country?: string;
      currency: string;
      timezone: string;
      focusAreas?: OnboardingFocusArea[];
      displayName?: string;
    }): Promise<Business> => {
      if (!authUser) {
        throw new Error(i18n.t('errors.authRequired'));
      }

      const existingId =
        currentBusiness?.id ?? profileRecord?.onboardingData?.businessId ?? null;

      const { business, membership } =
        await businessRepository.upsertOnboardingBusiness({
          userId: authUser.id,
          businessId: existingId,
          name: input.name,
          businessType: input.businessType,
          country: input.country,
          currency: input.currency,
          timezone: input.timezone,
          focusAreas: input.focusAreas ?? profileRecord?.onboardingData?.focusAreas,
          displayName: input.displayName,
        });

      const wasDifferentBusiness = activeBusinessIdRef.current !== business.id;
      activeBusinessIdRef.current = business.id;
      storageService.setActiveBusiness(business.id);
      writePreferredBusinessId(authUser.id, business.id);
      setMemberships((prev) => prependUniqueById(prev, membership));
      setCurrentBusiness(business);
      setBusinessMembership(membership);

      const mergedData: OnboardingDraftData = {
        ...(profileRecord?.onboardingData ?? {}),
        displayName:
          input.displayName?.trim() || profileRecord?.onboardingData?.displayName,
        businessId: business.id,
        businessName: business.name,
        businessType: (input.businessType ??
          profileRecord?.onboardingData?.businessType) as BusinessType | undefined,
        country: business.country,
        currency: business.currency,
        timezone: business.timezone,
      };

      const nextStep = Math.max(profileRecord?.onboardingStep ?? 1, 3);
      setProfileRecord((prev) =>
        prev
          ? {
              ...prev,
              displayName: input.displayName?.trim() || prev.displayName,
              onboardingStep: nextStep,
              onboardingData: mergedData,
            }
          : {
              displayName: input.displayName?.trim() || authUser.displayName || '',
              avatarUrl: authUser.avatarUrl,
              language: userLanguage,
              notificationPreference: true,
              displayPreferences: { compactMode: false, showCurrencyCode: false },
              onboardingStep: nextStep,
              onboardingCompleted: false,
              onboardingData: mergedData,
              firstStepsDismissed: false,
              firstStepsExploredAi: false,
              supportsOnboardingColumns: true,
            }
      );

      await businessRepository.saveOnboardingProgress(authUser.id, {
        displayName: input.displayName?.trim(),
        onboardingStep: nextStep,
        onboardingData: mergedData,
      });

      if (wasDifferentBusiness) {
        resetBusinessOperationalState();
        await loadBusinessData(business.id, true);
      }

      return business;
    },
    [
      authUser,
      currentBusiness?.id,
      loadBusinessData,
      profileRecord?.onboardingData,
      profileRecord?.onboardingStep,
      resetBusinessOperationalState,
      userLanguage,
    ]
  );

  const finishOnboarding = useCallback(
    async (options?: {
      targetRoute?: AppRoute;
      inventoryChoice?: OnboardingInventoryChoice;
    }) => {
      if (!authUser) return;
      const mergedData: OnboardingDraftData = {
        ...(profileRecord?.onboardingData ?? {}),
        ...(options?.inventoryChoice
          ? { inventoryChoice: options.inventoryChoice }
          : {}),
      };

      setProfileRecord((prev) =>
        prev
          ? {
              ...prev,
              onboardingStep: 5,
              onboardingCompleted: true,
              onboardingData: mergedData,
            }
          : {
              displayName: authUser.displayName ?? '',
              avatarUrl: authUser.avatarUrl,
              language: userLanguage,
              notificationPreference: true,
              displayPreferences: { compactMode: false, showCurrencyCode: false },
              onboardingStep: 5,
              onboardingCompleted: true,
              onboardingData: mergedData,
              firstStepsDismissed: false,
              firstStepsExploredAi: false,
              supportsOnboardingColumns: true,
            }
      );

      await businessRepository.saveOnboardingProgress(authUser.id, {
        onboardingStep: 5,
        onboardingCompleted: true,
        onboardingData: mergedData,
      });

      setActiveRoute(options?.targetRoute ?? 'inicio');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    },
    [authUser, profileRecord?.onboardingData, userLanguage]
  );

  const updateCurrentBusinessDetails = useCallback(
    async (updates: {
      name?: string;
      businessType?: BusinessType | string;
      country?: string;
      currency?: string;
      timezone?: string;
      language?: AccountLanguage;
      taxEnabled?: boolean; taxName?: string; taxRate?: number; taxInclusive?: boolean; discountsEnabled?: boolean;
      defaultPaymentMethod?: PaymentMethod | null;
      logoFile?: File | null;
      removeLogo?: boolean;
    }): Promise<Business> => {
      if (!currentBusiness) {
        throw new Error(i18n.t('errors.businessNotFound'));
      }

      let nextLogoUrl: string | null | undefined;
      const oldLogoUrl = currentBusiness.logoUrl;

      if (updates.logoFile) {
        const uploaded = await storageService.uploadBusinessLogo(
          currentBusiness.id,
          updates.logoFile
        );
        nextLogoUrl = uploaded.url;
      } else if (updates.removeLogo) {
        nextLogoUrl = null;
      }

      const updated = await businessRepository.updateBusinessDetails(
        currentBusiness.id,
        {
          name: updates.name,
          businessType: updates.businessType,
          country: updates.country,
          currency: updates.currency,
          timezone: updates.timezone,
          language: updates.language,
          logoUrl: nextLogoUrl,
          taxEnabled: updates.taxEnabled, taxName: updates.taxName, taxRate: updates.taxRate, taxInclusive: updates.taxInclusive, discountsEnabled: updates.discountsEnabled,
          defaultPaymentMethod: updates.defaultPaymentMethod,
        }
      );

      if ((updates.logoFile || updates.removeLogo) && oldLogoUrl) {
        void storageService.deleteAccountAssetByUrl(oldLogoUrl).catch(() => undefined);
      }

      setCurrentBusiness(updated);
      if (updates.logoFile) {
        showFeedback(i18n.t('account.businessSection.logoUpdated'));
      } else if (updates.removeLogo) {
        showFeedback(i18n.t('account.businessSection.logoRemoved'));
      } else {
        showFeedback(i18n.t('account.businessSection.savedSuccess'));
      }
      return updated;
    },
    [currentBusiness, showFeedback]
  );

  const dismissFirstSteps = useCallback(async () => {
    if (!authUser) return;
    setProfileRecord((prev) =>
      prev ? { ...prev, firstStepsDismissed: true } : prev
    );
    await businessRepository.saveOnboardingProgress(authUser.id, {
      firstStepsDismissed: true,
    });
  }, [authUser]);

  const markAIExploredForChecklist = useCallback(async () => {
    if (!authUser) return;
    setProfileRecord((prev) =>
      prev ? { ...prev, firstStepsExploredAi: true } : prev
    );
    await businessRepository.saveOnboardingProgress(authUser.id, {
      firstStepsExploredAi: true,
    });
  }, [authUser]);

  const retryLoadBusinessData = useCallback(async () => {
    if (currentBusiness) {
      await loadBusinessData(currentBusiness.id, canViewFinancials);
      return;
    }
    if (authUser) {
      await hydrateSessionForUser(authUser);
    }
  }, [
    authUser,
    canViewFinancials,
    currentBusiness,
    hydrateSessionForUser,
    loadBusinessData,
  ]);

  const refreshProfile = useCallback(async () => {
    if (authUser) await hydrateSessionForUser(authUser);
  }, [authUser, hydrateSessionForUser]);

  const profile = useMemo<UserProfile>(
    () => deriveUserProfile(authUser, profileRecord, currentBusiness, userLanguage),
    [authUser, profileRecord, currentBusiness, userLanguage]
  );

  const activeTab = useMemo(() => getTabForRoute(activeRoute), [activeRoute]);

  const navigationGuardRef = useRef<((proceed: () => void) => boolean) | null>(null);

  const registerNavigationGuard = useCallback(
    (guard: ((proceed: () => void) => boolean) | null) => {
      navigationGuardRef.current = guard;
    },
    []
  );

  const navigateTo = useCallback(
    (route: AppRoute) => {
      const performNavigation = () => {
        if (route === 'registrar-gasto') {
          setExpenseReturnRoute(activeRoute === 'inicio' ? 'inicio' : 'gastos');
        }
        setActiveRoute(route);
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      };

      if (route !== activeRoute && navigationGuardRef.current) {
        const blocked = navigationGuardRef.current(performNavigation);
        if (blocked) return;
      }

      performNavigation();
    },
    [activeRoute]
  );

  const selectTab = useCallback(
    (tab: MainTab) => {
      if (tab === 'inventario') {
        setInventoryFilter('all');
      }
      navigateTo(tab);
    },
    [navigateTo]
  );

  const openProfileSection = useCallback(
    (section: ProfileSectionId) => {
      setProfileSection(section);
      navigateTo('perfil');
    },
    [navigateTo]
  );

  const openAttentionInventory = useCallback(() => {
    setInventoryFilter('attention');
    navigateTo('inventario');
  }, [navigateTo]);

  const openProductDetail = useCallback(
    (productId: string) => {
      setSelectedProductId(productId);
      navigateTo('producto-detalle');
    },
    [navigateTo]
  );

  const getProduct = useCallback(
    (productId: string) => products.find((p) => p.id === productId),
    [products]
  );

  const getProductMovements = useCallback(
    (productId: string) =>
      inventoryMovements.filter((movement) => movement.productId === productId),
    [inventoryMovements]
  );

  const openExpenseDetail = useCallback(
    (expenseId: string) => {
      setSelectedExpenseId(expenseId);
      navigateTo('gasto-detalle');
    },
    [navigateTo]
  );

  const getExpense = useCallback(
    (expenseId: string) => expenses.find((expense) => expense.id === expenseId),
    [expenses]
  );

  const addExpense = useCallback(
    async (input: CreateExpenseInput): Promise<Expense> => {
      if (!currentBusiness) {
        throw new Error(i18n.t('errors.businessNotFound'));
      }

      const created = await expenseRepository.create(currentBusiness.id, input);
      setExpenses((prev) => prependUniqueById(prev, created));
      showFeedback(i18n.t('expenses.savedSuccess'));
      return created;
    },
    [currentBusiness, showFeedback]
  );

  const addRecurringExpense = useCallback(
    async (input: CreateRecurringExpenseInput): Promise<RecurringExpense> => {
      if (!currentBusiness) throw new Error(i18n.t('errors.businessNotFound'));
      const created = await recurringExpenseRepository.create(currentBusiness.id, input);
      if (activeBusinessIdRef.current !== currentBusiness.id) return created;
      const [latestExpenses, latestRules] = await Promise.all([
        expenseRepository.listByBusiness(currentBusiness.id),
        recurringExpenseRepository.listByBusiness(currentBusiness.id),
      ]);
      if (activeBusinessIdRef.current === currentBusiness.id) {
        setExpenses(latestExpenses);
        setRecurringExpenses(latestRules);
      }
      showFeedback(i18n.t('recurringExpense.savedSuccess'));
      return created;
    },
    [currentBusiness, showFeedback]
  );

  const updateRecurringExpense = useCallback(
    async (id: string, input: UpdateRecurringExpenseInput): Promise<RecurringExpense> => {
      if (!currentBusiness) throw new Error(i18n.t('errors.businessNotFound'));
      const updated = await recurringExpenseRepository.update(currentBusiness.id, id, input);
      if (activeBusinessIdRef.current === currentBusiness.id) {
        const [latestExpenses, latestRules] = await Promise.all([
          expenseRepository.listByBusiness(currentBusiness.id),
          recurringExpenseRepository.listByBusiness(currentBusiness.id),
        ]);
        if (activeBusinessIdRef.current === currentBusiness.id) {
          setExpenses(latestExpenses);
          setRecurringExpenses(latestRules);
        }
      }
      showFeedback(i18n.t('recurringExpense.updatedSuccess'));
      return updated;
    },
    [currentBusiness, showFeedback]
  );

  const updateExpense = useCallback(
    async (expenseId: string, updates: UpdateExpenseInput): Promise<Expense> => {
      if (!currentBusiness) {
        throw new Error(i18n.t('errors.businessNotFound'));
      }

      const updated = await expenseRepository.update(
        currentBusiness.id,
        expenseId,
        updates
      );
      setExpenses((prev) =>
        prev.map((expense) => (expense.id === expenseId ? updated : expense))
      );
      showFeedback(i18n.t('expenses.updatedSuccess'));
      return updated;
    },
    [currentBusiness, showFeedback]
  );

  const deleteExpense = useCallback(
    async (expenseId: string): Promise<boolean> => {
      if (!currentBusiness) {
        throw new Error(i18n.t('errors.businessNotFound'));
      }

      const target = expenses.find((e) => e.id === expenseId);
      if (!target) return false;

      await expenseRepository.delete(currentBusiness.id, expenseId);

      if (target.receiptStoragePath) {
        void storageService.deleteFile(target.receiptStoragePath);
      }

      setExpenses((prev) => prev.filter((e) => e.id !== expenseId));
      if (selectedExpenseId === expenseId) {
        setSelectedExpenseId(null);
      }
      showFeedback(i18n.t('expenses.deletedSuccess'));
      return true;
    },
    [currentBusiness, expenses, selectedExpenseId, showFeedback]
  );

  const addProduct = useCallback(
    async (input: CreateProductInput): Promise<Product> => {
      if (!currentBusiness) {
        throw new Error(i18n.t('errors.businessNotFound'));
      }

      const { product: createdProduct, movement } = await productRepository.create(
        currentBusiness.id,
        input
      );

      if (activeBusinessIdRef.current !== currentBusiness.id) return createdProduct;
      setProducts((prev) => prependUniqueById(prev, createdProduct));
      if (movement) {
        setInventoryMovements((prev) => prependUniqueById(prev, movement));
      }

      if (!movement && createdProduct.stock > 0) {
        void inventoryRepository
          .listByBusiness(currentBusiness.id)
          .then((latest) => {
            if (activeBusinessIdRef.current === currentBusiness.id) {
              setInventoryMovements(latest);
            }
          })
          .catch(() => undefined);
      }

      if (createdProduct.stock <= createdProduct.minStock) {
        void refreshNotificationsState(currentBusiness.id);
      }
      void refreshSubscription(currentBusiness.id);

      showFeedback(i18n.t('inventory.savedSuccess'));
      return createdProduct;
    },
    [currentBusiness, refreshNotificationsState, refreshSubscription, showFeedback]
  );

  const updateProduct = useCallback(
    async (productId: string, updates: UpdateProductInput): Promise<Product> => {
      if (!currentBusiness) {
        throw new Error(i18n.t('errors.businessNotFound'));
      }

      const updated = await productRepository.update(
        currentBusiness.id,
        productId,
        updates
      );

      if (activeBusinessIdRef.current !== currentBusiness.id) return updated;
      setProducts((prev) =>
        prev.map((product) => (product.id === productId ? updated : product))
      );

      setCart((prev) =>
        prev.map((item) =>
          item.productId === productId
            ? {
                ...item,
                name: updated.name,
                unitPrice: updated.price,
                unit: updated.unit,
                imageUrl: updated.imageUrl,
              }
            : item
        )
      );

      showFeedback(i18n.t('inventory.updatedSuccess'));
      return updated;
    },
    [currentBusiness, showFeedback]
  );

  const getOwnerPinStatus = useCallback(async (): Promise<OwnerPinStatus> => {
    if (!currentBusiness) {
      throw new Error(i18n.t('errors.businessNotFound'));
    }
    if (businessMembership?.role !== 'owner') {
      throw new Error(i18n.t('inventory.deleteProduct.errors.ownerOnly'));
    }
    return productRepository.getOwnerPinStatus(currentBusiness.id);
  }, [businessMembership?.role, currentBusiness]);

  const setOwnerSecurityPin = useCallback(
    async (newPin: string, currentPin?: string): Promise<SetOwnerPinResult> => {
      if (!currentBusiness) {
        throw new Error(i18n.t('errors.businessNotFound'));
      }
      if (businessMembership?.role !== 'owner') {
        throw new Error(i18n.t('inventory.deleteProduct.errors.ownerOnly'));
      }
      const res = await productRepository.setOwnerSecurityPin(
        currentBusiness.id,
        newPin,
        currentPin
      );
      if (res.ok) {
        showFeedback(i18n.t('account.securitySection.pinSavedSuccess'));
      }
      return res;
    },
    [businessMembership?.role, currentBusiness, showFeedback]
  );

  const archiveProduct = useCallback(
    async (
      productId: string,
      pin: string,
      reason?: string
    ): Promise<ArchiveProductResult> => {
      if (!currentBusiness) {
        throw new Error(i18n.t('errors.businessNotFound'));
      }
      if (businessMembership?.role !== 'owner') {
        throw new Error(i18n.t('inventory.deleteProduct.errors.ownerOnly'));
      }

      const businessId = currentBusiness.id;
      const result = await productRepository.archiveProduct(
        businessId,
        productId,
        pin,
        reason
      );

      if (!result.ok) {
        return result;
      }

      if (activeBusinessIdRef.current !== businessId) {
        return result;
      }

      setProducts((prev) => prev.filter((p) => p.id !== productId));
      setCart((prev) => prev.filter((item) => item.productId !== productId));
      setSelectedProductId((prev) => (prev === productId ? null : prev));
      void refreshSubscription(businessId);
      navigateTo('inventario');
      showFeedback(i18n.t('inventory.deleteProduct.deletedSuccess'));

      return result;
    },
    [businessMembership?.role, currentBusiness, navigateTo, refreshSubscription, showFeedback]
  );

  const restoreArchivedProduct = useCallback(
    async (
      productId: string,
      pin: string,
      reason?: string
    ): Promise<RestoreProductResult> => {
      if (!currentBusiness) {
        throw new Error(i18n.t('errors.businessNotFound'));
      }
      if (businessMembership?.role !== 'owner') {
        throw new Error(i18n.t('inventory.deleteProduct.errors.ownerOnly'));
      }

      const businessId = currentBusiness.id;
      const result = await productRepository.restoreArchivedProduct(
        businessId,
        productId,
        pin,
        reason
      );

      if (!result.ok) {
        return result;
      }

      if (activeBusinessIdRef.current === businessId) {
        const refreshed = await productRepository.listByBusiness(businessId);
        if (activeBusinessIdRef.current === businessId) {
          setProducts(refreshed);
        }
        void refreshSubscription(businessId);
      }

      return result;
    },
    [businessMembership?.role, currentBusiness, refreshSubscription]
  );

  const adjustInventory = useCallback(
    async (input: AdjustInventoryInput): Promise<AdjustInventoryResult> => {
      if (!currentBusiness) {
        return {
          ok: false,
          errorMessage: i18n.t('errors.businessNotFound'),
        };
      }

      const target = products.find((p) => p.id === input.productId);
      if (!target) {
        return { ok: false, errorMessage: i18n.t('errors.productNotFound') };
      }

      if (!isValidQuantity(input.quantity)) {
        return {
          ok: false,
          errorMessage: i18n.t('inventory.errors.invalidQuantity'),
        };
      }

      try {
        const { product: updatedProduct, movement } =
          await inventoryRepository.adjustInventory(currentBusiness.id, input);

        if (activeBusinessIdRef.current !== currentBusiness.id) {
          return { ok: true, movement: movement ?? undefined };
        }
        setProducts((prev) =>
          prev.map((p) => (p.id === updatedProduct.id ? updatedProduct : p))
        );
        if (movement) {
          setInventoryMovements((prev) => prependUniqueById(prev, movement));
        } else {
          void inventoryRepository
            .listByBusiness(currentBusiness.id)
            .then((latest) => {
              if (activeBusinessIdRef.current === currentBusiness.id) {
                setInventoryMovements(latest);
              }
            })
            .catch(() => undefined);
        }

        setCart((prev) =>
          prev
            .map((item) => {
              if (item.productId !== updatedProduct.id) return item;
              if (updatedProduct.stock <= 0) return null;
              return {
                ...item,
                availableStock: updatedProduct.stock,
                quantity: Math.min(item.quantity, updatedProduct.stock),
              };
            })
            .filter((item): item is CartItem => item !== null)
        );

        if (updatedProduct.stock <= updatedProduct.minStock) {
          void refreshNotificationsState(currentBusiness.id);
        }

        showFeedback(i18n.t('inventory.stockAdjustedSuccess'));
        return { ok: true, movement: movement ?? undefined };
      } catch (error) {
        return {
          ok: false,
          errorMessage: translateSupabaseError(error, i18n.t('common.errorGeneric')),
        };
      }
    },
    [currentBusiness, products, refreshNotificationsState, showFeedback]
  );

  const salesSummary = useMemo<SalesSummary>(() => {
    const tz = currentBusiness?.timezone;
    const now = new Date();
    const todayKey = getDateKeyInTimezone(now, tz);
    const yesterdayKey = addDaysToDateKey(todayKey, -1);

    const activeSales = sales.filter(isActiveSale);
    const todaySales = activeSales.filter((s) => {
      const d = new Date(s.createdAt);
      return !Number.isNaN(d.getTime()) && getDateKeyInTimezone(d, tz) === todayKey;
    });
    const yesterdaySales = activeSales.filter((s) => {
      const d = new Date(s.createdAt);
      return !Number.isNaN(d.getTime()) && getDateKeyInTimezone(d, tz) === yesterdayKey;
    });

    const todayTotal = todaySales.reduce((acc, s) => acc + s.total, 0);
    const yesterdayTotal = yesterdaySales.reduce((acc, s) => acc + s.total, 0);
    const todayCount = todaySales.length;
    const averageTicket = todayCount > 0 ? todayTotal / todayCount : 0;

    let percentageVsYesterday: number | null = null;
    if (yesterdayTotal > 0) {
      percentageVsYesterday = ((todayTotal - yesterdayTotal) / yesterdayTotal) * 100;
    }

    return {
      todayTotal,
      todayCount,
      averageTicket,
      percentageVsYesterday,
    };
  }, [sales, currentBusiness?.timezone]);

  const attentionProducts = useMemo(() => {
    return products
      .filter((product) => product.stock <= product.minStock)
      .sort((a, b) => a.stock - b.stock);
  }, [products]);

  const fetchNotifications = useCallback(
    async (options?: {
      category?: NotificationCategory | null;
      unreadOnly?: boolean;
      append?: boolean;
    }) => {
      const businessId = currentBusiness?.id;
      if (!businessId) return;

      const category =
        options?.category !== undefined
          ? options.category
          : notificationFilterRef.current.category;
      const unreadOnly =
        options?.unreadOnly !== undefined
          ? options.unreadOnly
          : notificationFilterRef.current.unreadOnly;
      const append = Boolean(options?.append);

      notificationFilterRef.current = { category, unreadOnly };
      const offset = append ? notifications.length : 0;

      setIsNotificationsLoading(true);
      setNotificationsError(null);

      try {
        const [page, exactUnreadCount] = await Promise.all([
          notificationRepository.listByBusiness(businessId, {
            limit: NOTIFICATIONS_PAGE_SIZE,
            offset,
            category,
            unreadOnly,
          }),
          notificationRepository.getUnreadCount(businessId),
        ]);

        if (activeBusinessIdRef.current !== businessId) return;

        setNotifications((prev) => {
          if (!append) return page;
          const seen = new Set(prev.map((item) => item.id));
          return [...prev, ...page.filter((item) => !seen.has(item.id))];
        });
        setUnreadNotificationsCount(exactUnreadCount);
        setNotificationsHasMore(page.length >= NOTIFICATIONS_PAGE_SIZE);
      } catch (error) {
        if (activeBusinessIdRef.current !== businessId) return;
        setNotificationsError(
          translateSupabaseError(
            error,
            i18n.t('notifications.loadError')
          )
        );
      } finally {
        if (activeBusinessIdRef.current === businessId) {
          setIsNotificationsLoading(false);
        }
      }
    },
    [currentBusiness?.id, notifications.length]
  );

  const updateNotificationPreferences = useCallback(
    async (
      input: UpdateNotificationPreferencesInput
    ): Promise<NotificationPreferences> => {
      if (!currentBusiness) {
        throw new Error(i18n.t('errors.businessNotFound'));
      }
      const role = businessMembership?.role ?? 'employee';
      const saved = await notificationRepository.savePreferences(
        currentBusiness.id,
        input,
        role
      );
      if (activeBusinessIdRef.current === currentBusiness.id) {
        setNotificationPreferences(saved);
        void refreshNotificationsState(currentBusiness.id);
      }
      return saved;
    },
    [businessMembership?.role, currentBusiness, refreshNotificationsState]
  );

  const markNotificationRead = useCallback(
    async (notificationId: string) => {
      if (!currentBusiness) return;
      const businessId = currentBusiness.id;
      await notificationRepository.markRead(businessId, notificationId);

      const nowIso = new Date().toISOString();
      let wasUnread = false;
      setNotifications((prev) => {
        const updated = prev.map((n) => {
          if (n.id !== notificationId) return n;
          if (!n.read) wasUnread = true;
          return { ...n, read: true, readAt: n.readAt ?? nowIso };
        });
        if (notificationFilterRef.current.unreadOnly) {
          return updated.filter((n) => !n.read);
        }
        return updated;
      });
      if (wasUnread) {
        setUnreadNotificationsCount((prev) => Math.max(0, prev - 1));
      }

      void notificationRepository
        .getUnreadCount(businessId)
        .then((exactCount) => {
          if (activeBusinessIdRef.current === businessId) {
            setUnreadNotificationsCount(exactCount);
          }
        })
        .catch(() => undefined);
    },
    [currentBusiness]
  );

  const markAllNotificationsRead = useCallback(
    async (category?: NotificationCategory | null) => {
      if (!currentBusiness) return;
      const businessId = currentBusiness.id;
      await notificationRepository.markAllRead(businessId, category ?? null);
      const nowIso = new Date().toISOString();
      setNotifications((prev) => {
        const updated = prev.map((n) => {
          if (category && n.category !== category) return n;
          return { ...n, read: true, readAt: n.readAt ?? nowIso };
        });
        if (notificationFilterRef.current.unreadOnly) {
          return updated.filter((n) => !n.read);
        }
        return updated;
      });

      if (!category) {
        setUnreadNotificationsCount(0);
      } else {
        void notificationRepository
          .getUnreadCount(businessId)
          .then((exactCount) => {
            if (activeBusinessIdRef.current === businessId) {
              setUnreadNotificationsCount(exactCount);
            }
          })
          .catch(() => undefined);
      }
    },
    [currentBusiness]
  );

  const openNotificationTarget = useCallback(
    (notification: AppNotification) => {
      if (!notification.read) {
        void markNotificationRead(notification.id).catch(() => undefined);
      }

      const entityType = notification.entityType;
      const entityId = notification.entityId;

      if (
        entityType === 'product' ||
        notification.type === 'low_stock' ||
        notification.type === 'out_of_stock' ||
        notification.type === 'inventory_adjusted'
      ) {
        if (entityId && products.some((p) => p.id === entityId)) {
          openProductDetail(entityId);
          return;
        }
        if (
          notification.type === 'low_stock' ||
          notification.type === 'out_of_stock'
        ) {
          openAttentionInventory();
          return;
        }
        navigateTo('inventario');
        return;
      }

      if (entityType === 'inventory' || notification.category === 'inventory') {
        navigateTo('inventario');
        return;
      }

      if (entityType === 'sale' || notification.category === 'sales') {
        if (canViewFinancials) {
          navigateTo('reportes');
        } else {
          navigateTo('ventas');
        }
        return;
      }

      if (entityType === 'expense' || notification.category === 'finances') {
        if (!canViewFinancials) return;
        if (entityId && expenses.some((e) => e.id === entityId)) {
          openExpenseDetail(entityId);
          return;
        }
        navigateTo('gastos');
        return;
      }

      if (entityType === 'team' || notification.category === 'team') {
        openProfileSection(canViewFinancials ? 'team' : 'profile');
        return;
      }

      if (entityType === 'security' || notification.category === 'security') {
        openProfileSection('security');
        return;
      }

      if (
        entityType === 'subscription' ||
        notification.category === 'subscription'
      ) {
        if (businessMembership?.role === 'owner') {
          openProfileSection('billing');
        } else {
          openProfileSection('profile');
        }
      }
    },
    [
      businessMembership?.role,
      canViewFinancials,
      expenses,
      markNotificationRead,
      navigateTo,
      openAttentionInventory,
      openExpenseDetail,
      openProductDetail,
      openProfileSection,
      products,
    ]
  );

  const addToCart = useCallback(
    (product: Product) => {
      const liveProduct = products.find((p) => p.id === product.id) ?? product;
      if (liveProduct.stock <= 0) return;

      setCart((prev) => {
        const existing = prev.find((item) => item.productId === liveProduct.id);
        if (existing) {
          if (existing.quantity >= liveProduct.stock) return prev;
          return prev.map((item) =>
            item.productId === liveProduct.id
              ? {
                  ...item,
                  quantity: Math.min(liveProduct.stock, roundQuantity(item.quantity + 1)),
                  availableStock: liveProduct.stock,
                }
              : item
          );
        }

        return [
          ...prev,
          {
            productId: liveProduct.id,
            name: liveProduct.name,
            unitPrice: liveProduct.price,
            unit: liveProduct.unit,
            imageUrl: liveProduct.imageUrl,
            quantity: 1,
            availableStock: liveProduct.stock,
          },
        ];
      });
    },
    [products]
  );

  const incrementCartItem = useCallback(
    (productId: string) => {
      const liveProduct = products.find((p) => p.id === productId);
      if (!liveProduct || liveProduct.stock <= 0) return;

      setCart((prev) =>
        prev.map((item) => {
          if (item.productId !== productId) return item;
          if (item.quantity >= liveProduct.stock) return item;
          return {
            ...item,
            quantity: Math.min(liveProduct.stock, roundQuantity(item.quantity + 1)),
            availableStock: liveProduct.stock,
          };
        })
      );
    },
    [products]
  );

  const decrementCartItem = useCallback((productId: string) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.productId === productId
            ? { ...item, quantity: roundQuantity(item.quantity - 1) }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  }, []);

  // Sets an exact (possibly decimal, up to 3 decimals) quantity, never above live stock.
  const setCartItemQuantity = useCallback(
    (productId: string, quantity: number) => {
      const liveProduct = products.find((p) => p.id === productId);
      if (!liveProduct || !isValidQuantity(quantity)) return;
      setCart((prev) =>
        prev.map((item) =>
          item.productId === productId
            ? {
                ...item,
                quantity: Math.min(liveProduct.stock, quantity),
                availableStock: liveProduct.stock,
              }
            : item
        )
      );
    },
    [products]
  );

  const clearCart = useCallback(() => {
    setCart([]);
  }, []);

  const cartItemCount = useMemo(
    () => roundQuantity(cart.reduce((acc, item) => acc + item.quantity, 0)),
    [cart]
  );

  const cartSubtotal = useMemo(
    () => roundMoney(cart.reduce((acc, item) => acc + roundMoney(item.unitPrice * item.quantity), 0)),
    [cart]
  );

  const cartTotal = cartSubtotal;

  const completeSale = useCallback(
    async (paymentMethod: PaymentMethod, options?: {discount: number; discountType: 'fixed' | 'percentage'; idempotencyKey: string}): Promise<CheckoutResult> => {
      if (submittingLockRef.current) {
        return {
          ok: false,
          errorMessage: i18n.t('pos.processingSale'),
        };
      }

      if (!currentBusiness) {
        return {
          ok: false,
          errorMessage: i18n.t('errors.businessNotFound'),
        };
      }

      if (cart.length === 0) {
        return {
          ok: false,
          errorMessage: i18n.t('errors.emptyCart'),
        };
      }

      for (const item of cart) {
        if (!isValidQuantity(item.quantity)) {
          return {
            ok: false,
            errorMessage: i18n.t('errors.invalidQuantity'),
          };
        }
      }

      const businessId = currentBusiness.id;
      submittingLockRef.current = true;
      setIsSubmittingSale(true);

      const idempotencyKey = options?.idempotencyKey ?? (
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `pos:${crypto.randomUUID()}`
          : `pos:${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

      try {
        const confirmedSale = await saleRepository.completeSale(
          businessId,
          paymentMethod,
          cart.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
          })),
          { idempotencyKey, discount: options?.discount ?? 0, discountType: options?.discountType ?? 'fixed' }
        );

        if (canViewFinancials) {
          setSales((prev) => prependUniqueById(prev, confirmedSale));
        }
        setCart([]);
        setLastCompletedSale(confirmedSale);

        try {
          const [
            latestProducts,
            latestMovements,
            latestNotifications,
            exactUnreadCount,
          ] = await Promise.all([
            productRepository.listByBusiness(businessId),
            inventoryRepository.listByBusiness(businessId),
            notificationRepository.listByBusiness(businessId),
            notificationRepository.getUnreadCount(businessId),
          ]);

          if (activeBusinessIdRef.current === businessId) {
            setProducts(latestProducts);
            setInventoryMovements(latestMovements);
            setNotifications(latestNotifications);
            setUnreadNotificationsCount(exactUnreadCount);
          }
        } catch {
          setProducts((prev) =>
            prev.map((product) => {
              const sold = confirmedSale.items.find(
                (i) => i.productId === product.id
              );
              if (!sold) return product;
              return {
                ...product,
                stock: Math.max(0, roundQuantity(product.stock - sold.quantity)),
              };
            })
          );
        }

        return { ok: true, sale: confirmedSale };
      } catch (error) {
        void productRepository
          .listByBusiness(businessId)
          .then((latestProducts) => {
            if (activeBusinessIdRef.current === businessId) {
              setProducts(latestProducts);
            }
          })
          .catch(() => undefined);

        return {
          ok: false,
          errorMessage: translateSupabaseError(error, i18n.t('common.errorGeneric')),
        };
      } finally {
        submittingLockRef.current = false;
        setIsSubmittingSale(false);
      }
    },
    [canViewFinancials, cart, currentBusiness]
  );

  const updateSale = useCallback(
    async (input: UpdateSaleInput): Promise<SaleMutationResult> => {
      if (!currentBusiness) {
        return { ok: false, errorMessage: i18n.t('errors.businessNotFound') };
      }
      const businessId = currentBusiness.id;

      try {
        const updated = await saleRepository.updateSale(businessId, input);
        setSales((prev) =>
          prev.map((sale) => (sale.id === updated.id ? updated : sale))
        );

        const [
          latestProducts,
          latestMovements,
          latestNotifications,
          exactUnreadCount,
        ] = await Promise.all([
          productRepository.listByBusiness(businessId),
          inventoryRepository.listByBusiness(businessId),
          notificationRepository.listByBusiness(businessId),
          notificationRepository.getUnreadCount(businessId),
        ]);

        if (activeBusinessIdRef.current === businessId) {
          setProducts(latestProducts);
          setInventoryMovements(latestMovements);
          setNotifications(latestNotifications);
          setUnreadNotificationsCount(exactUnreadCount);
        }

        showFeedback(i18n.t('reports.salesHistory.editSuccess'));
        return { ok: true, sale: updated };
      } catch (error) {
        return {
          ok: false,
          errorMessage: translateSupabaseError(error, i18n.t('common.errorGeneric')),
        };
      }
    },
    [canViewFinancials, currentBusiness, showFeedback]
  );

  const voidSale = useCallback(
    async (saleId: string, reason?: string): Promise<SaleMutationResult> => {
      if (!currentBusiness) {
        return { ok: false, errorMessage: i18n.t('errors.businessNotFound') };
      }
      const businessId = currentBusiness.id;

      try {
        const voided = await saleRepository.voidSale(businessId, saleId, reason);
        setSales((prev) =>
          prev.map((sale) => (sale.id === voided.id ? voided : sale))
        );

        const [
          latestProducts,
          latestMovements,
          latestNotifications,
          exactUnreadCount,
        ] = await Promise.all([
          productRepository.listByBusiness(businessId),
          inventoryRepository.listByBusiness(businessId),
          notificationRepository.listByBusiness(businessId),
          notificationRepository.getUnreadCount(businessId),
        ]);

        if (activeBusinessIdRef.current === businessId) {
          setProducts(latestProducts);
          setInventoryMovements(latestMovements);
          setNotifications(latestNotifications);
          setUnreadNotificationsCount(exactUnreadCount);
        }

        showFeedback(i18n.t('reports.salesHistory.voidSuccess'));
        return { ok: true, sale: voided };
      } catch (error) {
        return {
          ok: false,
          errorMessage: translateSupabaseError(error, i18n.t('common.errorGeneric')),
        };
      }
    },
    [canViewFinancials, currentBusiness, showFeedback]
  );

  const getSaleAuditLogs = useCallback(
    async (saleId: string): Promise<SaleAuditLog[]> => {
      if (!currentBusiness) return [];
      return saleRepository.getSaleAuditLogs(currentBusiness.id, saleId);
    },
    [currentBusiness]
  );

  const startNewSale = useCallback(() => {
    setLastCompletedSale(null);
    navigateTo('ventas');
  }, [navigateTo]);

  const aiQueryContext = useMemo<AIQueryContext>(
    () => ({
      ...buildAIQueryContext(
        sales,
        expenses,
        products,
        new Date(),
        currentBusiness?.timezone,
        canViewFinancials
      ),
      businessId: currentBusiness?.id,
      businessName: currentBusiness?.name,
      currency: currentBusiness?.currency,
    }),
    [sales, expenses, products, currentBusiness, canViewFinancials]
  );

  const refreshMutatedDomains = useCallback(
    async (businessId: string, domains: AIMutatedDomain[]) => {
      const unique = new Set(domains);
      const tasks: Array<Promise<void>> = [];

      if (unique.has('products')) {
        tasks.push(
          productRepository
            .listByBusiness(businessId)
            .then((rows) => {
              if (activeBusinessIdRef.current === businessId) setProducts(rows);
            })
            .catch(() => undefined)
        );
      }
      if (unique.has('sales') && canViewFinancials) {
        tasks.push(
          saleRepository
            .listByBusiness(businessId)
            .then((rows) => {
              if (activeBusinessIdRef.current === businessId) setSales(rows);
            })
            .catch(() => undefined)
        );
      }
      if (unique.has('expenses') && canViewFinancials) {
        tasks.push(
          expenseRepository
            .listByBusiness(businessId)
            .then((rows) => {
              if (activeBusinessIdRef.current === businessId) setExpenses(rows);
            })
            .catch(() => undefined)
        );
      }
      if (unique.has('inventoryMovements')) {
        tasks.push(
          inventoryRepository
            .listByBusiness(businessId)
            .then((rows) => {
              if (activeBusinessIdRef.current === businessId) {
                setInventoryMovements(rows);
              }
            })
            .catch(() => undefined)
        );
      }
      if (unique.has('notifications')) {
        tasks.push(refreshNotificationsState(businessId));
      }

      await Promise.all(tasks);
    },
    [canViewFinancials, refreshNotificationsState]
  );

  const applyAIActionOutcome = useCallback(
    (
      businessId: string,
      result: Awaited<ReturnType<typeof aiService.sendMessage>>
    ) => {
      if (result.conversationId) {
        aiConversationRef.current = result.conversationId;
      }

      if (result.pendingActionUpdate) {
        const update = result.pendingActionUpdate;
        setAiMessages((prev) =>
          prev.map((m) =>
            m.pendingAction?.actionId === update.actionId
              ? {
                  ...m,
                  pendingAction: {
                    ...m.pendingAction,
                    status: update.status,
                    subtitle: update.subtitle ?? m.pendingAction.subtitle,
                  },
                }
              : m
          )
        );
      }

      if (result.actionOutcome?.status === 'confirmed') {
        void refreshMutatedDomains(businessId, result.actionOutcome.mutatedDomains);
      }
    },
    [refreshMutatedDomains]
  );

  useEffect(() => {
    const scope = ++aiScopeRef.current;
    aiConversationRef.current = undefined;
    setAiMessages([]);
    setBusyAIActionId(null);
    if (!currentBusiness?.id || !authUser?.id) {
      aiBusyRef.current = false;
      setIsSendingAI(false);
      return;
    }
    aiBusyRef.current = true;
    setIsSendingAI(true);
    void loadAIHistory(currentBusiness.id)
      .then(async (result) => {
        if (scope !== aiScopeRef.current) return;
        aiConversationRef.current = result.conversationId;
        const hydratedMessages: AIMessage[] = await Promise.all(
          result.messages.map(async (m) => ({
            id: String(m.id),
            role: m.role,
            text: m.content,
            attachments: await Promise.all(
              (m.attachments || []).map(async (a, i): Promise<AIAttachment> => {
                const isImage = a.mime.startsWith('image/');
                const isAudio = a.mime.startsWith('audio/');
                let signedUrl: string | undefined;
                if ((isAudio || isImage) && a.storagePath) {
                  signedUrl = await storageService
                    .getSignedUrl('ai-attachments', a.storagePath)
                    .catch(() => undefined);
                }
                return {
                  id: `${m.id}-${i}`,
                  type: isImage ? 'image' : isAudio ? 'audio' : 'file',
                  url: signedUrl,
                  fileName: a.name,
                  mimeType: a.mime,
                  size: a.size,
                  storagePath: a.storagePath,
                  isPersisted: true,
                };
              })
            ),
            products: m.products,
            pendingAction: m.pendingAction,
            needsPaymentMethod: m.needsPaymentMethod,
            quickChoices: m.quickChoices,
            importJob: m.importJob,
            importModePrompt: m.importModePrompt,
            createdAt: m.created_at,
            status: 'sent',
          }))
        );
        if (scope !== aiScopeRef.current) return;
        // FASE 4: If a pending action was edited in-place across chat/voice turns, render only the latest card per actionId.
        const latestIndexByActionId = new Map<string, number>();
        hydratedMessages.forEach((m, idx) => {
          if (m.pendingAction?.actionId) {
            latestIndexByActionId.set(m.pendingAction.actionId, idx);
          }
        });
        const dedupedHistory = hydratedMessages.map((m, idx) =>
          m.pendingAction?.actionId &&
          latestIndexByActionId.get(m.pendingAction.actionId) !== idx
            ? { ...m, pendingAction: undefined }
            : m
        );
        setAiMessages(dedupedHistory);
      })
      .catch(() => {
        if (scope === aiScopeRef.current) {
          showFeedback(i18n.t('ai.errorFallback'));
        }
      })
      .finally(() => {
        if (scope === aiScopeRef.current) {
          aiBusyRef.current = false;
          setIsSendingAI(false);
        }
      });
    return () => {
      ++aiScopeRef.current;
    };
  }, [currentBusiness?.id, authUser?.id, showFeedback]);

  const sendAIMessage = useCallback(
    async ({
      text,
      attachments,
      preserveOnError = false,
      insightContext,
    }: {
      text?: string;
      attachments: AIAttachment[];
      preserveOnError?: boolean;
      insightContext?: GrowthInsightAIContext;
    }) => {
      const trimmedText = text?.trim() || undefined;
      if ((!trimmedText && attachments.length === 0) || aiBusyRef.current) {
        throw new Error(i18n.t('ai.errorFallback'));
      }
      const businessId = currentBusiness?.id;
      const scope = aiScopeRef.current;
      aiBusyRef.current = true;

      const userMessage: AIMessage = {
        id: `ai-user-${Date.now()}`,
        role: 'user',
        text: trimmedText,
        attachments,
        createdAt: new Date().toISOString(),
        status: 'sent',
      };

      setAiMessages((prev) => [...prev, userMessage]);
      setIsSendingAI(true);
      if (authUser && profileRecord && !profileRecord.firstStepsExploredAi) {
        void markAIExploredForChecklist();
      }

      try {
        const result = await aiService.sendMessage({
          text: trimmedText,
          attachments,
          context: aiQueryContext,
          insightContext,
          conversationId: aiConversationRef.current,
        });

        if (scope !== aiScopeRef.current) return;
        if (!result.available) throw new Error(result.text);
        if (businessId) {
          applyAIActionOutcome(businessId, result);
          void refreshSubscription(businessId);
        } else if (result.conversationId) {
          aiConversationRef.current = result.conversationId;
        }

        const assistantMessage: AIMessage = {
          id: `ai-assistant-${Date.now() + 1}`,
          role: 'assistant',
          text: result.text,
          attachments: [],
          products: result.products,
          pendingAction: result.pendingAction,
          needsPaymentMethod: result.needsPaymentMethod,
          quickChoices: result.quickChoices,
          importJob: result.importJob,
          importModePrompt: result.importModePrompt,
          createdAt: new Date().toISOString(),
          status: result.available ? 'sent' : 'unconnected',
        };

        const transcribedText = result.transcription?.trim();
        const nextActionId = result.pendingAction?.actionId;
        setAiMessages((prev) => [
          ...prev.map((m) => {
            let nextMsg =
              m.id === userMessage.id && transcribedText && !m.text
                ? { ...m, text: transcribedText }
                : m;
            if (nextActionId && nextMsg.pendingAction?.actionId === nextActionId) {
              nextMsg = { ...nextMsg, pendingAction: undefined };
            }
            return nextMsg;
          }),
          assistantMessage,
        ]);
      } catch (error) {
        if (scope !== aiScopeRef.current) return;
        const errMessage =
          error instanceof Error && error.message
            ? error.message
            : i18n.t('ai.errorFallback');
        if (preserveOnError) {
          // Recording is preserved in composer preview for immediate retry
          setAiMessages((prev) => prev.filter((m) => m.id !== userMessage.id));
        } else {
          setAiMessages((prev) => [
            ...prev.filter((m) => m.id !== userMessage.id),
            {
              id: `ai-err-${Date.now() + 1}`,
              role: 'assistant',
              text: errMessage,
              attachments: [],
              retryPayload: { text: trimmedText, attachments, insightContext },
              createdAt: new Date().toISOString(),
              status: 'error',
            },
          ]);
        }
        throw error;
      } finally {
        if (scope === aiScopeRef.current) {
          aiBusyRef.current = false;
          setIsSendingAI(false);
        }
      }
    },
    [
      aiQueryContext,
      applyAIActionOutcome,
      authUser,
      currentBusiness?.id,
      markAIExploredForChecklist,
      profileRecord,
      refreshSubscription,
    ]
  );

  const confirmAIAction = useCallback(
    async (actionId: string) => {
      const businessId = currentBusiness?.id;
      if (!businessId || aiBusyRef.current || busyAIActionId) return;
      const scope = aiScopeRef.current;
      aiBusyRef.current = true;
      setBusyAIActionId(actionId);

      try {
        const result = await aiService.confirmAction({
          businessId,
          conversationId: aiConversationRef.current,
          actionId,
        });
        if (scope !== aiScopeRef.current) return;
        applyAIActionOutcome(businessId, result);
        if (!result.alreadyExecuted && result.text) {
          setAiMessages((prev) => [
            ...prev,
            {
              id: `ai-assistant-${Date.now() + 1}`,
              role: 'assistant',
              text: result.text,
              attachments: [],
              createdAt: new Date().toISOString(),
              status: result.available ? 'sent' : 'error',
            },
          ]);
        }
      } catch {
        if (scope !== aiScopeRef.current) return;
        showFeedback(i18n.t('ai.errorFallback'));
      } finally {
        if (scope === aiScopeRef.current) {
          aiBusyRef.current = false;
          setBusyAIActionId(null);
        }
      }
    },
    [applyAIActionOutcome, busyAIActionId, currentBusiness?.id, showFeedback]
  );

  const cancelAIAction = useCallback(
    async (actionId: string) => {
      const businessId = currentBusiness?.id;
      if (!businessId || aiBusyRef.current || busyAIActionId) return;
      const scope = aiScopeRef.current;
      aiBusyRef.current = true;
      setBusyAIActionId(actionId);

      try {
        const result = await aiService.cancelAction({
          businessId,
          conversationId: aiConversationRef.current,
          actionId,
        });
        if (scope !== aiScopeRef.current) return;
        applyAIActionOutcome(businessId, result);
        setAiMessages((prev) => [
          ...prev,
          {
            id: `ai-assistant-${Date.now() + 1}`,
            role: 'assistant',
            text: result.text,
            attachments: [],
            createdAt: new Date().toISOString(),
            status: result.available ? 'sent' : 'error',
          },
        ]);
      } catch {
        if (scope !== aiScopeRef.current) return;
        showFeedback(i18n.t('ai.errorFallback'));
      } finally {
        if (scope === aiScopeRef.current) {
          aiBusyRef.current = false;
          setBusyAIActionId(null);
        }
      }
    },
    [applyAIActionOutcome, busyAIActionId, currentBusiness?.id, showFeedback]
  );

  const editAIAction = useCallback(
    async (actionId: string, updatedFields: Record<string, unknown>): Promise<boolean> => {
      const businessId = currentBusiness?.id;
      if (!businessId || aiBusyRef.current || busyAIActionId) return false;
      const scope = aiScopeRef.current;
      aiBusyRef.current = true;
      setBusyAIActionId(actionId);

      try {
        const result = await aiService.editAction({
          businessId,
          conversationId: aiConversationRef.current,
          actionId,
          updatedFields,
        });
        if (scope !== aiScopeRef.current) return false;
        applyAIActionOutcome(businessId, result);

        if (result.updateExistingCard && result.pendingAction) {
          const updatedCard = result.pendingAction;
          setAiMessages((prev) =>
            prev.map((m) =>
              m.pendingAction?.actionId === actionId
                ? {
                    ...m,
                    text: result.text || m.text,
                    pendingAction: updatedCard,
                  }
                : m
            )
          );
          return true;
        }

        if (result.text) {
          setAiMessages((prev) => [
            ...prev,
            {
              id: `ai-assistant-${Date.now() + 1}`,
              role: 'assistant',
              text: result.text,
              attachments: [],
              createdAt: new Date().toISOString(),
              status: result.available ? 'sent' : 'error',
            },
          ]);
        }
        return false;
      } catch {
        if (scope === aiScopeRef.current) {
          showFeedback(i18n.t('ai.errorFallback'));
        }
        return false;
      } finally {
        if (scope === aiScopeRef.current) {
          aiBusyRef.current = false;
          setBusyAIActionId(null);
        }
      }
    },
    [applyAIActionOutcome, busyAIActionId, currentBusiness?.id, showFeedback]
  );

  const executeOwnerPinAIAction = useCallback(
    async ({
      actionId,
      kind,
      productId,
      pin,
      reason,
    }: {
      actionId: string;
      kind: 'archive_product' | 'restore_product';
      productId: string;
      pin: string;
      reason?: string;
    }): Promise<ArchiveProductResult | RestoreProductResult> => {
      const businessId = currentBusiness?.id;
      if (!businessId) {
        return { ok: false, errorMessage: i18n.t('errors.businessNotFound') };
      }
      if (businessMembership?.role !== 'owner') {
        return {
          ok: false,
          code: 'FORBIDDEN_OWNER_ONLY',
          errorMessage: i18n.t('inventory.deleteProduct.errors.ownerOnly'),
        };
      }
      if (aiBusyRef.current || busyAIActionId) {
        return { ok: false, errorMessage: i18n.t('ai.errorFallback') };
      }
      const scope = aiScopeRef.current;
      aiBusyRef.current = true;
      setBusyAIActionId(actionId);

      try {
        // Security invariant (H4): PIN goes directly to Supabase RPC, NEVER to OpenAI or ai_messages
        const rpcRes =
          kind === 'archive_product'
            ? await productRepository.archiveProduct(businessId, productId, pin, reason)
            : await productRepository.restoreArchivedProduct(
                businessId,
                productId,
                pin,
                reason
              );

        if (!rpcRes.ok) {
          return rpcRes;
        }

        if (kind === 'archive_product') {
          setProducts((prev) => prev.filter((p) => p.id !== productId));
          setCart((prev) => prev.filter((item) => item.productId !== productId));
          setSelectedProductId((prev) => (prev === productId ? null : prev));
        }

        const completeRes = await aiService.completePinAction({
          businessId,
          conversationId: aiConversationRef.current,
          actionId,
        });

        if (scope === aiScopeRef.current) {
          applyAIActionOutcome(businessId, completeRes);
          void refreshMutatedDomains(businessId, ['products', 'notifications']);
          if (!completeRes.alreadyExecuted && completeRes.text) {
            setAiMessages((prev) => [
              ...prev,
              {
                id: `ai-assistant-${Date.now() + 1}`,
                role: 'assistant',
                text: completeRes.text,
                attachments: [],
                createdAt: new Date().toISOString(),
                status: 'sent',
              },
            ]);
          }
        }

        return rpcRes;
      } finally {
        if (scope === aiScopeRef.current) {
          aiBusyRef.current = false;
          setBusyAIActionId(null);
        }
      }
    },
    [
      applyAIActionOutcome,
      businessMembership?.role,
      busyAIActionId,
      currentBusiness?.id,
      refreshMutatedDomains,
    ]
  );

  const selectAIImportMode = useCallback(
    async (importMode: AIImportMode) => {
      const businessId = currentBusiness?.id;
      if (!businessId || aiBusyRef.current) return;
      const scope = aiScopeRef.current;
      aiBusyRef.current = true;
      setIsSendingAI(true);
      try {
        const result = await aiService.stageImport({
          businessId,
          conversationId: aiConversationRef.current,
          importMode,
        });
        if (scope !== aiScopeRef.current) return;
        applyAIActionOutcome(businessId, result);
        setAiMessages((prev) => [
          ...prev,
          {
            id: `ai-assistant-${Date.now() + 1}`,
            role: 'assistant',
            text: result.text,
            attachments: [],
            importJob: result.importJob,
            createdAt: new Date().toISOString(),
            status: result.available ? 'sent' : 'error',
          },
        ]);
      } catch {
        if (scope === aiScopeRef.current) showFeedback(i18n.t('ai.errorFallback'));
      } finally {
        if (scope === aiScopeRef.current) {
          aiBusyRef.current = false;
          setIsSendingAI(false);
        }
      }
    },
    [applyAIActionOutcome, currentBusiness?.id, showFeedback]
  );

  const reviseAIImport = useCallback(
    async (
      jobId: string,
      updates: Array<{
        row_index: number;
        name?: string;
        barcode?: string;
        price?: number | string | null;
        quantity?: number | string;
      }>
    ): Promise<boolean> => {
      const businessId = currentBusiness?.id;
      if (!businessId || aiBusyRef.current || busyAIActionId) return false;
      const scope = aiScopeRef.current;
      aiBusyRef.current = true;
      setBusyAIActionId(jobId);
      try {
        const result = await aiService.reviseImport({
          businessId,
          conversationId: aiConversationRef.current,
          jobId,
          updates,
        });
        if (scope !== aiScopeRef.current) return false;
        if (result.importJob) {
          const nextJob = result.importJob;
          setAiMessages((prev) =>
            prev.map((m) =>
              m.importJob?.id === jobId ? { ...m, importJob: nextJob } : m
            )
          );
          return true;
        }
        return false;
      } catch {
        if (scope === aiScopeRef.current) showFeedback(i18n.t('ai.errorFallback'));
        return false;
      } finally {
        if (scope === aiScopeRef.current) {
          aiBusyRef.current = false;
          setBusyAIActionId(null);
        }
      }
    },
    [busyAIActionId, currentBusiness?.id, showFeedback]
  );

  const confirmAIImport = useCallback(
    async (jobId: string) => {
      const businessId = currentBusiness?.id;
      if (!businessId || aiBusyRef.current || busyAIActionId) return;
      const scope = aiScopeRef.current;
      aiBusyRef.current = true;
      setBusyAIActionId(jobId);
      try {
        const result = await aiService.confirmImport({
          businessId,
          conversationId: aiConversationRef.current,
          jobId,
        });
        if (scope !== aiScopeRef.current) return;
        applyAIActionOutcome(businessId, result);
        void refreshSubscription(businessId);
        if (result.importJob) {
          const nextJob = result.importJob;
          setAiMessages((prev) =>
            prev.map((m) =>
              m.importJob?.id === jobId ? { ...m, importJob: nextJob } : m
            )
          );
        }
        if (!result.alreadyExecuted && result.text) {
          setAiMessages((prev) => [
            ...prev,
            {
              id: `ai-assistant-${Date.now() + 1}`,
              role: 'assistant',
              text: result.text,
              attachments: [],
              createdAt: new Date().toISOString(),
              status: result.available ? 'sent' : 'error',
            },
          ]);
        }
      } catch {
        if (scope === aiScopeRef.current) showFeedback(i18n.t('ai.errorFallback'));
      } finally {
        if (scope === aiScopeRef.current) {
          aiBusyRef.current = false;
          setBusyAIActionId(null);
        }
      }
    },
    [applyAIActionOutcome, busyAIActionId, currentBusiness?.id, refreshSubscription, showFeedback]
  );

  const cancelAIImport = useCallback(
    async (jobId: string) => {
      const businessId = currentBusiness?.id;
      if (!businessId || aiBusyRef.current || busyAIActionId) return;
      const scope = aiScopeRef.current;
      aiBusyRef.current = true;
      setBusyAIActionId(jobId);
      try {
        const result = await aiService.cancelImport({
          businessId,
          conversationId: aiConversationRef.current,
          jobId,
        });
        if (scope !== aiScopeRef.current) return;
        if (result.importJob) {
          const nextJob = result.importJob;
          setAiMessages((prev) =>
            prev.map((m) =>
              m.importJob?.id === jobId ? { ...m, importJob: nextJob } : m
            )
          );
        }
        setAiMessages((prev) => [
          ...prev,
          {
            id: `ai-assistant-${Date.now() + 1}`,
            role: 'assistant',
            text: result.text,
            attachments: [],
            createdAt: new Date().toISOString(),
            status: result.available ? 'sent' : 'error',
          },
        ]);
      } catch {
        if (scope === aiScopeRef.current) showFeedback(i18n.t('ai.errorFallback'));
      } finally {
        if (scope === aiScopeRef.current) {
          aiBusyRef.current = false;
          setBusyAIActionId(null);
        }
      }
    },
    [busyAIActionId, currentBusiness?.id, showFeedback]
  );

  const clearAIConversation = useCallback(() => {
    if (!currentBusiness?.id || aiBusyRef.current) return;
    const scope = aiScopeRef.current;
    aiBusyRef.current = true;
    setIsSendingAI(true);
    setBusyAIActionId(null);
    void loadAIHistory(currentBusiness.id, 'clear')
      .then((result) => {
        if (scope !== aiScopeRef.current) return;
        aiConversationRef.current = result.conversationId;
        setAiMessages([]);
      })
      .catch(() => {
        if (scope === aiScopeRef.current) {
          showFeedback(i18n.t('ai.errorFallback'));
        }
      })
      .finally(() => {
        if (scope === aiScopeRef.current) {
          aiBusyRef.current = false;
          setIsSendingAI(false);
        }
      });
  }, [currentBusiness?.id, showFeedback]);

  const exploreInsightWithAI = useCallback(
    (insightOrPrompt: GrowthInsight | string) => {
      const isStructured = typeof insightOrPrompt !== 'string';
      const cleanPrompt = (
        isStructured
          ? insightOrPrompt.aiContextPrompt || insightOrPrompt.title
          : insightOrPrompt
      ).trim();
      const insightContext: GrowthInsightAIContext | undefined = isStructured
        ? {
            id: insightOrPrompt.id,
            fingerprint: insightOrPrompt.fingerprint,
            category: insightOrPrompt.category,
            insightType: insightOrPrompt.insightType,
            priority: insightOrPrompt.priority,
            status: insightOrPrompt.status,
            title: insightOrPrompt.title,
            finding: insightOrPrompt.finding,
            strategy: insightOrPrompt.strategy,
            periodLabel: insightOrPrompt.periodLabel,
            periodStart: insightOrPrompt.periodStart,
            periodEnd: insightOrPrompt.periodEnd,
            impactAmount: insightOrPrompt.impactAmount,
            impactLabel: insightOrPrompt.impactLabel,
            currency: insightOrPrompt.currency,
            metrics: insightOrPrompt.metrics,
          }
        : undefined;

      setFloatingAIOpen(true);
      if (cleanPrompt && !aiBusyRef.current) {
        void sendAIMessage({ text: cleanPrompt, attachments: [], insightContext });
      }
    },
    [sendAIMessage]
  );

  const needsOnboarding = Boolean(
    authUser &&
      (!currentBusiness || (profileRecord && !profileRecord.onboardingCompleted))
  );

  const isLoading = isAuthLoading || isBusinessDataLoading;

  const value = useMemo<CuadraloContextValue>(
    () => ({
      isSupabaseConfigured,
      authUser,
      authRecoveryMode,
      clearAuthRecoveryMode,
      currentBusiness,
      businessMembership,
      memberships,
      canViewFinancials,
      subscriptionPlans,
      entitlements,
      isSubscriptionLoading,
      isSubscriptionReadOnly,
      canUseFeature,
      refreshSubscriptionPlans,
      refreshSubscription,
      startBusinessTrial,
      changeTrialPlan,
      getDowngradePreview,
      onboardingState: profileRecord,
      needsOnboarding,
      isAuthLoading,
      isBusinessDataLoading,
      dataLoadError,
      isOffline,
      userLanguage,
      setUserLanguage,
      notificationPreference,
      notificationPreferences,
      updateNotificationPreferences,
      profileSection,
      setProfileSection,
      openProfileSection,
      registerNavigationGuard,
      displayPreferences,
      updateUserPreferences,
      updateUserProfile,
      updateUserEmail,
      updateUserPassword,
      revokeOtherSessions,
      deleteOwnAccount,
      getAccountDeletionEligibility,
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
      signIn,
      signUp,
      signInWithOAuth,
      requestPasswordReset,
      completePasswordReset,
      resendVerificationEmail,
      signOut,
      createBusiness,
      saveOnboardingStep,
      saveOnboardingBusiness,
      finishOnboarding,
      updateCurrentBusinessDetails,
      dismissFirstSteps,
      markAIExploredForChecklist,
      retryLoadBusinessData,
      refreshProfile,
      activeRoute,
      activeTab,
      homeMobileTab,
      setHomeMobileTab,
      navigateTo,
      selectTab,
      isLoading,
      profile,
      products,
      selectedProductId,
      inventoryFilter,
      setInventoryFilter,
      openAttentionInventory,
      openProductDetail,
      getProduct,
      addProduct,
      updateProduct,
      getOwnerPinStatus,
      setOwnerSecurityPin,
      archiveProduct,
      restoreArchivedProduct,
      adjustInventory,
      inventoryMovements,
      getProductMovements,
      sales,
      salesSummary,
      expenses,
      recurringExpenses,
      selectedExpenseId,
      expenseReturnRoute,
      openExpenseDetail,
      getExpense,
      addExpense,
      addRecurringExpense,
      updateRecurringExpense,
      updateExpense,
      deleteExpense,
      reportPeriod,
      setReportPeriod,
      aiQueryContext,
      attentionProducts,
      notifications,
      unreadNotificationsCount,
      isNotificationsLoading,
      notificationsError,
      notificationsHasMore,
      fetchNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      openNotificationTarget,
      cart,
      cartItemCount,
      cartSubtotal,
      cartTotal,
      addToCart,
      incrementCartItem,
      decrementCartItem,
      setCartItemQuantity,
      clearCart,
      isSubmittingSale,
      lastCompletedSale,
      completeSale,
      updateSale,
      voidSale,
      getSaleAuditLogs,
      startNewSale,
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
      isFloatingAIOpen,
      setFloatingAIOpen,
      exploreInsightWithAI,
      feedbackMessage,
      showFeedback,
      dismissFeedback,
    }),
    [
      authUser,
      authRecoveryMode,
      clearAuthRecoveryMode,
      currentBusiness,
      businessMembership,
      memberships,
      canViewFinancials,
      subscriptionPlans,
      entitlements,
      isSubscriptionLoading,
      isSubscriptionReadOnly,
      canUseFeature,
      refreshSubscriptionPlans,
      refreshSubscription,
      startBusinessTrial,
      changeTrialPlan,
      getDowngradePreview,
      profileRecord,
      needsOnboarding,
      isAuthLoading,
      isBusinessDataLoading,
      dataLoadError,
      isOffline,
      userLanguage,
      setUserLanguage,
      notificationPreference,
      notificationPreferences,
      updateNotificationPreferences,
      profileSection,
      openProfileSection,
      registerNavigationGuard,
      displayPreferences,
      updateUserPreferences,
      updateUserProfile,
      updateUserEmail,
      updateUserPassword,
      revokeOtherSessions,
      deleteOwnAccount,
      getAccountDeletionEligibility,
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
      signIn,
      signUp,
      signInWithOAuth,
      requestPasswordReset,
      completePasswordReset,
      resendVerificationEmail,
      signOut,
      createBusiness,
      saveOnboardingStep,
      saveOnboardingBusiness,
      finishOnboarding,
      updateCurrentBusinessDetails,
      dismissFirstSteps,
      markAIExploredForChecklist,
      retryLoadBusinessData,
      refreshProfile,
      activeRoute,
      activeTab,
      homeMobileTab,
      navigateTo,
      selectTab,
      isLoading,
      profile,
      products,
      selectedProductId,
      inventoryFilter,
      openAttentionInventory,
      openProductDetail,
      getProduct,
      addProduct,
      updateProduct,
      getOwnerPinStatus,
      setOwnerSecurityPin,
      archiveProduct,
      restoreArchivedProduct,
      adjustInventory,
      inventoryMovements,
      getProductMovements,
      sales,
      salesSummary,
      expenses,
      recurringExpenses,
      selectedExpenseId,
      expenseReturnRoute,
      openExpenseDetail,
      getExpense,
      addExpense,
      addRecurringExpense,
      updateRecurringExpense,
      updateExpense,
      deleteExpense,
      reportPeriod,
      aiQueryContext,
      attentionProducts,
      notifications,
      unreadNotificationsCount,
      isNotificationsLoading,
      notificationsError,
      notificationsHasMore,
      fetchNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      openNotificationTarget,
      cart,
      cartItemCount,
      cartSubtotal,
      cartTotal,
      addToCart,
      incrementCartItem,
      decrementCartItem,
      setCartItemQuantity,
      clearCart,
      isSubmittingSale,
      lastCompletedSale,
      completeSale,
      updateSale,
      voidSale,
      getSaleAuditLogs,
      startNewSale,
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
      isFloatingAIOpen,
      exploreInsightWithAI,
      feedbackMessage,
      showFeedback,
      dismissFeedback,
    ]
  );

  return (
    <CuadraloContext.Provider value={value}>{children}</CuadraloContext.Provider>
  );
}

export function useCuadralo() {
  const ctx = useContext(CuadraloContext);
  if (!ctx) {
    throw new Error('useCuadralo debe utilizarse dentro de CuadraloProvider');
  }
  return ctx;
}
