import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { getActiveLanguage, i18n, type AccountLanguage } from '../i18n';
import { isSupabaseConfigured, requireSupabase, supabase } from '../lib/supabaseClient';
import type { AuthUser, OAuthProvider } from '../types/cuadralo';
import { translateSupabaseError } from './supabaseErrors';
import {
  evaluateNewPassword,
  validateLoginPassword,
} from '../utils/passwordPolicy';

export type FutureOAuthProvider = OAuthProvider;

export interface AuthStateChangePayload {
  event: AuthChangeEvent;
  user: AuthUser | null;
  session: Session | null;
}

function pickMetadataString(
  meta: Record<string, unknown>,
  keys: string[]
): string | undefined {
  for (const key of keys) {
    const val = meta[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

function mapUser(user: User | null | undefined): AuthUser | null {
  if (!user) return null;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const displayName = pickMetadataString(meta, [
    'display_name',
    'full_name',
    'name',
  ]);
  const avatarUrl = pickMetadataString(meta, ['avatar_url', 'picture']);

  return {
    id: user.id,
    email: user.email ?? '',
    displayName,
    avatarUrl,
    emailConfirmed: Boolean(user.email_confirmed_at || user.confirmed_at),
  };
}

function getRedirectUrl(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.location.origin;
}

class SupabaseAuthService {
  get isConfigured(): boolean {
    return isSupabaseConfigured;
  }

  async signUp(
    email: string,
    password: string,
    displayName?: string,
    language?: AccountLanguage
  ): Promise<{ user: AuthUser | null; needsEmailConfirmation: boolean }> {
    const passwordCheck = evaluateNewPassword(password);
    if (!passwordCheck.valid && passwordCheck.firstError) {
      throw new Error(passwordCheck.firstError);
    }

    const client = requireSupabase();
    const userMetadata: Record<string, unknown> = {
      language: language || getActiveLanguage(),
    };
    if (displayName?.trim()) {
      userMetadata.display_name = displayName.trim();
    }

    const { data, error } = await client.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        emailRedirectTo: getRedirectUrl(),
        data: userMetadata,
      },
    });

    if (error) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }

    // With email confirmation enabled, Supabase does not return an error for an email
    // that is already registered: it answers with an obfuscated user that has no
    // identities and sends no email. Treat it as a duplicate instead of telling the
    // person to wait for a confirmation email that will never arrive.
    if (data.user && !data.session && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error(i18n.t('errors.userAlreadyExists'));
    }

    return {
      user: mapUser(data.user),
      needsEmailConfirmation: Boolean(data.user && !data.session),
    };
  }

  async signIn(email: string, password: string): Promise<AuthUser> {
    const loginErr = validateLoginPassword(password);
    if (loginErr) {
      throw new Error(loginErr);
    }

    const client = requireSupabase();
    const { data, error } = await client.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });

    if (error || !data.user) {
      throw new Error(
        translateSupabaseError(error, i18n.t('errors.invalidCredentials'))
      );
    }

    const mapped = mapUser(data.user);
    if (!mapped) {
      throw new Error(i18n.t('common.errorGeneric'));
    }
    return mapped;
  }

  async signInWithOAuth(provider: OAuthProvider): Promise<void> {
    const client = requireSupabase();
    const { error } = await client.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: getRedirectUrl(),
      },
    });

    if (error) {
      throw new Error(
        translateSupabaseError(
          error,
          i18n.t('auth.errors.oauthFailed', {
            provider: provider === 'google' ? 'Google' : 'Apple',
          })
        )
      );
    }
  }

  async resetPasswordForEmail(email: string): Promise<void> {
    const client = requireSupabase();
    const { error } = await client.auth.resetPasswordForEmail(
      email.trim().toLowerCase(),
      {
        redirectTo: getRedirectUrl(),
      }
    );

    if (error) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }
  }

  async updatePassword(newPassword: string): Promise<AuthUser> {
    const passwordCheck = evaluateNewPassword(newPassword);
    if (!passwordCheck.valid && passwordCheck.firstError) {
      throw new Error(passwordCheck.firstError);
    }

    const client = requireSupabase();
    const { data, error } = await client.auth.updateUser({
      password: newPassword,
    });

    if (error || !data.user) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }

    const mapped = mapUser(data.user);
    if (!mapped) {
      throw new Error(i18n.t('common.errorGeneric'));
    }
    return mapped;
  }

  async updateEmail(newEmail: string): Promise<AuthUser | null> {
    const client = requireSupabase();
    const { data, error } = await client.auth.updateUser(
      { email: newEmail.trim().toLowerCase() },
      { emailRedirectTo: getRedirectUrl() }
    );

    if (error) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }
    return mapUser(data.user);
  }

  async revokeOtherSessions(): Promise<void> {
    const client = requireSupabase();
    const { error } = await client.auth.signOut({ scope: 'others' });
    if (error) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }
  }

  async deleteOwnAccount(): Promise<void> {
    const client = requireSupabase();
    const { data, error } = await client.functions.invoke<{
      deleted?: boolean;
      error?: string;
      blockedBusinesses?: Array<{
        businessId: string;
        businessName: string;
        otherMembersCount: number;
      }>;
    }>('delete-account', {
      method: 'POST',
    });

    if (error) {
      const ctx = (error as { context?: { status?: number; json?: () => Promise<unknown> } })
        .context;
      let serverCode = '';
      if (ctx && typeof ctx.json === 'function') {
        try {
          const parsed = (await ctx.json()) as { error?: string };
          if (parsed?.error) serverCode = parsed.error;
        } catch {
          // Ignore non-JSON error payloads
        }
      }
      if (serverCode) {
        throw new Error(translateSupabaseError(serverCode, i18n.t('common.errorGeneric')));
      }
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }

    if (data?.error) {
      throw new Error(translateSupabaseError(data.error, i18n.t('common.errorGeneric')));
    }

    if (!data?.deleted) {
      throw new Error(i18n.t('common.errorGeneric'));
    }

    try {
      await client.auth.signOut({ scope: 'local' });
    } catch {
      // User already deleted remotely
    }
  }

  async resendVerificationEmail(email: string): Promise<void> {
    const client = requireSupabase();
    const { error } = await client.auth.resend({
      type: 'signup',
      email: email.trim().toLowerCase(),
      options: {
        emailRedirectTo: getRedirectUrl(),
      },
    });

    if (error) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }
  }

  async signOut(): Promise<void> {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }
  }

  async getSession(): Promise<{ user: AuthUser | null; session: Session | null }> {
    if (!supabase) {
      return { user: null, session: null };
    }
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      throw new Error(translateSupabaseError(error, i18n.t('common.errorGeneric')));
    }
    return {
      user: mapUser(data.session?.user),
      session: data.session ?? null,
    };
  }

  onAuthStateChange(
    callback: (payload: AuthStateChangePayload) => void
  ): () => void {
    if (!supabase) {
      return () => undefined;
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      callback({
        event,
        user: mapUser(session?.user),
        session,
      });
    });

    return () => {
      subscription.unsubscribe();
    };
  }

  async signInWithProvider(provider: OAuthProvider): Promise<void> {
    return this.signInWithOAuth(provider);
  }
}

export const authService = new SupabaseAuthService();
