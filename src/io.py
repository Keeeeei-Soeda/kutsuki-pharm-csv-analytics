"""DataBank CSV 読み込み（dtype・encoding・欠損規則の一元管理）。"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Dict, Optional

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]

# --------------------------------------------------------------------------
# DataBank バリアント（修正前 / 修正後）
#   DATABANK_VARIANT=after（既定）… 今回取込の修正後
#   DATABANK_VARIANT=before        … Chatwork受領前スナップショット
# --------------------------------------------------------------------------
_VARIANT_RAW = os.environ.get("DATABANK_VARIANT", "after").strip().lower()
if _VARIANT_RAW not in ("after", "before"):
    raise ValueError(f"DATABANK_VARIANT は after / before のいずれか: {_VARIANT_RAW!r}")
DATABANK_VARIANT = _VARIANT_RAW

if DATABANK_VARIANT == "before":
    RAW_DIR = ROOT / "data" / "raw_before"
    PROCESSED_DIR = ROOT / "data" / "processed_before"
    REPORTS_DIR = ROOT / "reports" / "before"
    DOCS_DIR = ROOT / "docs" / "before"
else:
    RAW_DIR = ROOT / "data" / "raw"
    PROCESSED_DIR = ROOT / "data" / "processed"
    REPORTS_DIR = ROOT / "reports"
    DOCS_DIR = ROOT / "docs"

INTERIM_DIR = ROOT / "data" / "interim"
FIGURES_DIR = REPORTS_DIR / "figures"

# 後方互換エイリアス（既存コードが PROCESSED_DIR 等を import）
# REPORTS / DOCS は各モジュールで REPORTS_DIR / DOCS_DIR を使う

SEED = 42

# くつき薬局南茨木店（データ辞書 §4-1）
PHARMACY_LAT = 34.801298494906895
PHARMACY_LON = 135.56540221590993
PHARMACY_NAME = "くつき薬局南茨木店"

# 論理ファイル名 → 読み込みオプション
FILE_SPECS: Dict[str, dict] = {
    "patient_master": {"parse_dates": ["生年月日", "初回受診日", "最終受診日"]},
    "patient_clinic_with_distance": {"parse_dates": ["初回受診日"]},
    "visit_history": {"parse_dates": ["受診日"]},
    "visit_history_with_weather_pollen": {"parse_dates": ["受診日"]},
    "visit_triangle": {"parse_dates": ["受診日"]},
    "clinic_master": {"parse_dates": ["取得日"]},
    "clinic_master_from_prescriptions": {},
    "competitor_pharmacy": {},
    "weather_pollen": {"parse_dates": ["日付"]},
    "infectious_disease_osaka_weekly": {
        "parse_dates": ["週開始日", "週終了日"]
    },
    "mesh_population": {},
    "population_by_age": {},
    "population_visitors_2024": {},
    "population_visitors_2025": {},
    "population_visitors_2026": {},
    "prescriptions_monthly": {},
    "prescriptions_by_age": {},
    "juryoritsu_by_age": {},
    # cyo-reader 変換後CSV（人が data/raw/cyo_dispensing.csv に置く。無くても既存処理は止まらない）
    "cyo_dispensing": {
        "parse_dates": ["処方年月日", "調剤年月日"],
        "dtype": {
            "患者キー": str,
            "性別": str,
            "生年月": str,
            "調剤年月": str,
            "処方元コード": str,
            "処方番号": str,
            "剤形コード": str,
            "用法コード": str,
            "医薬品コード": str,
        },
        "optional": True,
    },
}

AGE_CLASS_EXCEL_FIX = {"5月9日": "5-9", "10月14日": "10-14"}


def raw_path(logical_name: str) -> Path:
    path = RAW_DIR / f"{logical_name}.csv"
    if not path.exists():
        raise FileNotFoundError(f"raw CSV not found: {path}")
    return path


def is_optional(logical_name: str) -> bool:
    return bool(FILE_SPECS.get(logical_name, {}).get("optional"))


def _normalize_age_class(series: pd.Series) -> pd.Series:
    return series.replace(AGE_CLASS_EXCEL_FIX)


def read_csv(
    logical_name: str,
    *,
    apply_age_fix: bool = True,
    corrections: bool = True,
    missing_ok: Optional[bool] = None,
) -> Optional[pd.DataFrame]:
    """data/raw（または raw_before）から論理名で読み込む。raw 自体は上書きしない。

    ``config/corrections.yaml`` の有効な補正は読み込み直後に適用される
    （生データ + 補正定義 = 分析用データ）。

    ``optional`` な論理名、または ``missing_ok=True`` のとき、ファイルが無ければ
    ``None`` を返す（既存の必須CSVは従来どおり例外）。
    """
    spec = FILE_SPECS.get(logical_name, {})
    allow_missing = is_optional(logical_name) if missing_ok is None else missing_ok
    path = RAW_DIR / f"{logical_name}.csv"
    if not path.exists():
        if allow_missing:
            return None
        raise FileNotFoundError(f"raw CSV not found: {path}")
    parse_dates = spec.get("parse_dates")
    df = pd.read_csv(
        path,
        encoding="utf-8-sig",
        parse_dates=parse_dates if parse_dates else None,
        dtype=spec.get("dtype"),
        low_memory=False,
    )
    if apply_age_fix and "年齢階級" in df.columns:
        df["年齢階級"] = _normalize_age_class(df["年齢階級"].astype(str))
    if corrections:
        from src.corrections import apply_corrections, rederive_gate

        # 門前フラグは直線40m。C018/C019 など門前から外す距離補正を先に当て、
        # 判定したあと、はせがわ・平山の 0.3km 補正（距離列のみ）を当てる。
        df = apply_corrections(df, logical_name, preserve_gate=False)
        if logical_name == "visit_triangle":
            df = rederive_gate(df)
        df = apply_corrections(df, logical_name, preserve_gate=True)
    return df


def load_all(names: Optional[list] = None) -> Dict[str, pd.DataFrame]:
    targets = names or list(FILE_SPECS.keys())
    out: Dict[str, pd.DataFrame] = {}
    for name in targets:
        df = read_csv(name)
        if df is not None:
            out[name] = df
    return out


def ensure_dirs() -> None:
    for d in (RAW_DIR, INTERIM_DIR, PROCESSED_DIR, FIGURES_DIR, DOCS_DIR):
        d.mkdir(parents=True, exist_ok=True)
