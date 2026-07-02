"use strict";

/**
 * Zabbix JSON-RPC API クライアント
 *
 * 認証: Authorization: Bearer <token> ヘッダー（Zabbix 5.4+）
 *
 * problem.get は selectHosts を持たないため、triggerid 経由で解決する:
 *   1. problem.get → objectid (= triggerid) + severity
 *   2. trigger.get(triggerids, selectHosts) → triggerid → hostid[]
 *   3. hostid → max severity の Map を返す
 */
class ZabbixAPI {
  #url;
  #token;
  #timeout;
  #reqId = 0;

  constructor(url, token, timeout = 10_000) {
    this.#url     = url;
    this.#token   = token;
    this.#timeout = timeout;
  }

  // ----------------------------------------------------------------
  // 内部: JSON-RPC リクエスト送信
  // ----------------------------------------------------------------
  async #request(method, params = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#timeout);

    let res;
    try {
      res = await fetch(this.#url, {
        method:  "POST",
        headers: {
          "Content-Type":  "application/json",
          "Authorization": `Bearer ${this.#token}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method,
          params,
          id: ++this.#reqId,
        }),
        signal: controller.signal,
      });
    } catch (err) {
      if (err.name === "AbortError") {
        throw new Error(`API タイムアウト (${this.#timeout / 1000}秒) — エンドポイント: ${this.#url}`);
      }
      throw new Error(`ネットワークエラー: ${err.message}`);
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }

    let json;
    try {
      json = await res.json();
    } catch {
      throw new Error("APIレスポンスのJSONパースに失敗しました");
    }

    if (json.error) {
      const code = json.error.code;
      const msg  = json.error.data ?? json.error.message ?? "不明なエラー";
      // メッセージ内容で認証エラーを判定（コードは -32602 が多用されるため不適）
      const lower = msg.toLowerCase();
      if (lower.includes("not authorized") || lower.includes("no permissions") || lower.includes("unauthorized")) {
        throw new Error(`認証エラー: APIトークンが無効または権限不足 — ${msg}`);
      }
      throw new Error(`Zabbix APIエラー [${code}]: ${msg}`);
    }

    return json.result;
  }

  // ----------------------------------------------------------------
  // hostgroup.get — 実ホストを持つグループ一覧
  // ----------------------------------------------------------------
  getGroups() {
    return this.#request("hostgroup.get", {
      output:     ["groupid", "name"],
      real_hosts: true,
      sortfield:  "name",
      sortorder:  "ASC",
    });
  }

  // ----------------------------------------------------------------
  // host.get — ホスト一覧（インターフェース・グループ・メンテナンス情報付き）
  // ----------------------------------------------------------------
  getHosts() {
    return this.#request("host.get", {
      output:           ["hostid", "host", "name", "maintenance_status"],
      selectInterfaces: ["interfaceid", "ip", "main", "type"],
      selectGroups:     ["groupid", "name"],
    });
  }

  // ----------------------------------------------------------------
  // problem.get — アクティブな問題（severity 2〜5）
  //   objectid = triggerid（source=0 のトリガー問題の場合）
  //   ※ selectHosts は problem.get では使用不可。trigger.get で解決する。
  // ----------------------------------------------------------------
  getProblems() {
    return this.#request("problem.get", {
      output:     ["eventid", "objectid", "severity", "clock", "name"],
      severities: [2, 3, 4, 5],
      suppressed: false,
      recent:     false,
    });
  }

  // ----------------------------------------------------------------
  // trigger.get — triggerid → 所属ホスト の解決（内部用）
  // ----------------------------------------------------------------
  #getTriggers(triggerids) {
    return this.#request("trigger.get", {
      output:      ["triggerid"],
      selectHosts: ["hostid"],
      triggerids,
    });
  }

  // ----------------------------------------------------------------
  // event.get — 障害・復旧イベント取得（障害履歴・統計タブ用）
  // ----------------------------------------------------------------
  getEvents(timeFrom) {
    return this.#request("event.get", {
      output:      ["eventid", "objectid", "clock", "value", "name"],
      source:      0,
      object:      0,
      value:       [0, 1],
      time_from:   timeFrom,
      sortfield:   "clock",
      sortorder:   "DESC",
      limit:       500,
      selectHosts: ["name"],
    });
  }

  // ----------------------------------------------------------------
  // item.get — CPU使用率の最新値取得（Phase B/C で使用）
  //
  // Zabbix Agent の標準キー: system.cpu.util（合計・全コア）
  // テンプレートによっては "system.cpu.load" や別名を使う環境もある。
  // ----------------------------------------------------------------
  getCpuItems(hostids) {
    return this.#request("item.get", {
      output:    ["itemid", "hostid", "lastvalue", "units"],
      hostids,
      search:    { key_: "system.cpu.util" },
      searchWildcardsEnabled: true,
      limit:     2000,
    });
  }

  // ----------------------------------------------------------------
  // 全データを取得し、hostid → 最大 severity の Map を返す
  //
  // 返却値:
  //   groups          : hostgroup.get の結果
  //   hosts           : host.get の結果
  //   hostSeverityMap : Map<hostid, maxSeverity(2〜5)>
  // ----------------------------------------------------------------
  async fetchAll() {
    // Phase 1: 3メソッドを並行実行
    const [groups, hosts, problems] = await Promise.all([
      this.getGroups(),
      this.getHosts(),
      this.getProblems(),
    ]);

    // Phase 2: 問題があればトリガー経由でホストへ紐付け
    const hostSeverityMap = new Map();
    const hostProblemMap  = new Map(); // hostid → { desc, clock }
    if (problems.length > 0) {
      const triggerids = [...new Set(problems.map(p => p.objectid).filter(Boolean))];
      const triggers   = await this.#getTriggers(triggerids);

      const trigHostMap = new Map();
      for (const t of triggers) {
        trigHostMap.set(t.triggerid, (t.hosts ?? []).map(h => h.hostid));
      }

      for (const p of problems) {
        const sev     = parseInt(p.severity, 10);
        const hostids = trigHostMap.get(p.objectid) ?? [];
        for (const hid of hostids) {
          const cur = hostSeverityMap.get(hid) ?? 0;
          if (sev > cur) {
            hostSeverityMap.set(hid, sev);
            hostProblemMap.set(hid, {
              desc:  p.name  ?? "—",
              clock: parseInt(p.clock ?? 0, 10),
            });
          }
        }
      }
    }

    // Phase 3: Zabbix Agent から実 CPU 使用率を取得
    const hostids    = hosts.map(h => h.hostid);
    const cpuItems   = hostids.length > 0 ? await this.getCpuItems(hostids) : [];
    const hostCpuMap = new Map();
    for (const item of cpuItems) {
      const val = parseFloat(item.lastvalue);
      if (!isNaN(val) && val >= 0) {
        const cur = hostCpuMap.get(item.hostid);
        if (cur == null || val > cur) hostCpuMap.set(item.hostid, Math.round(val * 10) / 10);
      }
    }

    return { groups, hosts, hostSeverityMap, hostCpuMap, hostProblemMap };
  }
}
