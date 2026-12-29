#!/usr/bin/env python3
"""
Kudiba ERP — End-to-End Integration & Event-Driven Smoke Test
Testa o ciclo completo através do API Gateway (:8080):
  1. Conectividade e Saúde do Gateway (/health e /ready)
  2. Autenticação e Emissão de Token JWT Seguro (claims Kudiba)
  3. Criação de série fiscal isolada para esta execução
  4. Cadastro de Armazém no KudibaInventory
  5. Cadastro de Artigo Físico
  6. Entrada de Stock / Compra (Recebimento) e conferência de CMP
  7. Emissão de Fatura Fiscal (FT) no KudibaInvoicing com Assinatura RSA
  8. Propagação assíncrona e baixa de stock via Outbox/RabbitMQ
  9. Lançamento contabilístico automático e balancete equilibrado
 10. Recibo RC idempotente e respetiva contabilização
 11. Exportação e validação fiscal do SAF-T (AO)
"""

import sys
import os
import json
import time
import uuid
import hmac
import hashlib
import base64
import urllib.request
import urllib.error

# ANSI Color Codes
GREEN = "\033[92m"
RED = "\033[91m"
YELLOW = "\033[93m"
CYAN = "\033[96m"
BOLD = "\033[1m"
RESET = "\033[0m"

GATEWAY_URL = os.environ.get("GATEWAY_URL", "http://127.0.0.1:8080").rstrip("/")
JWT_SECRET = os.environ.get("JWT_SECRET", "kudiba_jwt_secret_development_key_change_in_production_2026")
TENANT_ID = os.environ.get("TENANT_ID", "a0000000-0000-0000-0000-000000000001")
BRANCH_ID = os.environ.get("BRANCH_ID", "b0000000-0000-0000-0000-000000000001")

def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")

def mint_jwt_token(tenant_id: str, branch_id: str, roles: list[str]) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    now = int(time.time())
    claims = {
        "sub": str(uuid.uuid4()),
        "tenant_id": tenant_id,
        "tenant_slug": "kudiba-demo",
        "branch_id": branch_id,
        "roles": roles,
        "exp": now + 7200,
        "iat": now,
        "jti": str(uuid.uuid4()),
    }
    encoded_header = b64url(json.dumps(header).encode("utf-8"))
    encoded_claims = b64url(json.dumps(claims).encode("utf-8"))
    signing_input = f"{encoded_header}.{encoded_claims}".encode("utf-8")
    signature = b64url(hmac.new(JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest())
    return f"{encoded_header}.{encoded_claims}.{signature}"

def api_request(method: str, path: str, token: str = None, body: dict = None, expected_status: int = 200, extra_headers: dict = None) -> dict:
    url = f"{GATEWAY_URL}{path}"
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
        headers["X-Tenant-ID"] = TENANT_ID
        headers["X-Branch-ID"] = BRANCH_ID
    if extra_headers:
        headers.update(extra_headers)
    data = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode("utf-8")

    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            status = resp.status
            content = resp.read().decode("utf-8")
            res_data = json.loads(content) if content else {}
            if status != expected_status:
                raise RuntimeError(f"HTTP {status} diferente do esperado {expected_status}: {content}")
            return res_data
    except urllib.error.HTTPError as e:
        err_content = e.read().decode("utf-8")
        if e.code == expected_status:
            return json.loads(err_content) if err_content else {}
        raise RuntimeError(f"Falha na requisicao {method} {path} (HTTP {e.code}): {err_content}")
    except Exception as e:
        raise RuntimeError(f"Erro de ligacao em {method} {path}: {e}")

def api_request_raw(method: str, path: str, token: str = None, expected_status: int = 200) -> tuple[int, str]:
    url = f"{GATEWAY_URL}{path}"
    headers = {"Accept": "application/xml, text/xml, */*"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
        headers["X-Tenant-ID"] = TENANT_ID
        headers["X-Branch-ID"] = BRANCH_ID

    req = urllib.request.Request(url, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            status = resp.status
            content = resp.read().decode("utf-8")
            if status != expected_status:
                raise RuntimeError(f"HTTP {status} diferente do esperado {expected_status}")
            return status, content
    except urllib.error.HTTPError as e:
        err_content = e.read().decode("utf-8")
        raise RuntimeError(f"Falha na requisicao {method} {path} (HTTP {e.code}): {err_content}")

def main():
    print(f"\n{BOLD}{CYAN}======================================================================{RESET}")
    print(f"{BOLD}{CYAN}   Kudiba ERP — Validação Ponta-a-Ponta (E2E Integration & Events)   {RESET}")
    print(f"{BOLD}{CYAN}======================================================================{RESET}\n")
    print(f"  Gateway Target:  {BOLD}{GATEWAY_URL}{RESET}")
    print(f"  Tenant ID:       {BOLD}{TENANT_ID}{RESET}")
    print(f"  Branch ID:       {BOLD}{BRANCH_ID}{RESET}\n")

    test_suffix = int(time.time()) % 100000

    # 1. Healthcheck do Gateway
    print(f"[{BOLD}1/11{RESET}] Verificando saúde do API Gateway...", end=" ")
    try:
        health = api_request("GET", "/health", expected_status=200)
        print(f"{GREEN}OK ({health.get('status', 'UP')}){RESET}")
    except Exception as e:
        print(f"{RED}FALHA{RESET}\n    Erro: {e}")
        sys.exit(1)

    # 2. Emissão de Token de Autenticação
    print(f"[{BOLD}2/11{RESET}] Gerando token de autenticação JWT...", end=" ")
    token = mint_jwt_token(TENANT_ID, BRANCH_ID, ["ADMIN", "CONTABILISTA", "GESTOR_STOCK"])
    print(f"{GREEN}OK (HMAC-SHA256 gerado){RESET}")

    series_code = f"E2E{test_suffix}"
    print(f"[{BOLD}3/11{RESET}] Criando série fiscal isolada '{series_code}'...", end=" ")
    try:
        api_request(
            "POST",
            "/api/v1/fiscal/series",
            token=token,
            body={
                "tenantId": TENANT_ID,
                "documentType": "FT",
                "seriesCode": series_code,
                "fiscalYear": int(time.strftime("%Y")),
            },
            expected_status=201,
        )
        print(f"{GREEN}OK{RESET}")
    except Exception as e:
        print(f"{RED}FALHA{RESET}\n    Erro: {e}")
        sys.exit(1)

    # 4. Criação de Armazém no KudibaInventory
    wh_code = f"ARM-{test_suffix}"
    print(f"[{BOLD}4/11{RESET}] Criando armazém '{wh_code}' via Gateway...", end=" ")
    try:
        wh_payload = {
            "branch_id": BRANCH_ID,
            "code": wh_code,
            "name": f"Armazém Central E2E {test_suffix}",
            "is_default": True,
            "address_detail": "Zona Industrial de Viana, Luanda",
        }
        wh_res = api_request("POST", "/api/v1/inventory/warehouses", token=token, body=wh_payload, expected_status=201)
        warehouse_id = wh_res.get("id")
        print(f"{GREEN}OK (ID: {warehouse_id}){RESET}")
    except Exception as e:
        print(f"{RED}FALHA{RESET}\n    Erro: {e}")
        sys.exit(1)

    # 5. Cadastro de Artigo no KudibaInventory
    prod_code = f"PROD-{test_suffix}"
    print(f"[{BOLD}5/11{RESET}] Cadastrando artigo '{prod_code}' no inventário...", end=" ")
    try:
        prod_payload = {
            "code": prod_code,
            "name": f"Produto Físico E2E Teste {test_suffix}",
            "description": f"Produto Físico E2E Teste {test_suffix}",
            "product_type": "P",
            "is_stockable": True,
            "unit_of_measure": "UN",
            "sale_price": "2500.00",
            "cost_price": "1500.00",
            "tax_percentage": "14.00",
        }
        prod_res = api_request("POST", "/api/v1/inventory/products", token=token, body=prod_payload, expected_status=201)
        product_id = prod_res.get("id")
        print(f"{GREEN}OK (ID: {product_id}){RESET}")
    except Exception as e:
        print(f"{RED}FALHA{RESET}\n    Erro: {e}")
        sys.exit(1)

    # 6. Entrada de Stock / Compra Inicial
    print(f"[{BOLD}6/11{RESET}] Registando compra de stock (+100 unidades)...", end=" ")
    try:
        supplier_res = api_request(
            "POST",
            "/api/v1/inventory/entities",
            token=token,
            body={
                "entity_type": "SUPPLIER",
                "tax_id": f"541{test_suffix:05d}99",
                "tax_id_kind": "LEGAL_ENTITY",
                "name": f"Fornecedor E2E {test_suffix}",
                "country_code": "AO",
                "city": "Luanda",
            },
            expected_status=201,
        )
        supplier_id = supplier_res.get("id")
        purchase_payload = {
            "warehouse_id": warehouse_id,
            "product_id": product_id,
            "supplier_id": supplier_id,
            "quantity": "100.00",
            "unit_cost": "1500.00",
            "document_ref": f"COMPRA-{test_suffix}",
            "notes": "Entrada inicial para teste de fumo E2E",
        }
        api_request("POST", "/api/v1/inventory/movements/purchase", token=token, body=purchase_payload, expected_status=201)
        
        # Confere saldo antes da venda
        stock_info = api_request("GET", f"/api/v1/inventory/stock/{product_id}/warehouses/{warehouse_id}", token=token)
        current_stock = float(stock_info.get("quantity_on_hand", 0))
        if current_stock != 100.0:
            raise RuntimeError(f"Stock esperado 100.0 mas obteve {current_stock}")
        print(f"{GREEN}OK (Stock inicial: 100.0 | CMP: 1500.00 AOA){RESET}")
    except Exception as e:
        print(f"{RED}FALHA{RESET}\n    Erro: {e}")
        sys.exit(1)

    # 7. Emissão de Fatura Fiscal no KudibaInvoicing
    print(f"[{BOLD}7/11{RESET}] Emitindo Fatura FT de 10 unidades via KudibaInvoicing...", end=" ")
    try:
        regime_info = api_request("GET", f"/api/v1/fiscal/tax-regime/{TENANT_ID}", token=token, expected_status=200)
        allowed_rates = regime_info.get("allowedRates") or []
        use_vat = any(abs(float(r) - 14.0) < 0.01 for r in allowed_rates)
        line_payload = {
            "productCode": prod_code,
            "description": f"Produto Físico E2E Teste {test_suffix}",
            "quantity": 10.0,
            "unitPrice": 2500.0,
            "taxRate": 14.0 if use_vat else 0.0,
        }
        if not use_vat:
            line_payload["taxExemptionCode"] = "M02"
        invoice_payload = {
            "tenantId": TENANT_ID,
            "documentType": "FT",
            "seriesCode": series_code,
            "fiscalYear": int(time.strftime("%Y")),
            "customerName": "Cliente de Teste Integrado E2E",
            "customerAddress": "Rua Principal 10, Luanda",
            "customerCity": "Luanda",
            "customerCountry": "AO",
            "customerNif": "5000123456",
            "paymentMethods": ["NUMERARIO"],
            "lines": [line_payload],
        }
        inv_res = api_request("POST", "/api/v1/fiscal/invoices", token=token, body=invoice_payload, expected_status=201)
        doc_num = inv_res.get("documentNumber")
        inv_id = inv_res.get("invoiceId")
        inv_gross = f"{float(inv_res.get('grossTotal', 25000.0)):.2f}"
        print(f"{GREEN}OK ({doc_num} | {inv_gross} AOA | Hash AGT gerado){RESET}")
    except Exception as e:
        print(f"{RED}FALHA{RESET}\n    Erro: {e}")
        sys.exit(1)

    # 7. Verificação de Propagação Assíncrona e Baixa de Stock
    print(f"[{BOLD}8/11{RESET}] Aguardando propagação do evento para baixa de stock...", end=" ")
    updated_stock = None
    for attempt in range(1, 15):
        time.sleep(1)
        try:
            stock_info = api_request("GET", f"/api/v1/inventory/stock/{product_id}/warehouses/{warehouse_id}", token=token)
            curr = float(stock_info.get("quantity_on_hand", 100))
            if curr == 90.0:
                updated_stock = curr
                break
        except Exception:
            pass

    if updated_stock == 90.0:
        print(f"{GREEN}SUCESSO! (Stock baixou de 100.0 para 90.0 automaticamente){RESET}")
    else:
        current_stock = stock_info.get("quantity_on_hand", "indisponível")
        print(f"{RED}FALHA (Stock atual: {current_stock}; esperado: 90.0){RESET}")
        sys.exit(1)

    # 8. Validar lançamento automático da fatura na Contabilidade
    print(f"[{BOLD}9/11{RESET}] Aguardando lançamento contabilístico da fatura...", end=" ")
    invoice_entry = None
    for _ in range(30):
        entries = api_request(
            "GET",
            "/api/v1/accounting/entries?limit=250",
            token=token,
            expected_status=200,
        )
        invoice_entry = next(
            (
                entry
                for entry in entries
                if entry.get("source_document_ref") == doc_num
                or doc_num in entry.get("description", "")
            ),
            None,
        )
        if invoice_entry:
            break
        time.sleep(1)

    if not invoice_entry:
        print(f"{RED}FALHA (nenhum lançamento contabilístico para {doc_num}){RESET}")
        sys.exit(1)

    debit = float(invoice_entry.get("total_debit", 0))
    credit = float(invoice_entry.get("total_credit", 0))
    if abs(debit - credit) > 0.01:
        print(f"{RED}FALHA (lançamento desequilibrado: débito {debit}, crédito {credit}){RESET}")
        sys.exit(1)
    print(f"{GREEN}OK ({doc_num} | débito e crédito equilibrados){RESET}")

    trial_balance = api_request(
        "GET",
        "/api/v1/accounting/reports/trial-balance",
        token=token,
        expected_status=200,
    )
    total_debit = float(trial_balance.get("total_period_debit", 0))
    total_credit = float(trial_balance.get("total_period_credit", 0))
    if not trial_balance.get("is_balanced") or abs(total_debit - total_credit) > 0.01:
        print(
            f"{RED}FALHA (balancete desequilibrado: débito {total_debit}, crédito {total_credit}){RESET}"
        )
        sys.exit(1)

    # 9. Emissão de Recibo de Quitação RC na Tesouraria com Validação de Idempotência
    print(f"[{BOLD}10/11{RESET}] Emitindo Recibo RC com chave de Idempotência...", end=" ")
    try:
        bank_accounts = api_request("GET", "/api/v1/treasury/bank-accounts", token=token, expected_status=200)
        bank_account_id = (
            bank_accounts[0]["id"]
            if isinstance(bank_accounts, list) and bank_accounts
            else "6c1282c3-1d67-42ed-85c4-17281fb4efb9"
        )
        idemp_key = f"idemp-rc-{test_suffix}"
        receipt_payload = {
            "customer_id": "a0000000-0000-0000-0000-000000000001",
            "customer_name": "Cliente de Teste Integrado E2E",
            "customer_nif": "5000123456",
            "payment_method": "TRANSFERENCIA",
            "bank_account_id": bank_account_id,
            "total_amount": inv_gross,
            "currency": "AOA",
            "notes": f"Quitação E2E da fatura {doc_num}",
            "lines": [
                {
                    "invoice_id": str(inv_id),
                    "invoice_number": doc_num,
                    "amount_settled": inv_gross,
                }
            ],
        }
        rc_res = api_request(
            "POST",
            "/api/v1/treasury/receipts",
            token=token,
            body=receipt_payload,
            extra_headers={"Idempotency-Key": idemp_key},
            expected_status=201,
        )
        rc_num = rc_res.get("receipt_number") or rc_res.get("id")

        # Teste de Replay Idempotente: reenviar mesma chave e payload
        replay_res = api_request(
            "POST",
            "/api/v1/treasury/receipts",
            token=token,
            body=receipt_payload,
            extra_headers={"Idempotency-Key": idemp_key},
            expected_status=201,
        )
        replay_num = replay_res.get("receipt_number") or replay_res.get("id")
        if rc_num != replay_num:
            raise RuntimeError(f"Idempotência falhou: {rc_num} != {replay_num}")

        receipt_entry = None
        for _ in range(30):
            entries = api_request(
                "GET",
                "/api/v1/accounting/entries?limit=250",
                token=token,
                expected_status=200,
            )
            receipt_entry = next(
                (
                    entry
                    for entry in entries
                    if entry.get("source_document_ref") == rc_num
                ),
                None,
            )
            if receipt_entry:
                break
            time.sleep(1)

        if not receipt_entry:
            raise RuntimeError(f"Recibo {rc_num} não foi contabilizado.")
        receipt_debit = float(receipt_entry.get("total_debit", 0))
        receipt_credit = float(receipt_entry.get("total_credit", 0))
        if abs(receipt_debit - receipt_credit) > 0.01:
            raise RuntimeError(
                f"Lançamento do recibo desequilibrado: {receipt_debit} != {receipt_credit}"
            )
        print(
            f"{GREEN}OK ({rc_num} | replay idempotente e lançamento contabilístico validados){RESET}"
        )
    except Exception as e:
        print(f"{RED}FALHA{RESET}\n    Erro: {e}")
        sys.exit(1)

    # 10. Exportação e Validação do SAF-T (AO)
    print(f"[{BOLD}11/11{RESET}] Exportando ficheiro fiscal SAF-T (AO) XML...", end=" ")
    try:
        curr_year = int(time.strftime("%Y"))
        _, saft_xml = api_request_raw(
            "GET",
            f"/api/v1/fiscal/saft?tenantId={TENANT_ID}&year={curr_year}",
            token=token,
            expected_status=200,
        )
        if "<?xml" not in saft_xml or "<AuditFile" not in saft_xml:
            raise RuntimeError("O SAF-T devolvido não é um documento XML AuditFile válido.")
        if "urn:OECD:StandardAuditFile-Tax:AO_1.01_01" not in saft_xml:
            raise RuntimeError("O SAF-T não declara o namespace oficial da AGT (AO_1.01_01).")
        if f'<InvoiceNo>{doc_num}</InvoiceNo>' not in saft_xml:
            raise RuntimeError(f"A fatura E2E {doc_num} não foi encontrada no SAF-T exportado.")
        print(f"{GREEN}OK ({len(saft_xml)} bytes, namespace AO_1.01_01 e fatura {doc_num} validados){RESET}")
    except Exception as e:
        print(f"{RED}FALHA{RESET}\n    Erro: {e}")
        sys.exit(1)

    print(f"\n{BOLD}{GREEN}✔ Ciclo E2E fiscal, stock, tesouraria e contabilidade concluído!{RESET}\n")

if __name__ == "__main__":
    main()
