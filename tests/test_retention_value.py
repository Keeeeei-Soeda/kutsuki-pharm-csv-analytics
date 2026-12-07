"""取りこぼし額 A/B の手計算テスト（追加指示書04 / C5）。"""

from __future__ import annotations

from src.phase4_retention import miss_amount_ltv_gap, miss_amount_retention_gap


def test_miss_amount_ltv_gap_hand_calc():
    # 目標 50_000、実績 40_000、人数 10 → 差 10_000 × 10 = 100_000
    assert miss_amount_ltv_gap(50_000, 40_000, 10) == 100_000.0
    # 実績が目標を上回る場合は 0
    assert miss_amount_ltv_gap(50_000, 60_000, 10) == 0.0
    # 人数 0
    assert miss_amount_ltv_gap(50_000, 40_000, 0) == 0.0


def test_miss_amount_retention_gap_hand_calc():
    # 目標 0.55、実績 0.40、人数 100、LTV 20_000
    # → 0.15 × 100 × 20_000 = 300_000
    assert miss_amount_retention_gap(0.55, 0.40, 100, 20_000) == 300_000.0
    # 実績が目標以上なら 0
    assert miss_amount_retention_gap(0.55, 0.60, 100, 20_000) == 0.0
    # 端数: 0.10 × 25 × 12_000 = 30_000
    assert miss_amount_retention_gap(0.50, 0.40, 25, 12_000) == 30_000.0
