CREATE TABLE IF NOT EXISTS kudiba_core.scheduled_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
    job_code VARCHAR(64) NOT NULL,
    name VARCHAR(200) NOT NULL,
    job_type VARCHAR(48) NOT NULL,
    schedule_preset VARCHAR(32) NOT NULL DEFAULT 'DAILY_08:00',
    channel VARCHAR(24) NOT NULL DEFAULT 'EMAIL',
    recipients TEXT,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    last_run_at TIMESTAMPTZ,
    last_status VARCHAR(24),
    last_summary TEXT,
    next_run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_tenant_scheduled_job_code UNIQUE (tenant_id, job_code),
    CONSTRAINT ck_scheduled_job_type CHECK (
        job_type IN (
            'CONTRACT_BILLING',
            'OVERDUE_INVOICE_ALERTS',
            'ASSET_DEPRECIATION_REMINDER',
            'SAFT_IVA_REMINDER',
            'EXECUTIVE_DIGEST'
        )
    )
);

CREATE TABLE IF NOT EXISTS kudiba_core.scheduled_job_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
    job_id UUID NOT NULL REFERENCES kudiba_core.scheduled_jobs(id) ON DELETE CASCADE,
    job_code VARCHAR(64) NOT NULL,
    job_name VARCHAR(200) NOT NULL,
    job_type VARCHAR(48) NOT NULL,
    trigger_source VARCHAR(24) NOT NULL DEFAULT 'MANUAL',
    status VARCHAR(24) NOT NULL DEFAULT 'SUCCESS',
    duration_ms INTEGER NOT NULL DEFAULT 0,
    items_processed INTEGER NOT NULL DEFAULT 0,
    summary TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    executed_by VARCHAR(160),
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_tenant_next
    ON kudiba_core.scheduled_jobs(tenant_id, is_enabled, next_run_at);
CREATE INDEX IF NOT EXISTS idx_scheduled_job_runs_tenant
    ON kudiba_core.scheduled_job_runs(tenant_id, started_at DESC);

ALTER TABLE kudiba_core.scheduled_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE kudiba_core.scheduled_jobs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_core.scheduled_jobs;
CREATE POLICY tenant_isolation_policy ON kudiba_core.scheduled_jobs
    USING (tenant_id = get_current_tenant_id())
    WITH CHECK (tenant_id = get_current_tenant_id());

ALTER TABLE kudiba_core.scheduled_job_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE kudiba_core.scheduled_job_runs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_core.scheduled_job_runs;
CREATE POLICY tenant_isolation_policy ON kudiba_core.scheduled_job_runs
    USING (tenant_id = get_current_tenant_id())
    WITH CHECK (tenant_id = get_current_tenant_id());
