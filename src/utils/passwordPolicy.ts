import { i18n } from '../i18n';

export const NEW_PASSWORD_MIN_LENGTH = 8;

export interface PasswordValidationResult {
  valid: boolean;
  checks: {
    minLength: boolean;
    hasLowercase: boolean;
    hasUppercase: boolean;
    hasNumber: boolean;
  };
  firstError: string | null;
}

export function evaluateNewPassword(password: string): PasswordValidationResult {
  const minLength = password.length >= NEW_PASSWORD_MIN_LENGTH;
  const hasLowercase = /[a-z]/.test(password);
  const hasUppercase = /[A-Z]/.test(password);
  const hasNumber = /[0-9]/.test(password);

  let firstError: string | null = null;
  if (!minLength) {
    firstError = i18n.t('passwordPolicy.errMinLength', {
      min: NEW_PASSWORD_MIN_LENGTH,
    });
  } else if (!hasLowercase || !hasUppercase) {
    firstError = i18n.t('passwordPolicy.errUpperLower');
  } else if (!hasNumber) {
    firstError = i18n.t('passwordPolicy.errNumber');
  }

  return {
    valid: minLength && hasLowercase && hasUppercase && hasNumber,
    checks: {
      minLength,
      hasLowercase,
      hasUppercase,
      hasNumber,
    },
    firstError,
  };
}

/**
 * Login validation intentionally checks only for non-empty input so existing
 * users created under earlier password rules are never blocked from signing in.
 */
export function validateLoginPassword(password: string): string | null {
  if (!password || password.length === 0) {
    return i18n.t('passwordPolicy.errLoginRequired');
  }
  return null;
}
