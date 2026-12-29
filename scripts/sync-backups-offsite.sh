#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/lib/docker/volumes/kudiba_kudiba_backups/_data}"
OFFSITE_TARGET="${OFFSITE_TARGET:-}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"

if [[ -z "$OFFSITE_TARGET" ]]; then
  echo "[ERRO] Defina OFFSITE_TARGET (ex.: rclone 'b2:kudiba-backups-ao' ou 's3://kudiba-backups-ao')." >&2
  exit 1
fi

if [[ ! -d "$BACKUP_DIR" ]]; then
  echo "[ERRO] Diretório de backups não encontrado: $BACKUP_DIR" >&2
  exit 1
fi

encrypted_count=0
while IFS= read -r -d '' file; do
  magic="$(head -c 4 "$file" 2>/dev/null || true)"
  if [[ "$magic" != "KDB1" ]]; then
    echo "[ERRO] Ficheiro não cifrado ou cabeçalho inválido detectado: $file (abortado)" >&2
    exit 2
  fi
  encrypted_count=$((encrypted_count + 1))
done < <(find "$BACKUP_DIR" -type f -name "*.zip.enc" -print0)

echo "[INFO] Validados $encrypted_count backups cifrados (AES-256-GCM / KDB1)."

if [[ "$OFFSITE_TARGET" == s3://* ]]; then
  command -v aws >/dev/null 2>&1 || { echo "[ERRO] aws CLI não instalado." >&2; exit 1; }
  aws s3 sync "$BACKUP_DIR" "$OFFSITE_TARGET" --exclude "*" --include "*.zip.enc" --sse AES256
else
  command -v rclone >/dev/null 2>&1 || { echo "[ERRO] rclone não instalado." >&2; exit 1; }
  rclone copy "$BACKUP_DIR" "$OFFSITE_TARGET" --include "*.zip.enc" --checksum
fi

if [[ "$RETENTION_DAYS" =~ ^[0-9]+$ ]] && (( RETENTION_DAYS > 0 )); then
  find "$BACKUP_DIR" -type f -name "*.zip.enc" -mtime +"$RETENTION_DAYS" -delete
fi

echo "[OK] Sincronização off-site concluída para $OFFSITE_TARGET."
