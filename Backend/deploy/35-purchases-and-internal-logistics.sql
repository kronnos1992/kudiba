ALTER TYPE kudiba_inventory.stock_movement_kind ADD VALUE IF NOT EXISTS 'OUT_CONSUMPTION';
ALTER TYPE kudiba_inventory.stock_movement_kind ADD VALUE IF NOT EXISTS 'OUT_CONSIGNMENT';
ALTER TYPE kudiba_inventory.stock_movement_kind ADD VALUE IF NOT EXISTS 'IN_RETURN';
ALTER TYPE kudiba_inventory.stock_movement_kind ADD VALUE IF NOT EXISTS 'OUT_RETURN';

CREATE TABLE IF NOT EXISTS kudiba_inventory.purchase_requisitions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    requisition_number VARCHAR(64) NOT NULL,
    department VARCHAR(120) NOT NULL DEFAULT 'Operações',
    cost_center_ref VARCHAR(120),
    requester_name VARCHAR(160) NOT NULL,
    needed_by_date DATE,
    status VARCHAR(32) NOT NULL DEFAULT 'SUBMITTED',
    notes TEXT,
    approved_by VARCHAR(160),
    approved_at TIMESTAMPTZ,
    created_by VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, requisition_number)
);

CREATE TABLE IF NOT EXISTS kudiba_inventory.purchase_requisition_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    requisition_id UUID NOT NULL REFERENCES kudiba_inventory.purchase_requisitions(id) ON DELETE CASCADE,
    product_id UUID REFERENCES kudiba_inventory.products(id) ON DELETE SET NULL,
    description VARCHAR(255) NOT NULL,
    quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
    estimated_unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
    unit_of_measure VARCHAR(32) NOT NULL DEFAULT 'UN'
);

CREATE TABLE IF NOT EXISTS kudiba_inventory.purchase_quotes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    quote_number VARCHAR(64) NOT NULL,
    requisition_id UUID REFERENCES kudiba_inventory.purchase_requisitions(id) ON DELETE SET NULL,
    supplier_id UUID REFERENCES kudiba_inventory.entities(id) ON DELETE SET NULL,
    supplier_name VARCHAR(255) NOT NULL,
    supplier_nif VARCHAR(64),
    valid_until DATE,
    currency VARCHAR(3) NOT NULL DEFAULT 'AOA',
    total_amount NUMERIC(18, 4) NOT NULL DEFAULT 0,
    status VARCHAR(32) NOT NULL DEFAULT 'RECEIVED',
    notes TEXT,
    created_by VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, quote_number)
);

CREATE TABLE IF NOT EXISTS kudiba_inventory.purchase_quote_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    quote_id UUID NOT NULL REFERENCES kudiba_inventory.purchase_quotes(id) ON DELETE CASCADE,
    product_id UUID REFERENCES kudiba_inventory.products(id) ON DELETE SET NULL,
    description VARCHAR(255) NOT NULL,
    quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(18, 4) NOT NULL DEFAULT 0,
    tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 14.00,
    line_total NUMERIC(18, 4) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS kudiba_inventory.purchase_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    order_number VARCHAR(64) NOT NULL,
    requisition_id UUID REFERENCES kudiba_inventory.purchase_requisitions(id) ON DELETE SET NULL,
    quote_id UUID REFERENCES kudiba_inventory.purchase_quotes(id) ON DELETE SET NULL,
    supplier_id UUID REFERENCES kudiba_inventory.entities(id) ON DELETE SET NULL,
    supplier_name VARCHAR(255) NOT NULL,
    supplier_nif VARCHAR(64),
    warehouse_id UUID REFERENCES kudiba_inventory.warehouses(id) ON DELETE SET NULL,
    order_date DATE NOT NULL DEFAULT CURRENT_DATE,
    expected_delivery_date DATE,
    currency VARCHAR(3) NOT NULL DEFAULT 'AOA',
    subtotal NUMERIC(18, 4) NOT NULL DEFAULT 0,
    tax_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
    total_amount NUMERIC(18, 4) NOT NULL DEFAULT 0,
    status VARCHAR(32) NOT NULL DEFAULT 'APPROVED',
    notes TEXT,
    created_by VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, order_number)
);

CREATE TABLE IF NOT EXISTS kudiba_inventory.purchase_order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    order_id UUID NOT NULL REFERENCES kudiba_inventory.purchase_orders(id) ON DELETE CASCADE,
    product_id UUID REFERENCES kudiba_inventory.products(id) ON DELETE SET NULL,
    description VARCHAR(255) NOT NULL,
    quantity_ordered NUMERIC(18, 4) NOT NULL CHECK (quantity_ordered > 0),
    quantity_received NUMERIC(18, 4) NOT NULL DEFAULT 0,
    unit_of_measure VARCHAR(32) NOT NULL DEFAULT 'UN',
    unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
    tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 14.00,
    line_total NUMERIC(18, 4) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS kudiba_inventory.goods_receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    receipt_number VARCHAR(64) NOT NULL,
    purchase_order_id UUID REFERENCES kudiba_inventory.purchase_orders(id) ON DELETE SET NULL,
    supplier_id UUID REFERENCES kudiba_inventory.entities(id) ON DELETE SET NULL,
    supplier_name VARCHAR(255) NOT NULL,
    warehouse_id UUID NOT NULL REFERENCES kudiba_inventory.warehouses(id),
    supplier_delivery_note VARCHAR(120),
    received_date DATE NOT NULL DEFAULT CURRENT_DATE,
    total_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
    status VARCHAR(32) NOT NULL DEFAULT 'POSTED',
    notes TEXT,
    created_by VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, receipt_number)
);

CREATE TABLE IF NOT EXISTS kudiba_inventory.goods_receipt_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    receipt_id UUID NOT NULL REFERENCES kudiba_inventory.goods_receipts(id) ON DELETE CASCADE,
    order_item_id UUID REFERENCES kudiba_inventory.purchase_order_items(id) ON DELETE SET NULL,
    product_id UUID REFERENCES kudiba_inventory.products(id) ON DELETE SET NULL,
    description VARCHAR(255) NOT NULL,
    quantity_received NUMERIC(18, 4) NOT NULL CHECK (quantity_received > 0),
    unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
    line_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
    batch_number VARCHAR(100),
    expiry_date DATE,
    stock_movement_id UUID REFERENCES kudiba_inventory.stock_movements(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS kudiba_inventory.supplier_invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    internal_number VARCHAR(64) NOT NULL,
    supplier_invoice_number VARCHAR(120) NOT NULL,
    purchase_order_id UUID REFERENCES kudiba_inventory.purchase_orders(id) ON DELETE SET NULL,
    goods_receipt_id UUID REFERENCES kudiba_inventory.goods_receipts(id) ON DELETE SET NULL,
    supplier_id UUID REFERENCES kudiba_inventory.entities(id) ON DELETE SET NULL,
    supplier_name VARCHAR(255) NOT NULL,
    supplier_nif VARCHAR(64),
    issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
    due_date DATE NOT NULL DEFAULT (CURRENT_DATE + INTERVAL '30 days')::date,
    currency VARCHAR(3) NOT NULL DEFAULT 'AOA',
    subtotal NUMERIC(18, 4) NOT NULL DEFAULT 0,
    vat_deductible NUMERIC(18, 4) NOT NULL DEFAULT 0,
    withholding_rate NUMERIC(5, 2) NOT NULL DEFAULT 0,
    withholding_amount NUMERIC(18, 4) NOT NULL DEFAULT 0,
    gross_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
    net_payable NUMERIC(18, 4) NOT NULL DEFAULT 0,
    expense_account_code VARCHAR(32) NOT NULL DEFAULT '21.1',
    cost_center_ref VARCHAR(120),
    status VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
    notes TEXT,
    created_by VARCHAR(160),
    posted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, internal_number)
);

CREATE TABLE IF NOT EXISTS kudiba_inventory.supplier_invoice_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    supplier_invoice_id UUID NOT NULL REFERENCES kudiba_inventory.supplier_invoices(id) ON DELETE CASCADE,
    product_id UUID REFERENCES kudiba_inventory.products(id) ON DELETE SET NULL,
    description VARCHAR(255) NOT NULL,
    quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
    unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
    tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 14.00,
    tax_amount NUMERIC(18, 4) NOT NULL DEFAULT 0,
    line_total NUMERIC(18, 4) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS kudiba_inventory.internal_logistics_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    document_number VARCHAR(64) NOT NULL,
    doc_type VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
    document_date DATE NOT NULL DEFAULT CURRENT_DATE,
    source_warehouse_id UUID REFERENCES kudiba_inventory.warehouses(id) ON DELETE SET NULL,
    destination_warehouse_id UUID REFERENCES kudiba_inventory.warehouses(id) ON DELETE SET NULL,
    entity_id UUID REFERENCES kudiba_inventory.entities(id) ON DELETE SET NULL,
    entity_name VARCHAR(255),
    cost_center_ref VARCHAR(120),
    department VARCHAR(120),
    vehicle_plate VARCHAR(64),
    driver_name VARCHAR(160),
    loading_address TEXT,
    unloading_address TEXT,
    total_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
    notes TEXT,
    created_by VARCHAR(160),
    posted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, document_number)
);

CREATE TABLE IF NOT EXISTS kudiba_inventory.internal_logistics_document_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    document_id UUID NOT NULL REFERENCES kudiba_inventory.internal_logistics_documents(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES kudiba_inventory.products(id),
    description VARCHAR(255) NOT NULL,
    quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
    unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
    line_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
    batch_number VARCHAR(100),
    stock_movement_id UUID REFERENCES kudiba_inventory.stock_movements(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_purchase_requisitions_tenant ON kudiba_inventory.purchase_requisitions(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_quotes_tenant ON kudiba_inventory.purchase_quotes(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_tenant ON kudiba_inventory.purchase_orders(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_goods_receipts_tenant ON kudiba_inventory.goods_receipts(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_supplier_invoices_tenant ON kudiba_inventory.supplier_invoices(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_internal_logistics_tenant ON kudiba_inventory.internal_logistics_documents(tenant_id, doc_type, created_at DESC);
