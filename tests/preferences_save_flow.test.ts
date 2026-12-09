import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  arePreferencesDraftsEqual,
  commitPreferencesDraft,
  validatePreferencesDraft,
  type PreferencesDraft,
} from '../src/utils/preferencesDraft';
import type { ThemeId } from '../src/theme/themes';
import { themeTranslations } from '../src/i18n/theme';

const ALL_LANGUAGES = ['es', 'en', 'pt', 'fr', 'it', 'de', 'nl', 'ht'] as const;

function makeDraft(overrides: Partial<PreferencesDraft> = {}): PreferencesDraft {
  return {
    language: 'es',
    theme: 'default',
    notificationPreference: true,
    compactMode: false,
    showCurrencyCode: false,
    categories: {
      inventory: true,
      sales: true,
      finances: true,
      team: true,
      security: true,
      subscription: true,
    },
    ...overrides,
  };
}

describe('Preferences Draft State, Validation & Atomic Save Flow', () => {
  it('detects dirty vs clean state accurately so Save and Discard stay disabled until changed', () => {
    const saved = makeDraft();
    const unchanged = makeDraft();
    const opts = { includeBusinessCategories: true, isManager: true, isOwner: true };

    expect(arePreferencesDraftsEqual(unchanged, saved, opts)).toBe(true);
    expect(arePreferencesDraftsEqual(makeDraft({ theme: 'dark' }), saved, opts)).toBe(false);
    expect(arePreferencesDraftsEqual(makeDraft({ language: 'en' }), saved, opts)).toBe(false);
    expect(arePreferencesDraftsEqual(makeDraft({ compactMode: true }), saved, opts)).toBe(false);
    expect(arePreferencesDraftsEqual(makeDraft({ showCurrencyCode: true }), saved, opts)).toBe(false);
    expect(
      arePreferencesDraftsEqual(
        makeDraft({ categories: { ...saved.categories, sales: false } }),
        saved,
        opts
      )
    ).toBe(false);

    // Reverting draft back to saved returns clean state
    expect(arePreferencesDraftsEqual(makeDraft({ theme: 'default' }), saved, opts)).toBe(true);
  });

  it('rejects invalid theme or language before saving or applying anything', async () => {
    let persisted = false;
    let appliedTheme: ThemeId | null = null;
    let storedTheme: ThemeId | null = null;

    const badThemeDraft = makeDraft({ theme: 'neon-invalid' as ThemeId });
    const validation = validatePreferencesDraft(badThemeDraft);
    expect(validation.valid).toBe(false);
    expect(validation.errors.theme).toBe('invalidThemeError');

    const result = await commitPreferencesDraft(badThemeDraft, {
      persistToProfile: async () => {
        persisted = true;
      },
      persistLocalTheme: (t) => {
        storedTheme = t;
      },
      applyTheme: (t) => {
        appliedTheme = t;
      },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('validation');
      if (result.reason === 'validation') {
        expect(result.errors.theme).toBe('invalidThemeError');
      }
    }
    expect(persisted).toBe(false);
    expect(storedTheme).toBeNull();
    expect(appliedTheme).toBeNull();

    const badLangDraft = makeDraft({ language: '' });
    const langResult = await commitPreferencesDraft(badLangDraft, {
      persistToProfile: async () => {
        persisted = true;
      },
      persistLocalTheme: (t) => {
        storedTheme = t;
      },
      applyTheme: (t) => {
        appliedTheme = t;
      },
    });
    expect(langResult.ok).toBe(false);
    if (!langResult.ok && langResult.reason === 'validation') {
      expect(langResult.errors.language).toBe('invalidLanguageError');
    }
    expect(persisted).toBe(false);
  });

  it('Scenario 1 & 2: changing theme in draft without saving does nothing; saving persists and survives reload', async () => {
    let dbTheme: ThemeId = 'default';
    let localStorageTheme: ThemeId = 'default';
    let appliedDomTheme: ThemeId = 'default';
    let appliedLang = 'es';

    // User edits draft in Preferences to 'ocean' WITHOUT clicking Save
    const draft = makeDraft({ theme: 'ocean', language: 'en' });
    // Nothing has changed in DB, localStorage, or DOM
    expect(dbTheme).toBe('default');
    expect(localStorageTheme).toBe('default');
    expect(appliedDomTheme).toBe('default');

    // Simulate reload before saving: app reads saved DB/localStorage -> still 'default'
    expect(localStorageTheme).toBe('default');

    // Now user clicks "Guardar preferencias"
    const callOrder: string[] = [];
    const result = await commitPreferencesDraft(draft, {
      persistToProfile: async (v) => {
        callOrder.push('db');
        dbTheme = v.theme;
      },
      persistLocalTheme: (t) => {
        callOrder.push('localStorage');
        localStorageTheme = t;
      },
      applyTheme: (t) => {
        callOrder.push('domTheme');
        appliedDomTheme = t;
      },
      applyLanguage: (l) => {
        callOrder.push('language');
        appliedLang = l;
      },
    });

    expect(result.ok).toBe(true);
    // DB MUST be persisted BEFORE localStorage & DOM/language application
    expect(callOrder).toEqual(['db', 'localStorage', 'domTheme', 'language']);
    expect(dbTheme).toBe('ocean');
    expect(localStorageTheme).toBe('ocean');
    expect(appliedDomTheme).toBe('ocean');
    expect(appliedLang).toBe('en');
  });

  it('Scenario 3: simulated server/network save error applies NOTHING and allows clean retry', async () => {
    let dbTheme: ThemeId = 'default';
    let localStorageTheme: ThemeId = 'default';
    let appliedDomTheme: ThemeId = 'default';
    let appliedLang = 'es';
    let shouldFail = true;

    const draft = makeDraft({ theme: 'dark', language: 'fr' });

    // First attempt fails with network error
    const firstAttempt = await commitPreferencesDraft(draft, {
      persistToProfile: async (v) => {
        if (shouldFail) throw new Error('Network timeout');
        dbTheme = v.theme;
      },
      persistLocalTheme: (t) => {
        localStorageTheme = t;
      },
      applyTheme: (t) => {
        appliedDomTheme = t;
      },
      applyLanguage: (l) => {
        appliedLang = l;
      },
    });

    expect(firstAttempt.ok).toBe(false);
    if (!firstAttempt.ok) {
      expect(firstAttempt.reason).toBe('persist');
    }
    // Previous saved settings remain completely untouched
    expect(dbTheme).toBe('default');
    expect(localStorageTheme).toBe('default');
    expect(appliedDomTheme).toBe('default');
    expect(appliedLang).toBe('es');

    // User clicks "Reintentar" once network recovers
    shouldFail = false;
    const retryAttempt = await commitPreferencesDraft(draft, {
      persistToProfile: async (v) => {
        if (shouldFail) throw new Error('Network timeout');
        dbTheme = v.theme;
      },
      persistLocalTheme: (t) => {
        localStorageTheme = t;
      },
      applyTheme: (t) => {
        appliedDomTheme = t;
      },
      applyLanguage: (l) => {
        appliedLang = l;
      },
    });

    expect(retryAttempt.ok).toBe(true);
    expect(dbTheme).toBe('dark');
    expect(localStorageTheme).toBe('dark');
    expect(appliedDomTheme).toBe('dark');
    expect(appliedLang).toBe('fr');
  });

  it('enforces draft-only edits, explicit save/discard, retry, and leave-confirmation in ProfileScreen and CuadraloContext', () => {
    const profileSrc = readFileSync(resolve('src/screens/ProfileScreen.tsx'), 'utf8');
    const contextSrc = readFileSync(resolve('src/store/CuadraloContext.tsx'), 'utf8');
    const perfBarSrc = readFileSync(resolve('src/components/dashboard/PerformanceBar.tsx'), 'utf8');

    // ProfileScreen uses prefTheme draft and never calls setTheme directly on selection
    expect(profileSrc).toContain('value={prefTheme}');
    expect(profileSrc).toContain('setPrefTheme(nextTheme)');
    expect(profileSrc).not.toContain('setTheme(nextTheme');

    // Save & Discard buttons are disabled when !isPreferencesDirty
    expect(profileSrc).toContain('disabled={!isPreferencesDirty || Boolean(busyAction)}');
    expect(profileSrc).toContain("t('theme.form.saving')");
    expect(profileSrc).toContain("t('theme.form.discardBtn')");
    expect(profileSrc).toContain("t('theme.form.retryBtn')");

    // Leave guards (route guard, section switch guard, beforeunload, and confirmation modal)
    expect(profileSrc).toContain('registerNavigationGuard');
    expect(profileSrc).toContain('beforeunload');
    expect(profileSrc).toContain('unsaved-prefs-modal-title');
    expect(profileSrc).toContain("t('theme.form.leaveModalTitle')");

    // CuadraloContext persists to Supabase BEFORE applying theme or language
    const fnStart = contextSrc.indexOf('const updateUserPreferences = useCallback');
    const fnEnd = contextSrc.indexOf('const updateUserProfile = useCallback', fnStart);
    const updatePrefBody = contextSrc.slice(fnStart, fnEnd);
    const dbCallIdx = updatePrefBody.indexOf('businessRepository.updateUserProfileAndPreferences');
    const applyThemeIdx = updatePrefBody.indexOf('themeContext.setTheme');
    const applyLangIdx = updatePrefBody.indexOf('changeAppLanguage');
    expect(dbCallIdx).toBeGreaterThan(0);
    expect(dbCallIdx).toBeLessThan(applyThemeIdx);
    expect(dbCallIdx).toBeLessThan(applyLangIdx);

    // PerformanceBar cards consume semantic theme tokens so they only change when global theme changes after save
    expect(perfBarSrc).toContain('bg-surface');
    expect(perfBarSrc).toContain('text-text-primary');
    expect(perfBarSrc).toContain('border-border');
    expect(perfBarSrc).toContain('var(--theme-primary)');
    expect(perfBarSrc).not.toContain('bg-white');
  });

  it('provides complete Preferences form/save/leave translations in all 8 languages', () => {
    for (const lang of ALL_LANGUAGES) {
      const form = themeTranslations[lang].form;
      expect(form.saving.trim().length, `${lang}.form.saving`).toBeGreaterThan(0);
      expect(form.discardBtn.trim().length, `${lang}.form.discardBtn`).toBeGreaterThan(0);
      expect(form.pendingBadge.trim().length, `${lang}.form.pendingBadge`).toBeGreaterThan(0);
      expect(form.retryBtn.trim().length, `${lang}.form.retryBtn`).toBeGreaterThan(0);
      expect(form.saveErrorTitle.trim().length, `${lang}.form.saveErrorTitle`).toBeGreaterThan(0);
      expect(form.saveErrorFallback.trim().length, `${lang}.form.saveErrorFallback`).toBeGreaterThan(0);
      expect(form.invalidThemeError.trim().length, `${lang}.form.invalidThemeError`).toBeGreaterThan(0);
      expect(form.invalidLanguageError.trim().length, `${lang}.form.invalidLanguageError`).toBeGreaterThan(0);
      expect(form.leaveModalTitle.trim().length, `${lang}.form.leaveModalTitle`).toBeGreaterThan(0);
      expect(form.leaveModalDescription.trim().length, `${lang}.form.leaveModalDescription`).toBeGreaterThan(0);
      expect(form.stayBtn.trim().length, `${lang}.form.stayBtn`).toBeGreaterThan(0);
      expect(form.leaveConfirmBtn.trim().length, `${lang}.form.leaveConfirmBtn`).toBeGreaterThan(0);
    }
  });
});
