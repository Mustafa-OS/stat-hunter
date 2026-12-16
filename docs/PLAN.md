# Stat Hunter: build plan (16 Dec, code freeze 16:00)

**Pitch:** "Find me something about sport that nobody knows." A team of Claude agents dreams up hundreds of questions across football, cricket and the NBA. Modal tests every one against decades of real data, each in its own sandbox. A skeptic tries to kill every finding, a fact-checker searches the web to see whether it's already known, and only the survivors become stat cards.

**General track brief, mapped:** the agent decides which questions to ask, what to dig into and what to publish. Modal runs the analyst fan-out (one container and one Sandbox per question) and the skeptic's robustness checks. What comes back: effect sizes, p-values, verdicts and sources.

## The agents

| Agent | Model | Where it runs | Job |
|---|---|---|---|
| **Lead** | claude-opus-5-5, effort medium, Tool Runner | Modal function `hunt_job` | Plans the hunt, picks sports and themes, decides what to vet, check and publish, and when to stop |
| **Scouts** (one per sport) | opus-5-5, effort low, structured output | Modal `.map` | Turn the sport's data catalog into 40 testable, surprising questions |
| **Analysts** (one per question) | opus-5-5, effort low | Modal `.map`, each with its own **Sandbox** | Write DuckDB SQL, run it in a no-network Sandbox, repair on error (up to 3 tries), return two groups |
| **Skeptic** (one per finding) | opus-5-5, effort low | Modal `.map` + Sandbox | Re-runs the finding on the early and late halves of the data and tests one alternative explanation |
| **Fact-checker** | opus-5-5 with `web_search` | Modal `.map` | "Has anyone reported this?" Returns known or new, with sources |
| **Editor** | the Lead itself | — | Writes the card: headline, big number, one sentence, a caveat |

**Trusted maths, never the LLM:** every analyst query must return exactly two rows: the focus group first, then the baseline. For a rate the columns are `grp, n, successes`; for a mean they are `grp, n, mean, sd`. `stats.py` computes the effect, the p-value (two-proportion z or Welch), and a Benjamini–Hochberg bar across *every* question tested in the run. The more the agents test, the higher the bar.

## Data (in `data/`, gitignored; Modal Volume `stat-hunter` at `/data`)

| Sport | Tables | Source |
|---|---|---|
| cricket | `deliveries`, `matches` | Cricsheet csv2: Tests, ODIs, T20Is, IPL (ODC-BY) |
| football | `matches` | football-data.co.uk: EPL, La Liga, Bundesliga, Serie A, Ligue 1, 2000/01–2024/25 |
| nba | `player_games`, `team_games`, `shots` | NocturneBear box scores 2010–24 (MIT); DomSamangy shots 2004–25 |

`ingest.py` writes `/data/<sport>.duckdb` and `data/catalog.json`, which lists each table's columns and meanings and is what scouts and analysts read. Sandboxes open the DuckDB file read-only with external access disabled.

## Event stream (UI contract)

Run events are stored in `modal.Dict` `stat-hunter-runs[run_id]`. The page polls `GET /api/runs/{id}?since=n`. Every event has `t` (seconds since start) and `kind`:

```
phase {name: scouting|hunting|vetting|checking|publishing|done}
decide {step, tool, why}    modal {step, what, containers}    back {step, summary}
hypotheses {items: [{id, sport, question, metric}]}
result {id, sport, ok, effect, p, surprise, focus, baseline}     bar {tested, threshold_p}
verdict {id, robust, note}    novelty {id, known, note, sources: [url]}
card {see Card below}    done {summary}    error {message}
```

**Card:** `{id, sport, headline, big_number, big_label, explainer, caveat, metric, format: "pct"|"num", focus: {label, value, n}, baseline: {label, value, n}, early: {focus, baseline}, late: {focus, baseline}, p_adj, novelty: "new"|"known", sources: [url], sql}`

## Timeline

| Time | Piece |
|---|---|
| 11:45 | ingest → parquet + DuckDB + catalog; `stats.py` with tests |
| 12:30 | Sandbox SQL runner + analysts on Modal; smoke test on 5 questions |
| 13:15 | scouts, skeptic, fact-checker, Lead loop; full run from the CLI |
| 14:15 | web API + the page (swarm states, the bar, the gauntlet, cards, trace lanes) |
| 15:15 | record a real run for `?demo`; README; push before 16:00 |
| 16:00 | render the film, submit by 16:30 |

**Cut order if behind:** follow-ups, then the fact-checker, then the skeptic's alternative-explanation check. Never cut the analysts, the bar or the cards.
