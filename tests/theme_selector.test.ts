import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ACTIVE_THEME_USER_STORAGE_KEY,
  DEFAULT_THEME_ID,
  THEME_DEFINITIONS,
  THEME_STORAGE_KEY,
  VALID_THEME_IDS,
  clearActiveThemeSession,
  getThemeDefinition,
  getUserThemeStorageKey,
  isValidThemeId,
  normalizeThemeId,
  persistStoredTheme,
  readInitialSessionTheme,
  readStoredTheme,
  resolveThemeMode,
} from '../src/theme/themes';
import { themeTranslations } from '../src/i18n/theme';
import { resources } from '../src/i18n';

const ALL_LANGUAGES = ['es', 'en', 'pt', 'fr', 'it', 'de', 'nl', 'ht'] as const;

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function parseThemeCssVariables(css: string, selectorToken: string): Record<string, string> {
  const idx = css.indexOf(selectorToken);
  if (idx === -1) return {};
  const braceStart = css.indexOf('{', idx);
  const braceEnd = css.indexOf('}', braceStart);
  if (braceStart === -1 || braceEnd === -1) return {};
  const block = css.slice(braceStart + 1, braceEnd);
  const vars: Record<string, string> = {};
  for (const match of block.matchAll(/(--theme-[a-z-]+)\s*:\s*([^;]+);/g)) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

describe('Theme Engine & Definitions', () => {
  it('defines all 8 required themes with Predeterminado ("default") as the default', () => {
    expect(DEFAULT_THEME_ID).toBe('default');
    expect(THEME_DEFINITIONS.map((t) => t.id)).toEqual([
      'default',
      'light',
      'dark',
      'auto',
      'high-contrast',
      'ocean',
      'forest',
      'purple',
    ]);
    expect(VALID_THEME_IDS.size).toBe(8);
  });

  it('validates and normalizes theme IDs safely with fallback to default', () => {
    expect(isValidThemeId('default')).toBe(true);
    expect(isValidThemeId('high-contrast')).toBe(true);
    expect(isValidThemeId('ocean')).toBe(true);
    expect(isValidThemeId('invalid-theme')).toBe(false);
    expect(isValidThemeId(null)).toBe(false);
    expect(isValidThemeId(undefined)).toBe(false);

    expect(normalizeThemeId('dark')).toBe('dark');
    expect(normalizeThemeId('forest')).toBe('forest');
    expect(normalizeThemeId('nonexistent')).toBe('default');
    expect(normalizeThemeId(undefined)).toBe('default');
    expect(normalizeThemeId(123)).toBe('default');
    expect(getThemeDefinition('purple').id).toBe('purple');
  });

  it('resolves light/dark mode accurately including automatic prefers-color-scheme', () => {
    expect(resolveThemeMode('default', true)).toBe('light');
    expect(resolveThemeMode('light', true)).toBe('light');
    expect(resolveThemeMode('dark', false)).toBe('dark');
    expect(resolveThemeMode('auto', false)).toBe('light');
    expect(resolveThemeMode('auto', true)).toBe('dark');
    expect(resolveThemeMode('high-contrast', true)).toBe('light');
    expect(resolveThemeMode('ocean', true)).toBe('light');
    expect(resolveThemeMode('forest', true)).toBe('light');
    expect(resolveThemeMode('purple', true)).toBe('light');
  });
});

describe('Theme CSS Tokens & WCAG AA Accessibility Compliance', () => {
  const themesCss = readFileSync(resolve('src/styles/themes.css'), 'utf8');

  it('preserves the exact original Cuadralo palette in :root / default theme', () => {
    const vars = parseThemeCssVariables(themesCss, ':root[data-theme="default"]');
    expect(vars['--theme-bg']).toBe('#F8FAFC');
    expect(vars['--theme-surface']).toBe('#FFFFFF');
    expect(vars['--theme-text-primary']).toBe('#17191C');
    expect(vars['--theme-text-secondary']).toBe('#667085');
    expect(vars['--theme-primary']).toBe('#2F80ED');
    expect(vars['--theme-border']).toBe('#E7E9ED');
  });

  it('defines all core semantic tokens for every concrete theme', () => {
    const requiredTokens = [
      '--theme-bg',
      '--theme-surface',
      '--theme-text-primary',
      '--theme-text-secondary',
      '--theme-primary',
      '--theme-primary-contrast',
      '--theme-secondary',
      '--theme-secondary-contrast',
      '--theme-border',
      '--theme-success',
      '--theme-warning',
      '--theme-danger',
    ];

    const concreteSelectors = [
      ':root[data-theme="default"]',
      ':root[data-theme="light"]',
      ':root[data-theme="dark"]',
      ':root[data-theme="high-contrast"]',
      ':root[data-theme="ocean"]',
      ':root[data-theme="forest"]',
      ':root[data-theme="purple"]',
    ];

    for (const selector of concreteSelectors) {
      const vars = parseThemeCssVariables(themesCss, selector);
      for (const token of requiredTokens) {
        expect(vars[token], `${selector} missing ${token}`).toBeTruthy();
      }
    }
  });

  it('meets WCAG AA (4.5:1) contrast ratios across dark, high-contrast, light, and accent themes', () => {
    const checkedSelectors = [
      ':root[data-theme="light"]',
      ':root[data-theme="dark"]',
      ':root[data-theme="high-contrast"]',
      ':root[data-theme="ocean"]',
      ':root[data-theme="forest"]',
      ':root[data-theme="purple"]',
    ];

    for (const selector of checkedSelectors) {
      const vars = parseThemeCssVariables(themesCss, selector);
      const primaryTextContrast = contrastRatio(vars['--theme-text-primary'], vars['--theme-surface']);
      const secondaryTextContrast = contrastRatio(vars['--theme-text-secondary'], vars['--theme-surface']);
      const primaryButtonContrast = contrastRatio(vars['--theme-primary-contrast'], vars['--theme-primary']);
      const secondaryButtonContrast = contrastRatio(vars['--theme-secondary-contrast'], vars['--theme-secondary']);

      expect(primaryTextContrast, `${selector} primary text contrast`).toBeGreaterThanOrEqual(7);
      expect(secondaryTextContrast, `${selector} secondary text contrast`).toBeGreaterThanOrEqual(4.5);
      expect(primaryButtonContrast, `${selector} primary button contrast`).toBeGreaterThanOrEqual(4.5);
      expect(secondaryButtonContrast, `${selector} secondary button contrast`).toBeGreaterThanOrEqual(7);
    }

    // Extra WCAG AAA rigor for high-contrast theme
    const hc = parseThemeCssVariables(themesCss, ':root[data-theme="high-contrast"]');
    expect(contrastRatio(hc['--theme-text-primary'], hc['--theme-surface'])).toBeGreaterThanOrEqual(15);
    expect(contrastRatio(hc['--theme-text-secondary'], hc['--theme-surface'])).toBeGreaterThanOrEqual(10);
    expect(contrastRatio(hc['--theme-primary-contrast'], hc['--theme-primary'])).toBeGreaterThanOrEqual(7);
  });
});

describe('Theme Anti-FOUC, Persistence & 8-Language i18n Parity', () => {
  it('applies stored theme synchronously in index.html before first render to prevent FOUC', () => {
    const html = readFileSync(resolve('index.html'), 'utf8');
    expect(html).toContain(THEME_STORAGE_KEY);
    expect(html).toContain('data-theme');
    expect(html).toContain('data-resolved-theme');
    expect(html).toContain('prefers-color-scheme: dark');
  });

  it('integrates ThemeSelector into ProfileScreen Preferences and persists theme in displayPreferences', () => {
    const profileSource = readFileSync(resolve('src/screens/ProfileScreen.tsx'), 'utf8');
    expect(profileSource).toContain('<ThemeSelector');
    expect(profileSource).toContain('theme: prefTheme');
  });

  it('provides complete theme translations in all 8 supported languages', () => {
    for (const lang of ALL_LANGUAGES) {
      const tBlock = themeTranslations[lang];
      expect(tBlock.sectionLabel.trim().length, `${lang}.sectionLabel`).toBeGreaterThan(0);
      expect(tBlock.sectionHint.trim().length, `${lang}.sectionHint`).toBeGreaterThan(0);
      expect(tBlock.selectedBadge.trim().length, `${lang}.selectedBadge`).toBeGreaterThan(0);

      for (const def of THEME_DEFINITIONS) {
        const option = tBlock.options[def.id];
        expect(option.name.trim().length, `${lang}.options.${def.id}.name`).toBeGreaterThan(0);
        expect(option.description.trim().length, `${lang}.options.${def.id}.description`).toBeGreaterThan(0);
      }

      // Also verify it is merged into i18n resources
      const res = (resources as Record<string, { translation: Record<string, unknown> }>)[lang].translation;
      expect(res.theme).toBeDefined();
    }
  });

  it('keeps public AuthScreen and AuthShowcaseCarousel isolated on a single fixed light design', () => {
    const authScreenSource = readFileSync(resolve('src/screens/AuthScreen.tsx'), 'utf8');
    const carouselSource = readFileSync(resolve('src/components/auth/AuthShowcaseCarousel.tsx'), 'utf8');
    const combined = `${authScreenSource}\n${carouselSource}`;

    expect(authScreenSource).toContain('data-auth-surface="fixed-light"');
    expect(authScreenSource).toContain('[color-scheme:light]');
    expect(carouselSource).toContain('data-auth-showcase-card="fixed-light"');

    const forbiddenThemeLeakPattern =
      /dark:|var\(--theme|\b(?:bg-app-bg|bg-surface|text-text-|text-primary|bg-primary|border-border|border-primary|bg-danger|text-danger|bg-success|text-success|bg-warning|text-warning)\b|prefers-color-scheme/;
    expect(forbiddenThemeLeakPattern.test(combined)).toBe(false);

    // WCAG AA contrast verification for explicit public auth + light showcase palette
    expect(contrastRatio('#0F172A', '#F8FAFC')).toBeGreaterThanOrEqual(15);
    expect(contrastRatio('#1D64D8', '#F8FAFC')).toBeGreaterThanOrEqual(5);
    expect(contrastRatio('#334155', '#F8FAFC')).toBeGreaterThanOrEqual(9);
    expect(contrastRatio('#475569', '#F8FAFC')).toBeGreaterThanOrEqual(7);
    expect(contrastRatio('#0F172A', '#FFFFFF')).toBeGreaterThanOrEqual(15);
    expect(contrastRatio('#B45309', '#F8FAFC')).toBeGreaterThanOrEqual(4.5); // Stock bajo
    expect(contrastRatio('#B91C1C', '#F8FAFC')).toBeGreaterThanOrEqual(5.5); // Agotado
    expect(contrastRatio('#15803D', '#F8FAFC')).toBeGreaterThanOrEqual(4.5); // +24 uds / positive delta
    expect(contrastRatio('#92400E', '#FFFBEB')).toBeGreaterThanOrEqual(6.5); // Inventory attention banner
  });

  it('keeps public LegalScreen (Terms & Privacy) isolated on the same fixed light design', () => {
    const legalSource = readFileSync(resolve('src/screens/LegalScreen.tsx'), 'utf8');

    expect(legalSource).toContain('data-legal-surface="fixed-light"');
    expect(legalSource).toContain('[color-scheme:light]');

    const forbiddenThemeLeakPattern =
      /dark:|var\(--theme|\b(?:bg-app-bg|bg-surface|text-text-|text-primary|bg-primary|border-border|border-primary|bg-danger|text-danger|bg-success|text-success|bg-warning|text-warning)\b|prefers-color-scheme/;
    expect(forbiddenThemeLeakPattern.test(legalSource)).toBe(false);

    // Legal text remains intact
    expect(legalSource).toContain('Alcance del servicio');
    expect(legalSource).toContain('Responsabilidad de los registros');
    expect(legalSource).toContain('Uso aceptable y seguridad');
    expect(legalSource).toContain('Disponibilidad y soporte');
    expect(legalSource).toContain('Datos que recopilamos');
    expect(legalSource).toContain('Aislamiento y protección');
    expect(legalSource).toContain('Inteligencia artificial y archivos');
    expect(legalSource).toContain('Eliminación y derechos');
  });

  it('scopes localStorage theme strictly per user and resets active session to default on logout', () => {
    const store = new Map<string, string>();
    const fakeLocalStorage = {
      get length() {
        return store.size;
      },
      key: (idx: number) => Array.from(store.keys())[idx] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    };

    const prevWindow = globalThis.window;
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: fakeLocalStorage,
      location: { hash: '#/' },
    };

    try {
      // Seed a legacy global key to verify it is ignored and removed
      fakeLocalStorage.setItem(THEME_STORAGE_KEY, 'dark');

      // Logged out: always resolves to default, never inherits legacy global key
      expect(readStoredTheme(null)).toBe('default');
      expect(readInitialSessionTheme()).toEqual({ userId: null, theme: 'default' });

      // Account A sets dark theme
      persistStoredTheme('dark', 'user-a');
      expect(fakeLocalStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
      expect(fakeLocalStorage.getItem(getUserThemeStorageKey('user-a'))).toBe('dark');
      expect(fakeLocalStorage.getItem(ACTIVE_THEME_USER_STORAGE_KEY)).toBe('user-a');

      // Account B has never customized theme -> reads 'default', unaffected by A
      expect(readStoredTheme('user-b')).toBe('default');

      // Account A signs out -> active session cleared, logged-out initial theme is 'default'
      clearActiveThemeSession();
      expect(fakeLocalStorage.getItem(ACTIVE_THEME_USER_STORAGE_KEY)).toBeNull();
      expect(readInitialSessionTheme()).toEqual({ userId: null, theme: 'default' });

      // Account B signs in (Supabase session token for user-b) -> sees 'default', NOT A's 'dark'
      fakeLocalStorage.setItem(
        'sb-xtumewhjfajrwgadzysi-auth-token',
        JSON.stringify({ access_token: 'tok-b', user: { id: 'user-b' } })
      );
      expect(readInitialSessionTheme()).toEqual({ userId: 'user-b', theme: 'default' });

      // Account B saves 'forest' -> does not touch Account A's saved 'dark'
      persistStoredTheme('forest', 'user-b');
      expect(readStoredTheme('user-b')).toBe('forest');
      expect(readStoredTheme('user-a')).toBe('dark');

      // Public legal route always resolves to default even while signed in
      ((globalThis as unknown as { window: { location: { hash: string } } }).window).location.hash =
        '#/terminos';
      expect(readInitialSessionTheme()).toEqual({ userId: null, theme: 'default' });
    } finally {
      (globalThis as unknown as { window: unknown }).window = prevWindow;
    }
  });
});

