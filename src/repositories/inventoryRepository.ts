import { requireSupabase } from '../lib/supabaseClient';
import { translateSupabaseError } from '../services/supabaseErrors';
import type {
  AdjustInventoryInput,
  InventoryMovement,
  InventoryMovementSource,
  InventoryMovementType,
  Product,
} from '../types/cuadralo';
import { mapProductRow, type ProductRow } from './productRepository';

interface InventoryMovementRow {
  id: string;
  business_id: string;
  product_id: string;
  type: InventoryMovementType;
  quantity: number;
  previous_stock: number;
  new_stock: number;
  reason: string;
  source: InventoryMovementSource;
  created_at: string;
}

function mapMovementRow(row: InventoryMovementRow): InventoryMovement {
  return {
    id: row.id,
    businessId: row.business_id,
    productId: row.product_id,
    type: row.type,
    quantity: Number(row.quantity),
    previousStock: Number(row.previous_stock),
    newStock: Number(row.new_stock),
    reason: row.reason,
    source: row.source,
    createdAt: row.created_at,
  };
}

export const inventoryRepository = {
  async listByBusiness(businessId: string): Promise<InventoryMovement[]> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('inventory_movements')
      .select(
        'id, business_id, product_id, type, quantity, previous_stock, new_stock, reason, source, created_at'
      )
      .eq('business_id', businessId)
      .order('created_at', { ascending: false })
      .limit(300);

    if (error) {
      throw new Error(
        translateSupabaseError(
          error,
          'No pudimos cargar el historial de movimientos.'
        )
      );
    }

    return ((data ?? []) as InventoryMovementRow[]).map(mapMovementRow);
  },

  async adjustInventory(
    businessId: string,
    input: AdjustInventoryInput
  ): Promise<{ product: Product; movement: InventoryMovement | null }> {
    const client = requireSupabase();
    const resolvedReason =
      input.reason === 'Otro' && input.customNote?.trim()
        ? input.customNote.trim()
        : input.reason;

    const { data, error } = await client.rpc('adjust_inventory', {
      p_business_id: businessId,
      p_product_id: input.productId,
      p_type: input.type,
      p_quantity: input.quantity,
      p_reason: resolvedReason,
    });

    if (error || !data) {
      throw new Error(
        translateSupabaseError(
          error,
          'No pudimos ajustar el inventario. Inténtalo nuevamente.'
        )
      );
    }

    const payload = data as {
      product: ProductRow;
      movement: InventoryMovementRow;
    };

    return {
      product: mapProductRow(payload.product ?? (data as ProductRow)),
      movement: payload.movement ? mapMovementRow(payload.movement) : null,
    };
  },
};
