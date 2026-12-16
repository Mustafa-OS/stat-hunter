# Stat Hunter

**An AI that hunts for sports stats nobody has noticed, across football, cricket and the NBA, and proves they're real before it shows you.**

Type a theme, or just "surprise me". A team of Claude agents proposes a hundred questions. Modal tests every one in parallel, each in its own container, against decades of real data: 5.2 million cricket balls, 4.5 million NBA shots and 44,000 football matches. The agents throw out the flukes, send a skeptic after the survivors, check the web for anything already known, and publish only what is **real, new and surprising** as shareable stat cards.

Built for the Pre-Christmas Hack (General track: *best AI agent built using Modal*).

**Try it:** https://mustafa-o-suleman--stat-hunter-web.us-east.modal.run
- [`?demo`](https://mustafa-o-suleman--stat-hunter-web.us-east.modal.run/?demo) replays a real run (recorded 16 Dec 2026, 4 minutes, 125 Modal containers), with the long waits shortened.
- Typing a theme and pressing **Start the hunt** runs a live hunt on Modal (about 4 minutes). Live hunts cost real API credit, so the public page runs one at a time and caps them per hour; if one is already running you join it.

## What the agent decides, what runs on Modal, what comes back

| | |
|---|---|
| **The agent decides** | The **lead** (Claude Opus 5.5, Tool Runner) plans the hunt: which sports and themes to scout, which questions to test, which near misses to sharpen with its own follow-ups, which candidates to cross-examine, what to fact-check, what to publish and when to stop. Every decision comes with a one-sentence `why`, shown live. |
| **What runs on Modal** | Every worker agent runs in its own container through `Function.map`: **scouts** (one per sport) read the database schema and propose questions; **analysts** (one per question, up to 120 at once) write DuckDB SQL, run it read-only over the data Volume and repair their own query when it fails; **skeptics** name the most likely boring explanation and run a control query; **fact-checkers** search the web. The lead itself runs as a spawned Modal job, and the page is served by a Modal ASGI app. |
| **What comes back** | Effect sizes, sample sizes, p-values, season-by-season splits, skeptic verdicts and sources, streamed to the page as events. The model never does the maths: `backend/stats.py` computes every number. |

## Why you can trust the cards

An agent that tests 100 questions will find 5 "significant" ones by pure luck. Stat Hunter is built around that problem:

1. **The luck bar.** Benjamini–Hochberg false-discovery control across *every* question tested in the run. Each extra test raises the bar for all the others, and you can watch it rise.
2. **Replication.** With millions of correlated rows almost anything looks significant, so a finding must also point the same way in significantly more seasons than chance (a sign test across seasons), and in both the early and late halves of the data.
3. **The skeptic.** A separate agent tries to explain each survivor away (a confounder: venue, game state, team strength) and runs a control query that holds it fixed. If the effect collapses, the finding dies.
4. **The fact-checker.** It searches the web. If the finding is already well known, it says so.
5. **The graveyard.** The results screen shows what didn't make it, and why.

Analysts must return a fixed shape (`grp, season_year, n, successes` or `n, total, total_sq`), so the model never does the statistics; it only decides what to count.

## Architecture

```
browser ──POST /api/hunt──► web (Modal ASGI) ──spawn──► hunt_fn: the lead (Claude Tool Runner)
   ▲                                                       │ tools: scout · add_questions · test ·
   │ GET /api/runs/{id}  (polls events)                    │        cross_examine · fact_check · publish · finish
   └──────────── modal.Dict ◄── events ────────────────────┤
                                                           ├─ scout_fn.map     (1 container per sport)
                                                           ├─ analyst_fn.map   (1 container per question, ≤120)
                                                           ├─ skeptic_fn.map   (control queries)
                                                           └─ checker_fn.map   (web search)
                                       Volume stat-hunter-data: cricket / football / nba .duckdb (read-only)
```

SQL written by agents runs in DuckDB **read-only**, with external file and network access disabled, a time limit and a row limit (`backend/sqlrun.py`).

## Data

| Sport | Source | Rows |
|---|---|---|
| Cricket | [Cricsheet](https://cricsheet.org) ball-by-ball: Tests, ODIs, T20Is, IPL (ODC-BY) | 5.2M deliveries, 11.4k matches |
| Football | [football-data.co.uk](https://www.football-data.co.uk): Premier League, La Liga, Bundesliga, Serie A, Ligue 1, 2000/01–2024/25 | 44k matches |
| NBA | [NocturneBear/NBA-Data-2010-2024](https://github.com/NocturneBear/NBA-Data-2010-2024) box scores (MIT); [DomSamangy/NBA_Shots_04_25](https://github.com/DomSamangy/NBA_Shots_04_25) shot locations | 456k player-games, 35k team-games, 4.5M shots |

## Run it

```bash
pip install modal duckdb pandas scipy anthropic
modal setup
modal secret create anthropic ANTHROPIC_API_KEY=sk-ant-...
./scripts/download.sh                 # ~1.9 GB of raw data
python backend/ingest.py              # builds data/db/*.duckdb and data/catalog.json
modal volume create stat-hunter-data && modal volume put stat-hunter-data data/db/ /db/
modal deploy backend/app.py           # prints the public URL
modal run backend/app.py --prompt "Anything. Surprise me."   # a hunt from the terminal, saved to web/runs/
```

The page also replays recorded hunts with no backend: `python3 -m http.server -d web 5200`, then open `http://localhost:5200/?demo`.

## Files

- `backend/lead.py`: the lead agent, its tools and the event stream.
- `backend/agents.py`: the scout, analyst, skeptic and fact-checker.
- `backend/stats.py`: trusted maths (tests, BH bar, replication, gauntlet), with tests in `tests/`.
- `backend/sqlrun.py`: the sandboxed SQL runner.
- `backend/app.py`: the Modal app (workers, lead job, web API).
- `backend/ingest.py`: raw downloads to DuckDB, plus the catalog the agents read.
- `web/`: the page (no build step). A WebGL particle swarm with one cloud per question flows through three columns: *the agent decides → runs on Modal → what comes back*.

## Made at the event, and before it

The design kit (`web/kit/`: tokens and the WebGL particle swarm) and the video template were prepared the night before as generic, idea-agnostic tools. Everything specific to Stat Hunter (data pipeline, agents, statistics, Modal app and page) was written on the day.

Built with Claude Code, Claude (Opus 5.5) and Modal.
