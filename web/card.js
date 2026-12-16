// Stat card rendering. renderCard(card) -> HTMLElement. Used live, in the results grid and in the detail view.

const SPORT = { nba: "NBA", cricket: "Cricket", football: "Football" };

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function fmtVal(v, format) {
  if (v === null || v === undefined || Number.isNaN(v)) return "–";
  if (format === "pct") return `${(v * 100).toFixed(1)}%`;
  const a = Math.abs(v);
  return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(2);
}

export function fmtN(n) { return (n ?? 0).toLocaleString("en-GB"); }

/** "1 in 2,400" style odds that a finding is luck, after allowing for every test in the run. */
export function luck(p) {
  if (!(p > 0)) return "less than 1 in a billion";
  const odds = 1 / p;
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
    return `<rect x="${(i * bw + bw * 0.18).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" height="${Math.max(h, 1).toFixed(1)}" rx="1.5" fill="${same ? "var(--accent)" : "#4a4a52"}" opacity="${same ? 0.9 : 0.8}"/>`;
  }).join("");
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><line x1="0" x2="${W}" y1="${mid}" y2="${mid}" stroke="rgba(255,255,255,0.12)"/>${bars}</svg>`;
}

export function renderCard(c, { compact = false } = {}) {
  const el = document.createElement("article");
  el.className = "card-x";
  el.dataset.id = c.id;
  const fmt = c.format;
  const max = Math.max(c.focus.value, c.baseline.value) || 1;
  const pctW = (v) => `${Math.max(2, (v / max) * 100).toFixed(1)}%`;
  const effect = c.focus.value - c.baseline.value;
  const seasons = (c.seasons || []).filter((x) => x.n_focus >= 10);
  const agree = Math.round((c.consistency || 0) * 100);
  const nov = c.novelty === "new" ? `<span class="chip accent">New</span>` : c.novelty === "known" ? `<span class="chip warn">Already known</span>` : "";
  const sk = c.skeptic && c.skeptic.explanation
    ? `<div class="cx-skeptic"><b>Skeptic's test:</b> ${esc(c.skeptic.explanation)} ${c.skeptic.survived ? `<span class="ok" style="color:var(--good)">Held up: ${Math.round((c.skeptic.effect_ratio || 0) * 100)}% of the effect remained after the control.</span> <span class="ctl">Control: ${esc(c.skeptic.control || "")}</span>` : ""}</div>`
    : "";
  el.innerHTML = `
    <div class="cx-top"><span class="cx-sport">${SPORT[c.sport] || esc(c.sport)} · ${esc(c.metric)}</span><span class="cx-badges">${nov}<span class="chip good">Survived ${c.skeptic && c.skeptic.explanation ? 3 : 2} checks</span></span></div>
    <h3 class="cx-head">${esc(c.headline)}</h3>
    <div class="cx-num"><span class="big-num">${esc(c.big_number)}</span><span class="lab">${esc(c.big_label)}</span></div>
    <div class="cx-bars">
      <div class="cx-bar focus"><span class="l">${esc(c.focus.label)}</span><span class="track"><span class="fill" style="display:block;width:${pctW(c.focus.value)}"></span></span><span class="v">${fmtVal(c.focus.value, fmt)}</span></div>
      <div class="cx-bar"><span class="l">${esc(c.baseline.label)}</span><span class="track"><span class="fill" style="display:block;width:${pctW(c.baseline.value)}"></span></span><span class="v">${fmtVal(c.baseline.value, fmt)}</span></div>
      <div class="cx-n">${fmtN(c.focus.n)} vs ${fmtN(c.baseline.n)} ${esc(c.unit || "cases")}</div>
    </div>
    ${seasons.length >= 2 ? `<div class="cx-seasons">${seasonsSvg(c.seasons, effect)}<div class="cx-row"><span>${seasons[0].season}</span><span>${c.seasons_total ? `Same direction in ${c.seasons_agree} of ${c.seasons_total} seasons` : `Same direction in ${agree}% of seasons`}</span><span>${seasons[seasons.length - 1].season}</span></div></div>` : ""}
    ${compact ? "" : `<p class="cx-text">${esc(c.explainer)}</p>${sk}`}
    <div class="cx-foot"><span class="luck">Chance it's luck: ${luck(Math.max(c.p_adj || 0, c.p_seasons || 0))}</span><span>${fmtN(c.tests_in_run)} questions tested · stat-hunter</span></div>`;
  return el;
}
