use std::sync::Arc;
use uuid::Uuid;

use chrono::{DateTime, TimeZone, Utc};
use rust_decimal::Decimal;
use sqlx::Row;

use crate::application::dto::{
    normalize_payment_method, InvoiceLineInput, IssueInvoiceCommand, IssueInvoiceResult,
};
use crate::domain::entities::fiscal_series::FiscalSeries;
use crate::domain::entities::invoice::Invoice;
use crate::domain::entities::invoice_line::InvoiceLine;
use crate::domain::error::DomainError;
use crate::domain::ports::crypto_signer::CryptoSigner;
use crate::domain::ports::db_session::{DbSession, RepositoryError};
use crate::domain::ports::invoice_repository::InvoiceRepository;
use crate::domain::ports::series_repository::FiscalSeriesRepository;
use crate::domain::ports::tax_regime_repository::TaxRegimeRepository;
use crate::domain::ports::unit_of_work::UnitOfWorkFactory;
use crate::domain::services::chained_hash::{ChainedHashCalculator, MoneyCalculator};
use crate::domain::services::tax_and_duty::{
    TaxAndDutyCalculator, STANDARD_SERVICE_WITHHOLDING_RATE,
};
use crate::domain::services::tax_validator::{is_valid_exemption_code_format, TaxRateValidator};
use crate::domain::value_objects::document_type::DocumentType;

/// Caso de uso de emissão de documentos fiscais (motor de facturação).
///
/// Fluxo transacional (nível ACID estrito, sem lacunas de numeração):
/// 1. Abre a transação (Unit of Work);
/// 2. bloqueia pessimistamente a série fiscal (`SELECT ... FOR UPDATE`);
/// 3. reserva a próxima sequência contínua e formata o número legal;
/// 4. lê o regime de IVA do sujeito passivo e valida as taxas das linhas;
/// 5. calcula os totais com aritmética decimal exata;
/// 6. monta e assina o buffer canónico AGT (RSA-2048 / SHA-256);
/// 7. grava a fatura e as suas linhas com o regime congelado;
/// 8. avança o ponteiro de sequência e o hash encadeado da série;
/// 9. confirma a transação atómica.
pub struct IssueInvoiceUseCase {
    uow_factory: Arc<dyn UnitOfWorkFactory>,
    series_repository: Arc<dyn FiscalSeriesRepository>,
    invoice_repository: Arc<dyn InvoiceRepository>,
    tax_regime_repository: Arc<dyn TaxRegimeRepository>,
    crypto_signer: Arc<dyn CryptoSigner>,
    allow_local_contingency: bool,
}

impl IssueInvoiceUseCase {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        uow_factory: Arc<dyn UnitOfWorkFactory>,
        series_repository: Arc<dyn FiscalSeriesRepository>,
        invoice_repository: Arc<dyn InvoiceRepository>,
        tax_regime_repository: Arc<dyn TaxRegimeRepository>,
        crypto_signer: Arc<dyn CryptoSigner>,
        allow_local_contingency: bool,
    ) -> Self {
        Self {
            uow_factory,
            series_repository,
            invoice_repository,
            tax_regime_repository,
            crypto_signer,
            allow_local_contingency,
        }
    }

    pub async fn execute(
        &self,
        mut command: IssueInvoiceCommand,
    ) -> Result<IssueInvoiceResult, DomainError> {
        ensure_contingency_allowed(&command, self.allow_local_contingency)?;
        command.document_type = command.document_type.trim().to_uppercase();
        if let Some(reference) = command.source_document_number.as_mut() {
            *reference = reference.trim().to_string();
        }
        if matches!(command.document_type.as_str(), "FR" | "RC") {
            if command
                .customer_address
                .as_deref()
                .is_none_or(|v| v.trim().is_empty())
            {
                command.customer_address = Some("Venda ao Balcão (POS)".to_string());
            }
            if command
                .customer_city
                .as_deref()
                .is_none_or(|v| v.trim().is_empty())
            {
                command.customer_city = Some("Luanda".to_string());
            }
            if command
                .customer_country
                .as_deref()
                .is_none_or(|v| v.trim().is_empty())
            {
                command.customer_country = Some("AO".to_string());
            }
        }
        validate_issue_command(&command)?;

        let mut uow = self.uow_factory.begin().await.map_err(persistence_error)?;

        sqlx::query("SELECT set_config('app.actor_user_id', $1, true)")
            .bind(command.actor_user_id.as_deref().unwrap_or("system"))
            .execute(&mut *uow.connection())
            .await
            .map_err(|err| DomainError::Persistence(err.to_string()))?;

        let outcome = self.issue(&mut *uow, command).await;

        match outcome {
            Ok(result) => {
                uow.commit().await.map_err(persistence_error)?;
                tracing::info!(
                    document_number = %result.document_number,
                    sequence = result.sequence_number,
                    gross_total = %result.gross_total,
                    validation_chars = %result.validation_chars,
                    "Documento fiscal emitido, assinado e gravado com sucesso"
                );
                Ok(result)
            }
            Err(err) => {
                if let Err(rollback_err) = uow.rollback().await {
                    tracing::error!("Falha ao reverter transação fiscal: {}", rollback_err);
                }
                Err(err)
            }
        }
    }

    async fn issue(
        &self,
        session: &mut dyn DbSession,
        command: IssueInvoiceCommand,
    ) -> Result<IssueInvoiceResult, DomainError> {
        let issuer = sqlx::query(
            "SELECT nif, address_detail, city, country FROM kudiba_core.tenants WHERE id = $1",
        )
        .bind(command.tenant_id)
        .fetch_optional(&mut *session.connection())
        .await
        .map_err(|err| DomainError::Persistence(err.to_string()))?
        .ok_or_else(|| DomainError::invalid("Empresa emitente não encontrada."))?;
        let issuer_nif: String = issuer
            .try_get("nif")
            .map_err(|err| DomainError::Persistence(err.to_string()))?;
        let issuer_address = required_tenant_field(&issuer, "address_detail")?;
        let issuer_city = required_tenant_field(&issuer, "city")?;
        let issuer_country = required_tenant_field(&issuer, "country")?;

        if matches!(command.document_type.as_str(), "NC" | "ND") {
            let reference = command
                .source_document_number
                .as_deref()
                .unwrap_or_default();
            let exists: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM kudiba_core.invoices \
                 WHERE tenant_id = $1 AND document_number = $2)",
            )
            .bind(command.tenant_id)
            .bind(reference.trim())
            .fetch_one(&mut *session.connection())
            .await
            .map_err(|err| DomainError::Persistence(err.to_string()))?;
            if !exists {
                return Err(DomainError::invalid(format!(
                    "Documento de referência '{reference}' não encontrado nesta empresa."
                )));
            }
        }

        // 1. Bloqueia a série fiscal com SELECT ... FOR UPDATE (serializa emissões concorrentes)
        let mut series = match self
            .series_repository
            .get_and_lock(
                session,
                command.tenant_id,
                &command.document_type,
                &command.series_code,
                command.fiscal_year,
            )
            .await
            .map_err(persistence_error)?
        {
            Some(series) => series,
            None => {
                let series = FiscalSeries::new(
                    Uuid::new_v4(),
                    command.tenant_id,
                    &command.document_type,
                    &command.series_code,
                    command.fiscal_year,
                );
                self.series_repository
                    .create(session, &series)
                    .await
                    .map_err(persistence_error)?;
                series
            }
        };

        // 2. Reserva a próxima sequência contínua (zero gaps) e o número legal
        let new_sequence = series.next_sequence();
        let document_number = series.format_document_number(new_sequence);

        // 3. Lê o regime de IVA do sujeito passivo e valida as taxas de cada linha
        let regime = self
            .tax_regime_repository
            .get_tenant_regime(session, command.tenant_id)
            .await
            .map_err(persistence_error)?
            .ok_or_else(|| {
                DomainError::invalid(format!(
                    "Empresa {} sem regime de IVA cadastrado; a emissão foi bloqueada.",
                    command.tenant_id
                ))
            })?
            .regime;

        TaxRateValidator::validate_lines(
            regime,
            command.lines.iter().enumerate().map(|(index, input)| {
                (
                    index as i32 + 1,
                    input.tax_rate,
                    input.tax_exemption_code.as_deref(),
                )
            }),
        )?;

        self.assert_exemption_codes_exist(session, &command.lines)
            .await?;

        // 4. Calcula os totais com aritmética decimal de 128 bits (IVA e retenção linha a linha)
        let invoice_id = Uuid::new_v4();
        let mut net_total = Decimal::ZERO;
        let mut tax_total = Decimal::ZERO;
        let mut line_withholding_total = Decimal::ZERO;
        let has_explicit_per_line_withholding = command
            .lines
            .iter()
            .any(|l| l.subject_to_withholding.is_some());
        let has_explicit_service = command.lines.iter().any(|l| {
            l.is_service == Some(true)
                || l.service_type
                    .as_deref()
                    .is_some_and(|s| !s.trim().is_empty())
        });
        let default_withholding_rate = command
            .withholding_rate
            .unwrap_or(STANDARD_SERVICE_WITHHOLDING_RATE);
        let legacy_doc_withholding = !has_explicit_per_line_withholding
            && command.withholding_total.is_none()
            && command.apply_withholding.unwrap_or(false);
        let mut invoice_lines: Vec<InvoiceLine> = Vec::with_capacity(command.lines.len());

        for (index, input) in command.lines.iter().enumerate() {
            let line = build_invoice_line(
                invoice_id,
                index as i32 + 1,
                input,
                legacy_doc_withholding,
                has_explicit_service,
                default_withholding_rate,
                &mut net_total,
                &mut tax_total,
                &mut line_withholding_total,
            )?;
            invoice_lines.push(line);
        }

        let gross_total = net_total + tax_total;

        let withholding_total = if has_explicit_per_line_withholding {
            line_withholding_total
        } else {
            match command.withholding_total {
                Some(explicit) => explicit,
                None => line_withholding_total,
            }
        };

        let stamp_duty_total = resolve_stamp_duty(
            &command.document_type,
            command.apply_stamp_duty.unwrap_or(false),
            command.stamp_duty_rate,
            command.stamp_duty_total,
            net_total,
        )?;

        if withholding_total < Decimal::ZERO
            || withholding_total > gross_total
            || stamp_duty_total < Decimal::ZERO
            || withholding_total.scale() > 2
            || stamp_duty_total.scale() > 2
        {
            return Err(DomainError::invalid(
                "Retenção e imposto de selo devem ter até duas casas decimais e ser não negativos; a retenção não pode exceder o total bruto.",
            ));
        }

        validate_payment_allocations(&command, gross_total + stamp_duty_total - withholding_total)?;

        // 4. Carimba as datas fiscais (emissão = data, registo = instante exacto)
        let system_entry_date = Utc::now();
        let issued_at: DateTime<Utc> = Utc.from_utc_datetime(
            &system_entry_date
                .date_naive()
                .and_hms_opt(0, 0, 0)
                .unwrap_or_default(),
        );

        // 5. Monta e assina o buffer canónico AGT (encadeamento de hash SHA-256)
        let canonical_buffer = ChainedHashCalculator::build_canonical_buffer(
            &series.last_hash,
            issued_at.date_naive(),
            &document_number,
            gross_total,
            system_entry_date,
        );
        let signature = self
            .crypto_signer
            .sign_canonical_buffer(&canonical_buffer)
            .await?;

        // 6. Constrói o agregado imutável do documento fiscal
        let invoice = Invoice::new(
            invoice_id,
            command.tenant_id,
            issuer_nif,
            issuer_address,
            issuer_city,
            issuer_country,
            series.id,
            document_number.clone(),
            new_sequence,
            command.document_type.clone(),
            command.customer_name.clone(),
            command.customer_nif.clone(),
            command.customer_address.clone(),
            command.customer_city.clone(),
            command.customer_country.clone(),
            command.source_document_number.clone(),
            command.payment_methods.clone(),
            command.currency.clone(),
            net_total,
            tax_total,
            gross_total,
            withholding_total,
            stamp_duty_total,
            signature.hash_sha256.clone(),
            signature.signature_base64.clone(),
            signature.validation_chars.clone(),
            command.key_version.clone(),
            command.is_contingency,
            regime.code().to_string(),
            issued_at,
            system_entry_date,
            invoice_lines,
        )
        .with_transport(command.transport.clone())
        .with_cash_session_id(command.cash_session_id);

        // Invariante do agregado antes da gravação: totais e coerência com o regime
        invoice.verify_totals()?;
        invoice.verify_tax_regime()?;

        // 7. Persiste cabeçalho e linhas dentro da transação activa
        self.invoice_repository
            .save(session, &invoice)
            .await
            .map_err(persistence_error)?;

        for allocation in &command.payment_amounts {
            sqlx::query(
                "INSERT INTO kudiba_core.invoice_payment_allocations
                    (id, tenant_id, invoice_id, payment_method, amount)
                 VALUES ($1, $2, $3, $4, $5)",
            )
            .bind(Uuid::new_v4())
            .bind(command.tenant_id)
            .bind(invoice.id)
            .bind(normalize_payment_method(&allocation.payment_method))
            .bind(allocation.amount)
            .execute(&mut *session.connection())
            .await
            .map_err(|err| DomainError::Persistence(err.to_string()))?;
        }

        // 8. Avança o ponteiro de sequência e encadeia o hash do documento
        series
            .advance_sequence(&signature.hash_sha256)
            .map_err(|err| DomainError::ConcurrencyConflict(err.to_string()))?;
        self.series_repository
            .update_sequence_and_hash(
                session,
                series.id,
                series.current_sequence,
                &series.last_hash,
            )
            .await
            .map_err(persistence_error)?;

        Ok(IssueInvoiceResult {
            invoice_id: invoice.id,
            document_number: invoice.document_number,
            sequence_number: invoice.sequence_number,
            net_total: invoice.net_total,
            tax_total: invoice.tax_total,
            gross_total: invoice.gross_total,
            withholding_total: invoice.withholding_total,
            stamp_duty_total: invoice.stamp_duty_total,
            amount_due: invoice.amount_due,
            hash_sha256: invoice.hash_sha256,
            signature_rsa_base64: invoice.signature_rsa_base64,
            validation_chars: invoice.validation_chars,
            issued_at: invoice.issued_at,
            system_entry_date: invoice.system_entry_date,
            is_contingency: invoice.is_contingency,
            transport: invoice.transport.clone(),
            cash_session_id: invoice.cash_session_id,
        })
    }
}

fn resolve_stamp_duty(
    document_type: &str,
    apply: bool,
    rate: Option<Decimal>,
    explicit_total: Option<Decimal>,
    base: Decimal,
) -> Result<Decimal, DomainError> {
    if !apply {
        return Ok(explicit_total.unwrap_or(Decimal::ZERO));
    }
    if !matches!(document_type, "FT" | "FR" | "RC") {
        return Err(DomainError::invalid(
            "O imposto de selo só pode ser aplicado manualmente a FT, FR ou RC.",
        ));
    }
    let rate = rate.ok_or_else(|| {
        DomainError::invalid("Informe a taxa do imposto de selo ao optar pela sua aplicação.")
    })?;
    if rate <= Decimal::ZERO || rate > Decimal::from(100) {
        return Err(DomainError::invalid(
            "A taxa do imposto de selo deve ser superior a 0 e não pode exceder 100%.",
        ));
    }
    Ok(TaxAndDutyCalculator::calculate_stamp_duty(base, rate))
}

pub(crate) fn ensure_contingency_allowed(
    command: &IssueInvoiceCommand,
    allow_local_contingency: bool,
) -> Result<(), DomainError> {
    if command.is_contingency && !allow_local_contingency {
        return Err(DomainError::invalid(
            "Emissão em contingência local não autorizada nesta instalação.",
        ));
    }
    Ok(())
}

fn validate_payment_allocations(
    command: &IssueInvoiceCommand,
    amount_due: Decimal,
) -> Result<(), DomainError> {
    if matches!(
        command.document_type.trim().to_ascii_uppercase().as_str(),
        "NC" | "ND"
    ) {
        return Ok(());
    }
    if command.payment_amounts.is_empty() {
        if command.payment_methods.len() > 1 {
            return Err(DomainError::invalid(
                "Com vários meios de pagamento é obrigatório informar paymentAmounts com o montante de cada um.",
            ));
        }
        return Ok(());
    }

    let mut allocated = Decimal::ZERO;
    let mut seen_methods = std::collections::HashSet::new();
    for allocation in &command.payment_amounts {
        let method = allocation.payment_method.trim();
        if method.is_empty() {
            return Err(DomainError::invalid(
                "O meio de pagamento de cada alocação é obrigatório.",
            ));
        }
        if allocation.amount <= Decimal::ZERO || allocation.amount.scale() > 2 {
            return Err(DomainError::invalid(
                "Os montantes por meio de pagamento devem ser positivos e ter até duas casas decimais.",
            ));
        }
        let normalized = normalize_payment_method(method);
        if !command
            .payment_methods
            .iter()
            .any(|declared| normalize_payment_method(declared) == normalized)
        {
            return Err(DomainError::invalid(format!(
                "O meio de pagamento '{method}' não consta em paymentMethods."
            )));
        }
        if !seen_methods.insert(normalized) {
            return Err(DomainError::invalid(format!(
                "O meio de pagamento '{method}' foi alocado mais do que uma vez."
            )));
        }
        allocated += allocation.amount;
    }

    if allocated != amount_due {
        return Err(DomainError::invalid(format!(
            "A soma dos montantes por meio de pagamento ({allocated}) não coincide com o total a pagar ({amount_due})."
        )));
    }

    Ok(())
}

pub(crate) fn validate_issue_command(command: &IssueInvoiceCommand) -> Result<(), DomainError> {
    if command.lines.is_empty() {
        return Err(DomainError::invalid(
            "Invoice must have at least one line item.",
        ));
    }
    let document_type = DocumentType::parse(&command.document_type)?;
    if matches!(
        document_type,
        DocumentType::CreditNote | DocumentType::DebitNote
    ) && command
        .source_document_number
        .as_deref()
        .is_none_or(|reference| reference.trim().is_empty())
    {
        return Err(DomainError::invalid(
            "Notas de crédito e de débito exigem referência ao documento original.",
        ));
    }
    if command.customer_name.trim().is_empty() {
        return Err(DomainError::invalid(
            "Nome/razão social do cliente é obrigatório.",
        ));
    }
    let doc_kind = command.document_type.trim().to_ascii_uppercase();
    if !matches!(doc_kind.as_str(), "FR" | "RC")
        && (command
            .customer_address
            .as_deref()
            .is_none_or(|value| value.trim().is_empty())
            || command
                .customer_city
                .as_deref()
                .is_none_or(|value| value.trim().is_empty())
            || command
                .customer_country
                .as_deref()
                .is_none_or(|value| value.trim().is_empty()))
    {
        return Err(DomainError::invalid(
            "Morada, município e país do cliente são obrigatórios.",
        ));
    }
    if command.payment_methods.is_empty() {
        return Err(DomainError::invalid(
            "Indique pelo menos um meio de pagamento ou 'A crédito'.",
        ));
    }
    if command
        .payment_methods
        .iter()
        .any(|method| method.trim().is_empty())
    {
        return Err(DomainError::invalid(
            "Os meios de pagamento não podem estar vazios.",
        ));
    }

    let doc_kind = command.document_type.trim().to_ascii_uppercase();
    if doc_kind == "GT" || doc_kind == "GR" {
        if command.transport.is_none() {
            return Err(DomainError::invalid(format!(
                "Documentos de movimentação de mercadorias ('{doc_kind}') exigem os metadados de transporte (local de carga, descarga e data de início) pelo Decreto Presidencial 71/25."
            )));
        }
        if command
            .lines
            .iter()
            .any(|line| line.is_service == Some(true))
        {
            return Err(DomainError::invalid(format!(
                "Não é permitida a inclusão de prestações de serviços ou bens intangíveis em documentos de transporte e movimentação de mercadorias ('{doc_kind}') pelo Decreto Presidencial n.º 71/25."
            )));
        }
    }
    if let Some(ref transport) = command.transport {
        transport.validate_for_document_type(&command.document_type)?;
    }

    Ok(())
}

fn required_tenant_field(row: &sqlx::postgres::PgRow, field: &str) -> Result<String, DomainError> {
    let value: Option<String> = row
        .try_get(field)
        .map_err(|err| DomainError::Persistence(err.to_string()))?;
    value
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| {
            DomainError::invalid(format!("O cadastro fiscal do emitente não contém {field}."))
        })
}

#[allow(clippy::too_many_arguments)]
fn build_invoice_line(
    invoice_id: Uuid,
    line_number: i32,
    input: &InvoiceLineInput,
    legacy_doc_withholding: bool,
    has_explicit_service: bool,
    default_withholding_rate: Decimal,
    net_total: &mut Decimal,
    tax_total: &mut Decimal,
    withholding_total: &mut Decimal,
) -> Result<InvoiceLine, DomainError> {
    let line_base = MoneyCalculator::line_base(input.quantity, input.unit_price);
    let discount_amount = input.discount_amount.unwrap_or(Decimal::ZERO);
    if input.quantity <= Decimal::ZERO
        || input.unit_price < Decimal::ZERO
        || discount_amount < Decimal::ZERO
        || discount_amount > line_base
        || discount_amount.scale() > 2
    {
        return Err(DomainError::invalid(format!(
            "Linha {line_number}: quantidade, preço ou desconto inválido."
        )));
    }
    let line_base = MoneyCalculator::round_currency(line_base - discount_amount);
    let line_tax = MoneyCalculator::line_tax(line_base, input.tax_rate);
    let line_gross = line_base + line_tax;

    let normalized_service_type = input
        .service_type
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| match s.to_uppercase().as_str() {
            "GENERAL" | "OTHER" | "SG" => "SG".to_string(),
            "EDUCATION" | "SE" => "SE".to_string(),
            "HEALTH" | "SS" => "SS".to_string(),
            "TRANSPORT" | "STP" => "STP".to_string(),
            "EQUIPMENT_LEASE" | "SR" => "SR".to_string(),
            "FINANCIAL_INSURANCE" | "SIF" => "SIF".to_string(),
            "HOSPITALITY" | "SHS" => "SHS".to_string(),
            "TELECOM" | "ST" => "ST".to_string(),
            other => other.to_string(),
        });
    let is_service = input.is_service.unwrap_or(false)
        || normalized_service_type
            .as_deref()
            .is_some_and(|code| code != "TB");

    if !is_service && input.subject_to_withholding == Some(true) {
        return Err(DomainError::invalid(format!(
            "Linha {line_number}: apenas linhas de prestação de serviços podem ser sujeitas a retenção na fonte (Art. 67.º, n.º 11 CII)."
        )));
    }

    let subject_to_withholding = match input.subject_to_withholding {
        Some(explicit) => is_service && explicit,
        None if legacy_doc_withholding => !has_explicit_service || is_service,
        None => false,
    };

    let (withholding_rate, withholding_amount) = if subject_to_withholding {
        let rate = input.withholding_rate.unwrap_or(default_withholding_rate);
        if rate <= Decimal::ZERO || rate > Decimal::from(100) || rate.scale() > 2 {
            return Err(DomainError::invalid(format!(
                "Linha {line_number}: taxa de retenção na fonte inválida ({rate}%)."
            )));
        }
        let amount = TaxAndDutyCalculator::calculate_withholding(line_base, rate);
        (rate, amount)
    } else {
        (Decimal::ZERO, Decimal::ZERO)
    };

    *net_total += line_base;
    *tax_total += line_tax;
    *withholding_total += withholding_amount;

    Ok(InvoiceLine::new(
        Uuid::new_v4(),
        invoice_id,
        line_number,
        input.product_code.clone(),
        input.description.clone(),
        input.quantity,
        input.unit_price,
        discount_amount,
        input.tax_rate,
        input.tax_exemption_code.clone(),
        line_gross,
    )
    .with_service_withholding(
        is_service,
        if is_service {
            normalized_service_type
        } else {
            None
        },
        subject_to_withholding,
        withholding_rate,
        withholding_amount,
    ))
}

impl IssueInvoiceUseCase {
    /// Confirma que cada código de isenção declarado existe no catálogo da AGT
    async fn assert_exemption_codes_exist(
        &self,
        session: &mut dyn DbSession,
        lines: &[InvoiceLineInput],
    ) -> Result<(), DomainError> {
        for (index, input) in lines.iter().enumerate() {
            let Some(code) = input
                .tax_exemption_code
                .as_deref()
                .map(str::trim)
                .filter(|code| !code.is_empty())
            else {
                continue;
            };

            let normalised = code.to_uppercase();

            // Validação em duas fases: formato no domínio, existência no catálogo AGT
            if !is_valid_exemption_code_format(&normalised) {
                return Err(DomainError::invalid(format!(
                    "Linha {}: código de isenção inválido '{code}'. Formato obrigatório: 'M' \
                     seguido de dois dígitos (ex.: 'M02', 'M04').",
                    index + 1
                )));
            }

            if !self
                .tax_regime_repository
                .exemption_code_exists(session, &normalised)
                .await
                .map_err(persistence_error)?
            {
                return Err(DomainError::invalid(format!(
                    "Linha {}: código de isenção '{normalised}' não consta do catálogo oficial \
                     fiscal.",
                    index + 1
                )));
            }
        }

        Ok(())
    }
}

fn persistence_error(err: RepositoryError) -> DomainError {
    match err {
        RepositoryError::ConcurrencyConflict(message) => DomainError::ConcurrencyConflict(message),
        RepositoryError::Database(message) => DomainError::Persistence(message),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rust_decimal::Decimal;

    #[test]
    fn calcula_totais_com_aritmetica_exata() {
        let mut net_total = Decimal::ZERO;
        let mut tax_total = Decimal::ZERO;
        let mut withholding_total = Decimal::ZERO;

        let line = build_invoice_line(
            Uuid::new_v4(),
            1,
            &InvoiceLineInput {
                product_code: "PROD-001".into(),
                description: "Licenciamento".into(),
                quantity: Decimal::from(1),
                unit_price: Decimal::from(500000),
                discount_amount: None,
                tax_rate: Decimal::from(14),
                tax_exemption_code: None,
                is_service: None,
                service_type: None,
                subject_to_withholding: None,
                withholding_rate: None,
            },
            false,
            false,
            STANDARD_SERVICE_WITHHOLDING_RATE,
            &mut net_total,
            &mut tax_total,
            &mut withholding_total,
        )
        .unwrap();

        assert_eq!(line.line_total, Decimal::from(570000));
        assert_eq!(net_total, Decimal::from(500000));
        assert_eq!(tax_total, Decimal::from(70000));
        assert_eq!(withholding_total, Decimal::ZERO);
    }

    #[test]
    fn aplica_desconto_antes_de_calcular_iva() {
        let mut net_total = Decimal::ZERO;
        let mut tax_total = Decimal::ZERO;
        let mut withholding_total = Decimal::ZERO;
        let line = build_invoice_line(
            Uuid::new_v4(),
            1,
            &InvoiceLineInput {
                product_code: "P1".into(),
                description: "Serviço".into(),
                quantity: Decimal::from(2),
                unit_price: Decimal::from(500),
                discount_amount: Some(Decimal::from(100)),
                tax_rate: Decimal::from(14),
                tax_exemption_code: None,
                is_service: Some(true),
                service_type: Some("GENERAL".into()),
                subject_to_withholding: Some(true),
                withholding_rate: Some(STANDARD_SERVICE_WITHHOLDING_RATE),
            },
            false,
            true,
            STANDARD_SERVICE_WITHHOLDING_RATE,
            &mut net_total,
            &mut tax_total,
            &mut withholding_total,
        )
        .expect("linha com desconto");

        assert_eq!(line.line_base(), Decimal::from(900));
        assert_eq!(line.line_tax(), Decimal::from(126));
        assert_eq!(line.line_total, Decimal::from(1026));
        assert_eq!(net_total, Decimal::from(900));
        assert_eq!(line.withholding_amount, Decimal::new(5850, 2));
        assert_eq!(withholding_total, Decimal::new(5850, 2));
    }

    #[test]
    fn rejeita_desconto_superior_a_base_da_linha() {
        let mut net_total = Decimal::ZERO;
        let mut tax_total = Decimal::ZERO;
        let mut withholding_total = Decimal::ZERO;
        let result = build_invoice_line(
            Uuid::new_v4(),
            1,
            &InvoiceLineInput {
                product_code: "P1".into(),
                description: "Serviço".into(),
                quantity: Decimal::ONE,
                unit_price: Decimal::from(10),
                discount_amount: Some(Decimal::from(11)),
                tax_rate: Decimal::from(14),
                tax_exemption_code: None,
                is_service: None,
                service_type: None,
                subject_to_withholding: None,
                withholding_rate: None,
            },
            false,
            false,
            STANDARD_SERVICE_WITHHOLDING_RATE,
            &mut net_total,
            &mut tax_total,
            &mut withholding_total,
        );

        assert!(result.is_err());
    }

    #[test]
    fn calcula_retencao_linha_a_linha_distinguindo_servicos_isentos_e_bens() {
        let inv_id = Uuid::new_v4();
        let mut net_total = Decimal::ZERO;
        let mut tax_total = Decimal::ZERO;
        let mut withholding_total = Decimal::ZERO;

        let consultoria = build_invoice_line(
            inv_id,
            1,
            &InvoiceLineInput {
                product_code: "SRV-01".into(),
                description: "Consultoria Informática".into(),
                quantity: Decimal::ONE,
                unit_price: Decimal::from(100000),
                discount_amount: None,
                tax_rate: Decimal::from(14),
                tax_exemption_code: None,
                is_service: Some(true),
                service_type: Some("GENERAL".into()),
                subject_to_withholding: Some(true),
                withholding_rate: Some(STANDARD_SERVICE_WITHHOLDING_RATE),
            },
            false,
            true,
            STANDARD_SERVICE_WITHHOLDING_RATE,
            &mut net_total,
            &mut tax_total,
            &mut withholding_total,
        )
        .unwrap();

        let ensino = build_invoice_line(
            inv_id,
            2,
            &InvoiceLineInput {
                product_code: "SRV-02".into(),
                description: "Formação Profissional (Art. 67.º n.º 13 a)".into(),
                quantity: Decimal::ONE,
                unit_price: Decimal::from(80000),
                discount_amount: None,
                tax_rate: Decimal::ZERO,
                tax_exemption_code: Some("M02".into()),
                is_service: Some(true),
                service_type: Some("EDUCATION".into()),
                subject_to_withholding: Some(false),
                withholding_rate: None,
            },
            false,
            true,
            STANDARD_SERVICE_WITHHOLDING_RATE,
            &mut net_total,
            &mut tax_total,
            &mut withholding_total,
        )
        .unwrap();

        let peca = build_invoice_line(
            inv_id,
            3,
            &InvoiceLineInput {
                product_code: "PEC-01".into(),
                description: "Peça de substituição (Art. 67.º n.º 11)".into(),
                quantity: Decimal::from(2),
                unit_price: Decimal::from(25000),
                discount_amount: None,
                tax_rate: Decimal::from(14),
                tax_exemption_code: None,
                is_service: Some(false),
                service_type: None,
                subject_to_withholding: Some(false),
                withholding_rate: None,
            },
            false,
            true,
            STANDARD_SERVICE_WITHHOLDING_RATE,
            &mut net_total,
            &mut tax_total,
            &mut withholding_total,
        )
        .unwrap();

        assert_eq!(consultoria.withholding_amount, Decimal::from(6500));
        assert_eq!(ensino.withholding_amount, Decimal::ZERO);
        assert!(!ensino.subject_to_withholding);
        assert_eq!(ensino.service_type.as_deref(), Some("SE"));
        assert_eq!(peca.withholding_amount, Decimal::ZERO);
        assert_eq!(withholding_total, Decimal::from(6500));

        let invalid_goods = build_invoice_line(
            inv_id,
            4,
            &InvoiceLineInput {
                product_code: "PEC-02".into(),
                description: "Mercadoria".into(),
                quantity: Decimal::ONE,
                unit_price: Decimal::from(10000),
                discount_amount: None,
                tax_rate: Decimal::from(14),
                tax_exemption_code: None,
                is_service: Some(false),
                service_type: None,
                subject_to_withholding: Some(true),
                withholding_rate: Some(STANDARD_SERVICE_WITHHOLDING_RATE),
            },
            false,
            true,
            STANDARD_SERVICE_WITHHOLDING_RATE,
            &mut net_total,
            &mut tax_total,
            &mut withholding_total,
        );
        assert!(invalid_goods.is_err());
    }

    #[test]
    fn calcula_retencao_automatica_de_servicos_a_6_e_meio() {
        let base_servico = Decimal::from(200000); // 200.000 Kz de serviços
        let retencao = TaxAndDutyCalculator::calculate_withholding(
            base_servico,
            STANDARD_SERVICE_WITHHOLDING_RATE,
        );
        assert_eq!(retencao, Decimal::from(13000)); // 6.5% de 200.000 = 13.000 Kz
    }

    #[test]
    fn calcula_imposto_de_selo_com_taxa_escolhida_explicitamente() {
        let base = Decimal::from(100000);
        let stamp = resolve_stamp_duty("FT", true, Some(Decimal::new(125, 2)), None, base).unwrap();
        assert_eq!(stamp, Decimal::from(1250));
    }

    #[test]
    fn imposto_de_selo_nao_assume_taxa_e_rejeita_documento_inadequado() {
        let base = Decimal::from(100000);
        assert!(resolve_stamp_duty("FT", true, None, None, base).is_err());
        assert!(resolve_stamp_duty("FP", true, Some(Decimal::ONE), None, base).is_err());
        assert_eq!(
            resolve_stamp_duty("FP", false, None, None, base).unwrap(),
            Decimal::ZERO
        );
    }

    #[test]
    fn valida_obrigatoriedade_de_transporte_em_guia_de_transporte() {
        let transport_valido = crate::domain::value_objects::transport::TransportMovement {
            vehicle_registration: Some("LD-22-33-BB".into()),
            carrier_name: Some("Kudiba Logística".into()),
            carrier_nif: Some("5001234567".into()),
            load_address: Some("Armazém 1".into()),
            load_city: Some("Luanda".into()),
            load_country: Some("AO".into()),
            load_date_time: Some(chrono::Utc::now()),
            unload_address: Some("Supermercado Central".into()),
            unload_city: Some("Lobito".into()),
            unload_country: Some("AO".into()),
            unload_date_time: Some(chrono::Utc::now()),
        };

        assert!(transport_valido.validate_for_document_type("GT").is_ok());
        assert!(transport_valido.validate_for_document_type("GR").is_ok());

        let transport_sem_carga = crate::domain::value_objects::transport::TransportMovement {
            load_address: None,
            ..transport_valido.clone()
        };
        assert!(transport_sem_carga
            .validate_for_document_type("GT")
            .is_err());
    }

    #[test]
    fn rejeita_guia_de_transporte_com_linhas_de_servico() {
        let transport = crate::domain::value_objects::transport::TransportMovement {
            vehicle_registration: Some("LD-22-33-BB".into()),
            carrier_name: Some("Kudiba Logística".into()),
            carrier_nif: Some("5001234567".into()),
            load_address: Some("Armazém 1".into()),
            load_city: Some("Luanda".into()),
            load_country: Some("AO".into()),
            load_date_time: Some(chrono::Utc::now()),
            unload_address: Some("Supermercado Central".into()),
            unload_city: Some("Lobito".into()),
            unload_country: Some("AO".into()),
            unload_date_time: Some(chrono::Utc::now()),
        };

        let cmd = IssueInvoiceCommand {
            actor_user_id: None,
            tenant_id: Uuid::new_v4(),
            document_type: "GT".into(),
            series_code: "2026".into(),
            fiscal_year: 2026,
            customer_name: "Cliente Exemplo".into(),
            customer_address: Some("Rua 1".into()),
            customer_city: Some("Luanda".into()),
            customer_country: Some("AO".into()),
            customer_nif: None,
            source_document_number: None,
            payment_methods: vec!["Numerário".into()],
            payment_amounts: Vec::new(),
            withholding_total: None,
            apply_withholding: None,
            withholding_rate: None,
            stamp_duty_total: None,
            apply_stamp_duty: None,
            stamp_duty_rate: None,
            currency: "AOA".into(),
            is_contingency: false,
            key_version: "1".into(),
            transport: Some(transport),
            cash_session_id: None,
            lines: vec![InvoiceLineInput {
                product_code: "SERV01".into(),
                description: "Consultoria de Transporte".into(),
                quantity: Decimal::ONE,
                unit_price: Decimal::from(100),
                discount_amount: None,
                tax_rate: Decimal::from(14),
                tax_exemption_code: None,
                is_service: Some(true),
                service_type: None,
                subject_to_withholding: None,
                withholding_rate: None,
            }],
        };

        let result = validate_issue_command(&cmd);
        assert!(result.is_err());

        let cmd_bem = IssueInvoiceCommand {
            lines: vec![InvoiceLineInput {
                product_code: "PROD01".into(),
                description: "Cimento 50kg".into(),
                quantity: Decimal::ONE,
                unit_price: Decimal::from(100),
                discount_amount: None,
                tax_rate: Decimal::from(14),
                tax_exemption_code: None,
                is_service: Some(false),
                service_type: None,
                subject_to_withholding: None,
                withholding_rate: None,
            }],
            ..cmd
        };

        assert!(validate_issue_command(&cmd_bem).is_ok());
    }

    #[test]
    fn valida_alocacao_de_pagamento_misto() {
        use crate::application::dto::PaymentAmountInput;

        let mut cmd = IssueInvoiceCommand {
            actor_user_id: None,
            tenant_id: Uuid::new_v4(),
            document_type: "FR".into(),
            series_code: "2026A".into(),
            fiscal_year: 2026,
            customer_name: "Consumidor Final".into(),
            customer_address: None,
            customer_city: None,
            customer_country: None,
            customer_nif: None,
            source_document_number: None,
            payment_methods: vec!["NUMERARIO".into(), "MULTICAIXA".into()],
            payment_amounts: vec![
                PaymentAmountInput {
                    payment_method: "NUMERARIO".into(),
                    amount: Decimal::from(40),
                },
                PaymentAmountInput {
                    payment_method: "MULTICAIXA".into(),
                    amount: Decimal::from(60),
                },
            ],
            withholding_total: None,
            apply_withholding: None,
            withholding_rate: None,
            stamp_duty_total: None,
            apply_stamp_duty: None,
            stamp_duty_rate: None,
            currency: "AOA".into(),
            is_contingency: false,
            key_version: "1".into(),
            transport: None,
            cash_session_id: None,
            lines: Vec::new(),
        };

        assert!(validate_payment_allocations(&cmd, Decimal::from(100)).is_ok());
        cmd.payment_amounts[1].amount = Decimal::from(50);
        assert!(validate_payment_allocations(&cmd, Decimal::from(100)).is_err());
        cmd.payment_amounts[1].amount = Decimal::from(60);
        cmd.payment_amounts[1].payment_method = "TRANSFERENCIA".into();
        assert!(validate_payment_allocations(&cmd, Decimal::from(100)).is_err());
    }

    #[test]
    fn exige_alocacao_explicita_quando_ha_varios_meios_de_pagamento() {
        let mut cmd = IssueInvoiceCommand {
            actor_user_id: None,
            tenant_id: Uuid::new_v4(),
            document_type: "FR".into(),
            series_code: "2026A".into(),
            fiscal_year: 2026,
            customer_name: "Consumidor Final".into(),
            customer_address: None,
            customer_city: None,
            customer_country: None,
            customer_nif: None,
            source_document_number: None,
            payment_methods: vec![" efetivo ".into(), "MBWAY".into()],
            payment_amounts: Vec::new(),
            withholding_total: None,
            apply_withholding: None,
            withholding_rate: None,
            stamp_duty_total: None,
            apply_stamp_duty: None,
            stamp_duty_rate: None,
            currency: "AOA".into(),
            is_contingency: false,
            key_version: "1".into(),
            transport: None,
            cash_session_id: None,
            lines: Vec::new(),
        };

        let err = validate_payment_allocations(&cmd, Decimal::from(100)).unwrap_err();
        assert!(err.to_string().contains("paymentAmounts"));

        cmd.payment_methods = vec!["DINHEIRO".into()];
        assert!(validate_payment_allocations(&cmd, Decimal::from(100)).is_ok());

        cmd.document_type = "NC".into();
        cmd.payment_methods = vec!["DINHEIRO".into(), "MBWAY".into()];
        assert!(validate_payment_allocations(&cmd, Decimal::from(100)).is_ok());
    }

    #[test]
    fn alias_de_numerario_e_aceite_na_alocacao() {
        use crate::application::dto::PaymentAmountInput;

        let cmd = IssueInvoiceCommand {
            actor_user_id: None,
            tenant_id: Uuid::new_v4(),
            document_type: "FR".into(),
            series_code: "2026A".into(),
            fiscal_year: 2026,
            customer_name: "Consumidor Final".into(),
            customer_address: None,
            customer_city: None,
            customer_country: None,
            customer_nif: None,
            source_document_number: None,
            payment_methods: vec!["Numerário".into(), "MBWAY".into()],
            payment_amounts: vec![
                PaymentAmountInput {
                    payment_method: " CAIXA ".into(),
                    amount: Decimal::from(40),
                },
                PaymentAmountInput {
                    payment_method: "mbway".into(),
                    amount: Decimal::from(60),
                },
            ],
            withholding_total: None,
            apply_withholding: None,
            withholding_rate: None,
            stamp_duty_total: None,
            apply_stamp_duty: None,
            stamp_duty_rate: None,
            currency: "AOA".into(),
            is_contingency: false,
            key_version: "1".into(),
            transport: None,
            cash_session_id: None,
            lines: Vec::new(),
        };

        assert!(validate_payment_allocations(&cmd, Decimal::from(100)).is_ok());
    }

    #[test]
    fn contingencia_local_e_rejeitada_no_caso_de_uso() {
        let mut cmd = IssueInvoiceCommand {
            actor_user_id: None,
            tenant_id: Uuid::new_v4(),
            document_type: "FT".into(),
            series_code: "2026A".into(),
            fiscal_year: 2026,
            customer_name: "Cliente".into(),
            customer_address: Some("Rua 1".into()),
            customer_city: Some("Luanda".into()),
            customer_country: Some("AO".into()),
            customer_nif: None,
            source_document_number: None,
            payment_methods: vec!["A crédito".into()],
            payment_amounts: Vec::new(),
            withholding_total: None,
            apply_withholding: None,
            withholding_rate: None,
            stamp_duty_total: None,
            apply_stamp_duty: None,
            stamp_duty_rate: None,
            currency: "AOA".into(),
            lines: Vec::new(),
            is_contingency: true,
            key_version: "1".into(),
            transport: None,
            cash_session_id: None,
        };

        assert!(ensure_contingency_allowed(&cmd, false).is_err());
        assert!(ensure_contingency_allowed(&cmd, true).is_ok());
        cmd.is_contingency = false;
        assert!(ensure_contingency_allowed(&cmd, false).is_ok());
    }
}
