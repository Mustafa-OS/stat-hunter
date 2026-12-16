# Stat Hunter

**The AI research desk for sports broadcasters: it finds stats nobody has said on air, across football, cricket and the NBA, proves they're real, and hands over the graphic.**

Type a theme, or just "surprise me". A team of Claude agents proposes a hundred questions. Modal tests every one in parallel, each in its own container, against decades of real data: 5.2 million cricket balls, 4.5 million NBA shots and 44,000 football matches. The agents throw out the flukes, send a skeptic after the survivors, check the web for anything already known, and publish only what is **real, new and surprising** as stat cards and 1080p on-air graphics.

Built for the Pre-Christmas Hack (General track: *best AI agent built using Modal*).

**Try it:** https://mustafa-o-suleman--stat-hunter-web.us-east.modal.run
- [`?demo`](https://mustafa-o-suleman--stat-hunter-web.us-east.modal.run/?demo) replays a real run (recorded 16 Dec 2026, 4 minutes, 125 Modal containers), with the long waits shortened.
- Pressing a sport tile deals a specific niche question ("Is a stumping more likely on the ball after a wide?"), a new one on every press, and the page takes on that sport's colours. The lead tests your exact question first, then hunts the niches around it.
- Typing a theme and pressing **Start the hunt** runs a live hunt on Modal (about 4 minutes). Live hunts cost real API credit, so the public page runs one at a time, at most 4 an hour and 12 a day; if one is already running you join it, and if the cap is reached it plays the recording instead.

![The landing page: three sports, their leagues and the data behind each](docs/img/hero.jpg)

![A live hunt: questions coloured by sport, Modal containers running them, and every answer plotted against the luck bar](docs/img/hunt.jpg)

| A stat lands, ready for air | Tonight's pack |
|---|---|
| ![](docs/img/card.jpg) | ![](docs/img/results.jpg) |
| **The graveyard** | **On air, the evidence, and "Doubt it?"** |
| ![](docs/img/graveyard.jpg) | ![](docs/img/detail.jpg) |

## Who it's for

Every broadcast needs a stat the audience hasn't heard. Today a researcher finds one by hand: a hunch, a query, a spreadsheet, and no time to check whether it's luck or already all over the internet. Stat Hunter does that work in minutes and shows its proof.

- **Broadcasters' research desks** prepare stats for commentators and graphics before every match.
- **Commentators and pundits** get a line they can say with confidence, with the numbers behind it.
- **Club media, sports newsrooms and fantasy or betting content teams** need fresh, checked angles every day.

**How it would make money.** A per-seat subscription for desks, priced per hunt; an API that drops verified cards straight into a broadcaster's graphics system; and match-prep packs ordered by fixture ("Arsenal v Chelsea, Saturday"). The costs are Claude tokens and Modal seconds: a hunt today uses about 12 minutes of analyst work spread over 100+ containers, finished in about 5 minutes.

**What's next.** Fixture-based match prep, more competitions and player-tracking data, and graphics templates in each broadcaster's own brand.

The league logos on the page are trademarks of their owners and only show which competitions the data covers. Stat Hunter isn't affiliated with any of them. Photos are from Pixabay (sources in `web/img/SOURCES.md`).

## What it found today

Six real hunts on 16 Dec 2026. Every number below came from SQL over the data, and every card cleared the luck bar, the season test and the skeptic.

**"Anything. Surprise me."**: 106 questions tested in 125 Modal containers, 3 published.

| | Finding | Numbers | Same direction |
|---|---|---|---|
| Cricket | A T20 batter is **31% more likely to get out on the ball after hitting a six** than on the ball after a four. | 6.4% vs 4.9% of balls (52k vs 147k balls). Comparing the same batter in the same over, the gap got bigger. | 21 of 23 seasons |
| Cricket | **Stumpings make up 70% more of the dismissals in women's T20Is** than in men's. | 5.1% vs 3.0% of dismissals (27k vs 47k). Restricting to full-member nations made the gap bigger. | 16 of 18 seasons |
| NBA | **Teams that make their first shot of the game win more often.** | 52.4% vs 48.0% (33k team-games). 87% of the gap remains between evenly matched teams. It's a marker, not a cause. | 13 of 14 seasons |

**"Football: referees, kick-off times and the bookies. What do fans get wrong?"**: 40 questions tested, 2 published.

| | Finding | Numbers | Same direction |
|---|---|---|---|
| Football | **When the bookies can't separate two teams, a red card is 34% more likely.** | 20.6% vs 15.4% of matches (3.6k vs 9.2k). | 24 of 25 seasons |
| Football | **Bookies slightly underrate Europe's giant clubs** rather than overrate them. The fact-checker found this in academic work, and the card says so. | Giants win 2.1 points more often than their odds imply (12k matches). | 21 of 25 seasons |

Kick-off times turned out to be the myth: lunchtime, Monday-night and evening slots made no reliable difference.

**"Anything. Surprise me."**, second run: 113 questions tested in 141 Modal containers over 22 decisions by the lead. The skeptics held 7 and explained away 11. The fact-checkers found 6 of the 7 survivors already reported, so the football findings were dropped and two cards carry an "already known" badge.

| | Finding | Numbers | Same direction |
|---|---|---|---|
| Cricket | **The first ball of a new spell rarely takes a wicket.** New, according to the fact-checker. | 4.6% vs 5.2% of balls (157k vs 778k). Against the first ball of overs that continue a spell, 70% of the gap remains. | 21 of 23 seasons |
| Cricket | **After a six, the next ball is the most dangerous.** The first run found this too, independently. | 6.2% vs 4.8% of balls. In death overs only, 87% of the gap remains. | 21 of 23 seasons |
| NBA | **Same shooter, same game: mid-range jumpers fade by the fourth quarter.** | 38.5% vs 40.9% (234k vs 299k shots). The gap grows when the same player is compared with himself in the same game. | 21 of 22 seasons |

All three runs' full traces are in `web/runs/`, and the page can replay any of them (`?demo=130212-0b4d` for the second run).

## What the agent decides, what runs on Modal, what comes back

| | |
|---|---|
| **The agent decides** | The **lead** (Claude Opus 5.5, Tool Runner) plans the hunt: which sports and themes to scout, which questions to test, which near misses to sharpen with its own follow-ups, which candidates to cross-examine, what to fact-check, what to publish and when to stop. Every decision comes with a one-sentence `why`, shown live. |
| **What runs on Modal** | Every worker agent runs in its own container through `Function.map`: **scouts** (one per sport, or on a one-sport hunt one per niche angle the lead picks, like "rare dismissals" or "the exact ball") read the database schema and propose questions; **analysts** (one per question, up to 120 at once) write DuckDB SQL, run it read-only over the data Volume and repair their own query when it fails; **skeptics** name the most likely boring explanation and run a control query; **fact-checkers** search the web. The lead itself runs as a spawned Modal job, and the page is served by a Modal ASGI app. |
| **What comes back** | Effect sizes, sample sizes, p-values, season-by-season splits, skeptic verdicts and sources, streamed to the page as events. The model never does the maths: `backend/stats.py` computes every number. |

## Watch the agents work

- **The agent team** runs across the top of the page: the lead, the scouts, the analysts, the skeptics and the fact-checkers. Each box lights up while its agents are running, counts how many Modal containers it has launched, and says what it is doing ("6 running · 3 done", "2 new · 1 known"). Hover a box to see what that agent does.
- **Click any question** (a cloud of particles, or a tag) to see which agents worked on it: who proposed it, how many tries the analyst needed to get working SQL and how long it took, what came back, whether it cleared the luck bar, and what the skeptic and fact-checker concluded.
- **The lead's trail.** When the hunt ends, the results page lists every call the lead agent made, in its own words, next to what it sent to Modal and what came back.
- **Challenge a stat.** Open any card and tell the skeptic what you think explains it ("it's just team strength", "home advantage"). A fresh skeptic agent starts in its own Modal container, turns your doubt into a control query, runs it over the real data and reports back in about 20 seconds, with the numbers and the SQL. For example, "home advantage explains it" against the NBA first-shot card: restricted to road teams only, teams that made their first shot still won 44.9% against 40.3%, in 13 of 14 seasons.

## Why you can trust the cards

An agent that tests 100 questions will find 5 "significant" ones by pure luck. Stat Hunter is built around that problem:

1. **The luck bar.** Benjamini–Hochberg false-discovery control across *every* question tested in the run. Each extra test raises the bar for all the others, and you can watch it rise.
2. **Replication.** With millions of correlated rows almost anything looks significant, so a finding must also point the same way in significantly more seasons than chance (a sign test across seasons), and in both the early and late halves of the data.
3. **The skeptic.** A separate agent tries to explain each survivor away (a confounder: venue, game state, team strength) and runs a control query that holds it fixed. If the effect collapses, the finding dies.
4. **The fact-checker.** It searches the web. If the finding is already well known, it says so.
5. **The graveyard.** The results screen shows what didn't make it, and why.

Analysts must return a fixed shape (`grp, season_year, n, successes` or `n, total, total_sq`), so the model never does the statistics; it only decides what to count.

**"Football: what do fans and pundits get wrong about the Premier League and Europe's top leagues?"**: 44 questions tested in 63 Modal containers, 3 published, 2 of them new. Replay: [`?demo=133706-c4e6`](https://mustafa-o-suleman--stat-hunter-web.us-east.modal.run/?demo=133706-c4e6).

| | Finding | Numbers | Same direction |
|---|---|---|---|
| Football | **The final matchday has 22% fewer draws**, and the bookmakers miss it. | 20.2% of final-day games end level vs 26.1% the rest of the season (1,187 games). The odds overprice final-day draws by 4.4 points. 88% of the gap survives the skeptic's "it's every end-of-season game" control. | 19 of 25 seasons |
| Football | **Winning the corner count by 5+ means a team underperformed its odds.** | 0.26 points per game below what the pre-match odds expected (11,878 team-games); teams that lost the corner count beat their odds by 0.14. 64% survives a control for the score. | 25 of 25 seasons |
| Football | A 1-0 half-time home lead while being outshot is fragile (already known). | Won 63.9% vs 77.2% for leaders who were outshooting (4,227 games). | 24 of 25 seasons |

![The football hunt's pack: three football cards](docs/img/football.jpg)

**"Cricket, the niche stuff: the exact ball, rare dismissals, free hits, the toss"**: a one-sport hunt. The lead split cricket into 5 niche angles (the exact ball, rare dismissals, free hits and no-balls, the toss, over-by-over patterns), one scout container each. 43 questions tested in 61 Modal containers, 4 published, all new. Replay: [`?demo=140919-6d44`](https://mustafa-o-suleman--stat-hunter-web.us-east.modal.run/?demo=140919-6d44).

| | Finding | Numbers | Same direction |
|---|---|---|---|
| Cricket | **An IPL bowler's first ball of the match rarely takes a wicket.** | 3.0% vs 5.0% for the first ball of his later overs, same over numbers (9.7k vs 33k balls). 73% survives a middle-overs-only control. | 18 of 18 seasons |
| Cricket | **Boundaries halve on the first ball after the powerplay.** | 17.5% of last powerplay balls go for four or six, 8.9% of the first balls of over 7 (9.6k each, men's T20Is and IPL). | 21 of 22 seasons |
| Cricket | **Run outs quadruple on the final ball of an ODI innings.** | 7.4% vs 1.8% for balls 1-5 of the 50th over (2.2k vs 11k balls). | 24 of 25 seasons |
| Cricket | **Stumpings are 70% more common in women's T20Is.** | 5.1% vs 3.0% of wickets. | 16 of 18 seasons |

**"Cricket: Is a stumping more likely on the ball after a wide?"**: one specific question, dealt by pressing the Cricket tile. The lead tested it first in 6 variants (men's T20, ODIs, Tests, women's, spin only), then sent 5 scouts to the neighbouring niches. 36 questions tested in 49 Modal containers. The answer came out the other way: a stumping is about half as likely after a wide, and in men's T20 the gap is explained by pace bowlers bowling most of the wides. Replay: [`?demo=142537-597f`](https://mustafa-o-suleman--stat-hunter-web.us-east.modal.run/?demo=142537-597f).

| | Finding | Numbers | Same direction |
|---|---|---|---|
| Cricket | **After a wide, stumpings halve in women's cricket.** | 0.10% vs 0.22% of balls (39k vs 794k), and it held when comparing balls within the same over. | 19 of 21 seasons |
| Cricket | **Hit for six, ODI bowlers spray the next one wide.** | 2.60% wides on the next ball vs 2.28% after a dot (18k vs 758k balls). | 18 of 25 seasons |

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
- `scripts/save_run.py`: start a live hunt and save it as a replayable recording in `web/runs/`.
- `scripts/deploy.sh`: deploy to Modal and retire containers still running old code.
- `web/`: the page (no build step). A WebGL particle swarm with one cloud per question flows through three columns: *the agent decides → runs on Modal → what comes back*.

## Made at the event, and before it

The design kit (`web/kit/`: tokens and the WebGL particle swarm) and the video template were prepared the night before as generic, idea-agnostic tools. Everything specific to Stat Hunter (data pipeline, agents, statistics, Modal app and page) was written on the day.

Built with Claude Code, Claude (Opus 5.5) and Modal.
