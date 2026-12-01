use async_trait::async_trait;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::domain::ports::db_session::{DbSession, RepositoryError};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtSubmissionRecord {
    pub id: Uuid,
    pub tenant_id: Uuid,
    pub submission_uuid: Uuid,
    pub request_id: Option<String>,
    pub fiscal_year: i32,
    pub fiscal_month: Option<i32>,
    pub status: String,
    pub result_code: Option<i32>,
    pub total_documents: i32,
    pub accepted_count: i32,
    pub rejected_count: i32,
    pub retry_count: i32,
    pub max_retries: i32,
    pub next_retry_at: Option<DateTime<Utc>>,
    pub last_error: Option<String>,
    pub error_list: serde_json::Value,
    pub submitted_at: Option<DateTime<Utc>>,
    pub last_polled_at: Option<DateTime<Utc>>,
    pub completed_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtSubmissionItemRecord {
    pub id: Uuid,
    pub submission_id: Uuid,
    pub tenant_id: Uuid,
    pub invoice_id: Uuid,
    pub document_number: String,
    pub status: String,
    pub agt_document_status: Option<String>,
    pub error_list: serde_json::Value,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtSubmissionWithItems {
    #[serde(flatten)]
    pub submission: AgtSubmissionRecord,
    pub items: Vec<AgtSubmissionItemRecord>,
}

#[derive(Debug, Clone)]
pub struct NewAgtSubmissionItem {
    pub invoice_id: Uuid,
    pub document_number: String,
}

#[derive(Debug, Clone)]
pub struct AgtDispatchUpdate {
    pub submission_id: Uuid,
    pub submission_uuid: Uuid,
    pub request_id: Option<String>,
    pub status: String,
    pub accepted_count: i32,
    pub rejected_count: i32,
    pub increment_retry: bool,
    pub next_retry_at: Option<DateTime<Utc>>,
    pub last_error: Option<String>,
    pub error_list: serde_json::Value,
    pub item_status: String,
}

#[derive(Debug, Clone)]
pub struct AgtSubmissionItemUpdate {
    pub document_number: String,
    pub status: String,
    pub agt_document_status: Option<String>,
    pub error_list: serde_json::Value,
}

#[derive(Debug, Clone)]
pub struct AgtPollUpdate {
    pub submission_id: Uuid,
    pub status: String,
    pub result_code: Option<i32>,
    pub accepted_count: i32,
    pub rejected_count: i32,
    pub next_retry_at: Option<DateTime<Utc>>,
    pub last_error: Option<String>,
    pub error_list: serde_json::Value,
    pub completed: bool,
    pub item_updates: Vec<AgtSubmissionItemUpdate>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtQueueSummary {
    pub pending_count: i64,
    pub contingency_queued_count: i64,
    pub processing_count: i64,
    pub validated_count: i64,
    pub rejected_count: i64,
    pub last_successful_sync_at: Option<DateTime<Utc>>,
}

#[async_trait]
pub trait AgtSubmissionRepository: Send + Sync {
    async fn create_submission(
        &self,
        session: &mut dyn DbSession,
        submission: &AgtSubmissionRecord,
        items: &[NewAgtSubmissionItem],
    ) -> Result<(), RepositoryError>;

    async fn update_after_dispatch(
        &self,
        session: &mut dyn DbSession,
        update: &AgtDispatchUpdate,
    ) -> Result<(), RepositoryError>;

    async fn update_after_poll(
        &self,
        session: &mut dyn DbSession,
        update: &AgtPollUpdate,
    ) -> Result<(), RepositoryError>;

    async fn find_by_id_with_items(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        submission_id: Uuid,
    ) -> Result<Option<AgtSubmissionWithItems>, RepositoryError>;

    async fn find_by_request_id(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        request_id: &str,
    ) -> Result<Option<AgtSubmissionRecord>, RepositoryError>;

    async fn find_by_submission_uuid(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        submission_uuid: Uuid,
    ) -> Result<Option<AgtSubmissionRecord>, RepositoryError>;

    async fn list_by_tenant(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        status_filter: Option<&str>,
        limit: i64,
    ) -> Result<Vec<AgtSubmissionRecord>, RepositoryError>;

    async fn find_active_or_valid_invoice_ids(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        invoice_ids: &[Uuid],
    ) -> Result<Vec<Uuid>, RepositoryError>;

    async fn find_due_for_retry(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        limit: i64,
    ) -> Result<Vec<AgtSubmissionRecord>, RepositoryError>;

    async fn find_due_for_poll(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        limit: i64,
    ) -> Result<Vec<AgtSubmissionRecord>, RepositoryError>;

    async fn load_item_invoice_ids(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
        submission_id: Uuid,
    ) -> Result<Vec<Uuid>, RepositoryError>;

    async fn queue_summary(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
    ) -> Result<AgtQueueSummary, RepositoryError>;
}
