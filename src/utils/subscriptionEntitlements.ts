import type {
  BusinessEntitlements,
  SubscriptionFeatureKey,
  SubscriptionResourceUsage,
} from '../types/cuadralo';

export type SubscriptionUsageTone =
  | 'unlimited'
  | 'normal'
  | 'warning'
  | 'near_limit'
  | 'danger';

export interface TrialProgressSnapshot {
  totalDays: number;
  elapsedDays: number;
  daysRemaining: number;
  percentElapsed: number;
}

/**
 * Format an integer USD cent value cleanly for billing display (independent of business currency).
 * Example: 999 -> "$9.99", 9590 -> "$95.90".
 */
export function formatUsdCents(cents: number, locale = 'en-US'): string {
  const safeCents = Number.isFinite(cents) ? cents : 0;
  const dollars = safeCents / 100;
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: 'USD',
      currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(dollars);
  } catch {
    return `$${dollars.toFixed(2)}`;
  }
}

/**
 * Calculate annual price in cents using the commercial rule: round(monthly * 12 * (1 - discount/100)).
 */
export function computeAnnualPriceCents(
  monthlyPriceCents: number,
  discountPercentage = 20
): number {
  const yearly = monthlyPriceCents * 12;
  const discounted = yearly * (1 - discountPercentage / 100);
  return Math.round(discounted);
}

/**
 * Calculate monthly equivalent in cents from an annual price in cents.
 */
export function computeAnnualMonthlyEquivalentCents(annualPriceCents: number): number {
  return Math.round(annualPriceCents / 12);
}

/**
 * Calculate annual savings in cents directly from backend monthly and annual prices.
 * Starter: 999*12 - 9590 = 2398 ($23.98)
 * Pro:     1999*12 - 19190 = 4798 ($47.98)
 * Business: 3999*12 - 38390 = 9598 ($95.98)
 */
export function computeAnnualSavingsCents(
  monthlyPriceCents: number,
  annualPriceCents: number
): number {
  if (!Number.isFinite(monthlyPriceCents) || !Number.isFinite(annualPriceCents)) {
    return 0;
  }
  return Math.max(0, Math.round(monthlyPriceCents * 12 - annualPriceCents));
}

/**
 * Compute bounded progress metrics for a trial window.
 */
export function computeTrialProgress(
  trialStartedAt: string | null | undefined,
  trialEndsAt: string | null | undefined,
  fallbackTotalDays = 7,
  nowMs: number = Date.now()
): TrialProgressSnapshot {
  const dayMs = 86_400_000;
  const startMs = trialStartedAt ? new Date(trialStartedAt).getTime() : NaN;
  const endMs = trialEndsAt ? new Date(trialEndsAt).getTime() : NaN;

  if (Number.isNaN(endMs)) {
    const safeTotal = Math.max(1, fallbackTotalDays);
    return {
      totalDays: safeTotal,
      elapsedDays: 0,
      daysRemaining: safeTotal,
      percentElapsed: 0,
    };
  }

  const effectiveStartMs = Number.isNaN(startMs)
    ? endMs - Math.max(1, fallbackTotalDays) * dayMs
    : startMs;
  const totalMs = Math.max(dayMs, endMs - effectiveStartMs);
  const totalDays = Math.max(1, Math.round(totalMs / dayMs));
  const remainingMs = Math.max(0, endMs - nowMs);
  const daysRemaining =
    remainingMs <= 0 ? 0 : Math.min(totalDays, Math.ceil(remainingMs / dayMs));
  const elapsedMs = Math.min(totalMs, Math.max(0, nowMs - effectiveStartMs));
  const percentElapsed = Math.min(
    100,
    Math.max(0, Math.round((elapsedMs / totalMs) * 100))
  );
  const elapsedDays = Math.max(0, totalDays - daysRemaining);

  return {
    totalDays,
    elapsedDays,
    daysRemaining,
    percentElapsed,
  };
}

/**
 * Format an ISO date cleanly using the user's locale without inventing dates when null.
 */
export function formatSubscriptionDate(
  iso: string | null | undefined,
  locale = 'es-DO'
): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
    }).format(parsed);
  } catch {
    return parsed.toISOString().slice(0, 10);
  }
}

/**
 * Validates that an RPC payload actually represents a BusinessEntitlements object
 * (and not an empty array `[]` or partial/malformed payload).
 */
export function isValidBusinessEntitlements(
  value: unknown
): value is BusinessEntitlements {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.businessId === 'string' &&
    typeof record.isWriteAllowed === 'boolean' &&
    typeof record.isReadOnly === 'boolean'
  );
}

/**
 * Determine if a business has active access to a specific feature based on backend entitlements.
 */
export function hasFeatureEntitlement(
  entitlements: BusinessEntitlements | null | undefined,
  featureKey: SubscriptionFeatureKey
): boolean {
  if (!isValidBusinessEntitlements(entitlements)) return true; // Avoid blocking UI while initial load or pre-migration state resolves
  if (entitlements.isLegacyMigration) {
    return featureKey !== 'priority_support';
  }
  if (!entitlements.isWriteAllowed) {
    return false;
  }
  const spec = entitlements.features?.[featureKey];
  return Boolean(spec?.enabled);
}

/**
 * Returns true if the feature is included in the plan definition (even when expired),
 * useful for distinguishing "plan upgrade needed" vs "trial expired".
 */
export function isFeatureInPlan(
  entitlements: BusinessEntitlements | null | undefined,
  featureKey: SubscriptionFeatureKey
): boolean {
  if (!isValidBusinessEntitlements(entitlements)) return true;
  if (entitlements.isLegacyMigration) {
    return featureKey !== 'priority_support';
  }
  const spec = entitlements.features?.[featureKey];
  return Boolean(spec?.planEnabled ?? spec?.enabled);
}

/**
 * Returns usage ratio in [0, 100] ONLY for finite-limit resources.
 * Never returns a percentage for unlimited resources (per S02/S03 UX rules).
 */
export function getUsagePercentage(
  usage: SubscriptionResourceUsage | null | undefined
): number | null {
  if (!usage || usage.unlimited || usage.limit === null || usage.limit <= 0) {
    return null;
  }
  return Math.min(100, Math.max(0, Math.round((usage.used / usage.limit) * 100)));
}

/**
 * Returns 4-tier warning severity for a bounded resource usage meter (S03.03):
 * - unlimited: no limit
 * - normal: < 80%
 * - warning: 80% - 94.99%
 * - near_limit: 95% - 99.99%
 * - danger: >= 100% or overLimit
 */
export function getUsageTone(
  usage: SubscriptionResourceUsage | null | undefined
): SubscriptionUsageTone {
  if (!usage || usage.unlimited || usage.limit === null || usage.limit <= 0) {
    return 'unlimited';
  }
  if (usage.overLimit || usage.used >= usage.limit) {
    return 'danger';
  }
  const ratio = usage.used / usage.limit;
  if (ratio >= 0.95) {
    return 'near_limit';
  }
  if (ratio >= 0.8) {
    return 'warning';
  }
  return 'normal';
}

/**
 * Returns true if the business is currently in expired/inactive read-only mode.
 */
export function isReadOnlySubscription(
  entitlements: BusinessEntitlements | null | undefined
): boolean {
  if (!isValidBusinessEntitlements(entitlements)) return false;
  if (entitlements.isLegacyMigration) return false;
  return Boolean(entitlements.isReadOnly || !entitlements.isWriteAllowed);
}
