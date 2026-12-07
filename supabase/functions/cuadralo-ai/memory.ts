// Hybrid persistent conversational memory, progressive rolling summary, selective recall & native multi-turn builder (H2, H10, FASE 4)
import type { SupportedLang } from './i18n.ts';

export interface ProductMemoryRef {
  id: string;
  name: string;
  sku?: string | null;
  barcode?: string | null;
  archived?: boolean;
  lastSeenAt: string;
}

export interface ConsultedPriceRef {
  productId: string;
  productName: string;
  price: number;
  currency: string;
  observedAt: string;
}

export interface PeriodMemoryRef {
  label: string;
  start: string;
  end: string;
  observedAt: string;
}

export interface ComparisonMemoryRef {
  currentLabel: string;
  currentStart: string;
  currentEnd: string;
  previousLabel: string;
  previousStart: string;
  previousEnd: string;
  observedAt: string;
}

export interface ActiveFiltersMemory {
  category?: string | null;
  stockFilter?: string | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  search?: string | null;
  updatedAt: string;
}

export interface ResultSnapshotMemory {
  topic: QueryTopicMemory;
  label: string;
  summary: string;
  period?: { start: string; end: string } | null;
  observedAt: string;
  requiresManagerRole?: boolean;
}

export interface UserCorrectionMemory {
  field: string;
  from?: string | null;
  to: string;
  at: string;
}

export interface ActiveOperationMemory {
  actionId: string;
  kind: string;
  paymentMethod?: string | null;
  itemSummary?: string | null;
  updatedAt: string;
}

export interface PendingImportMemory {
  fileName: string;
  sourceHash: string;
  rows: Array<{
    name: string;
    barcode?: string | null;
    price?: string | number | null;
    quantity: string | number;
  }>;
  jobId?: string | null;
  mode?: 'create_only' | 'update_stock_delta' | 'set_stock_absolute' | 'upsert_catalog' | null;
  updatedAt: string;
}

export interface PendingDraftMemory {
  kind: string;
  fields: Record<string, unknown>;
  missingFields: string[];
  updatedAt: string;
}

export interface ToolResultMemory {
  tool: string;
  summary: string;
  at: string;
}

export type QueryTopicMemory =
  | 'inventory_summary'
  | 'inventory_list'
  | 'inventory_alerts'
  | 'product_lookup'
  | 'business_metrics'
  | 'period_comparison'
  | 'sales_history'
  | 'expenses'
  | 'notifications'
  | 'inventory_movements';

export interface ConversationMemory {
  version: 2 | 3;
  activeProduct: ProductMemoryRef | null;
  lastArchivedProduct: ProductMemoryRef | null;
  recentProducts: ProductMemoryRef[];
  lastListedProducts: ProductMemoryRef[];
  lastConsultedPrices: ConsultedPriceRef[];
  currentIntent: string | null;
  activeTopic: string | null;
  lastQueryTopic: QueryTopicMemory | null;
  lastPeriod: PeriodMemoryRef | null;
  previousPeriod: PeriodMemoryRef | null;
  lastComparison: ComparisonMemoryRef | null;
  lastFilters: ActiveFiltersMemory | null;
  lastResultSnapshots: ResultSnapshotMemory[];
  userCorrections: UserCorrectionMemory[];
  pendingQuestions: string[];
  activeOperation: ActiveOperationMemory | null;
  lastAssistantQuestion: string | null;
  pendingDraft: PendingDraftMemory | null;
  pendingImport: PendingImportMemory | null;
  lastTools: ToolResultMemory[];
  conversationSummary: string | null;
  summarizedUpToMessageId: number | null;
  totalTurns: number;
  preferredLanguage: SupportedLang | null;
  updatedAt: string;
}

const VALID_QUERY_TOPICS = new Set<QueryTopicMemory>([
  'inventory_summary',
  'inventory_list',
  'inventory_alerts',
  'product_lookup',
  'business_metrics',
  'period_comparison',
  'sales_history',
  'expenses',
  'notifications',
  'inventory_movements',
]);

const MANAGER_ONLY_TOPICS = new Set<QueryTopicMemory>([
  'business_metrics',
  'period_comparison',
  'sales_history',
  'expenses',
]);

const MANAGER_ONLY_TOOLS = new Set([
  'get_business_metrics',
  'compare_periods',
  'get_sales_history',
  'get_expenses',
  'stage_expense',
  'stage_stock',
  'stage_product',
  'stage_product_update',
  'stage_bulk_import',
  'list_archived_products',
  'stage_archive_product',
  'stage_restore_product',
]);

export function createEmptyMemory(): ConversationMemory {
  return {
    version: 3,
    activeProduct: null,
    lastArchivedProduct: null,
    recentProducts: [],
    lastListedProducts: [],
    lastConsultedPrices: [],
    currentIntent: null,
    activeTopic: null,
    lastQueryTopic: null,
    lastPeriod: null,
    previousPeriod: null,
    lastComparison: null,
    lastFilters: null,
    lastResultSnapshots: [],
    userCorrections: [],
    pendingQuestions: [],
    activeOperation: null,
    lastAssistantQuestion: null,
    pendingDraft: null,
    pendingImport: null,
    lastTools: [],
    conversationSummary: null,
    summarizedUpToMessageId: null,
    totalTurns: 0,
    preferredLanguage: null,
    updatedAt: new Date().toISOString(),
  };
}

export function parseConversationMemory(raw: unknown): ConversationMemory {
  const base = createEmptyMemory();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const obj = raw as Record<string, unknown>;

  const parseRef = (v: unknown): ProductMemoryRef | null => {
    if (!v || typeof v !== 'object') return null;
    const r = v as Record<string, unknown>;
    if (typeof r.id !== 'string' || !r.id || typeof r.name !== 'string' || !r.name) return null;
    return {
      id: r.id,
      name: r.name,
      sku: typeof r.sku === 'string' ? r.sku : null,
      barcode: typeof r.barcode === 'string' ? r.barcode : null,
      archived: Boolean(r.archived),
      lastSeenAt: typeof r.lastSeenAt === 'string' ? r.lastSeenAt : base.updatedAt,
    };
  };

  const parsePeriod = (v: unknown): PeriodMemoryRef | null => {
    if (!v || typeof v !== 'object') return null;
    const r = v as Record<string, unknown>;
    if (typeof r.start !== 'string' || typeof r.end !== 'string') return null;
    return {
      label: typeof r.label === 'string' && r.label.trim() ? r.label.trim().slice(0, 80) : `${r.start}..${r.end}`,
      start: r.start.slice(0, 10),
      end: r.end.slice(0, 10),
      observedAt: typeof r.observedAt === 'string' ? r.observedAt : base.updatedAt,
    };
  };

  const parseComparison = (v: unknown): ComparisonMemoryRef | null => {
    if (!v || typeof v !== 'object') return null;
    const r = v as Record<string, unknown>;
    if (
      typeof r.currentStart !== 'string' ||
      typeof r.currentEnd !== 'string' ||
      typeof r.previousStart !== 'string' ||
      typeof r.previousEnd !== 'string'
    ) {
      return null;
    }
    return {
      currentLabel: typeof r.currentLabel === 'string' ? r.currentLabel.slice(0, 80) : `${r.currentStart}..${r.currentEnd}`,
      currentStart: r.currentStart.slice(0, 10),
      currentEnd: r.currentEnd.slice(0, 10),
      previousLabel: typeof r.previousLabel === 'string' ? r.previousLabel.slice(0, 80) : `${r.previousStart}..${r.previousEnd}`,
      previousStart: r.previousStart.slice(0, 10),
      previousEnd: r.previousEnd.slice(0, 10),
      observedAt: typeof r.observedAt === 'string' ? r.observedAt : base.updatedAt,
    };
  };

  const activeProduct = parseRef(obj.activeProduct);
  const lastArchivedProduct = parseRef(obj.lastArchivedProduct);
  const recentProducts = Array.isArray(obj.recentProducts)
    ? obj.recentProducts.map(parseRef).filter((x): x is ProductMemoryRef => Boolean(x)).slice(0, 16)
    : [];
  const lastListedProducts = Array.isArray(obj.lastListedProducts)
    ? obj.lastListedProducts
        .map(parseRef)
        .filter((x): x is ProductMemoryRef => Boolean(x))
        .slice(0, 16)
    : [];

  const lastConsultedPrices: ConsultedPriceRef[] = Array.isArray(obj.lastConsultedPrices)
    ? obj.lastConsultedPrices
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((x) => ({
          productId: String(x.productId || ''),
          productName: String(x.productName || ''),
          price: Number(x.price ?? 0),
          currency: String(x.currency || 'DOP'),
          observedAt: typeof x.observedAt === 'string' ? x.observedAt : base.updatedAt,
        }))
        .filter((x) => x.productId && x.productName && Number.isFinite(x.price))
        .slice(0, 10)
    : [];

  const pendingDraft =
    obj.pendingDraft && typeof obj.pendingDraft === 'object' && !Array.isArray(obj.pendingDraft)
      ? {
          kind: String((obj.pendingDraft as Record<string, unknown>).kind || ''),
          fields:
            ((obj.pendingDraft as Record<string, unknown>).fields as Record<string, unknown>) || {},
          missingFields: Array.isArray((obj.pendingDraft as Record<string, unknown>).missingFields)
            ? ((obj.pendingDraft as Record<string, unknown>).missingFields as unknown[]).map(String)
            : [],
          updatedAt: String(
            (obj.pendingDraft as Record<string, unknown>).updatedAt || base.updatedAt
          ),
        }
      : null;

  const pendingImport =
    obj.pendingImport &&
    typeof obj.pendingImport === 'object' &&
    !Array.isArray(obj.pendingImport) &&
    Array.isArray((obj.pendingImport as Record<string, unknown>).rows)
      ? (obj.pendingImport as PendingImportMemory)
      : null;

  const lastTools = Array.isArray(obj.lastTools)
    ? obj.lastTools
        .filter((t): t is ToolResultMemory => Boolean(t && typeof t === 'object'))
        .slice(0, 8)
    : [];

  const lastFilters =
    obj.lastFilters && typeof obj.lastFilters === 'object' && !Array.isArray(obj.lastFilters)
      ? {
          category:
            typeof (obj.lastFilters as Record<string, unknown>).category === 'string'
              ? String((obj.lastFilters as Record<string, unknown>).category)
              : null,
          stockFilter:
            typeof (obj.lastFilters as Record<string, unknown>).stockFilter === 'string'
              ? String((obj.lastFilters as Record<string, unknown>).stockFilter)
              : null,
          minPrice:
            typeof (obj.lastFilters as Record<string, unknown>).minPrice === 'number'
              ? Number((obj.lastFilters as Record<string, unknown>).minPrice)
              : null,
          maxPrice:
            typeof (obj.lastFilters as Record<string, unknown>).maxPrice === 'number'
              ? Number((obj.lastFilters as Record<string, unknown>).maxPrice)
              : null,
          search:
            typeof (obj.lastFilters as Record<string, unknown>).search === 'string'
              ? String((obj.lastFilters as Record<string, unknown>).search)
              : null,
          updatedAt:
            typeof (obj.lastFilters as Record<string, unknown>).updatedAt === 'string'
              ? String((obj.lastFilters as Record<string, unknown>).updatedAt)
              : base.updatedAt,
        }
      : null;

  const lastResultSnapshots: ResultSnapshotMemory[] = Array.isArray(obj.lastResultSnapshots)
    ? obj.lastResultSnapshots
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .filter(
          (s) =>
            typeof s.topic === 'string' &&
            VALID_QUERY_TOPICS.has(s.topic as QueryTopicMemory) &&
            typeof s.summary === 'string'
        )
        .map((s) => ({
          topic: s.topic as QueryTopicMemory,
          label: typeof s.label === 'string' ? s.label.slice(0, 80) : String(s.topic),
          summary: String(s.summary).slice(0, 260),
          period:
            s.period &&
            typeof s.period === 'object' &&
            typeof (s.period as Record<string, unknown>).start === 'string' &&
            typeof (s.period as Record<string, unknown>).end === 'string'
              ? {
                  start: String((s.period as Record<string, unknown>).start).slice(0, 10),
                  end: String((s.period as Record<string, unknown>).end).slice(0, 10),
                }
              : null,
          observedAt: typeof s.observedAt === 'string' ? s.observedAt : base.updatedAt,
          requiresManagerRole: Boolean(
            s.requiresManagerRole ?? MANAGER_ONLY_TOPICS.has(s.topic as QueryTopicMemory)
          ),
        }))
        .slice(0, 6)
    : [];

  const userCorrections: UserCorrectionMemory[] = Array.isArray(obj.userCorrections)
    ? obj.userCorrections
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .filter((c) => typeof c.field === 'string' && typeof c.to === 'string')
        .map((c) => ({
          field: String(c.field).slice(0, 60),
          from: typeof c.from === 'string' ? c.from.slice(0, 80) : null,
          to: String(c.to).slice(0, 80),
          at: typeof c.at === 'string' ? c.at : base.updatedAt,
        }))
        .slice(0, 8)
    : [];

  const pendingQuestions: string[] = Array.isArray(obj.pendingQuestions)
    ? obj.pendingQuestions
        .map((q) => String(q || '').trim())
        .filter(Boolean)
        .map((q) => q.slice(0, 200))
        .slice(0, 3)
    : [];

  const activeOperation: ActiveOperationMemory | null =
    obj.activeOperation &&
    typeof obj.activeOperation === 'object' &&
    typeof (obj.activeOperation as Record<string, unknown>).actionId === 'string' &&
    typeof (obj.activeOperation as Record<string, unknown>).kind === 'string'
      ? {
          actionId: String((obj.activeOperation as Record<string, unknown>).actionId),
          kind: String((obj.activeOperation as Record<string, unknown>).kind),
          paymentMethod:
            typeof (obj.activeOperation as Record<string, unknown>).paymentMethod === 'string'
              ? String((obj.activeOperation as Record<string, unknown>).paymentMethod)
              : null,
          itemSummary:
            typeof (obj.activeOperation as Record<string, unknown>).itemSummary === 'string'
              ? String((obj.activeOperation as Record<string, unknown>).itemSummary).slice(0, 180)
              : null,
          updatedAt:
            typeof (obj.activeOperation as Record<string, unknown>).updatedAt === 'string'
              ? String((obj.activeOperation as Record<string, unknown>).updatedAt)
              : base.updatedAt,
        }
      : null;

  const rawTopic = typeof obj.lastQueryTopic === 'string' ? obj.lastQueryTopic : null;
  const lastQueryTopic =
    rawTopic && VALID_QUERY_TOPICS.has(rawTopic as QueryTopicMemory)
      ? (rawTopic as QueryTopicMemory)
      : null;

  return {
    version: 3,
    activeProduct,
    lastArchivedProduct,
    recentProducts,
    lastListedProducts,
    lastConsultedPrices,
    currentIntent: typeof obj.currentIntent === 'string' ? obj.currentIntent : null,
    activeTopic: typeof obj.activeTopic === 'string' ? obj.activeTopic.slice(0, 80) : null,
    lastQueryTopic,
    lastPeriod: parsePeriod(obj.lastPeriod),
    previousPeriod: parsePeriod(obj.previousPeriod),
    lastComparison: parseComparison(obj.lastComparison),
    lastFilters,
    lastResultSnapshots,
    userCorrections,
    pendingQuestions,
    activeOperation,
    lastAssistantQuestion:
      typeof obj.lastAssistantQuestion === 'string' && obj.lastAssistantQuestion.trim()
        ? obj.lastAssistantQuestion.trim().slice(0, 260)
        : null,
    pendingDraft: pendingDraft?.kind ? pendingDraft : null,
    pendingImport,
    lastTools,
    conversationSummary:
      typeof obj.conversationSummary === 'string' && obj.conversationSummary.trim()
        ? obj.conversationSummary.trim().slice(0, 1200)
        : null,
    summarizedUpToMessageId:
      typeof obj.summarizedUpToMessageId === 'number' && Number.isFinite(obj.summarizedUpToMessageId)
        ? Math.floor(obj.summarizedUpToMessageId)
        : null,
    totalTurns:
      typeof obj.totalTurns === 'number' && Number.isFinite(obj.totalTurns) && obj.totalTurns >= 0
        ? Math.floor(obj.totalTurns)
        : 0,
    preferredLanguage:
      typeof obj.preferredLanguage === 'string' ? (obj.preferredLanguage as SupportedLang) : null,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : base.updatedAt,
  };
}

/**
 * Runtime defense-in-depth RBAC memory sanitizer (FASE 4).
 * Ensures a downgraded employee can NEVER extract confidential financial summaries,
 * metrics snapshots, periods, comparisons, or archived products from conversation memory.
 */
export function sanitizeMemoryForRole(
  memory: ConversationMemory,
  role: 'owner' | 'admin' | 'employee'
): ConversationMemory {
  if (role === 'owner') return memory;

  if (role === 'admin') {
    return {
      ...memory,
      lastArchivedProduct: null,
      activeProduct: memory.activeProduct?.archived ? null : memory.activeProduct,
      recentProducts: memory.recentProducts.filter((p) => !p.archived),
      lastListedProducts: memory.lastListedProducts.filter((p) => !p.archived),
      activeOperation:
        memory.activeOperation &&
        (memory.activeOperation.kind === 'archive_product' ||
          memory.activeOperation.kind === 'restore_product')
          ? null
          : memory.activeOperation,
    };
  }

  // role === 'employee'
  const safeSnapshots = memory.lastResultSnapshots.filter(
    (s) => !s.requiresManagerRole && !MANAGER_ONLY_TOPICS.has(s.topic)
  );
  const safeTools = memory.lastTools.filter((t) => !MANAGER_ONLY_TOOLS.has(t.tool));
  const safeTopic =
    memory.lastQueryTopic && MANAGER_ONLY_TOPICS.has(memory.lastQueryTopic)
      ? null
      : memory.lastQueryTopic;

  return {
    ...memory,
    lastArchivedProduct: null,
    activeProduct: memory.activeProduct?.archived ? null : memory.activeProduct,
    recentProducts: memory.recentProducts.filter((p) => !p.archived),
    lastListedProducts: memory.lastListedProducts.filter((p) => !p.archived),
    lastQueryTopic: safeTopic,
    activeTopic:
      memory.activeTopic &&
      /(?:metric|finance|expense|profit|margin|cost|comparison|revenue)/i.test(memory.activeTopic)
        ? null
        : memory.activeTopic,
    lastPeriod: null,
    previousPeriod: null,
    lastComparison: null,
    lastResultSnapshots: safeSnapshots,
    lastTools: safeTools,
    pendingImport: null,
    pendingDraft:
      memory.pendingDraft && memory.pendingDraft.kind === 'sale' ? memory.pendingDraft : null,
    activeOperation:
      memory.activeOperation && memory.activeOperation.kind === 'sale'
        ? memory.activeOperation
        : null,
    // Rolling summary may contain historical financial numbers from prior manager role; scrub on employee role
    conversationSummary: null,
  };
}

export function mergeConversationMemory(
  prev: ConversationMemory,
  patch: {
    activeProduct?: ProductMemoryRef | null;
    lastArchivedProduct?: ProductMemoryRef | null;
    addProducts?: Array<{
      id: string;
      name: string;
      sku?: string | null;
      barcode?: string | null;
      archived?: boolean;
    }>;
    lastListedProducts?: Array<{
      id: string;
      name: string;
      sku?: string | null;
      barcode?: string | null;
      archived?: boolean;
    }> | null;
    addConsultedPrices?: Array<{
      productId: string;
      productName: string;
      price: number;
      currency: string;
    }>;
    currentIntent?: string | null;
    activeTopic?: string | null;
    lastQueryTopic?: QueryTopicMemory | null;
    lastPeriod?: Omit<PeriodMemoryRef, 'observedAt'> | null;
    lastComparison?: Omit<ComparisonMemoryRef, 'observedAt'> | null;
    lastFilters?: Omit<ActiveFiltersMemory, 'updatedAt'> | null;
    addResultSnapshot?: Omit<ResultSnapshotMemory, 'observedAt'>;
    addCorrection?: Omit<UserCorrectionMemory, 'at'>;
    pendingQuestions?: string[] | null;
    activeOperation?: Omit<ActiveOperationMemory, 'updatedAt'> | null;
    lastAssistantQuestion?: string | null;
    pendingDraft?: PendingDraftMemory | null;
    pendingImport?: PendingImportMemory | null;
    addTool?: { tool: string; summary: string };
    conversationSummary?: string | null;
    summarizedUpToMessageId?: number | null;
    incrementTurns?: boolean;
    preferredLanguage?: SupportedLang | null;
  }
): ConversationMemory {
  const now = new Date().toISOString();
  const nextRecent: ProductMemoryRef[] = [...prev.recentProducts];

  const toRef = (p: {
    id: string;
    name: string;
    sku?: string | null;
    barcode?: string | null;
    archived?: boolean;
  }): ProductMemoryRef => ({
    id: p.id,
    name: p.name,
    sku: p.sku ?? null,
    barcode: p.barcode ?? null,
    archived: Boolean(p.archived),
    lastSeenAt: now,
  });

  const upsertRecent = (p: {
    id: string;
    name: string;
    sku?: string | null;
    barcode?: string | null;
    archived?: boolean;
  }) => {
    const idx = nextRecent.findIndex((x) => x.id === p.id);
    const ref = toRef(p);
    if (idx >= 0) nextRecent.splice(idx, 1);
    nextRecent.unshift(ref);
  };

  if (patch.addProducts && patch.addProducts.length > 0) {
    for (let i = patch.addProducts.length - 1; i >= 0; i--) {
      const p = patch.addProducts[i];
      if (p?.id && p?.name) upsertRecent(p);
    }
  }
  if (patch.activeProduct) {
    upsertRecent(patch.activeProduct);
  }
  if (patch.lastArchivedProduct) {
    upsertRecent({ ...patch.lastArchivedProduct, archived: true });
  }

  let activeProduct =
    patch.activeProduct !== undefined ? patch.activeProduct : prev.activeProduct;
  if (!activeProduct && patch.addProducts && patch.addProducts.length === 1) {
    activeProduct = toRef(patch.addProducts[0]);
  }

  let lastArchivedProduct =
    patch.lastArchivedProduct !== undefined
      ? patch.lastArchivedProduct
      : prev.lastArchivedProduct;
  if (patch.lastArchivedProduct === undefined && activeProduct) {
    if (activeProduct.archived) {
      lastArchivedProduct = { ...activeProduct, archived: true };
    } else if (lastArchivedProduct && lastArchivedProduct.id === activeProduct.id) {
      lastArchivedProduct = null;
    }
  }

  const lastListedProducts: ProductMemoryRef[] =
    patch.lastListedProducts === null
      ? []
      : Array.isArray(patch.lastListedProducts)
        ? patch.lastListedProducts
            .filter((p) => Boolean(p?.id && p?.name))
            .slice(0, 16)
            .map(toRef)
        : prev.lastListedProducts;

  const nextPrices = [...prev.lastConsultedPrices];
  if (patch.addConsultedPrices && patch.addConsultedPrices.length > 0) {
    for (const cp of patch.addConsultedPrices) {
      if (!cp.productId || !cp.productName || !Number.isFinite(cp.price)) continue;
      const idx = nextPrices.findIndex((x) => x.productId === cp.productId);
      if (idx >= 0) nextPrices.splice(idx, 1);
      nextPrices.unshift({ ...cp, observedAt: now });
    }
  }

  // Shift lastPeriod -> previousPeriod when a new distinct period is queried ("¿cómo va hoy?" -> "¿y ayer?" -> "compáralos")
  let nextLastPeriod = prev.lastPeriod;
  let nextPrevPeriod = prev.previousPeriod;
  if (patch.lastPeriod === null) {
    nextLastPeriod = null;
  } else if (patch.lastPeriod) {
    const incoming: PeriodMemoryRef = { ...patch.lastPeriod, observedAt: now };
    if (
      prev.lastPeriod &&
      (prev.lastPeriod.start !== incoming.start || prev.lastPeriod.end !== incoming.end)
    ) {
      nextPrevPeriod = prev.lastPeriod;
    }
    nextLastPeriod = incoming;
  }

  const nextComparison: ComparisonMemoryRef | null =
    patch.lastComparison === null
      ? null
      : patch.lastComparison
        ? { ...patch.lastComparison, observedAt: now }
        : prev.lastComparison;

  const nextFilters: ActiveFiltersMemory | null =
    patch.lastFilters === null
      ? null
      : patch.lastFilters
        ? { ...patch.lastFilters, updatedAt: now }
        : prev.lastFilters;

  const nextSnapshots = [...prev.lastResultSnapshots];
  if (patch.addResultSnapshot) {
    const snap: ResultSnapshotMemory = {
      ...patch.addResultSnapshot,
      summary: patch.addResultSnapshot.summary.slice(0, 260),
      observedAt: now,
      requiresManagerRole:
        patch.addResultSnapshot.requiresManagerRole ??
        MANAGER_ONLY_TOPICS.has(patch.addResultSnapshot.topic),
    };
    const existingIdx = nextSnapshots.findIndex(
      (s) =>
        s.topic === snap.topic &&
        (s.period?.start ?? '') === (snap.period?.start ?? '') &&
        (s.period?.end ?? '') === (snap.period?.end ?? '')
    );
    if (existingIdx >= 0) nextSnapshots.splice(existingIdx, 1);
    nextSnapshots.unshift(snap);
  }

  const nextCorrections = [...prev.userCorrections];
  if (patch.addCorrection) {
    nextCorrections.unshift({
      field: patch.addCorrection.field.slice(0, 60),
      from: patch.addCorrection.from ? patch.addCorrection.from.slice(0, 80) : null,
      to: patch.addCorrection.to.slice(0, 80),
      at: now,
    });
  }

  const lastTools = [...prev.lastTools];
  if (patch.addTool) {
    lastTools.unshift({
      tool: patch.addTool.tool,
      summary: patch.addTool.summary.slice(0, 240),
      at: now,
    });
  }

  const nextPendingQuestions =
    patch.pendingQuestions === null
      ? []
      : Array.isArray(patch.pendingQuestions)
        ? patch.pendingQuestions.map((q) => q.trim().slice(0, 200)).filter(Boolean).slice(0, 3)
        : prev.pendingQuestions;

  const nextActiveOperation: ActiveOperationMemory | null =
    patch.activeOperation === null
      ? null
      : patch.activeOperation
        ? { ...patch.activeOperation, updatedAt: now }
        : prev.activeOperation;

  return {
    version: 3,
    activeProduct,
    lastArchivedProduct,
    recentProducts: nextRecent.slice(0, 16),
    lastListedProducts,
    lastConsultedPrices: nextPrices.slice(0, 10),
    currentIntent:
      patch.currentIntent !== undefined ? patch.currentIntent : prev.currentIntent,
    activeTopic: patch.activeTopic !== undefined ? patch.activeTopic : prev.activeTopic,
    lastQueryTopic:
      patch.lastQueryTopic !== undefined ? patch.lastQueryTopic : prev.lastQueryTopic,
    lastPeriod: nextLastPeriod,
    previousPeriod: nextPrevPeriod,
    lastComparison: nextComparison,
    lastFilters: nextFilters,
    lastResultSnapshots: nextSnapshots.slice(0, 6),
    userCorrections: nextCorrections.slice(0, 8),
    pendingQuestions: nextPendingQuestions,
    activeOperation: nextActiveOperation,
    lastAssistantQuestion:
      patch.lastAssistantQuestion !== undefined
        ? patch.lastAssistantQuestion
          ? patch.lastAssistantQuestion.trim().slice(0, 260)
          : null
        : prev.lastAssistantQuestion,
    pendingDraft:
      patch.pendingDraft !== undefined ? patch.pendingDraft : prev.pendingDraft,
    pendingImport:
      patch.pendingImport !== undefined ? patch.pendingImport : prev.pendingImport,
    lastTools: lastTools.slice(0, 8),
    conversationSummary:
      patch.conversationSummary !== undefined
        ? patch.conversationSummary
          ? patch.conversationSummary.trim().slice(0, 1200)
          : null
        : prev.conversationSummary,
    summarizedUpToMessageId:
      patch.summarizedUpToMessageId !== undefined
        ? patch.summarizedUpToMessageId
        : prev.summarizedUpToMessageId,
    totalTurns: prev.totalTurns + (patch.incrementTurns ? 1 : 0),
    preferredLanguage:
      patch.preferredLanguage !== undefined
        ? patch.preferredLanguage
        : prev.preferredLanguage,
    updatedAt: now,
  };
}

/**
 * Progressive deterministic rolling summary for long conversations (20, 50+ turns).
 * Compacts turns older than the active recent window into bounded key facts so the
 * assistant never loses continuity even after 50+ turns, without extra LLM calls or token bloat.
 */
export function buildProgressiveConversationSummary(params: {
  existingSummary: string | null;
  olderTurns: Array<{ id?: number; role: 'user' | 'assistant'; content: string }>;
  memory: ConversationMemory;
  maxLength?: number;
}): { summary: string | null; summarizedUpToMessageId: number | null } {
  const maxLen = params.maxLength ?? 1100;
  if (params.olderTurns.length === 0) {
    return {
      summary: params.existingSummary,
      summarizedUpToMessageId: params.memory.summarizedUpToMessageId,
    };
  }

  const lines: string[] = [];
  if (params.existingSummary) {
    lines.push(
      ...params.existingSummary
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
    );
  }

  let maxMsgId = params.memory.summarizedUpToMessageId ?? 0;

  for (let i = 0; i < params.olderTurns.length; i++) {
    const turn = params.olderTurns[i];
    if (typeof turn.id === 'number' && turn.id > maxMsgId) {
      maxMsgId = turn.id;
    }
    if (
      typeof turn.id === 'number' &&
      params.memory.summarizedUpToMessageId !== null &&
      turn.id <= params.memory.summarizedUpToMessageId
    ) {
      continue;
    }

    const clean = String(turn.content || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean || clean.length < 3) continue;

    if (turn.role === 'user') {
      const nextAssistant =
        params.olderTurns[i + 1]?.role === 'assistant'
          ? String(params.olderTurns[i + 1].content || '')
              .replace(/\s+/g, ' ')
              .trim()
          : '';
      const compactPair = nextAssistant
        ? `U: ${clean.slice(0, 110)} -> A: ${nextAssistant.slice(0, 120)}`
        : `U: ${clean.slice(0, 130)}`;
      if (!lines.includes(compactPair)) {
        lines.push(compactPair);
      }
      if (nextAssistant) i++;
    }
  }

  // Keep most recent high-signal summary lines within budget, always anchoring earliest topic line if > 10 lines
  let compacted = lines;
  if (compacted.length > 10) {
    compacted = [compacted[0], ...compacted.slice(-9)];
  }
  let joined = compacted.join('\n');
  while (joined.length > maxLen && compacted.length > 2) {
    compacted.splice(1, 1);
    joined = compacted.join('\n');
  }

  return {
    summary: joined.trim().slice(0, maxLen) || null,
    summarizedUpToMessageId: maxMsgId > 0 ? maxMsgId : params.memory.summarizedUpToMessageId,
  };
}

/**
 * Selective retrieval over older messages beyond the recent window when the current
 * user message mentions an entity, product, or keyword discussed 20–50 turns ago.
 */
export function retrieveRelevantHistoryExcerpts(params: {
  olderHistory: Array<{ role: 'user' | 'assistant'; content: string; isAudioOnly?: boolean }>;
  currentUserMessage: string;
  maxExcerpts?: number;
}): Array<{ role: 'user' | 'assistant'; content: string }> {
  const maxExcerpts = params.maxExcerpts ?? 4;
  if (!params.olderHistory.length) return [];

  const stopWords = new Set([
    'para', 'como', 'esto', 'esta', 'esos', 'esas', 'pero', 'solo', 'todo', 'toda',
    'todos', 'todas', 'tengo', 'tiene', 'dime', 'dame', 'sobre', 'hace', 'ayer', 'hoy',
    'from', 'that', 'this', 'with', 'what', 'have', 'much', 'many', 'more', 'just',
    'about', 'show', 'tell', 'them', 'they', 'when', 'where', 'which', 'into', 'your',
  ]);

  const tokens = params.currentUserMessage
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !stopWords.has(w));

  if (tokens.length === 0) return [];

  const scored: Array<{ idx: number; score: number }> = [];
  for (let i = 0; i < params.olderHistory.length; i++) {
    const h = params.olderHistory[i];
    const norm = String(h.content || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    let score = 0;
    for (const tok of tokens) {
      if (norm.includes(tok)) score += 2;
    }
    if (score > 0) {
      scored.push({ idx: i, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.idx - a.idx);
  const pickedIndices = new Set<number>();
  for (const s of scored) {
    if (pickedIndices.size >= maxExcerpts) break;
    pickedIndices.add(s.idx);
    // Include adjacent assistant reply if matched a user turn
    if (
      params.olderHistory[s.idx].role === 'user' &&
      s.idx + 1 < params.olderHistory.length &&
      params.olderHistory[s.idx + 1].role === 'assistant' &&
      pickedIndices.size < maxExcerpts
    ) {
      pickedIndices.add(s.idx + 1);
    }
  }

  return Array.from(pickedIndices)
    .sort((a, b) => a - b)
    .map((idx) => ({
      role: params.olderHistory[idx].role,
      content: String(params.olderHistory[idx].content || '').slice(0, 320),
    }));
}

// Detect anaphoric & ordinal references across all 8 languages
const ANAPHORA_PATTERNS: RegExp[] = [
  // Spanish
  /\b(ese|esa|eso|esos|esas|este|esta|estos|estas|aquel|aquella|el\s+mismo|la\s+misma|los\s+mismos|(?:el|la|al|del)\s+anterior|(?:el|la|al|del)\s+de\s+arriba|(?:el|la|al|del)\s+[uú]ltim[oa]|(?:el|la|al|del)\s+primer[oa]|(?:el|la|al|del)\s+segund[oa]|(?:el|la|al|del)\s+tercer[oa]|el\s+que\s+te\s+mencion[eé]|los\s+que\s+mencionaste|los\s+dem[aá]s|los\s+que\s+quedan|el\s+que\s+vimos|de\s+ese|de\s+esos|de\s+ellos|en\s+ellos|a\s+ese|con\s+ese|ese\s+producto|ese\s+mismo)\b/i,
  /^\s*(el\s+|la\s+)?(primero|primera|segundo|segunda|tercero|tercera|[uú]ltimo|[uú]ltima)\b/i,
  /(?:el|la)?\s*(?:producto|art[ií]culo)?\s*que\s+(?:acabo|acabamos)\s+de\s+(?:archivar|eliminar|crear|agregar|editar|actualizar)/i,
  /\b(?:reci[eé]n\s+archivado|que\s+archiv[eé]|que\s+se\s+archiv[oó]|archivado\s+(?:antes|recientemente)|el\s+[uú]ltimo\s+(?:producto\s+)?archivado)\b/i,
  /\b(c[aá]mbiale|ponle|s[uú]bele|b[aá]jale|agr[eé]gale|qu[ií]tale|desc[uú]entale|elim[ií]nalo|arch[ií]valo|rest[aá]uralo|recup[eé]ralo|desarch[ií]valo|v[eé]ndelo|actual[ií]zalo)\b/i,
  /^\s*[¿?]?\s*(y\s+)?(cu[aá]nto\s+(cuesta|vale|hay|quedan|tenemos|tiene|dinero\s+tengo\s+invertido\s+en\s+ellos)|cu[aá]ntos\s+quedan|qu[eé]\s+(precio|stock|categor[ií]a)\s+tiene|agrega\s+\d+\s+m[aá]s|a[ñn]ade\s+\d+\s+m[aá]s|quita\s+\d+|mejor\s+pon(lo|le)?\s+)/i,
  // English
  /\b(that\s+one|this\s+one|those\s+ones|the\s+one\s+above|the\s+last\s+one|the\s+rest|the\s+others|that\s+product|this\s+product|the\s+same\s+one|the\s+one\s+i\s+mentioned|the\s+ones\s+you\s+mentioned|the\s+previous\s+one|the\s+first(?:\s+one)?|first\s+one|the\s+second(?:\s+one)?|second\s+one|the\s+third(?:\s+one)?|third\s+one|its\s+price|its\s+stock|how\s+many\s+(?:are\s+)?left|delete\s+it|archive\s+it|restore\s+it|unarchive\s+it|update\s+it|invested\s+in\s+them)\b/i,
  /(?:the\s+)?(?:product|item)\s+(?:that\s+)?(?:i\s+)?just\s+(?:archived|deleted|created|added|updated)/i,
  /\b(?:just\s+archived|recently\s+archived|last\s+archived\s+(?:product|item))\b/i,
  /^\s*(and\s+)?(how\s+much\s+(is\s+it|does\s+it\s+cost)|what'?s\s+its\s+(price|stock)|how\s+many\s+(?:are\s+)?left|add\s+\d+\s+more|change\s+its\s+price|set\s+it\s+to\s+)/i,
  // Portuguese
  /\b(esse|essa|esses|essas|este|esta|esse\s+produto|o\s+mesmo|o\s+de\s+cima|o\s+[uú]ltimo|os\s+outros|o\s+primeiro|a\s+primeira|o\s+segundo|a\s+segunda|o\s+terceiro|o\s+que\s+eu\s+mencionei|muda\s+o\s+pre[çc]o\s+dele|adiciona\s+\d+\s+a\s+mais|quanto\s+custa\b|quantos\s+restam|arquiva\s+ele|restaura\s+ele)\b/i,
  /(?:o\s+)?produto\s+que\s+(?:eu\s+)?acabei\s+de\s+(?:arquivar|criar|adicionar|excluir)/i,
  /\b(?:rec[eé]m[- ]arquivado|[uú]ltimo\s+produto\s+arquivado)\b/i,
  // French
  /\b(celui[- ]l[àa]|celle[- ]l[àa]|ceux[- ]l[àa]|ce\s+produit|le\s+m[êe]me|celui\s+au[- ]dessus|le\s+dernier|les\s+autres|le\s+premier|la\s+premi[èe]re|le\s+deuxi[èe]me|le\s+troisi[èe]me|celui\s+que\s+j'ai\s+mentionn[ée]|change\s+son\s+prix|combien\s+(co[ûu]te[- ]t[- ]il|il\s+en\s+reste)|ajoute\s+\d+\s+de\s+plus|restaure[- ]le)\b/i,
  /(?:le\s+)?produit\s+que\s+je\s+viens\s+d['’](?:archiver|cr[ée]er|ajouter|supprimer)/i,
  // Italian
  /\b(quello|quella|quelli|questo\s+prodotto|quel\s+prodotto|lo\s+stesso|quello\s+sopra|l'ultimo|gli\s+altri|il\s+primo|la\s+prima|il\s+secondo|il\s+terzo|quello\s+che\s+ho\s+menzionato|cambiagli\s+il\s+prezzo|quanto\s+costa\b|quanti\s+ne\s+restano|aggiungi\s+\d+\s+in\s+pi[ùu]|ripristinalo)\b/i,
  /(?:il\s+)?prodotto\s+che\s+ho\s+appena\s+(?:archiviato|creato|aggiunto|eliminato)/i,
  // German
  /\b(das\s+gleiche|dieses\s+produkt|das\s+vorherige|das\s+obere|das\s+letzte|die\s+anderen|das\s+erste|der\s+erste|das\s+zweite|der\s+zweite|das\s+dritte|[äa]ndere\s+den\s+preis\s+davon|wie\s+viel\s+kostet\s+es|wie\s+viele\s+sind\s+[üu]brig|f[üu]ge\s+\d+\s+mehr\s+hinzu|stelle\s+es\s+wieder\s+her)\b/i,
  /(?:das\s+)?produkt,?\s+das\s+ich\s+gerade\s+(?:archiviert|erstellt|hinzugef[üu]gt|gel[öo]scht)\s+habe/i,
  /\b(?:gerade\s+archiviert|k[üu]rzlich\s+archiviert)\b/i,
  // Dutch
  /\b(dat\s+product|dezelfde|die\s+hierboven|de\s+laatste|de\s+andere|de\s+eerste|het\s+eerste|de\s+tweede|de\s+derde|die\s+ik\s+noemde|hoeveel\s+kost\s+het|hoeveel\s+zijn\s+er\s+over|voeg\s+\d+\s+extra\s+toe|wijzig\s+de\s+prijs\s+ervan|herstel\s+het)\b/i,
  /(?:het\s+)?product\s+dat\s+ik\s+net\s+heb\s+(?:gearchiveerd|aangemaakt|toegevoegd|verwijderd)/i,
  // Haitian Creole
  /\b(pwodwi\s+sa\s+a|menm\s+nan|sa\s+anwo\s+a|d[èe]nye\s+a|l[òo]t\s+yo|premye\s+a|dezy[èe]m\s+nan|twazy[èe]m\s+nan|sa\s+m\s+te\s+mansyone\s+a|konbyen\s+li\s+koute|konbyen\s+ki\s+rete|chanje\s+pri\s+li|ajoute\s+\d+\s+ank[òo]|restore\s+li|rekipere\s+li)\b/i,
  /pwodwi\s+m(?:wen)?\s+f[èe]k\s+(?:achive|kreye|ajoute|efase)/i,
];

const ARCHIVED_INTENT_RE =
  /(?:archiv|restaur|restore|unarchive|recupera|reactiva|desarchiva|arquiv|riprist|wiederherstell|herstel|achive|rekipere)/i;

const ORDINAL_FIRST_RE =
  /\b(primero|primera|primeiro|primeira|first|premier|premi[èe]re|primo|prima|erste|eerste|premye)\b/i;
const ORDINAL_SECOND_RE =
  /\b(segundo|segunda|second|deuxi[èe]me|secondo|seconda|zweite|tweede|dezy[èe]m)\b/i;
const ORDINAL_THIRD_RE =
  /\b(tercero|tercera|terceiro|terceira|third|troisi[èe]me|terzo|terza|dritte|derde|twazy[èe]m)\b/i;
const ORDINAL_LAST_RE =
  /(?:^|[\s¿?¡!,.;:(\[])([uú]ltimo|[uú]ltima|last\s+one|dernier|derni[èe]re|letzte|laatste|d[èe]nye)(?:$|[\s¿?¡!,.;:)\]])/i;

export function hasAnaphoricProductReference(message: string): boolean {
  const clean = String(message || '').trim();
  if (!clean) return false;
  return ANAPHORA_PATTERNS.some((re) => re.test(clean));
}

export function resolveAnaphoricProductFromMemory(
  message: string,
  memory: ConversationMemory
): ProductMemoryRef | null {
  if (!hasAnaphoricProductReference(message)) return null;
  const clean = message.toLowerCase();

  // FIX 04: Archived product restoration reference
  if (ARCHIVED_INTENT_RE.test(clean)) {
    if (memory.lastArchivedProduct) return memory.lastArchivedProduct;
    if (memory.activeProduct?.archived) return memory.activeProduct;
    const recentArchived = memory.recentProducts.find((p) => p.archived);
    if (recentArchived) return recentArchived;
  }

  // Prefer lastListedProducts (exact order shown to user) for ordinal picks
  const ordinalPool =
    memory.lastListedProducts.length > 0 ? memory.lastListedProducts : memory.recentProducts;

  if (ORDINAL_SECOND_RE.test(clean)) {
    return ordinalPool[1] ?? memory.activeProduct ?? ordinalPool[0] ?? null;
  }
  if (ORDINAL_THIRD_RE.test(clean)) {
    return ordinalPool[2] ?? memory.activeProduct ?? ordinalPool[0] ?? null;
  }
  if (ORDINAL_FIRST_RE.test(clean)) {
    return ordinalPool[0] ?? memory.activeProduct ?? null;
  }
  if (ORDINAL_LAST_RE.test(clean) && ordinalPool.length > 0) {
    return ordinalPool[ordinalPool.length - 1] ?? memory.activeProduct ?? null;
  }

  return memory.activeProduct ?? memory.recentProducts[0] ?? null;
}

export type ContextualFollowUpResolution =
  | {
      kind: 'inventory_total_only';
      recommendedTool: 'get_inventory_summary';
      topic: QueryTopicMemory;
    }
  | {
      kind: 'inventory_list_all';
      recommendedTool: 'list_products';
      stockFilter: 'all' | 'low_stock' | 'out_of_stock';
      topic: QueryTopicMemory;
    }
  | {
      kind: 'metrics_total_only';
      recommendedTool: 'get_business_metrics';
      topic: QueryTopicMemory;
    }
  | {
      kind: 'compare_recent_periods';
      recommendedTool: 'compare_periods';
      currentPeriod: PeriodMemoryRef;
      previousPeriod: PeriodMemoryRef;
      topic: 'period_comparison';
    }
  | {
      kind: 'ordinal_selection';
      index: number;
      product: ProductMemoryRef;
    }
  | {
      kind: 'affirmative_followup' | 'negative_followup';
      answersQuestion: string | null;
      topic: QueryTopicMemory | null;
    };

const TOTAL_ONLY_RE =
  /^\s*(?:dame\s+|dime\s+|solo\s+|s[oó]lo\s+|nom[aá]s\s+|just\s+|only\s+|give\s+me\s+|s[oó]\s+|apenas\s+|seulement\s+|juste\s+|nur\s+|alleen\s+|s[èe]lman\s+)?(?:el\s+|the\s+|o\s+|le\s+|il\s+|die\s+|das\s+|het\s+)?(?:total|totales|totale|resumen|summary|summe|totaal|kantite\s+total)(?:\s+(?:nom[aá]s|only|por\s+favor|please|la))?\s*[.!?]*$/i;

const LIST_ALL_RE =
  /^\s*(?:mu[eé]strame\s+|dame\s+|ver\s+|show\s+(?:me\s+)?|mostra\s+|montre(?:-moi)?\s+|mostrami\s+|zeig(?:\s+mir)?\s+|toon\s+|montre\s+m\s+)?(?:la\s+|el\s+|the\s+|a\s+|le\s+|die\s+|de\s+)?(?:lista(?:\s+completa)?|listado|full\s+list|all\s+products|todos(?:\s+los\s+productos)?|liste(?:\s+compl[èe]te)?|liste|lijst|lis(?:\s+la)?)\s*[.!?]*$/i;

const OUT_OF_STOCK_FOLLOWUP_RE =
  /^\s*(?:solo\s+|s[oó]lo\s+|only\s+|just\s+|ver\s+|mu[eé]strame\s+|dime\s+|show\s+)?(?:los\s+|las\s+|the\s+|os\s+|les\s+|i\s+|die\s+|de\s+)?(?:agotados|sin\s+stock|out\s+of\s+stock|esgotados|en\s+rupture|esauriti|ausverkauft|uitverkocht|sa\s+ki\s+fini(?:\s+yo)?)\s*[.!?]*$/i;

const LOW_STOCK_FOLLOWUP_RE =
  /^\s*(?:solo\s+|s[oó]lo\s+|only\s+|just\s+|ver\s+|mu[eé]strame\s+|dime\s+|show\s+)?(?:los\s+de\s+|los\s+con\s+|the\s+|os\s+de\s+|ceux\s+en\s+|quelli\s+con\s+)?(?:stock\s+bajo|bajo\s+stock|low\s+stock|estoque\s+baixo|stock\s+faible|scorte\s+basse|niedriger?\s+bestand|lage\s+voorraad|ti\s+st[òo]k)\s*[.!?]*$/i;

const COMPARE_RECENT_RE =
  /^\s*(?:comp[aá]ralos|comp[aá]ramelos|comparar(?:los)?|compare\s+them|compare\s+both|compara\s+os\s+dois|compare[- ]les|confrontali|vergleiche\s+sie|vergelijk\s+ze|konpare\s+yo)\s*[.!?]*$/i;

const SHORT_AFFIRMATIVE_RE =
  /^\s*(?:s[ií]|yes|yeah|yep|sim|oui|ja|wi|claro|ok|okay|dale|vale|sure|d'accord|va\s+bene|akkoord|dak[òo])(?:[\s,]+(?:por\s+favor|please|gracias|thanks|merci|obrigado|grazie|danke|bedankt|m[èe]si))?\s*[.!?]*$/i;

const SHORT_NEGATIVE_RE =
  /^\s*(?:no|n[aã]o|non|nein|nee)(?:[\s,]+(?:gracias|thanks|merci|obrigado|grazie|danke|bedankt|m[èe]si))?\s*[.!?]*$/i;

const INVENTORY_QUESTION_HINT_RE =
  /(?:inventario|producto|productos|stock|existencia|unidades|cat[aá]logo|inventory|product|products|units|estoque|produit|magazzino|prodotto|lager|bestand|voorraad|pwodwi|envant[eè]|stok)/i;

const METRICS_QUESTION_HINT_RE =
  /(?:ventas|ingresos|gastos|ganancia|revenue|sales|expenses|profit|vendas|despesas|ventes|d[eé]penses|vendite|spese|umsatz|ausgaben|verkoop|uitgaven|lavant|depans)/i;

/**
 * Resolves short contextual replies (works identically for text & voice transcriptions)
 * such as "solo el total", "la lista", "los agotados", "compáralos", "el primero", "sí", "no".
 */
export function resolveContextualFollowUp(
  message: string,
  memory: ConversationMemory,
  opts?: {
    hasActivePending?: boolean;
    lastAssistantContent?: string | null;
    lastUserContent?: string | null;
  }
): ContextualFollowUpResolution | null {
  const clean = String(message || '').trim();
  if (!clean) return null;

  const combinedPriorText = [
    memory.lastAssistantQuestion || '',
    opts?.lastAssistantContent || '',
    opts?.lastUserContent || '',
  ]
    .join(' ')
    .trim();

  const isInventoryContext =
    memory.lastQueryTopic === 'inventory_summary' ||
    memory.lastQueryTopic === 'inventory_list' ||
    memory.lastQueryTopic === 'inventory_alerts' ||
    memory.lastQueryTopic === 'product_lookup' ||
    INVENTORY_QUESTION_HINT_RE.test(combinedPriorText);

  const isMetricsContext =
    memory.lastQueryTopic === 'business_metrics' ||
    memory.lastQueryTopic === 'period_comparison' ||
    memory.lastQueryTopic === 'sales_history' ||
    memory.lastQueryTopic === 'expenses' ||
    (!isInventoryContext && METRICS_QUESTION_HINT_RE.test(combinedPriorText));

  // 0. "compáralos" / "compare them" when two recent periods are in memory
  if (COMPARE_RECENT_RE.test(clean) && memory.lastPeriod && memory.previousPeriod) {
    // Ensure chronologically later period is current (e.g. today vs yesterday)
    const [currentPeriod, previousPeriod] =
      memory.lastPeriod.end >= memory.previousPeriod.end
        ? [memory.lastPeriod, memory.previousPeriod]
        : [memory.previousPeriod, memory.lastPeriod];
    return {
      kind: 'compare_recent_periods',
      recommendedTool: 'compare_periods',
      currentPeriod,
      previousPeriod,
      topic: 'period_comparison',
    };
  }

  // 1. "solo el total" / "just the total" / "el total"
  if (TOTAL_ONLY_RE.test(clean)) {
    if (isMetricsContext && !isInventoryContext) {
      return {
        kind: 'metrics_total_only',
        recommendedTool: 'get_business_metrics',
        topic: 'business_metrics',
      };
    }
    return {
      kind: 'inventory_total_only',
      recommendedTool: 'get_inventory_summary',
      topic: 'inventory_summary',
    };
  }

  // 2. "los agotados" / "los de stock bajo" / "la lista completa"
  if (OUT_OF_STOCK_FOLLOWUP_RE.test(clean)) {
    return {
      kind: 'inventory_list_all',
      recommendedTool: 'list_products',
      stockFilter: 'out_of_stock',
      topic: 'inventory_list',
    };
  }

  if (LOW_STOCK_FOLLOWUP_RE.test(clean)) {
    return {
      kind: 'inventory_list_all',
      recommendedTool: 'list_products',
      stockFilter: 'low_stock',
      topic: 'inventory_list',
    };
  }

  if (LIST_ALL_RE.test(clean) && isInventoryContext) {
    return {
      kind: 'inventory_list_all',
      recommendedTool: 'list_products',
      stockFilter: 'all',
      topic: 'inventory_list',
    };
  }

  // 3. Ordinal selection ("el primero", "el segundo", "el tercero", "el último")
  const ordinalPool =
    memory.lastListedProducts.length > 0 ? memory.lastListedProducts : memory.recentProducts;
  if (ordinalPool.length > 0 && clean.split(/\s+/).length <= 8) {
    if (ORDINAL_FIRST_RE.test(clean) && ordinalPool[0]) {
      return { kind: 'ordinal_selection', index: 0, product: ordinalPool[0] };
    }
    if (ORDINAL_SECOND_RE.test(clean) && ordinalPool[1]) {
      return { kind: 'ordinal_selection', index: 1, product: ordinalPool[1] };
    }
    if (ORDINAL_THIRD_RE.test(clean) && ordinalPool[2]) {
      return { kind: 'ordinal_selection', index: 2, product: ordinalPool[2] };
    }
    if (ORDINAL_LAST_RE.test(clean) && ordinalPool[ordinalPool.length - 1]) {
      return {
        kind: 'ordinal_selection',
        index: ordinalPool.length - 1,
        product: ordinalPool[ordinalPool.length - 1],
      };
    }
  }

  // 4. Short affirmative / negative answering a conversational question (when no pending action card is open)
  if (!opts?.hasActivePending) {
    const priorQuestion =
      memory.lastAssistantQuestion ||
      (opts?.lastAssistantContent && opts.lastAssistantContent.includes('?')
        ? opts.lastAssistantContent.slice(0, 240)
        : null);
    if (priorQuestion) {
      if (SHORT_AFFIRMATIVE_RE.test(clean)) {
        return {
          kind: 'affirmative_followup',
          answersQuestion: priorQuestion,
          topic: memory.lastQueryTopic,
        };
      }
      if (SHORT_NEGATIVE_RE.test(clean)) {
        return {
          kind: 'negative_followup',
          answersQuestion: priorQuestion,
          topic: memory.lastQueryTopic,
        };
      }
    }
  }

  return null;
}

export interface ChatTurn {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

const LEGACY_FILE_PLACEHOLDER_RE =
  /^Analyze the attached file and summarize its relevant business data\./i;

/**
 * H10 + FASE 4 — Hybrid native multi-turn message builder.
 * Combines:
 * 1) System prompt + compact structured memory (entities, ordered lists, periods, comparisons, filters, corrections, pending ops)
 * 2) Progressive rolling summary for long conversations (20, 50+ turns)
 * 3) Selective recall excerpts from earlier turns when relevant
 * 4) Recent native user/assistant turns (unified across text and voice)
 * Marks all historical result snapshots as non-authoritative so live stock/sales/metrics are always re-queried.
 */
export function buildStructuredConversationMessages(params: {
  systemPrompt: string;
  contextSnapshot: Record<string, unknown>;
  memory: ConversationMemory;
  history: Array<{ role: 'user' | 'assistant'; content: string; isAudioOnly?: boolean }>;
  currentUserMessage: string;
  maxHistoryTurns?: number;
}): ChatTurn[] {
  const maxTurns = params.maxHistoryTurns ?? 16;

  // Separate recent window vs older turns for selective recall
  const cleanHistory = params.history.filter((turn) => {
    const content = String(turn.content || '').trim();
    if (!content) return false;
    if (turn.role === 'user' && turn.isAudioOnly && LEGACY_FILE_PLACEHOLDER_RE.test(content)) {
      return false;
    }
    return true;
  });

  const recentTurns = cleanHistory.slice(-maxTurns);
  const olderTurns =
    cleanHistory.length > maxTurns ? cleanHistory.slice(0, cleanHistory.length - maxTurns) : [];
  const recalledExcerpts = retrieveRelevantHistoryExcerpts({
    olderHistory: olderTurns,
    currentUserMessage: params.currentUserMessage,
    maxExcerpts: 4,
  });

  const compactMemory = {
    activeTopic: params.memory.activeTopic,
    activeProduct: params.memory.activeProduct
      ? {
          id: params.memory.activeProduct.id,
          name: params.memory.activeProduct.name,
          archived: params.memory.activeProduct.archived || false,
        }
      : null,
    lastArchivedProduct: params.memory.lastArchivedProduct
      ? {
          id: params.memory.lastArchivedProduct.id,
          name: params.memory.lastArchivedProduct.name,
          archived: true,
        }
      : null,
    lastListedProducts: params.memory.lastListedProducts.slice(0, 10).map((p, idx) => ({
      position: idx + 1,
      id: p.id,
      name: p.name,
      archived: p.archived || false,
    })),
    recentProducts: params.memory.recentProducts.slice(0, 10).map((p) => ({
      id: p.id,
      name: p.name,
      archived: p.archived || false,
    })),
    lastConsultedPrices: params.memory.lastConsultedPrices.slice(0, 6),
    currentIntent: params.memory.currentIntent,
    lastQueryTopic: params.memory.lastQueryTopic,
    temporalContext: {
      lastPeriod: params.memory.lastPeriod,
      previousPeriod: params.memory.previousPeriod,
      lastComparison: params.memory.lastComparison,
    },
    lastFilters: params.memory.lastFilters,
    historicalResultSnapshots: {
      note: 'HISTORICAL_REFERENCE_ONLY_REQUERY_LIVE_TOOLS_FOR_CURRENT_NUMBERS',
      items: params.memory.lastResultSnapshots.slice(0, 4),
    },
    userCorrections: params.memory.userCorrections.slice(0, 5),
    pendingQuestions: params.memory.pendingQuestions,
    lastAssistantQuestion: params.memory.lastAssistantQuestion,
    activeOperation: params.memory.activeOperation,
    pendingDraft: params.memory.pendingDraft
      ? {
          kind: params.memory.pendingDraft.kind,
          missingFields: params.memory.pendingDraft.missingFields,
          fields: params.memory.pendingDraft.fields,
        }
      : null,
    pendingImport: params.memory.pendingImport
      ? {
          fileName: params.memory.pendingImport.fileName,
          rowCount: params.memory.pendingImport.rows.length,
          jobId: params.memory.pendingImport.jobId ?? null,
          mode: params.memory.pendingImport.mode ?? null,
        }
      : null,
    ...(params.memory.conversationSummary
      ? { conversationSummary: params.memory.conversationSummary }
      : {}),
    ...(recalledExcerpts.length > 0 ? { recalledEarlierExcerpts: recalledExcerpts } : {}),
    totalTurns: params.memory.totalTurns,
  };

  const contextMessage =
    'LIVE_CONTEXT_AND_MEMORY:\n' +
    JSON.stringify({
      ...params.contextSnapshot,
      memory: compactMemory,
    });

  const messages: ChatTurn[] = [
    { role: 'system', content: params.systemPrompt },
    { role: 'system', content: contextMessage },
  ];

  for (const turn of recentTurns) {
    messages.push({
      role: turn.role === 'assistant' ? 'assistant' : 'user',
      content: String(turn.content || '').trim().slice(0, 1400),
    });
  }

  messages.push({
    role: 'user',
    content: params.currentUserMessage,
  });

  return messages;
}

/**
 * Legacy single-blob serializer kept purely for empirical H10 benchmarking in tests.
 */
export function buildLegacyBlobMessages(params: {
  systemPrompt: string;
  contextSnapshot: Record<string, unknown>;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  currentUserMessage: string;
}): ChatTurn[] {
  return [
    { role: 'system', content: params.systemPrompt },
    {
      role: 'user',
      content: JSON.stringify({
        ...params.contextSnapshot,
        conversationHistory: params.history.slice(-12),
        userMessage: params.currentUserMessage,
      }),
    },
  ];
}

export function estimateApproxTokens(messages: ChatTurn[]): number {
  const totalChars = messages.reduce((sum, m) => sum + m.content.length + 12, 0);
  return Math.ceil(totalChars / 4);
}
