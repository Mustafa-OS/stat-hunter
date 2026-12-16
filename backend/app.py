"""Modal app: worker agents fan out in parallel containers; the lead runs as a spawned job; a small web API serves the page.

  modal serve backend/app.py            # dev URL
  modal deploy backend/app.py           # public URL
  modal run backend/app.py --prompt "..."   # one hunt from the terminal, saves web/runs/<id>.json
"""
from __future__ import annotations

import json
import os
import time
import uuid

import sys

import modal

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import APP_NAME, DATA_VOLUME, RUNS_DICT

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

image = (
    modal.Image.debian_slim(python_version="3.12")
    .uv_pip_install("anthropic==2.8.0", "duckdb==2.0.1", "scipy", "fastapi[standard]")
    .add_local_file(os.path.join(ROOT, "data", "catalog.json"), "/root/catalog.json")
    .add_local_python_source("common", "stats", "sqlrun", "agents", "lead")
)
web_image = image.add_local_dir(os.path.join(ROOT, "web"), "/root/web")

app = modal.App(APP_NAME)
data = modal.Volume.from_name(DATA_VOLUME)
secrets = [modal.Secret.from_name("anthropic")]
runs = modal.Dict.from_name(RUNS_DICT, create_if_missing=True)
HUNTS_PER_HOUR = int(os.environ.get("STAT_HUNTER_HUNTS_PER_HOUR", "4"))
HUNTS_PER_DAY = int(os.environ.get("STAT_HUNTER_HUNTS_PER_DAY", "12"))
CHALLENGES_PER_HOUR, CHALLENGES_PER_DAY = 20, 80
worker = dict(image=image, secrets=secrets, volumes={"/data": data.read_only()}, timeout=300, retries=1)


@app.function(**worker, max_containers=10)
def scout_fn(job: dict) -> list:
    import agents
    try:
        return agents.scout(job["sport"], job["brief"], job["n"], job.get("angle", ""))
    except Exception as e:  # noqa: BLE001
        return {"error": str(e)}


@app.function(**worker, cpu=2.0, memory=4096, max_containers=120)
def analyst_fn(h: dict) -> dict:
    import agents
    try:
        return agents.analyse(h)
    except Exception as e:  # noqa: BLE001
        return {**h, "ok": False, "error": f"crashed: {e}", "finding": None}


@app.function(**worker, cpu=2.0, memory=4096, max_containers=20)
def skeptic_fn(r: dict) -> dict:
    import agents
    return agents.cross_examine(r)


@app.function(**worker, max_containers=20)
def checker_fn(r: dict) -> dict:
    import agents
    return agents.fact_check(r)


FNS = {"scout": scout_fn, "analyst": analyst_fn, "skeptic": skeptic_fn, "checker": checker_fn}


def modal_fan(kind: str, items: list):
    """Every item runs in its own container. Results come back as they finish."""
    if not items:
        return
    yield from FNS[kind].map(items, order_outputs=False, return_exceptions=True)


@app.function(image=image, secrets=secrets, timeout=1800)
def hunt_fn(run_id: str, prompt: str, effort: str = "medium") -> dict:
    from lead import Run, run_lead
    run = Run(run_id, prompt, store=runs)
    runs[f"{run_id}/meta"] = {"id": run_id, "prompt": prompt, "started": time.time()}
    def fan(kind, items):
        for r in modal_fan(kind, items):
            if isinstance(r, Exception):
                print("worker failed", kind, r)
                continue
            yield r
    try:
        run_lead(run, fan, prompt, effort=effort)
    finally:
        run.done = True
        run.flush()
        runs[f"{run_id}/all"] = run.events
        runs[f"{run_id}/finished"] = True
        if (runs.get("live/active") or {}).get("id") == run_id:
            runs.pop("live/active")
    return {"id": run_id, "events": len(run.events)}


@app.function(image=web_image, min_containers=0, timeout=600)
@modal.concurrent(max_inputs=50)
@modal.asgi_app()
def web():
    from fastapi import Body, FastAPI, HTTPException
    from fastapi.responses import FileResponse
    from fastapi.staticfiles import StaticFiles

    api = FastAPI()

    @api.post("/api/hunt")
    def start(body: dict = Body(default={})):  # a plain dict: this module postpones annotations, so a local model can't be resolved
        # Live hunts spend real API credit, so the public page shares one hunt at a time and has an hourly cap.
        now = time.time()
        active = runs.get("live/active")
        if active and now - active["t"] < 900:
            return {"id": active["id"], "joined": True, "prompt": active["prompt"]}
        hour, day = time.strftime("%Y%m%d%H"), time.strftime("%Y%m%d")
        used, used_day = runs.get(f"live/{hour}", 0), runs.get(f"live/day/{day}", 0)
        if used >= HUNTS_PER_HOUR or used_day >= HUNTS_PER_DAY:
            raise HTTPException(429, "Live hunts are capped while judging runs")
        runs[f"live/{hour}"] = used + 1
        runs[f"live/day/{day}"] = used_day + 1
        run_id = time.strftime("%H%M%S-") + uuid.uuid4().hex[:4]
        prompt = str(body.get("prompt") or "").strip()[:300] or "Anything. Surprise me."
        runs["live/active"] = {"id": run_id, "t": now, "prompt": prompt}
        hunt_fn.spawn(run_id, prompt)
        return {"id": run_id}

    @api.post("/api/challenge")
    def challenge(body: dict = Body(default={})):
        # A reader doubts a card: a fresh skeptic agent runs on Modal, writes a control query for that doubt and reports.
        card, doubt = body.get("card") or {}, str(body.get("doubt") or "").strip()[:300]
        need = ("id", "sport", "question", "sql", "metric", "kind", "focus", "baseline", "p")
        if not doubt or any(k not in card for k in need):
            raise HTTPException(400, "send a card and a doubt")
        hour, day = time.strftime("%Y%m%d%H"), time.strftime("%Y%m%d")
        used, used_day = runs.get(f"challenge/{hour}", 0), runs.get(f"challenge/day/{day}", 0)
        if used >= CHALLENGES_PER_HOUR or used_day >= CHALLENGES_PER_DAY:
            raise HTTPException(429, "Challenges are capped while judging runs")
        runs[f"challenge/{hour}"] = used + 1
        runs[f"challenge/day/{day}"] = used_day + 1
        fo, ba = card["focus"], card["baseline"]
        r = {"id": card["id"], "sport": card["sport"], "question": card["question"], "sql": card["sql"], "metric": card["metric"],
             "kind": card["kind"], "focus_label": fo["label"], "baseline_label": ba["label"], "doubt": doubt,
             "finding": {"focus": fo["value"], "baseline": ba["value"], "n_focus": fo["n"], "n_baseline": ba["n"],
                         "p": card["p"], "effect": fo["value"] - ba["value"]}}
        t0 = time.time()
        out = skeptic_fn.remote(r)
        out["secs"] = round(time.time() - t0, 1)
        return out

    @api.get("/api/runs/{run_id}")
    def events(run_id: str, chunk: int = 0):
        n = runs.get(f"{run_id}/n", 0)
        if n == 0 and runs.get(f"{run_id}/meta") is None:
            raise HTTPException(404, "no such run (yet)")
        out = []
        for k in range(chunk, n):
            out += runs.get(f"{run_id}/{k}", [])
        return {"events": out, "next": n, "finished": bool(runs.get(f"{run_id}/finished", False))}

    @api.get("/")
    def index():
        return FileResponse("/root/web/index.html")

    api.mount("/", StaticFiles(directory="/root/web"), name="web")
    return api


@app.local_entrypoint()
def main(prompt: str = "Anything. Surprise me.", effort: str = "medium"):
    run_id = time.strftime("%H%M%S-") + uuid.uuid4().hex[:4]
    print("run", run_id)
    call = hunt_fn.spawn(run_id, prompt, effort)
    seen, chunk = 0, 0
    while True:
        n = runs.get(f"{run_id}/n", 0)
        for k in range(chunk, n):
            for e in runs.get(f"{run_id}/{k}", []):
                seen += 1
                brief = {k2: v for k2, v in e.items() if k2 not in ("t", "kind")}
                print(f"{e['t']:7.1f}s {e['kind']:10s} {json.dumps(brief, default=str)[:220]}")
        chunk = n
        if runs.get(f"{run_id}/finished", False):
            break
        time.sleep(1.0)
    call.get()
    events = runs.get(f"{run_id}/all")
    os.makedirs(os.path.join(ROOT, "web", "runs"), exist_ok=True)
    path = os.path.join(ROOT, "web", "runs", f"{run_id}.json")
    json.dump({"id": run_id, "prompt": prompt, "events": events}, open(path, "w"), default=str)
    print("saved", path, len(events), "events")


@app.local_entrypoint()
def smoke(sport: str = "nba", n: int = 3):
    """Cheap end-to-end check: one scout, n analysts, one skeptic, one fact-check."""
    t = time.time()
    qs = scout_fn.remote({"sport": sport, "brief": "Surprising effects of timing, pressure and fatigue.", "n": n})
    print(f"scout ({time.time() - t:.0f}s):", json.dumps(qs, indent=1)[:1500])
    if isinstance(qs, dict):
        return
    res = list(analyst_fn.map([{"id": f"s{i}", **q} for i, q in enumerate(qs)], order_outputs=False))
    for r in res:
        f = r.get("finding") or {}
        print(f"\n[{r['id']}] ok={r.get('ok')} tries={r.get('tries')} secs={r.get('secs')} err={r.get('error', '')[:200]}")
        print("  Q:", r["question"])
        print("  SQL:", (r.get("sql") or "")[:600])
        if f:
            print(f"  {r.get('metric')}: {r.get('focus_label')} {f['focus']:.4g} (n={f['n_focus']}) vs {r.get('baseline_label')} {f['baseline']:.4g} (n={f['n_baseline']}) p={f['p']:.2g} seasons {f['seasons_agree']}/{f['seasons_total']}")
    ok = [r for r in res if r.get("ok")]
    if ok:
        v = skeptic_fn.remote(ok[0])
        print("\nSKEPTIC:", json.dumps({k: v.get(k) for k in ("explanation", "control", "survived", "effect_ratio", "note")}, default=str))
        print("  control SQL:", (v.get("sql") or "")[:500])
        c = checker_fn.remote(ok[0])
        print("\nCHECK:", json.dumps(c)[:600])
    print(f"\ntotal {time.time() - t:.0f}s")


@app.function(image=image, secrets=secrets, timeout=300)
def probe_fn() -> dict:
    """Which request options does the API accept? (debug)"""
    import anthropic
    c = anthropic.Anthropic()
    schema = {"type": "object", "additionalProperties": False, "required": ["a"], "properties": {"a": {"type": "string"}}}
    base = dict(model="claude-opus-5-5", max_tokens=2000, messages=[{"role": "user", "content": "Say hi in field a."}])
    tries = {
        "plain": dict(),
        "effort": dict(output_config={"effort": "low"}),
        "format": dict(output_config={"effort": "low", "format": {"type": "json_schema", "schema": schema}}),
        "system_cache": dict(system=[{"type": "text", "text": "You are terse.", "cache_control": {"type": "ephemeral"}}]),
        "fallback_default": dict(betas=["server-side-fallback-2026-07-01"], fallbacks="default"),
    }
    out = {}
    for name, kw in tries.items():
        try:
            fn = c.beta.messages.create if "betas" in kw else c.messages.create
            r = fn(**base, **kw)
            out[name] = f"ok {r.stop_reason} " + "".join(getattr(b, "text", "") for b in r.content)[:60]
        except anthropic.APIStatusError as e:
            out[name] = f"{e.status_code} {e.response.text[:400]}"
        except Exception as e:  # noqa: BLE001
            out[name] = f"EXC {type(e).__name__}: {str(e)[:300]}"
    return out


@app.local_entrypoint()
def probe():
    print(json.dumps(probe_fn.remote(), indent=1))


@app.function(image=image, secrets=secrets, timeout=120)
def keycheck_fn() -> dict:
    """Shape of the key, never the key itself (debug)."""
    import anthropic
    k = os.environ.get("ANTHROPIC_API_KEY", "")
    out = {"len": len(k), "prefix": k[:7], "kind": k[7:12] if k.startswith("sk-ant-") else "?",
           "has_space": any(ch.isspace() for ch in k), "has_quote": any(ch in "'\"" for ch in k),
           "edge_space": k != k.strip(), "non_ascii": any(ord(ch) > 126 for ch in k)}
    from common import api_key
    c = anthropic.Anthropic(api_key=api_key())
    out["clean_prefix"] = api_key()[:7]
    try:
        out["models"] = [m.id for m in c.models.list(limit=20).data]
    except anthropic.APIStatusError as e:
        out["models"] = f"{e.status_code} {e.response.text[:300]}"
    try:
        r = c.messages.create(model="claude-opus-5-5", max_tokens=50, messages=[{"role": "user", "content": "hi"}])
        out["stripped_call"] = f"ok {r.stop_reason}"
    except anthropic.APIStatusError as e:
        out["stripped_call"] = f"{e.status_code} {e.response.text[:300]} {dict(e.response.headers).get('x-should-retry', '')}"
    return out


@app.local_entrypoint()
def keycheck():
    print(json.dumps(keycheck_fn.remote(), indent=1))
