CREATE TABLE IF NOT EXISTS kudiba_core.commercial_contracts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
    contract_number VARCHAR(64) NOT NULL,
    title VARCHAR(255) NOT NULL,
    contract_type VARCHAR(24) NOT NULL DEFAULT 'CUSTOMER',
    category VARCHAR(32) NOT NULL DEFAULT 'RETAINER',
    counterparty_name VARCHAR(255) NOT NULL,
    counterparty_nif VARCHAR(64),
    counterparty_email VARCHAR(255),
    counterparty_phone VARCHAR(64),
    counterparty_address TEXT,
    billing_cycle VARCHAR(24) NOT NULL DEFAULT 'MONTHLY',
    currency VARCHAR(3) NOT NULL DEFAULT 'AOA',
    amount_net NUMERIC(18, 2) NOT NULL CHECK (amount_net > 0),
    tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 14.00 CHECK (tax_rate >= 0 AND tax_rate <= 100),
    tax_exemption_code VARCHAR(16),
    is_service BOOLEAN NOT NULL DEFAULT TRUE,
    apply_withholding BOOLEAN NOT NULL DEFAULT FALSE,
    withholding_rate NUMERIC(5, 2) NOT NULL DEFAULT 6.50,
    apply_stamp_duty BOOLEAN NOT NULL DEFAULT FALSE,
    stamp_duty_rate NUMERIC(5, 2),
    series_code VARCHAR(32) NOT NULL DEFAULT 'A',
    document_type VARCHAR(10) NOT NULL DEFAULT 'FT',
    auto_bill BOOLEAN NOT NULL DEFAULT TRUE,
    auto_renew BOOLEAN NOT NULL DEFAULT FALSE,
    renewal_notice_days INTEGER NOT NULL DEFAULT 30 CHECK (renewal_notice_days >= 0),
    start_date DATE NOT NULL DEFAULT CURRENT_DATE,
    end_date DATE,
    next_billing_date DATE NOT NULL DEFAULT CURRENT_DATE,
    last_billed_at TIMESTAMPTZ,
    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    description TEXT,
    notes TEXT,
    created_by VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_tenant_commercial_contract_number UNIQUE (tenant_id, contract_number),
    CONSTRAINT ck_commercial_contract_type CHECK (contract_type IN ('CUSTOMER', 'SUPPLIER')),
    CONSTRAINT ck_commercial_contract_cycle CHECK (billing_cycle IN ('MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL', 'ONE_TIME')),
    CONSTRAINT ck_commercial_contract_status CHECK (status IN ('DRAFT', 'ACTIVE', 'SUSPENDED', 'EXPIRED', 'CANCELLED'))
);

CREATE TABLE IF NOT EXISTS kudiba_core.commercial_contract_billings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
    contract_id UUID NOT NULL REFERENCES kudiba_core.commercial_contracts(id) ON DELETE CASCADE,
    period_key VARCHAR(32) NOT NULL,
    billing_date DATE NOT NULL DEFAULT CURRENT_DATE,
    invoice_id UUID REFERENCES kudiba_core.invoices(id) ON DELETE SET NULL,
    invoice_number VARCHAR(64),
    gross_total NUMERIC(18, 2) NOT NULL DEFAULT 0,
    status VARCHAR(24) NOT NULL DEFAULT 'ISSUED',
    error_message TEXT,
    billed_by VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_tenant_contract_period UNIQUE (tenant_id, contract_id, period_key)
);

CREATE INDEX IF NOT EXISTS idx_commercial_contracts_tenant_status
    ON kudiba_core.commercial_contracts(tenant_id, status, next_billing_date);
CREATE INDEX IF NOT EXISTS idx_commercial_contracts_end_date
    ON kudiba_core.commercial_contracts(tenant_id, end_date) WHERE end_date IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_commercial_contract_billings_contract
    ON kudiba_core.commercial_contract_billings(tenant_id, contract_id, created_at DESC);

ALTER TABLE kudiba_core.commercial_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE kudiba_core.commercial_contracts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_core.commercial_contracts;
CREATE POLICY tenant_isolation_policy ON kudiba_core.commercial_contracts
    USING (tenant_id = get_current_tenant_id())
    WITH CHECK (tenant_id = get_current_tenant_id());

ALTER TABLE kudiba_core.commercial_contract_billings ENABLE ROW LEVEL SECURITY;
ALTER TABLE kudiba_core.commercial_contract_billings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_core.commercial_contract_billings;
CREATE POLICY tenant_isolation_policy ON kudiba_core.commercial_contract_billings
    USING (tenant_id = get_current_tenant_id())
    WITH CHECK (tenant_id = get_current_tenant_id());
