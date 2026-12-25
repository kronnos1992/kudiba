#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEMPLATE="$ROOT_DIR/.env.production.example"
OUT_FILE="${1:-$ROOT_DIR/.env.production}"
FORCE="${2:-}"

if [[ ! -f "$TEMPLATE" ]]; then
  echo "[ERRO] Template não encontrado: $TEMPLATE" >&2
  exit 1
fi

if [[ -f "$OUT_FILE" && "$FORCE" != "--force" ]]; then
  echo "[ERRO] O ficheiro '$OUT_FILE' já existe. Passe '--force' como 2.º argumento para sobrescrever." >&2
  exit 1
fi

gen_hex() {
  openssl rand -hex "${1:-32}"
}

JWT_SECRET="$(gen_hex 32)"
INTERNAL_GATEWAY_SECRET="$(gen_hex 32)"
BACKUP_ENCRYPTION_KEY="$(gen_hex 32)"
MFA_ENCRYPTION_KEY="$(gen_hex 32)"
POSTGRES_PASSWORD="$(gen_hex 24)"
KUDIBA_APP_PASSWORD="$(gen_hex 24)"
REDIS_PASSWORD="$(gen_hex 24)"
RABBITMQ_DEFAULT_PASS="$(gen_hex 24)"
AGT_KEY_ENCRYPTION_KEY="$(gen_hex 32)"
AGT_CALLBACK_TOKEN="$(gen_hex 32)"

umask 077
sed \
  -e "s|^JWT_SECRET=.*|JWT_SECRET=$JWT_SECRET|" \
  -e "s|^INTERNAL_GATEWAY_SECRET=.*|INTERNAL_GATEWAY_SECRET=$INTERNAL_GATEWAY_SECRET|" \
  -e "s|^BACKUP_ENCRYPTION_KEY=.*|BACKUP_ENCRYPTION_KEY=$BACKUP_ENCRYPTION_KEY|" \
  -e "s|^MFA_ENCRYPTION_KEY=.*|MFA_ENCRYPTION_KEY=$MFA_ENCRYPTION_KEY|" \
  -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$POSTGRES_PASSWORD|" \
  -e "s|^KUDIBA_APP_PASSWORD=.*|KUDIBA_APP_PASSWORD=$KUDIBA_APP_PASSWORD|" \
  -e "s|^REDIS_PASSWORD=.*|REDIS_PASSWORD=$REDIS_PASSWORD|" \
  -e "s|^RABBITMQ_DEFAULT_PASS=.*|RABBITMQ_DEFAULT_PASS=$RABBITMQ_DEFAULT_PASS|" \
  -e "s|^AGT_KEY_ENCRYPTION_KEY=.*|AGT_KEY_ENCRYPTION_KEY=$AGT_KEY_ENCRYPTION_KEY|" \
  -e "s|^AGT_CALLBACK_TOKEN=.*|AGT_CALLBACK_TOKEN=$AGT_CALLBACK_TOKEN|" \
  "$TEMPLATE" > "$OUT_FILE"

chmod 600 "$OUT_FILE"
echo "[OK] Ficheiro de segredos gerado com permissões 600: $OUT_FILE"
echo "     Actualize ainda: CORS_ALLOWED_ORIGINS, AGT_USERNAME, AGT_PASSWORD e caminhos das chaves RSA."
