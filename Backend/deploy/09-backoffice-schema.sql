-- =============================================================================
-- KudibaBackoffice — Esquema de Clientes & Licenças Anuais (B2B)
-- Aplicado na base de dados isolada `kudiba_backoffice`.
--
-- Nota de coerência: o KudibaBackoffice escreve também no `kudiba_auth`
-- (kudiba_core.tenants) para provisionar o tenant e sincronizar o espelho de
-- licença (license_valid_until / subscribed_modules), que é o que o Auth e o
-- Gateway consumem na altura do login e do encaminhamento de pedidos.
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS kudiba_backoffice;

-- -----------------------------------------------------------------------------
-- 1. CLIENTES (empresas subscritoras do Kudiba ERP)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kudiba_backoffice.clients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL UNIQUE,
    company_name VARCHAR(255) NOT NULL,
    nif VARCHAR(20) NOT NULL UNIQUE,
    alvara_number VARCHAR(64),
    alvara_issue_date DATE,
    alvara_expiry_date DATE,
    sector_code VARCHAR(32) NOT NULL DEFAULT 'GERAL',
    accounting_template_code VARCHAR(64) NOT NULL DEFAULT 'PGC_GENERIC',
    contact_name VARCHAR(255),
    contact_email VARCHAR(255),
    contact_phone VARCHAR(32),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE kudiba_backoffice.clients
    ADD COLUMN IF NOT EXISTS alvara_number VARCHAR(64),
    ADD COLUMN IF NOT EXISTS alvara_issue_date DATE,
    ADD COLUMN IF NOT EXISTS alvara_expiry_date DATE,
    ADD COLUMN IF NOT EXISTS sector_code VARCHAR(32) NOT NULL DEFAULT 'GERAL',
    ADD COLUMN IF NOT EXISTS accounting_template_code VARCHAR(64) NOT NULL DEFAULT 'PGC_GENERIC';

-- -----------------------------------------------------------------------------
-- 2. LICENÇAS ANUAIS (períodos de subscrição com módulos escolhidos)
--    Cada renovação cria um novo período; o estado "EXPIRED" é derivado de
--    valid_until < CURRENT_DATE (o Auth bloqueia o login pela data-espelho).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kudiba_backoffice.licenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES kudiba_backoffice.clients(id) ON DELETE CASCADE,
    license_key VARCHAR(64) NOT NULL UNIQUE,
    plan VARCHAR(32) NOT NULL DEFAULT 'STANDARD',
    seats INTEGER NOT NULL DEFAULT 5,
    modules TEXT[] NOT NULL,
    valid_from DATE NOT NULL,
    valid_until DATE NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('ACTIVE', 'SUSPENDED', 'CANCELLED')),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_license_period CHECK (valid_until > valid_from),
    CONSTRAINT ck_license_seats CHECK (seats > 0)
);

CREATE INDEX IF NOT EXISTS idx_licenses_client
    ON kudiba_backoffice.licenses(client_id);
CREATE INDEX IF NOT EXISTS idx_licenses_valid_until
    ON kudiba_backoffice.licenses(valid_until);
CREATE INDEX IF NOT EXISTS idx_licenses_status
    ON kudiba_backoffice.licenses(status);

-- -----------------------------------------------------------------------------
-- 3. CONTEÚDO DO WEBSITE (CMS no-code gerido pelo Backoffice)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kudiba_backoffice.website_content (
    slug VARCHAR(64) PRIMARY KEY DEFAULT 'default',
    content JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by VARCHAR(255),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 4. LEADS E SUBSCRIÇÕES DO WEBSITE (demonstrações, chamadas e newsletter)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kudiba_backoffice.website_leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind VARCHAR(24) NOT NULL DEFAULT 'DEMO'
        CHECK (kind IN ('DEMO', 'CALLBACK', 'NEWSLETTER')),
    name VARCHAR(255),
    company VARCHAR(255),
    nif VARCHAR(32),
    phone VARCHAR(64),
    email VARCHAR(255),
    province VARCHAR(128),
    interest VARCHAR(255),
    status VARCHAR(24) NOT NULL DEFAULT 'NEW'
        CHECK (status IN ('NEW', 'CONTACTED', 'CONVERTED', 'ARCHIVED')),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_website_leads_status
    ON kudiba_backoffice.website_leads(status);
CREATE INDEX IF NOT EXISTS idx_website_leads_created
    ON kudiba_backoffice.website_leads(created_at DESC);
