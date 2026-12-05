import { AlertTriangle, Bell, CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AppHeader, EmptyState, SecondaryButton } from '../components/ui';
import { useCuadralo } from '../store/CuadraloContext';
import type { AppNotification } from '../types/cuadralo';
import { formatTimeShort, getDateKeyInTimezone } from '../utils/format';
import { addDaysToDateKey } from '../utils/reports';

type DayGroupKey = 'today' | 'yesterday' | 'earlier';

function getDayGroup(isoDate: string, timezone?: string): DayGroupKey {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return 'earlier';

  const now = new Date();
  const todayKey = getDateKeyInTimezone(now, timezone);
  const yesterdayKey = addDaysToDateKey(todayKey, -1);
  const itemKey = getDateKeyInTimezone(date, timezone);

  if (itemKey === todayKey) return 'today';
  if (itemKey === yesterdayKey) return 'yesterday';
  return 'earlier';
}

export function NotificationsScreen() {
  const { t } = useTranslation();
  const {
    notifications,
    unreadNotificationsCount,
    currentBusiness,
    markNotificationRead,
    markAllNotificationsRead,
    navigateTo,
  } = useCuadralo();

  const timezone = currentBusiness?.timezone;

  const grouped: Record<DayGroupKey, AppNotification[]> = {
    today: [],
    yesterday: [],
    earlier: [],
  };

  for (const item of notifications) {
    grouped[getDayGroup(item.createdAt, timezone)].push(item);
  }

  const groupDefs: Array<{ key: DayGroupKey; label: string }> = [
    { key: 'today', label: t('common.today') },
    { key: 'yesterday', label: t('common.yesterday') },
    { key: 'earlier', label: t('dashboard.recentActivityTitle') },
  ];

  const hasUnread =
    unreadNotificationsCount > 0 || notifications.some((n) => !n.read);

  return (
    <div className="mx-auto w-full max-w-[760px] px-5 md:px-8">
      <AppHeader
        title={t('notifications.title')}
        subtitle={t('notifications.subtitle')}
        onBack={() => navigateTo('inicio')}
        backLabel={t('common.back')}
        rightSlot={
          hasUnread ? (
            <SecondaryButton
              onClick={() => void markAllNotificationsRead().catch(() => undefined)}
              className="min-h-[38px] px-3 text-[13px]"
            >
              {t('notifications.markAllRead')}
            </SecondaryButton>
          ) : undefined
        }
      />

      {notifications.length === 0 ? (
        <div className="mx-auto max-w-[500px]">
          <EmptyState
            icon={<Bell className="h-5 w-5" />}
            title={t('notifications.emptyTitle')}
            description={t('notifications.emptyDesc')}
            action={
              <SecondaryButton onClick={() => navigateTo('inicio')}>
                {t('pos.backHomeBtn')}
              </SecondaryButton>
            }
          />
        </div>
      ) : (
        <div className="space-y-6">
          {groupDefs.map((group) => {
            const list = grouped[group.key];
            if (list.length === 0) return null;

            return (
              <section key={group.key} aria-label={group.label}>
                <h2 className="mb-2.5 text-[13px] font-semibold uppercase tracking-[0.04em] text-[#667085]">
                  {group.label}
                </h2>
                <div className="overflow-hidden rounded-[16px] border border-[#E7E9ED] bg-white divide-y divide-[#F0F2F5]">
                  {list.map((notification) => {
                    const isWarning =
                      notification.type === 'low_stock' ||
                      notification.type === 'out_of_stock';
                    const isUnread = !notification.read;
                    return (
                      <div
                        key={notification.id}
                        role={isUnread ? 'button' : undefined}
                        tabIndex={isUnread ? 0 : undefined}
                        onClick={
                          isUnread
                            ? () =>
                                void markNotificationRead(notification.id).catch(
                                  () => undefined
                                )
                            : undefined
                        }
                        onKeyDown={
                          isUnread
                            ? (event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  void markNotificationRead(notification.id).catch(
                                    () => undefined
                                  );
                                }
                              }
                            : undefined
                        }
                        className={`flex items-start gap-3 px-4 py-3.5 transition-colors ${
                          isUnread
                            ? 'bg-[#2F80ED]/[0.04] hover:bg-[#2F80ED]/[0.07] cursor-pointer'
                            : 'bg-white'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${
                            isWarning
                              ? 'bg-[#F5A524]/15 text-[#A86804]'
                              : 'bg-[#16A36A]/10 text-[#16A36A]'
                          }`}
                          aria-hidden="true"
                        >
                          {isWarning ? (
                            <AlertTriangle className="h-4 w-4" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              {isUnread && (
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full bg-[#2F80ED]"
                                  aria-hidden="true"
                                />
                              )}
                              <p
                                className={`truncate text-[15px] text-[#17191C] ${
                                  isUnread ? 'font-semibold' : 'font-medium'
                                }`}
                              >
                                {notification.title}
                              </p>
                            </div>
                            <span className="shrink-0 text-[12px] text-[#667085] tabular-nums">
                              {formatTimeShort(notification.createdAt, timezone)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[13px] leading-relaxed text-[#667085]">
                            {notification.description}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
