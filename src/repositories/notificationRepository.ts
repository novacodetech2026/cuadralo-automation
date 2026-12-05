import { requireSupabase, supabase } from '../lib/supabaseClient';
import { translateSupabaseError } from '../services/supabaseErrors';
import type {
  AppNotification,
  BusinessRole,
  NotificationAudience,
  NotificationCategory,
  NotificationEntityType,
  NotificationEventType,
  NotificationPreferences,
  UpdateNotificationPreferencesInput,
} from '../types/cuadralo';

export interface NotificationRpcRow {
  id: string;
  business_id: string;
  user_id: string | null;
  type: NotificationEventType;
  category?: NotificationCategory | null;
  event_key?: string | null;
  audience?: NotificationAudience | null;
  entity_type?: NotificationEntityType | null;
  entity_id?: string | null;
  is_mandatory?: boolean | null;
  metadata?: Record<string, unknown> | null;
  title: string;
  message: string;
  read: boolean;
  read_at: string | null;
  created_at: string;
}

export function inferNotificationCategory(
  type: NotificationEventType | string
): NotificationCategory {
  switch (type) {
    case 'low_stock':
    case 'out_of_stock':
    case 'inventory_adjusted':
    case 'inventory_import_completed':
    case 'inventory_import_failed':
      return 'inventory';
    case 'sale_completed':
    case 'sale_voided':
    case 'sale_updated':
      return 'sales';
    case 'expense_created':
    case 'expense_updated':
    case 'expense_deleted':
      return 'finances';
    case 'team_member_joined':
    case 'team_role_changed':
    case 'team_member_removed':
      return 'team';
    case 'subscription_renewal_upcoming':
    case 'subscription_payment_failed':
    case 'subscription_plan_changed':
    case 'subscription_expired':
      return 'subscription';
    default:
      return 'security';
  }
}

export function getAllowedNotificationCategoriesForRole(
  role: BusinessRole
): NotificationCategory[] {
  if (role === 'owner') {
    return ['inventory', 'sales', 'finances', 'team', 'security', 'subscription'];
  }
  if (role === 'admin') {
    return ['inventory', 'sales', 'finances', 'team', 'security'];
  }
  return ['inventory', 'sales', 'team', 'security'];
}

export function buildDefaultNotificationPreferences(
  businessId: string,
  role: BusinessRole
): NotificationPreferences {
  const allowedCategories = getAllowedNotificationCategoriesForRole(role);
  return {
    businessId,
    role,
    inventory: true,
    sales: true,
    finances: role === 'owner' || role === 'admin',
    team: true,
    security: true,
    subscription: role === 'owner',
    mandatorySecurity: true,
    allowedCategories,
    updatedAt: null,
  };
}

export function mapNotificationRow(row: NotificationRpcRow): AppNotification {
  return {
    id: row.id,
    businessId: row.business_id,
    userId: row.user_id ?? undefined,
    type: row.type,
    category: row.category ?? inferNotificationCategory(row.type),
    eventKey: row.event_key ?? row.type,
    audience: row.audience ?? undefined,
    entityType: row.entity_type ?? undefined,
    entityId: row.entity_id ?? undefined,
    isMandatory: Boolean(row.is_mandatory ?? false),
    metadata:
      row.metadata && typeof row.metadata === 'object' ? row.metadata : undefined,
    title: row.title,
    description: row.message,
    read: Boolean(row.read),
    readAt: row.read_at ?? undefined,
    createdAt: row.created_at,
  };
}

function mapPreferencesPayload(
  raw: Record<string, unknown> | null | undefined,
  fallbackBusinessId: string,
  fallbackRole: BusinessRole
): NotificationPreferences {
  const defaults = buildDefaultNotificationPreferences(
    fallbackBusinessId,
    fallbackRole
  );
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }

  const role =
    raw.role === 'owner' || raw.role === 'admin' || raw.role === 'employee'
      ? raw.role
      : fallbackRole;
  const allowedFromServer = Array.isArray(raw.allowedCategories)
    ? (raw.allowedCategories.filter((c): c is NotificationCategory =>
        [
          'inventory',
          'sales',
          'finances',
          'team',
          'security',
          'subscription',
        ].includes(String(c))
      ) as NotificationCategory[])
    : getAllowedNotificationCategoriesForRole(role);

  return {
    businessId:
      typeof raw.businessId === 'string' ? raw.businessId : fallbackBusinessId,
    role,
    inventory:
      typeof raw.inventory === 'boolean' ? raw.inventory : defaults.inventory,
    sales: typeof raw.sales === 'boolean' ? raw.sales : defaults.sales,
    finances:
      role === 'employee'
        ? false
        : typeof raw.finances === 'boolean'
          ? raw.finances
          : defaults.finances,
    team: typeof raw.team === 'boolean' ? raw.team : defaults.team,
    security:
      typeof raw.security === 'boolean' ? raw.security : defaults.security,
    subscription:
      role !== 'owner'
        ? false
        : typeof raw.subscription === 'boolean'
          ? raw.subscription
          : defaults.subscription,
    mandatorySecurity: true,
    allowedCategories:
      allowedFromServer.length > 0
        ? allowedFromServer
        : getAllowedNotificationCategoriesForRole(role),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  };
}

export interface ListNotificationsOptions {
  limit?: number;
  offset?: number;
  category?: NotificationCategory | null;
  unreadOnly?: boolean;
}

export const notificationRepository = {
  async listByBusiness(
    businessId: string,
    options?: ListNotificationsOptions
  ): Promise<AppNotification[]> {
    const client = requireSupabase();
    const limit = options?.limit ?? 50;
    const offset = options?.offset ?? 0;

    const params: Record<string, unknown> = {
      p_business_id: businessId,
      p_limit: limit,
      p_offset: offset,
    };
    if (options?.category) {
      params.p_category = options.category;
    }
    if (options?.unreadOnly) {
      params.p_unread_only = true;
    }

    const { data, error } = await client.rpc('get_user_notifications', params);

    if (error) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos cargar las notificaciones.')
      );
    }

    return ((data ?? []) as NotificationRpcRow[]).map(mapNotificationRow);
  },

  async getUnreadCount(businessId: string): Promise<number> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('get_unread_notifications_count', {
      p_business_id: businessId,
    });

    if (error) {
      throw new Error(
        translateSupabaseError(
          error,
          'No pudimos consultar el contador de notificaciones.'
        )
      );
    }

    const parsed = Number(data ?? 0);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  },

  async markRead(businessId: string, notificationId: string): Promise<boolean> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('mark_notification_read', {
      p_business_id: businessId,
      p_notification_id: notificationId,
    });

    if (error) {
      throw new Error(
        translateSupabaseError(
          error,
          'No pudimos marcar la notificación como leída.'
        )
      );
    }

    return Boolean(data ?? true);
  },

  async markAllRead(
    businessId: string,
    category?: NotificationCategory | null
  ): Promise<number> {
    const client = requireSupabase();
    const params: Record<string, unknown> = {
      p_business_id: businessId,
    };
    if (category) {
      params.p_category = category;
    }

    const { data, error } = await client.rpc('mark_all_notifications_read', params);

    if (error) {
      throw new Error(
        translateSupabaseError(
          error,
          'No pudimos marcar las notificaciones como leídas.'
        )
      );
    }

    const parsed = Number(data ?? 0);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  },

  async getPreferences(
    businessId: string,
    fallbackRole: BusinessRole = 'employee'
  ): Promise<NotificationPreferences> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('get_notification_preferences', {
      p_business_id: businessId,
    });

    if (error) {
      throw new Error(
        translateSupabaseError(
          error,
          'No pudimos cargar las preferencias de notificaciones.'
        )
      );
    }

    return mapPreferencesPayload(
      data as Record<string, unknown> | null,
      businessId,
      fallbackRole
    );
  },

  async savePreferences(
    businessId: string,
    input: UpdateNotificationPreferencesInput,
    fallbackRole: BusinessRole = 'employee'
  ): Promise<NotificationPreferences> {
    const client = requireSupabase();
    const { data, error } = await client.rpc(
      'upsert_notification_preferences',
      {
        p_business_id: businessId,
        p_inventory: input.inventory,
        p_sales: input.sales,
        p_finances: input.finances,
        p_team: input.team,
        p_security: input.security,
        p_subscription: input.subscription,
      }
    );

    if (error) {
      throw new Error(
        translateSupabaseError(
          error,
          'No pudimos guardar las preferencias de notificaciones.'
        )
      );
    }

    return mapPreferencesPayload(
      data as Record<string, unknown> | null,
      businessId,
      fallbackRole
    );
  },

  async recordPasswordChanged(businessId: string): Promise<boolean> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('record_own_password_changed', {
      p_business_id: businessId,
    });
    if (error) {
      return false;
    }
    return Boolean(data ?? true);
  },

  async recordInventoryImportFailure(
    businessId: string,
    jobId?: string | null,
    reason?: string | null
  ): Promise<boolean> {
    const client = requireSupabase();
    const { data, error } = await client.rpc(
      'record_inventory_import_failure',
      {
        p_business_id: businessId,
        p_job_id: jobId ?? null,
        p_reason: reason ?? null,
      }
    );
    if (error) {
      return false;
    }
    return Boolean(data ?? true);
  },

  subscribeToBusinessNotifications(
    businessId: string,
    onNotificationsChanged: () => void,
    userId?: string,
    onPreferencesChanged?: () => void
  ): () => void {
    if (!supabase) return () => undefined;

    const channelName = userId
      ? `notifications:${businessId}:${userId}`
      : `notifications:${businessId}`;

    let channel = supabase.channel(channelName).on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `business_id=eq.${businessId}`,
      },
      () => {
        onNotificationsChanged();
      }
    );

    if (userId) {
      channel = channel
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'notification_reads',
            filter: `user_id=eq.${userId}`,
          },
          () => {
            onNotificationsChanged();
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'notification_preferences',
            filter: `user_id=eq.${userId}`,
          },
          () => {
            onPreferencesChanged?.();
            onNotificationsChanged();
          }
        );
    }

    channel.subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  },
};
