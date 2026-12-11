import { createClient } from 'npm:@supabase/supabase-js@2.95.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_LANGS = new Set(['es', 'en', 'pt', 'fr', 'it', 'de', 'nl', 'ht']);
const VALID_CATEGORIES = new Set(['sales', 'inventory', 'profitability', 'expenses']);
const VALID_PRIORITIES = new Set(['high', 'medium', 'low']);
const VALID_INSIGHT_TYPES = new Set([
  'sales_growth',
  'pricing_margin',
  'low_rotation',
  'expense_reduction',
  'cross_sell_promo',
  'strategic_restock',
  'demand_trend',
  'loss_prevention',
]);
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12h deterministic cache window (zero LLM tokens)

interface CandidateInsight {
  fingerprint: string;
  category: 'sales' | 'inventory' | 'profitability' | 'expenses';
  insight_type:
    | 'sales_growth'
    | 'pricing_margin'
    | 'low_rotation'
    | 'expense_reduction'
    | 'cross_sell_promo'
    | 'strategic_restock'
    | 'demand_trend'
    | 'loss_prevention';
  priority: 'high' | 'medium' | 'low';
  title: string;
  finding: string;
  strategy: string;
  period_label: string;
  period_start: string;
  period_end: string;
  impact_amount: number | null;
  impact_label: string | null;
  currency: string;
  metrics: Record<string, unknown>;
  ai_context_prompt: string;
}

function sanitizeDeterministicCandidates(raw: unknown): CandidateInsight[] {
  if (!Array.isArray(raw)) return [];
  const deduped = new Map<string, CandidateInsight>();

  for (const item of raw.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    const fingerprint = typeof entry.fingerprint === 'string' ? entry.fingerprint.trim().slice(0, 160) : '';
    const category = typeof entry.category === 'string' ? entry.category : '';
    const insightType = typeof entry.insight_type === 'string' ? entry.insight_type : '';
    const priority = typeof entry.priority === 'string' ? entry.priority : '';
    const title = typeof entry.title === 'string' ? entry.title.trim().slice(0, 220) : '';
    const finding = typeof entry.finding === 'string' ? entry.finding.trim().slice(0, 1100) : '';
    const strategy = typeof entry.strategy === 'string' ? entry.strategy.trim().slice(0, 1500) : '';

    if (
      !fingerprint ||
      deduped.has(fingerprint) ||
      !VALID_CATEGORIES.has(category) ||
      !VALID_INSIGHT_TYPES.has(insightType) ||
      !VALID_PRIORITIES.has(priority) ||
      !title ||
      !finding ||
      !strategy
    ) {
      continue;
    }

    const impactAmount =
      typeof entry.impact_amount === 'number' && Number.isFinite(entry.impact_amount)
        ? entry.impact_amount
        : null;

    deduped.set(fingerprint, {
      fingerprint,
      category: category as CandidateInsight['category'],
      insight_type: insightType as CandidateInsight['insight_type'],
      priority: priority as CandidateInsight['priority'],
      title,
      finding,
      strategy,
      period_label: typeof entry.period_label === 'string' ? entry.period_label.trim().slice(0, 120) : '',
      period_start: typeof entry.period_start === 'string' ? entry.period_start.trim().slice(0, 32) : '',
      period_end: typeof entry.period_end === 'string' ? entry.period_end.trim().slice(0, 32) : '',
      impact_amount: impactAmount,
      impact_label:
        impactAmount !== null && typeof entry.impact_label === 'string'
          ? entry.impact_label.trim().slice(0, 160)
          : null,
      currency: typeof entry.currency === 'string' && entry.currency.trim() ? entry.currency.trim().slice(0, 10) : 'DOP',
      metrics:
        entry.metrics && typeof entry.metrics === 'object' && !Array.isArray(entry.metrics)
          ? (entry.metrics as Record<string, unknown>)
          : {},
      ai_context_prompt:
        typeof entry.ai_context_prompt === 'string'
          ? entry.ai_context_prompt.trim().slice(0, 1200)
          : '',
    });
  }

  return Array.from(deduped.values());
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return reply(405, { error: 'Method not allowed' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !supabaseAnonKey) {
    return reply(500, { error: 'Server configuration error' });
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return reply(401, { error: 'Unauthorized' });
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) {
    return reply(401, { error: 'Invalid session' });
  }

  let body: {
    businessId?: string;
    language?: string;
    forceRefresh?: boolean;
    dataSufficiency?: 'sufficient' | 'limited' | 'insufficient';
    dataSignature?: string;
    candidates?: CandidateInsight[];
  };
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: 'Invalid JSON payload' });
  }

  const businessId = typeof body.businessId === 'string' ? body.businessId.trim() : '';
  if (!UUID_REGEX.test(businessId)) {
    return reply(400, { error: 'Invalid businessId' });
  }

  const language =
    typeof body.language === 'string' && VALID_LANGS.has(body.language.toLowerCase())
      ? body.language.toLowerCase()
      : 'es';
  const forceRefresh = Boolean(body.forceRefresh);
  const dataSignature =
    typeof body.dataSignature === 'string' ? body.dataSignature.trim().slice(0, 240) : '';

  // Verify live membership + manager role (owner/admin only)
  const { data: membership, error: memberErr } = await userClient
    .from('business_members')
    .select('role')
    .eq('business_id', businessId)
    .eq('user_id', userData.user.id)
    .maybeSingle();

  if (memberErr || !membership || (membership.role !== 'owner' && membership.role !== 'admin')) {
    return reply(403, { error: 'Forbidden: manager permissions required' });
  }

  // Enforce subscription entitlements (expired/read-only subscriptions can only read cached insights)
  const { data: entitlementData } = await userClient.rpc('get_business_entitlements', {
    p_business_id: businessId,
  });
  const isWriteAllowed =
    !entitlementData ||
    Boolean((entitlementData as { isLegacyMigration?: boolean }).isLegacyMigration) ||
    Boolean((entitlementData as { isWriteAllowed?: boolean }).isWriteAllowed);

  if (!isWriteAllowed) {
    const { data: cached } = await userClient
      .from('business_insights')
      .select('*')
      .eq('business_id', businessId)
      .order('generated_at', { ascending: false });

    return reply(200, {
      insights: cached ?? [],
      cached: true,
      readOnly: true,
      aiEnriched: false,
      tokensUsed: 0,
      lastGeneratedAt: cached?.[0]?.generated_at ?? null,
    });
  }

  const dataSufficiency =
    body.dataSufficiency === 'insufficient' || body.dataSufficiency === 'limited'
      ? body.dataSufficiency
      : 'sufficient';

  // Strictly deterministic candidates: zero recommendations when data is insufficient
  const finalCandidates =
    dataSufficiency === 'insufficient' ? [] : sanitizeDeterministicCandidates(body.candidates);

  // Check periodic cache window + significant data change signature
  const { data: lastRun } = await userClient
    .from('business_insight_runs')
    .select('created_at, ai_enriched, language, data_signature')
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const lastRunTs = lastRun?.created_at ? Date.parse(lastRun.created_at) : 0;
  const elapsedMs = Date.now() - lastRunTs;
  const dataChangedSignificantly =
    !dataSignature ||
    !lastRun?.data_signature ||
    dataSignature !== lastRun.data_signature;
  const isCacheFresh =
    lastRunTs > 0 &&
    elapsedMs < CACHE_TTL_MS &&
    lastRun?.language === language &&
    !dataChangedSignificantly;

  if (!forceRefresh && isCacheFresh) {
    const { data: cached } = await userClient
      .from('business_insights')
      .select('*')
      .eq('business_id', businessId)
      .order('generated_at', { ascending: false });

    const candidateFingerprints = new Set(finalCandidates.map((c) => c.fingerprint));
    const hasStaleActiveRows = (cached ?? []).some(
      (row: { status?: string; fingerprint?: string }) =>
        row.status === 'active' && !candidateFingerprints.has(row.fingerprint ?? '')
    );

    if (!hasStaleActiveRows) {
      return reply(200, {
        insights: cached ?? [],
        cached: true,
        aiEnriched: false,
        tokensUsed: 0,
        lastGeneratedAt: lastRun?.created_at ?? null,
      });
    }
  }

  // Strictly deterministic persistence: zero LLM calls, zero token consumption, preserves completed/dismissed history, and removes resolved active rows
  const { data: synced, error: syncErr } = await userClient.rpc('sync_business_insights', {
    p_business_id: businessId,
    p_insights: finalCandidates,
    p_language: language,
    p_trigger_source: forceRefresh ? 'manual' : 'auto',
    p_data_sufficiency: dataSufficiency,
    p_ai_enriched: false,
    p_data_signature: dataSignature || null,
    p_tokens_used: 0,
  });

  if (syncErr) {
    return reply(500, { error: 'Failed to store insights' });
  }

  return reply(200, {
    insights: synced ?? [],
    cached: false,
    aiEnriched: false,
    tokensUsed: 0,
    dataChangedSignificantly,
    lastGeneratedAt: new Date().toISOString(),
  });
});
