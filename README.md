# Grid Monitor — 死活監視ダッシュボード

Zabbix と連携し、ホストのステータスをリアルタイムにグリッド表示する軽量ダッシュボードです。  
バニラ JavaScript のみで実装されており、フレームワーク不要で動作します。

---

## 画面構成

| タブ | 内容 |
|------|------|
| ダッシュボード | ホストをステータス色のマスで一覧表示。CPU使用率をマス内に常時表示 |
| 障害履歴・統計 | 稼働率・障害件数・MTTR のサマリーカード、タイムライン、日次棒グラフ |

詳細モーダル（ホストマスをクリック）では CPU / メモリ / ディスク / 稼働率を 2×2 のカードで表示します。

---

## 主な機能

- **グリッド表示** — グループ別にホストをまとめて表示。ステータスに応じて色分け（OK / WARNING / DOWN / MAINTENANCE / UNKNOWN）
- **CPU 使用率** — 各マスに CPU% をリアルタイム表示（Zabbix API データ）
- **詳細モーダル** — クリックで CPU / メモリ / ディスク / 稼働率をカード表示、Zabbix 画面へのリンク付き
- **検索・フィルター** — ホスト名検索、ステータス絞り込み、グループ選択
- **自動更新** — 設定した間隔（デフォルト 60 秒）で Zabbix API を定期取得、カウントダウン表示
- **障害統計タブ** — タイムライン、日次棒グラフ（Chart.js）、稼働率・MTTR カード
- **グループ折りたたみ** — 状態を localStorage に保持

---

## ステータス凡例

| 色 | ステータス | 条件 |
|----|-----------|------|
| 緑 | OK | 有効な障害トリガーなし |
| 黄 | WARNING | 深刻度 2〜3 の障害 |
| 赤（点滅） | DOWN | 深刻度 4 以上の障害 |
| 灰 | MAINTENANCE | Zabbix のメンテナンス設定中 |
| 暗青 | UNKNOWN | データ取得不可 |

---

## 動作要件

### サーバー側

| 項目 | 要件 |
|------|------|
| Zabbix | 6.0 LTS 以上（7.0 推奨） |
| Zabbix API | JSON-RPC API が有効なこと |
| Web サーバー | Apache 2.4 または Nginx（静的ファイル配信用） |

### クライアント側（ブラウザ）

| ブラウザ | バージョン |
|---------|-----------|
| Chrome / Edge | 最新版 |
| Firefox | 最新版 |
| Safari | 15 以上 |

> CORS 回避のため、ダッシュボードは **Zabbix と同じサーバー**、または**同一オリジン**から配信することを推奨します。

---

## ファイル構成

```
.
├── index.html          # ダッシュボード本体
├── style.css           # ダークテーマ CSS
├── dashboard.js        # グリッド描画・タブ制御・フィルター処理
├── api.js              # Zabbix JSON-RPC API クライアント
├── config.example.js   # 設定テンプレート（config.js を作成して使用）
├── config.js           # ★ 接続設定（.gitignore 除外済み — 各環境で個別作成）
└── deploy/
    ├── install.sh          # 初回インストールスクリプト
    ├── update.sh           # 更新スクリプト（config.js を保護しつつ更新）
    ├── apache-alias.conf   # Apache 設定例
    └── nginx-proxy.conf    # Nginx 設定例
```

> `config.js` は `.gitignore` に含まれており、リポジトリには **含まれていません**。  
> API トークンや接続先 URL の漏洩を防ぐため、各環境で `config.example.js` を元に作成してください。

---

## クイックスタート（開発環境）

```bash
# 1. リポジトリを取得
git clone git@github.com:<ユーザー名>/zabbix-monitor-dashboard.git
cd zabbix-monitor-dashboard

# 2. 設定ファイルを作成
cp config.example.js config.js
# config.js を編集して apiUrl・apiToken を設定

# 3. Apache で配信（CORS 回避のため推奨）
sudo bash deploy/install.sh
# → http://localhost/zbx-dashboard/ でアクセス
```

詳細な手順は [DEPLOY.md](DEPLOY.md) を参照してください。

---

## Zabbix API トークンの取得

1. Zabbix 管理画面にログイン
2. **右上アイコン → API tokens → Create API token**
3. 名前: `grid-monitor-dashboard`、ロール: **Zabbix Super Admin** 推奨
4. 発行されたトークン文字列を `config.js` の `apiToken` に設定

---

## 設定項目（config.js）

| キー | 説明 | デフォルト |
|------|------|-----------|
| `apiUrl` | Zabbix API エンドポイント | — |
| `apiToken` | Zabbix API トークン | — |
| `zabbixBaseUrl` | Zabbix 画面のベース URL（モーダルリンク用） | — |
| `refreshInterval` | 自動更新間隔（ミリ秒） | `60000`（60 秒） |
| `requestTimeout` | API タイムアウト（ミリ秒） | `10000`（10 秒） |

---

## 使用ライブラリ

| ライブラリ | バージョン | 用途 |
|-----------|-----------|------|
| [Chart.js](https://www.chartjs.org/) | v4（CDN） | 障害統計タブの棒グラフ |

その他の依存関係はありません。
