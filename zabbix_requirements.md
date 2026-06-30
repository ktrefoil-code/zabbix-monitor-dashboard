# ZABBIX 監視システム 機能拡張要件定義書

**バージョン:** 1.0  
**作成日:** 2026年6月29日  
**対象環境:** WSL2 Ubuntu（テスト環境）

---

## 1. 背景・目的

### 1.1 現状

| 項目 | 現状 |
|------|------|
| 監視ツール | ZABBIX |
| 監視方式 | ICMP Ping による死活監視のみ |
| 通知方式 | 障害検知時にメール送信 |
| 可視化 | なし（ダッシュボード未整備） |
| 履歴管理 | なし（レポート未整備） |

### 1.2 課題

- 障害の現状をリアルタイムで俯瞰できる画面がない
- 過去の障害履歴が追跡できない
- 稼働率（SLA）が数値として可視化されていない
- サーバーが 50 台以上あるにもかかわらず、グループ別の状態把握ができない

### 1.3 目的

ZABBIX の標準機能を最大限に活用し、**可視化・履歴管理・稼働率レポート** を整備する。  
あわせて、Ping に加えて **CPU・メモリ・ディスク** のリソース監視を追加し、障害の早期検知精度を高める。

---

## 2. 対象範囲

| 項目 | 内容 |
|------|------|
| 監視対象台数 | 50 台以上（大規模構成） |
| 通知手段 | メールのみ（拡充なし） |
| レポート参照方法 | ZABBIX Web 画面のみ（エクスポート不要） |

---

## 3. 機能要件

### 3.1 監視項目の拡張

#### 3.1.1 現行維持
- ICMP Ping による死活監視（現状どおり）

#### 3.1.2 新規追加（Zabbix Agent 導入）

| 監視項目 | 取得方法 | 閾値（目安） |
|----------|----------|--------------|
| CPU 使用率 | Zabbix Agent | WARNING: 80% / HIGH: 95% |
| メモリ使用率 | Zabbix Agent | WARNING: 80% / HIGH: 90% |
| ディスク使用率 | Zabbix Agent | WARNING: 80% / HIGH: 90% |
| ディスク I/O（任意） | Zabbix Agent | 運用実績から設定 |

> **前提:** 監視対象サーバーに Zabbix Agent のインストールが必要。  
> エージェントレスで取得できる項目（SNMP 等）は Phase 2 以降に検討。

---

### 3.2 ダッシュボード整備

ZABBIX 標準の「ダッシュボード」機能を用いて以下のウィジェットを構成する。

#### ダッシュボード構成案

| ウィジェット名 | 種別 | 内容 |
|----------------|------|------|
| **全体ステータスマップ** | Map | サーバーグループ別の稼働状態（稼働中 / 警告 / 障害中）を地図形式で表示 |
| **現在の問題一覧** | Problems | 障害中・警告中のホスト・トリガー一覧をリアルタイム表示 |
| **ホストグループ別サマリ** | Host availability | グループ（部署別・用途別等）ごとの稼働台数・障害台数 |
| **最新データ（リソース）** | Latest data | CPU・メモリ・ディスクの最新値一覧 |

#### グルーピング設計

50 台以上のサーバーを以下の観点でグルーピングする（運用に合わせて調整）。

- **用途別:** Web サーバー / DB サーバー / 業務サーバー / その他
- **拠点別:** 拠点名や建屋名（複数拠点がある場合）

---

### 3.3 障害履歴・タイムライン

| 機能 | 実現方法 | 内容 |
|------|----------|------|
| 障害イベント履歴 | ZABBIX「Problems」画面 + フィルター | 期間・ホスト・重要度でフィルタリングして参照 |
| イベントタイムライン | ZABBIX「Event log」 | 発生・復旧の時刻を時系列で確認 |
| 障害詳細 | イベント詳細画面 | 発生時刻・復旧時刻・対応メモ（Acknowledge）を記録 |

**Acknowledge（対応記録）の活用**  
障害検知後、担当者が ZABBIX 上で「確認済み＋メモ」を入力することで、障害の対応状況を履歴として残す。

---

### 3.4 稼働率（SLA）レポート

ZABBIX 標準の **「レポート → 稼働率」** 機能を活用する。

| 項目 | 内容 |
|------|------|
| 集計単位 | 日次 / 週次 / 月次（ZABBIX の表示期間で切り替え） |
| 対象 | 全ホスト または グループ単位で選択可能 |
| 表示内容 | 稼働時間・停止時間・稼働率（%） |
| 参照方法 | ZABBIX Web 画面（「Reports > Availability report」） |

> 月次レポートの自動配信は**スコープ外**（現時点ではメール自動送信は追加しない）。

---

### 3.5 メール通知の調整

現行のメール通知を維持しつつ、以下の改善を加える。

| 項目 | 内容 |
|------|------|
| 通知トリガー追加 | CPU・メモリ・ディスクの閾値超過時にもメール送信 |
| 通知内容の改善 | ホスト名・問題内容・重要度・発生時刻を明記 |
| 復旧通知 | 障害復旧時にも復旧メールを送信（現状送信しているか要確認） |
| 重要度フィルター | WARNING はメール送信なし / HIGH 以上のみ送信（誤報抑制） |

---

## 4. 非機能要件

| 項目 | 要件 |
|------|------|
| 可用性 | ZABBIX Server 自体の冗長化は今回スコープ外 |
| パフォーマンス | 50 台以上の監視に対応できるスペックで構成 |
| セキュリティ | ZABBIX Web 画面はパスワード認証（デフォルト Admin 変更必須） |
| ログ保存期間 | イベント履歴は 90 日間保存（ZABBIX の housekeeping 設定） |

---

## 5. テスト環境 構築手順（WSL2 Ubuntu）

### 5.1 前提条件

- OS: Windows 11 + WSL2（Ubuntu 22.04 推奨）
- メモリ: 4GB 以上（WSL2 割り当て）
- ディスク: 20GB 以上の空き容量

### 5.2 構成概要

```
WSL2 Ubuntu
├── Zabbix Server 7.x
├── Zabbix Web Frontend (Apache + PHP)
├── MySQL 8.x（データベース）
└── Zabbix Agent（ローカル自身も監視対象に）
```

### 5.3 インストール手順

#### Step 1: パッケージリポジトリの追加

```bash
# Zabbix 7.0 LTS リポジトリ追加（Ubuntu 22.04 用）
wget https://repo.zabbix.com/zabbix/7.0/ubuntu/pool/main/z/zabbix-release/zabbix-release_7.0-2+ubuntu22.04_all.deb
sudo dpkg -i zabbix-release_7.0-2+ubuntu22.04_all.deb
sudo apt update
```

#### Step 2: Zabbix Server・Frontend・Agent のインストール

```bash
sudo apt install -y zabbix-server-mysql zabbix-frontend-php \
  zabbix-apache-conf zabbix-sql-scripts zabbix-agent
```

#### Step 3: MySQL のセットアップ

```bash
sudo apt install -y mysql-server
sudo systemctl start mysql

# DB・ユーザー作成
sudo mysql -uroot -p <<'EOF'
CREATE DATABASE zabbix CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
CREATE USER 'zabbix'@'localhost' IDENTIFIED BY 'zabbix_pass';
GRANT ALL PRIVILEGES ON zabbix.* TO 'zabbix'@'localhost';
FLUSH PRIVILEGES;
EOF

# スキーマのインポート（数分かかる）
zcat /usr/share/zabbix-sql-scripts/mysql/server.sql.gz \
  | mysql --default-character-set=utf8mb4 -uzabbix -pzabbix_pass zabbix
```

#### Step 4: Zabbix Server の設定

```bash
sudo sed -i 's/# DBPassword=/DBPassword=zabbix_pass/' \
  /etc/zabbix/zabbix_server.conf
```

#### Step 5: サービス起動

```bash
sudo systemctl restart zabbix-server zabbix-agent apache2
sudo systemctl enable zabbix-server zabbix-agent apache2
```

#### Step 6: Web セットアップ

ブラウザで `http://localhost/zabbix` にアクセスし、セットアップウィザードを完了する。

| 項目 | 値 |
|------|----|
| DB Host | localhost |
| DB Name | zabbix |
| DB User | zabbix |
| DB Password | zabbix_pass |
| 初期ログイン | Admin / zabbix |

> ⚠️ **初回ログイン後、Admin パスワードを必ず変更すること。**

---

### 5.4 テスト項目

| No. | テスト内容 | 確認方法 |
|-----|------------|----------|
| 1 | Ping 監視でホストの死活を検知できる | ホストを停止し、Problems に表示されることを確認 |
| 2 | CPU 監視で閾値超過を検知できる | `stress` コマンドで高負荷をかけ、トリガーが発火することを確認 |
| 3 | メール通知が届く | 障害発生時にメールが送信されることを確認 |
| 4 | ダッシュボードで状態が確認できる | 作成したダッシュボードに全ウィジェットが表示されることを確認 |
| 5 | 稼働率レポートが表示される | Reports > Availability report で数値が出ることを確認 |

---

## 6. 実装フェーズ案

| フェーズ | 内容 | 優先度 |
|----------|------|--------|
| **Phase 1** | テスト環境構築（WSL2 + Zabbix インストール） | 最高 |
| **Phase 2** | ダッシュボード・ホストグループ設計・作成 | 高 |
| **Phase 3** | CPU / メモリ / ディスク 監視追加（Agent 展開） | 高 |
| **Phase 4** | メール通知内容の改善・重要度フィルター設定 | 中 |
| **Phase 5** | 稼働率レポートの運用ルール策定 | 中 |

---

## 7. 用語集

| 用語 | 説明 |
|------|------|
| Host | ZABBIX で監視する対象サーバー1台 |
| Host Group | 複数の Host をまとめる論理グループ |
| Item | 監視する個々のデータ項目（Ping、CPU 使用率 等） |
| Trigger | Item の値が条件を超えたときに発火するルール |
| Action | Trigger 発火時に実行する処理（メール送信 等） |
| Template | Item・Trigger のセットをまとめた再利用可能な設定 |
| SLA | Service Level Agreement。稼働率の目標値・実績値 |
