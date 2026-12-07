/** ECharts テーマと共通ラッパ。 */

const instances = new Map();

/** 縦棒の既定（U-7） */
export const BAR_V = { barMaxWidth: 32, barCategoryGap: "40%" };
/** 横棒の既定（U-7） */
export const BAR_H = { barMaxWidth: 18, rowPx: 28, padPx: 56 };
/** 折れ線の既定（U-7） */
export const LINE = { lineStyle: { width: 3 }, symbolSize: 7 };

export function cssVar(name, fallback) {
  if (typeof getComputedStyle === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export function themeColors() {
  // フォールバックは LIGHT（棒塗り）。BASE の hex 正本は color_tokens.py のみ。
  return {
    gate: cssVar("--gate", "#e39a6b"),
    gateBase: cssVar("--gate-base", "#e39a6b"),
    nongate: cssVar("--nongate", "#7aa6cc"),
    nongateBase: cssVar("--nongate-base", "#7aa6cc"),
    // チャート補助色は UI の --accent（テーマ色）と分離し --near を使う
    accent: cssVar("--near", "#5f9e96"),
    store: cssVar("--store", "#1f6e4d"),
    near: cssVar("--near", "#5f9e96"),
    ink: cssVar("--ink", "#1b2430"),
    muted: cssVar("--muted", "#5b6776"),
    line: cssVar("--line", "#e1e6eb"),
    target: cssVar("--warn", "#b4540a"),
    surface: cssVar("--surface", "#ffffff"),
    unknown: "#9aa5b1",
    depts: ["#7aa6cc", "#8fbf7a", "#e39a6b", "#d4a06a", "#a894c4", "#5fadad", "#b89a6e", "#d488a0", "#8a939e", "#6fa892", "#b8b0a0", "#a8b8c8", "#c8c0b4"],
  };
}

export function axisColor(axis) {
  const c = themeColors();
  if (axis === "隣の2院" || axis === "門前型") return c.gate;
  if (axis === "それ以外" || axis === "非門前型") return c.nongate;
  return c.unknown;
}

function isHorizontalBar(option) {
  const y = option.yAxis;
  const one = Array.isArray(y) ? y[0] : y;
  return one && one.type === "category";
}

function categoryCount(option, horizontal) {
  const axis = horizontal ? option.yAxis : option.xAxis;
  const one = Array.isArray(axis) ? axis[0] : axis;
  const data = one && one.data;
  return Array.isArray(data) ? data.length : 0;
}

function applySeriesDefaults(option) {
  if (!option.series) return option;
  const horizontal = isHorizontalBar(option);
  const list = Array.isArray(option.series) ? option.series : [option.series];
  const ink = themeColors().ink;
  const series = list.map((s) => {
    if (!s || typeof s !== "object") return s;
    if (s.type === "bar") {
      const base = horizontal ? BAR_H : BAR_V;
      const next = { ...s };
      if (next.barMaxWidth == null) next.barMaxWidth = base.barMaxWidth;
      if (!horizontal && next.barCategoryGap == null && BAR_V.barCategoryGap) {
        next.barCategoryGap = BAR_V.barCategoryGap;
      }
      if (next.label && next.label.show && next.label.color == null) {
        next.label = { ...next.label, color: ink };
      }
      return next;
    }
    if (s.type === "line") {
      const next = { ...s };
      const ls = { ...LINE.lineStyle, ...(next.lineStyle || {}) };
      if (next.lineStyle?.width == null) ls.width = LINE.lineStyle.width;
      next.lineStyle = ls;
      if (next.symbolSize == null) next.symbolSize = LINE.symbolSize;
      return next;
    }
    return s;
  });
  const out = { ...option, series };
  if (horizontal && !out.barCategoryGap) {
    /* 横棒はカテゴリ軸側のギャップで揃える */
  }
  return out;
}

/** 横棒図の高さを件数に合わせてそろえる（U-7）。 */
export function sizeHorizontalBar(el, count) {
  if (!el || !count) return;
  const h = count * BAR_H.rowPx + BAR_H.padPx;
  el.style.height = `${Math.max(160, h)}px`;
}

function applyTheme(option) {
  const c = themeColors();
  const base = {
    textStyle: { color: c.ink, fontFamily: cssVar("--sans", "sans-serif") },
    grid: { left: 48, right: 24, top: 32, bottom: 48, containLabel: true },
    tooltip: { trigger: "axis", backgroundColor: c.surface, borderColor: c.line, textStyle: { color: c.ink } },
    legend: { top: 0, textStyle: { color: c.muted } },
  };
  let out = { ...base, ...option, textStyle: { ...base.textStyle, ...(option.textStyle || {}) } };
  if (!isHorizontalBar(out) && out.barCategoryGap == null) {
    out.barCategoryGap = BAR_V.barCategoryGap;
  }
  out = applySeriesDefaults(out);
  // 狭い画面でも目盛りの文字が重ならないよう、重なる目盛りは自動で間引く
  out.xAxis = withAxisDefaults(out.xAxis, c);
  out.yAxis = withAxisDefaults(out.yAxis, c);
  out.tooltip = { confine: true, ...(out.tooltip || {}) };
  return out;
}

function withAxisDefaults(axis, c) {
  if (!axis) return axis;
  const one = (a) => ({
    ...a,
    axisLabel: { hideOverlap: true, color: c.muted, ...(a.axisLabel || {}) },
    nameTextStyle: { color: c.muted, ...(a.nameTextStyle || {}) },
  });
  return Array.isArray(axis) ? axis.map(one) : one(axis);
}

/** 狭い画面（スマホ）かどうか。図の余白やラベル幅の切り替えに使う。 */
export function isNarrow(el) {
  const w = el && el.clientWidth ? el.clientWidth : typeof window !== "undefined" ? window.innerWidth : 1200;
  return w < 560;
}

export function getChart(el) {
  if (!el) return null;
  if (typeof echarts === "undefined") return null;
  if (!instances.has(el)) {
    const chart = echarts.init(el);
    instances.set(el, chart);
  }
  return instances.get(el);
}

export function renderChart(el, option) {
  const chart = getChart(el);
  if (!chart) return null;
  if (el && isHorizontalBar(option)) {
    sizeHorizontalBar(el, categoryCount(option, true));
    chart.resize();
  }
  chart.setOption(applyTheme(option), true);
  return chart;
}

export function resizeAll() {
  instances.forEach((c) => c.resize());
}

export function savePng(el, filename) {
  const chart = getChart(el);
  if (!chart) return;
  const url = chart.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: "#ffffff" });
  const a = document.createElement("a");
  a.href = url;
  a.download = filename || "chart.png";
  a.click();
}

/** 目標線が図の外に出て見えなくならないよう、縦軸の上限を目標値まで広げる。 */
export function maxWithTarget(target) {
  return (v) => {
    const top = Math.max(v.max, (target || 0) * 1.04);
    if (top > 2000) {
      // 目盛りの間隔（呼び出し側の interval と同じ式）の整数倍にして、最上段だけ半端な目盛りになるのを防ぐ
      const step = Math.ceil(((target || 0) * 1.04) / 7 / 500) * 500 || 500;
      return Math.ceil(top / step) * step;
    }
    const step = top > 200 ? 100 : 10;
    return Math.ceil(top / step) * step;
  };
}

const CIRCLED = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩", "⑪", "⑫"];

/**
 * 施策イベントを番号付きの縦線・網掛けにする。
 * 図の上に施策名を直接書くと凡例や隣のラベルと重なるため、図には番号だけを出し、
 * 名前は図の下の一覧（renderEventList）に並べる。
 */
export function eventMarks(events, months) {
  const c = themeColors();
  const inRange = (ym) => !months || months.includes(ym);
  const line = [];
  const area = [];
  const list = [];
  (events || []).forEach((ev, i) => {
    const no = CIRCLED[i] || String(i + 1);
    const s = (ev.start || "").slice(0, 7);
    const e = (ev.end || "").slice(0, 7);
    if (!inRange(s)) return;
    list.push({ no, name: ev.name, start: ev.start, end: ev.end });
    const label = { show: true, formatter: no, color: c.target, fontWeight: 700, fontSize: 12 };
    if (e && e !== s && inRange(e)) {
      area.push([{ xAxis: s, name: no, label: { ...label, position: "insideTop" }, itemStyle: { color: "rgba(180,84,10,0.08)" } }, { xAxis: e }]);
    } else {
      line.push({ xAxis: s, name: ev.name, label: { ...label, position: "end" }, lineStyle: { color: c.target, type: "dashed", width: 1 } });
    }
  });
  return {
    markLine: { symbol: "none", silent: false, data: line },
    markArea: { silent: false, data: area },
    list,
  };
}

/** 選択期間の網掛け（月次図で表示窓が広いとき用）。 */
export function periodMarkArea(from, to) {
  if (!from || !to) return { data: [] };
  return {
    silent: true,
    data: [
      [
        { xAxis: from, itemStyle: { color: "rgba(196, 71, 43, 0.10)" } },
        { xAxis: to },
      ],
    ],
  };
}

/** 図の下に「① 春ポスティング …」の一覧を出す（無ければ作る）。 */
export function renderEventList(canvas, list) {
  if (!canvas || !canvas.parentNode) return;
  let ul = canvas.parentNode.querySelector(":scope > .chart-events");
  if (!list || !list.length) {
    if (ul) ul.remove();
    return;
  }
  if (!ul) {
    ul = document.createElement("ul");
    ul.className = "chart-events";
    canvas.insertAdjacentElement("afterend", ul);
  }
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  ul.innerHTML = list
    .map((e) => `<li><b>${e.no}</b>${esc(e.name)}（${esc(e.start)}${e.end && e.end !== e.start ? "〜" + esc(e.end) : "〜"}）</li>`)
    .join("");
}

/** KPI・図が一瞬ハイライトされ、変わったことが目に入るようにする（U-1）。 */
export function flashResults() {
  if (typeof document === "undefined") return;
  const nodes = document.querySelectorAll(
    "#explore-kpis .kpi, #main .kpi, #main .chart-canvas, #main .figure, #main [data-chart]"
  );
  nodes.forEach((n) => {
    n.classList.remove("is-flash");
    void n.offsetWidth;
    n.classList.add("is-flash");
  });
  window.setTimeout(() => {
    nodes.forEach((n) => n.classList.remove("is-flash"));
  }, 600);
}

if (typeof window !== "undefined") {
  window.addEventListener("resize", () => resizeAll());
}
