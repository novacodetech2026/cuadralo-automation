import { requireSupabase, supabase } from '../lib/supabaseClient';
import { translateSupabaseError } from '../services/supabaseErrors';
import type { AppNotification } from '../types/cuadralo';

export interface NotificationRpcRow {
  id: string;
  business_id: string;
  user_id: string | null;
  type: AppNotification['type'];
  title: string;
  message: string;
  read: boolean;
  read_at: string | null;
  created_at: string;
}

export function mapNotificationRow(row: NotificationRpcRow): AppNotification {
  return {
    id: row.id,
    businessId: row.business_id,
    userId: row.user_id ?? undefined,
    type: row.type,
    title: row.title,
    description: row.message,
    read: Boolean(row.read),
    readAt: row.read_at ?? undefined,
    createdAt: row.created_at,
  };
}

export interface ListNotificationsOptions {
  limit?: number;
  offset?: number;
}

export const notificationRepository = {
  async listByBusiness(
    businessId: string,
    options?: ListNotificationsOptions
  ): Promise<AppNotification[]> {
    const client = requireSupabase();
    const limit = options?.limit ?? 100;
    const offset = options?.offset ?? 0;

    const { data, error } = await client.rpc('get_user_notifications', {
      p_business_id: businessId,
      p_limit: limit,
      p_offset: offset,
    });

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

  async markAllRead(businessId: string): Promise<number> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('mark_all_notifications_read', {
      p_business_id: businessId,
    });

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

  subscribeToBusinessNotifications(
    businessId: string,
    onNotificationsChanged: () => void,
    userId?: string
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
      channel = channel.on(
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
      );
    }

    channel.subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  },
};
