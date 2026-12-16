"""Raw downloads -> one DuckDB file per sport (data/db/<sport>.duckdb) + data/catalog.json.

Run locally: python backend/ingest.py
"""
from __future__ import annotations

import csv
import glob
import json
import os
import time

import duckdb
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
DB = os.path.join(ROOT, "data", "db")
CATALOG = os.path.join(ROOT, "data", "catalog.json")

# Human descriptions the scouts and analysts read. Anything not listed gets its name only.
DOCS = {
    "cricket": {
        "about": "Men's and women's international cricket (Tests from 2002ish, ODIs, T20Is) and the IPL, ball by ball, from Cricsheet.",
        "deliveries": ("One row per ball bowled.", {
            "match_id": "match key, joins to matches", "format": "Test, ODI, T20I or IPL", "gender": "male or female",
            "season": "season label like 2016/17", "season_year": "first year of the season (int)", "start_date": "match start date",
            "venue": "ground", "innings": "innings number (1-4 in Tests, 1-2 otherwise, super overs are 3+)",
            "over": "over number, 0-based (0 = first over)", "ball_in_over": "ball number within the over, 1-based, extras make it go past 6",
            "batting_team": "team batting", "bowling_team": "team bowling", "striker": "batter on strike", "non_striker": "batter at the other end",
            "bowler": "bowler", "runs_off_bat": "runs scored by the batter off this ball", "extras": "extra runs on this ball",
            "runs_total": "runs_off_bat + extras", "wides": "wide runs (null if not a wide)", "noballs": "no-ball runs (null if not a no-ball)",
            "byes": "byes", "legbyes": "leg byes", "is_legal": "true unless a wide or no-ball", "is_four": "boundary four",
            "is_six": "six", "is_dot": "no runs at all off the ball", "is_wicket": "a wicket fell on this ball (excludes retired hurt)",
            "wicket_type": "bowled, caught, lbw, run out, stumped, caught and bowled, hit wicket, ...",
            "player_dismissed": "who was out", "bowler_wicket": "wicket credited to the bowler (not run out etc.)",
        }),
        "matches": ("One row per match.", {
            "match_id": "match key", "format": "Test, ODI, T20I or IPL", "gender": "male or female", "season": "season label",
            "season_year": "first year of the season", "date": "first day", "event": "series or tournament name", "venue": "ground",
            "city": "city", "team1": "first listed team", "team2": "second listed team", "toss_winner": "team that won the toss",
            "toss_decision": "bat or field", "winner": "winning team (null for draw, tie or no result)", "outcome": "draw, tie, no result or null",
            "winner_runs": "margin in runs if the team batting first won", "winner_wickets": "margin in wickets if the chasing team won",
            "player_of_match": "player of the match", "balls_per_over": "balls per over (6)",
        }),
    },
    "football": {
        "about": "Every league match in the Premier League, La Liga, Bundesliga, Serie A and Ligue 1 from 2000/01 to 2024/25 (football-data.co.uk). Match-level only: goals, half-time score, shots, corners, fouls, cards, referee (mostly England) and pre-match betting odds.",
        "matches": ("One row per league match.", {
            "league": "Premier League, La Liga, Bundesliga, Serie A or Ligue 1", "season": "like 2023/24", "season_year": "first year of the season",
            "date": "match date", "kickoff": "kick-off time HH:MM (2019/20 onwards only)", "home_team": "home team", "away_team": "away team",
            "home_goals": "full-time home goals", "away_goals": "full-time away goals", "result": "H, D or A (full time)",
            "ht_home_goals": "half-time home goals", "ht_away_goals": "half-time away goals", "ht_result": "H, D or A at half time",
            "referee": "referee (mainly Premier League)", "attendance": "crowd (early Premier League seasons only)",
            "home_shots": "home shots", "away_shots": "away shots", "home_shots_on_target": "home shots on target",
            "away_shots_on_target": "away shots on target", "home_fouls": "fouls committed by home team", "away_fouls": "fouls committed by away team",
            "home_corners": "home corners", "away_corners": "away corners", "home_yellows": "home yellow cards", "away_yellows": "away yellow cards",
            "home_reds": "home red cards", "away_reds": "away red cards", "odds_home": "decimal odds for a home win (market average or best available)",
            "odds_draw": "decimal odds for a draw", "odds_away": "decimal odds for an away win",
            "p_home": "bookmaker implied probability of a home win (margin removed)", "p_draw": "implied probability of a draw", "p_away": "implied probability of an away win",
        }),
    },
    "nba": {
        "about": "NBA regular season and playoffs. Player and team box scores 2010-11 to 2023-24; every regular-season shot with its court location 2003-04 to 2024-25.",
        "player_games": ("One row per player per game (box score), regular season and playoffs 2010-11 to 2023-24.", {
            "season": "like 2015-16", "season_year": "first year of the season", "game_date": "date", "game_id": "game key",
            "is_playoffs": "playoff game", "team": "team abbreviation", "opponent": "opponent abbreviation", "is_home": "home game",
            "team_won": "the player's team won", "player_id": "player key", "player": "player name", "position": "listed position (often blank for bench players)",
            "starter": "started the game (position filled)", "minutes": "minutes played (decimal)", "played": "minutes > 0",
            "fgm": "field goals made", "fga": "field goals attempted", "fg3m": "threes made", "fg3a": "threes attempted", "ftm": "free throws made",
            "fta": "free throws attempted", "oreb": "offensive rebounds", "dreb": "defensive rebounds", "reb": "rebounds", "ast": "assists",
            "stl": "steals", "blk": "blocks", "tov": "turnovers", "pf": "personal fouls", "pts": "points", "plus_minus": "plus-minus",
        }),
        "team_games": ("One row per team per game, regular season and playoffs 2010-11 to 2023-24.", {
            "season": "like 2015-16", "season_year": "first year of the season", "game_date": "date", "game_id": "game key", "is_playoffs": "playoff game",
            "team": "abbreviation", "team_name": "full name", "opponent": "opponent abbreviation", "is_home": "home game", "won": "won the game",
            "pts": "points scored", "opp_pts": "points conceded", "fgm": "field goals made", "fga": "field goals attempted", "fg3m": "threes made",
            "fg3a": "threes attempted", "ftm": "free throws made", "fta": "free throws attempted", "oreb": "offensive rebounds", "dreb": "defensive rebounds",
            "reb": "rebounds", "ast": "assists", "tov": "turnovers", "stl": "steals", "blk": "blocks", "pf": "fouls committed", "pfd": "fouls drawn",
            "rest_days": "days since the team's previous game: 1 = second night of a back-to-back, 2 = one day off (null for a season opener)",
        }),
        "shots": ("One row per regular-season shot attempt, 2003-04 to 2024-25.", {
            "season": "like 2023-24", "season_year": "first year of the season", "game_date": "date", "game_id": "game key",
            "team": "shooting team's full name", "player_id": "player key", "player": "shooter", "position": "PG, SG, SF, PF, C ...",
            "position_group": "G, F or C", "home_team": "home team abbreviation", "away_team": "away team abbreviation",
            "made": "shot went in", "action_type": "e.g. Jump Shot, Driving Layup Shot, Dunk Shot", "shot_type": "2PT Field Goal or 3PT Field Goal",
            "is_three": "three-point attempt", "zone": "Restricted Area, In The Paint (Non-RA), Mid-Range, Left Corner 3, Right Corner 3, Above the Break 3, Backcourt",
            "side": "Left Side, Left Side Center, Center, Right Side Center, Right Side", "distance_band": "Less Than 8 ft., 8-16 ft., 16-24 ft., 24+ ft., Back Court Shot",
            "loc_x": "x on the court in feet, hoop at 0, -25 to 25", "loc_y": "y on the court in feet from the baseline", "distance": "shot distance in feet",
            "quarter": "period (5+ is overtime)", "secs_left": "seconds left in the period",
        }),
    },
}


def con_for(sport: str) -> duckdb.DuckDBPyConnection:
    os.makedirs(DB, exist_ok=True)
    path = os.path.join(DB, f"{sport}.duckdb")
    if os.path.exists(path):
        os.remove(path)
    return duckdb.connect(path)


# ---------------------------------------------------------------- cricket
FORMATS = {"tests": "Test", "odis": "ODI", "t20s": "T20I", "ipl": "IPL"}


def parse_info(path: str) -> dict:
    m: dict = {"teams": []}
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.reader(f):
            if len(row) < 3 or row[0] != "info":
                continue
            k, v = row[1], row[2]
            if k == "team":
                m["teams"].append(v)
            elif k == "date":
                m.setdefault("date", v.replace("/", "-"))
            elif k in ("gender", "season", "event", "venue", "city", "toss_winner", "toss_decision", "winner",
                       "winner_runs", "winner_wickets", "outcome", "player_of_match", "match_type", "balls_per_over"):
                m.setdefault(k, v)
    return m


def ingest_cricket() -> None:
    t0 = time.time()
    con = con_for("cricket")
    ball_files, rows = [], []
    for folder, fmt in FORMATS.items():
        for p in glob.glob(os.path.join(RAW, "cricsheet", folder, "*.csv")):
            name = os.path.basename(p)
            if name.endswith("_info.csv"):
                m = parse_info(p)
                t = m.pop("teams")
                rows.append({"match_id": int(name.split("_")[0]), "format": fmt, "team1": t[0] if t else None,
                             "team2": t[1] if len(t) > 1 else None, **m})
            elif name[0].isdigit():
                ball_files.append(p)
    matches = pd.DataFrame(rows)
    for c in ("winner_runs", "winner_wickets", "balls_per_over"):
        matches[c] = pd.to_numeric(matches.get(c), errors="coerce")
    matches["date"] = pd.to_datetime(matches["date"], errors="coerce")
    matches["season_year"] = pd.to_numeric(matches["season"].astype(str).str[:4], errors="coerce")
    matches = matches.drop(columns=["match_type"], errors="ignore")
    con.register("m", matches)
    con.execute("""CREATE TABLE matches AS SELECT match_id, format, gender, season, season_year::INT AS season_year,
        date::DATE AS date, event, venue, city, team1, team2, toss_winner, toss_decision, winner, outcome,
        winner_runs::INT AS winner_runs, winner_wickets::INT AS winner_wickets, player_of_match, balls_per_over::INT AS balls_per_over FROM m""")
    file_list = "[" + ", ".join("'" + f.replace("'", "''") + "'" for f in ball_files) + "]"
    con.execute(f"""CREATE TABLE deliveries AS
        SELECT d.match_id::BIGINT AS match_id, m.format, m.gender, d.season, TRY_CAST(left(d.season, 4) AS INT) AS season_year,
          d.start_date::DATE AS start_date, d.venue, d.innings::INT AS innings,
          split_part(d.ball, '.', 1)::INT AS over, split_part(d.ball, '.', 2)::INT AS ball_in_over,
          d.batting_team, d.bowling_team, d.striker, d.non_striker, d.bowler,
          d.runs_off_bat::INT AS runs_off_bat, d.extras::INT AS extras, (d.runs_off_bat::INT + d.extras::INT) AS runs_total,
          TRY_CAST(d.wides AS INT) AS wides, TRY_CAST(d.noballs AS INT) AS noballs, TRY_CAST(d.byes AS INT) AS byes, TRY_CAST(d.legbyes AS INT) AS legbyes,
          (d.wides IS NULL OR d.wides = '') AND (d.noballs IS NULL OR d.noballs = '') AS is_legal,
          d.runs_off_bat = '4' AND (d.non_boundary IS NULL OR d.non_boundary = '') AS is_four,
          d.runs_off_bat = '6' AS is_six,
          (d.runs_off_bat::INT + d.extras::INT) = 0 AS is_dot,
          coalesce(d.wicket_type, '') NOT IN ('', 'retired hurt', 'retired not out') AS is_wicket,
          nullif(d.wicket_type, '') AS wicket_type, nullif(d.player_dismissed, '') AS player_dismissed,
          coalesce(d.wicket_type, '') IN ('bowled', 'caught', 'lbw', 'stumped', 'caught and bowled', 'hit wicket') AS bowler_wicket
        FROM read_csv({file_list}, union_by_name = true, all_varchar = true) d
        JOIN matches m ON m.match_id = d.match_id::BIGINT""")
    report(con, "cricket", t0)


# ---------------------------------------------------------------- football
LEAGUES = {"E0": "Premier League", "SP1": "La Liga", "D1": "Bundesliga", "I1": "Serie A", "F1": "Ligue 1"}
ODDS = [("AvgH", "AvgD", "AvgA"), ("BbAvH", "BbAvD", "BbAvA"), ("B365H", "B365D", "B365A"), ("WHH", "WHD", "WHA"),
        ("IWH", "IWD", "IWA"), ("GBH", "GBD", "GBA"), ("LBH", "LBD", "LBA"), ("SBH", "SBD", "SBA")]
RENAME = {"HomeTeam": "home_team", "AwayTeam": "away_team", "FTHG": "home_goals", "FTAG": "away_goals", "FTR": "result",
          "HTHG": "ht_home_goals", "HTAG": "ht_away_goals", "HTR": "ht_result", "Referee": "referee", "Attendance": "attendance",
          "HS": "home_shots", "AS": "away_shots", "HST": "home_shots_on_target", "AST": "away_shots_on_target", "HF": "home_fouls",
          "AF": "away_fouls", "HC": "home_corners", "AC": "away_corners", "HY": "home_yellows", "AY": "away_yellows", "HR": "home_reds",
          "AR": "away_reds", "Time": "kickoff"}


def ingest_football() -> None:
    t0 = time.time()
    frames = []
    for p in sorted(glob.glob(os.path.join(RAW, "football", "*.csv"))):
        lg, s = os.path.basename(p)[:-4].split("_")
        try:
            df = pd.read_csv(p, encoding="latin-1", on_bad_lines="skip", dtype=str)
        except Exception as e:  # a few old files have stray bytes
            print("skip", p, e)
            continue
        df = df.dropna(subset=["HomeTeam"]) if "HomeTeam" in df else df.iloc[0:0]
        out = df.rename(columns=RENAME)
        out = out[[c for c in RENAME.values() if c in out.columns]].copy()
        for h, d, a in ODDS:
            if h in df.columns and df[h].notna().mean() > 0.5:
                out["odds_home"], out["odds_draw"], out["odds_away"] = df[h], df[d], df[a]
                break
        out["league"] = LEAGUES[lg]
        y = 2000 + int(s[:2]) if int(s[:2]) < 50 else 1900 + int(s[:2])
        out["season_year"], out["season"] = y, f"{y}/{str(y + 1)[2:]}"
        out["date"] = pd.to_datetime(df["Date"], dayfirst=True, errors="coerce", format="mixed")
        frames.append(out)
    df = pd.concat(frames, ignore_index=True)
    num = [c for c in df.columns if c.startswith(("home_", "away_", "ht_home", "ht_away", "odds_")) and c not in ("home_team", "away_team")] + ["attendance"]
    for c in num:
        if c in df.columns:
            df[c] = pd.to_numeric(df[c], errors="coerce")
    inv = 1 / df["odds_home"] + 1 / df["odds_draw"] + 1 / df["odds_away"]
    df["p_home"], df["p_draw"], df["p_away"] = (1 / df["odds_home"]) / inv, (1 / df["odds_draw"]) / inv, (1 / df["odds_away"]) / inv
    con = con_for("football")
    con.register("f", df)
    cols = ["league", "season", "season_year", "date", "kickoff", "home_team", "away_team", "home_goals", "away_goals", "result",
            "ht_home_goals", "ht_away_goals", "ht_result", "referee", "attendance", "home_shots", "away_shots", "home_shots_on_target",
            "away_shots_on_target", "home_fouls", "away_fouls", "home_corners", "away_corners", "home_yellows", "away_yellows",
            "home_reds", "away_reds", "odds_home", "odds_draw", "odds_away", "p_home", "p_draw", "p_away"]
    ints = {"season_year", "home_goals", "away_goals", "ht_home_goals", "ht_away_goals", "attendance", "home_shots", "away_shots",
            "home_shots_on_target", "away_shots_on_target", "home_fouls", "away_fouls", "home_corners", "away_corners",
            "home_yellows", "away_yellows", "home_reds", "away_reds"}
    sel = ", ".join(f"TRY_CAST({c} AS INT) AS {c}" if c in ints else ("date::DATE AS date" if c == "date" else c) for c in cols)
    con.execute(f"CREATE TABLE matches AS SELECT {sel} FROM f WHERE home_goals IS NOT NULL ORDER BY date")
    report(con, "football", t0)


# ---------------------------------------------------------------- nba
def ingest_nba() -> None:
    t0 = time.time()
    con = con_for("nba")
    box = os.path.join(RAW, "nba_box")
    con.execute(f"""CREATE TABLE team_games AS
      WITH t AS (
        SELECT *, false AS is_playoffs FROM read_csv('{box}/regular_season_totals_2010_2024.csv', all_varchar = true)
        UNION ALL BY NAME
        SELECT *, true AS is_playoffs FROM read_csv('{box}/play_off_totals_2010_2024.csv', all_varchar = true))
      SELECT SEASON_YEAR AS season, left(SEASON_YEAR, 4)::INT AS season_year, GAME_DATE::TIMESTAMP::DATE AS game_date,
        GAME_ID::BIGINT AS game_id, is_playoffs, TEAM_ID::BIGINT AS team_id, TEAM_ABBREVIATION AS team, TEAM_NAME AS team_name,
        split_part(MATCHUP, ' ', 3) AS opponent, MATCHUP LIKE '%vs.%' AS is_home, WL = 'W' AS won,
        PTS::INT AS pts, (PTS::DOUBLE - PLUS_MINUS::DOUBLE)::INT AS opp_pts, FGM::INT AS fgm, FGA::INT AS fga, FG3M::INT AS fg3m,
        FG3A::INT AS fg3a, FTM::INT AS ftm, FTA::INT AS fta, OREB::INT AS oreb, DREB::INT AS dreb, REB::INT AS reb, AST::INT AS ast,
        TOV::DOUBLE::INT AS tov, STL::INT AS stl, BLK::INT AS blk, PF::INT AS pf, PFD::INT AS pfd
      FROM t""")
    con.execute("""CREATE OR REPLACE TABLE team_games AS SELECT *,
        date_diff('day', lag(game_date) OVER (PARTITION BY team, season ORDER BY game_date), game_date) AS rest_days
        FROM team_games ORDER BY game_date, game_id""")
    con.execute(f"""CREATE TABLE player_games AS
      WITH b AS (
        SELECT *, false AS is_playoffs FROM read_csv('{box}/regular_season_box_scores_2010_2024_part_*.csv', union_by_name = true, all_varchar = true)
        UNION ALL BY NAME
        SELECT *, true AS is_playoffs FROM read_csv('{box}/play_off_box_scores_2010_2024.csv', all_varchar = true))
      SELECT b.season_year AS season, left(b.season_year, 4)::INT AS season_year, b.game_date::DATE AS game_date, b.gameId::BIGINT AS game_id,
        b.is_playoffs, b.teamTricode AS team, tg.opponent, tg.is_home, tg.won AS team_won, b.personId::BIGINT AS player_id,
        b.personName AS player, nullif(b.position, '') AS position, coalesce(b.position, '') <> '' AS starter,
        coalesce(TRY_CAST(split_part(b.minutes, ':', 1) AS DOUBLE) + TRY_CAST(split_part(b.minutes, ':', 2) AS DOUBLE) / 60, 0) AS minutes,
        coalesce(TRY_CAST(split_part(b.minutes, ':', 1) AS DOUBLE), 0) + coalesce(TRY_CAST(split_part(b.minutes, ':', 2) AS DOUBLE), 0) > 0 AS played,
        b.fieldGoalsMade::INT AS fgm, b.fieldGoalsAttempted::INT AS fga, b.threePointersMade::INT AS fg3m, b.threePointersAttempted::INT AS fg3a,
        b.freeThrowsMade::INT AS ftm, b.freeThrowsAttempted::INT AS fta, b.reboundsOffensive::INT AS oreb, b.reboundsDefensive::INT AS dreb,
        b.reboundsTotal::INT AS reb, b.assists::INT AS ast, b.steals::INT AS stl, b.blocks::INT AS blk, b.turnovers::INT AS tov,
        b.foulsPersonal::INT AS pf, b.points::INT AS pts, TRY_CAST(b.plusMinusPoints AS DOUBLE)::INT AS plus_minus
      FROM b LEFT JOIN team_games tg ON tg.game_id = b.gameId::BIGINT AND tg.team = b.teamTricode""")
    shots = os.path.join(RAW, "nba_shots")
    con.execute(f"""CREATE TABLE shots AS
      SELECT SEASON_2 AS season, SEASON_1::INT - 1 AS season_year, strptime(GAME_DATE, '%m-%d-%Y')::DATE AS game_date,
        GAME_ID::BIGINT AS game_id, TEAM_NAME AS team, PLAYER_ID::BIGINT AS player_id, PLAYER_NAME AS player, POSITION AS position,
        POSITION_GROUP AS position_group, HOME_TEAM AS home_team, AWAY_TEAM AS away_team, upper(SHOT_MADE) = 'TRUE' AS made,
        ACTION_TYPE AS action_type, SHOT_TYPE AS shot_type, SHOT_TYPE LIKE '3PT%' AS is_three, BASIC_ZONE AS zone,
        ZONE_NAME AS side, ZONE_RANGE AS distance_band, LOC_X::DOUBLE AS loc_x, LOC_Y::DOUBLE AS loc_y, SHOT_DISTANCE::INT AS distance,
        QUARTER::INT AS quarter, MINS_LEFT::INT * 60 + SECS_LEFT::INT AS secs_left
      FROM read_csv('{shots}/NBA_*_Shots.csv', union_by_name = true, all_varchar = true)""")
    report(con, "nba", t0)


# ---------------------------------------------------------------- catalog
def report(con: duckdb.DuckDBPyConnection, sport: str, t0: float) -> None:
    for (t,) in con.execute("SELECT table_name FROM information_schema.tables WHERE table_schema = 'main' AND table_type = 'BASE TABLE'").fetchall():
        n = con.execute(f'SELECT count(*) FROM "{t}"').fetchone()[0]
        print(f"{sport}.{t}: {n:,} rows")
    con.close()
    print(f"{sport} done in {time.time() - t0:.1f}s")


def build_catalog() -> dict:
    cat = {}
    for sport, docs in DOCS.items():
        if not os.path.exists(os.path.join(DB, f"{sport}.duckdb")):
            continue
        con = duckdb.connect(os.path.join(DB, f"{sport}.duckdb"), read_only=True)
        tables = []
        for (t,) in con.execute("SELECT table_name FROM information_schema.tables WHERE table_schema = 'main' AND table_type = 'BASE TABLE' ORDER BY 1").fetchall():
            desc, coldocs = docs.get(t, ("", {}))
            cols = []
            for name, typ in con.execute(f"SELECT column_name, data_type FROM information_schema.columns WHERE table_name = '{t}' ORDER BY ordinal_position").fetchall():
                if typ in ("VARCHAR",):
                    ex = [r[0] for r in con.execute(f'SELECT "{name}" FROM "{t}" WHERE "{name}" IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC LIMIT 4').fetchall()]
                    sample = ", ".join(str(e) for e in ex)
                elif typ in ("BOOLEAN",):
                    sample = "true/false"
                else:
                    lo, hi = con.execute(f'SELECT min("{name}"), max("{name}") FROM "{t}"').fetchone()
                    sample = f"{lo} .. {hi}"
                cols.append({"name": name, "type": typ, "desc": coldocs.get(name, ""), "sample": sample})
            n = con.execute(f'SELECT count(*) FROM "{t}"').fetchone()[0]
            tables.append({"name": t, "rows": n, "desc": desc, "columns": cols})
        cat[sport] = {"about": docs["about"], "tables": tables}
        con.close()
    with open(CATALOG, "w") as f:
        json.dump(cat, f, indent=1, default=str)
    return cat


if __name__ == "__main__":
    import sys
    which = sys.argv[1:] or ["football", "nba", "cricket"]
    for s in which:
        {"cricket": ingest_cricket, "football": ingest_football, "nba": ingest_nba}[s]()
    build_catalog()
    print("catalog written")
