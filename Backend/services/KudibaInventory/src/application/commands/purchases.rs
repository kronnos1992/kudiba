use chrono::{DateTime, NaiveDate, Utc};
use rust_decimal::{Decimal, RoundingStrategy};
use serde::{Deserialize, Serialize};
use sqlx::{PgPool, Row};
use std::sync::Arc;
use uuid::Uuid;

use crate::domain::error::InventoryError;
use crate::domain::ports::event_publisher::InventoryEventPublisher;
use crate::domain::services::cmp_calculator::CmpCalculator;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PurchasesSummaryDto {
    pub pending_requisitions: i64,
    pub open_quotes: i64,
    pub active_orders: i64,
    pub total_orders_amount: Decimal,
    pub receipts_count: i64,
    pub posted_invoices_count: i64,
    pub total_invoiced_amount: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PurchaseRequisitionItemDto {
    pub id: Uuid,
    pub product_id: Option<Uuid>,
    pub description: String,
    pub quantity: Decimal,
    pub estimated_unit_cost: Decimal,
    pub unit_of_measure: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PurchaseRequisitionDto {
    pub id: Uuid,
    pub requisition_number: String,
    pub department: String,
    pub cost_center_ref: Option<String>,
    pub requester_name: String,
    pub needed_by_date: Option<NaiveDate>,
    pub status: String,
    pub notes: Option<String>,
    pub approved_by: Option<String>,
    pub approved_at: Option<DateTime<Utc>>,
    pub created_by: Option<String>,
    pub created_at: DateTime<Utc>,
    pub items: Vec<PurchaseRequisitionItemDto>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreatePurchaseRequisitionItemInput {
    pub product_id: Option<Uuid>,
    pub description: String,
    pub quantity: Decimal,
    #[serde(default)]
    pub estimated_unit_cost: Decimal,
    pub unit_of_measure: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreatePurchaseRequisitionRequest {
    pub department: Option<String>,
    pub cost_center_ref: Option<String>,
    pub requester_name: String,
    pub needed_by_date: Option<NaiveDate>,
    pub notes: Option<String>,
    pub items: Vec<CreatePurchaseRequisitionItemInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PurchaseQuoteItemDto {
    pub id: Uuid,
    pub product_id: Option<Uuid>,
    pub description: String,
    pub quantity: Decimal,
    pub unit_price: Decimal,
    pub tax_rate: Decimal,
    pub line_total: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PurchaseQuoteDto {
    pub id: Uuid,
    pub quote_number: String,
    pub requisition_id: Option<Uuid>,
    pub supplier_id: Option<Uuid>,
    pub supplier_name: String,
    pub supplier_nif: Option<String>,
    pub valid_until: Option<NaiveDate>,
    pub currency: String,
    pub total_amount: Decimal,
    pub status: String,
    pub notes: Option<String>,
    pub created_at: DateTime<Utc>,
    pub items: Vec<PurchaseQuoteItemDto>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreatePurchaseQuoteItemInput {
    pub product_id: Option<Uuid>,
    pub description: String,
    pub quantity: Decimal,
    pub unit_price: Decimal,
    pub tax_rate: Option<Decimal>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreatePurchaseQuoteRequest {
    pub requisition_id: Option<Uuid>,
    pub supplier_id: Option<Uuid>,
    pub supplier_name: String,
    pub supplier_nif: Option<String>,
    pub valid_until: Option<NaiveDate>,
    pub currency: Option<String>,
    pub notes: Option<String>,
    pub items: Vec<CreatePurchaseQuoteItemInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PurchaseOrderItemDto {
    pub id: Uuid,
    pub product_id: Option<Uuid>,
    pub description: String,
    pub quantity_ordered: Decimal,
    pub quantity_received: Decimal,
    pub unit_of_measure: String,
    pub unit_cost: Decimal,
    pub tax_rate: Decimal,
    pub line_total: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PurchaseOrderDto {
    pub id: Uuid,
    pub order_number: String,
    pub requisition_id: Option<Uuid>,
    pub quote_id: Option<Uuid>,
    pub supplier_id: Option<Uuid>,
    pub supplier_name: String,
    pub supplier_nif: Option<String>,
    pub warehouse_id: Option<Uuid>,
    pub order_date: NaiveDate,
    pub expected_delivery_date: Option<NaiveDate>,
    pub currency: String,
    pub subtotal: Decimal,
    pub tax_total: Decimal,
    pub total_amount: Decimal,
    pub status: String,
    pub notes: Option<String>,
    pub created_at: DateTime<Utc>,
    pub items: Vec<PurchaseOrderItemDto>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreatePurchaseOrderItemInput {
    pub product_id: Option<Uuid>,
    pub description: String,
    pub quantity_ordered: Decimal,
    pub unit_of_measure: Option<String>,
    pub unit_cost: Decimal,
    pub tax_rate: Option<Decimal>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreatePurchaseOrderRequest {
    pub requisition_id: Option<Uuid>,
    pub quote_id: Option<Uuid>,
    pub supplier_id: Option<Uuid>,
    pub supplier_name: String,
    pub supplier_nif: Option<String>,
    pub warehouse_id: Option<Uuid>,
    pub order_date: Option<NaiveDate>,
    pub expected_delivery_date: Option<NaiveDate>,
    pub currency: Option<String>,
    pub notes: Option<String>,
    pub items: Vec<CreatePurchaseOrderItemInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GoodsReceiptItemDto {
    pub id: Uuid,
    pub order_item_id: Option<Uuid>,
    pub product_id: Option<Uuid>,
    pub description: String,
    pub quantity_received: Decimal,
    pub unit_cost: Decimal,
    pub line_total: Decimal,
    pub batch_number: Option<String>,
    pub expiry_date: Option<NaiveDate>,
    pub stock_movement_id: Option<Uuid>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GoodsReceiptDto {
    pub id: Uuid,
    pub receipt_number: String,
    pub purchase_order_id: Option<Uuid>,
    pub supplier_id: Option<Uuid>,
    pub supplier_name: String,
    pub warehouse_id: Uuid,
    pub supplier_delivery_note: Option<String>,
    pub received_date: NaiveDate,
    pub total_cost: Decimal,
    pub status: String,
    pub notes: Option<String>,
    pub created_at: DateTime<Utc>,
    pub items: Vec<GoodsReceiptItemDto>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateGoodsReceiptItemInput {
    pub order_item_id: Option<Uuid>,
    pub product_id: Option<Uuid>,
    pub description: String,
    pub quantity_received: Decimal,
    pub unit_cost: Decimal,
    pub batch_number: Option<String>,
    pub expiry_date: Option<NaiveDate>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateGoodsReceiptRequest {
    pub purchase_order_id: Option<Uuid>,
    pub supplier_id: Option<Uuid>,
    pub supplier_name: String,
    pub warehouse_id: Uuid,
    pub supplier_delivery_note: Option<String>,
    pub received_date: Option<NaiveDate>,
    pub notes: Option<String>,
    pub items: Vec<CreateGoodsReceiptItemInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupplierInvoiceItemDto {
    pub id: Uuid,
    pub product_id: Option<Uuid>,
    pub description: String,
    pub quantity: Decimal,
    pub unit_cost: Decimal,
    pub tax_rate: Decimal,
    pub tax_amount: Decimal,
    pub line_total: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupplierInvoiceDto {
    pub id: Uuid,
    pub internal_number: String,
    pub supplier_invoice_number: String,
    pub purchase_order_id: Option<Uuid>,
    pub goods_receipt_id: Option<Uuid>,
    pub supplier_id: Option<Uuid>,
    pub supplier_name: String,
    pub supplier_nif: Option<String>,
    pub issue_date: NaiveDate,
    pub due_date: NaiveDate,
    pub currency: String,
    pub subtotal: Decimal,
    pub vat_deductible: Decimal,
    pub withholding_rate: Decimal,
    pub withholding_amount: Decimal,
    pub gross_total: Decimal,
    pub net_payable: Decimal,
    pub expense_account_code: String,
    pub cost_center_ref: Option<String>,
    pub status: String,
    pub notes: Option<String>,
    pub posted_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub items: Vec<SupplierInvoiceItemDto>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateSupplierInvoiceItemInput {
    pub product_id: Option<Uuid>,
    pub description: String,
    pub quantity: Decimal,
    pub unit_cost: Decimal,
    pub tax_rate: Option<Decimal>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateSupplierInvoiceRequest {
    pub supplier_invoice_number: String,
    pub purchase_order_id: Option<Uuid>,
    pub goods_receipt_id: Option<Uuid>,
    pub supplier_id: Option<Uuid>,
    pub supplier_name: String,
    pub supplier_nif: Option<String>,
    pub issue_date: Option<NaiveDate>,
    pub due_date: Option<NaiveDate>,
    pub currency: Option<String>,
    pub apply_withholding: Option<bool>,
    pub withholding_rate: Option<Decimal>,
    pub expense_account_code: Option<String>,
    pub cost_center_ref: Option<String>,
    pub auto_post: Option<bool>,
    pub notes: Option<String>,
    pub items: Vec<CreateSupplierInvoiceItemInput>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateStatusRequest {
    pub status: String,
}

pub struct PurchaseService {
    pool: PgPool,
    event_publisher: Arc<dyn InventoryEventPublisher>,
}

impl PurchaseService {
    pub fn new(pool: PgPool, event_publisher: Arc<dyn InventoryEventPublisher>) -> Self {
        Self {
            pool,
            event_publisher,
        }
    }

    async fn next_doc_number(
        &self,
        tenant_id: Uuid,
        table: &str,
        prefix: &str,
    ) -> Result<String, InventoryError> {
        let query: &'static str = match table {
            "purchase_requisitions" => {
                "SELECT COUNT(*) FROM kudiba_inventory.purchase_requisitions WHERE tenant_id = $1"
            }
            "purchase_quotes" => {
                "SELECT COUNT(*) FROM kudiba_inventory.purchase_quotes WHERE tenant_id = $1"
            }
            "purchase_orders" => {
                "SELECT COUNT(*) FROM kudiba_inventory.purchase_orders WHERE tenant_id = $1"
            }
            "goods_receipts" => {
                "SELECT COUNT(*) FROM kudiba_inventory.goods_receipts WHERE tenant_id = $1"
            }
            "supplier_invoices" => {
                "SELECT COUNT(*) FROM kudiba_inventory.supplier_invoices WHERE tenant_id = $1"
            }
            _ => {
                return Err(InventoryError::ValidationError(format!(
                    "Tabela de numeração inválida: {}",
                    table
                )))
            }
        };
        let count: i64 = sqlx::query_scalar(query)
            .bind(tenant_id)
            .fetch_one(&self.pool)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;
        let year = Utc::now().format("%Y");
        Ok(format!("{}-{}-{:04}", prefix, year, count + 1))
    }

    pub async fn get_summary(
        &self,
        tenant_id: Uuid,
    ) -> Result<PurchasesSummaryDto, InventoryError> {
        let pending_requisitions: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM kudiba_inventory.purchase_requisitions WHERE tenant_id = $1 AND status IN ('DRAFT', 'SUBMITTED', 'APPROVED')",
        )
        .bind(tenant_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let open_quotes: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM kudiba_inventory.purchase_quotes WHERE tenant_id = $1 AND status IN ('REQUESTED', 'RECEIVED')",
        )
        .bind(tenant_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let order_row = sqlx::query(
            "SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount), 0) AS total FROM kudiba_inventory.purchase_orders WHERE tenant_id = $1 AND status NOT IN ('CANCELLED')",
        )
        .bind(tenant_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let receipts_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM kudiba_inventory.goods_receipts WHERE tenant_id = $1 AND status = 'POSTED'",
        )
        .bind(tenant_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let inv_row = sqlx::query(
            "SELECT COUNT(*) AS cnt, COALESCE(SUM(gross_total), 0) AS total FROM kudiba_inventory.supplier_invoices WHERE tenant_id = $1 AND status = 'POSTED'",
        )
        .bind(tenant_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        Ok(PurchasesSummaryDto {
            pending_requisitions,
            open_quotes,
            active_orders: order_row.get("cnt"),
            total_orders_amount: order_row.get("total"),
            receipts_count,
            posted_invoices_count: inv_row.get("cnt"),
            total_invoiced_amount: inv_row.get("total"),
        })
    }

    pub async fn list_requisitions(
        &self,
        tenant_id: Uuid,
    ) -> Result<Vec<PurchaseRequisitionDto>, InventoryError> {
        let rows = sqlx::query(
            r#"
            SELECT id, requisition_number, department, cost_center_ref, requester_name,
                   needed_by_date, status, notes, approved_by, approved_at, created_by, created_at
            FROM kudiba_inventory.purchase_requisitions
            WHERE tenant_id = $1
            ORDER BY created_at DESC
            LIMIT 100
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let mut results = Vec::with_capacity(rows.len());
        for row in rows {
            let id: Uuid = row.get("id");
            let items = self.fetch_requisition_items(tenant_id, id).await?;
            results.push(PurchaseRequisitionDto {
                id,
                requisition_number: row.get("requisition_number"),
                department: row.get("department"),
                cost_center_ref: row.get("cost_center_ref"),
                requester_name: row.get("requester_name"),
                needed_by_date: row.get("needed_by_date"),
                status: row.get("status"),
                notes: row.get("notes"),
                approved_by: row.get("approved_by"),
                approved_at: row.get("approved_at"),
                created_by: row.get("created_by"),
                created_at: row.get("created_at"),
                items,
            });
        }
        Ok(results)
    }

    async fn fetch_requisition_items(
        &self,
        tenant_id: Uuid,
        requisition_id: Uuid,
    ) -> Result<Vec<PurchaseRequisitionItemDto>, InventoryError> {
        let rows = sqlx::query(
            r#"
            SELECT id, product_id, description, quantity, estimated_unit_cost, unit_of_measure
            FROM kudiba_inventory.purchase_requisition_items
            WHERE tenant_id = $1 AND requisition_id = $2
            "#,
        )
        .bind(tenant_id)
        .bind(requisition_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| PurchaseRequisitionItemDto {
                id: r.get("id"),
                product_id: r.get("product_id"),
                description: r.get("description"),
                quantity: r.get("quantity"),
                estimated_unit_cost: r.get("estimated_unit_cost"),
                unit_of_measure: r.get("unit_of_measure"),
            })
            .collect())
    }

    pub async fn create_requisition(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: CreatePurchaseRequisitionRequest,
    ) -> Result<PurchaseRequisitionDto, InventoryError> {
        if req.items.is_empty() {
            return Err(InventoryError::ValidationError(
                "A requisição deve ter pelo menos um artigo.".to_string(),
            ));
        }
        let number = self
            .next_doc_number(tenant_id, "purchase_requisitions", "REQ")
            .await?;
        let id = Uuid::new_v4();
        let department = req
            .department
            .unwrap_or_else(|| "Operações".to_string())
            .trim()
            .to_string();

        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO kudiba_inventory.purchase_requisitions (
                id, tenant_id, requisition_number, department, cost_center_ref,
                requester_name, needed_by_date, status, notes, created_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'SUBMITTED', $8, $9)
            RETURNING created_at
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(&number)
        .bind(&department)
        .bind(req.cost_center_ref.as_deref())
        .bind(req.requester_name.trim())
        .bind(req.needed_by_date)
        .bind(req.notes.as_deref())
        .bind(actor)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let mut items = Vec::with_capacity(req.items.len());
        for item in req.items {
            if item.quantity <= Decimal::ZERO {
                return Err(InventoryError::InvalidQuantity(
                    "Quantidade da requisição deve ser maior que zero.".to_string(),
                ));
            }
            let item_id = Uuid::new_v4();
            let uom = item.unit_of_measure.unwrap_or_else(|| "UN".to_string());
            sqlx::query(
                r#"
                INSERT INTO kudiba_inventory.purchase_requisition_items (
                    id, tenant_id, requisition_id, product_id, description,
                    quantity, estimated_unit_cost, unit_of_measure
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                "#,
            )
            .bind(item_id)
            .bind(tenant_id)
            .bind(id)
            .bind(item.product_id)
            .bind(item.description.trim())
            .bind(item.quantity)
            .bind(item.estimated_unit_cost)
            .bind(&uom)
            .execute(&mut *tx)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

            items.push(PurchaseRequisitionItemDto {
                id: item_id,
                product_id: item.product_id,
                description: item.description.trim().to_string(),
                quantity: item.quantity,
                estimated_unit_cost: item.estimated_unit_cost,
                unit_of_measure: uom,
            });
        }

        tx.commit()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        Ok(PurchaseRequisitionDto {
            id,
            requisition_number: number,
            department,
            cost_center_ref: req.cost_center_ref,
            requester_name: req.requester_name.trim().to_string(),
            needed_by_date: req.needed_by_date,
            status: "SUBMITTED".to_string(),
            notes: req.notes,
            approved_by: None,
            approved_at: None,
            created_by: Some(actor.to_string()),
            created_at,
            items,
        })
    }

    pub async fn update_requisition_status(
        &self,
        tenant_id: Uuid,
        id: Uuid,
        status: &str,
        actor: &str,
    ) -> Result<(), InventoryError> {
        let normalized = status.trim().to_uppercase();
        if !matches!(
            normalized.as_str(),
            "DRAFT" | "SUBMITTED" | "APPROVED" | "REJECTED" | "CONVERTED"
        ) {
            return Err(InventoryError::ValidationError(
                "Estado de requisição inválido.".to_string(),
            ));
        }

        let affected = if normalized == "APPROVED" {
            sqlx::query(
                "UPDATE kudiba_inventory.purchase_requisitions SET status = $1, approved_by = $2, approved_at = NOW(), updated_at = NOW() WHERE tenant_id = $3 AND id = $4",
            )
            .bind(&normalized)
            .bind(actor)
            .bind(tenant_id)
            .bind(id)
            .execute(&self.pool)
            .await
        } else {
            sqlx::query(
                "UPDATE kudiba_inventory.purchase_requisitions SET status = $1, updated_at = NOW() WHERE tenant_id = $2 AND id = $3",
            )
            .bind(&normalized)
            .bind(tenant_id)
            .bind(id)
            .execute(&self.pool)
            .await
        }
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?
        .rows_affected();

        if affected == 0 {
            return Err(InventoryError::NotFound(
                "Requisição de compra não encontrada.".to_string(),
            ));
        }
        Ok(())
    }

    pub async fn list_quotes(
        &self,
        tenant_id: Uuid,
    ) -> Result<Vec<PurchaseQuoteDto>, InventoryError> {
        let rows = sqlx::query(
            r#"
            SELECT id, quote_number, requisition_id, supplier_id, supplier_name, supplier_nif,
                   valid_until, currency, total_amount, status, notes, created_at
            FROM kudiba_inventory.purchase_quotes
            WHERE tenant_id = $1
            ORDER BY created_at DESC
            LIMIT 100
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let mut results = Vec::with_capacity(rows.len());
        for row in rows {
            let id: Uuid = row.get("id");
            let item_rows = sqlx::query(
                r#"
                SELECT id, product_id, description, quantity, unit_price, tax_rate, line_total
                FROM kudiba_inventory.purchase_quote_items
                WHERE tenant_id = $1 AND quote_id = $2
                "#,
            )
            .bind(tenant_id)
            .bind(id)
            .fetch_all(&self.pool)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

            let items = item_rows
                .into_iter()
                .map(|r| PurchaseQuoteItemDto {
                    id: r.get("id"),
                    product_id: r.get("product_id"),
                    description: r.get("description"),
                    quantity: r.get("quantity"),
                    unit_price: r.get("unit_price"),
                    tax_rate: r.get("tax_rate"),
                    line_total: r.get("line_total"),
                })
                .collect();

            results.push(PurchaseQuoteDto {
                id,
                quote_number: row.get("quote_number"),
                requisition_id: row.get("requisition_id"),
                supplier_id: row.get("supplier_id"),
                supplier_name: row.get("supplier_name"),
                supplier_nif: row.get("supplier_nif"),
                valid_until: row.get("valid_until"),
                currency: row.get("currency"),
                total_amount: row.get("total_amount"),
                status: row.get("status"),
                notes: row.get("notes"),
                created_at: row.get("created_at"),
                items,
            });
        }
        Ok(results)
    }

    pub async fn create_quote(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: CreatePurchaseQuoteRequest,
    ) -> Result<PurchaseQuoteDto, InventoryError> {
        if req.items.is_empty() {
            return Err(InventoryError::ValidationError(
                "A cotação deve ter pelo menos uma linha.".to_string(),
            ));
        }

        let number = self
            .next_doc_number(tenant_id, "purchase_quotes", "COT")
            .await?;
        let id = Uuid::new_v4();
        let currency = req.currency.unwrap_or_else(|| "AOA".to_string());
        let hundred = Decimal::from(100);

        let mut total_amount = Decimal::ZERO;
        let mut prepared = Vec::with_capacity(req.items.len());
        for item in req.items {
            if item.quantity <= Decimal::ZERO {
                return Err(InventoryError::InvalidQuantity(
                    "Quantidade da cotação deve ser maior que zero.".to_string(),
                ));
            }
            let rate = item.tax_rate.unwrap_or(Decimal::from(14));
            let base = item.quantity * item.unit_price;
            let line_total = (base + (base * rate / hundred))
                .round_dp_with_strategy(4, RoundingStrategy::MidpointAwayFromZero);
            total_amount += line_total;
            prepared.push((item, rate, line_total));
        }

        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO kudiba_inventory.purchase_quotes (
                id, tenant_id, quote_number, requisition_id, supplier_id, supplier_name,
                supplier_nif, valid_until, currency, total_amount, status, notes, created_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'RECEIVED', $11, $12)
            RETURNING created_at
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(&number)
        .bind(req.requisition_id)
        .bind(req.supplier_id)
        .bind(req.supplier_name.trim())
        .bind(req.supplier_nif.as_deref())
        .bind(req.valid_until)
        .bind(&currency)
        .bind(total_amount)
        .bind(req.notes.as_deref())
        .bind(actor)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let mut items = Vec::with_capacity(prepared.len());
        for (item, rate, line_total) in prepared {
            let item_id = Uuid::new_v4();
            sqlx::query(
                r#"
                INSERT INTO kudiba_inventory.purchase_quote_items (
                    id, tenant_id, quote_id, product_id, description,
                    quantity, unit_price, tax_rate, line_total
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                "#,
            )
            .bind(item_id)
            .bind(tenant_id)
            .bind(id)
            .bind(item.product_id)
            .bind(item.description.trim())
            .bind(item.quantity)
            .bind(item.unit_price)
            .bind(rate)
            .bind(line_total)
            .execute(&mut *tx)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

            items.push(PurchaseQuoteItemDto {
                id: item_id,
                product_id: item.product_id,
                description: item.description.trim().to_string(),
                quantity: item.quantity,
                unit_price: item.unit_price,
                tax_rate: rate,
                line_total,
            });
        }

        tx.commit()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        Ok(PurchaseQuoteDto {
            id,
            quote_number: number,
            requisition_id: req.requisition_id,
            supplier_id: req.supplier_id,
            supplier_name: req.supplier_name.trim().to_string(),
            supplier_nif: req.supplier_nif,
            valid_until: req.valid_until,
            currency,
            total_amount,
            status: "RECEIVED".to_string(),
            notes: req.notes,
            created_at,
            items,
        })
    }

    pub async fn select_quote(
        &self,
        tenant_id: Uuid,
        quote_id: Uuid,
    ) -> Result<(), InventoryError> {
        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let req_id: Option<Option<Uuid>> = sqlx::query_scalar(
            "SELECT requisition_id FROM kudiba_inventory.purchase_quotes WHERE tenant_id = $1 AND id = $2",
        )
        .bind(tenant_id)
        .bind(quote_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let Some(requisition_id) = req_id else {
            return Err(InventoryError::NotFound(
                "Cotação de compra não encontrada.".to_string(),
            ));
        };

        sqlx::query(
            "UPDATE kudiba_inventory.purchase_quotes SET status = 'SELECTED' WHERE tenant_id = $1 AND id = $2",
        )
        .bind(tenant_id)
        .bind(quote_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        if let Some(rid) = requisition_id {
            sqlx::query(
                "UPDATE kudiba_inventory.purchase_quotes SET status = 'REJECTED' WHERE tenant_id = $1 AND requisition_id = $2 AND id <> $3",
            )
            .bind(tenant_id)
            .bind(rid)
            .bind(quote_id)
            .execute(&mut *tx)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;
        }

        tx.commit()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        Ok(())
    }

    pub async fn list_orders(
        &self,
        tenant_id: Uuid,
    ) -> Result<Vec<PurchaseOrderDto>, InventoryError> {
        let rows = sqlx::query(
            r#"
            SELECT id, order_number, requisition_id, quote_id, supplier_id, supplier_name,
                   supplier_nif, warehouse_id, order_date, expected_delivery_date, currency,
                   subtotal, tax_total, total_amount, status, notes, created_at
            FROM kudiba_inventory.purchase_orders
            WHERE tenant_id = $1
            ORDER BY created_at DESC
            LIMIT 100
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let mut results = Vec::with_capacity(rows.len());
        for row in rows {
            let id: Uuid = row.get("id");
            let item_rows = sqlx::query(
                r#"
                SELECT id, product_id, description, quantity_ordered, quantity_received,
                       unit_of_measure, unit_cost, tax_rate, line_total
                FROM kudiba_inventory.purchase_order_items
                WHERE tenant_id = $1 AND order_id = $2
                "#,
            )
            .bind(tenant_id)
            .bind(id)
            .fetch_all(&self.pool)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

            let items = item_rows
                .into_iter()
                .map(|r| PurchaseOrderItemDto {
                    id: r.get("id"),
                    product_id: r.get("product_id"),
                    description: r.get("description"),
                    quantity_ordered: r.get("quantity_ordered"),
                    quantity_received: r.get("quantity_received"),
                    unit_of_measure: r.get("unit_of_measure"),
                    unit_cost: r.get("unit_cost"),
                    tax_rate: r.get("tax_rate"),
                    line_total: r.get("line_total"),
                })
                .collect();

            results.push(PurchaseOrderDto {
                id,
                order_number: row.get("order_number"),
                requisition_id: row.get("requisition_id"),
                quote_id: row.get("quote_id"),
                supplier_id: row.get("supplier_id"),
                supplier_name: row.get("supplier_name"),
                supplier_nif: row.get("supplier_nif"),
                warehouse_id: row.get("warehouse_id"),
                order_date: row.get("order_date"),
                expected_delivery_date: row.get("expected_delivery_date"),
                currency: row.get("currency"),
                subtotal: row.get("subtotal"),
                tax_total: row.get("tax_total"),
                total_amount: row.get("total_amount"),
                status: row.get("status"),
                notes: row.get("notes"),
                created_at: row.get("created_at"),
                items,
            });
        }
        Ok(results)
    }

    pub async fn create_order(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: CreatePurchaseOrderRequest,
    ) -> Result<PurchaseOrderDto, InventoryError> {
        if req.items.is_empty() {
            return Err(InventoryError::ValidationError(
                "A ordem de compra deve ter pelo menos uma linha.".to_string(),
            ));
        }

        let number = self
            .next_doc_number(tenant_id, "purchase_orders", "OC")
            .await?;
        let id = Uuid::new_v4();
        let currency = req.currency.unwrap_or_else(|| "AOA".to_string());
        let order_date = req.order_date.unwrap_or_else(|| Utc::now().date_naive());
        let hundred = Decimal::from(100);

        let mut subtotal = Decimal::ZERO;
        let mut tax_total = Decimal::ZERO;
        let mut prepared = Vec::with_capacity(req.items.len());
        for item in req.items {
            if item.quantity_ordered <= Decimal::ZERO {
                return Err(InventoryError::InvalidQuantity(
                    "Quantidade da ordem de compra deve ser maior que zero.".to_string(),
                ));
            }
            let rate = item.tax_rate.unwrap_or(Decimal::from(14));
            let line_base = (item.quantity_ordered * item.unit_cost)
                .round_dp_with_strategy(4, RoundingStrategy::MidpointAwayFromZero);
            let line_tax = (line_base * rate / hundred)
                .round_dp_with_strategy(4, RoundingStrategy::MidpointAwayFromZero);
            let line_total = line_base + line_tax;
            subtotal += line_base;
            tax_total += line_tax;
            prepared.push((item, rate, line_total));
        }
        let total_amount = subtotal + tax_total;

        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO kudiba_inventory.purchase_orders (
                id, tenant_id, order_number, requisition_id, quote_id, supplier_id,
                supplier_name, supplier_nif, warehouse_id, order_date, expected_delivery_date,
                currency, subtotal, tax_total, total_amount, status, notes, created_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'APPROVED', $16, $17)
            RETURNING created_at
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(&number)
        .bind(req.requisition_id)
        .bind(req.quote_id)
        .bind(req.supplier_id)
        .bind(req.supplier_name.trim())
        .bind(req.supplier_nif.as_deref())
        .bind(req.warehouse_id)
        .bind(order_date)
        .bind(req.expected_delivery_date)
        .bind(&currency)
        .bind(subtotal)
        .bind(tax_total)
        .bind(total_amount)
        .bind(req.notes.as_deref())
        .bind(actor)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let mut items = Vec::with_capacity(prepared.len());
        for (item, rate, line_total) in prepared {
            let item_id = Uuid::new_v4();
            let uom = item.unit_of_measure.unwrap_or_else(|| "UN".to_string());
            sqlx::query(
                r#"
                INSERT INTO kudiba_inventory.purchase_order_items (
                    id, tenant_id, order_id, product_id, description, quantity_ordered,
                    quantity_received, unit_of_measure, unit_cost, tax_rate, line_total
                ) VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8, $9, $10)
                "#,
            )
            .bind(item_id)
            .bind(tenant_id)
            .bind(id)
            .bind(item.product_id)
            .bind(item.description.trim())
            .bind(item.quantity_ordered)
            .bind(&uom)
            .bind(item.unit_cost)
            .bind(rate)
            .bind(line_total)
            .execute(&mut *tx)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

            items.push(PurchaseOrderItemDto {
                id: item_id,
                product_id: item.product_id,
                description: item.description.trim().to_string(),
                quantity_ordered: item.quantity_ordered,
                quantity_received: Decimal::ZERO,
                unit_of_measure: uom,
                unit_cost: item.unit_cost,
                tax_rate: rate,
                line_total,
            });
        }

        if let Some(rid) = req.requisition_id {
            sqlx::query(
                "UPDATE kudiba_inventory.purchase_requisitions SET status = 'CONVERTED', updated_at = NOW() WHERE tenant_id = $1 AND id = $2",
            )
            .bind(tenant_id)
            .bind(rid)
            .execute(&mut *tx)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;
        }
        if let Some(qid) = req.quote_id {
            sqlx::query(
                "UPDATE kudiba_inventory.purchase_quotes SET status = 'SELECTED' WHERE tenant_id = $1 AND id = $2",
            )
            .bind(tenant_id)
            .bind(qid)
            .execute(&mut *tx)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;
        }

        tx.commit()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        Ok(PurchaseOrderDto {
            id,
            order_number: number,
            requisition_id: req.requisition_id,
            quote_id: req.quote_id,
            supplier_id: req.supplier_id,
            supplier_name: req.supplier_name.trim().to_string(),
            supplier_nif: req.supplier_nif,
            warehouse_id: req.warehouse_id,
            order_date,
            expected_delivery_date: req.expected_delivery_date,
            currency,
            subtotal,
            tax_total,
            total_amount,
            status: "APPROVED".to_string(),
            notes: req.notes,
            created_at,
            items,
        })
    }

    pub async fn update_order_status(
        &self,
        tenant_id: Uuid,
        id: Uuid,
        status: &str,
    ) -> Result<(), InventoryError> {
        let normalized = status.trim().to_uppercase();
        if !matches!(
            normalized.as_str(),
            "DRAFT" | "APPROVED" | "SENT" | "PARTIALLY_RECEIVED" | "RECEIVED" | "CANCELLED"
        ) {
            return Err(InventoryError::ValidationError(
                "Estado de ordem de compra inválido.".to_string(),
            ));
        }

        let affected = sqlx::query(
            "UPDATE kudiba_inventory.purchase_orders SET status = $1, updated_at = NOW() WHERE tenant_id = $2 AND id = $3",
        )
        .bind(&normalized)
        .bind(tenant_id)
        .bind(id)
        .execute(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?
        .rows_affected();

        if affected == 0 {
            return Err(InventoryError::NotFound(
                "Ordem de compra não encontrada.".to_string(),
            ));
        }
        Ok(())
    }

    pub async fn list_receipts(
        &self,
        tenant_id: Uuid,
    ) -> Result<Vec<GoodsReceiptDto>, InventoryError> {
        let rows = sqlx::query(
            r#"
            SELECT id, receipt_number, purchase_order_id, supplier_id, supplier_name,
                   warehouse_id, supplier_delivery_note, received_date, total_cost,
                   status, notes, created_at
            FROM kudiba_inventory.goods_receipts
            WHERE tenant_id = $1
            ORDER BY created_at DESC
            LIMIT 100
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let mut results = Vec::with_capacity(rows.len());
        for row in rows {
            let id: Uuid = row.get("id");
            let item_rows = sqlx::query(
                r#"
                SELECT id, order_item_id, product_id, description, quantity_received,
                       unit_cost, line_total, batch_number, expiry_date, stock_movement_id
                FROM kudiba_inventory.goods_receipt_items
                WHERE tenant_id = $1 AND receipt_id = $2
                "#,
            )
            .bind(tenant_id)
            .bind(id)
            .fetch_all(&self.pool)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

            let items = item_rows
                .into_iter()
                .map(|r| GoodsReceiptItemDto {
                    id: r.get("id"),
                    order_item_id: r.get("order_item_id"),
                    product_id: r.get("product_id"),
                    description: r.get("description"),
                    quantity_received: r.get("quantity_received"),
                    unit_cost: r.get("unit_cost"),
                    line_total: r.get("line_total"),
                    batch_number: r.get("batch_number"),
                    expiry_date: r.get("expiry_date"),
                    stock_movement_id: r.get("stock_movement_id"),
                })
                .collect();

            results.push(GoodsReceiptDto {
                id,
                receipt_number: row.get("receipt_number"),
                purchase_order_id: row.get("purchase_order_id"),
                supplier_id: row.get("supplier_id"),
                supplier_name: row.get("supplier_name"),
                warehouse_id: row.get("warehouse_id"),
                supplier_delivery_note: row.get("supplier_delivery_note"),
                received_date: row.get("received_date"),
                total_cost: row.get("total_cost"),
                status: row.get("status"),
                notes: row.get("notes"),
                created_at: row.get("created_at"),
                items,
            });
        }
        Ok(results)
    }

    pub async fn create_goods_receipt(
        &self,
        tenant_id: Uuid,
        actor_id: Uuid,
        actor_name: &str,
        req: CreateGoodsReceiptRequest,
    ) -> Result<GoodsReceiptDto, InventoryError> {
        if req.items.is_empty() {
            return Err(InventoryError::ValidationError(
                "A receção de mercadoria deve ter pelo menos uma linha.".to_string(),
            ));
        }

        let number = self
            .next_doc_number(tenant_id, "goods_receipts", "REC")
            .await?;
        let receipt_id = Uuid::new_v4();
        let received_date = req.received_date.unwrap_or_else(|| Utc::now().date_naive());

        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let wh_exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM kudiba_inventory.warehouses WHERE tenant_id = $1 AND id = $2)",
        )
        .bind(tenant_id)
        .bind(req.warehouse_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        if !wh_exists {
            return Err(InventoryError::NotFound(
                "Armazém de receção não encontrado.".to_string(),
            ));
        }

        let mut total_cost = Decimal::ZERO;
        for item in &req.items {
            if item.quantity_received <= Decimal::ZERO {
                return Err(InventoryError::InvalidQuantity(
                    "Quantidade recebida deve ser maior que zero.".to_string(),
                ));
            }
            if item.unit_cost < Decimal::ZERO {
                return Err(InventoryError::InvalidPrice(
                    "Custo unitário não pode ser negativo.".to_string(),
                ));
            }
            total_cost += (item.quantity_received * item.unit_cost)
                .round_dp_with_strategy(4, RoundingStrategy::MidpointAwayFromZero);
        }

        let created_at: DateTime<Utc> = sqlx::query_scalar(
            r#"
            INSERT INTO kudiba_inventory.goods_receipts (
                id, tenant_id, receipt_number, purchase_order_id, supplier_id,
                supplier_name, warehouse_id, supplier_delivery_note, received_date,
                total_cost, status, notes, created_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'POSTED', $11, $12)
            RETURNING created_at
            "#,
        )
        .bind(receipt_id)
        .bind(tenant_id)
        .bind(&number)
        .bind(req.purchase_order_id)
        .bind(req.supplier_id)
        .bind(req.supplier_name.trim())
        .bind(req.warehouse_id)
        .bind(req.supplier_delivery_note.as_deref())
        .bind(received_date)
        .bind(total_cost)
        .bind(req.notes.as_deref())
        .bind(actor_name)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let mut receipt_items = Vec::with_capacity(req.items.len());

        for item in req.items {
            let line_total = (item.quantity_received * item.unit_cost)
                .round_dp_with_strategy(4, RoundingStrategy::MidpointAwayFromZero);
            let mut stock_movement_id = None;

            if let Some(product_id) = item.product_id {
                let prod_row = sqlx::query(
                    r#"
                    SELECT is_stockable, current_cmp, COALESCE(purchase_conversion_factor, 1) AS conv
                    FROM kudiba_inventory.products
                    WHERE tenant_id = $1 AND id = $2
                    FOR UPDATE
                    "#,
                )
                .bind(tenant_id)
                .bind(product_id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

                if let Some(pr) = prod_row {
                    let is_stockable: bool = pr.get("is_stockable");
                    if is_stockable {
                        let current_cmp: Decimal = pr.get("current_cmp");
                        let total_on_hand: Decimal = sqlx::query_scalar(
                            "SELECT COALESCE(SUM(quantity_on_hand), 0) FROM kudiba_inventory.stock_balances WHERE tenant_id = $1 AND product_id = $2",
                        )
                        .bind(tenant_id)
                        .bind(product_id)
                        .fetch_one(&mut *tx)
                        .await
                        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

                        let new_cmp = CmpCalculator::calculate_new_cmp(
                            total_on_hand,
                            current_cmp,
                            item.quantity_received,
                            item.unit_cost,
                        )?;

                        sqlx::query(
                            "UPDATE kudiba_inventory.products SET current_cmp = $1, cost_price = $2, updated_at = NOW() WHERE tenant_id = $3 AND id = $4",
                        )
                        .bind(new_cmp)
                        .bind(item.unit_cost)
                        .bind(tenant_id)
                        .bind(product_id)
                        .execute(&mut *tx)
                        .await
                        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

                        sqlx::query(
                            r#"
                            INSERT INTO kudiba_inventory.stock_balances (
                                id, tenant_id, warehouse_id, product_id, quantity_on_hand, quantity_reserved, updated_at
                            ) VALUES (gen_random_uuid(), $1, $2, $3, $4, 0, NOW())
                            ON CONFLICT (tenant_id, warehouse_id, product_id)
                            DO UPDATE SET
                                quantity_on_hand = kudiba_inventory.stock_balances.quantity_on_hand + EXCLUDED.quantity_on_hand,
                                updated_at = NOW()
                            "#,
                        )
                        .bind(tenant_id)
                        .bind(req.warehouse_id)
                        .bind(product_id)
                        .bind(item.quantity_received)
                        .execute(&mut *tx)
                        .await
                        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

                        let mut batch_id: Option<Uuid> = None;
                        if let Some(ref bn) = item.batch_number {
                            let clean_bn = bn.trim();
                            if !clean_bn.is_empty() {
                                let bid: Uuid = sqlx::query_scalar(
                                    r#"
                                    INSERT INTO kudiba_inventory.product_batches (
                                        id, tenant_id, product_id, batch_number, expiry_date
                                    ) VALUES (gen_random_uuid(), $1, $2, $3, $4)
                                    ON CONFLICT (tenant_id, product_id, batch_number)
                                    DO UPDATE SET expiry_date = COALESCE(EXCLUDED.expiry_date, kudiba_inventory.product_batches.expiry_date)
                                    RETURNING id
                                    "#,
                                )
                                .bind(tenant_id)
                                .bind(product_id)
                                .bind(clean_bn)
                                .bind(item.expiry_date)
                                .fetch_one(&mut *tx)
                                .await
                                .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;
                                batch_id = Some(bid);
                            }
                        }

                        let mv_id = Uuid::new_v4();
                        sqlx::query(
                            r#"
                            INSERT INTO kudiba_inventory.stock_movements (
                                id, tenant_id, warehouse_id, product_id, supplier_id, batch_id,
                                movement_type, quantity, unit_cost, total_cost, resulting_cmp,
                                document_ref, notes, created_by
                            ) VALUES (
                                $1, $2, $3, $4, $5, $6,
                                'IN_PURCHASE'::kudiba_inventory.stock_movement_kind,
                                $7, $8, $9, $10, $11, $12, $13
                            )
                            "#,
                        )
                        .bind(mv_id)
                        .bind(tenant_id)
                        .bind(req.warehouse_id)
                        .bind(product_id)
                        .bind(req.supplier_id)
                        .bind(batch_id)
                        .bind(item.quantity_received)
                        .bind(item.unit_cost)
                        .bind(line_total)
                        .bind(new_cmp)
                        .bind(&number)
                        .bind(
                            req.supplier_delivery_note
                                .as_deref()
                                .or(req.notes.as_deref()),
                        )
                        .bind(actor_id)
                        .execute(&mut *tx)
                        .await
                        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

                        stock_movement_id = Some(mv_id);
                    }
                }
            }

            if let Some(order_item_id) = item.order_item_id {
                sqlx::query(
                    "UPDATE kudiba_inventory.purchase_order_items SET quantity_received = quantity_received + $1 WHERE tenant_id = $2 AND id = $3",
                )
                .bind(item.quantity_received)
                .bind(tenant_id)
                .bind(order_item_id)
                .execute(&mut *tx)
                .await
                .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;
            }

            let item_id = Uuid::new_v4();
            sqlx::query(
                r#"
                INSERT INTO kudiba_inventory.goods_receipt_items (
                    id, tenant_id, receipt_id, order_item_id, product_id, description,
                    quantity_received, unit_cost, line_total, batch_number, expiry_date, stock_movement_id
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
                "#,
            )
            .bind(item_id)
            .bind(tenant_id)
            .bind(receipt_id)
            .bind(item.order_item_id)
            .bind(item.product_id)
            .bind(item.description.trim())
            .bind(item.quantity_received)
            .bind(item.unit_cost)
            .bind(line_total)
            .bind(item.batch_number.as_deref())
            .bind(item.expiry_date)
            .bind(stock_movement_id)
            .execute(&mut *tx)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

            receipt_items.push(GoodsReceiptItemDto {
                id: item_id,
                order_item_id: item.order_item_id,
                product_id: item.product_id,
                description: item.description.trim().to_string(),
                quantity_received: item.quantity_received,
                unit_cost: item.unit_cost,
                line_total,
                batch_number: item.batch_number,
                expiry_date: item.expiry_date,
                stock_movement_id,
            });
        }

        if let Some(po_id) = req.purchase_order_id {
            let pending_items: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM kudiba_inventory.purchase_order_items WHERE tenant_id = $1 AND order_id = $2 AND quantity_received < quantity_ordered",
            )
            .bind(tenant_id)
            .bind(po_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

            let new_status = if pending_items == 0 {
                "RECEIVED"
            } else {
                "PARTIALLY_RECEIVED"
            };
            sqlx::query(
                "UPDATE kudiba_inventory.purchase_orders SET status = $1, updated_at = NOW() WHERE tenant_id = $2 AND id = $3",
            )
            .bind(new_status)
            .bind(tenant_id)
            .bind(po_id)
            .execute(&mut *tx)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;
        }

        tx.commit()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        Ok(GoodsReceiptDto {
            id: receipt_id,
            receipt_number: number,
            purchase_order_id: req.purchase_order_id,
            supplier_id: req.supplier_id,
            supplier_name: req.supplier_name.trim().to_string(),
            warehouse_id: req.warehouse_id,
            supplier_delivery_note: req.supplier_delivery_note,
            received_date,
            total_cost,
            status: "POSTED".to_string(),
            notes: req.notes,
            created_at,
            items: receipt_items,
        })
    }

    pub async fn list_supplier_invoices(
        &self,
        tenant_id: Uuid,
    ) -> Result<Vec<SupplierInvoiceDto>, InventoryError> {
        let rows = sqlx::query(
            r#"
            SELECT id, internal_number, supplier_invoice_number, purchase_order_id, goods_receipt_id,
                   supplier_id, supplier_name, supplier_nif, issue_date, due_date, currency,
                   subtotal, vat_deductible, withholding_rate, withholding_amount, gross_total,
                   net_payable, expense_account_code, cost_center_ref, status, notes, posted_at, created_at
            FROM kudiba_inventory.supplier_invoices
            WHERE tenant_id = $1
            ORDER BY created_at DESC
            LIMIT 100
            "#,
        )
        .bind(tenant_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let mut results = Vec::with_capacity(rows.len());
        for row in rows {
            let id: Uuid = row.get("id");
            let item_rows = sqlx::query(
                r#"
                SELECT id, product_id, description, quantity, unit_cost, tax_rate, tax_amount, line_total
                FROM kudiba_inventory.supplier_invoice_items
                WHERE tenant_id = $1 AND supplier_invoice_id = $2
                "#,
            )
            .bind(tenant_id)
            .bind(id)
            .fetch_all(&self.pool)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

            let items = item_rows
                .into_iter()
                .map(|r| SupplierInvoiceItemDto {
                    id: r.get("id"),
                    product_id: r.get("product_id"),
                    description: r.get("description"),
                    quantity: r.get("quantity"),
                    unit_cost: r.get("unit_cost"),
                    tax_rate: r.get("tax_rate"),
                    tax_amount: r.get("tax_amount"),
                    line_total: r.get("line_total"),
                })
                .collect();

            results.push(SupplierInvoiceDto {
                id,
                internal_number: row.get("internal_number"),
                supplier_invoice_number: row.get("supplier_invoice_number"),
                purchase_order_id: row.get("purchase_order_id"),
                goods_receipt_id: row.get("goods_receipt_id"),
                supplier_id: row.get("supplier_id"),
                supplier_name: row.get("supplier_name"),
                supplier_nif: row.get("supplier_nif"),
                issue_date: row.get("issue_date"),
                due_date: row.get("due_date"),
                currency: row.get("currency"),
                subtotal: row.get("subtotal"),
                vat_deductible: row.get("vat_deductible"),
                withholding_rate: row.get("withholding_rate"),
                withholding_amount: row.get("withholding_amount"),
                gross_total: row.get("gross_total"),
                net_payable: row.get("net_payable"),
                expense_account_code: row.get("expense_account_code"),
                cost_center_ref: row.get("cost_center_ref"),
                status: row.get("status"),
                notes: row.get("notes"),
                posted_at: row.get("posted_at"),
                created_at: row.get("created_at"),
                items,
            });
        }
        Ok(results)
    }

    pub async fn create_supplier_invoice(
        &self,
        tenant_id: Uuid,
        actor: &str,
        req: CreateSupplierInvoiceRequest,
    ) -> Result<SupplierInvoiceDto, InventoryError> {
        if req.items.is_empty() {
            return Err(InventoryError::ValidationError(
                "A fatura de fornecedor deve ter pelo menos uma linha.".to_string(),
            ));
        }

        let internal_number = self
            .next_doc_number(tenant_id, "supplier_invoices", "VF")
            .await?;
        let id = Uuid::new_v4();
        let currency = req.currency.unwrap_or_else(|| "AOA".to_string());
        let issue_date = req.issue_date.unwrap_or_else(|| Utc::now().date_naive());
        let due_date = req
            .due_date
            .unwrap_or_else(|| issue_date + chrono::Duration::days(30));
        let expense_account_code = req
            .expense_account_code
            .unwrap_or_else(|| "21.1".to_string());
        let hundred = Decimal::from(100);

        let mut subtotal = Decimal::ZERO;
        let mut vat_deductible = Decimal::ZERO;
        let mut prepared = Vec::with_capacity(req.items.len());
        for item in req.items {
            if item.quantity <= Decimal::ZERO {
                return Err(InventoryError::InvalidQuantity(
                    "Quantidade da fatura de fornecedor deve ser maior que zero.".to_string(),
                ));
            }
            let rate = item.tax_rate.unwrap_or(Decimal::from(14));
            let base = (item.quantity * item.unit_cost)
                .round_dp_with_strategy(2, RoundingStrategy::MidpointAwayFromZero);
            let tax = (base * rate / hundred)
                .round_dp_with_strategy(2, RoundingStrategy::MidpointAwayFromZero);
            let line_total = base + tax;
            subtotal += base;
            vat_deductible += tax;
            prepared.push((item, rate, tax, line_total));
        }

        let gross_total = subtotal + vat_deductible;
        let withholding_rate = if req.apply_withholding.unwrap_or(false) {
            req.withholding_rate.unwrap_or_else(|| Decimal::new(65, 1))
        } else {
            Decimal::ZERO
        };
        let withholding_amount = (subtotal * withholding_rate / hundred)
            .round_dp_with_strategy(2, RoundingStrategy::MidpointAwayFromZero);
        let net_payable = gross_total - withholding_amount;
        let auto_post = req.auto_post.unwrap_or(true);
        let status = if auto_post { "POSTED" } else { "DRAFT" };

        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let row = sqlx::query(
            r#"
            INSERT INTO kudiba_inventory.supplier_invoices (
                id, tenant_id, internal_number, supplier_invoice_number, purchase_order_id,
                goods_receipt_id, supplier_id, supplier_name, supplier_nif, issue_date, due_date,
                currency, subtotal, vat_deductible, withholding_rate, withholding_amount,
                gross_total, net_payable, expense_account_code, cost_center_ref, status, notes,
                created_by, posted_at
            ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
                $17, $18, $19, $20, $21, $22, $23, CASE WHEN $21 = 'POSTED' THEN NOW() ELSE NULL END
            )
            RETURNING posted_at, created_at
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(&internal_number)
        .bind(req.supplier_invoice_number.trim())
        .bind(req.purchase_order_id)
        .bind(req.goods_receipt_id)
        .bind(req.supplier_id)
        .bind(req.supplier_name.trim())
        .bind(req.supplier_nif.as_deref())
        .bind(issue_date)
        .bind(due_date)
        .bind(&currency)
        .bind(subtotal)
        .bind(vat_deductible)
        .bind(withholding_rate)
        .bind(withholding_amount)
        .bind(gross_total)
        .bind(net_payable)
        .bind(&expense_account_code)
        .bind(req.cost_center_ref.as_deref())
        .bind(status)
        .bind(req.notes.as_deref())
        .bind(actor)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let mut items = Vec::with_capacity(prepared.len());
        for (item, rate, tax_amount, line_total) in prepared {
            let item_id = Uuid::new_v4();
            sqlx::query(
                r#"
                INSERT INTO kudiba_inventory.supplier_invoice_items (
                    id, tenant_id, supplier_invoice_id, product_id, description,
                    quantity, unit_cost, tax_rate, tax_amount, line_total
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                "#,
            )
            .bind(item_id)
            .bind(tenant_id)
            .bind(id)
            .bind(item.product_id)
            .bind(item.description.trim())
            .bind(item.quantity)
            .bind(item.unit_cost)
            .bind(rate)
            .bind(tax_amount)
            .bind(line_total)
            .execute(&mut *tx)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

            items.push(SupplierInvoiceItemDto {
                id: item_id,
                product_id: item.product_id,
                description: item.description.trim().to_string(),
                quantity: item.quantity,
                unit_cost: item.unit_cost,
                tax_rate: rate,
                tax_amount,
                line_total,
            });
        }

        tx.commit()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let dto = SupplierInvoiceDto {
            id,
            internal_number,
            supplier_invoice_number: req.supplier_invoice_number.trim().to_string(),
            purchase_order_id: req.purchase_order_id,
            goods_receipt_id: req.goods_receipt_id,
            supplier_id: req.supplier_id,
            supplier_name: req.supplier_name.trim().to_string(),
            supplier_nif: req.supplier_nif,
            issue_date,
            due_date,
            currency,
            subtotal,
            vat_deductible,
            withholding_rate,
            withholding_amount,
            gross_total,
            net_payable,
            expense_account_code,
            cost_center_ref: req.cost_center_ref,
            status: status.to_string(),
            notes: req.notes,
            posted_at: row.get("posted_at"),
            created_at: row.get("created_at"),
            items,
        };

        if auto_post {
            self.publish_supplier_invoice_event(tenant_id, &dto).await;
        }

        Ok(dto)
    }

    pub async fn post_supplier_invoice(
        &self,
        tenant_id: Uuid,
        invoice_id: Uuid,
    ) -> Result<SupplierInvoiceDto, InventoryError> {
        let updated = sqlx::query(
            r#"
            UPDATE kudiba_inventory.supplier_invoices
            SET status = 'POSTED', posted_at = NOW()
            WHERE tenant_id = $1 AND id = $2 AND status = 'DRAFT'
            RETURNING id, internal_number, supplier_invoice_number, purchase_order_id, goods_receipt_id,
                      supplier_id, supplier_name, supplier_nif, issue_date, due_date, currency,
                      subtotal, vat_deductible, withholding_rate, withholding_amount, gross_total,
                      net_payable, expense_account_code, cost_center_ref, status, notes, posted_at, created_at
            "#,
        )
        .bind(tenant_id)
        .bind(invoice_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let Some(row) = updated else {
            return Err(InventoryError::NotFound(
                "Fatura de fornecedor em rascunho não encontrada.".to_string(),
            ));
        };

        let dto = SupplierInvoiceDto {
            id: row.get("id"),
            internal_number: row.get("internal_number"),
            supplier_invoice_number: row.get("supplier_invoice_number"),
            purchase_order_id: row.get("purchase_order_id"),
            goods_receipt_id: row.get("goods_receipt_id"),
            supplier_id: row.get("supplier_id"),
            supplier_name: row.get("supplier_name"),
            supplier_nif: row.get("supplier_nif"),
            issue_date: row.get("issue_date"),
            due_date: row.get("due_date"),
            currency: row.get("currency"),
            subtotal: row.get("subtotal"),
            vat_deductible: row.get("vat_deductible"),
            withholding_rate: row.get("withholding_rate"),
            withholding_amount: row.get("withholding_amount"),
            gross_total: row.get("gross_total"),
            net_payable: row.get("net_payable"),
            expense_account_code: row.get("expense_account_code"),
            cost_center_ref: row.get("cost_center_ref"),
            status: row.get("status"),
            notes: row.get("notes"),
            posted_at: row.get("posted_at"),
            created_at: row.get("created_at"),
            items: Vec::new(),
        };

        self.publish_supplier_invoice_event(tenant_id, &dto).await;
        Ok(dto)
    }

    async fn publish_supplier_invoice_event(&self, tenant_id: Uuid, inv: &SupplierInvoiceDto) {
        let payload = serde_json::json!({
            "supplierInvoiceId": inv.id,
            "internalNumber": inv.internal_number,
            "supplierInvoiceNumber": inv.supplier_invoice_number,
            "supplierId": inv.supplier_id,
            "supplierName": inv.supplier_name,
            "supplierNif": inv.supplier_nif,
            "issueDate": inv.issue_date.format("%Y-%m-%d").to_string(),
            "dueDate": inv.due_date.format("%Y-%m-%d").to_string(),
            "currency": inv.currency,
            "subtotal": inv.subtotal,
            "vatDeductible": inv.vat_deductible,
            "withholdingRate": inv.withholding_rate,
            "withholdingAmount": inv.withholding_amount,
            "grossTotal": inv.gross_total,
            "netPayable": inv.net_payable,
            "expenseAccountCode": inv.expense_account_code,
            "costCenterRef": inv.cost_center_ref,
        });

        if let Err(err) = self
            .event_publisher
            .publish_domain_event(
                tenant_id,
                "inventory.event.supplier_invoice_posted",
                "inventory.supplier_invoice_posted",
                payload,
            )
            .await
        {
            tracing::warn!(error = %err, invoice = %inv.internal_number, "Falha ao publicar evento de fatura de fornecedor");
        }
    }

    pub async fn get_vat_suppliers_annex(
        &self,
        tenant_id: Uuid,
        fiscal_year: i32,
        fiscal_month: Option<u32>,
    ) -> Result<VatSuppliersAnnexDto, InventoryError> {
        if !(2000..=9999).contains(&fiscal_year) {
            return Err(InventoryError::ValidationError(
                "Ano fiscal inválido.".to_string(),
            ));
        }
        let (period_start, period_end) = if let Some(month) = fiscal_month {
            if !(1..=12).contains(&month) {
                return Err(InventoryError::ValidationError(
                    "Mês fiscal deve estar entre 1 e 12.".to_string(),
                ));
            }
            let start = NaiveDate::from_ymd_opt(fiscal_year, month, 1)
                .ok_or_else(|| InventoryError::ValidationError("Período inválido.".to_string()))?;
            let next = if month == 12 {
                NaiveDate::from_ymd_opt(fiscal_year + 1, 1, 1)
            } else {
                NaiveDate::from_ymd_opt(fiscal_year, month + 1, 1)
            }
            .ok_or_else(|| InventoryError::ValidationError("Período inválido.".to_string()))?;
            (start, next.pred_opt().unwrap_or(start))
        } else {
            (
                NaiveDate::from_ymd_opt(fiscal_year, 1, 1).unwrap(),
                NaiveDate::from_ymd_opt(fiscal_year, 12, 31).unwrap(),
            )
        };

        let rows = sqlx::query(
            r#"
            SELECT COALESCE(NULLIF(TRIM(supplier_nif), ''), '999999999') AS supplier_nif,
                   MAX(supplier_name) AS supplier_name,
                   COUNT(*) AS invoices_count,
                   COALESCE(SUM(subtotal), 0) AS taxable_base,
                   COALESCE(SUM(vat_deductible), 0) AS vat_deductible,
                   COALESCE(SUM(withholding_amount), 0) AS withholding_amount,
                   COALESCE(SUM(gross_total), 0) AS gross_total,
                   COALESCE(SUM(net_payable), 0) AS net_payable
            FROM kudiba_inventory.supplier_invoices
            WHERE tenant_id = $1
              AND status = 'POSTED'
              AND issue_date >= $2
              AND issue_date <= $3
            GROUP BY COALESCE(NULLIF(TRIM(supplier_nif), ''), '999999999')
            ORDER BY gross_total DESC
            "#,
        )
        .bind(tenant_id)
        .bind(period_start)
        .bind(period_end)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let mut total_taxable_base = Decimal::ZERO;
        let mut total_vat_deductible = Decimal::ZERO;
        let mut total_withholding = Decimal::ZERO;
        let mut total_gross = Decimal::ZERO;
        let mut lines = Vec::with_capacity(rows.len());

        for r in rows {
            let taxable_base: Decimal = r.get("taxable_base");
            let vat_deductible: Decimal = r.get("vat_deductible");
            let withholding_amount: Decimal = r.get("withholding_amount");
            let gross_total: Decimal = r.get("gross_total");
            total_taxable_base += taxable_base;
            total_vat_deductible += vat_deductible;
            total_withholding += withholding_amount;
            total_gross += gross_total;
            lines.push(VatSupplierAnnexLineDto {
                supplier_nif: r.get("supplier_nif"),
                supplier_name: r.get("supplier_name"),
                invoices_count: r.get("invoices_count"),
                taxable_base,
                vat_deductible,
                withholding_amount,
                gross_total,
                net_payable: r.get("net_payable"),
            });
        }

        Ok(VatSuppliersAnnexDto {
            fiscal_year,
            fiscal_month,
            period_start,
            period_end,
            suppliers_count: lines.len(),
            total_taxable_base,
            total_vat_deductible,
            total_withholding,
            total_gross,
            lines,
        })
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct VatSupplierAnnexLineDto {
    pub supplier_nif: String,
    pub supplier_name: String,
    pub invoices_count: i64,
    pub taxable_base: Decimal,
    pub vat_deductible: Decimal,
    pub withholding_amount: Decimal,
    pub gross_total: Decimal,
    pub net_payable: Decimal,
}

#[derive(Debug, Clone, Serialize)]
pub struct VatSuppliersAnnexDto {
    pub fiscal_year: i32,
    pub fiscal_month: Option<u32>,
    pub period_start: NaiveDate,
    pub period_end: NaiveDate,
    pub suppliers_count: usize,
    pub total_taxable_base: Decimal,
    pub total_vat_deductible: Decimal,
    pub total_withholding: Decimal,
    pub total_gross: Decimal,
    pub lines: Vec<VatSupplierAnnexLineDto>,
}
