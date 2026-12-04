import { requireSupabase } from '../lib/supabaseClient';
import { translateSupabaseError } from '../services/supabaseErrors';
import { supabaseStorageService } from '../services/supabaseStorageService';
import type {
  CreateExpenseInput,
  Expense,
  ExpenseCategory,
  UpdateExpenseInput,
} from '../types/cuadralo';

interface ExpenseRow {
  id: string;
  business_id: string;
  description: string;
  amount: number | string;
  category: ExpenseCategory;
  date: string;
  note: string | null;
  receipt_image_url: string | null;
  receipt_storage_path: string | null;
  created_at: string;
  updated_at: string;
}

async function mapExpenseRow(row: ExpenseRow): Promise<Expense> {
  let resolvedReceiptUrl = row.receipt_image_url ?? undefined;

  // Refresh short-lived signed URL for private expense receipts bucket
  if (row.receipt_storage_path) {
    const freshSigned = await supabaseStorageService.getSignedUrl(
      'expense-receipts',
      row.receipt_storage_path
    );
    if (freshSigned) {
      resolvedReceiptUrl = freshSigned;
    }
  }

  return {
    id: row.id,
    businessId: row.business_id,
    description: row.description,
    amount: Number(row.amount),
    category: row.category,
    date: row.date,
    note: row.note ?? undefined,
    receiptImageUrl: resolvedReceiptUrl,
    receiptStoragePath: row.receipt_storage_path ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const expenseRepository = {
  async listByBusiness(businessId: string): Promise<Expense[]> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('expenses')
      .select(
        'id, business_id, description, amount, category, date, note, receipt_image_url, receipt_storage_path, created_at, updated_at'
      )
      .eq('business_id', businessId)
      .order('date', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos cargar los gastos del negocio.')
      );
    }

    const rows = (data ?? []) as ExpenseRow[];
    return Promise.all(rows.map(mapExpenseRow));
  },

  async create(businessId: string, input: CreateExpenseInput): Promise<Expense> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('expenses')
      .insert({
        ...(input.id ? { id: input.id } : {}),
        business_id: businessId,
        description: input.description.trim(),
        amount: input.amount,
        category: input.category,
        date: input.date,
        note: input.note?.trim() || null,
        receipt_image_url: input.receiptImageUrl ?? null,
        receipt_storage_path: input.receiptStoragePath ?? null,
      })
      .select(
        'id, business_id, description, amount, category, date, note, receipt_image_url, receipt_storage_path, created_at, updated_at'
      )
      .single();

    if (error || !data) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos registrar el gasto.')
      );
    }

    return mapExpenseRow(data as ExpenseRow);
  },

  async update(
    businessId: string,
    expenseId: string,
    updates: UpdateExpenseInput
  ): Promise<Expense> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('expenses')
      .update({
        description: updates.description.trim(),
        amount: updates.amount,
        category: updates.category,
        date: updates.date,
        note: updates.note?.trim() || null,
        receipt_image_url: updates.receiptImageUrl ?? null,
        receipt_storage_path: updates.receiptStoragePath ?? null,
      })
      .eq('id', expenseId)
      .eq('business_id', businessId)
      .select(
        'id, business_id, description, amount, category, date, note, receipt_image_url, receipt_storage_path, created_at, updated_at'
      )
      .single();

    if (error || !data) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos actualizar el gasto.')
      );
    }

    return mapExpenseRow(data as ExpenseRow);
  },

  async delete(businessId: string, expenseId: string): Promise<void> {
    const client = requireSupabase();
    const { error } = await client
      .from('expenses')
      .delete()
      .eq('id', expenseId)
      .eq('business_id', businessId);

    if (error) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos eliminar el gasto.')
      );
    }
  },
};
