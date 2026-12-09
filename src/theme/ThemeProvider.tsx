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
  THEME_DEFINITIONS,
  applyThemeToDocument,
  getSystemPrefersDark,
  normalizeThemeId,
  persistStoredTheme,
  readStoredTheme,
  resolveThemeMode,
  type ResolvedThemeMode,
  type ThemeDefinition,
  type ThemeId,
} from './themes';

interface ThemeContextValue {
  theme: ThemeId;
  resolvedMode: ResolvedThemeMode;
  themes: readonly ThemeDefinition[];
  setTheme: (nextTheme: ThemeId, options?: { animate?: boolean }) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(() => readStoredTheme());
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    getSystemPrefersDark()
  );

  // Apply immediately on mount and whenever theme or system preference changes
  useEffect(() => {
    applyThemeToDocument(theme, { systemPrefersDark });
  }, [theme, systemPrefersDark]);

  // React live to OS prefers-color-scheme changes (especially when theme === 'auto')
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

  // Keep multiple open browser tabs in sync via localStorage storage events
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStorage = (event: StorageEvent) => {
      if (event.key === 'cuadralo.theme' && event.newValue) {
        const next = normalizeThemeId(event.newValue);
        setThemeState(next);
        applyThemeToDocument(next, { animate: true });
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const setTheme = useCallback(
    (nextTheme: ThemeId, options?: { animate?: boolean }) => {
      const normalized = normalizeThemeId(nextTheme);
      persistStoredTheme(normalized);
      applyThemeToDocument(normalized, {
        animate: options?.animate ?? true,
        systemPrefersDark,
      });
      setThemeState(normalized);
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
      resolvedMode,
      themes: THEME_DEFINITIONS,
      setTheme,
    }),
    [theme, resolvedMode, setTheme]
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
