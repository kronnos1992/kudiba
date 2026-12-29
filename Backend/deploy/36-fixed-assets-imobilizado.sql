CREATE TABLE IF NOT EXISTS kudiba_accounting.fixed_asset_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    code VARCHAR(32) NOT NULL,
    name VARCHAR(200) NOT NULL,
    pgc_asset_account VARCHAR(32) NOT NULL DEFAULT '11.5',
    pgc_accum_dep_account VARCHAR(32) NOT NULL DEFAULT '18.1',
    pgc_expense_account VARCHAR(32) NOT NULL DEFAULT '73.1',
    annual_rate_pct NUMERIC(6, 2) NOT NULL CHECK (annual_rate_pct > 0 AND annual_rate_pct <= 100),
    useful_life_months INTEGER NOT NULL CHECK (useful_life_months > 0),
    legal_ref VARCHAR(120) NOT NULL DEFAULT 'Decreto Presidencial n.º 207/15',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS kudiba_accounting.fixed_assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    asset_code VARCHAR(64) NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    category_id UUID REFERENCES kudiba_accounting.fixed_asset_categories(id) ON DELETE SET NULL,
    serial_number VARCHAR(120),
    location VARCHAR(200),
    responsible_name VARCHAR(160),
    cost_center_id UUID REFERENCES kudiba_accounting.cost_centers(id) ON DELETE SET NULL,
    supplier_name VARCHAR(255),
    purchase_invoice_ref VARCHAR(120),
    acquisition_date DATE NOT NULL DEFAULT CURRENT_DATE,
    depreciation_start_date DATE NOT NULL DEFAULT CURRENT_DATE,
    acquisition_value NUMERIC(18, 2) NOT NULL CHECK (acquisition_value > 0),
    residual_value NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (residual_value >= 0),
    useful_life_months INTEGER NOT NULL CHECK (useful_life_months > 0),
    annual_rate_pct NUMERIC(6, 2) NOT NULL CHECK (annual_rate_pct > 0 AND annual_rate_pct <= 100),
    accumulated_depreciation NUMERIC(18, 2) NOT NULL DEFAULT 0,
    net_book_value NUMERIC(18, 2) NOT NULL DEFAULT 0,
    pgc_asset_account VARCHAR(32) NOT NULL DEFAULT '11.5',
    pgc_accum_dep_account VARCHAR(32) NOT NULL DEFAULT '18.1',
    pgc_expense_account VARCHAR(32) NOT NULL DEFAULT '73.1',
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    disposal_date DATE,
    disposal_value NUMERIC(18, 2),
    disposal_reason TEXT,
    disposal_journal_entry_id UUID REFERENCES kudiba_accounting.journal_entries(id) ON DELETE SET NULL,
    notes TEXT,
    created_by VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, asset_code)
);

CREATE TABLE IF NOT EXISTS kudiba_accounting.fixed_asset_depreciations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    asset_id UUID NOT NULL REFERENCES kudiba_accounting.fixed_assets(id) ON DELETE CASCADE,
    fiscal_year INTEGER NOT NULL,
    fiscal_month INTEGER NOT NULL CHECK (fiscal_month BETWEEN 1 AND 12),
    period_key VARCHAR(7) NOT NULL,
    depreciation_amount NUMERIC(18, 2) NOT NULL CHECK (depreciation_amount > 0),
    accumulated_after NUMERIC(18, 2) NOT NULL,
    net_book_value_after NUMERIC(18, 2) NOT NULL,
    journal_entry_id UUID REFERENCES kudiba_accounting.journal_entries(id) ON DELETE SET NULL,
    journal_entry_number VARCHAR(64),
    posted_by VARCHAR(160),
    posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, asset_id, period_key)
);

CREATE TABLE IF NOT EXISTS kudiba_accounting.fixed_asset_maintenances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    asset_id UUID NOT NULL REFERENCES kudiba_accounting.fixed_assets(id) ON DELETE CASCADE,
    maintenance_date DATE NOT NULL DEFAULT CURRENT_DATE,
    maintenance_type VARCHAR(32) NOT NULL DEFAULT 'PREVENTIVE',
    supplier_name VARCHAR(255),
    cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
    description TEXT NOT NULL,
    next_maintenance_date DATE,
    invoice_ref VARCHAR(120),
    created_by VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fixed_asset_categories_tenant ON kudiba_accounting.fixed_asset_categories(tenant_id, code);
CREATE INDEX IF NOT EXISTS idx_fixed_assets_tenant ON kudiba_accounting.fixed_assets(tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fixed_asset_depreciations_period ON kudiba_accounting.fixed_asset_depreciations(tenant_id, period_key, asset_id);
CREATE INDEX IF NOT EXISTS idx_fixed_asset_maintenances_asset ON kudiba_accounting.fixed_asset_maintenances(tenant_id, asset_id, maintenance_date DESC);
