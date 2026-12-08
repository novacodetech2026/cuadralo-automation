import { normalizeAccountLanguage, type AccountLanguage } from '../i18n';
import { requireSupabase } from '../lib/supabaseClient';
import { queryError } from '../services/supabaseErrors';
import type {
  GrowthInsight,
  GrowthInsightCandidate,
  GrowthInsightCategory,
  GrowthInsightPriority,
  GrowthInsightStatus,
  GrowthInsightType,
  GrowthInsightsAnalysisResult,
} from '../types/cuadralo';
import { isMissingSchemaObjectError } from './businessRepository';

interface BusinessInsightRow {
  id: string;
  business_id: string;
  fingerprint: string;
  category: GrowthInsightCategory;
  insight_type: GrowthInsightType;
  priority: GrowthInsightPriority;
  status: GrowthInsightStatus;
  title: string;
  finding: string;
  strategy: string;
  period_label: string;
  period_start: string;
  period_end: string;
  impact_amount: number | string | null;
  impact_label: string | null;
  currency: string;
  metrics: Record<string, unknown> | null;
  ai_context_prompt: string;
  ai_enriched: boolean;
  language: string;
  generated_at: string;
  expires_at?: string | null;
  completed_at?: string | null;
  dismissed_at?: string | null;
}

const INSIGHT_COLUMNS =
  'id, business_id, fingerprint, category, insight_type, priority, status, title, finding, strategy, period_label, period_start, period_end, impact_amount, impact_label, currency, metrics, ai_context_prompt, ai_enriched, language, generated_at, expires_at, completed_at, dismissed_at';

const LOCAL_STATUS_PREFIX = 'cuadralo.insights.status.';

function mapRow(row: BusinessInsightRow): GrowthInsight {
  return {
    id: row.id,
    businessId: row.business_id,
    fingerprint: row.fingerprint,
    category: row.category,
    insightType: row.insight_type,
    priority: row.priority,
    status: row.status,
    title: row.title,
    finding: row.finding,
    strategy: row.strategy,
    periodLabel: row.period_label,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    impactAmount:
      row.impact_amount === null || row.impact_amount === undefined
        ? null
        : Number(row.impact_amount),
    impactLabel: row.impact_label ?? null,
    currency: row.currency || 'DOP',
    metrics: row.metrics && typeof row.metrics === 'object' ? row.metrics : {},
    aiContextPrompt: row.ai_context_prompt,
    aiEnriched: Boolean(row.ai_enriched),
    language: normalizeAccountLanguage(row.language),
    generatedAt: row.generated_at,
    expiresAt: row.expires_at ?? undefined,
    completedAt: row.completed_at ?? null,
    dismissedAt: row.dismissed_at ?? null,
  };
}

function toDbPayload(candidates: GrowthInsightCandidate[]) {
  return candidates.map((item) => ({
    fingerprint: item.fingerprint,
    category: item.category,
    insight_type: item.insightType,
    priority: item.priority,
    title: item.title,
    finding: item.finding,
    strategy: item.strategy,
    period_label: item.periodLabel,
    period_start: item.periodStart,
    period_end: item.periodEnd,
    impact_amount: item.impactAmount,
    impact_label: item.impactLabel,
    currency: item.currency,
    metrics: item.metrics,
    ai_context_prompt: item.aiContextPrompt,
  }));
}

function isUnavailableInsightsSchemaError(error: unknown): boolean {
  if (isMissingSchemaObjectError(error)) return true;
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return code === '42P01' || code === 'PGRST205' || code === '42883';
}

interface LocalStatusRecord {
  status: GrowthInsightStatus;
  completedAt: string | null;
  dismissedAt: string | null;
}

function readLocalStatuses(businessId: string): Record<string, LocalStatusRecord> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(`${LOCAL_STATUS_PREFIX}${businessId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalStatuses(
  businessId: string,
  map: Record<string, LocalStatusRecord>
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(`${LOCAL_STATUS_PREFIX}${businessId}`, JSON.stringify(map));
  } catch {
    // Ignore storage errors in restricted frames
  }
}

function buildFallbackInsights(
  businessId: string,
  language: AccountLanguage,
  candidates: GrowthInsightCandidate[]
): GrowthInsight[] {
  const nowIso = new Date().toISOString();
  const localStatuses = readLocalStatuses(businessId);
  return candidates.map((candidate) => {
    const saved = localStatuses[candidate.fingerprint];
    return {
      id: `local:${candidate.fingerprint}`,
      businessId,
      fingerprint: candidate.fingerprint,
      category: candidate.category,
      insightType: candidate.insightType,
      priority: candidate.priority,
      status: saved?.status ?? 'active',
      title: candidate.title,
      finding: candidate.finding,
      strategy: candidate.strategy,
      periodLabel: candidate.periodLabel,
      periodStart: candidate.periodStart,
      periodEnd: candidate.periodEnd,
      impactAmount: candidate.impactAmount,
      impactLabel: candidate.impactLabel,
      currency: candidate.currency,
      metrics: candidate.metrics,
      aiContextPrompt: candidate.aiContextPrompt,
      aiEnriched: false,
      language,
      generatedAt: nowIso,
      completedAt: saved?.completedAt ?? null,
      dismissedAt: saved?.dismissedAt ?? null,
    };
  });
}

export interface SyncGrowthInsightsResult {
  insights: GrowthInsight[];
  cached: boolean;
  aiEnriched: boolean;
  lastGeneratedAt: string | null;
  readOnly?: boolean;
  persistedInSupabase: boolean;
}

export const growthInsightsRepository = {
  async listByBusiness(businessId: string): Promise<{
    insights: GrowthInsight[];
    lastGeneratedAt: string | null;
    lastDataSignature: string | null;
    aiEnriched: boolean;
    schemaAvailable: boolean;
  }> {
    const supabase = requireSupabase();
    const [{ data, error }, { data: runRow }] = await Promise.all([
      supabase
        .from('business_insights')
        .select(INSIGHT_COLUMNS)
        .eq('business_id', businessId)
        .order('generated_at', { ascending: false }),
      supabase
        .from('business_insight_runs')
        .select('created_at, ai_enriched, data_signature')
        .eq('business_id', businessId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (error) {
      if (isUnavailableInsightsSchemaError(error)) {
        return {
          insights: [],
          lastGeneratedAt: null,
          lastDataSignature: null,
          aiEnriched: false,
          schemaAvailable: false,
        };
      }
      throw queryError('growthInsights.listByBusiness', error, 'Could not load growth insights.');
    }

    const mapped = ((data ?? []) as BusinessInsightRow[]).map(mapRow);
    const latest = mapped[0];
    const runMeta = runRow as {
      created_at?: string | null;
      ai_enriched?: boolean | null;
      data_signature?: string | null;
    } | null;

    return {
      insights: mapped,
      lastGeneratedAt: runMeta?.created_at ?? latest?.generatedAt ?? null,
      lastDataSignature: runMeta?.data_signature ?? null,
      aiEnriched: Boolean(runMeta?.ai_enriched) || mapped.some((item) => item.aiEnriched),
      schemaAvailable: true,
    };
  },

  async syncInsights(params: {
    businessId: string;
    language: AccountLanguage;
    forceRefresh: boolean;
    analysis: GrowthInsightsAnalysisResult;
  }): Promise<SyncGrowthInsightsResult> {
    const { businessId, language, forceRefresh, analysis } = params;
    const supabase = requireSupabase();
    const dbCandidates = toDbPayload(analysis.candidates);

    // 1. Primary path: server-side Edge Function (enforces RBAC, subscription, 12h cache, significant-change invalidation, and optional AI refinement)
    try {
      const { data: fnData, error: fnError } = await supabase.functions.invoke('cuadralo-insights', {
        body: {
          businessId,
          language,
          forceRefresh,
          dataSufficiency: analysis.dataSufficiency,
          dataSignature: analysis.dataSignature,
          candidates: dbCandidates,
        },
      });

      if (!fnError && fnData && Array.isArray((fnData as { insights?: unknown }).insights)) {
        const rows = (fnData as { insights: BusinessInsightRow[] }).insights;
        return {
          insights: rows.map(mapRow),
          cached: Boolean((fnData as { cached?: boolean }).cached),
          aiEnriched: Boolean((fnData as { aiEnriched?: boolean }).aiEnriched),
          lastGeneratedAt:
            (fnData as { lastGeneratedAt?: string | null }).lastGeneratedAt ??
            new Date().toISOString(),
          readOnly: Boolean((fnData as { readOnly?: boolean }).readOnly),
          persistedInSupabase: true,
        };
      }
    } catch {
      // Edge Function may not be deployed yet; fall through to direct atomic RPC
    }

    // 2. Secondary path: direct atomic RPC sync_business_insights in Supabase
    const { data: rpcData, error: rpcError } = await supabase.rpc('sync_business_insights', {
      p_business_id: businessId,
      p_insights: dbCandidates,
      p_language: language,
      p_trigger_source: forceRefresh ? 'manual' : 'auto',
      p_data_sufficiency: analysis.dataSufficiency,
      p_ai_enriched: false,
      p_data_signature: analysis.dataSignature,
      p_tokens_used: 0,
    });

    if (!rpcError && Array.isArray(rpcData)) {
      return {
        insights: (rpcData as BusinessInsightRow[]).map(mapRow),
        cached: false,
        aiEnriched: false,
        lastGeneratedAt: new Date().toISOString(),
        persistedInSupabase: true,
      };
    }

    if (rpcError && !isUnavailableInsightsSchemaError(rpcError)) {
      // If user is in read-only or permission denied on write, still return any cached rows
      const existing = await this.listByBusiness(businessId).catch(() => null);
      if (existing?.schemaAvailable) {
        return {
          insights: existing.insights,
          cached: true,
          aiEnriched: existing.aiEnriched,
          lastGeneratedAt: existing.lastGeneratedAt,
          persistedInSupabase: true,
        };
      }
      throw queryError('growthInsights.syncInsights', rpcError, 'Could not refresh growth insights.');
    }

    // 3. Preview fallback ONLY when the Supabase migration has not been applied yet
    return {
      insights: buildFallbackInsights(businessId, language, analysis.candidates),
      cached: false,
      aiEnriched: false,
      lastGeneratedAt: new Date().toISOString(),
      persistedInSupabase: false,
    };
  },

  async updateStatus(
    businessId: string,
    insight: Pick<GrowthInsight, 'id' | 'fingerprint'>,
    status: GrowthInsightStatus
  ): Promise<GrowthInsight | null> {
    const nowIso = new Date().toISOString();
    const completedAt = status === 'completed' ? nowIso : null;
    const dismissedAt = status === 'dismissed' ? nowIso : null;

    if (insight.id.startsWith('local:')) {
      const current = readLocalStatuses(businessId);
      current[insight.fingerprint] = { status, completedAt, dismissedAt };
      writeLocalStatuses(businessId, current);
      return null;
    }

    const { data, error } = await requireSupabase()
      .from('business_insights')
      .update({
        status,
        completed_at: completedAt,
        dismissed_at: dismissedAt,
      })
      .eq('business_id', businessId)
      .eq('id', insight.id)
      .select(INSIGHT_COLUMNS)
      .single();

    if (error) {
      if (isUnavailableInsightsSchemaError(error)) {
        const current = readLocalStatuses(businessId);
        current[insight.fingerprint] = { status, completedAt, dismissedAt };
        writeLocalStatuses(businessId, current);
        return null;
      }
      throw queryError('growthInsights.updateStatus', error, 'Could not update insight status.');
    }

    return data ? mapRow(data as BusinessInsightRow) : null;
  },
};
