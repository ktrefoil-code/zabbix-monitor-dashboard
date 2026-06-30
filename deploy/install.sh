#!/bin/bash
# =============================================================================
# Zabbix Grid Dashboard — インストールスクリプト
#
# 使い方:
#   sudo bash deploy/install.sh [インストール先ディレクトリ] [Webサーバー種別]
#
# 例:
#   sudo bash deploy/install.sh                             # デフォルト設定
#   sudo bash deploy/install.sh /var/www/html/monitor      # インストール先変更
#   sudo bash deploy/install.sh /var/www/html/monitor nginx # Nginx 用
# =============================================================================
set -euo pipefail

# ---- 設定 -------------------------------------------------------------------
DEST_DIR="${1:-/var/www/html/zbx-dashboard}"
WEB_SERVER="${2:-apache}"   # apache | nginx
SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APACHE_CONF_DIR="/etc/apache2/conf-available"
NGINX_CONF_DIR="/etc/nginx/conf.d"
WEB_USER="www-data"

# ---- ログ関数 ---------------------------------------------------------------
log()  { echo "[$(date '+%H:%M:%S')] $*"; }
ok()   { echo "[$(date '+%H:%M:%S')] ✓ $*"; }
err()  { echo "[ERROR] $*" >&2; exit 1; }
warn() { echo "[WARN]  $*" >&2; }

# ---- root チェック ----------------------------------------------------------
[ "$(id -u)" -eq 0 ] || err "このスクリプトは sudo で実行してください"

log "=== Zabbix Grid Dashboard インストール開始 ==="
log "インストール先  : $DEST_DIR"
log "Webサーバー種別 : $WEB_SERVER"

# ---- ソースファイル確認 -----------------------------------------------------
for f in index.html config.js api.js dashboard.js style.css; do
    [ -f "$SCRIPT_DIR/$f" ] || err "ソースファイルが見つかりません: $SCRIPT_DIR/$f"
done

# ---- ディレクトリ作成 -------------------------------------------------------
log "ディレクトリを作成中: $DEST_DIR"
mkdir -p "$DEST_DIR"

# ---- ファイルコピー ---------------------------------------------------------
log "ファイルをコピー中..."
cp "$SCRIPT_DIR/index.html"    "$DEST_DIR/"
cp "$SCRIPT_DIR/api.js"        "$DEST_DIR/"
cp "$SCRIPT_DIR/dashboard.js"  "$DEST_DIR/"
cp "$SCRIPT_DIR/style.css"     "$DEST_DIR/"

# config.js は既存を上書きしない（設定保護）
if [ -f "$DEST_DIR/config.js" ]; then
    warn "config.js は既存ファイルを保持します（更新する場合は手動でコピー）"
    cp "$SCRIPT_DIR/config.js" "$DEST_DIR/config.js.new"
    log "  → 新しい設定テンプレート: $DEST_DIR/config.js.new"
else
    cp "$SCRIPT_DIR/config.js" "$DEST_DIR/"
    log "  → config.js をコピーしました。APIトークンを設定してください"
fi

# ---- パーミッション設定 -----------------------------------------------------
chmod 644 "$DEST_DIR"/*.html "$DEST_DIR"/*.js "$DEST_DIR"/*.css 2>/dev/null || true
chown -R "$WEB_USER":"$WEB_USER" "$DEST_DIR" 2>/dev/null || warn "chown 失敗（権限変更をスキップ）"

# ---- Apache 設定 ------------------------------------------------------------
setup_apache() {
    [ -d "$APACHE_CONF_DIR" ] || { warn "Apache 設定ディレクトリが見つかりません: $APACHE_CONF_DIR"; return; }

    CONF_FILE="$APACHE_CONF_DIR/zbx-dashboard.conf"
    if [ -f "$CONF_FILE" ]; then
        warn "Apache 設定ファイルが既に存在します: $CONF_FILE（上書きをスキップ）"
    else
        cp "$(dirname "$0")/apache-alias.conf" "$CONF_FILE"
        # インストール先のパスを設定ファイルへ反映
        sed -i "s|/var/www/html/zbx-dashboard|$DEST_DIR|g" "$CONF_FILE"
        log "Apache 設定ファイルを配置: $CONF_FILE"
    fi

    # headers モジュール確認
    a2enmod headers 2>/dev/null || warn "mod_headers が有効化できませんでした"

    a2enconf zbx-dashboard 2>/dev/null || warn "a2enconf が失敗しました"

    if command -v systemctl >/dev/null 2>&1 && systemctl is-active apache2 >/dev/null 2>&1; then
        apache2ctl configtest && systemctl reload apache2 && ok "Apache をリロードしました"
    else
        service apache2 reload 2>/dev/null && ok "Apache をリロードしました" || warn "Apache のリロードに失敗（手動で再起動してください）"
    fi
}

# ---- Nginx 設定 -------------------------------------------------------------
setup_nginx() {
    [ -d "$NGINX_CONF_DIR" ] || { warn "Nginx 設定ディレクトリが見つかりません: $NGINX_CONF_DIR"; return; }

    CONF_FILE="$NGINX_CONF_DIR/zbx-dashboard.conf"
    if [ -f "$CONF_FILE" ]; then
        warn "Nginx 設定ファイルが既に存在します: $CONF_FILE（上書きをスキップ）"
    else
        cp "$(dirname "$0")/nginx-proxy.conf" "$CONF_FILE"
        sed -i "s|/var/www/html/zbx-dashboard|$DEST_DIR|g" "$CONF_FILE"
        log "Nginx 設定ファイルを配置: $CONF_FILE"
    fi

    nginx -t && nginx -s reload && ok "Nginx をリロードしました" || warn "Nginx のリロードに失敗（手動で再起動してください）"
}

case "$WEB_SERVER" in
    apache) setup_apache ;;
    nginx)  setup_nginx  ;;
    *)      warn "不明なWebサーバー種別: $WEB_SERVER（設定ファイルのコピーをスキップ）" ;;
esac

# ---- インストール後の案内 ---------------------------------------------------
IPADDR=$(hostname -I 2>/dev/null | awk '{print $1}') || IPADDR="<サーバーIP>"
URLPATH="${DEST_DIR#/var/www/html}"

log ""
log "=== インストール完了 ==="
log ""
log "【次のステップ】"
log "  1. APIトークンを設定:"
log "       $DEST_DIR/config.js"
log "       → apiToken: \"YOUR_API_TOKEN_HERE\" を取得したトークンに変更"
log ""
log "  2. ブラウザでアクセス:"
log "       http://$IPADDR${URLPATH}/"
log "       http://localhost${URLPATH}/"
log ""
log "  APIトークン取得: Zabbix → 管理 → ユーザー → APIトークン → 作成"
log ""
