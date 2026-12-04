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

export interface ConversationMemory {
  version: 2;
  activeProduct: ProductMemoryRef | null;
  lastArchivedProduct: ProductMemoryRef | null;
  recentProducts: ProductMemoryRef[];
  currentIntent: string | null;
  pendingDraft: PendingDraftMemory | null;
  pendingImport: PendingImportMemory | null;
  lastTools: ToolResultMemory[];
  preferredLanguage: SupportedLang | null;
  updatedAt: string;
}

export function createEmptyMemory(): ConversationMemory {
  return {
    version: 2,
    activeProduct: null,
    lastArchivedProduct: null,
    recentProducts: [],
    currentIntent: null,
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

  return {
    version: 2,
    activeProduct,
    lastArchivedProduct,
    recentProducts,
    currentIntent: typeof obj.currentIntent === 'string' ? obj.currentIntent : null,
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
    currentIntent?: string | null;
    pendingDraft?: PendingDraftMemory | null;
    pendingImport?: PendingImportMemory | null;
    addTool?: { tool: string; summary: string };
    preferredLanguage?: SupportedLang | null;
  }
): ConversationMemory {
  const now = new Date().toISOString();
  const nextRecent: ProductMemoryRef[] = [...prev.recentProducts];

  const upsertRecent = (p: {
    id: string;
    name: string;
    sku?: string | null;
    barcode?: string | null;
    archived?: boolean;
  }) => {
    const idx = nextRecent.findIndex((x) => x.id === p.id);
    const ref: ProductMemoryRef = {
      id: p.id,
      name: p.name,
      sku: p.sku ?? null,
      barcode: p.barcode ?? null,
      archived: Boolean(p.archived),
      lastSeenAt: now,
    };
    if (idx >= 0) nextRecent.splice(idx, 1);
    nextRecent.unshift(ref);
  };

  if (patch.addProducts) {
    for (const p of patch.addProducts) {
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
    activeProduct = {
      id: patch.addProducts[0].id,
      name: patch.addProducts[0].name,
      sku: patch.addProducts[0].sku ?? null,
      barcode: patch.addProducts[0].barcode ?? null,
      archived: Boolean(patch.addProducts[0].archived),
      lastSeenAt: now,
    };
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
    currentIntent:
      patch.currentIntent !== undefined ? patch.currentIntent : prev.currentIntent,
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

// Detect anaphoric references across all 8 languages ("¿y cuánto cuesta?", "cámbiale el precio", "agrega 20 más", "elimina ese producto", "el producto que acabo de archivar", "el que te mencioné", "mejor ponle 250")
const ANAPHORA_PATTERNS: RegExp[] = [
  // Spanish
  /\b(ese|esa|eso|este|esta|aquel|aquella|el\s+mismo|la\s+misma|el\s+anterior|el\s+primero|el\s+segundo|el\s+que\s+te\s+mencion[eé]|el\s+que\s+vimos|de\s+ese|a\s+ese)\b/i,
  /(?:el|la)?\s*(?:producto|art[ií]culo)?\s*que\s+(?:acabo|acabamos)\s+de\s+(?:archivar|eliminar|crear|agregar|editar|actualizar)/i,
  /\b(?:reci[eé]n\s+archivado|que\s+archiv[eé]|que\s+se\s+archiv[oó]|archivado\s+(?:antes|recientemente)|el\s+[uú]ltimo\s+(?:producto\s+)?archivado)\b/i,
  /\b(c[aá]mbiale|ponle|s[uú]bele|b[aá]jale|agr[eé]gale|qu[ií]tale|desc[uú]entale|elim[ií]nalo|arch[ií]valo|rest[aá]uralo|recup[eé]ralo|desarch[ií]valo|v[eé]ndelo|actual[ií]zalo)\b/i,
  /^\s*[¿?]?\s*(y\s+)?(cu[aá]nto\s+(cuesta|vale|hay|quedan|tenemos|tiene)|qu[eé]\s+(precio|stock|categor[ií]a)\s+tiene|agrega\s+\d+\s+m[aá]s|a[ñn]ade\s+\d+\s+m[aá]s|quita\s+\d+|mejor\s+pon(lo|le)?\s+)/i,
  // English
  /\b(that\s+one|this\s+one|that\s+product|the\s+same\s+one|the\s+one\s+i\s+mentioned|the\s+previous\s+one|its\s+price|its\s+stock|delete\s+it|archive\s+it|restore\s+it|unarchive\s+it|update\s+it)\b/i,
  /(?:the\s+)?(?:product|item)\s+(?:that\s+)?(?:i\s+)?just\s+(?:archived|deleted|created|added|updated)/i,
  /\b(?:just\s+archived|recently\s+archived|last\s+archived\s+(?:product|item))\b/i,
  /^\s*(and\s+)?(how\s+much\s+(is\s+it|does\s+it\s+cost)|what'?s\s+its\s+(price|stock)|add\s+\d+\s+more|change\s+its\s+price|set\s+it\s+to\s+)/i,
  // Portuguese
  /\b(esse|essa|este|esta|o\s+mesmo|o\s+que\s+eu\s+mencionei|muda\s+o\s+pre[çc]o\s+dele|adiciona\s+\d+\s+a\s+mais|quanto\s+custa\b|arquiva\s+ele|restaura\s+ele)\b/i,
  /(?:o\s+)?produto\s+que\s+(?:eu\s+)?acabei\s+de\s+(?:arquivar|criar|adicionar|excluir)/i,
  /\b(?:rec[eé]m[- ]arquivado|[uú]ltimo\s+produto\s+arquivado)\b/i,
  // French
  /\b(celui[- ]l[àa]|celle[- ]l[àa]|ce\s+produit|le\s+m[êe]me|celui\s+que\s+j'ai\s+mentionn[ée]|change\s+son\s+prix|combien\s+(co[ûu]te[- ]t[- ]il|il\s+en\s+reste)|ajoute\s+\d+\s+de\s+plus|restaure[- ]le)\b/i,
  /(?:le\s+)?produit\s+que\s+je\s+viens\s+d['’](?:archiver|cr[ée]er|ajouter|supprimer)/i,
  // Italian
  /\b(quello|quella|questo\s+prodotto|lo\s+stesso|quello\s+che\s+ho\s+menzionato|cambiagli\s+il\s+prezzo|quanto\s+costa\b|aggiungi\s+\d+\s+in\s+pi[ùu]|ripristinalo)\b/i,
  /(?:il\s+)?prodotto\s+che\s+ho\s+appena\s+(?:archiviato|creato|aggiunto|eliminato)/i,
  // German
  /\b(das\s+gleiche|dieses\s+produkt|das\s+vorherige|[äa]ndere\s+den\s+preis\s+davon|wie\s+viel\s+kostet\s+es|f[üu]ge\s+\d+\s+mehr\s+hinzu|stelle\s+es\s+wieder\s+her)\b/i,
  /(?:das\s+)?produkt,?\s+das\s+ich\s+gerade\s+(?:archiviert|erstellt|hinzugef[üu]gt|gel[öo]scht)\s+habe/i,
  /\b(?:gerade\s+archiviert|k[üu]rzlich\s+archiviert)\b/i,
  // Dutch
  /\b(dat\s+product|dezelfde|die\s+ik\s+noemde|hoeveel\s+kost\s+het|voeg\s+\d+\s+extra\s+toe|wijzig\s+de\s+prijs\s+ervan|herstel\s+het)\b/i,
  /(?:het\s+)?product\s+dat\s+ik\s+net\s+heb\s+(?:gearchiveerd|aangemaakt|toegevoegd|verwijderd)/i,
  // Haitian Creole
  /\b(pwodwi\s+sa\s+a|menm\s+nan|sa\s+m\s+te\s+mansyone\s+a|konbyen\s+li\s+koute|chanje\s+pri\s+li|ajoute\s+\d+\s+ank[òo]|restore\s+li|rekipere\s+li)\b/i,
  /pwodwi\s+m(?:wen)?\s+f[èe]k\s+(?:achive|kreye|ajoute|efase)/i,
];

const ARCHIVED_INTENT_RE =
  /(?:archiv|restaur|restore|unarchive|recupera|reactiva|desarchiva|arquiv|riprist|wiederherstell|herstel|achive|rekipere)/i;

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

  // Ordinal selection from recent list ("el segundo" / "the second one" / "el primero")
  if (/\b(segundo|second|deuxi[èe]me|secondo|zweite|tweede|dezy[èe]m)\b/i.test(clean)) {
    return memory.recentProducts[1] ?? memory.activeProduct ?? memory.recentProducts[0] ?? null;
  }
  if (/\b(tercero|third|troisi[èe]me|terzo|dritte|derde|twazy[èe]m)\b/i.test(clean)) {
    return memory.recentProducts[2] ?? memory.activeProduct ?? memory.recentProducts[0] ?? null;
  }
  if (/\b(primero|first|premier|primo|erste|eerste|premye)\b/i.test(clean)) {
    return memory.recentProducts[0] ?? memory.activeProduct ?? null;
  }

  return memory.activeProduct ?? memory.recentProducts[0] ?? null;
}

export interface ChatTurn {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

/**
 * H10 — Native multi-turn message builder (replaces dumping history inside a single JSON blob).
 * Keeps system prompt + compact structured memory/context + clean native user/assistant turns.
 */
export function buildStructuredConversationMessages(params: {
  systemPrompt: string;
  contextSnapshot: Record<string, unknown>;
  memory: ConversationMemory;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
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
    recentProducts: params.memory.recentProducts.slice(0, 6).map((p) => ({
      id: p.id,
      name: p.name,
      archived: p.archived || false,
    })),
    currentIntent: params.memory.currentIntent,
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
