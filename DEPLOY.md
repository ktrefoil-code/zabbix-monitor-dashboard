# Grid Monitor — 展開手順書

開発環境（WSL2）から本番 Zabbix サーバーへのデプロイ手順を説明します。

---

## 重要事項

| 項目 | 内容 |
|------|------|
| リポジトリ公開設定 | **Public** リポジトリ — `config.js` は絶対に Push しないこと |
| `config.js` の管理 | `.gitignore` 除外済み。開発・本番それぞれの環境で個別に作成する |
| API トークン | 開発・本番で**別々のトークン**を発行して使用する |

> ⚠ **`config.js` が Push されると API トークンが公開されます。**  
> Push 前に必ず `git ls-files | grep config.js` で追跡対象外であることを確認してください。

---

## 全体フロー

```
① 開発環境でコード修正・動作確認
        ↓
② git commit → git push（config.js は除外）
        ↓
③ 本番サーバーで git pull
        ↓
④ （初回のみ）config.js を作成・Apache 設定
```

---

## STEP 1｜Zabbix API トークンの発行

### 開発環境用

1. 開発 Zabbix 管理画面にログイン
2. **右上アイコン → API tokens → Create API token**
3. 設定:

   | 項目 | 値 |
   |------|----|
   | Name | `grid-monitor-dev` |
   | User | 管理者アカウントまたは閲覧専用ユーザー |
   | Expires at | 任意（開発用は長めでも可） |

4. 発行されたトークンをコピーして控えておく

### 本番環境用（本番サーバーでの作業時に実施）

- Name: `grid-monitor-prod`
- **推奨:** 閲覧専用（Read-only）ロールのユーザーで発行（トークン漏洩時の被害を最小化）

---

## STEP 2｜開発環境のセットアップ（初回のみ）

```bash
# リポジトリを取得
git clone git@github.com:<ユーザー名>/zabbix-monitor-dashboard.git
cd zabbix-monitor-dashboard

# 設定ファイルを作成
cp config.example.js config.js
```

`config.js` を編集して開発環境の値を設定:

```javascript
const CONFIG = Object.freeze({
  apiUrl:          "http://localhost/zabbix/api_jsonrpc.php",
  apiToken:        "（STEP 1 で発行した開発用トークン）",
  zabbixBaseUrl:   "http://localhost/zabbix",
  refreshInterval: 60_000,
  requestTimeout:  10_000,
});
```

### Apache で配信（開発環境）

```bash
# 初回インストール（Apache + デフォルトパス）
sudo bash deploy/install.sh

# ブラウザで確認
# → http://localhost/zbx-dashboard/
```

---

## STEP 3｜コード変更を GitHub に反映

```bash
# 変更状態を確認
git status

# コミット（変更したファイルのみ指定）
git add index.html dashboard.js style.css api.js
git commit -m "変更内容を簡潔に記述"

# Push 前のセキュリティ確認
git ls-files | grep config.js   # 何も表示されなければ OK

# GitHub に送信
git push origin main
```

> GitHub のリポジトリページを開き、`config.js` が含まれていないことを目視確認してください。

---

## STEP 4｜本番サーバーへの初回デプロイ

### 4-1. Git のセットアップ（本番サーバーで実施）

```bash
# SSH キーを生成（既にある場合はスキップ）
ssh-keygen -t ed25519 -C "prod-zabbix-server"
cat ~/.ssh/id_ed25519.pub
# → 表示された公開鍵を GitHub → Settings → SSH keys に登録

# 接続確認
ssh -T git@github.com
# 「Hi ユーザー名!」と表示されれば OK
```

### 4-2. リポジトリを取得

```bash
cd /var/www/html

# クローン（ディレクトリ名は任意）
git clone git@github.com:<ユーザー名>/zabbix-monitor-dashboard.git zbx-dashboard

cd zbx-dashboard
ls
# index.html, dashboard.js, style.css, api.js, config.example.js が表示される
# config.js は含まれていない（正常）
```

### 4-3. 本番用 config.js を作成

```bash
cp config.example.js config.js
nano config.js   # または vi / vim
```

本番の値に書き換え:

```javascript
const CONFIG = Object.freeze({
  apiUrl:          "http://本番ZabbixサーバーのURL/zabbix/api_jsonrpc.php",
  apiToken:        "（STEP 1 で発行した本番用トークン）",
  zabbixBaseUrl:   "http://本番ZabbixサーバーのURL/zabbix",
  refreshInterval: 60_000,
  requestTimeout:  10_000,
});
```

パーミッションを設定:

```bash
chmod 640 config.js
ls -l config.js
# -rw-r----- が表示されれば OK
```

### 4-4. Apache の設定確認

```bash
# Apache が起動しているか確認
sudo systemctl status apache2

# 起動していない場合
sudo systemctl start apache2
sudo systemctl enable apache2
```

Apache の設定例（`/etc/apache2/conf-available/zbx-dashboard.conf`）:

```apache
Alias /zbx-dashboard /var/www/html/zbx-dashboard

<Directory /var/www/html/zbx-dashboard>
    Options -Indexes
    AllowOverride None
    Require all granted
</Directory>
```

```bash
sudo a2enconf zbx-dashboard
sudo systemctl reload apache2
```

### 4-5. 動作確認

`http://本番サーバーのIP/zbx-dashboard/` にアクセスして確認:

- [ ] ブラウザの Console（F12）にエラーが出ていない
- [ ] サーバー一覧（グリッド）が本番のホスト情報で表示される
- [ ] ステータス色（OK / WARNING / DOWN / MAINTENANCE）が正しく反映されている
- [ ] マス内に CPU 使用率が表示されている
- [ ] 検索・フィルター・グループ選択が動作する
- [ ] マスをクリックすると詳細モーダルが表示される
- [ ] 「障害履歴・統計」タブに切り替わる
- [ ] 60 秒ごとに「最終更新」の時刻が更新される

---

## STEP 5｜2 回目以降の更新フロー

### 開発環境（WSL2）

```bash
# コードを修正後
git add <変更したファイル>
git commit -m "変更内容"
git push origin main
```

### 本番サーバー

```bash
cd /var/www/html/zbx-dashboard
git pull
# config.js は .gitignore 対象のため上書きされない
```

> `git pull` 後にブラウザで **Ctrl + Shift + R**（ハードリフレッシュ）を実行してキャッシュを更新してください。

---

## Nginx を使用する場合

```bash
# インストール（Nginx 指定）
sudo bash deploy/install.sh /var/www/html/zbx-dashboard nginx
```

Nginx 設定例（`/etc/nginx/conf.d/zbx-dashboard.conf`）:

```nginx
server {
    listen 80;
    server_name _;

    location /zbx-dashboard/ {
        alias /var/www/html/zbx-dashboard/;
        index index.html;
        try_files $uri $uri/ =404;
    }
}
```

```bash
sudo nginx -t && sudo systemctl reload nginx
```

---

## トラブルシューティング

### 画面が真っ白・Console にエラーが出る

```bash
# 本番サーバーで意図したコミットが反映されているか確認
git log --oneline -5
```

ブラウザの Console（F12）で `dashboard.js:XXX Cannot set properties of null` が出ている場合:
- `Ctrl + Shift + R` でハードリフレッシュ（ブラウザキャッシュが古い可能性）
- それでも解決しない場合は開発環境で再現できるか確認

### API 401 エラー（認証失敗）

```bash
cat /var/www/html/zbx-dashboard/config.js
```

確認事項:
- `apiToken` が正しい値か（コピーミスに注意）
- Zabbix 側でトークンの有効期限が切れていないか
- トークンを発行したユーザーに対象ホストグループの閲覧権限があるか

### データが取得できない（CORS エラー）

ダッシュボードと Zabbix が異なるオリジンの場合に発生します。  
ダッシュボードを **Zabbix と同じサーバーの Apache/Nginx** から配信することで解決できます。

### config.js が誤って GitHub に Push された場合（緊急対応）

1. **Zabbix 管理画面で該当 API トークンを即座に無効化（最優先）**
2. 新しいトークンを再発行して `config.js` を更新
3. GitHub からファイルを削除:

   ```bash
   git rm --cached config.js
   git commit -m "緊急: config.js を削除（APIトークン漏洩対応）"
   git push
   ```

> 一度でも Public リポジトリのコミット履歴に含まれた情報は漏洩したものとして扱い、必ずトークンを再発行してください。

---

## 公開リポジトリ Push 前チェックリスト

- [ ] `git ls-files | grep config.js` — 何も表示されない
- [ ] `config.example.js` にダミー値以外が入っていない
- [ ] コミットメッセージに URL・トークン・社内情報を含まない
- [ ] README やコメントに本番サーバーの内部 URL・IP を記載していない
