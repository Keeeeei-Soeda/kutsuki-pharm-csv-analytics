"""分析レポート用の HTML レンダラ（単一ファイル・印刷対応）。"""

from __future__ import annotations

import base64
import html
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Iterable, Iterator, List, Optional, Sequence, Union

from src.viz.color_tokens import GATE_BASE, GATE_LIGHT, NEAR, NONGATE_BASE, NONGATE_LIGHT, STORE
from src.viz.explore_assets import MODEL_FIGURES, chart_markup, explore_script_tags
from src.viz.sidebar import (
    FONTS_LINK,
    PERIOD_LABEL,
    headline_for,
    key_for_phase,
    render_sidebar,
    sidebar_css,
    sidebar_js,
)

FOOTER_NOTE = "自店のデータにもとづく分析です。地域全体の数字ではありません。"
KPI_TONES = ("good", "bad", "neutral", "caution", "chance")
TAKEAWAY_TONES = {
    "good": "良い",
    "caution": "注意",
    "bad": "危ない",
    "chance": "チャンス",
}

PathLike = Union[str, Path]


CSS = """
:root {
  --bg: #f3f1eb;
  --surface: #fffcf7;
  --ink: #1c2430;
  --muted: #5c6675;
  --line: #d9d2c5;
  --accent: __NEAR__;
  --accent-2: __GATE_BASE__;
  --gate-base: __GATE_BASE__;
  --gate: __GATE_LIGHT__;
  --nongate-base: __NONGATE_BASE__;
  --nongate: __NONGATE_LIGHT__;
  --store: __STORE__;
  --near: __NEAR__;
  --ok: #2f7d4a;
  --warn: #a15c12;
  --shadow: 0 10px 30px rgba(28, 36, 48, 0.08);
  --radius: 18px;
  --mono: "IBM Plex Mono", "SFMono-Regular", Menlo, Consolas, monospace;
  --sans: "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Segoe UI", sans-serif;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0;
  font-family: var(--sans);
  color: var(--ink);
  background:
    radial-gradient(1200px 600px at 10% -10%, #e7f2f1 0%, transparent 55%),
    radial-gradient(900px 500px at 100% 0%, #f8e8dc 0%, transparent 50%),
    var(--bg);
  line-height: 1.65;
}
a { color: var(--accent); }
.wrap { max-width: 1120px; margin: 0 auto; padding: 32px 20px 80px; }
.hero {
  background: linear-gradient(135deg, #103a3a 0%, __STORE__ 55%, __NONGATE_BASE__ 100%);
  color: #f7fffe;
  border-radius: 28px;
  padding: 36px 36px 28px;
  box-shadow: var(--shadow);
  position: relative;
  overflow: hidden;
}
.hero::after {
  content: "";
  position: absolute;
  right: -80px; top: -80px;
  width: 260px; height: 260px;
  border-radius: 50%;
  background: rgba(255,255,255,0.08);
}
.hero .eyebrow {
  letter-spacing: 0.14em;
  text-transform: uppercase;
  font-size: 12px;
  opacity: 0.8;
  margin-bottom: 10px;
}
.hero h1 {
  margin: 0 0 10px;
  font-size: clamp(28px, 4vw, 40px);
  line-height: 1.2;
  font-weight: 700;
}
.hero p { margin: 0; max-width: 48rem; opacity: 0.92; }
.meta {
  display: flex; flex-wrap: wrap; gap: 10px;
  margin-top: 18px;
}
.chip {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(255,255,255,0.14);
  font-size: 12px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(12, 1fr);
  gap: 16px;
  margin-top: 22px;
}
.card {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: 18px 18px 16px;
  box-shadow: var(--shadow);
}
.span-3 { grid-column: span 3; }
.span-4 { grid-column: span 4; }
.span-6 { grid-column: span 6; }
.span-8 { grid-column: span 8; }
.span-12 { grid-column: span 12; }
@media (max-width: 900px) {
  .span-3, .span-4, .span-6, .span-8 { grid-column: span 12; }
}
.kpi .label { color: var(--muted); font-size: 12px; letter-spacing: 0.04em; }
.kpi .value {
  font-size: 28px; font-weight: 700; margin-top: 6px;
  font-variant-numeric: tabular-nums;
}
.kpi .sub { color: var(--muted); font-size: 12px; margin-top: 4px; }
h2 {
  margin: 36px 0 12px;
  font-size: 22px;
  border-left: 4px solid var(--accent);
  padding-left: 12px;
}
h3 { margin: 18px 0 8px; font-size: 16px; }
.section-note {
  color: var(--muted);
  font-size: 13px;
  margin: 0 0 14px;
}
.figure {
  margin: 8px 0 4px;
  border-radius: 14px;
  overflow: hidden;
  border: 1px solid var(--line);
  background: #fff;
}
.figure img { display: block; width: 100%; height: auto; }
.caption {
  color: var(--muted);
  font-size: 12px;
  margin: 6px 0 0;
}
.fig-explain {
  margin: 8px 0 18px;
  padding: 12px 14px;
  border-radius: 12px;
  background: #fff;
  border: 1px solid var(--line);
  border-left: 4px solid var(--accent);
  font-size: 13px;
  color: var(--ink);
  line-height: 1.7;
}
.fig-explain strong {
  display: block;
  font-size: 12px;
  letter-spacing: 0.04em;
  color: var(--accent);
  margin-bottom: 4px;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  background: #fff;
  border-radius: 12px;
  overflow: hidden;
}
th, td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
  text-align: left;
  vertical-align: top;
}
th {
  background: #efeae1;
  font-weight: 600;
  white-space: nowrap;
}
tr:last-child td { border-bottom: none; }
.num { text-align: right; font-variant-numeric: tabular-nums; font-family: var(--mono); font-size: 12px; }
.callout {
  border-radius: 14px;
  padding: 14px 16px;
  border: 1px solid var(--line);
  background: #fff;
}
.callout.ok { border-color: #b9d8c4; background: #f2faf5; }
.callout.warn { border-color: #e6d0a8; background: #fff8ec; }
.callout ul { margin: 8px 0 0; padding-left: 1.2rem; }
.toc a {
  display: inline-block;
  margin: 0 10px 8px 0;
  padding: 6px 10px;
  border-radius: 999px;
  background: #fff;
  border: 1px solid var(--line);
  text-decoration: none;
  font-size: 12px;
  color: var(--ink);
}
.footer {
  margin-top: 40px;
  color: var(--muted);
  font-size: 12px;
  border-top: 1px solid var(--line);
  padding-top: 16px;
}
.tag-gate { color: var(--gate); font-weight: 700; }
.tag-nongate { color: var(--nongate); font-weight: 700; }
iframe.map {
  width: 100%;
  height: 520px;
  border: 0;
  border-radius: 14px;
}
@media print {
  body { background: #fff; }
  .hero { break-inside: avoid; }
  .card, .figure { box-shadow: none; }
  .phase-nav { display: none !important; }
  .chart-canvas, .chart-save { display: none !important; }
  .chart-print-fallback { display: block !important; }
}
.chart-wrap { margin: 8px 0 18px; }
.chart-canvas { width: 100%; min-height: 320px; background: #fff; border: 1px solid var(--line); border-radius: 12px; }
.chart-save, .chart-toolbar button {
  margin: 0 0 8px;
  background: #fff;
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 6px 10px;
  font-size: 12px;
  cursor: pointer;
}
.has-js .chart-print-fallback { display: none; }
.model-badge {
  display: inline-block;
  margin: 8px 8px 0;
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--line);
  color: var(--muted);
  font-size: 11px;
}
.explore-status { margin: 12px 0 0; }
.explore-chip-row { display: flex; flex-wrap: wrap; gap: 6px; }
.explore-chip {
  border: 1px solid var(--line);
  background: #fff;
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
}
.explore-model-note { color: var(--muted); font-size: 13px; margin: 0 0 8px; }
.sim-sliders { display: grid; gap: 12px; margin: 12px 0 4px; text-align: left; }
.sim-row {
  display: grid;
  grid-template-columns: minmax(9.5rem, 11rem) 1fr 3.25rem;
  align-items: center;
  gap: 12px;
  text-align: left;
}
.sim-label { font-size: 13px; color: var(--ink); line-height: 1.3; }
.sim-val { font-size: 13px; font-weight: 700; color: var(--ink); text-align: right; font-variant-numeric: tabular-nums; }
.sim-row input[type="range"] {
  width: 100%;
  margin: 0;
  accent-color: var(--accent);
}
.sim-out { margin-top: 18px; text-align: left; }
.sim-reach { margin: 0; display: flex; align-items: baseline; gap: 6px; justify-content: flex-start; }
.sim-reach-num { font-size: 2rem; font-weight: 800; color: var(--ink); letter-spacing: -.02em; }
.sim-reach-unit { font-size: 1rem; color: var(--muted); font-weight: 700; }
.sim-reach-cap { margin: 2px 0 14px; color: var(--muted); font-size: 13px; }
.sim-progress { max-width: 420px; }
.sim-progress-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  margin-bottom: 6px;
}
.sim-progress-label { font-size: 13px; color: var(--muted); }
.sim-progress-pct { font-size: 1.25rem; font-weight: 800; color: var(--ink); font-variant-numeric: tabular-nums; }
.sim-progress-track {
  position: relative;
  height: 14px;
  border-radius: 999px;
  background: var(--line-soft, #f3ebe4);
  overflow: hidden;
}
.sim-progress-fill {
  height: 100%;
  width: 0;
  border-radius: 999px;
  background: var(--accent);
  transition: width .2s ease;
}
.sim-progress-fill.is-ok { background: var(--ok); }
.sim-progress-goal {
  position: absolute;
  top: 0;
  bottom: 0;
  right: 0;
  width: 2px;
  background: var(--ink);
  opacity: .35;
}
#sim-need { color: var(--muted); font-size: 14px; margin: 10px 0 0; text-align: left; }
@media (max-width: 560px) {
  .sim-row { grid-template-columns: 1fr auto; grid-template-areas: "label val" "range range"; gap: 6px 10px; }
  .sim-label { grid-area: label; }
  .sim-val { grid-area: val; }
  .sim-row input[type="range"] { grid-area: range; }
}
.toolbar-row { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 8px; }
.toolbar-row button { border: 1px solid var(--line); background: #fff; border-radius: 8px; padding: 6px 10px; font-size: 12px; cursor: pointer; }
#explore-kpis { margin-top: 16px; }
#explore-suppress-note { color: var(--muted); font-size: 12px; }
@media (max-width: 899px) {
  .chart-canvas { min-height: 280px; }
  body { overflow-x: hidden; }
}

"""
CSS = (
    CSS.replace("__GATE_BASE__", GATE_BASE)
    .replace("__GATE_LIGHT__", GATE_LIGHT)
    .replace("__NONGATE_BASE__", NONGATE_BASE)
    .replace("__NONGATE_LIGHT__", NONGATE_LIGHT)
    .replace("__NEAR__", NEAR)
    .replace("__STORE__", STORE)
)


def _esc(text: object) -> str:
    return html.escape("" if text is None else str(text))


def img_to_data_uri(path: PathLike) -> str:
    p = Path(path)
    raw = p.read_bytes()
    b64 = base64.b64encode(raw).decode("ascii")
    suffix = p.suffix.lower().lstrip(".")
    mime = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "svg": "image/svg+xml"}.get(
        suffix, "application/octet-stream"
    )
    return f"data:{mime};base64,{b64}"


class HtmlReport:
    def __init__(
        self,
        title: str,
        subtitle: str = "",
        pharmacy: str = "",
        period: str = "",
        eyebrow: str = "DataBank Analytics",
        active_phase: Optional[int] = None,
        nav_key: Optional[str] = None,
        page_kind: Optional[str] = None,
        period_mode: Optional[str] = None,
        data_chip: Optional[str] = None,
    ):
        self.title = title
        self.subtitle = subtitle
        self.pharmacy = pharmacy
        self.period = period
        self.eyebrow = eyebrow
        self.active_phase = active_phase
        self.nav_key = nav_key
        self.page_kind = page_kind
        # linked=期間バー連動 / full=全期間（期間バーなし）
        self.period_mode = period_mode
        self.data_chip = "データ：2026-07-31まで" if data_chip is None else data_chip
        self.kpis: List[dict] = []
        self._takeaway_html = ""
        self.toc: List[tuple] = []
        self.blocks: List[str] = []
        self._expert_depth = 0

    def add_kpi(
        self,
        label: str,
        value: str,
        sub: str = "",
        compare: str = "",
        tone: str = "neutral",
    ) -> None:
        """KPI カード。``compare`` は比較対象の文、``tone`` は良し悪しの向き（good/bad/neutral）。"""
        if tone not in KPI_TONES:
            raise ValueError(f"tone は {KPI_TONES} のいずれか: {tone}")
        self.kpis.append({"label": label, "value": value, "sub": sub, "compare": compare, "tone": tone})

    def add_toc(self, anchor: str, label: str) -> None:
        self.toc.append((anchor, label))

    def add_html(self, chunk: str) -> None:
        self.blocks.append(chunk)

    def section(self, anchor: str, title: str, note: str = "") -> None:
        note_html = f'<p class="section-note">{_esc(note)}</p>' if note else ""
        if self._expert_depth:
            # 折りたたみの中の見出しは目次に出さない（閉じた中へは飛べないため）
            self.blocks.append(f"<h3>{_esc(title)}</h3>{note_html}")
            return
        self.add_toc(anchor, title)
        self.blocks.append(f'<h2 id="{_esc(anchor)}">{_esc(title)}</h2>{note_html}')

    def takeaway(
        self,
        finding: str,
        judgment: str,
        action: str,
        measure: str = "",
        link: str = "",
        tone: str = "caution",
    ) -> None:
        """ページ冒頭の結論ボックス（5行型）。KPIより上に出す。"""
        if tone not in TAKEAWAY_TONES:
            tone = "caution"
        label = TAKEAWAY_TONES[tone]
        judgment_text = judgment if judgment.startswith(tuple(TAKEAWAY_TONES.values())) else f"{label}。{judgment}"
        parts = [
            ("わかったこと", _esc(finding), ""),
            ("判断", _esc(judgment_text), f" tone-{tone}"),
            ("今月やること", _esc(action).replace("\n", "<br>"), " tk-action"),
        ]
        if measure:
            parts.append(("効いたかの見方", _esc(measure), ""))
        if link:
            href = _esc(link)
            link_html = f'<a href="{href}">根拠の表・図</a>'
            parts.append(("くわしくは", link_html, " tk-link"))
        body = "".join(
            f'<div class="tk-row{extra}"><dt>{_esc(head)}</dt><dd>{text}</dd></div>'
            for head, text, extra in parts
        )
        # U-4: 初期は閉じ、「結果を見る」＋トーンチップだけ見せる
        summary = (
            f'<summary class="tk-summary">'
            f'<span class="tk-summary-label">結果を見る</span>'
            f'<span class="tk-tone-chip tone-{_esc(tone)}">{_esc(label)}</span>'
            f"</summary>"
        )
        self._takeaway_html = (
            f'<details class="takeaway" aria-label="このページのまとめ">'
            f"{summary}<div class=\"tk-body\"><dl>{body}</dl></div></details>"
        )

    @contextmanager
    def expert_details(
        self, summary: str = "専門家向けの詳細（手法・統計量・前提）", anchor: str = "expert"
    ) -> Iterator[None]:
        """手法・統計量・前提・限界を入れる折りたたみ（初期状態は閉じる）。"""
        if anchor and not self._expert_depth:
            self.section(anchor, "専門家向けの詳細")
        start = len(self.blocks)
        self._expert_depth += 1
        try:
            yield
        finally:
            self._expert_depth -= 1
            inner = "".join(self.blocks[start:])
            del self.blocks[start:]
            self.blocks.append(
                f'<details class="expert"><summary>{_esc(summary)}</summary>'
                f'<div class="expert-body">{inner}</div></details>'
            )

    def callout(self, title: str, items: Sequence[str], kind: str = "ok") -> None:
        lis = "".join(f"<li>{_esc(x)}</li>" for x in items)
        self.blocks.append(
            f'<div class="callout { _esc(kind) }"><strong>{_esc(title)}</strong><ul>{lis}</ul></div>'
        )

    def paragraph(self, text: str) -> None:
        self.blocks.append(f"<p>{_esc(text)}</p>")

    def markdownish(self, text: str) -> None:
        """極簡易: 段落をそのまま。"""
        self.blocks.append(f"<p>{_esc(text)}</p>")

    def figure(
        self,
        image_path: PathLike,
        caption: str = "",
        embed: bool = True,
        explain: str = "",
        point: str = "",
    ) -> None:
        """図を埋め込む。``point`` は図の上に出す「この図で言いたいこと」の1文。"""
        from src.viz.figure_explains import FIGURE_EXPLAINS

        p = Path(image_path)
        if not p.exists():
            self.blocks.append(f'<p class="caption">（図なし: {_esc(p.name)}）</p>')
            return
        if point:
            self.blocks.append(f'<p class="fig-point">{_esc(point)}</p>')
        src = img_to_data_uri(p) if embed else str(p)
        cap = f'<p class="caption">{_esc(caption)}</p>' if caption else ""
        text = explain or FIGURE_EXPLAINS.get(p.name, "")
        exp = ""
        if text:
            exp = (
                f'<div class="fig-explain" data-fig="{_esc(p.name)}"><strong>この図の読み方</strong>'
                f"{_esc(text)}</div>"
            )
        badge = ""
        if p.name in MODEL_FIGURES:
            badge = '<span class="model-badge">全期間・全患者で推定</span>'
        self.blocks.append(
            f'<div class="figure">{badge}<img src="{src}" alt="{_esc(caption or p.name)}"/></div>{cap}{exp}'
        )

    def chart(
        self,
        chart_id: str,
        kind: str,
        options: Optional[dict] = None,
        *,
        point: str = "",
        explain: str = "",
        fallback: Optional[PathLike] = None,
        caption: str = "",
    ) -> None:
        """探索層の対話チャート。PNG は印刷・noscript 用に残す。"""
        if point:
            self.blocks.append(f'<p class="fig-point">{_esc(point)}</p>')
        fallback_html = ""
        if fallback:
            fp = Path(fallback)
            if fp.exists():
                src = img_to_data_uri(fp)
                fallback_html = (
                    f'<div class="figure chart-print-fallback">'
                    f'<img src="{src}" alt="{_esc(caption or fp.name)}"/></div>'
                    f'<noscript><div class="figure"><img src="{src}" alt="{_esc(caption or fp.name)}"/></div></noscript>'
                )
        self.blocks.append(chart_markup(chart_id, kind, options, fallback_html=fallback_html))
        if caption:
            self.blocks.append(f'<p class="caption">{_esc(caption)}</p>')
        if explain:
            self.blocks.append(
                f'<div class="fig-explain"><strong>この図の読み方</strong>{_esc(explain)}</div>'
            )

    def table(self, headers: Sequence[str], rows: Iterable[Sequence[object]], numeric_cols: Optional[Sequence[int]] = None) -> None:
        numeric_cols = set(numeric_cols or [])
        thead = "".join(
            f'<th class="num">{_esc(h)}</th>' if i in numeric_cols else f"<th>{_esc(h)}</th>"
            for i, h in enumerate(headers)
        )
        body = []
        for row in rows:
            tds = []
            for i, cell in enumerate(row):
                cls = ' class="num"' if i in numeric_cols else ""
                tds.append(f"<td{cls}>{_esc(cell)}</td>")
            body.append("<tr>" + "".join(tds) + "</tr>")
        self.blocks.append(
            f'<div class="card span-12 table-scroll" style="padding:0"><table><thead><tr>{thead}</tr></thead>'
            f"<tbody>{''.join(body)}</tbody></table></div>"
        )

    def folium_iframe(
        self, folium_html_path: PathLike, caption: str = "", rel_dir: str = "figures"
    ) -> None:
        p = Path(folium_html_path)
        if not p.exists():
            self.blocks.append(f'<p class="caption">（地図なし: {_esc(p.name)}）</p>')
            return
        # 単一ファイル化すると巨大になるので相対リンクで開く。
        # HTML は reports/ に出るため figures/ を前置する。
        rel = f"{rel_dir}/{p.name}" if rel_dir else p.name
        cap = f'<p class="caption">{_esc(caption)} <a href="{_esc(rel)}" target="_blank">別窓で開く</a></p>'
        self.blocks.append(
            f'<iframe class="map" src="{_esc(rel)}" title="{_esc(caption or "map")}"></iframe>{cap}'
        )

    def render(self) -> str:
        kpi_html = ""
        if self.kpis:
            cards = []
            span = 3 if len(self.kpis) >= 4 else (4 if len(self.kpis) == 3 else 6)
            for k in self.kpis:
                sub = f'<div class="sub">{_esc(k["sub"])}</div>' if k["sub"] else ""
                compare = f'<div class="compare">{_esc(k["compare"])}</div>' if k["compare"] else ""
                cards.append(
                    f'<div class="card span-{span} kpi tone-{k["tone"]}">'
                    f'<div class="label">{_esc(k["label"])}</div>'
                    f'<div class="value">{_esc(k["value"])}</div>'
                    f"{sub}{compare}</div>"
                )
            kpi_html = f'<div class="grid">{"".join(cards)}</div>'

        # ページ内目次はサイドバーに集約したので本文側には出さない

        chips = []
        if self.pharmacy:
            chips.append(f'<span class="chip">{_esc(self.pharmacy)}</span>')
        if self.period:
            chips.append(f'<span class="chip">{_esc(self.period)}</span>')
        if self.data_chip:
            chips.append(f'<span class="chip">{_esc(self.data_chip)}</span>')

        nav_key = self.nav_key or key_for_phase(self.active_phase)
        headline = headline_for(nav_key) or self.title
        doc_title = f"Phase {self.active_phase}｜{headline}" if self.active_phase and headline != self.title else headline
        sidebar = render_sidebar(
            nav_key,
            self.toc,
            breadcrumb=self.eyebrow,
            period=self.period or PERIOD_LABEL,
        )
        body_bits = []
        if self.page_kind == "explore":
            body_bits.append('data-explore="1"')
        if self.period_mode in ("linked", "full"):
            body_bits.append(f'data-period="{self.period_mode}"')
        elif self.page_kind == "explore":
            body_bits.append('data-period="linked"')
        body_attr = (" " + " ".join(body_bits)) if body_bits else ""
        extra_js = explore_script_tags(explore_page=self.page_kind == "explore")
        return f"""<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>{_esc(doc_title)}</title>
<style>{CSS}
{sidebar_css()}</style>
{FONTS_LINK}
</head>
<body{body_attr}>
{sidebar}
<main class="wrap" id="main">
  <header class="hero">
    <div class="eyebrow">{_esc(self.eyebrow)}</div>
    <h1>{_esc(headline)}</h1>
    <p>{_esc(self.subtitle)}</p>
    <div class="meta">{''.join(chips)}</div>
  </header>
  {self._takeaway_html}
  {kpi_html}
  {''.join(self.blocks)}
  <footer class="footer" id="notes">
    {_esc(FOOTER_NOTE)}
  </footer>
</main>
<script data-shell="sidebar">
{sidebar_js()}
</script>
{extra_js}
</body>
</html>
"""

    def save(self, path: PathLike) -> Path:
        out = Path(path)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(self.render(), encoding="utf-8")
        return out


FIG_EXPLAIN_CSS = """
.fig-explain {
  margin: 8px 0 18px;
  padding: 12px 14px;
  border-radius: 12px;
  background: #fff;
  border: 1px solid var(--line);
  border-left: 4px solid var(--accent);
  font-size: 13px;
  color: var(--ink);
  line-height: 1.7;
}
.fig-explain strong {
  display: block;
  font-size: 12px;
  letter-spacing: 0.04em;
  color: var(--accent);
  margin-bottom: 4px;
}
"""

# 既存 HTML 内の図の並び（再分析せず解説を差し込む用）
PHASE_FIGURE_ORDER = {
    1: [
        "phase1_monthly_gate.png",
        "phase1_abc_pareto.png",
        "phase1_timeseries.png",
        "phase1_exogenous.png",
        "phase1_portfolio.png",
    ],
    2: [
        "phase2_clinic_catchments.png",
        "phase2_district_clinic_heatmap.png",
        "phase2_district_clinic_nongate.png",
        "phase2_mesh_visit_rate.png",
        "phase2_competitor_pressure.png",
        "phase2_clinic_betweenness.png",
    ],
    3: [
        "phase3_visitrate_glm.png",
        "phase3_mesh_glm.png",
        "phase3_clinic_clogit.png",
        "phase3_huff.png",
        "phase3_growth_sim.png",
    ],
    4: [
        "phase4_cohort_all.png",
        "phase4_cohort_gate.png",
        "phase4_cohort_nongate.png",
        "phase4_retention90.png",
        "phase4_intervals.png",
        "phase4_ltv.png",
        "phase4_multilevel.png",
        "phase4_clusters.png",
    ],
    6: [
        "phase6_integrated_diagram.png",
        "phase6_forecast.png",
        "phase6_scenario_bands.png",
    ],
}


def inject_figure_explains(html_path: PathLike, phase: int) -> Path:
    """既存レポートの各 .figure の直後に解説を挿入する。"""
    import re

    from src.viz.figure_explains import FIGURE_EXPLAINS

    path = Path(html_path)
    text = path.read_text(encoding="utf-8")
    if ".fig-explain {" not in text and "</style>" in text:
        text = text.replace("</style>", FIG_EXPLAIN_CSS + "\n</style>", 1)

    # 既存の解説を除去して差し替え
    text = re.sub(
        r'\s*<div class="fig-explain"[^>]*>.*?</div>',
        "",
        text,
        flags=re.DOTALL,
    )

    order = PHASE_FIGURE_ORDER.get(phase, [])
    idx = 0

    def _repl(match: re.Match) -> str:
        nonlocal idx
        block = match.group(0)
        # skip if next sibling already explain (shouldn't after strip)
        name = order[idx] if idx < len(order) else ""
        idx += 1
        explain = FIGURE_EXPLAINS.get(name, "")
        if not explain:
            return block
        return (
            block
            + f'\n<div class="fig-explain" data-fig="{_esc(name)}"><strong>この図の読み方</strong>'
            + _esc(explain)
            + "</div>"
        )

    text = re.sub(r'<div class="figure">.*?</div>', _repl, text, flags=re.DOTALL)
    path.write_text(text, encoding="utf-8")
    return path
