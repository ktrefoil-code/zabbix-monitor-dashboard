"use strict";

/**
 * Zabbix API 接続設定 — テンプレートファイル
 *
 * 使い方:
 *   cp config.example.js config.js
 *   # config.js を編集して実際の値を設定する
 *
 * ⚠ config.js は .gitignore に含まれており、リポジトリには含まれません。
 *   APIトークンや接続先URLをこのファイル（config.example.js）に書かないこと。
 *
 * APIトークンの取得手順（Zabbix 7.0）:
 *   管理 → ユーザー → APIトークン → APIトークンの作成
 *   ロール: Zabbix Super Admin 推奨（全グループ・全ホストを表示するため）
 *
 * 配信方法（CORS回避のため Apache から提供を推奨）:
 *   /var/www/html/<ディレクトリ>/ に config.js を配置して使用する
 */
const CONFIG = Object.freeze({
  /** Zabbix API エンドポイント（例: http://zabbix.example.com/zabbix/api_jsonrpc.php） */
  apiUrl: "http://YOUR_ZABBIX_SERVER/zabbix/api_jsonrpc.php",

  /** APIトークン（Zabbix 管理画面で発行した値を設定する） */
  apiToken: "YOUR_API_TOKEN_HERE",

  /** クリック時に開くZabbixのベースURL（例: http://zabbix.example.com/zabbix） */
  zabbixBaseUrl: "http://YOUR_ZABBIX_SERVER/zabbix",

  /** 自動更新間隔（ミリ秒）デフォルト: 60秒 */
  refreshInterval: 60_000,

  /** APIリクエストタイムアウト（ミリ秒）デフォルト: 10秒 */
  requestTimeout: 10_000,
});
