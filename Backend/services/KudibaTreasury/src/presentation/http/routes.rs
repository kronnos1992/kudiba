use axum::{
    body::{to_bytes, Body},
    extract::{Path, Query, Request, State},
    http::{HeaderMap, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use uuid::Uuid;

use crate::application::dto::{
    BankAccountResponse, BankStatementLineResponse, BankStatementResponse, CashMovementResponse,
    CashRegisterResponse, CashSessionResponse, CashTransferResponse, CloseCashSessionRequest,
    ClosePosSessionRequest, CreateBankAccountRequest, CreateBankStatementLineRequest,
    CreateBankStatementRequest, CreateCashRegisterRequest, CreateCashTransferRequest,
    CreatePayableRequest, InvoicePayableResponse, InvoiceReceivableResponse,
    IssueTreasuryReceiptRequest, OpenCashSessionRequest, OpenPosSessionRequest,
    PayableSettlementResponse, PosSessionResponse, ReconcileLineRequest, RecordCashMovementRequest,
    SessionReportResponse, SettlePayableRequest, TreasuryReceiptResponse,
};
use crate::domain::error::DomainError;
use crate::pos_hardware::{
    BootstrapRequest, BootstrapResponse, CreateTerminalRequest, PairingStatusResponse,
    PairingTokenResponse, PosHardwareError, PosTerminalListResponse, PosTerminalResponse,
    RevokeTerminalResponse, SeedResponse,
};
use crate::state::AppState;

#[derive(Debug, Serialize)]
pub struct ProblemDetail {
    pub r#type: String,
    pub title: String,
    pub status: u16,
    pub detail: String,
    pub error_code: String,
}

impl ProblemDetail {
    pub fn new(status: StatusCode, title: &str, detail: &str, error_code: &str) -> Self {
        Self {
            r#type: format!(
                "https://api.kudiba.ao/errors/{}",
                error_code.to_lowercase().replace('_', "-")
            ),
            title: title.to_string(),
            status: status.as_u16(),
            detail: detail.to_string(),
            error_code: error_code.to_string(),
        }
    }
}

const MAX_SIGNATURE_BODY_BYTES: usize = 10 * 1024 * 1024;

pub async fn gateway_signature_middleware(
    State(state): State<AppState>,
    request: Request,
    next: Next,
) -> Response {
    let path = request.uri().path().to_string();
    if !state.config.enforce_gateway_signature || matches!(path.as_str(), "/health" | "/ready") {
        return next.run(request).await;
    }

    let query = request.uri().query().unwrap_or("").to_string();
    let (parts, body) = request.into_parts();
    let body_bytes = match to_bytes(body, MAX_SIGNATURE_BODY_BYTES).await {
        Ok(bytes) => bytes,
        Err(_) => {
            return (
                StatusCode::PAYLOAD_TOO_LARGE,
                Json(ProblemDetail::new(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "Payload Excessivo",
                    "O corpo da requisição excede o limite permitido para validação da assinatura.",
                    "REQUEST_BODY_LIMIT_EXCEEDED",
                )),
            )
                .into_response();
        }
    };

    if let Err(error) = verify_internal_signature(
        &parts.headers,
        &state.config.internal_gateway_secret,
        parts.method.as_str(),
        &path,
        &query,
        &body_bytes,
    ) {
        return error.into_response();
    }

    next.run(Request::from_parts(parts, Body::from(body_bytes)))
        .await
}

pub fn map_domain_error(err: DomainError) -> (StatusCode, Json<ProblemDetail>) {
    match err {
        DomainError::NotFound(msg) => (
            StatusCode::NOT_FOUND,
            Json(ProblemDetail::new(
                StatusCode::NOT_FOUND,
                "Registo Não Encontrado",
                &msg,
                "NOT_FOUND",
            )),
        ),
        DomainError::AlreadyExists(msg) => (
            StatusCode::CONFLICT,
            Json(ProblemDetail::new(
                StatusCode::CONFLICT,
                "Registo Já Existente",
                &msg,
                "ALREADY_EXISTS",
            )),
        ),
        DomainError::ValidationError(msg) => (
            StatusCode::BAD_REQUEST,
            Json(ProblemDetail::new(
                StatusCode::BAD_REQUEST,
                "Dados Inválidos",
                &msg,
                "VALIDATION_ERROR",
            )),
        ),
        DomainError::InvalidSessionState(msg) => (
            StatusCode::CONFLICT,
            Json(ProblemDetail::new(
                StatusCode::CONFLICT,
                "Estado de Sessão Inválido",
                &msg,
                "INVALID_SESSION_STATE",
            )),
        ),
        DomainError::InsufficientFunds(msg) => (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(ProblemDetail::new(
                StatusCode::UNPROCESSABLE_ENTITY,
                "Saldo Insuficiente",
                &msg,
                "INSUFFICIENT_FUNDS",
            )),
        ),
        DomainError::DatabaseError(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ProblemDetail::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Erro de Base de Dados",
                &err,
                "DATABASE_ERROR",
            )),
        ),
    }
}

fn map_pos_hardware_error(err: PosHardwareError) -> (StatusCode, Json<ProblemDetail>) {
    match err {
        PosHardwareError::Domain(err) => map_domain_error(err),
        PosHardwareError::InvalidToken | PosHardwareError::ExpiredToken => (
            StatusCode::UNAUTHORIZED,
            Json(ProblemDetail::new(
                StatusCode::UNAUTHORIZED,
                "Token de Emparelhamento Inválido",
                "O token de emparelhamento é inválido ou expirou.",
                "POS_PAIRING_TOKEN_INVALID",
            )),
        ),
        PosHardwareError::Locked => (
            StatusCode::LOCKED,
            Json(ProblemDetail::new(
                StatusCode::LOCKED,
                "Emparelhamento Bloqueado",
                "O token de emparelhamento atingiu o limite de tentativas.",
                "POS_PAIRING_LOCKED",
            )),
        ),
        PosHardwareError::AlreadyConsumed => (
            StatusCode::CONFLICT,
            Json(ProblemDetail::new(
                StatusCode::CONFLICT,
                "Token Já Consumido",
                "O token de emparelhamento já foi utilizado.",
                "POS_PAIRING_TOKEN_CONSUMED",
            )),
        ),
    }
}

pub fn extract_tenant_id(headers: &HeaderMap) -> Result<Uuid, (StatusCode, Json<ProblemDetail>)> {
    let raw = headers
        .get("X-Resolved-Tenant-ID")
        .or_else(|| headers.get("X-Tenant-ID"))
        .or_else(|| headers.get("x-tenant-id"))
        .and_then(|h| h.to_str().ok());

    match raw.and_then(|s| Uuid::parse_str(s).ok()) {
        Some(id) => Ok(id),
        None => Err((
            StatusCode::UNAUTHORIZED,
            Json(ProblemDetail::new(
                StatusCode::UNAUTHORIZED,
                "Tenant Não Identificado",
                "O cabeçalho X-Resolved-Tenant-ID ou X-Tenant-ID é obrigatório e deve ser um UUID válido.",
                "TENANT_HEADER_MISSING",
            )),
        )),
    }
}

pub fn extract_user_id(headers: &HeaderMap) -> Result<String, (StatusCode, Json<ProblemDetail>)> {
    let raw = headers
        .get("X-Resolved-User-ID")
        .or_else(|| headers.get("x-resolved-user-id"))
        .and_then(|h| h.to_str().ok());

    match raw.map(str::trim).filter(|s| !s.is_empty()) {
        Some(id) => Ok(id.to_string()),
        None => Err((
            StatusCode::UNAUTHORIZED,
            Json(ProblemDetail::new(
                StatusCode::UNAUTHORIZED,
                "Utilizador Não Identificado",
                "O cabeçalho X-Resolved-User-ID é obrigatório.",
                "USER_HEADER_MISSING",
            )),
        )),
    }
}

fn is_admin_user(headers: &HeaderMap) -> bool {
    headers
        .get("X-Resolved-Roles")
        .and_then(|h| h.to_str().ok())
        .map(|raw| {
            raw.split(',')
                .map(|role| role.trim().to_uppercase())
                .any(|role| matches!(role.as_str(), "ADMIN" | "SYSADMIN" | "SUPER_ADMIN"))
        })
        .unwrap_or(false)
}

fn extract_branch_id(headers: &HeaderMap) -> Result<Uuid, (StatusCode, Json<ProblemDetail>)> {
    let branch_id = headers
        .get("X-Resolved-Branch-ID")
        .and_then(|h| h.to_str().ok())
        .and_then(|raw| Uuid::parse_str(raw).ok());

    branch_id.ok_or_else(|| {
        (
            StatusCode::FORBIDDEN,
            Json(ProblemDetail::new(
                StatusCode::FORBIDDEN,
                "Filial Não Identificada",
                "O operador precisa de ter uma filial atribuída na sua sessão para aceder aos caixas.",
                "BRANCH_SCOPE_REQUIRED",
            )),
        )
    })
}

fn branch_access_denied() -> (StatusCode, Json<ProblemDetail>) {
    (
        StatusCode::FORBIDDEN,
        Json(ProblemDetail::new(
            StatusCode::FORBIDDEN,
            "Acesso ao Caixa Negado",
            "Só é possível aceder a caixas da filial atribuída ao utilizador.",
            "CASH_REGISTER_BRANCH_FORBIDDEN",
        )),
    )
}

async fn ensure_register_access(
    state: &AppState,
    headers: &HeaderMap,
    tenant_id: Uuid,
    register_id: Uuid,
) -> Result<CashRegisterResponse, (StatusCode, Json<ProblemDetail>)> {
    let register = state
        .queries
        .get_cash_register(tenant_id, register_id)
        .await
        .map_err(map_domain_error)?;

    if !is_admin_user(headers) && register.branch_id != Some(extract_branch_id(headers)?) {
        return Err(branch_access_denied());
    }

    Ok(register)
}

async fn ensure_session_access(
    state: &AppState,
    headers: &HeaderMap,
    tenant_id: Uuid,
    session_id: Uuid,
) -> Result<CashSessionResponse, (StatusCode, Json<ProblemDetail>)> {
    let session = state
        .queries
        .get_cash_session(tenant_id, session_id)
        .await
        .map_err(map_domain_error)?;
    ensure_register_access(state, headers, tenant_id, session.register_id).await?;
    Ok(session)
}

fn ensure_session_operator(
    headers: &HeaderMap,
    session: &CashSessionResponse,
) -> Result<(), (StatusCode, Json<ProblemDetail>)> {
    if !is_admin_user(headers) && extract_user_id(headers)? != session.operator_user_id {
        return Err((
            StatusCode::FORBIDDEN,
            Json(ProblemDetail::new(
                StatusCode::FORBIDDEN,
                "Sessão de Caixa de Outro Operador",
                "Só o operador que abriu a sessão ou um administrador pode alterá-la.",
                "CASH_SESSION_OPERATOR_FORBIDDEN",
            )),
        ));
    }

    Ok(())
}

pub fn require_roles(
    headers: &HeaderMap,
    allowed: &[&str],
) -> Result<(), (StatusCode, Json<ProblemDetail>)> {
    let roles: Vec<String> = headers
        .get("X-Resolved-Roles")
        .and_then(|h| h.to_str().ok())
        .map(|raw| {
            raw.split(',')
                .map(|r| r.trim().to_uppercase())
                .filter(|r| !r.is_empty())
                .collect()
        })
        .unwrap_or_default();

    if roles
        .iter()
        .any(|r| r == "SUPER_ADMIN" || allowed.contains(&r.as_str()))
    {
        return Ok(());
    }

    Err((
        StatusCode::FORBIDDEN,
        Json(ProblemDetail::new(
            StatusCode::FORBIDDEN,
            "Acesso Negado",
            "O seu perfil não tem permissão para executar esta operação.",
            "FORBIDDEN",
        )),
    ))
}

fn require_pos_admin(
    headers: &HeaderMap,
) -> Result<(Uuid, String), (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(headers)?;
    let user_id = extract_user_id(headers)?;
    let has_role = headers
        .get("X-Resolved-Roles")
        .and_then(|value| value.to_str().ok())
        .map(|raw| {
            raw.split(',')
                .map(|role| role.trim().to_uppercase())
                .any(|role| matches!(role.as_str(), "ADMIN" | "GESTOR"))
        })
        .unwrap_or(false);

    if has_role {
        Ok((tenant_id, user_id))
    } else {
        Err((
            StatusCode::FORBIDDEN,
            Json(ProblemDetail::new(
                StatusCode::FORBIDDEN,
                "Acesso Negado",
                "A gestão de terminais POS exige o perfil ADMIN ou GESTOR.",
                "POS_ADMIN_REQUIRED",
            )),
        ))
    }
}

#[derive(Debug, Deserialize)]
pub struct CurrentSessionQuery {
    pub register_id: Uuid,
}

#[derive(Debug, Deserialize)]
pub struct ReceiptsListQuery {
    pub customer_id: Option<String>,
    pub limit: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct ReceivablesListQuery {
    pub limit: Option<i64>,
}

pub async fn health_handler() -> impl IntoResponse {
    (
        StatusCode::OK,
        Json(serde_json::json!({
            "status": "UP",
            "service": "kudiba-treasury",
            "timestamp": chrono::Utc::now()
        })),
    )
}

pub async fn ready_handler(State(state): State<AppState>) -> impl IntoResponse {
    match sqlx::query("SELECT 1").execute(&state.db_pool).await {
        Ok(_) => (
            StatusCode::OK,
            Json(serde_json::json!({
                "status": "READY",
                "database": "CONNECTED",
                "service": "kudiba-treasury"
            })),
        ),
        Err(e) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(serde_json::json!({
                "status": "UNREADY",
                "database": "DISCONNECTED",
                "error": e.to_string()
            })),
        ),
    }
}

// -----------------------------------------------------------------------------
// Cash Registers Handlers
// -----------------------------------------------------------------------------

pub async fn create_register_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateCashRegisterRequest>,
) -> Result<(StatusCode, Json<CashRegisterResponse>), (StatusCode, Json<ProblemDetail>)> {
    require_roles(&headers, &["ADMIN", "SYSADMIN", "SUPER_ADMIN"])?;
    let tenant_id = extract_tenant_id(&headers)?;
    let register = state
        .create_register_cmd
        .execute(tenant_id, payload)
        .await
        .map_err(map_domain_error)?;

    Ok((StatusCode::CREATED, Json(register)))
}

pub async fn list_registers_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<CashRegisterResponse>>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    let registers = state
        .queries
        .list_cash_registers(tenant_id)
        .await
        .map_err(map_domain_error)?;

    if is_admin_user(&headers) {
        return Ok(Json(registers));
    }

    let branch_id = extract_branch_id(&headers)?;
    Ok(Json(
        registers
            .into_iter()
            .filter(|register| register.branch_id == Some(branch_id))
            .collect(),
    ))
}

pub async fn get_register_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<CashRegisterResponse>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    let register = ensure_register_access(&state, &headers, tenant_id, id).await?;

    Ok(Json(register))
}

// -----------------------------------------------------------------------------
// Cash Sessions Handlers
// -----------------------------------------------------------------------------

pub async fn open_session_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(mut payload): Json<OpenCashSessionRequest>,
) -> Result<(StatusCode, Json<CashSessionResponse>), (StatusCode, Json<ProblemDetail>)> {
    require_roles(
        &headers,
        &["ADMIN", "SYSADMIN", "SUPER_ADMIN", "OPERADOR_CAIXA"],
    )?;
    let tenant_id = extract_tenant_id(&headers)?;
    ensure_register_access(&state, &headers, tenant_id, payload.register_id).await?;
    payload.operator_user_id = extract_user_id(&headers)?;
    let session = state
        .open_session_cmd
        .execute(tenant_id, payload)
        .await
        .map_err(map_domain_error)?;

    Ok((StatusCode::CREATED, Json(session)))
}

pub async fn close_session_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(payload): Json<CloseCashSessionRequest>,
) -> Result<Json<CashSessionResponse>, (StatusCode, Json<ProblemDetail>)> {
    require_roles(
        &headers,
        &["ADMIN", "SYSADMIN", "SUPER_ADMIN", "OPERADOR_CAIXA"],
    )?;
    let tenant_id = extract_tenant_id(&headers)?;
    let current_session = ensure_session_access(&state, &headers, tenant_id, id).await?;
    ensure_session_operator(&headers, &current_session)?;
    let session = state
        .close_session_cmd
        .execute(tenant_id, id, payload)
        .await
        .map_err(map_domain_error)?;

    Ok(Json(session))
}

pub async fn get_current_session_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<CurrentSessionQuery>,
) -> Result<Json<Option<CashSessionResponse>>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    ensure_register_access(&state, &headers, tenant_id, query.register_id).await?;
    let session = state
        .queries
        .get_open_session(tenant_id, query.register_id)
        .await
        .map_err(map_domain_error)?;

    Ok(Json(session))
}

pub async fn get_session_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<CashSessionResponse>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    let session = ensure_session_access(&state, &headers, tenant_id, id).await?;

    Ok(Json(session))
}

pub async fn get_session_report_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<SessionReportResponse>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    ensure_session_access(&state, &headers, tenant_id, id).await?;
    let report = state
        .queries
        .get_session_report(tenant_id, id)
        .await
        .map_err(map_domain_error)?;

    Ok(Json(report))
}

// -----------------------------------------------------------------------------
// POS Sessions (Nível Gestor)
// -----------------------------------------------------------------------------

pub async fn open_pos_session_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<OpenPosSessionRequest>,
) -> Result<(StatusCode, Json<PosSessionResponse>), (StatusCode, Json<ProblemDetail>)> {
    require_roles(&headers, &["ADMIN", "SYSADMIN", "SUPER_ADMIN"])?;
    let tenant_id = extract_tenant_id(&headers)?;
    let user_id = extract_user_id(&headers)?;
    let session = state
        .open_pos_session_cmd
        .execute(tenant_id, user_id, payload)
        .await
        .map_err(map_domain_error)?;

    Ok((StatusCode::CREATED, Json(session)))
}

pub async fn close_pos_session_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(payload): Json<ClosePosSessionRequest>,
) -> Result<Json<PosSessionResponse>, (StatusCode, Json<ProblemDetail>)> {
    require_roles(&headers, &["ADMIN", "SYSADMIN", "SUPER_ADMIN"])?;
    let tenant_id = extract_tenant_id(&headers)?;
    let user_id = extract_user_id(&headers)?;
    let session = state
        .close_pos_session_cmd
        .execute(tenant_id, id, user_id, payload)
        .await
        .map_err(map_domain_error)?;

    Ok(Json(session))
}

pub async fn get_current_pos_session_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<CurrentSessionQuery>,
) -> Result<Json<Option<PosSessionResponse>>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    ensure_register_access(&state, &headers, tenant_id, query.register_id).await?;
    let session = state
        .pos_session_repo
        .find_open_session_by_register(tenant_id, query.register_id)
        .await
        .map_err(map_domain_error)?;

    Ok(Json(session.map(Into::into)))
}

pub async fn pos_panel_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<PosPanelQuery>,
) -> Result<
    Json<crate::application::queries::pos_panel::PosPanelResponse>,
    (StatusCode, Json<ProblemDetail>),
> {
    let tenant_id = extract_tenant_id(&headers)?;
    if !is_admin_user(&headers) {
        let register_id = query.register_id.ok_or_else(|| {
            (
                StatusCode::FORBIDDEN,
                Json(ProblemDetail::new(
                    StatusCode::FORBIDDEN,
                    "Caixa Não Identificado",
                    "O operador só pode consultar o painel do caixa da sua filial.",
                    "CASH_REGISTER_REQUIRED",
                )),
            )
        })?;
        ensure_register_access(&state, &headers, tenant_id, register_id).await?;
    }
    let date = query
        .date
        .unwrap_or_else(|| chrono::Utc::now().date_naive());
    let panel = crate::application::queries::pos_panel::fetch(
        &state.db_pool,
        tenant_id,
        query.register_id,
        date,
    )
    .await
    .map_err(map_domain_error)?;

    Ok(Json(panel))
}

pub async fn pos_create_terminal_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateTerminalRequest>,
) -> Result<(StatusCode, Json<PosTerminalResponse>), (StatusCode, Json<ProblemDetail>)> {
    let (tenant_id, _) = require_pos_admin(&headers)?;
    let terminal = state
        .pos_hardware_cmd
        .create_terminal(tenant_id, payload)
        .await
        .map_err(map_pos_hardware_error)?;
    Ok((StatusCode::CREATED, Json(terminal)))
}

pub async fn pos_list_terminals_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<PosTerminalListResponse>, (StatusCode, Json<ProblemDetail>)> {
    let (tenant_id, _) = require_pos_admin(&headers)?;
    let terminals = state
        .pos_hardware_cmd
        .list_terminals(tenant_id)
        .await
        .map_err(map_pos_hardware_error)?;
    Ok(Json(terminals))
}

pub async fn pos_create_pairing_token_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(terminal_id): Path<Uuid>,
) -> Result<(StatusCode, Json<PairingTokenResponse>), (StatusCode, Json<ProblemDetail>)> {
    let (tenant_id, user_id) = require_pos_admin(&headers)?;
    let response = state
        .pos_hardware_cmd
        .create_pairing_token(tenant_id, terminal_id, &user_id)
        .await
        .map_err(map_pos_hardware_error)?;
    Ok((StatusCode::CREATED, Json(response)))
}

pub async fn pos_revoke_terminal_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(terminal_id): Path<Uuid>,
) -> Result<Json<RevokeTerminalResponse>, (StatusCode, Json<ProblemDetail>)> {
    let (tenant_id, _) = require_pos_admin(&headers)?;
    let response = state
        .pos_hardware_cmd
        .revoke_terminal(tenant_id, terminal_id)
        .await
        .map_err(map_pos_hardware_error)?;
    Ok(Json(response))
}

pub async fn pos_pairing_bootstrap_handler(
    State(state): State<AppState>,
    Json(payload): Json<BootstrapRequest>,
) -> Result<Json<BootstrapResponse>, (StatusCode, Json<ProblemDetail>)> {
    let response = state
        .pos_hardware_cmd
        .bootstrap(payload)
        .await
        .map_err(map_pos_hardware_error)?;
    Ok(Json(response))
}

#[derive(Debug, Deserialize)]
pub struct PosPairingStatusQuery {
    #[serde(rename = "terminalId")]
    pub terminal_id: Uuid,
}

pub async fn pos_pairing_status_handler(
    State(state): State<AppState>,
    Query(query): Query<PosPairingStatusQuery>,
) -> Result<Json<PairingStatusResponse>, (StatusCode, Json<ProblemDetail>)> {
    let status = state
        .pos_hardware_cmd
        .pairing_status(query.terminal_id)
        .await
        .map_err(map_pos_hardware_error)?;
    Ok(Json(status))
}

pub async fn pos_seed_handler(
    State(state): State<AppState>,
) -> Result<Json<SeedResponse>, (StatusCode, Json<ProblemDetail>)> {
    let seed = state
        .pos_hardware_cmd
        .seed()
        .map_err(map_pos_hardware_error)?;
    Ok(Json(seed))
}

#[derive(Debug, Deserialize)]
pub struct PosPanelQuery {
    pub register_id: Option<Uuid>,
    pub date: Option<chrono::NaiveDate>,
}

// -----------------------------------------------------------------------------
// Cash Movements Handlers
// -----------------------------------------------------------------------------

pub async fn record_movement_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(mut payload): Json<RecordCashMovementRequest>,
) -> Result<(StatusCode, Json<CashMovementResponse>), (StatusCode, Json<ProblemDetail>)> {
    require_roles(
        &headers,
        &["ADMIN", "SYSADMIN", "SUPER_ADMIN", "OPERADOR_CAIXA"],
    )?;
    let tenant_id = extract_tenant_id(&headers)?;
    let session = ensure_session_access(&state, &headers, tenant_id, payload.session_id).await?;
    ensure_session_operator(&headers, &session)?;
    payload.operator_user_id = extract_user_id(&headers)?;
    let movement = state
        .record_movement_cmd
        .execute(tenant_id, payload.clone())
        .await
        .map_err(map_domain_error)?;

    let actor_str = payload.operator_user_id.to_string();
    let action_str = match movement.movement_type {
        crate::domain::value_objects::MovementType::Supply => "REGISTO_SUPRIMENTO_CAIXA",
        crate::domain::value_objects::MovementType::Bleed => "REGISTO_SANGRIA_CAIXA",
        _ => "REGISTO_MOVIMENTO_CAIXA",
    };
    let doc_ref = format!("MOV-{}", &movement.id.to_string()[..8]);
    let _ = sqlx::query(
        r#"
        INSERT INTO kudiba_audit.system_audit_trail
            (tenant_id, module, action, entity_type, entity_id, document_reference, actor_user_id, actor_name, details, created_at)
        VALUES ($1, 'TESOURARIA', $2, 'MOVIMENTO_CAIXA', $3, $4, $5, $5, $6, NOW())
        "#,
    )
    .bind(tenant_id)
    .bind(action_str)
    .bind(movement.id.to_string())
    .bind(&doc_ref)
    .bind(&actor_str)
    .bind(serde_json::json!({
        "movement_id": movement.id,
        "session_id": movement.session_id,
        "movement_type": movement.movement_type.to_string(),
        "amount": movement.amount,
        "reason": movement.reason,
    }))
    .execute(&state.db_pool)
    .await;

    Ok((StatusCode::CREATED, Json(movement)))
}

fn internal_auth_error() -> (StatusCode, Json<ProblemDetail>) {
    (
        StatusCode::UNAUTHORIZED,
        Json(ProblemDetail::new(
            StatusCode::UNAUTHORIZED,
            "Serviço Não Autenticado",
            "A assinatura HMAC interna é obrigatória e deve ser válida.",
            "INTERNAL_SIGNATURE_INVALID",
        )),
    )
}

fn verify_internal_signature(
    headers: &HeaderMap,
    secret: &str,
    method: &str,
    path: &str,
    query: &str,
    body: &[u8],
) -> Result<(), (StatusCode, Json<ProblemDetail>)> {
    kudiba_gateway_signature::verify_signature(headers, secret, method, path, query, body)
        .map_err(|_| internal_auth_error())
}

pub async fn internal_record_cash_movement_handler(
    State(state): State<AppState>,
    request: Request,
) -> Result<(StatusCode, Json<CashMovementResponse>), (StatusCode, Json<ProblemDetail>)> {
    let path = "/api/v1/treasury/internal/cash-movements";
    let (parts, body) = request.into_parts();
    let body_bytes = to_bytes(body, MAX_SIGNATURE_BODY_BYTES)
        .await
        .map_err(|_| {
            (
                StatusCode::PAYLOAD_TOO_LARGE,
                Json(ProblemDetail::new(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "Payload Excessivo",
                    "O corpo da requisição excede o limite permitido para validação da assinatura.",
                    "REQUEST_BODY_LIMIT_EXCEEDED",
                )),
            )
        })?;
    if parts.headers.contains_key("x-gateway-origin") {
        return Err((
            StatusCode::FORBIDDEN,
            Json(ProblemDetail::new(
                StatusCode::FORBIDDEN,
                "Acesso Externo Negado",
                "Rotas internas de tesouraria não aceitam chamadas encaminhadas pelo perímetro do Gateway.",
                "INTERNAL_ROUTE_FORBIDDEN",
            )),
        ));
    }
    verify_internal_signature(
        &parts.headers,
        &state.config.internal_s2s_secret,
        "POST",
        path,
        parts.uri.query().unwrap_or(""),
        &body_bytes,
    )?;
    let mut payload: RecordCashMovementRequest =
        serde_json::from_slice(&body_bytes).map_err(|_| {
            (
                StatusCode::BAD_REQUEST,
                Json(ProblemDetail::new(
                    StatusCode::BAD_REQUEST,
                    "Payload Inválido",
                    "O corpo da requisição não é um JSON válido.",
                    "INVALID_PAYLOAD",
                )),
            )
        })?;
    let headers = &parts.headers;
    let tenant_id = extract_tenant_id(headers)?;
    payload.operator_user_id =
        extract_user_id(headers).unwrap_or_else(|_| "pos-checkout".to_string());
    let movement = state
        .record_movement_cmd
        .execute(tenant_id, payload)
        .await
        .map_err(map_domain_error)?;

    Ok((StatusCode::CREATED, Json(movement)))
}

pub async fn list_session_movements_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<Vec<CashMovementResponse>>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    ensure_session_access(&state, &headers, tenant_id, id).await?;
    let movements = state
        .queries
        .list_session_movements(tenant_id, id)
        .await
        .map_err(map_domain_error)?;

    Ok(Json(movements))
}

// -----------------------------------------------------------------------------
// Bank Accounts Handlers
// -----------------------------------------------------------------------------

const TREASURY_FINANCE_ROLES: &[&str] = &[
    "ADMIN",
    "ADMINISTRADOR",
    "SYSADMIN",
    "SUPER_ADMIN",
    "GESTOR",
    "CONTABILISTA",
    "TESOUREIRO",
];

pub async fn create_bank_account_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateBankAccountRequest>,
) -> Result<(StatusCode, Json<BankAccountResponse>), (StatusCode, Json<ProblemDetail>)> {
    require_roles(&headers, TREASURY_FINANCE_ROLES)?;
    let tenant_id = extract_tenant_id(&headers)?;
    let account = state
        .create_bank_account_cmd
        .execute(tenant_id, payload)
        .await
        .map_err(map_domain_error)?;

    let actor_str = headers
        .get("X-Resolved-User-ID")
        .and_then(|h| h.to_str().ok())
        .unwrap_or("sistema");
    let _ = sqlx::query(
        r#"
        INSERT INTO kudiba_audit.system_audit_trail
            (tenant_id, module, action, entity_type, entity_id, document_reference, actor_user_id, actor_name, details, created_at)
        VALUES ($1, 'TESOURARIA', 'CRIAR_CONTA_BANCARIA', 'CONTA_BANCARIA', $2, $3, $4, $4, $5, NOW())
        "#,
    )
    .bind(tenant_id)
    .bind(account.id.to_string())
    .bind(&account.iban)
    .bind(actor_str)
    .bind(serde_json::json!({
        "account_id": account.id,
        "bank_name": account.bank_name,
        "account_number": account.account_number,
        "iban": account.iban,
        "currency": account.currency,
    }))
    .execute(&state.db_pool)
    .await;

    Ok((StatusCode::CREATED, Json(account)))
}

pub async fn list_bank_accounts_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<BankAccountResponse>>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    let accounts = state
        .queries
        .list_bank_accounts(tenant_id)
        .await
        .map_err(map_domain_error)?;

    Ok(Json(accounts))
}

pub async fn get_bank_account_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<BankAccountResponse>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    let account = state
        .queries
        .get_bank_account(tenant_id, id)
        .await
        .map_err(map_domain_error)?;

    Ok(Json(account))
}

// -----------------------------------------------------------------------------
// Treasury Receipts Handlers
// -----------------------------------------------------------------------------

pub async fn issue_receipt_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<IssueTreasuryReceiptRequest>,
) -> Result<(StatusCode, Json<TreasuryReceiptResponse>), (StatusCode, Json<ProblemDetail>)> {
    require_roles(
        &headers,
        &["ADMIN", "SYSADMIN", "SUPER_ADMIN", "OPERADOR_CAIXA"],
    )?;
    let tenant_id = extract_tenant_id(&headers)?;
    if let Some(session_id) = payload.session_id {
        let session = ensure_session_access(&state, &headers, tenant_id, session_id).await?;
        ensure_session_operator(&headers, &session)?;
    }
    let receipt = state
        .issue_receipt_cmd
        .execute(tenant_id, payload)
        .await
        .map_err(map_domain_error)?;

    Ok((StatusCode::CREATED, Json(receipt)))
}

pub async fn list_receipts_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ReceiptsListQuery>,
) -> Result<Json<Vec<TreasuryReceiptResponse>>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    let limit = query.limit.unwrap_or(50).clamp(1, 200);
    let receipts = state
        .queries
        .list_receipts(tenant_id, query.customer_id.as_deref(), limit)
        .await
        .map_err(map_domain_error)?;

    Ok(Json(receipts))
}

pub async fn get_receipt_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<TreasuryReceiptResponse>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    let receipt = state
        .queries
        .get_receipt(tenant_id, id)
        .await
        .map_err(map_domain_error)?;

    Ok(Json(receipt))
}

// -----------------------------------------------------------------------------
// Invoice Receivables Handlers
// -----------------------------------------------------------------------------

pub async fn list_receivables_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ReceivablesListQuery>,
) -> Result<Json<Vec<InvoiceReceivableResponse>>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    let limit = query.limit.unwrap_or(50).clamp(1, 200);
    let receivables = state
        .receivable_repo
        .list(tenant_id, limit)
        .await
        .map_err(map_domain_error)?;

    Ok(Json(receivables.into_iter().map(Into::into).collect()))
}

// -----------------------------------------------------------------------------
// Dashboard Executivo
// -----------------------------------------------------------------------------

// -----------------------------------------------------------------------------
// Dashboard Executivo & Fluxo de Caixa
// -----------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct CashFlowQuery {
    pub start_date: Option<chrono::NaiveDate>,
    pub end_date: Option<chrono::NaiveDate>,
}

pub async fn cash_flow_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<CashFlowQuery>,
) -> Result<
    Json<crate::application::queries::cash_flow::CashFlowReport>,
    (StatusCode, Json<ProblemDetail>),
> {
    let tenant_id = extract_tenant_id(&headers)?;
    let report = crate::application::queries::cash_flow::fetch(
        &state.db_pool,
        tenant_id,
        query.start_date,
        query.end_date,
    )
    .await
    .map_err(map_domain_error)?;

    Ok(Json(report))
}

// -----------------------------------------------------------------------------
// Contas a Pagar (Payables) Handlers
// -----------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct PayablesQuery {
    pub status: Option<String>,
    pub activity_type: Option<String>,
}

pub async fn list_payables_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<PayablesQuery>,
) -> Result<Json<Vec<InvoicePayableResponse>>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    let payables = state
        .payable_cmd
        .list_payables(
            tenant_id,
            query.status.as_deref(),
            query.activity_type.as_deref(),
        )
        .await
        .map_err(map_domain_error)?;

    Ok(Json(payables))
}

pub async fn create_payable_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreatePayableRequest>,
) -> Result<(StatusCode, Json<InvoicePayableResponse>), (StatusCode, Json<ProblemDetail>)> {
    require_roles(&headers, TREASURY_FINANCE_ROLES)?;
    let tenant_id = extract_tenant_id(&headers)?;
    let user_id = extract_user_id(&headers)?;
    let payable = state
        .payable_cmd
        .create_payable(tenant_id, &user_id, payload)
        .await
        .map_err(map_domain_error)?;

    Ok((StatusCode::CREATED, Json(payable)))
}

pub async fn settle_payable_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(payload): Json<SettlePayableRequest>,
) -> Result<(StatusCode, Json<PayableSettlementResponse>), (StatusCode, Json<ProblemDetail>)> {
    require_roles(&headers, TREASURY_FINANCE_ROLES)?;
    let tenant_id = extract_tenant_id(&headers)?;
    let user_id = extract_user_id(&headers)?;
    let settlement = state
        .payable_cmd
        .settle_payable(tenant_id, id, &user_id, payload)
        .await
        .map_err(map_domain_error)?;

    Ok((StatusCode::CREATED, Json(settlement)))
}

pub async fn list_settlements_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<Vec<PayableSettlementResponse>>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    let settlements = state
        .payable_cmd
        .list_settlements_for_payable(tenant_id, id)
        .await
        .map_err(map_domain_error)?;

    Ok(Json(settlements))
}

// -----------------------------------------------------------------------------
// Transferências Internas (Transfers) Handlers
// -----------------------------------------------------------------------------

pub async fn list_transfers_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<CashTransferResponse>>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    let transfers = state
        .transfer_cmd
        .list_transfers(tenant_id)
        .await
        .map_err(map_domain_error)?;

    Ok(Json(transfers))
}

pub async fn execute_transfer_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateCashTransferRequest>,
) -> Result<(StatusCode, Json<CashTransferResponse>), (StatusCode, Json<ProblemDetail>)> {
    require_roles(&headers, TREASURY_FINANCE_ROLES)?;
    let tenant_id = extract_tenant_id(&headers)?;
    let user_id = extract_user_id(&headers)?;
    let transfer = state
        .transfer_cmd
        .execute_transfer(tenant_id, &user_id, payload)
        .await
        .map_err(map_domain_error)?;

    Ok((StatusCode::CREATED, Json(transfer)))
}

// -----------------------------------------------------------------------------
// Extratos Bancários e Conciliação Handlers
// -----------------------------------------------------------------------------

pub async fn list_bank_statements_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(bank_id): Path<Uuid>,
) -> Result<Json<Vec<BankStatementResponse>>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    let statements = state
        .statement_cmd
        .list_statements(tenant_id, Some(bank_id))
        .await
        .map_err(map_domain_error)?;

    Ok(Json(statements))
}

pub async fn create_bank_statement_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(bank_id): Path<Uuid>,
    Json(mut payload): Json<CreateBankStatementRequest>,
) -> Result<(StatusCode, Json<BankStatementResponse>), (StatusCode, Json<ProblemDetail>)> {
    require_roles(&headers, TREASURY_FINANCE_ROLES)?;
    let tenant_id = extract_tenant_id(&headers)?;
    payload.bank_account_id = bank_id;
    let statement = state
        .statement_cmd
        .create_statement(tenant_id, payload)
        .await
        .map_err(map_domain_error)?;

    Ok((StatusCode::CREATED, Json(statement)))
}

pub async fn list_statement_lines_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(statement_id): Path<Uuid>,
) -> Result<Json<Vec<BankStatementLineResponse>>, (StatusCode, Json<ProblemDetail>)> {
    let tenant_id = extract_tenant_id(&headers)?;
    let lines = state
        .statement_cmd
        .list_statement_lines(tenant_id, statement_id)
        .await
        .map_err(map_domain_error)?;

    Ok(Json(lines))
}

pub async fn add_statement_line_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(statement_id): Path<Uuid>,
    Json(payload): Json<CreateBankStatementLineRequest>,
) -> Result<(StatusCode, Json<BankStatementLineResponse>), (StatusCode, Json<ProblemDetail>)> {
    require_roles(&headers, TREASURY_FINANCE_ROLES)?;
    let tenant_id = extract_tenant_id(&headers)?;
    let line = state
        .statement_cmd
        .add_statement_line(tenant_id, statement_id, payload)
        .await
        .map_err(map_domain_error)?;

    Ok((StatusCode::CREATED, Json(line)))
}

pub async fn reconcile_line_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(line_id): Path<Uuid>,
    Json(payload): Json<ReconcileLineRequest>,
) -> Result<Json<BankStatementLineResponse>, (StatusCode, Json<ProblemDetail>)> {
    require_roles(&headers, TREASURY_FINANCE_ROLES)?;
    let tenant_id = extract_tenant_id(&headers)?;
    let user_id = extract_user_id(&headers)?;
    let line = state
        .statement_cmd
        .reconcile_line(tenant_id, line_id, &user_id, payload)
        .await
        .map_err(map_domain_error)?;

    Ok(Json(line))
}

pub async fn dashboard_summary_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<
    Json<crate::application::queries::dashboard_summary::TreasuryDashboardSummary>,
    (StatusCode, Json<ProblemDetail>),
> {
    let tenant_id = extract_tenant_id(&headers)?;
    let summary = crate::application::queries::dashboard_summary::fetch(&state.db_pool, tenant_id)
        .await
        .map_err(map_domain_error)?;
    Ok(Json(summary))
}

#[derive(Debug, Deserialize)]
pub struct SystemAuditTrailQueryParams {
    pub module: Option<String>,
    pub action: Option<String>,
    pub search: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Serialize)]
pub struct SystemAuditTrailEntry {
    pub id: Uuid,
    pub tenant_id: Uuid,
    pub module: String,
    pub action: String,
    pub entity_type: String,
    pub entity_id: Option<String>,
    pub document_reference: Option<String>,
    pub actor_user_id: Option<String>,
    pub actor_name: Option<String>,
    pub ip_address: Option<String>,
    pub details: serde_json::Value,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

fn ensure_audit_access(headers: &HeaderMap) -> Result<(), (StatusCode, Json<ProblemDetail>)> {
    let allowed = headers
        .get("X-Resolved-Roles")
        .and_then(|h| h.to_str().ok())
        .map(|raw| {
            raw.split(',')
                .map(|role| role.trim().to_uppercase())
                .any(|role| {
                    matches!(
                        role.as_str(),
                        "ADMIN"
                            | "ADMINISTRADOR"
                            | "SYSADMIN"
                            | "SUPER_ADMIN"
                            | "AUDITOR"
                            | "GESTOR"
                            | "CONTABILISTA"
                    )
                })
        })
        .unwrap_or(false);

    if allowed {
        Ok(())
    } else {
        Err((
            StatusCode::FORBIDDEN,
            Json(ProblemDetail::new(
                StatusCode::FORBIDDEN,
                "Acesso Negado",
                "Apenas perfis de administração, auditoria ou gestão podem consultar a trilha de auditoria.",
                "AUDIT_ACCESS_DENIED",
            )),
        ))
    }
}

pub async fn system_audit_trail_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<SystemAuditTrailQueryParams>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<ProblemDetail>)> {
    ensure_audit_access(&headers)?;
    let tenant_id = extract_tenant_id(&headers)?;

    let limit = params.limit.unwrap_or(150).clamp(1, 500);
    let offset = params.offset.unwrap_or(0).max(0);

    let mut builder = sqlx::QueryBuilder::<sqlx::Postgres>::new(
        "SELECT id, tenant_id, module, action, entity_type, entity_id, document_reference, \
         actor_user_id, actor_name, ip_address::text AS ip_address, details::text AS details, \
         created_at FROM kudiba_audit.system_audit_trail WHERE tenant_id = ",
    );
    builder.push_bind(tenant_id);

    if let Some(ref m) = params.module {
        if !m.trim().is_empty() && m.trim().to_uppercase() != "ALL" {
            builder.push(" AND UPPER(module) = ");
            builder.push_bind(m.trim().to_uppercase());
        }
    }

    if let Some(ref a) = params.action {
        if !a.trim().is_empty() && a.trim().to_uppercase() != "ALL" {
            builder.push(" AND UPPER(action) = ");
            builder.push_bind(a.trim().to_uppercase());
        }
    }

    if let Some(ref q) = params.search {
        let clean_q = q.trim();
        if !clean_q.is_empty() {
            builder.push(" AND (document_reference ILIKE ");
            builder.push_bind(format!("%{}%", clean_q));
            builder.push(" OR action ILIKE ");
            builder.push_bind(format!("%{}%", clean_q));
            builder.push(" OR actor_name ILIKE ");
            builder.push_bind(format!("%{}%", clean_q));
            builder.push(" OR entity_type ILIKE ");
            builder.push_bind(format!("%{}%", clean_q));
            builder.push(")");
        }
    }

    builder.push(" ORDER BY created_at DESC LIMIT ");
    builder.push_bind(limit);
    builder.push(" OFFSET ");
    builder.push_bind(offset);

    let rows = builder
        .build()
        .fetch_all(&state.db_pool)
        .await
        .map_err(|err| map_domain_error(DomainError::DatabaseError(err.to_string())))?;

    let items: Vec<SystemAuditTrailEntry> = rows
        .iter()
        .map(|r| {
            let details_str: String = r.get("details");
            let details = serde_json::from_str(&details_str).unwrap_or(serde_json::Value::Null);

            SystemAuditTrailEntry {
                id: r.get("id"),
                tenant_id: r.get("tenant_id"),
                module: r.get("module"),
                action: r.get("action"),
                entity_type: r.get("entity_type"),
                entity_id: r.get("entity_id"),
                document_reference: r.get("document_reference"),
                actor_user_id: r.get("actor_user_id"),
                actor_name: r.get("actor_name"),
                ip_address: r.get("ip_address"),
                details,
                created_at: r.get("created_at"),
            }
        })
        .collect();

    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM kudiba_audit.system_audit_trail WHERE tenant_id = $1",
    )
    .bind(tenant_id)
    .fetch_one(&state.db_pool)
    .await
    .map_err(|err| map_domain_error(DomainError::DatabaseError(err.to_string())))?;

    Ok(Json(serde_json::json!({
        "items": items,
        "total": total
    })))
}

async fn tenant_scope_middleware(
    req: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    let tenant = req
        .headers()
        .get("X-Resolved-Tenant-ID")
        .or_else(|| req.headers().get("X-Tenant-ID"))
        .and_then(|value| value.to_str().ok())
        .and_then(|value| Uuid::parse_str(value.trim()).ok());

    crate::config::with_tenant_context(tenant, next.run(req)).await
}

pub fn create_router(state: AppState) -> Router {
    Router::new()
        .route("/health", get(health_handler))
        .route("/ready", get(ready_handler))
        // Dashboard Executivo & Fluxo de Caixa
        .route(
            "/api/v1/treasury/dashboard/summary",
            get(dashboard_summary_handler),
        )
        .route("/api/v1/treasury/cash-flow", get(cash_flow_handler))
        // Contas a Pagar (Payables)
        .route(
            "/api/v1/treasury/payables",
            post(create_payable_handler).get(list_payables_handler),
        )
        .route(
            "/api/v1/treasury/payables/{id}/settle",
            post(settle_payable_handler),
        )
        .route(
            "/api/v1/treasury/payables/{id}/settlements",
            get(list_settlements_handler),
        )
        // Transferências Internas (Transfers)
        .route(
            "/api/v1/treasury/transfers",
            post(execute_transfer_handler).get(list_transfers_handler),
        )
        // Extratos Bancários e Conciliação
        .route(
            "/api/v1/treasury/bank-accounts/{id}/statements",
            post(create_bank_statement_handler).get(list_bank_statements_handler),
        )
        .route(
            "/api/v1/treasury/statements/{id}/lines",
            post(add_statement_line_handler).get(list_statement_lines_handler),
        )
        .route(
            "/api/v1/treasury/statements/lines/{id}/reconcile",
            post(reconcile_line_handler),
        )
        // Cash Registers
        .route(
            "/api/v1/treasury/registers",
            post(create_register_handler).get(list_registers_handler),
        )
        .route("/api/v1/treasury/registers/{id}", get(get_register_handler))
        // POS Sessions (Nível Gestor)
        .route(
            "/api/v1/treasury/pos-sessions/open",
            post(open_pos_session_handler),
        )
        .route(
            "/api/v1/treasury/pos-sessions/{id}/close",
            post(close_pos_session_handler),
        )
        .route(
            "/api/v1/treasury/pos-sessions/current",
            get(get_current_pos_session_handler),
        )
        .route("/api/v1/treasury/pos/panel", get(pos_panel_handler))
        .route(
            "/api/v1/treasury/pos/terminals",
            post(pos_create_terminal_handler).get(pos_list_terminals_handler),
        )
        .route(
            "/api/v1/treasury/pos/terminals/{id}/pairing-token",
            post(pos_create_pairing_token_handler),
        )
        .route(
            "/api/v1/treasury/pos/terminals/{id}/revoke",
            post(pos_revoke_terminal_handler),
        )
        .route(
            "/api/v1/treasury/pos/pairing/bootstrap",
            post(pos_pairing_bootstrap_handler),
        )
        .route(
            "/api/v1/treasury/pos/pairing/status",
            get(pos_pairing_status_handler),
        )
        .route("/api/v1/treasury/pos/seed", get(pos_seed_handler))
        // Cash Sessions
        .route("/api/v1/treasury/sessions/open", post(open_session_handler))
        .route(
            "/api/v1/treasury/sessions/{id}/close",
            post(close_session_handler),
        )
        .route(
            "/api/v1/treasury/sessions/current",
            get(get_current_session_handler),
        )
        .route("/api/v1/treasury/sessions/{id}", get(get_session_handler))
        .route(
            "/api/v1/treasury/sessions/{id}/report",
            get(get_session_report_handler),
        )
        // Cash Movements
        .route("/api/v1/treasury/movements", post(record_movement_handler))
        .route(
            "/api/v1/treasury/internal/cash-movements",
            post(internal_record_cash_movement_handler),
        )
        .route(
            "/api/v1/treasury/sessions/{id}/movements",
            get(list_session_movements_handler),
        )
        // Bank Accounts
        .route(
            "/api/v1/treasury/bank-accounts",
            post(create_bank_account_handler).get(list_bank_accounts_handler),
        )
        .route(
            "/api/v1/treasury/bank-accounts/{id}",
            get(get_bank_account_handler),
        )
        // Treasury Receipts
        .route(
            "/api/v1/treasury/receipts",
            post(issue_receipt_handler).get(list_receipts_handler),
        )
        .route("/api/v1/treasury/receipts/{id}", get(get_receipt_handler))
        // Invoice Receivables (registados a partir dos eventos fiscais)
        .route(
            "/api/v1/treasury/receivables",
            get(list_receivables_handler),
        )
        .route(
            "/api/v1/treasury/system-audit-trail",
            get(system_audit_trail_handler),
        )
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            gateway_signature_middleware,
        ))
        .layer(axum::middleware::from_fn(tenant_scope_middleware))
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SECRET: &str = "test-internal-secret";
    const PATH: &str = "/api/v1/treasury/internal/cash-movements";

    const BODY: &[u8] = br#"{"amount":"10"}"#;

    fn compute_signature(secret: &str, timestamp: &str, query: &str, body: &[u8]) -> String {
        kudiba_gateway_signature::compute_signature(secret, timestamp, "POST", PATH, query, body)
    }

    fn signed_headers(secret: &str, timestamp: &str, signature: &str) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert("X-Gateway-Timestamp", timestamp.parse().unwrap());
        if signature == "valid" {
            let computed = compute_signature(secret, timestamp, "", BODY);
            headers.insert("X-Gateway-Signature", computed.parse().unwrap());
        } else {
            headers.insert("X-Gateway-Signature", signature.parse().unwrap());
        }
        headers
    }

    #[test]
    fn internal_signature_accepts_a_fresh_valid_signature() {
        let timestamp = chrono::Utc::now().timestamp().to_string();
        let headers = signed_headers(SECRET, &timestamp, "valid");

        assert!(verify_internal_signature(&headers, SECRET, "POST", PATH, "", BODY).is_ok());
    }

    #[test]
    fn internal_signature_rejects_a_tampered_signature() {
        let timestamp = chrono::Utc::now().timestamp().to_string();
        let headers = signed_headers(
            SECRET,
            &timestamp,
            "0000000000000000000000000000000000000000000000000000000000000000",
        );

        assert!(verify_internal_signature(&headers, SECRET, "POST", PATH, "", BODY).is_err());
    }

    #[test]
    fn internal_signature_rejects_a_tampered_body() {
        let timestamp = chrono::Utc::now().timestamp().to_string();
        let headers = signed_headers(SECRET, &timestamp, "valid");

        assert!(verify_internal_signature(
            &headers,
            SECRET,
            "POST",
            PATH,
            "",
            br#"{"amount":"11"}"#
        )
        .is_err());
    }

    #[test]
    fn internal_signature_rejects_a_tampered_query() {
        let timestamp = chrono::Utc::now().timestamp().to_string();
        let headers = signed_headers(SECRET, &timestamp, "valid");

        assert!(
            verify_internal_signature(&headers, SECRET, "POST", PATH, "limit=2", BODY).is_err()
        );
    }

    #[test]
    fn internal_signature_rejects_a_stale_timestamp() {
        let timestamp = (chrono::Utc::now().timestamp() - 3600).to_string();
        let headers = signed_headers(SECRET, &timestamp, "valid");

        assert!(verify_internal_signature(&headers, SECRET, "POST", PATH, "", BODY).is_err());
    }
}
