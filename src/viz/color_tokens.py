"""分析色の唯一の定義（P1 / P1-6）。

``#c45c26`` など分析色の hex はこのファイル以外に直書きしない。
画面（CSS変数）と PNG（matplotlib）の両方からここを参照する。

意味の固定:
- 橙（GATE）… 隣の2院
- 青（NONGATE）… それ以外の医院
- 緑系（STORE / NEAR）… 自店マーカー・補助系列（軸以外）
- グレー系… 不明・遠距離・「別の分類」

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

# 自店・近距離・補助系列（緑系。隣の2院／それ以外の意味では使わない）
STORE = "#1f6e4d"
NEAR = "#5f9e96"
FAR = "#9aa5b1"
GREY = "#9aa5b1"
ACCENT_LINE = "#c4472b"  # 累積線・強調線（橙ゲートとは別用途の赤み）

# 後方互換の別名（棒塗り既定は LIGHT）
GATE = GATE_LIGHT
NONGATE = NONGATE_LIGHT

# 診療科など「軸以外」のカテゴリ塗り（GATE/NONGATE の意味を持たない）
DEPT_SERIES = (
    NONGATE_LIGHT,
    "#8fbf7a",
    "#d4a06a",
    "#a894c4",
    "#5fadad",
    "#b89a6e",
    "#d488a0",
    "#8a939e",
    "#6fa892",
    "#b8b0a0",
    "#a8b8c8",
    "#c8c0b4",
)


def root_css() -> str:
    """HTML に注入する :root 変数。templates のテーマより前に置く。"""
    return f"""/* color_tokens.py から注入 — hex の正本は src/viz/color_tokens.py */
:root {{
  --accent-2: {GATE_BASE};
  --gate-base: {GATE_BASE};
  --gate: {GATE_LIGHT};
  --nongate-base: {NONGATE_BASE};
  --nongate: {NONGATE_LIGHT};
  --store: {STORE};
  --near: {NEAR};
  --far: {FAR};
}}
"""
