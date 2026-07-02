"use strict";

// ============================================================
// API クライアント
// ============================================================
const api = new ZabbixAPI(CONFIG.apiUrl, CONFIG.apiToken, CONFIG.requestTimeout);

// ============================================================
// 定数
// ============================================================
const STATUS_LABEL = {
  OK:          "正常",
  WARNING:     "警告",
  DOWN:        "障害中",
  MAINTENANCE: "メンテナンス中",
  UNKNOWN:     "不明",
};

const DUMMY_TRIGGERS = [
  "Ping 応答なし",
  "CPU 使用率が高い (> 90%)",
  "メモリ使用率が危険水準 (> 95%)",
  "ディスク残量が少ない (< 5%)",
  "プロセス停止: nginx",
  "SSH 接続不可",
  "HTTP 503 Service Unavailable",
  "ネットワーク帯域幅が飽和",
];

// ============================================================
// ユーティリティ
// ============================================================
function escHtml(s) {
  if (s == null) return "";
  return String(s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/** hostid をシードにした決定的疑似乱数（0 以上 range 未満の整数）*/
function pseudoRandom(seed, range) {
  let h = 0;
  for (const c of String(seed)) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  return Math.abs(h) % range;
}

// ============================================================
// ダミーデータ生成（グリッドセル・モーダル用）
// ============================================================

/**
 * CPU 使用率を返す。
 * UNKNOWN のみ null（"—" 表示）。それ以外は必ず整数 % を返す。
 */
function fakeCpu(hostid, status) {
  if (status === "UNKNOWN") return null;
  switch (status) {
    case "DOWN":        return 78 + pseudoRandom(hostid + "cpu", 20); // 78–97%
    case "WARNING":     return 60 + pseudoRandom(hostid + "cpu", 25); // 60–84%
    case "MAINTENANCE": return 15 + pseudoRandom(hostid + "cpu", 45); // 15–59%
    default:            return  5 + pseudoRandom(hostid + "cpu", 58); //  5–62%
  }
}

function fakeMem(hostid, status) {
  if (status === "UNKNOWN") return null;
  switch (status) {
    case "DOWN":        return 72 + pseudoRandom(hostid + "mem", 26);
    case "WARNING":     return 52 + pseudoRandom(hostid + "mem", 35);
    case "MAINTENANCE": return 20 + pseudoRandom(hostid + "mem", 40);
    default:            return 18 + pseudoRandom(hostid + "mem", 55);
  }
}

function fakeDisk(hostid, status) {
  if (status === "UNKNOWN") return null;
  switch (status) {
    case "DOWN":        return 62 + pseudoRandom(hostid + "dsk", 36);
    case "WARNING":     return 42 + pseudoRandom(hostid + "dsk", 44);
    case "MAINTENANCE": return 12 + pseudoRandom(hostid + "dsk", 50);
    default:            return 10 + pseudoRandom(hostid + "dsk", 62);
  }
}

function fakeUptime(hostid, status) {
  if (status === "UNKNOWN") return null;
  switch (status) {
    case "DOWN":    return (850 + pseudoRandom(hostid + "upt", 120)) / 10;
    case "WARNING": return (950 + pseudoRandom(hostid + "upt",  40)) / 10;
    default:        return (990 + pseudoRandom(hostid + "upt",  11)) / 10;
  }
}

function fakeProblem(hostid, status) {
  const minsAgo = status === "DOWN"
    ? 5  + pseudoRandom(hostid + "pm", 120)
    : 30 + pseudoRandom(hostid + "pm", 240);
  const at = new Date(Date.now() - minsAgo * 60_000);
  const h  = Math.floor(minsAgo / 60);
  const m  = minsAgo % 60;
  return {
    desc:     DUMMY_TRIGGERS[pseudoRandom(hostid + "pt", DUMMY_TRIGGERS.length)],
    time:     at.toLocaleString("ja-JP", {
      month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }),
    duration: h > 0 ? `${h} 時間 ${m} 分` : `${m} 分`,
  };
}

// ============================================================
// API データ処理
// ============================================================
function processData({ groups, hosts, hostSeverityMap }) {
  const gMap = new Map();

  for (const h of hosts) {
    const inMaint = h.maintenance_status === "1" || h.maintenance_status === 1;
    const sev     = hostSeverityMap.get(h.hostid) ?? 0;
    const status  =
      inMaint  ? "MAINTENANCE" :
      sev >= 4 ? "DOWN"        :
      sev >= 2 ? "WARNING"     :
                 "OK";

    const iface = (h.interfaces ?? []).find(i => i.main === "1" && i.type === "1")
               ?? (h.interfaces ?? []).find(i => i.main === "1")
               ?? (h.interfaces ?? [])[0];

    const host = {
      hostid:      h.hostid,
      name:        h.host,
      displayName: h.name,
      ip:          iface?.ip ?? "—",
      status,
      cpu:    fakeCpu(h.hostid, status),
      mem:    fakeMem(h.hostid, status),
      disk:   fakeDisk(h.hostid, status),
      uptime: fakeUptime(h.hostid, status),
    };

    for (const g of (h.groups ?? [])) {
      if (!gMap.has(g.groupid)) gMap.set(g.groupid, []);
      gMap.get(g.groupid).push(host);
    }
  }

  return groups
    .map(g => ({
      id:    g.groupid,
      name:  g.name,
      hosts: (gMap.get(g.groupid) ?? []).sort((a, b) => a.name.localeCompare(b.name, "ja")),
    }))
    .filter(g => g.hosts.length > 0);
}

function markUnknown(groups) {
  return groups.map(g => ({
    ...g,
    hosts: g.hosts.map(h => ({ ...h, status: "UNKNOWN", cpu: null })),
  }));
}

// ============================================================
// フィルタ状態
// ============================================================
let searchQuery  = "";
let statusFilter = "all"; // "all" | "ok" | "problem"
let groupFilter  = "all"; // "all" | groupid

function applyFilter(groups) {
  const q = searchQuery.toLowerCase();
  return groups
    .map(g => {
      if (groupFilter !== "all" && g.id !== groupFilter) return null;
      const hosts = g.hosts.filter(h => {
        if (q) {
          const hit = h.name.toLowerCase().includes(q)
                   || h.displayName.toLowerCase().includes(q);
          if (!hit) return false;
        }
        if (statusFilter === "ok"      && h.status !== "OK")                        return false;
        if (statusFilter === "problem" && !["DOWN", "WARNING"].includes(h.status))  return false;
        return true;
      });
      return hosts.length > 0 ? { ...g, hosts } : null;
    })
    .filter(Boolean);
}

// ============================================================
// グリッド描画
// ============================================================
let allGroups = null;

// グループ折りたたみ状態（localStorage 永続化）
const collapsed = new Set(
  JSON.parse(localStorage.getItem("gm-collapsed") ?? "[]")
);
function saveCollapsed() {
  localStorage.setItem("gm-collapsed", JSON.stringify([...collapsed]));
}

/** ホスト名からセルに表示する短縮形（末尾番号 or 先頭4文字）*/
function shortName(name) {
  const m = name.match(/[-_]?(\d+)$/);
  if (m) {
    const n = m[1];
    return n.length <= 4 ? n : n.slice(-4);
  }
  return name.slice(0, 4);
}

function renderGrid(groups) {
  const container = document.getElementById("grid-container");
  container.innerHTML = "";

  if (groups.length === 0) {
    container.innerHTML = '<div class="empty-state">該当するホストが見つかりません</div>';
    return;
  }

  for (const group of groups) {
    const counts = { OK: 0, WARNING: 0, DOWN: 0, MAINTENANCE: 0, UNKNOWN: 0 };
    group.hosts.forEach(h => { if (h.status in counts) counts[h.status]++; });

    const sev =
      counts.DOWN        > 0 ? "down"    :
      counts.UNKNOWN     > 0 ? "unknown" :
      counts.WARNING     > 0 ? "warning" :
      counts.MAINTENANCE > 0 ? "maint"   : "ok";

    const block = document.createElement("div");
    block.className = `group-block group-sev-${sev}`;
    if (collapsed.has(group.id)) block.classList.add("collapsed");

    // ---- グループヘッダー ----
    const pillsHtml = Object.entries(counts)
      .filter(([, n]) => n > 0)
      .map(([s, n]) => `<span class="pill pill-${s.toLowerCase()}">${n}</span>`)
      .join("");

    const hdr = document.createElement("div");
    hdr.className = "group-header";
    hdr.setAttribute("role", "button");
    hdr.setAttribute("aria-expanded", String(!collapsed.has(group.id)));
    hdr.innerHTML =
      `<span class="group-collapse-icon">▼</span>` +
      `<span class="group-name">${escHtml(group.name)}</span>` +
      `<span class="group-pills">${pillsHtml}</span>` +
      `<span class="group-count">${group.hosts.length} 台</span>`;

    hdr.addEventListener("click", () => {
      if (collapsed.has(group.id)) {
        collapsed.delete(group.id);
        block.classList.remove("collapsed");
        hdr.setAttribute("aria-expanded", "true");
      } else {
        collapsed.add(group.id);
        block.classList.add("collapsed");
        hdr.setAttribute("aria-expanded", "false");
      }
      saveCollapsed();
    });

    // ---- グリッド ----
    const wrap = document.createElement("div");
    wrap.className = "group-grid-wrap";

    const grid = document.createElement("div");
    grid.className = "grid";

    group.hosts.forEach(host => grid.appendChild(createCell(host)));

    wrap.appendChild(grid);
    block.appendChild(hdr);
    block.appendChild(wrap);
    container.appendChild(block);
  }
}

// ============================================================
// セル生成（ホスト名略称 + CPU% を必ず2行表示）
// ============================================================
function createCell(host) {
  const cell = document.createElement("div");
  cell.className = `cell ${host.status.toLowerCase()}`;
  cell.setAttribute("role", "button");
  cell.setAttribute("tabindex", "0");
  cell.setAttribute("aria-label",
    `${host.displayName || host.name} ${STATUS_LABEL[host.status] ?? host.status}`);

  // 上段: ホスト名略称
  const nameEl = document.createElement("span");
  nameEl.className   = "cell-name";
  nameEl.textContent = shortName(host.name);

  // 下段: CPU 使用率（データなし時は "—"）
  const cpuEl = document.createElement("span");
  cpuEl.className   = "cell-cpu";
  cpuEl.textContent = host.cpu != null ? `${host.cpu}%` : "—";

  cell.appendChild(nameEl);
  cell.appendChild(cpuEl);

  // ツールチップ
  cell.addEventListener("mouseenter", e => showTooltip(e, host));
  cell.addEventListener("mousemove",  e => moveTooltip(e));
  cell.addEventListener("mouseleave", hideTooltip);

  // モーダル
  cell.addEventListener("click",   () => openModal(host));
  cell.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openModal(host); }
  });

  return cell;
}

// ============================================================
// サマリーバー（ヘッダー）
// ============================================================
function updateSummaryBar(groups) {
  const counts = { OK: 0, WARNING: 0, DOWN: 0, MAINTENANCE: 0, UNKNOWN: 0 };
  let total = 0;
  groups.forEach(g => g.hosts.forEach(h => {
    if (h.status in counts) counts[h.status]++;
    total++;
  }));

  document.getElementById("total-count").textContent = total > 0 ? `全 ${total} 台` : "";

  const LABELS = { OK: "正常", WARNING: "警告", DOWN: "障害", MAINTENANCE: "メンテ", UNKNOWN: "不明" };
  document.getElementById("summary-bar").innerHTML = Object.entries(counts)
    .filter(([, n]) => n > 0)
    .map(([s, n]) =>
      `<span class="sum-badge ${s.toLowerCase()}">` +
        `<span class="sum-badge-count">${n}</span> ${LABELS[s]}` +
      `</span>`)
    .join("");
}

// ============================================================
// グループ選択ドロップダウン更新
// ============================================================
function updateGroupSelect(groups) {
  const sel  = document.getElementById("group-select");
  const prev = sel.value;
  sel.innerHTML = '<option value="all">全グループ</option>';
  groups.forEach(g => {
    const opt = document.createElement("option");
    opt.value       = g.id;
    opt.textContent = g.name;
    sel.appendChild(opt);
  });
  sel.value    = groups.some(g => g.id === prev) ? prev : "all";
  groupFilter  = sel.value;
}

// ============================================================
// フィルタ UI（ヒット件数・クリア・リセットの表示更新）
// ============================================================
function updateFilterUI(filtered) {
  const total  = (allGroups ?? []).reduce((s, g) => s + g.hosts.length, 0);
  const shown  = filtered.reduce((s, g) => s + g.hosts.length, 0);
  const active = searchQuery || statusFilter !== "all" || groupFilter !== "all";

  const hitEl  = document.getElementById("hit-count");
  const clrBtn = document.getElementById("search-clear");
  const rstBtn = document.getElementById("reset-btn");

  hitEl.style.display  = searchQuery ? "" : "none";
  hitEl.textContent    = searchQuery ? `${shown} 件ヒット / 全 ${total} 台` : "";
  clrBtn.style.display = searchQuery ? "" : "none";
  rstBtn.style.display = active      ? "" : "none";
}

// ============================================================
// 再描画（フィルタ適用 → グリッド更新）
// ============================================================
function redraw() {
  if (!allGroups) return;
  const filtered = applyFilter(allGroups);
  updateSummaryBar(filtered);
  renderGrid(filtered);
  updateFilterUI(filtered);
}

// ============================================================
// フィルタ イベントリスナー
// ============================================================
function initFilterListeners() {
  // 検索実行（ボタン or Enter）
  const execSearch = () => {
    searchQuery = document.getElementById("search-input").value.trim();
    redraw();
  };
  document.getElementById("search-btn").addEventListener("click", execSearch);
  document.getElementById("search-input").addEventListener("keydown", e => {
    if (e.key === "Enter") execSearch();
  });

  // × クリア
  document.getElementById("search-clear").addEventListener("click", () => {
    searchQuery = "";
    document.getElementById("search-input").value = "";
    redraw();
  });

  // ステータスフィルタ（即時）
  document.querySelectorAll(".sf-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      statusFilter = btn.dataset.status;
      document.querySelectorAll(".sf-btn").forEach(b =>
        b.classList.toggle("active", b.dataset.status === statusFilter));
      redraw();
    });
  });

  // グループ選択（即時）
  document.getElementById("group-select").addEventListener("change", e => {
    groupFilter = e.target.value;
    redraw();
  });

  // リセット
  document.getElementById("reset-btn").addEventListener("click", () => {
    searchQuery  = "";
    statusFilter = "all";
    groupFilter  = "all";
    document.getElementById("search-input").value = "";
    document.querySelectorAll(".sf-btn").forEach(b =>
      b.classList.toggle("active", b.dataset.status === "all"));
    document.getElementById("group-select").value = "all";
    redraw();
  });
}

// ============================================================
// ツールチップ
// ============================================================
const tooltipEl = document.getElementById("tooltip");

function showTooltip(e, host) {
  const cls = host.status.toLowerCase();
  tooltipEl.innerHTML =
    `<div class="tt-name">${escHtml(host.displayName || host.name)}</div>` +
    `<div class="tt-host">${escHtml(host.name)}</div>` +
    `<div class="tt-ip">${escHtml(host.ip)}</div>` +
    `<span class="tt-status tt-${cls}">${STATUS_LABEL[host.status] ?? host.status}</span>`;
  tooltipEl.style.display = "block";
  moveTooltip(e);
}

function moveTooltip(e) {
  const pad = 14, tw = tooltipEl.offsetWidth, th = tooltipEl.offsetHeight;
  let x = e.clientX + pad, y = e.clientY + pad;
  if (x + tw > window.innerWidth  - pad) x = e.clientX - tw - pad;
  if (y + th > window.innerHeight - pad) y = e.clientY - th - pad;
  tooltipEl.style.left = x + "px";
  tooltipEl.style.top  = y + "px";
}

function hideTooltip() { tooltipEl.style.display = "none"; }

// ============================================================
// 詳細モーダル（カード形式 2×2）
// ============================================================
const modalOverlay = document.getElementById("modal-overlay");

function openModal(host) {
  // ヘッダー
  document.getElementById("modal-hostname").textContent = host.displayName || host.name;
  document.getElementById("modal-ip").textContent       = host.ip;

  // リソースカード（各自独立した res-card に数値を設定）
  document.getElementById("res-cpu").textContent   = host.cpu    != null ? `${host.cpu}%`               : "—";
  document.getElementById("res-mem").textContent   = host.mem    != null ? `${host.mem}%`               : "—";
  document.getElementById("res-disk").textContent  = host.disk   != null ? `${host.disk}%`              : "—";
  document.getElementById("res-avail").textContent = host.uptime != null ? `${host.uptime.toFixed(1)}%` : "—";

  // ステータスバッジ
  const statusEl = document.getElementById("modal-status-val");
  const statusCls = {
    OK: "status-ok", WARNING: "status-warn", DOWN: "status-down",
    MAINTENANCE: "status-maint", UNKNOWN: "status-unk",
  };
  statusEl.textContent = STATUS_LABEL[host.status] ?? host.status;
  statusEl.className   = `modal-status-val ${statusCls[host.status] ?? ""}`;

  // 障害情報（DOWN / WARNING のみ）
  const probEl = document.getElementById("modal-problem");
  if (host.status === "DOWN" || host.status === "WARNING") {
    const p = fakeProblem(host.hostid, host.status);
    document.getElementById("prob-desc").textContent = p.desc;
    document.getElementById("prob-time").textContent = p.time;
    document.getElementById("prob-dur").textContent  = p.duration;
    probEl.style.display = "";
  } else {
    probEl.style.display = "none";
  }

  // Zabbix リンク
  document.getElementById("modal-zabbix-link").href =
    `${CONFIG.zabbixBaseUrl}/zabbix.php?action=host.view&hostid=${encodeURIComponent(host.hostid)}`;

  // モーダルを開く
  modalOverlay.style.display = "flex";
  document.getElementById("modal-close-btn").focus();
  document.addEventListener("keydown", onModalKey);
}

function closeModal() {
  modalOverlay.style.display = "none";
  document.removeEventListener("keydown", onModalKey);
}

function onModalKey(e) {
  if (e.key === "Escape") closeModal();
}

function initModal() {
  document.getElementById("modal-close-btn").addEventListener("click", closeModal);
  // オーバーレイ外クリックで閉じる
  modalOverlay.addEventListener("click", e => {
    if (e.target === modalOverlay) closeModal();
  });
}

// ============================================================
// タブ切り替え（display: none / block で確実に切り替え）
// ============================================================
function switchTab(tabName) {
  hideTooltip();
  document.querySelectorAll(".tab-btn").forEach(btn =>
    btn.classList.toggle("active", btn.dataset.tab === tabName));
  document.getElementById("tab-dashboard").style.display =
    tabName === "dashboard" ? "block" : "none";
  document.getElementById("tab-stats").style.display =
    tabName === "stats" ? "block" : "none";
  // 統計タブをクリックするたびに最新データを即時取得
  if (tabName === "stats") loadAndRenderStats();
}

function initTabs() {
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
}

// ============================================================
// 障害履歴・統計タブ（Zabbix event.get 実データ）
// ============================================================

let incChart = null;

function fmtEventTime(date) {
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleString("ja-JP", {
    month: "2-digit", day: "2-digit",
    hour:  "2-digit", minute: "2-digit",
  });
}

// Zabbix event.get レスポンスから統計データを算出
function computeStats(events) {
  const now             = Math.floor(Date.now() / 1000);
  const sevenDaysAgo    = now - 7  * 24 * 60 * 60;
  const fourteenDaysAgo = now - 14 * 24 * 60 * 60;

  // ---- タイムライン（最新50件、DESC 順のまま表示） ----
  const timeline = events.slice(0, 50).map(ev => ({
    time:    new Date(parseInt(ev.clock, 10) * 1000),
    type:    ev.value === "0" ? "recover" : "down",
    host:    (ev.hosts ?? [])[0]?.name ?? "不明なホスト",
    trigger: ev.name,
  }));

  // ---- 日次障害件数（直近14日 × value=1 のみ集計）----
  const labels = [], data = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    labels.push(`${d.getMonth() + 1}/${d.getDate()}`);
    data.push(0);
  }
  for (const ev of events) {
    if (ev.value !== "1") continue;
    const ts = parseInt(ev.clock, 10);
    if (ts < fourteenDaysAgo) continue;
    const d     = new Date(ts * 1000);
    const label = `${d.getMonth() + 1}/${d.getDate()}`;
    const idx   = labels.indexOf(label);
    if (idx >= 0) data[idx]++;
  }

  // ---- 今週の障害件数 ----
  const weekIncidents = events.filter(
    ev => ev.value === "1" && parseInt(ev.clock, 10) >= sevenDaysAgo
  ).length;

  // ---- MTTR（問題→復旧ペアの平均秒数）----
  // objectid(triggerid) ごとに問題発生→復旧のペアを作る（ASC 順で処理）
  const asc = [...events].reverse();
  const pendingMttr  = new Map();
  const recoveryTimes = [];
  for (const ev of asc) {
    const ts = parseInt(ev.clock, 10);
    if (ev.value === "1") {
      pendingMttr.set(ev.objectid, ts);
    } else if (ev.value === "0" && pendingMttr.has(ev.objectid)) {
      recoveryTimes.push(ts - pendingMttr.get(ev.objectid));
      pendingMttr.delete(ev.objectid);
    }
  }
  const avgMttrSec = recoveryTimes.length > 0
    ? Math.round(recoveryTimes.reduce((s, v) => s + v, 0) / recoveryTimes.length)
    : null;

  // ---- 稼働率（今月 = 月初〜現在の経過時間ベース）----
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const monthStartTs = Math.floor(monthStart.getTime() / 1000);
  const monthElapsed = now - monthStartTs;

  let downSec = 0;
  const pendingUptime = new Map();
  for (const ev of asc) {
    const ts = parseInt(ev.clock, 10);
    if (ts < monthStartTs) continue;
    if (ev.value === "1") {
      pendingUptime.set(ev.objectid, ts);
    } else if (ev.value === "0" && pendingUptime.has(ev.objectid)) {
      downSec += ts - pendingUptime.get(ev.objectid);
      pendingUptime.delete(ev.objectid);
    }
  }
  // 未解決の問題は現在まで加算
  for (const problemTs of pendingUptime.values()) {
    downSec += now - problemTs;
  }
  const uptime = monthElapsed > 0
    ? Math.max(0, Math.min(100, (monthElapsed - downSec) / monthElapsed * 100))
    : 100;

  return { timeline, labels, data, weekIncidents, avgMttrSec, uptime };
}

// 計算済み統計データを DOM に反映
function renderStats({ timeline, labels, data, weekIncidents, avgMttrSec, uptime }) {
  // ---- タイムライン ----
  document.getElementById("timeline").innerHTML = timeline.map(ev => {
    const dotCls = ev.type === "recover" ? "dot-recover" : "dot-down";
    const msg    = ev.type === "recover"
      ? `<span class="tl-host">${escHtml(ev.host)}</span> が復旧しました`
      : `<span class="tl-host">${escHtml(ev.host)}</span> で障害発生`
        + `<span class="tl-trigger">${escHtml(ev.trigger)}</span>`;
    return `<div class="tl-item">
      <div class="tl-dot ${dotCls}"></div>
      <span class="tl-time">${fmtEventTime(ev.time)}</span>
      <span class="tl-msg">${msg}</span>
    </div>`;
  }).join("") || '<div style="padding:20px;color:#4a5a7a;font-size:12px;">直近30日間のイベントはありません</div>';

  // ---- 棒グラフ（Chart.js）----
  const canvas = document.getElementById("incidents-chart");
  if (incChart) { incChart.destroy(); incChart = null; }
  if (typeof Chart !== "undefined") {
    incChart = new Chart(canvas.getContext("2d"), {
      type: "bar",
      data: {
        labels,
        datasets: [{
          label: "障害件数",
          data,
          backgroundColor: data.map(v =>
            v >= 8 ? "rgba(163,45,45,.72)"
          : v >= 4 ? "rgba(186,117,23,.72)"
          :          "rgba(74,127,193,.62)"),
          borderColor: data.map(v =>
            v >= 8 ? "rgba(163,45,45,.95)"
          : v >= 4 ? "rgba(186,117,23,.95)"
          :          "rgba(74,127,193,.85)"),
          borderWidth: 1,
          borderRadius: 3,
        }],
      },
      options: {
        responsive:          true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "rgba(10,14,26,.95)",
            borderColor:     "rgba(58,74,112,.8)",
            borderWidth:     1,
            titleColor:      "#d4dbe8",
            bodyColor:       "#7a8aaa",
            callbacks: { label: ctx => ` ${ctx.parsed.y} 件` },
          },
        },
        scales: {
          x: {
            grid:  { color: "rgba(42,53,85,.5)" },
            ticks: { color: "#7a8aaa", font: { size: 10 } },
          },
          y: {
            beginAtZero: true,
            grid:        { color: "rgba(42,53,85,.5)" },
            ticks:       { color: "#7a8aaa", font: { size: 10 }, stepSize: 1, precision: 0 },
          },
        },
      },
    });
  }

  // ---- サマリーカード ----
  document.getElementById("stat-incidents").textContent = `${weekIncidents} 件`;

  if (avgMttrSec != null) {
    const h = Math.floor(avgMttrSec / 3600);
    const m = Math.floor((avgMttrSec % 3600) / 60);
    document.getElementById("stat-mttr").textContent =
      h > 0 ? `${h}h ${m}m` : `${Math.max(1, Math.floor(avgMttrSec / 60))} 分`;
  } else {
    document.getElementById("stat-mttr").textContent = "—";
  }

  document.getElementById("stat-uptime").textContent = uptime.toFixed(1) + "%";
}

// event.get → computeStats → renderStats をまとめて実行
async function loadAndRenderStats() {
  try {
    const timeFrom = Math.floor(Date.now() / 1000) - 30 * 24 * 60 * 60;
    const events   = await api.getEvents(timeFrom);
    renderStats(computeStats(events));
  } catch (err) {
    console.error("[GridMonitor] 統計データ取得エラー:", err);
    const el = document.getElementById("timeline");
    if (el) el.innerHTML =
      `<div style="padding:20px;color:#a35040;font-size:12px;">データ取得エラー: ${escHtml(err.message)}</div>`;
  }
}

// ============================================================
// エラーバナー
// ============================================================
function showError(msg) {
  document.getElementById("error-msg").textContent     = msg;
  document.getElementById("error-banner").style.display = "flex";
}
function hideError() {
  document.getElementById("error-banner").style.display = "none";
}
document.getElementById("error-close")?.addEventListener("click", hideError);

// ============================================================
// 時刻・カウントダウン
// ============================================================
let countdownTimer = null;

function startCountdown(sec) {
  let remaining = sec;
  clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    remaining = Math.max(0, remaining - 1);
    const el  = document.getElementById("countdown");
    if (el) el.textContent = `${remaining} 秒後`;
  }, 1_000);
}

function updateClock() {
  const el = document.getElementById("update-time");
  if (el) el.textContent = new Date().toLocaleString("ja-JP", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
}
setInterval(updateClock, 1_000);

// ============================================================
// ローディング表示
// ============================================================
function showLoading() {
  const el = document.getElementById("grid-container");
  if (!el) return;
  el.innerHTML =
    `<div class="loading-state">
       <div class="spinner"></div>
       Zabbix API からデータを取得中...
     </div>`;
}

// ============================================================
// API 定期更新
// ============================================================
async function refresh() {
  try {
    const raw = await api.fetchAll();
    allGroups = processData(raw);
    hideError();
    updateGroupSelect(allGroups);
    redraw();
    // 統計タブが表示中なら実データで再取得・再レンダリング
    if (document.getElementById("tab-stats").style.display === "block") {
      loadAndRenderStats();
    }
  } catch (err) {
    console.error("[GridMonitor] API error:", err);
    showError(err.message);
    if (allGroups) {
      const fb = markUnknown(allGroups);
      updateSummaryBar(fb);
      renderGrid(fb);
    }
  } finally {
    updateClock();
    startCountdown(CONFIG.refreshInterval / 1_000);
  }
}

// ============================================================
// 起動
// ============================================================
async function init() {
  initTabs();
  initModal();
  initFilterListeners();
  showLoading();
  updateClock();
  await refresh();
  setInterval(refresh, CONFIG.refreshInterval);
}

init();
