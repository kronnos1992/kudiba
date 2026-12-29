use chrono::{DateTime, NaiveDate, Utc};
use rust_decimal::{Decimal, RoundingStrategy};
use serde::{Deserialize, Serialize};
use sqlx::{PgPool, Row};
use std::sync::Arc;
use uuid::Uuid;

use crate::domain::error::InventoryError;
use crate::domain::ports::event_publisher::InventoryEventPublisher;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InternalLogisticsDocumentItemDto {
    pub id: Uuid,
    pub product_id: Uuid,
    pub description: String,
    pub quantity: Decimal,
    pub unit_cost: Decimal,
    pub line_total: Decimal,
    pub batch_number: Option<String>,
    pub stock_movement_id: Option<Uuid>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InternalLogisticsDocumentDto {
    pub id: Uuid,
    pub document_number: String,
    pub doc_type: String,
    pub status: String,
    pub document_date: NaiveDate,
    pub source_warehouse_id: Option<Uuid>,
    pub destination_warehouse_id: Option<Uuid>,
    pub entity_id: Option<Uuid>,
    pub entity_name: Option<String>,
    pub cost_center_ref: Option<String>,
    pub department: Option<String>,
    pub vehicle_plate: Option<String>,
    pub driver_name: Option<String>,
    pub loading_address: Option<String>,
    pub unloading_address: Option<String>,
    pub total_cost: Decimal,
    pub notes: Option<String>,
    pub created_by: Option<String>,
    pub posted_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub items: Vec<InternalLogisticsDocumentItemDto>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateInternalLogisticsItemInput {
    pub product_id: Uuid,
    pub description: Option<String>,
    pub quantity: Decimal,
    pub batch_number: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateInternalLogisticsDocumentRequest {
    pub doc_type: String,
    pub document_date: Option<NaiveDate>,
    pub source_warehouse_id: Option<Uuid>,
    pub destination_warehouse_id: Option<Uuid>,
    pub entity_id: Option<Uuid>,
    pub entity_name: Option<String>,
    pub cost_center_ref: Option<String>,
    pub department: Option<String>,
    pub vehicle_plate: Option<String>,
    pub driver_name: Option<String>,
    pub loading_address: Option<String>,
    pub unloading_address: Option<String>,
    pub notes: Option<String>,
    pub auto_post: Option<bool>,
    pub items: Vec<CreateInternalLogisticsItemInput>,
}

pub struct InternalLogisticsService {
    pool: PgPool,
    event_publisher: Arc<dyn InventoryEventPublisher>,
}

impl InternalLogisticsService {
    pub fn new(pool: PgPool, event_publisher: Arc<dyn InventoryEventPublisher>) -> Self {
        Self {
            pool,
            event_publisher,
        }
    }

    fn doc_prefix(doc_type: &str) -> Result<&'static str, InventoryError> {
        match doc_type {
            "DELIVERY_NOTE" => Ok("GR"),
            "WAREHOUSE_TRANSFER" => Ok("TR"),
            "INTERNAL_CONSUMPTION" => Ok("CI"),
            "CONSIGNMENT" => Ok("GC"),
            "CONSIGNMENT_RETURN" => Ok("DC"),
            "SUPPLIER_RETURN" => Ok("DF"),
            _ => Err(InventoryError::ValidationError(
                "Tipo de documento interno inválido.".to_string(),
            )),
        }
    }

    async fn next_doc_number(
        &self,
        tenant_id: Uuid,
        doc_type: &str,
    ) -> Result<String, InventoryError> {
        let prefix = Self::doc_prefix(doc_type)?;
        let count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM kudiba_inventory.internal_logistics_documents WHERE tenant_id = $1 AND doc_type = $2",
        )
        .bind(tenant_id)
        .bind(doc_type)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;
        let year = Utc::now().format("%Y");
        Ok(format!("{}-{}-{:04}", prefix, year, count + 1))
    }

    pub async fn list_documents(
        &self,
        tenant_id: Uuid,
        doc_type: Option<&str>,
    ) -> Result<Vec<InternalLogisticsDocumentDto>, InventoryError> {
        let rows = if let Some(dt) = doc_type.filter(|s| !s.trim().is_empty()) {
            sqlx::query(
                r#"
                SELECT id, document_number, doc_type, status, document_date, source_warehouse_id,
                       destination_warehouse_id, entity_id, entity_name, cost_center_ref, department,
                       vehicle_plate, driver_name, loading_address, unloading_address, total_cost,
                       notes, created_by, posted_at, created_at
                FROM kudiba_inventory.internal_logistics_documents
                WHERE tenant_id = $1 AND doc_type = $2
                ORDER BY created_at DESC
                LIMIT 150
                "#,
            )
            .bind(tenant_id)
            .bind(dt.trim().to_uppercase())
            .fetch_all(&self.pool)
            .await
        } else {
            sqlx::query(
                r#"
                SELECT id, document_number, doc_type, status, document_date, source_warehouse_id,
                       destination_warehouse_id, entity_id, entity_name, cost_center_ref, department,
                       vehicle_plate, driver_name, loading_address, unloading_address, total_cost,
                       notes, created_by, posted_at, created_at
                FROM kudiba_inventory.internal_logistics_documents
                WHERE tenant_id = $1
                ORDER BY created_at DESC
                LIMIT 150
                "#,
            )
            .bind(tenant_id)
            .fetch_all(&self.pool)
            .await
        }
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let mut results = Vec::with_capacity(rows.len());
        for row in rows {
            let id: Uuid = row.get("id");
            let items = self.fetch_items(tenant_id, id).await?;
            results.push(Self::row_to_dto(&row, items));
        }
        Ok(results)
    }

    async fn fetch_items(
        &self,
        tenant_id: Uuid,
        document_id: Uuid,
    ) -> Result<Vec<InternalLogisticsDocumentItemDto>, InventoryError> {
        let rows = sqlx::query(
            r#"
            SELECT id, product_id, description, quantity, unit_cost, line_total, batch_number, stock_movement_id
            FROM kudiba_inventory.internal_logistics_document_items
            WHERE tenant_id = $1 AND document_id = $2
            "#,
        )
        .bind(tenant_id)
        .bind(document_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|r| InternalLogisticsDocumentItemDto {
                id: r.get("id"),
                product_id: r.get("product_id"),
                description: r.get("description"),
                quantity: r.get("quantity"),
                unit_cost: r.get("unit_cost"),
                line_total: r.get("line_total"),
                batch_number: r.get("batch_number"),
                stock_movement_id: r.get("stock_movement_id"),
            })
            .collect())
    }

    fn row_to_dto(
        row: &sqlx::postgres::PgRow,
        items: Vec<InternalLogisticsDocumentItemDto>,
    ) -> InternalLogisticsDocumentDto {
        InternalLogisticsDocumentDto {
            id: row.get("id"),
            document_number: row.get("document_number"),
            doc_type: row.get("doc_type"),
            status: row.get("status"),
            document_date: row.get("document_date"),
            source_warehouse_id: row.get("source_warehouse_id"),
            destination_warehouse_id: row.get("destination_warehouse_id"),
            entity_id: row.get("entity_id"),
            entity_name: row.get("entity_name"),
            cost_center_ref: row.get("cost_center_ref"),
            department: row.get("department"),
            vehicle_plate: row.get("vehicle_plate"),
            driver_name: row.get("driver_name"),
            loading_address: row.get("loading_address"),
            unloading_address: row.get("unloading_address"),
            total_cost: row.get("total_cost"),
            notes: row.get("notes"),
            created_by: row.get("created_by"),
            posted_at: row.get("posted_at"),
            created_at: row.get("created_at"),
            items,
        }
    }

    pub async fn create_document(
        &self,
        tenant_id: Uuid,
        actor_id: Uuid,
        actor_name: &str,
        req: CreateInternalLogisticsDocumentRequest,
    ) -> Result<InternalLogisticsDocumentDto, InventoryError> {
        let doc_type = req.doc_type.trim().to_uppercase();
        Self::doc_prefix(&doc_type)?;

        if req.items.is_empty() {
            return Err(InventoryError::ValidationError(
                "O documento interno deve conter pelo menos um artigo.".to_string(),
            ));
        }

        if doc_type == "WAREHOUSE_TRANSFER" {
            match (req.source_warehouse_id, req.destination_warehouse_id) {
                (Some(src), Some(dst)) if src != dst => {}
                _ => {
                    return Err(InventoryError::ValidationError(
                        "Transferência entre armazéns exige armazém de origem e destino distintos."
                            .to_string(),
                    ));
                }
            }
        } else if doc_type == "CONSIGNMENT_RETURN" {
            if req.destination_warehouse_id.is_none() && req.source_warehouse_id.is_none() {
                return Err(InventoryError::ValidationError(
                    "Indique o armazém de entrada para devolução de consignação.".to_string(),
                ));
            }
        } else if req.source_warehouse_id.is_none() {
            return Err(InventoryError::ValidationError(
                "Indique o armazém de origem para este documento interno.".to_string(),
            ));
        }

        let number = self.next_doc_number(tenant_id, &doc_type).await?;
        let doc_id = Uuid::new_v4();
        let document_date = req.document_date.unwrap_or_else(|| Utc::now().date_naive());

        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let mut total_cost = Decimal::ZERO;
        let mut prepared = Vec::with_capacity(req.items.len());
        for item in req.items {
            if item.quantity <= Decimal::ZERO {
                return Err(InventoryError::InvalidQuantity(
                    "Quantidade deve ser maior que zero.".to_string(),
                ));
            }
            let prod = sqlx::query(
                "SELECT name, current_cmp, cost_price FROM kudiba_inventory.products WHERE tenant_id = $1 AND id = $2",
            )
            .bind(tenant_id)
            .bind(item.product_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

            let Some(pr) = prod else {
                return Err(InventoryError::NotFound(format!(
                    "Artigo {} não encontrado.",
                    item.product_id
                )));
            };
            let prod_name: String = pr.get("name");
            let current_cmp: Decimal = pr.get("current_cmp");
            let cost_price: Decimal = pr.get("cost_price");
            let unit_cost = if current_cmp > Decimal::ZERO {
                current_cmp
            } else {
                cost_price
            };
            let line_total = (item.quantity * unit_cost)
                .round_dp_with_strategy(4, RoundingStrategy::MidpointAwayFromZero);
            total_cost += line_total;
            let desc = item
                .description
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(prod_name);
            prepared.push((
                item.product_id,
                desc,
                item.quantity,
                unit_cost,
                line_total,
                item.batch_number,
            ));
        }

        sqlx::query(
            r#"
            INSERT INTO kudiba_inventory.internal_logistics_documents (
                id, tenant_id, document_number, doc_type, status, document_date,
                source_warehouse_id, destination_warehouse_id, entity_id, entity_name,
                cost_center_ref, department, vehicle_plate, driver_name, loading_address,
                unloading_address, total_cost, notes, created_by
            ) VALUES (
                $1, $2, $3, $4, 'DRAFT', $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18
            )
            "#,
        )
        .bind(doc_id)
        .bind(tenant_id)
        .bind(&number)
        .bind(&doc_type)
        .bind(document_date)
        .bind(req.source_warehouse_id)
        .bind(req.destination_warehouse_id)
        .bind(req.entity_id)
        .bind(req.entity_name.as_deref())
        .bind(req.cost_center_ref.as_deref())
        .bind(req.department.as_deref())
        .bind(req.vehicle_plate.as_deref())
        .bind(req.driver_name.as_deref())
        .bind(req.loading_address.as_deref())
        .bind(req.unloading_address.as_deref())
        .bind(total_cost)
        .bind(req.notes.as_deref())
        .bind(actor_name)
        .execute(&mut *tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        for (product_id, desc, qty, unit_cost, line_total, batch_number) in prepared {
            sqlx::query(
                r#"
                INSERT INTO kudiba_inventory.internal_logistics_document_items (
                    id, tenant_id, document_id, product_id, description,
                    quantity, unit_cost, line_total, batch_number
                ) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8)
                "#,
            )
            .bind(tenant_id)
            .bind(doc_id)
            .bind(product_id)
            .bind(&desc)
            .bind(qty)
            .bind(unit_cost)
            .bind(line_total)
            .bind(batch_number.as_deref())
            .execute(&mut *tx)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;
        }

        tx.commit()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        if req.auto_post.unwrap_or(true) {
            return self.post_document(tenant_id, doc_id, actor_id).await;
        }

        let row = sqlx::query(
            r#"
            SELECT id, document_number, doc_type, status, document_date, source_warehouse_id,
                   destination_warehouse_id, entity_id, entity_name, cost_center_ref, department,
                   vehicle_plate, driver_name, loading_address, unloading_address, total_cost,
                   notes, created_by, posted_at, created_at
            FROM kudiba_inventory.internal_logistics_documents
            WHERE tenant_id = $1 AND id = $2
            "#,
        )
        .bind(tenant_id)
        .bind(doc_id)
        .fetch_one(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;
        let items = self.fetch_items(tenant_id, doc_id).await?;
        Ok(Self::row_to_dto(&row, items))
    }

    pub async fn post_document(
        &self,
        tenant_id: Uuid,
        doc_id: Uuid,
        actor_id: Uuid,
    ) -> Result<InternalLogisticsDocumentDto, InventoryError> {
        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let doc_row = sqlx::query(
            r#"
            SELECT id, document_number, doc_type, status, document_date, source_warehouse_id,
                   destination_warehouse_id, entity_id, entity_name, cost_center_ref, department,
                   vehicle_plate, driver_name, loading_address, unloading_address, total_cost,
                   notes, created_by, posted_at, created_at
            FROM kudiba_inventory.internal_logistics_documents
            WHERE tenant_id = $1 AND id = $2
            FOR UPDATE
            "#,
        )
        .bind(tenant_id)
        .bind(doc_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let Some(doc) = doc_row else {
            return Err(InventoryError::NotFound(
                "Documento interno não encontrado.".to_string(),
            ));
        };

        let status: String = doc.get("status");
        if status != "DRAFT" {
            return Err(InventoryError::ValidationError(
                "Apenas documentos em rascunho podem ser confirmados.".to_string(),
            ));
        }

        let doc_type: String = doc.get("doc_type");
        let doc_number: String = doc.get("document_number");
        let doc_date: NaiveDate = doc.get("document_date");
        let source_wh: Option<Uuid> = doc.get("source_warehouse_id");
        let dest_wh: Option<Uuid> = doc.get("destination_warehouse_id");
        let cost_center_ref: Option<String> = doc.get("cost_center_ref");
        let notes: Option<String> = doc.get("notes");

        let item_rows = sqlx::query(
            r#"
            SELECT id, product_id, description, quantity, unit_cost, line_total, batch_number
            FROM kudiba_inventory.internal_logistics_document_items
            WHERE tenant_id = $1 AND document_id = $2
            "#,
        )
        .bind(tenant_id)
        .bind(doc_id)
        .fetch_all(&mut *tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let mut posted_total_cost = Decimal::ZERO;

        for item in &item_rows {
            let item_id: Uuid = item.get("id");
            let product_id: Uuid = item.get("product_id");
            let qty: Decimal = item.get("quantity");
            let unit_cost: Decimal = item.get("unit_cost");
            let line_total: Decimal = item.get("line_total");
            posted_total_cost += line_total;

            let mv_id = Uuid::new_v4();
            match doc_type.as_str() {
                "WAREHOUSE_TRANSFER" => {
                    let src = source_wh.ok_or_else(|| {
                        InventoryError::ValidationError(
                            "Armazém de origem obrigatório.".to_string(),
                        )
                    })?;
                    let dst = dest_wh.ok_or_else(|| {
                        InventoryError::ValidationError(
                            "Armazém de destino obrigatório.".to_string(),
                        )
                    })?;
                    Self::deduct_balance(&mut tx, tenant_id, src, product_id, qty).await?;
                    Self::add_balance(&mut tx, tenant_id, dst, product_id, qty).await?;
                    Self::insert_movement(
                        &mut tx,
                        mv_id,
                        tenant_id,
                        src,
                        product_id,
                        "OUT_TRANSFER",
                        qty,
                        unit_cost,
                        line_total,
                        &doc_number,
                        notes.as_deref(),
                        actor_id,
                    )
                    .await?;
                    Self::insert_movement(
                        &mut tx,
                        Uuid::new_v4(),
                        tenant_id,
                        dst,
                        product_id,
                        "IN_TRANSFER",
                        qty,
                        unit_cost,
                        line_total,
                        &doc_number,
                        notes.as_deref(),
                        actor_id,
                    )
                    .await?;
                }
                "CONSIGNMENT_RETURN" => {
                    let target_wh = dest_wh.or(source_wh).ok_or_else(|| {
                        InventoryError::ValidationError(
                            "Armazém de destino obrigatório.".to_string(),
                        )
                    })?;
                    Self::add_balance(&mut tx, tenant_id, target_wh, product_id, qty).await?;
                    Self::insert_movement(
                        &mut tx,
                        mv_id,
                        tenant_id,
                        target_wh,
                        product_id,
                        "IN_RETURN",
                        qty,
                        unit_cost,
                        line_total,
                        &doc_number,
                        notes.as_deref(),
                        actor_id,
                    )
                    .await?;
                }
                other => {
                    let src = source_wh.ok_or_else(|| {
                        InventoryError::ValidationError(
                            "Armazém de origem obrigatório.".to_string(),
                        )
                    })?;
                    let kind = match other {
                        "INTERNAL_CONSUMPTION" => "OUT_CONSUMPTION",
                        "CONSIGNMENT" => "OUT_CONSIGNMENT",
                        "SUPPLIER_RETURN" => "OUT_RETURN",
                        _ => "OUT_TRANSFER",
                    };
                    Self::deduct_balance(&mut tx, tenant_id, src, product_id, qty).await?;
                    Self::insert_movement(
                        &mut tx,
                        mv_id,
                        tenant_id,
                        src,
                        product_id,
                        kind,
                        qty,
                        unit_cost,
                        line_total,
                        &doc_number,
                        notes.as_deref(),
                        actor_id,
                    )
                    .await?;
                }
            }

            sqlx::query(
                "UPDATE kudiba_inventory.internal_logistics_document_items SET stock_movement_id = $1 WHERE tenant_id = $2 AND id = $3",
            )
            .bind(mv_id)
            .bind(tenant_id)
            .bind(item_id)
            .execute(&mut *tx)
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;
        }

        let updated_row = sqlx::query(
            r#"
            UPDATE kudiba_inventory.internal_logistics_documents
            SET status = 'POSTED', posted_at = NOW(), total_cost = $1
            WHERE tenant_id = $2 AND id = $3
            RETURNING id, document_number, doc_type, status, document_date, source_warehouse_id,
                      destination_warehouse_id, entity_id, entity_name, cost_center_ref, department,
                      vehicle_plate, driver_name, loading_address, unloading_address, total_cost,
                      notes, created_by, posted_at, created_at
            "#,
        )
        .bind(posted_total_cost)
        .bind(tenant_id)
        .bind(doc_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        tx.commit()
            .await
            .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        if doc_type == "INTERNAL_CONSUMPTION" && posted_total_cost > Decimal::ZERO {
            let payload = serde_json::json!({
                "documentRef": doc_number,
                "movementDate": doc_date.format("%Y-%m-%d").to_string(),
                "totalCost": posted_total_cost,
                "costCenterRef": cost_center_ref,
                "expenseAccountCode": "71.1",
            });
            if let Err(err) = self
                .event_publisher
                .publish_domain_event(
                    tenant_id,
                    "inventory.event.internal_consumption_posted",
                    "inventory.internal_consumption_posted",
                    payload,
                )
                .await
            {
                tracing::warn!(error = %err, document = %doc_number, "Falha ao publicar evento de consumo interno");
            }
        }

        let items = self.fetch_items(tenant_id, doc_id).await?;
        Ok(Self::row_to_dto(&updated_row, items))
    }

    pub async fn cancel_document(
        &self,
        tenant_id: Uuid,
        doc_id: Uuid,
    ) -> Result<(), InventoryError> {
        let affected = sqlx::query(
            "UPDATE kudiba_inventory.internal_logistics_documents SET status = 'CANCELLED' WHERE tenant_id = $1 AND id = $2 AND status = 'DRAFT'",
        )
        .bind(tenant_id)
        .bind(doc_id)
        .execute(&self.pool)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?
        .rows_affected();

        if affected == 0 {
            return Err(InventoryError::ValidationError(
                "Apenas documentos em rascunho podem ser cancelados.".to_string(),
            ));
        }
        Ok(())
    }

    async fn deduct_balance(
        tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
        tenant_id: Uuid,
        warehouse_id: Uuid,
        product_id: Uuid,
        qty: Decimal,
    ) -> Result<(), InventoryError> {
        let current: Option<Decimal> = sqlx::query_scalar(
            "SELECT quantity_on_hand FROM kudiba_inventory.stock_balances WHERE tenant_id = $1 AND warehouse_id = $2 AND product_id = $3 FOR UPDATE",
        )
        .bind(tenant_id)
        .bind(warehouse_id)
        .bind(product_id)
        .fetch_optional(&mut **tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        let available = current.unwrap_or(Decimal::ZERO);
        if available < qty {
            return Err(InventoryError::InsufficientStock {
                product_id,
                requested: qty,
                available,
            });
        }

        sqlx::query(
            "UPDATE kudiba_inventory.stock_balances SET quantity_on_hand = quantity_on_hand - $1, updated_at = NOW() WHERE tenant_id = $2 AND warehouse_id = $3 AND product_id = $4",
        )
        .bind(qty)
        .bind(tenant_id)
        .bind(warehouse_id)
        .bind(product_id)
        .execute(&mut **tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        Ok(())
    }

    async fn add_balance(
        tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
        tenant_id: Uuid,
        warehouse_id: Uuid,
        product_id: Uuid,
        qty: Decimal,
    ) -> Result<(), InventoryError> {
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
        .bind(warehouse_id)
        .bind(product_id)
        .bind(qty)
        .execute(&mut **tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    async fn insert_movement(
        tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
        id: Uuid,
        tenant_id: Uuid,
        warehouse_id: Uuid,
        product_id: Uuid,
        kind: &str,
        qty: Decimal,
        unit_cost: Decimal,
        total_cost: Decimal,
        doc_ref: &str,
        notes: Option<&str>,
        actor_id: Uuid,
    ) -> Result<(), InventoryError> {
        sqlx::query(
            r#"
            INSERT INTO kudiba_inventory.stock_movements (
                id, tenant_id, warehouse_id, product_id, movement_type,
                quantity, unit_cost, total_cost, resulting_cmp, document_ref, notes, created_by
            ) VALUES (
                $1, $2, $3, $4, $5::kudiba_inventory.stock_movement_kind,
                $6, $7, $8, $9, $10, $11, $12
            )
            "#,
        )
        .bind(id)
        .bind(tenant_id)
        .bind(warehouse_id)
        .bind(product_id)
        .bind(kind)
        .bind(qty)
        .bind(unit_cost)
        .bind(total_cost)
        .bind(unit_cost)
        .bind(doc_ref)
        .bind(notes)
        .bind(actor_id)
        .execute(&mut **tx)
        .await
        .map_err(|e| InventoryError::DatabaseError(e.to_string()))?;

        Ok(())
    }
}
