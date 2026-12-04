import { requireSupabase } from '../lib/supabaseClient';
import { translateSupabaseError } from '../services/supabaseErrors';
import type {
  PaymentMethod,
  Sale,
  SaleAuditLog,
  SaleItem,
  SaleStatus,
  UpdateSaleInput,
} from '../types/cuadralo';

interface SaleItemRow {
  id: string;
  sale_id: string;
  business_id: string;
  product_id: string | null;
  product_name: string;
  unit: string | null;
  quantity: number;
  unit_price: number | string;
  line_total: number | string;
}

interface SaleRow {
  tax_amount?: number|string; tax_rate?: number|string; tax_name?: string|null; tax_inclusive?: boolean;
  id: string;
  business_id: string;
  sale_number?: number | string | null;
  subtotal?: number | string | null;
  discount?: number | string | null;
  total: number | string;
  payment_method: PaymentMethod;
  status?: SaleStatus | null;
  notes?: string | null;
  created_by?: string | null;
  updated_at?: string | null;
  updated_by?: string | null;
  voided_at?: string | null;
  voided_by?: string | null;
  void_reason?: string | null;
  external_payment_ref?: string | null;
  fiscal_document_number?: string | null;
  created_at: string;
  sale_items?: SaleItemRow[];
}

interface SaleRpcItemPayload {
  id?: string;
  saleId?: string;
  businessId?: string;
  productId: string;
  productName: string;
  unitPrice: number | string;
  unit?: string | null;
  quantity: number;
  lineTotal: number | string;
  imageUrl?: string | null;
}

interface SaleRpcPayload {
  taxAmount?: number | string; taxRate?: number | string; taxName?: string | null; taxInclusive?: boolean;
  id: string;
  businessId: string;
  saleNumber?: number | string | null;
  createdAt: string;
  updatedAt?: string | null;
  paymentMethod: PaymentMethod;
  subtotal: number | string;
  discount?: number | string | null;
  total: number | string;
  status?: SaleStatus | null;
  notes?: string | null;
  createdBy?: string | null;
  createdByName?: string | null;
  updatedBy?: string | null;
  updatedByName?: string | null;
  voidedAt?: string | null;
  voidedBy?: string | null;
  voidedByName?: string | null;
  voidReason?: string | null;
  externalPaymentRef?: string | null;
  fiscalDocumentNumber?: string | null;
  itemCount: number;
  items: SaleRpcItemPayload[];
}

function mapSaleItem(row: SaleItemRow): SaleItem {
  return {
    id: row.id,
    saleId: row.sale_id,
    businessId: row.business_id,
    productId: row.product_id ?? '',
    productName: row.product_name,
    unit: row.unit ?? undefined,
    quantity: Number(row.quantity),
    unitPrice: Number(row.unit_price),
    lineTotal: Number(row.line_total),
  };
}

function mapSaleRow(row: SaleRow): Sale {
  const items = (row.sale_items ?? []).map(mapSaleItem);
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const total = Number(row.total);
  const subtotal =
    row.subtotal !== undefined && row.subtotal !== null ? Number(row.subtotal) : total;
  const discount =
    row.discount !== undefined && row.discount !== null ? Number(row.discount) : 0;

  return {
    id: row.id,
    businessId: row.business_id,
    saleNumber:
      row.sale_number !== undefined && row.sale_number !== null
        ? Number(row.sale_number)
        : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? undefined,
    items,
    itemCount,
    subtotal,
    discount,
    total,
    taxAmount:Number(row.tax_amount??0),taxRate:Number(row.tax_rate??0),taxName:row.tax_name??undefined,taxInclusive:row.tax_inclusive??false,
    paymentMethod: row.payment_method,
    status: row.status ?? 'completed',
    notes: row.notes ?? undefined,
    createdBy: row.created_by ?? undefined,
    updatedBy: row.updated_by ?? undefined,
    voidedAt: row.voided_at ?? undefined,
    voidedBy: row.voided_by ?? undefined,
    voidReason: row.void_reason ?? undefined,
    externalPaymentRef: row.external_payment_ref ?? undefined,
    fiscalDocumentNumber: row.fiscal_document_number ?? undefined,
  };
}

function mapSaleRpcPayload(payload: SaleRpcPayload): Sale {
  const items: SaleItem[] = (payload.items ?? []).map((item) => ({
    id: item.id,
    saleId: item.saleId,
    businessId: item.businessId,
    productId: item.productId ?? '',
    productName: item.productName,
    unitPrice: Number(item.unitPrice),
    unit: item.unit ?? undefined,
    quantity: Number(item.quantity),
    lineTotal: Number(item.lineTotal),
    imageUrl: item.imageUrl ?? undefined,
  }));

  return {
    id: payload.id,
    businessId: payload.businessId,
    saleNumber:
      payload.saleNumber !== undefined && payload.saleNumber !== null
        ? Number(payload.saleNumber)
        : undefined,
    createdAt: payload.createdAt,
    updatedAt: payload.updatedAt ?? undefined,
    paymentMethod: payload.paymentMethod,
    subtotal: Number(payload.subtotal),
    discount:
      payload.discount !== undefined && payload.discount !== null
        ? Number(payload.discount)
        : 0,
    total: Number(payload.total),
    taxAmount: Number(payload.taxAmount ?? 0), taxRate: Number(payload.taxRate ?? 0), taxName: payload.taxName ?? undefined, taxInclusive: payload.taxInclusive ?? false,
    status: payload.status ?? 'completed',
    notes: payload.notes ?? undefined,
    createdBy: payload.createdBy ?? undefined,
    createdByName: payload.createdByName ?? undefined,
    updatedBy: payload.updatedBy ?? undefined,
    updatedByName: payload.updatedByName ?? undefined,
    voidedAt: payload.voidedAt ?? undefined,
    voidedBy: payload.voidedBy ?? undefined,
    voidedByName: payload.voidedByName ?? undefined,
    voidReason: payload.voidReason ?? undefined,
    externalPaymentRef: payload.externalPaymentRef ?? undefined,
    fiscalDocumentNumber: payload.fiscalDocumentNumber ?? undefined,
    itemCount: Number(payload.itemCount),
    items,
  };
}

export const saleRepository = {
  async listByBusiness(businessId: string): Promise<Sale[]> {
    const client = requireSupabase();

    // Prefer enriched RPC (includes sequential sale_number, status, responsible user names, product thumbnails)
    const rpcRes = await client.rpc('get_sales_with_details', {
      p_business_id: businessId,
    });

    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      return (rpcRes.data as SaleRpcPayload[]).map(mapSaleRpcPayload);
    }

    // Graceful fallback when migration 20261206000000 has not been applied yet
    const { data, error } = await client
      .from('sales')
      .select(
        'id, business_id, subtotal, discount, tax_amount, tax_rate, tax_name, tax_inclusive, status, total, payment_method, created_at, sale_items (id, sale_id, business_id, product_id, product_name, unit, quantity, unit_price, line_total)'
      )
      .eq('business_id', businessId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos cargar las ventas del negocio.')
      );
    }

    return ((data ?? []) as SaleRow[]).map(mapSaleRow);
  },

  async completeSale(
    businessId: string,
    paymentMethod: PaymentMethod,
    items: Array<{ productId: string; quantity: number; unitPrice?: number }>,
    options?: {
      discount?: number;
      discountType?: 'fixed' | 'percentage';
      notes?: string;
      idempotencyKey?: string;
    }
  ): Promise<Sale> {
    const client = requireSupabase();
    const rpcArgs: Record<string, unknown> = {
      p_business_id: businessId,
      p_payment_method: paymentMethod,
      p_items: items,
    };

    if (options?.discount !== undefined) rpcArgs.p_discount = options.discount;
    if (options?.notes !== undefined) rpcArgs.p_notes = options.notes;
    if (options?.idempotencyKey !== undefined) {
      rpcArgs.p_idempotency_key = options.idempotencyKey;
    }

    rpcArgs.p_discount_type = options?.discountType ?? 'fixed';
    const { data, error } = await client.rpc('complete_manual_sale', rpcArgs);

    // Preserve the original RPC code and message for the context's localized error handler.
    if (error) throw error;
    if (!data) throw new Error('SALE_RESPONSE_EMPTY');

    return mapSaleRpcPayload(data as SaleRpcPayload);
  },

  async updateSale(businessId: string, input: UpdateSaleInput): Promise<Sale> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('update_sale', {
      p_business_id: businessId,
      p_sale_id: input.saleId,
      p_payment_method: input.paymentMethod,
      p_items: input.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      })),
      p_discount: input.discount ?? 0,
      p_notes: input.notes ?? null,
      p_reason: input.reason ?? null,
    });

    if (error || !data) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos actualizar la venta.')
      );
    }

    return mapSaleRpcPayload(data as SaleRpcPayload);
  },

  async voidSale(
    businessId: string,
    saleId: string,
    reason?: string
  ): Promise<Sale> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('void_sale', {
      p_business_id: businessId,
      p_sale_id: saleId,
      p_reason: reason ?? null,
    });

    if (error || !data) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos anular la venta.')
      );
    }

    return mapSaleRpcPayload(data as SaleRpcPayload);
  },

  async getSaleAuditLogs(
    businessId: string,
    saleId: string
  ): Promise<SaleAuditLog[]> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('get_sale_audit_logs', {
      p_business_id: businessId,
      p_sale_id: saleId,
    });

    if (error) {
      throw new Error(
        translateSupabaseError(error, 'No pudimos cargar el historial de cambios.')
      );
    }

    return Array.isArray(data) ? (data as SaleAuditLog[]) : [];
  },
};
