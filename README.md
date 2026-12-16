# Stat Hunter

**The AI research desk for sports broadcasters.** It finds stats nobody has said on air across football, cricket and the NBA, proves they're real, and hands over the graphic.

Press a sport for a niche question, or just type "surprise me". A lead Claude agent plans the hunt. 100+ worker agents, each in its own Modal container, test every question against 25 years of real data: 5.2M cricket balls, 4.5M NBA shots and 44k football matches. Skeptics and fact-checkers then kill the flukes. Only what's **real, new and surprising** ships, as a stat card and a 1080p on-air graphic with the SQL behind it.

Built solo at the Pre-Christmas Hack, General Track: *best AI agent built using Modal*.

**Video (2 min):** https://youtu.be/h4Fd26oU8yA · **Live:** https://mustafa-o-suleman--stat-hunter-web.us-east.modal.run · **Replay a real hunt:** [`?demo`](https://mustafa-o-suleman--stat-hunter-web.us-east.modal.run/?demo) (4 minutes, 125 Modal containers, long waits shortened)

Live hunts cost API credit, so the public page runs one at a time, at most 4 an hour and 12 a day. If the cap is reached, it plays a recording instead.

[![The home page: three sports, their leagues and the data behind each](docs/img/hero.jpg)](https://youtu.be/h4Fd26oU8yA)

| A live hunt | A stat lands, ready for air |
|---|---|
| ![](docs/img/hunt.jpg) | ![](docs/img/card.jpg) |
| **The graveyard: what failed, and why** | **On air, the SQL, and "Doubt it?"** |
| ![](docs/img/graveyard.jpg) | ![](docs/img/detail.jpg) |

## How it works

| | |
|---|---|
| **The agent decides** | The lead (Claude Opus 5.5, Tool Runner) picks the angles and the questions, which near misses to sharpen, what to cross-examine and fact-check, what to publish and when to stop. It gives a one-line `why` for every call, and the page shows it live. |
| **What runs on Modal** | Every worker has its own container via `Function.map`. **Scouts** propose questions. **Analysts** (up to 120 at once) write DuckDB SQL over a read-only Volume and fix their own queries when they fail. **Skeptics** run control queries. **Fact-checkers** search the web. The lead runs as a spawned Modal job, and the page is a Modal ASGI app. |
| **What comes back** | Effect sizes, sample sizes, p-values, season-by-season splits, skeptic verdicts and sources, streamed to the page. The model never does the maths: `backend/stats.py` does. |

**Doubt it?** Open any card and say what you think explains it. A fresh skeptic agent turns your doubt into a control query, runs it on Modal and answers in about 20 seconds.

## Why the cards can be trusted

Test 100 questions and about 5 will look significant by luck alone. So every card has to clear four checks:

1. **The luck bar:** Benjamini–Hochberg false-discovery control across every question in the run. Each new test raises the bar for all the others.
2. **Replication:** the effect points the same way in significantly more seasons than chance would give, and in both halves of the data.
3. **The skeptic:** a control query that holds the most likely boring explanation fixed.
4. **The fact-checker:** a web search for earlier reports. Findings that are already known get a badge or are dropped.

## Some findings

From six real hunts on 16 Dec 2026. The full traces are in `web/runs/`, and any of them can be replayed with `?demo=<id>`.

| | Finding | Numbers | Same direction |
|---|---|---|---|
| Cricket | A T20 batter is **31% more likely to be out on the ball after hitting a six** | 6.4% vs 4.9% of balls | 21 of 23 seasons |
| Cricket | **Run outs quadruple on the final ball of an ODI innings** | 7.4% vs 1.8% | 24 of 25 seasons |
| Cricket | **Boundaries halve on the first ball after the powerplay** | 17.5% vs 8.9% | 21 of 22 seasons |
| Football | **The final matchday has 22% fewer draws**, and the bookmakers miss it | 20.2% vs 26.1% | 19 of 25 seasons |
| Football | **A red card is 34% more likely when the bookies can't separate two teams** | 20.6% vs 15.4% | 24 of 25 seasons |
| NBA | **Teams that make their first shot win more often** (a marker, not a cause) | 52.4% vs 48.0% | 13 of 14 seasons |

## Architecture

```
browser ──POST /api/hunt──► web (Modal ASGI) ──spawn──► hunt_fn: the lead (Claude Tool Runner)
   ▲                                                       │ tools: scout · add_questions · test ·
   │ GET /api/runs/{id}  (polls events)                    │        cross_examine · fact_check · publish · finish
   └──────────── modal.Dict ◄── events ────────────────────┤
                                                           ├─ scout_fn.map     (1 container per sport, or per niche angle)
                                                           ├─ analyst_fn.map   (1 container per question, ≤120)
                                                           ├─ skeptic_fn.map   (control queries)
                                                           └─ checker_fn.map   (web search)
                                       Volume stat-hunter-data: cricket / football / nba .duckdb (read-only)

browser ──POST /api/challenge {card, doubt}──► web ──► skeptic_fn.remote  (one fresh container, ~20 s)
```

The SQL the agents write runs in DuckDB **read-only**, with no file or network access, a time limit and a row limit (`backend/sqlrun.py`).

## Data

| Sport | Source | Rows |
|---|---|---|
| Cricket | [Cricsheet](https://cricsheet.org) ball-by-ball: Tests, ODIs, T20Is, IPL (ODC-BY) | 5.2M deliveries |
| Football | [football-data.co.uk](https://www.football-data.co.uk): top five European leagues, 2000/01 to 2024/25 | 44k matches |
| NBA | [NocturneBear/NBA-Data-2010-2024](https://github.com/NocturneBear/NBA-Data-2010-2024) (MIT); [DomSamangy/NBA_Shots_04_25](https://github.com/DomSamangy/NBA_Shots_04_25) | 456k player-games, 4.5M shots |

## Run it

```bash
pip install modal duckdb pandas scipy anthropic
modal setup
modal secret create anthropic ANTHROPIC_API_KEY=sk-ant-...
./scripts/download.sh                 # ~1.9 GB of raw data
python backend/ingest.py              # builds data/db/*.duckdb and data/catalog.json
modal volume create stat-hunter-data && modal volume put stat-hunter-data data/db/ /db/
./scripts/deploy.sh                   # deploys the app and prints the public URL
modal run backend/app.py::main --prompt "Anything. Surprise me."   # a hunt from the terminal, saved to web/runs/
```

To replay recorded hunts with no backend: `python3 -m http.server -d web 5200`, then open `http://localhost:5200/?demo`.

**Files:** `backend/lead.py` (the lead agent and its tools) · `backend/agents.py` (scout, analyst, skeptic, fact-checker) · `backend/stats.py` (the maths, tested in `tests/`) · `backend/sqlrun.py` (sandboxed SQL) · `backend/app.py` (the Modal app) · `backend/ingest.py` (data to DuckDB) · `web/` (the page, no build step).

## Notes

- **Who it's for:** broadcasters' research desks, commentators, club media and sports newsrooms. It could be sold as a per-seat subscription for desks, an API that feeds a broadcaster's graphics system, and match-prep packs ordered by fixture.
- League logos are trademarks of their owners, shown only to name the competitions covered. Stat Hunter isn't affiliated with any of them. Photos are from Pixabay (`web/img/SOURCES.md`).
- The design kit (`web/kit/`) and the video template were prepared the night before as generic tools. Everything specific to Stat Hunter was written on the day, by me with Claude Code.
