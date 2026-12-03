ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS job_title VARCHAR(120);
ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS lead_score INTEGER NOT NULL DEFAULT 0;

ALTER TABLE kudiba_core.crm_opportunities
    ADD COLUMN IF NOT EXISTS lost_reason_code VARCHAR(40);
ALTER TABLE kudiba_core.crm_opportunities
    ADD COLUMN IF NOT EXISTS stage_changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE kudiba_core.crm_opportunities
    ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS kudiba_core.crm_opportunity_stage_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
    opportunity_id UUID NOT NULL REFERENCES kudiba_core.crm_opportunities(id) ON DELETE CASCADE,
    from_stage VARCHAR(32),
    to_stage VARCHAR(32) NOT NULL,
    changed_by VARCHAR(160),
    lost_reason_code VARCHAR(40),
    lost_reason TEXT,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crm_opp_stage_history_opp
    ON kudiba_core.crm_opportunity_stage_history(tenant_id, opportunity_id, changed_at DESC);

ALTER TABLE kudiba_core.crm_opportunity_stage_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE kudiba_core.crm_opportunity_stage_history FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_core.crm_opportunity_stage_history;
CREATE POLICY tenant_isolation_policy ON kudiba_core.crm_opportunity_stage_history
    USING (tenant_id = get_current_tenant_id())
    WITH CHECK (tenant_id = get_current_tenant_id());
