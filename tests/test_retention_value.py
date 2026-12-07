"""取りこぼし額 A/B・年換算・上限・対象科（追加指示書04/05）。"""

from __future__ import annotations

from src.phase4_retention import (
    annualize_amount,
    exceeds_annual_sales_cap,
    miss_amount_ltv_gap,
    miss_amount_retention_gap,
    observation_years,
)
import pandas as pd


def test_miss_amount_ltv_gap_hand_calc():
    assert miss_amount_ltv_gap(50_000, 40_000, 10) == 100_000.0
    assert miss_amount_ltv_gap(50_000, 60_000, 10) == 0.0
    assert miss_amount_ltv_gap(50_000, 40_000, 0) == 0.0


def test_miss_amount_retention_gap_hand_calc():
    assert miss_amount_retention_gap(0.55, 0.40, 100, 20_000) == 300_000.0
    assert miss_amount_retention_gap(0.55, 0.60, 100, 20_000) == 0.0
    assert miss_amount_retention_gap(0.50, 0.40, 25, 12_000) == 30_000.0


def test_observation_years_and_annualize():
    # 2024-09 〜 2026-07 = 23か月 → 23/12 年
    years = observation_years(pd.Timestamp("2024-09-01"), pd.Timestamp("2026-07-31"))
    assert abs(years - 23 / 12) < 1e-9
    # 全期間 1,150,000 → 年あたり = round(1,150,000 / (23/12))
    assert annualize_amount(1_150_000, years) == round(1_150_000 / years)


def test_exceeds_annual_sales_cap():
    assert exceeds_annual_sales_cap(200_000_000, 100_000_000) is True
    assert exceeds_annual_sales_cap(50_000_000, 100_000_000) is False
    assert exceeds_annual_sales_cap(10, 0) is False


def test_ltv_target_depts_default_in_yaml():
    import yaml
    from pathlib import Path

    bm = yaml.safe_load((Path("config/benchmarks.yaml")).read_text(encoding="utf-8"))
    assert bm.get("ltv_target_depts") == ["内科"]
