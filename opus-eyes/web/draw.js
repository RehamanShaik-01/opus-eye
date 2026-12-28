// Everything that is painted over the camera. Rules: thin lines, short words, the thing itself stays visible.
const COLOR = { good: '#4fe08b', ok: '#ffcf5a', bad: '#ff7a70', info: '#ffffff' };
const FONT = '-apple-system,system-ui,"Segoe UI",Roboto,sans-serif';

export class Painter {
  constructor(canvas) { this.c = canvas; this.g = canvas.getContext('2d'); this.soft = new Map(); }
  // The camera fills the screen and is cut at the sides, exactly like object-fit: cover
  begin(W, H) {
    const d = Math.min(3, devicePixelRatio || 1), w = innerWidth, h = innerHeight;
    if (this.c.width !== Math.round(w * d) || this.c.height !== Math.round(h * d)) { this.c.width = Math.round(w * d); this.c.height = Math.round(h * d); }
    this.k = Math.max(w / W, h / H); this.ox = (w - W * this.k) / 2; this.oy = (h - H * this.k) / 2; this.w = w; this.h = h;
    this.g.setTransform(d, 0, 0, d, 0, 0); this.g.clearRect(0, 0, w, h); this.taken = [];
  }
  x(v) { return v * this.k + this.ox; }
  y(v) { return v * this.k + this.oy; }
  toFrame(px, py) { return [(px - this.ox) / this.k, (py - this.oy) / this.k]; }

  corners(box, color = '#fff', key = null, busy = 0) {
    let b = { x: this.x(box.x), y: this.y(box.y), w: box.w * this.k, h: box.h * this.k };
    if (key !== null) { const s = this.soft.get(key) || { ...b }; for (const f of ['x', 'y', 'w', 'h']) s[f] += (b[f] - s[f]) * 0.35; this.soft.set(key, s); if (this.soft.size > 30) this.soft.delete(this.soft.keys().next().value); b = s; }
    const g = this.g, l = Math.min(26, b.w / 3, b.h / 3), r = Math.min(9, l / 2);
    g.lineWidth = 2.5; g.strokeStyle = color; g.lineCap = 'round'; g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 5;
    g.globalAlpha = busy ? 0.55 + 0.45 * Math.sin(busy / 140) : 1;
    for (const [x, y, sx, sy] of [[b.x, b.y, 1, 1], [b.x + b.w, b.y, -1, 1], [b.x + b.w, b.y + b.h, -1, -1], [b.x, b.y + b.h, 1, -1]]) { g.beginPath(); g.moveTo(x, y + sy * l); g.lineTo(x, y + sy * r); g.quadraticCurveTo(x, y, x + sx * r, y); g.lineTo(x + sx * l, y); g.stroke(); }
    g.globalAlpha = 1; g.shadowBlur = 0; return b;
  }

  // A small sign with a dark back. Moves away from signs that are already there.
  label(text, x, y, { tone = 'info', size = 14, sub = '' } = {}) {
    const g = this.g; g.font = `600 ${size}px ${FONT}`;
    const cut = (t, max) => { if (g.measureText(t).width <= max) return t; while (t.length > 2 && g.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; };
    const max = Math.min(this.w * 0.62, 300), t = cut(text, max); let w = g.measureText(t).width, s = '';
    if (sub) { g.font = `450 ${size - 2}px ${FONT}`; s = cut(sub, max); w = Math.max(w, g.measureText(s).width); }
    const bw = w + 20, bh = s ? size * 2 + 17 : size + 14; let bx = Math.max(8, Math.min(this.w - bw - 8, x)), by = Math.max(70, Math.min(this.h - bh - 8, y));
    for (let i = 0; i < 14; i++) { const hit = this.taken.find((r) => bx < r.x + r.w + 4 && bx + bw + 4 > r.x && by < r.y + r.h + 4 && by + bh + 4 > r.y); if (!hit) break; by = hit.y + hit.h + 5; }
    this.taken.push({ x: bx, y: by, w: bw, h: bh });
    g.fillStyle = 'rgba(11,13,16,.8)'; g.beginPath(); g.roundRect(bx, by, bw, bh, 9); g.fill();
    if (tone !== 'info') { g.fillStyle = COLOR[tone]; g.beginPath(); g.roundRect(bx, by, 3.5, bh, 2); g.fill(); }
    g.textBaseline = 'top'; g.fillStyle = '#fff'; g.font = `600 ${size}px ${FONT}`; g.fillText(t, bx + 11, by + 7);
    if (s) { g.font = `450 ${size - 2}px ${FONT}`; g.fillStyle = '#b9c3ce'; g.fillText(s, bx + 11, by + size + 10); }
    return { x: bx, y: by, w: bw, h: bh };
  }

  item(i) {
    const g = this.g, x = this.x(i.x), y = this.y(i.y), w = i.w * this.k, h = i.h * this.k, wide = w > h * 3;
    if (x > this.w || y > this.h || x + w < 0 || y + h < 0) return null;
    g.lineWidth = 1.5; g.strokeStyle = COLOR[i.tone]; g.globalAlpha = 0.9; g.beginPath(); g.roundRect(x, y, w, h, 6); g.stroke(); g.globalAlpha = 1;
    // printed lines (menus, signs) get the sign on top of the text, things get it above
    return this.label(i.label, x, wide ? y + h / 2 - 14 : y - 34, { tone: i.tone, sub: i.open ? i.note : '' });
  }
  line(l) { const g = this.g; g.strokeStyle = COLOR[l.tone]; g.lineWidth = 3; g.lineCap = 'round'; g.setLineDash(l.dash ? [2, 9] : []); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 4; g.beginPath(); g.moveTo(this.x(l.x1), this.y(l.y1)); g.lineTo(this.x(l.x2), this.y(l.y2)); g.stroke(); g.setLineDash([]); g.shadowBlur = 0; }
  ring(r) { const g = this.g; g.strokeStyle = COLOR[r.tone]; g.lineWidth = 2; g.beginPath(); g.arc(this.x(r.x), this.y(r.y), r.r * this.k, 0, 7); g.stroke(); }
  path(points) {
    const g = this.g; g.lineCap = 'round'; g.lineWidth = 4;
    for (let i = 1; i < points.length; i++) { g.globalAlpha = 1 - (i / points.length) * 0.7; g.strokeStyle = COLOR.good; g.beginPath(); g.moveTo(this.x(points[i - 1][0]), this.y(points[i - 1][1])); g.lineTo(this.x(points[i][0]), this.y(points[i][1])); g.stroke(); }
    g.globalAlpha = 1;
  }
}
