import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
from stats import bh_threshold, evaluate, survives  # noqa: E402


def rate_rows(f_rate, b_rate, years=range(2010, 2020), nf=400, nb=4000):
    rows = []
    for y in years:
        rows.append({"grp": "focus", "season_year": y, "n": nf, "successes": round(nf * f_rate)})
        rows.append({"grp": "baseline", "season_year": y, "n": nb, "successes": round(nb * b_rate)})
    return rows


def test_real_rate_effect_is_found_and_consistent():
    f = evaluate(rate_rows(0.40, 0.35), "rate")
    assert f.ok
    assert abs(f.effect - 0.05) < 1e-9
    assert f.p < 1e-8
    assert f.consistency == 1.0
    assert f.early and f.late


def test_no_effect_has_large_p():
    f = evaluate(rate_rows(0.35, 0.35), "rate")
    assert f.ok and f.p > 0.5


def test_mean_welch():
    rows = []
    for y in range(2015, 2020):
        # focus: n=100, mean 110, sd ~10 ; baseline: n=1000, mean 100, sd ~10
        for grp, n, m in (("focus", 100, 110.0), ("baseline", 1000, 100.0)):
            sd = 10.0
            total = n * m
            total_sq = (n - 1) * sd * sd + total * total / n
            rows.append({"grp": grp, "season_year": y, "n": n, "total": total, "total_sq": total_sq})
    f = evaluate(rows, "mean")
    assert f.ok
    assert abs(f.focus - 110) < 1e-9 and abs(f.baseline - 100) < 1e-9
    assert f.p < 1e-20


def test_bad_columns_are_reported_not_raised():
    f = evaluate([{"group": "focus", "n": 3}], "rate")
    assert not f.ok and "missing" in f.error


def test_too_few_cases():
    f = evaluate(rate_rows(0.5, 0.3, years=[2020], nf=10), "rate")
    assert not f.ok and "too few" in f.error


def test_successes_above_n_is_a_data_error():
    rows = [{"grp": "focus", "season_year": 2020, "n": 50, "successes": 80},
            {"grp": "baseline", "season_year": 2020, "n": 50, "successes": 10}]
    f = evaluate(rows, "rate")
    assert not f.ok and "outside" in f.error


def test_bh_bar_gets_stricter_with_more_tests():
    assert bh_threshold([0.01]) == 0.01
    assert bh_threshold([0.01] + [0.9] * 99) == 0.0
    assert bh_threshold([0.0001, 0.001, 0.04, 0.5]) == 0.001


def test_flip_between_halves_fails_gauntlet():
    rows = rate_rows(0.45, 0.35, years=range(2010, 2015)) + rate_rows(0.25, 0.35, years=range(2015, 2020))
    f = evaluate(rows, "rate")
    ok, why = survives(f, bar=1.0)
    assert not ok and ("flips" in why or "seasons" in why)


def test_strong_consistent_effect_survives():
    f = evaluate(rate_rows(0.40, 0.35), "rate")
    ok, _ = survives(f, bar=0.01)
    assert ok
