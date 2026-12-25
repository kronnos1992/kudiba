ALTER TABLE kudiba_core.users
    ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE kudiba_core.users
    ADD COLUMN IF NOT EXISTS mfa_secret_encrypted TEXT;
ALTER TABLE kudiba_core.users
    ADD COLUMN IF NOT EXISTS mfa_recovery_codes_hash TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE kudiba_core.users
    ADD COLUMN IF NOT EXISTS mfa_verified_at TIMESTAMPTZ;
ALTER TABLE kudiba_core.users
    ADD COLUMN IF NOT EXISTS anonymized_at TIMESTAMPTZ;
ALTER TABLE kudiba_core.users
    ADD COLUMN IF NOT EXISTS anonymized_by UUID;
