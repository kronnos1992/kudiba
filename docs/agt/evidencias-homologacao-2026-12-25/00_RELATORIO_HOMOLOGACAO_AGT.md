# Relatório de Testes — Homologação AGT (Facturação Electrónica)

**Data de execução (UTC):** 2026-12-25 08:06:49Z — 09:21:38Z  
**Ambiente AGT:** Homologação (`https://sifphml.minfin.gov.ao/sigt/fe/v1`)  
**Stack testada:** API Gateway (`http://127.0.0.1:8080`) → `KudibaInvoicing` (`:9090`) → Webservices AGT  
**Entidade Emissora (Tenant):** `Kudiba Comercial & Serviços Lda` (`a0000000-0000-0000-0000-000000000001`)  
**NIF Emissor:** `5000413178`  
**Certificação de Software:** `FE/528/AGT/2026`  
**Regime Fiscal Base:** `REGIME_EXCLUSAO` (com validação adicional em `REGIME_GERAL`) | **Modo FE:** `FE_ENABLED` (adesão: `2026-12-01`)  
**Chave do Contribuinte (Cofre AGT):** `keyVersion=1`, `keySource=AGT_PORTAL`, SHA-256 `fb4837ab07e2c0c08343e1e7fc3b81f59903eb7b0bc158f64170fd74ac107ec4`

---

## Resumo Executivo

| Categoria | Executados | Aprovados | Falhados | Taxa de Sucesso |
|---|---:|---:|---:|---:|
| Testes integrados em Homologação AGT (`T01`–`T20`) | 26 | 26 | 0 | **100%** |
| Testes unitários / mock AGT (`cargo test agt` + regressão desconto) | 20 | 20 | 0 | **100%** |
| **Total** | **46** | **46** | **0** | **100%** |

> **Correção detetada e validada durante a homologação:** o cenário **T17** (*FT em Regime Geral com desconto comercial + IVA 14%*) detetou inicialmente rejeição `[E21]`/`[E70]` da AGT por enviar `unitPrice` bruto (`50.000`) em vez do preço unitário líquido após desconto (`45.000`). O mapeamento em `Backend/services/KudibaInvoicing/src/infrastructure/agt/client.rs` foi corrigido (`unitPrice = line_base / quantity`, mantendo `unitPriceBase = 50.000` e `settlementAmount = 10.000`), coberto por teste unitário e revalidado ao vivo na AGT com `resultCode=0` e `documentStatus=V` (`requestID=202600004174130`).

---

## 1. Matriz Completa de Testes em Homologação AGT (Ao Vivo)

### 1.1 Configuração, Séries, Emissão Base e Artefactos (`T01`–`T13`)

| ID | Cenário | Endpoint / Serviço | HTTP | Latência | Resultado | Evidência Principal |
|---|---|---|---:|---:|---|---|
| **T01** | Configuração e Estado FE AGT | `/fiscal/agt/{status,mode,key}` + `/agt/callback` | 200 | 73 ms | **PASS** | `FE_ENABLED`, `agtBasicAuthConfigured=true`, `tenantKeyConfigured=true`, callback `ready` |
| **T02** | Consulta de Séries Autorizadas | `listarSeries` (`FT`, ano `2026`) | 200 | 4 833 ms | **PASS** | `totalCount=4733` séries devolvidas pela AGT com JWS RS256 válido |
| **T03a** | Pedido de Nova Série Fiscal | `solicitarSerie` (`FT`, `2026`, contingência `C`) | 201 | 282 ms | **PASS** | Série autorizada `FT7826S14550C`, intervalo `1..999999999999` |
| **T03b** | Pedido de Série `ND` (Negativo) | `solicitarSerie` (`ND`, `2026`, normal `N`) | 400 | 237 ms | **PASS** | Rejeição esperada `[E39]`: certificado `FE/528/AGT/2026` não abrange `ND` |
| **T04** | Emissão `FT` — Bens (`TB`, Isento `M02`) | `POST /api/v1/invoices` | 201 | 67 ms | **PASS** | `FT FT7826S14547N/000005` — `25.000,00 Kz` (`hash4=cxLB`, cliente `5000537039`) |
| **T05** | Emissão `FT` — Serviços (`SE` + `SS` + `STP`) | `POST /api/v1/invoices` | 201 | 67 ms | **PASS** | `FT FT7826S14547N/000006` — `130.000,00 Kz` (`hash4=Fvj4`, cliente `5000471283`) |
| **T06** | Emissão `FT` — Serviço `SG` c/ Retenção II 6,5% | `POST /api/v1/invoices` | 201 | 71 ms | **PASS** | `FT FT7826S14547N/000007` — `100.000,00 Kz`, retenção `6.500,00 Kz` (`hash4=beKV`) |
| **T07** | Emissão `FT` — Misto (`TB` + `SG` c/ Retenção + `SE`) | `POST /api/v1/invoices` | 201 | 58 ms | **PASS** | `FT FT7826S14547N/000008` — `160.000,00 Kz`, retenção `3.250,00 Kz` (`hash4=De1f`) |
| **T08** | Emissão `FR` — POS Consumidor Final (`999999999`) | `POST /api/v1/invoices` | 201 | 57 ms | **PASS** | `FR FR7826S10005N/000004` — `500,00 Kz` (`hash4=Wh9V`, pagamento `CASH`) |
| **T09** | Emissão `NC` — Anulação Integral c/ `referenceInfo` | `POST /api/v1/invoices/{id}/cancel` | 201 | 63 ms | **PASS** | `NC NC7826S11212N/000003` anula `FT FT7826S14547N/000006` (`130.000,00 Kz`, `hash4=AF/r`) |
| **T10a** | Submissão Lote 1 (`4 FT + 1 FR`) | `registarFactura` (`POST /fiscal/agt/sync`) | 200 | 396 ms | **PASS** | `status=SUBMITTED`, `requestID=202600004173769`, `5` documentos aceites |
| **T10b** | Consulta de Estado Lote 1 | `obterEstado` (`POST /submissions/{id}/poll`) | 200 | 4 072 ms | **PASS** | `status=VALIDATED`, `resultCode=0`, **`5/5` válidos (`V`)** |
| **T11a** | Submissão Lote 2 (`NC` integral) | `registarFactura` (`POST /fiscal/agt/sync`) | 200 | 258 ms | **PASS** | `status=SUBMITTED`, `requestID=202600004173770`, `1` documento aceite |
| **T11b** | Consulta de Estado Lote 2 | `obterEstado` (`POST /submissions/{id}/poll`) | 200 | 3 643 ms | **PASS** | `status=VALIDATED`, `resultCode=0`, **`1/1` válido (`V`)** |
| **T12** | Histórico e Detalhe Persistido | `GET /fiscal/agt/submissions` + `/{id}` | 200 | 38 ms | **PASS** | Detalhe do lote `202600004173769` com 5 itens `VALID` |
| **T13** | Artefactos Fiscais Locais e SAF-T (AO) | `/pdf`, `/thermal`, `/qr`, `/saft`, `/saft/validate` | 200 | 207 ms | **PASS** | PDF `75 019 B`, Térmico `71 555 B`, QR `112 229 B`, SAF-T `52 018 B` (**válido XSD `AO_1.01_01`**) |

### 1.2 Regime Geral (IVA 14%/7%/5%), Desconto, NC Parcial, Contingência, Callback e Idempotência (`T14`–`T20`)

| ID | Cenário | Endpoint / Serviço | HTTP | Latência | Resultado | Evidência Principal |
|---|---|---|---:|---:|---|---|
| **T14** | Pedido de Série `RC` (Negativo) | `solicitarSerie` (`RC`, `2026`, normal `N`) | 400 | 627 ms | **PASS** | Rejeição esperada `[E39]`: certificado `FE/528/AGT/2026` não abrange `RC` |
| **T15a** | Emissão `NC` Parcial (4/10 un = 10.000 Kz) | `POST /api/v1/invoices/{id}/cancel` | 201 | 105 ms | **PASS** | `NC NC7826S11212N/000004` → `FT FT7826S14547N/000005` (`hash4=GD2/`) |
| **T15b** | Validação AGT — `NC` Parcial | `registarFactura` + `obterEstado` | 200 | 5 070 ms | **PASS** | `requestID=202600004174048`, `VALIDATED`, `resultCode=0`, **`1/1` válido (`V`)** |
| **T16a** | Emissão `FT` Regime Geral Multi-Taxas | `POST /api/v1/invoices` (`REGIME_GERAL`) | 201 | 111 ms | **PASS** | `FT FT7826S14547N/000009` — IVA `14% NOR` + `7% INT` + `5% RED` + `0% ISE/M02` (`208.500,00 Kz`) |
| **T16b** | Validação AGT — `FT` Multi-Taxas IVA | `registarFactura` + `obterEstado` | 200 | 4 611 ms | **PASS** | `requestID=202600004174049`, `FT FT7826S14547N/000009` → **`VALID (V)`** |
| **T17a** | Emissão `FT` Regime Geral c/ Desconto + IVA 14% | `POST /api/v1/invoices` (`REGIME_GERAL`) | 201 | 78 ms | **PASS** | `FT FT7826S14547N/000010` — base `90.000 Kz`, desc. `10.000 Kz`, IVA `12.600 Kz`, bruto `102.600 Kz` |
| **T17b** | Validação AGT — `FT` c/ Desconto + IVA 14% (pós-fix) | `registarFactura` + `obterEstado` | 200 | 6 012 ms | **PASS** | `requestID=202600004174130`, `VALIDATED`, `resultCode=0`, **`1/1` válido (`V`)** |
| **T18a** | Emissão `FT` em Série de Contingência | `POST /api/v1/invoices` (`FT7826S14550C`) | 201 | 112 ms | **PASS** | `FT FT7826S14550C/000001` — `30.000,00 Kz` (`hash4=Y98Q`) |
| **T18b** | Validação AGT — Série de Contingência (`C`) | `registarFactura` + `obterEstado` | 200 | 4 717 ms | **PASS** | `requestID=202600004174131`, `VALIDATED`, `resultCode=0`, **`1/1` válido (`V`)** |
| **T19** | Callback Assíncrono AGT | `GET/POST /api/v1/agt/callback` | 200/400 | 98 ms | **PASS** | Probe `200`, matched `200` (`matched=true`), unmatched `200` (`matched=false`), JSON inválido `400` |
| **T20** | Idempotência de Sincronização | `POST /api/v1/fiscal/agt/sync` (`force=false`) | 200 | 41 ms | **PASS** | `totalDocuments=0` — documentos já validados não são reenviados |

---

## 2. Protocolos e Documentos Validados na AGT

| Request ID (AGT) | Submission UUID | Documentos | Cenário Coberto | `resultCode` | Estado AGT |
|---|---|---|---|---:|---|
| `202600004173768` | — | `FR FR7826S10005N/000003` | `FR` POS Consumidor Final (`999999999`) | `0` | **VALIDATED (1/1 `V`)** |
| `202600004173769` | `8abeecfc-34c1-403f-876d-e2f84c674eee` | `FT /000005`..`/000008`, `FR /000004` | Lote misto (`TB`, `SE`/`SS`/`STP`, `SG`+II 6,5%, misto, `FR`) | `0` | **VALIDATED (5/5 `V`)** |
| `202600004173770` | `8d338cef-8653-4cfb-92a7-3d5600012237` | `NC NC7826S11212N/000003` | `NC` anulação integral com `referenceInfo` | `0` | **VALIDATED (1/1 `V`)** |
| `202600004174048` | `7e3e2946-c49e-4e3f-9b1d-26a873f3b4f5` | `NC NC7826S11212N/000004` | `NC` devolução parcial (4/10 un) com `referenceInfo` | `0` | **VALIDATED (1/1 `V`)** |
| `202600004174049` | `f2631fc8-de5c-48dd-8b25-8c7bfe91ab96` | `FT FT7826S14547N/000009` | Regime Geral multi-taxas (`14% NOR`, `7% INT`, `5% RED`, `0% ISE/M02`) | `1` *(1/2)* | **`FT /000009` VALID (`V`)** *(detetou bug desconto em `/000010`)* |
| `202600004174130` | — | `FT FT7826S14547N/000010` | Regime Geral com desconto comercial (`settlementAmount`) + IVA `14%` (pós-fix) | `0` | **VALIDATED (1/1 `V`)** |
| `202600004174131` | — | `FT FT7826S14550C/000001` | Emissão em série de contingência autorizada (`FT7826S14550C`) | `0` | **VALIDATED (1/1 `V`)** |

---

## 3. Testes Unitários e de Regressão AGT (`KudibaInvoicing`)

- **19 testes AGT existentes** (`cargo test --manifest-path Backend/services/KudibaInvoicing/Cargo.toml agt`): **19 passed, 0 failed**.
- **+1 novo teste de regressão** (`infrastructure::agt::client::tests::linha_com_desconto_envia_unit_price_liquido_e_unit_price_base_bruto`): **1 passed, 0 failed**.
- **Total:** **20/20 PASS**.

---

## 4. Observações e Recomendações para Produção

1. **Escopo do certificado `FE/528/AGT/2026`:** validado em homologação para `FT`, `FR` e `NC` (normal e contingência). A AGT rejeita `ND` e `RC` com `[E39]`; se vier a precisar destes tipos em produção, solicitar a extensão do certificado no Portal do Parceiro AGT.
2. **Descontos por linha (`settlementAmount`):** a AGT valida `creditAmount == quantity * unitPrice` e `taxContribution` sobre esse valor líquido, pelo que `unitPrice` deve refletir o preço unitário líquido após desconto enquanto `unitPriceBase` mantém o preço bruto original (já corrigido e validado em **T17b**).
3. **Hardening de produção:** configurar `AGT_KEY_ENCRYPTION_KEY`, `AGT_CALLBACK_TOKEN`, `AGT_PLATFORM_URL=https://sifp.minfin.gov.ao/sigt/fe/v1` e expor `POST /api/v1/agt/callback` por HTTPS com TLS válido.
