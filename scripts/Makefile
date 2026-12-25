SHELL := /bin/bash

SCRIPT_DIR := $(patsubst %/,%,$(dir $(abspath $(lastword $(MAKEFILE_LIST)))))
ROOT_DIR   := $(abspath $(SCRIPT_DIR)/..)
LOGS_DIR   := $(ROOT_DIR)/.run_logs
PYTHON     ?= python3
BRIDGE_RELEASE_VERSION ?= 0.4.0

.DEFAULT_GOAL := help

.PHONY: help start start-local start-backend stop stop-local restart restart-local status status-local logs logs-local \
	test-e2e test-integration test-load-smoke \
	gen-prod-env monitor-health sync-backups-offsite \
	seed-master seed-inventory seed-sales seed-invoices simulate-payroll \
	bridge-install bridge-update bridge-release

help: ## Mostra os alvos disponíveis
	@echo "Kudiba ERP (scripts) - alvos disponíveis:"
	@grep -hE '^[a-zA-Z0-9_-]+:.*?## ' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}'

start: start-local ## Alias de start-local

start-local: ## Arranca todos os servidores locais (backend + frontend)
	bash "$(SCRIPT_DIR)/start-local.sh"

start-backend: ## Arranca apenas os servidores backend (sem frontend)
	bash "$(SCRIPT_DIR)/start-local.sh" --backend-only

stop: stop-local ## Alias de stop-local

stop-local: ## Para todos os servidores locais
	bash "$(SCRIPT_DIR)/stop-local.sh"

restart: restart-local ## Alias de restart-local

restart-local: stop-local start-local ## Reinicia todos os servidores locais

status: status-local ## Alias de status-local

status-local: ## Mostra o estado dos servidores locais
	bash "$(SCRIPT_DIR)/status-local.sh"

logs: logs-local ## Alias de logs-local

logs-local: ## Segue todos os logs locais em .run_logs/
	@ls "$(LOGS_DIR)"/*.log >/dev/null 2>&1 || { echo "Nenhum log encontrado em $(LOGS_DIR)"; exit 1; }
	tail -n 50 -f "$(LOGS_DIR)"/*.log

test-e2e: ## Executa o teste smoke E2E via Gateway
	bash "$(SCRIPT_DIR)/test-e2e-flow.sh"

test-integration: ## Executa o teste de integração E2E
	$(PYTHON) "$(SCRIPT_DIR)/test_e2e_integration.py"

test-load-smoke: ## Executa validação pré-produção de segurança, smoke e carga
	$(PYTHON) "$(SCRIPT_DIR)/test-load-smoke.py"

gen-prod-env: ## Gera ficheiro .env.production com segredos criptográficos fortes (chmod 600)
	bash "$(SCRIPT_DIR)/generate-prod-env.sh"

monitor-health: ## Verifica /health, /ready e uso de disco (com alerta webhook opcional)
	bash "$(SCRIPT_DIR)/monitor-health.sh"

sync-backups-offsite: ## Valida cabeçalho KDB1 e sincroniza backups cifrados para storage externo
	bash "$(SCRIPT_DIR)/sync-backups-offsite.sh"

seed-master: ## Faz reset e seed principal da base de dados
	$(PYTHON) "$(SCRIPT_DIR)/reset_and_seed_master.py"

seed-inventory: ## Popula os dados de inventário
	$(PYTHON) "$(SCRIPT_DIR)/seed_inventory.py"

seed-sales: ## Adiciona vendas recentes e movimentos de tesouraria
	$(PYTHON) "$(SCRIPT_DIR)/add_recent_sales_and_treasury.py"

seed-invoices: ## Gera faturas históricas
	$(PYTHON) "$(SCRIPT_DIR)/generate_historical_invoices.py"

simulate-payroll: ## Simula processamento salarial angolano
	$(PYTHON) "$(SCRIPT_DIR)/simulate_angolan_payroll.py"

bridge-install: ## Instala o agente local KudibaHardwareBridge
	cd "$(ROOT_DIR)" && bash "$(SCRIPT_DIR)/install-hardware-bridge.sh"

bridge-update: ## Atualiza o agente a partir de KUDIBA_BRIDGE_RELEASE_URL
	bash "$(SCRIPT_DIR)/update-hardware-bridge.sh"

bridge-release: ## Publica os binários do agente em release-artifacts/
	bash "$(SCRIPT_DIR)/package-hardware-bridge-releases.sh" "$(BRIDGE_RELEASE_VERSION)"
