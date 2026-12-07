/** 既存ページの data-chart と Phase 3 シミュレーターを描画する。 */

import { loadExploreData } from "../data.js";
import { getAssumptions, getFilters, setFilters, subscribe } from "../store.js";
import { clinicRanking, distanceBreakdown, kpis, monthlyStacked, rankedList, retentionRate } from "../aggregate.js";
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
import { monthsBetween, periodBounds } from "../aggregate.js";
import { simulateLevers, simulateScenarios } from "../simulator.js";

const AXIS_PLAIN = { 隣の2院: "隣の2院", それ以外: "それ以外の医院", 不明: "不明", 門前型: "隣の2院", 非門前型: "それ以外の医院" };

let DATA = null;

function fmt(n) {
  if (n == null || Number.isNaN(n)) return "—";
  return Number(n).toLocaleString("ja-JP", { maximumFractionDigits: 0 });
}

function parseSpec(node) {
  try {
    return JSON.parse(node.getAttribute("data-chart") || "{}");
  } catch (_e) {
    return { id: node.id, kind: node.getAttribute("data-kind") };
  }
}

function ensureToolbar(wrap, canvas, filename) {
  if (wrap.querySelector(".chart-save")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "chart-save";
  btn.textContent = "画像として保存";
  btn.addEventListener("click", () => savePng(canvas, filename));
  wrap.insertBefore(btn, canvas);
}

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

function drawMonthly(canvas, spec) {
  const f = getFilters();
  const a = getAssumptions();
  const win = monthlyWindow(f, DATA.dims);
  const stacked = monthlyStacked(DATA, { ...f, from: win.from, to: win.to }, spec.by || "axis");
  const keys = DATA.dims.axes || [];
  const colors = themeColors();
  const series = keys.map((key) => ({
    name: AXIS_PLAIN[key] || key,
    type: spec.kind === "line" ? "line" : "bar",
    stack: spec.kind === "line" ? undefined : "a",
    itemStyle: { color: axisColor(key) },
    data: stacked.months.map((ym) => stacked.series.get(ym)?.get(key) || 0),
  }));
  const marks = eventMarks(DATA.events.events || [], stacked.months);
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
  renderEventList(canvas, marks.list);
}

/** 外販版では 5 に差し替え可能（C4）。くつき薬局専用の初期値は 2。 */
export const DEFAULT_TOP_N = 2;
const TOP_N_CHOICES = [1, 2, 3, 5];
let topShareN = DEFAULT_TOP_N;

function updateTopShareNote() {
  const note = document.getElementById("top-share-note");
  const toggle = document.getElementById("top-n-toggle");
  if (!note || !DATA) return;
  const f = getFilters();
  const { map } = clinicRanking(DATA, f);
  const total = [...map.values()].reduce((x, y) => x + y, 0);
  const ranked = rankedList(map, DATA.dims.clinic_order);
  const n = Math.min(topShareN, ranked.length);
  const rows = ranked.slice(0, n);
  const names = rows.map((r) => {
    const name = DATA.dims.clinics?.[r.key]?.name || r.key;
    return name.replace(/クリニック|病院|医院|診療所/g, "").slice(0, 8);
  });
  const share = total ? rows.reduce((s, r) => s + r.n, 0) / total : 0;
  if (!rows.length) {
    note.textContent = "表示できるクリニックがありません。";
  } else if (n === 1) {
    note.textContent = `上位1院（${names[0] || "—"}）で処方箋全体の${Math.round(share * 100)}%を占めています。`;
  } else {
    const namePart = names.length ? `（${names.join("・")}）` : "";
    note.textContent = `上位${n}院${namePart}で処方箋全体の${Math.round(share * 100)}%を占めています。`;
  }
  if (toggle && !toggle.dataset.ready) {
    toggle.dataset.ready = "1";
    toggle.innerHTML = TOP_N_CHOICES.map(
      (k) =>
        `<button type="button" data-top-n="${k}"${k === DEFAULT_TOP_N ? ' class="is-on"' : ""}>上位${k}院</button>`
    ).join("");
    toggle.querySelectorAll("[data-top-n]").forEach((btn) => {
      btn.addEventListener("click", () => {
        topShareN = Number(btn.getAttribute("data-top-n")) || DEFAULT_TOP_N;
        toggle.querySelectorAll("[data-top-n]").forEach((b) => b.classList.toggle("is-on", b === btn));
        updateTopShareNote();
      });
    });
  }
  if (toggle) {
    toggle.querySelectorAll("[data-top-n]").forEach((b) => {
      b.classList.toggle("is-on", Number(b.getAttribute("data-top-n")) === topShareN);
    });
  }
}

function drawClinics(canvas, spec) {
  const f = getFilters();
  const { map } = clinicRanking(DATA, f);
  const total = [...map.values()].reduce((x, y) => x + y, 0);
  const narrow = isNarrow(canvas);
  const n = spec.top || 10;
  const rows = rankedList(map, DATA.dims.clinic_order, { excludeOther: true }).slice(0, n).reverse();
  updateTopShareNote();
  const chart = renderChart(canvas, {
    grid: { left: 8, right: narrow ? 52 : 64, top: 8, bottom: 8, containLabel: true },
    xAxis: { type: "value", name: "枚", splitNumber: narrow ? 3 : 5 },
    yAxis: {
      type: "category",
      data: rows.map((r) => DATA.dims.clinics?.[r.key]?.name || r.key),
      axisLabel: { width: narrow ? 110 : 230, overflow: "truncate" },
    },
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
          formatter: (p) => `${total ? Math.round((p.value / total) * 100) : 0}%`,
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
      if (id) {
        setFilters({ clinic: [id] });
        flashResults();
      }
    });
  }
}

function drawDistance(canvas) {
  const f = getFilters();
  const { rows } = distanceBreakdown(DATA, f, DATA.retention, DATA.dims);
  renderChart(canvas, {
    grid: { left: 8, right: 16, top: 36, bottom: 8, containLabel: true },
    xAxis: { type: "category", data: rows.map((r) => DATA.dims.dist_labels?.[r.dist] || r.dist) },
    yAxis: { type: "value", name: "枚" },
    series: [{ type: "bar", data: rows.map((r) => r.n), itemStyle: { color: themeColors().nongate } }],
  });
}

function drawRetention(canvas) {
  const f = getFilters();
  const axes = DATA.dims.axes || [];
  const rates = axes.map((axis) => retentionRate(DATA.retention, { ...f, axis: [axis] }, DATA.dims).rate);
  renderChart(canvas, {
    xAxis: { type: "category", data: axes.map((a) => AXIS_PLAIN[a] || a) },
    yAxis: { type: "value", min: 0, max: 1, axisLabel: { formatter: (v) => `${Math.round(v * 100)}%` } },
    series: [{ type: "bar", data: rates, itemStyle: { color: themeColors().accent } }],
  });
}

/** Phase 5 推移図。フィルタは無視し、全期間の totals から描く。 */
function drawTimeline(canvas) {
  const totals = DATA.totals;
  const colors = themeColors();
  const months = [...new Set(totals.by_axis.map((r) => r[0]))].sort();
  const totalByMonth = new Map();
  for (const [ym, _axis, n] of totals.by_axis) {
    totalByMonth.set(ym, (totalByMonth.get(ym) || 0) + Number(n));
  }
  const clinicTotals = new Map();
  for (const [_ym, id, n] of totals.by_clinic) {
    if (id === "OTHER") continue;
    clinicTotals.set(id, (clinicTotals.get(id) || 0) + Number(n));
  }
  const top2 = [...clinicTotals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([id]) => id);
  const top2Names = top2.map((id) => DATA.dims.clinics?.[id]?.name || id);
  const top2ByMonth = new Map();
  for (const [ym, id, n] of totals.by_clinic) {
    if (!top2.includes(id)) continue;
    top2ByMonth.set(ym, (top2ByMonth.get(ym) || 0) + Number(n));
  }
  const firstByMonth = new Map();
  for (const [ym, vt, n] of totals.by_visit_type) {
    if (vt !== "初回") continue;
    firstByMonth.set(ym, Number(n));
  }
  const all = months.map((ym) => totalByMonth.get(ym) || 0);
  const top2Series = months.map((ym) => top2ByMonth.get(ym) || 0);
  const otherSeries = months.map((ym, i) => Math.max(0, all[i] - top2Series[i]));
  const firstSeries = months.map((ym) => firstByMonth.get(ym) || 0);
  const marks = eventMarks(DATA.events.events || [], months);
  const series = [
    {
      name: "処方箋（全体）",
      type: "line",
      data: all,
      itemStyle: { color: colors.ink },
      lineStyle: { width: 2.5 },
      markLine: marks.markLine,
      markArea: marks.markArea,
    },
    {
      name: `上位2院（${top2Names.join("・")}）`,
      type: "line",
      data: top2Series,
      itemStyle: { color: colors.gate },
    },
    {
      name: "上位2院以外",
      type: "line",
      data: otherSeries,
      itemStyle: { color: colors.nongate },
    },
    {
      name: "新患（初めて来局した人）",
      type: "line",
      data: firstSeries,
      itemStyle: { color: colors.accent },
      lineStyle: { type: "dashed", width: 1.6 },
    },
  ];
  const narrow = isNarrow(canvas);
  renderChart(canvas, {
    legend: { bottom: 0, textStyle: { color: colors.muted } },
    grid: { left: 8, right: 16, top: 40, bottom: narrow ? 64 : 40, containLabel: true },
    xAxis: { type: "category", data: months, axisLabel: { rotate: 45 } },
    yAxis: { type: "value", name: "件／月" },
    series,
  });
  renderEventList(canvas, marks.list);
}

function drawAll() {
  if (!DATA || document.body.hasAttribute("data-explore")) return;
  document.querySelectorAll("[data-chart]").forEach((node) => {
    const spec = parseSpec(node);
    let canvas = node.querySelector(".chart-canvas");
    if (!canvas) {
      canvas = document.createElement("div");
      canvas.className = "chart-canvas";
      canvas.style.height = "360px";
      node.appendChild(canvas);
    }
    ensureToolbar(node, canvas, `${spec.id || spec.kind || "chart"}.png`);
    const kind = spec.kind || "";
    if (kind === "monthly" || kind === "monthly_axis" || kind === "line") drawMonthly(canvas, spec);
    else if (kind === "clinic_rank") drawClinics(canvas, spec);
    else if (kind === "distance") drawDistance(canvas);
    else if (kind === "retention" || kind === "retention90") drawRetention(canvas);
    else if (kind === "timeline") drawTimeline(canvas);
  });
}

function currentInputs() {
  const a = getAssumptions();
  const c = DATA.params.current;
  return {
    monthly_visits: c.monthly_visits,
    target_monthly: a.targetMonthly,
    gate_share: c.gate_share,
    nongate_share: c.nongate_share,
    hasegawa_share: c.hasegawa_share || 0.39,
    hirayama_share: c.hirayama_share || 0.28,
  };
}

function mountSimulator() {
  const root = document.getElementById("growth-simulator");
  if (!root || !DATA) return;
  if (!root.dataset.ready) {
    root.dataset.ready = "1";
    root.classList.add("sim-wide");
    root.innerHTML = `<h3>条件を動かして試す</h3>
      <p class="section-note">今の処方箋の内訳を、スライダーで変えたときの到達枚数です。施策の効果ではありません。</p>
      <div class="sim-sliders">
        <div class="sim-row">
          <span class="sim-label">はせがわ耳鼻咽喉科の増減</span>
          <input type="range" min="-30" max="10" value="0" data-sim="hasegawaDelta" aria-label="はせがわ耳鼻咽喉科の増減"/>
          <span class="sim-val" data-out="hasegawaDelta">0%</span>
        </div>
        <div class="sim-row">
          <span class="sim-label">それ以外の医院の倍率</span>
          <input type="range" min="10" max="30" value="10" data-sim="otherMult" aria-label="それ以外の医院の倍率"/>
          <span class="sim-val" data-out="otherMult">×1.0</span>
        </div>
        <div class="sim-row">
          <span class="sim-label">3か月以内にまた来る人の割合</span>
          <input type="range" min="0" max="9" value="0" data-sim="retentionPts" aria-label="再来の上乗せポイント"/>
          <span class="sim-val" data-out="retentionPts">41%</span>
        </div>
        <div class="sim-row">
          <span class="sim-label">新しい医院からの枚数（枚/月）</span>
          <input type="range" min="0" max="400" step="50" value="0" data-sim="newVisits" aria-label="新しい医院からの枚数"/>
          <span class="sim-val" data-out="newVisits">0枚</span>
        </div>
      </div>
      <div class="sim-out">
        <p class="sim-reach"><span id="sim-visits" class="sim-reach-num">—</span><span class="sim-reach-unit">枚/月</span></p>
        <p class="sim-reach-cap">スライダー条件での到達枚数</p>
        <div class="sim-progress" role="img" aria-label="目標に対する達成率">
          <div class="sim-progress-head">
            <span class="sim-progress-label">目標に対する達成率</span>
            <span class="sim-progress-pct" id="sim-pct">—%</span>
          </div>
          <div class="sim-progress-track">
            <div class="sim-progress-fill" id="sim-fill"></div>
            <div class="sim-progress-goal" title="目標 100%"></div>
          </div>
        </div>
        <p id="sim-need"></p>
      </div>`;
    root.querySelectorAll("[data-sim]").forEach((input) => {
      input.addEventListener("input", updateSimulator);
    });
  }
  updateSimulator();
}

function leversFromDom(root) {
  const hasegawaDelta = Number(root.querySelector('[data-sim="hasegawaDelta"]').value) / 100;
  const otherMult = Number(root.querySelector('[data-sim="otherMult"]').value) / 10;
  const retentionPts = Number(root.querySelector('[data-sim="retentionPts"]').value);
  const newVisits = Number(root.querySelector('[data-sim="newVisits"]').value);
  const hLabel = `${hasegawaDelta >= 0 ? "+" : ""}${Math.round(hasegawaDelta * 100)}%`;
  root.querySelector('[data-out="hasegawaDelta"]').textContent = hLabel;
  root.querySelector('[data-out="otherMult"]').textContent = `×${otherMult.toFixed(1)}`;
  root.querySelector('[data-out="retentionPts"]').textContent = `${41 + retentionPts}%`;
  root.querySelector('[data-out="newVisits"]').textContent = `${newVisits}枚`;
  return { hasegawaDelta, otherMult, retentionPts, newVisits };
}

function updateSimulator() {
  const root = document.getElementById("growth-simulator");
  if (!root || !DATA) return;
  const inp = currentInputs();
  const levers = leversFromDom(root);
  const out = simulateLevers(inp, levers);
  const pct = Math.min(100, Math.max(0, out.reachRatio * 100));
  const visitsEl = document.getElementById("sim-visits");
  if (visitsEl) visitsEl.textContent = fmt(Math.round(out.visits));
  const pctEl = document.getElementById("sim-pct");
  if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;
  const fill = document.getElementById("sim-fill");
  if (fill) {
    fill.style.width = `${pct}%`;
    fill.classList.toggle("is-ok", pct >= 100);
  }
  const need = document.getElementById("sim-need");
  if (need) {
    need.textContent = `それ以外の医院だけで目標（${fmt(inp.target_monthly)}枚）に届くには ×${out.needNongateMult.toFixed(1)} が必要です。`;
  }
  void simulateScenarios(inp);
}

function updateLinkedPhase1Kpis() {
  if (document.body.getAttribute("data-period") !== "linked") return;
  if (!DATA || !document.getElementById("p1-clinics")) return;
  const cards = [...document.querySelectorAll("main .kpi")];
  if (cards.length < 4) return;
  const f = getFilters();
  const { map } = clinicRanking(DATA, f);
  const months = monthsBetween(f.from, f.to);
  const nM = months.length || 1;
  const order = DATA.dims.clinic_order || [];
  const haseId = order[0];
  const hiraId = order[1];
  const hase = (map.get(haseId) || 0) / nM;
  const hira = (map.get(hiraId) || 0) / nM;
  let other = 0;
  let intern = 0;
  let otherClinics = 0;
  for (const [id, v] of map.entries()) {
    if (id === "OTHER") continue;
    const meta = DATA.dims.clinics?.[id] || {};
    if (meta.gate) continue;
    other += v;
    otherClinics += 1;
    if (String(meta.dept || "").includes("内科")) intern += v;
  }
  other /= nM;
  intern /= nM;
  const mean = [...map.values()].reduce((a, b) => a + b, 0) / nM;
  const periodLabel =
    nM === 1 ? `${Number(String(f.to).slice(5, 7))}月` : `${nM}か月`;
  const set = (card, value, sub, compare) => {
    const v = card.querySelector(".value");
    const s = card.querySelector(".sub");
    const c = card.querySelector(".compare");
    if (v) v.textContent = value;
    if (s && sub != null) s.textContent = sub;
    if (c && compare != null) c.textContent = compare;
  };
  set(cards[0], `${fmt(hase, 0)}枚/月`, mean ? `${Math.round((hase / mean) * 100)}%` : "", `選択期間（${periodLabel}）の平均`);
  set(cards[1], `${fmt(hira, 0)}枚/月`, mean ? `${Math.round((hira / mean) * 100)}%` : "", `選択期間（${periodLabel}）の平均`);
  set(
    cards[2],
    `${fmt(other, 0)}枚/月`,
    mean ? `${Math.round((other / mean) * 100)}%` : "",
    `${otherClinics}院、1院あたり平均 ${fmt(other / Math.max(otherClinics, 1), 1)}枚/月`
  );
  set(cards[3], `${fmt(intern, 0)}枚/月`, mean ? `${Math.round((intern / mean) * 100)}%` : "", "長く通う患者の入口");
}

async function boot() {
  if (document.body.hasAttribute("data-explore")) return;
  try {
    DATA = await loadExploreData();
  } catch (err) {
    console.error(err);
    return;
  }
  subscribe(() => {
    drawAll();
    mountSimulator();
    updateTopShareNote();
    updateLinkedPhase1Kpis();
  });
  drawAll();
  mountSimulator();
  updateTopShareNote();
  updateLinkedPhase1Kpis();
  void kpis;
}

boot();
