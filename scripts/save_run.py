"""Save a hunt as a recording the page can replay (web/runs/<id>.json, then open /?demo=<id>).

  python3 scripts/save_run.py --start "Anything. Surprise me."   start a live hunt on the deployed app and record it
  python3 scripts/save_run.py 121250-6429                         record a hunt that is already running or finished

Starting a hunt spends Anthropic API credit (one lead agent plus ~100 worker agents) and counts toward the hourly cap.
"""
import json
import os
import sys
import time
import urllib.request

API = os.environ.get("STAT_HUNTER_API", "https://mustafa-o-suleman--stat-hunter-web.us-east.modal.run")
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web", "runs")


def call(path: str, body: dict | None = None) -> dict:
    req = urllib.request.Request(API + path, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=60))


def main() -> None:
    args = sys.argv[1:]
    if args[:1] == ["--start"]:
        prompt = args[1] if len(args) > 1 else "Anything. Surprise me."
        r = call("/api/hunt", {"prompt": prompt})
        run_id, prompt = r["id"], r.get("prompt") or prompt
        print("started" if not r.get("joined") else "joined the hunt already running:", run_id, flush=True)
    else:
        run_id, prompt = args[0], None
    events, chunk, t0 = [], 0, time.time()
    while True:
        try:
            d = call(f"/api/runs/{run_id}?chunk={chunk}")
        except Exception as e:  # noqa: BLE001 (the run may not exist for a second or two)
            if time.time() - t0 > 120 and not events:
                raise SystemExit(f"run {run_id} never appeared: {e}")
            time.sleep(2)
            continue
        events += d["events"]
        chunk = d["next"]
        for e in d["events"]:
            if e["kind"] == "phase" and e.get("prompt"):
                prompt = prompt or e["prompt"]
            if e["kind"] in ("decide", "card", "done", "error"):
                print(f"{e.get('t', 0):6.1f}s {e['kind']}: {e.get('tool') or (e.get('card') or {}).get('headline') or e.get('summary') or e.get('message') or ''}", flush=True)
        if d["finished"]:
            break
        time.sleep(3)
    path = os.path.join(OUT, f"{run_id}.json")
    json.dump({"id": run_id, "prompt": prompt or "", "events": events}, open(path, "w"))
    print(f"saved {len(events)} events to {path}; replay at /?demo={run_id}")


if __name__ == "__main__":
    main()
