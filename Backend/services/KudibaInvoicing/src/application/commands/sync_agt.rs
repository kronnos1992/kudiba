use std::collections::HashSet;
use std::sync::Arc;

use chrono::{DateTime, Datelike, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::domain::entities::fiscal_series::FiscalSeries;
use crate::domain::entities::invoice::Invoice;
use crate::domain::entities::tenant::{
    ELECTRONIC_INVOICING_MODE_FE_ENABLED, ELECTRONIC_INVOICING_MODE_SAFT_ONLY,
};
use crate::domain::error::DomainError;
use crate::domain::ports::agt_submission_repository::{
    AgtQueueSummary, AgtSubmissionRecord, AgtSubmissionRepository, AgtSubmissionWithItems,
    NewAgtSubmissionItem,
};
use crate::domain::ports::db_session::DbSessionFactory;
use crate::domain::ports::invoice_repository::InvoiceRepository;
use crate::domain::ports::series_repository::FiscalSeriesRepository;
use crate::domain::ports::tenant_agt_key_repository::{
    StoredTenantAgtKey, TenantAgtKeyMetadata, TenantAgtKeyRepository,
};
use crate::domain::ports::tenant_repository::TenantRepository;
use crate::domain::value_objects::document_type::DocumentType;
use crate::infrastructure::agt::client::{aggregate_batch_status, parse_status_callback_body};
use crate::infrastructure::agt::worker::{
    build_dispatch_update, build_poll_update, resolve_retry_submission_uuid,
    resolve_tenant_document_signer,
};
use crate::infrastructure::agt::{
    build_default_agt_series_code, AgtBatchSubmissionSummary, AgtClient, AgtConsultInvoiceOutcome,
    AgtListInvoicesOutcome, AgtListSeriesOutcome, AgtListarFacturasFilter, AgtListarSeriesFilter,
    AgtSolicitarSerieParams, AgtSubmissionResult, AgtValidarDocumentoParams,
    AgtValidateDocumentOutcome, MAX_AGT_BATCH_SIZE,
};
use crate::infrastructure::crypto::key_vault::KeyVault;
use crate::infrastructure::crypto::rsa_signer::normalize_and_validate_private_key_pem;

const DEFAULT_MAX_RETRIES: i32 = 1440;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TenantElectronicInvoicingConfig {
    pub tenant_id: Uuid,
    pub electronic_invoicing_mode: String,
    pub fe_enabled: bool,
    pub fe_adhesion_date: Option<DateTime<Utc>>,
    pub tenant_key_configured: bool,
    pub agt_basic_auth_configured: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtCallbackProcessResult {
    pub received: bool,
    pub matched: bool,
    pub updated: bool,
    pub request_id: Option<String>,
    pub submission_id: Option<Uuid>,
    pub status: Option<String>,
    pub accepted_count: usize,
    pub rejected_count: usize,
    pub message: String,
}

pub fn normalize_electronic_invoicing_mode(raw: &str) -> Result<&'static str, DomainError> {
    match raw.trim().to_ascii_uppercase().as_str() {
        "SAFT_ONLY" | "SAFT" | "TRADITIONAL" => Ok(ELECTRONIC_INVOICING_MODE_SAFT_ONLY),
        "FE_ENABLED" | "FE" | "ELECTRONIC" => Ok(ELECTRONIC_INVOICING_MODE_FE_ENABLED),
        other => Err(DomainError::invalid(format!(
            "Modo de faturação eletrónica inválido: '{other}'. Utilize 'SAFT_ONLY' ou 'FE_ENABLED'."
        ))),
    }
}

pub fn resolve_effective_electronic_invoicing_mode(
    stored_mode: &str,
    agt_basic_auth_configured: bool,
) -> &'static str {
    if agt_basic_auth_configured
        && stored_mode.eq_ignore_ascii_case(ELECTRONIC_INVOICING_MODE_FE_ENABLED)
    {
        ELECTRONIC_INVOICING_MODE_FE_ENABLED
    } else {
        ELECTRONIC_INVOICING_MODE_SAFT_ONLY
    }
}

pub fn filter_eligible_invoices(
    candidates: Vec<Invoice>,
    skip_ids: &HashSet<Uuid>,
    fe_adhesion_date: Option<DateTime<Utc>>,
    force: bool,
) -> (Vec<Invoice>, usize) {
    let mut eligible = Vec::with_capacity(candidates.len());
    let mut pre_adhesion_skipped = 0usize;

    for inv in candidates {
        if skip_ids.contains(&inv.id) {
            continue;
        }
        if !force {
            if let Some(adhesion_date) = fe_adhesion_date {
                if inv.issued_at < adhesion_date {
                    pre_adhesion_skipped += 1;
                    continue;
                }
            }
        }
        eligible.push(inv);
    }

    (eligible, pre_adhesion_skipped)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncAgtCommand {
    pub tenant_id: Uuid,
    pub fiscal_year: i32,
    #[serde(default)]
    pub fiscal_month: Option<u32>,
    #[serde(default)]
    pub invoice_ids: Option<Vec<Uuid>>,
    #[serde(default)]
    pub force: bool,
    #[serde(default, alias = "async_dispatch", alias = "queueOnly")]
    pub async_dispatch: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ValidateAgtDocumentCommand {
    #[serde(alias = "document_no", alias = "invoiceNo", alias = "invoice_no")]
    pub document_no: String,
    pub action: String,
    #[serde(
        default,
        alias = "deductibleVATPercentage",
        alias = "deductible_vat_percentage"
    )]
    pub deductible_vat_percentage: Option<String>,
    #[serde(default, alias = "non_deductible_amount")]
    pub non_deductible_amount: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestAgtSeriesCommand {
    pub document_type: String,
    #[serde(default)]
    pub fiscal_year: Option<i32>,
    #[serde(default)]
    pub series_code: Option<String>,
    #[serde(default)]
    pub first_document_number: Option<i64>,
    #[serde(default)]
    pub establishment_number: Option<String>,
    #[serde(default)]
    pub series_contingency_indicator: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestAgtSeriesResult {
    pub series_id: Uuid,
    pub series_code: String,
    pub document_type: String,
    pub fiscal_year: i32,
    pub first_document_number: i64,
    pub establishment_number: String,
    pub series_contingency_indicator: String,
    pub authorized_quantity: Option<String>,
    pub first_document_no: Option<String>,
    pub last_document_no: Option<String>,
}

pub struct SyncAgtUseCase {
    session_factory: Arc<dyn DbSessionFactory>,
    tenant_repository: Arc<dyn TenantRepository>,
    invoice_repository: Arc<dyn InvoiceRepository>,
    series_repository: Arc<dyn FiscalSeriesRepository>,
    submission_repository: Arc<dyn AgtSubmissionRepository>,
    tenant_key_repository: Arc<dyn TenantAgtKeyRepository>,
    key_vault: Arc<KeyVault>,
    agt_client: Arc<AgtClient>,
    require_tenant_key: bool,
}

impl SyncAgtUseCase {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        session_factory: Arc<dyn DbSessionFactory>,
        tenant_repository: Arc<dyn TenantRepository>,
        invoice_repository: Arc<dyn InvoiceRepository>,
        series_repository: Arc<dyn FiscalSeriesRepository>,
        submission_repository: Arc<dyn AgtSubmissionRepository>,
        tenant_key_repository: Arc<dyn TenantAgtKeyRepository>,
        key_vault: Arc<KeyVault>,
        agt_client: Arc<AgtClient>,
        require_tenant_key: bool,
    ) -> Self {
        Self {
            session_factory,
            tenant_repository,
            invoice_repository,
            series_repository,
            submission_repository,
            tenant_key_repository,
            key_vault,
            agt_client,
            require_tenant_key,
        }
    }

    pub async fn execute(
        &self,
        command: SyncAgtCommand,
    ) -> Result<AgtSubmissionResult, DomainError> {
        let mut session = self.session_factory.open().await?;

        let tenant = self
            .tenant_repository
            .find_by_id(&mut *session, command.tenant_id)
            .await?
            .ok_or_else(|| {
                DomainError::invalid(format!(
                    "Organização '{}' não encontrada.",
                    command.tenant_id
                ))
            })?;

        if !self.agt_client.has_basic_auth() {
            return Err(DomainError::invalid(
                "Submissão AGT indisponível: enquanto os dados de acesso (Basic Auth — AGT_USERNAME e AGT_PASSWORD) da AGT não estiverem configurados, todos os clientes permanecem no modelo SAF-T (AO).",
            ));
        }

        if !tenant.is_electronic_invoicing_enabled() {
            return Err(DomainError::invalid(
                "Esta organização opera em modo SAF-T (AO) e ainda não aderiu à Faturação Eletrónica. Utilize a exportação mensal SAF-T ou ative a Faturação Eletrónica em Definições → Certificação AGT após importar a chave privada do contribuinte.",
            ));
        }

        let candidates = if let Some(ref requested_ids) = command.invoice_ids {
            if requested_ids.is_empty() {
                Vec::new()
            } else {
                let mut found = Vec::with_capacity(requested_ids.len());
                for invoice_id in requested_ids {
                    if let Some(inv) = self
                        .invoice_repository
                        .find_by_id_for_tenant(&mut *session, *invoice_id, command.tenant_id)
                        .await?
                    {
                        found.push(inv);
                    }
                }
                found
            }
        } else {
            self.invoice_repository
                .find_by_period(
                    &mut *session,
                    command.tenant_id,
                    command.fiscal_year,
                    command.fiscal_month,
                )
                .await?
        };

        let candidate_ids: Vec<Uuid> = candidates.iter().map(|i| i.id).collect();
        let skip_ids: HashSet<Uuid> = if command.force || candidate_ids.is_empty() {
            HashSet::new()
        } else {
            self.submission_repository
                .find_active_or_valid_invoice_ids(&mut *session, command.tenant_id, &candidate_ids)
                .await?
                .into_iter()
                .collect()
        };

        let tenant_signer = resolve_tenant_document_signer(
            &mut *session,
            command.tenant_id,
            self.tenant_key_repository.as_ref(),
            &self.key_vault,
            self.require_tenant_key,
        )
        .await?;
        drop(session);

        let (eligible, pre_adhesion_skipped) = filter_eligible_invoices(
            candidates,
            &skip_ids,
            tenant.fe_adhesion_date,
            command.force,
        );

        if eligible.is_empty() {
            let details = if !skip_ids.is_empty() && pre_adhesion_skipped > 0 {
                format!(
                    "Nenhum documento pendente: {} já submetido(s)/validado(s) e {} emitido(s) antes da data de adesão à FE (cobertos pelo SAF-T AO).",
                    skip_ids.len(),
                    pre_adhesion_skipped
                )
            } else if pre_adhesion_skipped > 0 {
                format!(
                    "Os {} documento(s) encontrados foram emitidos antes da data de adesão à Faturação Eletrónica e pertencem ao regime SAF-T (AO).",
                    pre_adhesion_skipped
                )
            } else if skip_ids.is_empty() {
                "Nenhum documento para submeter no período seleccionado.".to_string()
            } else {
                format!(
                    "Todos os {} documento(s) do período já foram submetidos ou validados na AGT.",
                    skip_ids.len()
                )
            };

            return Ok(AgtSubmissionResult {
                batch_id: Uuid::new_v4().to_string(),
                protocol_number: String::new(),
                status: "ACCEPTED".to_string(),
                total_documents: 0,
                accepted_count: 0,
                rejected_count: 0,
                processed_at: Utc::now(),
                details: Some(details),
                batches: vec![],
            });
        }

        let mut total_accepted = 0usize;
        let mut total_rejected = 0usize;
        let mut any_submitted = false;
        let mut any_contingency = false;
        let mut protocol_numbers = Vec::new();
        let mut details_list = Vec::new();
        let mut batches = Vec::new();
        let mut first_batch_id = String::new();

        let queue_only = command.async_dispatch || eligible.len() > MAX_AGT_BATCH_SIZE;

        for chunk in eligible.chunks(MAX_AGT_BATCH_SIZE) {
            let now = Utc::now();
            let submission_id = Uuid::new_v4();
            let submission_uuid = Uuid::new_v4();
            if first_batch_id.is_empty() {
                first_batch_id = submission_id.to_string();
            }

            let record = AgtSubmissionRecord {
                id: submission_id,
                tenant_id: command.tenant_id,
                submission_uuid,
                request_id: None,
                fiscal_year: command.fiscal_year,
                fiscal_month: command.fiscal_month.map(|m| m as i32),
                status: if queue_only {
                    "CONTINGENCY_QUEUED".to_string()
                } else {
                    "PENDING".to_string()
                },
                result_code: None,
                total_documents: chunk.len() as i32,
                accepted_count: 0,
                rejected_count: 0,
                retry_count: 0,
                max_retries: DEFAULT_MAX_RETRIES,
                next_retry_at: if queue_only { Some(now) } else { None },
                last_error: if queue_only {
                    Some(
                        "Lote enfileirado para submissão assíncrona em background pelo AgtSyncWorker."
                            .to_string(),
                    )
                } else {
                    None
                },
                error_list: serde_json::json!([]),
                submitted_at: None,
                last_polled_at: None,
                completed_at: None,
                created_at: now,
                updated_at: now,
            };
            let items: Vec<NewAgtSubmissionItem> = chunk
                .iter()
                .map(|inv| NewAgtSubmissionItem {
                    invoice_id: inv.id,
                    document_number: inv.document_number.clone(),
                })
                .collect();

            {
                let mut session = self.session_factory.open().await?;
                self.submission_repository
                    .create_submission(&mut *session, &record, &items)
                    .await?;
            }

            if queue_only {
                any_contingency = true;
                let msg =
                    "Lote enfileirado para submissão assíncrona em background pelo AgtSyncWorker."
                        .to_string();
                details_list.push(msg.clone());
                batches.push(AgtBatchSubmissionSummary {
                    submission_id,
                    submission_uuid,
                    request_id: None,
                    status: "CONTINGENCY_QUEUED".to_string(),
                    total_documents: chunk.len(),
                    accepted_count: 0,
                    rejected_count: 0,
                    errors: vec![],
                    details: Some(msg),
                });
                continue;
            }

            let outcome = self
                .agt_client
                .submit_invoice_chunk_with_signer(
                    &tenant,
                    chunk,
                    submission_uuid,
                    tenant_signer.as_deref(),
                )
                .await
                .map_err(|err| {
                    DomainError::invalid(format!(
                        "Falha na sincronização com o serviço fiscal: {err}"
                    ))
                })?;

            let dispatch_update = build_dispatch_update(submission_id, 0, &outcome, false);
            {
                let mut session = self.session_factory.open().await?;
                self.submission_repository
                    .update_after_dispatch(&mut *session, &dispatch_update)
                    .await?;
            }

            total_accepted += outcome.accepted_count;
            total_rejected += outcome.rejected_count;
            if outcome.status == "CONTINGENCY_QUEUED" {
                any_contingency = true;
            }
            if let Some(ref req_id) = outcome.request_id {
                any_submitted = true;
                protocol_numbers.push(req_id.clone());
            }
            if let Some(ref d) = outcome.details {
                details_list.push(d.clone());
            }

            batches.push(AgtBatchSubmissionSummary {
                submission_id,
                submission_uuid,
                request_id: outcome.request_id,
                status: outcome.status,
                total_documents: outcome.total_documents,
                accepted_count: outcome.accepted_count,
                rejected_count: outcome.rejected_count,
                errors: outcome.error_list,
                details: outcome.details,
            });
        }

        let status = aggregate_batch_status(any_submitted, any_contingency, total_rejected);
        Ok(AgtSubmissionResult {
            batch_id: first_batch_id,
            protocol_number: protocol_numbers.join(","),
            status,
            total_documents: eligible.len(),
            accepted_count: total_accepted,
            rejected_count: total_rejected,
            processed_at: Utc::now(),
            details: if details_list.is_empty() {
                None
            } else {
                Some(details_list.join(" | "))
            },
            batches,
        })
    }

    pub async fn poll_submission(
        &self,
        tenant_id: Uuid,
        submission_id: Uuid,
    ) -> Result<AgtSubmissionWithItems, DomainError> {
        let mut session = self.session_factory.open().await?;
        let tenant = self
            .tenant_repository
            .find_by_id(&mut *session, tenant_id)
            .await?
            .ok_or_else(|| {
                DomainError::invalid(format!("Organização '{tenant_id}' não encontrada."))
            })?;

        if !self.agt_client.has_basic_auth() {
            return Err(DomainError::invalid(
                "Consulta obterEstado indisponível: enquanto os dados de acesso (Basic Auth — AGT_USERNAME e AGT_PASSWORD) da AGT não estiverem configurados, todos os clientes permanecem no modelo SAF-T (AO).",
            ));
        }

        if !tenant.is_electronic_invoicing_enabled() {
            return Err(DomainError::invalid(
                "Consulta obterEstado bloqueada: a organização está em modo SAF-T (AO). Ative a Faturação Eletrónica em Definições → Certificação AGT.",
            ));
        }

        let existing = self
            .submission_repository
            .find_by_id_with_items(&mut *session, tenant_id, submission_id)
            .await?
            .ok_or_else(|| {
                DomainError::invalid(format!("Submissão AGT '{submission_id}' não encontrada."))
            })?;
        if matches!(
            existing.submission.status.as_str(),
            "VALIDATED" | "PARTIALLY_VALIDATED" | "REJECTED" | "CANCELLED"
        ) {
            return Ok(existing);
        }
        let tenant_signer = resolve_tenant_document_signer(
            &mut *session,
            tenant_id,
            self.tenant_key_repository.as_ref(),
            &self.key_vault,
            self.require_tenant_key,
        )
        .await?;
        drop(session);

        let request_id = existing
            .submission
            .request_id
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| {
                DomainError::invalid(
                    "Esta submissão não possui requestID atribuído pela AGT para consulta obterEstado.",
                )
            })?;

        let outcome = self
            .agt_client
            .poll_submission_status_with_signer(&tenant, request_id, tenant_signer.as_deref())
            .await
            .map_err(|err| {
                DomainError::invalid(format!("Falha ao consultar obterEstado: {err}"))
            })?;

        let poll_update = build_poll_update(
            existing.submission.id,
            existing.submission.total_documents,
            &outcome,
        );

        let mut session = self.session_factory.open().await?;
        self.submission_repository
            .update_after_poll(&mut *session, &poll_update)
            .await?;

        self.submission_repository
            .find_by_id_with_items(&mut *session, tenant_id, submission_id)
            .await?
            .ok_or_else(|| {
                DomainError::invalid(format!("Submissão AGT '{submission_id}' não encontrada."))
            })
    }

    pub async fn process_agt_callback(
        &self,
        raw_body: &str,
    ) -> Result<AgtCallbackProcessResult, DomainError> {
        let parsed = parse_status_callback_body(raw_body)
            .map_err(|err| DomainError::invalid(err.to_string()))?;

        if parsed.request_id.is_none() && parsed.submission_uuid.is_none() {
            return Err(DomainError::invalid(
                "Callback AGT deve conter 'requestID' ou 'submissionUUID'.",
            ));
        }

        let mut session = self.session_factory.open().await?;
        let candidate_tenants = if let Some(nif) = parsed.tax_registration_number.as_deref() {
            let by_nif = sqlx::query_scalar::<_, Uuid>(
                "SELECT id FROM kudiba_core.tenants \
                 WHERE nif = $1 AND electronic_invoicing_mode = 'FE_ENABLED'",
            )
            .bind(nif)
            .fetch_all(session.connection())
            .await
            .map_err(|e| DomainError::Persistence(e.to_string()))?;
            if !by_nif.is_empty() {
                by_nif
            } else {
                sqlx::query_scalar::<_, Uuid>(
                    "SELECT id FROM kudiba_core.tenants \
                     WHERE electronic_invoicing_mode = 'FE_ENABLED'",
                )
                .fetch_all(session.connection())
                .await
                .map_err(|e| DomainError::Persistence(e.to_string()))?
            }
        } else {
            sqlx::query_scalar::<_, Uuid>(
                "SELECT id FROM kudiba_core.tenants \
                 WHERE electronic_invoicing_mode = 'FE_ENABLED'",
            )
            .fetch_all(session.connection())
            .await
            .map_err(|e| DomainError::Persistence(e.to_string()))?
        };
        drop(session);

        for tenant_id in candidate_tenants {
            let found = crate::config::with_tenant_context(Some(tenant_id), async {
                let mut tenant_session = self.session_factory.open().await?;
                if let Some(req_id) = parsed.request_id.as_deref() {
                    if let Some(sub) = self
                        .submission_repository
                        .find_by_request_id(&mut *tenant_session, tenant_id, req_id)
                        .await?
                    {
                        return Ok::<Option<AgtSubmissionRecord>, DomainError>(Some(sub));
                    }
                }
                if let Some(sub_uuid) = parsed.submission_uuid {
                    if let Some(sub) = self
                        .submission_repository
                        .find_by_submission_uuid(&mut *tenant_session, tenant_id, sub_uuid)
                        .await?
                    {
                        return Ok(Some(sub));
                    }
                }
                Ok(None)
            })
            .await?;

            if let Some(existing) = found {
                let already_terminal = matches!(
                    existing.status.as_str(),
                    "VALIDATED" | "PARTIALLY_VALIDATED" | "REJECTED" | "CANCELLED"
                );
                if already_terminal && !parsed.outcome.completed {
                    tracing::info!(
                        tenant_id = %tenant_id,
                        submission_id = %existing.id,
                        request_id = ?parsed.request_id,
                        current_status = %existing.status,
                        "Callback AGT não-terminal ignorado para submissão já concluída"
                    );
                    return Ok(AgtCallbackProcessResult {
                        received: true,
                        matched: true,
                        updated: false,
                        request_id: existing.request_id,
                        submission_id: Some(existing.id),
                        status: Some(existing.status),
                        accepted_count: existing.accepted_count.max(0) as usize,
                        rejected_count: existing.rejected_count.max(0) as usize,
                        message: "Submissão já se encontra em estado final.".to_string(),
                    });
                }

                let update =
                    build_poll_update(existing.id, existing.total_documents, &parsed.outcome);
                let new_status = update.status.clone();
                let accepted_count = update.accepted_count.max(0) as usize;
                let rejected_count = update.rejected_count.max(0) as usize;

                crate::config::with_tenant_context(Some(tenant_id), async {
                    let mut tenant_session = self.session_factory.open().await?;
                    self.submission_repository
                        .update_after_poll(&mut *tenant_session, &update)
                        .await?;
                    Ok::<(), DomainError>(())
                })
                .await?;

                tracing::info!(
                    tenant_id = %tenant_id,
                    submission_id = %existing.id,
                    request_id = ?parsed.request_id,
                    status = %new_status,
                    result_code = ?parsed.outcome.result_code,
                    accepted_count,
                    rejected_count,
                    "Estado de submissão AGT atualizado via callback HTTP POST"
                );

                return Ok(AgtCallbackProcessResult {
                    received: true,
                    matched: true,
                    updated: true,
                    request_id: parsed.request_id.or(existing.request_id),
                    submission_id: Some(existing.id),
                    status: Some(new_status),
                    accepted_count,
                    rejected_count,
                    message: "Callback AGT processado com sucesso.".to_string(),
                });
            }
        }

        tracing::warn!(
            request_id = ?parsed.request_id,
            submission_uuid = ?parsed.submission_uuid,
            "Callback AGT recebido sem submissão correspondente em organizações FE_ENABLED"
        );

        Ok(AgtCallbackProcessResult {
            received: true,
            matched: false,
            updated: false,
            request_id: parsed.request_id,
            submission_id: None,
            status: None,
            accepted_count: 0,
            rejected_count: 0,
            message: "Notificação recebida; nenhuma submissão correspondente encontrada."
                .to_string(),
        })
    }

    pub async fn retry_submission(
        &self,
        tenant_id: Uuid,
        submission_id: Uuid,
    ) -> Result<AgtSubmissionWithItems, DomainError> {
        let mut session = self.session_factory.open().await?;
        let tenant = self
            .tenant_repository
            .find_by_id(&mut *session, tenant_id)
            .await?
            .ok_or_else(|| {
                DomainError::invalid(format!("Organização '{tenant_id}' não encontrada."))
            })?;

        if !self.agt_client.has_basic_auth() {
            return Err(DomainError::invalid(
                "Reenvio AGT indisponível: enquanto os dados de acesso (Basic Auth — AGT_USERNAME e AGT_PASSWORD) da AGT não estiverem configurados, todos os clientes permanecem no modelo SAF-T (AO).",
            ));
        }

        if !tenant.is_electronic_invoicing_enabled() {
            return Err(DomainError::invalid(
                "Reenvio bloqueado: a organização está em modo SAF-T (AO). Ative a Faturação Eletrónica em Definições → Certificação AGT para retomar submissões.",
            ));
        }

        let existing = self
            .submission_repository
            .find_by_id_with_items(&mut *session, tenant_id, submission_id)
            .await?
            .ok_or_else(|| {
                DomainError::invalid(format!("Submissão AGT '{submission_id}' não encontrada."))
            })?;

        if matches!(
            existing.submission.status.as_str(),
            "VALIDATED" | "SUBMITTED" | "PROCESSING"
        ) {
            return Err(DomainError::invalid(format!(
                "Submissão em estado '{}' não pode ser reenviada.",
                existing.submission.status
            )));
        }

        let mut invoices = Vec::with_capacity(existing.items.len());
        for item in &existing.items {
            if let Some(inv) = self
                .invoice_repository
                .find_by_id_for_tenant(&mut *session, item.invoice_id, tenant_id)
                .await?
            {
                invoices.push(inv);
            }
        }
        let tenant_signer = resolve_tenant_document_signer(
            &mut *session,
            tenant_id,
            self.tenant_key_repository.as_ref(),
            &self.key_vault,
            self.require_tenant_key,
        )
        .await?;
        drop(session);

        if invoices.is_empty() {
            return Err(DomainError::invalid(
                "Nenhum documento fiscal encontrado para reenvio desta submissão.",
            ));
        }

        let retry_submission_uuid = resolve_retry_submission_uuid(
            &existing.submission.status,
            existing.submission.submission_uuid,
        );
        let outcome = self
            .agt_client
            .submit_invoice_chunk_with_signer(
                &tenant,
                &invoices,
                retry_submission_uuid,
                tenant_signer.as_deref(),
            )
            .await
            .map_err(|err| DomainError::invalid(format!("Falha ao reenviar lote AGT: {err}")))?;

        let dispatch_update = build_dispatch_update(
            existing.submission.id,
            existing.submission.retry_count,
            &outcome,
            true,
        );

        let mut session = self.session_factory.open().await?;
        self.submission_repository
            .update_after_dispatch(&mut *session, &dispatch_update)
            .await?;

        self.submission_repository
            .find_by_id_with_items(&mut *session, tenant_id, submission_id)
            .await?
            .ok_or_else(|| {
                DomainError::invalid(format!("Submissão AGT '{submission_id}' não encontrada."))
            })
    }

    pub async fn list_submissions(
        &self,
        tenant_id: Uuid,
        status_filter: Option<&str>,
        limit: i64,
    ) -> Result<Vec<AgtSubmissionRecord>, DomainError> {
        let mut session = self.session_factory.open().await?;
        Ok(self
            .submission_repository
            .list_by_tenant(&mut *session, tenant_id, status_filter, limit)
            .await?)
    }

    pub async fn get_submission(
        &self,
        tenant_id: Uuid,
        submission_id: Uuid,
    ) -> Result<Option<AgtSubmissionWithItems>, DomainError> {
        let mut session = self.session_factory.open().await?;
        Ok(self
            .submission_repository
            .find_by_id_with_items(&mut *session, tenant_id, submission_id)
            .await?)
    }

    pub async fn queue_summary(&self, tenant_id: Uuid) -> Result<AgtQueueSummary, DomainError> {
        let mut session = self.session_factory.open().await?;
        Ok(self
            .submission_repository
            .queue_summary(&mut *session, tenant_id)
            .await?)
    }

    pub async fn import_tenant_key(
        &self,
        tenant_id: Uuid,
        raw_private_key: &str,
        key_version: Option<&str>,
        actor_user_id: Option<String>,
    ) -> Result<TenantAgtKeyMetadata, DomainError> {
        let normalized = normalize_and_validate_private_key_pem(raw_private_key)?;
        let (encrypted_private_key, encryption_nonce) = self
            .key_vault
            .encrypt_for_tenant(tenant_id, normalized.private_key_pem.as_bytes())?;

        let version = key_version
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("1")
            .to_string();

        let metadata = TenantAgtKeyMetadata {
            tenant_id,
            configured: true,
            public_key_pem: normalized.public_key_pem,
            key_fingerprint_sha256: normalized.key_fingerprint_sha256,
            key_version: version,
            key_source: "AGT_PORTAL".to_string(),
            updated_by: actor_user_id,
            updated_at: Utc::now(),
        };

        let record = StoredTenantAgtKey {
            metadata: metadata.clone(),
            encrypted_private_key,
            encryption_nonce,
        };

        let mut session = self.session_factory.open().await?;
        self.tenant_key_repository
            .upsert(&mut *session, &record)
            .await?;

        Ok(metadata)
    }

    pub async fn get_tenant_key_metadata(
        &self,
        tenant_id: Uuid,
    ) -> Result<Option<TenantAgtKeyMetadata>, DomainError> {
        let mut session = self.session_factory.open().await?;
        Ok(self
            .tenant_key_repository
            .find_by_tenant(&mut *session, tenant_id)
            .await?
            .map(|stored| stored.metadata))
    }

    pub async fn delete_tenant_key(&self, tenant_id: Uuid) -> Result<bool, DomainError> {
        let mut session = self.session_factory.open().await?;
        if let Some(tenant) = self
            .tenant_repository
            .find_by_id(&mut *session, tenant_id)
            .await?
        {
            if self.agt_client.has_basic_auth() && tenant.is_electronic_invoicing_enabled() {
                return Err(DomainError::invalid(
                    "Desative primeiro a Faturação Eletrónica (altere o modo para SAF-T AO) antes de remover a chave privada do contribuinte.",
                ));
            }
        }
        Ok(self
            .tenant_key_repository
            .delete_by_tenant(&mut *session, tenant_id)
            .await?)
    }

    pub async fn get_electronic_invoicing_config(
        &self,
        tenant_id: Uuid,
    ) -> Result<TenantElectronicInvoicingConfig, DomainError> {
        let mut session = self.session_factory.open().await?;
        let tenant = self
            .tenant_repository
            .find_by_id(&mut *session, tenant_id)
            .await?
            .ok_or_else(|| {
                DomainError::invalid(format!("Organização '{tenant_id}' não encontrada."))
            })?;
        let key_configured = self
            .tenant_key_repository
            .find_by_tenant(&mut *session, tenant_id)
            .await?
            .is_some();
        let basic_auth_configured = self.agt_client.has_basic_auth();
        let effective_mode = resolve_effective_electronic_invoicing_mode(
            &tenant.electronic_invoicing_mode,
            basic_auth_configured,
        );

        Ok(TenantElectronicInvoicingConfig {
            tenant_id,
            fe_enabled: effective_mode == ELECTRONIC_INVOICING_MODE_FE_ENABLED,
            electronic_invoicing_mode: effective_mode.to_string(),
            fe_adhesion_date: tenant.fe_adhesion_date,
            tenant_key_configured: key_configured,
            agt_basic_auth_configured: basic_auth_configured,
        })
    }

    pub async fn set_electronic_invoicing_mode(
        &self,
        tenant_id: Uuid,
        raw_mode: &str,
        fe_adhesion_date: Option<DateTime<Utc>>,
    ) -> Result<TenantElectronicInvoicingConfig, DomainError> {
        let normalized_mode = normalize_electronic_invoicing_mode(raw_mode)?;
        let basic_auth_configured = self.agt_client.has_basic_auth();
        if normalized_mode == ELECTRONIC_INVOICING_MODE_FE_ENABLED && !basic_auth_configured {
            return Err(DomainError::invalid(
                "Faturação Eletrónica (AGT) indisponível: enquanto os dados de acesso (Basic Auth — AGT_USERNAME e AGT_PASSWORD) da AGT não estiverem configurados, todos os clientes permanecem no modelo SAF-T (AO).",
            ));
        }

        let mut session = self.session_factory.open().await?;
        let tenant = self
            .tenant_repository
            .find_by_id(&mut *session, tenant_id)
            .await?
            .ok_or_else(|| {
                DomainError::invalid(format!("Organização '{tenant_id}' não encontrada."))
            })?;
        let key_configured = self
            .tenant_key_repository
            .find_by_tenant(&mut *session, tenant_id)
            .await?
            .is_some();

        let effective_adhesion_date = if normalized_mode == ELECTRONIC_INVOICING_MODE_FE_ENABLED {
            if tenant.nif.trim().is_empty() {
                return Err(DomainError::invalid(
                    "Configure o NIF da organização antes de ativar a Faturação Eletrónica.",
                ));
            }
            if !key_configured {
                return Err(DomainError::invalid(
                    "Para ativar a Faturação Eletrónica (AGT), importe primeiro a chave privada do contribuinte obtida no Portal / Quiosque da AGT.",
                ));
            }
            fe_adhesion_date
                .or(tenant.fe_adhesion_date)
                .or_else(|| Some(Utc::now()))
        } else {
            fe_adhesion_date.or(tenant.fe_adhesion_date)
        };

        self.tenant_repository
            .update_electronic_invoicing_mode(
                &mut *session,
                tenant_id,
                normalized_mode,
                effective_adhesion_date,
            )
            .await?;

        Ok(TenantElectronicInvoicingConfig {
            tenant_id,
            electronic_invoicing_mode: normalized_mode.to_string(),
            fe_enabled: normalized_mode == ELECTRONIC_INVOICING_MODE_FE_ENABLED,
            fe_adhesion_date: effective_adhesion_date,
            tenant_key_configured: key_configured,
            agt_basic_auth_configured: basic_auth_configured,
        })
    }

    pub async fn request_agt_series(
        &self,
        tenant_id: Uuid,
        command: RequestAgtSeriesCommand,
    ) -> Result<RequestAgtSeriesResult, DomainError> {
        let doc_type = command.document_type.trim().to_uppercase();
        if doc_type == "FP" {
            return Err(DomainError::invalid(
                "Facturas proforma não utilizam séries fiscais na AGT.",
            ));
        }
        DocumentType::parse(&doc_type)?;

        if !self.agt_client.has_basic_auth() {
            return Err(DomainError::invalid(
                "solicitarSerie indisponível: configure AGT_USERNAME e AGT_PASSWORD no servidor.",
            ));
        }

        let mut session = self.session_factory.open().await?;
        let tenant = self
            .tenant_repository
            .find_by_id(&mut *session, tenant_id)
            .await?
            .ok_or_else(|| {
                DomainError::invalid(format!("Organização '{tenant_id}' não encontrada."))
            })?;

        if !tenant.is_electronic_invoicing_enabled() {
            return Err(DomainError::invalid(
                "Esta organização opera em modo SAF-T (AO). Ative primeiro a Faturação Eletrónica (FE_ENABLED) para solicitar séries oficiais na AGT.",
            ));
        }

        let tenant_signer = resolve_tenant_document_signer(
            &mut *session,
            tenant_id,
            self.tenant_key_repository.as_ref(),
            &self.key_vault,
            self.require_tenant_key,
        )
        .await?;
        drop(session);

        let fiscal_year = command.fiscal_year.unwrap_or_else(|| Utc::now().year());
        let first_document_number = command.first_document_number.unwrap_or(1).max(1);
        let establishment_number = command
            .establishment_number
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("SEDE")
            .to_string();
        let contingency_indicator = match command
            .series_contingency_indicator
            .as_deref()
            .map(|s| s.trim().to_uppercase())
            .as_deref()
        {
            Some("C") => "C".to_string(),
            None | Some("") | Some("N") => "N".to_string(),
            Some(other) => {
                return Err(DomainError::invalid(format!(
                    "Indicador de contingência inválido: '{other}'. Utilize 'N' (Normal) ou 'C' (Contingência)."
                )));
            }
        };

        let requested_code = command
            .series_code
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_uppercase())
            .unwrap_or_else(|| {
                build_default_agt_series_code(
                    &doc_type,
                    &tenant.nif,
                    fiscal_year,
                    &contingency_indicator,
                )
            });

        let params = AgtSolicitarSerieParams {
            series_code: requested_code,
            series_year: fiscal_year,
            document_type: doc_type.clone(),
            first_document_number,
            establishment_number: establishment_number.clone(),
            series_contingency_indicator: contingency_indicator.clone(),
        };

        let agt_result = self
            .agt_client
            .request_series_with_signer(&tenant, &params, tenant_signer.as_deref())
            .await
            .map_err(|err| DomainError::invalid(err.to_string()))?;

        let official_code = agt_result.series_code.trim().to_uppercase();
        let mut session = self.session_factory.open().await?;
        let series_id = if let Some(existing) = self
            .series_repository
            .get_by_code(
                &mut *session,
                tenant_id,
                &doc_type,
                &official_code,
                fiscal_year,
            )
            .await?
        {
            existing.id
        } else {
            let mut series = FiscalSeries::new(
                Uuid::new_v4(),
                tenant_id,
                &doc_type,
                &official_code,
                fiscal_year,
            );
            if first_document_number > 1 {
                series.current_sequence = first_document_number - 1;
            }
            self.series_repository
                .create(&mut *session, &series)
                .await?;
            series.id
        };

        tracing::info!(
            tenant_id = %tenant_id,
            series_id = %series_id,
            document_type = %doc_type,
            series_code = %official_code,
            fiscal_year,
            "Série fiscal solicitada na AGT e registada localmente"
        );

        Ok(RequestAgtSeriesResult {
            series_id,
            series_code: official_code,
            document_type: doc_type,
            fiscal_year,
            first_document_number,
            establishment_number,
            series_contingency_indicator: contingency_indicator,
            authorized_quantity: agt_result.authorized_quantity,
            first_document_no: agt_result.first_document_no,
            last_document_no: agt_result.last_document_no,
        })
    }

    pub async fn list_agt_series(
        &self,
        tenant_id: Uuid,
        filter: AgtListarSeriesFilter,
    ) -> Result<AgtListSeriesOutcome, DomainError> {
        if !self.agt_client.has_basic_auth() {
            return Err(DomainError::invalid(
                "listarSeries indisponível: configure AGT_USERNAME e AGT_PASSWORD no servidor.",
            ));
        }

        let mut session = self.session_factory.open().await?;
        let tenant = self
            .tenant_repository
            .find_by_id(&mut *session, tenant_id)
            .await?
            .ok_or_else(|| {
                DomainError::invalid(format!("Organização '{tenant_id}' não encontrada."))
            })?;

        if !tenant.is_electronic_invoicing_enabled() {
            return Err(DomainError::invalid(
                "Esta organização opera em modo SAF-T (AO). Ative a Faturação Eletrónica para consultar séries na AGT.",
            ));
        }

        let tenant_signer = resolve_tenant_document_signer(
            &mut *session,
            tenant_id,
            self.tenant_key_repository.as_ref(),
            &self.key_vault,
            self.require_tenant_key,
        )
        .await?;
        drop(session);

        self.agt_client
            .list_series_with_signer(&tenant, &filter, tenant_signer.as_deref())
            .await
            .map_err(|err| DomainError::invalid(err.to_string()))
    }

    pub async fn consult_agt_invoice(
        &self,
        tenant_id: Uuid,
        invoice_no: &str,
    ) -> Result<AgtConsultInvoiceOutcome, DomainError> {
        if !self.agt_client.has_basic_auth() {
            return Err(DomainError::invalid(
                "consultarFactura indisponível: configure AGT_USERNAME e AGT_PASSWORD no servidor.",
            ));
        }

        let trimmed = invoice_no.trim();
        if trimmed.is_empty() {
            return Err(DomainError::invalid(
                "Informe o número do documento fiscal (invoiceNo) para consulta na AGT.",
            ));
        }

        let mut session = self.session_factory.open().await?;
        let tenant = self
            .tenant_repository
            .find_by_id(&mut *session, tenant_id)
            .await?
            .ok_or_else(|| {
                DomainError::invalid(format!("Organização '{tenant_id}' não encontrada."))
            })?;

        if !tenant.is_electronic_invoicing_enabled() {
            return Err(DomainError::invalid(
                "Esta organização opera em modo SAF-T (AO). Ative a Faturação Eletrónica para consultar faturas na AGT.",
            ));
        }

        let tenant_signer = resolve_tenant_document_signer(
            &mut *session,
            tenant_id,
            self.tenant_key_repository.as_ref(),
            &self.key_vault,
            self.require_tenant_key,
        )
        .await?;
        drop(session);

        self.agt_client
            .consult_invoice_with_signer(&tenant, trimmed, tenant_signer.as_deref())
            .await
            .map_err(|err| DomainError::invalid(err.to_string()))
    }

    pub async fn list_agt_invoices(
        &self,
        tenant_id: Uuid,
        filter: AgtListarFacturasFilter,
    ) -> Result<AgtListInvoicesOutcome, DomainError> {
        if !self.agt_client.has_basic_auth() {
            return Err(DomainError::invalid(
                "listarFacturas indisponível: configure AGT_USERNAME e AGT_PASSWORD no servidor.",
            ));
        }

        if filter.query_start_date.trim().is_empty() || filter.query_end_date.trim().is_empty() {
            return Err(DomainError::invalid(
                "Informe startDate e endDate no formato YYYY-MM-DD para listar faturas na AGT.",
            ));
        }

        let mut session = self.session_factory.open().await?;
        let tenant = self
            .tenant_repository
            .find_by_id(&mut *session, tenant_id)
            .await?
            .ok_or_else(|| {
                DomainError::invalid(format!("Organização '{tenant_id}' não encontrada."))
            })?;

        if !tenant.is_electronic_invoicing_enabled() {
            return Err(DomainError::invalid(
                "Esta organização opera em modo SAF-T (AO). Ative a Faturação Eletrónica para listar faturas na AGT.",
            ));
        }

        let tenant_signer = resolve_tenant_document_signer(
            &mut *session,
            tenant_id,
            self.tenant_key_repository.as_ref(),
            &self.key_vault,
            self.require_tenant_key,
        )
        .await?;
        drop(session);

        self.agt_client
            .list_invoices_with_signer(&tenant, &filter, tenant_signer.as_deref())
            .await
            .map_err(|err| DomainError::invalid(err.to_string()))
    }

    pub async fn validate_agt_document(
        &self,
        tenant_id: Uuid,
        command: ValidateAgtDocumentCommand,
    ) -> Result<AgtValidateDocumentOutcome, DomainError> {
        if !self.agt_client.has_basic_auth() {
            return Err(DomainError::invalid(
                "validarDocumento indisponível: configure AGT_USERNAME e AGT_PASSWORD no servidor.",
            ));
        }

        let doc_no = command.document_no.trim();
        if doc_no.is_empty() {
            return Err(DomainError::invalid(
                "Informe documentNo para validar documento na AGT.",
            ));
        }

        let action = command.action.trim().to_uppercase();
        if !matches!(action.as_str(), "C" | "R") {
            return Err(DomainError::invalid(
                "Ação inválida: utilize 'C' (Confirmar) ou 'R' (Rejeitar).",
            ));
        }

        let mut session = self.session_factory.open().await?;
        let tenant = self
            .tenant_repository
            .find_by_id(&mut *session, tenant_id)
            .await?
            .ok_or_else(|| {
                DomainError::invalid(format!("Organização '{tenant_id}' não encontrada."))
            })?;

        if !tenant.is_electronic_invoicing_enabled() {
            return Err(DomainError::invalid(
                "Esta organização opera em modo SAF-T (AO). Ative a Faturação Eletrónica para validar documentos na AGT.",
            ));
        }

        let tenant_signer = resolve_tenant_document_signer(
            &mut *session,
            tenant_id,
            self.tenant_key_repository.as_ref(),
            &self.key_vault,
            self.require_tenant_key,
        )
        .await?;
        drop(session);

        self.agt_client
            .validate_document_with_signer(
                &tenant,
                &AgtValidarDocumentoParams {
                    document_no: doc_no.to_string(),
                    action,
                    deductible_vat_percentage: command.deductible_vat_percentage,
                    non_deductible_amount: command.non_deductible_amount,
                },
                tenant_signer.as_deref(),
            )
            .await
            .map_err(|err| DomainError::invalid(err.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::entities::invoice_line::InvoiceLine;
    use rust_decimal::Decimal;

    fn make_invoice(issued_at: DateTime<Utc>, doc_no: &str) -> Invoice {
        let invoice_id = Uuid::new_v4();
        let line = InvoiceLine::new(
            Uuid::new_v4(),
            invoice_id,
            1,
            "P1".to_string(),
            "Item".to_string(),
            Decimal::from(1),
            Decimal::from(100),
            Decimal::ZERO,
            Decimal::from(14),
            None,
            Decimal::from(114),
        );
        Invoice::new(
            invoice_id,
            Uuid::new_v4(),
            "5001234567".to_string(),
            "Rua 1".to_string(),
            "Luanda".to_string(),
            "AO".to_string(),
            Uuid::new_v4(),
            doc_no.to_string(),
            1,
            "FT".to_string(),
            "Cliente".to_string(),
            None,
            None,
            None,
            Some("AO".to_string()),
            None,
            vec![],
            "AOA".to_string(),
            Decimal::from(100),
            Decimal::from(14),
            Decimal::from(114),
            Decimal::ZERO,
            Decimal::ZERO,
            "a".repeat(64),
            "sig".to_string(),
            "ABCD".to_string(),
            "1".to_string(),
            false,
            "REGIME_GERAL".to_string(),
            issued_at,
            issued_at,
            vec![line],
        )
    }

    #[test]
    fn normaliza_modos_de_faturacao_eletronica() {
        assert_eq!(
            normalize_electronic_invoicing_mode("saft_only").unwrap(),
            ELECTRONIC_INVOICING_MODE_SAFT_ONLY
        );
        assert_eq!(
            normalize_electronic_invoicing_mode("FE_ENABLED").unwrap(),
            ELECTRONIC_INVOICING_MODE_FE_ENABLED
        );
        assert!(normalize_electronic_invoicing_mode("INVALID").is_err());
    }

    #[test]
    fn filtra_faturas_anteriores_a_data_de_adesao_fe() {
        let adhesion = Utc::now();
        let old_inv = make_invoice(adhesion - chrono::Duration::days(2), "FT KUD26/000001");
        let new_inv = make_invoice(adhesion + chrono::Duration::minutes(5), "FT KUD26/000002");
        let skip = HashSet::new();

        let (eligible, skipped_pre) = filter_eligible_invoices(
            vec![old_inv.clone(), new_inv.clone()],
            &skip,
            Some(adhesion),
            false,
        );
        assert_eq!(skipped_pre, 1);
        assert_eq!(eligible.len(), 1);
        assert_eq!(eligible[0].id, new_inv.id);

        let (forced, skipped_forced) =
            filter_eligible_invoices(vec![old_inv, new_inv], &skip, Some(adhesion), true);
        assert_eq!(skipped_forced, 0);
        assert_eq!(forced.len(), 2);
    }

    #[test]
    fn sem_basic_auth_agt_forca_saft_only_para_todos_os_clientes() {
        assert_eq!(
            resolve_effective_electronic_invoicing_mode("FE_ENABLED", false),
            ELECTRONIC_INVOICING_MODE_SAFT_ONLY
        );
        assert_eq!(
            resolve_effective_electronic_invoicing_mode("SAFT_ONLY", false),
            ELECTRONIC_INVOICING_MODE_SAFT_ONLY
        );
        assert_eq!(
            resolve_effective_electronic_invoicing_mode("FE_ENABLED", true),
            ELECTRONIC_INVOICING_MODE_FE_ENABLED
        );
        assert_eq!(
            resolve_effective_electronic_invoicing_mode("SAFT_ONLY", true),
            ELECTRONIC_INVOICING_MODE_SAFT_ONLY
        );
    }
}
