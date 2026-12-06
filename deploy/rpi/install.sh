#!/usr/bin/env bash
set -euo pipefail

# DymoCraft Raspberry Pi OS ARM64 installer
# Usage: sudo ./deploy/rpi/install.sh [path/to/dymocraft-server] [path/to/dist]

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BINARY_SRC="${1:-target/release/dymocraft-server}"
DIST_SRC="${2:-dist}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Esegui come root: sudo $0 [binary_path] [dist_path]" >&2
  exit 1
fi

if [[ ! -f "$BINARY_SRC" ]]; then
  echo "Binario non trovato: $BINARY_SRC (compila con: cargo build --release -p dymocraft-server)" >&2
  exit 1
fi

if [[ ! -d "$DIST_SRC" ]]; then
  echo "Directory frontend non trovata: $DIST_SRC (compila con: pnpm build)" >&2
  exit 1
fi

apt-get update
apt-get install -y cups avahi-daemon avahi-utils printer-driver-dymo cups-ipp-utils

systemctl enable --now cups avahi-daemon
cupsctl --share-printers

if ! id -u dymocraft >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin dymocraft
fi

install -m 0755 "$BINARY_SRC" /usr/local/bin/dymocraft-server
rm -rf /opt/dymocraft/dist
mkdir -p /opt/dymocraft
cp -R "$DIST_SRC" /opt/dymocraft/dist
chown -R dymocraft:dymocraft /opt/dymocraft

mkdir -p /var/lib/dymocraft
chown -R dymocraft:dymocraft /var/lib/dymocraft

if [[ ! -f /etc/default/dymocraft-server ]]; then
  install -m 0644 "$SCRIPT_DIR/dymocraft-server.env.example" /etc/default/dymocraft-server
fi

install -m 0644 "$SCRIPT_DIR/dymocraft-server.service" /etc/systemd/system/dymocraft-server.service
install -m 0644 "$SCRIPT_DIR/dymocraft-avahi-alias.service" /etc/systemd/system/dymocraft-avahi-alias.service

systemctl daemon-reload
systemctl enable --now dymocraft-avahi-alias.service dymocraft-server.service

echo "Verifica health locale..."
sleep 1
curl -fsS http://127.0.0.1/api/health
echo ""
echo "Installazione completata. Apri http://dymocraft.local dalla rete locale."
