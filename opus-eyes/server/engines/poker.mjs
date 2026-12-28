// Texas hold'em odds. Deals the rest of the cards 20,000 times and counts the wins.
const RANKS = '23456789TJQKA', SUITS = 'shdc';
const NAMES = ['High card', 'One pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];

export function parse(text) {
  return String(text || '').replace(/10/g, 'T').split(/[\s,]+/).filter(Boolean).map((c) => {
    const r = RANKS.indexOf(c[0].toUpperCase()), s = SUITS.indexOf((c[1] || '').toLowerCase());
    if (r < 0 || s < 0 || c.length !== 2) throw new Error('card');
    return r * 4 + s;
  });
}

const run = (mask) => { for (let h = 12; h >= 4; h--) if (((mask >> (h - 4)) & 31) === 31) return h; return (mask & 0x100f) === 0x100f ? 3 : -1; };

// Best 5 of up to 7 cards as one number: a higher number wins
export function strength(cards) {
  const n = new Array(13).fill(0), suit = [0, 0, 0, 0], left = [0, 0, 0, 0];
  let mask = 0;
  for (const c of cards) { const r = c >> 2, s = c & 3; n[r]++; suit[s] |= 1 << r; left[s]++; mask |= 1 << r; }
  const pack = (kind, ...k) => { let v = kind; for (let i = 0; i < 5; i++) v = v * 13 + (k[i] ?? 0); return v; };
  const f = left.findIndex((x) => x >= 5);
  if (f >= 0) { const s = run(suit[f]); if (s >= 0) return pack(8, s); }
  const by = (k) => { const o = []; for (let r = 12; r >= 0; r--) if (n[r] === k) o.push(r); return o; };
  const four = by(4), three = by(3), two = by(2), high = (skip, k) => { const o = []; for (let r = 12; r >= 0 && o.length < k; r--) if (n[r] && !skip.includes(r)) o.push(r); return o; };
  if (four.length) return pack(7, four[0], ...high([four[0]], 1));
  if (three.length > 1 || (three.length && two.length)) return pack(6, three[0], Math.max(three[1] ?? -1, two[0] ?? -1));
  if (f >= 0) { const o = []; for (let r = 12; r >= 0 && o.length < 5; r--) if ((suit[f] >> r) & 1) o.push(r); return pack(5, ...o); }
  const st = run(mask);
  if (st >= 0) return pack(4, st);
  if (three.length) return pack(3, three[0], ...high([three[0]], 2));
  if (two.length > 1) return pack(2, two[0], two[1], ...high([two[0], two[1]], 1));
  if (two.length) return pack(1, two[0], ...high([two[0]], 3));
  return pack(0, ...high([], 5));
}
const kind = (v) => NAMES[Math.floor(v / 13 ** 5)];

export function odds(hand, board, players = 2, rounds = 20000, random = Math.random) {
  const used = new Set([...hand, ...board]), deck = [];
  for (let c = 0; c < 52; c++) if (!used.has(c)) deck.push(c);
  const need = 5 - board.length, draw = need + 2 * (players - 1), made = {};
  let win = 0, tie = 0, share = 0;
  for (let i = 0; i < rounds; i++) {
    for (let j = 0; j < draw; j++) { const k = j + Math.floor(random() * (deck.length - j)); [deck[j], deck[k]] = [deck[k], deck[j]]; }
    const table = [...board, ...deck.slice(0, need)], me = strength([...hand, ...table]);
    let best = 0, same = 0;
    for (let p = 0; p < players - 1; p++) { const v = strength([deck[need + 2 * p], deck[need + 2 * p + 1], ...table]); if (v > best) { best = v; same = 1; } else if (v === best) same++; }
    if (me > best) { win++; share++; } else if (me === best) { tie++; share += 1 / (same + 1); }
    const k = kind(me); made[k] = (made[k] || 0) + 1;
  }
  return { win: win / rounds, tie: tie / rounds, share: share / rounds, made: Object.entries(made).map(([k, n]) => [k, n / rounds]).sort((a, b) => b[1] - a[1]) };
}

export function poker(d) {
  const hand = parse(d.hand), board = parse(d.board), players = Math.min(9, Math.max(2, parseInt(d.players, 10) || 2));
  if (hand.length !== 2 || board.length > 5 || board.length === 1 || board.length === 2 || new Set([...hand, ...board]).size !== hand.length + board.length) return null;
  const o = odds(hand, board, players), pct = (x) => `${Math.round(100 * x)}%`;
  const now = board.length ? kind(strength([...hand, ...board])) : hand[0] >> 2 === hand[1] >> 2 ? 'Pocket pair' : (hand[0] & 3) === (hand[1] & 3) ? 'Suited cards' : 'High cards';
  const better = o.made.filter(([k]) => NAMES.indexOf(k) > NAMES.indexOf(now)).slice(0, 2);
  return {
    title: `${pct(o.share)} to win`, sure: 100,
    line: `${now}, ${players - 1} ${players === 2 ? 'opponent' : 'opponents'} with random cards`,
    facts: [{ k: 'Win', v: pct(o.win) }, { k: 'Split', v: pct(o.tie) }, ...better.map(([k, p]) => ({ k, v: `${pct(p)} by the river` })), { k: 'Call up to', v: `${pct(o.share)} of the final pot` }].slice(0, 5),
    next: board.length === 5 ? 'All cards are out' : `A call is right while it costs less than ${pct(o.share)} of the pot after your call`,
    alert: 'For home games and replays. Online rooms and casinos ban live helpers',
  };
}
