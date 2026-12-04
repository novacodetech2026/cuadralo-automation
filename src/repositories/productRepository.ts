import { requireSupabase, supabase } from '../lib/supabaseClient';
import { translateSupabaseError } from '../services/supabaseErrors';
import type {
  ArchiveProductResult,
  CreateProductInput,
  InventoryMovement,
  OwnerPinStatus,
  Product,
  RestoreProductResult,
  SetOwnerPinResult,
  UpdateProductInput,
} from '../types/cuadralo';

export interface ProductRow {
  id: string;
  business_id: string;
  name: string;
  price: number | string;
  stock: number;
  min_stock: number;
  unit: string | null;
  category: string | null;
  image_url: string | null;
  image_storage_path: string | null;
  barcode: string | null;
  cost_price: number | string | null;
  archived_at?: string | null;
  archived_by?: string | null;
  created_at: string;
  updated_at: string;
}

export function mapProductRow(row: ProductRow): Product {
  return {
    id: row.id,
    businessId: row.business_id,
    name: row.name,
    price: Number(row.price),
    stock: Number(row.stock),
    minStock: Number(row.min_stock),
    unit: row.unit ?? undefined,
    category: row.category ?? undefined,
    imageUrl: row.image_url ?? undefined,
    imageStoragePath: row.image_storage_path ?? undefined,
    barcode: row.barcode ?? undefined,
    costPrice: row.cost_price !== null ? Number(row.cost_price) : undefined,
    archivedAt: row.archived_at ?? undefined,
    archivedBy: row.archived_by ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const productRepository = {
  async listByBusiness(businessId: string): Promise<Product[]> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('products')
      .select(
        'id, business_id, name, price, stock, min_stock, unit, category, image_url, image_storage_path, barcode, cost_price, created_at, updated_at'
      )
      .eq('business_id', businessId)
      .is('archived_at', null)
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos cargar los productos del negocio.')
      );
    }

    return ((data ?? []) as ProductRow[]).map(mapProductRow);
  },

  async create(
    businessId: string,
    input: CreateProductInput
  ): Promise<{ product: Product; movement: InventoryMovement | null }> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('create_product_with_initial_stock', {
      p_business_id: businessId,
      p_name: input.name.trim(),
      p_price: input.price,
      p_stock: input.stock,
      p_min_stock: input.minStock,
      p_unit: input.unit?.trim() || null,
      p_category: input.category?.trim() || null,
      p_image_url: input.imageUrl ?? null,
      p_image_storage_path: input.imageStoragePath ?? null,
      p_barcode: input.barcode?.trim() || null,
      p_cost_price: input.costPrice ?? null,
    });

    if (error || !data) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos guardar el producto.')
      );
    }

    const payload = data as {
      product: ProductRow;
      movement: {
        id: string;
        business_id: string;
        product_id: string;
        type: 'add' | 'remove';
        quantity: number;
        previous_stock: number;
        new_stock: number;
        reason: string;
        source: InventoryMovement['source'];
        created_at: string;
      } | null;
    };

    return {
      product: mapProductRow(payload.product ?? (data as ProductRow)),
      movement: payload.movement
        ? {
            id: payload.movement.id,
            businessId: payload.movement.business_id,
            productId: payload.movement.product_id,
            type: payload.movement.type,
            quantity: payload.movement.quantity,
            previousStock: payload.movement.previous_stock,
            newStock: payload.movement.new_stock,
            reason: payload.movement.reason,
            source: payload.movement.source,
            createdAt: payload.movement.created_at,
          }
        : null,
    };
  },

  async update(
    businessId: string,
    productId: string,
    updates: UpdateProductInput
  ): Promise<Product> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('products')
      .update({
        name: updates.name.trim(),
        price: updates.price,
        min_stock: updates.minStock,
        unit: updates.unit?.trim() || null,
        category: updates.category?.trim() || null,
        image_url: updates.imageUrl ?? null,
        image_storage_path: updates.imageStoragePath ?? null,
        barcode: updates.barcode !== undefined ? updates.barcode.trim() || null : undefined,
        cost_price: updates.costPrice,
      })
      .eq('id', productId)
      .eq('business_id', businessId)
      .is('archived_at', null)
      .select(
        'id, business_id, name, price, stock, min_stock, unit, category, image_url, image_storage_path, barcode, cost_price, created_at, updated_at'
      )
      .single();

    if (error || !data) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos actualizar el producto.')
      );
    }

    return mapProductRow(data as ProductRow);
  },

  async getOwnerPinStatus(businessId: string): Promise<OwnerPinStatus> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('get_owner_pin_status', {
      p_business_id: businessId,
    });

    if (error || !data) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos verificar el estado del PIN de seguridad.')
      );
    }

    const row = data as Partial<OwnerPinStatus>;
    return {
      hasPin: Boolean(row.hasPin),
      isLocked: Boolean(row.isLocked),
      retryAfterSeconds: Number(row.retryAfterSeconds ?? 0),
      updatedAt: row.updatedAt ?? null,
    };
  },

  async setOwnerSecurityPin(
    businessId: string,
    newPin: string,
    currentPin?: string
  ): Promise<SetOwnerPinResult> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('set_owner_security_pin', {
      p_business_id: businessId,
      p_new_pin: newPin.trim(),
      p_current_pin: currentPin?.trim() || null,
    });

    if (error || !data) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos guardar el PIN de seguridad.')
      );
    }

    return data as SetOwnerPinResult;
  },

  async archiveProduct(
    businessId: string,
    productId: string,
    pin: string,
    reason?: string
  ): Promise<ArchiveProductResult> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('archive_product', {
      p_business_id: businessId,
      p_product_id: productId,
      p_pin: pin.trim(),
      p_reason: reason?.trim() || null,
    });

    if (error || !data) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos eliminar el producto del catálogo.')
      );
    }

    return data as ArchiveProductResult;
  },

  async restoreArchivedProduct(
    businessId: string,
    productId: string,
    pin: string,
    reason?: string
  ): Promise<RestoreProductResult> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('restore_archived_product', {
      p_business_id: businessId,
      p_product_id: productId,
      p_pin: pin.trim(),
      p_reason: reason?.trim() || null,
    });

    if (error || !data) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos restaurar el producto.')
      );
    }

    return data as RestoreProductResult;
  },

  subscribeToBusinessProducts(
    businessId: string,
    onProductsChanged: () => void
  ): () => void {
    if (!supabase) return () => undefined;

    const channel = supabase
      .channel(`products:${businessId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'products',
          filter: `business_id=eq.${businessId}`,
        },
        () => {
          onProductsChanged();
        }
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  },
};
