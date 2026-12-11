import type { AccountLanguage } from '../i18n/account';
import type { ThemeId } from '../theme/themes';
export type MainTab =
  | 'inicio'
  | 'ventas'
  | 'inventario'
  | 'gastos'
  | 'reportes'
  | 'oportunidades'
  | 'perfil';

export type HomeMobileTab = 'analytics' | 'ai';

export type AppRoute =
  | 'inicio'
  | 'ventas'
  | 'checkout'
  | 'sale-success'
  | 'inventario'
  | 'producto-detalle'
  | 'editar-producto'
  | 'ajustar-inventario'
  | 'gastos'
  | 'reportes'
  | 'oportunidades'
  | 'perfil'
  | 'agregar-producto'
  | 'registrar-gasto'
  | 'gasto-detalle'
  | 'editar-gasto'
  | 'notificaciones'
  | 'gastos-recurrentes';

export type PaymentMethod = 'Efectivo' | 'Transferencia' | 'Tarjeta';

export type ReportPeriod = 'hoy' | 'semana' | 'mes' | 'anio';

export type DashboardPeriod = 'hoy' | '7d' | '30d' | 'custom';

export interface CustomDateRange {
  startDate: string; // YYYY-MM-DD in business timezone
  endDate: string; // YYYY-MM-DD in business timezone
}

export interface DisplayPreferences {
  compactMode: boolean;
  showCurrencyCode: boolean;
  theme?: ThemeId;
}

export type InventoryFilter = 'all' | 'low_stock' | 'out_of_stock' | 'attention';

export type BusinessRole = 'owner' | 'admin' | 'employee';

export type OAuthProvider = 'google' | 'apple';

export type BusinessType =
  | 'ropa'
  | 'colmado'
  | 'restaurante'
  | 'tecnologia'
  | 'belleza'
  | 'ecommerce'
  | 'otro';

export type OnboardingFocusArea =
  | 'ventas'
  | 'inventario'
  | 'gastos'
  | 'reportes'
  | 'ia';

export type OnboardingInventoryChoice =
  | 'add_first_product'
  | 'import_csv'
  | 'configure_later';

export interface OnboardingDraftData {
  displayName?: string;
  businessId?: string;
  businessName?: string;
  businessType?: BusinessType;
  country?: string;
  currency?: string;
  timezone?: string;
  focusAreas?: OnboardingFocusArea[];
  inventoryChoice?: OnboardingInventoryChoice;
  selectedPlanCode?: SubscriptionPlanCode;
  selectedBillingInterval?: SubscriptionBillingInterval;
}

export interface UserProfileRecord {
  displayName: string;
  avatarUrl?: string;
  language: AccountLanguage;
  notificationPreference: boolean;
  displayPreferences: DisplayPreferences;
  onboardingStep: number;
  onboardingCompleted: boolean;
  onboardingData: OnboardingDraftData;
  firstStepsDismissed: boolean;
  firstStepsExploredAi: boolean;
  supportsOnboardingColumns: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  displayName?: string;
  avatarUrl?: string;
  emailConfirmed?: boolean;
}

export interface Business {
  taxEnabled?: boolean; taxName?: string; taxRate?: number; taxInclusive?: boolean; discountsEnabled?: boolean;
  defaultPaymentMethod?: PaymentMethod | null;
  language?: AccountLanguage;
  id: string;
  name: string;
  logoUrl?: string;
  currency: string;
  timezone: string;
  country?: string;
  businessType?: string;
  focusAreas?: OnboardingFocusArea[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessMembership {
  id: string;
  businessId: string;
  userId: string;
  role: BusinessRole;
  createdAt: string;
}

export interface TeamMemberRecord {
  id: string;
  businessId: string;
  userId: string;
  role: BusinessRole;
  displayName: string;
  email: string;
  avatarUrl?: string;
  createdAt: string;
}

export type BusinessInvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired';

export interface BusinessInvitationRecord {
  id: string;
  businessId: string;
  email: string;
  role: 'admin' | 'employee';
  status: BusinessInvitationStatus;
  invitedBy: string;
  createdAt: string;
  expiresAt: string;
  acceptedAt?: string;
}

export interface AccountDeletionEligibility {
  canDelete: boolean;
  blockedBusinesses: Array<{
    businessId: string;
    businessName: string;
    otherMembersCount: number;
  }>;
}

export interface CreateBusinessInput {
  name: string;
  currency: string;
  timezone: string;
  country?: string;
  businessType?: BusinessType | string;
  focusAreas?: OnboardingFocusArea[];
}

export interface Product {
  id: string;
  businessId?: string;
  name: string;
  price: number;
  stock: number;
  minStock: number;
  unit?: string;
  category?: string;
  imageUrl?: string;
  imageStoragePath?: string;
  barcode?: string;
  sku?: string;
  description?: string;
  costPrice?: number;
  archivedAt?: string;
  archivedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface OwnerPinStatus {
  hasPin: boolean;
  isLocked: boolean;
  retryAfterSeconds: number;
  updatedAt?: string | null;
}

export interface SetOwnerPinResult {
  ok: boolean;
  hasPin?: boolean;
  updatedAt?: string;
  code?: 'INVALID_PIN' | 'PIN_LOCKED' | 'INVALID_PIN_FORMAT';
  remainingAttempts?: number;
  retryAfterSeconds?: number;
  errorMessage?: string;
}

export interface ArchiveProductResult {
  ok: boolean;
  status?: 'archived';
  alreadyArchived?: boolean;
  productId?: string;
  archivedAt?: string;
  archivedBy?: string;
  code?: 'PIN_NOT_CONFIGURED' | 'INVALID_PIN' | 'PIN_LOCKED' | 'FORBIDDEN_OWNER_ONLY' | 'PRODUCT_NOT_FOUND';
  remainingAttempts?: number;
  retryAfterSeconds?: number;
  errorMessage?: string;
}

export interface RestoreProductResult {
  ok: boolean;
  status?: 'restored';
  alreadyActive?: boolean;
  productId?: string;
  name?: string;
  stock?: number;
  code?:
    | 'PIN_NOT_CONFIGURED'
    | 'INVALID_PIN'
    | 'PIN_LOCKED'
    | 'FORBIDDEN_OWNER_ONLY'
    | 'PRODUCT_NOT_FOUND'
    | 'DUPLICATE_ACTIVE_NAME'
    | 'DUPLICATE_ACTIVE_BARCODE';
  remainingAttempts?: number;
  retryAfterSeconds?: number;
  errorMessage?: string;
}

export interface CreateProductInput {
  id?: string;
  name: string;
  price: number;
  stock: number;
  minStock: number;
  unit?: string;
  category?: string;
  imageUrl?: string;
  imageStoragePath?: string;
  barcode?: string;
  costPrice?: number;
}

export interface UpdateProductInput {
  name: string;
  price: number;
  minStock: number;
  unit?: string;
  category?: string;
  imageUrl?: string;
  imageStoragePath?: string;
  barcode?: string;
  costPrice?: number | null;
}

export type InventoryMovementType = 'add' | 'remove';

export type InventoryMovementSource =
  | 'sale'
  | 'manual_adjustment'
  | 'purchase'
  | 'return'
  | 'ai'
  | 'import';

export type AdjustmentReason =
  | 'Compra / Reposición'
  | 'Corrección'
  | 'Producto dañado'
  | 'Uso interno'
  | 'Otro';

export interface InventoryMovement {
  id: string;
  businessId?: string;
  productId: string;
  type: InventoryMovementType;
  quantity: number;
  previousStock: number;
  newStock: number;
  reason: string;
  source: InventoryMovementSource;
  createdAt: string;
}

export interface AdjustInventoryInput {
  productId: string;
  type: InventoryMovementType;
  quantity: number;
  reason: AdjustmentReason;
  customNote?: string;
}

export interface CartItem {
  productId: string;
  name: string;
  unitPrice: number;
  unit?: string;
  imageUrl?: string;
  quantity: number;
  availableStock: number;
}

export type SaleStatus = 'completed' | 'edited' | 'voided';

export interface SaleItem {
  id?: string;
  saleId?: string;
  businessId?: string;
  productId: string;
  productName: string;
  unitPrice: number;
  unit?: string;
  quantity: number;
  lineTotal: number;
  imageUrl?: string;
}

export interface Sale {
  taxAmount?: number; taxRate?: number; taxName?: string; taxInclusive?: boolean;
  id: string;
  businessId?: string;
  saleNumber?: number;
  createdAt: string;
  updatedAt?: string;
  items: SaleItem[];
  itemCount: number;
  subtotal: number;
  discount?: number;
  total: number;
  paymentMethod: PaymentMethod;
  status?: SaleStatus;
  notes?: string;
  createdBy?: string;
  createdByName?: string;
  updatedBy?: string;
  updatedByName?: string;
  voidedAt?: string;
  voidedBy?: string;
  voidedByName?: string;
  voidReason?: string;
  externalPaymentRef?: string;
  fiscalDocumentNumber?: string;
}

export interface UpdateSaleItemInput {
  productId: string;
  quantity: number;
  unitPrice: number;
}

export interface UpdateSaleInput {
  saleId: string;
  paymentMethod: PaymentMethod;
  items: UpdateSaleItemInput[];
  discount?: number;
  notes?: string;
  reason?: string;
}

export interface SaleMutationResult {
  ok: boolean;
  sale?: Sale;
  errorMessage?: string;
}

export type SaleAuditActionType = 'created' | 'edited' | 'voided';

export interface SaleAuditLog {
  id: string;
  businessId: string;
  saleId: string;
  actionType: SaleAuditActionType;
  previousValues: Record<string, unknown> | null;
  newValues: Record<string, unknown>;
  reason?: string;
  changedBy?: string;
  changedByName?: string;
  changedAt: string;
}

export type ExpenseCategory =
  | 'compras'
  | 'servicios'
  | 'transporte'
  | 'alquiler'
  | 'nomina'
  | 'impuestos'
  | 'marketing'
  | 'otros';

export type RecurringExpenseFrequency = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
export type RecurringExpenseStatus = 'active' | 'paused' | 'cancelled' | 'completed';
export interface RecurringExpense {
 id: string; businessId: string; description: string; amount: number; category: ExpenseCategory;
 note?: string; frequency: RecurringExpenseFrequency; startDate: string; endDate?: string;
 nextRunDate: string; status: RecurringExpenseStatus; createdAt: string; updatedAt: string;
}
export interface CreateRecurringExpenseInput {
 description: string; amount: number; category: ExpenseCategory; note?: string;
 frequency: RecurringExpenseFrequency; startDate: string; endDate?: string;
}
export type UpdateRecurringExpenseInput = Partial<CreateRecurringExpenseInput> & { status?: RecurringExpenseStatus };

export interface Expense {
  id: string;
  businessId?: string;
  description: string;
  amount: number;
  category: ExpenseCategory;
  date: string; // YYYY-MM-DD local business date
  note?: string;
  receiptImageUrl?: string;
  receiptStoragePath?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface CreateExpenseInput {
  id?: string;
  description: string;
  amount: number;
  category: ExpenseCategory;
  date: string;
  note?: string;
  receiptImageUrl?: string;
  receiptStoragePath?: string;
  recurring?: CreateRecurringExpenseInput;
}

export interface UpdateExpenseInput {
  description: string;
  amount: number;
  category: ExpenseCategory;
  date: string;
  note?: string;
  receiptImageUrl?: string;
  receiptStoragePath?: string;
}

export interface PeriodFinancialSummary {
  period: ReportPeriod;
  salesTotal: number;
  expensesTotal: number;
  estimatedResult: number;
  salesCount: number;
  expensesCount: number;
  averageTicket: number;
}

export interface SalesEvolutionPoint {
  key: string;
  label: string;
  shortLabel: string;
  total: number;
  count: number;
}

export interface TopProductMetric {
  productId: string;
  productName: string;
  unitsSold: number;
  revenue: number;
}

export interface PaymentMethodBreakdown {
  method: PaymentMethod;
  total: number;
  count: number;
  percentage: number;
}

export interface AIQueryContext {
  businessId?: string;
  businessName?: string;
  currency?: string;
  periodSummaries: Record<ReportPeriod, PeriodFinancialSummary>;
  topProductsByPeriod: Record<ReportPeriod, TopProductMetric[]>;
  paymentBreakdownByPeriod: Record<ReportPeriod, PaymentMethodBreakdown[]>;
  inventory: {
    totalProducts: number;
    totalUnits: number;
    totalInventoryValue: number;
    lowStockProducts: Product[];
    outOfStockProducts: Product[];
    allProducts: Product[];
  };
  recentExpenses: Expense[];
}

export type NotificationCategory =
  | 'inventory'
  | 'sales'
  | 'finances'
  | 'team'
  | 'security'
  | 'subscription';

export type NotificationEventType =
  | 'low_stock'
  | 'out_of_stock'
  | 'inventory_adjusted'
  | 'inventory_import_completed'
  | 'inventory_import_failed'
  | 'sale_completed'
  | 'sale_voided'
  | 'sale_updated'
  | 'expense_created'
  | 'expense_updated'
  | 'expense_deleted'
  | 'team_member_joined'
  | 'team_role_changed'
  | 'team_member_removed'
  | 'security_pin_changed'
  | 'security_password_changed'
  | 'security_critical_role_change'
  | 'system'
  | 'subscription_renewal_upcoming'
  | 'subscription_payment_failed'
  | 'subscription_plan_changed'
  | 'subscription_expired';

export type NotificationAudience =
  | 'all_members'
  | 'managers'
  | 'owner_only'
  | 'recipient_only';

export type NotificationEntityType =
  | 'product'
  | 'inventory'
  | 'sale'
  | 'expense'
  | 'team'
  | 'security'
  | 'subscription';

export type ProfileSectionId =
  | 'profile'
  | 'business'
  | 'team'
  | 'billing'
  | 'security'
  | 'preferences'
  | 'help'
  | 'danger';

export interface NotificationPreferences {
  businessId: string;
  role: BusinessRole;
  inventory: boolean;
  sales: boolean;
  finances: boolean;
  team: boolean;
  security: boolean;
  subscription: boolean;
  mandatorySecurity: boolean;
  allowedCategories: NotificationCategory[];
  updatedAt?: string | null;
}

export interface UpdateNotificationPreferencesInput {
  inventory: boolean;
  sales: boolean;
  finances: boolean;
  team: boolean;
  security: boolean;
  subscription: boolean;
}

export interface AppNotification {
  id: string;
  businessId?: string;
  userId?: string;
  type: NotificationEventType;
  category: NotificationCategory;
  eventKey?: string;
  audience?: NotificationAudience;
  entityType?: NotificationEntityType;
  entityId?: string;
  isMandatory?: boolean;
  metadata?: Record<string, unknown>;
  title: string;
  description: string;
  createdAt: string;
  read: boolean;
  readAt?: string;
}

export interface ActivityFeedItem {
  id: string;
  kind: 'sale' | 'expense' | 'stock_add' | 'stock_remove' | 'product_created';
  title: string;
  subtitle: string;
  amount?: number;
  amountTone?: 'positive' | 'negative' | 'neutral';
  createdAt: string;
  targetRoute?: AppRoute;
  targetId?: string;
}

export interface UserProfile {
  id?: string;
  firstName: string;
  fullName: string;
  email: string;
  businessName: string;
  avatarUrl?: string;
  language?: AccountLanguage;
}

export interface SalesSummary {
  todayTotal: number;
  todayCount: number;
  averageTicket: number;
  percentageVsYesterday: number | null;
}

export interface CheckoutResult {
  ok: boolean;
  sale?: Sale;
  errorMessage?: string;
}

export type AttachmentType = 'image' | 'audio' | 'file';

export interface AIAttachment {
  id: string;
  type: AttachmentType;
  url?: string;
  localUrl?: string;
  mimeType: string;
  fileName: string;
  size: number;
  duration?: number;
  storagePath?: string;
  isPersisted?: boolean;
  blob?: Blob;
}

export type AIMessageStatus = 'sending' | 'sent' | 'unconnected' | 'error';

export type AIActionKind =
  | 'sale'
  | 'expense'
  | 'stock'
  | 'product'
  | 'edit_product'
  | 'archive_product'
  | 'restore_product';

export type AIActionCardStatus = 'pending' | 'confirmed' | 'cancelled' | 'expired';

export type AIMutatedDomain =
  | 'products'
  | 'sales'
  | 'expenses'
  | 'inventoryMovements'
  | 'notifications';

export interface AISummaryRow {
  label: string;
  value: string;
  emphasize?: boolean;
  beforeValue?: string;
  afterValue?: string;
}

export interface AISaleEditableItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  availableStock: number;
  unit?: string;
  imageUrl?: string;
}

export interface AIEditDiffField {
  field: string;
  label: string;
  before: string;
  after: string;
}

export type AIEditableActionData =
  | {
      kind: 'sale';
      paymentMethod: PaymentMethod;
      items: AISaleEditableItem[];
    }
  | {
      kind: 'expense';
      description: string;
      amount: number;
      category: ExpenseCategory;
      date: string;
    }
  | {
      kind: 'stock';
      productId: string;
      productName: string;
      type: 'add' | 'remove';
      quantity: number;
      reason: string;
      availableStock: number;
      unit?: string;
    }
  | {
      kind: 'product';
      name: string;
      price: number;
      stock: number;
      minStock: number;
      unit: string;
      category: string;
      barcode?: string;
      sku?: string;
      description?: string;
      costPrice?: number | null;
    }
  | {
      kind: 'edit_product';
      productId: string;
      originalName: string;
      name: string;
      price: number;
      minStock: number;
      unit?: string;
      category?: string;
      barcode?: string;
      sku?: string;
      description?: string;
      costPrice?: number | null;
      imageUrl?: string;
      changedFields?: AIEditDiffField[];
    }
  | {
      kind: 'archive_product';
      productId: string;
      productName: string;
      currentStock: number;
      unit?: string;
      price: number;
      imageUrl?: string;
      reason?: string;
      requiresOwnerPin: true;
    }
  | {
      kind: 'restore_product';
      productId: string;
      productName: string;
      currentStock: number;
      unit?: string;
      price: number;
      imageUrl?: string;
      archivedAt?: string | null;
      reason?: string;
      requiresOwnerPin: true;
    };

export interface AIPendingActionCard {
  actionId: string;
  kind: AIActionKind;
  status: AIActionCardStatus;
  title: string;
  subtitle?: string;
  summaryRows: AISummaryRow[];
  warnings?: string[];
  editableData: AIEditableActionData;
}

export interface AIQuickChoice {
  label: string;
  value: string;
  subtitle?: string;
}

export type AIImportMode =
  | 'create_only'
  | 'update_stock_delta'
  | 'set_stock_absolute'
  | 'upsert_catalog';

export interface AIImportRowPreview {
  rowIndex: number;
  name: string;
  barcode?: string | null;
  price?: number | null;
  quantity: number | null;
  matchedProductId?: string | null;
  status: string;
  errors: string[];
}

export interface AIImportJobPreview {
  id: string;
  mode: AIImportMode;
  status: 'staged' | 'confirmed' | 'cancelled' | 'expired';
  expiresAt: string;
  fileName?: string;
  summary: {
    total: number;
    valid: number;
    invalid: number;
  };
  rows: AIImportRowPreview[];
}

export interface AIImportModePrompt {
  fileName: string;
  rowCount: number;
  sampleRows: Array<{
    name: string;
    barcode?: string | null;
    price?: string | number | null;
    quantity: string | number;
  }>;
}

export interface AIMessage {
  id: string;
  role: 'user' | 'assistant';
  text?: string;
  attachments: AIAttachment[];
  products?: Product[];
  pendingAction?: AIPendingActionCard;
  needsPaymentMethod?: boolean;
  quickChoices?: AIQuickChoice[];
  importJob?: AIImportJobPreview;
  importModePrompt?: AIImportModePrompt;
  retryPayload?: {
    text?: string;
    attachments: AIAttachment[];
    insightContext?: GrowthInsightAIContext;
  };
  createdAt: string;
  status: AIMessageStatus;
}

export type VoiceRecordingState =
  | 'idle'
  | 'requesting_permission'
  | 'recording'
  | 'recorded'
  | 'uploading'
  | 'sent'
  | 'error';

export type SubscriptionPlanCode = 'starter' | 'pro' | 'business';

export type SubscriptionBillingInterval = 'monthly' | 'annual';

export type SubscriptionStatus =
  | 'inactive'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'expired'
  | 'canceled'
  | 'suspended'
  | 'legacy_migration';

export type SubscriptionFeatureKey =
  | 'products'
  | 'team_members'
  | 'ai_queries'
  | 'sales'
  | 'expenses'
  | 'inventory'
  | 'basic_reports'
  | 'advanced_reports'
  | 'bulk_import'
  | 'advanced_export'
  | 'priority_support';

export interface SubscriptionFeatureSpec {
  enabled: boolean;
  planEnabled?: boolean;
  unlimited: boolean;
  limit: number | null;
  resetPeriod: 'none' | 'monthly' | 'daily';
}

export interface SubscriptionPlan {
  id: string;
  code: SubscriptionPlanCode;
  name: string;
  description: string;
  monthlyPriceCents: number;
  annualPriceCents: number;
  annualMonthlyEquivalentCents: number;
  currency: 'USD';
  annualDiscountPercentage: number;
  trialDays: number;
  sortOrder: number;
  features: Record<SubscriptionFeatureKey, SubscriptionFeatureSpec>;
}

export interface BusinessSubscriptionSummary {
  id?: string | null;
  businessId: string;
  planId?: string | null;
  planCode: SubscriptionPlanCode | null;
  planName: string | null;
  monthlyPriceCents?: number | null;
  annualPriceCents?: number | null;
  currency?: 'USD';
  storedStatus?: SubscriptionStatus;
  status: SubscriptionStatus;
  accessMode?: 'standard' | 'legacy_migration';
  isLegacyMigration: boolean;
  isWriteAllowed: boolean;
  isReadOnly: boolean;
  billingInterval?: SubscriptionBillingInterval;
  trialStartedAt?: string | null;
  trialEndsAt?: string | null;
  trialUsed?: boolean;
  trialDaysRemaining?: number;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
  canceledAt?: string | null;
  canManageSubscription: boolean;
}

export interface SubscriptionResourceUsage {
  used: number;
  limit: number | null;
  unlimited: boolean;
  remaining: number | null;
  overLimit: boolean;
  activeMembers?: number;
  pendingInvitations?: number;
  periodStart?: string;
  periodEnd?: string;
}

export interface SubscriptionUsageSummary {
  businessId: string;
  products: SubscriptionResourceUsage;
  teamMembers: SubscriptionResourceUsage;
  aiQueries: SubscriptionResourceUsage;
}

export interface BusinessEntitlements {
  businessId: string;
  role: BusinessRole;
  canManageSubscription: boolean;
  subscription: BusinessSubscriptionSummary;
  usage: SubscriptionUsageSummary;
  features: Partial<Record<SubscriptionFeatureKey, SubscriptionFeatureSpec>>;
  isWriteAllowed: boolean;
  isReadOnly: boolean;
  isLegacyMigration: boolean;
  requiresPlanSelection: boolean;
}

export interface PlanDowngradePreview {
  targetPlanCode: SubscriptionPlanCode;
  targetPlanName: string;
  productsUsed: number;
  productsLimit: number | null;
  productsExceedLimit: boolean;
  productsExcessCount: number;
  activeMembers: number;
  occupiedSeats: number;
  teamMembersLimit: number | null;
  membersExceedLimit: boolean;
  membersToSelectCount: number;
  requiresMemberSelection: boolean;
  disabledFeatures: SubscriptionFeatureKey[];
}

export type GrowthInsightCategory =
  | 'sales'
  | 'inventory'
  | 'profitability'
  | 'expenses';

export type GrowthInsightType =
  | 'sales_growth'
  | 'pricing_margin'
  | 'low_rotation'
  | 'expense_reduction'
  | 'cross_sell_promo'
  | 'strategic_restock'
  | 'demand_trend'
  | 'loss_prevention';

export type GrowthInsightPriority = 'high' | 'medium' | 'low';

export type GrowthInsightStatus = 'active' | 'completed' | 'dismissed';

export type GrowthInsightDataSufficiency =
  | 'sufficient'
  | 'limited'
  | 'insufficient';

export interface GrowthInsight {
  id: string;
  businessId: string;
  fingerprint: string;
  category: GrowthInsightCategory;
  insightType: GrowthInsightType;
  priority: GrowthInsightPriority;
  status: GrowthInsightStatus;
  title: string;
  finding: string;
  strategy: string;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  impactAmount: number | null;
  impactLabel: string | null;
  currency: string;
  metrics: Record<string, unknown>;
  aiContextPrompt: string;
  aiEnriched: boolean;
  language: AccountLanguage;
  generatedAt: string;
  expiresAt?: string;
  completedAt?: string | null;
  dismissedAt?: string | null;
}

export interface GrowthInsightCandidate {
  fingerprint: string;
  category: GrowthInsightCategory;
  insightType: GrowthInsightType;
  priority: GrowthInsightPriority;
  title: string;
  finding: string;
  strategy: string;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  impactAmount: number | null;
  impactLabel: string | null;
  currency: string;
  metrics: Record<string, unknown>;
  aiContextPrompt: string;
}

export interface GrowthInsightsAnalysisResult {
  dataSufficiency: GrowthInsightDataSufficiency;
  dataSignature: string;
  candidates: GrowthInsightCandidate[];
  periodStart: string;
  periodEnd: string;
  stats: {
    activeProductsCount: number;
    completedSalesLast30d: number;
    expensesLast30d: number;
  };
}

export interface GrowthInsightAIContext {
  id: string;
  fingerprint: string;
  category: GrowthInsightCategory;
  insightType: GrowthInsightType;
  priority: GrowthInsightPriority;
  status: GrowthInsightStatus;
  title: string;
  finding: string;
  strategy: string;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  impactAmount: number | null;
  impactLabel: string | null;
  currency: string;
  metrics: Record<string, unknown>;
}


