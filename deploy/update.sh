#!/bin/bash
# =============================================================================
# Zabbix Grid Dashboard — 更新スクリプト（config.js は保持）
#
# 使い方:
#   sudo bash deploy/update.sh [インストール先ディレクトリ] [Webサーバー種別]
# =============================================================================
set -euo pipefail

DEST_DIR="${1:-/var/www/html/zbx-dashboard}"
WEB_SERVER="${2:-apache}"
SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
WEB_USER="www-data"

log()  { echo "[$(date '+%H:%M:%S')] $*"; }
ok()   { echo "[$(date '+%H:%M:%S')] ✓ $*"; }
err()  { echo "[ERROR] $*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || err "このスクリプトは sudo で実行してください"
[ -d "$DEST_DIR" ]    || err "インストール先が見つかりません: $DEST_DIR"

log "=== Zabbix Grid Dashboard 更新中 ==="

# config.js は除いてコピー（設定保護）
for f in index.html api.js dashboard.js style.css; do
    cp "$SCRIPT_DIR/$f" "$DEST_DIR/$f"
    log "  更新: $f"
done

# config.js の差分を .new として保存
cp "$SCRIPT_DIR/config.js" "$DEST_DIR/config.js.new"
log "  設定テンプレート: config.js.new（手動でマージしてください）"

chmod 644 "$DEST_DIR"/*.html "$DEST_DIR"/*.js "$DEST_DIR"/*.css 2>/dev/null || true
chown -R "$WEB_USER":"$WEB_USER" "$DEST_DIR" 2>/dev/null || true

# Webサーバーのリロード
case "$WEB_SERVER" in
    apache)
        systemctl reload apache2 2>/dev/null || service apache2 reload 2>/dev/null || true
        ok "Apache をリロードしました"
        ;;
    nginx)
        nginx -s reload 2>/dev/null || true
        ok "Nginx をリロードしました"
        ;;
esac

ok "更新完了（ブラウザで Ctrl+Shift+R を押してください）"
