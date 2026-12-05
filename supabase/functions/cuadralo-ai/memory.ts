// Structured persistent conversational memory & native multi-turn history builder (H2 & H10)
import type { SupportedLang } from './i18n.ts';

export interface ProductMemoryRef {
  id: string;
  name: string;
  sku?: string | null;
  barcode?: string | null;
  archived?: boolean;
  lastSeenAt: string;
}

export interface PendingImportMemory {
  fileName: string;
  sourceHash: string;
  rows: Array<{ name: string; barcode?: string | null; price?: string | number | null; quantity: string | number }>;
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
  | 'sales_history'
  | 'inventory_movements';

export interface ConversationMemory {
  version: 2;
  activeProduct: ProductMemoryRef | null;
  lastArchivedProduct: ProductMemoryRef | null;
  recentProducts: ProductMemoryRef[];
  lastListedProducts: ProductMemoryRef[];
  currentIntent: string | null;
  lastQueryTopic: QueryTopicMemory | null;
  lastAssistantQuestion: string | null;
  pendingDraft: PendingDraftMemory | null;
  pendingImport: PendingImportMemory | null;
  lastTools: ToolResultMemory[];
  preferredLanguage: SupportedLang | null;
  updatedAt: string;
}

const VALID_QUERY_TOPICS = new Set<QueryTopicMemory>([
  'inventory_summary',
  'inventory_list',
  'inventory_alerts',
  'product_lookup',
  'business_metrics',
  'sales_history',
  'inventory_movements',
]);

export function createEmptyMemory(): ConversationMemory {
  return {
    version: 2,
    activeProduct: null,
    lastArchivedProduct: null,
    recentProducts: [],
    lastListedProducts: [],
    currentIntent: null,
    lastQueryTopic: null,
    lastAssistantQuestion: null,
    pendingDraft: null,
    pendingImport: null,
    lastTools: [],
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

  const activeProduct = parseRef(obj.activeProduct);
  const lastArchivedProduct = parseRef(obj.lastArchivedProduct);
  const recentProducts = Array.isArray(obj.recentProducts)
    ? obj.recentProducts.map(parseRef).filter((x): x is ProductMemoryRef => Boolean(x)).slice(0, 12)
    : [];
  const lastListedProducts = Array.isArray(obj.lastListedProducts)
    ? obj.lastListedProducts
        .map(parseRef)
        .filter((x): x is ProductMemoryRef => Boolean(x))
        .slice(0, 12)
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
        .slice(0, 6)
    : [];

  const rawTopic = typeof obj.lastQueryTopic === 'string' ? obj.lastQueryTopic : null;
  const lastQueryTopic =
    rawTopic && VALID_QUERY_TOPICS.has(rawTopic as QueryTopicMemory)
      ? (rawTopic as QueryTopicMemory)
      : null;

  return {
    version: 2,
    activeProduct,
    lastArchivedProduct,
    recentProducts,
    lastListedProducts,
    currentIntent: typeof obj.currentIntent === 'string' ? obj.currentIntent : null,
    lastQueryTopic,
    lastAssistantQuestion:
      typeof obj.lastAssistantQuestion === 'string' && obj.lastAssistantQuestion.trim()
        ? obj.lastAssistantQuestion.trim().slice(0, 260)
        : null,
    pendingDraft: pendingDraft?.kind ? pendingDraft : null,
    pendingImport,
    lastTools,
    preferredLanguage:
      typeof obj.preferredLanguage === 'string' ? (obj.preferredLanguage as SupportedLang) : null,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : base.updatedAt,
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
    currentIntent?: string | null;
    lastQueryTopic?: QueryTopicMemory | null;
    lastAssistantQuestion?: string | null;
    pendingDraft?: PendingDraftMemory | null;
    pendingImport?: PendingImportMemory | null;
    addTool?: { tool: string; summary: string };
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

  // Preserve exact display order of added products so index 0 is "el primero", index 1 is "el segundo", etc.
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
            .slice(0, 12)
            .map(toRef)
        : prev.lastListedProducts;

  const lastTools = [...prev.lastTools];
  if (patch.addTool) {
    lastTools.unshift({
      tool: patch.addTool.tool,
      summary: patch.addTool.summary.slice(0, 240),
      at: now,
    });
  }

  return {
    version: 2,
    activeProduct,
    lastArchivedProduct,
    recentProducts: nextRecent.slice(0, 12),
    lastListedProducts,
    currentIntent:
      patch.currentIntent !== undefined ? patch.currentIntent : prev.currentIntent,
    lastQueryTopic:
      patch.lastQueryTopic !== undefined ? patch.lastQueryTopic : prev.lastQueryTopic,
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
    lastTools: lastTools.slice(0, 6),
    preferredLanguage:
      patch.preferredLanguage !== undefined
        ? patch.preferredLanguage
        : prev.preferredLanguage,
    updatedAt: now,
  };
}

// Detect anaphoric & ordinal references across all 8 languages ("¿y cuánto cuesta?", "cámbiale el precio", "agrega 20 más", "elimina ese producto", "el primero", "el segundo", "el producto que acabo de archivar", "el que te mencioné", "mejor ponle 250")
const ANAPHORA_PATTERNS: RegExp[] = [
  // Spanish
  /\b(ese|esa|eso|este|esta|aquel|aquella|el\s+mismo|la\s+misma|el\s+anterior|la\s+anterior|el\s+primero|la\s+primera|el\s+segundo|la\s+segunda|el\s+tercero|la\s+tercera|el\s+que\s+te\s+mencion[eé]|el\s+que\s+vimos|de\s+ese|a\s+ese|con\s+ese|ese\s+producto|ese\s+mismo)\b/i,
  /^\s*(el\s+|la\s+)?(primero|primera|segundo|segunda|tercero|tercera)\b/i,
  /(?:el|la)?\s*(?:producto|art[ií]culo)?\s*que\s+(?:acabo|acabamos)\s+de\s+(?:archivar|eliminar|crear|agregar|editar|actualizar)/i,
  /\b(?:reci[eé]n\s+archivado|que\s+archiv[eé]|que\s+se\s+archiv[oó]|archivado\s+(?:antes|recientemente)|el\s+[uú]ltimo\s+(?:producto\s+)?archivado)\b/i,
  /\b(c[aá]mbiale|ponle|s[uú]bele|b[aá]jale|agr[eé]gale|qu[ií]tale|desc[uú]entale|elim[ií]nalo|arch[ií]valo|rest[aá]uralo|recup[eé]ralo|desarch[ií]valo|v[eé]ndelo|actual[ií]zalo)\b/i,
  /^\s*[¿?]?\s*(y\s+)?(cu[aá]nto\s+(cuesta|vale|hay|quedan|tenemos|tiene)|qu[eé]\s+(precio|stock|categor[ií]a)\s+tiene|agrega\s+\d+\s+m[aá]s|a[ñn]ade\s+\d+\s+m[aá]s|quita\s+\d+|mejor\s+pon(lo|le)?\s+)/i,
  // English
  /\b(that\s+one|this\s+one|that\s+product|this\s+product|the\s+same\s+one|the\s+one\s+i\s+mentioned|the\s+previous\s+one|the\s+first(?:\s+one)?|first\s+one|the\s+second(?:\s+one)?|second\s+one|the\s+third(?:\s+one)?|third\s+one|its\s+price|its\s+stock|delete\s+it|archive\s+it|restore\s+it|unarchive\s+it|update\s+it)\b/i,
  /(?:the\s+)?(?:product|item)\s+(?:that\s+)?(?:i\s+)?just\s+(?:archived|deleted|created|added|updated)/i,
  /\b(?:just\s+archived|recently\s+archived|last\s+archived\s+(?:product|item))\b/i,
  /^\s*(and\s+)?(how\s+much\s+(is\s+it|does\s+it\s+cost)|what'?s\s+its\s+(price|stock)|add\s+\d+\s+more|change\s+its\s+price|set\s+it\s+to\s+)/i,
  // Portuguese
  /\b(esse|essa|este|esta|esse\s+produto|o\s+mesmo|o\s+primeiro|a\s+primeira|o\s+segundo|a\s+segunda|o\s+terceiro|o\s+que\s+eu\s+mencionei|muda\s+o\s+pre[çc]o\s+dele|adiciona\s+\d+\s+a\s+mais|quanto\s+custa\b|arquiva\s+ele|restaura\s+ele)\b/i,
  /(?:o\s+)?produto\s+que\s+(?:eu\s+)?acabei\s+de\s+(?:arquivar|criar|adicionar|excluir)/i,
  /\b(?:rec[eé]m[- ]arquivado|[uú]ltimo\s+produto\s+arquivado)\b/i,
  // French
  /\b(celui[- ]l[àa]|celle[- ]l[àa]|ce\s+produit|le\s+m[êe]me|le\s+premier|la\s+premi[èe]re|le\s+deuxi[èe]me|le\s+troisi[èe]me|celui\s+que\s+j'ai\s+mentionn[ée]|change\s+son\s+prix|combien\s+(co[ûu]te[- ]t[- ]il|il\s+en\s+reste)|ajoute\s+\d+\s+de\s+plus|restaure[- ]le)\b/i,
  /(?:le\s+)?produit\s+que\s+je\s+viens\s+d['’](?:archiver|cr[ée]er|ajouter|supprimer)/i,
  // Italian
  /\b(quello|quella|questo\s+prodotto|quel\s+prodotto|lo\s+stesso|il\s+primo|la\s+prima|il\s+secondo|il\s+terzo|quello\s+che\s+ho\s+menzionato|cambiagli\s+il\s+prezzo|quanto\s+costa\b|aggiungi\s+\d+\s+in\s+pi[ùu]|ripristinalo)\b/i,
  /(?:il\s+)?prodotto\s+che\s+ho\s+appena\s+(?:archiviato|creato|aggiunto|eliminato)/i,
  // German
  /\b(das\s+gleiche|dieses\s+produkt|das\s+vorherige|das\s+erste|der\s+erste|das\s+zweite|der\s+zweite|das\s+dritte|[äa]ndere\s+den\s+preis\s+davon|wie\s+viel\s+kostet\s+es|f[üu]ge\s+\d+\s+mehr\s+hinzu|stelle\s+es\s+wieder\s+her)\b/i,
  /(?:das\s+)?produkt,?\s+das\s+ich\s+gerade\s+(?:archiviert|erstellt|hinzugef[üu]gt|gel[öo]scht)\s+habe/i,
  /\b(?:gerade\s+archiviert|k[üu]rzlich\s+archiviert)\b/i,
  // Dutch
  /\b(dat\s+product|dezelfde|de\s+eerste|het\s+eerste|de\s+tweede|de\s+derde|die\s+ik\s+noemde|hoeveel\s+kost\s+het|voeg\s+\d+\s+extra\s+toe|wijzig\s+de\s+prijs\s+ervan|herstel\s+het)\b/i,
  /(?:het\s+)?product\s+dat\s+ik\s+net\s+heb\s+(?:gearchiveerd|aangemaakt|toegevoegd|verwijderd)/i,
  // Haitian Creole
  /\b(pwodwi\s+sa\s+a|menm\s+nan|premye\s+a|dezy[èe]m\s+nan|twazy[èe]m\s+nan|sa\s+m\s+te\s+mansyone\s+a|konbyen\s+li\s+koute|chanje\s+pri\s+li|ajoute\s+\d+\s+ank[òo]|restore\s+li|rekipere\s+li)\b/i,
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

  // FIX 04: When user refers to an archived product or asks to restore it ("el producto que acabo de archivar", "restáuralo", "restore it")
  if (ARCHIVED_INTENT_RE.test(clean)) {
    if (memory.lastArchivedProduct) return memory.lastArchivedProduct;
    if (memory.activeProduct?.archived) return memory.activeProduct;
    const recentArchived = memory.recentProducts.find((p) => p.archived);
    if (recentArchived) return recentArchived;
  }

  // Prefer lastListedProducts (exact order shown to user) for ordinal picks ("el primero", "el segundo", "el tercero")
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
  /^\s*(?:solo\s+|s[oó]lo\s+|only\s+|just\s+|ver\s+|mu[eé]strame\s+|show\s+)?(?:los\s+|las\s+|the\s+|os\s+|les\s+|i\s+|die\s+|de\s+)?(?:agotados|sin\s+stock|out\s+of\s+stock|esgotados|en\s+rupture|esauriti|ausverkauft|uitverkocht|sa\s+ki\s+fini(?:\s+yo)?)\s*[.!?]*$/i;

const LOW_STOCK_FOLLOWUP_RE =
  /^\s*(?:solo\s+|s[oó]lo\s+|only\s+|just\s+|ver\s+|mu[eé]strame\s+|show\s+)?(?:los\s+de\s+|los\s+con\s+|the\s+|os\s+de\s+|ceux\s+en\s+|quelli\s+con\s+)?(?:stock\s+bajo|bajo\s+stock|low\s+stock|estoque\s+baixo|stock\s+faible|scorte\s+basse|niedriger?\s+bestand|lage\s+voorraad|ti\s+st[òo]k)\s*[.!?]*$/i;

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
 * such as "solo el total", "la lista", "los agotados", "el primero", "sí", "no".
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
    memory.lastQueryTopic === 'sales_history' ||
    (!isInventoryContext && METRICS_QUESTION_HINT_RE.test(combinedPriorText));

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

  // 3. Ordinal selection ("el primero", "el segundo", "el tercero")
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
 * H10 — Native multi-turn message builder (replaces dumping history inside a single JSON blob).
 * Keeps system prompt + compact structured memory/context + clean native user/assistant turns.
 * Treats voice transcriptions and typed text identically in one unified history.
 */
export function buildStructuredConversationMessages(params: {
  systemPrompt: string;
  contextSnapshot: Record<string, unknown>;
  memory: ConversationMemory;
  history: Array<{ role: 'user' | 'assistant'; content: string; isAudioOnly?: boolean }>;
  currentUserMessage: string;
  maxHistoryTurns?: number;
}): ChatTurn[] {
  const maxTurns = params.maxHistoryTurns ?? 12;
  const compactMemory = {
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
    lastListedProducts: params.memory.lastListedProducts.slice(0, 6).map((p, idx) => ({
      position: idx + 1,
      id: p.id,
      name: p.name,
      archived: p.archived || false,
    })),
    recentProducts: params.memory.recentProducts.slice(0, 6).map((p) => ({
      id: p.id,
      name: p.name,
      archived: p.archived || false,
    })),
    currentIntent: params.memory.currentIntent,
    lastQueryTopic: params.memory.lastQueryTopic,
    lastAssistantQuestion: params.memory.lastAssistantQuestion,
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

  const recentTurns = params.history.slice(-maxTurns);
  for (const turn of recentTurns) {
    const content = String(turn.content || '').trim();
    if (!content) continue;
    // Skip legacy broken voice placeholder rows so old DB history never tricks the model into thinking a voice note was a file
    if (turn.role === 'user' && turn.isAudioOnly && LEGACY_FILE_PLACEHOLDER_RE.test(content)) {
      continue;
    }
    messages.push({
      role: turn.role === 'assistant' ? 'assistant' : 'user',
      content: content.slice(0, 1400),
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
