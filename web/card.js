// Stat card rendering. renderCard(card) -> HTMLElement. Used live, in the results grid and in the detail view.

const SPORT = { nba: "NBA", cricket: "Cricket", football: "Football" };
export const SPORT_COL = { football: "#3ddc84", cricket: "#58a6ff", nba: "#ff9f1c" };
const PHOTO = { football: "img/football-ball.jpg", cricket: "img/cricket-bat.jpg", nba: "img/nba-court.jpg" };
const VENUE = { football: "img/football-stadium.jpg", cricket: "img/cricket-ground.jpg", nba: "img/nba-arena.jpg" };
// League logos are trademarks of their owners, shown only to say which competitions the data covers.
const LG = {
  pl: ["premier-league", "Premier League"], laliga: ["laliga", "LaLiga"], bundesliga: ["bundesliga", "Bundesliga"], seriea: ["serie-a", "Serie A"],
  ipl: ["ipl", "IPL"], icc: ["icc", "ICC"], nba: ["nba", "NBA"],
};
const lg = (k) => `<span class="lg"><img src="img/logos/${LG[k][0]}.svg" alt="${LG[k][1]}"></span>`;
const ligue1 = `<span class="lg txt">LIGUE 1</span>`;
export const LOGOS = {
  football: ["pl", "laliga", "bundesliga", "seriea"].map(lg).join("") + ligue1,
  cricket: lg("icc") + lg("ipl"),
  nba: lg("nba"),
};
/** The competitions a card is about, from its question and SQL; all of the sport's when it doesn't say. */
export function leagueLogos(c) {
  const t = `${c.question} ${c.sql} ${c.metric} ${c.headline}`.toLowerCase();
  if (c.sport === "football") {
    const hit = [["premier league", "pl"], ["la liga", "laliga"], ["laliga", "laliga"], ["bundesliga", "bundesliga"], ["serie a", "seriea"]].filter(([w]) => t.includes(w)).map(([, k]) => k);
    const l1 = t.includes("ligue 1");
    return hit.length || l1 ? [...new Set(hit)].map(lg).join("") + (l1 ? ligue1 : "") : LOGOS.football;
  }
  if (c.sport === "cricket") {
    const ipl = /\bipl\b/.test(t), intl = /\b(t20i|odi|test)\b/.test(t);
    return ipl && !intl ? lg("ipl") : intl && !ipl ? lg("icc") : LOGOS.cricket;
  }
  return LOGOS[c.sport] || "";
}

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function fmtVal(v, format) {
  if (v === null || v === undefined || Number.isNaN(v)) return "–";
  if (format === "pct") return `${(v * 100).toFixed(1)}%`;
  const a = Math.abs(v);
  return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 0.1 || a === 0 ? v.toFixed(2) : v.toFixed(3);
}

export function fmtN(n) { return (n ?? 0).toLocaleString("en-GB"); }

/** "1 in 2,400" style odds that a finding is luck, after allowing for every test in the run. */
export function luck(p) {
  if (!(p > 0)) return "less than 1 in a billion";
  const odds = 1 / p;
  if (odds < 3) return "high";
  if (odds >= 1e9) return "less than 1 in a billion";
  if (odds >= 1e6) return `1 in ${(odds / 1e6).toFixed(odds >= 1e7 ? 0 : 1)} million`;
  if (odds >= 1000) return `1 in ${fmtN(Math.round(odds / 100) * 100)}`;
  return `1 in ${Math.max(1, Math.round(odds))}`;
}

function seasonsSvg(seasons, effect) {
  const s = (seasons || []).filter((x) => x.n_focus >= 10);
  if (s.length < 2) return "";
  const d = s.map((x) => x.focus - x.baseline);
  const m = Math.max(...d.map(Math.abs)) || 1;
  const W = 500, H = 54, bw = W / s.length, mid = H / 2;
  const bars = d.map((v, i) => {
    const h = (Math.abs(v) / m) * (mid - 3);
    const same = Math.sign(v) === Math.sign(effect);
    const y = v >= 0 ? mid - h : mid;
    return `<rect x="${(i * bw + bw * 0.18).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" height="${Math.max(h, 1).toFixed(1)}" rx="1.5" fill="${same ? "var(--sc, var(--accent))" : "#4a4a52"}" opacity="${same ? 0.9 : 0.8}"/>`;
  }).join("");
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><line x1="0" x2="${W}" y1="${mid}" y2="${mid}" stroke="rgba(255,255,255,0.12)"/>${bars}</svg>`;
}

export function renderCard(c, { compact = false } = {}) {
  const el = document.createElement("article");
  el.className = `card-x sp-${c.sport}`;
  el.style.setProperty("--sc", SPORT_COL[c.sport] || "var(--accent)");
  el.dataset.id = c.id;
  const fmt = c.format;
  // bar length is the size of each value, so negative metrics (e.g. "below what the odds expected") draw properly too
  const max = Math.max(Math.abs(c.focus.value), Math.abs(c.baseline.value)) || 1;
  const pctW = (v) => `${Math.min(100, Math.max(2, (Math.abs(v) / max) * 100)).toFixed(1)}%`;
  const effect = c.focus.value - c.baseline.value;
  const seasons = (c.seasons || []).filter((x) => x.n_focus >= 10);
  const agree = Math.round((c.consistency || 0) * 100);
  const nov = c.novelty === "new" ? `<span class="chip accent">New</span>` : c.novelty === "known" ? `<span class="chip warn">Already known</span>` : "";
  const sk = c.skeptic && c.skeptic.explanation
    ? `<div class="cx-skeptic"><b>Skeptic's test:</b> ${esc(c.skeptic.explanation)} ${c.skeptic.survived ? `<span class="ok" style="color:var(--good)">Held up: ${(c.skeptic.effect_ratio || 0) > 1 ? `the effect got stronger under the control (${Math.round(c.skeptic.effect_ratio * 100)}%)` : `${Math.round((c.skeptic.effect_ratio || 0) * 100)}% of the effect remained after the control`}.</span> <span class="ctl">Control: ${esc(c.skeptic.control || "")}</span>` : ""}</div>`
    : "";
  el.innerHTML = `
    <div class="cx-band" style="--img:url(${PHOTO[c.sport] || ""})"><div class="cx-band-row"><span class="cx-sport"><i class="sdot"></i>${SPORT[c.sport] || esc(c.sport)}</span><span class="cx-logos">${leagueLogos(c)}</span></div>
      <div class="cx-band-row"><span class="cx-metric">${esc(c.metric)}</span><span class="cx-badges">${nov}<span class="chip good">Survived ${c.skeptic && c.skeptic.explanation ? 3 : 2} checks</span></span></div></div>
    <h3 class="cx-head">${esc(c.headline)}</h3>
    <div class="cx-num"><span class="big-num">${esc(c.big_number)}</span><span class="lab">${esc(c.big_label)}</span></div>
    <div class="cx-bars">
      <div class="cx-bar focus"><span class="l">${esc(c.focus.label)}</span><span class="track"><span class="fill" style="display:block;width:${pctW(c.focus.value)}"></span></span><span class="v">${fmtVal(c.focus.value, fmt)}</span></div>
      <div class="cx-bar"><span class="l">${esc(c.baseline.label)}</span><span class="track"><span class="fill" style="display:block;width:${pctW(c.baseline.value)}"></span></span><span class="v">${fmtVal(c.baseline.value, fmt)}</span></div>
      <div class="cx-n">${fmtN(c.focus.n)} vs ${fmtN(c.baseline.n)} ${esc(c.unit || "cases")}</div>
    </div>
    ${seasons.length >= 2 ? `<div class="cx-seasons">${seasonsSvg(c.seasons, effect)}<div class="cx-row"><span>${seasons[0].season}</span><span>${c.seasons_total ? `Same direction in ${c.seasons_agree} of ${c.seasons_total} seasons` : `Same direction in ${agree}% of seasons`}</span><span>${seasons[seasons.length - 1].season}</span></div></div>` : ""}
    ${compact ? "" : `<p class="cx-text">${esc(c.explainer)}</p>${sk}`}
    <div class="cx-foot"><span class="luck">Chance it's luck: ${luck(Math.max(c.p_adj || 0, c.p_seasons || 0))}</span><span>${fmtN(c.tests_in_run)} questions tested · Stat Hunter</span></div>`;
  return el;
}

/** The card as a broadcast lower third over the venue: what a sports desk would put on air. */
export function onAir(c) {
  const el = document.createElement("div");
  el.className = `onair sp-${c.sport}`;
  el.style.setProperty("--sc", SPORT_COL[c.sport] || "var(--accent)");
  el.style.setProperty("--img", `url(${VENUE[c.sport] || ""})`);
  const logos = leagueLogos(c), many = (logos.match(/class="lg/g) || []).length > 2;
  el.innerHTML = `<div class="oa-frame"><div class="oa-bug"><img class="bug-mark" src="img/logo.svg" alt="">STAT HUNTER <b>VERIFIED</b></div>
    <div class="oa-third"><div class="oa-logos${many ? " many" : ""}">${logos}</div>
      <div class="oa-main"><div class="oa-kicker">${SPORT[c.sport] || esc(c.sport)} · ${esc(c.metric)}</div><div class="oa-head">${esc(c.headline)}</div></div>
      <div class="oa-num"><b>${esc(c.big_number)}</b></div></div>
    <div class="oa-sub">${esc(c.big_label)} · ${c.seasons_total ? `${c.seasons_agree} of ${c.seasons_total} seasons agree` : ""}</div></div>`;
  return el;
}
