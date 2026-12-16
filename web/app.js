// Stat Hunter page. One event stream (live from Modal or replayed from a recording) drives everything:
// particles (one small cloud per question) flow left to right through three columns:
//   THE AGENT DECIDES (question pool) -> RUNS ON MODAL (containers) -> WHAT COMES BACK (luck chart)
import { Swarm, K, rng } from "./kit/swarm.js";
import { renderCard, onAir, esc, fmtVal, fmtN, luck, SPORT_COL, LOGOS } from "./card.js";
import { nextNiche } from "./niche.js";

const qs = new URLSearchParams(location.search);
const FILM = qs.has("film");
const SPEED = Number(qs.get("speed")) || 1;
const API = (qs.get("api") || "").replace(/\/$/, "");
if (FILM) document.documentElement.classList.add("film");

const $ = (id) => document.getElementById(id);
const css = getComputedStyle(document.documentElement);
const ACCENT = css.getPropertyValue("--accent").trim() || "#ff5a36";

/* ------------------------------------------------------------------ particles */
const P = 40, QMAX = 170, N = 10000, BG0 = P * QMAX;
const swarm = new Swarm($("gl"), {
  count: N, size: 2.3, soft: 0.65,
  palette: {
    [K.HIDDEN]: ["#000000", 0, 0], [K.DIM]: ["#3c3c46", 0.75, 0.95], [K.BASE]: ["#9a9aa4", 0.85, 1],
    [K.WAIT]: ["#e8e8ee", 0.95, 1.05], [K.GOOD]: ["#5be3a8", 1, 1.15], [K.BAD]: ["#ff6161", 0.6, 0.9],
    [K.ACCENT]: [ACCENT, 1, 1.45], [K.BRIGHT]: ["#ffffff", 1, 1.25],
    // one colour per sport: football, cricket, NBA; the D kinds are the same sport, answered but not past the luck bar
    [K.S1]: ["#3ddc84", 1, 1.08], [K.S2]: ["#58a6ff", 1, 1.08], [K.S3]: ["#ff9f1c", 1, 1.08],
    [K.S1D]: ["#2c8a58", 0.6, 0.95], [K.S2D]: ["#3a6fae", 0.6, 0.95], [K.S3D]: ["#a8681a", 0.6, 0.95],
  },
});
const R = rng(42);
const golden = Math.PI * (3 - Math.sqrt(5));
const STAY = 9, TRAVEL = P - STAY; // STAY particles keep a marker in the question pool; TRAVEL particles fly to Modal and back
const sun = (n) => Array.from({ length: n }, (_, k) => [Math.cos(k * golden) * Math.sqrt((k + 0.5) / n), Math.sin(k * golden) * Math.sqrt((k + 0.5) / n)]);
const unitStay = sun(STAY), unitTravel = sun(TRAVEL);

function heroShape() {
  const w = innerWidth, h = innerHeight, cx = w / 2, cy = h / 2, Rr = Math.min(w, h) * 0.46;
  return (i) => {
    const a = (i / N) * Math.PI * 2 * 7.0 + R() * 0.4, band = 1 + (R() - 0.5) * 0.28 + Math.sin(i * 0.013) * 0.05;
    return [cx + Math.cos(a) * Rr * band * 1.45, cy + Math.sin(a) * Rr * band * 0.95];
  };
}
function dust() { return () => [R() * innerWidth, innerHeight * 0.08 + R() * innerHeight * 0.84]; }
swarm.place(heroShape());
swarm.setKinds((i) => (i % 3 === 0 ? [K.S1D, K.S2D, K.S3D][Math.floor(i / 3) % 3] : K.DIM));

/* ------------------------------------------------------------------ state */
const S = {
  Q: new Map(), order: [], bySport: { football: [], cricket: [], nba: [] },
  bar: 0, ps: [], tested: 0, containers: 0, cards: [], done: null, t: 0, started: false,
  jobs: [], jobDone: 0, jobKind: "", busy: new Set(), steps: 0, trace: [], peak: 0, work: 0,
};
const SPORTS = ["football", "cricket", "nba"];
const SPORT_NAME = { football: "Football", cricket: "Cricket", nba: "NBA" };
const SK = { football: K.S1, cricket: K.S2, nba: K.S3 }, SKD = { football: K.S1D, cricket: K.S2D, nba: K.S3D };
const sk = (q) => SK[q.sport] ?? K.BASE, skd = (q) => SKD[q.sport] ?? K.DIM;
// a hunt about one sport gives that sport the whole first column
function focusOf(prompt) {
  const t = String(prompt || "").toLowerCase();
  const hits = [["football", /football|soccer|premier league|la ?liga|bundesliga|serie a|ligue 1/], ["cricket", /cricket|\bipl\b|t20|\bodis?\b/], ["nba", /\bnba\b|basketball/]]
    .filter(([, re]) => re.test(t)).map(([s]) => s);
  return hits.length === 1 ? hits[0] : null;
}
const shownSports = () => (S.focus ? [S.focus] : SPORTS);
// the page takes on the colours (and venue photo) of the sport being hunted
function setTheme(sport) {
  const root = document.documentElement;
  if (sport) root.dataset.sport = sport; else delete root.dataset.sport;
  if (!S.started) swarm.setKinds((i) => (sport
    ? (i % 3 === 0 ? SK[sport] : i % 3 === 1 ? SKD[sport] : K.DIM)
    : (i % 3 === 0 ? [K.S1D, K.S2D, K.S3D][Math.floor(i / 3) % 3] : K.DIM)));
}

/* ------------------------------------------------------------------ geometry */
let G = null;
function geometry() {
  const W = innerWidth, H = innerHeight, pad = 28, hdr = 64, lanes = 196, gap = 36;
  const top = hdr + 64, bottom = H - lanes - 26;
  const aW = Math.round(W * 0.235), bW = Math.round(W * 0.2), cX = pad + aW + gap + bW + gap;
  const A = { x: pad, y: top, w: aW, h: bottom - top };
  const B = { x: pad + aW + gap, y: top, w: bW, h: bottom - top };
  const C = { x: cX + 70, y: top + 34, w: W - pad - cX - 70, h: bottom - top - 66 };
  $("lanes").style.gridTemplateColumns = `${cX - gap / 2}px 1fr`;
  G = { W, H, pad, top, bottom, A, B, C, colX: [A.x, B.x, cX] };
  return G;
}

function poolSlot(q) {
  const { A } = G, list = S.bySport[q.sport], k = list.indexOf(q.id);
  const sh = shownSports(), areaH = (A.h - sh.length * 22) / sh.length, si = Math.max(0, sh.indexOf(q.sport));
  const y0 = A.y + si * (areaH + 22) + 22;
  const cell = Math.max(14, Math.min(sh.length === 1 ? 34 : 26, Math.sqrt((A.w * (areaH - 22)) / Math.max(list.length, 40))));
  const cols = Math.max(1, Math.floor(A.w / cell));
  return { x: A.x + (k % cols + 0.5) * cell, y: y0 + (Math.floor(k / cols) + 0.5) * cell, r: cell * 0.36 };
}

function cellRect(j, n) {
  const { B } = G;
  const cols = Math.max(1, Math.ceil(Math.sqrt((n * B.w) / B.h)));
  const rows = Math.ceil(n / cols), cell = Math.min(B.w / cols, B.h / rows, 64);
  const ox = B.x + (B.w - cols * cell) / 2, oy = B.y;
  return { x: ox + (j % cols) * cell, y: oy + Math.floor(j / cols) * cell, s: cell };
}

const LMAX = 0.6;
function chartX(lift) { const { C } = G; const v = Math.sign(lift) * Math.sqrt(Math.min(Math.abs(lift), LMAX) / LMAX); return C.x + C.w / 2 + v * (C.w / 2) * 0.92; }
const YMAX = Math.sqrt(30);
function lp(p) { return p > 0 ? Math.min(30, -Math.log10(p)) : 30; }
function chartY(p) { const { C } = G; return C.y + C.h - (Math.sqrt(lp(p)) / YMAX) * C.h; }

/* Benjamini-Hochberg, same as backend/stats.py: the largest p that still counts as a discovery at FDR 5% */
function bh(ps, q = 0.05) { const s = [...ps].sort((a, b) => a - b), m = s.length; let bar = 0; s.forEach((p, i) => { if (p <= (q * (i + 1)) / m) bar = p; }); return bar; }

/* ------------------------------------------------------------------ cluster motion */
// which: "all" (both parts to one spot, the pool), "travel" (only the travelling part)
function moveQ(q, x, y, r, opts = {}, which = "travel") {
  const a = q.idx * P;
  if (which === "all") {
    q.pool = { x, y, r };
    swarm.to((i) => (i < a + STAY ? [x + unitStay[i - a][0] * r * 0.45, y + unitStay[i - a][1] * r * 0.45] : [x + unitTravel[i - a - STAY][0] * r, y + unitTravel[i - a - STAY][1] * r]),
      { duration: 1.1, stagger: 0.35, drift: 0.8, bow: 0.18, only: (i) => i >= a && i < a + P, ...opts });
  } else {
    swarm.to((i) => [x + unitTravel[i - a - STAY][0] * r, y + unitTravel[i - a - STAY][1] * r],
      { duration: 1.1, stagger: 0.35, drift: 0.8, bow: 0.18, only: (i) => i >= a + STAY && i < a + P, ...opts });
  }
  q.pos = { x, y, r };
}
// kind of the travelling part, and of the pool marker
function kindQ(q, k, marker = k) {
  const a = q.idx * P;
  for (let i = a; i < a + STAY; i++) swarm.kind(i, marker === K.BASE ? K.DIM : marker);
  for (let i = a + STAY; i < a + P; i++) swarm.kind(i, k);
  q.kind = k;
}

/* ------------------------------------------------------------------ stage furniture */
const stage = $("stage");
function el(tag, cls, html, style) { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; if (style) Object.assign(e.style, style); return e; }
function px(v) { return `${Math.round(v)}px`; }

function buildStage() {
  geometry();
  stage.innerHTML = "";
  const heads = [
    ["01", "The agent <b>decides</b>", "questions to test, by sport"],
    ["02", "Runs on <b>Modal</b>", `one agent per container · <span id="cC">${S.containers}</span> so far`],
    ["03", "What comes <b>back</b>", "higher = less likely to be luck"],
  ];
  heads.forEach(([n, t, sub], i) => {
    stage.append(el("div", "col-h", `<span class="n">${n}</span><span class="eyebrow">${t}</span>`, { left: px(G.colX[i]) }));
    stage.append(el("div", "col-sub", sub, { left: px(G.colX[i]), top: px(G.top - 26) }));
  });
  const { A } = G, sh = shownSports(), areaH = (A.h - sh.length * 22) / sh.length;
  sh.forEach((s, si) => {
    stage.append(el("div", `sport-area sp-${s}`, "", { left: px(A.x - 10), top: px(A.y + si * (areaH + 22) - 6), width: px(A.w + 20), height: px(areaH + 12) }));
    stage.append(el("div", `sport-lab sp-${s}`, `<i class="sdot"></i>${SPORT_NAME[s]}<span class="n" id="sl-${s}"></span><span class="sl-logos">${LOGOS[s]}</span>`, { left: px(A.x), top: px(A.y + si * (areaH + 22)), width: px(A.w) }));
  });
  // chart axes
  const { C } = G;
  [[1, "1 in 10"], [3, "1 in 1,000"], [6, "1 in a million"], [12, "1 in a trillion"], [30, "beyond 1 in 10³⁰"]].forEach(([l, lab]) => {
    stage.append(el("div", "axis y", lab, { left: px(C.x - 76), width: "68px", top: px(chartY(10 ** -l)) }));
  });
  stage.append(el("div", "axis title", "← lower in the situation", { left: px(C.x), top: px(C.y + C.h + 12) }));
  stage.append(el("div", "axis title", "higher in the situation →", { left: px(C.x + C.w - 190), top: px(C.y + C.h + 12), width: "190px", textAlign: "right" }));
  stage.append(el("div", "axis title", "↑ how unlikely it's luck", { left: px(C.x - 76), top: px(C.y - 30) }));
  const bl = el("div", "bar-label", "", { left: px(C.x + 8), top: px(C.y + C.h) });
  bl.id = "barLabel"; stage.append(bl);
  drawCells();
}

function drawCells() {
  stage.querySelectorAll(".cell").forEach((c) => c.remove());
  const n = S.jobs.length;
  S.jobs.forEach((id, j) => {
    const r = cellRect(j, n), c = el("div", "cell", "", { left: px(r.x + 2), top: px(r.y + 2), width: px(r.s - 4), height: px(r.s - 4) });
    c.id = `cell-${j}`;
    if (S.busy.has(id)) c.classList.add("busy");
    stage.append(c);
  });
}

/* luck bar + chart grid on the 2D canvas */
const fx = $("fx"), ctx = fx.getContext("2d");
let barShown = 0;
function drawFx() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  if (fx.width !== Math.round(innerWidth * dpr)) { fx.width = Math.round(innerWidth * dpr); fx.height = Math.round(innerHeight * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  drawTrail();
  if (!S.started || !G || S.view === "results") return;
  const { C } = G;
  ctx.strokeStyle = "rgba(255,255,255,0.05)"; ctx.lineWidth = 1;
  for (const l of [1, 3, 6, 12, 30]) { const y = Math.round(chartY(10 ** -l)) + 0.5; ctx.beginPath(); ctx.moveTo(C.x, y); ctx.lineTo(C.x + C.w, y); ctx.stroke(); }
  ctx.strokeStyle = "rgba(255,255,255,0.10)";
  const mx = Math.round(C.x + C.w / 2) + 0.5; ctx.beginPath(); ctx.moveTo(mx, C.y); ctx.lineTo(mx, C.y + C.h); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(C.x, C.y + C.h + 0.5); ctx.lineTo(C.x + C.w, C.y + C.h + 0.5); ctx.stroke();
  // the bar rises smoothly
  const target = S.bar > 0 ? S.bar : 0.05;
  const tl = lp(target);
  barShown += (tl - barShown) * 0.06;
  if (S.tested || S.bar) {
    const y = C.y + C.h - (Math.sqrt(barShown) / YMAX) * C.h;
    const g = ctx.createLinearGradient(0, y - 40, 0, y);
    g.addColorStop(0, "rgba(255,90,54,0)"); g.addColorStop(1, "rgba(255,90,54,0.07)");
    ctx.fillStyle = g; ctx.fillRect(C.x, y - 40, C.w, 40);
    ctx.strokeStyle = ACCENT; ctx.lineWidth = 1.5; ctx.setLineDash([6, 6]); ctx.lineDashOffset = -performance.now() / 60;
    ctx.beginPath(); ctx.moveTo(C.x, y); ctx.lineTo(C.x + C.w, y); ctx.stroke(); ctx.setLineDash([]);
    const bl = $("barLabel");
    if (bl) { bl.style.top = px(y - 4); bl.textContent = S.bar > 0 ? `luck bar: ${luck(S.bar)} · ${fmtN(S.tested)} tests` : `luck bar: nothing clears it yet · ${fmtN(S.tested)} tests`; }
  }
  // lines from a busy container back toward the chart, faint
}


/* a faint glowing pointer trail (mouse and trackpad only; off for reduced motion and in film mode) */
const trail = [];
const trailOn = !FILM && matchMedia("(pointer: fine)").matches && !matchMedia("(prefers-reduced-motion: reduce)").matches;
if (trailOn) addEventListener("pointermove", (ev) => { if (ev.pointerType === "touch") return; trail.push({ x: ev.clientX, y: ev.clientY, t: performance.now() }); if (trail.length > 40) trail.shift(); });
function drawTrail() {
  if (!trailOn || trail.length < 2) return;
  const now = performance.now();
  while (trail.length && now - trail[0].t > 420) trail.shift();
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1], b = trail[i], life = 1 - (now - b.t) / 420;
    if (life <= 0) continue;
    ctx.strokeStyle = `rgba(255, 120, 80, ${0.22 * life})`; ctx.lineWidth = 6 * life + 1; ctx.lineCap = "round";
    ctx.shadowColor = ACCENT; ctx.shadowBlur = 12 * life;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  ctx.shadowBlur = 0;
}

/* ------------------------------------------------------------------ tags pinned to clusters */
const tags = new Map();
function tagFor(q, cls, html) {
  let t = tags.get(q.id);
  if (!t) { t = el("div", "tag"); t.onclick = () => inspect(S.Q.get(q.id)); document.body.append(t); tags.set(q.id, t); }
  t.className = `tag ${cls}`;
  t.innerHTML = html;
  return t;
}
function dropTag(id) { const t = tags.get(id); if (t) { t.remove(); tags.delete(id); } }
function placeTags() {
  const want = [];
  for (const [id, t] of tags) {
    const q = S.Q.get(id);
    if (!q || !q.pos) continue;
    const [x, y] = swarm.at(q.idx * P + STAY);
    const right = x > innerWidth - 300;
    want.push({ t, x: right ? x - 252 - q.pos.r : x + q.pos.r + 4, y, h: t.offsetHeight || 40 });
  }
  // keep tags from sitting on top of each other: push down in order of y
  want.sort((a, b) => a.y - b.y);
  let floor = (G ? G.top : 120) - 6;  // never under the header or the column headings
  for (const w of want) { w.top = Math.max(w.y - w.h / 2, floor + 6); floor = w.top + w.h; }
  // then keep the stack above the lanes: walk back up from the bottom limit
  const lanes = $("lanes"), limit = (lanes && !lanes.classList.contains("gone") ? lanes.getBoundingClientRect().top : innerHeight) - 8;
  let ceiling = limit;
  for (let i = want.length - 1; i >= 0; i--) { const w = want[i]; w.top = Math.min(w.top, ceiling - w.h); ceiling = w.top - 6; }
  for (const w of want) { w.t.style.left = px(w.x); w.t.style.top = px(w.top + w.h / 2); }
}
function shortQ(q) { const s = q.question || ""; return s.length > 90 ? s.slice(0, 88) + "…" : s; }
function refreshTags() {
  // show the strongest passing findings, the ones under cross-examination, the killed and the published
  // at most MAXTAG at once, in priority: cards, then those on trial, the latest killed, then the strongest passing
  const MAXTAG = 6, all = [...S.Q.values()].filter((q) => q.res);
  const cards = all.filter((q) => q.card);
  const trial = all.filter((q) => q.examining && !q.card).slice(0, 4);
  const killed = all.filter((q) => q.killed).sort((a, b) => (b.verdictAt || 0) - (a.verdictAt || 0)).slice(0, 2);
  const passing = all.filter((q) => q.res.pass && !q.killed && !q.card && !q.examining).sort((a, b) => Math.abs(b.res.lift) - Math.abs(a.res.lift));
  const keep = new Set([...cards, ...trial, ...killed, ...passing].slice(0, Math.max(MAXTAG, cards.length)).map((q) => q.id));
  for (const id of [...tags.keys()]) if (!keep.has(id)) dropTag(id);
  for (const id of keep) {
    const q = S.Q.get(id);
    if (!q.res) continue;
    const v = `${esc(q.res.focus_label || "")} ${fmtVal(q.res.focus, q.res.metric_kind === "rate" ? "pct" : "num")} vs ${fmtVal(q.res.baseline, q.res.metric_kind === "rate" ? "pct" : "num")}`;
    const cls = q.card ? "star" : q.killed ? "bad" : "good";
    const pre = q.card ? "★ card" : q.killed ? "killed" : q.examining ? "on trial" : SPORT_NAME[q.sport];
    tagFor(q, `${cls} sp-${q.sport}`, `<span class="s">${pre}</span><span class="q">${esc(shortQ(q))}</span><span class="v">${v}</span>`);
  }
}

/* ------------------------------------------------------------------ lanes */
function feed(lane, html, { big = false, keep = 4 } = {}) {
  const f = $(`feed${lane}`);
  [...f.children].forEach((c) => c.classList.add("old"));
  const it = el("div", `item${big ? " big" : ""}`, html);
  f.prepend(it);
  while (f.children.length > keep) f.lastChild.remove();
  ["A", "B", "C"].forEach((l) => $(`lane${l}`).classList.toggle("on", l === lane));
  return it;
}
function litWords(node, text, prefix = "") {
  node.innerHTML = prefix + text.split(/\s+/).map((w) => `<span class="w">${esc(w)}</span>`).join(" ");
  const ws = [...node.querySelectorAll(".w")];
  ws.forEach((w, i) => setTimeout(() => w.classList.add("on"), (i * 55) / SPEED));
}
function clock(t) { const m = Math.floor(t / 60), s = Math.floor(t % 60); $("clock").textContent = `${m}:${String(s).padStart(2, "0")}`; }
function counters() {
  const set = (id, v) => { const e = $(id); if (e) e.textContent = v; };
  set("cC", fmtN(S.containers)); set("cK", S.cards.length);
  teamTick();
  SPORTS.forEach((s) => { const e = $(`sl-${s}`); if (e) e.textContent = S.bySport[s].length ? `${S.bySport[s].length}` : ""; });
  const all = [...S.Q.values()];
  set("bQ", fmtN(S.Q.size)); set("bT", fmtN(S.tested)); set("bP", fmtN(all.filter((q) => q.res && q.res.pass).length));
  set("bS", fmtN(all.filter((q) => q.survived === true).length)); set("bK", S.cards.length);
}


/* ------------------------------------------------------------------ the agent team (header) */
const AGENTS = [
  { key: "lead", name: "Lead", what: "Plans the hunt and makes every call: which sports to scout, which questions to test, which near misses to sharpen, what to cross-examine and fact-check, what to publish and when to stop.", how: "Claude with seven tools. It runs as one long job on Modal and explains every decision." },
  { key: "scout", name: "Scouts", what: "Read one sport's database (tables, columns, sample rows) and propose questions worth testing.", how: "One Claude agent per sport, or per niche angle when the hunt is about one sport, each in its own Modal container." },
  { key: "analyst", name: "Analysts", what: "Turn one question into SQL, run it read-only over millions of rows, and repair their own query when it fails. They never do the maths: the numbers come from the query.", how: "One Claude agent per question, each in its own Modal container (2 CPU, 4 GB). Up to 120 at once." },
  { key: "skeptic", name: "Skeptics", what: "Name the most likely boring explanation for a finding (team strength, game state, era) and run a control query that holds it fixed. If the effect collapses, the finding dies.", how: "One Claude agent per finding, each in its own Modal container." },
  { key: "checker", name: "Fact-checkers", what: "Search the web to see whether a finding is already known.", how: "One Claude agent per finding with web search, each in its own Modal container." },
];
const AG = Object.fromEntries(AGENTS.map((a) => [a.key, { launched: 0, running: 0, status: "waiting", n1: 0, n2: 0 }]));
function buildTeam() {
  $("team").innerHTML = AGENTS.map((a, i) => `${i ? '<span class="arrow">→</span>' : ""}<div class="agent" id="ag-${a.key}" tabindex="0">
      <div class="ag-top"><span class="dot"></span><span class="ag-name">${a.name}</span><span class="ag-n" id="agn-${a.key}"></span></div>
      <div class="ag-st" id="ags-${a.key}">waiting</div>
      <div class="ag-pop"><b>${a.name}</b><p>${a.what}</p><p class="m">${a.how}</p><p class="m" style="color:var(--accent)">Click to see everything it did.</p></div></div>`).join("")
    + `<span class="arrow">→</span><div class="agent cards" id="ag-cards" tabindex="0"><div class="ag-top"><span class="ag-name">Cards</span><span class="ag-n hot" id="cK">0</span></div><div class="ag-st" id="ags-cards">none yet</div></div>`;
}
function agent(key, patch) { Object.assign(AG[key], patch); }
document.addEventListener("click", (ev) => {
  const box = ev.target.closest && ev.target.closest(".agent");
  if (!box) return;
  if (box.id === "ag-cards") { if (S.cards.length) detail(S.cards[S.cards.length - 1]); return; }
  agentLog(box.id.replace("ag-", ""));
});
function teamTick() {
  const workers = ["scout", "analyst", "skeptic", "checker"];
  AG.lead.thinking = S.started && !S.done && !workers.some((k) => AG[k].running > 0);
  for (const a of AGENTS) {
    const st = AG[a.key], box = $(`ag-${a.key}`);
    if (!box) continue;
    $(`agn-${a.key}`).textContent = a.key === "lead" ? (st.step ? `step ${st.step}` : "") : st.launched ? `×${st.launched}` : "";
    $(`ags-${a.key}`).textContent = st.status;
    box.classList.toggle("on", st.running > 0 || (a.key === "lead" && st.thinking));
    box.classList.toggle("used", st.launched > 0 || (a.key === "lead" && S.steps > 0));
  }
  const cs = $("ags-cards");
  if (cs) { cs.textContent = S.cards.length ? S.cards.map((c) => c.big_number).join(" · ") : S.done ? "none survived" : "none yet"; $("ag-cards").classList.toggle("on", S.cards.length > 0); }
}
const LEAD_SAYS = {
  scout: () => "briefing the scouts", test: (e) => `testing ${(e.ids || []).length} questions`, add_questions: () => "writing follow-ups",
  cross_examine: (e) => `${(e.ids || []).length} to the skeptics`, fact_check: (e) => `${(e.ids || []).length} to fact-check`,
  publish: () => "publishing a card", finish: () => "stopping the hunt",
};

/* ------------------------------------------------------------------ hover and inspect any question */
const hover = el("div", "tag hover"); hover.style.display = "none"; document.body.append(hover);
function nearestQ(x, y) {
  let best = null, bd = 1e9;
  for (const q of S.Q.values()) for (const p of [q.pos, q.pool]) { if (!p) continue; const d = Math.hypot(p.x - x, p.y - y) - p.r; if (d < bd) { bd = d; best = q; } }
  return bd < 8 ? best : null;
}
function qState(q) {
  if (q.card) return ["star", "★ card"];
  if (q.killed) return ["bad", "explained away"];
  if (q.examining) return ["good", "on trial"];
  if (!q.res) return ["", "waiting to be tested"];
  if (!q.res.ok) return ["", "no clean answer"];
  if (q.res.pass) return ["good", "clears the luck bar"];
  return ["", "could be luck"];
}
addEventListener("pointermove", (ev) => {
  if (!S.started || S.view === "results" || $("detail").classList.contains("on") || ev.target !== document.body) { hover.style.display = "none"; document.body.style.cursor = ""; return; }
  const q = nearestQ(ev.clientX, ev.clientY);
  document.body.style.cursor = q ? "pointer" : "";
  if (!q) { hover.style.display = "none"; return; }
  const [cls, st] = qState(q);
  hover.className = `tag hover ${cls}`;
  hover.innerHTML = `<span class="s">${SPORT_NAME[q.sport]} · ${st}</span><span class="q">${esc(shortQ(q))}</span><span class="v">click to see the agents' work</span>`;
  hover.style.display = ""; hover.style.left = px(Math.min(ev.clientX + 14, innerWidth - 270)); hover.style.top = px(ev.clientY);
});
addEventListener("click", (ev) => {
  if (!S.started || S.view === "results" || ev.target !== document.body) return;
  const q = nearestQ(ev.clientX, ev.clientY);
  if (q) inspect(q);
});
function inspect(q) {
  if (!q) return;
  if (q.card) return detail(q.card);
  const r = q.res, kind = r && r.metric_kind === "rate" ? "pct" : "num";
  const [cls, st] = qState(q);
  const trail = [
    q.follow ? ["Lead", "added this as a sharper follow-up to an earlier near miss."] : ["Scout", `proposed it after reading the ${SPORT_NAME[q.sport]} database.`],
    r ? ["Analyst", `wrote the SQL and ran it in its own Modal container: ${r.tries || 1} ${r.tries > 1 ? "tries (it fixed its own query)" : "try"}, ${r.secs ?? "?"} s.`] : ["Analyst", "not tested yet."],
    r && r.ok ? ["Luck bar", r.pass ? `cleared it: ${luck(r.p)} on its own, and still a discovery after allowing for every test in the run.` : `didn't clear it. ${luck(r.p)} sounds rare, but with ${fmtN(S.tested)} questions tested, results like this turn up by chance.`] : null,
    q.verdict ? ["Skeptic", q.verdict.survived ? `tried to explain it away and failed. ${q.verdict.note || ""}` : q.verdict.survived === false ? `explained it away: ${(q.verdict.note || q.verdict.explanation || "").replace(/^mostly explained away:\s*/i, "")}` : q.verdict.note] : null,
    q.novelty ? ["Fact-checker", `${q.novelty === "known" ? "found it already online" : q.novelty === "new" ? "couldn't find it anywhere" : "wasn't sure"}. ${q.noveltyNote || ""}`] : null,
  ].filter(Boolean);
  const d = $("detail");
  d.innerHTML = `<div class="detail-in one"><div class="detail-side card-x">
    <div class="eyebrow">${SPORT_NAME[q.sport]} · <span class="st ${cls}">${st}</span></div>
    <div class="cx-head" style="font-size:26px">${esc(q.question)}</div>
    ${q.hook ? `<p class="cx-text" style="font-style:italic">${esc(q.hook)}</p>` : ""}
    ${r && r.ok ? `<div class="eyebrow">What came back</div><div class="qnums"><div><span class="m">${esc(r.focus_label || "focus")}</span><b>${fmtVal(r.focus, kind)}</b><span class="m">n = ${fmtN(r.n_focus)}</span></div><div><span class="m">${esc(r.baseline_label || "baseline")}</span><b>${fmtVal(r.baseline, kind)}</b><span class="m">n = ${fmtN(r.n_baseline)}</span></div><div><span class="m">${esc(r.metric || "")}</span><b>${r.lift >= 0 ? "+" : ""}${Math.round((r.lift || 0) * 100)}%</b><span class="m">${luck(r.p)}</span></div></div>` : r ? `<p class="cx-text">${esc(r.error || "The analyst couldn't get a clean answer.")}</p>` : ""}
    <div class="eyebrow">Which agents worked on it</div>
    <ol class="qtrail">${trail.map(([who, what]) => `<li><b>${who}</b> ${esc(what)}</li>`).join("")}</ol>
    ${r && r.sql ? `<div class="eyebrow">The analyst's SQL</div><pre>${esc(r.sql)}</pre>` : ""}
    ${r && r.attempts && r.attempts.length ? `<div class="eyebrow">Queries that failed first</div>${r.attempts.map((a) => `<p class="cx-text m">✗ ${esc(a.error)}</p>`).join("")}` : ""}
    <div class="detail-actions"><button class="btn ghost sm" id="closeD">Close</button></div></div></div>`;
  d.classList.add("on");
  d.onclick = (ev) => { if (ev.target === d) d.classList.remove("on"); };
  $("closeD").onclick = () => d.classList.remove("on");
}

/* ------------------------------------------------------------------ one agent's log (click a box in the team bar) */
function agentLog(key) {
  const a = AGENTS.find((x) => x.key === key); if (!a) return;
  const all = S.order.map((id) => S.Q.get(id));
  const row = (q, right, cls = "") => `<button class="log-row ${cls}" data-id="${esc(q.id)}"><span class="s">${SPORT_NAME[q.sport]}</span><span class="q">${esc(q.question)}</span><span class="r">${right}</span></button>`;
  const kind = (q) => (q.res && q.res.metric_kind === "rate" ? "pct" : "num");
  let body = "", count = "";
  if (key === "lead") {
    count = `${S.trace.length} decisions`;
    body = S.trace.map((t) => `<div class="log-step"><span class="n mono">${String(t.step).padStart(2, "0")}</span><div><span class="tool">${TOOL_WORD[t.tool] || t.tool}</span><p>${esc(t.why || "")}</p>${t.angles ? `<span class="m">Angles: ${t.angles.map(esc).join(" · ")}</span>` : ""}${t.modal ? `<span class="m">→ Modal: ${esc(t.modal.what)} (${fmtN(t.modal.containers)} containers)</span>` : ""}${t.back.length ? `<span class="m">← ${t.back.map(esc).join(" · ")}</span>` : ""}</div></div>`).join("");
  } else if (key === "scout") {
    const first = all.filter((q) => !q.follow), follow = all.filter((q) => q.follow);
    count = `${first.length} questions proposed${follow.length ? ` · ${follow.length} follow-ups by the lead` : ""}`;
    body = first.map((q) => row(q, esc(q.hook || ""))).join("") + (follow.length ? `<div class="log-sub">Follow-ups the lead wrote itself</div>` + follow.map((q) => row(q, esc(q.hook || ""))).join("") : "");
  } else if (key === "analyst") {
    const t = all.filter((q) => q.res);
    const fixed = t.filter((q) => q.res.tries > 1).length, failed = t.filter((q) => !q.res.ok).length;
    count = `${t.length} questions answered · ${fixed} fixed their own SQL · ${failed} gave up honestly`;
    body = t.map((q) => row(q, q.res.ok ? `${esc(q.res.focus_label || "")} <b>${fmtVal(q.res.focus, kind(q))}</b> vs ${fmtVal(q.res.baseline, kind(q))} · ${luck(q.res.p)}<i>${q.res.tries || 1} ${q.res.tries > 1 ? "tries" : "try"} · ${q.res.secs ?? "?"} s</i>` : `<span class="m">${esc(q.res.error || "no clean answer")}</span><i>${q.res.tries || 1} tries</i>`, q.card ? "star" : q.killed ? "bad" : q.res.pass ? "good" : "")).join("");
  } else if (key === "skeptic") {
    const t = all.filter((q) => q.verdict);
    count = `${t.filter((q) => q.verdict.survived).length} held up · ${t.filter((q) => q.verdict.survived === false).length} explained away`;
    body = t.map((q) => row(q, `${q.verdict.survived ? `<b class="ok">held up</b>` : q.verdict.survived === false ? `<b class="no">explained away</b>` : "<b>couldn't test</b>"} ${esc(q.verdict.explanation || q.verdict.note || "")}`, q.verdict.survived ? "good" : "bad")).join("");
  } else if (key === "checker") {
    const t = all.filter((q) => q.novelty);
    count = `${t.filter((q) => q.novelty === "new").length} new · ${t.filter((q) => q.novelty === "known").length} already known`;
    body = t.map((q) => row(q, `${q.novelty === "known" ? "<b>already known</b>" : q.novelty === "new" ? `<b class="ok">new</b>` : "<b>unclear</b>"} ${esc(q.noveltyNote || "")}`)).join("");
  }
  const d = $("detail");
  d.innerHTML = `<div class="detail-in one wide"><div class="detail-side card-x">
    <div class="eyebrow">Agent log · ${AG[key].launched ? `${fmtN(AG[key].launched)} Modal containers` : key === "lead" ? "one long Modal job" : "not used yet"}</div>
    <div class="cx-head" style="font-size:30px">${a.name}</div>
    <p class="cx-text">${a.what}</p><p class="cx-text m mono">${a.how}</p>
    <div class="eyebrow">${count || "Nothing yet"}</div>
    <div class="log">${body || `<p class="cx-text">Nothing yet. This agent hasn't run.</p>`}</div>
    <div class="detail-actions"><button class="btn ghost sm" id="closeD">Close</button></div></div></div>`;
  d.querySelectorAll(".log-row").forEach((b) => b.onclick = () => inspect(S.Q.get(b.dataset.id)));
  d.classList.add("on");
  d.onclick = (ev) => { if (ev.target === d) d.classList.remove("on"); };
  $("closeD").onclick = () => d.classList.remove("on");
}

/* ------------------------------------------------------------------ the lead's trail (results page) */
function traceSection() {
  const t = el("section", "trace");
  const rows = S.trace.map((s) => `<div class="trace-row">
      <span class="n mono">${String(s.step).padStart(2, "0")}</span>
      <div><span class="tool">${TOOL_WORD[s.tool] || s.tool}</span><p>${esc(s.why || "")}</p></div>
      <div>${s.modal ? `${esc(s.modal.what)}<span class="m">${fmtN(s.modal.containers)} container${s.modal.containers === 1 ? "" : "s"}</span>` : `<span class="m">no Modal workers: the lead does this itself</span>`}</div>
      <div>${[...s.back.map((b) => esc(b)), ...s.cards.map((c) => `<span class="acc">★ ${esc(c)}</span>`)].join("<br>") || `<span class="m">—</span>`}</div></div>`).join("");
  t.innerHTML = `<div><div class="eyebrow">The agent's trail</div><h3 class="display">How the lead ran this hunt.</h3>
    <p class="sub">Every call the lead agent made, in its own words, what it sent to Modal, and what came back.</p></div>
    <div class="trace-head"><span></span><span>The agent decides</span><span>Runs on Modal</span><span>What comes back</span></div>${rows}`;
  return t;
}

/* ------------------------------------------------------------------ challenge a card: a live skeptic on Modal */
const DOUBTS = {
  cricket: ["It's just the death overs", "It's weaker teams", "It's the format, not the situation"],
  football: ["It's just team strength", "It's the league", "Home advantage explains it"],
  nba: ["It's just team strength", "Home advantage explains it", "The game changed over the years"],
};
function challengeBlock(c) {
  return `<div class="challenge"><div class="eyebrow">Doubt it?</div>
    <p class="cx-text">Tell the skeptic what you think explains it. A fresh skeptic agent starts in its own Modal container, writes a control query that tests your doubt, and runs it on the real data.</p>
    <div class="ch-chips">${(DOUBTS[c.sport] || DOUBTS.nba).map((d) => `<button type="button">${esc(d)}</button>`).join("")}</div>
    <form class="ch-form" id="chForm"><input id="chQ" maxlength="300" autocomplete="off" placeholder="I think it's because…" /><button class="btn sm" type="submit">Send a skeptic</button></form>
    <div id="chOut"></div></div>`;
}
function wireChallenge(c) {
  const f = $("chForm"); if (!f) return;
  document.querySelectorAll(".ch-chips button").forEach((b) => b.onclick = () => { $("chQ").value = b.textContent; $("chQ").focus(); });
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const doubt = $("chQ").value.trim(); if (!doubt) return;
    const out = $("chOut"), btn = f.querySelector("button"); btn.disabled = true;
    const steps = ["starting a fresh Modal container", "reading the original SQL", "turning your doubt into a control", "running the control over the data", "comparing the effect"];
    const t0 = performance.now();
    out.innerHTML = `<div class="ch-run"><span class="spin"></span><span id="chStep">${steps[0]}</span><span class="mono m" id="chT">0 s</span></div>`;
    const tick = setInterval(() => { const s = (performance.now() - t0) / 1000; const e1 = $("chT"), e2 = $("chStep"); if (e1) e1.textContent = `${Math.floor(s)} s`; if (e2) e2.textContent = steps[Math.min(steps.length - 1, Math.floor(s / 4))]; }, 250);
    try {
      const r = await fetch(`${API}/api/challenge`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ card: c, doubt }) });
      if (!r.ok) throw new Error(r.status === 429 ? "Challenges are capped right now. Try again later." : `The skeptic couldn't start (${r.status}).`);
      const v = await r.json(), k = c.kind === "rate" ? "pct" : "num", ctl = v.controlled || {};
      const head = v.survived ? `<b class="ok">✓ Your doubt doesn't explain it.</b> ${Math.round((v.effect_ratio || 0) * 100)}% of the effect is still there.`
        : v.survived === false ? `<b class="no">✗ You may be right.</b> ${(v.effect_ratio || 0) < 0.5
            ? `Only ${Math.round((v.effect_ratio || 0) * 100)}% of the effect survives the control.`
            : `${Math.round(v.effect_ratio * 100)}% of the effect is still there, but on the smaller controlled sample it could be luck${ctl.p ? ` (p = ${ctl.p < 0.001 ? ctl.p.toExponential(0) : ctl.p.toFixed(2)})` : ""}.`}`
        : `<b>? The skeptic couldn't test that.</b> ${esc(v.note || "")}`;
      out.innerHTML = `<div class="ch-verdict ${v.survived ? "ok" : v.survived === false ? "bad" : ""}">${head}
        ${v.explanation ? `<p>${esc(v.explanation)}</p>` : ""}${v.control ? `<p class="m">Control: ${esc(v.control)}</p>` : ""}
        ${ctl.ok ? `<div class="ch-nums"><span>${esc(c.focus.label)} <b>${fmtVal(ctl.focus, k)}</b> <i>n = ${fmtN(ctl.n_focus)}</i></span><span>${esc(c.baseline.label)} <b>${fmtVal(ctl.baseline, k)}</b> <i>n = ${fmtN(ctl.n_baseline)}</i></span>${ctl.seasons_total ? `<span>same direction in <b>${ctl.seasons_agree} of ${ctl.seasons_total}</b> seasons</span>` : ""}</div>` : ""}
        ${v.sql ? `<details><summary>The skeptic's control SQL</summary><pre>${esc(v.sql)}</pre></details>` : ""}
        <span class="m">A skeptic agent ran this on Modal in ${v.secs ?? Math.round((performance.now() - t0) / 1000)} s.</span></div>`;
    } catch (err) { out.innerHTML = `<div class="ch-verdict"><b>${esc(err.message)}</b></div>`; }
    finally { clearInterval(tick); btn.disabled = false; }
  };
}

/* ------------------------------------------------------------------ the event handler */
const TOOL_WORD = { scout: "scout", add_questions: "dig deeper", test: "test", cross_examine: "cross-examine", fact_check: "fact-check", publish: "publish", finish: "finish" };
const JOB_WORD = { scout: "scouts", analyst: "analysts", skeptic: "skeptics", checker: "fact-checkers" };

function addQuestion(h, follow) {
  if (S.Q.has(h.id) || S.order.length >= QMAX) return;
  const q = { ...h, idx: S.order.length, follow };
  S.Q.set(h.id, q); S.order.push(h.id); S.bySport[h.sport]?.push(h.id);
}

function startJobs(ids, kind) {
  S.jobs = ids.slice(0, 160); S.jobDone = 0; S.jobKind = kind; S.busy = new Set(S.jobs);
  drawCells();
  S.jobs.forEach((id, j) => {
    const q = S.Q.get(id);
    if (!q) return;
    const r = cellRect(j, S.jobs.length);
    q.cell = j;
    kindQ(q, sk(q));
    moveQ(q, r.x + r.s / 2, r.y + r.s / 2, Math.min(r.s * 0.34, 12), { delay: (j / S.jobs.length) * 0.6, duration: 1.0 });
  });
}
function jobBack(id, ok) {
  if (!S.busy.has(id)) return;
  S.busy.delete(id); S.jobDone++;
  const j = S.jobs.indexOf(id), c = $(`cell-${j}`);
  if (c) { c.classList.remove("busy"); if (ok) { c.classList.add("flash"); setTimeout(() => c.classList.remove("flash"), 260); } }
  updateModalLine();
}
let modalLine = null;
function updateModalLine() {
  if (!modalLine) return;
  const n = S.jobs.length, d = S.jobDone;
  modalLine.querySelector(".prog").innerHTML = `<span class="${d === n ? "ok" : "acc"}">${d}/${n} back</span>${d < n ? ` · ${n - d} still running` : ""}`;
}

function placeResult(q) {
  const r = q.res;
  if (!r.ok) { kindQ(q, K.DIM, K.DIM); const p = poolSlot(q); moveQ(q, p.x, p.y, p.r * 0.7, { duration: 0.9 }, "all"); return; }
  const x = chartX(r.lift || 0), y = chartY(r.p);
  const big = Math.min(11, 5 + Math.log10((r.n_focus || 10) + 1) * 1.2);
  kindQ(q, q.card ? K.ACCENT : q.killed ? K.BAD : r.pass ? sk(q) : skd(q));
  moveQ(q, x + (R() - 0.5) * 6, y + (R() - 0.5) * 6, q.card ? big * 1.5 : big, { duration: 1.2 });
}

function apply(e) {
  S.t = e.t; clock(e.t);
  switch (e.kind) {
    case "phase":
      if (e.prompt) {
        $("runPrompt").textContent = `“${e.prompt}”`;
        const f = focusOf(e.prompt);
        if (!S.Q.size && f !== S.focus) { S.focus = f; setTheme(f); relayout(); }
      }
      break;
    case "decide": {
      S.steps++;
      S.trace.push({ step: e.step, tool: e.tool, why: e.why, modal: null, back: [], cards: [] });
      agent("lead", { step: e.step, status: (LEAD_SAYS[e.tool] || (() => e.tool))(e) });
      const it = feed("A", "", { big: true, keep: 3 });
      litWords(it, e.why || "", `<span class="tool">${TOOL_WORD[e.tool] || e.tool}</span>`);
      if (e.angles && e.angles.length > 1) {
        const short = (x) => { const t = String(x).split(/[:(;]| - /)[0].trim(); return t.length > 38 ? t.slice(0, 36) + "…" : t; };
        it.insertAdjacentHTML("beforeend", `<div class="angles"><span class="m">${e.angles.length} niche angles, one scout each:</span>${e.angles.map((x) => `<span class="ang" title="${esc(x)}">${esc(short(x))}</span>`).join("")}</div>`);
        S.trace[S.trace.length - 1].angles = e.angles;
      }
      $("laneAn").textContent = `step ${e.step}`;
      if (e.tool === "cross_examine" || e.tool === "fact_check") (e.ids || []).forEach((id) => { const q = S.Q.get(id); if (q) q.examining = true; });
      refreshTags(); teamTick();
      break;
    }
    case "modal": {
      S.containers += e.containers || 0; S.peak = Math.max(S.peak, e.containers || 0);
      if (S.trace.length) S.trace[S.trace.length - 1].modal = { what: e.what, containers: e.containers || 0, job: e.job };
      if (AG[e.job]) agent(e.job, { launched: AG[e.job].launched + (e.containers || 0), running: AG[e.job].running + (e.containers || 0),
        status: { scout: "reading the data", analyst: `${AG.analyst.running + (e.containers || 0)} writing SQL`, skeptic: "seeking boring causes", checker: "searching the web" }[e.job] });
      modalLine = feed("B", `<span class="t">${e.job}</span>${esc(e.what)}<br><span class="m prog"></span>`, { keep: 4 });
      $("laneBn").textContent = `${S.containers} containers`;
      if (e.ids && e.ids.length) startJobs(e.ids, e.job);
      else { S.jobs = Array.from({ length: e.containers || 0 }, (_, i) => `_${e.job}${i}`); S.busy = new Set(S.jobs); S.jobDone = 0; drawCells(); }
      updateModalLine(); counters();
      break;
    }
    case "hypotheses": {
      if (e.follow_up) { agent("lead", { status: `added ${(e.items || []).length} follow-ups` }); if (S.trace.length) S.trace[S.trace.length - 1].back.push(`${(e.items || []).length} sharper questions added`); }
      else agent("scout", { running: 0, status: `${S.Q.size + (e.items || []).length} questions` });
      if (S.focus && (e.items || []).some((h) => h.sport !== S.focus)) { S.focus = null; setTheme(null); relayout(0.8); }
      (e.items || []).forEach((h) => addQuestion(h, e.follow_up));
      // scout containers are done: clear them
      S.jobs.forEach((id) => jobBack(id, true));
      // fly each new question from the dust into its pool slot
      const items = (e.items || []).map((h) => S.Q.get(h.id)).filter(Boolean);
      for (const q of S.Q.values()) if (!q.res && q.kind !== K.WAIT) { const p = poolSlot(q); moveQ(q, p.x, p.y, p.r, { duration: 0.8, stagger: 0.1 }, "all"); }
      items.forEach((q, k) => { kindQ(q, e.follow_up ? K.BRIGHT : sk(q), e.follow_up ? K.BRIGHT : sk(q)); const p = poolSlot(q); moveQ(q, p.x, p.y, p.r, { delay: (k / Math.max(items.length, 1)) * 1.2, duration: 1.4, stagger: 0.5 }, "all"); });
      if (e.follow_up) feed("A", `<span class="tool">dig deeper</span>${items.map((q) => esc(q.question)).slice(0, 2).join(" · ")}`, { keep: 3 });
      counters();
      break;
    }
    case "result": {
      const q = S.Q.get(e.id);
      if (!q) break;
      q.res = { ...e, pass: false };
      S.tested++; S.work += e.secs || 0;
      if (e.ok && e.p !== null && e.p !== undefined) { S.ps.push(e.p); S.bar = bh(S.ps); }
      jobBack(e.id, e.ok);
      placeResult(q);
      { const a = AG.analyst; a.running = Math.max(0, a.running - 1); if (e.tries > 1) a.n1++;
        a.status = a.running ? `${a.running} running · ${fmtN(S.tested)} done` : `${fmtN(S.tested)} answered`; }
      counters();
      break;
    }
    case "bar": {
      S.bar = e.threshold_p;
      const passed = new Set(e.passed || []);
      for (const q of S.Q.values()) if (q.res) { const was = q.res.pass; q.res.pass = passed.has(q.id); if (was !== q.res.pass && !q.killed && !q.card) kindQ(q, q.res.pass ? sk(q) : q.res.ok ? skd(q) : K.DIM); }
      const it = feed("C", `<span class="t">bar</span>Luck bar is now <span class="acc">${S.bar > 0 ? luck(S.bar) : "unreachable"}</span> after ${fmtN(e.tested)} tests. <span class="ok">${passed.size} clear it.</span>`, { keep: 4 });
      refreshTags(); counters();
      break;
    }
    case "back":
      feed("C", `<span class="t">back</span>${esc(e.summary)}`, { keep: 4 });
      if (S.trace.length) S.trace[S.trace.length - 1].back.push(e.summary);
      break;
    case "verdict": {
      const q = S.Q.get(e.id);
      if (!q) break;
      jobBack(e.id, true);
      q.examining = false;
      q.killed = e.survived === false; q.verdictAt = performance.now();
      q.survived = e.survived;
      q.verdict = e;
      if (q.res) placeResult(q);
      { const a = AG.skeptic; a.running = Math.max(0, a.running - 1); if (e.survived) a.n1++; else if (e.survived === false) a.n2++;
        a.status = a.running ? `${a.running} running · ${a.n1 + a.n2} done` : `${a.n1} held · ${a.n2} killed`; }
      feed("C", e.survived ? `<span class="ok">✓ holds up</span> ${esc(shortQ(q))}<br><span class="m">${esc(e.note || "")}</span>`
        : e.survived === false ? `<span class="no">✗ explained away</span> ${esc(shortQ(q))}<br><span class="m">${esc(e.explanation || e.note || "")}</span>`
        : `<span class="m">? ${esc(e.note || "")}</span>`, { keep: 4 });
      refreshTags(); counters();
      break;
    }
    case "novelty": {
      const q = S.Q.get(e.id);
      jobBack(e.id, true);
      if (q) { q.examining = false; q.novelty = e.known ? "known" : e.known === false ? "new" : "unclear"; q.noveltyNote = e.note; if (q.res) placeResult(q); }
      { const a = AG.checker; a.running = Math.max(0, a.running - 1); if (e.known) a.n2++; else if (e.known === false) a.n1++;
        a.status = a.running ? `${a.running} searching` : `${a.n1} new · ${a.n2} known`; teamTick(); }
      feed("C", `${e.known ? `<span class="m">already known</span>` : `<span class="acc">new</span>`} ${esc(q ? shortQ(q) : e.id)}<br><span class="m">${esc(e.note || "")}</span>`, { keep: 4 });
      refreshTags();
      break;
    }
    case "card": {
      const c = e.card, q = S.Q.get(c.id);
      S.cards.push(c);
      if (q) { q.card = c; if (q.res) placeResult(q); }
      feed("C", `<span class="acc">★ card</span> ${esc(c.headline)}`, { keep: 4 });
      if (S.trace.length) S.trace[S.trace.length - 1].cards.push(c.headline);
      moment(c);
      refreshTags(); counters();
      break;
    }
    case "done":
      S.done = e;
      agent("lead", { status: `done · ${S.cards.length} card${S.cards.length === 1 ? "" : "s"}` }); teamTick();
      $("liveDot").style.visibility = "hidden";
      feed("A", "", { big: true, keep: 3 }).innerHTML = `<span class="tool">done</span>${esc(e.summary || "")}`;
      setTimeout(function wait() { if (momentBusy) return setTimeout(wait, 200); showResults(); }, 2600 / SPEED);  // let the last card moment finish first
      break;
    case "error":
      feed("C", `<span class="no">error</span> ${esc(e.message)}`, { keep: 4 });
      break;
  }
}

/* ------------------------------------------------------------------ card moments and results */
const momentQ = [];
let momentBusy = false, momentTok = 0;
function moment(c) { momentQ.push(c); if (!momentBusy) nextMoment(); }
function nextMoment() {
  const c = momentQ.shift();
  const m = $("moment");
  if (!c) { momentBusy = false; m.classList.remove("on"); return; }
  momentBusy = true;
  const tok = ++momentTok;
  m.innerHTML = ""; const oa = onAir(c); oa.insertAdjacentHTML("afterbegin", `<div class="oa-label"><span class="live-dot"></span>Ready for air</div>`); m.append(oa);
  requestAnimationFrame(() => { if (tok === momentTok) m.classList.add("on"); });  // a late frame must not re-open a closed card
  setTimeout(() => { momentTok++; m.classList.remove("on"); setTimeout(nextMoment, 700); }, 4200 / SPEED);
}

function showResults() {
  S.view = "results";
  momentTok++; $("moment").classList.remove("on");
  for (const id of [...tags.keys()]) dropTag(id);
  $("stage").classList.add("gone"); $("lanes").classList.add("gone");
  // particles: everything into a dim ring, cards' clusters bright
  const w = innerWidth, h = innerHeight, Rr = Math.min(w, h) * 0.62;
  swarm.to((i) => { const a = (i / N) * Math.PI * 2 * 3 + R() * 0.3, b = 1 + (R() - 0.5) * 0.18; return [w / 2 + Math.cos(a) * Rr * b * 1.35, h / 2 + Math.sin(a) * Rr * b * 0.9]; },
    { duration: 2.2, stagger: 1.2, drift: 1.2 });
  swarm.setKinds((i) => (i < BG0 && S.order[Math.floor(i / P)] && S.Q.get(S.order[Math.floor(i / P)])?.card ? K.ACCENT : i % 4 === 0 ? K.BASE : K.DIM));
  const r = $("results");
  const tested = S.tested, passed = [...S.Q.values()].filter((q) => q.res && q.res.pass).length;
  r.innerHTML = `<div class="res-head"><div><div class="eyebrow">Tonight's pack · verified · ready for air</div><h2 class="display">${S.cards.length ? `${S.cards.length} stat${S.cards.length === 1 ? "" : "s"} <em>nobody</em> has said on air.` : `Nothing survived <em>this</em> time.`}</h2>
    <p>${esc(S.done?.summary || "")}${S.cards.length ? "" : " That's the point: it only reports what's real."}</p>
    ${S.work > 60 ? `<p class="modal-line">On Modal: <b>${Math.round(S.work / 60)} minutes</b> of analyst work, run side by side in a <b>${Math.max(1, Math.round((S.done?.t || S.t) / 60))}-minute</b> hunt, with up to <b>${fmtN(S.peak)} containers</b> at once.</p>` : ""}</div>
    <div class="res-stats counters"><div class="counter"><div class="val mono">${fmtN(S.Q.size)}</div><div class="lab eyebrow">questions</div></div>
    <div class="counter"><div class="val mono">${fmtN(S.containers)}</div><div class="lab eyebrow">Modal containers</div></div>
    <div class="counter"><div class="val mono">${fmtN(passed)}</div><div class="lab eyebrow">cleared the bar</div></div>
    <div class="counter hot"><div class="val mono">${S.cards.length}</div><div class="lab eyebrow">survived everything</div></div></div></div>
    <div class="grid-cards"></div>`;
  const grid = r.querySelector(".grid-cards");
  S.cards.forEach((c, i) => { const k = renderCard(c); k.style.animation = `rise 800ms var(--ease-out) ${i * 140}ms both`; k.onclick = () => detail(c); grid.append(k); });
  if (S.trace.length) r.append(traceSection());
  r.append(graveyard());
  r.classList.add("on");
}

function graveyard() {
  const all = [...S.Q.values()];
  const failed = all.filter((q) => q.res && !q.res.ok).length;
  const luckN = all.filter((q) => q.res && q.res.ok && !q.res.pass).length;
  const killed = all.filter((q) => q.killed);
  const known = all.filter((q) => q.novelty === "known" && !q.card);
  const g = el("section", "grave");
  const items = [
    ...killed.map((q) => `<div class="grave-item sp-${q.sport}"><span class="s">${SPORT_NAME[q.sport]} · explained away</span><span class="q">${esc(q.question)}</span><span class="why">${esc(q.verdict?.explanation || q.verdict?.note || "")} ${q.verdict?.note ? `<span class="m">${esc(q.verdict.note)}</span>` : ""}</span></div>`),
    ...known.map((q) => `<div class="grave-item sp-${q.sport}"><span class="s">${SPORT_NAME[q.sport]} · already known</span><span class="q">${esc(q.question)}</span><span class="why">${esc(q.noveltyNote || "")}</span></div>`),
  ];
  g.innerHTML = `<div><div class="eyebrow">The graveyard</div><h3 class="display">What didn't make it, and why.</h3>
    <p class="sub">An agent that only shows you hits is lying to you. Every question tested raises the bar for the others, and the skeptic and fact-checker get a veto.</p></div>
    <div class="grave-stats">
      <div class="grave-stat"><div class="val">${fmtN(luckN)}</div><div class="lab">answered, but could be luck once you allow for ${fmtN(S.tested)} tests</div></div>
      <div class="grave-stat"><div class="val">${fmtN(killed.length)}</div><div class="lab">cleared the bar, then the skeptic explained them away</div></div>
      <div class="grave-stat"><div class="val">${fmtN(known.length)}</div><div class="lab">real, but already known: the fact-checker found them online</div></div>
      <div class="grave-stat"><div class="val">${fmtN(failed)}</div><div class="lab">the data couldn't answer honestly (too few cases, or no clean query)</div></div>
    </div>
    ${items.length ? `<div class="grave-list">${items.join("")}</div>` : ""}
    <div class="res-actions"><button class="btn ghost sm" id="replayBtn">Replay the hunt</button><button class="btn ghost sm" id="newBtn">Start a new hunt</button></div>`;
  g.querySelector("#replayBtn").onclick = () => location.reload();
  g.querySelector("#newBtn").onclick = () => { location.href = location.pathname + (API ? `?api=${encodeURIComponent(API)}` : ""); };
  return g;
}

// html-to-image can't read Google's cross-origin font CSS, so embed the graphic's fonts ourselves
let fontCSS = null;
async function embedFonts() {
  if (fontCSS) return fontCSS;
  const css = await (await fetch("https://fonts.googleapis.com/css2?family=Barlow+Condensed:ital,wght@0,700;1,800&family=Geist:wght@600&family=Geist+Mono:wght@500&display=swap")).text();
  let out = css.replace(/\/\* (?!latin \*\/)[^*]+ \*\/\s*@font-face\s*{[^}]*}/g, "");  // latin subsets only
  const urls = [...new Set(out.match(/https:\/\/fonts\.gstatic\.com[^)]+/g) || [])];
  await Promise.all(urls.map(async (u) => {
    const b = await (await fetch(u)).blob();
    const d = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
    out = out.split(u).join(d);
  }));
  return (fontCSS = out);
}

function detail(c) {
  const d = $("detail");
  d.innerHTML = `<div class="detail-in"><div></div><div class="detail-side card-x" style="width:auto">
    <div class="eyebrow">How it looks on air</div><div class="oa-slot"></div>
    <div class="detail-actions"><button class="btn sm" id="dlPng">Download for air · 1080p</button><button class="btn ghost sm" id="closeD">Close</button></div>
    <div class="eyebrow">The question</div><div class="cx-head" style="font-size:24px">${esc(c.question)}</div>
    ${challengeBlock(c)}
    <div class="eyebrow">How it was tested</div><p class="cx-text">One analyst agent wrote this SQL and ran it in its own Modal container over ${fmtN(c.focus.n + c.baseline.n)} ${esc(c.unit || "cases")}. Row-level p = ${c.p.toExponential(1)} (${luck(c.p_adj)} after allowing for all ${fmtN(c.tests_in_run)} questions). Rows within a match aren't independent, so the card uses the stricter season test: ${c.seasons_agree} of ${c.seasons_total} seasons point the same way, ${luck(c.p_seasons)} by chance.</p>
    <pre>${esc(c.sql)}</pre>
    ${c.skeptic && c.skeptic.explanation ? `<div class="eyebrow">What the hunt's skeptic already tried</div><p class="cx-text">${esc(c.skeptic.explanation)}</p><p class="cx-text"><span style="color:var(--text)">Control:</span> ${esc(c.skeptic.control || "")}${c.skeptic.effect_ratio ? ` <span style="color:var(--good)">${Math.round(c.skeptic.effect_ratio * 100)}% of the effect remained.</span>` : ""}</p>` : ""}
    ${c.sources && c.sources.length ? `<div class="eyebrow">Fact-check sources</div>${c.sources.map((s) => `<a href="${esc(s)}" target="_blank" rel="noopener">${esc(s)}</a>`).join("")}` : ""}
    </div></div>`;
  d.querySelector(".detail-in").firstElementChild.replaceWith(renderCard(c));
  d.querySelector(".oa-slot").append(onAir(c));
  wireChallenge(c);
  d.classList.add("on");
  d.onclick = (ev) => { if (ev.target === d) d.classList.remove("on"); };
  $("closeD").onclick = () => d.classList.remove("on");
  $("dlPng").onclick = async () => {
    try {
      const { toPng } = await import("https://esm.sh/html-to-image@1");
      const node = d.querySelector(".oa-slot .onair");
      const url = await toPng(node, { pixelRatio: 1920 / node.offsetWidth, backgroundColor: "#09090b", fontEmbedCSS: await embedFonts() });
      const a = document.createElement("a"); a.href = url; a.download = `stat-hunter-${c.id}-on-air.png`; a.click();
    } catch (err) { console.error(err); }
  };
}

/* ------------------------------------------------------------------ start: hero -> hunt */
function enterHunt(prompt) {
  if (S.started) return;
  S.started = true;
  $("hero").classList.add("gone");
  $("hdr").classList.remove("gone");
  $("stage").classList.remove("gone");
  $("lanes").classList.remove("gone");
  $("runPrompt").textContent = `“${prompt}”`;
  S.focus = focusOf(prompt); setTheme(S.focus); document.documentElement.classList.add("hunting");
  buildTeam(); teamTick();
  buildStage();
  swarm.to(dust(), { duration: 2.0, stagger: 0.9, drift: 1.4 });
  swarm.setKinds((i) => (i % 5 === 0 ? K.DIM : K.HIDDEN));
  for (let i = BG0; i < N; i++) swarm.kind(i, i % 3 === 0 ? K.DIM : K.HIDDEN);
}

/* a playback queue so bursts of events land one after another */
let queue = [], playing = false, lastT = 0, demoMode = false;
function enqueue(evts) { queue.push(...evts); if (!playing) pump(); }
function pump() {
  const e = queue.shift();
  if (!e) { playing = false; return; }
  playing = true;
  apply(e);
  let wait;
  if (demoMode) { const gap = Math.max(0, (queue[0]?.t ?? e.t) - e.t); wait = Math.min(gap, e.kind === "result" ? 0.12 : 1.6) * 1000 / SPEED; if (e.kind === "decide") wait = Math.max(wait, 1500 / SPEED); }
  else wait = queue.length > 40 ? 15 : e.kind === "result" ? 45 : e.kind === "decide" ? 900 : 120;
  setTimeout(pump, wait);
}

async function startLive(prompt) {
  enterHunt(prompt);
  try {
    const r = await fetch(`${API}/api/hunt`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt }) });
    if (!r.ok) throw new Error(r.status === 429 ? "Live hunts are capped right now" : `Could not start (${r.status})`);
    const { id, joined, prompt: theirs } = await r.json();
    if (joined) { $("runPrompt").textContent = `“${theirs}”`; showErr("Another hunt is already running, so you're watching it live."); }
    history.replaceState(null, "", `?run=${id}${API ? `&api=${encodeURIComponent(API)}` : ""}`);
    watch(id);
  } catch (err) { showErr(`${err.message}. Showing a recorded hunt instead.`); startDemo(); }
}

async function watch(id) {
  let chunk = 0, misses = 0;
  const t0 = performance.now();
  const tick = setInterval(() => { if (!S.done) clock((performance.now() - t0) / 1000); }, 500);
  while (true) {
    try {
      const r = await fetch(`${API}/api/runs/${id}?chunk=${chunk}`);
      if (r.ok) {
        const d = await r.json();
        if (d.events.length) enqueue(d.events);
        chunk = d.next;
        if (d.finished) break;
      } else if (++misses > 60) throw new Error("run not found");
    } catch (err) { if (++misses > 60) { showErr(err.message); break; } }
    await new Promise((res) => setTimeout(res, 800));
  }
  clearInterval(tick);
}

async function startDemo(file) {
  demoMode = true;
  const url = file || qs.get("demo") || "runs/demo.json";
  try {
    const d = await (await fetch(url.endsWith(".json") ? url : `runs/${url}.json`)).json();
    enterHunt(d.prompt || "Anything. Surprise me.");
    enqueue(d.events);
  } catch (err) { showErr(`couldn't load the recording (${err.message})`); }
}

function showErr(m) { const e = el("div", "err", esc(m)); document.body.append(e); setTimeout(() => e.remove(), 6000); }

/* ------------------------------------------------------------------ hero wiring */
$("form").addEventListener("submit", (ev) => { ev.preventDefault(); const p = $("q").value.trim() || "Anything. Surprise me."; if (qs.has("demo") && qs.has("hero")) startDemo(); else startLive(p); });
$("demoBtn").addEventListener("click", () => { history.replaceState(null, "", "?demo"); startDemo(); });
// the logo always goes back to the start (keeping ?api= when the page talks to another backend)
document.querySelectorAll("a.brand").forEach((b) => b.addEventListener("click", (ev) => {
  ev.preventDefault();
  location.href = location.pathname + (API ? `?api=${encodeURIComponent(API)}` : "");
}));
// the broadcast ticker along the bottom of the home page: real cards from recorded hunts
const TICKER = [
  ["cricket", "+31%", "Just hit a six? Your wicket is in danger"],
  ["football", "−22%", "Final day isn't a draw-fest. Even bookies miss it"],
  ["nba", "52.4%", "In the NBA, your first shot actually matters"],
  ["cricket", "4.1×", "ODI's final ball: run outs quadruple"],
  ["football", "+34%", "Evenly matched games see a third more red cards"],
  ["cricket", "−49%", "Powerplay ends, and boundaries halve on the very next ball"],
  ["nba", "−6%", "Same shooter, same game: mid-range jumpers fade by the fourth"],
  ["football", "−0.26", "Winning the corner count means you underperformed"],
  ["cricket", "+70%", "Women's T20 keepers stump far more batters than men's"],
  ["cricket", "−40%", "An IPL bowler's first ball rarely takes a wicket"],
];
{
  const items = TICKER.map(([sp, n, h]) => `<span class="tk-item sp-${sp}"><span class="tk-sport">${SPORT_NAME[sp]}</span><b class="tk-num">${esc(n)}</b><span class="tk-h">${esc(h)}</span></span>`).join("");
  $("tkRun").innerHTML = items + items;  // two copies, so the loop is seamless
}

// a sport tile puts one specific niche question in the box; every press brings a new one
let typing = 0;
function typeInto(input, text) {
  const me = ++typing; let i = 0;
  input.classList.toggle("long", text.length > 66);
  const step = () => { if (me !== typing) return; i = Math.min(text.length, i + 2); input.value = text.slice(0, i); input.scrollLeft = 0; if (i < text.length) setTimeout(step, 12); };
  step();
}
function markTile(sport) { document.querySelectorAll(".sport-tile").forEach((x) => x.classList.toggle("on", x.dataset.sport === sport)); }
document.querySelectorAll(".sport-tile").forEach((b) => {
  b.insertAdjacentHTML("beforeend", `<span class="st-again">↻ Press again for another question</span>`);
  b.addEventListener("click", () => {
    const sport = b.dataset.sport;
    markTile(sport); setTheme(sport);
    typeInto($("q"), nextNiche(sport, FILM));
    $("q").focus({ preventScroll: true });
  });
});
$("q").addEventListener("input", () => { const f = focusOf($("q").value); markTile(f); setTheme(f); $("q").classList.toggle("long", $("q").value.length > 66); });
document.querySelectorAll(".btn").forEach((b) => b.addEventListener("pointermove", (ev) => {
  const r = b.getBoundingClientRect(); b.style.setProperty("--mx", `${ev.clientX - r.left}px`); b.style.setProperty("--my", `${ev.clientY - r.top}px`);
}));
// the hero sentence lights up word by word
(() => { const s = $("heroSub"); const words = s.textContent.trim().split(/\s+/); s.innerHTML = words.map((w) => `<span class="w">${esc(w)}</span>`).join(" ");
  [...s.children].forEach((w, i) => setTimeout(() => w.classList.add("on"), 600 + i * 70)); })();
function relayout(dur = 0.01) { buildStage(); counters(); for (const q of S.Q.values()) { const p = poolSlot(q); moveQ(q, p.x, p.y, p.r, { duration: dur, stagger: 0 }, "all"); if (q.res) placeResult(q); } }
addEventListener("resize", () => { if (!S.started) { swarm.place(heroShape()); return; } relayout(); });
addEventListener("keydown", (ev) => { if (ev.key === "Escape") $("detail").classList.remove("on"); });

if (qs.has("run")) { enterHunt("…"); watch(qs.get("run")); }
else if (qs.has("demo") && !qs.has("hero")) startDemo();

(function loop() { requestAnimationFrame(loop); drawFx(); placeTags(); })();
window.__S = S; window.__swarm = swarm; window.__AG = AG; window.__embedFonts = embedFonts;
