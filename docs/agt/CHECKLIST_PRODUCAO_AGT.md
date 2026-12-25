# Checklist de Passagem para Produção — Kudiba ERP & Facturação Electrónica AGT

Este documento consolida os passos obrigatórios de hardening, configuração e validação antes de ativar o ambiente de produção da AGT (`https://sifp.minfin.gov.ao/sigt/fe/v1`).

---

## 1. Pré-requisitos Administrativos na AGT

- [ ] Submeter o [RELATORIO_TESTES_HOMOLOGACAO_AGT.md](./RELATORIO_TESTES_HOMOLOGACAO_AGT.md) à AGT com os protocolos validados em homologação (`202600004173769`, `202600004173770`, `202600004174048`, `202600004174049`, `202600004174130`, `202600004174131`) e a série `FT7826S14550C`.
- [ ] Obter da AGT as credenciais Basic Auth de **Produção** (`AGT_USERNAME`, `AGT_PASSWORD`) e confirmar a chave pública do software associada ao certificado `FE/528/AGT/2026`.
- [ ] *(Opcional)* Caso pretenda emitir **Notas de Débito (`ND`)** ou **Recibos (`RC`)** em Facturação Electrónica, solicitar no Portal do Parceiro AGT a extensão do escopo do certificado `FE/528/AGT/2026` (atualmente homologado para `FT`, `FR` e `NC`).

---

## 2. Hardening de Segredos e Variáveis de Ambiente

Usar [`.env.production.example`](../../.env.production.example) como base e garantir **segredos únicos gerados com `openssl rand -hex 32`**:

- [ ] `ENVIRONMENT=production`
- [ ] `JWT_SECRET` (mín. 32 bytes, diferente de desenvolvimento)
- [ ] `INTERNAL_GATEWAY_SECRET` (mín. 32 bytes, partilhado pelo Gateway e todos os microserviços com `ENFORCE_GATEWAY_SIGNATURE=1`)
- [ ] `AGT_KEY_ENCRYPTION_KEY` dedicada (evita derivação de fallback a partir de `INTERNAL_GATEWAY_SECRET`)
- [ ] `AGT_CALLBACK_TOKEN` definido (protege `POST /api/v1/agt/callback` contra chamadas não autorizadas)
- [ ] `AGT_PLATFORM_URL=https://sifp.minfin.gov.ao/sigt/fe/v1`
- [ ] `AGT_SOFTWARE_PRIVATE_KEY_PATH` / `AGT_RSA_PRIVATE_KEY_PATH` montada em volume read-only (`chmod 400`), nunca versionada no Git
- [ ] Passwords dedicadas em PostgreSQL (`POSTGRES_PASSWORD`, `KUDIBA_APP_PASSWORD`) e RabbitMQ (`RABBITMQ_DEFAULT_PASS`)
- [ ] Confirmar que `BOOTSTRAP_SYSADMIN_ENABLED` está desativado em produção

---

## 3. Segurança de Base de Dados & Rede

- [ ] Executar `make apply-rls` e `make apply-application-roles` para aplicar Row-Level Security e papéis sem `BYPASSRLS`.
- [ ] Confirmar que apenas o API Gateway (`:8080`) / Reverse Proxy TLS (`:443`) está exposto ao exterior; `KudibaInvoicing`, `KudibaAuth`, `KudibaInventory`, `KudibaTreasury`, `KudibaAccounting`, `KudibaPayroll`, `KudibaIntegrations`, `KudibaBackoffice`, PostgreSQL, Redis e RabbitMQ ficam apenas na rede interna.
- [ ] Configurar TLS (HTTPS) com certificado válido no domínio público e registar `https://<dominio>/api/v1/agt/callback` (com header `X-AGT-Callback-Token`) caso a AGT utilize callbacks push.
- [ ] Configurar backups automáticos encriptados do PostgreSQL (incluindo `kudiba_core.tenant_agt_keys`, `kudiba_core.invoices` e `kudiba_core.agt_submissions`).

---

## 4. Onboarding de Cada Cliente (Tenant) em Produção

Para cada empresa que adira à Facturação Electrónica:

1. Importar a chave privada RSA-2048 do contribuinte (gerada/registada no Portal AGT) via `PUT /api/v1/fiscal/agt/key` (ou ecrã *Definições → Certificação AGT*).
2. Ativar o modo `FE_ENABLED` com a data oficial de adesão (`PUT /api/v1/fiscal/agt/mode`).
3. Solicitar as séries fiscais oficiais de produção via `POST /api/v1/fiscal/agt/series` (`FT` normal + contingência `C`, `FR`, `NC`).
4. Confirmar o regime de IVA (`REGIME_GERAL`, `REGIME_SIMPLIFICADO` ou `REGIME_EXCLUSAO`) em `POST /api/v1/fiscal/tax-regime`.
5. Emitir uma fatura piloto, confirmar `status=VALIDATED` (`resultCode=0`, `documentStatus=V`) e validar o PDF/QR e o SAF-T (AO).

---

## 5. Distribuição do `KudibaHardwareBridge`

- Para próximas versões do agente local (`release-artifacts/kudiba-hardware-bridge-*`), publicar os binários compilados via **GitHub Releases** (com checksum SHA-256) e apontar `KUDIBA_BRIDGE_RELEASE_URL` / `BRIDGE_RELEASE_DIR` para esse artefacto, evitando acumular binários no histórico do repositório Git.
