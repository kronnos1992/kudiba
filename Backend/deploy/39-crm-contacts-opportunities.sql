CREATE TABLE IF NOT EXISTS kudiba_core.crm_salespeople (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
    name VARCHAR(160) NOT NULL,
    email VARCHAR(255),
    phone VARCHAR(64),
    commission_rate_pct NUMERIC(5, 2) NOT NULL DEFAULT 5.00 CHECK (commission_rate_pct >= 0 AND commission_rate_pct <= 100),
    monthly_target NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (monthly_target >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS kudiba_core.crm_contacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
    contact_code VARCHAR(64) NOT NULL,
    full_name VARCHAR(200) NOT NULL,
    company_name VARCHAR(255),
    nif VARCHAR(64),
    email VARCHAR(255),
    phone VARCHAR(64),
    address TEXT,
    city VARCHAR(128),
    source VARCHAR(32) NOT NULL DEFAULT 'DIRECT',
    stage VARCHAR(32) NOT NULL DEFAULT 'NEW',
    relationship_type VARCHAR(24) NOT NULL DEFAULT 'CUSTOMER',
    external_entity_id UUID,
    salesperson_id UUID REFERENCES kudiba_core.crm_salespeople(id) ON DELETE SET NULL,
    notes TEXT,
    created_by VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_tenant_crm_contact_code UNIQUE (tenant_id, contact_code),
    CONSTRAINT ck_crm_contact_stage CHECK (stage IN ('NEW', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'DISQUALIFIED')),
    CONSTRAINT ck_crm_contact_relationship CHECK (relationship_type IN ('CUSTOMER', 'SUPPLIER', 'BOTH', 'LEAD'))
);

ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS relationship_type VARCHAR(24) NOT NULL DEFAULT 'CUSTOMER';
ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS external_entity_id UUID;

CREATE TABLE IF NOT EXISTS kudiba_core.crm_opportunities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
    opportunity_code VARCHAR(64) NOT NULL,
    title VARCHAR(255) NOT NULL,
    contact_id UUID REFERENCES kudiba_core.crm_contacts(id) ON DELETE SET NULL,
    customer_name VARCHAR(255) NOT NULL,
    customer_nif VARCHAR(64),
    customer_address TEXT,
    customer_city VARCHAR(128),
    salesperson_id UUID REFERENCES kudiba_core.crm_salespeople(id) ON DELETE SET NULL,
    stage VARCHAR(32) NOT NULL DEFAULT 'LEAD',
    probability_pct INTEGER NOT NULL DEFAULT 20 CHECK (probability_pct >= 0 AND probability_pct <= 100),
    expected_value NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (expected_value >= 0),
    currency VARCHAR(3) NOT NULL DEFAULT 'AOA',
    expected_close_date DATE,
    commission_rate_pct NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (commission_rate_pct >= 0 AND commission_rate_pct <= 100),
    commission_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
    proforma_id UUID REFERENCES kudiba_core.proformas(id) ON DELETE SET NULL,
    proforma_number VARCHAR(64),
    invoice_id UUID REFERENCES kudiba_core.invoices(id) ON DELETE SET NULL,
    invoice_number VARCHAR(64),
    lost_reason TEXT,
    items JSONB NOT NULL DEFAULT '[]'::jsonb,
    notes TEXT,
    created_by VARCHAR(160),
    closed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_tenant_crm_opportunity_code UNIQUE (tenant_id, opportunity_code),
    CONSTRAINT ck_crm_opportunity_stage CHECK (stage IN ('LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'))
);

CREATE TABLE IF NOT EXISTS kudiba_core.crm_activities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
    contact_id UUID REFERENCES kudiba_core.crm_contacts(id) ON DELETE CASCADE,
    opportunity_id UUID REFERENCES kudiba_core.crm_opportunities(id) ON DELETE CASCADE,
    activity_type VARCHAR(32) NOT NULL DEFAULT 'CALL',
    subject VARCHAR(255) NOT NULL,
    description TEXT,
    due_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    status VARCHAR(24) NOT NULL DEFAULT 'OPEN',
    assigned_to VARCHAR(160),
    created_by VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_crm_activity_status CHECK (status IN ('OPEN', 'DONE', 'CANCELLED'))
);

CREATE INDEX IF NOT EXISTS idx_crm_salespeople_tenant
    ON kudiba_core.crm_salespeople(tenant_id, is_active, name);
CREATE INDEX IF NOT EXISTS idx_crm_contacts_tenant
    ON kudiba_core.crm_contacts(tenant_id, stage, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_opportunities_tenant
    ON kudiba_core.crm_opportunities(tenant_id, stage, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_activities_tenant
    ON kudiba_core.crm_activities(tenant_id, status, due_at);

ALTER TABLE kudiba_core.crm_salespeople ENABLE ROW LEVEL SECURITY;
ALTER TABLE kudiba_core.crm_salespeople FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_core.crm_salespeople;
CREATE POLICY tenant_isolation_policy ON kudiba_core.crm_salespeople
    USING (tenant_id = get_current_tenant_id())
    WITH CHECK (tenant_id = get_current_tenant_id());

ALTER TABLE kudiba_core.crm_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE kudiba_core.crm_contacts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_core.crm_contacts;
CREATE POLICY tenant_isolation_policy ON kudiba_core.crm_contacts
    USING (tenant_id = get_current_tenant_id())
    WITH CHECK (tenant_id = get_current_tenant_id());

ALTER TABLE kudiba_core.crm_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE kudiba_core.crm_opportunities FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_core.crm_opportunities;
CREATE POLICY tenant_isolation_policy ON kudiba_core.crm_opportunities
    USING (tenant_id = get_current_tenant_id())
    WITH CHECK (tenant_id = get_current_tenant_id());

ALTER TABLE kudiba_core.crm_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE kudiba_core.crm_activities FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_core.crm_activities;
CREATE POLICY tenant_isolation_policy ON kudiba_core.crm_activities
    USING (tenant_id = get_current_tenant_id())
    WITH CHECK (tenant_id = get_current_tenant_id());
