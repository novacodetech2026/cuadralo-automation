export type ThemeId =
  | 'default'
  | 'light'
  | 'dark'
  | 'auto'
  | 'high-contrast'
  | 'ocean'
  | 'forest'
  | 'purple';

export type ResolvedThemeMode = 'light' | 'dark';

export interface ThemePreviewPalette {
  bg: string;
  surface: string;
  surfaceSubtle: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  primary: string;
  primarySoft: string;
  success: string;
  warning: string;
  danger: string;
  /** Optional split preview for automatic (system) theme */
  splitDark?: {
    bg: string;
    surface: string;
    border: string;
    textPrimary: string;
    primary: string;
  };
}

export interface ThemeDefinition {
  id: ThemeId;
  /** Base mode for color-scheme and dark-variant class resolution */
  mode: ResolvedThemeMode | 'system';
  /** Swatch colors used to render the miniature visual preview in Preferences */
  preview: ThemePreviewPalette;
  /** Whether this theme is specifically tuned for high-contrast accessibility */
  isHighContrast?: boolean;
}

export const THEME_STORAGE_KEY = 'cuadralo.theme';
export const THEME_USER_STORAGE_PREFIX = 'cuadralo.theme.user.';
export const ACTIVE_THEME_USER_STORAGE_KEY = 'cuadralo.theme.activeUser';
export const DEFAULT_THEME_ID: ThemeId = 'default';

export function getUserThemeStorageKey(userId: string): string {
  return `${THEME_USER_STORAGE_PREFIX}${userId.trim()}`;
}

export function isPublicLegalRoute(): boolean {
  try {
    if (typeof window !== 'undefined' && window.location) {
      return (
        window.location.hash === '#/terminos' ||
        window.location.hash === '#/privacidad'
      );
    }
  } catch {
    // Ignore restricted environment location errors
  }
  return false;
}

/**
 * Reads the currently signed-in Supabase user ID directly from browser storage
 * so anti-FOUC / initial mount only restores a theme when that exact user session is active.
 */
export function readActiveSupabaseSessionUserId(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !/^sb-[^-]+-auth-token$/.test(key)) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as {
        access_token?: unknown;
        user?: { id?: unknown };
      } | null;
      const uid =
        parsed &&
        typeof parsed === 'object' &&
        typeof parsed.access_token === 'string' &&
        parsed.access_token.length > 0 &&
        parsed.user &&
        typeof parsed.user.id === 'string' &&
        parsed.user.id.trim().length > 0
          ? parsed.user.id.trim()
          : null;
      if (uid) return uid;
    }
  } catch {
    // Ignore malformed storage entries
  }
  return null;
}

/**
 * Single source of truth for every selectable theme in Cuadralo.
 *
 * To add a new theme:
 * 1. Add its ID to `ThemeId` above and append a `ThemeDefinition` entry here.
 * 2. Define its CSS custom properties under `[data-theme="<id>"]` in `src/styles/themes.css`.
 * 3. Add its localized name & description under `theme.options.<id>` in `src/i18n/theme.ts`.
 */
export const THEME_DEFINITIONS: readonly ThemeDefinition[] = [
  {
    id: 'default',
    mode: 'light',
    preview: {
      bg: '#F8FAFC',
      surface: '#FFFFFF',
      surfaceSubtle: '#FAFBFD',
      border: '#E7E9ED',
      textPrimary: '#17191C',
      textSecondary: '#667085',
      primary: '#2F80ED',
      primarySoft: '#EAF3FF',
      success: '#16A36A',
      warning: '#F5A524',
      danger: '#E5484D',
    },
  },
  {
    id: 'light',
    mode: 'light',
    preview: {
      bg: '#FFFFFF',
      surface: '#FFFFFF',
      surfaceSubtle: '#F8FAFC',
      border: '#E2E8F0',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      primary: '#2563EB',
      primarySoft: '#EFF6FF',
      success: '#15803D',
      warning: '#D97706',
      danger: '#DC2626',
    },
  },
  {
    id: 'dark',
    mode: 'dark',
    preview: {
      bg: '#0B1120',
      surface: '#131C2E',
      surfaceSubtle: '#182338',
      border: '#24324A',
      textPrimary: '#F1F5F9',
      textSecondary: '#94A3B8',
      primary: '#3B82F6',
      primarySoft: '#1B2D4F',
      success: '#22C55E',
      warning: '#F59E0B',
      danger: '#EF4444',
    },
  },
  {
    id: 'auto',
    mode: 'system',
    preview: {
      bg: '#F8FAFC',
      surface: '#FFFFFF',
      surfaceSubtle: '#FAFBFD',
      border: '#E7E9ED',
      textPrimary: '#17191C',
      textSecondary: '#667085',
      primary: '#2F80ED',
      primarySoft: '#EAF3FF',
      success: '#16A36A',
      warning: '#F5A524',
      danger: '#E5484D',
      splitDark: {
        bg: '#0B1120',
        surface: '#131C2E',
        border: '#24324A',
        textPrimary: '#F1F5F9',
        primary: '#3B82F6',
      },
    },
  },
  {
    id: 'high-contrast',
    mode: 'light',
    isHighContrast: true,
    preview: {
      bg: '#F5F7FA',
      surface: '#FFFFFF',
      surfaceSubtle: '#F0F3F8',
      border: '#374151',
      textPrimary: '#000000',
      textSecondary: '#1F2937',
      primary: '#0044CC',
      primarySoft: '#DCE8FF',
      success: '#0B6B3A',
      warning: '#9A4D00',
      danger: '#B00020',
    },
  },
  {
    id: 'ocean',
    mode: 'light',
    preview: {
      bg: '#F0F6FA',
      surface: '#FFFFFF',
      surfaceSubtle: '#F4F9FC',
      border: '#D5E4EE',
      textPrimary: '#0C2338',
      textSecondary: '#415D75',
      primary: '#0369A1',
      primarySoft: '#E0F2FE',
      success: '#0F766E',
      warning: '#B45309',
      danger: '#BE123C',
    },
  },
  {
    id: 'forest',
    mode: 'light',
    preview: {
      bg: '#F3F8F5',
      surface: '#FFFFFF',
      surfaceSubtle: '#F6FAF7',
      border: '#D5E5DC',
      textPrimary: '#10241A',
      textSecondary: '#436152',
      primary: '#15803D',
      primarySoft: '#DCFCE7',
      success: '#15803D',
      warning: '#B45309',
      danger: '#C81E1E',
    },
  },
  {
    id: 'purple',
    mode: 'light',
    preview: {
      bg: '#F7F5FC',
      surface: '#FFFFFF',
      surfaceSubtle: '#FAF8FE',
      border: '#DFD8EE',
      textPrimary: '#1A1429',
      textSecondary: '#584E73',
      primary: '#6D28D9',
      primarySoft: '#EDE9FE',
      success: '#15803D',
      warning: '#B45309',
      danger: '#DC2626',
    },
  },
] as const;

export const VALID_THEME_IDS: ReadonlySet<ThemeId> = new Set(
  THEME_DEFINITIONS.map((t) => t.id)
);

export function isValidThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && VALID_THEME_IDS.has(value as ThemeId);
}

export function normalizeThemeId(
  value: unknown,
  fallback: ThemeId = DEFAULT_THEME_ID
): ThemeId {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().toLowerCase();
  if (isValidThemeId(trimmed)) return trimmed;
  return fallback;
}

export function getThemeDefinition(id: ThemeId): ThemeDefinition {
  return (
    THEME_DEFINITIONS.find((theme) => theme.id === id) ?? THEME_DEFINITIONS[0]
  );
}

export function getSystemPrefersDark(): boolean {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
  } catch {
    // Ignore restricted environment matchMedia errors
  }
  return false;
}

export function resolveThemeMode(
  themeId: ThemeId,
  systemPrefersDark = getSystemPrefersDark()
): ResolvedThemeMode {
  const def = getThemeDefinition(themeId);
  if (def.mode === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }
  return def.mode;
}

export function readStoredTheme(userId?: string | null): ThemeId {
  const normalizedUserId = typeof userId === 'string' ? userId.trim() : '';
  if (!normalizedUserId) return DEFAULT_THEME_ID;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(
        getUserThemeStorageKey(normalizedUserId)
      );
      if (saved) return normalizeThemeId(saved);
    }
  } catch {
    // Ignore storage access errors in restricted frames/tests
  }
  return DEFAULT_THEME_ID;
}

export function readInitialSessionTheme(): {
  userId: string | null;
  theme: ThemeId;
} {
  if (isPublicLegalRoute()) {
    return { userId: null, theme: DEFAULT_THEME_ID };
  }
  const sessionUserId = readActiveSupabaseSessionUserId();
  if (!sessionUserId) {
    return { userId: null, theme: DEFAULT_THEME_ID };
  }
  return {
    userId: sessionUserId,
    theme: readStoredTheme(sessionUserId),
  };
}

export function persistStoredTheme(
  themeId: ThemeId,
  userId?: string | null
): void {
  const normalized = normalizeThemeId(themeId);
  const normalizedUserId = typeof userId === 'string' ? userId.trim() : '';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      // Never write to legacy un-scoped global key so accounts cannot bleed into each other
      window.localStorage.removeItem(THEME_STORAGE_KEY);
      if (!normalizedUserId) return;
      window.localStorage.setItem(
        getUserThemeStorageKey(normalizedUserId),
        normalized
      );
      window.localStorage.setItem(ACTIVE_THEME_USER_STORAGE_KEY, normalizedUserId);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function clearActiveThemeSession(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(ACTIVE_THEME_USER_STORAGE_KEY);
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
}

let transitionTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Applies the selected theme to `<html>` (`data-theme`, `data-resolved-theme`, `.dark`, `colorScheme`).
 * When `animate` is true, enables a brief smooth color transition across the UI.
 */
export function applyThemeToDocument(
  themeId: ThemeId,
  options?: { animate?: boolean; systemPrefersDark?: boolean }
): ResolvedThemeMode {
  const normalized = normalizeThemeId(themeId);
  const resolvedMode = resolveThemeMode(normalized, options?.systemPrefersDark);

  try {
    if (typeof document !== 'undefined' && document.documentElement) {
      const root = document.documentElement;
      const shouldAnimate =
        Boolean(options?.animate) &&
        !(
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches
        );

      if (shouldAnimate) {
        root.classList.add('theme-transitioning');
        if (transitionTimer) clearTimeout(transitionTimer);
        transitionTimer = setTimeout(() => {
          root.classList.remove('theme-transitioning');
          transitionTimer = null;
        }, 240);
      }

      root.setAttribute('data-theme', normalized);
      root.setAttribute('data-resolved-theme', resolvedMode);
      root.classList.toggle('dark', resolvedMode === 'dark');
      root.style.colorScheme = resolvedMode;
    }
  } catch {
    // Ignore DOM access errors in headless test environments
  }

  return resolvedMode;
}
