import { languages, type AccountLanguage } from '../i18n/account';
import {
  applyThemeToDocument,
  isValidThemeId,
  persistStoredTheme,
  type ThemeId,
} from '../theme/themes';

export interface NotificationCategoryDraft {
  inventory: boolean;
  sales: boolean;
  finances: boolean;
  team: boolean;
  security: boolean;
  subscription: boolean;
}

export interface PreferencesDraft {
  language: AccountLanguage | string;
  theme: ThemeId | string;
  notificationPreference: boolean;
  compactMode: boolean;
  showCurrencyCode: boolean;
  categories: NotificationCategoryDraft;
}

export interface PreferencesFieldErrors {
  language?: 'invalidLanguageError';
  theme?: 'invalidThemeError';
}

export interface PreferencesComparisonOptions {
  includeBusinessCategories: boolean;
  isManager: boolean;
  isOwner: boolean;
}

const ALLOWED_LANGUAGE_CODES = new Set<string>(languages.map((entry) => entry.code));

export function isAllowedLanguage(value: unknown): value is AccountLanguage {
  return typeof value === 'string' && ALLOWED_LANGUAGE_CODES.has(value);
}

export function validatePreferencesDraft(
  draft: PreferencesDraft
): { valid: true; errors: PreferencesFieldErrors } | { valid: false; errors: PreferencesFieldErrors } {
  const errors: PreferencesFieldErrors = {};

  if (!isAllowedLanguage(draft.language)) {
    errors.language = 'invalidLanguageError';
  }

  if (!isValidThemeId(draft.theme)) {
    errors.theme = 'invalidThemeError';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, errors };
}

export function arePreferencesDraftsEqual(
  draft: PreferencesDraft,
  saved: PreferencesDraft,
  options: PreferencesComparisonOptions
): boolean {
  if (
    draft.language !== saved.language ||
    draft.theme !== saved.theme ||
    draft.notificationPreference !== saved.notificationPreference ||
    draft.compactMode !== saved.compactMode ||
    draft.showCurrencyCode !== saved.showCurrencyCode
  ) {
    return false;
  }

  if (options.includeBusinessCategories) {
    const draftInv = draft.notificationPreference && draft.categories.inventory;
    const savedInv = saved.notificationPreference && saved.categories.inventory;
    const draftSales = draft.notificationPreference && draft.categories.sales;
    const savedSales = saved.notificationPreference && saved.categories.sales;
    const draftTeam = draft.notificationPreference && draft.categories.team;
    const savedTeam = saved.notificationPreference && saved.categories.team;
    const draftSec = draft.notificationPreference && draft.categories.security;
    const savedSec = saved.notificationPreference && saved.categories.security;

    if (
      draftInv !== savedInv ||
      draftSales !== savedSales ||
      draftTeam !== savedTeam ||
      draftSec !== savedSec
    ) {
      return false;
    }

    if (options.isManager) {
      const draftFin = draft.notificationPreference && draft.categories.finances;
      const savedFin = saved.notificationPreference && saved.categories.finances;
      if (draftFin !== savedFin) return false;
    }

    if (options.isOwner) {
      const draftSub = draft.notificationPreference && draft.categories.subscription;
      const savedSub = saved.notificationPreference && saved.categories.subscription;
      if (draftSub !== savedSub) return false;
    }
  }

  return true;
}

export interface AtomicPreferencesCommitDeps {
  persistToProfile?: (validated: {
    language: AccountLanguage;
    theme: ThemeId;
    notificationPreference: boolean;
    compactMode: boolean;
    showCurrencyCode: boolean;
  }) => Promise<void>;
  persistCategories?: (categories: NotificationCategoryDraft) => Promise<void>;
  applyTheme?: (theme: ThemeId) => void;
  applyLanguage?: (language: AccountLanguage) => Promise<void> | void;
  persistLocalTheme?: (theme: ThemeId) => void;
}

export type AtomicPreferencesCommitResult =
  | {
      ok: true;
      applied: {
        language: AccountLanguage;
        theme: ThemeId;
        notificationPreference: boolean;
        compactMode: boolean;
        showCurrencyCode: boolean;
      };
    }
  | {
      ok: false;
      reason: 'validation';
      errors: PreferencesFieldErrors;
    }
  | {
      ok: false;
      reason: 'persist';
      error: Error;
    };

/**
 * Validates draft -> persists to DB first -> ONLY on success persists to localStorage
 * and applies theme + language globally. If validation or persistence fails, nothing is applied.
 */
export async function commitPreferencesDraft(
  draft: PreferencesDraft,
  deps: AtomicPreferencesCommitDeps
): Promise<AtomicPreferencesCommitResult> {
  const validation = validatePreferencesDraft(draft);
  if (!validation.valid) {
    return { ok: false, reason: 'validation', errors: validation.errors };
  }

  const validated = {
    language: draft.language as AccountLanguage,
    theme: draft.theme as ThemeId,
    notificationPreference: Boolean(draft.notificationPreference),
    compactMode: Boolean(draft.compactMode),
    showCurrencyCode: Boolean(draft.showCurrencyCode),
  };

  try {
    if (deps.persistToProfile) {
      await deps.persistToProfile(validated);
    }
    if (deps.persistCategories) {
      await deps.persistCategories(draft.categories);
    }
  } catch (err) {
    return {
      ok: false,
      reason: 'persist',
      error: err instanceof Error ? err : new Error(String(err)),
    };
  }

  // Only reached when DB persistence succeeded (or guest mode without remote profile)
  const writeLocal = deps.persistLocalTheme ?? persistStoredTheme;
  writeLocal(validated.theme);

  if (deps.applyTheme) {
    deps.applyTheme(validated.theme);
  } else {
    applyThemeToDocument(validated.theme, { animate: true });
  }

  if (deps.applyLanguage) {
    await deps.applyLanguage(validated.language);
  }

  return { ok: true, applied: validated };
}
