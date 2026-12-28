// Three belts between the internet and your bill: a password, a speed limit and a daily budget.
import { timingSafeEqual, createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// dollars per 1 million tokens: input, output, cache read
export const PRICES = {
  'claude-opus-5-6': [4, 20, 0.2],
  'claude-sonnet-5-6': [2, 10, 0.1],
  'claude-haiku-5-5': [0.1, 0.5, 0.01],
};

export function cost(model, u) {
  const [input, output, read] = PRICES[model] || PRICES['claude-opus-5-6'];
  const million = 1e6;
  return ((u?.input_tokens || 0) * input + (u?.output_tokens || 0) * output
    + (u?.cache_creation_input_tokens || 0) * input * 1.25 + (u?.cache_read_input_tokens || 0) * read) / million;
}

const digest = (s) => createHash('sha256').update(String(s)).digest();
export const sameToken = (a, b) => timingSafeEqual(digest(a), digest(b));

export function limiter(perMinute, now = Date.now) {
  const seen = new Map();
  return (who) => {
    const t = now(), fresh = (seen.get(who) || []).filter((x) => t - x < 60000);
    const ok = fresh.length < perMinute;
    if (ok) fresh.push(t);
    seen.set(who, fresh);
    if (seen.size > 5000) for (const [k, v] of seen) if (!v.length || t - v.at(-1) > 60000) seen.delete(k);
    return ok;
  };
}

export function budget(perDay, file, today = () => new Date().toISOString().slice(0, 10)) {
  let s = { day: today(), usd: 0, scans: 0 };
  try { s = { ...s, ...JSON.parse(readFileSync(file, 'utf8')) }; } catch {}
  const roll = () => { if (s.day !== today()) s = { day: today(), usd: 0, scans: 0 }; };
  return {
    left() { roll(); return perDay - s.usd; },
    add(usd) {
      roll(); s.usd += usd; s.scans += 1;
      try { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(s)); } catch {}
    },
    get today() { roll(); return { ...s, perDay }; },
  };
}
