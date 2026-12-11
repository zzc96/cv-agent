#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

require_sudo() {
  if [ "$(id -u)" -eq 0 ]; then
    "$@"
  else
    sudo "$@"
  fi
}

install_docker_if_missing() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    return 0
  fi

  echo "[1/5] Installing Docker Engine and Docker Compose plugin..."
  require_sudo apt-get update -qq
  require_sudo apt-get install -y -qq ca-certificates curl gnupg openssl
  if ! command -v docker >/dev/null 2>&1; then
    curl -fsSL https://get.docker.com | require_sudo sh
  fi
  if [ "$(id -u)" -ne 0 ]; then
    require_sudo usermod -aG docker "$USER" || true
  fi
}

run_docker() {
  if docker info >/dev/null 2>&1; then
    docker "$@"
  else
    require_sudo docker "$@"
  fi
}

detect_public_ip() {
  if [ -n "${MAGPIE_IP:-}" ]; then
    echo "$MAGPIE_IP"
    return 0
  fi
  local ip=""
  ip="$(curl -4fsSL --max-time 8 https://api.ipify.org 2>/dev/null || curl -4fsSL --max-time 8 https://ifconfig.me 2>/dev/null || true)"
  ip="$(echo "$ip" | tr -d '[:space:]')"
  if [ -z "$ip" ]; then
    echo "Failed to detect public IPv4 automatically. Pass MAGPIE_IP=<your-ip> and rerun." >&2
    exit 1
  fi
  echo "$ip"
}

install_docker_if_missing

echo "[2/5] Preparing configuration (.env)..."
if [ -f .env ]; then
  # shellcheck disable=SC1091
  source .env
fi

PUBLIC_IP="$(detect_public_ip)"
IP_DASHED="${PUBLIC_IP//./-}"
DNS_SUFFIX="${DNS_SUFFIX:-nip.io}"

MAGPIE_API_DOMAIN="${MAGPIE_API_DOMAIN:-api.${IP_DASHED}.${DNS_SUFFIX}}"
MAGPIE_UI_DOMAIN="${MAGPIE_UI_DOMAIN:-ui.${IP_DASHED}.${DNS_SUFFIX}}"
ALLOWED_ORIGIN="${ALLOWED_ORIGIN:-https://zzc96.github.io}"

if [ -z "${MAGPIE_WEB_KEY:-}" ]; then
  MAGPIE_WEB_KEY="$(openssl rand -hex 20)"
fi

cat > .env <<EOF
MAGPIE_IP=${PUBLIC_IP}
MAGPIE_API_DOMAIN=${MAGPIE_API_DOMAIN}
MAGPIE_UI_DOMAIN=${MAGPIE_UI_DOMAIN}
MAGPIE_WEB_KEY=${MAGPIE_WEB_KEY}
ALLOWED_ORIGIN=${ALLOWED_ORIGIN}
EOF
chmod 600 .env

echo "[3/5] Pulling images and starting Magpie + Caddy..."
run_docker compose pull
run_docker compose up -d

echo "[4/5] Waiting for Magpie gateway to become ready..."
READY=0
for _ in $(seq 1 30); do
  if run_docker exec cv-agent-magpie magpie healthcheck >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 2
done

if [ "$READY" -ne 1 ]; then
  echo "Magpie did not pass healthcheck within 60s. Check logs: docker compose logs magpie" >&2
  exit 1
fi

echo "[5/5] Ensuring cv-agent gateway key exists..."
EXISTING_KEYS="$(run_docker exec cv-agent-magpie magpie gateway-key list 2>/dev/null || true)"
NEW_GATEWAY_KEY=""
if ! echo "$EXISTING_KEYS" | grep -q "cv-agent"; then
  NEW_GATEWAY_KEY="$(run_docker exec cv-agent-magpie magpie gateway-key add "cv-agent" | tr -d '\r')"
fi

echo ""
echo "================================================================"
echo "Magpie + Caddy HTTPS deployment complete."
echo "Make sure TCP ports 80 and 443 are open in your cloud firewall."
echo ""
echo "1. Magpie Web 面板地址 (粘贴到 CV Agent 设置 -> Magpie Web 面板地址):"
echo "   https://${MAGPIE_UI_DOMAIN}/?k=${MAGPIE_WEB_KEY}"
echo ""
echo "2. API Base URL (粘贴到 CV Agent 设置 -> API Base URL):"
echo "   https://${MAGPIE_API_DOMAIN}/v1"
echo ""
if [ -n "$NEW_GATEWAY_KEY" ]; then
  echo "3. API Key / Gateway Key (仅显示一次，请立即保存并粘贴到 CV Agent -> API Key):"
  echo "   ${NEW_GATEWAY_KEY}"
else
  echo "3. API Key / Gateway Key:"
  echo "   已存在名为 cv-agent 的密钥；如需新建请运行:"
  echo "   docker exec cv-agent-magpie magpie gateway-key add \"cv-agent-2\""
fi
echo ""
echo "注意: 在 CV Agent 里关闭「通过本地代理转发 LLM 请求」，直接连接即可。"
echo "如果 Let's Encrypt 遇到 nip.io 频控，可用 DNS_SUFFIX=sslip.io 重跑本脚本。"
echo "================================================================"
