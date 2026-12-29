use async_trait::async_trait;
use chrono::{DateTime, Utc};
use sqlx::postgres::PgRow;
use sqlx::Row;
use uuid::Uuid;

use crate::domain::ports::agt_submission_repository::{
    AgtDispatchUpdate, AgtPollUpdate, AgtQueueSummary, AgtSubmissionItemRecord,
    AgtSubmissionRecord, AgtSubmissionRepository, AgtSubmissionWithItems, NewAgtSubmissionItem,
};
use crate::domain::ports::db_session::{DbSession, RepositoryError};

const SELECT_SUBMISSION_BY_ID: &str =
    "SELECT id, tenant_id, submission_uuid, request_id, fiscal_year, fiscal_month, status, \
     result_code, total_documents, accepted_count, rejected_count, retry_count, max_retries, \
     next_retry_at, last_error, error_list, submitted_at, last_polled_at, completed_at, \
     created_at, updated_at \
     FROM kudiba_core.agt_submissions \
     WHERE tenant_id = $1 AND id = $2";

const SELECT_SUBMISSION_BY_REQUEST_ID: &str =
    "SELECT id, tenant_id, submission_uuid, request_id, fiscal_year, fiscal_month, status, \
     result_code, total_documents, accepted_count, rejected_count, retry_count, max_retries, \
     next_retry_at, last_error, error_list, submitted_at, last_polled_at, completed_at, \
     created_at, updated_at \
     FROM kudiba_core.agt_submissions \
     WHERE tenant_id = $1 AND request_id = $2 \
     ORDER BY created_at DESC \
     LIMIT 1";

const SELECT_SUBMISSION_BY_UUID: &str =
    "SELECT id, tenant_id, submission_uuid, request_id, fiscal_year, fiscal_month, status, \
     result_code, total_documents, accepted_count, rejected_count, retry_count, max_retries, \
     next_retry_at, last_error, error_list, submitted_at, last_polled_at, completed_at, \
     created_at, updated_at \
     FROM kudiba_core.agt_submissions \
     WHERE tenant_id = $1 AND submission_uuid = $2 \
     ORDER BY created_at DESC \
     LIMIT 1";

const SELECT_ITEMS_BY_SUBMISSION: &str =
    "SELECT id, submission_id, tenant_id, invoice_id, document_number, status, \
     agt_document_status, error_list, updated_at \
     FROM kudiba_core.agt_submission_items \
     WHERE tenant_id = $1 AND submission_id = $2 \
     ORDER BY document_number ASC";

const LIST_SUBMISSIONS_BY_TENANT: &str =
    "SELECT id, tenant_id, submission_uuid, request_id, fiscal_year, fiscal_month, status, \
     result_code, total_documents, accepted_count, rejected_count, retry_count, max_retries, \
     next_retry_at, last_error, error_list, submitted_at, last_polled_at, completed_at, \
     created_at, updated_at \
     FROM kudiba_core.agt_submissions \
     WHERE tenant_id = $1 \
     ORDER BY created_at DESC \
     LIMIT $2";

const LIST_SUBMISSIONS_BY_TENANT_STATUS: &str =
    "SELECT id, tenant_id, submission_uuid, request_id, fiscal_year, fiscal_month, status, \
     result_code, total_documents, accepted_count, rejected_count, retry_count, max_retries, \
     next_retry_at, last_error, error_list, submitted_at, last_polled_at, completed_at, \
     created_at, updated_at \
     FROM kudiba_core.agt_submissions \
     WHERE tenant_id = $1 AND status = $2 \
     ORDER BY created_at DESC \
     LIMIT $3";

const SELECT_DUE_FOR_RETRY: &str =
    "SELECT id, tenant_id, submission_uuid, request_id, fiscal_year, fiscal_month, status, \
     result_code, total_documents, accepted_count, rejected_count, retry_count, max_retries, \
     next_retry_at, last_error, error_list, submitted_at, last_polled_at, completed_at, \
     created_at, updated_at \
     FROM kudiba_core.agt_submissions \
     WHERE tenant_id = $1 \
       AND status = 'CONTINGENCY_QUEUED' \
       AND retry_count < max_retries \
       AND (next_retry_at IS NULL OR next_retry_at <= NOW()) \
     ORDER BY created_at ASC \
     LIMIT $2";

const SELECT_DUE_FOR_POLL: &str =
    "SELECT id, tenant_id, submission_uuid, request_id, fiscal_year, fiscal_month, status, \
     result_code, total_documents, accepted_count, rejected_count, retry_count, max_retries, \
     next_retry_at, last_error, error_list, submitted_at, last_polled_at, completed_at, \
     created_at, updated_at \
     FROM kudiba_core.agt_submissions \
     WHERE tenant_id = $1 \
       AND status IN ('SUBMITTED', 'PROCESSING') \
       AND request_id IS NOT NULL \
       AND request_id <> '' \
       AND (next_retry_at IS NULL OR next_retry_at <= NOW()) \
     ORDER BY updated_at ASC \
     LIMIT $2";

#[derive(Debug, Default, Clone, Copy)]
pub struct PgAgtSubmissionRepository;

impl PgAgtSubmissionRepository {
    pub const fn new() -> Self {
        Self
    }

    fn map_submission(row: &PgRow) -> Result<AgtSubmissionRecord, RepositoryError> {
        Ok(AgtSubmissionRecord {
            id: row.try_get("id")?,
            tenant_id: row.try_get("tenant_id")?,
            submission_uuid: row.try_get("submission_uuid")?,
            request_id: row.try_get("request_id")?,
            fiscal_year: row.try_get("fiscal_year")?,
            fiscal_month: row.try_get("fiscal_month")?,
            status: row.try_get("status")?,
            result_code: row.try_get("result_code")?,
            total_documents: row.try_get("total_documents")?,
            accepted_count: row.try_get("accepted_count")?,
            rejected_count: row.try_get("rejected_count")?,
            retry_count: row.try_get("retry_count")?,
            max_retries: row.try_get("max_retries")?,
            next_retry_at: row.try_get("next_retry_at")?,
            last_error: row.try_get("last_error")?,
            error_list: row.try_get("error_list")?,
            submitted_at: row.try_get("submitted_at")?,
            last_polled_at: row.try_get("last_polled_at")?,
            completed_at: row.try_get("completed_at")?,
            created_at: row.try_get("created_at")?,
            updated_at: row.try_get("updated_at")?,
        })
    }

    fn map_item(row: &PgRow) -> Result<AgtSubmissionItemRecord, RepositoryError> {
        Ok(AgtSubmissionItemRecord {
            id: row.try_get("id")?,
            submission_id: row.try_get("submission_id")?,
            tenant_id: row.try_get("tenant_id")?,
            invoice_id: row.try_get("invoice_id")?,
            document_number: row.try_get("document_number")?,
            status: row.try_get("status")?,
            agt_document_status: row.try_get("agt_document_status")?,
            error_list: row.try_get("error_list")?,
            updated_at: row.try_get("updated_at")?,
        })
    }
}

#[async_trait]
impl AgtSubmissionRepository for PgAgtSubmissionRepository {
    async fn create_submission(
        &self,
        session: &mut dyn DbSession,
        submission: &AgtSubmissionRecord,
        items: &[NewAgtSubmissionItem],
    ) -> Result<(), RepositoryError> {
        sqlx::query(
            "INSERT INTO kudiba_core.agt_submissions ( \
                id, tenant_id, submission_uuid, request_id, fiscal_year, fiscal_month, status, \
                result_code, total_documents, accepted_count, rejected_count, retry_count, \
                max_retries, next_retry_at, last_error, error_list, submitted_at, last_polled_at, \
                completed_at, created_at, updated_at \
            ) VALUES ( \
                $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, \
                $19, $20, $21 \
            )",
        )
        .bind(submission.id)
        .bind(submission.tenant_id)
        .bind(submission.submission_uuid)
        .bind(&submission.request_id)
        .bind(submission.fiscal_year)
        .bind(submission.fiscal_month)
        .bind(&submission.status)
        .bind(submission.result_code)
        .bind(submission.total_documents)
        .bind(submission.accepted_count)
        .bind(submission.rejected_count)
        .bind(submission.retry_count)
        .bind(submission.max_retries)
        .bind(submission.next_retry_at)
        .bind(&submission.last_error)
        .bind(&submission.error_list)
        .bind(submission.submitted_at)
        .bind(submission.last_polled_at)
        .bind(submission.completed_at)
        .bind(submission.created_at)
        .bind(submission.updated_at)
        .execute(session.connection())
        .await?;

        for item in items {
            sqlx::query(
                "INSERT INTO kudiba_core.agt_submission_items ( \
                    submission_id, tenant_id, invoice_id, document_number, status \
                ) VALUES ($1, $2, $3, $4, $5) \
                ON CONFLICT (submission_id, invoice_id) DO NOTHING",
            )
            .bind(submission.id)
            .bind(submission.tenant_id)
            .bind(item.invoice_id)
            .bind(&item.document_number)
            .bind(&submission.status)
            .execute(session.connection())
            .await?;
        }

        Ok(())
    }

    async fn update_after_dispatch(
        &self,
        session: &mut dyn DbSession,
        update: &AgtDispatchUpdate,
    ) -> Result<(), RepositoryError> {
        let now = Utc::now();
        let submitted_at = if update.request_id.is_some() {
            Some(now)
        } else {
            None
        };
        let completed_at = if update.status == "REJECTED" {
            Some(now)
        } else {
            None
        };

        sqlx::query(
            "UPDATE kudiba_core.agt_submissions \
             SET submission_uuid = $2, \
                 request_id = COALESCE($3, request_id), \
                 status = $4, \
                 accepted_count = $5, \
                 rejected_count = $6, \
                 retry_count = CASE WHEN $7 THEN retry_count + 1 ELSE retry_count END, \
                 next_retry_at = $8, \
                 last_error = $9, \
                 error_list = $10, \
                 submitted_at = COALESCE($11, submitted_at), \
                 completed_at = COALESCE($12, completed_at), \
                 updated_at = $13 \
             WHERE id = $1",
        )
        .bind(update.submission_id)
        .bind(update.submission_uuid)
        .bind(&update.request_id)
        .bind(&update.status)
        .bind(update.accepted_count)
        .bind(update.rejected_count)
        .bind(update.increment_retry)
        .bind(update.next_retry_at)
        .bind(&update.last_error)
        .bind(&update.error_list)
        .bind(submitted_at)
        .bind(completed_at)
        .bind(now)
        .execute(session.connection())
        .await?;

        sqlx::query(
            "UPDATE kudiba_core.agt_submission_items \
             SET status = $2, updated_at = $3 \
             WHERE submission_id = $1",
        )
        .bind(update.submission_id)
        .bind(&update.item_status)
        .bind(now)
        .execute(session.connection())
        .await?;

        Ok(())
    }

    async fn update_after_poll(
        &self,
        session: &mut dyn DbSession,
        update: &AgtPollUpdate,
    ) -> Result<(), RepositoryError> {
        let now = Utc::now();
        let completed_at = if update.completed { Some(now) } else { None };

        sqlx::query(
            "UPDATE kudiba_core.agt_submissions \
             SET status = $2, \
                 result_code = COALESCE($3, result_code), \
                 accepted_count = $4, \
                 rejected_count = $5, \
                 next_retry_at = $6, \
                 last_error = $7, \
                 error_list = $8, \
                 last_polled_at = $9, \
                 completed_at = COALESCE($10, completed_at), \
                 updated_at = $9 \
             WHERE id = $1",
        )
        .bind(update.submission_id)
        .bind(&update.status)
        .bind(update.result_code)
        .bind(update.accepted_count)
        .bind(update.rejected_count)
        .bind(update.next_retry_at)
        .bind(&update.last_error)
        .bind(&update.error_list)
        .bind(now)
        .bind(completed_at)
        .execute(session.connection())
        .await?;

        for item in &update.item_updates {
            sqlx::query(
                "UPDATE kudiba_core.agt_submission_items \
                 SET status = $3, \
                     agt_document_status = $4, \
                     error_list = $5, \
                     updated_at = $6 \
                 WHERE submission_id = $1 AND document_number = $2",
            )
            .bind(update.submission_id)
            .bind(&item.document_number)
            .bind(&item.status)
            .bind(&item.agt_document_status)
            .bind(&item.error_list)
            .bind(now)
            .execute(session.connection())
            .await?;
        }

        Ok(())
    }

    async fn find_by_id_with_items(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        submission_id: Uuid,
    ) -> Result<Option<AgtSubmissionWithItems>, RepositoryError> {
        let Some(row) = sqlx::query(SELECT_SUBMISSION_BY_ID)
            .bind(tenant_id)
            .bind(submission_id)
            .fetch_optional(session.connection())
            .await?
        else {
            return Ok(None);
        };

        let submission = Self::map_submission(&row)?;

        let item_rows = sqlx::query(SELECT_ITEMS_BY_SUBMISSION)
            .bind(tenant_id)
            .bind(submission_id)
            .fetch_all(session.connection())
            .await?;

        let items = item_rows
            .iter()
            .map(Self::map_item)
            .collect::<Result<Vec<_>, _>>()?;

        Ok(Some(AgtSubmissionWithItems { submission, items }))
    }

    async fn find_by_request_id(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        request_id: &str,
    ) -> Result<Option<AgtSubmissionRecord>, RepositoryError> {
        let Some(row) = sqlx::query(SELECT_SUBMISSION_BY_REQUEST_ID)
            .bind(tenant_id)
            .bind(request_id)
            .fetch_optional(session.connection())
            .await?
        else {
            return Ok(None);
        };

        Self::map_submission(&row).map(Some)
    }

    async fn find_by_submission_uuid(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        submission_uuid: Uuid,
    ) -> Result<Option<AgtSubmissionRecord>, RepositoryError> {
        let Some(row) = sqlx::query(SELECT_SUBMISSION_BY_UUID)
            .bind(tenant_id)
            .bind(submission_uuid)
            .fetch_optional(session.connection())
            .await?
        else {
            return Ok(None);
        };

        Self::map_submission(&row).map(Some)
    }

    async fn list_by_tenant(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        status_filter: Option<&str>,
        limit: i64,
    ) -> Result<Vec<AgtSubmissionRecord>, RepositoryError> {
        let capped_limit = limit.clamp(1, 200);
        let rows = if let Some(status) = status_filter {
            sqlx::query(LIST_SUBMISSIONS_BY_TENANT_STATUS)
                .bind(tenant_id)
                .bind(status)
                .bind(capped_limit)
                .fetch_all(session.connection())
                .await?
        } else {
            sqlx::query(LIST_SUBMISSIONS_BY_TENANT)
                .bind(tenant_id)
                .bind(capped_limit)
                .fetch_all(session.connection())
                .await?
        };

        rows.iter().map(Self::map_submission).collect()
    }

    async fn find_active_or_valid_invoice_ids(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        invoice_ids: &[Uuid],
    ) -> Result<Vec<Uuid>, RepositoryError> {
        if invoice_ids.is_empty() {
            return Ok(Vec::new());
        }

        let ids = sqlx::query_scalar::<_, Uuid>(
            "SELECT DISTINCT invoice_id \
             FROM kudiba_core.agt_submission_items \
             WHERE tenant_id = $1 \
               AND invoice_id = ANY($2) \
               AND status IN ('SUBMITTED', 'PROCESSING', 'VALID', 'CONTINGENCY_QUEUED')",
        )
        .bind(tenant_id)
        .bind(invoice_ids)
        .fetch_all(session.connection())
        .await?;

        Ok(ids)
    }

    async fn find_due_for_retry(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        limit: i64,
    ) -> Result<Vec<AgtSubmissionRecord>, RepositoryError> {
        let rows = sqlx::query(SELECT_DUE_FOR_RETRY)
            .bind(tenant_id)
            .bind(limit.clamp(1, 100))
            .fetch_all(session.connection())
            .await?;

        rows.iter().map(Self::map_submission).collect()
    }

    async fn find_due_for_poll(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        limit: i64,
    ) -> Result<Vec<AgtSubmissionRecord>, RepositoryError> {
        let rows = sqlx::query(SELECT_DUE_FOR_POLL)
            .bind(tenant_id)
            .bind(limit.clamp(1, 100))
            .fetch_all(session.connection())
            .await?;

        rows.iter().map(Self::map_submission).collect()
    }

    async fn load_item_invoice_ids(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        submission_id: Uuid,
    ) -> Result<Vec<Uuid>, RepositoryError> {
        let ids = sqlx::query_scalar::<_, Uuid>(
            "SELECT invoice_id \
             FROM kudiba_core.agt_submission_items \
             WHERE tenant_id = $1 AND submission_id = $2 \
             ORDER BY document_number ASC",
        )
        .bind(tenant_id)
        .bind(submission_id)
        .fetch_all(session.connection())
        .await?;

        Ok(ids)
    }

    async fn queue_summary(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
    ) -> Result<AgtQueueSummary, RepositoryError> {
        let row = sqlx::query(
            "SELECT \
                COUNT(*) FILTER (WHERE status = 'PENDING') AS pending_count, \
                COUNT(*) FILTER (WHERE status = 'CONTINGENCY_QUEUED') AS contingency_queued_count, \
                COUNT(*) FILTER (WHERE status IN ('SUBMITTED', 'PROCESSING')) AS processing_count, \
                COUNT(*) FILTER (WHERE status IN ('VALIDATED', 'PARTIALLY_VALIDATED')) AS validated_count, \
                COUNT(*) FILTER (WHERE status IN ('REJECTED', 'CANCELLED')) AS rejected_count, \
                MAX(COALESCE(completed_at, submitted_at)) FILTER ( \
                    WHERE request_id IS NOT NULL AND request_id <> '' \
                ) AS last_successful_sync_at \
             FROM kudiba_core.agt_submissions \
             WHERE tenant_id = $1",
        )
        .bind(tenant_id)
        .fetch_one(session.connection())
        .await?;

        let last_successful_sync_at: Option<DateTime<Utc>> =
            row.try_get("last_successful_sync_at")?;

        Ok(AgtQueueSummary {
            pending_count: row.try_get("pending_count")?,
            contingency_queued_count: row.try_get("contingency_queued_count")?,
            processing_count: row.try_get("processing_count")?,
            validated_count: row.try_get("validated_count")?,
            rejected_count: row.try_get("rejected_count")?,
            last_successful_sync_at,
        })
    }
}
