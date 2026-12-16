#!/usr/bin/env bash
# Deploy, then retire containers still running the previous version. Modal can keep routing web
# requests to a warm container from the last deploy, so stale code keeps answering until it idles out.
# Containers running a live hunt are left alone.
set -euo pipefail
cd "$(dirname "$0")/.."
before=$(date -u +%s)
modal deploy backend/app.py | tail -3
active=$(python3 - <<'PY'
import modal
d = modal.Dict.from_name("stat-hunter-runs")
a = d.get("live/active")
print(a["id"] if a else "")
PY
)
if [ -n "$active" ]; then echo "a live hunt ($active) is running; not stopping old containers"; exit 0; fi
# only the deployed app's containers: a hunt started with `modal run` lives in its own ephemeral app
deployed=$(modal app list --json | python3 -c "
import json, sys
print(next((a['app_id'] for a in json.load(sys.stdin) if a['description'] == 'stat-hunter' and a['state'] == 'deployed'), ''))")
modal container list --json | python3 -c "
import json, sys, datetime
before, deployed = int(sys.argv[1]), sys.argv[2]
for c in json.load(sys.stdin):
    t = datetime.datetime.fromisoformat(c['start_time']).timestamp()
    if c['app_id'] == deployed and t < before: print(c['container_id'])
" "$before" "$deployed" | while read -r id; do echo "stopping old container $id"; modal container stop -y "$id" >/dev/null; done
