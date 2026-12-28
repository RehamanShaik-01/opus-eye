// Finds the easiest pot. The table is turned into a flat 2540 x 1270 mm rectangle first, so the angles are real,
// then the lines are bent back into the camera view.
const L = 2540, W = 1270, R = 28.6, POCKETS = [[0, 0], [L / 2, 0], [L, 0], [L, W], [L / 2, W], [0, W]];

// 3 x 3 perspective map that sends four points to four points
export function homography(from, to) {
  const A = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i], [u, v] = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-9) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k]; }
  }
  const h = A.map((row, i) => row[8] / row[i]);
  return ([x, y]) => { const w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len = (a) => Math.hypot(...a), dot = (a, b) => a[0] * b[0] + a[1] * b[1];
// Is somebody in the way of a ball that rolls from a to b?
const blocked = (a, b, others) => {
  const d = sub(b, a), l = len(d);
  return others.some((o) => { const t = Math.max(0, Math.min(1, dot(sub(o, a), d) / (l * l || 1))); return len(sub(o, [a[0] + d[0] * t, a[1] + d[1] * t])) < 2 * R * 0.98; });
};

export function bestShot(cue, targets, all) {
  let best = null;
  for (const t of targets) {
    for (const pocket of POCKETS) {
      const go = sub(pocket, t.at), far = len(go);
      if (far < R) continue;
      const u = [go[0] / far, go[1] / far], ghost = [t.at[0] - u[0] * 2 * R, t.at[1] - u[1] * 2 * R];
      const aim = sub(ghost, cue), reach = len(aim);
      if (reach < 1) continue;
      const cut = Math.acos(Math.max(-1, Math.min(1, dot(aim, u) / reach))) * 180 / Math.PI;
      if (cut > 72) continue;
      const others = all.filter((b) => b !== t && !b.cue).map((b) => b.at);
      if (blocked(cue, ghost, others) || blocked(t.at, pocket, others)) continue;
      // side pockets do not take balls that come in flat along the rail
      const side = pocket[0] === L / 2, entry = side ? Math.abs(u[1]) : 1;
      if (side && entry < 0.6) continue;
      // how much the aim may be off, in degrees: the pocket gives less room for long pots and thin cuts
      const room = Math.atan2(30 * entry, far) * (2 * R) / reach * Math.cos(cut * Math.PI / 180) * 180 / Math.PI;
      if (!best || room > best.room) best = { ball: t, pocket, ghost, cut, room, far, reach };
    }
  }
  return best;
}

export function pool(d, sight) {
  const corners = (d.corners || '').split(/\s+/).map((p) => p.split(',').map(Number));
  if (corners.length !== 4 || corners.flat().length !== 8 || corners.flat().some((n) => !Number.isFinite(n))) return null;
  const flat = d.long === '23' ? [[0, W], [0, 0], [L, 0], [L, W]] : [[0, 0], [L, 0], [L, W], [0, W]];
  const down = homography(corners, flat), up = homography(flat, corners);
  if (!down || !up) return null;
  // a ball touches the cloth under its centre, close to the bottom of the box
  const balls = sight.items.map((i) => ({ label: i.label.toLowerCase(), item: i, at: down([(i.x1 + i.x2) / 2, i.y2 - (i.y2 - i.y1) * 0.18]) })).map((b) => ({ ...b, cue: b.label.startsWith('cue') }))
    .filter((b) => b.at[0] > -80 && b.at[0] < L + 80 && b.at[1] > -80 && b.at[1] < W + 80);
  const cue = balls.find((b) => b.cue), aim = (d.aim || 'any').toLowerCase();
  let targets = balls.filter((b) => !b.cue && (aim === 'any' ? !b.label.startsWith('8') : b.label.startsWith(aim)));
  if (!targets.length) targets = balls.filter((b) => !b.cue);
  if (!cue || !targets.length) return null;
  const s = bestShot(cue.at, targets, balls);
  if (!s) return { title: 'No direct pot', sure: 90, line: 'Every line is blocked or too thin', facts: [], next: 'Play safe: leave the white ball behind another ball', lines: [], rings: [] };
  const px = (p) => up(p).map(Math.round), line = (a, b, tone, dash = false) => { const [x1, y1] = px(a), [x2, y2] = px(b); return { x1, y1, x2, y2, tone, dash }; };
  const g = px(s.ghost), edge = px([s.ghost[0] + 2 * R, s.ghost[1]]), hard = s.room > 1.2 ? 'Easy' : s.room > 0.5 ? 'Medium' : 'Hard', name = s.ball.item.label;
  const where = `${s.pocket[1] === 0 ? 'top' : 'bottom'} ${s.pocket[0] === 0 ? 'left' : s.pocket[0] === L ? 'right' : 'middle'}`;
  return {
    title: `${name} to the ${where} pocket`, sure: Math.round(Math.min(95, 45 + s.room * 30)),
    line: `${hard} shot, cut ${Math.round(s.cut)}°`,
    facts: [{ k: 'Cut angle', v: `${Math.round(s.cut)}°` }, { k: 'Hit', v: s.cut < 6 ? 'full ball' : `${Math.round(100 * (1 - Math.sin(s.cut * Math.PI / 180)))}% of the ball` }, { k: 'White travels', v: `${Math.round(s.reach / 10)} cm` }, { k: 'Ball travels', v: `${Math.round(s.far / 10)} cm` }, { k: 'You may miss by', v: `${s.room.toFixed(1)}°` }],
    next: 'Send the white ball to the centre of the ring',
    lines: [line(cue.at, s.ghost, 'info'), line(s.ball.at, s.pocket, 'good')],
    rings: [{ x: g[0], y: g[1], r: Math.max(5, Math.round(Math.hypot(edge[0] - g[0], edge[1] - g[1]) / 2)), tone: 'info' }],
  };
}
