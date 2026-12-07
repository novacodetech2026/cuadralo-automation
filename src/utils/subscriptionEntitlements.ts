import type {
  BusinessEntitlements,
  SubscriptionFeatureKey,
  SubscriptionResourceUsage,
} from '../types/cuadralo';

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
 * Determine if a business has active access to a specific feature based on backend entitlements.
 */
export function hasFeatureEntitlement(
  entitlements: BusinessEntitlements | null | undefined,
  featureKey: SubscriptionFeatureKey
): boolean {
  if (!entitlements) return true; // Avoid blocking UI while initial load or pre-migration state resolves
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
  if (!entitlements) return true;
  if (entitlements.isLegacyMigration) {
    return featureKey !== 'priority_support';
  }
  const spec = entitlements.features?.[featureKey];
  return Boolean(spec?.planEnabled ?? spec?.enabled);
}

/**
 * Returns usage ratio in [0, 100] ONLY for finite-limit resources.
 * Never returns a percentage for unlimited resources (per S02 UX rules).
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
 * Returns warning severity for a bounded resource usage meter.
 */
export function getUsageTone(
  usage: SubscriptionResourceUsage | null | undefined
): 'unlimited' | 'normal' | 'warning' | 'danger' {
  if (!usage || usage.unlimited || usage.limit === null || usage.limit <= 0) {
    return 'unlimited';
  }
  if (usage.overLimit || usage.used >= usage.limit) {
    return 'danger';
  }
  if (usage.used / usage.limit >= 0.8) {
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
  if (!entitlements) return false;
  if (entitlements.isLegacyMigration) return false;
  return Boolean(entitlements.isReadOnly || !entitlements.isWriteAllowed);
}
