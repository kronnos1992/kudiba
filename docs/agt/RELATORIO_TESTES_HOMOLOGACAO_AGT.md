# Relatório de Testes — Homologação AGT (Facturação Electrónica)

**Data de execução (UTC):** 2026-12-25 08:06:49Z  
**Ambiente AGT:** Homologação (`https://sifphml.minfin.gov.ao/sigt/fe/v1`)  
**Stack testada:** API Gateway (`http://127.0.0.1:8080`) → `KudibaInvoicing` (`:9090`) → Webservices AGT  
**Entidade Emissora (Tenant):** `Kudiba Comercial & Serviços Lda` (`a0000000-0000-0000-0000-000000000001`)  
**NIF Emissor:** `5000413178`  
**Certificação de Software:** `FE/528/AGT/2026`  
**Regime Fiscal:** `REGIME_EXCLUSAO` | **Modo FE:** `FE_ENABLED` (adesão: `2026-12-01`)  
**Chave do Contribuinte (Cofre AGT):** `keyVersion=1`, `keySource=AGT_PORTAL`, SHA-256 `fb4837ab07e2c0c08343e1e7fc3b81f59903eb7b0bc158f64170fd74ac107ec4`

---

## Resumo Executivo

| Categoria | Executados | Aprovados | Falhados | Taxa de Sucesso |
|---|---:|---:|---:|---:|
| Testes integrados em Homologação AGT (`T01`–`T13`) | 16 | 16 | 0 | **100%** |
| Testes unitários / mock AGT (`cargo test agt`) | 19 | 19 | 0 | **100%** |
| **Total** | **35** | **35** | **0** | **100%** |

> Todos os serviços oficiais AGT testados (`listarSeries`, `solicitarSerie`, `registarFactura`, `obterEstado`), todos os tipos de documentos certificados (`FT`, `FR`, `NC` com `referenceInfo`), todos os tipos de operação (`TB`, `SG`, `SE`, `SS`, `STP`), retenção na fonte (`II` 6,5%) e os artefactos fiscais locais (`PDF A4`, `Talão Térmico`, `QR Code AGT`, `SAF-T AO` validado em XSD `AO_1.01_01`) passaram com **0 rejeições inesperadas**.

---

## 1. Matriz de Testes em Homologação AGT (Ao Vivo)

| ID | Cenário | Endpoint / Serviço | HTTP | Latência | Resultado | Evidência Principal |
|---|---|---|---:|---:|---|---|
| **T01** | Configuração e Estado FE AGT | `/fiscal/agt/{status,mode,key}` + `/agt/callback` | 200 | 73 ms | **PASS** | `FE_ENABLED`, `agtBasicAuthConfigured=true`, `tenantKeyConfigured=true`, callback `ready` |
| **T02** | Consulta de Séries Autorizadas | `listarSeries` (`FT`, ano `2026`) | 200 | 4 833 ms | **PASS** | `totalCount=4733` séries devolvidas pela AGT com JWS RS256 válido |
| **T03a** | Pedido de Nova Série Fiscal | `solicitarSerie` (`FT`, `2026`, contingência `C`) | 201 | 282 ms | **PASS** | Série autorizada `FT7826S14550C`, intervalo `1..999999999999` |
| **T03b** | Pedido de Série Não Certificada (Negativo) | `solicitarSerie` (`ND`, `2026`, normal `N`) | 400 | 237 ms | **PASS** | Rejeição esperada `[E39]`: certificado `FE/528/AGT/2026` não abrange tipo `ND` |
| **T04** | Emissão `FT` — Bens (`TB`, Isento `M02`) | `POST /api/v1/invoices` | 201 | 67 ms | **PASS** | `FT FT7826S14547N/000005` — `25.000,00 Kz` (`hash4=cxLB`, cliente `5000537039`) |
| **T05** | Emissão `FT` — Serviços (`SE` + `SS` + `STP`) | `POST /api/v1/invoices` | 201 | 67 ms | **PASS** | `FT FT7826S14547N/000006` — `130.000,00 Kz` (`hash4=Fvj4`, cliente `5000471283`) |
| **T06** | Emissão `FT` — Serviço `SG` c/ Retenção II 6,5% | `POST /api/v1/invoices` | 201 | 71 ms | **PASS** | `FT FT7826S14547N/000007` — `100.000,00 Kz`, retenção `6.500,00 Kz` (`hash4=beKV`) |
| **T07** | Emissão `FT` — Misto (`TB` + `SG` c/ Retenção + `SE`) | `POST /api/v1/invoices` | 201 | 58 ms | **PASS** | `FT FT7826S14547N/000008` — `160.000,00 Kz`, retenção `3.250,00 Kz` (`hash4=De1f`) |
| **T08** | Emissão `FR` — POS Consumidor Final (`999999999`) | `POST /api/v1/invoices` | 201 | 57 ms | **PASS** | `FR FR7826S10005N/000004` — `500,00 Kz` (`hash4=Wh9V`, pagamento `CASH`) |
| **T09** | Emissão `NC` — Anulação Integral com `referenceInfo` | `POST /api/v1/invoices/{id}/cancel` | 201 | 63 ms | **PASS** | `NC NC7826S11212N/000003` anula `FT FT7826S14547N/000006` (`130.000,00 Kz`, `hash4=AF/r`) |
| **T10a** | Submissão em Lote 1 (`4 FT + 1 FR`) | `registarFactura` (`POST /fiscal/agt/sync`) | 200 | 396 ms | **PASS** | `status=SUBMITTED`, `requestID=202600004173769`, `5` documentos aceites |
| **T10b** | Consulta de Estado Lote 1 | `obterEstado` (`POST /submissions/{id}/poll`) | 200 | 4 072 ms | **PASS** | `status=VALIDATED`, `resultCode=0`, **`5/5` válidos (`V`)**, `0` rejeitados (1.ª tentativa) |
| **T11a** | Submissão em Lote 2 (`NC` com `referenceInfo`) | `registarFactura` (`POST /fiscal/agt/sync`) | 200 | 258 ms | **PASS** | `status=SUBMITTED`, `requestID=202600004173770`, `1` documento aceite |
| **T11b** | Consulta de Estado Lote 2 | `obterEstado` (`POST /submissions/{id}/poll`) | 200 | 3 643 ms | **PASS** | `status=VALIDATED`, `resultCode=0`, **`1/1` válido (`V`)**, `0` rejeitados (1.ª tentativa) |
| **T12** | Histórico e Detalhe Persistido de Submissões | `GET /fiscal/agt/submissions` + `/{id}` | 200 | 38 ms | **PASS** | `7` submissões registadas; detalhe do lote `202600004173769` com 5 itens `VALID` |
| **T13** | Artefactos Fiscais Locais e SAF-T (AO) | `/pdf`, `/thermal`, `/qr`, `/saft`, `/saft/validate` | 200 | 207 ms | **PASS** | PDF `75 019 B`, Térmico `71 555 B`, QR `112 229 B`, SAF-T `52 018 B` (**válido XSD `AO_1.01_01`**) |

*(Nota: numa primeira execução preliminar antes do lote completo, o documento `FR FR7826S10005N/000003` também foi submetido e validado na AGT com `requestID=202600004173768`, `resultCode=0`, `documentStatus=V`.)*

---

## 2. Protocolos e Documentos Validados na AGT

### Lote 1 — Documentos Fiscais (`FT` e `FR`)
- **Submission ID (Kudiba):** `86d59550-d8c9-4ccf-b6d0-7fa7305ca687`
- **Submission UUID (AGT):** `8abeecfc-34c1-403f-876d-e2f84c674eee`
- **Request ID (AGT):** `202600004173769`
- **Estado Final:** `VALIDATED` (`resultCode = 0`, `errorList = []`)
- **Submetido:** `2026-12-25T08:06:55Z` | **Validado:** `2026-12-25T08:07:02Z`

| Documento | Tipo | Cliente (NIF) | Operações / Regras | Total Bruto | Retenção (II) | Estado AGT |
|---|---|---|---|---:|---:|---|
| `FT FT7826S14547N/000005` | FT | `5000537039` (SONHE TESTE) | `TB` — Isento IVA (`M02`) | 25 000,00 Kz | 0,00 Kz | **V** (`VALID`) |
| `FT FT7826S14547N/000006` | FT | `5000471283` (PROJECTO SIGT) | `SE` + `SS` + `STP` (`M02`) | 130 000,00 Kz | 0,00 Kz | **V** (`VALID`) |
| `FT FT7826S14547N/000007` | FT | `5000471283` (PROJECTO SIGT) | `SG` + Retenção 6,5% (`M02`) | 100 000,00 Kz | 6 500,00 Kz | **V** (`VALID`) |
| `FT FT7826S14547N/000008` | FT | `5000930091` (ESTE PETROLIFERO) | Misto `TB` + `SG` (6,5%) + `SE` | 160 000,00 Kz | 3 250,00 Kz | **V** (`VALID`) |
| `FR FR7826S10005N/000004` | FR | `999999999` (Consumidor Final) | POS `TB` — Numerário (`M02`) | 500,00 Kz | 0,00 Kz | **V** (`VALID`) |

### Lote 2 — Documento Rectificativo (`NC` com `referenceInfo`)
- **Submission ID (Kudiba):** `93054ec5-b44e-4c61-8c8c-266d8ac222bb`
- **Submission UUID (AGT):** `8d338cef-8653-4cfb-92a7-3d5600012237`
- **Request ID (AGT):** `202600004173770`
- **Estado Final:** `VALIDATED` (`resultCode = 0`, `errorList = []`)
- **Submetido:** `2026-12-25T08:07:02Z` | **Validado:** `2026-12-25T08:07:09Z`

| Documento | Tipo | Documento Referenciado | Operações | Valor Anulado | Estado AGT |
|---|---|---|---|---:|---|
| `NC NC7826S11212N/000003` | NC | `FT FT7826S14547N/000006` | `SE` + `SS` + `STP` (`debitAmount` + `referenceInfo`) | 130 000,00 Kz | **V** (`VALID`) |

### Série Autorizada via `solicitarSerie`
- **Código AGT:** `FT7826S14550C` (`seriesId`: `202c70a2-e3ca-4de4-b32d-12a2861e4c92`)
- **Tipo / Ano / Indicador:** `FT` / `2026` / Contingência (`C`) / Estabelecimento `SEDE`
- **Quantidade Autorizada:** `999999999999` (`firstDocumentNo=1`, `lastDocumentNo=999999999999`)

---

## 3. Testes Unitários e de Regressão AGT (`KudibaInvoicing`)

Comando executado:
```bash
cargo test --manifest-path Backend/services/KudibaInvoicing/Cargo.toml agt
```

Resultado: **`19 passed; 0 failed; 0 ignored`** (38,96 s)

- `application::commands::sync_agt::tests::sem_basic_auth_agt_forca_saft_only_para_todos_os_clientes` — **ok**
- `application::commands::sync_agt::tests::normaliza_modos_de_faturacao_eletronica` — **ok**
- `application::commands::sync_agt::tests::filtra_faturas_anteriores_a_data_de_adesao_fe` — **ok**
- `domain::services::fiscal_qr::tests::constroi_payload_canonico_agt` — **ok**
- `infrastructure::agt::client::tests::heartbeat_nao_afirma_conectividade_sem_endpoint_documentado` — **ok**
- `infrastructure::agt::client::tests::interpreta_respostas_reais_homologacao_agt_com_strings_vazias_e_result_code_10` — **ok**
- `infrastructure::agt::client::tests::parse_status_callback_interpreta_status_result_aninhado_e_plano` — **ok**
- `infrastructure::agt::client::tests::ativa_contingencia_quando_endpoint_agt_esta_inalcancavel` — **ok**
- `infrastructure::agt::client::tests::rejeita_lote_acima_de_30_documentos_num_unico_pedido` — **ok**
- `infrastructure::agt::client::tests::payload_registar_factura_usa_jws_rs256_e_campos_exatos_agt` — **ok**
- `infrastructure::agt::client::tests::divide_em_lotes_de_30_e_consulta_obter_estado_contra_mock_http` — **ok**
- `infrastructure::agt::client::tests::sincronizacao_nao_simula_aceitacao_da_agt` — **ok**
- `infrastructure::agt::client::tests::chave_do_contribuinte_por_tenant_isola_assinatura_do_software` — **ok**
- `infrastructure::agt::client::tests::solicita_e_lista_series_contra_mock_http_agt` — **ok**
- `infrastructure::agt::worker::tests::backoff_exponencial_respeita_teto_de_uma_hora` — **ok**
- `infrastructure::agt::worker::tests::build_poll_update_mapeia_documentos_validos_e_invalidos` — **ok**
- `infrastructure::crypto::rsa_signer::tests::gera_par_de_chaves_agt_valido` — **ok**
- `infrastructure::crypto::rsa_signer::tests::normaliza_chave_privada_pem_e_base64_der_do_portal_agt` — **ok**
- `infrastructure::reports::invoice_thermal::tests::nao_afirma_homologacao_sem_numero_atribuido_pela_agt` — **ok**

---

## 4. Observações Técnicas Relevantes

1. **Escopo do certificado `FE/528/AGT/2026`:** conforme validado no teste negativo **T03b**, a AGT rejeita corretamente pedidos de série para `ND` com código `E39` (*"O software de faturação FE/528/AGT/2026 não está certificado para a emissão de documentos do tipo: ND"*). Caso pretenda emitir Notas de Débito em produção, será necessário solicitar a extensão do certificado para `ND` no Portal do Parceiro AGT.
2. **Assinaturas JWS RS256 isoladas:** tanto `jwsSoftwareSignature` (chave do produtor de software) como `jwsDocumentSignature` / `jwsSignature` (chave do contribuinte no cofre `tenant_agt_keys`) foram aceites sem erros em `listarSeries`, `solicitarSerie`, `registarFactura` e `obterEstado`.
3. **Conformidade SAF-T (AO) e impressões:** o XML exportado para `2026-12` (`52 018 B`) passou na validação XSD oficial `AO_1.01_01` (`valid: true`), e os endpoints de PDF A4, talão térmico e QR Code AGT responderam com HTTP `200`.
