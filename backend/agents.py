"""The worker agents. Each function is one unit of work that Modal runs in its own container."""
from __future__ import annotations

import json
import time

from common import SPORTS, ask_json, sport_schema
from sqlrun import run_sql
from stats import evaluate

# ------------------------------------------------------------------ scout
SCOUT_SYSTEM = """You are a scout for Stat Hunter, an AI research desk that finds sports stats nobody has said on air.
You get the schema of a real {sport} database and a brief from the lead. Propose testable questions.

A good question:
- compares two groups on one outcome, so it can be answered with data in this database (check the columns exist);
- is NICHE: the kind of thing only a die-hard, a commentator's researcher or a stats nerd would think to check.
  Pin it to an exact situation: a specific ball, over, minute band, scoreline, zone, shot type, dismissal type, venue type,
  kick-off slot, format, gender, season stretch or game state. "Do teams score more late in games?" is too broad;
  "Is the fifth ball of the 19th over more likely to take a wicket than the sixth?" is the level we want;
- would make a fan say "wait, really?" whichever way it comes out;
- is NOT common knowledge (no "home teams win more", "teams with more shots score more", "batting is easier in the powerplay");
- still has enough rows: the narrower group needs at least a few hundred cases across the seasons, so don't slice so thin it can't be tested.
Spread your questions across different tables and situations. No two questions about the same idea.

Niche angles this database can answer:
{niche}

{schema}"""

NICHE = {
    "cricket": """- the exact ball: ball_in_over 1..6, the ball after a wide or no-ball (free hit in limited overs), the ball after a dot/four/six, the last ball of an over or innings
- rare dismissals: stumped, caught and bowled, hit wicket, run out of the non-striker; which formats, overs or genders they cluster in
- the over itself: the 7th over after the powerplay, the 16th-20th, maidens, the first over of a new bowler, the same bowler twice in a row
- toss and venue: winning the toss and fielding at specific grounds or day-night formats, chasing under lights in the IPL
- men vs women, IPL vs T20I, Test innings 1-4, day 1 vs day 5 style splits, World Cup events vs bilateral series
- extras: wides and no-balls under pressure, byes and leg-byes against spin-heavy phases""",
    "football": """- scorelines: exact half-time scores (1-1, 2-0, 0-1 away) and what they turn into; comebacks from specific deficits
- kick-off slots (12:30, 15:00, 17:30, 20:00, 20:45) and midweek vs weekend; early-season vs run-in; the final matchday
- referees: card and penalty-style tendencies of named referees, cards for away vs home sides under specific officials
- odds vs reality: where bookmakers' implied chances are wrong (heavy favourites away, draws priced at given odds, specific leagues)
- discipline: a red card side, yellow counts, fouls vs corners, how often a team with fewer shots wins in each league
- attendance: big vs small crowds, empty-stadium seasons (2020/21) against the rest""",
    "nba": """- shot types: action_type (floaters, hook shots, fadeaways, step-backs, putbacks, alley-oops, bank shots) and how they change by quarter or zone
- court geography: left vs right corner 3, side of the floor, exact distance bands, backcourt heaves
- the clock: secs_left in a quarter (last 5 seconds, buzzer), quarter 1 vs 4, overtime
- schedule: rest_days (back-to-backs, 3+ days off), road trips, playoffs vs regular season
- positions: centres shooting threes, guards in the restricted area, bench vs starters, minutes bands
- box-score quirks: games with 0 free throws, triple-double-ish lines, plus-minus of players who foul out, turnovers vs assists""",
}

SCOUT_SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["questions"],
    "properties": {"questions": {"type": "array", "items": {
        "type": "object", "additionalProperties": False, "required": ["question", "hook"],
        "properties": {
            "question": {"type": "string", "description": "one sentence, a yes/no or bigger/smaller comparison between two groups"},
            "hook": {"type": "string", "description": "under 12 words: why a fan would care"},
        }}}},
}


def scout(sport: str, brief: str, n: int, angle: str = "") -> list[dict]:
    ask = f"Lead's brief: {brief}\n"
    if angle:
        ask += f"Your angle (stay inside it, go deep): {angle}\n"
    out, _ = ask_json(SCOUT_SYSTEM.format(sport=sport, niche=NICHE.get(sport, ""), schema=sport_schema(sport)),
                      ask + f"\nPropose exactly {n} questions.", SCOUT_SCHEMA, effort="low")
    return [{"sport": sport, **q} for q in out["questions"][:n]]


# ------------------------------------------------------------------ analyst
ANALYST_SYSTEM = """You are an analyst for Stat Hunter. You turn one sports question into ONE DuckDB SQL query over the database below.

The query MUST return one row per (grp, season_year) with exactly these columns:
  grp          'focus' or 'baseline'. focus = the situation in the question. baseline = the fair comparison.
  season_year  integer
  n            number of cases (the unit of observation, e.g. balls, shots, matches, player-games)
and then EITHER (a rate: the share of cases where something happens)
  successes    how many of the n cases had the outcome
OR (a mean: the average of a number per case)
  total        sum of the value
  total_sq     sum of value * value

Rules:
- Use only tables and columns in the schema. DuckDB syntax. One SELECT (CTEs allowed). No semicolons.
- Rows in neither group are filtered out (WHERE ... or CASE ... ELSE NULL then filter).
- Both groups use the same unit, the same outcome definition and the same filters, so the comparison is fair.
- Pick the clearest metric for a fan. Rates are best when the outcome is yes/no.
- If the question cannot be answered with this data, answer the closest honest version and say so in the labels.

Example (NBA, rate): are threes on Christmas Day more accurate?
SELECT CASE WHEN month(game_date) = 12 AND day(game_date) = 25 THEN 'focus' ELSE 'baseline' END AS grp,
       season_year, count(*) AS n, sum(made::INT) AS successes
FROM shots WHERE is_three GROUP BY ALL

Example (cricket, mean): do batters score faster in the over after a six?
WITH b AS (SELECT *, lag(is_six) OVER (PARTITION BY match_id, innings ORDER BY over, ball_in_over) AS prev_six FROM deliveries WHERE is_legal)
SELECT CASE WHEN prev_six THEN 'focus' ELSE 'baseline' END AS grp, season_year, count(*) AS n,
       sum(runs_off_bat) AS total, sum(runs_off_bat * runs_off_bat) AS total_sq
FROM b WHERE prev_six IS NOT NULL GROUP BY ALL

{schema}"""

ANALYST_SCHEMA = {
    "type": "object", "additionalProperties": False,
    "required": ["kind", "sql", "metric", "focus_label", "baseline_label", "unit"],
    "properties": {
        "kind": {"type": "string", "enum": ["rate", "mean"]},
        "sql": {"type": "string"},
        "metric": {"type": "string", "description": "short, e.g. '3-point %', 'runs per ball', 'goals per match'"},
        "focus_label": {"type": "string", "description": "2-5 words, e.g. 'Christmas Day'"},
        "baseline_label": {"type": "string", "description": "2-5 words, e.g. 'every other day'"},
        "unit": {"type": "string", "description": "what one case is, e.g. 'three-point attempt'"},
    },
}


def analyse(h: dict, max_tries: int = 3) -> dict:
    """h = {id, sport, question}. Writes SQL, runs it, repairs on failure. Returns a result dict."""
    t0 = time.time()
    system = ANALYST_SYSTEM.format(schema=sport_schema(h["sport"]))
    msgs, attempts, last_err = None, [], ""
    prompt = f"Question: {h['question']}"
    for i in range(max_tries):
        try:
            plan, msgs = ask_json(system, prompt, ANALYST_SCHEMA, effort="low", messages=msgs)
        except Exception as e:  # noqa: BLE001
            last_err = f"model error: {e}"
            break
        try:
            rows, secs = run_sql(h["sport"], plan["sql"])
        except RuntimeError as e:
            last_err = str(e)
            attempts.append({"sql": plan["sql"], "error": last_err})
            prompt = f"That query failed: {last_err}\nFix it and answer again."
            continue
        f = evaluate(rows, plan["kind"])
        if not f.ok and ("missing" in f.error or "grp must" in f.error or "outside" in f.error or "no rows" in f.error):
            last_err = f.error
            attempts.append({"sql": plan["sql"], "error": last_err})
            prompt = f"The query ran but the result is unusable: {last_err}\nFix it and answer again."
            continue
        return {**h, **plan, "finding": f.to_dict(), "ok": f.ok, "error": f.error, "tries": i + 1,
                "query_secs": round(secs, 2), "secs": round(time.time() - t0, 1), "attempts": attempts}
    return {**h, "ok": False, "error": last_err or "gave up", "tries": len(attempts) or 1,
            "secs": round(time.time() - t0, 1), "attempts": attempts, "finding": None}


# ------------------------------------------------------------------ skeptic
SKEPTIC_SYSTEM = """You are the skeptic for Stat Hunter. Your job is to kill findings that have a boring explanation.
You get a finding (the question, the SQL that produced it, and the numbers). Name the single most plausible boring explanation
(a confounder: e.g. Christmas games are between better teams; sixes come in the last overs; derbies have stricter referees),
then write ONE control query that holds that explanation fixed and asks whether the effect is still there.
Typical controls: restrict both groups to a like-for-like slice (same format/phase/opponent strength/minutes band), or compare within the same players or teams.

The control query uses exactly the same output contract as the original:
one row per (grp, season_year) with grp ('focus' or 'baseline'), season_year, n, and successes (rate) or total, total_sq (mean).
Keep the same kind ({kind}) and the same metric so the numbers are comparable.

{schema}"""

SKEPTIC_SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["explanation", "control", "sql"],
    "properties": {
        "explanation": {"type": "string", "description": "the boring explanation, one sentence"},
        "control": {"type": "string", "description": "how the control holds it fixed, one sentence"},
        "sql": {"type": "string"},
    },
}


def cross_examine(r: dict, max_tries: int = 2) -> dict:
    """r = an analyst result. Returns {id, explanation, control, survived, effect_ratio, controlled finding}."""
    f = r["finding"]
    system = SKEPTIC_SYSTEM.format(kind=r["kind"], schema=sport_schema(r["sport"]))
    prompt = (f"Question: {r['question']}\nMetric: {r['metric']} ({r['kind']}); focus = {r['focus_label']}, baseline = {r['baseline_label']}\n"
              f"Result: focus {f['focus']:.4g} (n={f['n_focus']:,}) vs baseline {f['baseline']:.4g} (n={f['n_baseline']:,}), p={f['p']:.2g}\n"
              f"SQL:\n{r['sql']}")
    if r.get("doubt"):
        prompt += ("\n\nA reader doubts this finding. Their suspicion, in their words: \"" + str(r["doubt"])[:300] + "\"\n"
                   "Test THAT suspicion: state it precisely as your explanation and write the control that holds it fixed. "
                   "If this data can't test it directly, say so in the explanation and test the closest thing it can.")
    msgs, err = None, ""
    for _ in range(max_tries):
        try:
            plan, msgs = ask_json(system, prompt, SKEPTIC_SCHEMA, effort="medium", messages=msgs)
            rows, _ = run_sql(r["sport"], plan["sql"])
        except Exception as e:  # noqa: BLE001
            err = str(e)
            prompt = f"That failed: {err}\nFix the control query."
            continue
        c = evaluate(rows, r["kind"])
        if not c.ok:
            err = c.error
            prompt = f"The control result is unusable: {err}\nFix the control query."
            continue
        ratio = c.effect / f["effect"] if f["effect"] else 0.0
        survived = ratio >= 0.5 and c.p < 0.05
        return {"id": r["id"], **plan, "survived": survived, "effect_ratio": ratio, "controlled": c.to_dict(),
                "note": (f"held up: {ratio:.0%} of the effect remained after the control. Control: {plan['control'].rstrip('.')}"
                         if survived else f"mostly explained away: {plan['explanation'].rstrip('.')} ({ratio:.0%} of the effect remains)")}
    return {"id": r["id"], "survived": None, "note": f"could not run a control: {err}", "explanation": "", "control": "", "sql": ""}


# ------------------------------------------------------------------ fact-checker
CHECK_SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["known", "note", "sources"],
    "properties": {
        "known": {"type": "boolean", "description": "true if this specific finding is already widely reported"},
        "note": {"type": "string", "description": "one sentence: what you found"},
        "sources": {"type": "array", "items": {"type": "string"}, "description": "up to 3 URLs you actually found"},
    },
}


CHECK_SYSTEM = """You check whether a sports stat is already well known, for Stat Hunter.
ALWAYS search the web before answering: run two or three web searches with different phrasings (the effect itself, and the situation plus the sport).
'Known' means this specific effect (same situation, same direction) is reported in articles, stats sites or research, not just that the topic exists.
If your searches find nothing specific, it is new. Only list URLs your searches actually returned."""


def fact_check(r: dict) -> dict:
    f = r["finding"]
    claim = (f"In {r['sport']}: {r['question']} Our data: {r['metric']} is {f['focus']:.4g} for {r['focus_label']} "
             f"vs {f['baseline']:.4g} for {r['baseline_label']} (n={f['n_focus']:,} vs {f['n_baseline']:,}).")
    tools = [{"type": "web_search_20260318", "name": "web_search", "max_uses": 4}]
    prompt = f"Search the web, then tell me whether this is already known.\n\n{claim}"
    try:
        for attempt in range(2):
            out, msgs = ask_json(CHECK_SYSTEM, prompt, CHECK_SCHEMA, effort="medium", tools=tools)
            searches = sum(1 for m in msgs if m["role"] == "assistant" for b in m["content"]
                           if getattr(b, "type", "") == "server_tool_use")
            if searches or attempt == 1:
                return {"id": r["id"], **out, "searches": searches}
            prompt = f"You must use the web_search tool at least twice before answering.\n\n{claim}"
    except Exception as e:  # noqa: BLE001
        return {"id": r["id"], "known": None, "note": f"check failed: {e}", "sources": [], "searches": 0}


if __name__ == "__main__":  # local smoke test: STAT_HUNTER_DATA=data/db python backend/agents.py
    import sys
    sport = sys.argv[1] if len(sys.argv) > 1 else "nba"
    qs = scout(sport, "Surprising effects of timing, pressure and fatigue.", 3)
    print(json.dumps(qs, indent=1))
    res = analyse({"id": "q1", **qs[0]})
    print(json.dumps({k: v for k, v in res.items() if k != "finding"}, indent=1)[:2000])
    print(json.dumps(res.get("finding"), indent=1)[:1500])
    assert SPORTS
