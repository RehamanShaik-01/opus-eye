// Exact best move for many decks: dealer stands on all 17s, blackjack pays 3 to 2, one split, double after split.
// Works out the value of every move instead of reading it from a table.
const P = [0, 1 / 13, 1 / 13, 1 / 13, 1 / 13, 1 / 13, 1 / 13, 1 / 13, 1 / 13, 1 / 13, 4 / 13]; // index 1 = ace, 10 = ten and faces
const value = (r) => (r === 'A' ? 1 : 'TJQK'.includes(r) || r === '10' ? 10 : Number(r));
const add = (total, soft, c) => {
  let t = total + c, s = soft;
  if (c === 1 && t + 10 <= 21 && !s) { t += 10; s = true; }
  if (t > 21 && s) { t -= 10; s = false; }
  return [t, s];
};
const memo = (f) => { const m = new Map(); return (...a) => { const k = a.join(); if (!m.has(k)) m.set(k, f(...a)); return m.get(k); }; };

// Chances of the dealer's final total: 17, 18, 19, 20, 21, bust. The dealer has already checked for blackjack.
const dealer = memo((up) => {
  const run = memo((t, s) => {
    if (t > 21) return [0, 0, 0, 0, 0, 1];
    if (t >= 17) return [17, 18, 19, 20, 21, 0].map((x) => (x === t ? 1 : 0));
    const out = [0, 0, 0, 0, 0, 0];
    for (let c = 1; c <= 10; c++) run(...add(t, s, c)).forEach((p, i) => { out[i] += P[c] * p; });
    return out;
  });
  const [t, s] = add(0, false, up), bad = up === 1 ? 10 : up === 10 ? 1 : 0, out = [0, 0, 0, 0, 0, 0];
  for (let c = 1; c <= 10; c++) if (c !== bad) run(...add(t, s, c)).forEach((p, i) => { out[i] += P[c] / (1 - (bad ? P[bad] : 0)) * p; });
  return out;
});

const stand = memo((t, up) => dealer(up).reduce((ev, p, i) => ev + p * (i === 5 ? 1 : Math.sign(t - (17 + i))), 0));
const hit = memo((t, s, up) => {
  let ev = 0;
  for (let c = 1; c <= 10; c++) { const [n, soft] = add(t, s, c); ev += P[c] * (n > 21 ? -1 : Math.max(stand(n, up), hit(n, soft, up))); }
  return ev;
});
const double = memo((t, s, up) => {
  let ev = 0;
  for (let c = 1; c <= 10; c++) { const [n] = add(t, s, c); ev += P[c] * 2 * (n > 21 ? -1 : stand(n, up)); }
  return ev;
});
const split = memo((c, up) => {
  let ev = 0;
  const [t0, s0] = add(0, false, c);
  for (let x = 1; x <= 10; x++) { const [t, s] = add(t0, s0, x); ev += P[x] * (c === 1 ? stand(t, up) : Math.max(stand(t, up), hit(t, s, up), double(t, s, up))); }
  return 2 * ev;
});

export function moves(cards, up) {
  let t = 0, s = false;
  for (const c of cards) [t, s] = add(t, s, c);
  const out = { Stand: stand(t, up) };
  if (t < 21) { out.Hit = hit(t, s, up); if (cards.length === 2) { out.Double = double(t, s, up); if (cards[0] === cards[1]) out.Split = split(cards[0], up); } }
  return { total: t, soft: s, natural: cards.length === 2 && t === 21, list: Object.entries(out).sort((a, b) => b[1] - a[1]) };
}

export function blackjack(d) {
  const cards = (d.hand || '').toUpperCase().split(/[\s,]+/).filter(Boolean).map(value), up = value((d.dealer || '').toUpperCase().trim() || 'x');
  if (cards.length < 2 || [...cards, up].some((c) => !(c >= 1 && c <= 10))) return null;
  const { total, soft, natural, list } = moves(cards, up), sign = (x) => `${x >= 0 ? '+' : '-'}$${Math.abs(x * 10).toFixed(2)}`;
  if (total > 21) return { title: `${total}, bust`, sure: 100, line: 'This hand is over', facts: [], next: '' };
  if (natural) return { title: 'Blackjack', sure: 100, line: 'Pays 3 to 2 unless the dealer has it too', facts: [], next: '' };
  const [best, ev] = list[0];
  return {
    title: best, sure: 100,
    line: `${soft ? 'Soft ' : ''}${total} against ${up === 1 ? 'an ace' : up}`,
    facts: [...list.map(([k, v]) => ({ k, v: `${sign(v)} per $10 bet` })), { k: 'Dealer busts', v: `${Math.round(100 * dealer(up)[5])}%` }].slice(0, 5),
    next: ev < 0 ? `${best} loses the least here, no move makes this hand a winner` : `${best} is worth ${sign(ev)} on a $10 bet`,
    alert: 'For learning at home. Phones and other devices are banned at real tables in many places',
  };
}
