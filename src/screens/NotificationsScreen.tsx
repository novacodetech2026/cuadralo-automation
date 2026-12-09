import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  ChevronRight,
  CreditCard,
  Loader2,
  Package,
  Receipt,
  RefreshCw,
  ShieldAlert,
  ShoppingBag,
  SlidersHorizontal,
  Upload,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppHeader, EmptyState, SecondaryButton } from '../components/ui';
import { getAllowedNotificationCategoriesForRole } from '../repositories/notificationRepository';
import { useCuadralo } from '../store/CuadraloContext';
import type {
  AppNotification,
  NotificationCategory,
} from '../types/cuadralo';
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

function getNotificationVisual(notification: AppNotification) {
  switch (notification.type) {
    case 'out_of_stock':
    case 'inventory_import_failed':
      return {
        icon: AlertTriangle,
        toneCls: 'bg-danger/10 text-danger-text',
      };
    case 'low_stock':
      return {
        icon: AlertTriangle,
        toneCls: 'bg-warning/15 text-warning-text',
      };
    case 'inventory_import_completed':
      return {
        icon: Upload,
        toneCls: 'bg-success/10 text-success',
      };
    case 'inventory_adjusted':
      return {
        icon: Package,
        toneCls: 'bg-surface-hover text-text-secondary',
      };
    case 'sale_completed':
      return {
        icon: ShoppingBag,
        toneCls: 'bg-success/10 text-success',
      };
    case 'sale_voided':
      return {
        icon: ShoppingBag,
        toneCls: 'bg-danger/10 text-danger-text',
      };
    case 'sale_updated':
      return {
        icon: ShoppingBag,
        toneCls: 'bg-surface-hover text-text-secondary',
      };
    case 'expense_created':
    case 'expense_updated':
    case 'expense_deleted':
      return {
        icon: Receipt,
        toneCls:
          notification.type === 'expense_deleted'
            ? 'bg-danger/10 text-danger-text'
            : 'bg-surface-hover text-text-secondary',
      };
    case 'team_member_joined':
    case 'team_role_changed':
    case 'team_member_removed':
      return {
        icon: Users,
        toneCls:
          notification.type === 'team_member_removed'
            ? 'bg-warning/15 text-warning-text'
            : 'bg-surface-hover text-text-secondary',
      };
    case 'security_pin_changed':
    case 'security_password_changed':
    case 'security_critical_role_change':
    case 'system':
      return {
        icon: ShieldAlert,
        toneCls: notification.isMandatory
          ? 'bg-primary/10 text-primary-text'
          : 'bg-surface-hover text-text-secondary',
      };
    case 'subscription_renewal_upcoming':
    case 'subscription_payment_failed':
    case 'subscription_plan_changed':
    case 'subscription_expired':
      return {
        icon: CreditCard,
        toneCls:
          notification.type === 'subscription_payment_failed' ||
          notification.type === 'subscription_expired'
            ? 'bg-danger/10 text-danger-text'
            : 'bg-surface-hover text-text-secondary',
      };
    default:
      return {
        icon: Bell,
        toneCls: 'bg-surface-hover text-text-secondary',
      };
  }
}

export function NotificationsScreen() {
  const { t } = useTranslation();
  const {
    notifications,
    unreadNotificationsCount,
    isNotificationsLoading,
    notificationsError,
    notificationsHasMore,
    notificationPreferences,
    businessMembership,
    currentBusiness,
    fetchNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    openNotificationTarget,
    openProfileSection,
    navigateTo,
  } = useCuadralo();

  const [selectedCategory, setSelectedCategory] =
    useState<NotificationCategory | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);

  const timezone = currentBusiness?.timezone;
  const role = businessMembership?.role ?? 'employee';

  const allowedCategories = useMemo<NotificationCategory[]>(() => {
    if (notificationPreferences?.allowedCategories?.length) {
      return notificationPreferences.allowedCategories;
    }
    return getAllowedNotificationCategoriesForRole(role);
  }, [notificationPreferences?.allowedCategories, role]);

  // Reset category filter if role changes and selected category is no longer authorized
  useEffect(() => {
    if (selectedCategory && !allowedCategories.includes(selectedCategory)) {
      setSelectedCategory(null);
    }
  }, [allowedCategories, selectedCategory]);

  // Load filtered notifications from server whenever filters or business change
  useEffect(() => {
    if (!currentBusiness?.id) return;
    void fetchNotifications({
      category: selectedCategory,
      unreadOnly,
      append: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentBusiness?.id, selectedCategory, unreadOnly]);

  const grouped = useMemo(() => {
    const buckets: Record<DayGroupKey, AppNotification[]> = {
      today: [],
      yesterday: [],
      earlier: [],
    };
    for (const item of notifications) {
      buckets[getDayGroup(item.createdAt, timezone)].push(item);
    }
    return buckets;
  }, [notifications, timezone]);

  const groupDefs: Array<{ key: DayGroupKey; label: string }> = [
    { key: 'today', label: t('common.today') },
    { key: 'yesterday', label: t('common.yesterday') },
    { key: 'earlier', label: t('notifications.groupEarlier') },
  ];

  const hasActiveFilter = selectedCategory !== null || unreadOnly;
  const hasUnread =
    unreadNotificationsCount > 0 || notifications.some((n) => !n.read);

  const subtitleText =
    unreadNotificationsCount > 0
      ? t('notifications.unreadSummary', { count: unreadNotificationsCount })
      : t('notifications.allCaughtUp');

  async function handleMarkAllRead() {
    setIsMarkingAll(true);
    try {
      await markAllNotificationsRead(selectedCategory);
    } catch {
      // Keep current state cleanly
    } finally {
      setIsMarkingAll(false);
    }
  }

  async function handleMarkSingleRead(notificationId: string) {
    setMarkingId(notificationId);
    try {
      await markNotificationRead(notificationId);
    } catch {
      // Keep current state cleanly
    } finally {
      setMarkingId((prev) => (prev === notificationId ? null : prev));
    }
  }

  return (
    <div className="mx-auto w-full max-w-[820px] px-4 pb-12 sm:px-5 md:px-8">
      <AppHeader
        title={t('notifications.title')}
        subtitle={subtitleText}
        onBack={() => navigateTo('inicio')}
        backLabel={t('common.back')}
        rightSlot={
          <div className="flex items-center gap-2">
            <SecondaryButton
              onClick={() => openProfileSection('preferences')}
              className="min-h-[38px] px-3 text-[13px]"
              aria-label={t('notifications.preferencesAction')}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">
                {t('notifications.preferencesAction')}
              </span>
            </SecondaryButton>

            {hasUnread && (
              <SecondaryButton
                onClick={() => void handleMarkAllRead()}
                disabled={isMarkingAll}
                className="min-h-[38px] px-3 text-[13px]"
              >
                {isMarkingAll ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{t('notifications.markAllRead')}</span>
              </SecondaryButton>
            )}
          </div>
        }
      />

      {/* Filter bar: status toggle + role-authorized categories */}
      <div className="mb-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            role="tablist"
            aria-label={t('notifications.filterStatusLabel')}
            className="inline-flex items-center rounded-[10px] border border-border bg-surface p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!unreadOnly}
              onClick={() => setUnreadOnly(false)}
              className={`min-h-[36px] rounded-[8px] px-3 py-1.5 text-[13px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                !unreadOnly
                  ? 'bg-secondary text-secondary-contrast'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              {t('notifications.filterAll')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={unreadOnly}
              onClick={() => setUnreadOnly(true)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[13px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                unreadOnly
                  ? 'bg-secondary text-secondary-contrast'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <span>{t('notifications.filterUnread')}</span>
              {unreadNotificationsCount > 0 && (
                <span
                  className={`text-[12px] tabular-nums ${
                    unreadOnly ? 'text-white/80' : 'text-primary-text'
                  }`}
                >
                  {unreadNotificationsCount}
                </span>
              )}
            </button>
          </div>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategory(null);
                setUnreadOnly(false);
              }}
              className="rounded-[8px] px-2 py-1 text-[13px] font-medium text-primary-text hover:bg-primary-soft/60 hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              {t('notifications.clearFilters')}
            </button>
          )}
        </div>

        {/* Role-authorized category filter bar */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
          role="group"
          aria-label={t('notifications.filterCategoryLabel')}
        >
          <button
            type="button"
            onClick={() => setSelectedCategory(null)}
            className={`min-h-[38px] shrink-0 rounded-[9px] border px-3 py-1.5 text-[13px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
              selectedCategory === null
                ? 'border-secondary bg-secondary text-secondary-contrast'
                : 'border-border bg-surface text-text-secondary hover:border-border-strong hover:text-text-primary'
            }`}
          >
            {t('notifications.categoryAll')}
          </button>

          {allowedCategories.map((category) => {
            const active = selectedCategory === category;
            return (
              <button
                key={category}
                type="button"
                onClick={() => setSelectedCategory(category)}
                className={`min-h-[38px] shrink-0 rounded-[9px] border px-3 py-1.5 text-[13px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                  active
                    ? 'border-secondary bg-secondary text-secondary-contrast'
                    : 'border-border bg-surface text-text-secondary hover:border-border-strong hover:text-text-primary'
                }`}
              >
                {t(`notifications.categories.${category}`)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Error state */}
      {notificationsError && (
        <div
          role="alert"
          className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-danger/25 bg-danger-soft px-4 py-3 text-[13px] text-danger-text"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{notificationsError}</span>
          </div>
          <button
            type="button"
            onClick={() =>
              void fetchNotifications({
                category: selectedCategory,
                unreadOnly,
                append: false,
              })
            }
            className="inline-flex items-center gap-1.5 font-semibold text-danger-text hover:underline cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('common.retry')}</span>
          </button>
        </div>
      )}

      {/* Initial loading skeleton */}
      {isNotificationsLoading && notifications.length === 0 ? (
        <div
          aria-busy="true"
          className="overflow-hidden rounded-[16px] border border-border bg-surface divide-y divide-border-subtle"
        >
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="flex items-start gap-3.5 px-4 py-4 animate-pulse">
              <div className="h-9 w-9 shrink-0 rounded-[10px] bg-surface-hover" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-44 rounded bg-surface-hover" />
                <div className="h-3.5 w-3/4 rounded bg-surface-hover" />
              </div>
              <div className="h-3 w-12 rounded bg-surface-hover" />
            </div>
          ))}
        </div>
      ) : notifications.length === 0 ? (
        <div className="mx-auto max-w-[500px]">
          <EmptyState
            icon={<Bell className="h-5 w-5" />}
            title={
              hasActiveFilter
                ? t('notifications.emptyFilteredTitle')
                : t('notifications.emptyTitle')
            }
            description={
              hasActiveFilter
                ? t('notifications.emptyFilteredDesc')
                : t('notifications.emptyDesc')
            }
            action={
              hasActiveFilter ? (
                <SecondaryButton
                  onClick={() => {
                    setSelectedCategory(null);
                    setUnreadOnly(false);
                  }}
                >
                  {t('notifications.clearFilters')}
                </SecondaryButton>
              ) : (
                <SecondaryButton onClick={() => navigateTo('inicio')}>
                  {t('pos.backHomeBtn')}
                </SecondaryButton>
              )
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
                <h2 className="mb-2.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-text-secondary">
                  {group.label}
                </h2>
                <div className="overflow-hidden rounded-[16px] border border-border bg-surface divide-y divide-border-subtle">
                  {list.map((notification) => {
                    const visual = getNotificationVisual(notification);
                    const Icon = visual.icon;
                    const isUnread = !notification.read;

                    return (
                      <div
                        key={notification.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => openNotificationTarget(notification)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            openNotificationTarget(notification);
                          }
                        }}
                        className={`group flex items-start gap-3.5 px-4 py-3.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40 ${
                          isUnread
                            ? 'bg-primary/[0.03] hover:bg-primary/[0.06]'
                            : 'bg-surface hover:bg-surface-muted'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${visual.toneCls}`}
                          aria-hidden="true"
                        >
                          <Icon className="h-4 w-4" />
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-2">
                              {isUnread && (
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full bg-primary"
                                  aria-label={t('notifications.unreadIndicator')}
                                />
                              )}
                              <p
                                className={`truncate text-[14px] text-text-primary ${
                                  isUnread ? 'font-semibold' : 'font-medium'
                                }`}
                              >
                                {notification.title}
                              </p>
                            </div>
                            <span className="shrink-0 text-[12px] text-text-secondary tabular-nums">
                              {formatTimeShort(notification.createdAt, timezone)}
                            </span>
                          </div>

                          <p className="mt-0.5 text-[13px] leading-relaxed text-text-secondary">
                            {notification.description}
                          </p>

                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-text-secondary">
                            <div className="flex items-center gap-2">
                              <span>
                                {t(`notifications.categories.${notification.category}`)}
                              </span>
                              {notification.isMandatory && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-medium text-primary-text">
                                    {t('notifications.mandatoryLabel')}
                                  </span>
                                </>
                              )}
                            </div>

                            <div className="flex items-center gap-3">
                              {isUnread && (
                                <button
                                  type="button"
                                  disabled={markingId === notification.id}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void handleMarkSingleRead(notification.id);
                                  }}
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded-[7px] px-2 py-1 text-[12px] font-medium text-text-secondary hover:bg-surface-hover hover:text-text-primary cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                                >
                                  {markingId === notification.id ? (
                                    <Loader2
                                      className="h-3 w-3 animate-spin"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <Check className="h-3 w-3" aria-hidden="true" />
                                  )}
                                  <span>{t('notifications.markReadAction')}</span>
                                </button>
                              )}
                              <ChevronRight
                                className="h-3.5 w-3.5 text-text-icon transition-transform group-hover:translate-x-0.5"
                                aria-hidden="true"
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {notificationsHasMore && (
            <div className="flex justify-center pt-2">
              <SecondaryButton
                onClick={() =>
                  void fetchNotifications({
                    category: selectedCategory,
                    unreadOnly,
                    append: true,
                  })
                }
                disabled={isNotificationsLoading}
                className="min-h-[40px] px-5 text-[13px]"
              >
                {isNotificationsLoading && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                <span>{t('notifications.loadMore')}</span>
              </SecondaryButton>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
