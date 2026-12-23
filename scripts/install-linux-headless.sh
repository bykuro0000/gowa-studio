#!/usr/bin/env bash
set -euo pipefail

# GoWa Studio Desktop — Headless Linux systemd (--user) Service Installer
# Menjalankan Backend Node + WAHA GOWS Engine + Automation Daemon 24/7 di background Linux.
# Mendukung mode standalone (pasca instalasi paket .deb GoWa Studio) maupun mode repository source.

SERVICE_NAME="gowa-studio.service"
USER_SYSTEMD_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
SERVICE_PATH="$USER_SYSTEMD_DIR/$SERVICE_NAME"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DEB_INSTALL_DIR="/usr/lib/GoWa Studio"

DESKTOP_DATA_DIR="${GOWA_STUDIO_DESKTOP_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/gowa-studio}"
if [[ -n "${GOWA_STUDIO_DATA_DIR:-}" ]]; then
  DATA_DIR="$GOWA_STUDIO_DATA_DIR"
else
  DATA_DIR="$DESKTOP_DATA_DIR/data"
fi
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

first_existing_file() {
  local p
  for p in "$@"; do
    if [[ -n "$p" && -f "$p" ]]; then
      printf '%s' "$p"
      return 0
    fi
  done
  return 1
}

first_existing_dir() {
  local p
  for p in "$@"; do
    if [[ -n "$p" && -d "$p" ]]; then
      printf '%s' "$p"
      return 0
    fi
  done
  return 1
}

first_executable_file() {
  local p
  for p in "$@"; do
    if [[ -n "$p" && -x "$p" && ! -d "$p" ]]; then
      printf '%s' "$p"
      return 0
    fi
  done
  return 1
}

cmd_install() {
  check_systemd

  local server_entry=""
  server_entry="$(first_existing_file \
    "${GOWA_STUDIO_SERVER_ENTRY:-}" \
    "$DEB_INSTALL_DIR/_up_/dist/server.cjs" \
    "$DEB_INSTALL_DIR/dist/server.cjs" \
    "$SCRIPT_DIR/dist/server.cjs" \
    "$PROJECT_DIR/dist/server.cjs" || true)"

  if [[ -z "$server_entry" && -f "$PROJECT_DIR/package.json" ]]; then
    if ! command -v npm >/dev/null 2>&1; then
      echo "[ERROR] npm tidak ditemukan untuk membangun dist/server.cjs di $PROJECT_DIR." >&2
      exit 1
    fi
    echo "[INFO] dist/server.cjs belum ditemukan, menjalankan npm run build di $PROJECT_DIR..."
    (cd "$PROJECT_DIR" && npm run build)
    if [[ -f "$PROJECT_DIR/dist/server.cjs" ]]; then
      server_entry="$PROJECT_DIR/dist/server.cjs"
    fi
  fi

  if [[ -z "$server_entry" ]]; then
    echo "[ERROR] dist/server.cjs tidak ditemukan." >&2
    echo "        Pasang paket .deb GoWa Studio terlebih dahulu (agar tersedia di '$DEB_INSTALL_DIR/_up_/dist/server.cjs')," >&2
    echo "        atau jalankan skrip ini dari dalam direktori source repository GoWa Studio." >&2
    exit 1
  fi

  local waha_bundle_dir=""
  waha_bundle_dir="$(first_existing_dir \
    "${GOWA_STUDIO_WAHA_BUNDLE_DIR:-}" \
    "${GOWA_STUDIO_WAHA_DIR:-}" \
    "$DEB_INSTALL_DIR/resources/waha-bundle" \
    "$DEB_INSTALL_DIR/waha-bundle" \
    "$SCRIPT_DIR/resources/waha-bundle" \
    "$SCRIPT_DIR/waha-bundle" \
    "$PROJECT_DIR/src-tauri/resources/waha-bundle" \
    "$PROJECT_DIR/waha-bundle" || true)"

  local resources_dir=""
  resources_dir="$(first_existing_dir \
    "${GOWA_STUDIO_RESOURCES_DIR:-}" \
    "$DEB_INSTALL_DIR" \
    "$PROJECT_DIR/src-tauri" || true)"

  local ext_zip=""
  ext_zip="$(first_existing_file \
    "${GOWA_STUDIO_EXTENSION_ZIP:-}" \
    "$DEB_INSTALL_DIR/resources/extension/gowa-studio-chrome-extension.zip" \
    "$PROJECT_DIR/src-tauri/resources/extension/gowa-studio-chrome-extension.zip" \
    "$PROJECT_DIR/dist/gowa-studio-extension.zip" || true)"

  local node_bin=""
  local system_node=""
  system_node="$(command -v node || true)"
  node_bin="$(first_executable_file \
    "${GOWA_STUDIO_NODE_BIN:-}" \
    "${waha_bundle_dir:+$waha_bundle_dir/node/bin/node}" \
    "${waha_bundle_dir:+$waha_bundle_dir/node/node}" \
    "$system_node" || true)"

  if [[ -z "$node_bin" ]]; then
    echo "[ERROR] Runtime Node.js tidak ditemukan (baik bundled maupun sistem PATH). Pasang paket .deb atau Node.js 22+." >&2
    exit 1
  fi

  local work_dir="$DATA_DIR"
  if [[ "$server_entry" == "$PROJECT_DIR/"* && -d "$PROJECT_DIR" ]]; then
    work_dir="$PROJECT_DIR"
  fi

  mkdir -p "$USER_SYSTEMD_DIR" "$DESKTOP_DATA_DIR" "$DATA_DIR"

  {
    cat <<EOF
[Unit]
Description=GoWa Studio Desktop — WAHA GOWS Suite & 24/7 Automation Daemon
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$work_dir
ExecStart="$node_bin" "$server_entry"
Restart=always
RestartSec=5
Environment="NODE_ENV=production"
Environment="PORT=$PORT"
Environment="GOWA_STUDIO_DESKTOP=1"
Environment="GOWA_STUDIO_DATA_DIR=$DATA_DIR"
Environment="GOWA_STUDIO_DESKTOP_DATA_DIR=$DESKTOP_DATA_DIR"
EOF
    if [[ -n "$waha_bundle_dir" ]]; then
      printf 'Environment="GOWA_STUDIO_WAHA_BUNDLE_DIR=%s"\n' "$waha_bundle_dir"
      printf 'Environment="GOWA_STUDIO_WAHA_DIR=%s"\n' "$waha_bundle_dir"
      printf 'Environment="WAHA_BUNDLE_DIR=%s"\n' "$waha_bundle_dir"
    fi
    if [[ -n "$resources_dir" ]]; then
      printf 'Environment="GOWA_STUDIO_RESOURCES_DIR=%s"\n' "$resources_dir"
      printf 'Environment="TAURI_RESOURCE_DIR=%s"\n' "$resources_dir"
    fi
    if [[ -n "$ext_zip" ]]; then
      printf 'Environment="GOWA_STUDIO_EXTENSION_ZIP=%s"\n' "$ext_zip"
    fi
    cat <<EOF

[Install]
WantedBy=default.target
EOF
  } > "$SERVICE_PATH"

  systemctl --user daemon-reload
  systemctl --user enable --now "$SERVICE_NAME"
  echo "[OK] Service '$SERVICE_NAME' terpasang dan berjalan di http://127.0.0.1:$PORT"
  echo "     Server entry: $server_entry"
  echo "     Node runtime: $node_bin"
  if [[ -n "$waha_bundle_dir" ]]; then
    echo "     WAHA bundle : $waha_bundle_dir"
  fi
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
