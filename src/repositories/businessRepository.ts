import { i18n, normalizeAccountLanguage, type AccountLanguage } from '../i18n';
import { normalizeAccountDeletionEligibility } from '../utils/accountDeletion';
import { requireSupabase } from '../lib/supabaseClient';
import { translateSupabaseError } from '../services/supabaseErrors';
import { isValidThemeId } from '../theme/themes';
import type {
  AccountDeletionEligibility,
  Business,
  BusinessInvitationRecord,
  BusinessMembership,
  BusinessRole,
  BusinessType,
  CreateBusinessInput,
  DisplayPreferences,
  OnboardingDraftData,
  OnboardingFocusArea,
  TeamMemberRecord,
  UserProfileRecord,
} from '../types/cuadralo';

interface BusinessRow {
  tax_enabled?: boolean; tax_name?: string; tax_rate?: number; tax_inclusive?: boolean; discounts_enabled?: boolean;
  default_payment_method?: 'Efectivo' | 'Transferencia' | 'Tarjeta' | null;
  language?: AccountLanguage;
  id: string;
  name: string;
  logo_url: string | null;
  currency: string;
  timezone: string;
  country: string | null;
  business_type?: string | null;
  focus_areas?: string[] | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

interface MembershipRow {
  id: string;
  business_id: string;
  user_id: string;
  role: BusinessRole;
  created_at: string;
}

interface ProfileRow {
  id: string;
  display_name: string;
  avatar_url: string | null;
  language?: string | null;
  notification_preference?: boolean | null;
  display_preferences?: Partial<DisplayPreferences> | null;
  onboarding_step?: number | null;
  onboarding_completed?: boolean | null;
  onboarding_data?: OnboardingDraftData | null;
  first_steps_dismissed?: boolean | null;
  first_steps_explored_ai?: boolean | null;
  created_at: string;
  updated_at: string;
}

interface TeamDirectoryRow {
  id?: string;
  membership_id?: string;
  businessId?: string;
  business_id?: string;
  userId?: string;
  user_id?: string;
  role: BusinessRole;
  displayName?: string | null;
  display_name?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
  avatar_url?: string | null;
  createdAt?: string;
  created_at?: string;
}

interface TeamDirectoryPayload {
  members?: TeamDirectoryRow[];
}

interface InvitationRow {
  id: string;
  business_id: string;
  email: string;
  role: 'admin' | 'employee';
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  invited_by: string;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
}

export function isMissingSchemaObjectError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: string; message?: string };
  const code = errObj.code ?? '';
  const msg = (errObj.message ?? '').toLowerCase();

  if (
    msg.includes('forbidden_business') ||
    msg.includes('business_not_found') ||
    msg.includes('auth_required') ||
    code === '42501'
  ) {
    return false;
  }

  return (
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('could not find the') ||
    msg.includes('schema cache') ||
    (msg.includes('column') && msg.includes('does not exist')) ||
    (msg.includes('function') && msg.includes('does not exist'))
  );
}

export const MIGRATION_0003_REQUIRED_ERROR =
  'La configuración de base de datos de Cuadralo está incompleta (falta aplicar las migraciones SQL). Ejecuta las migraciones SQL pendientes en Supabase e inténtalo nuevamente.';

const inFlightOnboardingLocks = new Map<string, Promise<unknown>>();

async function withUserOnboardingLock<T>(
  userId: string,
  fn: () => Promise<T>
): Promise<T> {
  const previous = inFlightOnboardingLocks.get(userId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(fn);
  inFlightOnboardingLocks.set(userId, next);

  try {
    return await next;
  } finally {
    if (inFlightOnboardingLocks.get(userId) === next) {
      inFlightOnboardingLocks.delete(userId);
    }
  }
}

const VALID_FOCUS_AREAS = new Set<OnboardingFocusArea>([
  'ventas',
  'inventario',
  'gastos',
  'reportes',
  'ia',
]);

function mapFocusAreas(raw: unknown): OnboardingFocusArea[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.filter(
    (item): item is OnboardingFocusArea =>
      typeof item === 'string' && VALID_FOCUS_AREAS.has(item as OnboardingFocusArea)
  );
}

function mapDisplayPreferences(
  raw: Partial<DisplayPreferences> | null | undefined
): DisplayPreferences {
  const mapped: DisplayPreferences = {
    compactMode: Boolean(raw?.compactMode),
    showCurrencyCode: Boolean(raw?.showCurrencyCode),
  };
  if (isValidThemeId(raw?.theme)) {
    mapped.theme = raw.theme;
  }
  return mapped;
}

function mapBusiness(row: BusinessRow): Business {
  return {
    id: row.id,
    name: row.name,
    logoUrl: row.logo_url ?? undefined,
    currency: row.currency,
    timezone: row.timezone,
    language: normalizeAccountLanguage(row.language),
    country: row.country ?? undefined,
    businessType: row.business_type ?? undefined,
    focusAreas: mapFocusAreas(row.focus_areas),
    taxEnabled: row.tax_enabled ?? false, taxName: row.tax_name ?? 'ITBIS', taxRate: Number(row.tax_rate ?? 18), taxInclusive: row.tax_inclusive ?? false, discountsEnabled: row.discounts_enabled ?? false,
    defaultPaymentMethod: row.default_payment_method ?? null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMembership(row: MembershipRow): BusinessMembership {
  return {
    id: row.id,
    businessId: row.business_id,
    userId: row.user_id,
    role: row.role,
    createdAt: row.created_at,
  };
}

function mapInvitation(row: InvitationRow): BusinessInvitationRecord {
  const now = Date.now();
  const expiresMs = new Date(row.expires_at).getTime();
  const effectiveStatus =
    row.status === 'pending' && Number.isFinite(expiresMs) && expiresMs < now
      ? 'expired'
      : row.status;

  return {
    id: row.id,
    businessId: row.business_id,
    email: row.email,
    role: row.role,
    status: effectiveStatus,
    invitedBy: row.invited_by,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at ?? undefined,
  };
}

// FunctionsHttpError wraps the server's JSON response in context.
async function readInvitationFunctionError(error: unknown, fallback?: string): Promise<unknown> {
  if (fallback) return fallback;
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    try {
      const body = await context.clone().json() as { error?: unknown };
      if (typeof body.error === 'string') return { message: body.error, status: context.status };
    } catch {
      // Preserve the original error if the response is not JSON.
    }
  }
  return error;
}

export const businessRepository = {
  async getMembershipsForUser(userId: string): Promise<BusinessMembership[]> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('business_members')
      .select('id, business_id, user_id, role, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: true });

    if (error) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }

    return ((data ?? []) as MembershipRow[]).map(mapMembership);
  },

  async getBusinessById(businessId: string): Promise<Business | null> {
    const client = requireSupabase();
    const fullQuery = await client
      .from('businesses')
      .select(
        'id, name, logo_url, currency, timezone, language, country, business_type, focus_areas, tax_enabled, tax_name, tax_rate, tax_inclusive, discounts_enabled, default_payment_method, created_by, created_at, updated_at'
      )
      .eq('id', businessId)
      .maybeSingle();

    if (fullQuery.error && isMissingSchemaObjectError(fullQuery.error)) {
      const midQuery = await client
        .from('businesses')
        .select(
          'id, name, logo_url, currency, timezone, language, country, business_type, focus_areas, tax_enabled, tax_name, tax_rate, tax_inclusive, discounts_enabled, created_by, created_at, updated_at'
        )
        .eq('id', businessId)
        .maybeSingle();

      if (!midQuery.error) {
        return midQuery.data ? mapBusiness(midQuery.data as BusinessRow) : null;
      }

      const legacyQuery = await client
        .from('businesses')
        .select(
          'id, name, logo_url, currency, timezone, country, created_by, created_at, updated_at'
        )
        .eq('id', businessId)
        .maybeSingle();

      if (legacyQuery.error) {
        throw new Error(
          translateSupabaseError(legacyQuery.error, i18n.t('common.errorGeneric'))
        );
      }

      return legacyQuery.data
        ? mapBusiness(legacyQuery.data as BusinessRow)
        : null;
    }

    if (fullQuery.error) {
      throw new Error(
        translateSupabaseError(fullQuery.error, i18n.t('common.errorGeneric'))
      );
    }

    return fullQuery.data ? mapBusiness(fullQuery.data as BusinessRow) : null;
  },

  async getProfileById(
    userId: string,
    hasExistingMembership = false
  ): Promise<UserProfileRecord | null> {
    const client = requireSupabase();
    const fullQuery = await client
      .from('profiles')
      .select(
        'id, display_name, avatar_url, language, notification_preference, display_preferences, onboarding_step, onboarding_completed, onboarding_data, first_steps_dismissed, first_steps_explored_ai, created_at, updated_at'
      )
      .eq('id', userId)
      .maybeSingle();

    if (fullQuery.error && isMissingSchemaObjectError(fullQuery.error)) {
      const midQuery = await client
        .from('profiles')
        .select(
          'id, display_name, avatar_url, onboarding_step, onboarding_completed, onboarding_data, first_steps_dismissed, first_steps_explored_ai, created_at, updated_at'
        )
        .eq('id', userId)
        .maybeSingle();

      if (!midQuery.error && midQuery.data) {
        const row = midQuery.data as ProfileRow;
        return {
          displayName: row.display_name,
          avatarUrl: row.avatar_url ?? undefined,
          language: 'es',
          notificationPreference: true,
          displayPreferences: { compactMode: false, showCurrencyCode: false },
          onboardingStep: Math.min(5, Math.max(1, row.onboarding_step ?? 1)),
          onboardingCompleted: Boolean(row.onboarding_completed),
          onboardingData: (row.onboarding_data ?? {}) as OnboardingDraftData,
          firstStepsDismissed: Boolean(row.first_steps_dismissed),
          firstStepsExploredAi: Boolean(row.first_steps_explored_ai),
          supportsOnboardingColumns: true,
        };
      }

      const legacyQuery = await client
        .from('profiles')
        .select('id, display_name, avatar_url, created_at, updated_at')
        .eq('id', userId)
        .maybeSingle();

      if (legacyQuery.error) {
        throw new Error(
          translateSupabaseError(legacyQuery.error, i18n.t('common.errorGeneric'))
        );
      }

      const row = legacyQuery.data as ProfileRow | null;
      return {
        displayName: row?.display_name ?? '',
        avatarUrl: row?.avatar_url ?? undefined,
        language: 'es',
        notificationPreference: true,
        displayPreferences: { compactMode: false, showCurrencyCode: false },
        onboardingStep: hasExistingMembership ? 5 : 1,
        onboardingCompleted: hasExistingMembership,
        onboardingData: {},
        firstStepsDismissed: false,
        firstStepsExploredAi: false,
        supportsOnboardingColumns: false,
      };
    }

    if (fullQuery.error) {
      throw new Error(
        translateSupabaseError(fullQuery.error, i18n.t('common.errorGeneric'))
      );
    }

    if (!fullQuery.data) {
      return {
        displayName: '',
        language: 'es',
        notificationPreference: true,
        displayPreferences: { compactMode: false, showCurrencyCode: false },
        onboardingStep: hasExistingMembership ? 5 : 1,
        onboardingCompleted: hasExistingMembership,
        onboardingData: {},
        firstStepsDismissed: false,
        firstStepsExploredAi: false,
        supportsOnboardingColumns: true,
      };
    }

    const row = fullQuery.data as ProfileRow;
    return {
      displayName: row.display_name,
      avatarUrl: row.avatar_url ?? undefined,
      language: normalizeAccountLanguage(row.language),
      notificationPreference: row.notification_preference ?? true,
      displayPreferences: mapDisplayPreferences(row.display_preferences),
      onboardingStep: Math.min(5, Math.max(1, row.onboarding_step ?? 1)),
      onboardingCompleted: Boolean(row.onboarding_completed),
      onboardingData: (row.onboarding_data ?? {}) as OnboardingDraftData,
      firstStepsDismissed: Boolean(row.first_steps_dismissed),
      firstStepsExploredAi: Boolean(row.first_steps_explored_ai),
      supportsOnboardingColumns: true,
    };
  },

  async saveOnboardingProgress(
    userId: string,
    patch: {
      displayName?: string;
      language?: AccountLanguage;
      onboardingStep?: number;
      onboardingCompleted?: boolean;
      onboardingData?: OnboardingDraftData;
      firstStepsDismissed?: boolean;
      firstStepsExploredAi?: boolean;
    }
  ): Promise<void> {
    const client = requireSupabase();

    const dbPayload: Record<string, unknown> = {};
    if (patch.displayName !== undefined) {
      dbPayload.display_name = patch.displayName.trim();
    }
    if (patch.language !== undefined) {
      dbPayload.language = patch.language;
    }
    if (patch.onboardingStep !== undefined) {
      dbPayload.onboarding_step = Math.min(5, Math.max(1, patch.onboardingStep));
    }
    if (patch.onboardingCompleted !== undefined) {
      dbPayload.onboarding_completed = patch.onboardingCompleted;
    }
    if (patch.onboardingData !== undefined) {
      dbPayload.onboarding_data = patch.onboardingData;
    }
    if (patch.firstStepsDismissed !== undefined) {
      dbPayload.first_steps_dismissed = patch.firstStepsDismissed;
    }
    if (patch.firstStepsExploredAi !== undefined) {
      dbPayload.first_steps_explored_ai = patch.firstStepsExploredAi;
    }

    if (Object.keys(dbPayload).length === 0) return;

    const { error } = await client
      .from('profiles')
      .update(dbPayload)
      .eq('id', userId)
      .select('id')
      .single();

    if (error && isMissingSchemaObjectError(error)) {
      throw new Error(MIGRATION_0003_REQUIRED_ERROR);
    }

    if (error) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }
  },

  async updateUserProfileAndPreferences(
    userId: string,
    patch: {
      displayName?: string;
      avatarUrl?: string | null;
      language?: AccountLanguage;
      notificationPreference?: boolean;
      displayPreferences?: DisplayPreferences;
    }
  ): Promise<void> {
    const client = requireSupabase();
    const dbPayload: Record<string, unknown> = {};
    if (patch.displayName !== undefined) {
      dbPayload.display_name = patch.displayName.trim();
    }
    if (patch.avatarUrl !== undefined) {
      dbPayload.avatar_url = patch.avatarUrl;
    }
    if (patch.language !== undefined) {
      dbPayload.language = patch.language;
    }
    if (patch.notificationPreference !== undefined) {
      dbPayload.notification_preference = patch.notificationPreference;
    }
    if (patch.displayPreferences !== undefined) {
      dbPayload.display_preferences = patch.displayPreferences;
    }

    if (Object.keys(dbPayload).length === 0) return;

    const { error } = await client
      .from('profiles')
      .update(dbPayload)
      .eq('id', userId)
      .select('id')
      .single();

    if (error && isMissingSchemaObjectError(error)) {
      throw new Error(MIGRATION_0003_REQUIRED_ERROR);
    }

    if (error) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }
  },

  async createBusinessWithOwner(
    input: CreateBusinessInput
  ): Promise<{ business: Business; membership: BusinessMembership }> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('create_business_with_owner', {
      p_name: input.name.trim(),
      p_currency: input.currency.trim() || 'DOP',
      p_timezone: input.timezone.trim() || 'America/Santo_Domingo',
      p_country: input.country?.trim() || null,
    });

    if (error || !data) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }

    const payload = data as {
      business: BusinessRow;
      membership: MembershipRow;
    };

    return {
      business: mapBusiness(payload.business),
      membership: mapMembership(payload.membership),
    };
  },

  async upsertOnboardingBusiness(input: {
    userId: string;
    businessId?: string | null;
    name: string;
    businessType?: BusinessType | string;
    country?: string;
    currency: string;
    timezone: string;
    focusAreas?: OnboardingFocusArea[];
    displayName?: string;
  }): Promise<{ business: Business; membership: BusinessMembership }> {
    return withUserOnboardingLock(input.userId, async () => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('upsert_onboarding_business', {
        p_business_id: input.businessId || null,
        p_name: input.name.trim(),
        p_business_type: input.businessType?.trim() || null,
        p_country: input.country?.trim() || null,
        p_currency: input.currency.trim() || 'DOP',
        p_timezone: input.timezone.trim() || 'America/Santo_Domingo',
        p_focus_areas: input.focusAreas ?? [],
        p_display_name: input.displayName?.trim() || null,
      });

      if (error && isMissingSchemaObjectError(error)) {
        throw new Error(MIGRATION_0003_REQUIRED_ERROR);
      }

      if (error || !data) {
        throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
      }

      const payload = data as {
        business: BusinessRow;
        membership: MembershipRow;
      };

      return {
        business: mapBusiness(payload.business),
        membership: mapMembership(payload.membership),
      };
    });
  },

  async updateBusinessDetails(
    businessId: string,
    updates: {
      name?: string;
      country?: string;
      currency?: string;
      timezone?: string;
      businessType?: BusinessType | string;
      focusAreas?: OnboardingFocusArea[];
      logoUrl?: string | null;
      language?: AccountLanguage;
      taxEnabled?: boolean; taxName?: string; taxRate?: number; taxInclusive?: boolean; discountsEnabled?: boolean;
      defaultPaymentMethod?: 'Efectivo' | 'Transferencia' | 'Tarjeta' | null;
    }
  ): Promise<Business> {
    const client = requireSupabase();
    const dbUpdates: Record<string, unknown> = {};
    for (const [key,column] of Object.entries({taxEnabled:'tax_enabled',taxName:'tax_name',taxRate:'tax_rate',taxInclusive:'tax_inclusive',discountsEnabled:'discounts_enabled'})) { const value=updates[key as keyof typeof updates]; if(value!==undefined) dbUpdates[column]=value; }
    if (updates.defaultPaymentMethod !== undefined) {
      dbUpdates.default_payment_method = updates.defaultPaymentMethod || null;
    }
    if (updates.name !== undefined && updates.name.trim()) {
      dbUpdates.name = updates.name.trim();
    }
    if (updates.country !== undefined) {
      dbUpdates.country = updates.country.trim() || null;
    }
    if (updates.currency !== undefined && updates.currency.trim()) {
      dbUpdates.currency = updates.currency.trim();
    }
    if (updates.timezone !== undefined && updates.timezone.trim()) {
      dbUpdates.timezone = updates.timezone.trim();
    }
    if (updates.businessType !== undefined) {
      dbUpdates.business_type = updates.businessType.trim() || null;
    }
    if (updates.focusAreas !== undefined) {
      dbUpdates.focus_areas = updates.focusAreas;
    }
    if (updates.logoUrl !== undefined) {
      dbUpdates.logo_url = updates.logoUrl;
    }
    if (updates.language !== undefined) {
      dbUpdates.language = updates.language;
    }

    const fullQuery = await client
      .from('businesses')
      .update(dbUpdates)
      .eq('id', businessId)
      .select(
        'id, name, logo_url, currency, timezone, language, country, business_type, focus_areas, tax_enabled, tax_name, tax_rate, tax_inclusive, discounts_enabled, default_payment_method, created_by, created_at, updated_at'
      )
      .single();

    if (fullQuery.error && isMissingSchemaObjectError(fullQuery.error)) {
      if ('default_payment_method' in dbUpdates && updates.defaultPaymentMethod === null) {
        const retryUpdates = { ...dbUpdates };
        delete retryUpdates.default_payment_method;
        const fallbackQuery = await client
          .from('businesses')
          .update(retryUpdates)
          .eq('id', businessId)
          .select(
            'id, name, logo_url, currency, timezone, language, country, business_type, focus_areas, tax_enabled, tax_name, tax_rate, tax_inclusive, discounts_enabled, created_by, created_at, updated_at'
          )
          .single();
        if (!fallbackQuery.error && fallbackQuery.data) {
          return mapBusiness(fallbackQuery.data as BusinessRow);
        }
      }
      throw new Error(MIGRATION_0003_REQUIRED_ERROR);
    }

    if (fullQuery.error || !fullQuery.data) {
      throw new Error(
        translateSupabaseError(fullQuery.error, i18n.t('common.errorGeneric'))
      );
    }

    return mapBusiness(fullQuery.data as BusinessRow);
  },

  async getTeamDirectory(businessId: string): Promise<TeamMemberRecord[]> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('list_business_team', {
      p_business_id: businessId,
    });

    if (error) {
      if (isMissingSchemaObjectError(error)) {
        // Fallback to direct memberships query without email/avatar if SQL migration hasn't been applied yet
        const legacy = await client
          .from('business_members')
          .select('id, business_id, user_id, role, created_at')
          .eq('business_id', businessId)
          .order('created_at', { ascending: true });
        if (legacy.error) {
          throw new Error(
            translateSupabaseError(legacy.error, i18n.t('common.errorGeneric'))
          );
        }
        return ((legacy.data ?? []) as MembershipRow[]).map((row) => ({
          id: row.id,
          businessId: row.business_id,
          userId: row.user_id,
          role: row.role,
          displayName: '',
          email: '',
          createdAt: row.created_at,
        }));
      }
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }

    // PostgREST normally returns { members, invitations }. Some client/proxy
    // versions wrap JSONB in a one-item array; accept both without weakening
    // the business boundary.
    const payload = data as TeamDirectoryPayload | TeamDirectoryRow[] | null;
    const first = Array.isArray(payload) ? payload[0] : undefined;
    const wrappedMembers = first as unknown as TeamDirectoryPayload | undefined;
    const rows = Array.isArray(payload)
      ? (Array.isArray(wrappedMembers?.members)
          ? wrappedMembers.members
          : payload as TeamDirectoryRow[])
      : Array.isArray(payload?.members)
        ? payload.members
        : [];

    const mapRows = (source: TeamDirectoryRow[]): TeamMemberRecord[] => {
      const uniqueMembers = new Map<string, TeamMemberRecord>();
      for (const row of source) {
        const id = row.id ?? row.membership_id;
        const memberBusinessId = row.businessId ?? row.business_id;
        const userId = row.userId ?? row.user_id;
        if (!id || !memberBusinessId || memberBusinessId !== businessId || !userId) continue;
        uniqueMembers.set(id, {
          id,
          businessId: memberBusinessId,
          userId,
          role: row.role,
          displayName: row.displayName ?? row.display_name ?? '',
          email: row.email ?? '',
          avatarUrl: row.avatarUrl ?? row.avatar_url ?? undefined,
          createdAt: row.createdAt ?? row.created_at ?? '',
        });
      }
      return [...uniqueMembers.values()];
    };

    const rpcMembers = mapRows(rows);
    if (rpcMembers.length > 0) return rpcMembers;

    // A valid RPC response can still be empty on older/inconsistent deployments.
    // Read the business-scoped membership rows as a safe fallback so the owner
    // is never hidden merely because the JSONB response shape differs.
    const legacy = await client
      .from('business_members')
      .select('id, business_id, user_id, role, created_at')
      .eq('business_id', businessId)
      .order('created_at', { ascending: true });
    if (legacy.error) {
      throw new Error(translateSupabaseError(legacy.error, i18n.t('common.errorGeneric')));
    }
    return mapRows((legacy.data ?? []).map((row) => ({
      id: row.id,
      business_id: row.business_id,
      user_id: row.user_id,
      role: row.role,
      created_at: row.created_at,
    })));
  },

  async listBusinessInvitations(
    businessId: string
  ): Promise<BusinessInvitationRecord[]> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('business_invitations')
      .select(
        'id, business_id, email, role, status, invited_by, created_at, expires_at, accepted_at'
      )
      .eq('business_id', businessId)
      .in('status', ['pending', 'expired'])
      .order('created_at', { ascending: false });

    if (error) {
      if (isMissingSchemaObjectError(error)) {
        return [];
      }
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }

    return ((data ?? []) as InvitationRow[]).map(mapInvitation);
  },

  async inviteBusinessMember(input: {
    businessId: string;
    email: string;
    role: 'admin' | 'employee';
  }): Promise<BusinessInvitationRecord> {
    const client = requireSupabase();
    const { data, error } = await client.functions.invoke<{
      invitation?: InvitationRow;
      error?: string;
    }>('invite-team-member', {
      body: {
        action: 'create',
        businessId: input.businessId,
        email: input.email.trim().toLowerCase(),
        role: input.role,
      },
    });

    if (error || data?.error || !data?.invitation) {
      throw new Error(
        translateSupabaseError(
          await readInvitationFunctionError(error, data?.error),
          i18n.t('common.errorGeneric')
        )
      );
    }

    return mapInvitation(data.invitation);
  },

  async resendBusinessInvitation(
    invitationId: string
  ): Promise<BusinessInvitationRecord> {
    const client = requireSupabase();
    const { data, error } = await client.functions.invoke<{
      invitation?: InvitationRow;
      error?: string;
    }>('invite-team-member', {
      body: { action: 'resend', invitationId },
    });

    if (error || data?.error || !data?.invitation) {
      throw new Error(
        translateSupabaseError(
          await readInvitationFunctionError(error, data?.error),
          i18n.t('common.errorGeneric')
        )
      );
    }

    return mapInvitation(data.invitation);
  },

  async cancelBusinessInvitation(invitationId: string): Promise<void> {
    const client = requireSupabase();
    const { error } = await client.rpc('cancel_business_invitation', {
      p_invitation_id: invitationId,
    });

    if (error) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }
  },

  async acceptPendingInvitations(): Promise<number> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('accept_pending_invitations');
    if (error) {
      if (isMissingSchemaObjectError(error)) {
        return 0;
      }
      return 0;
    }
    const accepted = (data as { acceptedCount?: unknown } | null)?.acceptedCount;
    return typeof accepted === 'number' ? accepted : 0;
  },

  async updateMemberRole(
    membershipId: string,
    role: BusinessRole
  ): Promise<void> {
    const client = requireSupabase();
    const { error } = await client
      .from('business_members')
      .update({ role })
      .eq('id', membershipId);

    if (error) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }
  },

  async removeBusinessMember(membershipId: string): Promise<void> {
    const client = requireSupabase();
    const { error } = await client
      .from('business_members')
      .delete()
      .eq('id', membershipId);

    if (error) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }
  },

  async transferBusinessOwnership(
    businessId: string,
    newOwnerUserId: string
  ): Promise<void> {
    const client = requireSupabase();
    const { error } = await client.rpc('transfer_business_ownership', {
      p_business_id: businessId,
      p_new_owner_user_id: newOwnerUserId,
    });

    if (error) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }
  },

  async getAccountDeletionEligibility(): Promise<AccountDeletionEligibility> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('get_account_deletion_eligibility');
    if (error) {
      // The deletion check is a security boundary. If its RPC/migration is missing,
      // do not treat the account as eligible for deletion.
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }
    return normalizeAccountDeletionEligibility(data);
  },
};
