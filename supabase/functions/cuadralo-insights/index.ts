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
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12h automatic cache window to control AI cost
const MANUAL_COOLDOWN_MS = 2 * 60 * 1000; // 2m anti-spam cooldown on manual AI enrichment
const MAX_DAILY_AI_RUNS = 3; // Strict server-side daily AI narrative cap per business (never consumes user chat quota)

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

const LANGUAGE_NAMES: Record<string, string> = {
  es: 'Spanish',
  en: 'English',
  pt: 'Portuguese',
  fr: 'French',
  it: 'Italian',
  de: 'German',
  nl: 'Dutch',
  ht: 'Haitian Creole',
};

async function enrichInsightsWithOpenAI(
  candidates: CandidateInsight[],
  language: string,
  businessName: string,
  businessType: string | null | undefined,
  currency: string
): Promise<{ insights: CandidateInsight[]; enriched: boolean; tokensUsed: number }> {
  const apiKey = Deno.env.get('OPENAI_API_KEY')?.trim();
  if (!apiKey || candidates.length === 0) {
    return { insights: candidates, enriched: false, tokensUsed: 0 };
  }

  const compactInput = candidates.map((item) => ({
    fingerprint: item.fingerprint,
    category: item.category,
    insight_type: item.insight_type,
    priority: item.priority,
    period_label: item.period_label,
    impact_amount: item.impact_amount,
    currency: item.currency,
    metrics: item.metrics,
    draft_title: item.title,
    draft_finding: item.finding,
    draft_strategy: item.strategy,
  }));

  const targetLang = LANGUAGE_NAMES[language] ?? 'Spanish';

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 14_000);

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.2,
        max_tokens: 1400,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: [
              'You are a senior retail & SMB Business Intelligence advisor for Cuadralo.',
              `Write exclusively in ${targetLang}.`,
              'Refine the provided deterministic business insights so each title, finding, and strategy reads clearly, concisely, and actionably like Shopify Sidekick or QuickBooks Insights.',
              'STRICT RULES:',
              '1. NEVER invent, alter, round differently, or fabricate any number, product name, currency amount, percentage, or timeframe. Every number must come verbatim from the input.',
              '2. NEVER add new insights or drop existing fingerprints. Return the exact same list of fingerprints.',
              '3. Keep titles under 75 characters, findings under 220 characters, and strategies under 280 characters.',
              '4. Never execute or imply automated changes; frame strategies as recommendations for the business owner.',
              'Return JSON: { "items": [{ "fingerprint": "...", "title": "...", "finding": "...", "strategy": "..." }] }.',
            ].join('\n'),
          },
          {
            role: 'user',
            content: JSON.stringify({
              business: businessName,
              businessType: businessType ?? 'retail',
              currency,
              insights: compactInput,
            }),
          },
        ],
      }),
    });

    clearTimeout(timeoutId);
    if (!response.ok) {
      return { insights: candidates, enriched: false, tokensUsed: 0 };
    }

    const payload = await response.json();
    const tokensUsed =
      typeof payload?.usage?.total_tokens === 'number' && Number.isFinite(payload.usage.total_tokens)
        ? Math.max(0, Math.round(payload.usage.total_tokens))
        : 0;
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      return { insights: candidates, enriched: false, tokensUsed };
    }

    const parsed = JSON.parse(content) as {
      items?: Array<{
        fingerprint?: string;
        title?: string;
        finding?: string;
        strategy?: string;
      }>;
    };
    const refinedMap = new Map<
      string,
      { title?: string; finding?: string; strategy?: string }
    >();
    for (const entry of parsed.items ?? []) {
      if (entry && typeof entry.fingerprint === 'string') {
        refinedMap.set(entry.fingerprint, entry);
      }
    }

    const merged = candidates.map((item) => {
      const ref = refinedMap.get(item.fingerprint);
      if (!ref) return item;
      const title =
        typeof ref.title === 'string' && ref.title.trim().length >= 4 && ref.title.trim().length <= 220
          ? ref.title.trim()
          : item.title;
      const finding =
        typeof ref.finding === 'string' && ref.finding.trim().length >= 8 && ref.finding.trim().length <= 1100
          ? ref.finding.trim()
          : item.finding;
      const strategy =
        typeof ref.strategy === 'string' && ref.strategy.trim().length >= 8 && ref.strategy.trim().length <= 1500
          ? ref.strategy.trim()
          : item.strategy;
      return { ...item, title, finding, strategy };
    });

    return { insights: merged, enriched: refinedMap.size > 0, tokensUsed };
  } catch {
    return { insights: candidates, enriched: false, tokensUsed: 0 };
  }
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
      lastGeneratedAt: cached?.[0]?.generated_at ?? null,
    });
  }

  const isLegacyMigration = Boolean(
    (entitlementData as { isLegacyMigration?: boolean } | null)?.isLegacyMigration
  );
  const aiUsage = (
    entitlementData as {
      usage?: { aiQueries?: { unlimited?: boolean; overLimit?: boolean; remaining?: number | null } };
    } | null
  )?.usage?.aiQueries;
  const aiQuotaAllowed =
    !entitlementData ||
    isLegacyMigration ||
    !aiUsage ||
    Boolean(aiUsage.unlimited) ||
    (!aiUsage.overLimit && (aiUsage.remaining === null || aiUsage.remaining === undefined || aiUsage.remaining > 0));

  // Fetch business metadata for grounded narrative refinement
  const { data: businessRow } = await userClient
    .from('businesses')
    .select('name, business_type, currency')
    .eq('id', businessId)
    .maybeSingle();

  // Check periodic cache window + significant data change signature before invoking AI
  const { data: lastRun } = await userClient
    .from('business_insight_runs')
    .select('created_at, ai_enriched, language, data_signature')
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const lastRunTs = lastRun?.created_at ? Date.parse(lastRun.created_at) : 0;
  const elapsedMs = Date.now() - lastRunTs;
  const dataChangedSignificantly = Boolean(
    dataSignature && lastRun?.data_signature && dataSignature !== lastRun.data_signature
  );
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

    return reply(200, {
      insights: cached ?? [],
      cached: true,
      aiEnriched: Boolean(lastRun?.ai_enriched),
      lastGeneratedAt: lastRun?.created_at ?? null,
    });
  }

  const candidates = Array.isArray(body.candidates) ? body.candidates.slice(0, 12) : [];
  const dataSufficiency =
    body.dataSufficiency === 'insufficient' || body.dataSufficiency === 'limited'
      ? body.dataSufficiency
      : 'sufficient';

  // Enforce strict daily cap on server-side AI narrative refinements (never consumes user monthly ai_queries chat quota)
  const twentyFourHoursAgoIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count: recentAiRunsCount } = await userClient
    .from('business_insight_runs')
    .select('id', { count: 'exact', head: true })
    .eq('business_id', businessId)
    .eq('ai_enriched', true)
    .gte('created_at', twentyFourHoursAgoIso);

  const withinDailyAiCap = (recentAiRunsCount ?? 0) < MAX_DAILY_AI_RUNS;

  // Only invoke OpenAI if subscription AI quota allows it, daily AI cap not reached, outside anti-spam cooldown, AND real deterministic findings exist
  const allowAiCall =
    aiQuotaAllowed &&
    withinDailyAiCap &&
    candidates.length > 0 &&
    (lastRunTs === 0 ||
      elapsedMs >= MANUAL_COOLDOWN_MS ||
      lastRun?.language !== language);

  let finalCandidates = candidates;
  let aiEnriched = false;
  let tokensUsed = 0;

  if (allowAiCall) {
    const refined = await enrichInsightsWithOpenAI(
      candidates,
      language,
      businessRow?.name ?? 'Cuadralo Business',
      businessRow?.business_type,
      businessRow?.currency ?? 'DOP'
    );
    finalCandidates = refined.insights;
    aiEnriched = refined.enriched;
    tokensUsed = refined.tokensUsed;
  }

  // Persist atomically via SECURITY DEFINER RPC (preserves completed/dismissed history)
  const { data: synced, error: syncErr } = await userClient.rpc('sync_business_insights', {
    p_business_id: businessId,
    p_insights: finalCandidates,
    p_language: language,
    p_trigger_source: forceRefresh ? 'manual' : 'auto',
    p_data_sufficiency: dataSufficiency,
    p_ai_enriched: aiEnriched,
    p_data_signature: dataSignature || null,
    p_tokens_used: tokensUsed,
  });

  if (syncErr) {
    return reply(500, { error: 'Failed to store insights' });
  }

  return reply(200, {
    insights: synced ?? [],
    cached: false,
    aiEnriched,
    tokensUsed,
    dataChangedSignificantly,
    lastGeneratedAt: new Date().toISOString(),
  });
});
