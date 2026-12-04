import { requireSupabase, supabase } from '../lib/supabaseClient';
import { translateSupabaseError } from '../services/supabaseErrors';
import type { AppNotification } from '../types/cuadralo';

interface NotificationRow {
  id: string;
  business_id: string;
  user_id: string | null;
  type: AppNotification['type'];
  title: string;
  message: string;
  read: boolean;
  created_at: string;
}

function mapNotificationRow(row: NotificationRow): AppNotification {
  return {
    id: row.id,
    businessId: row.business_id,
    userId: row.user_id ?? undefined,
    type: row.type,
    title: row.title,
    description: row.message,
    read: row.read,
    createdAt: row.created_at,
  };
}

export const notificationRepository = {
  async listByBusiness(businessId: string): Promise<AppNotification[]> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('notifications')
      .select('id, business_id, user_id, type, title, message, read, created_at')
      .eq('business_id', businessId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos cargar las notificaciones.')
      );
    }

    return ((data ?? []) as NotificationRow[]).map(mapNotificationRow);
  },

  async markAllRead(businessId: string): Promise<void> {
    const client = requireSupabase();
    const { error } = await client
      .from('notifications')
      .update({ read: true })
      .eq('business_id', businessId)
      .eq('read', false);

    if (error) {
      throw new Error(
        translateSupabaseError(
          error,
          'No pudimos marcar las notificaciones como leídas.'
        )
      );
    }
  },

  subscribeToBusinessNotifications(
    businessId: string,
    onNotificationsChanged: () => void
  ): () => void {
    if (!supabase) return () => undefined;

    const channel = supabase
      .channel(`notifications:${businessId}`)
      .on(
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
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  },
};
