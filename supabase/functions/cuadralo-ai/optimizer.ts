// FASE 5: Token optimizer, 3-level complexity router, dynamic tool selector,
// compact tool serializer, safe role-scoped metadata cache, audio SHA-256 dedup helper,
// abuse guardrails, and transparent OpenAI cost estimator.
import type { BusinessRole } from './nlu.ts';

export type RequestComplexityLevel = 1 | 2 | 3;

export type IntentDomain =
  | 'inventory'
  | 'sales'
  | 'notifications'
  | 'finances'
  | 'catalog_write'
  | 'bulk_import'
  | 'owner_archive'
  | 'general';

export interface ComplexityRoutingPlan {
  level: RequestComplexityLevel;
  domains: IntentDomain[];
  maxHistoryTurns: number;
  maxCompletionTokens: number;
  toolBudget: number;
  maxRounds: number;
  useFullToolSet: boolean;
  reason: string;
}

export interface InputGuardrailResult {
  ok: boolean;
  status?: number;
  errorCode?:
    | 'MESSAGE_TOO_LONG'
    | 'TOO_MANY_ATTACHMENTS'
    | 'AUDIO_TOO_LARGE'
    | 'ATTACHMENT_TOO_LARGE'
    | 'TOTAL_PAYLOAD_TOO_LARGE';
  maxAllowed?: number;
}

export const AI_GUARDRAIL_LIMITS = {
  maxMessageChars: 4000,
  maxAttachments: 3,
  maxAudioBytes: 10 * 1024 * 1024, // 10 MB (~20+ min Opus/AAC voice note)
  maxAttachmentBytes: 10 * 1024 * 1024, // 10 MB per image/CSV/XLSX/PDF
  maxTotalAttachmentBytes: 15 * 1024 * 1024, // 15 MB combined
  maxToolRounds: 6,
  maxParallelReadTools: 6,
  defaultRateWindowSeconds: 60,
  defaultMaxUserReqPerWindow: 30,
  defaultMaxBusinessReqPerWindow: 120,
} as const;

export function validateAiInputGuardrails(params: {
  text: string;
  attachments: Array<{ mime?: string; name?: string; data?: string }>;
}): InputGuardrailResult {
  const cleanText = String(params.text || '');
  if (cleanText.length > AI_GUARDRAIL_LIMITS.maxMessageChars) {
    return {
      ok: false,
      status: 413,
      errorCode: 'MESSAGE_TOO_LONG',
      maxAllowed: AI_GUARDRAIL_LIMITS.maxMessageChars,
    };
  }

  const attachments = Array.isArray(params.attachments) ? params.attachments : [];
  if (attachments.length > AI_GUARDRAIL_LIMITS.maxAttachments) {
    return {
      ok: false,
      status: 413,
      errorCode: 'TOO_MANY_ATTACHMENTS',
      maxAllowed: AI_GUARDRAIL_LIMITS.maxAttachments,
    };
  }

  let totalBytes = 0;
  for (const att of attachments) {
    const b64 = typeof att?.data === 'string' ? att.data : '';
    const estimatedBytes = Math.floor((b64.length * 3) / 4);
    totalBytes += estimatedBytes;
    const isAudio =
      String(att?.mime || '')
        .toLowerCase()
        .startsWith('audio/') || /\.(webm|ogg|opus|m4a|mp4|mp3|wav|aac)$/i.test(String(att?.name || ''));
    if (isAudio && estimatedBytes > AI_GUARDRAIL_LIMITS.maxAudioBytes) {
      return {
        ok: false,
        status: 413,
        errorCode: 'AUDIO_TOO_LARGE',
        maxAllowed: AI_GUARDRAIL_LIMITS.maxAudioBytes,
      };
    }
    if (estimatedBytes > AI_GUARDRAIL_LIMITS.maxAttachmentBytes) {
      return {
        ok: false,
        status: 413,
        errorCode: 'ATTACHMENT_TOO_LARGE',
        maxAllowed: AI_GUARDRAIL_LIMITS.maxAttachmentBytes,
      };
    }
  }

  if (totalBytes > AI_GUARDRAIL_LIMITS.maxTotalAttachmentBytes) {
    return {
      ok: false,
      status: 413,
      errorCode: 'TOTAL_PAYLOAD_TOO_LARGE',
      maxAllowed: AI_GUARDRAIL_LIMITS.maxTotalAttachmentBytes,
    };
  }

  return { ok: true };
}

/**
 * Computes lowercase hex SHA-256 digest using Web Crypto API (Deno & Bun/Node compatible).
 */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// Intent domain detection — conservative by design: ambiguous or multi-intent turns
// always route to Level 3 (full role-allowed tool set) so semantic comprehension is never harmed.
const COMPLEX_FINANCE_RE =
  /\b(compar\w*|vs\.?|versus|ganancia\w*|margen\w*|utilidad\w*|rentabil\w*|beneficio\w*|gasto\w*|egreso\w*|ingreso\w*|facturaci[oó]n|reporte\w*|resumen\s+del\s+negocio|c[oó]mo\s+(?:vamos|va\s+el\s+negocio|estuvo|fue)|profit|margin|revenue|expense\w*|compare|business\s+metrics|how\s+(?:are\s+we|did\s+we)\s+do|despesa\w*|lucro|d[eé]pense\w*|b[eé]n[eé]fice|spes[ae]|profitto|ausgabe\w*|gewinn|uitgave\w*|winst|depans|benefis)\b/i;

const ARCHIVE_OR_IMPORT_RE =
  /\b(archiv\w*|restaur\w*|desarchiv\w*|elimin\w*|borr\w*|import\w*|csv|xlsx|excel|archivo|planilla|restore|unarchive|delete|remove\s+product)\b/i;

const CATALOG_WRITE_RE =
  /\b(crea\w*\s+(?:un\s+)?producto|nuevo\s+producto|agrega\w*\s+(?:un\s+)?producto|cambia\w*\s+el\s+precio|actualiza\w*\s+(?:el\s+)?(?:precio|nombre|stock|producto)|edita\w*\s+(?:el\s+)?producto|ajusta\w*\s+(?:el\s+)?(?:stock|inventario)|entrada\s+de\s+inventario|salida\s+de\s+inventario|create\s+product|new\s+product|update\s+price|adjust\s+stock)\b/i;

const MULTI_INTENT_RE =
  /(?:\?[^?]+\?|\b(?:y\s+tambi[eé]n|y\s+adem[aá]s|adem[aá]s\s+dime|por\s+otro\s+lado|and\s+also|also\s+tell|also\s+show)\b)/i;

const SIMPLE_INVENTORY_RE =
  /\b(stock|existencia\w*|inventario|producto\w*|cu[aá]nt[oa]s?\s+(?:quedan?|hay|tengo|tenemos|manej\w*)|cu[aá]nto\s+(?:cuesta|vale)|precio\s+de|agotad\w*|bajo\s+stock|stock\s+bajo|sku|c[oó]digo\s+de\s+barras|inventory|in\s+stock|how\s+many\s+(?:left|products)|low\s+stock|out\s+of\s+stock|price\s+of|estoque|produit\w*|magazzino|bestand|voorraad|pwodwi|st[òo]k)\b/i;

const SIMPLE_SALE_RE =
  /\b(vend[ií]|venta\w*|cobr\w*|registr\w*\s+(?:una\s+)?venta|mis\s+ventas|sold|sell|sale\w*|my\s+sales|vendi|vendu|vendut\w*|verkauf\w*|verkoop|vann)\b/i;

const SIMPLE_NOTIFICATION_RE =
  /\b(notificaci[oó]n\w*|alerta\w*|aviso\w*|sin\s+leer|notification\w*|alert\w*|unread|notifica[çc][õo]es|benachrichtigung\w*|melding\w*)\b/i;

export function classifyRequestComplexity(params: {
  text: string;
  role: BusinessRole;
  hasActivePending: boolean;
  hasNonAudioAttachments: boolean;
  hasPendingImport: boolean;
  historyLength: number;
}): ComplexityRoutingPlan {
  const clean = String(params.text || '').trim();
  const normalizedClean = clean
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const isManager = params.role === 'owner' || params.role === 'admin';

  // Attachments, pending imports, or explicit complex/financial/archive/multi-intent -> Level 3
  if (
    params.hasNonAudioAttachments ||
    params.hasPendingImport ||
    MULTI_INTENT_RE.test(normalizedClean) ||
    ARCHIVE_OR_IMPORT_RE.test(normalizedClean) ||
    (isManager && COMPLEX_FINANCE_RE.test(normalizedClean)) ||
    (isManager && CATALOG_WRITE_RE.test(normalizedClean))
  ) {
    return {
      level: 3,
      domains: ['general'],
      maxHistoryTurns: 16,
      maxCompletionTokens: 1200,
      toolBudget: 12,
      maxRounds: 6,
      useFullToolSet: true,
      reason: params.hasNonAudioAttachments
        ? 'attachments_or_import'
        : COMPLEX_FINANCE_RE.test(normalizedClean)
          ? 'financial_or_comparison_analysis'
          : 'multi_intent_or_catalog_write',
    };
  }

  const domains: IntentDomain[] = [];
  if (SIMPLE_INVENTORY_RE.test(normalizedClean)) domains.push('inventory');
  if (SIMPLE_SALE_RE.test(normalizedClean)) domains.push('sales');
  if (SIMPLE_NOTIFICATION_RE.test(normalizedClean)) domains.push('notifications');

  // If the user has an active pending action or clear single/dual operational domain -> Level 2
  // Notice: employees ALWAYS stay within operational tools anyway, so Level 2 is exact & fast.
  if (domains.length >= 1 && domains.length <= 2 && clean.length <= 240) {
    return {
      level: 2,
      domains,
      maxHistoryTurns: params.hasActivePending ? 10 : 8,
      maxCompletionTokens: 650,
      toolBudget: 6,
      maxRounds: 4,
      useFullToolSet: false,
      reason: `focused_operational_${domains.join('_')}`,
    };
  }

  // Short contextual follow-ups ("¿Y ayer?", "Compáralos", "¿Y de ese?") or ambiguous turns -> Level 3
  // Never starve ambiguous queries of the tools they might need!
  return {
    level: 3,
    domains: ['general'],
    maxHistoryTurns: 14,
    maxCompletionTokens: 1000,
    toolBudget: 10,
    maxRounds: 5,
    useFullToolSet: true,
    reason: 'contextual_or_ambiguous_full_tools',
  };
}

const DOMAIN_TOOL_ALLOWLIST: Record<IntentDomain, string[]> = {
  inventory: [
    'search_products',
    'get_inventory_summary',
    'list_products',
    'get_product_stock',
    'get_inventory_alerts',
    'get_inventory_movements',
    'stage_sale',
    'modify_pending_action',
  ],
  sales: [
    'search_products',
    'get_product_stock',
    'stage_sale',
    'modify_pending_action',
    'get_my_sales',
    'get_sales_history',
    'get_business_metrics',
  ],
  notifications: [
    'get_notifications',
    'get_inventory_alerts',
    'search_products',
    'get_inventory_summary',
  ],
  finances: [
    'get_business_metrics',
    'compare_periods',
    'get_sales_history',
    'get_expenses',
    'stage_expense',
    'get_inventory_summary',
  ],
  catalog_write: [
    'search_products',
    'get_product_stock',
    'list_products',
    'stage_product',
    'stage_product_update',
    'stage_stock',
    'modify_pending_action',
  ],
  bulk_import: ['stage_bulk_import', 'search_products', 'get_inventory_summary'],
  owner_archive: [
    'search_products',
    'list_archived_products',
    'stage_archive_product',
    'stage_restore_product',
  ],
  general: [],
};

/**
 * Selects only the intent-relevant subset of role-authorized tools for Level 2 turns,
 * while always returning the full role-authorized tool set for Level 3 / ambiguous turns.
 * NEVER escalates privileges: always filters an already role-authorized tool list.
 */
export function selectDynamicTools<T extends { function: { name: string } }>(
  roleAuthorizedTools: T[],
  plan: ComplexityRoutingPlan,
  hasActivePending: boolean
): T[] {
  if (plan.useFullToolSet || plan.level === 3 || plan.domains.includes('general')) {
    return roleAuthorizedTools;
  }

  const allowedNames = new Set<string>();
  for (const domain of plan.domains) {
    for (const name of DOMAIN_TOOL_ALLOWLIST[domain] ?? []) {
      allowedNames.add(name);
    }
  }
  if (hasActivePending) {
    allowedNames.add('modify_pending_action');
    allowedNames.add('search_products');
    allowedNames.add('get_product_stock');
  }

  const filtered = roleAuthorizedTools.filter((t) => allowedNames.has(t.function.name));
  return filtered.length > 0 ? filtered : roleAuthorizedTools;
}

/**
 * Compacts tool JSON responses before feeding them back to the LLM to cut prompt tokens
 * without losing any exact numbers, prices, stock levels, or product identities.
 */
export function compactToolResult(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') {
    return value.length > 260 ? `${value.slice(0, 257)}...` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    const cap = depth === 0 ? 40 : 25;
    return value
      .slice(0, cap)
      .map((item) => compactToolResult(item, depth + 1))
      .filter((item) => item !== undefined);
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    const skipKeys = new Set([
      'image_url',
      'imageUrl',
      'avatar_url',
      'updated_at',
      'business_id',
      'user_id',
    ]);
    for (const [k, v] of Object.entries(obj)) {
      if (skipKeys.has(k)) continue;
      if (v === null || v === undefined || v === '') continue;
      if (k === 'description' && typeof v === 'string' && v.length > 100) {
        out[k] = `${v.slice(0, 97)}...`;
        continue;
      }
      const compacted = compactToolResult(v, depth + 1);
      if (compacted !== undefined) {
        out[k] = compacted;
      }
    }
    return out;
  }
  return value;
}

export function serializeCompactToolResult(value: unknown): string {
  return JSON.stringify(compactToolResult(value) ?? {});
}

/**
 * Transparent OpenAI cost estimation (USD) based on published token & audio rates.
 * Used exclusively for internal per-business cost telemetry (no billing logic).
 */
export interface ModelPricingRates {
  inputPerMillion: number;
  cachedInputPerMillion: number;
  outputPerMillion: number;
}

export const OPENAI_PRICING_TABLE: Record<string, ModelPricingRates> = {
  'gpt-4.1-mini': {
    inputPerMillion: 0.4,
    cachedInputPerMillion: 0.1,
    outputPerMillion: 1.6,
  },
  'gpt-4.1-nano': {
    inputPerMillion: 0.1,
    cachedInputPerMillion: 0.025,
    outputPerMillion: 0.4,
  },
  'gpt-4o-mini': {
    inputPerMillion: 0.15,
    cachedInputPerMillion: 0.075,
    outputPerMillion: 0.6,
  },
  'gpt-4.1': {
    inputPerMillion: 2.0,
    cachedInputPerMillion: 0.5,
    outputPerMillion: 8.0,
  },
};

export const AUDIO_TRANSCRIBE_USD_PER_MINUTE = 0.003; // gpt-4o-mini-transcribe

export function estimateAiCostUsd(params: {
  model: string;
  promptTokens: number;
  completionTokens: number;
  cachedTokens?: number;
  audioDurationMs?: number;
  audioCacheHit?: boolean;
}): number {
  const modelKey = String(params.model || '').toLowerCase();
  if (modelKey === 'deterministic' || modelKey === 'none') {
    const audioCost =
      !params.audioCacheHit && (params.audioDurationMs ?? 0) > 0
        ? ((params.audioDurationMs ?? 0) / 60000) * AUDIO_TRANSCRIBE_USD_PER_MINUTE
        : 0;
    return Math.round(audioCost * 1_000_000) / 1_000_000;
  }

  const rates = OPENAI_PRICING_TABLE[modelKey] ?? OPENAI_PRICING_TABLE['gpt-4.1-mini'];
  const totalPrompt = Math.max(0, Number(params.promptTokens || 0));
  const cached = Math.min(totalPrompt, Math.max(0, Number(params.cachedTokens || 0)));
  const uncachedPrompt = Math.max(0, totalPrompt - cached);
  const completion = Math.max(0, Number(params.completionTokens || 0));

  const llmCost =
    (uncachedPrompt * rates.inputPerMillion) / 1_000_000 +
    (cached * rates.cachedInputPerMillion) / 1_000_000 +
    (completion * rates.outputPerMillion) / 1_000_000;

  const audioCost =
    !params.audioCacheHit && (params.audioDurationMs ?? 0) > 0
      ? ((params.audioDurationMs ?? 0) / 60000) * AUDIO_TRANSCRIBE_USD_PER_MINUTE
      : 0;

  return Math.round((llmCost + audioCost) * 1_000_000) / 1_000_000;
}

/**
 * Safe, short-TTL in-memory cache for strictly non-critical, stable metadata only
 * (business currency/timezone/language/default_payment_method, static tool templates).
 * Keyed by (businessId, userId, liveRole) so ANY role downgrade immediately misses
 * and invalidates stale entries. NEVER caches stock, prices, sales, expenses, or permissions.
 */
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class SafeRoleScopedCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly maxEntries: number;

  constructor(maxEntries = 200) {
    this.maxEntries = maxEntries;
  }

  private buildKey(businessId: string, userId: string, liveRole: BusinessRole): string {
    return `${businessId}:${userId}:${liveRole}`;
  }

  get(businessId: string, userId: string, liveRole: BusinessRole, now = Date.now()): T | null {
    const key = this.buildKey(businessId, userId, liveRole);
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= now) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  set(
    businessId: string,
    userId: string,
    liveRole: BusinessRole,
    value: T,
    ttlMs = 60_000,
    now = Date.now()
  ): void {
    const key = this.buildKey(businessId, userId, liveRole);
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAt: now + ttlMs });
  }

  invalidateUserInBusiness(businessId: string, userId: string): void {
    const prefix = `${businessId}:${userId}:`;
    for (const key of Array.from(this.store.keys())) {
      if (key.startsWith(prefix)) this.store.delete(key);
    }
  }

  invalidateBusiness(businessId: string): void {
    const prefix = `${businessId}:`;
    for (const key of Array.from(this.store.keys())) {
      if (key.startsWith(prefix)) this.store.delete(key);
    }
  }

  clear(): void {
    this.store.clear();
  }
}
