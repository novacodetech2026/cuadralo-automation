import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  ACTIVE_THEME_USER_STORAGE_KEY,
  DEFAULT_THEME_ID,
  THEME_DEFINITIONS,
  applyThemeToDocument,
  clearActiveThemeSession,
  getSystemPrefersDark,
  getUserThemeStorageKey,
  normalizeThemeId,
  persistStoredTheme,
  readInitialSessionTheme,
  resolveThemeMode,
  type ResolvedThemeMode,
  type ThemeDefinition,
  type ThemeId,
} from './themes';

interface ThemeContextValue {
  theme: ThemeId;
  activeUserId: string | null;
  resolvedMode: ResolvedThemeMode;
  themes: readonly ThemeDefinition[];
  setTheme: (
    nextTheme: ThemeId,
    options?: { animate?: boolean; userId?: string | null }
  ) => void;
  activateUserTheme: (
    userId: string,
    nextTheme: ThemeId,
    options?: { animate?: boolean }
  ) => void;
  resetThemeToDefault: (options?: { animate?: boolean }) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [initialSession] = useState(() => readInitialSessionTheme());
  const [activeUserId, setActiveUserId] = useState<string | null>(
    initialSession.userId
  );
  const [theme, setThemeState] = useState<ThemeId>(initialSession.theme);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    getSystemPrefersDark()
  );

  // Apply immediately on mount and whenever theme or system preference changes
  useEffect(() => {
    applyThemeToDocument(theme, { systemPrefersDark });
  }, [theme, systemPrefersDark]);

  // React live to OS prefers-color-scheme changes (only affects users who chose 'auto')
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (event: MediaQueryListEvent) => {
      setSystemPrefersDark(event.matches);
    };
    setSystemPrefersDark(mediaQuery.matches);
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    }
    mediaQuery.addListener(handleChange);
    return () => mediaQuery.removeListener(handleChange);
  }, []);

  // Keep multiple open browser tabs of the SAME signed-in user in sync, and reset on logout
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStorage = (event: StorageEvent) => {
      if (event.key === ACTIVE_THEME_USER_STORAGE_KEY && !event.newValue) {
        setActiveUserId(null);
        setThemeState(DEFAULT_THEME_ID);
        applyThemeToDocument(DEFAULT_THEME_ID, {
          animate: false,
          systemPrefersDark,
        });
        return;
      }

      if (
        activeUserId &&
        event.key === getUserThemeStorageKey(activeUserId) &&
        event.newValue
      ) {
        const next = normalizeThemeId(event.newValue);
        setThemeState(next);
        applyThemeToDocument(next, { animate: true, systemPrefersDark });
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [activeUserId, systemPrefersDark]);

  const setTheme = useCallback(
    (
      nextTheme: ThemeId,
      options?: { animate?: boolean; userId?: string | null }
    ) => {
      const normalized = normalizeThemeId(nextTheme);
      const targetUserId =
        options?.userId !== undefined ? options.userId : activeUserId;
      if (targetUserId) {
        persistStoredTheme(normalized, targetUserId);
        setActiveUserId(targetUserId);
      }
      applyThemeToDocument(normalized, {
        animate: options?.animate ?? true,
        systemPrefersDark,
      });
      setThemeState(normalized);
    },
    [activeUserId, systemPrefersDark]
  );

  const activateUserTheme = useCallback(
    (
      userId: string,
      nextTheme: ThemeId,
      options?: { animate?: boolean }
    ) => {
      const normalized = normalizeThemeId(nextTheme);
      const trimmedUserId = userId.trim();
      if (trimmedUserId) {
        persistStoredTheme(normalized, trimmedUserId);
        setActiveUserId(trimmedUserId);
      }
      applyThemeToDocument(normalized, {
        animate: options?.animate ?? false,
        systemPrefersDark,
      });
      setThemeState(normalized);
    },
    [systemPrefersDark]
  );

  const resetThemeToDefault = useCallback(
    (options?: { animate?: boolean }) => {
      clearActiveThemeSession();
      setActiveUserId(null);
      applyThemeToDocument(DEFAULT_THEME_ID, {
        animate: options?.animate ?? false,
        systemPrefersDark,
      });
      setThemeState(DEFAULT_THEME_ID);
    },
    [systemPrefersDark]
  );

  const resolvedMode = useMemo(
    () => resolveThemeMode(theme, systemPrefersDark),
    [theme, systemPrefersDark]
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      activeUserId,
      resolvedMode,
      themes: THEME_DEFINITIONS,
      setTheme,
      activateUserTheme,
      resetThemeToDefault,
    }),
    [
      theme,
      activeUserId,
      resolvedMode,
      setTheme,
      activateUserTheme,
      resetThemeToDefault,
    ]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}

export function useOptionalTheme(): ThemeContextValue | null {
  return useContext(ThemeContext);
}
