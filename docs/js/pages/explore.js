/** データ探索ページ。フィルタ変更で全ブロックを更新する。 */

import { loadExploreData } from "../data.js";
import { getAssumptions, getFilters, setFilters, subscribe } from "../store.js";
import {
  clinicRanking,
  deptRanking,
  distanceBreakdown,
  eventWindows,
  kpis,
  monthsBetween,
  monthlyStacked,
  periodBounds,
  rankedList,
  rowMatches,
} from "../aggregate.js";
import {
  axisColor,
  eventMarks,
  isNarrow,
  maxWithTarget,
  flashResults,
  periodMarkArea,
  renderChart,
  renderEventList,
  savePng,
  themeColors,
} from "../charts.js";

const AXIS_PLAIN = { 隣の2院: "隣の2院", それ以外: "それ以外の医院", 不明: "不明", 門前型: "隣の2院", 非門前型: "それ以外の医院" };
const CUBE = { ym: 0, axis: 1, clinic: 2, dept: 3, dist: 4, visitType: 5, n: 6 };
const RANK_N = 10;

let DATA = null;
let stackBy = "axis";
let tableSort = { key: "n", dir: -1 };
let eventId = "";
let eventWeeks = 8;

function fmt(n, digits = 0) {
  if (n == null || Number.isNaN(n)) return "—";
  return Number(n).toLocaleString("ja-JP", { maximumFractionDigits: digits });
}

function pct(n) {
  if (n == null || Number.isNaN(n)) return "—";
  return `${(n * 100).toFixed(0)}%`;
}

function note(suppressed) {
  return suppressed ? "一部5件未満を除く" : "";
}

function bindSave(btn, canvas, name) {
  if (!btn) return;
  btn.onclick = () => savePng(canvas, name);
}

/** 選択期間が3か月未満なら、終了月から遡って最大12か月を表示窓にする（U-2）。 */
function monthlyWindow(filters, dims) {
  const selected = monthsBetween(filters.from, filters.to);
  if (selected.length >= 3) {
    return { from: filters.from, to: filters.to, highlight: null };
  }
  const { min, max } = periodBounds(dims);
  const all = monthsBetween(min, max);
  const end = filters.to || max;
  let endIdx = all.indexOf(end);
  if (endIdx < 0) endIdx = all.length - 1;
  const slice = all.slice(Math.max(0, endIdx - 11), endIdx + 1);
  return {
    from: slice[0],
    to: slice[slice.length - 1],
    highlight: { from: filters.from, to: filters.to },
  };
}

function renderKpis() {
  const box = document.getElementById("explore-kpis");
  if (!box || !DATA) return;
  const f = getFilters();
  const a = getAssumptions();
  const k = kpis(DATA, f, a, DATA.dims);
  const cmp = k.compare;
  const cards = [
    {
      label: "期間内の処方箋",
      value: `${fmt(k.sum)}枚`,
      sub: `月平均 ${fmt(k.mean, 0)}枚（${k.months}か月）`,
      compare: cmp ? `比較期間 ${fmt(cmp.sum)}枚。${cmp.sumText}` : "",
      tone: "neutral",
    },
    {
      label: "現状（直近の平均）",
      value: `${fmt(k.recentMean, 0)}枚/月`,
      sub: (() => {
        const recent = k.recentMonthsList || [];
        if (recent.length >= 2) {
          const a0 = recent[0];
          const a1 = recent[recent.length - 1];
          return `直近${recent.length}か月（${Number(a0.slice(0, 4))}年${Number(a0.slice(5, 7))}月〜${Number(a1.slice(0, 4))}年${Number(a1.slice(5, 7))}月）`;
        }
        return `直近${a.recentMonths}か月`;
      })(),
      compare: `目標まで ${k.gap > 0 ? "あと" : ""}${fmt(Math.abs(k.gap), 0)}枚`,
      tone: k.gap > 0 ? "bad" : "good",
    },
    {
      label: "初回の割合",
      value: pct(k.firstShare),
      sub: "期間内の受診のうち、その患者の初回",
      compare: "",
      tone: "neutral",
    },
    {
      label: "90日再来率",
      value: pct(k.retention),
      sub: (() => {
        if (k.retention == null) {
          const to = f.to || "";
          const y = Number(to.slice(0, 4));
          const m = Number(to.slice(5, 7));
          let ey = y;
          let em = m - 2;
          while (em <= 0) {
            em += 12;
            ey -= 1;
          }
          return `初回から90日たっていない期間です（計算できるのは${ey}年${em}月の初回まで）`;
        }
        return k.ignoredClinicForRetention
          ? "クリニック条件は再来率に含めていません"
          : "初回から90日以内にもう一度来た人";
      })(),
      compare: "",
      tone: "neutral",
    },
    {
      label: "上位2院の割合",
      value: pct(k.top2),
      sub: "期間内の処方箋に占める上位2院",
      compare: "",
      tone: k.top2 && k.top2 > 0.5 ? "bad" : "neutral",
    },
  ];
  if (cmp) {
    cards.push({
      label: "比較期間の月平均",
      value: `${fmt(cmp.mean, 0)}枚/月`,
      sub: `${f.fromB}〜${f.toB}`,
      compare: `この期間の月平均は${cmp.meanText}`,
      tone: "neutral",
    });
  }
  box.innerHTML = cards
    .map(
      (c) =>
        `<div class="card span-4 kpi tone-${c.tone}"><div class="label">${c.label}</div><div class="value">${c.value}</div><div class="sub">${c.sub}</div>${c.compare ? `<div class="compare">${c.compare}</div>` : ""}</div>`
    )
    .join("");
  const n = document.getElementById("explore-suppress-note");
  if (n) n.hidden = !k.suppressed;
  if (n && k.suppressed) n.textContent = "人数が5人未満の組み合わせは、個人を特定できないよう表示していません。";
}

let eventsVisible = true;

function renderMonthly() {
  const canvas = document.getElementById("chart-monthly");
  if (!canvas) return;
  const f = getFilters();
  const a = getAssumptions();
  const win = monthlyWindow(f, DATA.dims);
  const chartFilters = { ...f, from: win.from, to: win.to };
  const stacked = monthlyStacked(DATA, chartFilters, stackBy);
  const keys = new Set();
  stacked.series.forEach((inner) => inner.forEach((_n, k) => keys.add(k)));
  const order = stackBy === "axis" ? DATA.dims.axes : DATA.dims.dept_order;
  const seriesKeys = (order || []).filter((k) => keys.has(k)).concat([...keys].filter((k) => !(order || []).includes(k)));
  const colors = themeColors();
  const series = seriesKeys.map((key, i) => ({
    name: AXIS_PLAIN[key] || key,
    type: "bar",
    stack: "a",
    itemStyle: { color: stackBy === "axis" ? axisColor(key) : colors.depts[i % colors.depts.length] },
    data: stacked.months.map((ym) => stacked.series.get(ym)?.get(key) || 0),
  }));
  const marks = eventsVisible
    ? eventMarks(DATA.events.events || [], stacked.months)
    : { markLine: { data: [] }, markArea: { data: [] }, list: [] };
  const highlightArea = win.highlight ? periodMarkArea(win.highlight.from, win.highlight.to) : { data: [] };
  const mergedArea = {
    silent: false,
    data: [...(highlightArea.data || []), ...(marks.markArea?.data || [])],
  };
  if (series[0]) {
    series[0].markLine = {
      symbol: "none",
      data: [
        {
          yAxis: a.targetMonthly,
          name: "目標",
          lineStyle: { color: colors.target, type: "dashed" },
          label: {
            formatter: `目標 ${fmt(a.targetMonthly)}枚`,
            position: "insideStartTop",
            color: colors.target,
            fontWeight: 700,
          },
        },
        ...(marks.markLine.data || []),
      ],
    };
    series[0].markArea = mergedArea;
    renderEventList(canvas, marks.list);
  } else {
    renderEventList(canvas, []);
  }
  if (f.compare && f.fromB && f.toB) {
    const b = monthlyStacked(DATA, { ...f, from: f.fromB, to: f.toB }, stackBy);
    const bTotal = stacked.months.map((ym) => {
      const inner = b.series.get(ym);
      if (!inner) return null;
      let s = 0;
      inner.forEach((n) => {
        s += n;
      });
      return s;
    });
    series.push({
      name: `比較期間 ${f.fromB}〜${f.toB}`,
      type: "line",
      data: bTotal,
      itemStyle: { color: colors.ink },
      lineStyle: { type: "dotted", width: 2 },
    });
  }
  renderChart(canvas, {
    legend: { bottom: 0, textStyle: { color: colors.muted } },
    grid: { left: 8, right: 16, top: 40, bottom: 36, containLabel: true },
    xAxis: { type: "category", data: stacked.months, axisLabel: { rotate: 45 } },
    yAxis: {
      type: "value",
      name: "枚",
      max: maxWithTarget(a.targetMonthly),
      interval: a.targetMonthly > 2000 ? Math.ceil((a.targetMonthly * 1.04) / 7 / 500) * 500 : undefined,
    },
    series,
  });
  const cap = document.getElementById("monthly-note");
  if (cap) {
    const base = note(stacked.suppressed);
    const hint = win.highlight ? "選択期間が短いため、直近12か月を表示し選択月を網掛けしています。" : "";
    cap.textContent = [base, hint].filter(Boolean).join(" ");
  }
}

function renderRank() {
  const canvas = document.getElementById("chart-clinics");
  if (!canvas) return;
  const f = getFilters();
  const { map, suppressed } = clinicRanking(DATA, f);
  const total = [...map.values()].reduce((x, y) => x + y, 0);
  const otherN = map.get("OTHER") || 0;
  const narrow = isNarrow(canvas);
  const rows = rankedList(map, DATA.dims.clinic_order, { excludeOther: true }).slice(0, RANK_N).reverse();
  const names = rows.map((r) => DATA.dims.clinics?.[r.key]?.name || r.key);
  const chart = renderChart(canvas, {
    grid: { left: 8, right: narrow ? 84 : 110, top: 16, bottom: 8, containLabel: true },
    xAxis: { type: "value", name: "枚", splitNumber: narrow ? 3 : 5 },
    yAxis: { type: "category", data: names, axisLabel: { width: narrow ? 110 : 230, overflow: "truncate" } },
    series: [
      {
        type: "bar",
        data: rows.map((r) => ({
          value: r.n,
          clinicId: r.key,
          itemStyle: { color: DATA.dims.clinics?.[r.key]?.gate ? themeColors().gate : themeColors().nongate },
        })),
        label: {
          show: true,
          position: "right",
          formatter: (p) => `${fmt(p.value)}（${total ? Math.round((p.value / total) * 100) : 0}%）`,
        },
      },
    ],
    tooltip: {
      trigger: "item",
      formatter: (p) => {
        const name = DATA.dims.clinics?.[p.data?.clinicId]?.name || p.name;
        const pctShare = total ? ((p.value / total) * 100).toFixed(1) : "0";
        return `${name}<br/>${fmt(p.value)}枚（全体の${pctShare}%）`;
      },
    },
  });
  if (chart) {
    chart.off("click");
    chart.on("click", (p) => {
      const id = p.data && p.data.clinicId;
      if (!id) return;
      setFilters({ clinic: [id] });
      flashResults();
    });
  }
  const cap = document.getElementById("clinic-note");
  if (cap) {
    const otherNote =
      otherN > 0
        ? `その他 ${fmt(otherN)}枚（${total ? Math.round((otherN / total) * 100) : 0}%）は表示していません。`
        : "";
    cap.textContent =
      [note(suppressed), "実在のクリニック上位10院を表示。", otherNote, "全件は下の明細で確認できます。"]
        .filter(Boolean)
        .join(" ");
  }
}

function renderDepts() {
  const canvas = document.getElementById("chart-depts");
  if (!canvas) return;
  const f = getFilters();
  const { map, suppressed } = deptRanking(DATA, f);
  const narrow = isNarrow(canvas);
  const rows = rankedList(map, DATA.dims.dept_order).reverse();
  const deptColors = themeColors().depts;
  const chart = renderChart(canvas, {
    grid: { left: 8, right: 64, top: 16, bottom: 8, containLabel: true },
    xAxis: { type: "value", name: "枚", splitNumber: narrow ? 3 : 5 },
    yAxis: { type: "category", data: rows.map((r) => r.key) },
    series: [
      {
        type: "bar",
        data: rows.map((r, i) => ({
          value: r.n,
          dept: r.key,
          itemStyle: { color: deptColors[i % deptColors.length] },
        })),
        label: { show: true, position: "right", formatter: (p) => fmt(p.value) },
      },
    ],
    tooltip: { trigger: "item" },
  });
  if (chart) {
    chart.off("click");
    chart.on("click", (p) => {
      const dept = p.data && p.data.dept;
      if (!dept) return;
      setFilters({ dept: [dept] });
      flashResults();
    });
  }
  const cap = document.getElementById("dept-note");
  if (cap) cap.textContent = note(suppressed);
}

function renderDistance() {
  const canvas = document.getElementById("chart-distance");
  if (!canvas) return;
  const f = getFilters();
  const { rows, suppressed } = distanceBreakdown(DATA, f, DATA.retention, DATA.dims);
  const labels = rows.map((r) => DATA.dims.dist_labels?.[r.dist] || r.dist);
  renderChart(canvas, {
    legend: { bottom: 0, data: ["枚数", "90日再来率"] },
    grid: { left: 8, right: 8, top: 40, bottom: 36, containLabel: true },
    xAxis: { type: "category", data: labels },
    yAxis: [
      { type: "value", name: "枚" },
      { type: "value", name: "再来率", min: 0, max: 1, axisLabel: { formatter: (v) => `${Math.round(v * 100)}%` } },
    ],
    series: [
      { name: "枚数", type: "bar", data: rows.map((r) => r.n), itemStyle: { color: themeColors().nongate } },
      {
        name: "90日再来率",
        type: "line",
        yAxisIndex: 1,
        data: rows.map((r) => r.rate),
        itemStyle: { color: themeColors().gate },
      },
    ],
    tooltip: {
      trigger: "axis",
      formatter: (params) => {
        const lines = (Array.isArray(params) ? params : [params]).map((p) => {
          if (p.seriesName === "90日再来率") {
            return `${p.marker}${p.seriesName}: ${p.value == null ? "—" : `${Math.round(p.value * 100)}%`}`;
          }
          return `${p.marker}${p.seriesName}: ${fmt(p.value)}枚`;
        });
        const title = (Array.isArray(params) ? params[0] : params)?.axisValueLabel || "";
        return `${title}<br/>${lines.join("<br/>")}`;
      },
    },
  });
  const cap = document.getElementById("dist-note");
  if (cap) {
    const hasNullRate = rows.some((r) => r.rate == null);
    let retNote = "";
    if (hasNullRate) {
      const to = f.to || "";
      const y = Number(to.slice(0, 4));
      const m = Number(to.slice(5, 7));
      let ey = y;
      let em = m - 2;
      while (em <= 0) {
        em += 12;
        ey -= 1;
      }
      retNote = `再来率が「—」の帯は、初回から90日たっていない期間です（計算できるのは${ey}年${em}月の初回まで）。`;
    }
    cap.textContent = [note(suppressed), retNote].filter(Boolean).join(" ");
  }
}

function csvCell(v) {
  const s = String(v ?? "");
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function ymStamp(ym) {
  return (ym || "").replace("-", "");
}

function buildMeisaiRows(from, to, byMonth) {
  const f = { ...getFilters(), from, to };
  const map = new Map();
  let suppressed = false;
  for (const row of DATA.facts.rows) {
    if (!rowMatches(row, f)) continue;
    const n = row[CUBE.n];
    if (n == null) {
      suppressed = true;
      continue;
    }
    const clinic = row[CUBE.clinic];
    const ym = row[CUBE.ym];
    const key = byMonth ? `${ym}\t${clinic}` : clinic;
    map.set(key, (map.get(key) || 0) + n);
  }
  const rows = [];
  for (const [key, n] of map.entries()) {
    if (byMonth) {
      const [ym, clinic] = key.split("\t");
      const meta = DATA.dims.clinics?.[clinic] || {};
      rows.push({ ym, name: meta.name || clinic, dept: meta.dept || "—", n });
    } else {
      const meta = DATA.dims.clinics?.[key] || {};
      rows.push({ name: meta.name || key, dept: meta.dept || "—", n });
    }
  }
  rows.sort((a, b) => {
    if (byMonth && a.ym !== b.ym) return a.ym < b.ym ? -1 : 1;
    return b.n - a.n;
  });
  return { rows, suppressed };
}

function downloadMeisai(from, to, byMonth) {
  const { rows } = buildMeisaiRows(from, to, byMonth);
  const header = byMonth ? "年月,クリニック,主科,処方箋枚数\n" : "クリニック,主科,処方箋枚数\n";
  const body = rows
    .map((r) =>
      byMonth
        ? `${csvCell(r.ym)},${csvCell(r.name)},${csvCell(r.dept)},${r.n}`
        : `${csvCell(r.name)},${csvCell(r.dept)},${r.n}`
    )
    .join("\n");
  const bom = "\uFEFF";
  const blob = new Blob([bom + header + body], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `meisai_${ymStamp(from)}-${ymStamp(to)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function ensureCsvPanel() {
  let panel = document.getElementById("explore-csv-panel");
  if (panel) return panel;
  const btn = document.getElementById("explore-csv");
  if (!btn) return null;
  panel = document.createElement("div");
  panel.id = "explore-csv-panel";
  panel.className = "csv-panel";
  panel.hidden = true;
  const row = btn.closest(".toolbar-row");
  if (row && row.parentElement) row.insertAdjacentElement("afterend", panel);
  else btn.insertAdjacentElement("afterend", panel);
  return panel;
}

function openCsvPanel() {
  const panel = ensureCsvPanel();
  if (!panel) return;
  const f = getFilters();
  const months = monthsBetween(DATA.dims.period.min.slice(0, 7), DATA.dims.period.max.slice(0, 7));
  const opts = (sel) =>
    months.map((m) => `<option value="${m}"${m === sel ? " selected" : ""}>${m}</option>`).join("");
  panel.hidden = false;
  panel.innerHTML = `
    <p class="csv-panel-title">明細CSVの期間</p>
    <div class="csv-panel-row">
      <select id="csv-from" aria-label="開始月">${opts(f.from)}</select>
      <span>〜</span>
      <select id="csv-to" aria-label="終了月">${opts(f.to)}</select>
    </div>
    <label class="csv-panel-check"><input type="checkbox" id="csv-by-month" checked/>月ごとに行を分ける</label>
    <div class="csv-panel-actions">
      <button type="button" class="btn" id="csv-do-download">ダウンロード</button>
      <button type="button" class="btn ghost" id="csv-cancel">閉じる</button>
    </div>`;
  panel.querySelector("#csv-do-download").onclick = () => {
    const from = panel.querySelector("#csv-from").value;
    const to = panel.querySelector("#csv-to").value;
    const byMonth = panel.querySelector("#csv-by-month").checked;
    downloadMeisai(from, to, byMonth);
    panel.hidden = true;
  };
  panel.querySelector("#csv-cancel").onclick = () => {
    panel.hidden = true;
  };
}

function renderTable() {
  const wrap = document.getElementById("explore-table");
  if (!wrap) return;
  const f = getFilters();
  const { map } = clinicRanking(DATA, f);
  const rows = rankedList(map, DATA.dims.clinic_order).map((r) => {
    const meta = DATA.dims.clinics?.[r.key] || {};
    return { id: r.key, name: meta.name || r.key, dept: meta.dept || "—", n: r.n };
  });
  rows.sort((a, b) => {
    const va = a[tableSort.key];
    const vb = b[tableSort.key];
    if (va < vb) return -1 * tableSort.dir;
    if (va > vb) return 1 * tableSort.dir;
    return 0;
  });
  wrap.innerHTML = `<table><thead><tr>
    <th data-sort="name">クリニック</th>
    <th data-sort="dept">主科</th>
    <th class="num" data-sort="n">処方箋（枚）</th>
  </tr></thead><tbody>${rows
    .map((r) => `<tr><td>${r.name}</td><td>${r.dept || "—"}</td><td class="num">${fmt(r.n)}</td></tr>`)
    .join("")}</tbody></table>`;
  wrap.querySelectorAll("th[data-sort]").forEach((th) => {
    th.style.cursor = "pointer";
    th.addEventListener("click", () => {
      const key = th.getAttribute("data-sort");
      tableSort = { key, dir: tableSort.key === key ? -tableSort.dir : -1 };
      renderTable();
    });
  });
  const dl = document.getElementById("explore-csv");
  if (dl && !dl.dataset.bound) {
    dl.dataset.bound = "1";
    dl.onclick = () => openCsvPanel();
  }
}

function renderEvents() {
  const sel = document.getElementById("event-select");
  const out = document.getElementById("event-compare");
  if (!sel || !out) return;
  const events = DATA.events.events || [];
  if (!sel.dataset.ready) {
    sel.innerHTML = `<option value="">施策を選ぶ</option>` + events.map((e) => `<option value="${e.id}">${e.name}</option>`).join("");
    sel.dataset.ready = "1";
    sel.addEventListener("change", () => {
      eventId = sel.value;
      renderEvents();
    });
    document.querySelectorAll("[data-event-weeks]").forEach((btn) => {
      btn.addEventListener("click", () => {
        eventWeeks = Number(btn.getAttribute("data-event-weeks"));
        renderEvents();
      });
    });
  }
  const ev = events.find((e) => e.id === eventId);
  if (!ev) {
    out.innerHTML = "<p>施策を選ぶと、開始前と開始後の週あたり枚数を並べます。前後を並べただけで、効いたかどうかの判定ではありません（判定は Phase 5）。</p>";
    return;
  }
  const f = getFilters();
  const w = eventWindows(DATA.weekly, ev, eventWeeks, f.axis);
  const hasEst = ev.design === "flyer_did" || ev.design === "its";
  const link = hasEst ? `<p><a href="phase5_causal.html">Phase 5 の推定結果を見る</a></p>` : "";
  const delta =
    w && w.delta != null
      ? w.delta > 0
        ? `開始後のほうが週あたり ${fmt(Math.abs(w.delta), 1)}枚 多い`
        : w.delta < 0
          ? `開始後のほうが週あたり ${fmt(Math.abs(w.delta), 1)}枚 少ない`
          : "開始前後で同じ"
      : "前後の週が足りず比べられない";
  out.innerHTML = `<p><strong>${ev.name}</strong>（${ev.start}${ev.end ? "〜" + ev.end : ""}）</p>
    <p>開始前${eventWeeks}週の週あたり ${w?.beforeMean != null ? fmt(w.beforeMean, 1) : "—"}枚 ／ 開始後${eventWeeks}週の週あたり ${w?.afterMean != null ? fmt(w.afterMean, 1) : "—"}枚。</p>
    <p>${delta}。</p>${link}
    <p class="caption">前後を並べただけで、効いたかどうかの判定ではありません（判定は Phase 5）。</p>`;
}

function renderAll() {
  if (!DATA) return;
  renderKpis();
  renderMonthly();
  renderRank();
  renderDepts();
  renderDistance();
  renderTable();
  renderEvents();
}

function wireControls() {
  document.querySelectorAll("[data-stack]").forEach((btn) => {
    btn.addEventListener("click", () => {
      stackBy = btn.getAttribute("data-stack");
      renderMonthly();
    });
  });
  // S-1: スライダー廃止。上位10件固定。
  const slider = document.getElementById("rank-n");
  if (slider) {
    const row = slider.closest(".toolbar-row") || slider.parentElement;
    const label = document.getElementById("rank-n-label");
    if (label) label.remove();
    slider.remove();
    if (row) {
      const leftover = row.querySelector("label");
      if (leftover && !leftover.querySelector("input, select, button")) leftover.remove();
    }
  }
  document.getElementById("toggle-events")?.addEventListener("click", () => {
    eventsVisible = !eventsVisible;
    renderMonthly();
  });
  bindSave(document.getElementById("save-monthly"), document.getElementById("chart-monthly"), "monthly.png");
  bindSave(document.getElementById("save-clinics"), document.getElementById("chart-clinics"), "clinics.png");
  bindSave(document.getElementById("save-depts"), document.getElementById("chart-depts"), "depts.png");
  bindSave(document.getElementById("save-distance"), document.getElementById("chart-distance"), "distance.png");
  document.querySelectorAll("#explore-presets [data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = btn.getAttribute("data-preset");
      const max = DATA?.dims?.period?.max?.slice(0, 7) || "";
      const min = DATA?.dims?.period?.min?.slice(0, 7) || "";
      const cur = getFilters();
      let from6 = min;
      if (max) {
        const y = Number(max.slice(0, 4));
        const m = Number(max.slice(5, 7));
        const d = new Date(y, m - 6, 1);
        from6 = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      }
      // other / intern は期間を維持（U-2）
      if (kind === "other") setFilters({ axis: ["それ以外"], dept: [], clinic: [], visitType: "all", from: cur.from, to: cur.to });
      if (kind === "intern") setFilters({ axis: [], dept: ["内科"], clinic: [], visitType: "all", from: cur.from, to: cur.to });
      if (kind === "first6") setFilters({ axis: [], dept: [], clinic: [], visitType: "初回", from: from6, to: max });
      flashResults();
    });
  });
}

async function boot() {
  if (!document.body.hasAttribute("data-explore")) return;
  DATA = await loadExploreData();
  wireControls();
  subscribe(renderAll);
  renderAll();
}

boot();
