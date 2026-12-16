/**
 * Swarm: a WebGL2 field of soft points where every point is a datum: a run, a sandbox, a monkey.
 *
 * Positions animate on the CPU, so any point can be retargeted at any moment with its own delay
 * (results stream in one by one). WebGL only draws. Each point leaves at a slightly different
 * time and bows sideways mid-flight, so a change of layout reads as a swarm, not a cross-fade.
 * Settled points drift a little so the field breathes.
 *
 * Layouts are plain functions that return target positions in CSS pixels of the canvas, so DOM
 * labels can sit exactly on top of them.
 *
 *   const swarm = new Swarm(canvas, { count: 10000 });
 *   swarm.to(layout.grid(10000, swarm.rect()), { stagger: 0.8, order: "index" });
 *   swarm.kind(42, K.BAD);
 *
 * No dependencies. Generic: works for any idea in IDEAS.md.
 */

export const K = { HIDDEN: 0, DIM: 1, BASE: 2, WAIT: 3, GOOD: 4, BAD: 5, ACCENT: 6, BRIGHT: 7, S1: 8, S2: 9, S3: 10, S1D: 11, S2D: 12, S3D: 13 };
const KINDS = 14;

const VERT = `#version 300 es
precision highp float;
in vec2 aPos; in float aKind; in float aSize;
uniform vec2 uRes; uniform float uDpr;
uniform vec3 uColor[${KINDS}]; uniform float uAlpha[${KINDS}]; uniform float uSizeK[${KINDS}];
out vec3 vColor; out float vAlpha;
void main() {
  vec2 clip = (aPos / uRes) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  int k = int(aKind + 0.5);
  vColor = uColor[k];
  vAlpha = uAlpha[k];
  gl_PointSize = max(aSize * uSizeK[k] * uDpr, 0.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec3 vColor; in float vAlpha;
uniform float uSoft;
out vec4 o;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(1.0 - uSoft, 1.0, d)) * vAlpha;
  if (a <= 0.003) discard;
  o = vec4(vColor * a, a);
}`;

export const hex = (h) => {
  const n = parseInt(h.replace("#", "").slice(0, 6), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const gauss = (r) => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 4);

const DEFAULT_PALETTE = {
  [K.HIDDEN]: ["#000000", 0, 1],
  [K.DIM]: ["#ffffff", 0.16, 1],
  [K.BASE]: ["#e9e7e2", 0.55, 1],
  [K.WAIT]: ["#55555f", 0.7, 1],
  [K.GOOD]: ["#5be3a8", 0.75, 1],
  [K.BAD]: ["#ff6161", 0.95, 1.15],
  [K.ACCENT]: ["#ff5a36", 1, 2.2],
  [K.BRIGHT]: ["#ffffff", 0.95, 1.3],
  [K.S1]: ["#ffffff", 1, 1], [K.S2]: ["#ffffff", 1, 1], [K.S3]: ["#ffffff", 1, 1],
  [K.S1D]: ["#ffffff", 0.5, 1], [K.S2D]: ["#ffffff", 0.5, 1], [K.S3D]: ["#ffffff", 0.5, 1],
};

export class Swarm {
  constructor(canvas, { count = 10000, size = 3, soft = 0.55, glow = false, palette = {} } = {}) {
    this.canvas = canvas;
    this.n = count;
    this.glow = glow;
    this.soft = soft;
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const gl = canvas.getContext("webgl2", { antialias: true, premultipliedAlpha: true, alpha: true });
    if (!gl) throw new Error("WebGL2 not available");
    this.gl = gl;

    const n = count;
    this.x = new Float32Array(n); this.y = new Float32Array(n);
    this.fx = new Float32Array(n); this.fy = new Float32Array(n);
    this.tx = new Float32Array(n); this.ty = new Float32Array(n);
    this.t0 = new Float32Array(n); this.dur = new Float32Array(n).fill(1);
    this.bow = new Float32Array(n); this.bowBase = new Float32Array(n); this.ph = new Float32Array(n);
    this.kinds = new Float32Array(n).fill(K.BASE);
    this.sizes = new Float32Array(n).fill(size);
    this.pos = new Float32Array(n * 2);
    this.driftAmp = 1;
    this.listeners = [];
    const r = rng(7);
    for (let i = 0; i < n; i++) { this.ph[i] = r(); this.bowBase[i] = (r() - 0.5) * 2; }

    this.prog = this.#program(VERT, FRAG);
    this.u = {};
    for (const name of ["uRes", "uDpr", "uColor", "uAlpha", "uSizeK", "uSoft"]) {
      this.u[name] = gl.getUniformLocation(this.prog, name);
    }
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.bPos = this.#buffer("aPos", 2, this.pos, gl.DYNAMIC_DRAW);
    this.bKind = this.#buffer("aKind", 1, this.kinds, gl.DYNAMIC_DRAW);
    this.bSize = this.#buffer("aSize", 1, this.sizes, gl.DYNAMIC_DRAW);
    this.dirtyKind = this.dirtySize = false;

    this.pal = { ...DEFAULT_PALETTE };
    this.palette(palette);
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.clock = performance.now() / 1000;
    this.start();
  }

  /** The canvas in CSS pixels: pass this (or a sub-rect) to layouts. */
  rect(pad = 0) {
    return { x: pad, y: pad, w: this.w - pad * 2, h: this.h - pad * 2 };
  }

  now() { return performance.now() / 1000; }

  /**
   * Fly to new positions. `targets` is a Float32Array of x,y pairs or a function i => [x, y].
   * order: "random" | "index" | "x" | "y" | "center" | Float32Array of 0..1 per point.
   */
  to(targets, { duration = 1.4, stagger = 0.5, order = "random", drift = 1, bow = 0.14, delay = 0, only } = {}) {
    const n = this.n, now = this.now();
    if (this.reduced) { duration = 0.001; stagger = 0; }
    const get = typeof targets === "function" ? targets : (i) => [targets[i * 2], targets[i * 2 + 1]];
    const w = this.w || 1, h = this.h || 1;
    const r = rng(11);
    for (let i = 0; i < n; i++) {
      if (only && !only(i)) continue;
      const [nx, ny] = get(i);
      if (nx === undefined || Number.isNaN(nx)) continue;
      let o;
      if (order === "index") o = i / n;
      else if (order === "x") o = nx / w;
      else if (order === "y") o = ny / h;
      else if (order === "center") o = Math.hypot(nx - w / 2, ny - h / 2) / Math.hypot(w / 2, h / 2);
      else if (order instanceof Float32Array || Array.isArray(order)) o = order[i];
      else o = r();
      this.fx[i] = this.x[i]; this.fy[i] = this.y[i];
      this.tx[i] = nx; this.ty[i] = ny;
      this.t0[i] = now + delay + o * stagger;
      this.dur[i] = duration * (0.85 + 0.3 * this.ph[i]);
      this.bow[i] = this.bowBase[i] * bow;
    }
    this.driftAmp = drift;
    return delay + stagger + duration * 1.15;
  }

  /** Jump without animating. */
  place(targets) {
    const get = typeof targets === "function" ? targets : (i) => [targets[i * 2], targets[i * 2 + 1]];
    for (let i = 0; i < this.n; i++) {
      const [nx, ny] = get(i);
      this.x[i] = this.fx[i] = this.tx[i] = nx; this.y[i] = this.fy[i] = this.ty[i] = ny; this.t0[i] = 0;
    }
  }

  kind(i, k) { this.kinds[i] = k; this.dirtyKind = true; }
  setKinds(k) {
    for (let i = 0; i < this.n; i++) this.kinds[i] = typeof k === "function" ? k(i) : k.length ? k[i] : k;
    this.dirtyKind = true;
  }
  size(i, s) { this.sizes[i] = s; this.dirtySize = true; }
  setSizes(s) {
    for (let i = 0; i < this.n; i++) this.sizes[i] = typeof s === "function" ? s(i) : s.length ? s[i] : s;
    this.dirtySize = true;
  }

  /** palette({ [K.ACCENT]: ["#ffd23f", 1, 2.2] }): colour, alpha, size multiplier. */
  palette(p) {
    Object.assign(this.pal, p);
    const c = new Float32Array(KINDS * 3), a = new Float32Array(KINDS), s = new Float32Array(KINDS);
    for (let k = 0; k < KINDS; k++) {
      const [col, alpha, mult] = this.pal[k];
      c.set(hex(col), k * 3); a[k] = alpha; s[k] = mult ?? 1;
    }
    this.uColors = c; this.uAlphas = a; this.uSizes = s;
  }

  /** Read --accent from CSS so the swarm follows the page's accent. */
  accentFromCSS(el = document.documentElement) {
    const v = getComputedStyle(el).getPropertyValue("--accent").trim();
    if (v.startsWith("#")) this.palette({ [K.ACCENT]: [v, 1, this.pal[K.ACCENT][2]] });
  }

  /** Screen position of point i right now (for DOM labels). */
  at(i) { return [this.x[i], this.y[i]]; }
  target(i) { return [this.tx[i], this.ty[i]]; }

  onFrame(fn) { this.listeners.push(fn); return () => (this.listeners = this.listeners.filter((f) => f !== fn)); }

  start() {
    if (this.raf) return;
    const tick = () => { this.raf = requestAnimationFrame(tick); this.#frame(); };
    this.raf = requestAnimationFrame(tick);
  }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }
  destroy() { this.stop(); this.ro.disconnect(); }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
  }

  #frame() {
    const gl = this.gl, n = this.n, t = this.now();
    const amp = this.reduced ? 0 : this.driftAmp;
    for (let i = 0; i < n; i++) {
      let u = (t - this.t0[i]) / this.dur[i];
      let px, py;
      if (u <= 0) { px = this.fx[i]; py = this.fy[i]; }
      else if (u >= 1) { px = this.tx[i]; py = this.ty[i]; }
      else {
        const e = easeInOut(u);
        const dx = this.tx[i] - this.fx[i], dy = this.ty[i] - this.fy[i];
        const arc = Math.sin(Math.PI * e) * this.bow[i];
        px = this.fx[i] + dx * e - dy * arc;
        py = this.fy[i] + dy * e + dx * arc;
      }
      const p = this.ph[i] * 6.2831853;
      this.x[i] = px; this.y[i] = py;
      this.pos[i * 2] = px + Math.sin(t * 0.8 + p) * amp;
      this.pos[i * 2 + 1] = py + Math.cos(t * 0.65 + p * 1.7) * amp;
    }
    for (const f of this.listeners) f(t);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    if (this.glow) gl.blendFunc(gl.ONE, gl.ONE); else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.uniform2f(this.u.uRes, this.w, this.h);
    gl.uniform1f(this.u.uDpr, this.dpr);
    gl.uniform1f(this.u.uSoft, this.soft);
    gl.uniform3fv(this.u.uColor, this.uColors);
    gl.uniform1fv(this.u.uAlpha, this.uAlphas);
    gl.uniform1fv(this.u.uSizeK, this.uSizes);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bPos); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.pos);
    if (this.dirtyKind) { gl.bindBuffer(gl.ARRAY_BUFFER, this.bKind); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.kinds); this.dirtyKind = false; }
    if (this.dirtySize) { gl.bindBuffer(gl.ARRAY_BUFFER, this.bSize); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.sizes); this.dirtySize = false; }
    gl.drawArrays(gl.POINTS, 0, n);
  }

  #program(vs, fs) {
    const gl = this.gl;
    const sh = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  #buffer(name, size, data, usage) {
    const gl = this.gl, b = gl.createBuffer(), loc = gl.getAttribLocation(this.prog, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    return b;
  }
}

/* ------------------------------------------------------------------ layouts */
/* Each returns a Float32Array of x,y pairs in CSS px (NaN = leave that point where it is). */

export const layout = {
  /** A soft gaussian cloud. */
  cloud(n, rect, { spread = 0.3, seed = 3 } = {}) {
    const out = new Float32Array(n * 2), r = rng(seed);
    const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2, s = Math.min(rect.w, rect.h) * spread;
    for (let i = 0; i < n; i++) { out[i * 2] = cx + gauss(r) * s * 1.25; out[i * 2 + 1] = cy + gauss(r) * s * 0.8; }
    return out;
  },

  /** A sunflower disc: even, organic, good for "all of them, at once". */
  disc(n, rect, { radius } = {}) {
    const out = new Float32Array(n * 2), cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
    const R = radius ?? Math.min(rect.w, rect.h) * 0.45, golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < n; i++) {
      const rr = R * Math.sqrt((i + 0.5) / n), a = i * golden;
      out[i * 2] = cx + Math.cos(a) * rr; out[i * 2 + 1] = cy + Math.sin(a) * rr;
    }
    return out;
  },

  /** A tidy grid that fills the rect: one cell per run or sandbox. Returns { pos, cell }. */
  grid(n, rect, { cols } = {}) {
    const c = cols ?? Math.ceil(Math.sqrt((n * rect.w) / rect.h));
    const rows = Math.ceil(n / c), cell = Math.min(rect.w / c, rect.h / rows);
    const ox = rect.x + (rect.w - c * cell) / 2, oy = rect.y + (rect.h - rows * cell) / 2;
    const pos = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      pos[i * 2] = ox + ((i % c) + 0.5) * cell; pos[i * 2 + 1] = oy + (Math.floor(i / c) + 0.5) * cell;
    }
    return { pos, cell };
  },

  /**
   * Groups as packed sunflower clusters, largest first, on one or two rows.
   * groups: Int32Array of group index per point (-1 = hidden). Returns { pos, centers, dot }.
   */
  clusters(groups, rect, { gap = 0.5, maxRows = 2 } = {}) {
    const n = groups.length, G = Math.max(...groups) + 1;
    const counts = new Array(G).fill(0);
    for (let i = 0; i < n; i++) if (groups[i] >= 0) counts[groups[i]]++;
    const order = counts.map((c, g) => g).sort((a, b) => counts[b] - counts[a]);
    // unit radius per group is sqrt(count); lay rows out in those units, then scale to fit
    const rad = counts.map((c) => Math.sqrt(Math.max(c, 1)));
    const gapU = gap * Math.max(...rad) * 0.6;
    const perRow = Math.ceil(G / maxRows), rows = [];
    for (let k = 0; k < G; k += perRow) rows.push(order.slice(k, k + perRow));
    const rowW = rows.map((row) => row.reduce((s, g) => s + 2 * rad[g], 0) + gapU * (row.length - 1));
    const rowH = rows.map((row) => Math.max(...row.map((g) => 2 * rad[g])));
    const totalH = rowH.reduce((a, b) => a + b, 0) + gapU * (rows.length - 1);
    const scale = Math.min((rect.w * 0.92) / Math.max(...rowW), (rect.h * 0.86) / totalH);
    const centers = new Array(G);
    let y = rect.y + (rect.h - totalH * scale) / 2;
    rows.forEach((row, ri) => {
      const h = rowH[ri] * scale;
      let x = rect.x + (rect.w - rowW[ri] * scale) / 2;
      for (const g of row) {
        const r = rad[g] * scale;
        centers[g] = { g, x: x + r, y: y + h / 2, r, count: counts[g] };
        x += 2 * r + gapU * scale;
      }
      y += h + gapU * scale;
    });
    const seen = new Array(G).fill(0), golden = Math.PI * (3 - Math.sqrt(5));
    const pos = new Float32Array(n * 2).fill(NaN);
    for (let i = 0; i < n; i++) {
      const g = groups[i];
      if (g < 0) continue;
      const k = seen[g]++, c = centers[g], rr = c.r * Math.sqrt((k + 0.5) / counts[g]), a = k * golden;
      pos[i * 2] = c.x + Math.cos(a) * rr; pos[i * 2 + 1] = c.y + Math.sin(a) * rr;
    }
    return { pos, centers, dot: scale * 1.45 };
  },

  /**
   * A unit histogram: every point is one visible dot stacked in its bin.
   * values: Float32Array (NaN = hidden). Returns { pos, dot, x(v) } where x(v) maps a value to px.
   */
  histogram(values, rect, { bins = 48, min, max, sortWithin = true } = {}) {
    const n = values.length;
    let lo = min ?? Infinity, hi = max ?? -Infinity;
    if (min === undefined || max === undefined) for (const v of values) if (!Number.isNaN(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const binOf = (v) => Math.min(bins - 1, Math.max(0, Math.floor(((v - lo) / (hi - lo || 1)) * bins)));
    const idx = [...values.keys()].filter((i) => !Number.isNaN(values[i]));
    if (sortWithin) idx.sort((a, b) => values[a] - values[b]);
    const counts = new Array(bins).fill(0);
    for (const i of idx) counts[binOf(values[i])]++;
    const maxC = Math.max(...counts, 1), binW = rect.w / bins;
    let d = binW;
    for (; d > 0.5; d -= 0.1) if (Math.ceil(maxC / Math.max(1, Math.floor(binW / d))) * d <= rect.h) break;
    const cols = Math.max(1, Math.floor(binW / d));
    const seen = new Array(bins).fill(0), pos = new Float32Array(n * 2).fill(NaN), bottom = rect.y + rect.h;
    for (const i of idx) {
      const b = binOf(values[i]), k = seen[b]++;
      pos[i * 2] = rect.x + b * binW + (binW - cols * d) / 2 + ((k % cols) + 0.5) * d;
      pos[i * 2 + 1] = bottom - (Math.floor(k / cols) + 0.5) * d;
    }
    return { pos, dot: d, x: (v) => rect.x + ((v - lo) / (hi - lo || 1)) * rect.w, lo, hi };
  },

  /** A ring, e.g. around a closing line. */
  ring(n, rect, { radius, thickness = 0.06, seed = 5 } = {}) {
    const out = new Float32Array(n * 2), r = rng(seed), cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
    const R = radius ?? Math.min(rect.w, rect.h) * 0.42;
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, rr = R * (1 + gauss(r) * thickness * 0.5);
      out[i * 2] = cx + Math.cos(a) * rr; out[i * 2 + 1] = cy + Math.sin(a) * rr;
    }
    return out;
  },

  /** Seats around an oval table: k seats, points spread around each seat. Returns { pos, seats }. */
  table(n, rect, { seats = 10, spread = 14, seed = 9 } = {}) {
    const r = rng(seed), cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
    const rx = rect.w * 0.38, ry = rect.h * 0.34, pos = new Float32Array(n * 2), at = [];
    for (let s = 0; s < seats; s++) {
      const a = (s / seats) * Math.PI * 2 - Math.PI / 2;
      at.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
    }
    for (let i = 0; i < n; i++) {
      const s = at[i % seats];
      pos[i * 2] = s.x + gauss(r) * spread; pos[i * 2 + 1] = s.y + gauss(r) * spread;
    }
    return { pos, seats: at };
  },
};
