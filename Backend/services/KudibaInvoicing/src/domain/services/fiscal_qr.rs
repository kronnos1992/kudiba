//! Gerador de Código QR Fiscal em Conformidade com a AGT de Angola
//!
//! Conforme as directrizes da Administração Geral Tributária (AGT) e o
//! Decreto Presidencial n.º 71/25, as faturas e documentos equivalentes
//! devem conter uma representação bidimensional (QR Code) contendo os dados
//! essenciais do documento para validação tributária por agentes e consumidores.

use qrcode::{Color, EcLevel, QrCode};

use crate::domain::entities::invoice::Invoice;
use crate::domain::error::DomainError;

pub const DEFAULT_AGT_QR_BASE_URL: &str =
    "https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe";

pub struct AgtQrCodeService;

fn encode_qr_query_value(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~' | b'/') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{:02X}", byte));
        }
    }
    out
}

impl AgtQrCodeService {
    pub fn build_payload(invoice: &Invoice, _software_cert: &str) -> String {
        let base_url = std::env::var("AGT_QR_BASE_URL")
            .ok()
            .map(|v| v.trim().trim_end_matches('/').to_string())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| DEFAULT_AGT_QR_BASE_URL.to_string());
        Self::build_verification_url(invoice, &base_url)
    }

    pub fn build_verification_url(invoice: &Invoice, base_url: &str) -> String {
        let issuer_nif = invoice
            .issuer_nif
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("999999999");
        let doc_number = invoice.document_number.trim();
        let emissor = encode_qr_query_value(issuer_nif);
        let document = encode_qr_query_value(doc_number);
        let base = base_url.trim().trim_end_matches('/');
        format!("{base}?emissor={emissor}&document={document}")
    }

    /// Gera a matriz bidimensional de módulos (true = preto, false = branco)
    pub fn generate_matrix(payload: &str) -> Result<Vec<Vec<bool>>, DomainError> {
        let code = QrCode::with_error_correction_level(payload.as_bytes(), EcLevel::H)
            .or_else(|_| QrCode::new(payload.as_bytes()))
            .map_err(|err| DomainError::invalid(format!("Falha ao compilar QR Code: {err}")))?;

        let width = code.width();
        let colors = code.to_colors();

        let mut matrix = Vec::with_capacity(width);
        for y in 0..width {
            let mut row = Vec::with_capacity(width);
            for x in 0..width {
                let is_dark = colors[y * width + x] == Color::Dark;
                row.push(is_dark);
            }
            matrix.push(row);
        }

        Ok(matrix)
    }

    pub fn use_agt_badge() -> bool {
        !std::env::var("AGT_QR_BADGE")
            .ok()
            .is_some_and(|v| v.trim().eq_ignore_ascii_case("KUDIBA"))
    }

    /// Renderiza uma representação vetorial SVG do QR Code
    pub fn generate_svg(payload: &str, module_size_px: u32) -> Result<String, DomainError> {
        let matrix = Self::generate_matrix(payload)?;
        let width = matrix.len();
        let quiet_zone = 2; // Margem de segurança de 2 módulos
        let total_modules = width + quiet_zone * 2;
        let total_size = total_modules as u32 * module_size_px;

        let mut svg = format!(
            r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {total_size} {total_size}" width="{total_size}" height="{total_size}">"##,
        );
        svg.push_str(r##"<rect width="100%" height="100%" fill="#FFFFFF"/>"##);

        for (y, row) in matrix.iter().enumerate() {
            for (x, &is_dark) in row.iter().enumerate() {
                if is_dark {
                    let px = (x + quiet_zone) as u32 * module_size_px;
                    let py = (y + quiet_zone) as u32 * module_size_px;
                    svg.push_str(&format!(
                        r##"<rect x="{px}" y="{py}" width="{module_size_px}" height="{module_size_px}" fill="#000000"/>"##
                    ));
                }
            }
        }

        let center = total_size as f64 / 2.0;
        let quiet_size = total_size as f64 * 0.24;
        let badge_size = total_size as f64 * 0.20;
        let quiet_radius = quiet_size * 0.22;
        let badge_radius = badge_size * 0.20;
        let font_size = badge_size * 0.65;
        let quiet_origin = center - quiet_size / 2.0;
        let badge_origin = center - badge_size / 2.0;

        svg.push_str(&format!(
            r##"<rect x="{quiet_origin:.2}" y="{quiet_origin:.2}" width="{quiet_size:.2}" height="{quiet_size:.2}" rx="{quiet_radius:.2}" fill="#FFFFFF"/>"##
        ));
        if Self::use_agt_badge() {
            let agt_font = badge_size * 0.42;
            svg.push_str(&format!(
                r##"<rect x="{badge_origin:.2}" y="{badge_origin:.2}" width="{badge_size:.2}" height="{badge_size:.2}" rx="{badge_radius:.2}" fill="#FFFFFF" stroke="#003399" stroke-width="{:.2}"/>"##,
                (badge_size * 0.06).max(1.2)
            ));
            svg.push_str(&format!(
                r##"<text x="{center:.2}" y="{center:.2}" font-family="'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" font-weight="900" font-size="{agt_font:.2}" text-anchor="middle" dominant-baseline="central" fill="#003399">AGT</text>"##
            ));
        } else {
            svg.push_str(&format!(
                r##"<rect x="{badge_origin:.2}" y="{badge_origin:.2}" width="{badge_size:.2}" height="{badge_size:.2}" rx="{badge_radius:.2}" fill="#020617" stroke="#10B981" stroke-width="{:.2}"/>"##,
                (badge_size * 0.05).max(1.0)
            ));
            svg.push_str(&format!(
                r##"<text x="{center:.2}" y="{center:.2}" font-family="'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" font-weight="900" font-size="{font_size:.2}" text-anchor="middle" dominant-baseline="central" fill="#FCD34D">K</text>"##
            ));
        }

        svg.push_str("</svg>");
        Ok(svg)
    }

    /// Renderiza o QR Code em caracteres ASCII/Unicode compactos
    /// Ideal para talões térmicos (80mm) ou saída de consola
    pub fn generate_ascii(payload: &str) -> Result<String, DomainError> {
        let code = QrCode::new(payload.as_bytes())
            .map_err(|err| DomainError::invalid(format!("Falha ao gerar QR Code ASCII: {err}")))?;

        // Rendezação usando blocos unicode compactos
        Ok(code
            .render::<char>()
            .quiet_zone(true)
            .module_dimensions(2, 1)
            .build())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;
    use chrono::Utc;
    use rust_decimal::Decimal;
    use uuid::Uuid;

    fn sample_invoice() -> Invoice {
        Invoice {
            id: Uuid::new_v4(),
            tenant_id: Uuid::new_v4(),
            issuer_nif: Some("5412345678".to_string()),
            issuer_address: Some("Rua Direita de Luanda, 100".to_string()),
            issuer_city: Some("Luanda".to_string()),
            issuer_country: Some("AO".to_string()),
            series_id: Uuid::new_v4(),
            document_number: "FT KUD26/000042".to_string(),
            sequence_number: 42,
            document_type: "FT".to_string(),
            customer_name: "Empresa Cliente Lda".to_string(),
            customer_nif: "5498765432".to_string(),
            customer_address: Some("Talatona".to_string()),
            customer_city: Some("Luanda".to_string()),
            customer_country: Some("AO".to_string()),
            source_document_number: None,
            payment_methods: vec!["TRANSFERENCIA".to_string()],
            currency: "AOA".to_string(),
            net_total: Decimal::new(10000000, 2),
            tax_total: Decimal::new(1400000, 2),
            gross_total: Decimal::new(11400000, 2),
            withholding_total: Decimal::new(650000, 2),
            stamp_duty_total: Decimal::new(100000, 2),
            amount_due: Decimal::new(10850000, 2),
            hash_sha256: "abcdef1234567890abcdef1234567890".to_string(),
            signature_rsa_base64: "a8b2c3d4...".to_string(),
            validation_chars: "a8b2".to_string(),
            key_version: "1".to_string(),
            is_contingency: false,
            tax_regime_code: "GERAL".to_string(),
            issued_at: Utc.with_ymd_and_hms(2026, 10, 7, 14, 30, 0).unwrap(),
            system_entry_date: Utc.with_ymd_and_hms(2026, 10, 7, 14, 30, 0).unwrap(),
            created_at: Utc.with_ymd_and_hms(2026, 10, 7, 14, 30, 0).unwrap(),
            lines: vec![],
            transport: None,
            cash_session_id: None,
        }
    }

    #[test]
    fn constroi_url_oficial_verificacao_agt() {
        let mut invoice = sample_invoice();
        invoice.issuer_nif = Some("000149233HO017".to_string());
        invoice.document_number = "FT FT1726S34371N/18".to_string();

        let payload = AgtQrCodeService::build_verification_url(&invoice, DEFAULT_AGT_QR_BASE_URL);

        assert_eq!(
            payload,
            "https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=000149233HO017&document=FT%20FT1726S34371N/18"
        );
    }

    #[test]
    fn codifica_espacos_e_usa_nif_padrao_quando_ausente() {
        let mut invoice = sample_invoice();
        invoice.issuer_nif = None;
        invoice.document_number = "FT FT7826S14547N/000008".to_string();

        let payload = AgtQrCodeService::build_verification_url(&invoice, DEFAULT_AGT_QR_BASE_URL);
        assert_eq!(
            payload,
            "https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=999999999&document=FT%20FT7826S14547N/000008"
        );
    }

    #[test]
    fn gera_matriz_svg_e_ascii_validos() {
        let invoice = sample_invoice();
        let payload = AgtQrCodeService::build_payload(&invoice, "999/AGT/2026");

        let matrix = AgtQrCodeService::generate_matrix(&payload).expect("matriz QR");
        assert!(!matrix.is_empty());
        assert_eq!(matrix.len(), matrix[0].len());

        let svg = AgtQrCodeService::generate_svg(&payload, 4).expect("SVG QR");
        assert!(svg.starts_with("<svg"));
        assert!(svg.ends_with("</svg>"));

        let ascii = AgtQrCodeService::generate_ascii(&payload).expect("ASCII QR");
        assert!(!ascii.is_empty());
    }
}
