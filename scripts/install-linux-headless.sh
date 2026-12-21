#!/usr/bin/env bash
set -euo pipefail

# GoWa Studio Desktop — Headless Linux systemd (--user) Service Installer
# Menjalankan Backend Node + WAHA Engine + Automation Daemon 24/7 di background Linux.

SERVICE_NAME="gowa-studio.service"
USER_SYSTEMD_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
SERVICE_PATH="$USER_SYSTEMD_DIR/$SERVICE_NAME"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DATA_DIR="${GOWA_STUDIO_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/gowa-studio}"
PORT="${PORT:-3030}"

usage() {
  cat <<EOF
GoWa Studio Desktop — Linux Systemd Headless Daemon Installer

Pemakaian:
  $0 install     Pasang & aktifkan systemd user service 24/7
  $0 status      Cek status service & log terbaru
  $0 restart     Restart service & WAHA Engine
  $0 uninstall   Hentikan dan hapus systemd user service
EOF
}

check_systemd() {
  if ! command -v systemctl >/dev/null 2>&1; then
    echo "[ERROR] systemctl tidak tersedia di lingkungan Linux ini." >&2
    exit 1
  fi
}

cmd_install() {
  check_systemd
  local node_bin
  node_bin="$(command -v node || true)"
  if [[ -z "$node_bin" ]]; then
    echo "[ERROR] Node.js belum terpasang di PATH. Pasang Node.js 22+ terlebih dahulu." >&2
    exit 1
  fi

  local server_entry="$PROJECT_DIR/dist/server.cjs"
  if [[ ! -f "$server_entry" ]]; then
    echo "[INFO] dist/server.cjs belum ditemukan, menjalankan npm run build..."
    (cd "$PROJECT_DIR" && npm run build)
  fi

  mkdir -p "$USER_SYSTEMD_DIR" "$DATA_DIR" "$DATA_DIR/data" "$DATA_DIR/waha-sessions"

  cat > "$SERVICE_PATH" <<EOF
[Unit]
Description=GoWa Studio Desktop — WAHA GOWS Suite & 24/7 Automation Daemon
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$PROJECT_DIR
ExecStart=$node_bin $server_entry
Restart=always
RestartSec=5
Environment=NODE_ENV=production
Environment=PORT=$PORT
Environment=GOWA_STUDIO_DESKTOP=1
Environment=GOWA_STUDIO_DATA_DIR=$DATA_DIR/data
Environment=GOWA_STUDIO_DESKTOP_DATA_DIR=$DATA_DIR

[Install]
WantedBy=default.target
EOF

  systemctl --user daemon-reload
  systemctl --user enable --now "$SERVICE_NAME"
  echo "[OK] Service '$SERVICE_NAME' terpasang dan berjalan di http://127.0.0.1:$PORT"
  echo "     Data & sesi WhatsApp disimpan di: $DATA_DIR"
  echo "     Tips agar tetap aktif walau logout SSH: sudo loginctl enable-linger $USER"
}

cmd_status() {
  check_systemd
  systemctl --user status "$SERVICE_NAME" --no-pager || true
  journalctl --user -u "$SERVICE_NAME" -n 25 --no-pager || true
}

cmd_restart() {
  check_systemd
  systemctl --user restart "$SERVICE_NAME"
  echo "[OK] Service '$SERVICE_NAME' berhasil di-restart."
}

cmd_uninstall() {
  check_systemd
  systemctl --user disable --now "$SERVICE_NAME" 2>/dev/null || true
  rm -f "$SERVICE_PATH"
  systemctl --user daemon-reload
  echo "[OK] Service '$SERVICE_NAME' berhasil dihentikan dan dihapus."
}

ACTION="${1:-install}"
case "$ACTION" in
  install|--install) cmd_install ;;
  status|--status) cmd_status ;;
  restart|--restart) cmd_restart ;;
  uninstall|--uninstall|remove) cmd_uninstall ;;
  -h|--help|help) usage ;;
  *)
    echo "[ERROR] Perintah tidak dikenal: $ACTION" >&2
    usage
    exit 1
    ;;
esac
