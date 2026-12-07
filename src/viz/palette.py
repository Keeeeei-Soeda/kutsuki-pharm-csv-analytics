"""図（matplotlib）の配色と書体。テーマ（a / d）に合わせて切り替える。

テーマは :data:`src.viz.sidebar.THEME`（環境変数 REPORT_THEME）に従う。
隣の2院 / それ以外の色の正本は :mod:`src.viz.color_tokens`。
棒塗りは LIGHT、線・マーカーは BASE を使う。
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Tuple

import matplotlib.pyplot as plt
from cycler import cycler

from src.viz.color_tokens import (
    ACCENT_LINE,
    DEPT_SERIES,
    FAR,
    GATE,
    GATE_BASE,
    GATE_LIGHT,
    GREY,
    NEAR,
    NONGATE,
    NONGATE_BASE,
    NONGATE_LIGHT,
    STORE,
)
from src.viz.sidebar import THEME

# 再エクスポート（既存の from src.viz.palette import GATE を壊さない）
__all__ = [
    "GATE",
    "GATE_BASE",
    "GATE_LIGHT",
    "NONGATE",
    "NONGATE_BASE",
    "NONGATE_LIGHT",
    "STORE",
    "NEAR",
    "FAR",
    "GREY",
    "ACCENT_LINE",
    "PAL",
    "apply_figure_style",
]


@dataclass(frozen=True)
class FigurePalette:
    ink: str
    note: str
    grey: str
    grey_line: str
    accent: str
    target: str
    primary: str
    secondary: str
    near: str
    far: str
    faint: str
    store: str
    gate_bar: str
    nongate_bar: str
    series: Tuple[str, ...]
    categorical: Tuple[str, ...]
    fonts: Tuple[str, ...]


_FALLBACK_FONTS = ("Hiragino Sans", "AppleGothic", "DejaVu Sans")

_PALETTES = {
    "a": FigurePalette(
        ink="#1b2430",
        note="#5b6776",
        grey=GREY,
        grey_line="#888888",
        accent=ACCENT_LINE,
        target="#b4540a",
        primary=NONGATE_LIGHT,
        secondary=GATE_LIGHT,
        near=NEAR,
        far=FAR,
        faint="#9ecae1",
        store=STORE,
        gate_bar=GATE_LIGHT,
        nongate_bar=NONGATE_LIGHT,
        series=(NONGATE_LIGHT, GATE_LIGHT) + DEPT_SERIES[:2],
        categorical=DEPT_SERIES,
        fonts=_FALLBACK_FONTS,
    ),
    "d": FigurePalette(
        ink="#3a2e28",
        note="#6b5a52",
        grey="#cbbdb3",
        grey_line="#a8978c",
        accent=ACCENT_LINE,
        target=GATE_BASE,
        primary="#7d8fa8",
        secondary="#d9a066",
        near=NEAR,
        far=FAR,
        faint="#d9cfe6",
        store=STORE,
        gate_bar=GATE_LIGHT,
        nongate_bar=NONGATE_LIGHT,
        series=(NONGATE_LIGHT, GATE_LIGHT) + DEPT_SERIES[:2],
        categorical=DEPT_SERIES,
        fonts=("Zen Maru Gothic", "Hiragino Maru Gothic ProN", "Hiragino Maru Gothic Pro")
        + _FALLBACK_FONTS,
    ),
}

PAL = _PALETTES[THEME]

_D_AXES_STYLE = {
    "figure.facecolor": "#ffffff",
    "axes.facecolor": "#ffffff",
    "savefig.facecolor": "#ffffff",
    "axes.edgecolor": "#6b5a52",
    "axes.labelcolor": "#6b5a52",
    "xtick.color": "#6b5a52",
    "ytick.color": "#6b5a52",
    "grid.color": "#f3ebe4",
    "text.color": PAL.ink,
    "axes.titlecolor": PAL.ink,
    "legend.edgecolor": "#eadfd6",
}


def apply_figure_style() -> None:
    """図を描く前に呼ぶ。書体・軸の色・既定の系列色をテーマに合わせる。"""
    plt.rcParams["font.family"] = "sans-serif"
    plt.rcParams["font.sans-serif"] = list(PAL.fonts)
    plt.rcParams["axes.unicode_minus"] = False
    if THEME == "d":
        plt.rcParams.update(_D_AXES_STYLE)
        plt.rcParams["axes.prop_cycle"] = cycler(color=list(PAL.series))
