# Segurança Cibernética e Protecção de Dados — Kudiba ERP

Guia técnico e operacional de segurança defensiva e conformidade com a **Lei n.º 22/11 (Lei da Protecção de Dados Pessoais — APD Angola)** e o **Decreto Presidencial n.º 71/25 (Facturação Electrónica AGT)**.

---

## 1. Arquitectura Defensiva por Camadas

| Camada | Controlo Implementado | Ficheiro de Referência |
|---|---|---|
| **Perímetro / Rede** | Redis protegido com `--requirepass` e `REDIS_PASSWORD` obrigatório em produção; portas de DB/Redis/RabbitMQ/Kafka restritas a `127.0.0.1` em dev e removidas (`!reset []`) em produção; containers `no-new-privileges:true` e não-root (`kudiba`). | `docker-compose.yml`, `docker-compose.prod.yml` |
| **HTTP / Browser** | Security headers no Gateway (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store` em `/api/*`, `HSTS` em produção) e no Nginx sem quebra de herança em `location /api/` e `/login`; CSP sem `'unsafe-eval'`. | `Backend/gateway/src/middleware/security_headers.rs`, `Frontend/nginx.conf` |
| **Zero-Trust Interno** | Sanitização de headers `X-Resolved-*` à entrada + assinatura HMAC-SHA256 por pedido (`INTERNAL_GATEWAY_SECRET` ≥ 32 bytes) + RLS PostgreSQL por `tenant_id`. | `Backend/gateway/src/middleware/mod.rs`, `Backend/deploy/16-row-level-security.sql` |
| **Callback AGT** | Fail-closed em produção (`503` se `AGT_CALLBACK_TOKEN` não configurado); validação constant-time apenas via header (`X-AGT-Callback-Token` ou `Authorization: Bearer`), rejeitando tokens em query string em produção. | `Backend/services/KudibaInvoicing/src/presentation/http/routes.rs` |
| **Sessão & Identidade** | Argon2id + bloqueio progressivo contra brute-force + `refresh_token` rotativo apenas em cookie `HttpOnly; Secure; SameSite=Strict` (nunca em `localStorage`) + `access_token` limitado a `sessionStorage`/memória + 2FA TOTP (RFC 6238) com códigos de recuperação de uso único. | `Backend/services/KudibaAuth/src/infrastructure/security/totp_service.py`, `Frontend/src/stores/authStore.ts`, `Frontend/src/api/client.ts` |
| **Cofres & Backups** | Chaves RSA AGT por tenant cifradas em AES-256-GCM + AAD (`tenant_id`) + `Zeroizing`; backups lógicos cifrados em AES-256-GCM com `BACKUP_ENCRYPTION_KEY` obrigatória e distinta de `JWT_SECRET` em produção; colunas sensíveis excluídas da exportação. | `Backend/services/KudibaInvoicing/src/infrastructure/crypto/key_vault.rs`, `Backend/services/KudibaAuth/src/infrastructure/backup/` |
| **Observabilidade Segura** | Redação automática de PII e credenciais nos logs (BI angolano, IBAN `AO06...`, emails, JWTs, passwords/tokens) no Gateway e em todos os serviços Python. | `Backend/gateway/src/middleware/access_log.rs`, `Backend/services/*/src/infrastructure/security/pii_redaction.py` |
| **CI de Segurança** | Gitleaks (deteção de segredos), `cargo audit`, `pip-audit`, `npm audit` e suites de testes de todos os serviços no CI. | `.github/workflows/ci.yml` |

---

## 2. Conformidade Lei n.º 22/11 (APD) vs. Guarda Fiscal AGT (5 Anos)

A **Lei n.º 22/11** garante aos titulares os direitos **ARCO** (Acesso, Retificação, Cancelamento/Anonimização e Oposição). Contudo, o **Decreto Presidencial n.º 71/25** impõe a conservação íntegra de documentos fiscais e trilhas de auditoria durante **5 anos**.

O Kudiba resolve esta exigência através de **anonimização com preservação referencial**:

1. **Direito de Acesso / Portabilidade (`GET /api/v1/auth/privacy/my-data`)**
   - Devolve todos os dados pessoais do utilizador autenticado, organizações vinculadas e aviso explícito sobre retenção fiscal obrigatória de 5 anos (sem expor hashes de password nem segredos MFA).
2. **Direito ao Cancelamento / Anonimização (`POST /api/v1/auth/privacy/users/{user_id}/anonymize`)**
   - Exige permissão `users:manage`, impede auto-anonimização e protege contas `SYSADMIN`.
   - Revoga imediatamente todos os *refresh tokens* do titular.
   - Substitui nome, email e telefone por identificadores anonimizados (`anon-<id>@anonymized.kudiba.local`), remove segredos MFA e desactiva a conta.
   - **Preserva o UUID do registo** para que facturas, recibos, folhas salariais históricas, hashes RSA encadeados e auditoria fiscal AGT permaneçam íntegros e verificáveis durante os 5 anos legais.
3. **Contactos CRM (`Backend/deploy/43-crm-privacy-automation.sql`)**
   - Registo granular de consentimento por canal (`consent_email`, `consent_whatsapp`, `consent_phone`), base legal (`consent_legal_basis`) e anonimização auditada (`anonymized_at`, `anonymized_by`).

---

## 3. Política de Rotação de Segredos

| Segredo | Frequência Recomendada | Impacto / Procedimento |
|---|---|---|
| `JWT_SECRET` | 90 dias (ou imediato em incidente) | Invalida *access tokens* activos; utilizadores renovam ou voltam a autenticar. |
| `INTERNAL_GATEWAY_SECRET` | 90 dias | Actualizar em simultâneo no Gateway e microsserviços (rolling restart). |
| `REDIS_PASSWORD` | 90 dias | Actualizar em `gateway-redis`, `gateway` e `auth`. |
| `AGT_CALLBACK_TOKEN` | 180 dias | Coordenar troca com configuração de callback na AGT. |
| `AGT_KEY_ENCRYPTION_KEY` | Apenas com migração de envelope | Re-cifrar `tenant_fiscal_settings.encrypted_private_key` antes de remover a chave antiga. |
| `BACKUP_ENCRYPTION_KEY` | Anual (guardar chave anterior em cofre offline) | Necessária para decifrar backups históricos dentro da janela de retenção. |
| `MFA_ENCRYPTION_KEY` | Apenas com re-cifra ou reset 2FA | Chave dedicada AES-256-GCM para segredos TOTP. |

---

## 4. Playbook de Resposta a Incidentes

### Fase A — Contenção Imediata (0–30 minutos)
1. **Comprometimento de conta de utilizador / admin:**
   - Suspender conta (`PATCH /api/v1/auth/users/{id}/status` -> `SUSPENDED`) ou forçar reset de password (revoga todas as sessões e adiciona JWT à blacklist no Redis).
   - Verificar logs de auditoria (`GET /api/v1/fiscal/system-audit-trail` e `GET /api/v1/auth/audit-logs`).
2. **Suspeita de fuga de credenciais de infraestrutura / API:**
   - Rodar imediatamente `JWT_SECRET`, `INTERNAL_GATEWAY_SECRET`, `REDIS_PASSWORD`, `POSTGRES_PASSWORD` e `AGT_CALLBACK_TOKEN`.
   - Executar `FLUSHDB` no Redis do Gateway após rotação para invalidar sessões em cache.
3. **Ataque DDoS / abuso de endpoint:**
   - Confirmar que o Redis de rate-limit está saudável (`/ready`) e aplicar bloqueio de IP no reverse proxy/WAF perimetral.

### Fase B — Investigação e Evidências (30 min – 24 horas)
1. Preservar logs correlacionados por `X-Correlation-ID` e `X-Resolved-Tenant-ID`.
2. Verificar integridade fiscal:
   - Confirmar cadeia de hashes RSA das facturas emitidas no período afectado.
   - Validar que nenhum backup não autorizado foi descarregado em `kudiba_core.tenant_backups`.

### Fase C — Notificação Legal e Recuperação (24 – 72 horas)
1. **Agência de Protecção de Dados (APD — Angola):** em caso de violação de dados pessoais com risco para titulares, preparar relatório técnico com âmbito, categorias de dados afectados (ex.: BI, IBAN, contactos), medidas de contenção e notificação aos titulares afectados.
2. **AGT:** em caso de suspeita de comprometimento da chave privada RSA do contribuinte ou do software certificado, revogar a chave e emitir novo par de chaves junto da AGT.
3. **Pós-incidente:** documentar causa raiz, adicionar teste de regressão no CI e rever permissões RBAC + activação obrigatória de 2FA para contas privilegiadas.

---

## 5. Comando de Deploy Seguro em Produção

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```
