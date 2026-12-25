CREATE TABLE IF NOT EXISTS kudiba_core.crm_campaigns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
    campaign_code VARCHAR(64) NOT NULL,
    name VARCHAR(200) NOT NULL,
    channel VARCHAR(48),
    status VARCHAR(24) NOT NULL DEFAULT 'PLANNED',
    start_date DATE,
    end_date DATE,
    budget NUMERIC(18, 2) NOT NULL DEFAULT 0,
    notes TEXT,
    created_by VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE kudiba_core.crm_campaigns ADD COLUMN IF NOT EXISTS campaign_code VARCHAR(64);
ALTER TABLE kudiba_core.crm_campaigns ADD COLUMN IF NOT EXISTS notes TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_campaigns_tenant_code
    ON kudiba_core.crm_campaigns(tenant_id, campaign_code);

ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS campaign_id UUID REFERENCES kudiba_core.crm_campaigns(id) ON DELETE SET NULL;
ALTER TABLE kudiba_core.crm_opportunities
    ADD COLUMN IF NOT EXISTS campaign_id UUID REFERENCES kudiba_core.crm_campaigns(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_crm_campaigns_tenant
    ON kudiba_core.crm_campaigns(tenant_id, status, start_date);
CREATE INDEX IF NOT EXISTS idx_crm_contacts_campaign
    ON kudiba_core.crm_contacts(tenant_id, campaign_id);
CREATE INDEX IF NOT EXISTS idx_crm_opportunities_campaign
    ON kudiba_core.crm_opportunities(tenant_id, campaign_id);

CREATE TABLE IF NOT EXISTS kudiba_core.crm_commission_payouts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
    opportunity_id UUID NOT NULL REFERENCES kudiba_core.crm_opportunities(id) ON DELETE RESTRICT,
    salesperson_id UUID REFERENCES kudiba_core.crm_salespeople(id) ON DELETE SET NULL,
    amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
    paid_by VARCHAR(160) NOT NULL,
    paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crm_commission_payouts_tenant_opportunity
    ON kudiba_core.crm_commission_payouts(tenant_id, opportunity_id, paid_at DESC);

DO $$
DECLARE tbl text;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'get_current_tenant_id') THEN
        FOREACH tbl IN ARRAY ARRAY['crm_campaigns', 'crm_commission_payouts'] LOOP
            BEGIN
                EXECUTE format('ALTER TABLE kudiba_core.%I ENABLE ROW LEVEL SECURITY', tbl);
                EXECUTE format('ALTER TABLE kudiba_core.%I FORCE ROW LEVEL SECURITY', tbl);
                EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_core.%I', tbl);
                EXECUTE format(
                    'CREATE POLICY tenant_isolation_policy ON kudiba_core.%I FOR ALL '
                    'USING (tenant_id = get_current_tenant_id()) '
                    'WITH CHECK (tenant_id = get_current_tenant_id())',
                    tbl
                );
            EXCEPTION WHEN insufficient_privilege THEN
                NULL;
            END;
        END LOOP;
    END IF;
END $$;
