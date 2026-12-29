# Deploy de Produção — TLS (HTTPS), Segredos, Backups Off-site e Monitorização

Guia operacional para implantar o **Kudiba ERP** num servidor Linux (Ubuntu/Debian) pronto para produção.

---

## 1. Endurecimento Inicial do Servidor (VPS)

```bash
# Firewall: permitir apenas SSH, HTTP (redirect/ACME) e HTTPS
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable

# Proteção SSH contra brute-force
sudo apt-get update && sudo apt-get install -y fail2ban curl openssl
sudo systemctl enable --now fail2ban
```

---

## 2. Geração de Segredos Fortes de Produção

```bash
chmod +x scripts/generate-prod-env.sh scripts/sync-backups-offsite.sh scripts/monitor-health.sh
./scripts/generate-prod-env.sh .env
```

Edite `.env` (permissões `600`) para completar os valores do seu domínio e da AGT:
- `KUDIBA_DOMAIN=app.seudominio.ao`
- `KUDIBA_TLS_EMAIL=infra@seudominio.ao`
- `CORS_ALLOWED_ORIGINS=https://app.seudominio.ao`
- `AGT_USERNAME`, `AGT_PASSWORD`, `AGT_SOFTWARE_PRIVATE_KEY_PATH` e `AGT_RSA_PRIVATE_KEY_PATH` (ver [CHECKLIST_PRODUCAO_AGT.md](../agt/CHECKLIST_PRODUCAO_AGT.md)).

---

## 3. Arranque com TLS Automático (Caddy + Let's Encrypt)

O ficheiro `docker-compose.prod.yml` remove todas as portas públicas de `postgres`, `gateway-redis`, `rabbitmq`, `kafka`, `gateway` e `frontend`, expondo apenas o **Caddy** nas portas `80/443` com certificado TLS automático e HTTP/2 + HTTP/3:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

Verifique os logs do certificado TLS:
```bash
docker logs -f kudiba-caddy-tls
```

---

## 4. Backups Off-site Cifrados (Cron Diário)

O script `scripts/sync-backups-offsite.sh` verifica que **todos** os ficheiros `.zip.enc` possuem o cabeçalho `KDB1` (AES-256-GCM) antes de os enviar para S3 / Backblaze B2 via `rclone` ou `aws`:

```cron
# /etc/cron.d/kudiba-backups (executa todos os dias às 03:30)
30 3 * * * root OFFSITE_TARGET="b2:kudiba-backups-ao" RETENTION_DAYS=30 /opt/kudiba/scripts/sync-backups-offsite.sh >> /var/log/kudiba-backup-sync.log 2>&1
```

---

## 5. Monitorização Contínua e Alertas (Cron a cada 5 min)

```cron
# /etc/cron.d/kudiba-monitor
*/5 * * * * root GATEWAY_URL="https://app.seudominio.ao" ALERT_WEBHOOK_URL="https://hooks.slack.com/services/..." /opt/kudiba/scripts/monitor-health.sh >> /var/log/kudiba-monitor.log 2>&1
```

---

## 6. Validação Pré-Produção (Smoke de Segurança + Carga)

```bash
python3 scripts/test-load-smoke.py \
  --gateway-url https://app.seudominio.ao \
  --email admin@empresa.ao \
  --password '...' \
  --requests 100 \
  --concurrency 10
```
