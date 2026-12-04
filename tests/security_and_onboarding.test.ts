import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { supabase } from '../src/lib/supabaseClient';
import {
  businessRepository,
  isMissingSchemaObjectError,
  MIGRATION_0003_REQUIRED_ERROR,
} from '../src/repositories/businessRepository';
import { authService } from '../src/services/authService';
import { translateSupabaseError } from '../src/services/supabaseErrors';
import {
  clampOnboardingStep,
  resolveHydratedOnboardingStep,
  type OnboardingHydrationTracker,
} from '../src/utils/onboardingNavigation';
import {
  evaluateNewPassword,
  NEW_PASSWORD_MIN_LENGTH,
  validateLoginPassword,
} from '../src/utils/passwordPolicy';

function delay(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

describe('Cuadralo Client Repository, Navigation & Auth Unit Suite (Simulated Client)', () => {
  let originalRpc: typeof supabase extends infer T
    ? T extends { rpc: infer R }
      ? R
      : never
    : never;
  let originalFrom: typeof supabase extends infer T
    ? T extends { from: infer F }
      ? F
      : never
    : never;
  let originalAuth: unknown;

  beforeEach(() => {
    if (!supabase) {
      throw new Error('Supabase test client must be initialized from .env');
    }
    originalRpc = supabase.rpc.bind(supabase);
    originalFrom = supabase.from.bind(supabase);
    originalAuth = supabase.auth;
  });

  afterEach(() => {
    if (supabase) {
      (supabase as unknown as { rpc: unknown }).rpc = originalRpc;
      (supabase as unknown as { from: unknown }).from = originalFrom;
      (supabase as unknown as { auth: unknown }).auth = originalAuth;
    }
  });

  describe('1. Controlled Configuration Error When Migration 0003 Is Absent (No Business Creation Fallback)', () => {
    it('throws MIGRATION_0003_REQUIRED_ERROR and never calls create_business_with_owner when upsert_onboarding_business is missing', async () => {
      let createCalled = 0;
      let businessesQueried = 0;

      (supabase as unknown as { rpc: unknown }).rpc = async (fnName: string) => {
        if (fnName === 'upsert_onboarding_business') {
          return {
            data: null,
            error: {
              code: 'PGRST202',
              message:
                'Could not find the function public.upsert_onboarding_business in the schema cache',
            },
          };
        }
        if (fnName === 'create_business_with_owner') {
          createCalled += 1;
        }
        throw new Error(`Unexpected RPC: ${fnName}`);
      };

      (supabase as unknown as { from: unknown }).from = () => {
        businessesQueried += 1;
        throw new Error('Fallback table mutations must not run');
      };

      await expect(
        businessRepository.upsertOnboardingBusiness({
          userId: '11111111-1111-4111-8111-111111111111',
          businessId: null,
          name: 'Colmado Sol Naciente',
          businessType: 'colmado',
          country: 'República Dominicana',
          currency: 'DOP',
          timezone: 'America/Santo_Domingo',
          focusAreas: ['ventas'],
        })
      ).rejects.toThrow(MIGRATION_0003_REQUIRED_ERROR);

      expect(createCalled).toBe(0);
      expect(businessesQueried).toBe(0);
    });

    it('throws MIGRATION_0003_REQUIRED_ERROR on saveOnboardingProgress and updateBusinessDetails when 0003 columns are missing', async () => {
      (supabase as unknown as { from: unknown }).from = (table: string) => {
        if (table === 'profiles') {
          return {
            update: () => ({
              eq: () => ({
                select: () => ({
                  single: async () => ({
                    data: null,
                    error: {
                      code: 'PGRST204',
                      message: "Could not find the 'onboarding_step' column of 'profiles' in the schema cache",
                    },
                  }),
                }),
              }),
            }),
          };
        }
        if (table === 'businesses') {
          return {
            update: () => ({
              eq: () => ({
                select: () => ({
                  single: async () => ({
                    data: null,
                    error: {
                      code: '42703',
                      message: 'column businesses.focus_areas does not exist',
                    },
                  }),
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      };

      await expect(
        businessRepository.saveOnboardingProgress('user-1', {
          onboardingStep: 2,
          displayName: 'Laura',
        })
      ).rejects.toThrow(MIGRATION_0003_REQUIRED_ERROR);

      await expect(
        businessRepository.updateBusinessDetails('biz-1', {
          focusAreas: ['ventas', 'inventario'],
        })
      ).rejects.toThrow(MIGRATION_0003_REQUIRED_ERROR);
    });
  });

  describe('2. Repository RPC Serialization, Authorization & BUSINESS_NOT_FOUND Propagation', () => {
    it('serializes concurrent RPC calls per user in JS while allowing distinct users to run in parallel', async () => {
      let activeForUserA = 0;
      let maxConcurrentForUserA = 0;
      const trace: string[] = [];

      (supabase as unknown as { rpc: unknown }).rpc = async (
        fnName: string,
        params: Record<string, unknown>
      ) => {
        expect(fnName).toBe('upsert_onboarding_business');
        const label = String(params.p_name);
        if (label.startsWith('UserA')) {
          activeForUserA += 1;
          maxConcurrentForUserA = Math.max(maxConcurrentForUserA, activeForUserA);
          trace.push(`start:${label}`);
          await delay(20);
          trace.push(`end:${label}`);
          activeForUserA -= 1;
        } else {
          trace.push(`start:${label}`);
          await delay(5);
          trace.push(`end:${label}`);
        }

        const now = new Date().toISOString();
        return {
          data: {
            business: {
              id: label.startsWith('UserA') ? 'biz-a' : 'biz-b',
              name: label,
              logo_url: null,
              currency: 'DOP',
              timezone: 'America/Santo_Domingo',
              country: 'República Dominicana',
              business_type: 'colmado',
              focus_areas: ['ventas'],
              created_by: label.startsWith('UserA') ? 'user-a' : 'user-b',
              created_at: now,
              updated_at: now,
            },
            membership: {
              id: label.startsWith('UserA') ? 'mem-a' : 'mem-b',
              business_id: label.startsWith('UserA') ? 'biz-a' : 'biz-b',
              user_id: label.startsWith('UserA') ? 'user-a' : 'user-b',
              role: 'owner',
              created_at: now,
            },
          },
          error: null,
        };
      };

      await Promise.all([
        businessRepository.upsertOnboardingBusiness({
          userId: 'user-a',
          businessId: null,
          name: 'UserA-1',
          currency: 'DOP',
          timezone: 'America/Santo_Domingo',
        }),
        businessRepository.upsertOnboardingBusiness({
          userId: 'user-a',
          businessId: null,
          name: 'UserA-2',
          currency: 'DOP',
          timezone: 'America/Santo_Domingo',
        }),
        businessRepository.upsertOnboardingBusiness({
          userId: 'user-b',
          businessId: null,
          name: 'UserB-1',
          currency: 'DOP',
          timezone: 'America/Santo_Domingo',
        }),
      ]);

      expect(maxConcurrentForUserA).toBe(1);
      expect(trace.indexOf('end:UserA-1')).toBeLessThan(trace.indexOf('start:UserA-2'));
    });

    it('never classifies authorization, RLS, or missing-business errors as missing schema objects', () => {
      expect(
        isMissingSchemaObjectError({ code: 'P0001', message: 'FORBIDDEN_BUSINESS' })
      ).toBe(false);
      expect(
        isMissingSchemaObjectError({ code: 'P0001', message: 'BUSINESS_NOT_FOUND' })
      ).toBe(false);
      expect(
        isMissingSchemaObjectError({ code: 'P0001', message: 'AUTH_REQUIRED' })
      ).toBe(false);
      expect(
        isMissingSchemaObjectError({
          code: '42501',
          message: 'new row violates row-level security policy',
        })
      ).toBe(false);
      expect(
        isMissingSchemaObjectError({
          code: 'PGRST202',
          message: 'Could not find the function public.upsert_onboarding_business',
        })
      ).toBe(true);
    });

    it('propagates FORBIDDEN_BUSINESS and BUSINESS_NOT_FOUND explicitly without creating another business', async () => {
      let createCalled = 0;

      (supabase as unknown as { rpc: unknown }).rpc = async (
        fnName: string,
        params: Record<string, unknown>
      ) => {
        if (fnName === 'upsert_onboarding_business') {
          if (params.p_business_id === 'deleted-biz-id') {
            return {
              data: null,
              error: { code: 'P0001', message: 'BUSINESS_NOT_FOUND' },
            };
          }
          return {
            data: null,
            error: { code: 'P0001', message: 'FORBIDDEN_BUSINESS' },
          };
        }
        if (fnName === 'create_business_with_owner') {
          createCalled += 1;
        }
        throw new Error(`Should not call ${fnName}`);
      };

      await expect(
        businessRepository.upsertOnboardingBusiness({
          userId: 'attacker-user',
          businessId: 'foreign-biz-id',
          name: 'Hijacked Business',
          currency: 'DOP',
          timezone: 'America/Santo_Domingo',
        })
      ).rejects.toThrow('No tienes permiso para operar en este negocio.');

      await expect(
        businessRepository.upsertOnboardingBusiness({
          userId: 'owner-user',
          businessId: 'deleted-biz-id',
          name: 'Deleted Saved Business',
          currency: 'DOP',
          timezone: 'America/Santo_Domingo',
        })
      ).rejects.toThrow('No encontramos el negocio solicitado.');

      expect(createCalled).toBe(0);
    });
  });

  describe('3. Onboarding Back Navigation & Recovery', () => {
    it('hydrates saved step once per user session and never overrides manual back navigation', () => {
      const tracker: OnboardingHydrationTracker = { hydratedUserId: null };

      let activeStep = 1;
      const initialHydration = resolveHydratedOnboardingStep(tracker, 'user-1', 3);
      if (initialHydration !== null) activeStep = initialHydration;
      expect(activeStep).toBe(3);

      activeStep = 2;
      expect(resolveHydratedOnboardingStep(tracker, 'user-1', 3)).toBeNull();
      expect(resolveHydratedOnboardingStep(tracker, 'user-1', 4)).toBeNull();
      expect(activeStep).toBe(2);

      activeStep = 1;
      expect(resolveHydratedOnboardingStep(tracker, 'user-1', 4)).toBeNull();
      expect(activeStep).toBe(1);

      expect(resolveHydratedOnboardingStep(tracker, null, undefined)).toBeNull();
      expect(resolveHydratedOnboardingStep(tracker, 'user-1', 4)).toBe(4);
      expect(resolveHydratedOnboardingStep(tracker, 'user-2', 2)).toBe(2);
    });

    it('clamps out-of-range onboarding steps safely', () => {
      expect(clampOnboardingStep(undefined)).toBe(1);
      expect(clampOnboardingStep(Number.NaN)).toBe(1);
      expect(clampOnboardingStep(-3)).toBe(1);
      expect(clampOnboardingStep(2.9)).toBe(2);
      expect(clampOnboardingStep(99)).toBe(5);
    });
  });

  describe('4. Password Policy Alignment & Error Translations', () => {
    it('enforces minimum length (8), uppercase, lowercase, and digit for new passwords', () => {
      expect(NEW_PASSWORD_MIN_LENGTH).toBe(8);
      expect(evaluateNewPassword('Abc1234').valid).toBe(false);
      expect(evaluateNewPassword('cuadralo1').valid).toBe(false);
      expect(evaluateNewPassword('CUADRALO1').valid).toBe(false);
      expect(evaluateNewPassword('Cuadralo!').valid).toBe(false);

      const strong = evaluateNewPassword('Cuadralo2026');
      expect(strong.valid).toBe(true);
      expect(strong.firstError).toBeNull();
    });

    it('never blocks existing users with older passwords on login while rejecting empty input', () => {
      expect(validateLoginPassword('')).toBe('Ingresa tu contraseña.');
      expect(validateLoginPassword('123456')).toBeNull();
      expect(validateLoginPassword('legacy')).toBeNull();
    });

    it('blocks weak passwords in authService.signUp and updatePassword before hitting Supabase, while allowing signIn', async () => {
      let signUpCalled = 0;
      let updateUserCalled = 0;
      let signInCalled = 0;

      (supabase as unknown as { auth: unknown }).auth = {
        signUp: async () => {
          signUpCalled += 1;
          return { data: { user: null, session: null }, error: null };
        },
        updateUser: async () => {
          updateUserCalled += 1;
          return { data: { user: null }, error: null };
        },
        signInWithPassword: async () => {
          signInCalled += 1;
          return {
            data: {
              user: {
                id: 'user-legacy',
                email: 'legacy@cuadralo.app',
                user_metadata: { display_name: 'Legacy Owner' },
              },
              session: null,
            },
            error: null,
          };
        },
      };

      await expect(
        authService.signUp('new@cuadralo.app', 'weak123', 'New User')
      ).rejects.toThrow('La contraseña debe tener al menos 8 caracteres.');
      await expect(authService.updatePassword('lowercase123')).rejects.toThrow(
        'mayúscula y una minúscula'
      );
      expect(signUpCalled).toBe(0);
      expect(updateUserCalled).toBe(0);

      const signedIn = await authService.signIn('legacy@cuadralo.app', '123456');
      expect(signInCalled).toBe(1);
      expect(signedIn.id).toBe('user-legacy');
    });

    it('translates new security & membership error codes accurately', () => {
      expect(
        translateSupabaseError({ message: 'FORBIDDEN_BUSINESS' }, 'fallback')
      ).toBe('No tienes permiso para operar en este negocio.');
      expect(
        translateSupabaseError({ message: 'BUSINESS_NOT_FOUND' }, 'fallback')
      ).toBe('No encontramos el negocio solicitado.');
      expect(
        translateSupabaseError({ message: 'IMMUTABLE_MEMBERSHIP_FIELDS' }, 'fallback')
      ).toBe('No se puede reasignar el negocio ni el usuario de una membresía existente.');
      expect(
        translateSupabaseError({ message: 'CANNOT_SELF_DEMOTE_OWNER' }, 'fallback')
      ).toBe('El propietario principal del negocio no puede degradar su rol.');
      expect(
        translateSupabaseError({ message: 'CANNOT_SELF_DELETE_OWNER' }, 'fallback')
      ).toBe('No puedes eliminar al propietario principal del negocio.');
    });

    it('verifies migration 0003 SQL includes dynamic policy purge, pg_catalog search_path, and unique onboarding index', () => {
      const sqlPath = resolve(
        process.cwd(),
        'supabase/migrations/20261202_0003_cuadralo_onboarding_and_business_prefs.sql'
      );
      const sql = readFileSync(sqlPath, 'utf8');

      expect(sql).toContain('SET search_path = pg_catalog, pg_temp');
      expect(sql).toContain('idx_businesses_unique_onboarding_user');
      expect(sql).toContain('guard_business_members_changes');
      expect(sql).toContain('FROM pg_catalog.pg_policies');
      expect(sql).toContain("DROP POLICY IF EXISTS");
    });
  });
});
