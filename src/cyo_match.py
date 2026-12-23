"""CYO の処方元名と DataBank の医院名を比べる。"""

from __future__ import annotations

import re
import unicodedata

import pandas as pd

_CORP_PREFIX = re.compile(
    r"^(医療法人社団|医療法人財団|医療法人|社会医療法人|一般財団法人|公益財団法人|"
    r"社会福祉法人|独立行政法人|一般社団法人|公益社団法人)"
)


def normalize_clinic_name(s: object) -> str:
    """半角カナ・全角スペースなどを正規化して比較用にする。"""
    if s is None or (isinstance(s, float) and pd.isna(s)):
        return ""
    t = unicodedata.normalize("NFKC", str(s))
    t = t.replace(" ", "").replace("\u3000", "")
    t = re.sub(r"[（(].*?[）)]", "", t)
    return t.strip()


def clinic_core(s: object) -> str:
    """法人格の接頭辞を除いた比較用の医院名。"""
    return _CORP_PREFIX.sub("", normalize_clinic_name(s))


def same_clinic(left: object, right: object) -> bool:
    """正規化名の一致、または一方が他方を含む場合を同じ医院とみなす。

    CYO の医療機関名は桁数で切れることがあるため、4文字以上の包含も一致とする。
    """
    a = normalize_clinic_name(left)
    b = normalize_clinic_name(right)
    if not a or not b:
        return False
    if a == b:
        return True
    ca, cb = clinic_core(a), clinic_core(b)
    if ca and ca == cb:
        return True
    if min(len(ca), len(cb)) >= 4 and (ca in cb or cb in ca):
        return True
    return min(len(a), len(b)) >= 4 and (a in b or b in a)


def day_key(value: object) -> str:
    day = pd.to_datetime(value, errors="coerce")
    if pd.isna(day):
        return ""
    return day.strftime("%Y-%m-%d")
