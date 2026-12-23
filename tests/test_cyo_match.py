import pandas as pd

from src.cyo_match import day_key, same_clinic


def test_same_clinic_ignores_spaces_and_corporate_prefix():
    assert same_clinic("医療法人恵生会　吉本診療所", "医療法人恵生会吉本診療所")
    assert same_clinic("住友病院", "一般財団法人住友病院")
    assert not same_clinic("関西電力病院", "住友病院")


def test_day_key_compares_calendar_dates():
    assert day_key(pd.Timestamp("2026-03-16 00:00:00")) == "2026-03-16"
    assert day_key("2026-03-16") == "2026-03-16"
