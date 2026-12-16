"""Run agent-written SQL safely: read-only, no files or network, time-limited, row-limited."""
from __future__ import annotations

import os
import threading
import time

import duckdb

from common import DATA_DIR

MAX_ROWS = 2000
_cons: dict[str, duckdb.DuckDBPyConnection] = {}
_lock = threading.Lock()


def _con(sport: str) -> duckdb.DuckDBPyConnection:
    with _lock:
        if sport not in _cons:
            c = duckdb.connect(os.path.join(DATA_DIR, f"{sport}.duckdb"), read_only=True,
                               config={"threads": 4})
            c.execute("SET enable_external_access = false")
            c.execute("SET lock_configuration = true")
            _cons[sport] = c
        return _cons[sport]


def run_sql(sport: str, sql: str, timeout: float = 40.0) -> tuple[list[dict], float]:
    """Returns (rows, seconds). Raises RuntimeError with a short message on failure."""
    s = sql.strip().rstrip(";")
    low = s.lower()
    if not (low.startswith("select") or low.startswith("with")) or ";" in s:
        raise RuntimeError("only a single SELECT (or WITH ... SELECT) statement is allowed")
    con = _con(sport).cursor()
    timer = threading.Timer(timeout, con.interrupt)
    t0 = time.time()
    timer.start()
    try:
        cur = con.execute(s)
        cols = [d[0] for d in cur.description]
        rows = cur.fetchmany(MAX_ROWS + 1)
    except duckdb.InterruptException:
        raise RuntimeError(f"query took longer than {timeout:.0f}s; simplify it")
    except duckdb.Error as e:
        raise RuntimeError(str(e).split("\n")[0][:400])
    finally:
        timer.cancel()
    if len(rows) > MAX_ROWS:
        raise RuntimeError(f"query returned more than {MAX_ROWS} rows; group by grp and season_year only")
    return [dict(zip(cols, r)) for r in rows], time.time() - t0
