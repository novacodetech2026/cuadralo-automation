import type { BusinessRole, TeamMemberRecord } from '../types/cuadralo';

type RawMember = {
  id?: string;
  membership_id?: string;
  businessId?: string;
  business_id?: string;
  userId?: string;
  user_id?: string;
  role?: BusinessRole;
  displayName?: string | null;
  display_name?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
  avatar_url?: string | null;
  createdAt?: string;
  created_at?: string;
};

type RawTeamResponse = {
  members?: unknown[] | null;
};

/**
 * list_business_team returns a JSON object: { members: [...], invitations: [...] }.
 * Older deployments/tests may return a flat array, so accept both contracts.
 */
export function normalizeTeamDirectoryResponse(value: unknown): TeamMemberRecord[] {
  if (Array.isArray(value)) {
    return value.filter(isRawMember).map(normalizeMember).filter(isCompleteMember);
  }

  if (!value || typeof value !== 'object') return [];
  const members = (value as RawTeamResponse).members;
  if (!Array.isArray(members)) return [];

  return members.filter(isRawMember).map(normalizeMember).filter(isCompleteMember);
}

function isRawMember(value: unknown): value is RawMember {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function normalizeMember(row: RawMember): TeamMemberRecord {
  const email = row.email ?? '';
  const providedName = row.displayName ?? row.display_name;
  // When the profile has no employee name, show the complete email address.
  const displayName =
    typeof providedName === 'string' && providedName.trim()
      ? providedName.trim()
      : email;

  return {
    id: row.id ?? row.membership_id ?? '',
    businessId: row.businessId ?? row.business_id ?? '',
    userId: row.userId ?? row.user_id ?? '',
    role: row.role ?? 'employee',
    displayName,
    email,
    avatarUrl: row.avatarUrl ?? row.avatar_url ?? undefined,
    createdAt: row.createdAt ?? row.created_at ?? '',
  };
}

function isCompleteMember(member: TeamMemberRecord): boolean {
  return Boolean(member.id && member.businessId && member.userId);
}
