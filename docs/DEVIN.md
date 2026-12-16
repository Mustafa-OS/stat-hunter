# Task for Devin: shareable stat cards

Paste everything below into Devin. It works in `web/share/` only and touches nothing else.

---

**Repo:** `Mustafa-OS/stat-hunter` (private). Work on a branch `devin/share-cards` and open a PR into `main`. **Deadline: 15:00 London time today.**

**Context.** Stat Hunter is an agent that finds surprising sports stats (football, cricket, NBA). The frontend is plain HTML and ES modules with no build step; the styles are in `web/kit/tokens.css`. Each finding becomes a "card" JSON object (schema below). We want each card to be shareable as an image and as its own page.

**Build:**
1. `web/share/card.js` exporting `renderCard(el: HTMLElement, card: Card): void`. It renders one 1200×675 card:
   - background `#09090b`, one accent colour `#ff5a36`, fonts Instrument Serif (headline) / Geist (body) / Geist Mono (numbers);
   - the sport as a small mono label at top left;
   - `big_number` huge in Geist 600, with `big_label` under it;
   - `headline` in serif;
   - a two-bar comparison of `focus.value` vs `baseline.value` (the focus bar in the accent, the baseline in grey), with `n` under each;
   - a small "early vs late" pair of bars from `early` and `late`;
   - a footer showing `p_adj` (formatted like "1 in 2,400 chance of luck" = `1/p_adj` rounded), a "New / Already known" chip from `novelty`, and "stat-hunter" in mono.
   - `format: "pct"` shows values as percentages with one decimal place; `"num"` shows two decimal places.
2. `web/share/export.js` exporting `async downloadPng(el, filename)`, using `html-to-image` imported from `https://esm.sh/html-to-image@1`. It produces a 2× PNG.
3. `web/share/index.html?card=<url-encoded JSON>`: a standalone page that renders one card full-screen with a "Download PNG" button.
4. `web/share/demo.html`: renders the three sample cards below side by side, so the result can be checked without the backend.

**Card schema:**

```json
{"id":"f12","sport":"nba","headline":"Christmas Day turns role players into shooters","big_number":"+4.1 pts","big_label":"higher 3-point % on Christmas Day","explainer":"Across 15 seasons, bench players shot 39.7% from three on 25 December, against 35.6% on every other day.","caveat":"Christmas games are mostly nationally televised matchups.","metric":"3PT%","format":"pct","focus":{"label":"Christmas Day","value":0.397,"n":4211},"baseline":{"label":"Every other day","value":0.356,"n":512331},"early":{"focus":0.391,"baseline":0.351},"late":{"focus":0.402,"baseline":0.360},"p_adj":0.0004,"novelty":"new","sources":[],"sql":"select ..."}
```

Make two more sample cards (one `cricket`, one `football`, with `format: "num"`), with made-up but plausible values, labelled "SAMPLE" in the corner.

**Rules:** no frameworks, no build step, no new dependencies beyond the `html-to-image` ESM import. Keep to the colours and fonts above. Respect `prefers-reduced-motion`.
