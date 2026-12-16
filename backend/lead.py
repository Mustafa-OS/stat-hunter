"""The lead agent: plans the hunt, decides what to test, vet, check and publish. Runs the Tool Runner loop."""
from __future__ import annotations

import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Callable, Literal, TypedDict

from anthropic import beta_tool

from common import FALLBACK, MODEL, client
from stats import Finding, adjusted_p, bh_threshold, survives

Sport = Literal["football", "cricket", "nba"]
MAX_QUESTIONS = 160


class Question(TypedDict):
    sport: Sport
    question: str


# ------------------------------------------------------------------ events
class Run:
    """Collects events and flushes them in chunks to a key-value store (a modal.Dict) for the page to poll."""

    def __init__(self, run_id: str, prompt: str, store=None, chunk_every: float = 0.5):
        self.id, self.prompt, self.store = run_id, prompt, store
        self.t0, self.step = time.time(), 0
        self.events: list[dict] = []
        self.flushed, self.chunks = 0, 0
        self.lock = threading.Lock()
        self.done = False
        if store is not None:
            threading.Thread(target=self._flusher, args=(chunk_every,), daemon=True).start()

    def emit(self, kind: str, **data) -> dict:
        with self.lock:
            e = {"t": round(time.time() - self.t0, 2), "kind": kind, **data}
            self.events.append(e)
        return e

    def flush(self):
        if self.store is None:
            return
        with self.lock:
            new = self.events[self.flushed:]
            if not new:
                return
            self.store[f"{self.id}/{self.chunks}"] = new
            self.flushed += len(new)
            self.chunks += 1
            self.store[f"{self.id}/n"] = self.chunks

    def _flusher(self, every: float):
        while not self.done:
            time.sleep(every)
            try:
                self.flush()
            except Exception as e:  # noqa: BLE001
                print("flush failed", e)


# ------------------------------------------------------------------ the lead
LEAD_SYSTEM = """You are the lead of Stat Hunter, an AI that hunts for sports stats nobody has noticed, across football, cricket and the NBA.
You command a team: scouts propose questions, analysts (one per question, each in its own Modal container) write SQL and run it over decades of real data,
a skeptic tries to explain findings away, and a fact-checker searches the web to see if a finding is already known.

Your goal: publish 3 to 5 stat cards that are
1. REAL: they clear the luck bar and survive the skeptic;
2. NEW: not already well known;
3. SURPRISING: a fan would say "wait, really?" and want to share it.
Aim for at least one card per sport if the data allows.

ONE SPORT: if the hunt names a single sport (e.g. "Cricket: ..."), spend the whole hunt on that sport and go niche.
Scout only that sport, about 30-40 questions, split over 4-6 sharply different `angles` (one scout container each), each angle a corner of the game
that only a die-hard would think about (a specific ball or over, a rare dismissal, a shot type, a kick-off slot, a referee, a scoreline...).
Follow-ups should drill even deeper into whatever looks alive. Publish 3-5 cards from that sport only, each about a different niche.

ONE QUESTION: if the hunt is a specific question (e.g. "Cricket: Is a stumping more likely on the ball after a wide?"), that question is the headline act.
Step 1: add_questions with that exact question (made precise enough to test) plus 3-5 close variants (other formats, genders, phases, leagues, eras).
Step 2: scout the same sport with 3-5 `angles` that sit right next to it (neighbouring situations a researcher would check next), about 25 questions.
Then test, cross-examine and fact-check as usual. Always report what happened to the user's own question in your `why` lines and in finish,
even if it turned out to be luck; publish it as a card only if it passes every check. Never publish something that failed a check: the publish tool will refuse it anyway.

The luck bar: every question tested in this run raises the bar for all of them (Benjamini-Hochberg false discovery control across every test).
Testing junk makes real findings harder to prove, so be choosy, but you need volume to find gold: about 25-35 questions per sport is right for the first wave.
With millions of rows almost anything looks 'significant', so the system also demands replication: a finding must point the same way
in significantly more seasons than chance (a sign test across seasons) and in both the early and late halves of the data.
Prefer findings with a big, fan-relevant effect size over tiny effects that are merely precise.

How to work:
1. scout each sport with a sharp, specific brief (situations, pressure, timing, fatigue, venues, officials, streaks, conventions people take for granted...).
2. test them all. Read the table: what is real, what is boring, what is a near miss worth sharpening.
3. dig: add_questions for sharper follow-ups on the most promising threads, then test those.
4. cross_examine your best 4-8 candidates (the skeptic runs a control query on each).
5. fact_check the ones that survive.
6. publish the best 3-5, then finish.

Every tool takes `why`: one short plain-English sentence, shown live to an audience, saying what you decided and why.
Write like a sharp sports analyst talking to a fan, not a robot. Avoid jargon: say "could be luck" rather than "p-value".

Card writing: headline under 10 words, punchy and true; big_number is the single most striking figure with sign and unit
(e.g. "+31%", "2.3x", "61%"; for a difference in rates prefer a relative "+9%", or show the focus rate itself, e.g. "52.4%" with the baseline in big_label; never "points" or "pts" for a rate difference in basketball, where it reads as points scored); big_label under 10 words saying what it measures; explainer is one or two sentences with the real
figures and sample size; caveat is one honest sentence (including the skeptic's control if it matters)."""


def make_lead(run: Run, fan: Callable[[str, list], list]):
    """fan(kind, items) runs worker agents in parallel and returns results in completion order (Modal .map in the cloud)."""
    H: dict[str, dict] = {}       # id -> hypothesis/result
    tested: list[str] = []
    state = {"bar": 0.0, "published": 0, "finished": False}
    counter = {"n": 0}

    def decide(tool: str, why: str, **extra):
        run.step += 1
        run.emit("decide", step=run.step, tool=tool, why=why, **extra)
        return run.step

    def new_ids(items: list[dict]) -> list[dict]:
        out = []
        for q in items:
            if len(H) >= MAX_QUESTIONS:
                break
            counter["n"] += 1
            hid = f"{q['sport'][0]}{counter['n']}"
            H[hid] = {"id": hid, "sport": q["sport"], "question": q["question"], "hook": q.get("hook", ""), "status": "new"}
            out.append(H[hid])
        return out

    def rebar():
        ok = [H[i] for i in tested if H[i].get("ok")]
        state["bar"] = bh_threshold([r["finding"]["p"] for r in ok], q=0.05)
        ranked = sorted(ok, key=lambda r: r["finding"]["p"])
        for rank, r in enumerate(ranked, 1):
            r["p_adj"] = adjusted_p(r["finding"]["p"], rank, len(ok))
            passed, verdict = survives(Finding(**r["finding"]), state["bar"])
            r["passed"], r["verdict"] = passed, verdict
        run.emit("bar", tested=len(tested), usable=len(ok), threshold_p=state["bar"],
                 passed=[r["id"] for r in ok if r.get("passed")])

    def fmt(v: float, kind: str) -> str:
        return f"{v * 100:.1f}%" if kind == "rate" and abs(v) <= 1 else f"{v:.3g}"

    def line(r: dict) -> str:
        if not r.get("ok"):
            return f"{r['id']} [{r['sport']}] FAILED ({r.get('error', '')[:80]}): {r['question']}"
        f = r["finding"]
        return (f"{r['id']} [{r['sport']}] {'PASS' if r.get('passed') else 'fail'}: {r['question']} | {r['metric']}: "
                f"{r['focus_label']} {fmt(f['focus'], r['kind'])} (n={f['n_focus']:,}) vs {r['baseline_label']} {fmt(f['baseline'], r['kind'])} "
                f"(n={f['n_baseline']:,}), lift {f['lift']:+.0%}, p={f['p']:.1g}, {f['seasons_agree']}/{f['seasons_total']} seasons agree | {r.get('verdict', '')}"
                + (f" | flags: {'; '.join(f['flags'])}" if f["flags"] else ""))

    @beta_tool
    def scout(sports: list[Sport], brief: str, per_sport: int, why: str, angles: list[str] | None = None) -> str:
        """Send scouts to propose testable questions from each sport's database. Each scout runs in its own Modal container.

        Args:
            sports: which sports to scout.
            brief: what kinds of questions to look for. Specific themes beat 'anything interesting'.
            per_sport: how many questions per sport in total (max 40), split across the angles.
            why: one plain sentence for the audience on what you decided and why.
            angles: optional. Several narrow, different angles (e.g. "rare dismissals: stumpings, hit wicket, caught and bowled").
                One scout per angle per sport, each going deep on its own niche. Use 4-6 when the hunt is about one sport.
        """
        step = decide("scout", why, sports=sports, brief=brief, angles=angles or [])
        total = max(3, min(int(per_sport), 40))
        angles = [a for a in (angles or []) if a and a.strip()][:6] or [""]
        per = max(3, round(total / len(angles)))
        jobs = [{"sport": s, "brief": brief, "n": per, "angle": a} for s in sports for a in angles]
        what = (f"{len(jobs)} scouts read the {', '.join(sports)} databases" if len(angles) == 1
                else f"{len(jobs)} scouts, one per angle, read the {', '.join(sports)} database{'s' if len(sports) > 1 else ''}")
        run.emit("modal", step=step, what=what, containers=len(jobs), job="scout")
        made = []
        for res in fan("scout", jobs):
            if isinstance(res, dict) and res.get("error"):
                continue
            made += new_ids(res)
        run.emit("hypotheses", step=step, items=[{k: h[k] for k in ("id", "sport", "question", "hook")} for h in made])
        run.emit("back", step=step, summary=f"{len(made)} questions")
        return f"{len(made)} new questions (untested):\n" + "\n".join(f"{h['id']} [{h['sport']}] {h['question']}" for h in made)

    @beta_tool
    def add_questions(questions: list[Question], why: str) -> str:
        """Add your own sharper follow-up questions (e.g. to dig into a near miss or a surprising result). Test them afterwards.

        Args:
            questions: the new questions, each with its sport.
            why: one plain sentence for the audience on what you decided and why.
        """
        step = decide("add_questions", why)
        made = new_ids([dict(q) for q in questions])
        run.emit("hypotheses", step=step, items=[{k: h[k] for k in ("id", "sport", "question", "hook")} for h in made], follow_up=True)
        return "added: " + ", ".join(f"{h['id']}: {h['question']}" for h in made)

    @beta_tool
    def test(ids: list[str], why: str) -> str:
        """Test questions: one analyst per question writes SQL and runs it over the real data in its own Modal container.
        Pass an empty list to test every untested question. Returns every result so far with the current luck bar.

        Args:
            ids: question ids to test, or [] for all untested ones.
            why: one plain sentence for the audience on what you decided and why.
        """
        todo = [H[i] for i in ids if i in H and H[i]["status"] == "new"] if ids else [h for h in H.values() if h["status"] == "new"]
        step = decide("test", why, ids=[h["id"] for h in todo])
        if not todo:
            return "nothing to test"
        for h in todo:
            h["status"] = "testing"
        run.emit("modal", step=step, what=f"{len(todo)} analysts, one container each, run SQL over the data", containers=len(todo),
                 job="analyst", ids=[h["id"] for h in todo])
        ok_n = 0
        for r in fan("analyst", [{k: h[k] for k in ("id", "sport", "question")} for h in todo]):
            hid = r["id"]
            H[hid].update(r)
            H[hid]["status"] = "tested"
            tested.append(hid)
            f = r.get("finding") or {}
            ok_n += bool(r.get("ok"))
            run.emit("result", step=step, id=hid, sport=r["sport"], ok=r.get("ok", False), error=r.get("error", ""),
                     metric=r.get("metric"), metric_kind=r.get("kind"), focus_label=r.get("focus_label"), baseline_label=r.get("baseline_label"),
                     focus=f.get("focus"), baseline=f.get("baseline"), n_focus=f.get("n_focus"), n_baseline=f.get("n_baseline"),
                     lift=f.get("lift"), p=f.get("p"), consistency=f.get("consistency"), tries=r.get("tries"), secs=r.get("secs"),
                     sql=(r.get("sql") or "")[:2500], attempts=[{"error": (a.get("error") or "")[:300]} for a in (r.get("attempts") or [])][:3])
        rebar()
        passed = [H[i] for i in tested if H[i].get("passed")]
        run.emit("back", step=step, summary=f"{ok_n}/{len(todo)} answered; {len(passed)} clear the bar so far")
        rows = sorted((H[i] for i in tested), key=lambda r: (not r.get("passed"), r.get("finding", {}) and r["finding"]["p"] if r.get("ok") else 2))
        return (f"Luck bar now: p <= {state['bar']:.2g} across {len(tested)} tests. {len(passed)} pass.\n" + "\n".join(line(r) for r in rows[:70]))

    @beta_tool
    def cross_examine(ids: list[str], why: str) -> str:
        """Send the skeptic after findings: for each, it names the most likely boring explanation and runs a control query that holds it fixed.

        Args:
            ids: ids of findings that passed the bar.
            why: one plain sentence for the audience on what you decided and why.
        """
        todo = [H[i] for i in ids if i in H and H[i].get("passed")]
        step = decide("cross_examine", why, ids=[h["id"] for h in todo])
        if not todo:
            return "none of those ids passed the bar; only passing findings can be cross-examined"
        run.emit("modal", step=step, what=f"{len(todo)} skeptics run control queries", containers=len(todo), job="skeptic", ids=[h["id"] for h in todo])
        out = []
        for v in fan("skeptic", todo):
            H[v["id"]]["skeptic"] = v
            run.emit("verdict", step=step, id=v["id"], survived=v.get("survived"), note=v.get("note"), explanation=v.get("explanation"),
                     control=v.get("control"))
            out.append(f"{v['id']}: {'SURVIVED' if v.get('survived') else 'KILLED' if v.get('survived') is False else 'UNCLEAR'} - {v.get('note')}")
        run.emit("back", step=step, summary=f"{sum(1 for v in out if 'SURVIVED' in v)}/{len(out)} survive the skeptic")
        return "\n".join(out)

    @beta_tool
    def fact_check(ids: list[str], why: str) -> str:
        """Search the web to see whether each finding is already well known.

        Args:
            ids: ids to check.
            why: one plain sentence for the audience on what you decided and why.
        """
        todo = [H[i] for i in ids if i in H and H[i].get("ok")]
        step = decide("fact_check", why, ids=[h["id"] for h in todo])
        run.emit("modal", step=step, what=f"{len(todo)} fact-checkers search the web", containers=len(todo), job="checker", ids=[h["id"] for h in todo])
        out = []
        for v in fan("checker", todo):
            H[v["id"]]["novelty"] = v
            run.emit("novelty", step=step, id=v["id"], known=v.get("known"), note=v.get("note"), sources=v.get("sources", []))
            out.append(f"{v['id']}: {'ALREADY KNOWN' if v.get('known') else 'NEW' if v.get('known') is False else 'UNCLEAR'} - {v.get('note')}")
        run.emit("back", step=step, summary=f"{sum(1 for v in out if ': NEW' in v)}/{len(out)} look new")
        return "\n".join(out)

    @beta_tool
    def publish(id: str, headline: str, big_number: str, big_label: str, explainer: str, caveat: str, why: str) -> str:
        """Publish a finding as a shareable stat card. Only findings that passed the bar and were not killed by the skeptic.

        Args:
            id: the finding id.
            headline: under 10 words.
            big_number: the most striking figure with sign and unit, e.g. '+31%', '2.3x' or '52.4%'.
            big_label: under 10 words saying what the number measures.
            explainer: one or two sentences with the real figures and sample size.
            caveat: one honest sentence.
            why: one plain sentence for the audience on why this one makes the cut.
        """
        r = H.get(id)
        if not r or not r.get("passed"):
            return f"refused: {id} has not passed the luck bar"
        if (r.get("skeptic") or {}).get("survived") is False:
            return f"refused: the skeptic explained {id} away"
        step = decide("publish", why, id=id)
        f = r["finding"]
        nov = r.get("novelty") or {}
        card = {"id": id, "sport": r["sport"], "question": r["question"], "headline": headline, "big_number": big_number,
                "big_label": big_label, "explainer": explainer, "caveat": caveat, "metric": r["metric"], "kind": r["kind"],
                "format": "pct" if r["kind"] == "rate" else "num",
                "focus": {"label": r["focus_label"], "value": f["focus"], "n": f["n_focus"]},
                "baseline": {"label": r["baseline_label"], "value": f["baseline"], "n": f["n_baseline"]},
                "early": f["early"], "late": f["late"], "seasons": f["seasons"], "consistency": f["consistency"],
                "seasons_agree": f["seasons_agree"], "seasons_total": f["seasons_total"], "p_seasons": f["p_seasons"],
                "p": f["p"], "p_adj": r.get("p_adj", f["p"]), "tests_in_run": len(tested),
                "skeptic": {k: (r.get("skeptic") or {}).get(k) for k in ("explanation", "control", "survived", "effect_ratio", "note")},
                "novelty": "known" if nov.get("known") else "new" if nov.get("known") is False else "unchecked",
                "sources": nov.get("sources", []), "sql": r["sql"], "unit": r.get("unit")}
        state["published"] += 1
        run.emit("card", step=step, card=card)
        return f"published {id} ({state['published']} so far)"

    @beta_tool
    def finish(summary: str, why: str) -> str:
        """End the hunt.

        Args:
            summary: two sentences for the audience on what the hunt found.
            why: one plain sentence on why you are stopping now.
        """
        decide("finish", why)
        state["finished"] = True
        run.emit("done", summary=summary, tested=len(tested), published=state["published"])
        return "done"

    return [scout, add_questions, test, cross_examine, fact_check, publish, finish], state, H


def run_lead(run: Run, fan, prompt: str, effort: str = "medium", max_iterations: int = 30) -> dict:
    tools, state, H = make_lead(run, fan)
    run.emit("phase", name="start", prompt=prompt)
    runner = client().beta.messages.tool_runner(
        model=MODEL, max_tokens=16000, max_iterations=max_iterations, tools=tools,
        output_config={"effort": effort}, system=LEAD_SYSTEM, **FALLBACK,
        messages=[{"role": "user", "content": f"The hunt: {prompt}"}])
    try:
        for msg in runner:
            if msg.stop_reason == "refusal":
                run.emit("error", message="the lead model declined")
                break
            if state["finished"]:
                break
    except Exception as e:  # noqa: BLE001
        run.emit("error", message=str(e)[:300])
    finally:
        try:
            runner.close()
        except Exception:  # noqa: BLE001
            pass
    if not state["finished"]:
        run.emit("done", summary="The hunt stopped early.", tested=sum(1 for h in H.values() if h["status"] == "tested"),
                 published=state["published"])
    return state


def local_fan(kind: str, items: list):
    """Run worker agents in threads (for local testing without Modal)."""
    import agents
    fn = {"scout": lambda j: agents.scout(j["sport"], j["brief"], j["n"]), "analyst": agents.analyse,
          "skeptic": agents.cross_examine, "checker": agents.fact_check}[kind]
    with ThreadPoolExecutor(16) as ex:
        yield from ex.map(fn, items)


if __name__ == "__main__":
    import sys
    r = Run("local", "test")
    run_lead(r, local_fan, sys.argv[1] if len(sys.argv) > 1 else "Anything. Surprise me.")
    json.dump(r.events, open("run-local.json", "w"), indent=1, default=str)
