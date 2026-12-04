import {
  Building2,
  FileText,
  Megaphone,
  Package,
  Receipt,
  Truck,
  Users,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { getActiveLanguage, getLocaleForLanguage, i18n } from '../i18n';
import type { Expense, ExpenseCategory } from '../types/cuadralo';
import { getDateKeyInTimezone, getFormattingConfig } from './format';

export interface ExpenseCategoryMeta {
  id: ExpenseCategory;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
}

const EXPENSE_ICON_MAP: Record<ExpenseCategory, LucideIcon> = {
  compras: Package,
  servicios: Zap,
  transporte: Truck,
  alquiler: Building2,
  nomina: Users,
  impuestos: FileText,
  marketing: Megaphone,
  otros: Receipt,
};

const CATEGORY_ORDER: ExpenseCategory[] = [
  'compras',
  'servicios',
  'transporte',
  'alquiler',
  'nomina',
  'impuestos',
  'marketing',
  'otros',
];

export function getExpenseCategories(): ExpenseCategoryMeta[] {
  return CATEGORY_ORDER.map((id) => ({
    id,
    label: i18n.t(`expenses.categories.${id}.label`),
    shortLabel: i18n.t(`expenses.categories.${id}.short`),
    icon: EXPENSE_ICON_MAP[id],
  }));
}

export const EXPENSE_CATEGORIES: ExpenseCategoryMeta[] = getExpenseCategories();

export function getExpenseCategoryMeta(category: ExpenseCategory): ExpenseCategoryMeta {
  const validId: ExpenseCategory = CATEGORY_ORDER.includes(category) ? category : 'otros';
  return {
    id: validId,
    label: i18n.t(`expenses.categories.${validId}.label`),
    shortLabel: i18n.t(`expenses.categories.${validId}.short`),
    icon: EXPENSE_ICON_MAP[validId] ?? Receipt,
  };
}

export function getTodayDateInputValue(
  reference = new Date(),
  timezone?: string
): string {
  const tz = timezone || getFormattingConfig().timezone;
  return getDateKeyInTimezone(reference, tz);
}

export function parseLocalDateInput(dateStr: string): Date | null {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3) return null;
  const [year, month, day] = parts;
  if (!year || !month || !day) return null;
  const parsed = new Date(year, month - 1, day, 12, 0, 0, 0);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function buildExpenseTimestamp(dateStr: string, existingCreatedAt?: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return existingCreatedAt ?? new Date().toISOString();
  }
  const [year, month, day] = parts;
  const baseTime = existingCreatedAt ? new Date(existingCreatedAt) : new Date();
  const validTime = !Number.isNaN(baseTime.getTime()) ? baseTime : new Date();

  const localDate = new Date(
    year,
    month - 1,
    day,
    validTime.getHours(),
    validTime.getMinutes(),
    validTime.getSeconds(),
    validTime.getMilliseconds()
  );

  return localDate.toISOString();
}

export function formatExpenseDateTime(
  expense: Pick<Expense, 'date' | 'createdAt'>,
  timezone?: string
): string {
  const tz = timezone || getFormattingConfig().timezone;
  const locale = getLocaleForLanguage(getActiveLanguage());
  const todayStr = getTodayDateInputValue(new Date(), tz);
  const yesterdayDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const yesterdayStr = getTodayDateInputValue(yesterdayDate, tz);

  const created = new Date(expense.createdAt);
  let timePart = '';
  if (!Number.isNaN(created.getTime())) {
    try {
      timePart = created.toLocaleTimeString(locale, {
        timeZone: tz,
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      timePart = created.toLocaleTimeString(locale, {
        hour: 'numeric',
        minute: '2-digit',
      });
    }
  }

  if (expense.date === todayStr) {
    return timePart ? `${i18n.t('common.today')}, ${timePart}` : i18n.t('common.today');
  }
  if (expense.date === yesterdayStr) {
    return timePart
      ? `${i18n.t('common.yesterday')}, ${timePart}`
      : i18n.t('common.yesterday');
  }

  const parsedDate = parseLocalDateInput(expense.date);
  if (!parsedDate) return expense.date;

  const formattedDay = parsedDate.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year:
      parsedDate.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
  });
  return timePart ? `${formattedDay}, ${timePart}` : formattedDay;
}
