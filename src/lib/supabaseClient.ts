import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabasePublicConfig {
  url: string;
  publicKey: string;
  keySource:
    | 'VITE_SUPABASE_PUBLISHABLE_KEY'
    | 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'
    | 'VITE_SUPABASE_ANON_KEY'
    | 'NEXT_PUBLIC_SUPABASE_ANON_KEY'
    | null;
  projectRef: string | null;
  isConfigured: boolean;
  missingEnvVars: string[];
  configError: string | null;
}

function readTrimmedEnv(
  env: Record<string, unknown>,
  key: string
): string {
  const value = env[key];
  return typeof value === 'string' ? value.trim() : '';
}

function isValidHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function extractSupabaseProjectRef(url: string): string | null {
  if (!isValidHttpUrl(url)) return null;
  try {
    const hostname = new URL(url).hostname;
    const match = hostname.match(/^([a-z0-9-]+)\.supabase\.co$/i);
    return match ? match[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

function decodeJwtPayloadUnsafe(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const json =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function validateSupabasePublicKey(
  url: string,
  key: string
): string | null {
  if (!key) return null;

  if (key.startsWith('sb_secret_')) {
    return 'Se detectó una clave privada de servidor en el frontend. Usa VITE_SUPABASE_PUBLISHABLE_KEY en su lugar.';
  }

  if (key.startsWith('eyJ')) {
    const payload = decodeJwtPayloadUnsafe(key);
    if (!payload) {
      return 'La clave pública de Supabase tiene un formato JWT inválido.';
    }
    if (payload.role === 'service_role') {
      return 'No está permitido usar service_role en el frontend. Usa VITE_SUPABASE_PUBLISHABLE_KEY.';
    }
    const urlRef = extractSupabaseProjectRef(url);
    const tokenRef =
      typeof payload.ref === 'string' ? payload.ref.toLowerCase() : null;
    if (urlRef && tokenRef && urlRef !== tokenRef) {
      return 'La clave pública configurada pertenece a otro proyecto de Supabase.';
    }
  }

  return null;
}

export function resolveSupabasePublicConfig(
  env: Record<string, unknown>
): SupabasePublicConfig {
  const url =
    readTrimmedEnv(env, 'VITE_SUPABASE_URL') ||
    readTrimmedEnv(env, 'NEXT_PUBLIC_SUPABASE_URL');

  const keyCandidates: Array<{
    name: NonNullable<SupabasePublicConfig['keySource']>;
    value: string;
  }> = [
    {
      name: 'VITE_SUPABASE_PUBLISHABLE_KEY',
      value: readTrimmedEnv(env, 'VITE_SUPABASE_PUBLISHABLE_KEY'),
    },
    {
      name: 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
      value: readTrimmedEnv(env, 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
    },
    {
      name: 'VITE_SUPABASE_ANON_KEY',
      value: readTrimmedEnv(env, 'VITE_SUPABASE_ANON_KEY'),
    },
    {
      name: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      value: readTrimmedEnv(env, 'NEXT_PUBLIC_SUPABASE_ANON_KEY'),
    },
  ];

  const chosen = keyCandidates.find((candidate) => candidate.value.length > 0);
  const publicKey = chosen?.value ?? '';
  const keySource = chosen?.name ?? null;
  const projectRef = extractSupabaseProjectRef(url);

  const missingEnvVars: string[] = [
    ...(!isValidHttpUrl(url) ? ['VITE_SUPABASE_URL'] : []),
    ...(publicKey.length === 0 ? ['VITE_SUPABASE_PUBLISHABLE_KEY'] : []),
  ];

  const configError = validateSupabasePublicKey(url, publicKey);
  const isConfigured =
    missingEnvVars.length === 0 && configError === null;

  return {
    url,
    publicKey,
    keySource,
    projectRef,
    isConfigured,
    missingEnvVars,
    configError,
  };
}

const resolvedConfig = resolveSupabasePublicConfig(
  import.meta.env as Record<string, unknown>
);

export const isSupabaseConfigured = resolvedConfig.isConfigured;
export const missingSupabaseEnvVars = resolvedConfig.missingEnvVars;
export const supabaseConfigError = resolvedConfig.configError;
export const supabaseProjectRef = resolvedConfig.projectRef;

export const supabase: SupabaseClient | null = resolvedConfig.isConfigured
  ? createClient(resolvedConfig.url, resolvedConfig.publicKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    if (supabaseConfigError) {
      throw new Error(supabaseConfigError);
    }
    throw new Error(
      `Supabase no está configurado. Faltan: ${missingSupabaseEnvVars.join(', ')}`
    );
  }
  return supabase;
}
