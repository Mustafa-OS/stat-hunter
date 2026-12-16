# Task for Devin: the Stat Wall

Paste everything below the line into a new Devin session. It touches only `web/wall.html`, `web/wall.js`, `web/wall.css` and `web/runs/index.json`, plus one link in `web/index.html`.

---

**Repo:** `Mustafa-OS/stat-hunter` (private). Branch `devin/stat-wall`, open a PR into `main`. **Deadline: 14:45 London time today.** Small and polished beats big.

**Context.** Stat Hunter is a team of Claude agents that hunts for surprising, statistically robust sports stats (football, cricket, NBA) and runs the work on Modal. Each hunt is recorded as a JSON file in `web/runs/<id>.json` shaped like `{"id", "prompt", "events": [...]}`. Events with `"kind": "card"` carry a finished stat card in `event.card`. The frontend is plain HTML and ES modules with no build step. Styles live in `web/kit/tokens.css` and `web/app.css`. **`web/card.js` already exports `renderCard(card)`, which returns the card element. Reuse it and don't re-implement cards.** A sample recording with fake data is at `web/runs/fixture.json`.

**Build `web/wall.html`, the Stat Wall:**
1. Load `runs/index.json`, a list of `{"file": "demo.json", "prompt": "...", "date": "..."}`. Create it with one entry for `fixture.json`; we'll add real runs. Fetch each file and collect every `card` event's `card`, tagging it with the run's prompt.
2. Show all cards in a responsive grid using `renderCard`, with a header in the same style as the results screen in `web/app.js` (`showResults`). The headline is "Every stat the hunters found", with a count.
3. Filter chips for All / Football / Cricket / NBA, and sorting by "most surprising" (largest absolute difference between `card.focus.value` and `card.baseline.value` relative to the baseline) or "newest run".
4. Clicking a card opens a share panel with:
   - the card at 1200×675-ish;
   - "Download PNG" using `html-to-image` from `https://esm.sh/html-to-image@1` (`toPng(el, {pixelRatio: 2, backgroundColor: "#09090b"})`);
   - "Copy link", which copies `wall.html#<run file>/<card id>`; opening that link opens the panel directly.
5. Add a small link to the wall in `web/index.html`'s hero under the "Watch a recorded hunt" button: `<a href="wall.html">See every stat found so far</a>`, styled quietly.

**Rules:**
- No frameworks, no build step, no new dependencies besides the esm.sh import.
- Dark theme with one accent, `--accent: #ff5a36`. Fonts come from `tokens.css`.
- Respect `prefers-reduced-motion`.
- It must work when served statically: `python3 -m http.server -d web 5200`, then open `http://localhost:5200/wall.html`.
- Don't edit `app.js`, `card.js` or anything in `backend/`.
