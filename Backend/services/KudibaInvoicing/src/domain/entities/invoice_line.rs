use rust_decimal::Decimal;
use serde::Serialize;
use uuid::Uuid;

use crate::domain::services::chained_hash::MoneyCalculator;

/// Linha de artigo imutável de um documento fiscal
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InvoiceLine {
    pub id: Uuid,
    pub invoice_id: Uuid,
    pub line_number: i32,
    pub product_code: String,
    pub description: String,
    #[serde(with = "rust_decimal::serde::float")]
    pub quantity: Decimal,
    #[serde(with = "rust_decimal::serde::float")]
    pub unit_price: Decimal,
    #[serde(with = "rust_decimal::serde::float")]
    pub discount_amount: Decimal,
    #[serde(with = "rust_decimal::serde::float")]
    pub tax_rate: Decimal,
    pub tax_exemption_code: Option<String>,
    #[serde(with = "rust_decimal::serde::float")]
    pub line_total: Decimal,
    pub is_service: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub service_type: Option<String>,
    pub subject_to_withholding: bool,
    #[serde(with = "rust_decimal::serde::float")]
    pub withholding_rate: Decimal,
    #[serde(with = "rust_decimal::serde::float")]
    pub withholding_amount: Decimal,
}

impl InvoiceLine {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        id: Uuid,
        invoice_id: Uuid,
        line_number: i32,
        product_code: String,
        description: String,
        quantity: Decimal,
        unit_price: Decimal,
        discount_amount: Decimal,
        tax_rate: Decimal,
        tax_exemption_code: Option<String>,
        line_total: Decimal,
    ) -> Self {
        Self {
            id,
            invoice_id,
            line_number,
            product_code,
            description,
            quantity,
            unit_price,
            discount_amount,
            tax_rate,
            tax_exemption_code,
            line_total,
            is_service: false,
            service_type: None,
            subject_to_withholding: false,
            withholding_rate: Decimal::ZERO,
            withholding_amount: Decimal::ZERO,
        }
    }

    pub fn with_service_withholding(
        mut self,
        is_service: bool,
        service_type: Option<String>,
        subject_to_withholding: bool,
        withholding_rate: Decimal,
        withholding_amount: Decimal,
    ) -> Self {
        self.is_service = is_service;
        self.service_type = service_type;
        self.subject_to_withholding = subject_to_withholding;
        self.withholding_rate = withholding_rate;
        self.withholding_amount = withholding_amount;
        self
    }

    /// Construtor de reidratação (mapeamento a partir de uma linha persistida)
    #[allow(clippy::too_many_arguments)]
    pub fn restore(
        id: Uuid,
        invoice_id: Uuid,
        line_number: i32,
        product_code: String,
        description: String,
        quantity: Decimal,
        unit_price: Decimal,
        discount_amount: Decimal,
        tax_rate: Decimal,
        tax_exemption_code: Option<String>,
        line_total: Decimal,
        is_service: bool,
        service_type: Option<String>,
        subject_to_withholding: bool,
        withholding_rate: Decimal,
        withholding_amount: Decimal,
    ) -> Self {
        Self {
            id,
            invoice_id,
            line_number,
            product_code,
            description,
            quantity,
            unit_price,
            discount_amount,
            tax_rate,
            tax_exemption_code,
            line_total,
            is_service,
            service_type,
            subject_to_withholding,
            withholding_rate,
            withholding_amount,
        }
    }

    /// Base tributável da linha após desconto (2 casas, away from zero).
    pub fn line_base(&self) -> Decimal {
        MoneyCalculator::round_currency(
            MoneyCalculator::line_base(self.quantity, self.unit_price) - self.discount_amount,
        )
    }

    /// Imposto da linha: `base × (taxa / 100)` (2 casas, away from zero)
    pub fn line_tax(&self) -> Decimal {
        MoneyCalculator::line_tax(self.line_base(), self.tax_rate)
    }
}
