import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  extractSupabaseProjectRef,
  isSupabaseConfigured,
  resolveSupabasePublicConfig,
  supabase,
  supabaseConfigError,
  supabaseProjectRef,
  validateSupabasePublicKey,
} from '../src/lib/supabaseClient';
import { businessRepository } from '../src/repositories/businessRepository';
import { authService } from '../src/services/authService';
import { translateSupabaseError } from '../src/services/supabaseErrors';

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString(
    'base64url'
  );
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.signature`;
}

function parseDotEnv(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let val = trimmed.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

describe('Supabase Public Key Priority, Security Guards & Auth Flow', () => {
  let originalAuth: unknown;
  let originalRpc: unknown;

  beforeEach(() => {
    if (!supabase) {
      throw new Error('Supabase test client must be initialized from .env');
    }
    originalAuth = supabase.auth;
    originalRpc = supabase.rpc.bind(supabase);
  });

  afterEach(() => {
    if (supabase) {
      (supabase as unknown as { auth: unknown }).auth = originalAuth;
      (supabase as unknown as { rpc: unknown }).rpc = originalRpc;
    }
  });

  it('verifies workspace .env configures project xtumewhjfajrwgadzysi with VITE_SUPABASE_PUBLISHABLE_KEY', () => {
    const envFile = parseDotEnv(readFileSync(resolve(process.cwd(), '.env'), 'utf8'));
    const cfg = resolveSupabasePublicConfig(envFile);

    expect(cfg.isConfigured).toBe(true);
    expect(cfg.configError).toBeNull();
    expect(cfg.projectRef).toBe('xtumewhjfajrwgadzysi');
    expect(cfg.keySource).toBe('VITE_SUPABASE_PUBLISHABLE_KEY');
    expect(cfg.publicKey.startsWith('sb_publishable_')).toBe(true);

    expect(isSupabaseConfigured).toBe(true);
    expect(supabaseConfigError).toBeNull();
    expect(supabaseProjectRef).toBe('xtumewhjfajrwgadzysi');
  });

  it('prioritizes VITE_SUPABASE_PUBLISHABLE_KEY over stale/invalid VITE_SUPABASE_ANON_KEY', () => {
    const staleAnonJwt = makeFakeJwt({
      role: 'anon',
      ref: 'otherprojectref123',
      iss: 'supabase',
    });

    const cfg = resolveSupabasePublicConfig({
      VITE_SUPABASE_URL: 'https://xtumewhjfajrwgadzysi.supabase.co',
      VITE_SUPABASE_ANON_KEY: staleAnonJwt,
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_D_SF6sDGubQgmtVdU_UM6w_AuyVZL4j',
    });

    expect(cfg.isConfigured).toBe(true);
    expect(cfg.configError).toBeNull();
    expect(cfg.keySource).toBe('VITE_SUPABASE_PUBLISHABLE_KEY');
    expect(cfg.publicKey).toBe('sb_publishable_D_SF6sDGubQgmtVdU_UM6w_AuyVZL4j');
  });

  it('falls back to NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY before legacy anon keys', () => {
    const cfg = resolveSupabasePublicConfig({
      NEXT_PUBLIC_SUPABASE_URL: 'https://xtumewhjfajrwgadzysi.supabase.co',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_next_public_key',
      VITE_SUPABASE_ANON_KEY: 'legacy-anon-key',
    });

    expect(cfg.isConfigured).toBe(true);
    expect(cfg.keySource).toBe('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
    expect(cfg.publicKey).toBe('sb_publishable_next_public_key');
  });

  it('blocks service_role keys, sb_secret_ keys, and mismatched project JWTs in the frontend', () => {
    const serviceRoleJwt = makeFakeJwt({
      role: 'service_role',
      ref: 'xtumewhjfajrwgadzysi',
    });
    const wrongProjectJwt = makeFakeJwt({
      role: 'anon',
      ref: 'wrongprojectref999',
    });
    const validProjectJwt = makeFakeJwt({
      role: 'anon',
      ref: 'xtumewhjfajrwgadzysi',
    });

    expect(
      extractSupabaseProjectRef('https://xtumewhjfajrwgadzysi.supabase.co')
    ).toBe('xtumewhjfajrwgadzysi');

    expect(
      validateSupabasePublicKey(
        'https://xtumewhjfajrwgadzysi.supabase.co',
        'sb_secret_forbidden'
      )
    ).toContain('clave privada');

    const serviceRoleCfg = resolveSupabasePublicConfig({
      VITE_SUPABASE_URL: 'https://xtumewhjfajrwgadzysi.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: serviceRoleJwt,
    });
    expect(serviceRoleCfg.isConfigured).toBe(false);
    expect(serviceRoleCfg.configError).toContain('service_role');

    const wrongProjectCfg = resolveSupabasePublicConfig({
      VITE_SUPABASE_URL: 'https://xtumewhjfajrwgadzysi.supabase.co',
      VITE_SUPABASE_ANON_KEY: wrongProjectJwt,
    });
    expect(wrongProjectCfg.isConfigured).toBe(false);
    expect(wrongProjectCfg.configError).toContain('otro proyecto');

    const validLegacyCfg = resolveSupabasePublicConfig({
      VITE_SUPABASE_URL: 'https://xtumewhjfajrwgadzysi.supabase.co',
      VITE_SUPABASE_ANON_KEY: validProjectJwt,
    });
    expect(validLegacyCfg.isConfigured).toBe(true);
    expect(validLegacyCfg.configError).toBeNull();
  });

  it('translates 401/429/400/500 Supabase Auth errors accurately without exposing secrets or passwords', () => {
    const secretToken = 'sb_secret_super_sensitive_12345';

    const invalidApiKeyMsg = translateSupabaseError(
      {
        status: 401,
        code: 'UNAUTHORIZED_INVALID_API_KEY',
        message: `Invalid API key ${secretToken}`,
      },
      'fallback'
    );
    expect(invalidApiKeyMsg).toContain('clave pública de Supabase');
    expect(invalidApiKeyMsg).not.toContain(secretToken);

    expect(
      translateSupabaseError(
        {
          status: 401,
          error_code: 'UNAUTHORIZED_MISSING_API_KEY',
          message: 'No API key found in request',
        },
        'fallback'
      )
    ).toContain('clave pública de Supabase');

    expect(
      translateSupabaseError(
        {
          status: 429,
          code: 'over_email_send_rate_limit',
          message: 'email rate limit exceeded',
        },
        'fallback'
      )
    ).toContain('límite temporal de envíos de correo');

    expect(
      translateSupabaseError(
        {
          status: 400,
          code: 'email_address_invalid',
          message: 'Email address "test@example.com" is invalid',
        },
        'fallback'
      )
    ).toContain('correo electrónico válido');

    expect(
      translateSupabaseError(
        {
          status: 422,
          code: 'signup_disabled',
          message: 'Signups not allowed for this instance',
        },
        'fallback'
      )
    ).toContain('deshabilitado temporalmente');

    expect(
      translateSupabaseError(
        {
          status: 400,
          code: 'email_provider_disabled',
          message: 'Email logins are disabled',
        },
        'fallback'
      )
    ).toContain('correo y contraseña está deshabilitado');

    expect(
      translateSupabaseError(
        {
          status: 500,
          code: 'unexpected_failure',
          message: 'Database error saving new user',
        },
        'fallback'
      )
    ).toContain('inicializar tu perfil');

    expect(
      translateSupabaseError(
        {
          status: 400,
          code: 'invalid_credentials',
          message: 'Invalid login credentials',
        },
        'fallback'
      )
    ).toBe('Correo o contraseña incorrectos.');

    expect(
      translateSupabaseError(
        {
          status: 400,
          code: 'email_not_confirmed',
          message: 'Email not confirmed',
        },
        'fallback'
      )
    ).toBe('Confirma tu correo electrónico antes de iniciar sesión.');
  });

  it('completes simulated signup -> email confirmation -> resend -> login -> onboarding flow safely', async () => {
    const calls: Array<{ fn: string; email?: string }> = [];
    const userId = '77777777-7777-4777-8777-777777777777';

    (supabase as unknown as { auth: unknown }).auth = {
      signUp: async (payload: {
        email: string;
        password: string;
        options?: { data?: { display_name?: string } };
      }) => {
        calls.push({ fn: 'signUp', email: payload.email });
        expect(payload.email).toBe('comercio@cuadralo.do');
        expect(payload.options?.data?.display_name).toBe('María Pérez');
        return {
          data: {
            user: {
              id: userId,
              email: payload.email,
              user_metadata: { display_name: 'María Pérez' },
            },
            session: null,
          },
          error: null,
        };
      },
      resend: async (payload: { type: string; email: string }) => {
        calls.push({ fn: 'resend', email: payload.email });
        expect(payload.type).toBe('signup');
        return { data: { messageId: 'msg-1' }, error: null };
      },
      signInWithPassword: async (payload: { email: string; password: string }) => {
        calls.push({ fn: 'signIn', email: payload.email });
        return {
          data: {
            user: {
              id: userId,
              email: payload.email,
              user_metadata: { display_name: 'María Pérez' },
            },
            session: { access_token: 'session-token' },
          },
          error: null,
        };
      },
    };

    const now = new Date().toISOString();
    (supabase as unknown as { rpc: unknown }).rpc = async (
      fnName: string,
      params: Record<string, unknown>
    ) => {
      calls.push({ fn: fnName });
      expect(fnName).toBe('upsert_onboarding_business');
      expect(params.p_name).toBe('Colmado La Esperanza');
      return {
        data: {
          business: {
            id: '88888888-8888-4888-8888-888888888888',
            name: 'Colmado La Esperanza',
            logo_url: null,
            currency: 'DOP',
            timezone: 'America/Santo_Domingo',
            country: 'República Dominicana',
            business_type: 'colmado',
            focus_areas: ['ventas', 'inventario'],
            created_by: userId,
            created_at: now,
            updated_at: now,
          },
          membership: {
            id: '99999999-9999-4999-8999-999999999999',
            business_id: '88888888-8888-4888-8888-888888888888',
            user_id: userId,
            role: 'owner',
            created_at: now,
          },
        },
        error: null,
      };
    };

    const signUpResult = await authService.signUp(
      '  Comercio@Cuadralo.do ',
      'Cuadralo2026',
      'María Pérez'
    );
    expect(signUpResult.user?.id).toBe(userId);
    expect(signUpResult.needsEmailConfirmation).toBe(true);

    await authService.resendVerificationEmail('Comercio@Cuadralo.do');

    const signedIn = await authService.signIn('Comercio@Cuadralo.do', 'Cuadralo2026');
    expect(signedIn.id).toBe(userId);
    expect(signedIn.displayName).toBe('María Pérez');

    const onboarded = await businessRepository.upsertOnboardingBusiness({
      userId,
      businessId: null,
      name: 'Colmado La Esperanza',
      businessType: 'colmado',
      country: 'República Dominicana',
      currency: 'DOP',
      timezone: 'America/Santo_Domingo',
      focusAreas: ['ventas', 'inventario'],
      displayName: 'María Pérez',
    });

    expect(onboarded.business.name).toBe('Colmado La Esperanza');
    expect(onboarded.membership.role).toBe('owner');
    expect(calls.map((c) => c.fn)).toEqual([
      'signUp',
      'resend',
      'signIn',
      'upsert_onboarding_business',
    ]);
  });
});
