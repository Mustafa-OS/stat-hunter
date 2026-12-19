# Stat Hunter: more detail

The longer notes behind the [README](../README.md).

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

The SQL the agents write runs in DuckDB read-only, with no file or network access, a time limit and a row limit ([`backend/sqlrun.py`](../backend/sqlrun.py)).

## Files

- [`backend/lead.py`](../backend/lead.py): the lead agent and its tools
- [`backend/agents.py`](../backend/agents.py): scout, analyst, skeptic, fact-checker
- [`backend/stats.py`](../backend/stats.py): the maths, tested in [`tests/`](../tests/)
- [`backend/sqlrun.py`](../backend/sqlrun.py): sandboxed SQL
- [`backend/app.py`](../backend/app.py): the Modal app
- [`backend/ingest.py`](../backend/ingest.py): data to DuckDB
- [`web/`](../web/): the page, no build step

## Who it's for

Broadcasters' research desks, commentators, club media and sports newsrooms. It could be sold as a per-seat subscription for desks, an API that feeds a broadcaster's graphics system, and match-prep packs ordered by fixture.
