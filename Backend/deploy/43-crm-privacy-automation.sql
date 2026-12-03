ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS consent_email BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS consent_whatsapp BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS consent_phone BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS consent_legal_basis VARCHAR(48);
ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS consent_source VARCHAR(64);
ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS consent_updated_at TIMESTAMPTZ;
ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS anonymized_at TIMESTAMPTZ;
ALTER TABLE kudiba_core.crm_contacts
    ADD COLUMN IF NOT EXISTS anonymized_by VARCHAR(160);
