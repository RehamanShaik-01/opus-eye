// The fast half of the app. All of it runs on the phone, many times a second, and costs nothing.
// No camera and no screen in this file, only numbers, so it can be tested on any computer.

const mid = (b) => [b.x + b.w / 2, b.y + b.h / 2];
export function iou(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / (a.w * a.h + b.w * b.h - w * h) : 0;
}

// Gives every thing on the screen its own number and keeps it while the thing moves.
// This is why a car is scanned once and not on every frame.
export class Tracker {
  constructor({ keep = 700 } = {}) { this.keep = keep; this.tracks = []; this.next = 1; this.current = null; }

  update(boxes, t) {
    const pairs = [];
    for (const k of this.tracks) {
      const dt = (t - k.seen) / 1000, p = { x: k.box.x + k.vx * dt, y: k.box.y + k.vy * dt, w: k.box.w, h: k.box.h };
      for (const b of boxes) {
        const o = iou(p, b), [ax, ay] = mid(p), [bx, by] = mid(b), far = Math.hypot(ax - bx, ay - by) / Math.max(p.w, p.h, b.w, b.h), size = (b.w * b.h) / (p.w * p.h);
        const score = o > 0.1 ? 1 + o : far < 0.5 && size > 0.4 && size < 2.5 ? 1 - far : 0;
        if (score) pairs.push([score + (k.name === b.name ? 0.1 : 0), k, b]);
      }
    }
    pairs.sort((a, b) => b[0] - a[0]);
    const usedK = new Set(), usedB = new Set();
    for (const [, k, b] of pairs) {
      if (usedK.has(k) || usedB.has(b)) continue;
      usedK.add(k); usedB.add(b);
      const dt = Math.max(0.001, (t - k.seen) / 1000), [ax, ay] = mid(k.box), [bx, by] = mid(b), s = 0.6;
      k.vx += ((bx - ax) / dt - k.vx) * 0.35; k.vy += ((by - ay) / dt - k.vy) * 0.35;
      for (const f of ['x', 'y', 'w', 'h']) k.box[f] += (b[f] - k.box[f]) * s;
      k.votes[b.name] = (k.votes[b.name] || 0) + 1; k.name = Object.entries(k.votes).sort((x, y) => y[1] - x[1])[0][0];
      k.seen = t; k.hits++; k.trail.push([t, bx, by]);
      while (k.trail.length > 40 || t - k.trail[0][0] > 900) k.trail.shift();
    }
    for (const b of boxes) if (!usedB.has(b)) { const [x, y] = mid(b); this.tracks.push({ id: this.next++, name: b.name, votes: { [b.name]: 1 }, box: { x: b.x, y: b.y, w: b.w, h: b.h }, vx: 0, vy: 0, seen: t, born: t, hits: 1, trail: [[t, x, y]] }); }
    this.tracks = this.tracks.filter((k) => t - k.seen < this.keep);
    return this.tracks;
  }

  // The thing you most likely mean: big and close to the middle. Sticks to the last choice so it does not flicker.
  pick(W, H) {
    const rate = (k) => { const [x, y] = mid(k.box), off = Math.hypot(x / W - 0.5, y / H - 0.5); return Math.sqrt((k.box.w * k.box.h) / (W * H)) * Math.max(0, 1 - 1.4 * off) * (k === this.current ? 1.35 : 1); };
    const best = this.tracks.filter((k) => k.hits >= 3).sort((a, b) => rate(b) - rate(a))[0] || null;
    this.current = best && rate(best) > 0.06 ? best : null;
    return this.current;
  }

  at(x, y) { return this.tracks.filter((k) => x >= k.box.x && x <= k.box.x + k.box.w && y >= k.box.y && y <= k.box.y + k.box.h).sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h)[0] || null; }
}

// Numbers from a tiny grey copy of the frame: is it sharp, and what does it look like in 64 bits
export function sharpness(g, w, h) {
  let s = 0, q = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]; s += v; q += v * v; n++; }
  return q / n - (s / n) ** 2;
}
export function hash(g, w, h) {
  const cell = (cx, cy) => { let s = 0, n = 0; for (let y = Math.floor(cy * h / 8); y < Math.floor((cy + 1) * h / 8); y++) for (let x = Math.floor(cx * w / 9); x < Math.floor((cx + 1) * w / 9); x++) { s += g[y * w + x]; n++; } return s / n; };
  const out = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) out.push(cell(x, y) > cell(x + 1, y) + 1 ? 1 : 0);
  return out;
}
export const differ = (a, b) => (a && b ? a.reduce((s, v, i) => s + (v !== b[i] ? 1 : 0), 0) : 64);

// Glue: finds how far the picture has moved since the scan, so the labels stay on the menu and not on the glass.
export class Glue {
  set(g, w, h) { this.ref = Float32Array.from(g); this.w = w; this.h = h; this.dx = 0; this.dy = 0; this.lost = false; this.bad = 0; }
  update(g) {
    if (!this.ref || this.lost) return null;
    const { w, h, ref } = this, reach = 5, cx = Math.round(this.dx), cy = Math.round(this.dy), at = new Map();
    let m1 = 0, m2 = 0; for (let i = 0; i < g.length; i++) { m1 += ref[i]; m2 += g[i]; }
    const light = (m2 - m1) / g.length; // the camera changes its exposure, that is not movement
    const cost = (dx, dy) => {
      const key = `${dx},${dy}`; if (at.has(key)) return at.get(key);
      let s = 0, n = 0;
      for (let y = Math.max(0, dy); y < Math.min(h, h + dy); y += 2) for (let x = Math.max(0, dx); x < Math.min(w, w + dx); x += 2) { s += Math.abs(g[y * w + x] - ref[(y - dy) * w + x - dx] - light); n++; }
      const v = n > (w * h) / 16 ? s / n : 1e9; at.set(key, v); return v;
    };
    let best = 1e9, bx = cx, by = cy;
    for (let dy = cy - reach; dy <= cy + reach; dy++) for (let dx = cx - reach; dx <= cx + reach; dx++) { const c = cost(dx, dy) + 0.02 * Math.hypot(dx - cx, dy - cy); if (c < best) { best = c; bx = dx; by = dy; } }
    const fine = (a, b, c) => { const d = a - 2 * b + c; return d > 1e-6 && a < 1e8 && c < 1e8 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : 0; };
    const c0 = cost(bx, by);
    this.dx = bx + fine(cost(bx - 1, by), c0, cost(bx + 1, by)); this.dy = by + fine(cost(bx, by - 1), c0, cost(bx, by + 1));
    this.bad = c0 > 26 ? this.bad + 1 : 0;
    if (this.bad > 4 || Math.abs(this.dx) > w * 0.6 || Math.abs(this.dy) > h * 0.6) this.lost = true;
    return this.lost ? null : { dx: this.dx / w, dy: this.dy / h };
  }
}

// Decides when a picture is worth sending. A good gate makes the app feel fast and keeps the bill small.
export class Gate {
  constructor() { this.peak = 0; this.still = null; this.last = -1e9; this.asked = null; }
  // view: { t, sharp, moved, hash, track, W, H, object, busy }
  check(v) {
    this.peak = Math.max(v.sharp, this.peak * 0.985);
    if (v.moved < 7) this.still ??= v.t; else this.still = null;
    if (v.busy || v.t - this.last < 900 || v.sharp < Math.max(12, this.peak * 0.5)) return null;
    const k = v.object ? v.track : null;
    if (k) {
      const { box } = k, area = (box.w * box.h) / (v.W * v.H), speed = Math.hypot(k.vx, k.vy) / Math.max(box.w, box.h);
      const cut = (box.x < 2) + (box.y < 2) + (box.x + box.w > v.W - 2) + (box.y + box.h > v.H - 2);
      if (area < 0.03 || speed > 1.1 || (cut > 1 && area < 0.5)) return null;
      if (!k.asks) return 'new';
      return k.sure < 75 && area > k.askedArea * 1.8 && k.asks < 3 ? 'closer' : null;
    }
    if (this.still === null || v.t - this.still < 450) return null;
    return differ(v.hash, this.asked) > 14 ? 'still' : null;
  }
  sent(v) { this.last = v.t; this.asked = v.hash; if (v.track) Object.assign(v.track, { asked: v.t, asks: (v.track.asks || 0) + 1, askedArea: (v.track.box.w * v.track.box.h) / (v.W * v.H) }); }
}

// Where will it be? Fits a curve through the last 0.9 seconds and follows it into the future.
export function forecast(trail, ahead = 1) {
  if (trail.length < 5) return null;
  const t0 = trail.at(-1)[0], P = trail.map(([t, x, y]) => [(t - t0) / 1000, x, y]);
  if (P.at(-1)[0] - P[0][0] < 0.2) return null;
  const fit = (axis, n) => { // least squares, n = 2 is a straight line, n = 3 is a curve (a thrown ball)
    const A = Array.from({ length: n }, () => new Array(n + 1).fill(0));
    for (const p of P) for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += p[0] ** (i + j); A[i][n] += p[axis] * p[0] ** i; }
    for (let c = 0; c < n; c++) { let b = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[b][c])) b = r; [A[c], A[b]] = [A[b], A[c]]; if (Math.abs(A[c][c]) < 1e-12) return null; for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; } }
    const k = A.map((r, i) => r[n] / r[i]), at = (t) => k.reduce((s, v, i) => s + v * t ** i, 0);
    return { at, err: Math.sqrt(P.reduce((s, p) => s + (p[axis] - at(p[0])) ** 2, 0) / (P.length - n || 1)) };
  };
  const line = [fit(1, 2), fit(2, 2)], curve = P.length >= 8 ? [fit(1, 3), fit(2, 3)] : [null, null];
  const [fx, fy] = line.map((l, i) => (curve[i] && l && curve[i].err < l.err * 0.5 && l.err > 2 ? curve[i] : l));
  if (!fx || !fy) return null;
  const path = []; for (let i = 0; i <= 12; i++) { const t = (ahead * i) / 12; path.push([fx.at(t), fy.at(t), t]); }
  const speed = Math.hypot(fx.at(0.05) - fx.at(0), fy.at(0.05) - fy.at(0)) / 0.05, noise = Math.hypot(fx.err, fy.err);
  return { path, speed, sure: Math.round(100 * Math.max(0, Math.min(1, 1 - (3 * noise) / (speed * 0.4 + 1)))) };
}
