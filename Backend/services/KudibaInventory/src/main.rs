use std::net::SocketAddr;
use std::time::Duration;
use tokio::signal;
use tracing::info;

use kudiba_inventory::config::Config;
use kudiba_inventory::presentation::http::create_router;
use kudiba_inventory::state::AppState;

const MAX_DB_CONNECT_ATTEMPTS: u32 = 2;
const DB_CONNECT_RETRY_DELAY: Duration = Duration::from_secs(2);

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "kudiba_inventory=info,tower_http=info".into()),
        )
        .init();

    info!("Iniciando KudibaInventory Service (Fase 2)...");

    let config = Config::from_env();
    let pool = connect_with_retry(&config).await?;
    if let Err(err) = ensure_schema(&pool).await {
        tracing::warn!(
            "Aviso: não foi possível garantir o schema kudiba_inventory ({}): continuando em modo degradado.",
            err
        );
    }

    let app_state = AppState::new(config.clone(), pool);

    let (event_shutdown_tx, event_shutdown_rx) = tokio::sync::watch::channel(false);
    let event_consumer = app_state.event_consumer.clone();
    tokio::spawn(async move {
        event_consumer.run_loop(event_shutdown_rx).await;
    });

    let app = create_router(app_state);

    let addr = SocketAddr::from(([0, 0, 0, 0], config.http_port));
    info!("KudibaInventory escutando em http://{}", addr);

    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;

    let _ = event_shutdown_tx.send(true);
    info!("KudibaInventory encerrado com sucesso.");
    Ok(())
}

async fn ensure_schema(pool: &sqlx::PgPool) -> Result<(), sqlx::Error> {
    sqlx::raw_sql(
        r#"
        CREATE SCHEMA IF NOT EXISTS kudiba_inventory;

        DO $$ BEGIN
            CREATE TYPE kudiba_inventory.entity_kind AS ENUM ('CUSTOMER', 'SUPPLIER', 'BOTH');
        EXCEPTION
            WHEN duplicate_object THEN null;
        END $$;

        DO $$ BEGIN
            CREATE TYPE kudiba_inventory.tax_id_kind AS ENUM ('LEGAL_ENTITY', 'NATURAL_PERSON_BI', 'FINAL_CONSUMER', 'FOREIGN');
        EXCEPTION
            WHEN duplicate_object THEN null;
        END $$;

        DO $$ BEGIN
            CREATE TYPE kudiba_inventory.product_kind AS ENUM ('P', 'S', 'O', 'E', 'I');
        EXCEPTION
            WHEN duplicate_object THEN null;
        END $$;

        DO $$ BEGIN
            CREATE TYPE kudiba_inventory.stock_movement_kind AS ENUM (
                'IN_PURCHASE',
                'IN_TRANSFER',
                'IN_ADJUSTMENT',
                'OUT_SALE',
                'OUT_TRANSFER',
                'OUT_WASTE',
                'OUT_ADJUSTMENT'
            );
        EXCEPTION
            WHEN duplicate_object THEN null;
        END $$;

        CREATE TABLE IF NOT EXISTS kudiba_inventory.entities (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            entity_type kudiba_inventory.entity_kind NOT NULL DEFAULT 'CUSTOMER',
            tax_id_type kudiba_inventory.tax_id_kind NOT NULL,
            tax_id VARCHAR(30) NOT NULL,
            name VARCHAR(255) NOT NULL,
            trade_name VARCHAR(255),
            email VARCHAR(255),
            phone VARCHAR(50),
            is_withholding_agent BOOLEAN NOT NULL DEFAULT FALSE,
            country_code VARCHAR(2) NOT NULL DEFAULT 'AO',
            province VARCHAR(100),
            city VARCHAR(100),
            address_detail TEXT,
            iban VARCHAR(34),
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_inventory_tenant_tax_id UNIQUE (tenant_id, tax_id)
        );

        CREATE INDEX IF NOT EXISTS idx_entities_tenant ON kudiba_inventory.entities(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_entities_tax_id ON kudiba_inventory.entities(tenant_id, tax_id);

        CREATE TABLE IF NOT EXISTS kudiba_inventory.warehouses (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            branch_id UUID NOT NULL,
            code VARCHAR(20) NOT NULL,
            name VARCHAR(150) NOT NULL,
            is_default BOOLEAN NOT NULL DEFAULT FALSE,
            address_detail TEXT,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_inventory_warehouse_code UNIQUE (tenant_id, code)
        );

        CREATE INDEX IF NOT EXISTS idx_warehouses_tenant_branch ON kudiba_inventory.warehouses(tenant_id, branch_id);

        CREATE TABLE IF NOT EXISTS kudiba_inventory.products (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            code VARCHAR(50) NOT NULL,
            ref_id VARCHAR(100),
            barcode VARCHAR(50),
            name VARCHAR(255) NOT NULL,
            description TEXT,
            product_type kudiba_inventory.product_kind NOT NULL DEFAULT 'P',
            is_stockable BOOLEAN NOT NULL DEFAULT TRUE,
            track_lots BOOLEAN NOT NULL DEFAULT FALSE,
            unit_of_measure VARCHAR(20) NOT NULL DEFAULT 'UN',
            purchase_unit_of_measure VARCHAR(20) NOT NULL DEFAULT 'UN',
            purchase_conversion_factor NUMERIC(15, 4) NOT NULL DEFAULT 1,
            sale_price NUMERIC(15, 4) NOT NULL DEFAULT 0,
            cost_price NUMERIC(15, 4) NOT NULL DEFAULT 0,
            current_cmp NUMERIC(15, 4) NOT NULL DEFAULT 0,
            tax_type VARCHAR(10) NOT NULL DEFAULT 'IVA',
            tax_code VARCHAR(10) NOT NULL DEFAULT 'NOR',
            tax_percentage NUMERIC(5, 2) NOT NULL DEFAULT 14.00,
            exemption_reason_code VARCHAR(10),
            exemption_reason_text VARCHAR(255),
            has_withholding_tax BOOLEAN NOT NULL DEFAULT FALSE,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_inventory_product_code UNIQUE (tenant_id, code)
        );

        ALTER TABLE kudiba_inventory.products
            ADD COLUMN IF NOT EXISTS purchase_unit_of_measure VARCHAR(20) NOT NULL DEFAULT 'UN',
            ADD COLUMN IF NOT EXISTS purchase_conversion_factor NUMERIC(15, 4) NOT NULL DEFAULT 1;

        CREATE INDEX IF NOT EXISTS idx_products_tenant ON kudiba_inventory.products(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_products_barcode ON kudiba_inventory.products(tenant_id, barcode) WHERE barcode IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_products_ref_id ON kudiba_inventory.products(tenant_id, ref_id) WHERE ref_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_products_type ON kudiba_inventory.products(tenant_id, product_type);

        CREATE TABLE IF NOT EXISTS kudiba_inventory.stock_balances (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            warehouse_id UUID NOT NULL REFERENCES kudiba_inventory.warehouses(id) ON DELETE CASCADE,
            product_id UUID NOT NULL REFERENCES kudiba_inventory.products(id) ON DELETE CASCADE,
            quantity_on_hand NUMERIC(15, 4) NOT NULL DEFAULT 0,
            quantity_reserved NUMERIC(15, 4) NOT NULL DEFAULT 0,
            reorder_point NUMERIC(15, 4) NOT NULL DEFAULT 0,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_inventory_product_warehouse UNIQUE (product_id, warehouse_id)
        );

        CREATE INDEX IF NOT EXISTS idx_stock_balances_warehouse ON kudiba_inventory.stock_balances(warehouse_id);

        CREATE TABLE IF NOT EXISTS kudiba_inventory.product_batches (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            product_id UUID NOT NULL REFERENCES kudiba_inventory.products(id) ON DELETE CASCADE,
            batch_number VARCHAR(100) NOT NULL,
            manufacture_date DATE,
            expiry_date DATE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT uq_inventory_product_batch UNIQUE (product_id, batch_number)
        );

        CREATE TABLE IF NOT EXISTS kudiba_inventory.stock_movements (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            warehouse_id UUID NOT NULL REFERENCES kudiba_inventory.warehouses(id) ON DELETE RESTRICT,
            product_id UUID NOT NULL REFERENCES kudiba_inventory.products(id) ON DELETE RESTRICT,
            supplier_id UUID,
            batch_id UUID REFERENCES kudiba_inventory.product_batches(id) ON DELETE SET NULL,
            movement_type kudiba_inventory.stock_movement_kind NOT NULL,
            quantity NUMERIC(15, 4) NOT NULL,
            unit_cost NUMERIC(15, 4) NOT NULL,
            total_cost NUMERIC(15, 4) NOT NULL,
            resulting_cmp NUMERIC(15, 4) NOT NULL,
            document_ref VARCHAR(50),
            notes TEXT,
            created_by UUID NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE kudiba_inventory.stock_movements
            ADD COLUMN IF NOT EXISTS supplier_id UUID;

        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1
                FROM pg_constraint
                WHERE conname = 'fk_stock_movements_supplier'
                  AND conrelid = 'kudiba_inventory.stock_movements'::regclass
            ) THEN
                ALTER TABLE kudiba_inventory.stock_movements
                    ADD CONSTRAINT fk_stock_movements_supplier
                    FOREIGN KEY (supplier_id)
                    REFERENCES kudiba_inventory.entities(id)
                    ON DELETE RESTRICT;
            END IF;
        END;
        $$;

        CREATE INDEX IF NOT EXISTS idx_stock_movements_tenant ON kudiba_inventory.stock_movements(tenant_id);
        CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON kudiba_inventory.stock_movements(product_id);
        CREATE INDEX IF NOT EXISTS idx_stock_movements_warehouse ON kudiba_inventory.stock_movements(warehouse_id);
        CREATE INDEX IF NOT EXISTS idx_stock_movements_created ON kudiba_inventory.stock_movements(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_stock_movements_supplier
            ON kudiba_inventory.stock_movements(supplier_id)
            WHERE supplier_id IS NOT NULL;
        "#,
    )
    .execute(pool)
    .await?;

    if let Err(err) = sqlx::raw_sql(
        r#"
        ALTER TYPE kudiba_inventory.stock_movement_kind ADD VALUE IF NOT EXISTS 'OUT_CONSUMPTION';
        ALTER TYPE kudiba_inventory.stock_movement_kind ADD VALUE IF NOT EXISTS 'OUT_CONSIGNMENT';
        ALTER TYPE kudiba_inventory.stock_movement_kind ADD VALUE IF NOT EXISTS 'IN_RETURN';
        ALTER TYPE kudiba_inventory.stock_movement_kind ADD VALUE IF NOT EXISTS 'OUT_RETURN';
        "#,
    )
    .execute(pool)
    .await
    {
        tracing::warn!(
            "ensure_schema: ALTER TYPE stock_movement_kind ignorado para role aplicacional: {}",
            err
        );
    }

    sqlx::raw_sql(
        r#"
        CREATE TABLE IF NOT EXISTS kudiba_inventory.purchase_requisitions (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            requisition_number VARCHAR(64) NOT NULL,
            department VARCHAR(120) NOT NULL DEFAULT 'Operações',
            cost_center_ref VARCHAR(120),
            requester_name VARCHAR(160) NOT NULL,
            needed_by_date DATE,
            status VARCHAR(32) NOT NULL DEFAULT 'SUBMITTED',
            notes TEXT,
            approved_by VARCHAR(160),
            approved_at TIMESTAMPTZ,
            created_by VARCHAR(160),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (tenant_id, requisition_number)
        );

        CREATE TABLE IF NOT EXISTS kudiba_inventory.purchase_requisition_items (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            requisition_id UUID NOT NULL REFERENCES kudiba_inventory.purchase_requisitions(id) ON DELETE CASCADE,
            product_id UUID REFERENCES kudiba_inventory.products(id) ON DELETE SET NULL,
            description VARCHAR(255) NOT NULL,
            quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
            estimated_unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
            unit_of_measure VARCHAR(32) NOT NULL DEFAULT 'UN'
        );

        CREATE TABLE IF NOT EXISTS kudiba_inventory.purchase_quotes (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            quote_number VARCHAR(64) NOT NULL,
            requisition_id UUID REFERENCES kudiba_inventory.purchase_requisitions(id) ON DELETE SET NULL,
            supplier_id UUID REFERENCES kudiba_inventory.entities(id) ON DELETE SET NULL,
            supplier_name VARCHAR(255) NOT NULL,
            supplier_nif VARCHAR(64),
            valid_until DATE,
            currency VARCHAR(3) NOT NULL DEFAULT 'AOA',
            total_amount NUMERIC(18, 4) NOT NULL DEFAULT 0,
            status VARCHAR(32) NOT NULL DEFAULT 'RECEIVED',
            notes TEXT,
            created_by VARCHAR(160),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (tenant_id, quote_number)
        );

        CREATE TABLE IF NOT EXISTS kudiba_inventory.purchase_quote_items (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            quote_id UUID NOT NULL REFERENCES kudiba_inventory.purchase_quotes(id) ON DELETE CASCADE,
            product_id UUID REFERENCES kudiba_inventory.products(id) ON DELETE SET NULL,
            description VARCHAR(255) NOT NULL,
            quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
            unit_price NUMERIC(18, 4) NOT NULL DEFAULT 0,
            tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 14.00,
            line_total NUMERIC(18, 4) NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS kudiba_inventory.purchase_orders (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            order_number VARCHAR(64) NOT NULL,
            requisition_id UUID REFERENCES kudiba_inventory.purchase_requisitions(id) ON DELETE SET NULL,
            quote_id UUID REFERENCES kudiba_inventory.purchase_quotes(id) ON DELETE SET NULL,
            supplier_id UUID REFERENCES kudiba_inventory.entities(id) ON DELETE SET NULL,
            supplier_name VARCHAR(255) NOT NULL,
            supplier_nif VARCHAR(64),
            warehouse_id UUID REFERENCES kudiba_inventory.warehouses(id) ON DELETE SET NULL,
            order_date DATE NOT NULL DEFAULT CURRENT_DATE,
            expected_delivery_date DATE,
            currency VARCHAR(3) NOT NULL DEFAULT 'AOA',
            subtotal NUMERIC(18, 4) NOT NULL DEFAULT 0,
            tax_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            total_amount NUMERIC(18, 4) NOT NULL DEFAULT 0,
            status VARCHAR(32) NOT NULL DEFAULT 'APPROVED',
            notes TEXT,
            created_by VARCHAR(160),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (tenant_id, order_number)
        );

        CREATE TABLE IF NOT EXISTS kudiba_inventory.purchase_order_items (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            order_id UUID NOT NULL REFERENCES kudiba_inventory.purchase_orders(id) ON DELETE CASCADE,
            product_id UUID REFERENCES kudiba_inventory.products(id) ON DELETE SET NULL,
            description VARCHAR(255) NOT NULL,
            quantity_ordered NUMERIC(18, 4) NOT NULL CHECK (quantity_ordered > 0),
            quantity_received NUMERIC(18, 4) NOT NULL DEFAULT 0,
            unit_of_measure VARCHAR(32) NOT NULL DEFAULT 'UN',
            unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
            tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 14.00,
            line_total NUMERIC(18, 4) NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS kudiba_inventory.goods_receipts (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            receipt_number VARCHAR(64) NOT NULL,
            purchase_order_id UUID REFERENCES kudiba_inventory.purchase_orders(id) ON DELETE SET NULL,
            supplier_id UUID REFERENCES kudiba_inventory.entities(id) ON DELETE SET NULL,
            supplier_name VARCHAR(255) NOT NULL,
            warehouse_id UUID NOT NULL REFERENCES kudiba_inventory.warehouses(id),
            supplier_delivery_note VARCHAR(120),
            received_date DATE NOT NULL DEFAULT CURRENT_DATE,
            total_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
            status VARCHAR(32) NOT NULL DEFAULT 'POSTED',
            notes TEXT,
            created_by VARCHAR(160),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (tenant_id, receipt_number)
        );

        CREATE TABLE IF NOT EXISTS kudiba_inventory.goods_receipt_items (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            receipt_id UUID NOT NULL REFERENCES kudiba_inventory.goods_receipts(id) ON DELETE CASCADE,
            order_item_id UUID REFERENCES kudiba_inventory.purchase_order_items(id) ON DELETE SET NULL,
            product_id UUID REFERENCES kudiba_inventory.products(id) ON DELETE SET NULL,
            description VARCHAR(255) NOT NULL,
            quantity_received NUMERIC(18, 4) NOT NULL CHECK (quantity_received > 0),
            unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
            line_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            batch_number VARCHAR(100),
            expiry_date DATE,
            stock_movement_id UUID REFERENCES kudiba_inventory.stock_movements(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS kudiba_inventory.supplier_invoices (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            internal_number VARCHAR(64) NOT NULL,
            supplier_invoice_number VARCHAR(120) NOT NULL,
            purchase_order_id UUID REFERENCES kudiba_inventory.purchase_orders(id) ON DELETE SET NULL,
            goods_receipt_id UUID REFERENCES kudiba_inventory.goods_receipts(id) ON DELETE SET NULL,
            supplier_id UUID REFERENCES kudiba_inventory.entities(id) ON DELETE SET NULL,
            supplier_name VARCHAR(255) NOT NULL,
            supplier_nif VARCHAR(64),
            issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
            due_date DATE NOT NULL DEFAULT (CURRENT_DATE + INTERVAL '30 days')::date,
            currency VARCHAR(3) NOT NULL DEFAULT 'AOA',
            subtotal NUMERIC(18, 4) NOT NULL DEFAULT 0,
            vat_deductible NUMERIC(18, 4) NOT NULL DEFAULT 0,
            withholding_rate NUMERIC(5, 2) NOT NULL DEFAULT 0,
            withholding_amount NUMERIC(18, 4) NOT NULL DEFAULT 0,
            gross_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            net_payable NUMERIC(18, 4) NOT NULL DEFAULT 0,
            expense_account_code VARCHAR(32) NOT NULL DEFAULT '21.1',
            cost_center_ref VARCHAR(120),
            status VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
            notes TEXT,
            created_by VARCHAR(160),
            posted_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (tenant_id, internal_number)
        );

        CREATE TABLE IF NOT EXISTS kudiba_inventory.supplier_invoice_items (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            supplier_invoice_id UUID NOT NULL REFERENCES kudiba_inventory.supplier_invoices(id) ON DELETE CASCADE,
            product_id UUID REFERENCES kudiba_inventory.products(id) ON DELETE SET NULL,
            description VARCHAR(255) NOT NULL,
            quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
            unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
            tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 14.00,
            tax_amount NUMERIC(18, 4) NOT NULL DEFAULT 0,
            line_total NUMERIC(18, 4) NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS kudiba_inventory.internal_logistics_documents (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            document_number VARCHAR(64) NOT NULL,
            doc_type VARCHAR(32) NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
            document_date DATE NOT NULL DEFAULT CURRENT_DATE,
            source_warehouse_id UUID REFERENCES kudiba_inventory.warehouses(id) ON DELETE SET NULL,
            destination_warehouse_id UUID REFERENCES kudiba_inventory.warehouses(id) ON DELETE SET NULL,
            entity_id UUID REFERENCES kudiba_inventory.entities(id) ON DELETE SET NULL,
            entity_name VARCHAR(255),
            cost_center_ref VARCHAR(120),
            department VARCHAR(120),
            vehicle_plate VARCHAR(64),
            driver_name VARCHAR(160),
            loading_address TEXT,
            unloading_address TEXT,
            total_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
            notes TEXT,
            created_by VARCHAR(160),
            posted_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (tenant_id, document_number)
        );

        CREATE TABLE IF NOT EXISTS kudiba_inventory.internal_logistics_document_items (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id UUID NOT NULL,
            document_id UUID NOT NULL REFERENCES kudiba_inventory.internal_logistics_documents(id) ON DELETE CASCADE,
            product_id UUID NOT NULL REFERENCES kudiba_inventory.products(id),
            description VARCHAR(255) NOT NULL,
            quantity NUMERIC(18, 4) NOT NULL CHECK (quantity > 0),
            unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
            line_total NUMERIC(18, 4) NOT NULL DEFAULT 0,
            batch_number VARCHAR(100),
            stock_movement_id UUID REFERENCES kudiba_inventory.stock_movements(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_purchase_requisitions_tenant ON kudiba_inventory.purchase_requisitions(tenant_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_purchase_quotes_tenant ON kudiba_inventory.purchase_quotes(tenant_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_purchase_orders_tenant ON kudiba_inventory.purchase_orders(tenant_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_goods_receipts_tenant ON kudiba_inventory.goods_receipts(tenant_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_supplier_invoices_tenant ON kudiba_inventory.supplier_invoices(tenant_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_internal_logistics_tenant ON kudiba_inventory.internal_logistics_documents(tenant_id, doc_type, created_at DESC);

        DO $$
        DECLARE
            tbl text;
            tables text[] := ARRAY[
                'purchase_requisitions',
                'purchase_requisition_items',
                'purchase_quotes',
                'purchase_quote_items',
                'purchase_orders',
                'purchase_order_items',
                'goods_receipts',
                'goods_receipt_items',
                'supplier_invoices',
                'supplier_invoice_items',
                'internal_logistics_documents',
                'internal_logistics_document_items'
            ];
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'get_current_tenant_id') THEN
                FOREACH tbl IN ARRAY tables LOOP
                    BEGIN
                        EXECUTE format('ALTER TABLE kudiba_inventory.%I ENABLE ROW LEVEL SECURITY', tbl);
                        EXECUTE format('ALTER TABLE kudiba_inventory.%I FORCE ROW LEVEL SECURITY', tbl);
                        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON kudiba_inventory.%I', tbl);
                        EXECUTE format(
                            'CREATE POLICY tenant_isolation_policy ON kudiba_inventory.%I FOR ALL '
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
        "#,
    )
    .execute(pool)
    .await?;

    Ok(())
}

async fn connect_with_retry(config: &Config) -> Result<sqlx::PgPool, sqlx::Error> {
    let mut attempt = 1;
    loop {
        match config.create_db_pool().await {
            Ok(pool) => {
                info!("Pool de conexões PostgreSQL estabelecido com sucesso.");
                return Ok(pool);
            }
            Err(err) if attempt < MAX_DB_CONNECT_ATTEMPTS => {
                tracing::warn!(
                    attempt,
                    max_attempts = MAX_DB_CONNECT_ATTEMPTS,
                    "Não foi possível ligar ao PostgreSQL ({}). Nova tentativa em {}s.",
                    err,
                    DB_CONNECT_RETRY_DELAY.as_secs()
                );
                attempt += 1;
                tokio::time::sleep(DB_CONNECT_RETRY_DELAY).await;
            }
            Err(err) => {
                tracing::warn!(
                    "Aviso: falha inicial na ligação ao PostgreSQL ({}). KudibaInventory em modo degradado.",
                    err
                );
                return config.create_lazy_db_pool();
            }
        }
    }
}

async fn shutdown_signal() {
    let ctrl_c = async {
        signal::ctrl_c()
            .await
            .expect("falha ao instalar handler de Ctrl+C");
    };

    #[cfg(unix)]
    let terminate = async {
        signal::unix::signal(signal::unix::SignalKind::terminate())
            .expect("falha ao instalar handler de SIGTERM")
            .recv()
            .await;
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}
