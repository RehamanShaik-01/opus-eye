// The honest roulette mode. It tests whether the wheel looks biased and shows what the next spin is really worth.
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const pct = (x, d = 1) => `${(100 * x).toFixed(d)}%`;

// Chance that a fair wheel gives a chi-square at least this high (Wilson and Hilferty)
function tail(chi, df) {
  const z = (Math.cbrt(chi / df) - (1 - 2 / (9 * df))) / Math.sqrt(2 / (9 * df));
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const p = Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? p : 1 - p;
}

export function roulette(d) {
  const pockets = d.wheel === 'american' ? 38 : 37;
  const spins = (d.spins || '').split(/[\s,]+/).filter(Boolean).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < pockets);
  if (!spins.length) return null;
  const n = spins.length, count = new Array(pockets).fill(0);
  spins.forEach((s) => count[s]++);
  const chi = count.reduce((s, c) => s + (c - n / pockets) ** 2 / (n / pockets), 0), p = tail(chi, pockets - 1);
  const top = Math.max(...count), hot = count.map((c, i) => [c, i]).filter(([c]) => c === top && c > 1).map(([, i]) => (i === 37 ? '00' : i));
  const red = spins.filter((s) => RED.has(s)).length;
  const enough = n >= pockets * 5, odd = enough && p < 0.01;
  return {
    title: odd ? 'This wheel looks uneven' : `Every number: ${pct(1 / pockets, 2)}`,
    sure: 100,
    line: odd ? `A fair wheel does this in ${pct(p, 2)} of cases` : `${n} last numbers say nothing about the next one`,
    facts: [
      { k: 'Any number', v: `${pct(1 / pockets, 2)}, pays 35 to 1` },
      { k: 'Red or black', v: `${pct(18 / pockets, 2)}, pays 1 to 1` },
      { k: 'House edge', v: `${pct((pockets - 36) / pockets, 2)} of every bet` },
      { k: 'Seen most', v: hot.length ? `${hot.slice(0, 4).join(', ')} (${top} times)` : 'no repeats' },
      { k: 'Red so far', v: `${red} of ${n}` },
    ],
    next: enough ? (odd ? 'Collect 1,000 more spins before you believe it' : 'The wheel passes the test, there is no pattern to use') : `A bias test needs ${pockets * 5}+ spins, you have ${n}`,
    alert: 'Phones and other devices are banned at real tables in many places. Use this for learning',
  };
}
