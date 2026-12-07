"""分析色の唯一の定義（P1）。

``#c45c26`` はこのファイル以外に直書きしない。
画面（CSS変数）と PNG（matplotlib）の両方からここを参照する。

- BASE … 線・マーカー・凡例の点など面積の小さい箇所
- LIGHT … 棒の塗りなど面積が大きい箇所（明度を上げて重さを抑える）
"""

from __future__ import annotations

# 隣の2院（橙）
GATE_BASE = "#c45c26"
GATE_LIGHT = "#e39a6b"

# それ以外の医院（青）
NONGATE_BASE = "#2f6f9f"
NONGATE_LIGHT = "#7aa6cc"

# 後方互換の別名（棒塗り既定は LIGHT）
GATE = GATE_LIGHT
NONGATE = NONGATE_LIGHT


def root_css() -> str:
    """HTML に注入する :root 変数。templates のテーマより前に置く。"""
    return f"""/* color_tokens.py から注入 — hex の正本は src/viz/color_tokens.py */
:root {{
  --accent-2: {GATE_BASE};
  --gate-base: {GATE_BASE};
  --gate: {GATE_LIGHT};
  --nongate-base: {NONGATE_BASE};
  --nongate: {NONGATE_LIGHT};
}}
"""
