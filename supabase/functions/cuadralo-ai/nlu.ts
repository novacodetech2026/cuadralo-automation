import { tAi } from './i18n.ts';

export type AccountLanguage = 'es' | 'en' | 'pt' | 'fr' | 'it' | 'de' | 'nl' | 'ht';
export type BusinessRole = 'owner' | 'admin' | 'employee';
export type AIActionKind =
  | 'sale'
  | 'expense'
  | 'stock'
  | 'product'
  | 'edit_product'
  | 'archive_product'
  | 'restore_product';
export type AIActionCardStatus = 'pending' | 'confirmed' | 'cancelled' | 'expired';
export type PaymentMethod = 'Efectivo' | 'Transferencia' | 'Tarjeta';
export type ExpenseCategory =
  | 'compras'
  | 'servicios'
  | 'transporte'
  | 'alquiler'
  | 'nomina'
  | 'impuestos'
  | 'marketing'
  | 'otros';

export interface CatalogProduct {
  id: string;
  name: string;
  stock: number;
  min_stock: number;
  price: number;
  cost_price?: number | null;
  unit?: string | null;
  category?: string | null;
  barcode?: string | null;
  sku?: string | null;
  description?: string | null;
  image_url?: string | null;
  archived_at?: string | null;
}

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
      stock: number;
      price: number;
      unit?: string;
      category?: string;
      imageUrl?: string;
      reason?: string;
      requiresOwnerPin: true;
    }
  | {
      kind: 'restore_product';
      productId: string;
      productName: string;
      stock: number;
      price: number;
      unit?: string;
      category?: string;
      imageUrl?: string;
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

export const SUPPORTED_LANGS = new Set<AccountLanguage>([
  'es',
  'en',
  'pt',
  'fr',
  'it',
  'de',
  'nl',
  'ht',
]);

export const PAYMENT_METHODS: PaymentMethod[] = ['Efectivo', 'Transferencia', 'Tarjeta'];

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'compras',
  'servicios',
  'transporte',
  'alquiler',
  'nomina',
  'impuestos',
  'marketing',
  'otros',
];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_GLOBAL_REGEX =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function normalizeLang(lang?: string | null): AccountLanguage {
  if (lang && SUPPORTED_LANGS.has(lang as AccountLanguage)) {
    return lang as AccountLanguage;
  }
  return 'es';
}

export function normalizeForSearch(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function singularizeToken(token: string): string {
  if (token.length <= 3) return token;
  if (token.endsWith('ies') && token.length > 4) return `${token.slice(0, -3)}y`;
  if (token.endsWith('ces') && token.length > 4) return `${token.slice(0, -3)}z`;
  if (token.endsWith('oes') && token.length > 4) return `${token.slice(0, -3)}ao`;
  if (token.endsWith('es') && token.length > 4 && !token.endsWith('tes') && !token.endsWith('les')) {
    return token.slice(0, -2);
  }
  if (token.endsWith('s') && !token.endsWith('ss') && !token.endsWith('us')) {
    return token.slice(0, -1);
  }
  return token;
}

// Optimal String Alignment (Damerau-Levenshtein) handles adjacent transpositions (e.g. "martlio" -> "martillo")
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

export interface CatalogMatchResult {
  exactMatch: CatalogProduct | null;
  candidates: CatalogProduct[];
  ambiguous: boolean;
}

export function findCatalogMatches(
  query: string,
  products: CatalogProduct[]
): CatalogMatchResult {
  const trimmed = query.trim();
  if (!trimmed || products.length === 0) {
    return { exactMatch: null, candidates: [], ambiguous: false };
  }

  const lowerTrimmed = trimmed.toLowerCase();

  // Exact UUID, Barcode, or SKU match (case-insensitive for SKU/barcode)
  const byExactCode = products.filter(
    (p) =>
      p.id === trimmed ||
      (p.barcode && p.barcode.trim().toLowerCase() === lowerTrimmed) ||
      (p.sku && p.sku.trim().toLowerCase() === lowerTrimmed)
  );
  if (byExactCode.length === 1) {
    return { exactMatch: byExactCode[0], candidates: [byExactCode[0]], ambiguous: false };
  }
  if (byExactCode.length > 1) {
    return { exactMatch: null, candidates: byExactCode.slice(0, 5), ambiguous: true };
  }

  const normQuery = normalizeForSearch(trimmed);
  if (!normQuery) {
    return { exactMatch: null, candidates: [], ambiguous: false };
  }

  const queryTokens = normQuery.split(' ').filter(Boolean);
  const singQuery = queryTokens.map(singularizeToken).join(' ');

  // Exact normalized or singularized name
  const exactNameMatches = products.filter((p) => {
    const normName = normalizeForSearch(p.name);
    const singName = normName.split(' ').map(singularizeToken).join(' ');
    return normName === normQuery || singName === singQuery;
  });
  if (exactNameMatches.length === 1) {
    return { exactMatch: exactNameMatches[0], candidates: exactNameMatches, ambiguous: false };
  }
  if (exactNameMatches.length > 1) {
    return { exactMatch: null, candidates: exactNameMatches.slice(0, 5), ambiguous: true };
  }

  // Score fuzzy/token/SKU/barcode matches
  const scored: Array<{ product: CatalogProduct; score: number }> = [];
  for (const product of products) {
    const normName = normalizeForSearch(product.name);
    const nameTokens = normName.split(' ').filter(Boolean);
    const singNameTokens = nameTokens.map(singularizeToken);
    const singQueryTokens = queryTokens.map(singularizeToken);
    const normSku = product.sku ? normalizeForSearch(product.sku) : '';
    const normBarcode = product.barcode ? normalizeForSearch(product.barcode) : '';

    let score = 0;

    if (normSku && (normSku === normQuery || normSku.includes(normQuery))) {
      score += normSku === normQuery ? 92 : 55;
    }
    if (normBarcode && (normBarcode === normQuery || normBarcode.includes(normQuery))) {
      score += normBarcode === normQuery ? 92 : 55;
    }

    if (normName.includes(normQuery)) {
      score += 75;
    } else if (normQuery.includes(normName) && normName.length >= 3) {
      score += 68;
    }

    let tokenHits = 0;
    for (const qt of singQueryTokens) {
      let bestTokenScore = 0;
      for (const nt of singNameTokens) {
        if (qt === nt) {
          bestTokenScore = Math.max(bestTokenScore, 40);
        } else if (nt.startsWith(qt) || qt.startsWith(nt)) {
          if (Math.min(qt.length, nt.length) >= 3) {
            bestTokenScore = Math.max(bestTokenScore, 30);
          }
        } else if (qt.length >= 4 && nt.length >= 4) {
          const dist = editDistance(qt, nt);
          const maxAllowed = Math.max(qt.length, nt.length) >= 6 ? 2 : 1;
          if (dist <= maxAllowed) {
            bestTokenScore = Math.max(bestTokenScore, 30 - dist * 6);
          }
        }
      }
      if (bestTokenScore > 0) {
        tokenHits++;
        score += bestTokenScore;
      }
    }

    // Whole-string fuzzy similarity for typos like "martilo" -> "martillo", "cmento" -> "cemento"
    if (
      queryTokens.length === 1 &&
      normQuery.length >= 4 &&
      Math.abs(normName.length - normQuery.length) <= 3
    ) {
      const fullDist = editDistance(singQuery, singNameTokens.join(' '));
      if (fullDist <= 2) {
        score = Math.max(score, 68 - fullDist * 10);
      }
    }

    if (tokenHits > 0 || score >= 45) {
      if (tokenHits === singQueryTokens.length) {
        score += 20;
      }
      score -= Math.max(0, nameTokens.length - queryTokens.length) * 4;
      scored.push({ product, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  if (scored.length === 0 || scored[0].score < 30) {
    return { exactMatch: null, candidates: [], ambiguous: false };
  }

  const top = scored[0];
  const closePeers = scored.filter(
    (item, idx) => idx > 0 && top.score - item.score <= 10 && item.score >= 30
  );

  if (closePeers.length > 0) {
    return {
      exactMatch: null,
      candidates: [top.product, ...closePeers.map((c) => c.product)].slice(0, 5),
      ambiguous: true,
    };
  }

  return {
    exactMatch: top.product,
    candidates: [top.product],
    ambiguous: false,
  };
}

// H8 — Natural confirmation/cancellation detection across all 8 languages while strictly guarding against parameter edits
export function detectPendingShortcut(text: string): 'confirm' | 'cancel' | 'none' {
  const rawTrimmed = String(text || '').trim();
  if (!rawTrimmed || /[?¿]/.test(rawTrimmed)) return 'none';

  const norm = normalizeForSearch(rawTrimmed);
  if (!norm) return 'none';

  // Reject overly long sentences that may contain nuanced instructions or ambiguity
  const words = norm.split(/\s+/).filter(Boolean);
  if (words.length > 8) return 'none';

  // Strict guard: any digit, spoken number, or modification/adversative/payment/field cue across all 8 languages
  // MUST be handled as a modification or clarification, NEVER as a confirmation of old params
  const AMBIGUOUS_ARTICLE_OR_PREP = new Set([
    'de',
    'un',
    'una',
    'um',
    'uma',
    'une',
    'ein',
    'een',
    'yon',
  ]);
  const hasSpokenQuantityCue = words.some(
    (w) => !AMBIGUOUS_ARTICLE_OR_PREP.has(w) && parseSpokenQuantityToken(w) !== null
  );
  if (
    /\d/.test(norm) ||
    hasSpokenQuantityCue ||
    /\b(pero|mejor|otro|otra|otros|otras|cambia|cambiar|cambiale|en vez|pon|ponlo|ponle|ponme|actualiza|edita|cantidad|precio|metodo|descuento|efectivo|tarjeta|transferencia|actually|instead|change|another|different|make it|set|price|quantity|discount|cash|card|transfer|but|muda|mudar|troca|outro|outra|preco|quantidade|dinheiro|cartao|mais|autre|modifie|modifier|prix|quantite|especes|carte|virement|ma|altro|altra|invece|cambia|prezzo|quantita|contanti|carta|bonifico|aber|stattdessen|andere|anderer|anderes|preis|menge|bargeld|karte|uberweisung|maar|wijzig|prijs|aantal|contant|kaart|overboeking|men|chanje|lot|pri|kantite|lajan|kat|transfe)\b/.test(
      norm
    )
  ) {
    return 'none';
  }

  const stripped = norm
    .replace(
      /\b(por favor|porfa|please|gracias|thank you|thanks|merci|obrigado|obrigada|grazie|danke|bitte|bedankt|alsjeblieft|mesi|tanpri|pues|entonces)\b/g,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();

  const candidates = stripped && stripped !== norm ? [norm, stripped] : [norm];

  // Explicit cancel phrases (checked before confirm so "no, olvídalo" or "no cancela" cancels cleanly)
  const cancelPhrases = new Set([
    // ES
    'no',
    'no cancel',
    'no cancelar',
    'no cancela',
    'no stop',
    'no gracias',
    'no olvidalo',
    'no dejalo',
    'no dejalo asi',
    'no descartar',
    'no anula',
    'no anular',
    'cancelar',
    'cancela',
    'cancela eso',
    'cancela esto',
    'cancelalo',
    'cancelar eso',
    'cancelar esto',
    'anular',
    'anula',
    'anula eso',
    'anulalo',
    'olvidalo',
    'dejalo',
    'dejalo asi',
    'no lo hagas',
    'no quiero',
    'descartar',
    'descarta',
    'descarta eso',
    // EN
    'cancel',
    'cancel it',
    'cancel that',
    'cancel this',
    'stop',
    'abort',
    'discard',
    'discard it',
    'never mind',
    'nevermind',
    'forget it',
    'no thanks',
    'no cancel it',
    'no forget it',
    'dont do it',
    'do not do it',
    // PT
    'nao',
    'nao cancela',
    'nao cancelar',
    'cancela isso',
    'cancelar isso',
    'esquece',
    'nao esquece',
    'deixa pra la',
    'nao faz',
    // FR
    'non',
    'non annule',
    'non annuler',
    'annuler',
    'annule',
    'annule ca',
    'laisse tomber',
    'oublie',
    'oublie ca',
    // IT
    'annulla',
    'annulla tutto',
    'no annulla',
    'lascia perdere',
    'non farlo',
    // DE
    'nein',
    'nein abbrechen',
    'abbrechen',
    'abbruch',
    'vergiss es',
    'lass es',
    // NL
    'nee',
    'nee annuleer',
    'nee annuleren',
    'annuleren',
    'annuleer',
    'annuleer dit',
    'laat maar',
    // HT
    'non anile',
    'anile',
    'anile sa',
    'kite sa',
    'pa fe l',
  ]);

  // Explicit single-phrase confirmations across all 8 languages
  const confirmPhrases = new Set([
    // ES
    'si',
    'si claro',
    'si dale',
    'si confirma',
    'si confirmo',
    'si confirmar',
    'si hazlo',
    'si adelante',
    'si registralo',
    'si registra',
    'si registra la venta',
    'si registra eso',
    'si registrar la venta',
    'si registra el gasto',
    'si guarda',
    'si guardalo',
    'si perfecto',
    'si correcto',
    'claro que si',
    'claro dale',
    'perfecto hazlo',
    'perfecto confirma',
    'perfecto dale',
    'perfecto registralo',
    'perfecto registra la venta',
    'listo hazlo',
    'listo confirma',
    'listo dale',
    'ok dale',
    'ok confirmo',
    'ok confirma',
    'ok hazlo',
    'ok perfecto',
    'ok registra la venta',
    'dale',
    'confirmo',
    'confirma',
    'confirma eso',
    'confirmalo',
    'confirmar',
    'adelante',
    'hazlo',
    'registralo',
    'registra',
    'registra la venta',
    'registrar la venta',
    'registra eso',
    'guardalo',
    'correcto',
    'exacto',
    'vale',
    'bueno',
    'hecho',
    'ok',
    'oka',
    'okay',
    'claro',
    'listo',
    'perfecto',
    'de acuerdo',
    'va',
    'asi esta bien',
    'esta bien',
    'todo bien',
    // EN
    'yes',
    'yes go ahead',
    'yes do it',
    'yes confirm',
    'yes confirm it',
    'yes confirm that',
    'yes record it',
    'yes record the sale',
    'yes save it',
    'yes please',
    'yes correct',
    'yes perfect',
    'ok go ahead',
    'ok confirm',
    'ok confirm it',
    'ok do it',
    'perfect do it',
    'perfect confirm',
    'yep',
    'yeah',
    'yup',
    'confirm',
    'confirm it',
    'confirm that',
    'confirmed',
    'go ahead',
    'do it',
    'record it',
    'record the sale',
    'save it',
    'sure',
    'correct',
    'right',
    'perfect',
    'sounds good',
    'looks good',
    'all good',
    'agreed',
    'proceed',
    // PT
    'sim',
    'sim claro',
    'sim confirma',
    'sim confirme',
    'sim confirmar',
    'sim pode confirmar',
    'sim pode fazer',
    'pode confirmar',
    'pode registrar',
    'pode fazer',
    'perfeito',
    'perfeito confirma',
    'perfeito pode confirmar',
    'tudo certo',
    'certo',
    'beleza',
    'confirme',
    'combinado',
    // FR
    'oui',
    'oui merci',
    'oui confirme',
    'oui confirmer',
    'oui vas y',
    'oui fais le',
    'oui parfait',
    'd accord',
    'daccord',
    'parfait',
    'parfait confirme',
    'c est bon',
    'confirmer',
    'confirme',
    'vas y',
    'fais le',
    'exact',
    // IT
    'si conferma',
    'si confermo',
    'si procedi',
    'si perfetto',
    'confermo',
    'conferma',
    'perfetto',
    'perfetto conferma',
    'va bene',
    'va bene conferma',
    'd accordo',
    'giusto',
    'procedi',
    'esatto',
    // DE
    'ja',
    'ja bitte',
    'ja genau',
    'ja bestatigen',
    'ja bestatige',
    'ja mach es',
    'ja perfekt',
    'einverstanden',
    'perfekt',
    'bestatigen',
    'bestatige',
    'mach es',
    'alles klar',
    'stimmt',
    'richtig',
    // NL
    'ja bevestigen',
    'ja bevestig',
    'ja doe maar',
    'ja akkoord',
    'ja prima',
    'akkoord',
    'bevestig',
    'bevestigen',
    'prima',
    'klopt',
    'doe maar',
    'helemaal goed',
    // HT
    'wi',
    'wi konfime',
    'wi dako',
    'wi fe l',
    'dako',
    'dako konfime',
    'konfime',
    'konfime sa',
    'fe l',
    'li bon',
    'tout bon',
    'egzak',
  ]);

  // Also check clean compound confirm pattern: optional affirmative filler + explicit confirm action
  const compoundConfirmRe =
    /^(?:(?:si|ok|okay|claro|dale|perfecto|listo|vale|bueno|yes|yep|yeah|sure|perfect|sim|perfeito|oui|parfait|perfetto|va bene|ja|perfekt|prima|wi|dako)\s+)?(?:confirma|confirmo|confirmar|confirmalo|confirma eso|registra|registralo|registra la venta|registrar la venta|registra el gasto|registra esto|registra eso|hazlo|adelante|dale|confirm|confirm it|confirm that|go ahead|do it|proceed|record the sale|record it|pode confirmar|pode fazer|pode registrar|confirme|confirmer|vas y|fais le|conferma|confermo|procedi|bestatigen|bestatige|mach es|bevestigen|bevestig|doe maar|konfime|konfime sa|fe l)$/;

  const isCancel = candidates.some((c) => cancelPhrases.has(c));
  const isConfirm = candidates.some((c) => confirmPhrases.has(c) || compoundConfirmRe.test(c));

  // Ambiguous (contradictory signals) -> never auto-execute
  if (isCancel && isConfirm) return 'none';
  if (isCancel) return 'cancel';
  if (isConfirm) return 'confirm';

  return 'none';
}

export function normalizePaymentMethod(raw?: string | null): PaymentMethod | null {
  if (!raw) return null;
  const norm = normalizeForSearch(raw);
  if (!norm) return null;
  if (/(efectivo|cash|contado|dinheiro|especes|contanti|bargeld|contant|lajan kach)/.test(norm)) {
    return 'Efectivo';
  }
  if (/(transfer|transf|banco|zelle|ach|sinpe|spei|bizum|pix|virement|bonifico|overboeking)/.test(norm)) {
    return 'Transferencia';
  }
  if (/(tarjeta|card|credit|debit|debito|credito|cartao|carte|carta|karte|kaart|kat)/.test(norm)) {
    return 'Tarjeta';
  }
  return null;
}

export function inferExpenseCategory(text?: string | null): ExpenseCategory {
  const norm = normalizeForSearch(text || '');
  if (!norm) return 'otros';
  if (/(transporte|transport|uber|taxi|combustible|gasolina|gasoil|pasaje|flete|envio|delivery|peaje|moto|carro)/.test(norm)) {
    return 'transporte';
  }
  if (/(luz|electric|agua|internet|wifi|telefon|celular|cable|energia|gas\b|servicio)/.test(norm)) {
    return 'servicios';
  }
  if (/(alquiler|renta|local|arriendo|rent|lease)/.test(norm)) {
    return 'alquiler';
  }
  if (/(nomina|sueldo|salario|empleado|pago personal|quincena|payroll)/.test(norm)) {
    return 'nomina';
  }
  if (/(impuesto|itbis|dgii|iva|isr|tax|tributo|aduana)/.test(norm)) {
    return 'impuestos';
  }
  if (/(marketing|publicidad|anuncio|ads|instagram|facebook|tiktok|volante|promo)/.test(norm)) {
    return 'marketing';
  }
  if (/(compra|mercancia|proveedor|suplidor|inventario|insumo|material|reposicion|reponer)/.test(norm)) {
    return 'compras';
  }
  return 'otros';
}

const ROBOTIC_VOICE_PREFIX_PATTERNS: RegExp[] = [
  // ES
  /^(?:he\s+(?:le[ií]do|recibido|revisado|escuchado)\s+(?:la\s+|tu\s+|el\s+)?(?:transcripci[oó]n|nota\s+de\s+voz|mensaje\s+de\s+voz|audio)(?:\s+que\s+(?:enviaste|mandaste))?\s*[:.,;-]\s*)/i,
  /^(?:seg[uú]n|de\s+acuerdo\s+con|con\s+base\s+en)\s+(?:la\s+|tu\s+|el\s+)?(?:transcripci[oó]n|nota\s+de\s+voz|mensaje\s+de\s+voz|audio)\s*[,:;-]\s*/i,
  /^(?:gracias\s+por\s+(?:tu\s+|la\s+|el\s+)?(?:nota\s+de\s+voz|mensaje\s+de\s+voz|audio)\s*[.,!:-]\s*)/i,
  // EN
  /^(?:i(?:'ve|\s+have)?\s+(?:read|received|reviewed|listened\s+to|heard)\s+(?:the\s+|your\s+)?(?:transcription|transcript|voice\s+note|voice\s+message|audio(?:\s+clip)?)\s*[:.,;-]\s*)/i,
  /^(?:based\s+on|according\s+to)\s+(?:the\s+|your\s+)?(?:transcription|transcript|voice\s+note|voice\s+message|audio)\s*[,:;-]\s*/i,
  // PT
  /^(?:(?:eu\s+)?(?:li|recebi|ouvi)\s+(?:a\s+|sua\s+|o\s+|seu\s+)?(?:transcri[cç][aã]o|nota\s+de\s+voz|[aá]udio)\s*[:.,;-]\s*)/i,
  /^(?:segundo|de\s+acordo\s+com)\s+(?:a\s+|sua\s+|o\s+|seu\s+)?(?:transcri[cç][aã]o|nota\s+de\s+voz|[aá]udio)\s*[,:;-]\s*/i,
  // FR
  /^(?:j'ai\s+(?:lu|re[cç]u|[eé]cout[eé])\s+(?:la\s+|votre\s+|ta\s+|le\s+|l')?(?:transcription|note\s+vocale|message\s+vocal|audio)\s*[:.,;-]\s*)/i,
  /^(?:selon|d'apr[eè]s)\s+(?:la\s+|votre\s+|ta\s+|le\s+|l')?(?:transcription|note\s+vocale|message\s+vocal|audio)\s*[,:;-]\s*/i,
  // IT
  /^(?:ho\s+(?:letto|ricevuto|ascoltato)\s+(?:la\s+|il\s+|tuo\s+|tua\s+)?(?:trascrizione|nota\s+vocale|messaggio\s+vocale|audio)\s*[:.,;-]\s*)/i,
  /^(?:secondo|in\s+base\s+a(?:lla)?)\s+(?:la\s+|tua\s+|il\s+|tuo\s+)?(?:trascrizione|nota\s+vocale|messaggio\s+vocale|audio)\s*[,:;-]\s*/i,
  // DE
  /^(?:ich\s+habe\s+(?:die\s+|deine\s+|ihre\s+|das\s+)?(?:transkription|sprachnachricht|audio)\s+(?:gelesen|geh[oö]rt|erhalten)\s*[:.,;-]\s*)/i,
  /^(?:laut|gem[aä][sß])\s+(?:der\s+|deiner\s+|ihrer\s+)?(?:transkription|sprachnachricht|audio)\s*[,:;-]\s*/i,
  // NL
  /^(?:ik\s+heb\s+(?:de\s+|je\s+|uw\s+|het\s+)?(?:transcriptie|spraakbericht|audio)\s+(?:gelezen|beluisterd|ontvangen)\s*[:.,;-]\s*)/i,
  /^(?:volgens|op\s+basis\s+van)\s+(?:de\s+|je\s+|uw\s+|het\s+)?(?:transcriptie|spraakbericht|audio)\s*[,:;-]\s*/i,
  // HT
  /^(?:mwen\s+(?:li|tande|resevwa)\s+(?:transkripsyon|n[oò]t\s+vokal|odyo)(?:\s+ou)?\s+(?:an|a)\s*[:.,;-]\s*)/i,
  /^(?:dapre)\s+(?:transkripsyon|n[oò]t\s+vokal|odyo)(?:\s+ou)?\s+(?:an|a)\s*[,:;-]\s*/i,
];

export function stripRoboticVoiceMetaPhrases(text: string): string {
  let result = String(text || '').trim();
  if (!result) return '';
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    for (const pattern of ROBOTIC_VOICE_PREFIX_PATTERNS) {
      const next = result.replace(pattern, '').trim();
      if (next !== result && next.length > 0) {
        result = next.charAt(0).toUpperCase() + next.slice(1);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return result;
}

const ROBOTIC_CLOSING_FILLER_PATTERNS: RegExp[] = [
  /\s*(?:¿\s*hay\s+algo\s+m[aá]s\s+en\s+lo\s+que\s+pueda\s+ayudarte\??|¿\s*te\s+puedo\s+ayudar\s+en\s+algo\s+m[aá]s\??|¿\s*necesitas\s+algo\s+m[aá]s\??|¿\s*deseas\s+algo\s+m[aá]s\??)\s*$/i,
  /\s*(?:is\s+there\s+anything\s+else\s+i\s+can\s+help(?:\s+you)?\s+with\??|let\s+me\s+know\s+if\s+you\s+need\s+anything\s+else[.!]?|how\s+else\s+can\s+i\s+help\s+you\??)\s*$/i,
  /\s*(?:posso\s+ajudar\s+em\s+mais\s+alguma\s+coisa\??|h[aá]\s+mais\s+alguma\s+coisa\s+em\s+que\s+possa\s+ajudar\??)\s*$/i,
  /\s*(?:puis-je\s+vous\s+aider\s+pour\s+autre\s+chose\??|avez-vous\s+besoin\s+d'autre\s+chose\??)\s*$/i,
  /\s*(?:c'[eè]\s+qualcos'altro\s+in\s+cui\s+posso\s+aiutarti\??|posso\s+aiutarti\s+con\s+altro\??)\s*$/i,
  /\s*(?:kann\s+ich\s+(?:dir|ihnen)\s+sonst\s+noch\s+helfen\??|gibt\s+es\s+noch\s+etwas,\s+wobei\s+ich\s+helfen\s+kann\??)\s*$/i,
  /\s*(?:kan\s+ik\s+(?:je|u)\s+verder\s+nog\s+ergens\s+mee\s+helpen\??|heb\s+je\s+nog\s+iets\s+anders\s+nodig\??)\s*$/i,
  /\s*(?:[eè]ske\s+gen\s+l[òo]t\s+bagay\s+mwen\s+ka\s+ede\s+w\s+av[èe]k\s+li\??)\s*$/i,
];

export function sanitizeAssistantProse(text: string): string {
  if (!text) return '';
  let clean = text
    .replace(/\n?\[action:[0-9a-f-]{36}\]/gi, '')
    .replace(/Operación pendiente de confirmación:[\s\S]*/gi, '')
    .replace(/\b(CONFIRMAR|CANCELAR)\s+[0-9a-f-]{8,}\b/gi, '')
    .replace(UUID_GLOBAL_REGEX, '')
    .trim();

  // Strip raw JSON code blocks or lone JSON payload objects leaked into prose
  clean = clean.replace(/```json[\s\S]*?```/gi, '').trim();
  if (clean.startsWith('{') && clean.endsWith('}')) {
    return '';
  }
  clean = stripRoboticVoiceMetaPhrases(clean);

  // Strip redundant robotic closing filler ONLY when preceded by substantive prose
  for (const fillerRe of ROBOTIC_CLOSING_FILLER_PATTERNS) {
    const stripped = clean.replace(fillerRe, '').trim();
    if (stripped.length >= 16 && stripped !== clean) {
      clean = stripped;
      break;
    }
  }

  return clean.replace(/\n{3,}/g, '\n\n').trim();
}

export function getCurrencyPrefix(currency = 'DOP'): string {
  const upper = (currency || 'DOP').toUpperCase();
  const map: Record<string, string> = {
    DOP: 'RD$',
    USD: '$',
    EUR: '€',
    MXN: 'MX$',
    COP: 'COP$',
    BRL: 'R$',
    GBP: '£',
    HTG: 'G',
  };
  return map[upper] ?? `${upper} `;
}

export function formatMoney(amount: number, currency = 'DOP', lang: AccountLanguage = 'es'): string {
  const localeMap: Record<AccountLanguage, string> = {
    es: 'es-DO',
    en: 'en-US',
    pt: 'pt-BR',
    fr: 'fr-FR',
    it: 'it-IT',
    de: 'de-DE',
    nl: 'nl-NL',
    ht: 'fr-HT',
  };
  const formatted = new Intl.NumberFormat(localeMap[lang] || 'es-DO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
  return `${getCurrencyPrefix(currency)}${formatted}`;
}

export interface UILabels {
  actionTitles: Partial<Record<AIActionKind, string>>;
  cardSubtitles: Record<AIActionCardStatus, string>;
  fields: {
    product: string;
    items: string;
    quantity: string;
    unitPrice: string;
    total: string;
    paymentMethod: string;
    stockChange: string;
    description: string;
    amount: string;
    category: string;
    date: string;
    reason: string;
    name: string;
    price: string;
    stock: string;
    minStock: string;
  };
  paymentLabels: Record<PaymentMethod, string>;
  categoryLabels: Record<ExpenseCategory, string>;
  stockModes: { add: string; remove: string };
  unitsWord: string;
  proposedIntro: string;
  updatedIntro: string;
  cancelledReply: string;
  alreadyResolvedReply: string;
  lowStockWarning: (name: string, remaining: number) => string;
  outOfStockWarning: (name: string) => string;
}

const LABELS: Record<AccountLanguage, UILabels> = {
  es: {
    actionTitles: {
      sale: 'Registrar venta',
      expense: 'Registrar gasto',
      stock: 'Ajustar inventario',
      product: 'Agregar producto',
      edit_product: 'Editar producto',
    },
    cardSubtitles: {
      pending: 'Pendiente de tu confirmación',
      confirmed: 'Confirmada y registrada',
      cancelled: 'Cancelada',
      expired: 'Expirada (vuelve a solicitarla si aún la necesitas)',
    },
    fields: {
      product: 'Producto',
      items: 'Artículos',
      quantity: 'Cantidad',
      unitPrice: 'Precio unitario',
      total: 'Total',
      paymentMethod: 'Método de pago',
      stockChange: 'Disponibilidad',
      description: 'Descripción',
      amount: 'Monto',
      category: 'Categoría',
      date: 'Fecha',
      reason: 'Motivo',
      name: 'Nombre',
      price: 'Precio',
      stock: 'Stock inicial',
      minStock: 'Stock mínimo',
    },
    paymentLabels: {
      Efectivo: 'Efectivo',
      Transferencia: 'Transferencia',
      Tarjeta: 'Tarjeta',
    },
    categoryLabels: {
      compras: 'Compras',
      servicios: 'Servicios',
      transporte: 'Transporte',
      alquiler: 'Alquiler',
      nomina: 'Nómina',
      impuestos: 'Impuestos',
      marketing: 'Marketing',
      otros: 'Otros',
    },
    stockModes: { add: 'Entrada', remove: 'Salida' },
    unitsWord: 'unidades',
    proposedIntro: 'Aquí tienes el resumen listo. ¿Confirmamos esta operación?',
    updatedIntro: 'Actualicé los datos. Revisa el resumen y confirma cuando quieras:',
    cancelledReply: 'Entendido, cancelé esa operación. Avísame si necesitas hacer otro registro.',
    alreadyResolvedReply: 'Esa operación ya fue procesada o expiró.',
    lowStockWarning: (name, remaining) =>
      `${name} quedará con stock bajo (${remaining} unidades).`,
    outOfStockWarning: (name) => `${name} quedará agotado después de esta operación.`,
  },
  en: {
    actionTitles: {
      sale: 'Record sale',
      expense: 'Record expense',
      stock: 'Adjust inventory',
      product: 'Add product',
      edit_product: 'Update product',
    },
    cardSubtitles: {
      pending: 'Waiting for your confirmation',
      confirmed: 'Confirmed and recorded',
      cancelled: 'Cancelled',
      expired: 'Expired (ask again if you still need it)',
    },
    fields: {
      product: 'Product',
      items: 'Items',
      quantity: 'Quantity',
      unitPrice: 'Unit price',
      total: 'Total',
      paymentMethod: 'Payment method',
      stockChange: 'Stock impact',
      description: 'Description',
      amount: 'Amount',
      category: 'Category',
      date: 'Date',
      reason: 'Reason',
      name: 'Name',
      price: 'Price',
      stock: 'Initial stock',
      minStock: 'Min stock',
    },
    paymentLabels: {
      Efectivo: 'Cash',
      Transferencia: 'Transfer',
      Tarjeta: 'Card',
    },
    categoryLabels: {
      compras: 'Purchases',
      servicios: 'Utilities & Services',
      transporte: 'Transport',
      alquiler: 'Rent',
      nomina: 'Payroll',
      impuestos: 'Taxes',
      marketing: 'Marketing',
      otros: 'Other',
    },
    stockModes: { add: 'Add stock', remove: 'Remove stock' },
    unitsWord: 'units',
    proposedIntro: 'Here is the summary. Ready to confirm this action?',
    updatedIntro: 'Updated! Check the summary and confirm whenever you are ready:',
    cancelledReply: 'Got it, I cancelled that action. Let me know if you need anything else.',
    alreadyResolvedReply: 'That action has already been processed or expired.',
    lowStockWarning: (name, remaining) =>
      `${name} will reach low stock (${remaining} units left).`,
    outOfStockWarning: (name) => `${name} will be out of stock after this action.`,
  },
  pt: {
    actionTitles: {
      sale: 'Registrar venda',
      expense: 'Registrar despesa',
      stock: 'Ajustar estoque',
      product: 'Adicionar produto',
      edit_product: 'Editar produto',
    },
    cardSubtitles: {
      pending: 'Aguardando sua confirmação',
      confirmed: 'Confirmada e registrada',
      cancelled: 'Cancelada',
      expired: 'Expirada',
    },
    fields: {
      product: 'Produto',
      items: 'Itens',
      quantity: 'Quantidade',
      unitPrice: 'Preço unitário',
      total: 'Total',
      paymentMethod: 'Forma de pagamento',
      stockChange: 'Estoque',
      description: 'Descrição',
      amount: 'Valor',
      category: 'Categoria',
      date: 'Data',
      reason: 'Motivo',
      name: 'Nome',
      price: 'Preço',
      stock: 'Estoque inicial',
      minStock: 'Estoque mínimo',
    },
    paymentLabels: {
      Efectivo: 'Dinheiro',
      Transferencia: 'Transferência',
      Tarjeta: 'Cartão',
    },
    categoryLabels: {
      compras: 'Compras',
      servicios: 'Serviços',
      transporte: 'Transporte',
      alquiler: 'Aluguel',
      nomina: 'Folha',
      impuestos: 'Impostos',
      marketing: 'Marketing',
      otros: 'Outros',
    },
    stockModes: { add: 'Entrada', remove: 'Saída' },
    unitsWord: 'unidades',
    proposedIntro: 'Aqui está o resumo pronto. Podemos confirmar?',
    updatedIntro: 'Dados atualizados. Confira e confirme quando quiser:',
    cancelledReply: 'Tudo certo, cancelei essa operação. Me avise se precisar de algo.',
    alreadyResolvedReply: 'Essa operação já foi processada ou expirou.',
    lowStockWarning: (name, remaining) =>
      `${name} ficará com estoque baixo (${remaining} unidades).`,
    outOfStockWarning: (name) => `${name} ficará esgotado após esta operação.`,
  },
  fr: {
    actionTitles: {
      sale: 'Enregistrer une vente',
      expense: 'Enregistrer une dépense',
      stock: 'Ajuster le stock',
      product: 'Ajouter un produit',
      edit_product: 'Modifier le produit',
    },
    cardSubtitles: {
      pending: 'En attente de votre confirmation',
      confirmed: 'Confirmée et enregistrée',
      cancelled: 'Annulée',
      expired: 'Expirée',
    },
    fields: {
      product: 'Produit',
      items: 'Articles',
      quantity: 'Quantité',
      unitPrice: 'Prix unitaire',
      total: 'Total',
      paymentMethod: 'Mode de paiement',
      stockChange: 'Stock',
      description: 'Description',
      amount: 'Montant',
      category: 'Catégorie',
      date: 'Date',
      reason: 'Motif',
      name: 'Nom',
      price: 'Prix',
      stock: 'Stock initial',
      minStock: 'Stock minimum',
    },
    paymentLabels: {
      Efectivo: 'Espèces',
      Transferencia: 'Virement',
      Tarjeta: 'Carte',
    },
    categoryLabels: {
      compras: 'Achats',
      servicios: 'Services',
      transporte: 'Transport',
      alquiler: 'Loyer',
      nomina: 'Salaires',
      impuestos: 'Impôts',
      marketing: 'Marketing',
      otros: 'Autres',
    },
    stockModes: { add: 'Entrée', remove: 'Sortie' },
    unitsWord: 'unités',
    proposedIntro: 'Voici le récapitulatif. Souhaitez-vous confirmer ?',
    updatedIntro: 'C’est mis à jour. Vérifiez et confirmez quand vous êtes prêt :',
    cancelledReply: 'Compris, j’ai annulé cette opération.',
    alreadyResolvedReply: 'Cette opération a déjà été traitée ou a expiré.',
    lowStockWarning: (name, remaining) =>
      `${name} passera en stock faible (${remaining} unités).`,
    outOfStockWarning: (name) => `${name} sera en rupture de stock.`,
  },
  it: {
    actionTitles: {
      sale: 'Registra vendita',
      expense: 'Registra spesa',
      stock: 'Regola inventario',
      product: 'Aggiungi prodotto',
      edit_product: 'Modifica prodotto',
    },
    cardSubtitles: {
      pending: 'In attesa di conferma',
      confirmed: 'Confermata e registrata',
      cancelled: 'Annullata',
      expired: 'Scaduta',
    },
    fields: {
      product: 'Prodotto',
      items: 'Articoli',
      quantity: 'Quantità',
      unitPrice: 'Prezzo unitario',
      total: 'Totale',
      paymentMethod: 'Metodo di pagamento',
      stockChange: 'Giacenza',
      description: 'Descrizione',
      amount: 'Importo',
      category: 'Categoria',
      date: 'Data',
      reason: 'Motivo',
      name: 'Nome',
      price: 'Prezzo',
      stock: 'Giacenza iniziale',
      minStock: 'Scorta minima',
    },
    paymentLabels: {
      Efectivo: 'Contanti',
      Transferencia: 'Bonifico',
      Tarjeta: 'Carta',
    },
    categoryLabels: {
      compras: 'Acquisti',
      servicios: 'Servizi',
      transporte: 'Trasporto',
      alquiler: 'Affitto',
      nomina: 'Stipendi',
      impuestos: 'Tasse',
      marketing: 'Marketing',
      otros: 'Altro',
    },
    stockModes: { add: 'Carico', remove: 'Scarico' },
    unitsWord: 'unità',
    proposedIntro: 'Ecco il riepilogo pronto. Confermiamo?',
    updatedIntro: 'Dettagli aggiornati. Controlla e conferma quando vuoi:',
    cancelledReply: 'Capito, ho annullato l’operazione.',
    alreadyResolvedReply: 'Questa operazione è già stata elaborata o è scaduta.',
    lowStockWarning: (name, remaining) =>
      `${name} avrà scorte basse (${remaining} unità).`,
    outOfStockWarning: (name) => `${name} risulterà esaurito.`,
  },
  de: {
    actionTitles: {
      sale: 'Verkauf erfassen',
      expense: 'Ausgabe erfassen',
      stock: 'Bestand anpassen',
      product: 'Produkt hinzufügen',
      edit_product: 'Produkt bearbeiten',
    },
    cardSubtitles: {
      pending: 'Wartet auf Bestätigung',
      confirmed: 'Bestätigt und gespeichert',
      cancelled: 'Abgebrochen',
      expired: 'Abgelaufen',
    },
    fields: {
      product: 'Produkt',
      items: 'Artikel',
      quantity: 'Menge',
      unitPrice: 'Stückpreis',
      total: 'Gesamt',
      paymentMethod: 'Zahlungsart',
      stockChange: 'Bestand',
      description: 'Beschreibung',
      amount: 'Betrag',
      category: 'Kategorie',
      date: 'Datum',
      reason: 'Grund',
      name: 'Name',
      price: 'Preis',
      stock: 'Anfangsbestand',
      minStock: 'Mindestbestand',
    },
    paymentLabels: {
      Efectivo: 'Bar',
      Transferencia: 'Überweisung',
      Tarjeta: 'Karte',
    },
    categoryLabels: {
      compras: 'Einkauf',
      servicios: 'Dienste',
      transporte: 'Transport',
      alquiler: 'Miete',
      nomina: 'Löhne',
      impuestos: 'Steuern',
      marketing: 'Marketing',
      otros: 'Sonstiges',
    },
    stockModes: { add: 'Zugang', remove: 'Abgang' },
    unitsWord: 'Einheiten',
    proposedIntro: 'Hier ist die Zusammenfassung. Möchtest du bestätigen?',
    updatedIntro: 'Aktualisiert. Prüfe die Angaben und bestätige bei Bedarf:',
    cancelledReply: 'Verstanden, der Vorgang wurde abgebrochen.',
    alreadyResolvedReply: 'Dieser Vorgang wurde bereits verarbeitet oder ist abgelaufen.',
    lowStockWarning: (name, remaining) =>
      `${name} erreicht einen niedrigen Bestand (${remaining} Einheiten).`,
    outOfStockWarning: (name) => `${name} wird danach ausverkauft sein.`,
  },
  nl: {
    actionTitles: {
      sale: 'Verkoop registreren',
      expense: 'Uitgave registreren',
      stock: 'Voorraad aanpassen',
      product: 'Product toevoegen',
      edit_product: 'Product bewerken',
    },
    cardSubtitles: {
      pending: 'Wacht op jouw bevestiging',
      confirmed: 'Bevestigd en opgeslagen',
      cancelled: 'Geannuleerd',
      expired: 'Verlopen',
    },
    fields: {
      product: 'Product',
      items: 'Artikelen',
      quantity: 'Aantal',
      unitPrice: 'Stukprijs',
      total: 'Totaal',
      paymentMethod: 'Betaalmethode',
      stockChange: 'Voorraad',
      description: 'Beschrijving',
      amount: 'Bedrag',
      category: 'Categorie',
      date: 'Datum',
      reason: 'Reden',
      name: 'Naam',
      price: 'Prijs',
      stock: 'Beginvoorraad',
      minStock: 'Minimumvoorraad',
    },
    paymentLabels: {
      Efectivo: 'Contant',
      Transferencia: 'Overboeking',
      Tarjeta: 'Kaart',
    },
    categoryLabels: {
      compras: 'Inkoop',
      servicios: 'Diensten',
      transporte: 'Vervoer',
      alquiler: 'Huur',
      nomina: 'Lonen',
      impuestos: 'Belastingen',
      marketing: 'Marketing',
      otros: 'Overig',
    },
    stockModes: { add: 'Toevoegen', remove: 'Verwijderen' },
    unitsWord: 'stuks',
    proposedIntro: 'Hier is het overzicht. Zullen we dit bevestigen?',
    updatedIntro: 'Bijgewerkt. Controleer de gegevens en bevestig wanneer je wilt:',
    cancelledReply: 'Begrepen, ik heb die actie geannuleerd.',
    alreadyResolvedReply: 'Deze actie is al verwerkt of verlopen.',
    lowStockWarning: (name, remaining) =>
      `${name} krijgt een lage voorraad (${remaining} stuks).`,
    outOfStockWarning: (name) => `${name} is hierna uitverkocht.`,
  },
  ht: {
    actionTitles: {
      sale: 'Anrejistre vant',
      expense: 'Anrejistre depans',
      stock: 'Ajiste envantè',
      product: 'Ajoute pwodwi',
      edit_product: 'Modifye pwodwi',
    },
    cardSubtitles: {
      pending: 'Ap tann konfimasyon ou',
      confirmed: 'Konfime epi anrejistre',
      cancelled: 'Anile',
      expired: 'Ekspire',
    },
    fields: {
      product: 'Pwodwi',
      items: 'Atik yo',
      quantity: 'Kantite',
      unitPrice: 'Pri inite',
      total: 'Total',
      paymentMethod: 'Mòd peman',
      stockChange: 'Disponiblite',
      description: 'Deskripsyon',
      amount: 'Montan',
      category: 'Kategori',
      date: 'Dat',
      reason: 'Rezon',
      name: 'Non',
      price: 'Pri',
      stock: 'Stòk inisyal',
      minStock: 'Stòk minimòm',
    },
    paymentLabels: {
      Efectivo: 'Lajan kach',
      Transferencia: 'Transfè',
      Tarjeta: 'Kat',
    },
    categoryLabels: {
      compras: 'Acha',
      servicios: 'Sèvis',
      transporte: 'Transpò',
      alquiler: 'Lwaye',
      nomina: 'Salè',
      impuestos: 'Taks',
      marketing: 'Maketing',
      otros: 'Lòt',
    },
    stockModes: { add: 'Antre', remove: 'Sòti' },
    unitsWord: 'inite',
    proposedIntro: 'Men rezime operasyon an. Èske nou konfime li?',
    updatedIntro: 'Mwen mete detay yo ajou. Verifye epi konfime lè ou pare:',
    cancelledReply: 'Oke, mwen anile operasyon sa a.',
    alreadyResolvedReply: 'Operasyon sa a deja fèt oswa li ekspire.',
    lowStockWarning: (name, remaining) =>
      `${name} ap rete ak ti stòk (${remaining} inite).`,
    outOfStockWarning: (name) => `${name} ap fini nèt apre operasyon sa a.`,
  },
};

export function getLabels(lang: AccountLanguage): UILabels {
  return LABELS[lang] ?? LABELS.es;
}

export interface HydratedProposalSuccess {
  ok: true;
  kind: AIActionKind;
  dbPayload: Record<string, unknown>;
  editableData: AIEditableActionData;
}

export interface HydratedProposalFailure {
  ok: false;
  clarifyMessage: string;
  needsPaymentMethod?: boolean;
  ambiguousProducts?: CatalogProduct[];
  pendingSaleDraft?: Array<{
    productId: string;
    productName: string;
    quantity: number;
    unitPrice?: number;
  }>;
}

export type HydratedProposalResult = HydratedProposalSuccess | HydratedProposalFailure;

function resolveProductFromInputs(
  rawId: unknown,
  rawName: unknown,
  products: CatalogProduct[],
  lang: AccountLanguage,
  isArchivedLookup = false
): { product?: CatalogProduct; error?: string; ambiguousProducts?: CatalogProduct[] } {
  if (isUuid(rawId)) {
    const byId = products.find((p) => p.id === rawId);
    if (byId) return { product: byId };
  }
  const searchName =
    typeof rawName === 'string' && rawName.trim()
      ? rawName.trim()
      : typeof rawId === 'string' && !isUuid(rawId)
        ? rawId.trim()
        : '';

  if (searchName) {
    const match = findCatalogMatches(searchName, products);
    if (match.exactMatch) return { product: match.exactMatch };
    if (match.ambiguous && match.candidates.length > 0) {
      const opts = match.candidates.map((c) => `**${c.name}**`).join(', ');
      return {
        error: tAi(lang, 'prompt.ambiguousProduct', { query: searchName, options: opts }),
        ambiguousProducts: match.candidates,
      };
    }
    return {
      error: tAi(
        lang,
        isArchivedLookup ? 'prompt.archivedProductNotFound' : 'prompt.productNotFound',
        { query: searchName }
      ),
    };
  }

  return {
    error: tAi(
      lang,
      isArchivedLookup ? 'prompt.needRestoreTarget' : 'prompt.needSaleDetails'
    ),
  };
}

export function buildPaymentMethodPrompt(
  items: Array<{ quantity: number; productName: string }>,
  language: AccountLanguage
): string {
  const summary = items.map((i) => `${i.quantity} × ${i.productName}`).join(', ');
  if (language === 'es') {
    return `Venta de ${summary}. ¿Cómo recibiste el pago: efectivo, tarjeta o transferencia?`;
  }
  if (language === 'en') {
    return `Sale of ${summary}. How was the payment received: cash, card, or bank transfer?`;
  }
  if (language === 'pt') {
    return `Venda de ${summary}. Como o pagamento foi recebido: dinheiro, cartão ou transferência?`;
  }
  if (language === 'fr') {
    return `Vente de ${summary}. Comment le paiement a-t-il été reçu : espèces, carte ou virement ?`;
  }
  if (language === 'it') {
    return `Vendita di ${summary}. Come è stato ricevuto il pagamento: contanti, carta o bonifico?`;
  }
  if (language === 'de') {
    return `Verkauf von ${summary}. Wie wurde bezahlt: Bargeld, Karte oder Überweisung?`;
  }
  if (language === 'nl') {
    return `Verkoop van ${summary}. Hoe is er betaald: contant, kaart of overboeking?`;
  }
  return `Lavant ${summary}. Kijan kliyan an peye: lajan kach, kat oswa transfè?`;
}

const PAYMENT_TOKEN_MATCHERS: Array<{ method: PaymentMethod; regex: RegExp }> = [
  {
    method: 'Efectivo',
    regex: /\b(efectivo|cash|contado|dinheiro|especes|contanti|bargeld|contant|lajan kach)\b/g,
  },
  {
    method: 'Transferencia',
    regex:
      /\b(transferencia|transferencias|transfer|transf|virement|bonifico|overboeking|uberweisung|zelle|ach|sinpe|spei|pix|transfe)\b/g,
  },
  {
    method: 'Tarjeta',
    regex:
      /\b(tarjeta|tarjetas|card|credit|debit|debito|credito|cartao|carte|carta|karte|kaart|kat)\b/g,
  },
];

const PAYMENT_NEGATION_PREFIX_RE =
  /\b(?:en\s+vez\s+de|no\s+(?:en|con|por|va\s+en)|sin|instead\s+of|not\s+(?:by|in|with)?|rather\s+than|em\s+vez\s+de|nao\s+(?:em|com|no)|au\s+lieu\s+de|pas\s+(?:en|par)|invece\s+di|non\s+(?:in|con)|statt|anstatt|nicht\s+(?:in|mit|per)|in\s+plaats\s+van|niet\s+(?:met|in)|olye\s+de|pa\s+(?:ak|an))\s+(?:el\s+|la\s+|un\s+|una\s+|the\s+)?(?:efectivo|cash|contado|dinheiro|especes|contanti|bargeld|contant|lajan\s+kach|transferencia|transferencias|transfer|transf|virement|bonifico|overboeking|uberweisung|zelle|ach|sinpe|spei|pix|transfe|tarjeta|tarjetas|card|credit|debit|debito|credito|cartao|carte|carta|karte|kaart|kat)\b/g;

export function extractPaymentMethodFromText(text: string): PaymentMethod | null {
  const norm = normalizeForSearch(text);
  if (!norm) return null;

  // Strip negated/replaced payment method clauses first (e.g. "en vez de efectivo, tarjeta" -> "tarjeta")
  const effectiveNorm = norm.replace(PAYMENT_NEGATION_PREFIX_RE, ' ').replace(/\s+/g, ' ').trim();
  if (!effectiveNorm) return null;

  // Find all payment mentions and pick the LAST mention (natural corrective phrasing: "efectivo no, tarjeta")
  let bestMethod: PaymentMethod | null = null;
  let bestPos = -1;
  for (const { method, regex } of PAYMENT_TOKEN_MATCHERS) {
    regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(effectiveNorm)) !== null) {
      if (m.index >= bestPos) {
        bestPos = m.index;
        bestMethod = method;
      }
    }
  }
  return bestMethod;
}

/**
 * FASE 4 — Strict 4-tier payment method priority for conversational sales:
 * 1. Explicit method stated in the current turn
 * 2. Existing method on the active pending operation being edited
 * 3. Configured business default payment method (businesses.default_payment_method)
 * 4. null -> ask user (NEVER reuse a payment method from an earlier completed sale)
 */
export function resolveSalePaymentMethod(params: {
  explicit?: string | null;
  activeOperationPaymentMethod?: string | null;
  businessDefaultPaymentMethod?: string | null;
}): PaymentMethod | null {
  const fromExplicit = normalizePaymentMethod(params.explicit);
  if (fromExplicit) return fromExplicit;
  const fromActive = normalizePaymentMethod(params.activeOperationPaymentMethod);
  if (fromActive) return fromActive;
  const fromBusinessDefault = normalizePaymentMethod(params.businessDefaultPaymentMethod);
  if (fromBusinessDefault) return fromBusinessDefault;
  return null;
}

/**
 * Detects when a user explicitly abandons an active pending action AND introduces a new request
 * in the same turn (e.g. "Olvida eso, quiero registrar otra venta", "Forget that, show low stock").
 */
export function detectPendingAbandonmentAndNewIntent(text: string): {
  abandonsPending: boolean;
  remainderText: string;
} {
  const trimmed = String(text || '').trim();
  if (!trimmed) return { abandonsPending: false, remainderText: '' };

  const abandonRe =
    /^(?:olvida\s+eso|olv[ií]dalo|deja\s+eso|d[eé]jalo(?:\s+as[ií])?|cancela\s+eso|cancel[aá]lo|descarta\s+eso|no\s+hagas\s+eso|forget\s+(?:that|it)|never\s*mind|cancel\s+(?:that|it)|drop\s+(?:that|it)|esquece\s+isso|deixa\s+isso|cancela\s+isso|oublie\s+[cç]a|laisse\s+tomber|annule\s+[cç]a|lascia\s+stare|dimentica(?:lo)?|annulla\s+quello|vergiss\s+(?:das|es)|brich\s+das\s+ab|vergeet\s+(?:dat|het)|laat\s+maar|bliye\s+sa|anile\s+sa)\s*(?:[,.;:!\-]+\s*|\s+(?:mejor|quiero|ahora|dime|dame|mu[eé]strame|i\s+want|now|show|tell|quero|je\s+veux|voglio|ich\s+will|ik\s+wil|mwen\s+vle)\b)(.+)$/i;

  const match = trimmed.match(abandonRe);
  if (!match) return { abandonsPending: false, remainderText: trimmed };

  // Reconstruct clean remainder preserving leading verb if matched as separator
  const sepIdx = trimmed.indexOf(match[1]);
  const prefix = trimmed.slice(0, sepIdx);
  const trailingWordMatch = prefix.match(
    /\b(mejor|quiero|ahora|dime|dame|mu[eé]strame|i\s+want|now|show|tell|quero|je\s+veux|voglio|ich\s+will|ik\s+wil|mwen\s+vle)\s*$/i
  );
  const remainder = trailingWordMatch
    ? `${trailingWordMatch[1]} ${match[1]}`.trim()
    : match[1].trim();

  if (remainder.length < 3) {
    return { abandonsPending: false, remainderText: trimmed };
  }
  return { abandonsPending: true, remainderText: remainder };
}

export interface ExplicitSaleMatch {
  matched: true;
  quantity: number;
  product: CatalogProduct;
  unitPrice?: number;
  paymentMethod: PaymentMethod | null;
  stockError?: string;
  paymentPrompt?: string;
}

const SPOKEN_NUMBER_WORDS: Record<string, number> = {
  // Spanish
  un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7,
  ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15,
  dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20,
  veintiuno: 21, veintiun: 21, veintidos: 22, veintitres: 23, veinticuatro: 24,
  veinticinco: 25, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60,
  setenta: 70, ochenta: 80, noventa: 90, cien: 100,
  // English
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  // Portuguese
  um: 1, uma: 1, dois: 2, duas: 2, quatro: 4, sete: 7, oito: 8, nove: 9, dez: 10,
  onze: 11, doze: 12, treze: 13, quatorze: 14, quinze: 15, dezesseis: 16,
  dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40,
  cinquenta: 50,
  // French
  une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, sept: 7, huit: 8, neuf: 9, dix: 10,
  douze: 12, treize: 13, quatorze: 14, seize: 16, vingt: 20, trente: 30, quarante: 40,
  cinquante: 50,
  // Italian
  due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, dieci: 10,
  undici: 11, dodici: 12, venti: 20, trenta: 30, quaranta: 40, cinquanta: 50,
  // German
  ein: 1, eins: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, funf: 5, sechs: 6,
  sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwolf: 12, zwanzig: 20,
  dreissig: 30, vierzig: 40, funfzig: 50,
  // Dutch
  een: 1, twee: 2, vijf: 5, zes: 6, zeven: 7, negen: 9, tien: 10, twaalf: 12,
  twintig: 20, dertig: 30, veertig: 40, vijftig: 50,
  // Haitian Creole
  youn: 1, yon: 1, de: 2, twa: 3, kat: 4, senk: 5, sis: 6, set: 7, uit: 8, nef: 9,
  dis: 10, douz: 12, ven: 20, trant: 30, karant: 40, senkant: 50,
};

export type QuantityParse =
  | { kind: 'ok'; value: number }
  | { kind: 'precision' }
  | { kind: 'ambiguous' }
  | { kind: 'invalid' };

/** Quantities allow up to 3 decimals (numeric(14,3) in the database). */
export const MAX_QUANTITY_DECIMALS = 3;

export function isValidQuantity(n: number): boolean {
  if (!Number.isFinite(n) || n <= 0 || n > 99999999999) return false;
  return Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6;
}

/**
 * Parses a quantity written by a person ("2", "1.5", "1,5", "0.125").
 * Never alters the value: separators are never stripped; >3 decimals or a
 * thousands-vs-decimal ambiguity ("1.250") are reported, not guessed.
 */
export function parseQuantityText(raw: string): QuantityParse {
  const t = String(raw ?? '').trim();
  if (/^\d{1,11}$/.test(t)) return { kind: 'ok', value: Number(t) };
  let m = t.match(/^(\d{1,11})([.,])(\d+)$/);
  if (m) {
    const [, int, , frac] = m;
    if (frac.length > MAX_QUANTITY_DECIMALS) return { kind: 'precision' };
    if (frac.length === 3 && int !== '0') return { kind: 'ambiguous' };
    return { kind: 'ok', value: Number(`${int}.${frac}`) };
  }
  // Both separators: the rightmost one is the decimal separator ("1,250.5", "1.250,5")
  m = t.match(/^(\d{1,3}(?:,\d{3})+)\.(\d+)$/) || t.match(/^(\d{1,3}(?:\.\d{3})+),(\d+)$/);
  if (m) {
    if (m[2].length > MAX_QUANTITY_DECIMALS) return { kind: 'precision' };
    return { kind: 'ok', value: Number(`${m[1].replace(/[.,]/g, '')}.${m[2]}`) };
  }
  // Repeated same separator with 3-digit groups ("1,250,000" / "1.250.000") -> thousands
  if (/^\d{1,3}(?:,\d{3}){2,}$/.test(t) || /^\d{1,3}(?:\.\d{3}){2,}$/.test(t)) {
    return { kind: 'ok', value: Number(t.replace(/[.,]/g, '')) };
  }
  return { kind: 'invalid' };
}

/** Coerces an LLM/tool/payload value (number or string) into a quantity; NaN when unusable. Zero is allowed. */
export function coerceQuantity(v: unknown): number {
  if (typeof v === 'number') {
    return v === 0 || isValidQuantity(v) ? v : Number.NaN;
  }
  if (typeof v === 'string') {
    const r = parseQuantityText(v);
    return r.kind === 'ok' ? r.value : Number.NaN;
  }
  return Number.NaN;
}

export function parseSpokenQuantityToken(rawToken: string): number | null {
  const edgeTrimmed = rawToken.trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  if (/\d/.test(edgeTrimmed)) {
    const r = parseQuantityText(edgeTrimmed);
    return r.kind === 'ok' && r.value > 0 ? r.value : null;
  }
  const clean = rawToken
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
  if (!clean) return null;
  const mapped = SPOKEN_NUMBER_WORDS[clean];
  return mapped !== undefined ? mapped : null;
}

export interface ResolvedAudioFormat {
  canonicalMime: string;
  uploadMime: string;
  ext: string;
}

const AUDIO_MIME_FORMATS: Record<string, ResolvedAudioFormat> = {
  'audio/webm': { canonicalMime: 'audio/webm', uploadMime: 'audio/webm', ext: 'webm' },
  'video/webm': { canonicalMime: 'audio/webm', uploadMime: 'audio/webm', ext: 'webm' },
  'audio/mp4': { canonicalMime: 'audio/mp4', uploadMime: 'audio/mp4', ext: 'm4a' },
  'video/mp4': { canonicalMime: 'audio/mp4', uploadMime: 'audio/mp4', ext: 'm4a' },
  'audio/m4a': { canonicalMime: 'audio/mp4', uploadMime: 'audio/mp4', ext: 'm4a' },
  'audio/x-m4a': { canonicalMime: 'audio/mp4', uploadMime: 'audio/mp4', ext: 'm4a' },
  'audio/aac': { canonicalMime: 'audio/mp4', uploadMime: 'audio/mp4', ext: 'm4a' },
  'audio/x-aac': { canonicalMime: 'audio/mp4', uploadMime: 'audio/mp4', ext: 'm4a' },
  'audio/ogg': { canonicalMime: 'audio/ogg', uploadMime: 'audio/ogg', ext: 'ogg' },
  'audio/opus': { canonicalMime: 'audio/ogg', uploadMime: 'audio/ogg', ext: 'ogg' },
  'audio/mpeg': { canonicalMime: 'audio/mpeg', uploadMime: 'audio/mpeg', ext: 'mp3' },
  'audio/mp3': { canonicalMime: 'audio/mpeg', uploadMime: 'audio/mpeg', ext: 'mp3' },
  'audio/wav': { canonicalMime: 'audio/wav', uploadMime: 'audio/wav', ext: 'wav' },
  'audio/x-wav': { canonicalMime: 'audio/wav', uploadMime: 'audio/wav', ext: 'wav' },
  'audio/wave': { canonicalMime: 'audio/wav', uploadMime: 'audio/wav', ext: 'wav' },
  'audio/flac': { canonicalMime: 'audio/flac', uploadMime: 'audio/flac', ext: 'flac' },
};

const AUDIO_EXT_FORMATS: Record<string, ResolvedAudioFormat> = {
  webm: AUDIO_MIME_FORMATS['audio/webm'],
  opus: AUDIO_MIME_FORMATS['audio/ogg'],
  ogg: AUDIO_MIME_FORMATS['audio/ogg'],
  oga: AUDIO_MIME_FORMATS['audio/ogg'],
  mp4: AUDIO_MIME_FORMATS['audio/mp4'],
  m4a: AUDIO_MIME_FORMATS['audio/mp4'],
  aac: AUDIO_MIME_FORMATS['audio/mp4'],
  mp3: AUDIO_MIME_FORMATS['audio/mpeg'],
  mpeg: AUDIO_MIME_FORMATS['audio/mpeg'],
  wav: AUDIO_MIME_FORMATS['audio/wav'],
  flac: AUDIO_MIME_FORMATS['audio/flac'],
};

export function resolveAudioAttachmentFormat(
  rawMime?: string | null,
  fileName?: string | null
): ResolvedAudioFormat | null {
  const baseMime = String(rawMime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (baseMime && Object.hasOwn(AUDIO_MIME_FORMATS, baseMime)) {
    return AUDIO_MIME_FORMATS[baseMime];
  }
  const ext = String(fileName || '')
    .split('.')
    .pop()
    ?.trim()
    .toLowerCase();
  if (
    ext &&
    Object.hasOwn(AUDIO_EXT_FORMATS, ext) &&
    (!baseMime || baseMime === 'application/octet-stream' || baseMime.startsWith('audio/'))
  ) {
    return AUDIO_EXT_FORMATS[ext];
  }
  return null;
}

export function isAudioAttachmentMeta(
  rawMime?: string | null,
  fileName?: string | null
): boolean {
  const baseMime = String(rawMime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (baseMime.startsWith('audio/')) return true;
  return resolveAudioAttachmentFormat(rawMime, fileName) !== null;
}

export type AIAttachmentCategory = 'audio' | 'image' | 'document';

const IMAGE_EXT_REGEX = /\.(?:jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i;

export function classifyAttachmentCategory(
  rawMime?: string | null,
  fileName?: string | null
): AIAttachmentCategory {
  if (isAudioAttachmentMeta(rawMime, fileName)) {
    return 'audio';
  }
  const baseMime = String(rawMime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (baseMime.startsWith('image/') || IMAGE_EXT_REGEX.test(String(fileName || '').trim())) {
    return 'image';
  }
  return 'document';
}

export function partitionAttachments<
  T extends { mime?: string | null; name?: string | null },
>(items: T[]): { audio: T[]; images: T[]; documents: T[] } {
  const audio: T[] = [];
  const images: T[] = [];
  const documents: T[] = [];
  for (const item of items) {
    const category = classifyAttachmentCategory(item.mime, item.name);
    if (category === 'audio') audio.push(item);
    else if (category === 'image') images.push(item);
    else documents.push(item);
  }
  return { audio, images, documents };
}

const REVISION_NEW_INTENT_REGEX =
  /\b(cuantos|cuantas|cuanto|lista|listar|muestra|mostrar|ensena|busca|buscar|crea|crear|agrega|agregar|nuevo|nueva|vendi|vende|vender|gasto|gaste|archiva|archivar|elimina|eliminar|borra|borrar|restaura|restaurar|inventario|catalogo|reporte|resumen|ventas|agotados|bajo|how\s+many|show|list|search|create|add|new|sold|sell|expense|archive|delete|restore|inventory|summary|report|quantos|quantas|mostrar|criar|vendi|despesa|combien|montre|liste|creer|vendu|depense|quanti|mostra|crea|venduto|spesa|wie\s+viele|zeige|liste|erstelle|verkauft|ausgabe|hoeveel|toon|maak|verkocht|uitgave|konbyen|montre|lis|kreye|vann|depans)\b/i;

const REVISION_CUE_REGEX =
  /\b(mejor|que\s+sean|que\s+sea|cambia(?:lo|la|le|r)?|pon(?:lo|la|le|me)?|en\s+vez|sino|hazlo|actually|instead|make\s+it|change(?:\s+it)?|set(?:\s+it)?|melhor|muda|troca|coloca|plutot|change|mets|meglio|cambia|metti|lieber|andere|mach|liever|wijzig|zet|pito|chanje|fe\s+l)\b/i;

const REVISION_AMBIGUOUS_TOKENS = new Set([
  'de',
  'un',
  'una',
  'um',
  'uma',
  'une',
  'ein',
  'een',
  'yon',
  'set',
]);

function extractSingleRevisedQuantity(norm: string, allowUnitArticles = false): {
  quantity: number | null;
  ambiguous: boolean;
} {
  const tokens = norm.split(/\s+/).filter(Boolean);
  const found: number[] = [];
  for (const tok of tokens) {
    if (!allowUnitArticles && REVISION_AMBIGUOUS_TOKENS.has(tok)) continue;
    if (tok === 'de' || tok === 'set') continue;
    if (/^\d/.test(tok)) {
      const parsed = parseQuantityText(tok.replace(/[.,]+$/, ''));
      if (parsed.kind === 'ok') {
        if (parsed.value > 0 && parsed.value <= 100000) found.push(parsed.value);
      } else if (parsed.kind !== 'invalid') {
        return { quantity: null, ambiguous: true };
      }
      continue;
    }
    const spoken = parseSpokenQuantityToken(tok);
    if (spoken !== null) found.push(spoken);
  }
  if (found.length === 0) return { quantity: null, ambiguous: false };
  if (found.length > 1) return { quantity: null, ambiguous: true };
  return { quantity: found[0], ambiguous: false };
}

/**
 * Resolves short contextual revisions on an active pending action card (both voice & text),
 * e.g. "mejor siete", "que sean 7", "make it seven", "mejor por tarjeta", "mejor a 300".
 * Strictly returns null on questions or new intents so intent switching is never hijacked.
 */
export function parsePendingActionQuickRevision(
  text: string,
  pendingKind: AIActionKind,
  businessCurrency = 'DOP'
): Record<string, unknown> | null {
  const raw = String(text || '').trim();
  if (!raw || /[?¿]/.test(raw)) return null;
  if (pendingKind === 'archive_product' || pendingKind === 'restore_product') return null;

  const norm = normalizeForSearch(raw);
  if (!norm) return null;
  const words = norm.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 10) return null;

  // Never hijack a new query or write intent
  if (REVISION_NEW_INTENT_REGEX.test(norm)) return null;

  const hasCue = REVISION_CUE_REGEX.test(norm);
  const paymentMethod = extractPaymentMethodFromText(raw);

  // Explicit price/amount pattern ("mejor a 300", "ponlo a RD$250", "change price to 450")
  const explicitPriceMatch = raw.match(
    /(?:\b(?:a|at|@|to|para|por|pour|f[uü]r|voor|pou|precio|price|pre[cç]o|prix|prezzo|preis|prijs|pri|monto|amount)\s*(?:a|to|de|:)?\s*)(?:RD\$|US\$|MX\$|COP\$|R\$|\$|€|£)?\s*(\d[\d.,]*\d|\d)(?!\d|[.,]\d)/i
  );
  const explicitMoneyParsed = explicitPriceMatch
    ? normalizeImportMonetaryValue(explicitPriceMatch[1], businessCurrency)
    : null;
  // Unreadable/ambiguous amounts are never guessed: fall through (no change applied)
  if (explicitMoneyParsed && (!explicitMoneyParsed.ok || explicitMoneyParsed.normalized === '')) return null;
  const explicitMoneyValue = explicitMoneyParsed ? Number(explicitMoneyParsed.normalized) : null;

  if (pendingKind === 'expense') {
    if (!hasCue && explicitMoneyValue === null) return null;
    if (explicitMoneyValue !== null && Number.isFinite(explicitMoneyValue) && explicitMoneyValue > 0) {
      return { amount: explicitMoneyValue };
    }
    const qtyOnly = extractSingleRevisedQuantity(norm, false);
    if (hasCue && qtyOnly.quantity !== null) {
      return { amount: qtyOnly.quantity };
    }
    return null;
  }

  if (pendingKind === 'product' || pendingKind === 'edit_product') {
    if (!hasCue && explicitMoneyValue === null) return null;
    if (explicitMoneyValue !== null && Number.isFinite(explicitMoneyValue) && explicitMoneyValue >= 0) {
      return { price: explicitMoneyValue };
    }
    return null;
  }

  if (pendingKind === 'stock') {
    if (!hasCue && words.length > 2) return null;
    const { quantity, ambiguous } = extractSingleRevisedQuantity(norm, hasCue);
    if (!ambiguous && quantity !== null) {
      return { quantity };
    }
    return null;
  }

  // pendingKind === 'sale'
  const patch: Record<string, unknown> = {};
  if (paymentMethod) {
    patch.paymentMethod = paymentMethod;
  }
  if (explicitMoneyValue !== null && Number.isFinite(explicitMoneyValue) && explicitMoneyValue >= 0) {
    patch.unitPrice = explicitMoneyValue;
  } else {
    // Strip payment words before checking for quantity so "kat" (Haitian Creole card/4) never collides
    const withoutPayment = norm
      .replace(
        /\b(con|en|por|via|with|in|by|em|no|com|par|per|mit|met|ak)?\s*(efectivo|cash|contado|dinheiro|especes|contanti|bargeld|contant|lajan\s+kach|tarjeta|tarjetas|card|credit|debit|debito|credito|cartao|carte|carta|karte|kaart|kat|transferencia|transferencias|transfer|transf|virement|bonifico|overboeking|uberweisung|zelle|ach|sinpe|spei|pix|transfe)\b/g,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();
    const { quantity, ambiguous } = extractSingleRevisedQuantity(withoutPayment, hasCue);
    if (ambiguous) return null;
    if (quantity !== null && (hasCue || words.length <= 3 || Boolean(paymentMethod))) {
      patch.quantity = quantity;
    }
  }

  if (Object.keys(patch).length === 0) return null;
  // Require either a revision cue, a payment method, or a very short numeric reply ("7", "siete", "siete unidades")
  if (!hasCue && !paymentMethod && words.length > 2) return null;
  return patch;
}

export function mergeTranscribedInstruction(
  typedText: string,
  transcriptions: string[],
  hasNonAudioAttachments: boolean
): string {
  const cleanTyped = typedText.trim();
  const cleanVoice = transcriptions
    .map((t) => t.trim())
    .filter(Boolean)
    .join(' ')
    .trim();

  if (cleanTyped && cleanVoice) {
    return `${cleanTyped}\n${cleanVoice}`;
  }
  if (cleanVoice) {
    return cleanVoice;
  }
  if (cleanTyped) {
    return cleanTyped;
  }
  if (hasNonAudioAttachments) {
    return 'Analyze the attached file and summarize its relevant business data. If it contains products or an invoice, extract the items cleanly without modifying inventory until confirmed.';
  }
  return '';
}

export function parseExplicitSaleRequest(
  text: string,
  products: CatalogProduct[],
  language: AccountLanguage,
  businessDefaultPaymentMethod?: PaymentMethod | null,
  businessCurrency = 'DOP'
): ExplicitSaleMatch | null {
  const trimmed = text.trim();
  const match = trimmed.match(
    /^(?:vend[ií]|vende|vender|dende|sold|sell|vendi|vendu|venduto|verkauft|verkocht|mwen\s+vann|vann)\s+([^\s]+)\s+(.+)$/i
  );
  if (!match) return null;

  const quantityParse = /\d/.test(match[1]) ? parseQuantityText(match[1].replace(/[^\p{L}\p{N}]+$/u, '')) : null;
  let quantityProblem: 'precision' | 'ambiguous' | null = null;
  let quantity: number;
  if (quantityParse && (quantityParse.kind === 'precision' || quantityParse.kind === 'ambiguous')) {
    // Never guess: ask the person to restate the quantity (reported once the product is identified)
    quantityProblem = quantityParse.kind;
    quantity = 0;
  } else {
    const parsedQuantity = parseSpokenQuantityToken(match[1]);
    if (parsedQuantity === null) return null;
    quantity = parsedQuantity;
  }
  const explicitPaymentMethod = extractPaymentMethodFromText(trimmed);
  const paymentMethod = resolveSalePaymentMethod({
    explicit: explicitPaymentMethod,
    businessDefaultPaymentMethod,
  });

  // Strip trailing payment method phrase across all 8 languages
  let rawRemainder = match[2]
    .replace(
      /\s*(?:,?\s*(?:con|en|por|pagado\s+con|pagado\s+en|via|with|in|by|using|em|no|com|par|en|con|per|mit|met|ak)\s+)?(?:efectivo|tarjeta|transferencia|cash|card|bank\s+transfer|transfer|dinheiro|cart[aã]o|transfer[eê]ncia|esp[eè]ces|carte|virement|contanti|carta|bonifico|bargeld|karte|[uü]berweisung|contant|kaart|overboeking|lajan\s+kach|kat|transf[eè])[.!?]*$/i,
      ''
    )
    .replace(/[.!?]+$/, '')
    .trim();

  // Extract optional custom unit price ("a 250", "a RD$250 c/u", "at $120 each", "@ 50")
  let unitPrice: number | undefined;
  const priceMatch = rawRemainder.match(
    /\s+(?:a|at|@|por|pour|f[uü]r|voor|pou)\s*(?:RD\$|US\$|MX\$|COP\$|R\$|\$|€|£)?\s*(\d[\d.,]*\d|\d)\s*(?:(?:cada\s+uno|cada\s+una|c\/u|each|per\s+unit|por\s+unidad)\b)?$/i
  );
  let priceProblem: string | null = null;
  if (priceMatch) {
    const money = normalizeImportMonetaryValue(priceMatch[1], businessCurrency);
    if (money.ok && money.normalized !== '') {
      unitPrice = Number(money.normalized);
      rawRemainder = rawRemainder.slice(0, priceMatch.index).trim();
    } else {
      // Never fall back silently to the catalog price when the person typed a price we cannot read safely
      priceProblem = priceMatch[1];
      rawRemainder = rawRemainder.slice(0, priceMatch.index).trim();
    }
  }

  if (!rawRemainder) return null;
  const catalogMatch = findCatalogMatches(rawRemainder, products);
  if (!catalogMatch.exactMatch) return null;

  const product = catalogMatch.exactMatch;
  if (quantityProblem || priceProblem) {
    const stockError = quantityProblem
      ? tAi(language, quantityProblem === 'precision' ? 'prompt.invalidQuantityPrecision' : 'prompt.ambiguousQuantity', {
          qty: match[1].replace(/[^\p{L}\p{N}]+$/u, ''),
        })
      : tAi(language, 'prompt.ambiguousPrice', { price: priceProblem ?? '' });
    return { matched: true, quantity, product, unitPrice, paymentMethod, stockError };
  }
  if (!isValidQuantity(quantity) || quantity > product.stock) {
    const stockError =
      product.stock <= 0
        ? tAi(language, 'prompt.outOfStock', { name: product.name })
        : tAi(language, 'prompt.insufficientStock', {
            stock: product.stock,
            name: product.name,
            qty: quantity,
          });
    return { matched: true, quantity, product, unitPrice, paymentMethod, stockError };
  }

  if (!paymentMethod) {
    return {
      matched: true,
      quantity,
      product,
      unitPrice,
      paymentMethod: null,
      paymentPrompt: buildPaymentMethodPrompt(
        [{ quantity, productName: product.name }],
        language
      ),
    };
  }

  return { matched: true, quantity, product, unitPrice, paymentMethod };
}

export function resolveSaleFromPaymentReply(
  previousMessages: Array<{
    role: string;
    content: string;
    metadata?: {
      pendingSaleDraft?: Array<{
        productId: string;
        productName?: string;
        quantity: number;
        unitPrice?: number;
      }>;
    } | null;
  }>,
  currentText: string,
  products: CatalogProduct[]
): {
  items: Array<{ productId: string; quantity: number; unitPrice?: number }>;
  paymentMethod: PaymentMethod;
} | null {
  const paymentMethod = extractPaymentMethodFromText(currentText);
  if (!paymentMethod) return null;
  if (/[?¿]/.test(currentText)) return null;

  const norm = normalizeForSearch(currentText);
  if (REVISION_NEW_INTENT_REGEX.test(norm)) return null;

  // Detect optional single revised quantity (digit OR spoken number word, e.g. "mejor siete en efectivo")
  const hasCue = REVISION_CUE_REGEX.test(norm);
  const withoutPayment = norm
    .replace(
      /\b(con|en|por|via|with|in|by|em|no|com|par|per|mit|met|ak)?\s*(efectivo|cash|contado|dinheiro|especes|contanti|bargeld|contant|lajan\s+kach|tarjeta|tarjetas|card|credit|debit|debito|credito|cartao|carte|carta|karte|kaart|kat|transferencia|transferencias|transfer|transf|virement|bonifico|overboeking|uberweisung|zelle|ach|sinpe|spei|pix|transfe)\b/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  const revisedQtyCheck = extractSingleRevisedQuantity(withoutPayment, hasCue);
  if (revisedQtyCheck.ambiguous) return null;
  const revisedQty = revisedQtyCheck.quantity;

  // Reject messages mentioning a custom price alongside payment (let LLM/tool handle price override cleanly)
  if (
    /(?:\b(?:a|at|@|precio|price|pre[cç]o|prix|prezzo|preis|prijs|pri)\s*(?:RD\$|US\$|MX\$|COP\$|R\$|\$|€|£)?\s*\d)/i.test(
      currentText
    )
  ) {
    return null;
  }

  const lastAssistantMsg = [...previousMessages]
    .reverse()
    .find((m) => m.role === 'assistant');
  if (!lastAssistantMsg) return null;

  const draft = lastAssistantMsg.metadata?.pendingSaleDraft;
  if (Array.isArray(draft) && draft.length > 0) {
    const validItems = draft
      .filter(
        (d) =>
          typeof d.productId === 'string' &&
          isValidQuantity(Number(d.quantity))
      )
      .map((d) => ({
        productId: d.productId,
        quantity: Number(d.quantity),
        ...(d.unitPrice !== undefined && Number.isFinite(Number(d.unitPrice)) && Number(d.unitPrice) >= 0
          ? { unitPrice: Number(d.unitPrice) }
          : {}),
      }));
    if (validItems.length > 0) {
      if (revisedQty !== null) {
        if (validItems.length !== 1) return null;
        validItems[0] = { ...validItems[0], quantity: revisedQty };
      }
      return { items: validItems, paymentMethod };
    }
  }

  const lastAssistant = lastAssistantMsg.content;
  const promptMatch = lastAssistant.match(
    /(?:Venta de|Sale of|Venda de|Vente de|Vendita di|Verkauf von|Verkoop van|Lavant)\s+(.+?)\.\s*(?:¿Cómo recibiste|How was the payment|Como o pagamento|Comment le paiement|Come è stato ricevuto|Wie wurde bezahlt|Hoe is er betaald|Kijan kliyan an peye)/i
  );
  if (!promptMatch) return null;

  const parts = promptMatch[1].split(',').map((p) => p.trim());
  const items: Array<{ productId: string; quantity: number; unitPrice?: number }> = [];
  for (const part of parts) {
    const itemMatch = part.match(/^(\d+(?:[.,]\d+)?)\s*[×x]\s*(.+)$/i);
    if (!itemMatch) return null;
    const parsedQty = parseQuantityText(itemMatch[1]);
    if (parsedQty.kind !== 'ok') return null;
    const quantity = parsedQty.value;
    const matched = findCatalogMatches(itemMatch[2].trim(), products);
    if (!matched.exactMatch || !isValidQuantity(quantity)) return null;
    items.push({ productId: matched.exactMatch.id, quantity });
  }
  if (items.length === 0) return null;
  if (revisedQty !== null) {
    if (items.length !== 1) return null;
    items[0] = { ...items[0], quantity: revisedQty };
  }
  return { items, paymentMethod };
}

export function validateAndHydrateProposal(params: {
  kind: unknown;
  rawPayload: unknown;
  products: CatalogProduct[];
  today: string;
  language: AccountLanguage;
  isFinancialManager: boolean;
  callerRole?: BusinessRole;
  currency?: string;
  defaultPaymentMethod?: PaymentMethod;
  requireExplicitPayment?: boolean;
  allowNoOpEdit?: boolean;
}): HydratedProposalResult {
  const { kind, rawPayload, products, today, language, isFinancialManager } = params;
  const role: BusinessRole = params.callerRole ?? (isFinancialManager ? 'admin' : 'employee');
  const canManage = role === 'owner' || role === 'admin' || isFinancialManager;
  const isOwner = role === 'owner';
  const currency = params.currency || 'DOP';
  const payload =
    rawPayload && typeof rawPayload === 'object' ? (rawPayload as Record<string, unknown>) : {};

  if (
    ![
      'sale',
      'expense',
      'stock',
      'product',
      'edit_product',
      'archive_product',
      'restore_product',
    ].includes(String(kind))
  ) {
    return {
      ok: false,
      clarifyMessage: tAi(language, 'error.generic'),
    };
  }

  const typedKind = kind as AIActionKind;

  // H9 — Strict RBAC enforcement BEFORE staging any proposal
  if (['archive_product', 'restore_product'].includes(typedKind) && !isOwner) {
    return {
      ok: false,
      clarifyMessage: tAi(language, 'error.forbiddenOwner'),
    };
  }

  if (['expense', 'stock', 'product', 'edit_product'].includes(typedKind) && !canManage) {
    return {
      ok: false,
      clarifyMessage: tAi(language, 'error.forbiddenManager'),
    };
  }

  if (typedKind === 'sale') {
    const rawItems = Array.isArray(payload.items) ? payload.items : [];
    if (rawItems.length === 0) {
      return {
        ok: false,
        clarifyMessage: tAi(language, 'prompt.needSaleDetails'),
      };
    }

    const mergedByProduct = new Map<
      string,
      { product: CatalogProduct; quantity: number; customUnitPrice?: number }
    >();

    for (const rawItem of rawItems) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const itemObj = rawItem as Record<string, unknown>;
      const qtyNum = coerceQuantity(itemObj.quantity ?? itemObj.qty);
      if (!isValidQuantity(qtyNum)) {
        return {
          ok: false,
          clarifyMessage: tAi(language, 'prompt.invalidQuantity', {
            name: String(itemObj.productName ?? itemObj.name ?? ''),
          }),
        };
      }

      const resolved = resolveProductFromInputs(
        itemObj.productId ?? itemObj.product_id,
        itemObj.productName ?? itemObj.name ?? itemObj.product_name,
        products,
        language
      );
      if (!resolved.product) {
        return {
          ok: false,
          clarifyMessage: resolved.error!,
          ambiguousProducts: resolved.ambiguousProducts,
        };
      }

      const rawCustomPrice = itemObj.unitPrice ?? itemObj.unit_price ?? itemObj.price;
      let customUnitPrice: number | undefined;
      if (rawCustomPrice !== undefined && rawCustomPrice !== null && rawCustomPrice !== '') {
        const parsedPrice = Number(rawCustomPrice);
        if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
          return {
            ok: false,
            clarifyMessage: tAi(language, 'prompt.invalidPrice', { name: resolved.product.name }),
          };
        }
        customUnitPrice = Math.round(parsedPrice * 100) / 100;
        const catalogPrice = Number(resolved.product.price);
        // H9: Employees cannot override catalog unit prices in AI sales
        if (!canManage && Math.abs(customUnitPrice - catalogPrice) > 0.0001) {
          return {
            ok: false,
            clarifyMessage: tAi(language, 'error.forbiddenPriceOverride', {
              price: formatMoney(catalogPrice, currency, language),
            }),
          };
        }
      }

      const existing = mergedByProduct.get(resolved.product.id);
      const nextQty = (existing?.quantity ?? 0) + qtyNum;
      mergedByProduct.set(resolved.product.id, {
        product: resolved.product,
        quantity: nextQty,
        customUnitPrice: customUnitPrice ?? existing?.customUnitPrice,
      });
    }

    if (mergedByProduct.size === 0) {
      return {
        ok: false,
        clarifyMessage: tAi(language, 'prompt.needSaleDetails'),
      };
    }

    for (const { product, quantity } of mergedByProduct.values()) {
      if (product.stock <= 0) {
        return {
          ok: false,
          clarifyMessage: tAi(language, 'prompt.outOfStock', { name: product.name }),
        };
      }
      if (product.stock < quantity) {
        return {
          ok: false,
          clarifyMessage: tAi(language, 'prompt.insufficientStock', {
            stock: product.stock,
            name: product.name,
            qty: quantity,
          }),
        };
      }
    }

    const explicitPayment =
      normalizePaymentMethod(
        typeof payload.payment_method === 'string'
          ? payload.payment_method
          : typeof payload.paymentMethod === 'string'
            ? payload.paymentMethod
            : null
      ) || params.defaultPaymentMethod;

    const itemsList: AISaleEditableItem[] = Array.from(mergedByProduct.values()).map(
      ({ product, quantity, customUnitPrice }) => ({
        productId: product.id,
        productName: product.name,
        quantity,
        unitPrice: customUnitPrice !== undefined ? customUnitPrice : Number(product.price),
        availableStock: Number(product.stock),
        unit: product.unit ?? undefined,
        imageUrl: product.image_url ?? undefined,
      })
    );

    if (!explicitPayment && params.requireExplicitPayment) {
      return {
        ok: false,
        needsPaymentMethod: true,
        pendingSaleDraft: itemsList.map((i) => ({
          productId: i.productId,
          productName: i.productName,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
        })),
        clarifyMessage: buildPaymentMethodPrompt(itemsList, language),
      };
    }

    const paymentMethod: PaymentMethod = explicitPayment || 'Efectivo';

    return {
      ok: true,
      kind: 'sale',
      dbPayload: {
        payment_method: paymentMethod,
        items: Array.from(mergedByProduct.values()).map(({ product, quantity, customUnitPrice }) => {
          const catalogPrice = Number(product.price);
          const hasOverride =
            customUnitPrice !== undefined &&
            Math.abs(customUnitPrice - catalogPrice) > 0.0001;
          return hasOverride
            ? {
                productId: product.id,
                quantity,
                unitPrice: customUnitPrice,
              }
            : {
                productId: product.id,
                quantity,
              };
        }),
      },
      editableData: {
        kind: 'sale',
        paymentMethod,
        items: itemsList,
      },
    };
  }

  if (typedKind === 'expense') {
    const amount = Number(payload.amount);
    const description =
      typeof payload.description === 'string' ? payload.description.trim() : '';
    const dateRaw = typeof payload.date === 'string' ? payload.date.trim() : today;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : today;
    const rawCategory =
      typeof payload.category === 'string' ? payload.category.trim().toLowerCase() : '';
    const category: ExpenseCategory = EXPENSE_CATEGORIES.includes(rawCategory as ExpenseCategory)
      ? (rawCategory as ExpenseCategory)
      : inferExpenseCategory(description);

    if (!Number.isFinite(amount) || amount <= 0) {
      return {
        ok: false,
        clarifyMessage: tAi(language, 'prompt.invalidExpenseAmount'),
      };
    }

    const finalDescription = description || getLabels(language).categoryLabels[category];

    return {
      ok: true,
      kind: 'expense',
      dbPayload: {
        description: finalDescription,
        amount,
        date,
        category,
      },
      editableData: {
        kind: 'expense',
        description: finalDescription,
        amount,
        category,
        date,
      },
    };
  }

  if (typedKind === 'stock') {
    const resolved = resolveProductFromInputs(
      payload.product_id ?? payload.productId,
      payload.productName ?? payload.name ?? payload.product_name,
      products,
      language
    );
    if (!resolved.product) {
      return {
        ok: false,
        clarifyMessage: resolved.error!,
        ambiguousProducts: resolved.ambiguousProducts,
      };
    }

    const typeRaw = String(payload.type || '').toLowerCase();
    const type: 'add' | 'remove' =
      typeRaw === 'remove' || typeRaw === 'subtract' || typeRaw === 'out' ? 'remove' : 'add';
    const quantity = coerceQuantity(payload.quantity);
    if (!isValidQuantity(quantity)) {
      return {
        ok: false,
        clarifyMessage: tAi(language, 'prompt.invalidQuantity', { name: resolved.product.name }),
      };
    }

    if (type === 'remove' && resolved.product.stock < quantity) {
      return {
        ok: false,
        clarifyMessage: tAi(language, 'prompt.excessRemoval', {
          stock: resolved.product.stock,
          name: resolved.product.name,
          qty: quantity,
        }),
      };
    }

    const rawReason = typeof payload.reason === 'string' ? payload.reason.trim() : '';
    const reason =
      rawReason || (type === 'add' ? 'Compra / Reposición' : 'Ajuste de inventario');

    return {
      ok: true,
      kind: 'stock',
      dbPayload: {
        product_id: resolved.product.id,
        type,
        quantity,
        reason,
      },
      editableData: {
        kind: 'stock',
        productId: resolved.product.id,
        productName: resolved.product.name,
        type,
        quantity,
        reason,
        availableStock: Number(resolved.product.stock),
        unit: resolved.product.unit ?? undefined,
      },
    };
  }

  if (typedKind === 'product') {
    const name = typeof payload.name === 'string' ? payload.name.trim() : '';
    const price = Number(payload.price);
    const stock = payload.stock !== undefined && payload.stock !== null ? coerceQuantity(payload.stock) : 0;
    const minStock =
      payload.min_stock !== undefined && payload.min_stock !== null
        ? coerceQuantity(payload.min_stock)
        : payload.minStock !== undefined && payload.minStock !== null
          ? coerceQuantity(payload.minStock)
          : 5;
    const unit =
      typeof payload.unit === 'string' && payload.unit.trim() ? payload.unit.trim() : 'unidad';
    const category =
      typeof payload.category === 'string' && payload.category.trim()
        ? payload.category.trim()
        : 'General';
    const barcode =
      typeof payload.barcode === 'string' && payload.barcode.trim()
        ? payload.barcode.trim()
        : undefined;
    const sku =
      typeof payload.sku === 'string' && payload.sku.trim() ? payload.sku.trim() : undefined;
    const description =
      typeof payload.description === 'string' && payload.description.trim()
        ? payload.description.trim()
        : undefined;
    const costPrice =
      payload.cost_price !== undefined && payload.cost_price !== null && payload.cost_price !== ''
        ? Number(payload.cost_price)
        : null;

    if (!name || !Number.isFinite(price) || price < 0) {
      return {
        ok: false,
        clarifyMessage: tAi(language, 'prompt.needProductDetails'),
      };
    }

    const duplicate = products.find(
      (p) =>
        !p.archived_at &&
        (normalizeForSearch(p.name) === normalizeForSearch(name) ||
          (barcode && p.barcode && p.barcode.trim().toLowerCase() === barcode.toLowerCase()) ||
          (sku && p.sku && p.sku.trim().toLowerCase() === sku.toLowerCase()))
    );
    if (duplicate) {
      return {
        ok: false,
        clarifyMessage:
          barcode && duplicate.barcode?.trim().toLowerCase() === barcode.toLowerCase()
            ? tAi(language, 'prompt.duplicateBarcode', { code: barcode })
            : tAi(language, 'prompt.duplicateProduct', { name: duplicate.name }),
      };
    }

    const safeStock = Number.isFinite(stock) && stock >= 0 ? stock : 0;
    const safeMinStock = Number.isFinite(minStock) && minStock >= 0 ? minStock : 5;
    const safeCost =
      costPrice !== null && Number.isFinite(costPrice) && costPrice >= 0 ? costPrice : null;

    return {
      ok: true,
      kind: 'product',
      dbPayload: {
        name,
        price,
        stock: safeStock,
        min_stock: safeMinStock,
        unit,
        category,
        barcode: barcode ?? null,
        sku: sku ?? null,
        description: description ?? null,
        cost_price: safeCost,
      },
      editableData: {
        kind: 'product',
        name,
        price,
        stock: safeStock,
        minStock: safeMinStock,
        unit,
        category,
        barcode,
        sku,
        description,
        costPrice: safeCost,
      },
    };
  }

  if (typedKind === 'archive_product' || typedKind === 'restore_product') {
    const isRestore = typedKind === 'restore_product';
    const resolved = resolveProductFromInputs(
      payload.product_id ?? payload.productId,
      payload.productName ?? payload.targetName ?? payload.name,
      products,
      language,
      isRestore
    );
    if (!resolved.product) {
      return {
        ok: false,
        clarifyMessage: resolved.error!,
        ambiguousProducts: resolved.ambiguousProducts,
      };
    }

    const p = resolved.product;
    const reason =
      typeof payload.reason === 'string' && payload.reason.trim()
        ? payload.reason.trim()
        : undefined;

    return {
      ok: true,
      kind: typedKind,
      dbPayload: {
        product_id: p.id,
        ...(reason ? { reason } : {}),
      },
      editableData: {
        kind: typedKind,
        productId: p.id,
        productName: p.name,
        stock: Number(p.stock),
        price: Number(p.price),
        unit: p.unit ?? undefined,
        category: p.category ?? undefined,
        imageUrl: p.image_url ?? undefined,
        reason,
        requiresOwnerPin: true,
      },
    };
  }

  // H6 — Truly partial edit_product: only send & update provided fields, preserve untouched fields, compute before -> after diff!
  const resolved = resolveProductFromInputs(
    payload.product_id ?? payload.productId,
    payload.targetName ?? payload.originalName ?? payload.name,
    products,
    language
  );
  if (!resolved.product) {
    return {
      ok: false,
      clarifyMessage: resolved.error!,
      ambiguousProducts: resolved.ambiguousProducts,
    };
  }

  const existing = resolved.product;
  const hasKey = (k: string) =>
    Object.prototype.hasOwnProperty.call(payload, k) &&
    payload[k] !== undefined &&
    payload[k] !== null &&
    !(typeof payload[k] === 'string' && payload[k] === '');

  const partialDbPayload: Record<string, unknown> = { product_id: existing.id };
  const changedFields: AIEditDiffField[] = [];

  let nextName = existing.name;
  if (hasKey('name') && typeof payload.name === 'string') {
    const candidate = payload.name.trim();
    if (candidate && candidate !== existing.name) {
      nextName = candidate;
      partialDbPayload.name = candidate;
      changedFields.push({
        field: 'name',
        label: tAi(language, 'card.product.label.name'),
        before: existing.name,
        after: candidate,
      });
    }
  }

  let nextPrice = Number(existing.price);
  if (hasKey('price')) {
    const parsed = Number(payload.price);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return {
        ok: false,
        clarifyMessage: tAi(language, 'prompt.invalidPrice', { name: existing.name }),
      };
    }
    const rounded = Math.round(parsed * 100) / 100;
    if (Math.abs(rounded - Number(existing.price)) > 0.0001) {
      nextPrice = rounded;
      partialDbPayload.price = rounded;
      changedFields.push({
        field: 'price',
        label: tAi(language, 'card.product.label.price'),
        before: formatMoney(Number(existing.price), currency, language),
        after: formatMoney(rounded, currency, language),
      });
    }
  }

  let nextMinStock = Number(existing.min_stock);
  const minStockKey = hasKey('min_stock') ? 'min_stock' : hasKey('minStock') ? 'minStock' : null;
  if (minStockKey) {
    const parsed = coerceQuantity(payload[minStockKey]);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return {
        ok: false,
        clarifyMessage: tAi(language, 'prompt.invalidQuantity', { name: existing.name }),
      };
    }
    if (parsed !== Number(existing.min_stock)) {
      nextMinStock = parsed;
      partialDbPayload.min_stock = parsed;
      changedFields.push({
        field: 'min_stock',
        label: tAi(language, 'card.product.label.minStock'),
        before: String(existing.min_stock),
        after: String(parsed),
      });
    }
  }

  let nextUnit = existing.unit ?? undefined;
  if (hasKey('unit') && typeof payload.unit === 'string') {
    const candidate = payload.unit.trim();
    if (candidate && candidate !== (existing.unit ?? '')) {
      nextUnit = candidate;
      partialDbPayload.unit = candidate;
      changedFields.push({
        field: 'unit',
        label: tAi(language, 'card.product.label.unit'),
        before: existing.unit || '—',
        after: candidate,
      });
    }
  }

  let nextCategory = existing.category ?? undefined;
  if (hasKey('category') && typeof payload.category === 'string') {
    const candidate = payload.category.trim();
    if (candidate && candidate !== (existing.category ?? '')) {
      nextCategory = candidate;
      partialDbPayload.category = candidate;
      changedFields.push({
        field: 'category',
        label: tAi(language, 'card.product.label.category'),
        before: existing.category || '—',
        after: candidate,
      });
    }
  }

  let nextBarcode = existing.barcode ?? undefined;
  if (hasKey('barcode') && typeof payload.barcode === 'string') {
    const candidate = payload.barcode.trim();
    if (candidate !== (existing.barcode ?? '')) {
      nextBarcode = candidate || undefined;
      partialDbPayload.barcode = candidate || null;
      changedFields.push({
        field: 'barcode',
        label: tAi(language, 'card.product.label.barcode'),
        before: existing.barcode || '—',
        after: candidate || '—',
      });
    }
  }

  let nextSku = existing.sku ?? undefined;
  if (hasKey('sku') && typeof payload.sku === 'string') {
    const candidate = payload.sku.trim();
    if (candidate !== (existing.sku ?? '')) {
      nextSku = candidate || undefined;
      partialDbPayload.sku = candidate || null;
      changedFields.push({
        field: 'sku',
        label: tAi(language, 'card.product.label.sku'),
        before: existing.sku || '—',
        after: candidate || '—',
      });
    }
  }

  let nextDescription = existing.description ?? undefined;
  if (hasKey('description') && typeof payload.description === 'string') {
    const candidate = payload.description.trim();
    if (candidate !== (existing.description ?? '')) {
      nextDescription = candidate || undefined;
      partialDbPayload.description = candidate || null;
      changedFields.push({
        field: 'description',
        label: tAi(language, 'card.product.label.description'),
        before: existing.description || '—',
        after: candidate || '—',
      });
    }
  }

  let nextCostPrice = existing.cost_price ?? null;
  const costKey = hasKey('cost_price') ? 'cost_price' : hasKey('costPrice') ? 'costPrice' : null;
  if (costKey) {
    const parsed = Number(payload[costKey]);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return {
        ok: false,
        clarifyMessage: tAi(language, 'prompt.invalidPrice', { name: existing.name }),
      };
    }
    const rounded = Math.round(parsed * 100) / 100;
    if (existing.cost_price === null || existing.cost_price === undefined || Math.abs(rounded - Number(existing.cost_price)) > 0.0001) {
      nextCostPrice = rounded;
      partialDbPayload.cost_price = rounded;
      changedFields.push({
        field: 'cost_price',
        label: tAi(language, 'card.product.label.cost'),
        before:
          existing.cost_price !== null && existing.cost_price !== undefined
            ? formatMoney(Number(existing.cost_price), currency, language)
            : '—',
        after: formatMoney(rounded, currency, language),
      });
    }
  }

  if (changedFields.length === 0 && !params.allowNoOpEdit) {
    return {
      ok: false,
      clarifyMessage: tAi(language, 'prompt.noEditChanges', { name: existing.name }),
    };
  }

  return {
    ok: true,
    kind: 'edit_product',
    dbPayload: partialDbPayload,
    editableData: {
      kind: 'edit_product',
      productId: existing.id,
      originalName: existing.name,
      name: nextName,
      price: nextPrice,
      minStock: nextMinStock,
      unit: nextUnit,
      category: nextCategory,
      barcode: nextBarcode,
      sku: nextSku,
      description: nextDescription,
      costPrice: nextCostPrice,
      imageUrl: existing.image_url ?? undefined,
      changedFields,
    },
  };
}

export function buildActionCard(params: {
  actionId: string;
  editableData: AIEditableActionData;
  products: CatalogProduct[];
  currency: string;
  language: AccountLanguage;
  status?: AIActionCardStatus;
}): AIPendingActionCard {
  const { actionId, editableData, products, currency, language, status = 'pending' } = params;
  const labels = getLabels(language);
  const summaryRows: AISummaryRow[] = [];
  const warnings: string[] = [];

  let hydratedEditableData: AIEditableActionData = editableData;

  if (editableData.kind === 'sale') {
    const items = editableData.items.map((item) => {
      const currentProduct = products.find((p) => p.id === item.productId);
      return {
        ...item,
        imageUrl: item.imageUrl ?? currentProduct?.image_url ?? undefined,
      };
    });
    hydratedEditableData = {
      ...editableData,
      items,
    };
    const total = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);

    if (items.length === 1) {
      const item = items[0];
      const currentProduct = products.find((p) => p.id === item.productId);
      const currentStock = currentProduct ? Number(currentProduct.stock) : item.availableStock;
      const nextStock = Math.max(0, currentStock - item.quantity);
      summaryRows.push(
        { label: labels.fields.product, value: item.productName },
        { label: labels.fields.quantity, value: `${item.quantity} ${labels.unitsWord}` },
        { label: labels.fields.unitPrice, value: formatMoney(item.unitPrice, currency, language) },
        { label: labels.fields.paymentMethod, value: labels.paymentLabels[editableData.paymentMethod] },
        { label: labels.fields.stockChange, value: `${currentStock} → ${nextStock}` },
        { label: labels.fields.total, value: formatMoney(total, currency, language), emphasize: true }
      );
      if (nextStock === 0) {
        warnings.push(labels.outOfStockWarning(item.productName));
      } else if (currentProduct && nextStock <= currentProduct.min_stock) {
        warnings.push(labels.lowStockWarning(item.productName, nextStock));
      }
    } else {
      for (const item of items) {
        const currentProduct = products.find((p) => p.id === item.productId);
        const currentStock = currentProduct ? Number(currentProduct.stock) : item.availableStock;
        const nextStock = Math.max(0, currentStock - item.quantity);
        summaryRows.push({
          label: `${item.quantity} × ${item.productName}`,
          value: formatMoney(item.quantity * item.unitPrice, currency, language),
        });
        if (nextStock === 0) {
          warnings.push(labels.outOfStockWarning(item.productName));
        } else if (currentProduct && nextStock <= currentProduct.min_stock) {
          warnings.push(labels.lowStockWarning(item.productName, nextStock));
        }
      }
      summaryRows.push(
        { label: labels.fields.paymentMethod, value: labels.paymentLabels[editableData.paymentMethod] },
        { label: labels.fields.total, value: formatMoney(total, currency, language), emphasize: true }
      );
    }
  } else if (editableData.kind === 'expense') {
    summaryRows.push(
      { label: labels.fields.description, value: editableData.description },
      { label: labels.fields.category, value: labels.categoryLabels[editableData.category] },
      { label: labels.fields.date, value: editableData.date },
      {
        label: labels.fields.amount,
        value: formatMoney(editableData.amount, currency, language),
        emphasize: true,
      }
    );
  } else if (editableData.kind === 'stock') {
    const currentProduct = products.find((p) => p.id === editableData.productId);
    const currentStock = currentProduct ? Number(currentProduct.stock) : editableData.availableStock;
    const nextStock =
      editableData.type === 'add'
        ? currentStock + editableData.quantity
        : Math.max(0, currentStock - editableData.quantity);

    summaryRows.push(
      { label: labels.fields.product, value: editableData.productName },
      {
        label: labels.fields.quantity,
        value: `${editableData.type === 'add' ? '+' : '-'}${editableData.quantity} ${labels.unitsWord} (${labels.stockModes[editableData.type]})`,
      },
      { label: labels.fields.stockChange, value: `${currentStock} → ${nextStock}` },
      { label: labels.fields.reason, value: editableData.reason }
    );
    if (nextStock === 0) {
      warnings.push(labels.outOfStockWarning(editableData.productName));
    } else if (currentProduct && nextStock <= currentProduct.min_stock && editableData.type === 'remove') {
      warnings.push(labels.lowStockWarning(editableData.productName, nextStock));
    }
  } else if (editableData.kind === 'product') {
    summaryRows.push(
      { label: labels.fields.name, value: editableData.name },
      {
        label: labels.fields.price,
        value: formatMoney(editableData.price, currency, language),
        emphasize: true,
      },
      { label: labels.fields.stock, value: `${editableData.stock} ${labels.unitsWord}` },
      { label: labels.fields.category, value: editableData.category }
    );
    if (editableData.sku) {
      summaryRows.push({ label: tAi(language, 'card.product.label.sku'), value: editableData.sku });
    }
    if (editableData.barcode) {
      summaryRows.push({
        label: tAi(language, 'card.product.label.barcode'),
        value: editableData.barcode,
      });
    }
  } else if (editableData.kind === 'edit_product') {
    const currentProduct = products.find((p) => p.id === editableData.productId);
    hydratedEditableData = {
      ...editableData,
      imageUrl: editableData.imageUrl ?? currentProduct?.image_url ?? undefined,
    };
    summaryRows.push({ label: labels.fields.product, value: editableData.originalName });

    if (editableData.changedFields && editableData.changedFields.length > 0) {
      for (const diff of editableData.changedFields) {
        summaryRows.push({
          label: diff.label,
          value: `${diff.before} → ${diff.after}`,
          beforeValue: diff.before,
          afterValue: diff.after,
          emphasize: diff.field === 'price',
        });
      }
    } else {
      summaryRows.push(
        { label: labels.fields.name, value: editableData.name },
        {
          label: labels.fields.price,
          value: formatMoney(editableData.price, currency, language),
          emphasize: true,
        },
        { label: labels.fields.minStock, value: `${editableData.minStock} ${labels.unitsWord}` }
      );
    }
  } else if (editableData.kind === 'archive_product') {
    summaryRows.push(
      { label: labels.fields.product, value: editableData.productName },
      {
        label: labels.fields.price,
        value: formatMoney(editableData.price, currency, language),
      },
      {
        label: labels.fields.stock,
        value: `${editableData.stock} ${editableData.unit || labels.unitsWord}`,
      }
    );
    warnings.push(tAi(language, 'card.archive.warning'));
  } else if (editableData.kind === 'restore_product') {
    summaryRows.push(
      { label: labels.fields.product, value: editableData.productName },
      {
        label: labels.fields.price,
        value: formatMoney(editableData.price, currency, language),
      },
      {
        label: labels.fields.stock,
        value: `${editableData.stock} ${editableData.unit || labels.unitsWord}`,
      }
    );
    warnings.push(tAi(language, 'card.restore.warning'));
  }

  const title =
    editableData.kind === 'archive_product'
      ? tAi(language, 'card.archive.title')
      : editableData.kind === 'restore_product'
        ? tAi(language, 'card.restore.title')
        : labels.actionTitles[editableData.kind] ?? tAi(language, 'card.editProduct.title');

  const subtitle =
    status === 'pending' && editableData.kind === 'archive_product'
      ? tAi(language, 'card.archive.subtitle')
      : status === 'pending' && editableData.kind === 'restore_product'
        ? tAi(language, 'card.restore.subtitle')
        : status === 'pending' && editableData.kind === 'edit_product'
          ? tAi(language, 'card.editProduct.subtitle')
          : labels.cardSubtitles[status];

  return {
    actionId,
    kind: editableData.kind,
    status,
    title,
    subtitle,
    summaryRows,
    warnings: warnings.length > 0 ? warnings : undefined,
    editableData: hydratedEditableData,
  };
}

export function buildExecutedMessage(params: {
  kind: AIActionKind;
  dbPayload: Record<string, unknown>;
  editableData?: AIEditableActionData;
  rpcResult: Record<string, unknown> | null;
  currency: string;
  language: AccountLanguage;
}): string {
  const { kind, dbPayload, editableData, rpcResult, currency, language } = params;
  const labels = getLabels(language);

  if (kind === 'sale') {
    const totalVal = Number(rpcResult?.total ?? 0);
    const paymentRaw = String(
      rpcResult?.paymentMethod ?? rpcResult?.payment_method ?? dbPayload.payment_method ?? 'Efectivo'
    ) as PaymentMethod;
    const paymentText = (labels.paymentLabels[paymentRaw] ?? paymentRaw).toLowerCase();
    const updatedStocks = Array.isArray(rpcResult?.updatedStocks)
      ? (rpcResult!.updatedStocks as Array<{ productName?: string; remainingStock?: number }>)
      : [];

    const saleItems = Array.isArray(rpcResult?.items)
      ? (rpcResult!.items as Array<{ productName?: string; quantity?: number }>)
      : editableData?.kind === 'sale'
        ? editableData.items
        : [];

    const computedTotal =
      totalVal > 0
        ? totalVal
        : editableData?.kind === 'sale'
          ? editableData.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0)
          : 0;
    const totalFormatted = formatMoney(computedTotal, currency, language);

    if (saleItems.length === 1) {
      const qty = Number(saleItems[0].quantity ?? 1);
      const name = String(saleItems[0].productName ?? '');
      const remaining =
        updatedStocks.length > 0 && updatedStocks[0].remainingStock !== undefined
          ? Number(updatedStocks[0].remainingStock)
          : undefined;
      const stockNote =
        remaining !== undefined
          ? tAi(language, 'executed.sale.stockSingle', { remaining })
          : '';
      return tAi(language, 'executed.sale.single', {
        qty,
        name,
        total: totalFormatted,
        payment: paymentText,
        stockNote,
      });
    }

    const summary = saleItems
      .map((i) => `${Number(i.quantity ?? 1)} × ${String(i.productName ?? '')}`)
      .join(', ');
    return tAi(language, 'executed.sale.multi', {
      summary,
      total: totalFormatted,
      payment: paymentText,
    });
  }

  if (kind === 'expense') {
    const desc = String(rpcResult?.description ?? dbPayload.description ?? '');
    const amount = formatMoney(
      Number(rpcResult?.amount ?? dbPayload.amount ?? 0),
      currency,
      language
    );
    const cat = String(rpcResult?.category ?? dbPayload.category ?? 'otros') as ExpenseCategory;
    const catLabel = labels.categoryLabels[cat] ?? cat;
    const date = String(rpcResult?.date ?? dbPayload.date ?? '');
    return tAi(language, 'executed.expense', {
      description: desc,
      amount,
      category: catLabel,
      date,
    });
  }

  if (kind === 'stock') {
    const prodObj = (rpcResult?.product as Record<string, unknown> | undefined) ?? undefined;
    const name = String(
      prodObj?.name ?? (editableData?.kind === 'stock' ? editableData.productName : '')
    );
    const newStock =
      prodObj?.stock !== undefined ? Number(prodObj.stock) : Number(dbPayload.quantity ?? 0);
    const type = String(dbPayload.type ?? 'add');
    const qty = Number(dbPayload.quantity ?? 0);

    return tAi(language, type === 'add' ? 'executed.stock.add' : 'executed.stock.remove', {
      qty,
      name,
      newStock,
    });
  }

  if (kind === 'product') {
    const prodObj = (rpcResult?.product as Record<string, unknown> | undefined) ?? rpcResult ?? {};
    const name = String(prodObj.name ?? dbPayload.name ?? '');
    const price = formatMoney(Number(prodObj.price ?? dbPayload.price ?? 0), currency, language);
    const stock = Number(prodObj.stock ?? dbPayload.stock ?? 0);
    return tAi(language, 'executed.product', { name, price, stock });
  }

  if (kind === 'archive_product') {
    const name = String(
      rpcResult?.productName ??
        (editableData?.kind === 'archive_product' ? editableData.productName : '')
    );
    return tAi(language, 'executed.archive', { name });
  }

  if (kind === 'restore_product') {
    const name = String(
      rpcResult?.productName ??
        (editableData?.kind === 'restore_product' ? editableData.productName : '')
    );
    const stock = Number(
      rpcResult?.stock ?? (editableData?.kind === 'restore_product' ? editableData.stock : 0)
    );
    return tAi(language, 'executed.restore', { name, stock });
  }

  // edit_product
  const name = String(
    rpcResult?.name ??
      dbPayload.name ??
      (editableData?.kind === 'edit_product' ? editableData.name : '')
  );
  return tAi(language, 'executed.editProduct', { name });
}

export function translateActionError(errorMsg: string, language: AccountLanguage): string {
  const msg = errorMsg || '';
  if (msg.includes('INSUFFICIENT_STOCK')) {
    const parts = msg.split(':');
    return tAi(language, 'prompt.insufficientStock', {
      name: parts[1] ?? '',
      stock: parts[2] ?? '0',
      qty: parts[3] ?? '',
    });
  }
  if (msg.includes('OUT_OF_STOCK')) {
    const name = msg.split(':')[1] ?? '';
    return tAi(language, 'prompt.outOfStock', { name });
  }
  if (msg.includes('NEGATIVE_STOCK_NOT_ALLOWED')) {
    const parts = msg.split(':');
    return tAi(language, 'prompt.excessRemoval', {
      stock: parts[1] ?? '0',
      qty: parts[2] ?? '',
      name: '',
    });
  }
  if (msg.includes('DUPLICATE_EXPENSE')) {
    return tAi(language, 'error.duplicateExpense');
  }
  if (msg.includes('DUPLICATE_PRODUCT') || msg.includes('DUPLICATE_ACTIVE_PRODUCT')) {
    return tAi(language, 'prompt.duplicateProduct', { name: '' });
  }
  if (msg.includes('TRIAL_EXPIRED') || msg.includes('SUBSCRIPTION_READ_ONLY')) {
    return tAi(language, 'error.trialExpired');
  }
  if (msg.includes('PRODUCT_LIMIT_EXCEEDED')) {
    const parts = msg.split(':');
    return tAi(language, 'error.productLimitExceeded', {
      remaining: parts[1] ?? '0',
      limit: parts[3] ?? parts[2] ?? '',
    });
  }
  if (msg.includes('FEATURE_NOT_IN_PLAN')) {
    return tAi(language, 'error.featureNotInPlan');
  }
  if (msg.includes('AI_QUOTA_EXCEEDED')) {
    return tAi(language, 'error.aiQuotaExceeded', { limit: '' });
  }
  if (msg.includes('EXPIRED')) {
    return tAi(language, 'error.expired');
  }
  if (msg.includes('FORBIDDEN_OWNER_ONLY')) {
    return tAi(language, 'error.forbiddenOwner');
  }
  if (msg.includes('FORBIDDEN_PRICE_OVERRIDE')) {
    return tAi(language, 'error.forbiddenPriceOverride', { price: '' });
  }
  if (msg.includes('FORBIDDEN_BUSINESS') || msg.includes('NOT_AUTHORIZED')) {
    return tAi(language, 'error.forbiddenManager');
  }
  if (msg.includes('ACTION_NOT_PENDING')) {
    return tAi(language, 'error.notPending');
  }
  return tAi(language, 'error.generic');
}

export function getMutatedDomainsForKind(kind: AIActionKind): Array<
  'products' | 'sales' | 'expenses' | 'inventoryMovements' | 'notifications'
> {
  switch (kind) {
    case 'sale':
      return ['products', 'sales', 'inventoryMovements', 'notifications'];
    case 'expense':
      return ['expenses'];
    case 'stock':
      return ['products', 'inventoryMovements', 'notifications'];
    case 'product':
      return ['products', 'inventoryMovements', 'notifications'];
    case 'edit_product':
    case 'archive_product':
    case 'restore_product':
      return ['products', 'notifications'];
  }
}

export function mergePendingEditableData(
  current: AIEditableActionData,
  updates: Record<string, unknown>,
  products: CatalogProduct[],
  today: string,
  language: AccountLanguage,
  isFinancialManager: boolean,
  callerRole?: BusinessRole,
  currency = 'DOP'
): HydratedProposalResult {
  if (current.kind === 'archive_product' || current.kind === 'restore_product') {
    return validateAndHydrateProposal({
      kind: current.kind,
      rawPayload: {
        product_id: current.productId,
        reason: updates.reason !== undefined ? String(updates.reason) : current.reason,
      },
      products,
      today,
      language,
      isFinancialManager,
      callerRole,
      currency,
    });
  }

  if (current.kind === 'sale') {
    const rawPayment = updates.paymentMethod ?? updates.payment_method;
    const nextPayment =
      rawPayment !== undefined && rawPayment !== null && String(rawPayment).trim() !== ''
        ? normalizePaymentMethod(String(rawPayment)) ?? current.paymentMethod
        : current.paymentMethod;

    const existingById = new Map(current.items.map((it) => [it.productId, it]));
    const catalogById = new Map(products.map((p) => [p.id, p]));

    const resolveIncomingSaleItem = (
      raw: unknown,
      singleItemFallback: boolean
    ): {
      productId: string;
      productName?: string;
      quantity: number;
      unitPrice?: number;
    } => {
      const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const rawId = String(obj.productId ?? obj.product_id ?? '').trim();
      const rawName = String(obj.productName ?? obj.product_name ?? obj.name ?? '').trim();

      let resolvedProductId = rawId;
      let matchedProduct = resolvedProductId ? catalogById.get(resolvedProductId) : undefined;
      if (!matchedProduct && rawName) {
        const match = findCatalogMatches(rawName, products);
        if (match.exactMatch) {
          matchedProduct = match.exactMatch;
          resolvedProductId = match.exactMatch.id;
        }
      }

      const existing =
        (resolvedProductId ? existingById.get(resolvedProductId) : undefined) ??
        (!resolvedProductId && !rawName && singleItemFallback && current.items.length === 1
          ? current.items[0]
          : undefined);

      resolvedProductId = resolvedProductId || existing?.productId || '';
      const catalogProduct = matchedProduct ?? catalogById.get(resolvedProductId);

      // Quantity: use explicit value when provided, otherwise preserve existing quantity
      const hasExplicitQty =
        obj.quantity !== undefined && obj.quantity !== null && obj.quantity !== '';
      const resolvedQuantity = hasExplicitQty
        ? Number(obj.quantity)
        : existing
          ? existing.quantity
          : 0;

      // FIX 01: Strictly distinguish omitted unitPrice from explicit unitPrice.
      // Never coerce omitted unitPrice to 0!
      const explicitPriceKeyProvided =
        Object.prototype.hasOwnProperty.call(obj, 'unitPrice') ||
        Object.prototype.hasOwnProperty.call(obj, 'unit_price') ||
        Object.prototype.hasOwnProperty.call(obj, 'price');
      const rawUnitPrice = obj.unitPrice ?? obj.unit_price ?? obj.price;

      let resolvedUnitPrice: number | undefined;
      if (
        explicitPriceKeyProvided &&
        rawUnitPrice !== undefined &&
        rawUnitPrice !== null &&
        rawUnitPrice !== ''
      ) {
        // Explicit price override provided -> pass through so validateAndHydrateProposal enforces RBAC & bounds
        resolvedUnitPrice = Number(rawUnitPrice);
      } else if (existing) {
        // Omitted on an existing line item -> preserve previously authorized unitPrice
        resolvedUnitPrice = existing.unitPrice;
      } else if (catalogProduct) {
        // Omitted on a newly added product -> resolve authorized catalog price (never 0)
        resolvedUnitPrice = Number(catalogProduct.price);
      } else {
        // Leave undefined so validateAndHydrateProposal resolves from catalog or rejects unknown product
        resolvedUnitPrice = undefined;
      }

      return {
        productId: resolvedProductId,
        ...(rawName ? { productName: rawName } : {}),
        quantity: resolvedQuantity,
        ...(resolvedUnitPrice !== undefined ? { unitPrice: resolvedUnitPrice } : {}),
      };
    };

    let mergedItems: Array<{
      productId: string;
      productName?: string;
      quantity: number;
      unitPrice?: number;
    }>;

    if (Array.isArray(updates.items)) {
      mergedItems = updates.items.map((raw) =>
        resolveIncomingSaleItem(raw, (updates.items as unknown[]).length === 1)
      );
    } else {
      mergedItems = current.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      }));
      if (
        updates.quantity !== undefined &&
        updates.quantity !== null &&
        updates.quantity !== '' &&
        mergedItems.length === 1
      ) {
        mergedItems[0].quantity = Number(updates.quantity);
      }
      const singleUnitPrice = updates.unitPrice ?? updates.unit_price ?? updates.price;
      if (
        singleUnitPrice !== undefined &&
        singleUnitPrice !== null &&
        singleUnitPrice !== '' &&
        mergedItems.length === 1
      ) {
        mergedItems[0].unitPrice = Number(singleUnitPrice);
      }
    }

    // FASE 4: Support additive multi-item edits ("Y agrega dos destornilladores") on the SAME pending action
    const rawAddItems = Array.isArray(updates.addItems)
      ? updates.addItems
      : Array.isArray(updates.add_items)
        ? updates.add_items
        : null;
    if (rawAddItems && rawAddItems.length > 0) {
      for (const rawAdd of rawAddItems) {
        const resolved = resolveIncomingSaleItem(rawAdd, false);
        const existingIdx = resolved.productId
          ? mergedItems.findIndex((it) => it.productId === resolved.productId)
          : -1;
        if (existingIdx >= 0) {
          mergedItems[existingIdx] = {
            ...mergedItems[existingIdx],
            quantity: mergedItems[existingIdx].quantity + Math.max(0, resolved.quantity),
            ...(resolved.unitPrice !== undefined ? { unitPrice: resolved.unitPrice } : {}),
          };
        } else {
          mergedItems.push(resolved);
        }
      }
    }

    // FASE 4: Support removing specific line items from a multi-item pending sale
    const rawRemoveIds = Array.isArray(updates.removeProductIds)
      ? updates.removeProductIds
      : Array.isArray(updates.remove_product_ids)
        ? updates.remove_product_ids
        : [];
    const removeIdSet = new Set(rawRemoveIds.map((v) => String(v).trim()).filter(Boolean));
    const rawRemoveNames = Array.isArray(updates.removeProductNames)
      ? updates.removeProductNames
      : Array.isArray(updates.remove_product_names)
        ? updates.remove_product_names
        : [];
    for (const rn of rawRemoveNames) {
      const m = findCatalogMatches(String(rn || ''), products);
      if (m.exactMatch) removeIdSet.add(m.exactMatch.id);
    }
    if (removeIdSet.size > 0) {
      mergedItems = mergedItems.filter((it) => !removeIdSet.has(it.productId));
    }

    return validateAndHydrateProposal({
      kind: 'sale',
      rawPayload: {
        payment_method: nextPayment,
        items: mergedItems,
      },
      products,
      today,
      language,
      isFinancialManager,
      callerRole,
      currency,
    });
  }

  if (current.kind === 'expense') {
    return validateAndHydrateProposal({
      kind: 'expense',
      rawPayload: {
        description:
          updates.description !== undefined ? String(updates.description) : current.description,
        amount: updates.amount !== undefined ? Number(updates.amount) : current.amount,
        category: updates.category !== undefined ? String(updates.category) : current.category,
        date: updates.date !== undefined ? String(updates.date) : current.date,
      },
      products,
      today,
      language,
      isFinancialManager,
      callerRole,
      currency,
    });
  }

  if (current.kind === 'stock') {
    return validateAndHydrateProposal({
      kind: 'stock',
      rawPayload: {
        product_id: current.productId,
        type: updates.type !== undefined ? String(updates.type) : current.type,
        quantity: updates.quantity !== undefined ? Number(updates.quantity) : current.quantity,
        reason: updates.reason !== undefined ? String(updates.reason) : current.reason,
      },
      products,
      today,
      language,
      isFinancialManager,
      callerRole,
      currency,
    });
  }

  if (current.kind === 'product') {
    return validateAndHydrateProposal({
      kind: 'product',
      rawPayload: {
        name: updates.name !== undefined ? String(updates.name) : current.name,
        price: updates.price !== undefined ? Number(updates.price) : current.price,
        stock: updates.stock !== undefined ? Number(updates.stock) : current.stock,
        min_stock: updates.minStock !== undefined ? Number(updates.minStock) : current.minStock,
        unit: updates.unit !== undefined ? String(updates.unit) : current.unit,
        category: updates.category !== undefined ? String(updates.category) : current.category,
        barcode: updates.barcode !== undefined ? String(updates.barcode) : current.barcode,
        sku: updates.sku !== undefined ? String(updates.sku) : current.sku,
        description:
          updates.description !== undefined ? String(updates.description) : current.description,
        cost_price: updates.costPrice !== undefined ? updates.costPrice : current.costPrice,
      },
      products,
      today,
      language,
      isFinancialManager,
      callerRole,
      currency,
    });
  }

  // edit_product: pass merged values so partial diff is recomputed against live catalog product
  return validateAndHydrateProposal({
    kind: 'edit_product',
    rawPayload: {
      product_id: current.productId,
      name: updates.name !== undefined ? String(updates.name) : current.name,
      price: updates.price !== undefined ? Number(updates.price) : current.price,
      min_stock: updates.minStock !== undefined ? Number(updates.minStock) : current.minStock,
      unit: updates.unit !== undefined ? String(updates.unit) : current.unit,
      category: updates.category !== undefined ? String(updates.category) : current.category,
      barcode: updates.barcode !== undefined ? String(updates.barcode) : current.barcode,
      sku: updates.sku !== undefined ? String(updates.sku) : current.sku,
      description:
        updates.description !== undefined ? String(updates.description) : current.description,
      cost_price: updates.costPrice !== undefined ? updates.costPrice : current.costPrice,
    },
    products,
    today,
    language,
    isFinancialManager,
    callerRole,
    currency,
    allowNoOpEdit: true,
  });
}

// ─── FIX 07: Monetary normalization for CSV/XLSX/document imports ─────────────

export interface NormalizedImportMoneyResult {
  ok: boolean;
  /** Clean SQL-safe decimal string (e.g. "1250.50") when ok=true, or original raw string when ok=false so stage_inventory_import flags INVALID_PRICE */
  normalized: string;
  reason?: 'empty' | 'foreign_currency' | 'ambiguous' | 'invalid' | 'too_many_decimals';
  detectedCurrency?: string;
}

const DOLLAR_SIGN_COMPATIBLE_CURRENCIES = new Set([
  'DOP',
  'USD',
  'MXN',
  'COP',
  'ARS',
  'CLP',
  'CAD',
  'UYU',
  'AUD',
  'NZD',
  'SGD',
  'HKD',
  'TTD',
  'JMD',
  'BSD',
  'BBD',
  'XCD',
]);

const COMMA_DECIMAL_CURRENCIES = new Set([
  'EUR',
  'BRL',
  'ARS',
  'CLP',
  'COP',
  'UYU',
  'VES',
  'PYG',
  'BOB',
  'CRC',
]);

const EXPLICIT_CURRENCY_TOKENS: Array<{ pattern: RegExp; code: string }> = [
  { pattern: /^RD\$\s*/i, code: 'DOP' },
  { pattern: /\s*RD\$$/i, code: 'DOP' },
  { pattern: /^DOP\s+/i, code: 'DOP' },
  { pattern: /^DOP(?=\d)/i, code: 'DOP' },
  { pattern: /\s+DOP$/i, code: 'DOP' },
  { pattern: /^US\$\s*/i, code: 'USD' },
  { pattern: /\s*US\$$/i, code: 'USD' },
  { pattern: /^USD\s+/i, code: 'USD' },
  { pattern: /^USD(?=\d)/i, code: 'USD' },
  { pattern: /\s+USD$/i, code: 'USD' },
  { pattern: /^MX\$\s*/i, code: 'MXN' },
  { pattern: /^MXN\s*/i, code: 'MXN' },
  { pattern: /\s+MXN$/i, code: 'MXN' },
  { pattern: /^R\$\s*/i, code: 'BRL' },
  { pattern: /^BRL\s*/i, code: 'BRL' },
  { pattern: /\s+BRL$/i, code: 'BRL' },
  { pattern: /^COP\$\s*/i, code: 'COP' },
  { pattern: /^COP\s+/i, code: 'COP' },
  { pattern: /\s+COP$/i, code: 'COP' },
  { pattern: /^CA\$\s*/i, code: 'CAD' },
  { pattern: /^CAD\s*/i, code: 'CAD' },
  { pattern: /\s+CAD$/i, code: 'CAD' },
  { pattern: /^€\s*/, code: 'EUR' },
  { pattern: /\s*€$/, code: 'EUR' },
  { pattern: /^EUR\s*/i, code: 'EUR' },
  { pattern: /\s+EUR$/i, code: 'EUR' },
  { pattern: /^£\s*/, code: 'GBP' },
  { pattern: /\s*£$/, code: 'GBP' },
  { pattern: /^GBP\s*/i, code: 'GBP' },
  { pattern: /\s+GBP$/i, code: 'GBP' },
  { pattern: /^HTG\s*/i, code: 'HTG' },
  { pattern: /\s+HTG$/i, code: 'HTG' },
  { pattern: /^G\s*(?=\d)/, code: 'HTG' },
  { pattern: /\s*G$/, code: 'HTG' },
];

/**
 * Normalizes formatted monetary values from CSV/XLSX/document imports into strict
 * PostgreSQL-safe decimal strings (`^[0-9]{1,12}(\.[0-9]{1,4})?$`) before staging.
 *
 * Rules:
 * - Accepts matching business currency symbols/codes (`RD$180`, `$1,250.00`, `RD$2,500.50`, `€1.250,50`).
 * - NEVER silently converts foreign currencies (e.g. `€100` in a `DOP` business is returned un-normalized with `reason: 'foreign_currency'`).
 * - NEVER silently guesses ambiguous separator formats (e.g. `1.250` in `DOP` or `1,250` in `EUR` is flagged `reason: 'ambiguous'`).
 */
export function normalizeImportMonetaryValue(
  rawValue: string | number | null | undefined,
  businessCurrency = 'DOP'
): NormalizedImportMoneyResult {
  if (rawValue === null || rawValue === undefined) {
    return { ok: true, normalized: '', reason: 'empty' };
  }
  const raw = String(rawValue)
    .replace(/\u00A0|\u202F/g, ' ')
    .trim();
  if (!raw) {
    return { ok: true, normalized: '', reason: 'empty' };
  }

  const bizCur = String(businessCurrency || 'DOP')
    .trim()
    .toUpperCase();

  let working = raw;
  let detectedCurrency: string | undefined;

  for (const tok of EXPLICIT_CURRENCY_TOKENS) {
    if (tok.pattern.test(working)) {
      detectedCurrency = tok.code;
      working = working.replace(tok.pattern, '').trim();
      break;
    }
  }

  if (detectedCurrency && detectedCurrency !== bizCur) {
    return {
      ok: false,
      normalized: raw,
      reason: 'foreign_currency',
      detectedCurrency,
    };
  }

  // Generic "$" symbol: allowed only when the business currency uses "$"
  if (!detectedCurrency && (/^\$\s*/.test(working) || /\s*\$$/.test(working))) {
    if (!DOLLAR_SIGN_COMPATIBLE_CURRENCIES.has(bizCur)) {
      return {
        ok: false,
        normalized: raw,
        reason: 'foreign_currency',
        detectedCurrency: 'USD',
      };
    }
    working = working.replace(/^\$\s*/, '').replace(/\s*\$$/, '').trim();
  }

  // Strip internal grouping spaces ONLY when valid 3-digit groups (e.g. "1 250,50" or "1 250.50")
  if (/^\d{1,3}(?: \d{3})+(?:[.,]\d{1,4})?$/.test(working)) {
    working = working.replace(/ /g, '');
  }

  // Reject anything containing letters, minus sign, or unexpected characters
  if (!/^[0-9.,]+$/.test(working)) {
    return { ok: false, normalized: raw, reason: 'invalid' };
  }

  const dotCount = (working.match(/\./g) || []).length;
  const commaCount = (working.match(/,/g) || []).length;

  let normalizedNumber: string | null = null;

  if (dotCount === 0 && commaCount === 0) {
    // Plain integer: "180"
    normalizedNumber = working;
  } else if (dotCount > 0 && commaCount > 0) {
    // Both "." and "," present — the rightmost separator MUST be the decimal separator
    const lastDot = working.lastIndexOf('.');
    const lastComma = working.lastIndexOf(',');
    if (lastDot > lastComma) {
      // US/RD style: "1,250.00" or "2,500.50"
      if (dotCount !== 1) return { ok: false, normalized: raw, reason: 'invalid' };
      const [intPart, decPart] = working.split('.');
      if (!/^\d{1,3}(?:,\d{3})+$/.test(intPart) || !/^\d{1,4}$/.test(decPart)) {
        return { ok: false, normalized: raw, reason: 'invalid' };
      }
      normalizedNumber = `${intPart.replace(/,/g, '')}.${decPart}`;
    } else {
      // European style: "1.250,50"
      if (commaCount !== 1) return { ok: false, normalized: raw, reason: 'invalid' };
      const [intPart, decPart] = working.split(',');
      if (!/^\d{1,3}(?:\.\d{3})+$/.test(intPart) || !/^\d{1,4}$/.test(decPart)) {
        return { ok: false, normalized: raw, reason: 'invalid' };
      }
      normalizedNumber = `${intPart.replace(/\./g, '')}.${decPart}`;
    }
  } else if (commaCount > 1) {
    // Multiple commas only: "1,250,000" -> thousands separator
    if (!/^\d{1,3}(?:,\d{3})+$/.test(working)) {
      return { ok: false, normalized: raw, reason: 'invalid' };
    }
    normalizedNumber = working.replace(/,/g, '');
  } else if (dotCount > 1) {
    // Multiple dots only: "1.250.000" -> thousands separator
    if (!/^\d{1,3}(?:\.\d{3})+$/.test(working)) {
      return { ok: false, normalized: raw, reason: 'invalid' };
    }
    normalizedNumber = working.replace(/\./g, '');
  } else if (commaCount === 1) {
    // Single comma, no dot
    const [intPart, fracPart] = working.split(',');
    if (!intPart || !fracPart) return { ok: false, normalized: raw, reason: 'invalid' };
    if (fracPart.length === 1 || fracPart.length === 2) {
      // Unambiguous decimal comma: "180,50" or "12,5"
      normalizedNumber = `${intPart}.${fracPart}`;
    } else if (fracPart.length === 3) {
      // 3 digits after comma: e.g. "1,250" vs "0,250"
      if (intPart === '0') {
        normalizedNumber = `0.${fracPart}`;
      } else if (!COMMA_DECIMAL_CURRENCIES.has(bizCur) && /^\d{1,3}$/.test(intPart)) {
        // Dot-decimal currency (DOP, USD, MXN, etc.): "1,250" is standard thousands
        normalizedNumber = `${intPart}${fracPart}`;
      } else {
        // Comma-decimal currency (EUR, BRL, etc.): "1,250" could be 1.25 or US 1250 -> ambiguous!
        return { ok: false, normalized: raw, reason: 'ambiguous' };
      }
    } else if (fracPart.length === 4 && COMMA_DECIMAL_CURRENCIES.has(bizCur)) {
      normalizedNumber = `${intPart}.${fracPart}`;
    } else {
      return { ok: false, normalized: raw, reason: 'invalid' };
    }
  } else if (dotCount === 1) {
    // Single dot, no comma
    const [intPart, fracPart] = working.split('.');
    if (!intPart || !fracPart) return { ok: false, normalized: raw, reason: 'invalid' };
    if (fracPart.length === 1 || fracPart.length === 2) {
      // Unambiguous decimal dot: "180.50" or "12.5"
      normalizedNumber = `${intPart}.${fracPart}`;
    } else if (fracPart.length === 3) {
      // 3 digits after dot: e.g. "1.250" vs "0.250"
      if (intPart === '0') {
        normalizedNumber = `0.${fracPart}`;
      } else if (COMMA_DECIMAL_CURRENCIES.has(bizCur) && /^\d{1,3}$/.test(intPart)) {
        // Comma-decimal currency (EUR, BRL, COP, etc.): "1.250" is standard thousands
        normalizedNumber = `${intPart}${fracPart}`;
      } else {
        // Dot-decimal currency (DOP, USD): "1.250" could be 1.250 or European 1250 -> ambiguous!
        return { ok: false, normalized: raw, reason: 'ambiguous' };
      }
    } else if (fracPart.length === 4 && !COMMA_DECIMAL_CURRENCIES.has(bizCur)) {
      normalizedNumber = `${intPart}.${fracPart}`;
    } else {
      return { ok: false, normalized: raw, reason: 'invalid' };
    }
  }

  if (!normalizedNumber || !/^[0-9]{1,12}(\.[0-9]{1,4})?$/.test(normalizedNumber)) {
    return { ok: false, normalized: raw, reason: 'invalid' };
  }
  // Money is stored with 2 decimals: drop only trailing zeros ("12.500" -> "12.5"); never round real digits.
  if (normalizedNumber.includes('.')) {
    const [i, f] = normalizedNumber.split('.');
    const trimmedFrac = f.replace(/0+$/, '');
    if (trimmedFrac.length > 2) {
      return { ok: false, normalized: raw, reason: 'too_many_decimals' };
    }
    normalizedNumber = trimmedFrac ? `${i}.${trimmedFrac}` : i;
  }

  return {
    ok: true,
    normalized: normalizedNumber,
    detectedCurrency: detectedCurrency ?? bizCur,
  };
}

/**
 * Normalizes a quantity cell from CSV/XLSX/document imports ("1,5", "1.5", "2") into the strict
 * decimal string accepted by stage_inventory_import (`^[0-9]{1,11}(\.[0-9]{1,3})?$`).
 * Ambiguous ("1.250"), over-precise (>3 decimals) or malformed values are returned untouched so
 * the row is flagged (INVALID_QUANTITY) instead of being silently altered.
 */
export function normalizeImportQuantityValue(rawValue: string | number | null | undefined): string {
  if (rawValue === null || rawValue === undefined) return '';
  const raw = String(rawValue).replace(/\u00A0|\u202F/g, ' ').trim();
  if (!raw) return '';
  const parsed = parseQuantityText(raw.replace(/ (?=\d{3}(?:\D|$))/g, ''));
  if (parsed.kind !== 'ok') return raw;
  const text = String(parsed.value);
  return /^[0-9]{1,11}(\.[0-9]{1,3})?$/.test(text) ? text : raw;
}

export type EmployeeRestrictionReason =
  | 'cost_or_margin'
  | 'financial_metrics'
  | 'expense_create'
  | 'other_sales';

export function isActionKindAllowedForRole(
  kind: AIActionKind,
  callerRole: 'owner' | 'admin' | 'employee'
): boolean {
  if (kind === 'sale') return true;
  if (kind === 'archive_product' || kind === 'restore_product') {
    return callerRole === 'owner';
  }
  return callerRole === 'owner' || callerRole === 'admin';
}

export function detectEmployeeRestrictedRequest(
  rawText: string,
  callerRole: 'owner' | 'admin' | 'employee'
): {
  restricted: boolean;
  reason?: EmployeeRestrictionReason;
  i18nKey?: 'error.forbiddenCostInfo' | 'error.forbiddenFinancialInfo' | 'error.forbiddenExpenseCreate';
} {
  if (callerRole !== 'employee') {
    return { restricted: false };
  }

  const normalized = String(rawText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return { restricted: false };

  // 1. Expense creation requests (never stage confirmation cards for employees)
  if (
    /\b(registra|registrar|anota|anotar|agrega|agregar|crea|crear|mete|meter|guarda|guardar|apunta|apuntar|ingresa|ingresar|record|log|add|register|create|enregistrer|ajouter|registra|aggiungi|erfassen|hinzufugen|registreren|anrejistre)\b[\w\s,.'$€£-]{0,30}\b(gasto|gastos|egreso|egresos|expense|expenses|despesa|despesas|depense|depenses|spesa|spese|ausgabe|ausgaben|uitgave|uitgaven|depans)\b/i.test(
      normalized
    ) ||
    /\b(nuevo|nueva|new|nova|nouvelle|nuova|neue|nieuwe|nouvo)\s+(gasto|egreso|expense|despesa|depense|spesa|ausgabe|uitgave|depans)\b/i.test(
      normalized
    ) ||
    /^(gasto|egreso|expense|despesa|depense|spesa|ausgabe|uitgave|depans)\s+(de|of|pour|di|von|van)?\s*[\d$€£]/i.test(
      normalized
    )
  ) {
    return {
      restricted: true,
      reason: 'expense_create',
      i18nKey: 'error.forbiddenExpenseCreate',
    };
  }

  // 2. Product acquisition costs, wholesale costs, and profit margins
  if (
    /\b(cuanto\s+(?:nos|me|se)\s+cost\w*|a\s+cuanto\s+(lo|la|los|las|nos|me)\s+compr\w*|costo\s+de\s+(adquisicion|compra|reposicion|proveedor|producto|unidad)|precio\s+de\s+costo|costo\s+unitario|precio\s+costo|cost\s+price|acquisition\s+cost|purchase\s+cost|wholesale\s+cost|what\s+did\s+[\w\s]{0,25}\s+cost\s+(?:us|me)|how\s+much\s+did\s+[\w\s]{0,25}\s+cost\s+(?:us|me)|custo\s+de\s+(aquisicao|compra)|preco\s+de\s+custo|cout\s+d'?achat|prix\s+de\s+revient|costo\s+di\s+acquisto|einkaufspreis|anschaffungskosten|inkoopprijs|konbyen\s+[\w\s]{0,20}\s+koute\s+nou)\b/i.test(
      normalized
    ) ||
    /\b(margen|margenes|margin|margins|margem|margens|marge|marges|margine|margini|gewinnmarge|winstmarge|maj\s+benefis)\b/i.test(
      normalized
    ) ||
    /\b(cual\s+es\s+el\s+costo|dime\s+el\s+costo|muestra\w*\s+el\s+costo|ver\s+el\s+costo|costos?\s+de\s+los\s+productos)\b/i.test(
      normalized
    )
  ) {
    return {
      restricted: true,
      reason: 'cost_or_margin',
      i18nKey: 'error.forbiddenCostInfo',
    };
  }

  // 3. Confidential business financial metrics, inventory valuation, expenses, global revenue, reports, billing
  if (
    /\b(ganancia|ganancias|utilidad|utilidades|beneficio|beneficios|rentabilidad|profit|profits|gross\s+profit|net\s+profit|lucro|lucros|benefice|benefices|profitto|profitti|gewinn|gewinne|winst|benefis)\b/i.test(
      normalized
    ) ||
    /\b(valorizacion\s+(del|de)\s+inventario|valor\s+(total\s+)?(del|de)\s+inventario|cuanto\s+vale\s+(el|todo\s+el|nuestro)\s+inventario|cuanto\s+(?:dinero\s+|plata\s+)?(?:tengo|tenemos|hay|esta)\s+invertid[oa]|capital\s+invertid[oa]|inversion\s+(?:en|del)\s+(?:inventario|stock|productos|mercancia)|how\s+much\s+(?:money\s+)?(?:is|have\s+(?:i|we))\s+invested|quanto\s+(?:tenho|temos|esta)\s+investid[oa]|combien\s+(?:est|avons\s+nous)\s+investi|quanto\s+(?:ho|abbiamo)\s+investito|wie\s+viel\s+(?:ist|haben\s+wir)\s+investiert|hoeveel\s+(?:is|hebben\s+we)\s+geinvesteerd|konbyen\s+(?:ki|nou)\s+envesti|inventory\s+valuation|total\s+inventory\s+value|inventory\s+value|valorizacao\s+do\s+estoque|valor\s+do\s+estoque|valeur\s+du\s+stock|valore\s+dell'?inventario|bestandswert|voorraadwaarde)\b/i.test(
      normalized
    ) ||
    /\b(gastos\s+(del|de\s+la|totales|mensuales|del\s+mes|de\s+hoy|del\s+negocio)|cuanto\s+gastamos|resumen\s+de\s+gastos|lista\s+de\s+gastos|ver\s+(los\s+)?gastos|business\s+expenses|total\s+expenses|how\s+much\s+did\s+we\s+spend|reporte\s+financiero|reportes\s+financieros|estado\s+de\s+resultados|financial\s+report|financial\s+reports|ingresos\s+(globales|totales|del\s+mes|del\s+negocio|de\s+hoy)|facturacion\s+(global|total|del\s+mes|y\s+suscripcion)|total\s+revenue|global\s+revenue|billing\s+and\s+subscription)\b/i.test(
      normalized
    )
  ) {
    return {
      restricted: true,
      reason: 'financial_metrics',
      i18nKey: 'error.forbiddenFinancialInfo',
    };
  }

  // 4. Other employees' sales history (allow "mis ventas" / "my sales")
  const askingOwnSales = /\b(mis\s+ventas|my\s+sales|minhas\s+vendas|mes\s+ventes|le\s+mie\s+vendite|meine\s+verkaufe|mijn\s+verkopen|lavant\s+mwen)\b/i.test(
    normalized
  );
  if (
    !askingOwnSales &&
    /\b(ventas\s+de\s+otros?|ventas\s+de\s+otro\s+empleado|historial\s+de\s+ventas\s+(del\s+negocio|global|general|de\s+todos|de\s+otros)|todas\s+las\s+ventas|cuanto\s+(vendimos|se\s+vendio|ha\s+vendido\s+el\s+negocio|vendio\s+(el\s+dueno|el\s+admin|otro))|other\s+employees['’]?\s+sales|all\s+business\s+sales|total\s+sales\s+(today|this\s+month|of\s+the\s+business))\b/i.test(
      normalized
    )
  ) {
    return {
      restricted: true,
      reason: 'other_sales',
      i18nKey: 'error.forbiddenFinancialInfo',
    };
  }

  return { restricted: false };
}


