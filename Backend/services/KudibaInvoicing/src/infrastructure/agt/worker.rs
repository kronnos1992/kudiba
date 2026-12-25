use std::sync::Arc;
use std::time::Duration;

use chrono::{DateTime, Utc};
use tokio::sync::watch;
use uuid::Uuid;

use crate::domain::error::DomainError;
use crate::domain::ports::agt_submission_repository::{
    AgtDispatchUpdate, AgtPollUpdate, AgtSubmissionItemUpdate, AgtSubmissionRepository,
};
use crate::domain::ports::crypto_signer::CryptoSigner;
use crate::domain::ports::db_session::{DbSession, DbSessionFactory};
use crate::domain::ports::invoice_repository::InvoiceRepository;
use crate::domain::ports::tenant_agt_key_repository::TenantAgtKeyRepository;
use crate::domain::ports::tenant_repository::TenantRepository;
use crate::infrastructure::agt::client::{
    AgtChunkDispatchOutcome, AgtClient, AgtStatusPollOutcome,
};
use crate::infrastructure::crypto::key_vault::KeyVault;
use crate::infrastructure::crypto::rsa_signer::RsaCryptoSigner;

const INITIAL_POLL_DELAY_SECS: i64 = 15;
const PREMATURE_POLL_DELAY_SECS: i64 = 60;
const PROCESSING_POLL_DELAY_SECS: i64 = 30;
const RATE_LIMIT_POLL_DELAY_SECS: i64 = 125;
const MAX_RETRY_BACKOFF_SECS: i64 = 3600;

#[derive(Debug, Default, Clone, Copy)]
pub struct AgtWorkerCycleStats {
    pub retried_batches: usize,
    pub polled_batches: usize,
}

pub fn compute_retry_backoff(retry_attempt: i32) -> DateTime<Utc> {
    let shift = retry_attempt.clamp(0, 10) as u32;
    let secs = (30_i64.saturating_mul(1_i64 << shift)).min(MAX_RETRY_BACKOFF_SECS);
    Utc::now() + chrono::Duration::seconds(secs)
}

pub fn build_dispatch_update(
    submission_id: Uuid,
    current_retry_count: i32,
    outcome: &AgtChunkDispatchOutcome,
    is_retry: bool,
) -> AgtDispatchUpdate {
    let (next_retry_at, item_status, increment_retry) = if outcome.retryable {
        (
            Some(compute_retry_backoff(
                current_retry_count + if is_retry { 1 } else { 0 },
            )),
            "CONTINGENCY_QUEUED".to_string(),
            is_retry,
        )
    } else {
        match outcome.status.as_str() {
            "SUBMITTED" => (
                Some(Utc::now() + chrono::Duration::seconds(INITIAL_POLL_DELAY_SECS)),
                "SUBMITTED".to_string(),
                false,
            ),
            "REJECTED" => (None, "REJECTED".to_string(), false),
            other => (None, other.to_string(), false),
        }
    };

    AgtDispatchUpdate {
        submission_id,
        submission_uuid: outcome.submission_uuid,
        request_id: outcome.request_id.clone(),
        status: outcome.status.clone(),
        accepted_count: outcome.accepted_count as i32,
        rejected_count: outcome.rejected_count as i32,
        increment_retry,
        next_retry_at,
        last_error: if outcome.status == "SUBMITTED" {
            None
        } else {
            outcome.details.clone()
        },
        error_list: serde_json::to_value(&outcome.error_list)
            .unwrap_or_else(|_| serde_json::json!([])),
        item_status,
    }
}

pub fn build_poll_update(
    submission_id: Uuid,
    total_documents: i32,
    outcome: &AgtStatusPollOutcome,
) -> AgtPollUpdate {
    let item_updates: Vec<AgtSubmissionItemUpdate> = outcome
        .document_statuses
        .iter()
        .map(|doc| {
            let item_status = if doc.document_status.eq_ignore_ascii_case("V") {
                "VALID"
            } else if doc.document_status.eq_ignore_ascii_case("I") {
                "INVALID"
            } else {
                "PROCESSING"
            };
            AgtSubmissionItemUpdate {
                document_number: doc.document_no.clone(),
                status: item_status.to_string(),
                agt_document_status: Some(doc.document_status.clone()),
                error_list: serde_json::to_value(&doc.error_list)
                    .unwrap_or_else(|_| serde_json::json!([])),
            }
        })
        .collect();

    let (accepted_count, rejected_count) = if !item_updates.is_empty() {
        (outcome.accepted_count as i32, outcome.rejected_count as i32)
    } else if outcome.status == "VALIDATED" {
        (total_documents, 0)
    } else if outcome.status == "REJECTED" {
        (0, total_documents)
    } else {
        (outcome.accepted_count as i32, outcome.rejected_count as i32)
    };

    let is_rate_limited = outcome
        .error_list
        .iter()
        .any(|e| e.id_error.as_deref() == Some("429"));

    let next_retry_at = if outcome.completed {
        None
    } else if is_rate_limited {
        Some(Utc::now() + chrono::Duration::seconds(RATE_LIMIT_POLL_DELAY_SECS))
    } else if outcome.result_code == Some(7) {
        Some(Utc::now() + chrono::Duration::seconds(PREMATURE_POLL_DELAY_SECS))
    } else if outcome.retryable {
        Some(Utc::now() + chrono::Duration::seconds(PROCESSING_POLL_DELAY_SECS))
    } else {
        None
    };

    AgtPollUpdate {
        submission_id,
        status: outcome.status.clone(),
        result_code: outcome.result_code,
        accepted_count,
        rejected_count,
        next_retry_at,
        last_error: if outcome.status == "VALIDATED" {
            None
        } else {
            outcome.details.clone()
        },
        error_list: serde_json::to_value(&outcome.error_list)
            .unwrap_or_else(|_| serde_json::json!([])),
        completed: outcome.completed,
        item_updates,
    }
}

pub async fn resolve_tenant_document_signer(
    session: &mut dyn DbSession,
    tenant_id: Uuid,
    tenant_key_repository: &dyn TenantAgtKeyRepository,
    key_vault: &KeyVault,
    require_tenant_key: bool,
) -> Result<Option<Arc<dyn CryptoSigner>>, DomainError> {
    let Some(stored) = tenant_key_repository
        .find_by_tenant(session, tenant_id)
        .await?
    else {
        if require_tenant_key {
            return Err(DomainError::invalid(
                "Chave privada AGT do contribuinte não configurada para esta organização. Importe a chave obtida no Portal do Contribuinte da AGT via PUT /api/v1/fiscal/agt/key.",
            ));
        }
        return Ok(None);
    };

    let pem_bytes = key_vault.decrypt_for_tenant(
        tenant_id,
        &stored.encrypted_private_key,
        &stored.encryption_nonce,
    )?;
    let pem_str = std::str::from_utf8(pem_bytes.as_slice()).map_err(|_| {
        DomainError::Crypto("Chave privada AGT decifrada não é UTF-8 válido.".to_string())
    })?;
    let signer = RsaCryptoSigner::from_private_key_pem(pem_str, &stored.metadata.key_version)?;
    Ok(Some(Arc::new(signer)))
}

pub struct AgtSyncWorker {
    session_factory: Arc<dyn DbSessionFactory>,
    tenant_repository: Arc<dyn TenantRepository>,
    invoice_repository: Arc<dyn InvoiceRepository>,
    submission_repository: Arc<dyn AgtSubmissionRepository>,
    tenant_key_repository: Arc<dyn TenantAgtKeyRepository>,
    key_vault: Arc<KeyVault>,
    agt_client: Arc<AgtClient>,
    require_tenant_key: bool,
    poll_interval: Duration,
    batch_size: i64,
}

impl AgtSyncWorker {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        session_factory: Arc<dyn DbSessionFactory>,
        tenant_repository: Arc<dyn TenantRepository>,
        invoice_repository: Arc<dyn InvoiceRepository>,
        submission_repository: Arc<dyn AgtSubmissionRepository>,
        tenant_key_repository: Arc<dyn TenantAgtKeyRepository>,
        key_vault: Arc<KeyVault>,
        agt_client: Arc<AgtClient>,
        require_tenant_key: bool,
        poll_interval: Duration,
        batch_size: i64,
    ) -> Self {
        Self {
            session_factory,
            tenant_repository,
            invoice_repository,
            submission_repository,
            tenant_key_repository,
            key_vault,
            agt_client,
            require_tenant_key,
            poll_interval,
            batch_size,
        }
    }

    pub async fn process_cycle(&self) -> Result<AgtWorkerCycleStats, DomainError> {
        if !self.agt_client.has_basic_auth() {
            return Ok(AgtWorkerCycleStats::default());
        }

        let mut session = self
            .session_factory
            .open()
            .await
            .map_err(|e| DomainError::Persistence(e.to_string()))?;
        let tenant_ids = sqlx::query_scalar::<_, Uuid>(
            "SELECT id FROM kudiba_core.tenants WHERE electronic_invoicing_mode = 'FE_ENABLED'",
        )
        .fetch_all(session.connection())
        .await
        .map_err(|e| DomainError::Persistence(e.to_string()))?;
        drop(session);

        let mut stats = AgtWorkerCycleStats::default();
        for tenant_id in tenant_ids {
            let tenant_stats =
                crate::config::with_tenant_context(Some(tenant_id), self.process_tenant(tenant_id))
                    .await?;
            stats.retried_batches += tenant_stats.retried_batches;
            stats.polled_batches += tenant_stats.polled_batches;
        }

        Ok(stats)
    }

    async fn process_tenant(&self, tenant_id: Uuid) -> Result<AgtWorkerCycleStats, DomainError> {
        let mut session = self.session_factory.open().await?;
        let Some(tenant) = self
            .tenant_repository
            .find_by_id(&mut *session, tenant_id)
            .await?
        else {
            return Ok(AgtWorkerCycleStats::default());
        };

        if !tenant.is_electronic_invoicing_enabled() {
            return Ok(AgtWorkerCycleStats::default());
        }

        let due_retries = self
            .submission_repository
            .find_due_for_retry(&mut *session, tenant_id, self.batch_size)
            .await?;
        let due_polls = self
            .submission_repository
            .find_due_for_poll(&mut *session, tenant_id, self.batch_size)
            .await?;

        if due_retries.is_empty() && due_polls.is_empty() {
            return Ok(AgtWorkerCycleStats::default());
        }

        let tenant_signer = match resolve_tenant_document_signer(
            &mut *session,
            tenant_id,
            self.tenant_key_repository.as_ref(),
            &self.key_vault,
            self.require_tenant_key,
        )
        .await
        {
            Ok(signer) => signer,
            Err(err) => {
                tracing::warn!(
                    tenant_id = %tenant_id,
                    error = %err,
                    "Ciclo AGT adiado: chave privada do contribuinte indisponível"
                );
                return Ok(AgtWorkerCycleStats::default());
            }
        };
        drop(session);

        let mut stats = AgtWorkerCycleStats::default();

        for sub in due_retries {
            let mut session = self.session_factory.open().await?;
            let invoice_ids = self
                .submission_repository
                .load_item_invoice_ids(&mut *session, tenant_id, sub.id)
                .await?;

            let mut invoices = Vec::with_capacity(invoice_ids.len());
            for invoice_id in invoice_ids {
                if let Some(inv) = self
                    .invoice_repository
                    .find_by_id_for_tenant(&mut *session, invoice_id, tenant_id)
                    .await?
                {
                    invoices.push(inv);
                }
            }
            drop(session);

            if invoices.is_empty() {
                continue;
            }

            let new_submission_uuid = Uuid::new_v4();
            match self
                .agt_client
                .submit_invoice_chunk_with_signer(
                    &tenant,
                    &invoices,
                    new_submission_uuid,
                    tenant_signer.as_deref(),
                )
                .await
            {
                Ok(outcome) => {
                    let update = build_dispatch_update(sub.id, sub.retry_count, &outcome, true);
                    let mut session = self.session_factory.open().await?;
                    self.submission_repository
                        .update_after_dispatch(&mut *session, &update)
                        .await?;
                    stats.retried_batches += 1;
                    tracing::info!(
                        tenant_id = %tenant_id,
                        submission_id = %sub.id,
                        status = %outcome.status,
                        request_id = ?outcome.request_id,
                        "Reenvio de lote AGT em contingência processado"
                    );
                }
                Err(err) => {
                    tracing::warn!(
                        tenant_id = %tenant_id,
                        submission_id = %sub.id,
                        error = %err,
                        "Erro ao reenviar lote AGT em contingência"
                    );
                }
            }
        }

        for sub in due_polls {
            let Some(request_id) = sub.request_id.as_deref() else {
                continue;
            };

            match self
                .agt_client
                .poll_submission_status_with_signer(&tenant, request_id, tenant_signer.as_deref())
                .await
            {
                Ok(outcome) => {
                    let update = build_poll_update(sub.id, sub.total_documents, &outcome);
                    let mut session = self.session_factory.open().await?;
                    self.submission_repository
                        .update_after_poll(&mut *session, &update)
                        .await?;
                    stats.polled_batches += 1;
                    tracing::info!(
                        tenant_id = %tenant_id,
                        submission_id = %sub.id,
                        request_id = %request_id,
                        status = %outcome.status,
                        result_code = ?outcome.result_code,
                        "Estado de submissão AGT atualizado via obterEstado"
                    );
                }
                Err(err) => {
                    tracing::warn!(
                        tenant_id = %tenant_id,
                        submission_id = %sub.id,
                        request_id = %request_id,
                        error = %err,
                        "Erro ao consultar obterEstado da AGT"
                    );
                }
            }
        }

        Ok(stats)
    }

    pub async fn run_loop(&self, mut shutdown: watch::Receiver<bool>) {
        tracing::info!(
            poll_interval_secs = self.poll_interval.as_secs(),
            batch_size = self.batch_size,
            "AgtSyncWorker iniciado (contingência + obterEstado)"
        );

        let mut ticker = tokio::time::interval(self.poll_interval);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

        loop {
            tokio::select! {
                _ = ticker.tick() => {
                    if let Err(err) = self.process_cycle().await {
                        tracing::error!(error = %err, "Erro no ciclo do AgtSyncWorker");
                    }
                }
                _ = shutdown.changed() => {
                    if *shutdown.borrow() {
                        tracing::info!("AgtSyncWorker encerrado graciosamente.");
                        break;
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::infrastructure::agt::client::AgtDocumentStatusItem;

    #[test]
    fn backoff_exponencial_respeita_teto_de_uma_hora() {
        let now = Utc::now();
        let b0 = compute_retry_backoff(0);
        let b1 = compute_retry_backoff(1);
        let b20 = compute_retry_backoff(20);

        assert!((b0 - now).num_seconds() >= 29);
        assert!((b1 - now).num_seconds() >= 59);
        assert!((b20 - now).num_seconds() <= MAX_RETRY_BACKOFF_SECS + 1);
    }

    #[test]
    fn build_poll_update_mapeia_documentos_validos_e_invalidos() {
        let sub_id = Uuid::new_v4();
        let outcome = AgtStatusPollOutcome {
            status: "PARTIALLY_VALIDATED".to_string(),
            result_code: Some(1),
            accepted_count: 1,
            rejected_count: 1,
            completed: true,
            retryable: false,
            document_statuses: vec![
                AgtDocumentStatusItem {
                    document_no: "FT KUD26/000001".to_string(),
                    document_status: "V".to_string(),
                    error_list: vec![],
                },
                AgtDocumentStatusItem {
                    document_no: "FT KUD26/000002".to_string(),
                    document_status: "I".to_string(),
                    error_list: vec![],
                },
            ],
            error_list: vec![],
            details: Some("Parcial".to_string()),
        };

        let update = build_poll_update(sub_id, 2, &outcome);
        assert_eq!(update.status, "PARTIALLY_VALIDATED");
        assert_eq!(update.result_code, Some(1));
        assert_eq!(update.accepted_count, 1);
        assert_eq!(update.rejected_count, 1);
        assert!(update.completed);
        assert!(update.next_retry_at.is_none());
        assert_eq!(update.item_updates.len(), 2);
        assert_eq!(update.item_updates[0].status, "VALID");
        assert_eq!(update.item_updates[1].status, "INVALID");
    }
}
