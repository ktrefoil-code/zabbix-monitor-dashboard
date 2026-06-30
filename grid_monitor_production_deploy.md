# Grid Monitor 本番環境デプロイ手順書（GitHub 利用）

**バージョン:** 1.0  
**作成日:** 2026年7月1日  
**対象:** Grid Monitor（死活監視ダッシュボード）を開発環境（WSL2）から本番 ZABBIX サーバーへデプロイする  
**前提:** GitHub アカウントは作成済み・SSH設定済み（開発環境で使用したものと同一アカウントを使用）

---

## 重要な前提条件

| 項目 | 内容 |
|------|------|
| GitHub リポジトリ | **公開（Public）** リポジトリとして運用する |
| GitHub アカウント | 開発環境（WSL2）で使用したアカウントと同一 |
| 本番 ZABBIX | 開発環境とは **別の URL・別の API トークン** を使用する |
| config.js の扱い | GitHub には上げず、開発・本番それぞれの環境で個別に作成・管理する |

> ⚠️ **公開リポジトリであることの重要な注意点**  
> リポジトリが Public のため、**ZABBIX の API トークンや内部 URL を絶対にコードに含めないこと。**  
> 過去の `config.js` の除外設定（`.gitignore`）が正しく機能しているか、本番デプロイ前に必ず再確認する。

---

## 全体の流れ

```
① 開発環境の最終確認・コミット
        ↓
② .gitignore の再確認（公開リポジトリ前提のセキュリティチェック）
        ↓
③ GitHub に Push（最新版を反映）
        ↓
④ 本番 ZABBIX サーバーに SSH キーを登録
        ↓
⑤ 本番サーバーで Clone
        ↓
⑥ 本番用 config.js を作成（本番URL・本番APIトークン）
        ↓
⑦ 本番 ZABBIX 側で API トークンを発行
        ↓
⑧ Apache 配信設定・動作確認
        ↓
⑨ 今後の更新フロー（Push → Pull）
```

---

## STEP 1｜開発環境（WSL2）の最終確認とコミット

修正・動作確認が完了したコードを、まず開発環境側でコミットしておく。

```bash
cd /var/www/html/monitor

# 現在の変更状態を確認
git status

# 変更されたファイル一覧を確認してから add する
git add .
git commit -m "本番デプロイ前の最終修正版（DOM参照エラー修正・UI改善完了）"
```

---

## STEP 2｜公開リポジトリ向けセキュリティチェック

リポジトリが **Public（公開）** であるため、機密情報が含まれていないかを必ず確認する。

### 2-1. .gitignore の内容を確認

```bash
cat .gitignore
```

以下が含まれていることを確認する。含まれていない場合は追記する。

```
config.js
*.log
.DS_Store
```

### 2-2. config.js が誤って追跡されていないか確認

```bash
# config.js が Git の管理対象に入っていないか確認
git ls-files | grep config.js
```

**何も表示されなければ正常。** もし `config.js` が表示された場合は、本番に上げる前に必ず除外する。

```bash
# 誤って追跡されていた場合の対処
git rm --cached config.js
git commit -m "config.js を管理対象から除外（公開リポジトリのためAPIトークン漏洩防止）"
```

### 2-3. 過去のコミット履歴に APIトークンが残っていないか確認

```bash
# コミット履歴の中に "apiToken" や "Bearer" などの文字列が含まれていないか検索
git log -p | grep -i "apiToken"
```

> もし過去のコミットに API トークンの文字列が含まれていた場合、`git log` から削除するだけでは
> 履歴に残り続けてしまう。該当する場合は対応方法を別途相談すること（このまま Push しない）。

### 2-4. config.example.js の内容確認

ダミーの値のみが入っていることを確認する。

```bash
cat config.example.js
```

```javascript
// 確認したい内容（実際の値が入っていないこと）
const CONFIG = {
  zabbixUrl: 'http://localhost/zabbix',
  apiToken: 'YOUR_API_TOKEN_HERE',
  updateInterval: 60,
  groups: ['Webサーバー', 'DBサーバー', '業務サーバー'],
};
```

---

## STEP 3｜GitHub に Push

セキュリティチェックが完了したら GitHub に送信する。

```bash
git push origin main
```

GitHub のリポジトリページをブラウザで開き、`config.js` が含まれていないことを **目視でも確認** する。

---

## STEP 4｜本番 ZABBIX サーバーに SSH キーを登録

本番サーバーに初めて Git を使う場合のみ実施する（2回目以降はスキップ）。

```bash
# 本番サーバーにログインした状態で実行
ssh-keygen -t ed25519 -C "prod-zabbix-server"
# Enter を3回（保存場所・パスフレーズともにデフォルトでよい）

cat ~/.ssh/id_ed25519.pub
```

表示された公開鍵の文字列をコピーし、GitHub に登録する。

1. GitHub 右上アイコン → **Settings**
2. **SSH and GPG keys** → **New SSH key**
3. Title: `prod-zabbix-server`
4. Key: コピーした文字列を貼り付け
5. **Add SSH key**

接続確認：

```bash
ssh -T git@github.com
# 「Hi ユーザー名!」と表示されれば OK
```

---

## STEP 5｜本番サーバーでリポジトリを取得

```bash
# Apache の公開ディレクトリに移動
cd /var/www/html

# 初回のみ: GitHub からダウンロード
git clone git@github.com:ユーザー名/zabbix-monitor-dashboard.git monitor

cd monitor
ls
# index.html, dashboard.js, style.css, config.example.js が表示されれば OK
# config.js は含まれていない（正常）
```

---

## STEP 6｜本番 ZABBIX 側で API トークンを発行

本番用に、開発環境とは別の API トークンを発行する。

1. 本番 ZABBIX に管理者アカウントでログイン
2. 右上のユーザーアイコン → **API tokens**
3. **Create API token** をクリック
4. 以下を入力する

| 項目 | 入力内容 |
|------|----------|
| Name | `grid-monitor-dashboard-prod` |
| User | ダッシュボード専用の閲覧用ユーザー（推奨）または管理者アカウント |
| Expires at | 運用方針に応じて設定（無期限も可能だが、定期更新を推奨） |

5. **Add** をクリックして発行
6. 表示された **Auth token** の文字列をコピーして控えておく（**この画面でしか表示されない**ため必ずコピーする）

> **推奨:** 本番用は「閲覧専用（Read-only）」権限のユーザーで発行すると、
> 万が一トークンが漏洩しても被害を最小限にできる。

---

## STEP 7｜本番用 config.js を作成

```bash
cd /var/www/html/monitor

cp config.example.js config.js
nano config.js
```

本番環境の値に書き換える。

```javascript
const CONFIG = {
  zabbixUrl: 'http://本番ZABBIXサーバーのURL/zabbix',   // 本番のURLに変更
  apiToken: 'STEP6で発行した本番用トークン',              // 本番用トークンに変更
  updateInterval: 60,
  groups: [
    'Webサーバー',
    'DBサーバー',
    '業務サーバー',
  ],
};
```

`Ctrl + O` → `Enter` → `Ctrl + X` で保存・終了。

### 権限の確認

```bash
# config.js が他ユーザーから読めないようにパーミッションを絞る
chmod 640 config.js
ls -l config.js
```

---

## STEP 8｜Apache 配信設定・動作確認

### 8-1. Apache の設定確認

```bash
# Apache が起動しているか確認
sudo systemctl status apache2

# 起動していない場合
sudo systemctl start apache2
sudo systemctl enable apache2
```

### 8-2. ブラウザで動作確認

`http://本番サーバーのIPまたはホスト名/monitor/` にアクセスする。

### 8-3. 動作確認チェックリスト

- [ ] ページを開いた時点でブラウザの Console にエラーが出ていない
- [ ] サーバー一覧（グリッド）が本番のホスト情報で表示される
- [ ] ステータス色（OK/WARNING/DOWN/MAINTENANCE）が正しく反映されている
- [ ] マス内に CPU 使用率が表示されている
- [ ] 検索・フィルタ・グループ選択が正常に動作する
- [ ] マスをクリックすると詳細モーダルが表示される
- [ ] 「障害履歴・統計」タブに切り替わる
- [ ] 60秒ごとに「最終更新」の時刻が更新される

---

## STEP 9｜今後の更新フロー

開発環境で修正したら、本番環境に反映する手順は以下の2コマンドのみ。

### 開発環境（WSL2）側

```bash
cd /var/www/html/monitor
git add .
git commit -m "変更内容を記載（例: グラフの表示期間を週次に対応）"
git push
```

### 本番サーバー側

```bash
cd /var/www/html/monitor
git pull
```

> **注意:** `git pull` をしても `config.js` は GitHub 管理対象外のため上書きされない。  
> 本番の設定はそのまま維持される。

---

## トラブルシューティング

### 本番で `git pull` 後に画面が真っ白になった

開発環境で発生したような DOM 参照エラーが本番でも起きていないか確認する。

```bash
# ブラウザの Console (F12) でエラー内容を確認し、
# 「Cannot set properties of null」のようなエラーが出ていないか確認する
```

エラーが出ている場合は、開発環境で動作確認済みのコミットであることを再確認し、
`git log --oneline` で意図したコミットが反映されているか確認する。

### 本番の API トークンが効かない（401エラー等）

```bash
# config.js の内容を再確認
cat config.js
```

- ZABBIX 側でトークンの有効期限が切れていないか（STEP 6 で設定した Expires at を確認）
- トークンを発行したユーザーに、対象ホストグループへの閲覧権限があるか
- `zabbixUrl` の末尾が `/zabbix` で正しく終わっているか

### config.js が誤って GitHub に上がってしまった（緊急対応）

公開リポジトリで API トークンが漏洩した場合は、**トークンの無効化を最優先** で行う。

1. 本番 ZABBIX の **API tokens** 画面で該当トークンを **即座に Disable または削除**
2. 新しいトークンを再発行（STEP 6 を再実施）
3. GitHub 側からも該当ファイルを削除

```bash
git rm --cached config.js
git commit -m "緊急: config.js を削除（APIトークン漏洩対応）"
git push
```

> 公開リポジトリの過去コミット履歴に一度でも含まれた情報は、外部に漏洩したものとして扱う。  
> 必ずトークンの無効化を先に行うこと。

---

## 公開リポジトリ運用チェックリスト（毎回の Push 前に確認）

- [ ] `config.js` が `.gitignore` に含まれている
- [ ] `git ls-files | grep config.js` で何も表示されない
- [ ] `config.example.js` にダミー値以外が入っていない
- [ ] コミットメッセージに URL・トークン・社内情報を書いていない
- [ ] README やコメントに本番サーバーの内部URL・IPアドレスを記載していない
