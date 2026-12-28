// Runs the real server and the real Anthropic SDK against a fake Claude, so the test needs no key and costs nothing.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { partial } from '../server/partial.mjs';
import { clean, SIGHT } from '../server/schema.mjs';
import { imageTokens, jpegSize } from '../server/image.mjs';
import { budget, cost, limiter } from '../server/guard.mjs';
import { MODES, byId } from '../server/modes.mjs';

const ANSWER = { title: 'BMW M5 (F90) "Competition"', sure: 93, line: '4.4 V8, 600 hp', facts: [{ k: 'Power', v: '600 hp' }], items: [{ label: 'badge', note: '', tone: 'good', x1: 10, y1: 20, x2: 4000, y2: 60 }], next: '', alert: '', data: [] };
let fake, app, base, seen = [], reply = 'end_turn', answer = ANSWER;

before(async () => {
  fake = http.createServer(async (req, res) => {
    let b = ''; for await (const d of req) b += d;
    const q = JSON.parse(b); seen.push({ q, headers: req.headers });
    if (!q.stream) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: q.model, content: [{ type: 'text', text: 'BMW M5' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 700, output_tokens: 5 } })); }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const say = (type, d) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
    say('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: q.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 700, cache_read_input_tokens: 1000, output_tokens: 1 } } });
    say('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
    const t = JSON.stringify(answer);
    for (let i = 0; i < t.length; i += 9) { say('content_block_delta', { index: 0, delta: { type: 'text_delta', text: t.slice(i, i + 9) } }); await new Promise((r) => setTimeout(r, 4)); }
    say('content_block_stop', { index: 0 });
    say('message_delta', { delta: { stop_reason: reply, stop_sequence: null }, usage: { output_tokens: 200 } });
    say('message_stop', {}); res.end();
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  Object.assign(process.env, { ANTHROPIC_BASE_URL: `http://127.0.0.1:${fake.address().port}`, ANTHROPIC_API_KEY: 'test', APP_TOKEN: 'secret', PORT: '0', DATA_DIR: mkdtempSync(join(tmpdir(), 'eyes-')), SCANS_PER_MINUTE: '12', MODEL: 'claude-opus-5-6', QUICK: 'on' });
  app = (await import('../server/index.mjs')).server;
  if (!app.listening) await new Promise((r) => app.once('listening', r));
  base = `http://127.0.0.1:${app.address().port}`;
});
after(() => { app.close(); fake.close(); app.closeAllConnections(); fake.closeAllConnections(); });

const shot = readFileSync(new URL('./photo.jpg', import.meta.url));
const scan = async (mode, extra = {}) => {
  const r = await fetch(`${base}/api/scan?mode=${mode}&lang=English`, { method: 'POST', body: shot, headers: { 'x-eyes-token': 'secret', ...extra } });
  const events = (await r.text()).split('\n\n').filter(Boolean).map((e) => ({ name: /event: (.*)/.exec(e)?.[1], data: JSON.parse(/data: (.*)/.exec(e)?.[1] || 'null') }));
  return { r, events, end: events.at(-1), done: events.find((e) => e.name === 'done')?.data };
};

test('unfinished JSON is readable at every letter', () => {
  const t = JSON.stringify({ ...ANSWER, line: 'a \\ "b" \u2028 é', next: 'x\ny' });
  let last = '';
  for (let i = 1; i <= t.length; i++) { const p = partial(t.slice(0, i)); if (p?.title) { assert.ok(ANSWER.title.startsWith(p.title)); assert.ok(p.title.length >= last.length); last = p.title; } }
  assert.equal(last, ANSWER.title);
  assert.deepEqual(partial(t).facts, ANSWER.facts);
  assert.equal(partial('hello'), null);
});

test('the picture size is read from the file', () => {
  const s = jpegSize(shot); assert.ok(s.w > 100 && s.h > 100);
  assert.equal(jpegSize(Buffer.from('not a picture at all')), null);
  assert.equal(imageTokens(784, 588), 588);
});

test('long answers and wild boxes are tamed', () => {
  const c = clean({ title: 'x'.repeat(500), sure: 900, facts: 'no', items: [{ label: 'a', x1: -5, y1: 90, x2: 9999, y2: 10, tone: 'pink' }] }, { w: 100, h: 100 });
  assert.equal(c.title.length, 60); assert.equal(c.sure, 100); assert.deepEqual(c.facts, []);
  assert.deepEqual([c.items[0].x1, c.items[0].y1, c.items[0].x2, c.items[0].y2, c.items[0].tone], [0, 10, 100, 90, 'info']);
});

test('limits work', () => {
  let t = 0; const ok = limiter(2, () => t);
  assert.deepEqual([ok('a'), ok('a'), ok('a'), ok('b')], [true, true, false, true]); t = 61000; assert.equal(ok('a'), true);
  const b = budget(1, join(mkdtempSync(join(tmpdir(), 'eyes-')), 'u.json')); b.add(0.6); b.add(0.6); assert.ok(b.left() < 0);
  assert.ok(Math.abs(cost('claude-opus-5-6', { input_tokens: 1e6, output_tokens: 1e6 }) - 24) < 1e-9);
});

test('the schema follows the API rules', () => {
  const walk = (s) => { if (s.type === 'object') { assert.equal(s.additionalProperties, false); assert.deepEqual(s.required, Object.keys(s.properties)); Object.values(s.properties).forEach(walk); } if (s.items) walk(s.items); for (const bad of ['minimum', 'maximum', 'maxItems', 'oneOf']) assert.ok(!(bad in s)); };
  walk(SIGHT); assert.equal(Object.keys(SIGHT.properties)[0], 'title');
});

test('every mode is complete', () => {
  assert.equal(byId.size, MODES.length);
  for (const x of MODES) { assert.ok(['object', 'center', 'full'].includes(x.shot), x.id); assert.ok(x.live || x.prompt.startsWith('Mode: '), x.id); }
  assert.match(byId.get('mushroom').prompt, /must not be eaten/);
});

test('a scan streams the name first and ends with the full answer', async () => {
  seen = []; const { r, events, done } = await scan('cars');
  assert.equal(r.status, 200);
  const first = events.find((e) => e.name === 'part'); assert.ok(ANSWER.title.startsWith(first.data.title));
  assert.ok(events.filter((e) => e.name === 'part').length > 5);
  assert.equal(done.sight.title, ANSWER.title); assert.equal(done.sight.items[0].x2, done.size.w); assert.ok(!('data' in done.sight));
  assert.ok(Math.abs(done.usd - (700 * 4 + 1000 * 0.2 + 200 * 20) / 1e6) < 1e-9);
  const main = seen.find((x) => x.q.stream), fast = seen.find((x) => !x.q.stream);
  assert.equal(main.q.model, 'claude-opus-5-6'); assert.equal(main.q.output_config.effort, 'low'); assert.equal(main.q.fallbacks, 'default');
  assert.ok(!('thinking' in main.q) && !('temperature' in main.q)); assert.match(main.headers['anthropic-beta'], /server-side-fallback/);
  assert.equal(main.q.messages[0].content[0].type, 'image'); assert.ok(main.q.system[1].cache_control);
  assert.equal(fast.q.model, 'claude-haiku-5-5');
});

test('calculators replace the reading with real odds', async () => {
  answer = { ...ANSWER, data: ['hand=T 6', 'dealer=6'] };
  const { done } = await scan('blackjack'); answer = ANSWER;
  assert.equal(done.sight.title, 'Stand');
});

test('refusals, cut answers and strangers are handled', async () => {
  reply = 'refusal'; assert.equal((await scan('cars')).events.find((e) => e.name === 'fail').data.code, 'refused');
  reply = 'max_tokens'; assert.equal((await scan('cars')).events.find((e) => e.name === 'fail').data.code, 'unfinished');
  reply = 'end_turn';
  assert.equal((await fetch(`${base}/api/scan?mode=cars`, { method: 'POST', body: shot })).status, 401);
  const H = { headers: { 'x-eyes-token': 'secret' } };
  assert.equal((await fetch(`${base}/api/scan?mode=nope`, { method: 'POST', body: shot, ...H })).status, 400);
  assert.equal((await fetch(`${base}/api/scan?mode=cars`, { method: 'POST', body: 'text', ...H })).status, 400);
  assert.ok(!JSON.stringify(await (await fetch(`${base}/api/modes`, H)).json()).includes('Mode: CARS'));
  for (const p of ['/../.env', '/%2e%2e/.env', '/..%2f.env', '/../server/index.mjs']) assert.notEqual((await fetch(base + p)).status, 200);
  let last; for (let i = 0; i < 14; i++) last = await fetch(`${base}/api/scan?mode=cars`, { method: 'POST', body: 'x', ...H }); assert.equal(last.status, 429);
});
