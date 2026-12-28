// Checks your prompts on your own photos: how often it is right, how long it takes, what it costs.
// 1. Put photos into eval/  2. Describe them in eval/cases.json  3. npm run eval   or   npm run eval -- claude-sonnet-5-6
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));
if (process.argv[2]) process.env.MODEL = process.argv[2];
const { look, MODEL } = await import('../server/claude.mjs'), { byId } = await import('../server/modes.mjs'), { jpegSize } = await import('../server/image.mjs');

const cases = JSON.parse(readFileSync(join(root, 'eval/cases.json'), 'utf8')), times = [];
let right = 0, usd = 0;
for (const c of cases) {
  const jpeg = readFileSync(join(root, 'eval', c.file)), t = Date.now();
  let first = 0;
  try {
    const r = await look({ mode: byId.get(c.mode), jpeg, size: jpegSize(jpeg), note: `Answer in English.${c.q ? `\nThe person says: ${c.q}` : ''}`, onPart: (p) => { if (p.title && !first) first = Date.now() - t; } });
    const all = JSON.stringify(r.raw).toLowerCase(), ok = c.expect.every((w) => all.includes(w.toLowerCase())) && !(c.never || []).some((w) => all.includes(w.toLowerCase()));
    right += ok; usd += r.usd; times.push(Date.now() - t);
    console.log(ok ? 'right' : 'WRONG', `${c.file.padEnd(24)} ${c.mode.padEnd(10)} name ${(first / 1000).toFixed(1)}s  all ${(times.at(-1) / 1000).toFixed(1)}s  ${(r.usd * 100).toFixed(2)}c  ${r.raw.title} (${r.raw.sure}%)`);
  } catch (e) { console.log('FAIL ', c.file, e.message); }
}
times.sort((a, b) => a - b);
console.log(`\n${MODEL()}: ${right} of ${cases.length} right, typical ${((times[times.length >> 1] || 0) / 1000).toFixed(1)}s, ${(100 * usd / Math.max(1, times.length)).toFixed(2)}c a scan`);
