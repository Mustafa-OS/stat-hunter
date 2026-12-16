"""Trusted maths. The agents write SQL; this file decides what is real.

Every analyst query returns one row per (grp, season_year):
  rate:  grp, season_year, n, successes
  mean:  grp, season_year, n, total, total_sq
grp is 'focus' or 'baseline'. Everything below is computed from those rows.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field, asdict

from scipy import stats as st

MIN_N = 30            # per group, overall
MIN_SEASON_N = 10     # per group, for a season to count toward consistency


@dataclass
class Finding:
    ok: bool
    kind: str = ""
    focus: float = 0.0
    baseline: float = 0.0
    n_focus: int = 0
    n_baseline: int = 0
    effect: float = 0.0          # focus - baseline
    lift: float = 0.0            # effect / baseline
    z: float = 0.0
    p: float = 1.0
    early: dict = field(default_factory=dict)   # {"focus", "baseline", "p"}
    late: dict = field(default_factory=dict)
    seasons: list = field(default_factory=list)  # [{"season", "focus", "baseline", "n_focus"}]
    consistency: float = 0.0     # share of qualifying seasons with the same sign as the overall effect
    seasons_agree: int = 0
    seasons_total: int = 0
    p_seasons: float = 1.0       # sign test: could the season-by-season agreement be chance? (robust to correlated rows)
    flags: list = field(default_factory=list)    # data-quality warnings
    error: str = ""

    def to_dict(self) -> dict:
        return asdict(self)


def _agg(rows: list[dict], kind: str) -> dict:
    n = sum(r["n"] for r in rows)
    if kind == "rate":
        s = sum(r["successes"] for r in rows)
        return {"n": n, "value": s / n if n else float("nan"), "s": s}
    t = sum(r["total"] for r in rows)
    tq = sum(r["total_sq"] for r in rows)
    mean = t / n if n else float("nan")
    var = (tq - t * t / n) / (n - 1) if n > 1 else float("nan")
    return {"n": n, "value": mean, "sd": math.sqrt(max(var, 0.0)) if var == var else float("nan")}


def _test(f: dict, b: dict, kind: str) -> tuple[float, float]:
    """Return (z or t, two-sided p)."""
    if kind == "rate":
        pool = (f["s"] + b["s"]) / (f["n"] + b["n"])
        se = math.sqrt(pool * (1 - pool) * (1 / f["n"] + 1 / b["n"]))
        if se == 0:
            return 0.0, 1.0
        z = (f["value"] - b["value"]) / se
        return z, math.erfc(abs(z) / math.sqrt(2))
    v1, v2 = f["sd"] ** 2 / f["n"], b["sd"] ** 2 / b["n"]
    se = math.sqrt(v1 + v2)
    if se == 0 or se != se:
        return 0.0, 1.0
    t = (f["value"] - b["value"]) / se
    df = (v1 + v2) ** 2 / ((v1 ** 2) / (f["n"] - 1) + (v2 ** 2) / (b["n"] - 1))
    return t, float(2 * st.t.sf(abs(t), df))


def _normalise(rows: list[dict], kind: str) -> list[dict]:
    need = ["grp", "season_year", "n"] + (["successes"] if kind == "rate" else ["total", "total_sq"])
    out = []
    for r in rows:
        r = {k.lower(): v for k, v in r.items()}
        missing = [k for k in need if k not in r]
        if missing:
            raise ValueError(f"query must return columns {need}; missing {missing}")
        g = str(r["grp"]).strip().lower()
        if g not in ("focus", "baseline"):
            raise ValueError(f"grp must be 'focus' or 'baseline', got {r['grp']!r}")
        if r["n"] is None or r["season_year"] is None:
            continue
        row = {"grp": g, "season_year": int(r["season_year"]), "n": int(r["n"])}
        for k in need[3:]:
            row[k] = float(r[k] or 0)
        if row["n"] > 0:
            out.append(row)
    return out


def evaluate(rows: list[dict], kind: str) -> Finding:
    """Turn the analyst's grouped rows into a Finding. Never raises: bad input -> ok=False with error."""
    if kind not in ("rate", "mean"):
        return Finding(ok=False, error=f"unknown kind {kind!r}")
    try:
        rows = _normalise(rows, kind)
    except ValueError as e:
        return Finding(ok=False, kind=kind, error=str(e))
    fr = [r for r in rows if r["grp"] == "focus"]
    br = [r for r in rows if r["grp"] == "baseline"]
    if not fr or not br:
        return Finding(ok=False, kind=kind, error="query returned no rows for one of the groups")
    f, b = _agg(fr, kind), _agg(br, kind)
    flags = []
    if kind == "rate":
        if any(r["successes"] > r["n"] or r["successes"] < 0 for r in rows):
            return Finding(ok=False, kind=kind, error="successes outside 0..n: the query counts the wrong thing")
    if f["n"] < MIN_N or b["n"] < MIN_N:
        return Finding(ok=False, kind=kind, n_focus=f["n"], n_baseline=b["n"],
                       error=f"too few cases (focus {f['n']}, baseline {b['n']}; need {MIN_N} each)")
    if f["n"] > b["n"] * 5:
        flags.append("focus group is bigger than the baseline: check the groups are the right way round")
    z, p = _test(f, b, kind)
    effect = f["value"] - b["value"]

    # per season
    years = sorted({r["season_year"] for r in rows})
    seasons = []
    for y in years:
        fy = [r for r in fr if r["season_year"] == y]
        by = [r for r in br if r["season_year"] == y]
        if not fy or not by:
            continue
        a, c = _agg(fy, kind), _agg(by, kind)
        seasons.append({"season": y, "focus": a["value"], "baseline": c["value"], "n_focus": a["n"], "n_baseline": c["n"]})
    qual = [s for s in seasons if s["n_focus"] >= MIN_SEASON_N and s["n_baseline"] >= MIN_SEASON_N]
    sign = 1 if effect >= 0 else -1
    agree = sum(1 for s in qual if (s["focus"] - s["baseline"]) * sign > 0)
    consistency = agree / len(qual) if qual else 0.0
    p_seasons = float(st.binomtest(agree, len(qual), 0.5, alternative="greater").pvalue) if qual else 1.0
    if qual and max(s["n_focus"] for s in qual) > 0.5 * f["n"] and len(qual) > 2:
        flags.append("over half the focus cases come from one season")
    if len(qual) < 3:
        flags.append("fewer than 3 seasons with enough data to check consistency")

    # early vs late halves, split at the median focus case
    halves = {}
    if len(years) >= 2:
        cum, mid = 0, years[-1]
        for y in years:
            cum += sum(r["n"] for r in fr if r["season_year"] == y)
            if cum >= f["n"] / 2:
                mid = y
                break
        for name, keep in (("early", lambda y: y <= mid), ("late", lambda y: y > mid)):
            fh = [r for r in fr if keep(r["season_year"])]
            bh = [r for r in br if keep(r["season_year"])]
            if fh and bh:
                a, c = _agg(fh, kind), _agg(bh, kind)
                if a["n"] >= 5 and c["n"] >= 5:
                    halves[name] = {"focus": a["value"], "baseline": c["value"], "n_focus": a["n"],
                                    "p": _test(a, c, kind)[1], "from": min(r["season_year"] for r in fh),
                                    "to": max(r["season_year"] for r in fh)}

    return Finding(ok=True, kind=kind, focus=f["value"], baseline=b["value"], n_focus=f["n"], n_baseline=b["n"],
                   effect=effect, lift=effect / b["value"] if b["value"] else 0.0, z=z, p=p,
                   early=halves.get("early", {}), late=halves.get("late", {}), seasons=seasons,
                   consistency=consistency, seasons_agree=agree, seasons_total=len(qual), p_seasons=p_seasons, flags=flags)


def bh_threshold(pvals: list[float], q: float = 0.05) -> float:
    """Benjamini-Hochberg: the largest p that still counts as a discovery at FDR q (0 if none)."""
    ps = sorted(p for p in pvals if p == p)
    m = len(ps)
    bar = 0.0
    for i, p in enumerate(ps, 1):
        if p <= q * i / m:
            bar = p
    return bar


def survives(f: Finding, bar: float) -> tuple[bool, str]:
    """The automatic gauntlet: significance after the bar, same direction early and late, most seasons agree."""
    if not f.ok:
        return False, f.error or "query failed"
    if f.p > bar or bar == 0:
        return False, f"could be luck once you allow for every question tested (p={f.p:.2g}, bar {bar:.2g})"
    if f.early and f.late:
        if (f.early["focus"] - f.early["baseline"]) * (f.late["focus"] - f.late["baseline"]) <= 0:
            return False, f"flips direction between {f.early['from']}-{f.early['to']} and {f.late['from']}-{f.late['to']}"
    if f.seasons_total >= 6 and f.p_seasons > 0.05:
        return False, f"only {f.seasons_agree} of {f.seasons_total} seasons agree: could be a few big seasons"
    if f.seasons and f.consistency < 0.6:
        return False, f"only holds in {f.consistency:.0%} of seasons"
    return True, f"same direction in {f.seasons_agree} of {f.seasons_total} seasons, early and late"


def adjusted_p(p: float, rank: int, m: int) -> float:
    """BH-adjusted p for display (rank is 1-based among m tests)."""
    return min(1.0, p * m / rank)
