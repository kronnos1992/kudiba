use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::domain::error::DomainError;

const DEFAULT_LIMIT: i64 = 15;
const MAX_LIMIT: i64 = 50;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CustomerSuggestionDto {
    pub customer_name: String,
    pub customer_nif: String,
    pub customer_address: Option<String>,
    pub customer_city: Option<String>,
    pub customer_country: Option<String>,
    pub invoices_count: i64,
    pub last_invoice_at: Option<DateTime<Utc>>,
}

pub fn normalize_limit(limit: Option<i64>) -> i64 {
    limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT)
}

pub fn fold_pt_accents(input: &str) -> String {
    input
        .trim()
        .to_lowercase()
        .chars()
        .map(|ch| match ch {
            'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            other => other,
        })
        .collect()
}

pub fn escape_like_pattern(input: &str) -> String {
    let mut escaped = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '\\' | '%' | '_' => {
                escaped.push('\\');
                escaped.push(ch);
            }
            _ => escaped.push(ch),
        }
    }
    escaped
}

pub struct SearchCustomersUseCase {
    pool: PgPool,
}

impl SearchCustomersUseCase {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn search(
        &self,
        tenant_id: Uuid,
        query: Option<&str>,
        limit: Option<i64>,
    ) -> Result<Vec<CustomerSuggestionDto>, DomainError> {
        let normalized_query = query.map(fold_pt_accents).unwrap_or_default();
        let escaped = escape_like_pattern(&normalized_query);
        let contains_pattern = format!("%{escaped}%");
        let prefix_pattern = format!("{escaped}%");
        let resolved_limit = normalize_limit(limit);

        let rows = sqlx::query(
            r#"
            WITH raw_docs AS (
                SELECT
                    BTRIM(customer_name) AS customer_name,
                    UPPER(BTRIM(customer_nif)) AS customer_nif,
                    NULLIF(BTRIM(COALESCE(customer_address, '')), '') AS customer_address,
                    NULLIF(BTRIM(COALESCE(customer_city, '')), '') AS customer_city,
                    NULLIF(BTRIM(COALESCE(customer_country, '')), '') AS customer_country,
                    issued_at AS doc_at,
                    1::INT AS source_priority
                FROM kudiba_core.invoices
                WHERE tenant_id = $1
                  AND BTRIM(customer_name) <> ''
                  AND LOWER(BTRIM(customer_name)) <> 'consumidor final'
                  AND BTRIM(COALESCE(customer_nif, '')) <> ''
                  AND LOWER(BTRIM(COALESCE(customer_nif, ''))) NOT IN ('consumidor final', '999999999')
                UNION ALL
                SELECT
                    BTRIM(customer_name) AS customer_name,
                    UPPER(BTRIM(customer_nif)) AS customer_nif,
                    NULLIF(BTRIM(COALESCE(customer_address, '')), '') AS customer_address,
                    NULLIF(BTRIM(COALESCE(customer_city, '')), '') AS customer_city,
                    NULLIF(BTRIM(COALESCE(customer_country, '')), '') AS customer_country,
                    created_at AS doc_at,
                    0::INT AS source_priority
                FROM kudiba_core.proformas
                WHERE tenant_id = $1
                  AND BTRIM(customer_name) <> ''
                  AND LOWER(BTRIM(customer_name)) <> 'consumidor final'
                  AND BTRIM(COALESCE(customer_nif, '')) <> ''
                  AND LOWER(BTRIM(COALESCE(customer_nif, ''))) NOT IN ('consumidor final', '999999999')
            ),
            grouped AS (
                SELECT
                    customer_nif,
                    (ARRAY_AGG(customer_name ORDER BY source_priority DESC, doc_at DESC))[1] AS customer_name,
                    (ARRAY_AGG(customer_address ORDER BY source_priority DESC, doc_at DESC) FILTER (WHERE customer_address IS NOT NULL))[1] AS customer_address,
                    (ARRAY_AGG(customer_city ORDER BY source_priority DESC, doc_at DESC) FILTER (WHERE customer_city IS NOT NULL))[1] AS customer_city,
                    (ARRAY_AGG(customer_country ORDER BY source_priority DESC, doc_at DESC) FILTER (WHERE customer_country IS NOT NULL))[1] AS customer_country,
                    COUNT(*)::BIGINT AS invoices_count,
                    MAX(doc_at) AS last_invoice_at
                FROM raw_docs
                GROUP BY customer_nif
            )
            SELECT
                customer_name,
                customer_nif,
                customer_address,
                customer_city,
                customer_country,
                invoices_count,
                last_invoice_at
            FROM grouped
            WHERE $2::TEXT = ''
               OR TRANSLATE(LOWER(customer_name), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn') LIKE $3 ESCAPE '\'
               OR LOWER(customer_nif) LIKE $3 ESCAPE '\'
            ORDER BY
                CASE
                    WHEN $2::TEXT <> ''
                     AND TRANSLATE(LOWER(customer_name), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn') LIKE $4 ESCAPE '\' THEN 0
                    WHEN $2::TEXT <> ''
                     AND LOWER(customer_nif) LIKE $4 ESCAPE '\' THEN 1
                    ELSE 2
                END,
                last_invoice_at DESC NULLS LAST,
                customer_name ASC
            LIMIT $5
            "#,
        )
        .bind(tenant_id)
        .bind(&normalized_query)
        .bind(&contains_pattern)
        .bind(&prefix_pattern)
        .bind(resolved_limit)
        .fetch_all(&self.pool)
        .await
        .map_err(|err| DomainError::Persistence(err.to_string()))?;

        Ok(rows
            .into_iter()
            .map(|row| CustomerSuggestionDto {
                customer_name: row.get("customer_name"),
                customer_nif: row.get("customer_nif"),
                customer_address: row.get("customer_address"),
                customer_city: row.get("customer_city"),
                customer_country: row.get("customer_country"),
                invoices_count: row.get("invoices_count"),
                last_invoice_at: row.get("last_invoice_at"),
            })
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::{escape_like_pattern, fold_pt_accents, normalize_limit};

    #[test]
    fn fold_pt_accents_normalizes_portuguese_diacritics_and_case() {
        assert_eq!(
            fold_pt_accents("  João & Construção  "),
            "joao & construcao"
        );
        assert_eq!(
            fold_pt_accents("ÁGUA ÉVORA ÓPTICA ÚNICA"),
            "agua evora optica unica"
        );
    }

    #[test]
    fn escape_like_pattern_escapes_wildcards_and_backslash() {
        assert_eq!(escape_like_pattern(r"100%_a\b"), r"100\%\_a\\b");
        assert_eq!(escape_like_pattern("sonangol"), "sonangol");
    }

    #[test]
    fn normalize_limit_enforces_bounds() {
        assert_eq!(normalize_limit(None), 15);
        assert_eq!(normalize_limit(Some(0)), 1);
        assert_eq!(normalize_limit(Some(-5)), 1);
        assert_eq!(normalize_limit(Some(25)), 25);
        assert_eq!(normalize_limit(Some(500)), 50);
    }
}
