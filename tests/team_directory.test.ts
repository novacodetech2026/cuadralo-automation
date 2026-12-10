import { describe, expect, test } from 'bun:test';
import { normalizeTeamDirectoryResponse } from '../src/utils/teamDirectory';

describe('normalizeTeamDirectoryResponse', () => {
  test('reads members from the JSON object returned by list_business_team', () => {
    expect(normalizeTeamDirectoryResponse({
      members: [
        {
          id: 'membership-owner',
          businessId: 'business-1',
          userId: 'user-owner',
          role: 'owner',
          displayName: 'Business Owner',
          email: 'owner@example.com',
          avatarUrl: null,
          createdAt: '2026-12-01T00:00:00Z',
        },
        {
          id: 'membership-employee',
          businessId: 'business-1',
          userId: 'user-employee',
          role: 'employee',
          displayName: '',
          email: 'employee@example.com',
          avatarUrl: null,
          createdAt: '2026-12-02T00:00:00Z',
        },
      ],
      invitations: [],
    })).toEqual([
      {
        id: 'membership-owner',
        businessId: 'business-1',
        userId: 'user-owner',
        role: 'owner',
        displayName: 'Business Owner',
        email: 'owner@example.com',
        avatarUrl: undefined,
        createdAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 'membership-employee',
        businessId: 'business-1',
        userId: 'user-employee',
        role: 'employee',
        displayName: 'employee@example.com',
        email: 'employee@example.com',
        avatarUrl: undefined,
        createdAt: '2026-12-02T00:00:00Z',
      },
    ]);
  });

  test('accepts a legacy flat array response', () => {
    expect(normalizeTeamDirectoryResponse([{
      membership_id: 'membership-1',
      business_id: 'business-1',
      user_id: 'user-1',
      role: 'employee',
      display_name: 'Employee',
      email: 'employee@example.com',
      avatar_url: null,
      created_at: '2026-12-02T00:00:00Z',
    }])).toHaveLength(1);
  });

  test('ignores malformed rows instead of rendering undefined members', () => {
    expect(normalizeTeamDirectoryResponse({
      members: [{ role: 'employee' }, null],
    })).toEqual([]);
    expect(normalizeTeamDirectoryResponse(null)).toEqual([]);
  });
});
