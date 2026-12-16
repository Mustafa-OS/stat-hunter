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
worker = dict(image=image, secrets=secrets, volumes={"/data": data.read_only()}, timeout=300, retries=1)


@app.function(**worker, max_containers=10)
def scout_fn(job: dict) -> list:
    import agents
    try:
        return agents.scout(job["sport"], job["brief"], job["n"])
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
    yield from FNS[kind].map(items, order_outputs=False, return_exceptions=True, wrap_returned_exceptions=False)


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
    return {"id": run_id, "events": len(run.events)}


@app.function(image=web_image, min_containers=0, timeout=600)
@modal.concurrent(max_inputs=50)
@modal.asgi_app()
def web():
    from fastapi import FastAPI, HTTPException
    from fastapi.responses import FileResponse
    from fastapi.staticfiles import StaticFiles
    from pydantic import BaseModel

    api = FastAPI()

    class HuntReq(BaseModel):
        prompt: str = "Anything. Surprise me."

    @api.post("/api/hunt")
    def start(req: HuntReq):
        run_id = time.strftime("%H%M%S-") + uuid.uuid4().hex[:4]
        hunt_fn.spawn(run_id, req.prompt[:300])
        return {"id": run_id}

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
