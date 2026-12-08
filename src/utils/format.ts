import {
  getActiveLanguage,
  getLocaleForLanguage,
  i18n,
  type AccountLanguage,
} from '../i18n';
import { formatQuantity } from './quantity';

interface FormattingRuntimeConfig {
  currency: string;
  language: AccountLanguage;
  timezone: string;
  showCurrencyCode: boolean;
}

let runtimeConfig: FormattingRuntimeConfig = {
  currency: 'DOP',
  language: 'es',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  showCurrencyCode: false,
};

export function configureFormatting(partial: Partial<FormattingRuntimeConfig>): void {
  runtimeConfig = {
    currency: partial.currency?.trim().toUpperCase() || runtimeConfig.currency,
    language: partial.language || runtimeConfig.language,
    timezone: partial.timezone?.trim() || runtimeConfig.timezone,
    showCurrencyCode:
      typeof partial.showCurrencyCode === 'boolean'
        ? partial.showCurrencyCode
        : runtimeConfig.showCurrencyCode,
  };
}

export function getFormattingConfig(): FormattingRuntimeConfig {
  return { ...runtimeConfig };
}

const CURRENCY_PREFIX_BY_CODE: Record<string, string> = {
  DOP: 'RD$',
  USD: '$',
  EUR: '€',
  GBP: '£',
  BRL: 'R$',
  MXN: 'MX$',
  COP: 'COL$',
  ARS: 'AR$',
  CLP: 'CL$',
  PEN: 'S/',
  UYU: '$U',
  CRC: '₡',
  GTQ: 'Q',
  HNL: 'L',
  NIO: 'C$',
  PAB: 'B/.',
  BOB: 'Bs',
  PYG: '₲',
  CAD: 'CA$',
  CHF: 'CHF ',
  JPY: '¥',
  CNY: '¥',
  AUD: 'A$',
};

function safeCurrencyCode(currency?: string | null): string {
  const candidate = (currency || runtimeConfig.currency || 'DOP').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(candidate) ? candidate : 'DOP';
}

export function getCurrencyPrefix(
  currencyOverride?: string,
  showCodeOverride?: boolean
): string {
  const currency = safeCurrencyCode(currencyOverride);
  const showCode =
    typeof showCodeOverride === 'boolean'
      ? showCodeOverride
      : runtimeConfig.showCurrencyCode;
  if (showCode) return currency;
  return (CURRENCY_PREFIX_BY_CODE[currency] ?? currency).trim();
}

function formatNumberForCurrency(
  value: number,
  locale: string,
  minDecimals: number,
  maxDecimals: number
): string {
  try {
    return new Intl.NumberFormat(locale, {
      minimumFractionDigits: minDecimals,
      maximumFractionDigits: maxDecimals,
    }).format(value);
  } catch {
    return value.toFixed(minDecimals);
  }
}

export function formatCurrency(
  amount: number | null | undefined,
  currencyOverride?: string,
  languageOverride?: AccountLanguage,
  showCodeOverride?: boolean
): string {
  const safeValue = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  const currency = safeCurrencyCode(currencyOverride);
  const lang = languageOverride || getActiveLanguage() || runtimeConfig.language;
  const locale = getLocaleForLanguage(lang);
  const showCode =
    typeof showCodeOverride === 'boolean'
      ? showCodeOverride
      : runtimeConfig.showCurrencyCode;

  const zeroDecimal = currency === 'JPY' || currency === 'PYG';
  const decimals = zeroDecimal ? 0 : 2;
  const absFormatted = formatNumberForCurrency(
    Math.abs(safeValue),
    locale,
    decimals,
    decimals
  );
  const prefix = CURRENCY_PREFIX_BY_CODE[currency] ?? `${currency} `;
  const sign = safeValue < 0 ? '-' : '';
  if (showCode) {
    return `${sign}${currency} ${absFormatted}`;
  }
  return `${sign}${prefix}${absFormatted}`;
}

export function formatCurrencyCompact(
  amount: number | null | undefined,
  currencyOverride?: string,
  languageOverride?: AccountLanguage,
  showCodeOverride?: boolean
): string {
  const safeValue = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  const currency = safeCurrencyCode(currencyOverride);
  const lang = languageOverride || getActiveLanguage() || runtimeConfig.language;
  const locale = getLocaleForLanguage(lang);
  const showCode =
    typeof showCodeOverride === 'boolean'
      ? showCodeOverride
      : runtimeConfig.showCurrencyCode;

  const hasDecimals = Math.abs(safeValue % 1) > 0.001;
  const minDecimals = hasDecimals && currency !== 'JPY' && currency !== 'PYG' ? 2 : 0;
  const maxDecimals = currency === 'JPY' || currency === 'PYG' ? 0 : 2;
  const absFormatted = formatNumberForCurrency(
    Math.abs(safeValue),
    locale,
    minDecimals,
    maxDecimals
  );
  const prefix = CURRENCY_PREFIX_BY_CODE[currency] ?? `${currency} `;
  const sign = safeValue < 0 ? '-' : '';
  if (showCode) {
    return `${sign}${currency} ${absFormatted}`;
  }
  return `${sign}${prefix}${absFormatted}`;
}

export function formatCountLabel(
  count: number,
  singular: string,
  plural: string
): string {
  const safeCount = Number.isFinite(count) ? count : 0;
  return `${formatQuantity(safeCount)} ${safeCount === 1 ? singular : plural}`;
}

export function getHourInTimezone(date: Date, timezone?: string): number {
  const tz = timezone?.trim() || runtimeConfig.timezone;
  if (tz) {
    try {
      const part = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hour: 'numeric',
        hourCycle: 'h23',
      })
        .formatToParts(date)
        .find((item) => item.type === 'hour');
      if (part) {
        const parsed = Number(part.value);
        if (Number.isFinite(parsed)) {
          return parsed === 24 ? 0 : parsed;
        }
      }
    } catch {
      // Fallback to local runtime hour below
    }
  }
  return date.getHours();
}

export function getTimeGreeting(date = new Date(), timezone?: string): string {
  const hour = getHourInTimezone(date, timezone);
  if (hour >= 5 && hour < 12) return i18n.t('dashboard.greetingMorning');
  if (hour >= 12 && hour < 19) return i18n.t('dashboard.greetingAfternoon');
  return i18n.t('dashboard.greetingEvening');
}

export function formatBusinessDate(
  date = new Date(),
  timezone?: string,
  language?: AccountLanguage
): string {
  const locale = getLocaleForLanguage(language || getActiveLanguage());
  const tz = timezone || runtimeConfig.timezone;
  // Sentence case: only the first letter is upper-cased, so Spanish reads
  // "Martes, 8 de diciembre de 2026" while German keeps its native nouns.
  const sentenceCase = (value: string) =>
    value ? value.charAt(0).toLocaleUpperCase(locale) + value.slice(1) : value;
  try {
    return sentenceCase(new Intl.DateTimeFormat(locale, {
      timeZone: tz,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date));
  } catch {
    return sentenceCase(new Intl.DateTimeFormat(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date));
  }
}

export function getDateKeyInTimezone(date: Date, timezone?: string): string {
  const tz = timezone || runtimeConfig.timezone;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback below
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatTimeShort(isoDate: string, timezone?: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return '';
  const locale = getLocaleForLanguage(getActiveLanguage());
  const tz = timezone || runtimeConfig.timezone;
  try {
    return parsed.toLocaleTimeString(locale, {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return parsed.toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
    });
  }
}

export function formatRelativeDateTime(
  isoDate: string,
  timezone?: string
): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return '';
  const locale = getLocaleForLanguage(getActiveLanguage());
  const tz = timezone || runtimeConfig.timezone;

  const now = new Date();
  const todayKey = getDateKeyInTimezone(now, tz);
  const yesterdayDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayKey = getDateKeyInTimezone(yesterdayDate, tz);
  const itemKey = getDateKeyInTimezone(parsed, tz);

  let timePart = '';
  try {
    timePart = parsed.toLocaleTimeString(locale, {
      timeZone: tz,
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    timePart = parsed.toLocaleTimeString(locale, {
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  if (itemKey === todayKey) {
    return `${i18n.t('common.today')}, ${timePart}`;
  }
  if (itemKey === yesterdayKey) {
    return `${i18n.t('common.yesterday')}, ${timePart}`;
  }

  let datePart = '';
  try {
    datePart = parsed.toLocaleDateString(locale, {
      timeZone: tz,
      day: 'numeric',
      month: 'short',
    });
  } catch {
    datePart = parsed.toLocaleDateString(locale, {
      day: 'numeric',
      month: 'short',
    });
  }
  return `${datePart}, ${timePart}`;
}

export function formatDurationSeconds(seconds: number | null | undefined): string {
  const safeSeconds =
    typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0
      ? Math.floor(seconds)
      : 0;
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatFileSize(bytes: number | null | undefined): string {
  const safeBytes = typeof bytes === 'number' && Number.isFinite(bytes) && bytes >= 0 ? bytes : 0;
  if (safeBytes < 1024) return `${safeBytes} B`;
  if (safeBytes < 1024 * 1024) return `${Math.round(safeBytes / 1024)} KB`;
  return `${(safeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function safeDisplayText(value: string | null | undefined, fallback = ''): string {
  if (!value || typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}
