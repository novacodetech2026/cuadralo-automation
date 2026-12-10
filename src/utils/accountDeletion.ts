import type { AccountDeletionEligibility } from '../types/cuadralo';

interface RawBlockedBusiness {
  businessId?: string;
  businessName?: string;
  id?: string;
  name?: string;
  otherMembersCount?: number;
}

interface RawEligibility {
  canDelete?: boolean;
  blockedBusinesses?: RawBlockedBusiness[];
  blockingBusinesses?: RawBlockedBusiness[];
}

/**
 * Normalize the SQL RPC response for the account deletion screen.
 * Unknown/missing responses are deliberately ineligible (fail closed).
 */
export function normalizeAccountDeletionEligibility(
  value: unknown
): AccountDeletionEligibility {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { canDelete: false, blockedBusinesses: [] };
  }

  const payload = value as RawEligibility;
  const rows = payload.blockedBusinesses ?? payload.blockingBusinesses ?? [];

  return {
    canDelete: payload.canDelete === true,
    blockedBusinesses: rows.map((row) => ({
      businessId: row.businessId ?? row.id ?? '',
      businessName: row.businessName ?? row.name ?? '—',
      otherMembersCount: Number(row.otherMembersCount ?? 0),
    })),
  };
}
