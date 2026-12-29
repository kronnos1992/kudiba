# Auditoria de Segurança Defensiva — Kudiba ERP

Auditoria baseada em evidências diretas do código-fonte e configurações do repositório, cobrindo:
- **Perímetro e Infraestrutura**: `Backend/gateway`, `Backend/gateway_signature`, `docker-compose*.yml`, `Backend/deploy/`, `Frontend/nginx*.conf`, `.github/workflows/`.
- **Microsserviços Python/FastAPI**: `KudibaAuth`, `KudibaPayroll`, `KudibaBackoffice`, `KudibaIntegrations`.
- **Microsserviços Rust**: `KudibaInvoicing`, `KudibaInventory`, `KudibaTreasury`, `KudibaAccounting`, `KudibaHardwareBridge`.
- **Frontend**: `Frontend/src/` (React/Vite).

---

## 1. Controlos de Segurança Já Implementados (Pontos Fortes)

| Área | Controlos Verificados no Código |
|---|---|
| **Autenticação e Palavras-passe** | Hash Argon2id robusto (`Backend/services/KudibaAuth/src/infrastructure/security/argon2_hasher.py`), mitigação de timing no login (`authenticate_user.py`), bloqueio após 5 falhas de password (`security_policy.py`), 2FA TOTP com segredo cifrado em AES-256-GCM (`totp_service.py`). |
| **Sessões e JWT** | Algoritmo fixo `HS256` e validação de `exp` (`Backend/gateway/src/middleware/auth.rs`, `jwt_service.py`), blacklist e revogação *fail-closed* em Redis, rotação atómica de refresh tokens com deteção de reutilização e cookie `HttpOnly; SameSite=Strict`. |
| **Prevenção de SQL Injection** | Consultas parametrizadas (`sqlx`, `rusqlite::params!`, SQLAlchemy ORM/`text()` com parâmetros vinculados) em todos os serviços analisados — sem vetores clássicos de SQLi encontrados. |
| **Integridade Fiscal (AGT)** | Triggers PostgreSQL de imutabilidade em faturas e pagamentos (`Backend/deploy/init-db.sql`, `KudibaInvoicing/src/main.rs`), chaves privadas AGT cifradas em AES-256-GCM com AAD por tenant (`key_vault.rs`), escape XML e validação XSD no SAF-T de faturação (`KudibaInvoicing/src/infrastructure/saft/generator.rs`). |
| **Perímetro e Rede** | Higienização global de cabeçalhos `X-Resolved-*`, `X-User-*`, `X-Gateway-*` à entrada do Gateway (`Backend/gateway/src/middleware/mod.rs`), microsserviços isolados na rede Docker interna sem portas publicadas, redação automática de PII nos logs Python, contentores backend *non-root*, Gitleaks no CI (`.env` e chaves PEM não versionados no Git). |

---

## 2. Mapa de Exposição por Categoria de Ataque

| Categoria | Estado Inicial | Principais Lacunas Identificadas |
|---|---|---|
| **A. Autenticação e Contas** | Parcialmente protegido | Logout do Frontend não revoga o cookie no servidor; MFA sem bloqueio após tentativas falhadas; política de password apenas por comprimento. |
| **B. Aplicações Web e APIs** | Risco Elevado | SQLi mitigado, mas existem **XSS armazenado** em fluxos de impressão/exportação, **SSRF** em Integrações e Auth, **IDOR** pontual na Tesouraria, e **ausência de RBAC** em vários serviços. |
| **C. Servidores, Rede e Infraestrutura** | Risco Elevado | **Escalada de privilégios** (`SYSADMIN` / `is_superadmin`), rota `/internal/` acessível via Gateway, gRPC de faturação sem autenticação, CORS inválido em produção no Gateway, rate-limit partilhado por IP único do proxy, 4 serviços ligados como `SUPERUSER` PostgreSQL. |
| **D. Dados e Integridade ERP** | Risco Elevado | Restauro de backup sem assinatura criptográfica obrigatória nem lista branca de tabelas/colunas; alteração in-place de lançamentos contabilísticos `POSTED`; injeção XML no SAF-T contabilístico; erros de lógica financeira em transferências, notas de crédito e recibos de salário. |

---

## 3. Descobertas Críticas (P0 — Correção Imediata)

### [CRIT-1] Escalada de Administrador de Tenant para `SYSADMIN` Global
- **Serviço**: `KudibaAuth` | **Categoria**: Escalada de Privilégios / RBAC
- **Evidência**:
  - `Backend/services/KudibaAuth/src/presentation/http/deps.py:92-102`: `ensure_role_grant_is_allowed` apenas excluía `SUPER_ADMIN` e permitia a qualquer `ADMIN` de tenant atribuir `SYSADMIN`.
  - `update_user_roles.py:88-93` e `invite_user.py:92-97` replicavam a mesma permissão, enquanto `_ensure_platform_admin`, `PUT /users/{id}/password` e `manage_roles.py` tratavam `SYSADMIN` como papel global da plataforma.
- **Correção**: Remover `SYSADMIN` dos papéis atribuíveis por `ADMIN` de tenant e validar `is_superadmin` diretamente na base de dados para operações administrativas da plataforma.

### [CRIT-2] Restauro de Ficheiro de Backup Sem Validação de Autenticidade nem Isolamento de Tabelas/Colunas
- **Serviço**: `KudibaAuth` | **Categoria**: Escalada de Privilégios / Isolamento Multi-Tenant / Integridade de Dados
- **Evidência**:
  - `Backend/services/KudibaAuth/src/infrastructure/backup/storage.py:148-150`: `decrypt_bytes` aceitava ficheiros ZIP não cifrados (`PK\x03\x04`) ignorando AES-GCM.
  - `restorer.py:293-404`: executava `INSERT ... ON CONFLICT (pk) DO UPDATE` sobre qualquer tabela presente no ficheiro sem bloquear `kudiba_core.users.is_superadmin`, `kudiba_core.tenants.license_valid_until`, `subscribed_modules`, `kudiba_backoffice.*`, conflitos de chave primária de outros tenants nem limites de descompressão ZIP.
- **Correção**: Exigir ficheiro cifrado AEAD autenticado no `restore-file`, restringir restauro de ficheiros a plataforma/superadmin (ou bloquear tabelas/colunas privilegiadas e não tenant-scoped), impor `WHERE target.tenant_id = $tenant_id` no `ON CONFLICT DO UPDATE` e impor limites estritos de descompressão ZIP.

### [CRIT-3] Rota Interna de Tesouraria Exposta pelo API Gateway com Assinatura Automática
- **Serviço**: `Backend/gateway` + `KudibaTreasury` | **Categoria**: Quebra de Fronteira de Confiança / Autorização
- **Evidência**:
  - `Backend/gateway/src/server.rs:212` encaminhava `/api/v1/treasury/{*path}` (incluindo `/internal/cash-movements`) assinando automaticamente com `INTERNAL_GATEWAY_SECRET`.
  - `KudibaTreasury/src/presentation/http/routes.rs:859-907` validava apenas `INTERNAL_GATEWAY_SECRET` dispensando `require_roles`, `ensure_session_operator` e `system_audit_trail`.
- **Correção**: Rejeitar explicitamente `/api/v1/*/internal` e `/api/v1/*/internal/{*path}` no Gateway (`403 Forbidden`) e suportar chave S2S separada (`INTERNAL_S2S_SECRET`).

### [CRIT-4] Serviço gRPC de Assinatura Fiscal e Exportação SAF-T Sem Autenticação nem TLS
- **Serviço**: `KudibaInvoicing` | **Categoria**: Autenticação / Integridade Fiscal / Exposição Cross-Tenant
- **Evidência**:
  - `Backend/services/KudibaInvoicing/src/main.rs:180-198` expunha o servidor Tonic gRPC em `0.0.0.0:9091` sem interceptor de autenticação nem TLS.
  - `presentation/grpc/mod.rs:58-221` aceitava `tenant_id` arbitrário no payload protobuf.
- **Correção**: Adicionar interceptor de autenticação HMAC/token obrigatório no servidor gRPC, validar `allow_local_contingency` em `SignDocument` e auditar chamadas.

### [CRIT-5] Quatro Microsserviços Ligados ao PostgreSQL como `SUPERUSER` Sem RLS
- **Serviços**: `KudibaAuth`, `KudibaPayroll`, `KudibaIntegrations`, `KudibaBackoffice` | **Categoria**: Privilégios Excessivos / Isolamento Multi-Tenant
- **Evidência**:
  - `docker-compose.yml` ligava os 4 serviços Python com `${POSTGRES_USER:-kudiba}` (bootstrap superuser), enquanto `Backend/deploy/00-init-databases.sh` e `16-row-level-security.sql` criavam papéis `NOBYPASSRLS` apenas para os 4 serviços Rust.
- **Correção**: Provisionar utilizadores dedicados `NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`, ativar RLS nas tabelas multi-tenant de `kudiba_payroll`, `kudiba_integrations` e `kudiba_auth`, e reservar o superutilizador para `db-init`.

### [CRIT-6] Ausência Total de Autenticação/RBAC em `KudibaPayroll` e `KudibaIntegrations`
- **Serviços**: `KudibaPayroll`, `KudibaIntegrations` | **Categoria**: Quebra de Controlo de Acesso (BFLA)
- **Evidência**:
  - `KudibaPayroll/src/presentation/http/dependencies.py` e `KudibaIntegrations/src/presentation/http/dependencies.py` extraíam apenas `tenant_id`, sem validar papéis/permissões (`X-Resolved-Roles` / JWT).
- **Correção**: Exigir validação de papéis/permissões em todas as rotas de `KudibaPayroll` e `KudibaIntegrations`.

### [CRIT-7] SSRF no Conector REST Pull e Injeção Arbitrária de Eventos no RabbitMQ
- **Serviço**: `KudibaIntegrations` | **Categoria**: SSRF / Abuso de API / Quebra de Confiança Interna
- **Evidência**:
  - `KudibaIntegrations/src/infrastructure/connectors/rest_pull.py:39-64` executava `httpx` para qualquer `source_url` sem bloqueio de IPs privados/loopback/link-local.
  - `KudibaIntegrations/src/application/ingest_service.py:61-76` publicava no exchange `fiscal.events` com `target_routing_key` arbitrário do utilizador.
- **Correção**: Validar URLs estritamente (esquema `https://` + bloqueio de IPs não globais/privados/loopback/link-local + bloqueio de redirects inseguros) e impor lista branca fechada de `target_routing_key` e `target_event_type`.

---

## 4. Descobertas de Severidade Alta (P1)

1. **Logout no Frontend não revoga sessão no servidor** (`Header.tsx`, `SessionIdleWatcher.tsx`, `authStore.ts`).
2. **Assinatura HMAC `gateway_signature` não vincula cabeçalhos `X-Resolved-*` e assume `ENFORCE_GATEWAY_SIGNATURE=false` por omissão nos serviços Rust** (`Backend/gateway_signature/src/lib.rs`, `Kudiba*/src/config.rs`).
3. **MFA sem bloqueio de força bruta/anti-replay e `require_mfa_for_admins` não aplicado** (`KudibaAuth/authenticate_user.py`, `totp_service.py`).
4. **Re-emparelhamento cloud público sem validação de estado em `KudibaHardwareBridge`** (`POST /pair/cloud`).
5. **Chave simétrica `JWT_SECRET` partilhada por 5 serviços** (recomenda-se migração para `EdDSA`/`RS256`).
6. **XSS armazenado em 5 fluxos de impressão/exportação do Frontend** (`InventoryView.tsx`, `TreasuryView.tsx`, `proformaPdfExporter.ts`, `receiptPdfExporter.ts`, `financialStatementsExporter.ts`).
7. **Ausência de RBAC em `KudibaAccounting`, `KudibaInventory` e mutações financeiras do `KudibaTreasury`; papel `AUDITOR` com escrita em `KudibaInvoicing`**.
8. **IDOR em extratos bancários e RLS incompleto no `KudibaTreasury`** (`statement_commands.rs`, `main.rs`).
9. **SSRF/Enumeração de BD e passwords em texto claro em `KudibaAuth` (`/tenant/database-connections*`)**.
10. **Fallback de `tenant_id` pelo corpo JSON em eventos de Inventário** (`KudibaInventory/routes.rs`).
11. **Escalada via edição de permissões de papel e anonimização cross-tenant em `KudibaAuth`** (`manage_roles.py`, `manage_privacy.py`).
12. **Autenticação fraca de Webhooks e falta de validação de segredos em produção em `KudibaIntegrations` e `KudibaPayroll`**.
13. **Crash do Gateway em produção por CORS inválido no `tower-http`** (`allow_credentials(true)` + `allow_headers(Any)` em `Backend/gateway/src/server.rs:254-277`).
14. **Rate-limiting partilhado por IP único do proxy (risco de DoS global de login e contorno via `X-Tenant-ID`)** (`Backend/gateway/src/middleware/ratelimit.rs`, `server.rs`).
15. **Papéis aplicacionais PostgreSQL são *owners* das tabelas** (`Backend/deploy/17-application-role.sql`), podendo desativar RLS/triggers via DDL.
16. **Endurecimento de produção omitido em 6 serviços no `docker-compose.prod.yml` e perda de cabeçalhos de segurança no `Frontend/nginx-ssl.conf`**.
17. **Segredos de produção expostos em `env:` global no `.github/workflows/docker.yml` e auditorias ignoradas no `ci.yml`**.
18. **Alteração indevida de saldos bancários em transferências no `KudibaTreasury`** (`transfer_commands.rs`: `fee_amount` negativo e `source_type` não validado).
19. **Injeção XML no SAF-T de Contabilidade e edição in-place de lançamentos `POSTED` sem auditoria** (`KudibaAccounting`).
20. **Notas de Crédito sem teto acumulado/TOCTOU e `/fiscal/sign` ignorando `ALLOW_LOCAL_CONTINGENCY`** (`KudibaInvoicing`).
21. **`MarkPayslipPaidUseCase` apaga os restantes recibos do período ao marcar 1 recibo como pago** (`KudibaPayroll`).
22. **Injeção CRLF no exportador PS2 e XML ReportLab em recibos de salário** (`KudibaPayroll`).
23. **Injeção de bytes de controlo ESC/POS na `KudibaHardwareBridge`** (`escp.rs`).
24. **Trilhas de auditoria sem ator real / `AttributeError` em `KudibaPayroll` e `KudibaBackoffice`**.

---

## 5. Descobertas de Severidade Média e Baixa (P2 / P3)

- **P2**: Cache de idempotência partilhada no tenant sem `user_id`/hash do corpo (`idempotency.rs`); `access_log_middleware` regista sempre `user_id="anonymous"`; `/status` e `/health/services` expõem topologia interna a qualquer utilizador autenticado; buffering de respostas sem limite no proxy do Gateway e `SaftJobRegistry` sem limite em RAM + contexto RLS perdido em `tokio::spawn`; reutilização de `INTERNAL_GATEWAY_SECRET` na Hardware Bridge e contorno de lockout em `/pair/challenge`; URL da Hardware Bridge não validada no Frontend + tokens/PII em Web Storage; injeção de fórmulas em exportações CSV/Excel; CORS `*` com credenciais em Payroll/Integrations; `KudibaBackoffice` sem blacklist Redis; vazamento de exceções em HTTP 500; colisão de pasta em `storage_location`; listagens sem paginação e `/public/website/leads` sem rate-limit; fecho duplicado de exercício fiscal e panic em `fiscal_year` inválido; condição de corrida em sangrias de caixa; enumeração de terminais POS e estado de conta; Swagger exposto em produção com CDN sem SRI; `.dockerignore` incompleto; `docker-compose.gateway.yml` com Redis sem password; Frontend Nginx e `db-init` como `root`.
- **P3**: `jti`/`iat`/`iss`/`aud` não obrigatórios no Gateway; `/metrics` público no Gateway; potencial overflow `limit + offset` em `aggregation.rs`; `Authorization` anexado sem validar origem no `apiClient` e download de binário sem validar SHA-256; upload de `image/svg+xml` em logótipos; dependências Python sem lockfile e `RUST_LOG=debug` nos Dockerfiles; `X-Real-IP` reencaminhado no proxy; ausência de réplica offsite de backups.

---

## 6. Plano de Remediação Prioritário

- **Sprint 1 (P0 — Concluído e testado)**: `SYSADMIN` & `restore-file` (`KudibaAuth`), bloqueio `/api/v1/*/internal` + chave S2S (`Gateway`/`Treasury`), correção CORS + `TRUSTED_PROXY_CIDRS`/rate-limit (`Gateway` + `Frontend/nginx.conf`), autenticação gRPC (`KudibaInvoicing`) + cabeçalhos `X-Resolved-*` no `gateway_signature` e `ENFORCE_GATEWAY_SIGNATURE=true` em produção, SSRF + allowlist RabbitMQ (`KudibaIntegrations`), RBAC `Payroll`/`Integrations`, papéis PostgreSQL `NOBYPASSRLS` sem `SUPERUSER`/`OWNER`, `docker-compose.prod.yml` e `.dockerignore`.
- **Sprint 2 (P1 — Concluído e testado)**: RBAC `Accounting`/`Inventory`/`Treasury`/`Invoicing`, correções de integridade financeira/fiscal (transferências, extratos/RLS `Treasury`, notas de crédito, `/fiscal/sign`, lançamentos automáticos & fecho `Accounting`, SAF-T XML contabilístico, `MarkPayslipPaid`, PS2/PDF, re-emparelhamento & ESC/POS `HardwareBridge`), `KudibaAuth` (lockout em falhas MFA, `/database-connections*` restrito a superadmin, escalada em permissões de perfil, anonimização cross-tenant), `KudibaIntegrations` (webhook tempo constante + segredos prod), `KudibaBackoffice` (HTTP 500 sanitizado), Frontend (XSS nos 5 fluxos de impressão/exportação, CSV formula injection, logout no servidor), `nginx-ssl.conf`, CI/CD (`docker.yml`/`ci.yml`), `CODEOWNERS` e proteção da branch `main` no GitHub.
- **Sprint 3 (P2/P3)**: JWT assimétrico (`EdDSA`/`RS256`), hardening MFA, idempotência/access-log/streaming no Gateway, desativação de Swagger em produção, migração de `access_token` para memória, backups offsite imutáveis.
