import { isMissingSchemaObjectError } from './businessRepository';
import { requireSupabase } from '../lib/supabaseClient';
import { queryError } from '../services/supabaseErrors';
import type {
  CreateRecurringExpenseInput,
  ExpenseCategory,
  RecurringExpense,
  RecurringExpenseFrequency,
  RecurringExpenseStatus,
  UpdateRecurringExpenseInput,
} from '../types/cuadralo';

interface RecurringExpenseRow {
  id: string;
  business_id: string;
  description: string;
  amount: number | string;
  category: ExpenseCategory;
  note: string | null;
  frequency: RecurringExpenseFrequency;
  start_date: string;
  end_date: string | null;
  next_run_date: string;
  status: RecurringExpenseStatus;
  created_at: string;
  updated_at: string;
}

const COLUMNS = 'id, business_id, description, amount, category, note, frequency, start_date, end_date, next_run_date, status, created_at, updated_at';

function mapRow(row: RecurringExpenseRow): RecurringExpense {
  return {
    id: row.id,
    businessId: row.business_id,
    description: row.description,
    amount: Number(row.amount),
    category: row.category,
    note: row.note ?? undefined,
    frequency: row.frequency,
    startDate: row.start_date,
    endDate: row.end_date ?? undefined,
    nextRunDate: row.next_run_date,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function isUnavailableRecurringTableError(error: unknown): boolean {
  if (isMissingSchemaObjectError(error)) return true;
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return code === '42501';
}

export const recurringExpenseRepository = {
  async listByBusiness(
    businessId: string,
    options?: { optional?: boolean }
  ): Promise<RecurringExpense[]> {
    const { data, error } = await requireSupabase()
      .from('recurring_expenses')
      .select(COLUMNS)
      .eq('business_id', businessId)
      .order('created_at', { ascending: false });
    if (error) {
      if (options?.optional && isUnavailableRecurringTableError(error)) {
        return [];
      }
      throw queryError('recurringExpense.listByBusiness', error, 'Could not load recurring expenses.');
    }
    return ((data ?? []) as RecurringExpenseRow[]).map(mapRow);
  },

  async create(businessId: string, input: CreateRecurringExpenseInput): Promise<RecurringExpense> {
    const { data, error } = await requireSupabase()
      .from('recurring_expenses')
      .insert({
        business_id: businessId,
        description: input.description.trim(),
        amount: input.amount,
        category: input.category,
        note: input.note?.trim() || null,
        frequency: input.frequency,
        start_date: input.startDate,
        end_date: input.endDate || null,
        next_run_date: input.startDate,
      })
      .select(COLUMNS)
      .single();
    if (error || !data) throw queryError('recurringExpense.create', error, 'Could not save the recurring expense.');
    return mapRow(data as RecurringExpenseRow);
  },

  async update(businessId: string, id: string, input: UpdateRecurringExpenseInput): Promise<RecurringExpense> {
    const updates: Record<string, unknown> = {};
    if (input.description !== undefined) updates.description = input.description.trim();
    if (input.amount !== undefined) updates.amount = input.amount;
    if (input.category !== undefined) updates.category = input.category;
    if (input.note !== undefined) updates.note = input.note.trim() || null;
    if (input.frequency !== undefined) updates.frequency = input.frequency;
    if (input.startDate !== undefined) updates.start_date = input.startDate;
    if (input.endDate !== undefined) updates.end_date = input.endDate || null;
    if (input.status !== undefined) updates.status = input.status;
    const { data, error } = await requireSupabase()
      .from('recurring_expenses')
      .update(updates)
      .eq('business_id', businessId)
      .eq('id', id)
      .select(COLUMNS)
      .single();
    if (error || !data) throw queryError('recurringExpense.update', error, 'Could not update the recurring expense.');
    return mapRow(data as RecurringExpenseRow);
  },
};
