import { apiClient } from './client';

export interface PurchasesSummary {
  pending_requisitions: number;
  open_quotes: number;
  active_orders: number;
  total_orders_amount: string | number;
  receipts_count: number;
  posted_invoices_count: number;
  total_invoiced_amount: string | number;
}

export interface PurchaseRequisitionItem {
  id: string;
  product_id?: string | null;
  description: string;
  quantity: string | number;
  estimated_unit_cost: string | number;
  unit_of_measure: string;
}

export interface PurchaseRequisition {
  id: string;
  requisition_number: string;
  department: string;
  cost_center_ref?: string | null;
  requester_name: string;
  needed_by_date?: string | null;
  status: string;
  notes?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  created_by?: string | null;
  created_at: string;
  items: PurchaseRequisitionItem[];
}

export interface PurchaseQuoteItem {
  id: string;
  product_id?: string | null;
  description: string;
  quantity: string | number;
  unit_price: string | number;
  tax_rate: string | number;
  line_total: string | number;
}

export interface PurchaseQuote {
  id: string;
  quote_number: string;
  requisition_id?: string | null;
  supplier_id?: string | null;
  supplier_name: string;
  supplier_nif?: string | null;
  valid_until?: string | null;
  currency: string;
  total_amount: string | number;
  status: string;
  notes?: string | null;
  created_at: string;
  items: PurchaseQuoteItem[];
}

export interface PurchaseOrderItem {
  id: string;
  product_id?: string | null;
  description: string;
  quantity_ordered: string | number;
  quantity_received: string | number;
  unit_of_measure: string;
  unit_cost: string | number;
  tax_rate: string | number;
  line_total: string | number;
}

export interface PurchaseOrder {
  id: string;
  order_number: string;
  requisition_id?: string | null;
  quote_id?: string | null;
  supplier_id?: string | null;
  supplier_name: string;
  supplier_nif?: string | null;
  warehouse_id?: string | null;
  order_date: string;
  expected_delivery_date?: string | null;
  currency: string;
  subtotal: string | number;
  tax_total: string | number;
  total_amount: string | number;
  status: string;
  notes?: string | null;
  created_at: string;
  items: PurchaseOrderItem[];
}

export interface GoodsReceiptItem {
  id: string;
  order_item_id?: string | null;
  product_id?: string | null;
  description: string;
  quantity_received: string | number;
  unit_cost: string | number;
  line_total: string | number;
  batch_number?: string | null;
  expiry_date?: string | null;
  stock_movement_id?: string | null;
}

export interface GoodsReceipt {
  id: string;
  receipt_number: string;
  purchase_order_id?: string | null;
  supplier_id?: string | null;
  supplier_name: string;
  warehouse_id: string;
  supplier_delivery_note?: string | null;
  received_date: string;
  total_cost: string | number;
  status: string;
  notes?: string | null;
  created_at: string;
  items: GoodsReceiptItem[];
}

export interface SupplierInvoiceItem {
  id: string;
  product_id?: string | null;
  description: string;
  quantity: string | number;
  unit_cost: string | number;
  tax_rate: string | number;
  tax_amount: string | number;
  line_total: string | number;
}

export interface SupplierInvoice {
  id: string;
  internal_number: string;
  supplier_invoice_number: string;
  purchase_order_id?: string | null;
  goods_receipt_id?: string | null;
  supplier_id?: string | null;
  supplier_name: string;
  supplier_nif?: string | null;
  issue_date: string;
  due_date: string;
  currency: string;
  subtotal: string | number;
  vat_deductible: string | number;
  withholding_rate: string | number;
  withholding_amount: string | number;
  gross_total: string | number;
  net_payable: string | number;
  expense_account_code: string;
  cost_center_ref?: string | null;
  status: string;
  notes?: string | null;
  posted_at?: string | null;
  created_at: string;
  items: SupplierInvoiceItem[];
}

export type InternalLogisticsDocType =
  | 'DELIVERY_NOTE'
  | 'WAREHOUSE_TRANSFER'
  | 'INTERNAL_CONSUMPTION'
  | 'CONSIGNMENT'
  | 'CONSIGNMENT_RETURN'
  | 'SUPPLIER_RETURN';

export interface InternalLogisticsDocumentItem {
  id: string;
  product_id: string;
  description: string;
  quantity: string | number;
  unit_cost: string | number;
  line_total: string | number;
  batch_number?: string | null;
  stock_movement_id?: string | null;
}

export interface InternalLogisticsDocument {
  id: string;
  document_number: string;
  doc_type: InternalLogisticsDocType;
  status: string;
  document_date: string;
  source_warehouse_id?: string | null;
  destination_warehouse_id?: string | null;
  entity_id?: string | null;
  entity_name?: string | null;
  cost_center_ref?: string | null;
  department?: string | null;
  vehicle_plate?: string | null;
  driver_name?: string | null;
  loading_address?: string | null;
  unloading_address?: string | null;
  total_cost: string | number;
  notes?: string | null;
  created_by?: string | null;
  posted_at?: string | null;
  created_at: string;
  items: InternalLogisticsDocumentItem[];
}

export const purchasesApi = {
  getSummary: async (): Promise<PurchasesSummary> =>
    (await apiClient.get<PurchasesSummary>('/api/v1/inventory/purchases/summary')).data,

  listRequisitions: async (): Promise<PurchaseRequisition[]> =>
    (await apiClient.get<PurchaseRequisition[]>('/api/v1/inventory/purchases/requisitions')).data,

  createRequisition: async (payload: {
    department?: string;
    cost_center_ref?: string | null;
    requester_name: string;
    needed_by_date?: string | null;
    notes?: string | null;
    items: Array<{
      product_id?: string | null;
      description: string;
      quantity: string;
      estimated_unit_cost?: string;
      unit_of_measure?: string;
    }>;
  }): Promise<PurchaseRequisition> =>
    (await apiClient.post<PurchaseRequisition>('/api/v1/inventory/purchases/requisitions', payload))
      .data,

  updateRequisitionStatus: async (id: string, status: string): Promise<void> => {
    await apiClient.post(`/api/v1/inventory/purchases/requisitions/${id}/status`, { status });
  },

  listQuotes: async (): Promise<PurchaseQuote[]> =>
    (await apiClient.get<PurchaseQuote[]>('/api/v1/inventory/purchases/quotes')).data,

  createQuote: async (payload: {
    requisition_id?: string | null;
    supplier_id?: string | null;
    supplier_name: string;
    supplier_nif?: string | null;
    valid_until?: string | null;
    currency?: string;
    notes?: string | null;
    items: Array<{
      product_id?: string | null;
      description: string;
      quantity: string;
      unit_price: string;
      tax_rate?: string;
    }>;
  }): Promise<PurchaseQuote> =>
    (await apiClient.post<PurchaseQuote>('/api/v1/inventory/purchases/quotes', payload)).data,

  selectQuote: async (id: string): Promise<void> => {
    await apiClient.post(`/api/v1/inventory/purchases/quotes/${id}/select`);
  },

  listOrders: async (): Promise<PurchaseOrder[]> =>
    (await apiClient.get<PurchaseOrder[]>('/api/v1/inventory/purchases/orders')).data,

  createOrder: async (payload: {
    requisition_id?: string | null;
    quote_id?: string | null;
    supplier_id?: string | null;
    supplier_name: string;
    supplier_nif?: string | null;
    warehouse_id?: string | null;
    order_date?: string | null;
    expected_delivery_date?: string | null;
    currency?: string;
    notes?: string | null;
    items: Array<{
      product_id?: string | null;
      description: string;
      quantity_ordered: string;
      unit_of_measure?: string;
      unit_cost: string;
      tax_rate?: string;
    }>;
  }): Promise<PurchaseOrder> =>
    (await apiClient.post<PurchaseOrder>('/api/v1/inventory/purchases/orders', payload)).data,

  updateOrderStatus: async (id: string, status: string): Promise<void> => {
    await apiClient.post(`/api/v1/inventory/purchases/orders/${id}/status`, { status });
  },

  listReceipts: async (): Promise<GoodsReceipt[]> =>
    (await apiClient.get<GoodsReceipt[]>('/api/v1/inventory/purchases/receipts')).data,

  createReceipt: async (payload: {
    purchase_order_id?: string | null;
    supplier_id?: string | null;
    supplier_name: string;
    warehouse_id: string;
    supplier_delivery_note?: string | null;
    received_date?: string | null;
    notes?: string | null;
    items: Array<{
      order_item_id?: string | null;
      product_id?: string | null;
      description: string;
      quantity_received: string;
      unit_cost: string;
      batch_number?: string | null;
      expiry_date?: string | null;
    }>;
  }): Promise<GoodsReceipt> =>
    (await apiClient.post<GoodsReceipt>('/api/v1/inventory/purchases/receipts', payload)).data,

  listSupplierInvoices: async (): Promise<SupplierInvoice[]> =>
    (await apiClient.get<SupplierInvoice[]>('/api/v1/inventory/purchases/invoices')).data,

  createSupplierInvoice: async (payload: {
    supplier_invoice_number: string;
    purchase_order_id?: string | null;
    goods_receipt_id?: string | null;
    supplier_id?: string | null;
    supplier_name: string;
    supplier_nif?: string | null;
    issue_date?: string | null;
    due_date?: string | null;
    currency?: string;
    apply_withholding?: boolean;
    withholding_rate?: string;
    expense_account_code?: string;
    cost_center_ref?: string | null;
    auto_post?: boolean;
    notes?: string | null;
    items: Array<{
      product_id?: string | null;
      description: string;
      quantity: string;
      unit_cost: string;
      tax_rate?: string;
    }>;
  }): Promise<SupplierInvoice> =>
    (await apiClient.post<SupplierInvoice>('/api/v1/inventory/purchases/invoices', payload)).data,

  postSupplierInvoice: async (id: string): Promise<SupplierInvoice> =>
    (await apiClient.post<SupplierInvoice>(`/api/v1/inventory/purchases/invoices/${id}/post`)).data,

  listLogisticsDocuments: async (docType?: string): Promise<InternalLogisticsDocument[]> =>
    (
      await apiClient.get<InternalLogisticsDocument[]>('/api/v1/inventory/logistics/documents', {
        params: docType && docType !== 'ALL' ? { doc_type: docType } : undefined,
      })
    ).data,

  createLogisticsDocument: async (payload: {
    doc_type: InternalLogisticsDocType;
    document_date?: string | null;
    source_warehouse_id?: string | null;
    destination_warehouse_id?: string | null;
    entity_id?: string | null;
    entity_name?: string | null;
    cost_center_ref?: string | null;
    department?: string | null;
    vehicle_plate?: string | null;
    driver_name?: string | null;
    loading_address?: string | null;
    unloading_address?: string | null;
    notes?: string | null;
    auto_post?: boolean;
    items: Array<{
      product_id: string;
      description?: string;
      quantity: string;
      batch_number?: string | null;
    }>;
  }): Promise<InternalLogisticsDocument> =>
    (
      await apiClient.post<InternalLogisticsDocument>(
        '/api/v1/inventory/logistics/documents',
        payload
      )
    ).data,

  postLogisticsDocument: async (id: string): Promise<InternalLogisticsDocument> =>
    (await apiClient.post<InternalLogisticsDocument>(`/api/v1/inventory/logistics/documents/${id}/post`))
      .data,

  cancelLogisticsDocument: async (id: string): Promise<void> => {
    await apiClient.post(`/api/v1/inventory/logistics/documents/${id}/cancel`);
  },
};
