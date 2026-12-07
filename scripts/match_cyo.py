#!/usr/bin/env python3
"""DataBank 受診履歴と cyo-reader 変換CSVの照合レポート。

画面には出さない。`reports/cyo_match.md` に件数と割合を書く。
個人情報（氏名など）はレポートに出さない。
"""

from __future__ import annotations

import re
import sys
import unicodedata
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from src.io import REPORTS_DIR, ensure_dirs, read_csv  # noqa: E402


def normalize_clinic_name(s: object) -> str:
    """半角カナ・全角スペースなどを正規化して比較用にする。"""
    if s is None or (isinstance(s, float) and pd.isna(s)):
        return ""
    t = unicodedata.normalize("NFKC", str(s))
    t = t.replace(" ", "").replace("\u3000", "")
    t = re.sub(r"[（(].*?[）)]", "", t)
    return t.strip()


def _rate(n: int, d: int) -> str:
    if d <= 0:
        return "—"
    return f"{n / d:.1%}"


def main() -> int:
    ensure_dirs()
    cyo = read_csv("cyo_dispensing", corrections=False)
    if cyo is None:
        out = REPORTS_DIR / "cyo_match.md"
        out.write_text(
            "# CYO ↔ DataBank 照合\n\n"
            "`data/raw/cyo_dispensing.csv` がありません。"
            " cyo-reader で変換した CSV を置いてから再実行してください。\n",
            encoding="utf-8",
        )
        print(f"wrote {out} (no cyo file)")
        return 0

    vt = read_csv("visit_triangle")
    assert vt is not None

    # 照合キー候補（サンプルで体系を確認するまでは併記）
    # CYO側: 患者キー / 調剤年月日 / 処方元コード・処方元名
    # DataBank: 患者ID / 受診日 / クリニックID・クリニック名
    cyo = cyo.copy()
    vt = vt.copy()

    if "調剤年月日" in cyo.columns:
        cyo["_day"] = pd.to_datetime(cyo["調剤年月日"], errors="coerce").dt.normalize()
    else:
        cyo["_day"] = pd.NaT
    vt["_day"] = pd.to_datetime(vt["受診日"], errors="coerce").dt.normalize()

    cyo["_clinic_norm"] = cyo["処方元名"].map(normalize_clinic_name) if "処方元名" in cyo.columns else ""
    if "クリニック名" in vt.columns:
        vt["_clinic_norm"] = vt["クリニック名"].map(normalize_clinic_name)
    else:
        vt["_clinic_norm"] = ""

    # 行単位（薬単位）ではなく、CYOの（患者キー×調剤日×処方元）でユニーク化して照合
    key_cols = [c for c in ["患者キー", "_day", "処方元コード", "_clinic_norm"] if c in cyo.columns or c.startswith("_")]
    cyo_u = cyo.drop_duplicates(subset=[c for c in ["患者キー", "_day", "処方元コード", "_clinic_norm"] if c in cyo.columns])

    n = len(cyo_u)
    # 患者ID一致: DataBankの患者IDとCYO患者キーは体系が違う可能性が高い。
    # 指示書どおり「サンプルで確かめてから決める」— 現状は患者キー列と患者IDの文字列一致を試すのみ。
    id_match = 0
    if "患者キー" in cyo_u.columns and "患者ID" in vt.columns:
        vt_ids = set(vt["患者ID"].astype(str))
        id_match = int(cyo_u["患者キー"].astype(str).isin(vt_ids).sum())

    # 同じ日・同じ処方元（名の正規化 or コード）
    vt_pairs = set(
        zip(
            vt["_day"].astype(str),
            vt["_clinic_norm"].astype(str),
            vt["クリニックID"].astype(str) if "クリニックID" in vt.columns else [""] * len(vt),
        )
    )
    day_clinic = 0
    for _, row in cyo_u.iterrows():
        day = str(row.get("_day"))
        name = str(row.get("_clinic_norm") or "")
        code = str(row.get("処方元コード") or "")
        hit = False
        for vd, vn, vc in vt_pairs:
            if vd != day:
                continue
            if name and vn and name == vn:
                hit = True
                break
            if code and vc and code == vc:
                hit = True
                break
        if hit:
            day_clinic += 1

    unmatched = n - day_clinic

    lines = [
        "# CYO ↔ DataBank 照合",
        "",
        f"- CYO ユニーク調剤キー数（患者キー×調剤日×処方元）: **{n:,}**",
        f"- DataBank 受診行数: **{len(vt):,}**",
        "",
        "## 一致件数",
        "",
        f"| 種別 | 件数 | 割合（CYOキー母数） |",
        f"|---|---:|---:|",
        f"| 患者ID（患者キー＝患者IDの文字列一致） | {id_match:,} | {_rate(id_match, n)} |",
        f"| 同じ日・同じ処方元（名正規化またはコード） | {day_clinic:,} | {_rate(day_clinic, n)} |",
        f"| 日・処方元で一致しない | {unmatched:,} | {_rate(unmatched, n)} |",
        "",
        "## 注意",
        "",
        "- 「調剤録番号又は患者ID」と DataBank `患者ID` が同じ体系かは**サンプルで確認してから**確定する。",
        "- 現状の患者キーは HMAC 後の値のため、生の患者IDとの一致率は参考値。",
        "- 医療機関名は NFKC・空白除去・括弧書き除去で正規化して比較している。",
        "",
    ]
    out = REPORTS_DIR / "cyo_match.md"
    out.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
