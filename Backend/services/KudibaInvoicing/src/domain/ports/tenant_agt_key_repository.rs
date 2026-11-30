use async_trait::async_trait;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::domain::ports::db_session::{DbSession, RepositoryError};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TenantAgtKeyMetadata {
    pub tenant_id: Uuid,
    pub configured: bool,
    pub public_key_pem: String,
    pub key_fingerprint_sha256: String,
    pub key_version: String,
    pub key_source: String,
    pub updated_by: Option<String>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct StoredTenantAgtKey {
    pub metadata: TenantAgtKeyMetadata,
    pub encrypted_private_key: Vec<u8>,
    pub encryption_nonce: Vec<u8>,
}

#[async_trait]
pub trait TenantAgtKeyRepository: Send + Sync {
    async fn upsert(
        &self,
        session: &mut dyn DbSession,
        record: &StoredTenantAgtKey,
    ) -> Result<(), RepositoryError>;

    async fn find_by_tenant(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
    ) -> Result<Option<StoredTenantAgtKey>, RepositoryError>;

    async fn delete_by_tenant(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
    ) -> Result<bool, RepositoryError>;
}
