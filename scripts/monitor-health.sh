#!/usr/bin/env bash
set -euo pipefail

GATEWAY_URL="${GATEWAY_URL:-http://127.0.0.1:8080}"
DISK_THRESHOLD="${DISK_THRESHOLD:-85}"
ALERT_WEBHOOK_URL="${ALERT_WEBHOOK_URL:-}"
AUTH_BEARER_TOKEN="${AUTH_BEARER_TOKEN:-}"

failures=()

send_alert() {
  local message="$1"
  echo "[ALERTA] $message" >&2
  if [[ -n "$ALERT_WEBHOOK_URL" ]]; then
    curl -fsS -m 10 -X POST "$ALERT_WEBHOOK_URL" \
      -H "Content-Type: application/json" \
      -d "{\"text\":\"[Kudiba Monitor] ${message//\"/\\\"}\"}" >/dev/null || true
  fi
}

if ! curl -fsS -m 5 "$GATEWAY_URL/health" >/dev/null; then
  failures+=("Gateway /health inacessível em $GATEWAY_URL")
fi

if ! curl -fsS -m 5 "$GATEWAY_URL/ready" >/dev/null; then
  failures+=("Gateway /ready (Redis) degradado em $GATEWAY_URL")
fi

if [[ -n "$AUTH_BEARER_TOKEN" ]]; then
  svc_status="$(curl -fsS -m 10 -H "Authorization: Bearer $AUTH_BEARER_TOKEN" "$GATEWAY_URL/health/services" || echo "ERROR")"
  if [[ "$svc_status" == "ERROR" ]] || echo "$svc_status" | grep -qi '"status":"unhealthy"'; then
    failures+=("Um ou mais microsserviços reportaram unhealthy em /health/services")
  fi
fi

disk_pct="$(df -P / | awk 'NR==2 {gsub("%","",$5); print $5}')"
if [[ "$disk_pct" =~ ^[0-9]+$ ]] && (( disk_pct >= DISK_THRESHOLD )); then
  failures+=("Uso de disco em / atingiu ${disk_pct}% (limite: ${DISK_THRESHOLD}%)")
fi

if (( ${#failures[@]} > 0 )); then
  joined="$(IFS='; '; echo "${failures[*]}")"
  send_alert "$joined"
  exit 1
fi

echo "[OK] Kudiba ERP saudável (Gateway /health + /ready OK, disco=${disk_pct}%)."
