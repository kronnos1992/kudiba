ALTER TABLE kudiba_treasury.invoice_payables
    ADD COLUMN IF NOT EXISTS source_document_ref VARCHAR(120);

CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_payables_tenant_source_ref
    ON kudiba_treasury.invoice_payables(tenant_id, source_document_ref)
    WHERE source_document_ref IS NOT NULL;
