use std::env;
use std::str::FromStr;
use std::time::Duration;

use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use sqlx::PgPool;
use uuid::Uuid;

tokio::task_local! {
    pub static TENANT_CONTEXT: Option<Uuid>;
}

pub fn current_tenant() -> Option<Uuid> {
    TENANT_CONTEXT.try_with(|tenant| *tenant).ok().flatten()
}

pub async fn with_tenant_context<F>(tenant: Option<Uuid>, future: F) -> F::Output
where
    F: std::future::Future,
{
    TENANT_CONTEXT.scope(tenant, future).await
}

async fn set_tenant_on_connection(
    conn: &mut sqlx::PgConnection,
    tenant: Option<Uuid>,
) -> Result<(), sqlx::Error> {
    let value = tenant.map(|id| id.to_string()).unwrap_or_default();
    sqlx::query("SELECT set_config('app.current_tenant', $1, false)")
        .bind(value)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

fn with_tenant_hooks(options: PgPoolOptions) -> PgPoolOptions {
    options
        .after_connect(|conn, _meta| {
            Box::pin(async move { set_tenant_on_connection(conn, current_tenant()).await })
        })
        .before_acquire(|conn, _meta| {
            Box::pin(async move {
                set_tenant_on_connection(conn, current_tenant()).await?;
                Ok(true)
            })
        })
}

/// Configuração do Motor Fiscal carregada do ambiente
#[derive(Debug, Clone)]
pub struct Config {
    /// Porta do servidor REST interno (reverse proxy do Gateway)
    pub http_port: u16,
    /// Porta do servidor gRPC (`kudiba.fiscal.v1`)
    pub grpc_port: u16,
    /// Ligação ao PostgreSQL 16+ (URL ou keyword ADO)
    pub database_url: String,
    /// Ligação opcional a réplica de leitura do PostgreSQL (DATABASE_READ_URL)
    pub database_read_url: Option<String>,
    /// Dimensão do pool de ligações
    pub db_max_connections: u32,
    /// Versão da chave privada RSA registada na AGT
    pub agt_key_version: String,
    /// Número de validação atribuído pela AGT ao software; vazio até aprovação
    pub agt_software_cert: String,
    /// Caminho opcional do ficheiro PEM da chave privada RSA da AGT
    pub agt_private_key_path: Option<String>,
    /// Conteúdo PEM direto da chave privada RSA da AGT (opcional)
    pub agt_private_key_pem: Option<String>,
    pub agt_software_private_key_path: Option<String>,
    pub agt_software_private_key_pem: Option<String>,
    pub agt_key_encryption_key: Option<String>,
    pub agt_product_id: String,
    pub agt_product_version: String,
    pub agt_worker_poll_interval_secs: u64,
    pub agt_worker_batch_size: i64,
    /// URL base do webservice de Facturação Electrónica da AGT
    pub agt_platform_url: String,
    pub agt_callback_token: Option<String>,
    /// Intervalo de polling da transactional outbox (em milissegundos)
    pub outbox_poll_interval_ms: u64,
    /// Dimensão máxima do lote de eventos a despachar por ciclo
    pub outbox_batch_size: i64,
    /// URL opcional de ligação ao RabbitMQ (ex: amqp://guest:guest@localhost:5672)
    pub rabbitmq_url: Option<String>,
    /// Lista opcional de brokers Kafka / Redpanda (ex: localhost:9092)
    pub kafka_brokers: Option<String>,
    /// Ambiente de execução (development, staging, production)
    pub environment: String,
    /// Versão do serviço exposta nos endpoints de metadados
    pub service_version: &'static str,
    /// Segredo partilhado para validação da assinatura perimétrica do Gateway
    pub internal_gateway_secret: String,
    /// Segredo dedicado para chamadas internas serviço-a-serviço (S2S / gRPC)
    pub internal_s2s_secret: String,
    /// Se ativado, rejeita requisições sem assinatura perimétrica válida do Gateway
    pub enforce_gateway_signature: bool,
    /// CONTINGENCY_LOCAL só pode ser ativado após parecer jurídico AGT e seed assinado
    pub allow_local_contingency: bool,
    /// URL base do serviço de Tesouraria (para validação de sessões de caixa do POS)
    pub treasury_service_url: Option<String>,
    /// URL base do serviço de Inventário (para validação prévia de stock e catálogo)
    pub inventory_service_url: Option<String>,
}

impl Config {
    pub fn from_env() -> Self {
        dotenvy::dotenv().ok();

        let environment = env::var("ENVIRONMENT")
            .or_else(|_| env::var("APP_ENV"))
            .unwrap_or_else(|_| "development".to_string())
            .to_lowercase();

        Self {
            http_port: read_port("PORT", 9090),
            grpc_port: read_port("GRPC_PORT", 9091),
            database_url: env::var("DATABASE_URL").unwrap_or_else(|_| {
                "postgres://kudiba:kudiba_secret_pass@localhost:5432/kudiba_invoicing".to_string()
            }),
            database_read_url: env::var("DATABASE_READ_URL")
                .ok()
                .filter(|s| !s.trim().is_empty()),
            db_max_connections: env::var("DB_MAX_CONNECTIONS")
                .ok()
                .and_then(|value| value.parse::<u32>().ok())
                .unwrap_or(20),
            agt_key_version: env::var("AGT_KEY_VERSION").unwrap_or_else(|_| "1".to_string()),
            agt_software_cert: env::var("AGT_SOFTWARE_CERT")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "FE/528/AGT/2026".to_string()),
            agt_private_key_path: env::var("AGT_RSA_PRIVATE_KEY_PATH")
                .ok()
                .filter(|s| !s.trim().is_empty()),
            agt_private_key_pem: env::var("AGT_RSA_PRIVATE_KEY_PEM")
                .ok()
                .filter(|s| !s.trim().is_empty()),
            agt_software_private_key_path: env::var("AGT_SOFTWARE_PRIVATE_KEY_PATH")
                .ok()
                .filter(|s| !s.trim().is_empty()),
            agt_software_private_key_pem: env::var("AGT_SOFTWARE_PRIVATE_KEY_PEM")
                .ok()
                .filter(|s| !s.trim().is_empty()),
            agt_key_encryption_key: env::var("AGT_KEY_ENCRYPTION_KEY")
                .ok()
                .filter(|s| !s.trim().is_empty()),
            agt_product_id: env::var("AGT_PRODUCT_ID")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Kudiba ERP".to_string()),
            agt_product_version: env::var("AGT_PRODUCT_VERSION")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "v1.0".to_string()),
            agt_worker_poll_interval_secs: env::var("AGT_WORKER_POLL_INTERVAL_SECS")
                .ok()
                .and_then(|v| v.parse::<u64>().ok())
                .filter(|&v| v > 0)
                .unwrap_or(30),
            agt_worker_batch_size: env::var("AGT_WORKER_BATCH_SIZE")
                .ok()
                .and_then(|v| v.parse::<i64>().ok())
                .filter(|&v| v > 0)
                .unwrap_or(20),
            agt_platform_url: env::var("AGT_PLATFORM_URL")
                .unwrap_or_else(|_| "https://sifphml.minfin.gov.ao/sigt/fe/v1".to_string()),
            agt_callback_token: env::var("AGT_CALLBACK_TOKEN")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            outbox_poll_interval_ms: env::var("OUTBOX_POLL_INTERVAL_MS")
                .ok()
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(1000),
            outbox_batch_size: env::var("OUTBOX_BATCH_SIZE")
                .ok()
                .and_then(|v| v.parse::<i64>().ok())
                .unwrap_or(50),
            rabbitmq_url: env::var("RABBITMQ_URL")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .or_else(|| {
                    if environment == "development" || environment == "dev" {
                        Some("amqp://kudiba:kudiba_rabbit_pass@127.0.0.1:5672/%2f".to_string())
                    } else {
                        None
                    }
                }),
            kafka_brokers: env::var("KAFKA_BROKERS")
                .ok()
                .filter(|s| !s.trim().is_empty()),
            environment: environment.clone(),
            service_version: env!("CARGO_PKG_VERSION"),
            internal_gateway_secret: read_internal_gateway_secret(&environment),
            internal_s2s_secret: read_internal_s2s_secret(&environment),
            enforce_gateway_signature: read_enforce_gateway_signature(&environment),
            allow_local_contingency: env::var("ALLOW_LOCAL_CONTINGENCY")
                .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
                .unwrap_or(false),
            treasury_service_url: env::var("TREASURY_SERVICE_URL")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .or_else(|| {
                    if environment == "development" || environment == "dev" {
                        Some("http://127.0.0.1:8084".to_string())
                    } else {
                        None
                    }
                }),
            inventory_service_url: env::var("INVENTORY_SERVICE_URL")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .or_else(|| {
                    if environment == "development" || environment == "dev" {
                        Some("http://127.0.0.1:8083".to_string())
                    } else {
                        None
                    }
                }),
        }
    }

    /// Devolve se o ambiente configurado é estritamente produção
    pub fn is_production(&self) -> bool {
        self.environment == "production" || self.environment == "prod"
    }

    /// Pool de ligações ACID para o motor fiscal (operações de escrita)
    pub fn connect_pool(&self) -> Result<PgPool, sqlx::Error> {
        let options = parse_connect_options(&self.database_url)?;

        let pool = with_tenant_hooks(
            PgPoolOptions::new()
                .max_connections(self.db_max_connections)
                .acquire_timeout(Duration::from_secs(10))
                .idle_timeout(Duration::from_secs(600))
                .max_lifetime(Duration::from_secs(1800)),
        )
        .connect_lazy_with(options);

        Ok(pool)
    }

    /// Pool de ligações para leitura (read-replica com fallback automático para a base primária)
    pub fn connect_read_pool(&self) -> Result<PgPool, sqlx::Error> {
        let read_url = self
            .database_read_url
            .as_deref()
            .unwrap_or(&self.database_url);
        let options = parse_connect_options(read_url)?;

        let pool = with_tenant_hooks(
            PgPoolOptions::new()
                .max_connections(self.db_max_connections)
                .acquire_timeout(Duration::from_secs(10))
                .idle_timeout(Duration::from_secs(600))
                .max_lifetime(Duration::from_secs(1800)),
        )
        .connect_lazy_with(options);

        Ok(pool)
    }
}

const DEVELOPMENT_INTERNAL_GATEWAY_SECRET: &str =
    "kudiba_internal_gateway_secret_development_key_change_in_production_2026";

fn read_internal_gateway_secret(environment: &str) -> String {
    let secret = env::var("INTERNAL_GATEWAY_SECRET")
        .unwrap_or_else(|_| DEVELOPMENT_INTERNAL_GATEWAY_SECRET.to_string());
    let is_production =
        environment.eq_ignore_ascii_case("production") || environment.eq_ignore_ascii_case("prod");
    if (is_production || read_enforce_gateway_signature(environment))
        && (secret == DEVELOPMENT_INTERNAL_GATEWAY_SECRET || secret.len() < 32)
    {
        panic!("INTERNAL_GATEWAY_SECRET must be an explicit, non-default secret when signature enforcement is on or in production.");
    }
    secret
}

fn read_internal_s2s_secret(environment: &str) -> String {
    let fallback = read_internal_gateway_secret(environment);
    let secret = env::var("INTERNAL_S2S_SECRET")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or(fallback);
    let is_production =
        environment.eq_ignore_ascii_case("production") || environment.eq_ignore_ascii_case("prod");
    if (is_production || read_enforce_gateway_signature(environment))
        && (secret == DEVELOPMENT_INTERNAL_GATEWAY_SECRET || secret.len() < 32)
    {
        panic!("INTERNAL_S2S_SECRET must be an explicit, non-default secret of at least 32 bytes when signature enforcement is on or in production.");
    }
    secret
}

fn read_enforce_gateway_signature(environment: &str) -> bool {
    let is_production =
        environment.eq_ignore_ascii_case("production") || environment.eq_ignore_ascii_case("prod");
    let enforced = env::var("ENFORCE_GATEWAY_SIGNATURE")
        .map(|value| value == "1" || value.eq_ignore_ascii_case("true"))
        .unwrap_or(is_production);
    if is_production && !enforced {
        panic!("ENFORCE_GATEWAY_SIGNATURE cannot be disabled in production.");
    }
    enforced
}

fn read_port(variable: &str, default: u16) -> u16 {
    env::var(variable)
        .ok()
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(default)
}

/// Constrói as opções de ligação aceitando os dois formatos em uso na plataforma:
/// URL (`postgres://utilizador:senha@host:5432/base`) e keyword ADO
/// (`Host=postgres;Port=5432;Database=kudiba_erp;Username=kudiba;Password=...`).
fn parse_connect_options(raw: &str) -> Result<PgConnectOptions, sqlx::Error> {
    if raw.contains("://") {
        return PgConnectOptions::from_str(raw);
    }

    let mut options = PgConnectOptions::new();
    let mut any = false;

    for pair in raw
        .split([';', '\n'])
        .flat_map(|chunk| chunk.split_whitespace())
    {
        let Some((key, value)) = pair.split_once('=') else {
            continue;
        };

        let key = key.trim().to_lowercase();
        let value = value.trim();

        match key.as_str() {
            "host" | "server" => {
                options = options.host(value);
                any = true;
            }
            "port" => {
                if let Ok(port) = value.parse::<u16>() {
                    options = options.port(port);
                    any = true;
                }
            }
            "database" | "db" => {
                options = options.database(value);
                any = true;
            }
            "username" | "user" | "uid" => {
                options = options.username(value);
                any = true;
            }
            "password" | "pwd" => {
                options = options.password(value);
                any = true;
            }
            _ => {}
        }
    }

    if any {
        Ok(options)
    } else {
        PgConnectOptions::from_str(raw)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interpreta_ligacao_em_formato_ado() {
        let options = parse_connect_options(
            "Host=postgres;Port=5433;Database=kudiba;Username=kudiba;Password=segredo",
        )
        .unwrap();

        assert_eq!(options.get_host(), "postgres");
        assert_eq!(options.get_port(), 5433);
        assert_eq!(options.get_database(), Some("kudiba"));
    }

    #[test]
    fn interpreta_ligacao_em_formato_url() {
        let options =
            parse_connect_options("postgres://kudiba:segredo@localhost:5432/kudiba_erp").unwrap();

        assert_eq!(options.get_host(), "localhost");
        assert_eq!(options.get_database(), Some("kudiba_erp"));
    }
}
