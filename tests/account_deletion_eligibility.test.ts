import { describe, expect, test } from 'bun:test';
import { normalizeAccountDeletionEligibility } from '../src/utils/accountDeletion';

describe('normalizeAccountDeletionEligibility', () => {
  test('detects a business with exactly one other member from the SQL RPC shape', () => {
    expect(normalizeAccountDeletionEligibility({
      canDelete: false,
      blockingBusinesses: [{
        id: 'business-1',
        name: 'Mi comercio',
        otherMembersCount: 1,
      }],
    })).toEqual({
      canDelete: false,
      blockedBusinesses: [{
        businessId: 'business-1',
        businessName: 'Mi comercio',
        otherMembersCount: 1,
      }],
    });
  });

  test('continues to accept the previous frontend response shape', () => {
    expect(normalizeAccountDeletionEligibility({
      canDelete: false,
      blockedBusinesses: [{
        businessId: 'business-2',
        businessName: 'Tienda',
        otherMembersCount: 2,
      }],
    }).blockedBusinesses[0]).toEqual({
      businessId: 'business-2',
      businessName: 'Tienda',
      otherMembersCount: 2,
    });
  });

  test('fails closed when the eligibility response is missing or malformed', () => {
    expect(normalizeAccountDeletionEligibility(null)).toEqual({
      canDelete: false,
      blockedBusinesses: [],
    });
    expect(normalizeAccountDeletionEligibility({})).toEqual({
      canDelete: false,
      blockedBusinesses: [],
    });
  });

  test('allows deletion only when the RPC explicitly returns canDelete true', () => {
    expect(normalizeAccountDeletionEligibility({
      canDelete: true,
      blockingBusinesses: [],
    })).toEqual({
      canDelete: true,
      blockedBusinesses: [],
    });
  });
});
