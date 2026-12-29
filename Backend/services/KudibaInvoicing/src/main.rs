//! =============================================================================
//! KUDIBA ERP — MOTOR FISCAL E MICROSSERVIÇO DE FACTURAÇÃO (RUST)
//! Conformidade: Decreto Presidencial n.º 71/25 de Angola (AGT)
//!
//! Clean Architecture (Hexagonal/Ports & Adapters) + CQRS + Unit of Work,
//! expondo os mesmos contratos do anterior núcleo .NET:
//!   • REST interno (Axum)    → :9090  (reverse proxy do API Gateway)
//!   • gRPC `kudiba.fiscal.v1` (Tonic) → :9091  (Edge POS e Core API)
//! =============================================================================

mod application;
mod config;
mod domain;
mod infrastructure;
mod presentation;
mod state;

use std::net::SocketAddr;

use tokio::net::TcpListener;
use tokio::signal;
use tonic::transport::Server;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use config::Config;
use domain::ports::crypto_signer::CryptoSigner;
use infrastructure::crypto::rsa_signer::RsaCryptoSigner;
use presentation::grpc::fiscal_engine::fiscal_engine_service_server::FiscalEngineServiceServer;
use presentation::grpc::FiscalGrpcService;
use state::AppState;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    // =========================================================================
    // ETAPA 1: LOGS ESTRUTURADOS E TELEMETRIA
    // =========================================================================
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info,kudiba_invoicing=debug".into()),
        )
        .with(tracing_subscriber::fmt::layer().json())
        .init();

    tracing::info!("==================================================================");
    tracing::info!(
        "Iniciando KudibaInvoicing — Motor Fiscal em RUST (v{})",
        env!("CARGO_PKG_VERSION")
    );
    tracing::info!("Conformidade Fiscal: Decreto Presidencial n.º 71/25 de Angola");
    tracing::info!("==================================================================");

    // =========================================================================
    // ETAPA 2: CONFIGURAÇÃO DE AMBIENTE E INJEÇÃO DE DEPENDÊNCIAS
    // =========================================================================
    let config = Config::from_env();
    tracing::info!(
        http_port = config.http_port,
        grpc_port = config.grpc_port,
        db_max_connections = config.db_max_connections,
        agt_key_version = %config.agt_key_version,
        "Configurações carregadas com sucesso"
    );

    let pool = config.connect_pool()?;
    match sqlx::query("SELECT 1").execute(&pool).await {
        Ok(_) => {
            tracing::info!("Ligação ao PostgreSQL (escrita) estabelecida com sucesso.");
            if let Err(err) = ensure_schema(&pool).await {
                tracing::warn!(
                    "Aviso: não foi possível garantir o schema de faturação ({:?}).",
                    err
                );
            }
        }
        Err(err) => tracing::warn!(
            "Aviso: falha inicial na ligação ao PostgreSQL ({:?}). Motor em modo degradado.",
            err
        ),
    }

    let read_pool = config.connect_read_pool()?;
    if config.database_read_url.is_some() {
        match sqlx::query("SELECT 1").execute(&read_pool).await {
            Ok(_) => {
                tracing::info!("Ligação ao PostgreSQL (read-replica) estabelecida com sucesso.")
            }
            Err(err) => tracing::warn!(
                "Aviso: falha inicial na ligação à read-replica ({:?}). Consultas redirecionadas.",
                err
            ),
        }
    }

    let signer = std::sync::Arc::new(RsaCryptoSigner::from_config(&config)?);
    tracing::info!(
        key_version = %signer.key_version(),
        "Chave RSA-2048 do motor fiscal carregada"
    );

    let app_state = AppState::bootstrap_with_read_pool(config.clone(), pool, read_pool, signer)?;

    if !app_state.agt_client.has_basic_auth() {
        match sqlx::query(
            "UPDATE kudiba_core.tenants \
             SET electronic_invoicing_mode = 'SAFT_ONLY', updated_at = NOW() \
             WHERE electronic_invoicing_mode <> 'SAFT_ONLY'",
        )
        .execute(&app_state.pool)
        .await
        {
            Ok(res) => tracing::info!(
                affected = res.rows_affected(),
                "Basic Auth da AGT não configurado: todos os clientes mantidos no modelo SAF-T (AO)."
            ),
            Err(err) => tracing::warn!(
                error = %err,
                "Aviso ao garantir modo SAF-T (AO) no arranque sem Basic Auth da AGT."
            ),
        }
    }

    // =========================================================================
    // ETAPA 3: WORKER ASSÍNCRONO DA TRANSACTIONAL OUTBOX (MENSAGERIA / AUDITORIA)
    // =========================================================================
    let (outbox_shutdown_tx, outbox_shutdown_rx) = tokio::sync::watch::channel(false);
    let worker = app_state.outbox_worker.clone();
    tokio::spawn(async move {
        worker.run_loop(outbox_shutdown_rx).await;
    });

    let (pos_checkout_shutdown_tx, pos_checkout_shutdown_rx) = tokio::sync::watch::channel(false);
    let pos_checkout_worker = app_state.pos_checkout_worker.clone();
    tokio::spawn(async move {
        pos_checkout_worker.run_loop(pos_checkout_shutdown_rx).await;
    });

    let (agt_worker_shutdown_tx, agt_worker_shutdown_rx) = tokio::sync::watch::channel(false);
    let agt_sync_worker = app_state.agt_sync_worker.clone();
    tokio::spawn(async move {
        agt_sync_worker.run_loop(agt_worker_shutdown_rx).await;
    });

    let (contracts_worker_shutdown_tx, mut contracts_worker_shutdown_rx) =
        tokio::sync::watch::channel(false);
    let contracts_service = app_state.commercial_contracts.clone();
    let scheduler_service = app_state.scheduler.clone();
    tokio::spawn(async move {
        let interval_secs: u64 = std::env::var("SCHEDULER_POLL_INTERVAL_SECS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(300);
        let mut ticker =
            tokio::time::interval(std::time::Duration::from_secs(interval_secs.max(60)));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            tokio::select! {
                _ = ticker.tick() => {
                    contracts_service.run_background_cycle().await;
                    scheduler_service.run_due_jobs_all_tenants().await;
                }
                _ = contracts_worker_shutdown_rx.changed() => {
                    if *contracts_worker_shutdown_rx.borrow() {
                        break;
                    }
                }
            }
        }
    });

    // =========================================================================
    // ETAPA 4: SERVIDOR gRPC (CONTRATO kudiba.fiscal.v1)
    // =========================================================================
    let grpc_addr: SocketAddr = ([0, 0, 0, 0], config.grpc_port).into();
    let grpc_service = FiscalGrpcService::new(
        app_state.sign_direct.clone(),
        app_state.verify_signature.clone(),
        app_state.validate_series.clone(),
        app_state.export_saft.clone(),
        app_state.saft_jobs.clone(),
        config.allow_local_contingency,
    );
    let grpc_interceptor = crate::presentation::grpc::grpc_auth_interceptor(
        config.internal_s2s_secret.clone(),
        config.enforce_gateway_signature || config.is_production(),
    );

    tokio::spawn(async move {
        tracing::info!(
            "Servidor gRPC FiscalEngineService a escutar em {}",
            grpc_addr
        );
        let result = Server::builder()
            .add_service(FiscalEngineServiceServer::with_interceptor(
                grpc_service,
                grpc_interceptor,
            ))
            .serve_with_shutdown(grpc_addr, shutdown_signal())
            .await;

        if let Err(err) = result {
            tracing::error!("Servidor gRPC terminou com erro: {}", err);
        }
    });

    // =========================================================================
    // ETAPA 5: SERVIDOR REST INTERNO (AXUM) COM ENCERRAMENTO GRACIOSO
    // =========================================================================
    let http_addr: SocketAddr = ([0, 0, 0, 0], config.http_port).into();
    let http_listener = TcpListener::bind(http_addr).await?;
    tracing::info!(
        "Servidor REST KudibaInvoicing a escutar em http://{}",
        http_addr
    );
    tracing::info!(
        "Documentação interactiva (Swagger UI) em http://{}:{}/swagger",
        http_addr.ip(),
        config.http_port
    );

    axum::serve(http_listener, presentation::http::routes::router(app_state))
        .with_graceful_shutdown(shutdown_signal())
        .await?;

    let _ = outbox_shutdown_tx.send(true);
    let _ = pos_checkout_shutdown_tx.send(true);
    let _ = agt_worker_shutdown_tx.send(true);
    let _ = contracts_worker_shutdown_tx.send(true);
    tracing::info!("KudibaInvoicing encerrado com sucesso.");
    Ok(())
}

/// Encerramento gracioso por SIGINT (Ctrl+C) ou SIGTERM (Docker/Kubernetes)
async fn shutdown_signal() {
    let ctrl_c = async {
        signal::ctrl_c()
            .await
            .expect("falha ao instalar o handler Ctrl+C");
    };

    #[cfg(unix)]
    let terminate = async {
        signal::unix::signal(signal::unix::SignalKind::terminate())
            .expect("falha ao instalar o handler SIGTERM")
            .recv()
            .await;
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {
            tracing::info!("Recebido sinal SIGINT (Ctrl+C). Iniciando encerramento gracioso...");
        },
        _ = terminate => {
            tracing::info!("Recebido sinal SIGTERM (Docker/K8s). Iniciando encerramento gracioso...");
        },
    }
}

async fn ensure_schema(pool: &sqlx::PgPool) -> Result<(), sqlx::Error> {
    if let Err(err) = sqlx::raw_sql(
        r#"
        CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
        CREATE EXTENSION IF NOT EXISTS "pgcrypto";

        CREATE SCHEMA IF NOT EXISTS kudiba_core;
        CREATE SCHEMA IF NOT EXISTS kudiba_audit;

        CREATE OR REPLACE FUNCTION get_current_tenant_id() RETURNS uuid AS $$
        BEGIN
            RETURN NULLIF(current_setting('app.current_tenant', true), '')::uuid;
        EXCEPTION WHEN OTHERS THEN
            RETURN NULL;
        END;
        $$ LANGUAGE plpgsql STABLE;
        "#,
    )
    .execute(pool)
    .await
    {
        tracing::warn!(
            "ensure_schema: preâmbulo (extensões/função RLS) ignorado para role aplicacional: {}",
            err
        );
    }

    sqlx::raw_sql(
        r#"
        CREATE TABLE IF NOT EXISTS kudiba_core.tenants (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            slug VARCHAR(64) UNIQUE NOT NULL,
            company_name VARCHAR(255) NOT NULL,
            trade_name VARCHAR(255),
            nif VARCHAR(20) UNIQUE NOT NULL,
            address_detail TEXT,
            city VARCHAR(128),
            province VARCHAR(128),
            postal_code VARCHAR(32),
            country VARCHAR(2),
            phone VARCHAR(64),
            email VARCHAR(255),
            website VARCHAR(255),
            logo_data_url TEXT,
            alvara_number VARCHAR(64),
            commercial_registry VARCHAR(64),
            share_capital VARCHAR(64),
            currency VARCHAR(3) NOT NULL DEFAULT 'AOA',
            tax_office_code VARCHAR(128),
            agt_cert_number VARCHAR(64),
            default_withholding_rate NUMERIC(5, 2) NOT NULL DEFAULT 6.50,
            invoice_footer_notes TEXT,
            bank_accounts JSONB NOT NULL DEFAULT '[]'::jsonb,
            onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
            status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
            contingency_started_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS kudiba_core.tax_regimes (
            regime_code VARCHAR(32) PRIMARY KEY,
            display_name VARCHAR(64) NOT NULL,
            min_turnover NUMERIC(18, 4) NOT NULL,
            max_turnover NUMERIC(18, 4),
            standard_rate NUMERIC(5, 2) NOT NULL,
            allowed_rates NUMERIC(5, 2)[] NOT NULL,
            requires_credit_note BOOLEAN NOT NULL,
            is_vat_exempt BOOLEAN NOT NULL,
            legal_basis VARCHAR(128) NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT ck_tax_regimes_rate_range CHECK (
                min_turnover >= 0 AND (max_turnover IS NULL OR max_turnover >= min_turnover)
            ),
            CONSTRAINT ck_tax_regimes_exempt_rate CHECK (
                is_vat_exempt = FALSE OR standard_rate = 0.00
            )
        );

        CREATE TABLE IF NOT EXISTS kudiba_core.tax_exemption_codes (
            code VARCHAR(16) PRIMARY KEY,
            description VARCHAR(255) NOT NULL,
            legal_basis VARCHAR(128) NOT NULL,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT ck_tax_exemption_code_format CHECK (code ~ '^M[0-9]{2}$')
        );

        INSERT INTO kudiba_core.tax_regimes (
            regime_code, display_name, min_turnover, max_turnover, standard_rate,
            allowed_rates, requires_credit_note, is_vat_exempt, legal_basis
        ) VALUES
            ('REGIME_EXCLUSAO', 'Regime de Exclusão', 0, 25000000.00, 0.00,
             ARRAY[0.00]::NUMERIC(5,2)[], FALSE, TRUE,
             'Regime de exclusão: sujeito passivo desonerado das obrigações do IVA'),
            ('REGIME_SIMPLIFICADO', 'Regime Simplificado', 25000000.01, 349999999.99, 7.00,
             ARRAY[7.00, 0.00]::NUMERIC(5,2)[], FALSE, FALSE,
             'Regime simplificado de IVA: sem dedução do IVA suportado'),
            ('REGIME_GERAL', 'Regime Geral', 350000000.00, NULL, 14.00,
             ARRAY[14.00, 7.00, 5.00, 0.00]::NUMERIC(5,2)[], TRUE, FALSE,
             'Regime geral de IVA: dedução do IVA suportado (crédito fiscal)')
        ON CONFLICT (regime_code) DO UPDATE SET
            display_name = EXCLUDED.display_name,
            min_turnover = EXCLUDED.min_turnover,
            max_turnover = EXCLUDED.max_turnover,
            standard_rate = EXCLUDED.standard_rate,
            allowed_rates = EXCLUDED.allowed_rates,
            requires_credit_note = EXCLUDED.requires_credit_note,
            is_vat_exempt = EXCLUDED.is_vat_exempt,
            legal_basis = EXCLUDED.legal_basis;

        INSERT INTO kudiba_core.tax_exemption_codes (code, description, legal_basis) VALUES
            ('M00', 'Isenção nos termos da alínea a) do n.º 1 do art.º 12.º do CIVA', 'art.º 12.º CIVA'),
            ('M02', 'Transmissão de bens e prestação de serviços isentas de IVA', 'art.º 12.º CIVA'),
            ('M04', 'Isenção de bens da Cesta Básica', 'Lei n.º 42/20')
        ON CONFLICT (code) DO UPDATE SET
            description = EXCLUDED.description,
            legal_basis = EXCLUDED.legal_basis;

        ALTER TABLE kudiba_core.tenants
            ADD COLUMN IF NOT EXISTS tax_regime_code VARCHAR(32) DEFAULT 'REGIME_GERAL',
            ADD COLUMN IF NOT EXISTS tax_regime_source VARCHAR(16) NOT NULL DEFAULT 'MANUAL',
            ADD COLUMN IF NOT EXISTS tax_regime_basis_turnover NUMERIC(18, 4),
            ADD COLUMN IF NOT EXISTS tax_regime_resolved_at TIMESTAMPTZ,
            ADD COLUMN IF NOT EXISTS tax_regime_resolved_year INT,
            ADD COLUMN IF NOT EXISTS trade_name VARCHAR(255),
            ADD COLUMN IF NOT EXISTS address_detail TEXT,
            ADD COLUMN IF NOT EXISTS city VARCHAR(128),
            ADD COLUMN IF NOT EXISTS province VARCHAR(128),
            ADD COLUMN IF NOT EXISTS postal_code VARCHAR(32),
            ADD COLUMN IF NOT EXISTS country VARCHAR(2),
            ADD COLUMN IF NOT EXISTS phone VARCHAR(64),
            ADD COLUMN IF NOT EXISTS email VARCHAR(255),
            ADD COLUMN IF NOT EXISTS website VARCHAR(255),
            ADD COLUMN IF NOT EXISTS logo_data_url TEXT,
            ADD COLUMN IF NOT EXISTS alvara_number VARCHAR(64),
            ADD COLUMN IF NOT EXISTS commercial_registry VARCHAR(64),
            ADD COLUMN IF NOT EXISTS share_capital VARCHAR(64),
            ADD COLUMN IF NOT EXISTS currency VARCHAR(3) NOT NULL DEFAULT 'AOA',
            ADD COLUMN IF NOT EXISTS tax_office_code VARCHAR(128),
            ADD COLUMN IF NOT EXISTS agt_cert_number VARCHAR(64),
            ADD COLUMN IF NOT EXISTS default_withholding_rate NUMERIC(5, 2) NOT NULL DEFAULT 6.50,
            ADD COLUMN IF NOT EXISTS invoice_footer_notes TEXT,
            ADD COLUMN IF NOT EXISTS bank_accounts JSONB NOT NULL DEFAULT '[]'::jsonb,
            ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS license_valid_until TIMESTAMPTZ,
            ADD COLUMN IF NOT EXISTS subscribed_modules TEXT[],
            ADD COLUMN IF NOT EXISTS database_connections JSONB NOT NULL DEFAULT '{}'::jsonb,
            ADD COLUMN IF NOT EXISTS electronic_invoicing_mode VARCHAR(16) NOT NULL DEFAULT 'SAFT_ONLY',
            ADD COLUMN IF NOT EXISTS fe_adhesion_date TIMESTAMPTZ;

        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'ck_tenants_electronic_invoicing_mode'
            ) THEN
                ALTER TABLE kudiba_core.tenants
                    ADD CONSTRAINT ck_tenants_electronic_invoicing_mode
                    CHECK (electronic_invoicing_mode IN ('SAFT_ONLY', 'FE_ENABLED'));
            END IF;
        END;
        $$;

        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'fk_tenants_tax_regime'
            ) THEN
                ALTER TABLE kudiba_core.tenants
                    ADD CONSTRAINT fk_tenants_tax_regime
                    FOREIGN KEY (tax_regime_code)
                    REFERENCES kudiba_core.tax_regimes(regime_code)
                    ON DELETE RESTRICT;
            END IF;
        END;
        $$;

        CREATE TABLE IF NOT EXISTS kudiba_core.series_fiscais (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
            document_type VARCHAR(10) NOT NULL,
            series_code VARCHAR(32) NOT NULL,
            fiscal_year INT NOT NULL,
            current_sequence BIGINT NOT NULL DEFAULT 0,
            last_hash VARCHAR(256) NOT NULL DEFAULT '',
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_tenant_series UNIQUE (tenant_id, document_type, series_code, fiscal_year)
        );

        CREATE TABLE IF NOT EXISTS kudiba_core.invoices (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
            series_id UUID NOT NULL REFERENCES kudiba_core.series_fiscais(id) ON DELETE RESTRICT,
            document_number VARCHAR(64) NOT NULL,
            sequence_number BIGINT NOT NULL,
            document_type VARCHAR(10) NOT NULL,
            issuer_nif VARCHAR(20) NOT NULL,
            issuer_address TEXT NOT NULL,
            issuer_city VARCHAR(128) NOT NULL,
            issuer_country VARCHAR(2) NOT NULL,
            customer_name VARCHAR(255) NOT NULL,
            customer_nif VARCHAR(32) NOT NULL DEFAULT 'Consumidor Final',
            customer_address TEXT,
            customer_city VARCHAR(128),
            customer_country VARCHAR(2),
            source_document_number VARCHAR(64),
            payment_methods TEXT[] NOT NULL DEFAULT '{}',
            currency VARCHAR(3) NOT NULL DEFAULT 'AOA',
            net_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            tax_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            gross_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            withholding_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            stamp_duty_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            hash_sha256 VARCHAR(256) NOT NULL,
            signature_rsa_base64 TEXT NOT NULL,
            validation_chars VARCHAR(4) NOT NULL,
            key_version VARCHAR(16) NOT NULL DEFAULT '1',
            is_contingency BOOLEAN NOT NULL DEFAULT FALSE,
            tax_regime_code VARCHAR(32) NOT NULL DEFAULT 'REGIME_GERAL',
            issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            system_entry_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_tenant_document_number UNIQUE (tenant_id, document_number)
        );

        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'fk_invoices_tax_regime'
            ) THEN
                ALTER TABLE kudiba_core.invoices
                    ADD CONSTRAINT fk_invoices_tax_regime
                    FOREIGN KEY (tax_regime_code)
                    REFERENCES kudiba_core.tax_regimes(regime_code)
                    ON DELETE RESTRICT;
            END IF;
        END;
        $$;

        CREATE TABLE IF NOT EXISTS kudiba_core.invoice_lines (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            invoice_id UUID NOT NULL REFERENCES kudiba_core.invoices(id) ON DELETE CASCADE,
            line_number INT NOT NULL,
            product_code VARCHAR(64) NOT NULL,
            description VARCHAR(255) NOT NULL,
            quantity NUMERIC(14, 4) NOT NULL,
            unit_price NUMERIC(18, 4) NOT NULL,
            discount_amount NUMERIC(18, 4) NOT NULL DEFAULT 0,
            tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 14.00,
            tax_exemption_code VARCHAR(16),
            line_total NUMERIC(18, 4) NOT NULL,
            is_service BOOLEAN NOT NULL DEFAULT FALSE,
            service_type VARCHAR(48),
            subject_to_withholding BOOLEAN NOT NULL DEFAULT FALSE,
            withholding_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
            withholding_amount NUMERIC(18, 4) NOT NULL DEFAULT 0.00,
            CONSTRAINT uq_invoice_line UNIQUE (invoice_id, line_number),
            CONSTRAINT ck_invoice_line_tax_rate_non_negative CHECK (tax_rate >= 0),
            CONSTRAINT ck_invoice_line_exemption_coherent CHECK (
                (tax_rate = 0.00 AND tax_exemption_code IS NOT NULL)
                OR (tax_rate > 0.00 AND tax_exemption_code IS NULL)
            )
        );

        ALTER TABLE kudiba_core.invoice_lines
            ADD COLUMN IF NOT EXISTS is_service BOOLEAN NOT NULL DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS service_type VARCHAR(48),
            ADD COLUMN IF NOT EXISTS subject_to_withholding BOOLEAN NOT NULL DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS withholding_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
            ADD COLUMN IF NOT EXISTS withholding_amount NUMERIC(18, 4) NOT NULL DEFAULT 0.00;

        CREATE TABLE IF NOT EXISTS kudiba_core.proformas (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
            document_number VARCHAR(64) NOT NULL,
            customer_name VARCHAR(255) NOT NULL,
            customer_nif VARCHAR(32),
            customer_address TEXT,
            customer_city VARCHAR(128),
            customer_country VARCHAR(2),
            currency VARCHAR(3) NOT NULL DEFAULT 'AOA',
            lines JSONB NOT NULL,
            net_total NUMERIC(18, 4) NOT NULL,
            tax_total NUMERIC(18, 4) NOT NULL,
            gross_total NUMERIC(18, 4) NOT NULL,
            status VARCHAR(16) NOT NULL DEFAULT 'OPEN',
            converted_invoice_id UUID REFERENCES kudiba_core.invoices(id) ON DELETE RESTRICT,
            created_by VARCHAR(128) NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_tenant_proforma_number UNIQUE (tenant_id, document_number),
            CONSTRAINT ck_proforma_status CHECK (status IN ('OPEN', 'CONVERTING', 'CONVERTED')),
            CONSTRAINT ck_proforma_conversion CHECK (
                (status = 'CONVERTED' AND converted_invoice_id IS NOT NULL)
                OR (status <> 'CONVERTED' AND converted_invoice_id IS NULL)
            )
        );

        CREATE INDEX IF NOT EXISTS idx_proformas_tenant_created
            ON kudiba_core.proformas(tenant_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS kudiba_core.invoice_payments (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
            invoice_id UUID NOT NULL REFERENCES kudiba_core.invoices(id) ON DELETE RESTRICT,
            amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
            payment_method VARCHAR(40) NOT NULL,
            payer_name VARCHAR(255) NOT NULL,
            proof_file_name VARCHAR(255),
            proof_content_type VARCHAR(80),
            proof_data BYTEA,
            proof_sha256 VARCHAR(64),
            cashier_user_id VARCHAR(128) NOT NULL,
            received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT ck_invoice_payment_proof CHECK (
                (proof_data IS NULL AND proof_file_name IS NULL AND proof_content_type IS NULL AND proof_sha256 IS NULL)
                OR (proof_data IS NOT NULL AND proof_file_name IS NOT NULL AND proof_content_type IS NOT NULL AND proof_sha256 IS NOT NULL)
            )
        );

        CREATE INDEX IF NOT EXISTS idx_invoice_payments_tenant_invoice
            ON kudiba_core.invoice_payments(tenant_id, invoice_id, received_at DESC);

        CREATE TABLE IF NOT EXISTS kudiba_core.invoice_payment_allocations (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
            invoice_id UUID NOT NULL REFERENCES kudiba_core.invoices(id) ON DELETE RESTRICT,
            payment_method VARCHAR(40) NOT NULL,
            amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_invoice_payment_allocation UNIQUE (invoice_id, payment_method)
        );

        CREATE INDEX IF NOT EXISTS idx_invoice_payment_allocations_tenant_invoice
            ON kudiba_core.invoice_payment_allocations(tenant_id, invoice_id);

        ALTER TABLE kudiba_core.invoice_payment_allocations ENABLE ROW LEVEL SECURITY;
        ALTER TABLE kudiba_core.invoice_payment_allocations FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_core.invoice_payment_allocations;
        CREATE POLICY tenant_isolation_policy ON kudiba_core.invoice_payment_allocations
            USING (tenant_id = get_current_tenant_id())
            WITH CHECK (tenant_id = get_current_tenant_id());

        ALTER TABLE kudiba_core.proformas ENABLE ROW LEVEL SECURITY;
        ALTER TABLE kudiba_core.proformas FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_core.proformas;
        CREATE POLICY tenant_isolation_policy ON kudiba_core.proformas
            USING (tenant_id = get_current_tenant_id())
            WITH CHECK (tenant_id = get_current_tenant_id());

        ALTER TABLE kudiba_core.invoice_payments ENABLE ROW LEVEL SECURITY;
        ALTER TABLE kudiba_core.invoice_payments FORCE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_core.invoice_payments;
        CREATE POLICY tenant_isolation_policy ON kudiba_core.invoice_payments
            USING (tenant_id = get_current_tenant_id())
            WITH CHECK (tenant_id = get_current_tenant_id());

        CREATE OR REPLACE FUNCTION kudiba_core.prevent_invoice_payment_mutation()
        RETURNS TRIGGER AS $$
        BEGIN
            RAISE EXCEPTION 'Registos de pagamento são imutáveis; registe uma operação de correcção.';
        END;
        $$ LANGUAGE plpgsql;

        DROP TRIGGER IF EXISTS trg_prevent_invoice_payment_mutation ON kudiba_core.invoice_payments;
        CREATE TRIGGER trg_prevent_invoice_payment_mutation
            BEFORE UPDATE OR DELETE ON kudiba_core.invoice_payments
            FOR EACH ROW EXECUTE FUNCTION kudiba_core.prevent_invoice_payment_mutation();

        ALTER TABLE kudiba_core.invoices
            ADD COLUMN IF NOT EXISTS issuer_nif VARCHAR(20),
            ADD COLUMN IF NOT EXISTS issuer_address TEXT,
            ADD COLUMN IF NOT EXISTS issuer_city VARCHAR(128),
            ADD COLUMN IF NOT EXISTS issuer_country VARCHAR(2),
            ADD COLUMN IF NOT EXISTS customer_address TEXT,
            ADD COLUMN IF NOT EXISTS customer_city VARCHAR(128),
            ADD COLUMN IF NOT EXISTS customer_country VARCHAR(2),
            ADD COLUMN IF NOT EXISTS source_document_number VARCHAR(64),
            ADD COLUMN IF NOT EXISTS payment_methods TEXT[] NOT NULL DEFAULT '{}',
            ADD COLUMN IF NOT EXISTS withholding_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS stamp_duty_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS vehicle_registration VARCHAR(32),
            ADD COLUMN IF NOT EXISTS carrier_name VARCHAR(255),
            ADD COLUMN IF NOT EXISTS carrier_nif VARCHAR(32),
            ADD COLUMN IF NOT EXISTS load_address TEXT,
            ADD COLUMN IF NOT EXISTS load_city VARCHAR(128),
            ADD COLUMN IF NOT EXISTS load_country VARCHAR(2),
            ADD COLUMN IF NOT EXISTS load_date_time TIMESTAMPTZ,
            ADD COLUMN IF NOT EXISTS unload_address TEXT,
            ADD COLUMN IF NOT EXISTS unload_city VARCHAR(128),
            ADD COLUMN IF NOT EXISTS unload_country VARCHAR(2),
            ADD COLUMN IF NOT EXISTS unload_date_time TIMESTAMPTZ;

        ALTER TABLE kudiba_core.invoice_lines
            ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(18, 4) NOT NULL DEFAULT 0;

        CREATE TABLE IF NOT EXISTS kudiba_core.accounting_outbox (
            event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
            invoice_id UUID NOT NULL REFERENCES kudiba_core.invoices(id) ON DELETE RESTRICT,
            event_type VARCHAR(64) NOT NULL,
            payload JSONB NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            published_at TIMESTAMPTZ,
            CONSTRAINT uq_accounting_outbox_invoice_event UNIQUE (invoice_id, event_type)
        );
        CREATE INDEX IF NOT EXISTS ix_accounting_outbox_pending
            ON kudiba_core.accounting_outbox (created_at)
            WHERE published_at IS NULL;

        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'fk_invoice_line_exemption_code'
            ) THEN
                ALTER TABLE kudiba_core.invoice_lines
                    ADD CONSTRAINT fk_invoice_line_exemption_code
                    FOREIGN KEY (tax_exemption_code)
                    REFERENCES kudiba_core.tax_exemption_codes(code)
                    ON DELETE RESTRICT;
            END IF;
        END;
        $$;

        CREATE TABLE IF NOT EXISTS kudiba_audit.fiscal_audit_trail (
            audit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            table_name VARCHAR(64) NOT NULL,
            action VARCHAR(16) NOT NULL,
            document_reference VARCHAR(64),
            payload JSONB NOT NULL,
            actor_user_id VARCHAR(64),
            ip_address INET,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS kudiba_audit.system_audit_trail (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            module VARCHAR(50) NOT NULL,
            action VARCHAR(100) NOT NULL,
            entity_type VARCHAR(50) NOT NULL,
            entity_id VARCHAR(100),
            document_reference VARCHAR(100),
            actor_user_id VARCHAR(100) DEFAULT 'sistema',
            actor_name VARCHAR(255) DEFAULT 'Sistema / Administrador',
            ip_address INET,
            details JSONB DEFAULT '{}'::jsonb,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_sys_audit_tenant_created ON kudiba_audit.system_audit_trail(tenant_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_sys_audit_module ON kudiba_audit.system_audit_trail(tenant_id, module);
        CREATE INDEX IF NOT EXISTS idx_sys_audit_action ON kudiba_audit.system_audit_trail(tenant_id, action);
        CREATE INDEX IF NOT EXISTS idx_sys_audit_doc_ref ON kudiba_audit.system_audit_trail(tenant_id, document_reference);

        CREATE OR REPLACE FUNCTION kudiba_core.prevent_invoice_mutation()
        RETURNS TRIGGER AS $$
        BEGIN
            INSERT INTO kudiba_audit.fiscal_audit_trail (
                tenant_id, table_name, action, document_reference, payload, actor_user_id, created_at
            ) VALUES (
                OLD.tenant_id, 'invoices', 'ATTEMPTED_' || TG_OP, OLD.document_number,
                row_to_json(OLD)::jsonb,
                COALESCE(NULLIF(current_setting('app.actor_user_id', TRUE), ''), session_user), NOW()
            );
            RETURN NULL;
        END;
        $$ LANGUAGE plpgsql;

        DROP TRIGGER IF EXISTS trg_protect_invoices ON kudiba_core.invoices;
        CREATE TRIGGER trg_protect_invoices
        BEFORE UPDATE OR DELETE ON kudiba_core.invoices
        FOR EACH ROW
        EXECUTE FUNCTION kudiba_core.prevent_invoice_mutation();

        CREATE OR REPLACE FUNCTION kudiba_core.audit_invoice_issue()
        RETURNS TRIGGER AS $$
        BEGIN
            INSERT INTO kudiba_audit.fiscal_audit_trail (
                tenant_id, table_name, action, document_reference, payload, actor_user_id, created_at
            ) VALUES (
                NEW.tenant_id, 'invoices', 'INSERT', NEW.document_number,
                row_to_json(NEW)::jsonb,
                COALESCE(NULLIF(current_setting('app.actor_user_id', TRUE), ''), session_user), NOW()
            );
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        DROP TRIGGER IF EXISTS trg_audit_invoice_issue ON kudiba_core.invoices;
        CREATE TRIGGER trg_audit_invoice_issue
        AFTER INSERT ON kudiba_core.invoices
        FOR EACH ROW
        EXECUTE FUNCTION kudiba_core.audit_invoice_issue();

        CREATE OR REPLACE FUNCTION kudiba_core.prevent_invoice_line_mutation()
        RETURNS TRIGGER AS $$
        DECLARE
            invoice_row kudiba_core.invoices%ROWTYPE;
            changed_line JSONB;
        BEGIN
            IF TG_OP = 'DELETE' THEN
                SELECT * INTO invoice_row FROM kudiba_core.invoices WHERE id = OLD.invoice_id;
                changed_line := row_to_json(OLD)::jsonb;
            ELSE
                SELECT * INTO invoice_row FROM kudiba_core.invoices WHERE id = NEW.invoice_id;
                changed_line := row_to_json(NEW)::jsonb;
            END IF;
            INSERT INTO kudiba_audit.fiscal_audit_trail (
                tenant_id, table_name, action, document_reference, payload, actor_user_id, created_at
            ) VALUES (
                invoice_row.tenant_id, 'invoice_lines', 'ATTEMPTED_' || TG_OP,
                invoice_row.document_number, changed_line,
                COALESCE(NULLIF(current_setting('app.actor_user_id', TRUE), ''), session_user), NOW()
            );
            RETURN NULL;
        END;
        $$ LANGUAGE plpgsql;

        DROP TRIGGER IF EXISTS trg_protect_invoice_lines ON kudiba_core.invoice_lines;
        CREATE TRIGGER trg_protect_invoice_lines
        BEFORE UPDATE OR DELETE ON kudiba_core.invoice_lines
        FOR EACH ROW
        EXECUTE FUNCTION kudiba_core.prevent_invoice_line_mutation();

        CREATE TABLE IF NOT EXISTS kudiba_core.pos_z_reports (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
            fiscal_year INT NOT NULL,
            sequence_number BIGINT NOT NULL,
            z_number VARCHAR(64) NOT NULL,
            closing_date DATE NOT NULL,
            pos_terminal_id VARCHAR(64),
            opened_at TIMESTAMPTZ NOT NULL,
            closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            first_document_number VARCHAR(64),
            last_document_number VARCHAR(64),
            invoices_count BIGINT NOT NULL DEFAULT 0,
            credit_notes_count BIGINT NOT NULL DEFAULT 0,
            gross_sales_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            discounts_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            credit_notes_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            net_sales_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            vat_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            withholding_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            stamp_duty_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            final_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            taxes_summary JSONB NOT NULL DEFAULT '[]',
            payment_methods_summary JSONB NOT NULL DEFAULT '[]',
            actor_user_id VARCHAR(64),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_tenant_z_report_number UNIQUE (tenant_id, z_number),
            CONSTRAINT uq_tenant_z_sequence UNIQUE (tenant_id, fiscal_year, sequence_number)
        );

        CREATE TABLE IF NOT EXISTS kudiba_core.agt_submissions (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
            submission_uuid UUID NOT NULL UNIQUE,
            request_id VARCHAR(128),
            fiscal_year INT NOT NULL,
            fiscal_month INT,
            status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
            result_code INT,
            total_documents INT NOT NULL DEFAULT 0,
            accepted_count INT NOT NULL DEFAULT 0,
            rejected_count INT NOT NULL DEFAULT 0,
            retry_count INT NOT NULL DEFAULT 0,
            max_retries INT NOT NULL DEFAULT 20,
            next_retry_at TIMESTAMPTZ,
            last_error TEXT,
            error_list JSONB NOT NULL DEFAULT '[]'::jsonb,
            submitted_at TIMESTAMPTZ,
            last_polled_at TIMESTAMPTZ,
            completed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_agt_submissions_tenant_status_retry
            ON kudiba_core.agt_submissions(tenant_id, status, next_retry_at);
        CREATE INDEX IF NOT EXISTS idx_agt_submissions_tenant_request_id
            ON kudiba_core.agt_submissions(tenant_id, request_id);

        CREATE TABLE IF NOT EXISTS kudiba_core.agt_submission_items (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            submission_id UUID NOT NULL REFERENCES kudiba_core.agt_submissions(id) ON DELETE CASCADE,
            tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
            invoice_id UUID NOT NULL REFERENCES kudiba_core.invoices(id) ON DELETE RESTRICT,
            document_number VARCHAR(64) NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
            agt_document_status VARCHAR(16),
            error_list JSONB NOT NULL DEFAULT '[]'::jsonb,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_agt_submission_item UNIQUE (submission_id, invoice_id)
        );
        CREATE INDEX IF NOT EXISTS idx_agt_submission_items_tenant_invoice
            ON kudiba_core.agt_submission_items(tenant_id, invoice_id);
        CREATE INDEX IF NOT EXISTS idx_agt_submission_items_submission_doc
            ON kudiba_core.agt_submission_items(submission_id, document_number);

        CREATE TABLE IF NOT EXISTS kudiba_core.tenant_agt_keys (
            tenant_id UUID PRIMARY KEY REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
            encrypted_private_key BYTEA NOT NULL,
            encryption_nonce BYTEA NOT NULL,
            public_key_pem TEXT NOT NULL,
            key_fingerprint_sha256 VARCHAR(64) NOT NULL,
            key_version VARCHAR(32) NOT NULL DEFAULT '1',
            key_source VARCHAR(32) NOT NULL DEFAULT 'AGT_PORTAL',
            updated_by VARCHAR(100),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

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
            CONSTRAINT uq_tenant_commercial_contract_number UNIQUE (tenant_id, contract_number)
        );
        CREATE INDEX IF NOT EXISTS idx_commercial_contracts_tenant_status
            ON kudiba_core.commercial_contracts(tenant_id, status, next_billing_date);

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

        CREATE TABLE IF NOT EXISTS kudiba_core.crm_salespeople (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
            name VARCHAR(160) NOT NULL,
            email VARCHAR(255),
            phone VARCHAR(64),
            commission_rate_pct NUMERIC(5, 2) NOT NULL DEFAULT 5.00,
            monthly_target NUMERIC(18, 2) NOT NULL DEFAULT 0,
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
            CONSTRAINT uq_tenant_crm_contact_code UNIQUE (tenant_id, contact_code)
        );

        ALTER TABLE kudiba_core.crm_salespeople
            ADD COLUMN IF NOT EXISTS user_id VARCHAR(160);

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
            credit_limit NUMERIC(18, 2) NOT NULL DEFAULT 0,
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
            CONSTRAINT uq_tenant_crm_account_code UNIQUE (tenant_id, account_code)
        );

        CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_accounts_tenant_nif
            ON kudiba_core.crm_accounts(tenant_id, UPPER(TRIM(nif)))
            WHERE nif IS NOT NULL AND TRIM(nif) <> '';

        ALTER TABLE kudiba_core.crm_contacts
            ADD COLUMN IF NOT EXISTS relationship_type VARCHAR(24) NOT NULL DEFAULT 'CUSTOMER';
        ALTER TABLE kudiba_core.crm_contacts
            ADD COLUMN IF NOT EXISTS external_entity_id UUID;
        ALTER TABLE kudiba_core.crm_contacts
            ADD COLUMN IF NOT EXISTS job_title VARCHAR(120);
        ALTER TABLE kudiba_core.crm_contacts
            ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';
        ALTER TABLE kudiba_core.crm_contacts
            ADD COLUMN IF NOT EXISTS lead_score INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE kudiba_core.crm_contacts
            ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES kudiba_core.crm_accounts(id) ON DELETE SET NULL;
        ALTER TABLE kudiba_core.crm_contacts
            ADD COLUMN IF NOT EXISTS role_in_account VARCHAR(32);
        ALTER TABLE kudiba_core.crm_contacts
            ADD COLUMN IF NOT EXISTS is_primary BOOLEAN NOT NULL DEFAULT FALSE;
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
            probability_pct INTEGER NOT NULL DEFAULT 20,
            expected_value NUMERIC(18, 2) NOT NULL DEFAULT 0,
            currency VARCHAR(3) NOT NULL DEFAULT 'AOA',
            expected_close_date DATE,
            commission_rate_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
            commission_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
            proforma_id UUID REFERENCES kudiba_core.proformas(id) ON DELETE SET NULL,
            proforma_number VARCHAR(64),
            invoice_id UUID REFERENCES kudiba_core.invoices(id) ON DELETE SET NULL,
            invoice_number VARCHAR(64),
            lost_reason_code VARCHAR(40),
            lost_reason TEXT,
            stage_changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            tags TEXT[] NOT NULL DEFAULT '{}',
            items JSONB NOT NULL DEFAULT '[]'::jsonb,
            notes TEXT,
            created_by VARCHAR(160),
            closed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_tenant_crm_opportunity_code UNIQUE (tenant_id, opportunity_code)
        );

        ALTER TABLE kudiba_core.crm_opportunities
            ADD COLUMN IF NOT EXISTS lost_reason_code VARCHAR(40);
        ALTER TABLE kudiba_core.crm_opportunities
            ADD COLUMN IF NOT EXISTS stage_changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
        ALTER TABLE kudiba_core.crm_opportunities
            ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';
        ALTER TABLE kudiba_core.crm_opportunities
            ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES kudiba_core.crm_accounts(id) ON DELETE SET NULL;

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
        CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_campaigns_tenant_code
            ON kudiba_core.crm_campaigns(tenant_id, campaign_code);
        ALTER TABLE kudiba_core.crm_contacts
            ADD COLUMN IF NOT EXISTS campaign_id UUID REFERENCES kudiba_core.crm_campaigns(id) ON DELETE SET NULL;
        ALTER TABLE kudiba_core.crm_opportunities
            ADD COLUMN IF NOT EXISTS campaign_id UUID REFERENCES kudiba_core.crm_campaigns(id) ON DELETE SET NULL;
        CREATE TABLE IF NOT EXISTS kudiba_core.crm_commission_payouts (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL REFERENCES kudiba_core.tenants(id) ON DELETE RESTRICT,
            opportunity_id UUID NOT NULL REFERENCES kudiba_core.crm_opportunities(id) ON DELETE RESTRICT,
            salesperson_id UUID REFERENCES kudiba_core.crm_salespeople(id) ON DELETE SET NULL,
            amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
            paid_by VARCHAR(160) NOT NULL,
            paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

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
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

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
            CONSTRAINT uq_tenant_scheduled_job_code UNIQUE (tenant_id, job_code)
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

        CREATE INDEX IF NOT EXISTS idx_commercial_contracts_tenant_status
            ON kudiba_core.commercial_contracts(tenant_id, status, next_billing_date);
        CREATE INDEX IF NOT EXISTS idx_commercial_contracts_end_date
            ON kudiba_core.commercial_contracts(tenant_id, end_date) WHERE end_date IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_commercial_contract_billings_contract
            ON kudiba_core.commercial_contract_billings(tenant_id, contract_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_crm_salespeople_tenant
            ON kudiba_core.crm_salespeople(tenant_id, is_active, name);
        CREATE INDEX IF NOT EXISTS idx_crm_contacts_tenant
            ON kudiba_core.crm_contacts(tenant_id, stage, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_crm_opportunities_tenant
            ON kudiba_core.crm_opportunities(tenant_id, stage, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_crm_campaigns_tenant
            ON kudiba_core.crm_campaigns(tenant_id, status, start_date);
        CREATE INDEX IF NOT EXISTS idx_crm_contacts_campaign
            ON kudiba_core.crm_contacts(tenant_id, campaign_id);
        CREATE INDEX IF NOT EXISTS idx_crm_opportunities_campaign
            ON kudiba_core.crm_opportunities(tenant_id, campaign_id);
        CREATE INDEX IF NOT EXISTS idx_crm_commission_payouts_tenant_opportunity
            ON kudiba_core.crm_commission_payouts(tenant_id, opportunity_id, paid_at DESC);
        CREATE INDEX IF NOT EXISTS idx_crm_activities_tenant
            ON kudiba_core.crm_activities(tenant_id, status, due_at);
        CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_tenant_next
            ON kudiba_core.scheduled_jobs(tenant_id, is_enabled, next_run_at);
        CREATE INDEX IF NOT EXISTS idx_scheduled_job_runs_tenant
            ON kudiba_core.scheduled_job_runs(tenant_id, started_at DESC);

        DO $$
        DECLARE
            tbl text;
            tables text[] := ARRAY[
                'commercial_contracts',
                'commercial_contract_billings',
                'crm_salespeople',
                'crm_contacts',
                'crm_opportunities',
                'crm_activities',
                'crm_campaigns',
                'crm_commission_payouts',
                'scheduled_jobs',
                'scheduled_job_runs'
            ];
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'get_current_tenant_id') THEN
                FOREACH tbl IN ARRAY tables LOOP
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

        INSERT INTO kudiba_core.tenants (
            id, slug, company_name, trade_name, nif, address_detail, city, province, country,
            phone, email, website, commercial_registry, share_capital, currency,
            tax_office_code, agt_cert_number, tax_regime_code, default_withholding_rate,
            invoice_footer_notes, bank_accounts, onboarding_completed
        )
        VALUES (
            'a0000000-0000-0000-0000-000000000001',
            'demo',
            'Kudiba Comercial & Serviços Lda',
            'Kudiba Comercial',
            '5001234567',
            'Avenida 4 de Fevereiro, Edifício Baía de Luanda, 7.º Andar',
            'Luanda',
            'Luanda',
            'AO',
            '+244 923 000 000',
            'geral@kudiba.mona-it.ao',
            'https://kudiba.mona-it.ao',
            'CRC Luanda n.º 2026-00412',
            '2.000.000,00 Kz',
            'AOA',
            '1.ª Repartição Fiscal de Luanda',
            'FE/528/AGT/2026',
            'REGIME_GERAL',
            6.50,
            'Os bens e serviços foram colocados à disposição do adquirente na data e local do documento.',
            '[{"bank_name": "Banco Angolano de Investimentos (BAI)", "iban": "AO06.0040.0000.1234.5678.9012.3", "account_number": "123456789.10.001", "swift": "BAIPAOPL", "currency": "AOA", "is_primary": true}]'::jsonb,
            TRUE
        ) ON CONFLICT (slug) DO NOTHING;
        "#,
    )
    .execute(pool)
    .await?;

    Ok(())
}
