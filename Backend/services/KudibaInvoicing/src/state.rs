//! Container de injecção de dependências partilhado pelos adaptadores de entrada
use std::sync::Arc;

use sqlx::PgPool;

use crate::application::commands::commercial_contracts::CommercialContractService;
use crate::application::commands::coordinate_checkout::CoordinateCheckoutUseCase;
use crate::application::commands::create_fiscal_series::CreateFiscalSeriesUseCase;
use crate::application::commands::crm::CrmService;
use crate::application::commands::issue_invoice::IssueInvoiceUseCase;
use crate::application::commands::resolve_tax_regime::ResolveTaxRegimeUseCase;
use crate::application::commands::scheduler::SchedulerService;
use crate::application::commands::sign_direct::SignDirectUseCase;
use crate::application::commands::sync_agt::SyncAgtUseCase;
use crate::application::queries::export_saft::ExportSaftUseCase;
use crate::application::queries::fiscal_maps::FiscalMapsService;
use crate::application::queries::fiscal_reports::FiscalReportsUseCase;
use crate::application::queries::get_invoice::GetInvoiceUseCase;
use crate::application::queries::search_customers::SearchCustomersUseCase;
use crate::application::queries::tax_regime::{
    GetTaxRegimeUseCase, ListTaxRegimesUseCase, ValidateExemptionCodeUseCase,
};
use crate::application::queries::validate_series_sequence::ValidateSeriesSequenceUseCase;
use crate::application::queries::verify_signature::VerifySignatureUseCase;
use crate::config::Config;
use crate::domain::error::DomainError;
use crate::domain::ports::agt_submission_repository::AgtSubmissionRepository;
use crate::domain::ports::crypto_signer::CryptoSigner;
use crate::domain::ports::db_session::DbSessionFactory;
use crate::domain::ports::invoice_repository::InvoiceRepository;
use crate::domain::ports::pos_checkout_repository::PosCheckoutRepository;
use crate::domain::ports::series_repository::FiscalSeriesRepository;
use crate::domain::ports::tax_regime_repository::TaxRegimeRepository;
use crate::domain::ports::tenant_agt_key_repository::TenantAgtKeyRepository;
use crate::domain::ports::tenant_repository::TenantRepository;
use crate::domain::ports::unit_of_work::UnitOfWorkFactory;
use crate::infrastructure::agt::{AgtClient, AgtSyncWorker};
use crate::infrastructure::crypto::key_vault::KeyVault;
use crate::infrastructure::crypto::rsa_signer::RsaCryptoSigner;
use crate::infrastructure::persistence::agt_submission_repository::PgAgtSubmissionRepository;
use crate::infrastructure::persistence::invoice_repository::PgInvoiceRepository;
use crate::infrastructure::persistence::series_repository::PgFiscalSeriesRepository;
use crate::infrastructure::persistence::tax_regime_repository::PgTaxRegimeRepository;
use crate::infrastructure::persistence::tenant_agt_key_repository::PgTenantAgtKeyRepository;
use crate::infrastructure::persistence::tenant_repository::PgTenantRepository;
use crate::infrastructure::persistence::unit_of_work::{PgSessionFactory, PgUnitOfWorkFactory};

/// Estado partilhado da aplicação (casos de uso + infra-estrutura)
#[derive(Clone)]
pub struct AppState {
    pub pool: sqlx::PgPool,
    pub config: Config,
    pub signer: Arc<RsaCryptoSigner>,
    pub agt_client: Arc<AgtClient>,
    pub issue_invoice: Arc<IssueInvoiceUseCase>,
    pub coordinate_checkout: Arc<CoordinateCheckoutUseCase>,
    pub pos_checkout_repository: Arc<dyn PosCheckoutRepository>,
    pub cancel_invoice:
        Arc<crate::application::commands::cancel_invoice::CancelInvoiceWithCreditNoteUseCase>,
    pub create_series: Arc<CreateFiscalSeriesUseCase>,
    pub get_invoice: Arc<GetInvoiceUseCase>,
    pub sign_direct: Arc<SignDirectUseCase>,
    pub verify_signature: Arc<VerifySignatureUseCase>,
    pub validate_series: Arc<ValidateSeriesSequenceUseCase>,
    pub resolve_tax_regime: Arc<ResolveTaxRegimeUseCase>,
    pub get_tax_regime: Arc<GetTaxRegimeUseCase>,
    pub list_tax_regimes: Arc<ListTaxRegimesUseCase>,
    pub validate_exemption_code: Arc<ValidateExemptionCodeUseCase>,
    pub export_saft: Arc<ExportSaftUseCase>,
    pub fiscal_reports: Arc<FiscalReportsUseCase>,
    pub pos_reports: Arc<crate::application::queries::pos_reports::PosReportsUseCase>,
    pub dashboard_summary:
        Arc<crate::application::queries::dashboard_summary::DashboardSummaryUseCase>,
    pub sync_agt: Arc<SyncAgtUseCase>,
    pub agt_sync_worker: Arc<AgtSyncWorker>,
    #[allow(dead_code)]
    pub event_publisher: Arc<crate::infrastructure::outbox::MultiChannelEventPublisher>,
    pub outbox_worker: Arc<crate::infrastructure::outbox::OutboxWorker>,
    pub pos_checkout_worker:
        Arc<crate::infrastructure::pos_checkout::worker::PosCheckoutEventWorker>,
    pub saft_jobs: Arc<crate::infrastructure::saft::SaftJobRegistry>,
    pub commercial_contracts: Arc<CommercialContractService>,
    pub crm: Arc<CrmService>,
    pub scheduler: Arc<SchedulerService>,
    pub fiscal_maps: Arc<FiscalMapsService>,
    pub search_customers: Arc<SearchCustomersUseCase>,
}

impl AppState {
    /// Monta o grafo de dependências da Clean Architecture (mesmo pool para escrita e leitura)
    #[allow(dead_code)]
    pub fn bootstrap(
        config: Config,
        pool: PgPool,
        signer: Arc<RsaCryptoSigner>,
    ) -> Result<Self, DomainError> {
        let read_pool = pool.clone();
        Self::bootstrap_with_read_pool(config, pool, read_pool, signer)
    }

    /// Monta o grafo de dependências separando explicitamente pool de escrita e pool de réplicas de leitura
    pub fn bootstrap_with_read_pool(
        config: Config,
        pool: PgPool,
        read_pool: PgPool,
        signer: Arc<RsaCryptoSigner>,
    ) -> Result<Self, DomainError> {
        let session_factory: Arc<dyn DbSessionFactory> =
            Arc::new(PgSessionFactory::new(pool.clone()));
        let read_session_factory: Arc<dyn DbSessionFactory> =
            Arc::new(PgSessionFactory::new(read_pool));
        let uow_factory: Arc<dyn UnitOfWorkFactory> =
            Arc::new(PgUnitOfWorkFactory::new(pool.clone()));
        let series_repository: Arc<dyn FiscalSeriesRepository> =
            Arc::new(PgFiscalSeriesRepository::new());
        let invoice_repository: Arc<dyn InvoiceRepository> = Arc::new(PgInvoiceRepository::new());
        let tax_regime_repository: Arc<dyn TaxRegimeRepository> =
            Arc::new(PgTaxRegimeRepository::new());
        let tenant_repository: Arc<dyn TenantRepository> = Arc::new(PgTenantRepository::new());
        let agt_submission_repository: Arc<dyn AgtSubmissionRepository> =
            Arc::new(PgAgtSubmissionRepository::new());
        let tenant_agt_key_repository: Arc<dyn TenantAgtKeyRepository> =
            Arc::new(PgTenantAgtKeyRepository::new());
        let key_vault = Arc::new(KeyVault::from_config(&config)?);
        let require_tenant_key = config.is_production();
        let crypto_signer: Arc<dyn CryptoSigner> = signer.clone();
        let software_signer: Option<Arc<dyn CryptoSigner>> =
            RsaCryptoSigner::from_optional_software_config(&config)?
                .map(|s| Arc::new(s) as Arc<dyn CryptoSigner>);

        let agt_client = Arc::new(
            AgtClient::from_config(&config, crypto_signer.clone(), software_signer).map_err(
                |err| DomainError::invalid(format!("Falha ao inicializar conector fiscal: {err}")),
            )?,
        );

        let issue_invoice = Arc::new(IssueInvoiceUseCase::new(
            uow_factory.clone(),
            series_repository.clone(),
            invoice_repository.clone(),
            tax_regime_repository.clone(),
            crypto_signer.clone(),
            config.allow_local_contingency,
        ));
        let pos_checkout_repository: Arc<dyn PosCheckoutRepository> = Arc::new(
            crate::infrastructure::persistence::pos_checkout_repository::PgPosCheckoutRepository::new(
                pool.clone(),
            ),
        );
        let coordinate_checkout = Arc::new(CoordinateCheckoutUseCase::new(
            pos_checkout_repository.clone(),
            issue_invoice.clone(),
            config.internal_gateway_secret.clone(),
        ));
        let cancel_invoice = Arc::new(
            crate::application::commands::cancel_invoice::CancelInvoiceWithCreditNoteUseCase::new(
                session_factory.clone(),
                invoice_repository.clone(),
                issue_invoice.clone(),
            ),
        );
        let commercial_contracts = Arc::new(CommercialContractService::new(
            pool.clone(),
            issue_invoice.clone(),
        ));
        let crm = Arc::new(CrmService::new(pool.clone(), issue_invoice.clone()));
        let scheduler = Arc::new(SchedulerService::new(
            pool.clone(),
            commercial_contracts.clone(),
        ));
        let fiscal_maps = Arc::new(FiscalMapsService::new(pool.clone()));
        let search_customers = Arc::new(SearchCustomersUseCase::new(pool.clone()));

        Ok(Self {
            pool: pool.clone(),
            issue_invoice,
            coordinate_checkout,
            pos_checkout_repository,
            cancel_invoice,
            create_series: Arc::new(CreateFiscalSeriesUseCase::new(
                session_factory.clone(),
                series_repository.clone(),
            )),
            get_invoice: Arc::new(GetInvoiceUseCase::new(
                read_session_factory.clone(),
                invoice_repository.clone(),
            )),
            sign_direct: Arc::new(SignDirectUseCase::new(crypto_signer.clone())),
            verify_signature: Arc::new(VerifySignatureUseCase::new(crypto_signer.clone())),
            validate_series: Arc::new(ValidateSeriesSequenceUseCase::new(
                read_session_factory.clone(),
                series_repository.clone(),
            )),
            resolve_tax_regime: Arc::new(ResolveTaxRegimeUseCase::new(
                uow_factory.clone(),
                tax_regime_repository.clone(),
            )),
            get_tax_regime: Arc::new(GetTaxRegimeUseCase::new(
                read_session_factory.clone(),
                tax_regime_repository.clone(),
            )),
            list_tax_regimes: Arc::new(ListTaxRegimesUseCase::new(
                read_session_factory.clone(),
                tax_regime_repository.clone(),
            )),
            validate_exemption_code: Arc::new(ValidateExemptionCodeUseCase::new(
                read_session_factory.clone(),
                tax_regime_repository,
            )),
            export_saft: Arc::new(ExportSaftUseCase::new(
                read_session_factory.clone(),
                tenant_repository.clone(),
                invoice_repository.clone(),
                "v1.0",
            )),
            fiscal_reports: Arc::new(FiscalReportsUseCase::new(read_session_factory.clone())),
            pos_reports: Arc::new(
                crate::application::queries::pos_reports::PosReportsUseCase::new(
                    read_session_factory.clone(),
                ),
            ),
            dashboard_summary: Arc::new(
                crate::application::queries::dashboard_summary::DashboardSummaryUseCase::new(
                    read_session_factory.clone(),
                ),
            ),
            sync_agt: Arc::new(SyncAgtUseCase::new(
                session_factory.clone(),
                tenant_repository.clone(),
                invoice_repository.clone(),
                series_repository,
                agt_submission_repository.clone(),
                tenant_agt_key_repository.clone(),
                key_vault.clone(),
                agt_client.clone(),
                require_tenant_key,
            )),
            agt_sync_worker: Arc::new(AgtSyncWorker::new(
                session_factory.clone(),
                tenant_repository,
                invoice_repository,
                agt_submission_repository,
                tenant_agt_key_repository,
                key_vault,
                agt_client.clone(),
                require_tenant_key,
                std::time::Duration::from_secs(config.agt_worker_poll_interval_secs),
                config.agt_worker_batch_size,
            )),
            event_publisher: {
                Arc::new(
                    crate::infrastructure::outbox::MultiChannelEventPublisher::new(
                        config.rabbitmq_url.clone(),
                        config.kafka_brokers.clone(),
                    ),
                )
            },
            outbox_worker: {
                let publ = Arc::new(
                    crate::infrastructure::outbox::MultiChannelEventPublisher::new(
                        config.rabbitmq_url.clone(),
                        config.kafka_brokers.clone(),
                    ),
                );
                Arc::new(crate::infrastructure::outbox::OutboxWorker::new(
                    session_factory.clone(),
                    publ,
                    std::time::Duration::from_millis(config.outbox_poll_interval_ms),
                    config.outbox_batch_size,
                ))
            },
            pos_checkout_worker: Arc::new(
                crate::infrastructure::pos_checkout::worker::PosCheckoutEventWorker::new(
                    session_factory.clone(),
                    reqwest::Client::builder()
                        .timeout(std::time::Duration::from_secs(5))
                        .build()
                        .unwrap_or_default(),
                    config.treasury_service_url.clone(),
                    config.inventory_service_url.clone(),
                    config.internal_gateway_secret.clone(),
                    config.internal_s2s_secret.clone(),
                    std::time::Duration::from_millis(config.outbox_poll_interval_ms),
                    config.outbox_batch_size,
                ),
            ),
            saft_jobs: Arc::new(crate::infrastructure::saft::SaftJobRegistry::new()),
            commercial_contracts,
            crm,
            scheduler,
            fiscal_maps,
            search_customers,
            agt_client,
            signer,
            config,
        })
    }
}
