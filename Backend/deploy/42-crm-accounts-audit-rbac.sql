CREATE TABLE IF NOT EXISTS kudiba_core.crm_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
    account_code VARCHAR(64) NOT NULL,
    name VARCHAR(255) NOT NULL,
    trade_name VARCHAR(255),
    nif VARCHAR(64),
    relationship_type VARCHAR(24) NOT NULL DEFAULT 'CUSTOMER',
    industry VARCHAR(120),
    company_size VARCHAR(32),
    credit_limit NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
    email VARCHAR(255),
    phone VARCHAR(64),
    website VARCHAR(255),
    address TEXT,
    city VARCHAR(128),
    owner_salesperson_id UUID REFERENCES kudiba_core.crm_salespeople(id) ON DELETE SET NULL,
    external_entity_id UUID,
    tags TEXT[] NOT NULL DEFAULT '{}',
    notes TEXT,
    created_by VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_tenant_crm_account_code UNIQUE (tenant_id, account_code),
    CONSTRAINT ck_crm_account_relationship CHECK (relationship_type IN ('CUSTOMER', 'SUPPLIER', 'BOTH', 'LEAD'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_accounts_tenant_nif
    ON kudiba_core.crm_accounts(tenant_id, UPPER(TRIM(nif)))
    WHERE nif IS NOT NULL AND TRIM(nif) <> '';

CREATE INDEX IF NOT EXISTS idx_crm_accounts_tenant
    ON kudiba_core.crm_accounts(tenant_id, relationship_type, created_at DESC);

ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES kudiba_core.crm_accounts(id) ON DELETE SET NULL;
ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS role_in_account VARCHAR(32);
ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS is_primary BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE kudiba_core.crm_opportunities
    ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES kudiba_core.crm_accounts(id) ON DELETE SET NULL;

ALTER TABLE kudiba_core.crm_salespeople
    ADD COLUMN IF NOT EXISTS user_id VARCHAR(160);

CREATE TABLE IF NOT EXISTS kudiba_core.crm_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
    entity_type VARCHAR(32) NOT NULL,
    entity_id UUID NOT NULL,
    action VARCHAR(48) NOT NULL,
    actor VARCHAR(160),
    summary TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crm_audit_logs_tenant_time
    ON kudiba_core.crm_audit_logs(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_audit_logs_entity
    ON kudiba_core.crm_audit_logs(tenant_id, entity_type, entity_id);

ALTER TABLE kudiba_core.crm_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE kudiba_core.crm_accounts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_core.crm_accounts;
CREATE POLICY tenant_isolation_policy ON kudiba_core.crm_accounts
    USING (tenant_id = get_current_tenant_id())
    WITH CHECK (tenant_id = get_current_tenant_id());

ALTER TABLE kudiba_core.crm_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE kudiba_core.crm_audit_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_core.crm_audit_logs;
CREATE POLICY tenant_isolation_policy ON kudiba_core.crm_audit_logs
    USING (tenant_id = get_current_tenant_id())
    WITH CHECK (tenant_id = get_current_tenant_id());
