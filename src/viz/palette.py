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
    GATE,
    GATE_BASE,
    GATE_LIGHT,
    NONGATE,
    NONGATE_BASE,
    NONGATE_LIGHT,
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
    teal: str
    near: str
    far: str
    faint: str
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
        grey="#9aa4b1",
        grey_line="#888888",
        accent="#E45756",
        target="#b4540a",
        primary=NONGATE_LIGHT,
        secondary=GATE_LIGHT,
        teal="#0f6a6a",
        near="#0f7c74",
        far="#8a94a3",
        faint="#9ecae1",
        gate_bar=GATE_LIGHT,
        nongate_bar=NONGATE_LIGHT,
        series=(NONGATE_LIGHT, GATE_LIGHT, "#54A24B", "#B279A2"),
        categorical=(
            "#1f77b4",
            "#ff7f0e",
            "#2ca02c",
            "#d62728",
            "#9467bd",
            "#8c564b",
            "#e377c2",
            "#7f7f7f",
            "#bcbd22",
            "#17becf",
        ),
        fonts=_FALLBACK_FONTS,
    ),
    "d": FigurePalette(
        ink="#3a2e28",
        note="#6b5a52",
        grey="#cbbdb3",
        grey_line="#a8978c",
        accent="#c4472b",
        target=GATE_BASE,
        primary="#7d8fa8",
        secondary="#d9a066",
        teal="#4f8a7c",
        near="#4f8a7c",
        far="#b5a69c",
        faint="#d9cfe6",
        gate_bar=GATE_LIGHT,
        nongate_bar=NONGATE_LIGHT,
        series=("#7d8fa8", "#d9a066", "#8fb39a", "#a993b8"),
        categorical=(
            "#6f86a6",
            "#d99a5b",
            "#6fa58a",
            "#b07fa8",
            "#c9a24a",
            "#8a7166",
            "#5f9fb0",
            "#a8978c",
        ),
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
