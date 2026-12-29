use async_trait::async_trait;
use sqlx::Row;
use uuid::Uuid;

use crate::domain::ports::db_session::{DbSession, RepositoryError};
use crate::domain::ports::tenant_agt_key_repository::{
    StoredTenantAgtKey, TenantAgtKeyMetadata, TenantAgtKeyRepository,
};

#[derive(Debug, Default, Clone, Copy)]
pub struct PgTenantAgtKeyRepository;

impl PgTenantAgtKeyRepository {
    pub const fn new() -> Self {
        Self
    }
}

#[async_trait]
impl TenantAgtKeyRepository for PgTenantAgtKeyRepository {
    async fn upsert(
        &self,
        session: &mut dyn DbSession,
        record: &StoredTenantAgtKey,
    ) -> Result<(), RepositoryError> {
        sqlx::query(
            "INSERT INTO kudiba_core.tenant_agt_keys ( \
                tenant_id, encrypted_private_key, encryption_nonce, public_key_pem, \
                key_fingerprint_sha256, key_version, key_source, updated_by, created_at, updated_at \
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) \
            ON CONFLICT (tenant_id) DO UPDATE SET \
                encrypted_private_key = EXCLUDED.encrypted_private_key, \
                encryption_nonce = EXCLUDED.encryption_nonce, \
                public_key_pem = EXCLUDED.public_key_pem, \
                key_fingerprint_sha256 = EXCLUDED.key_fingerprint_sha256, \
                key_version = EXCLUDED.key_version, \
                key_source = EXCLUDED.key_source, \
                updated_by = EXCLUDED.updated_by, \
                updated_at = EXCLUDED.updated_at",
        )
        .bind(record.metadata.tenant_id)
        .bind(&record.encrypted_private_key)
        .bind(&record.encryption_nonce)
        .bind(&record.metadata.public_key_pem)
        .bind(&record.metadata.key_fingerprint_sha256)
        .bind(&record.metadata.key_version)
        .bind(&record.metadata.key_source)
        .bind(&record.metadata.updated_by)
        .bind(record.metadata.updated_at)
        .execute(session.connection())
        .await?;

        Ok(())
    }

    async fn find_by_tenant(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
    ) -> Result<Option<StoredTenantAgtKey>, RepositoryError> {
        let Some(row) = sqlx::query(
            "SELECT tenant_id, encrypted_private_key, encryption_nonce, public_key_pem, \
                    key_fingerprint_sha256, key_version, key_source, updated_by, updated_at \
             FROM kudiba_core.tenant_agt_keys \
             WHERE tenant_id = $1",
        )
        .bind(tenant_id)
        .fetch_optional(session.connection())
        .await?
        else {
            return Ok(None);
        };

        Ok(Some(StoredTenantAgtKey {
            metadata: TenantAgtKeyMetadata {
                tenant_id: row.try_get("tenant_id")?,
                configured: true,
                public_key_pem: row.try_get("public_key_pem")?,
                key_fingerprint_sha256: row.try_get("key_fingerprint_sha256")?,
                key_version: row.try_get("key_version")?,
                key_source: row.try_get("key_source")?,
                updated_by: row.try_get("updated_by")?,
                updated_at: row.try_get("updated_at")?,
            },
            encrypted_private_key: row.try_get("encrypted_private_key")?,
            encryption_nonce: row.try_get("encryption_nonce")?,
        }))
    }

    async fn delete_by_tenant(
        &self,
        session: &mut dyn DbSession,
        tenant_id: Uuid,
    ) -> Result<bool, RepositoryError> {
        let res = sqlx::query("DELETE FROM kudiba_core.tenant_agt_keys WHERE tenant_id = $1")
            .bind(tenant_id)
            .execute(session.connection())
            .await?;
        Ok(res.rows_affected() > 0)
    }
}
