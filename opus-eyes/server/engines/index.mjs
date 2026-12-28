// Claude reads the picture, code does the maths. A model can misjudge a chance, a formula can not.
// Every engine gets the clean answer and returns the fields it wants to replace, or null when the reading is incomplete.
import { pool } from './pool.mjs';
import { poker } from './poker.mjs';
import { blackjack } from './blackjack.mjs';
import { roulette } from './roulette.mjs';

const ENGINES = { pool, poker, blackjack, roulette };

export function read(data) {
  const out = {};
  for (const row of data) { const i = row.indexOf('='); if (i > 0) out[row.slice(0, i).trim().toLowerCase()] = row.slice(i + 1).trim(); }
  return out;
}

export function calculate(name, sight) {
  const engine = ENGINES[name];
  if (!engine) return sight;
  try { const r = engine(read(sight.data), sight); return r ? { ...sight, ...r } : sight; } catch { return sight; }
}
