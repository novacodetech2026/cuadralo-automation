Warning: truncated output (original token count: 28519)
Total output lines: 3613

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
} from '../repositories';
import { aiService, loadAIHistory } from '../services/aiService';
import { authService } from '../services/authService';
import { storageService } from '../services/storageService';
import { translateSupabaseError } from '../services/supabaseErrors';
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
  Product,
  ProfileSectionId,
  ReportPeriod,
  RestoreProductResult,
  Sale,
  SaleAuditLog,
  SaleMutationResult,
  SalesSummary,
  SetOwnerPinResult,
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
  feedbackMessage: string | null;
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
  const aiConversationRef = useRef<string | undefined>(undefined);
  const aiScopeRef = useRef(0);
  const aiBusyRef = useRef(false);

  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const submittingLockRef = useRef(false);
  const activeUserIdRef = useRef<string | null>(null);
  const activeBusinessIdRef = useRef<string | null>(null);

  const canViewFinancials =
    businessMembership?.role === 'owner' || businessMembership?.role === 'admin';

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
    setDataLoadError(null);
  }, []);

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
        includeFinancials ? recurringExpenseRepository.listByBusiness(businessId) : Promise.resolve([] as RecurringExpense[]),
        inventoryRepository.listByBusiness(businessId),
      ]).then(([loadedProducts, loadedSales, loadedExpenses, loadedRecurringExpenses, loadedMovements]) => {
        if (activeBusinessIdRef.current !== businessId) return;
        setProducts(loadedProducts);
        setSales(loadedSales);
        setExpenses(loadedExpenses);
        setRecurringExpenses(loadedRecurringExpenses);
        setInventoryMovements(loadedMovements);
      }).catch((error: unknown) => {
        if (activeBusinessIdRef.current !== businessId) return;
        setDataLoadError(error instanceof Error ? error.message : i18n.t('common.errorGeneric'));
      });
      const secondary = Promise.all([
        notificationRepository.listByBusiness(businessId, { limit: NOTIFICATIONS_PAGE_SIZE, offset: 0 }),
        notificationRepository.getUnreadCount(businessId),
        notificationRepository.getPreferences(businessId, role),
      ]).then(([loadedNotifications, loadedUnreadCount, loadedNotifPrefs]) => {
        if (activeBusinessIdRef.current !== businessId) return;
        setNotifications(loadedNotifications);
        setUnreadNotificationsCount(loadedUnreadCount);
        setNotificationPreferences(loadedNotifPrefs);
        setNotificationsHasMore(loadedNotifications.length >= NOTIFICATIONS_PAGE_SIZE);
        setNotificationsError(null);
      }).catch((error: unknown) => {
        if (activeBusinessIdRef.current !== businessId) return;
        setNotificationsError(error instanceof Error ? error.message : i18n.t('common.errorGeneric'));
      });
      await core;
      if (activeBusinessIdRef.current === businessId) setIsBusinessDataLoading(false);
      await secondary;
    },
    []
  );

  const hydrateSessionForUser = useCallback(
    async (user: AuthUser | null) => {
      if (!user) {
        activeUserIdRef.current = null;
        activeBusinessIdRef.current = null;
        storageService.setActiveBusiness(null);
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
        activeBusinessIdRef.current = null;
        storageService.setActiveBusiness(null);
        setCurrentBusiness(null);
        setBusinessMembership(null);
        resetBusinessOperationalState();
      }

      setIsAuthLoading(true);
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
      void hydrateSessionForUser(user);
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [hydrateSessionForUser]);

  // Selective Supabase Realtime for active business products & notifications
  useEffect(() => {
    const businessId = currentBusiness?.id;
    if (!isSupabaseConfigured || !businessId) return;

    const refreshProducts = () => {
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
        .catch(() => undefined);
    };

    const refreshNotifications = () => {
      void refreshNotificationsState(businessId);
    };

    const refreshPreferences = () => {
      const role = businessMembership?.role ?? 'employee';
      void notificationRepository
        .getPreferences(businessId, role)
        .then((prefs) => {
          if (activeBusinessIdRef.current === businessId) {
            setNotificationPreferences(prefs);
          }
        })
        .catch(() => unde…13519 tokens truncated…[navigateTo]);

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
        setAiMessages(hydratedMessages);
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
    }: {
      text?: string;
      attachments: AIAttachment[];
      preserveOnError?: boolean;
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
          conversationId: aiConversationRef.current,
        });

        if (scope !== aiScopeRef.current) return;
        if (!result.available) throw new Error(result.text);
        if (businessId) {
          applyAIActionOutcome(businessId, result);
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
        setAiMessages((prev) => [
          ...prev.map((m) =>
            m.id === userMessage.id && transcribedText && !m.text
              ? { ...m, text: transcribedText }
              : m
          ),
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
              retryPayload: { text: trimmedText, attachments },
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
    [applyAIActionOutcome, busyAIActionId, currentBusiness?.id, showFeedback]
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
      feedbackMessage,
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
      feedbackMessage,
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
