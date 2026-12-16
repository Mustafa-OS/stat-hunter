"""Shared settings and the one Claude helper every agent uses."""
from __future__ import annotations

import json
import os
import time

MODEL = "claude-opus-5-5"
APP_NAME = "stat-hunter"
DATA_VOLUME = "stat-hunter-data"
RUNS_DICT = "stat-hunter-runs"
DATA_DIR = os.environ.get("STAT_HUNTER_DATA", "/data/db")  # Modal mount; locally set to data/db
SPORTS = ("football", "cricket", "nba")
FALLBACK = {"betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default"}

_client = None


def api_key() -> str:
    """The key from the Modal secret, minus any terminal escape codes or stray characters picked up while pasting."""
    import re
    k = os.environ.get("ANTHROPIC_API_KEY", "")
    k = re.sub(r"\x1b\[[0-9;?]*[ -/]*[@-~]", "", k)  # ANSI escape sequences, e.g. an arrow key
    k = "".join(ch for ch in k if 32 < ord(ch) < 127).strip("'\"")
    i = k.find("sk-ant-")
    return k[i:] if i > 0 else k


def client():
    global _client
    if _client is None:
        import anthropic
        _client = anthropic.Anthropic(api_key=api_key(), max_retries=4)
    return _client


def catalog() -> dict:
    here = os.path.dirname(os.path.abspath(__file__))
    for p in (os.path.join(here, "catalog.json"), os.path.join(here, "..", "data", "catalog.json")):
        if os.path.exists(p):
            return json.load(open(p))
    raise FileNotFoundError("catalog.json")


def sport_schema(sport: str) -> str:
    """The catalog for one sport, as compact text for a prompt."""
    c = catalog()[sport]
    out = [f"SPORT: {sport}. {c['about']}", "DuckDB database. Tables:"]
    for t in c["tables"]:
        out.append(f"\nTABLE {t['name']} ({t['rows']:,} rows). {t['desc']}")
        for col in t["columns"]:
            d = f" - {col['desc']}" if col["desc"] else ""
            out.append(f"  {col['name']} {col['type']}{d} [e.g. {col['sample']}]")
    return "\n".join(out)


def ask_json(system: str, user: str, schema: dict, effort: str = "low", max_tokens: int = 8000,
             tools: list | None = None, messages: list | None = None) -> tuple[dict, list]:
    """One Claude call with structured JSON output. Returns (parsed, messages-so-far) so callers can continue the thread."""
    msgs = list(messages or []) + [{"role": "user", "content": user}]
    kw = dict(model=MODEL, max_tokens=max_tokens, output_config={"effort": effort, "format": {"type": "json_schema", "schema": schema}},
              system=[{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}], messages=msgs, **FALLBACK)
    if tools:
        kw["tools"] = tools
    for attempt in range(3):
        r = client().beta.messages.create(**kw)
        if r.stop_reason == "pause_turn":  # server tool still working: send the turn back
            kw["messages"] = msgs + [{"role": "assistant", "content": r.content}]
            continue
        if r.stop_reason == "refusal":
            raise RuntimeError("model declined")
        text = "".join(b.text for b in r.content if b.type == "text")
        try:
            data = json.loads(text[text.find("{"):text.rfind("}") + 1])
        except json.JSONDecodeError:
            if attempt == 2:
                raise
            time.sleep(0.5)
            continue
        return data, msgs + [{"role": "assistant", "content": r.content}]
    raise RuntimeError("no answer")
