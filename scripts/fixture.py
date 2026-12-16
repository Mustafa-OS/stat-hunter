"""Synthetic event stream for UI development only (not a real hunt). Writes web/runs/fixture.json."""
import json, math, os, random, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
from stats import bh_threshold
random.seed(4)
ev, t = [], 0.0
def e(_k, dt=0.3, **d):
    global t; t += dt; ev.append({"t": round(t, 2), "kind": _k, **d})
e("phase", name="start", prompt="Anything. Surprise me. [UI FIXTURE: fake data]")
e("decide", 2, step=1, tool="scout", why="Three scouts, one per sport. I want situations fans take for granted: timing, pressure, fatigue, officials.")
e("modal", 0.5, step=1, what="3 scouts read the football, cricket, nba databases", containers=3, job="scout")
Q = []
for s, n in (("football", 30), ("cricket", 30), ("nba", 30)):
    for i in range(n):
        Q.append({"id": f"{s[0]}{len(Q)+1}", "sport": s, "question": f"[fake] {s} question {i+1}: does situation X change outcome Y compared with every other case?", "hook": "fake"})
e("hypotheses", 6, step=1, items=Q)
e("back", 0.2, step=1, summary=f"{len(Q)} questions")
e("decide", 2, step=2, tool="test", why="Test all ninety at once. Each analyst gets its own container and the full dataset.")
e("modal", 0.5, step=2, what=f"{len(Q)} analysts, one container each, run SQL over the data", containers=len(Q), job="analyst", ids=[q["id"] for q in Q])
ps = []
for q in random.sample(Q, len(Q)):
    ok = random.random() > 0.08
    p = 10 ** -random.choice([random.uniform(0, 2), random.uniform(0, 2), random.uniform(1, 8), random.uniform(5, 30)])
    lift = random.gauss(0, 0.18)
    if ok: ps.append((q["id"], p))
    e("result", random.uniform(0.05, 0.6), step=2, id=q["id"], sport=q["sport"], ok=ok, error="" if ok else "too few cases", metric="rate", metric_kind="rate",
      focus_label="in the situation", baseline_label="otherwise", focus=0.3 + lift * 0.3, baseline=0.3, n_focus=random.randint(200, 50000), n_baseline=200000,
      lift=lift, p=p, consistency=random.random(), tries=random.choice([1, 1, 2]), secs=random.uniform(4, 20))
bar = bh_threshold([p for _, p in ps])
passed = [i for i, p in ps if p <= bar and random.random() > 0.4]
e("bar", 0.4, tested=len(Q), usable=len(ps), threshold_p=bar, passed=passed)
e("back", 0.2, step=2, summary=f"{len(ps)}/{len(Q)} answered; {len(passed)} clear the bar so far")
top = passed[:6]
e("decide", 3, step=3, tool="cross_examine", why="Six look real. Now the skeptic tries to explain each one away.", ids=top)
e("modal", 0.5, step=3, what=f"{len(top)} skeptics run control queries", containers=len(top), job="skeptic", ids=top)
surv = []
for i in top:
    s = random.random() > 0.35
    if s: surv.append(i)
    e("verdict", random.uniform(1, 3), step=3, id=i, survived=s, note="fake note", explanation="Fake boring explanation.", control="fake control")
e("decide", 2, step=4, tool="fact_check", why="Survivors go to the fact-checker: has anyone written about these?", ids=surv)
e("modal", 0.5, step=4, what=f"{len(surv)} fact-checkers search the web", containers=len(surv), job="checker", ids=surv)
for i in surv: e("novelty", random.uniform(1, 3), step=4, id=i, known=False, note="Nothing found.", sources=[])
for k, i in enumerate(surv[:3]):
    q = next(x for x in Q if x["id"] == i)
    e("decide", 2, step=5 + k, tool="publish", why="This one is real, new and a fan would argue about it.", id=i)
    e("card", 0.4, step=5 + k, card={"id": i, "sport": q["sport"], "question": q["question"], "headline": "FAKE: a sample headline for layout", "big_number": "+4.1 pts",
      "big_label": "sample label for layout only", "explainer": "Fixture text. Not a real finding.", "caveat": "Fixture.", "metric": "sample %", "kind": "rate", "format": "pct",
      "focus": {"label": "Situation", "value": 0.397, "n": 4211}, "baseline": {"label": "Otherwise", "value": 0.356, "n": 512331},
      "early": {}, "late": {}, "seasons": [{"season": 2005 + y, "focus": 0.39 + random.gauss(0, .01), "baseline": 0.356, "n_focus": 300, "n_baseline": 30000} for y in range(18)],
      "consistency": 0.83, "p": 1e-6, "p_adj": 4e-4, "tests_in_run": len(Q), "skeptic": {"explanation": "Fake explanation.", "control": "fake control", "survived": True, "effect_ratio": 0.8, "note": ""},
      "novelty": "new", "sources": [], "sql": "SELECT 1 -- fixture", "unit": "cases"})
e("decide", 2, step=9, tool="finish", why="Three solid cards. Stopping here.")
e("done", 0.5, summary="FIXTURE: fake summary for layout.", tested=len(Q), published=3)
json.dump({"id": "fixture", "prompt": "UI fixture (fake data)", "events": ev}, open(os.path.join(os.path.dirname(__file__), "..", "web", "runs", "fixture.json"), "w"))
print(len(ev), "events", round(t, 1), "s")
