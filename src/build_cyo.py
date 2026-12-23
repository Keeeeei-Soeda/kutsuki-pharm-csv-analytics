"""CYO 変換CSVの集計ページ ``docs/cyo.html`` を生成する。

患者キーや個人の明細は出さない。人数が5人未満の区分はまとめる。
"""

from __future__ import annotations

import html
import shutil
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import pandas as pd

from src.axis import AXIS_OTHER, AXIS_TOP2, AXIS_UNKNOWN, TOP2_IDS
from src.cyo_match import clinic_core, day_key, normalize_clinic_name, same_clinic
from src.io import DOCS_DIR, PHARMACY_NAME, REPORTS_DIR, ROOT, ensure_dirs, read_csv
from src.viz.color_tokens import GATE_LIGHT, GREY, NEAR, NONGATE_LIGHT, STORE
from src.viz.html_report import HtmlReport

CYO_VIEWER_URL = "https://keeeeei-soeda.github.io/cyo-reader/docs/"
MIN_PATIENTS = 5
CYO_CSV = ROOT / "data" / "raw" / "cyo_dispensing.csv"

_CSS = f"""
<style>
.cyo-actions {{ display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 14px; }}
.cyo-actions a {{
  display: inline-flex; align-items: center; border: 1px solid var(--line);
  background: var(--surface, #fff); color: var(--ink); border-radius: 999px;
  padding: 6px 12px; font-size: 13px; font-weight: 700; text-decoration: none;
}}
.cyo-bars {{ padding: 14px 16px; }}
.cyo-bar {{
  display: grid; grid-template-columns: minmax(7.5rem, 14rem) 1fr auto;
  gap: 10px; align-items: center; margin: 7px 0; font-size: 13px;
}}
.cyo-bar-label {{ overflow-wrap: anywhere; }}
.cyo-bar-track {{ background: color-mix(in srgb, var(--line) 70%, transparent); border-radius: 999px; height: 10px; overflow: hidden; }}
.cyo-bar-fill {{ display: block; height: 100%; border-radius: 999px; background: {NONGATE_LIGHT}; }}
.cyo-bar-fill.gate {{ background: {GATE_LIGHT}; }}
.cyo-bar-fill.other {{ background: {NONGATE_LIGHT}; }}
.cyo-bar-fill.unknown {{ background: {GREY}; }}
.cyo-bar-fill.store {{ background: {STORE}; }}
.cyo-bar-fill.near {{ background: {NEAR}; }}
.cyo-bar-value {{ font-variant-numeric: tabular-nums; white-space: nowrap; }}
.cyo-legend {{ display: flex; flex-wrap: wrap; gap: 12px; margin: 0 0 10px; font-size: 12px; }}
.cyo-legend i {{ display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 4px; vertical-align: -1px; }}
@media (max-width: 640px) {{
  .cyo-bar {{ grid-template-columns: 1fr auto; }}
  .cyo-bar-track {{ grid-column: 1 / -1; grid-row: 2; }}
}}
</style>
"""


def _esc(value: object) -> str:
    return html.escape("" if value is None else str(value))


def _code(value: object, width: int) -> str:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return ""
    text = str(value).strip()
    if text.endswith(".0") and text[:-2].isdigit():
        text = text[:-2]
    if text.isdigit():
        return text.zfill(width)
    return text


def _load_cyo() -> Optional[pd.DataFrame]:
    if not CYO_CSV.exists():
        return None
    df = pd.read_csv(CYO_CSV, encoding="utf-8-sig", dtype=str, keep_default_na=False)
    df["処方年月日"] = pd.to_datetime(df["処方年月日"], errors="coerce")
    df["調剤年月日"] = pd.to_datetime(df["調剤年月日"], errors="coerce")
    df["処方元コード"] = df["処方元コード"].map(lambda v: _code(v, 7))
    df["医薬品コード"] = df["医薬品コード"].map(lambda v: _code(v, 9))
    df["調剤数量"] = pd.to_numeric(df["調剤数量"], errors="coerce")
    return df


def _short_dept(value: object) -> str:
    text = "" if value is None else str(value).strip()
    if not text or text == "nan":
        return "—"
    parts = [p for p in text.replace("・", "・").split("・") if p]
    if len(parts) <= 2:
        return "・".join(parts)
    return "・".join(parts[:2]) + " ほか"


def _month_label(value: object) -> str:
    text = str(value)
    if len(text) == 6 and text.isdigit():
        return f"{int(text[:4])}年{int(text[4:])}月"
    return text


def _age_band(birth: object, on: pd.Timestamp) -> str:
    text = _code(birth, 6)
    if len(text) < 6 or not text[:6].isdigit() or pd.isna(on):
        return "不明"
    year, month = int(text[:4]), int(text[4:6])
    age = on.year - year - (1 if on.month < month else 0)
    if age < 0:
        return "不明"
    if age < 20:
        return "20歳未満"
    if age >= 80:
        return "80歳以上"
    low = (age // 10) * 10
    return f"{low}代"


def _bars(rows: Sequence[Tuple[str, float, str, str]]) -> str:
    """(ラベル, 値, 表示, 色クラス) の横棒。"""
    if not rows:
        return '<p class="caption">表示できる集計がありません。</p>'
    peak = max(value for _, value, _, _ in rows) or 1
    items = []
    for label, value, shown, tone in rows:
        width = 0 if peak <= 0 else max(0.0, min(100.0, value / peak * 100))
        items.append(
            '<div class="cyo-bar">'
            f'<span class="cyo-bar-label">{_esc(label)}</span>'
            f'<span class="cyo-bar-track"><span class="cyo-bar-fill {_esc(tone)}" style="width:{width:.1f}%"></span></span>'
            f'<span class="cyo-bar-value">{_esc(shown)}</span>'
            "</div>"
        )
    return f'<div class="card span-12 cyo-bars">{"".join(items)}</div>'


def _fold_small(
    frame: pd.DataFrame,
    label_col: str,
    patient_col: str = "患者キー",
    count_col: str = "_visit",
) -> Tuple[pd.DataFrame, bool]:
    """人数が MIN_PATIENTS 未満の区分を「その他」にまとめる。"""
    grouped = (
        frame.groupby(label_col, dropna=False)
        .agg(patients=(patient_col, "nunique"), visits=(count_col, "nunique"))
        .reset_index()
        .sort_values(["visits", "patients"], ascending=False)
    )
    small = grouped["patients"] < MIN_PATIENTS
    if not bool(small.any()):
        grouped["suppressed"] = False
        return grouped, False
    kept = grouped.loc[~small].copy()
    kept["suppressed"] = False
    hidden = grouped.loc[small]
    subset = frame.loc[frame[label_col].isin(hidden[label_col])]
    other_patients = int(subset[patient_col].nunique())
    if other_patients < MIN_PATIENTS:
        return kept, True
    other = pd.DataFrame(
        [{
            label_col: f"その他（{len(hidden)}区分）",
            "patients": other_patients,
            "visits": int(subset[count_col].nunique()),
            "suppressed": True,
        }]
    )
    return pd.concat([kept, other], ignore_index=True), True


class ClinicIndex:
    def __init__(self, master: pd.DataFrame) -> None:
        self.entries: List[Tuple[str, str, str, str]] = []
        for _, row in master.iterrows():
            name = normalize_clinic_name(row.get("クリニック名"))
            if not name:
                continue
            self.entries.append((
                name,
                clinic_core(name),
                str(row.get("クリニックID") or ""),
                str(row.get("診療科") or ""),
            ))
        self._cache: Dict[str, Optional[Tuple[str, str, str]]] = {}

    def match(self, name: object) -> Optional[Tuple[str, str, str]]:
        key = normalize_clinic_name(name)
        if key in self._cache:
            return self._cache[key]
        exact = [(mid, mname, dept) for mname, _, mid, dept in self.entries if mname == key]
        hits = exact
        if not hits:
            hits = [(mid, mname, dept) for mname, _, mid, dept in self.entries if same_clinic(key, mname)]
        found = hits[0] if len({h[0] for h in hits}) == 1 else None
        self._cache[key] = found
        return found


def _prepare(cyo: pd.DataFrame, master: pd.DataFrame) -> pd.DataFrame:
    df = cyo.copy()
    df["_day"] = df["調剤年月日"].dt.normalize()
    df["_rxday"] = df["処方年月日"].dt.normalize()
    df["_clinic"] = df["処方元名"].map(lambda v: normalize_clinic_name(v) or "（名称なし）")
    df["_visit"] = df["患者キー"].astype(str) + "|" + df["処方元コード"].astype(str) + "|" + df["_day"].astype(str)
    df["_rx"] = (
        df["患者キー"].astype(str) + "|" + df["処方元コード"].astype(str) + "|"
        + df["調剤年月"].astype(str) + "|" + df["処方番号"].astype(str)
    )
    index = ClinicIndex(master)
    matched = df["_clinic"].map(index.match)
    df["_master_id"] = matched.map(lambda h: h[0] if h else "")
    df["_master_name"] = matched.map(lambda h: h[1] if h else "")
    df["_dept"] = matched.map(lambda h: h[2] if h else "")
    df["_axis"] = df["_master_id"].map(
        lambda mid: AXIS_TOP2 if mid in TOP2_IDS else (AXIS_OTHER if mid else AXIS_UNKNOWN)
    )
    return df


def _visits(df: pd.DataFrame) -> pd.DataFrame:
    return df.drop_duplicates("_visit")


def _pct(n: int, d: int) -> str:
    if d <= 0:
        return "—"
    return f"{n / d:.0%}"


def _empty(rep: HtmlReport) -> None:
    rep.paragraph("変換済みの CYO データがありません。cyo-reader で変換した CSV を data/raw/cyo_dispensing.csv に置いてから、再生成してください。")


def build_cyo() -> Path:
    ensure_dirs()
    cyo = _load_cyo()
    period = "CYO"
    data_chip = "データ：CYO"
    if cyo is not None and not cyo.empty:
        start = cyo["調剤年月日"].min()
        end = cyo["調剤年月日"].max()
        period = f"調剤 {start:%Y-%m-%d} 〜 {end:%Y-%m-%d}"
        data_chip = f"データ：CYO {end:%Y-%m-%d}まで"

    rep = HtmlReport(
        title="どの医院の、どんな処方が来ているか",
        subtitle="調剤レセプト電算ファイル（CYO）を集計した画面です。患者ごとの明細は出していません。",
        pharmacy=PHARMACY_NAME,
        period=period,
        eyebrow="Kutsuki DataBank / 処方の中身",
        nav_key="cyo",
        period_mode="full",
        data_chip=data_chip,
    )
    rep.add_html(_CSS)
    rep.add_html(
        '<div class="cyo-actions">'
        f'<a href="{CYO_VIEWER_URL}">CYOファイルをブラウザで開く</a>'
        "</div>"
    )

    if cyo is None or cyo.empty:
        _empty(rep)
        return _save(rep)

    master = read_csv("clinic_master")
    df = _prepare(cyo, master if master is not None else pd.DataFrame(columns=["クリニックID", "クリニック名", "診療科"]))
    visits = _visits(df)
    n_patients = int(df["患者キー"].nunique())
    n_visits = int(visits["_visit"].nunique())
    n_rx = int(df["_rx"].nunique())
    n_meds = int(len(df))
    n_clinics = int(df["処方元コード"].nunique())

    clinic_visits = (
        visits.groupby(["処方元コード", "_clinic", "_axis", "_master_id", "_dept"], dropna=False)
        .agg(patients=("患者キー", "nunique"), visits=("_visit", "nunique"))
        .reset_index()
        .sort_values(["visits", "patients"], ascending=False)
    )
    top_clinic = clinic_visits.iloc[0]
    unmatched_clinics = clinic_visits[clinic_visits["_master_id"].eq("")]
    unmatched_visits = int(unmatched_clinics["visits"].sum())

    rep.takeaway(
        finding=(
            f"来局 {n_visits:,} 件のうち、いちばん多い処方元は{top_clinic['_clinic']}で "
            f"{int(top_clinic['visits']):,} 件（{_pct(int(top_clinic['visits']), n_visits)}）です。"
        ),
        judgment=(
            f"処方元 {n_clinics:,} 院のうち {len(unmatched_clinics):,} 院は、"
            "既存のクリニック一覧に見当たりません。"
            if len(unmatched_clinics)
            else "処方元はすべて既存のクリニック一覧にあります。"
        ),
        action="下の処方元一覧で、クリニック一覧にない医院を確認する。",
        measure="同じ日・同じ医院の来局が、既存の受診データとどれだけ重なるか。",
        link="#match",
        tone="caution" if len(unmatched_clinics) else "good",
    )
    rep.add_kpi("患者", f"{n_patients:,}人", "匿名化した患者キーの人数")
    rep.add_kpi("来局", f"{n_visits:,}件", "患者・調剤日・処方元の組")
    rep.add_kpi("処方", f"{n_rx:,}件", "処方基本の件数")
    rep.add_kpi("医薬品", f"{n_meds:,}件", f"医薬品の行。処方元 {n_clinics:,}院")

    # 調剤日
    rep.section("daily", "調剤日ごとの来局", "患者・調剤日・処方元が同じものは1件です。")
    daily = (
        visits.groupby("_day")
        .agg(patients=("患者キー", "nunique"), visits=("_visit", "nunique"))
        .reset_index()
        .sort_values("_day")
    )
    daily_rows = []
    hidden_days = 0
    for _, row in daily.iterrows():
        if int(row["patients"]) < MIN_PATIENTS:
            hidden_days += 1
            continue
        daily_rows.append((f"{row['_day']:%m/%d}", float(row["visits"]), f"{int(row['visits']):,}件", "store"))
    rep.add_html(_bars(daily_rows))
    if hidden_days:
        rep.add_html(f'<p class="caption">人数が5人未満の日（{hidden_days}日）は表示していません。</p>')

    months = (
        visits.groupby("調剤年月")
        .agg(patients=("患者キー", "nunique"), visits=("_visit", "nunique"))
        .reset_index()
        .sort_values("調剤年月")
    )
    month_rows = []
    for _, row in months.iterrows():
        if int(row["patients"]) < MIN_PATIENTS:
            month_rows.append((_month_label(row["調剤年月"]), "5人未満", "5人未満"))
        else:
            month_rows.append((_month_label(row["調剤年月"]), f"{int(row['patients']):,}", f"{int(row['visits']):,}"))
    rep.add_html('<p class="caption">調剤年月ごとの集計です。</p>')
    rep.table(["調剤年月", "患者", "来局"], month_rows, numeric_cols=[1, 2])

    # 処方元
    rep.section("clinics", "処方元", "既存のクリニック一覧と医院名で突き合わせています。")
    rep.add_html(
        '<p class="cyo-legend">'
        f'<span><i style="background:{GATE_LIGHT}"></i>隣の2院</span>'
        f'<span><i style="background:{NONGATE_LIGHT}"></i>それ以外の医院</span>'
        f'<span><i style="background:{GREY}"></i>クリニック一覧にない医院</span>'
        "</p>"
    )
    shown = clinic_visits[clinic_visits["patients"] >= MIN_PATIENTS]
    hidden = clinic_visits[clinic_visits["patients"] < MIN_PATIENTS]
    bar_rows = []
    table_rows = []
    for _, row in shown.iterrows():
        tone = {"隣の2院": "gate", "それ以外": "other"}.get(row["_axis"], "unknown")
        bar_rows.append((row["_clinic"], float(row["visits"]), f"{int(row['visits']):,}件", tone))
        table_rows.append((
            row["_clinic"],
            _short_dept(row["_dept"]),
            "あり" if row["_master_id"] else "なし",
            f"{int(row['patients']):,}",
            f"{int(row['visits']):,}",
            _pct(int(row["visits"]), n_visits),
        ))
    if len(hidden):
        hidden_visits = visits[visits["_clinic"].isin(hidden["_clinic"])]
        hp = int(hidden_visits["患者キー"].nunique())
        hv = int(hidden_visits["_visit"].nunique())
        label = f"その他（{len(hidden)}院）"
        if hp >= MIN_PATIENTS:
            bar_rows.append((label, float(hv), f"{hv:,}件", "unknown"))
            table_rows.append((label, "—", "—", f"{hp:,}", f"{hv:,}", _pct(hv, n_visits)))
        else:
            table_rows.append((label, "—", "—", "5人未満", "5人未満", "—"))
    rep.add_html(_bars(bar_rows[:12]))
    rep.add_html('<p class="caption">来局の多い順です。人数が5人未満の医院は「その他」にまとめています。</p>')
    if not bool(visits["_axis"].eq(AXIS_TOP2).any()):
        rep.add_html('<p class="caption">このCYOには、隣の2院（はせがわ・平山）からの来局は入っていません。</p>')
    rep.table(["処方元", "診療科", "クリニック一覧", "患者", "来局", "来局の割合"], table_rows, numeric_cols=[3, 4, 5])

    # 剤形
    rep.section("forms", "剤形")
    rx = df.drop_duplicates("_rx")
    forms, form_hidden = _fold_small(rx.assign(_label=rx["剤形名"].replace("", "不明")), "_label", count_col="_rx")
    rep.add_html(_bars([
        (r["_label"], float(r["visits"]), f"{int(r['visits']):,}件", "near")
        for _, r in forms.iterrows()
    ]))
    rep.add_html('<p class="caption">処方の件数です。' + ("人数が5人未満の区分はまとめるか、表示していません。" if form_hidden else "") + "</p>")

    # 用法
    rep.section("usages", "用法")
    usage = rx.copy()
    usage["_label"] = usage["用法名"].where(usage["用法名"].astype(str).str.strip().ne(""), usage["用法コード"])
    usages, usage_hidden = _fold_small(usage, "_label", count_col="_rx")
    usages = usages.head(10)
    rep.add_html(_bars([
        (r["_label"], float(r["visits"]), f"{int(r['visits']):,}件", "near")
        for _, r in usages.iterrows()
    ]))
    rep.add_html('<p class="caption">処方の件数です。上位10件です。' + ("人数が5人未満の区分はまとめるか、表示していません。" if usage_hidden else "") + "</p>")

    # 医薬品
    rep.section("drugs", "よく出ている医薬品")
    named = df["医薬品名"].astype(str).str.strip().ne("")
    drugs = df.copy()
    drugs["_label"] = [
        f"{name}（{code}）" if name else code
        for name, code in zip(drugs["医薬品名"].astype(str), drugs["医薬品コード"].astype(str))
    ]
    drug_g, drug_hidden = _fold_small(drugs, "_label", count_col="_rx")
    drug_rows = [
        (r["_label"], f"{int(r['patients']):,}", f"{int(r['visits']):,}")
        for _, r in drug_g.head(15).iterrows()
    ]
    rep.table(["医薬品", "患者", "処方"], drug_rows, numeric_cols=[1, 2])
    note = "医薬品コードごとの集計です。"
    if not bool(named.any()):
        note += "医薬品マスタが未配置のため、医薬品名は空欄です。"
    if drug_hidden:
        note += "人数が5人未満の医薬品はまとめるか、表示していません。"
    rep.add_html(f'<p class="caption">{_esc(note)}</p>')

    # 日数
    oral = rx[rx["剤形名"].eq("内服")].copy()
    if not oral.empty:
        rep.section("days", "内服の日数")
        bins = [0, 7, 14, 30, 60, 10_000]
        labels = ["1〜7日", "8〜14日", "15〜30日", "31〜60日", "61日以上"]
        oral["_label"] = pd.cut(oral["調剤数量"], bins=bins, labels=labels).astype(str)
        days, days_hidden = _fold_small(oral, "_label", count_col="_rx")
        order = {lab: i for i, lab in enumerate(labels)}
        days = days.assign(_ord=days["_label"].map(lambda x: order.get(x, 99))).sort_values("_ord")
        rep.add_html(_bars([
            (r["_label"], float(r["visits"]), f"{int(r['visits']):,}件", "store")
            for _, r in days.iterrows()
        ]))
        rep.add_html('<p class="caption">内服の処方について、調剤数量を日数として数えています。</p>')

    # 患者
    rep.section("people", "患者の年代と性別")
    people = visits.drop_duplicates("患者キー").copy()
    people["_age"] = [_age_band(b, d) for b, d in zip(people["生年月"], people["_day"])]
    ages, age_hidden = _fold_small(people, "_age")
    age_order = ["20歳未満", "20代", "30代", "40代", "50代", "60代", "70代", "80歳以上", "不明"]
    ages = ages.assign(_ord=ages["_age"].map(lambda x: age_order.index(x) if x in age_order else 99)).sort_values("_ord")
    rep.add_html(_bars([
        (r["_age"], float(r["patients"]), f"{int(r['patients']):,}人", "store")
        for _, r in ages.iterrows()
    ]))
    sex_map = {"1": "男性", "2": "女性"}
    people["_sex"] = people["性別"].map(lambda v: sex_map.get(str(v), "不明"))
    sexes, sex_hidden = _fold_small(people, "_sex")
    sex_rows = [(r["_sex"], f"{int(r['patients']):,}", _pct(int(r["patients"]), n_patients)) for _, r in sexes.iterrows()]
    rep.table(["性別", "患者", "割合"], sex_rows, numeric_cols=[1, 2])
    public = visits.copy()
    public["_pub"] = public["公費の有無"].map(lambda v: "公費あり" if str(v) in ("1", "1.0") else "公費なし")
    pubs, _ = _fold_small(public, "_pub")
    rep.table(
        ["公費", "患者", "来局"],
        [(r["_pub"], f"{int(r['patients']):,}", f"{int(r['visits']):,}") for _, r in pubs.iterrows()],
        numeric_cols=[1, 2],
    )
    delay = (visits["_day"] - visits["_rxday"]).dt.days
    same_day = int((delay == 0).sum())
    rep.add_html(
        f'<p class="caption">処方日と同じ日に調剤した来局は {same_day:,} 件（{_pct(same_day, n_visits)}）です。'
        + ("人数が5人未満の区分はまとめるか、表示していません。" if age_hidden or sex_hidden else "")
        + "</p>"
    )

    # 照合
    rep.section("match", "既存の受診データとの重なり")
    vt = read_csv("visit_triangle")
    match_rows = _match_summary(df, visits, vt)
    rep.table(["項目", "件数", "割合"], match_rows, numeric_cols=[1, 2])
    rep.add_html(
        '<p class="caption">患者キーは匿名化しているため、患者IDそのものとは一致しません。'
        "同じ日・同じ医院の来局が、既存の受診データにあるかを見ています。</p>"
    )
    rep.add_html(
        '<p class="caption">既存の受診データは 2026年7月までです。それ以降の調剤は、照合の対象期間の外です。</p>'
    )

    with rep.expert_details("集計の数え方と注意"):
        rep.paragraph("1来局は、同じ患者・同じ調剤日・同じ処方元です。")
        rep.paragraph("1処方は、同じ患者・同じ処方元・同じ調剤年月の処方番号です。")
        rep.paragraph("医薬品は、医薬品レコードの行数です。")
        rep.paragraph("この画面には、氏名・患者キー・個人の明細は載せていません。")

    return _save(rep)


def _match_summary(df: pd.DataFrame, visits: pd.DataFrame, vt: Optional[pd.DataFrame]) -> List[Tuple[str, str, str]]:
    n = int(len(visits))
    if vt is None or vt.empty:
        return [("既存の受診データ", "なし", "—")]
    vt = vt.copy()
    vt["_day"] = pd.to_datetime(vt["受診日"], errors="coerce").dt.normalize()
    by_day: Dict[str, List[str]] = {}
    for day, name in zip(vt["_day"], vt["クリニック名"]):
        if pd.isna(day):
            continue
        by_day.setdefault(day_key(day), []).append(normalize_clinic_name(name))
    vt_end = vt["_day"].max()
    in_range = 0
    matched = 0
    for _, row in visits.iterrows():
        day = row["_day"]
        if pd.isna(day) or day > vt_end:
            continue
        in_range += 1
        names = by_day.get(day_key(day), [])
        if any(same_clinic(row["_clinic"], name) for name in set(names)):
            matched += 1
    known = int(visits["_master_id"].ne("").sum())
    return [
        ("クリニック一覧にある処方元の来局", f"{known:,}", _pct(known, n)),
        ("既存の受診データがある期間の来局", f"{in_range:,}", _pct(in_range, n)),
        ("同じ日・同じ医院の来局", f"{matched:,}", _pct(matched, n)),
    ]


def _save(rep: HtmlReport) -> Path:
    reports_path = REPORTS_DIR / "cyo.html"
    docs_path = DOCS_DIR / "cyo.html"
    rep.save(reports_path)
    DOCS_DIR.mkdir(parents=True, exist_ok=True)
    shutil.copy2(reports_path, docs_path)
    return docs_path


def main() -> None:
    print("wrote", build_cyo())


if __name__ == "__main__":
    main()
