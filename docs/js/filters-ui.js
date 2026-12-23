/** サイドバーのフィルタ UI・期間バー・前提値パネル。 */

import { loadExploreData } from "./data.js";
import {
  defaultPeriod,
  getAssumptions,
  getFilters,
  hydrate,
  isDefaultPeriod,
  resetAssumptions,
  resetFilters,
  setAssumptions,
  setFilters,
  subscribe,
} from "./store.js";
import { monthsBetween, periodBounds } from "./aggregate.js";
import { flashResults } from "./charts.js";

/** 選択中の表示期間を日本語で短く書く（A4 / P2-4）。store の from/to だけを見る。 */
export function formatSelectedPeriod(from, to, dims) {
  if (!from || !to) return "—";
  const months = monthsBetween(from, to);
  const n = months.length || 1;
  const { min, max } = periodBounds(dims || {});
  if (min && max && from <= min && to >= max) return "全期間";
  const fy = Number(from.slice(0, 4));
  const fm = Number(from.slice(5, 7));
  const ty = Number(to.slice(0, 4));
  const tm = Number(to.slice(5, 7));
  if (from === to && max && from === max) return `直近1か月（${ty}年${tm}月）`;
  if (n === 1 || from === to) return `${ty}年${tm}月`;
  if (n >= 12) {
    const fs = `${String(fy).slice(2)}/${fm}`;
    const ts = `${String(ty).slice(2)}/${tm}`;
    return `${fs}〜${ts}（${n}ヶ月）`;
  }
  return `${fy}年${fm}月〜${ty}年${tm}月（${n}ヶ月）`;
}

const AXIS_LABEL = { 隣の2院: "隣の2院", それ以外: "それ以外の医院", 不明: "不明", 門前型: "隣の2院", 非門前型: "それ以外の医院" };

let draft = null;
let dirty = false;
let dimsRef = null;

function el(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

function optionList(values, selected) {
  return values
    .map((v) => `<option value="${escapeAttr(v)}"${v === selected ? " selected" : ""}>${escapeHtml(v)}</option>`)
    .join("");
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttr(s) {
  return escapeHtml(s).replace(/"/g, "&quot;");
}

function chipGroup(name, items, selected, labels) {
  return items
    .map((v) => {
      const on = selected.includes(v);
      const lab = (labels && labels[v]) || v;
      return `<label class="sb-chip${on ? " is-on" : ""}"><input type="checkbox" data-filter="${name}" value="${escapeAttr(v)}"${on ? " checked" : ""}/>${escapeHtml(lab)}</label>`;
    })
    .join("");
}

function monthsOf(dims) {
  const { min, max } = periodBounds(dims);
  return monthsBetween(min, max);
}

function cloneFilters(f) {
  return {
    ...f,
    axis: [...(f.axis || [])],
    dept: [...(f.dept || [])],
    clinic: [...(f.clinic || [])],
    dist: [...(f.dist || [])],
  };
}

function nonPeriod(f) {
  return {
    axis: f.axis || [],
    dept: f.dept || [],
    clinic: f.clinic || [],
    dist: f.dist || [],
    visitType: f.visitType || "all",
    compare: !!f.compare,
    fromB: f.fromB || "",
    toB: f.toB || "",
  };
}

function sameNP(a, b) {
  return JSON.stringify(nonPeriod(a)) === JSON.stringify(nonPeriod(b));
}

function formatPeriodLabel(from, to) {
  if (!from || !to) return "—";
  const fy = Number(from.slice(0, 4));
  const fm = Number(from.slice(5, 7));
  const ty = Number(to.slice(0, 4));
  const tm = Number(to.slice(5, 7));
  if (from === to) return `${ty}年${tm}月`;
  if (fy === ty) return `${fy}年${fm}月〜${tm}月`;
  return `${fy}年${fm}月〜${ty}年${tm}月`;
}

function syncSidebarPeriod() {
  const f = getFilters();
  const mode = document.body.getAttribute("data-period");
  const valueEl = document.getElementById("sb-period-value");
  const host = document.getElementById("sb-period") || document.querySelector(".sb-period");
  let label;
  let title;
  if (mode === "full") {
    label = "このページ：全期間";
    const selected = formatSelectedPeriod(f.from, f.to, dimsRef);
    title = `このページは全期間で集計。データ探索で選択中：${selected}`;
    if (host) {
      const controls = host.querySelector("#period-bar");
      host.innerHTML =
        `<span class="sb-period-label">表示期間</span>` +
        `<span class="sb-period-value" id="sb-period-value">${escapeHtml(label)}</span>` +
        `<span class="sb-period-sub" style="display:block;font-size:11px;opacity:.75;margin-top:4px">データ探索で選択中：${escapeHtml(selected)}</span>`;
      if (controls) host.appendChild(controls);
    }
  } else {
    label = formatSelectedPeriod(f.from, f.to, dimsRef);
    title = `いま選んでいる表示期間（${label}）`;
    if (valueEl && !host?.querySelector(".sb-period-sub")) {
      valueEl.textContent = label;
    } else if (host) {
      const controls = host.querySelector("#period-bar");
      host.innerHTML =
        `<span class="sb-period-label">表示期間</span>` +
        `<span class="sb-period-value" id="sb-period-value">${escapeHtml(label)}</span>`;
      if (controls) host.appendChild(controls);
    }
  }
  if (host) host.title = title;
}

function pageWantsPeriodBar() {
  const mode = document.body.getAttribute("data-period");
  if (mode === "full") return false;
  if (mode === "linked") return true;
  return Boolean(document.body.hasAttribute("data-explore"));
}

function ensurePeriodBar() {
  const existing = document.getElementById("period-bar");
  if (!pageWantsPeriodBar()) {
    if (existing) existing.hidden = true;
    return null;
  }
  let bar = existing;
  const host = document.getElementById("sb-period") || document.querySelector(".sb-period");
  if (!host) return null;
  if (bar && bar.parentElement !== host) {
    bar.remove();
    bar = null;
  }
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "period-bar";
    bar.className = "period-bar";
    host.appendChild(bar);
  }
  bar.hidden = false;
  bar.setAttribute("aria-label", "表示期間の設定");
  return bar;
}

function ensureStatusBar() {
  let bar = document.getElementById("explore-status");
  if (bar) return bar;
  const main = document.getElementById("main");
  if (!main) return null;
  bar = document.createElement("div");
  bar.id = "explore-status";
  bar.className = "explore-status";
  const hero = main.querySelector(".hero");
  if (hero && hero.nextSibling) main.insertBefore(bar, hero.nextSibling);
  else main.prepend(bar);
  return bar;
}

function lastN(dims, n) {
  const months = monthsOf(dims);
  const slice = months.slice(-n);
  return { from: slice[0], to: slice[slice.length - 1] };
}

function renderPeriodBar(dims) {
  const bar = ensurePeriodBar();
  if (!bar) return;
  const f = getFilters();
  const months = monthsOf(dims);
  bar.innerHTML = `
    <div class="period-bar-main">
      <div class="period-bar-row">
        <select data-role="from" aria-label="開始月">${optionList(months, f.from)}</select>
        <span class="period-bar-sep">〜</span>
        <select data-role="to" aria-label="終了月">${optionList(months, f.to)}</select>
      </div>
    </div>
    <div class="period-bar-presets" role="group" aria-label="期間プリセット">
      <button type="button" data-preset="1">直近1か月</button>
      <button type="button" data-preset="3">直近3か月</button>
      <button type="button" data-preset="6">直近6か月</button>
      <button type="button" data-preset="12">直近12か月</button>
      <button type="button" data-preset="all">全期間</button>
    </div>`;
  markPeriodPreset(bar, dims);
  bar.querySelector('[data-role="from"]').addEventListener("change", (e) => {
    setFilters({ from: e.target.value });
    flashResults();
  });
  bar.querySelector('[data-role="to"]').addEventListener("change", (e) => {
    setFilters({ to: e.target.value });
    flashResults();
  });
  bar.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = btn.getAttribute("data-preset");
      const { min, max } = periodBounds(dims);
      if (p === "all") setFilters({ from: min, to: max });
      else if (p === "1") setFilters({ from: max, to: max });
      else setFilters(lastN(dims, Number(p)));
      flashResults();
    });
  });
}

function markPeriodPreset(bar, dims) {
  const f = getFilters();
  const { min, max } = periodBounds(dims);
  bar.querySelectorAll("[data-preset]").forEach((btn) => {
    const p = btn.getAttribute("data-preset");
    const target = p === "all" ? { from: min, to: max } : p === "1" ? { from: max, to: max } : lastN(dims, Number(p));
    const on = f.from === target.from && f.to === target.to;
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  });
}

function syncPeriodBar(dims) {
  const bar = document.getElementById("period-bar");
  if (!bar || bar.hidden) return;
  const f = getFilters();
  markPeriodPreset(bar, dims);
  const cur = bar.querySelector("#period-bar-current");
  if (cur) cur.textContent = formatPeriodLabel(f.from, f.to);
  const from = bar.querySelector('[data-role="from"]');
  const to = bar.querySelector('[data-role="to"]');
  if (from && f.from && from.value !== f.from) from.value = f.from;
  if (to && f.to && to.value !== f.to) to.value = f.to;
}

function updateApplyButton(root) {
  const btn = root?.querySelector('[data-role="apply"]');
  const hint = root?.querySelector('[data-role="apply-hint"]');
  if (!btn) return;
  btn.disabled = !dirty;
  if (hint) hint.hidden = !dirty;
}

function readDraftFromRoot(root) {
  if (!root || !draft) return;
  root.querySelectorAll("input[data-filter]").forEach((input) => {
    /* filled below */
  });
  ["axis", "dept", "clinic", "dist"].forEach((name) => {
    draft[name] = [...root.querySelectorAll(`input[data-filter="${name}"]:checked`)].map((i) => i.value);
  });
  const visit = root.querySelector('input[name="visitType"]:checked');
  if (visit) draft.visitType = visit.value;
  const cmp = root.querySelector('[data-role="compare"]');
  if (cmp) draft.compare = cmp.checked;
  const fromB = root.querySelector('[data-role="fromB"]');
  const toB = root.querySelector('[data-role="toB"]');
  if (fromB) draft.fromB = fromB.value;
  if (toB) draft.toB = toB.value;
}

function markDraftDirty(root) {
  readDraftFromRoot(root);
  dirty = !sameNP(draft, getFilters());
  root.querySelectorAll("input[data-filter]").forEach((input) => {
    input.closest(".sb-chip")?.classList.toggle("is-on", input.checked);
  });
  root.querySelectorAll('input[name="visitType"]').forEach((input) => {
    input.closest(".sb-chip")?.classList.toggle("is-on", input.checked);
  });
  updateApplyButton(root);
}

function fillRoot(dims, params) {
  const root = document.getElementById("sb-filters-root");
  const assume = document.getElementById("sb-assumptions");
  if (!root) return;
  dimsRef = dims;
  draft = cloneFilters(getFilters());
  dirty = false;
  const f = draft;
  const a = getAssumptions();
  const months = monthsOf(dims);
  const depts = dims.dept_order || [];
  const dists = dims.dist_order || [];
  const distLabels = dims.dist_labels || {};
  const clinics = dims.clinic_order || [];

  syncSidebarPeriod();

  root.innerHTML = "";
  root.appendChild(
    el(`<div class="sb-filter-block">
      <p class="sb-filter-label">区分</p>
      <div class="sb-chip-row">${chipGroup("axis", dims.axes || ["隣の2院", "それ以外", "不明"], f.axis, AXIS_LABEL)}</div>
    </div>`)
  );
  root.appendChild(
    el(`<div class="sb-filter-block">
      <p class="sb-filter-label">診療科</p>
      <div class="sb-chip-row sb-chip-row-wrap">${chipGroup("dept", depts, f.dept)}</div>
    </div>`)
  );
  const clinicOpts = clinics
    .map((id) => {
      const name = dims.clinics?.[id]?.name || id;
      const on = f.clinic.includes(id);
      return `<label class="sb-check"><input type="checkbox" data-filter="clinic" value="${escapeAttr(id)}"${on ? " checked" : ""}/><span>${escapeHtml(name)}</span></label>`;
    })
    .join("");
  root.appendChild(
    el(`<div class="sb-filter-block">
      <p class="sb-filter-label">クリニック</p>
      <input type="search" data-role="clinic-search" placeholder="名称で検索" aria-label="クリニックを検索"/>
      <div class="sb-clinic-list">${clinicOpts}</div>
    </div>`)
  );
  root.appendChild(
    el(`<div class="sb-filter-block">
      <p class="sb-filter-label">距離帯</p>
      <div class="sb-chip-row">${chipGroup("dist", dists, f.dist, distLabels)}</div>
    </div>`)
  );
  root.appendChild(
    el(`<div class="sb-filter-block">
      <p class="sb-filter-label">初回 / 再来</p>
      <div class="sb-radio-row">
        ${["all", "初回", "再来"]
          .map((v) => {
            const lab = v === "all" ? "全て" : v;
            return `<label class="sb-chip${f.visitType === v ? " is-on" : ""}"><input type="radio" name="visitType" value="${v}"${f.visitType === v ? " checked" : ""}/>${lab}</label>`;
          })
          .join("")}
      </div>
    </div>`)
  );
  root.appendChild(
    el(`<div class="sb-filter-block sb-compare-block">
      <label class="sb-toggle"><input type="checkbox" data-role="compare"${f.compare ? " checked" : ""}/>比較する</label>
      <div class="sb-filter-row" data-role="compare-range"${f.compare ? "" : " hidden"}>
        <select data-role="fromB" aria-label="比較開始月">${optionList(months, f.fromB || months[0])}</select>
        <span>〜</span>
        <select data-role="toB" aria-label="比較終了月">${optionList(months, f.toB || months[Math.max(0, months.length - 4)])}</select>
      </div>
    </div>`)
  );
  root.appendChild(
    el(`<div class="sb-apply-block">
      <p class="sb-apply-hint" data-role="apply-hint" hidden>未反映の変更があります</p>
      <button type="button" class="sb-apply" data-role="apply" disabled>この条件で表示</button>
      <button type="button" class="sb-reset" data-role="reset">リセット</button>
    </div>`)
  );

  if (assume) {
    assume.innerHTML = `<p class="sb-heading">前提値</p>
      <label class="sb-field">目標枚数 / 月
        <input type="number" min="1" step="50" data-assume="targetMonthly" value="${a.targetMonthly}"/>
      </label>
      <p class="caption">目標枚数を変えると、データ探索と Phase 3 のスライダーの数字が変わります。</p>
      <label class="sb-field">現状の直近月数
        <input type="number" min="1" max="6" step="1" data-assume="recentMonths" value="${a.recentMonths}"/>
      </label>
      <label class="sb-field">1受診あたり粗利（円）
        <input type="number" min="0" step="100" data-assume="marginYen" value="${a.marginYen}"/>
      </label>
      <p class="caption">Phase 4 の損失額の計算に使います。</p>
      <button type="button" class="sb-reset" data-role="reset-assume">既定に戻す</button>`;
  }

  ensureStatusBar();
  renderPeriodBar(dims);
  bind(root, assume, dims, params);
  renderStatus(dims);
  updateApplyButton(root);
}

function syncSidebarForm(root, f) {
  if (!root) return;
  const setVal = (sel, v) => {
    const node = root.querySelector(sel);
    if (node && v && node.value !== v) node.value = v;
  };
  setVal('[data-role="fromB"]', f.fromB);
  setVal('[data-role="toB"]', f.toB);
  const cmp = root.querySelector('[data-role="compare"]');
  const range = root.querySelector('[data-role="compare-range"]');
  if (cmp) cmp.checked = !!f.compare;
  if (range) range.hidden = !f.compare;
  root.querySelectorAll("input[data-filter]").forEach((input) => {
    const name = input.getAttribute("data-filter");
    const selected = f[name] || [];
    input.checked = selected.includes(input.value);
    input.closest(".sb-chip")?.classList.toggle("is-on", input.checked);
  });
  root.querySelectorAll('input[name="visitType"]').forEach((input) => {
    input.checked = input.value === f.visitType;
    input.closest(".sb-chip")?.classList.toggle("is-on", input.checked);
  });
}

function syncForm(dims) {
  const root = document.getElementById("sb-filters-root");
  const assume = document.getElementById("sb-assumptions");
  const f = getFilters();
  if (!dirty || !sameNP(f, draft)) {
    draft = cloneFilters(f);
    dirty = false;
    syncSidebarForm(root, draft);
  } else if (draft) {
    draft.from = f.from;
    draft.to = f.to;
  }
  syncPeriodBar(dims);
  syncSidebarPeriod();
  if (assume) {
    const a = getAssumptions();
    assume.querySelectorAll("[data-assume]").forEach((input) => {
      const key = input.getAttribute("data-assume");
      if (document.activeElement !== input) input.value = a[key];
    });
  }
  renderStatus(dims);
  updateApplyButton(root);
}

function bind(root, assume, dims, params) {
  root.querySelectorAll("input[data-filter]").forEach((input) => {
    input.addEventListener("change", () => markDraftDirty(root));
  });
  root.querySelectorAll('input[name="visitType"]').forEach((input) => {
    input.addEventListener("change", () => markDraftDirty(root));
  });
  const search = root.querySelector('[data-role="clinic-search"]');
  if (search) {
    search.addEventListener("input", () => {
      const q = search.value.trim();
      root.querySelectorAll(".sb-clinic-list .sb-check").forEach((lab) => {
        lab.hidden = q && !lab.textContent.includes(q);
      });
    });
  }
  const cmp = root.querySelector('[data-role="compare"]');
  const range = root.querySelector('[data-role="compare-range"]');
  cmp.addEventListener("change", () => {
    range.hidden = !cmp.checked;
    markDraftDirty(root);
  });
  root.querySelector('[data-role="fromB"]').addEventListener("change", () => markDraftDirty(root));
  root.querySelector('[data-role="toB"]').addEventListener("change", () => markDraftDirty(root));

  root.querySelector('[data-role="apply"]').addEventListener("click", () => {
    readDraftFromRoot(root);
    dirty = false;
    setFilters(nonPeriod(draft));
    flashResults();
  });
  root.querySelector('[data-role="reset"]').addEventListener("click", () => {
    const { max } = periodBounds(dims);
    dirty = false;
    resetFilters(defaultPeriod(max));
    flashResults();
  });
  if (assume) {
    assume.querySelectorAll("[data-assume]").forEach((input) => {
      input.addEventListener("change", () => {
        const key = input.getAttribute("data-assume");
        setAssumptions({ [key]: Number(input.value) });
      });
    });
    assume.querySelector('[data-role="reset-assume"]').addEventListener("click", () => {
      resetAssumptions({
        targetMonthly: params.target_monthly,
        recentMonths: params.recent_months,
        marginYen: params.gross_margin_yen,
      });
    });
  }
}

function chipLabel(key, value, dims) {
  if (key === "axis") return AXIS_LABEL[value] || value;
  if (key === "dept") return value;
  if (key === "dist") return dims.dist_labels?.[value] || value;
  if (key === "clinic") return dims.clinics?.[value]?.name || value;
  if (key === "visitType") return value;
  if (key === "period") return formatPeriodLabel(value.from, value.to);
  if (key === "compare") return `比較 ${value.fromB}〜${value.toB}`;
  return String(value);
}

function renderStatus(dims) {
  const bar = ensureStatusBar();
  if (!bar) return;
  const f = getFilters();
  const { max } = periodBounds(dims);
  const chips = [];
  if (f.from && f.to && !isDefaultPeriod(f, max)) {
    chips.push({ key: "period", label: chipLabel("period", f, dims) });
  }
  (f.axis || []).forEach((v) => chips.push({ key: "axis", value: v, label: chipLabel("axis", v, dims) }));
  (f.dept || []).forEach((v) => chips.push({ key: "dept", value: v, label: chipLabel("dept", v, dims) }));
  (f.clinic || []).forEach((v) => chips.push({ key: "clinic", value: v, label: chipLabel("clinic", v, dims) }));
  (f.dist || []).forEach((v) => chips.push({ key: "dist", value: v, label: chipLabel("dist", v, dims) }));
  if (f.visitType && f.visitType !== "all") {
    chips.push({ key: "visitType", value: f.visitType, label: chipLabel("visitType", f.visitType, dims) });
  }
  if (f.compare) chips.push({ key: "compare", label: chipLabel("compare", f, dims) });

  const mode = document.body.getAttribute("data-period");
  const mapPage = document.querySelector("[data-map]");
  let note = "";
  const cyoPage = /(?:^|\/)cyo\.html$/.test(location.pathname);
  if (cyoPage) {
    note = `<p class="explore-model-note">このページは CYO に含まれる調剤をすべて集計しています。左の絞り込みは反映されません。</p>`;
  } else if (mode === "full" || mapPage) {
    note = mapPage
      ? `<p class="explore-model-note">このページは全期間で集計しています。円の大きさは全期間の処方箋枚数です。クリニック・診療科の指定は地図の強調に反映されます。</p>`
      : `<p class="explore-model-note">このページは全期間（2024年9月〜2026年7月）で集計しています。期間の絞り込みは<a href="explore.html">データ探索</a>・処方箋の流れで使えます。</p>`;
  }
  const chipHtml = chips
    .map(
      (c) =>
        `<button type="button" class="explore-chip" data-chip-key="${escapeAttr(c.key)}" data-chip-value="${escapeAttr(c.value || "")}">${escapeHtml(c.label)} <span aria-hidden="true">×</span></button>`
    )
    .join("");
  bar.innerHTML = `${note}<div class="explore-chip-row">${chipHtml}</div>`;
  bar.querySelectorAll(".explore-chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-chip-key");
      const value = btn.getAttribute("data-chip-value");
      dirty = false;
      if (key === "period") {
        setFilters(defaultPeriod(max));
      } else if (key === "compare") {
        setFilters({ compare: false });
      } else if (key === "visitType") {
        setFilters({ visitType: "all" });
      } else {
        const cur = getFilters()[key] || [];
        setFilters({ [key]: cur.filter((x) => x !== value) });
      }
      flashResults();
    });
  });
}

async function boot() {
  if (!document.getElementById("sb-filters-root")) return;
  try {
    const data = await loadExploreData();
    hydrate({ dims: data.dims, params: data.params });
    fillRoot(data.dims, data.params);
    subscribe(() => syncForm(data.dims));
  } catch (err) {
    const root = document.getElementById("sb-filters-root");
    if (root) root.innerHTML = `<p class="sb-filter-error">集計データを読めませんでした。</p>`;
    console.error(err);
  }
}

boot();
