// The small server between your phone and Claude. It keeps the API key, so the key never sits inside the app.
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { byId, publicModes } from './modes.mjs';
import { clean } from './schema.mjs';
import { jpegSize } from './image.mjs';
import { budget, limiter, sameToken } from './guard.mjs';
import { calculate } from './engines/index.mjs';
import { MODEL, Refused, Unfinished, dig, glance, look } from './claude.mjs';
import { demo } from './demo.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(join(ROOT, '.env'))) process.loadEnvFile(join(ROOT, '.env'));
const DEMO = process.argv.includes('--demo'), PORT = Number(process.env.PORT || 8787), TOKEN = process.env.APP_TOKEN || '';
const wallet = budget(Number(process.env.DAILY_BUDGET_USD || 2), join(process.env.DATA_DIR || join(ROOT, 'data'), 'usage.json'));
const allow = limiter(Number(process.env.SCANS_PER_MINUTE || 30));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.tflite': 'application/octet-stream', '.png': 'image/png', '.svg': 'image/svg+xml', '.mp4': 'video/mp4' };

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const line = (v, max) => String(v || '').replace(/[\x00-\x1f]+/g, ' ').trim().slice(0, max);
// Behind your own proxy set TRUST_PROXY=1, otherwise anybody could fake this header and dodge the speed limit
const who = (req) => (process.env.TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '?';

function body(req, max) {
  return new Promise((ok, no) => {
    const parts = []; let n = 0;
    req.on('data', (d) => { n += d.length; if (n > max) { no(Object.assign(new Error('too big'), { code: 413 })); req.destroy(); } else parts.push(d); });
    req.on('end', () => ok(Buffer.concat(parts)));
    req.on('error', no);
  });
}

function explain(e) {
  if (e instanceof Refused) return ['refused', 'Claude does not want to describe this one. Try another angle'];
  if (e instanceof Unfinished || e instanceof SyntaxError) return ['unfinished', 'The answer was cut off. Scan again'];
  if (e instanceof Anthropic.AuthenticationError || /api key|authentication|credential/i.test(e?.message || '')) return ['key', 'The server has no valid API key. Check the .env file'];
  if (e instanceof Anthropic.RateLimitError) return ['busy', 'Too many scans right now. Wait a few seconds'];
  if (e instanceof Anthropic.APIConnectionError) return ['network', 'The server can not reach Claude'];
  if (e instanceof Anthropic.BadRequestError && /credit|billing/i.test(e.message)) return ['credit', 'Your Claude account is out of credit'];
  return ['error', 'Something broke. The reason is in the server window'];
}

async function api(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/health') return json(res, 200, { ok: true, demo: DEMO, model: DEMO ? 'demo' : MODEL(), locked: !!TOKEN });
  if (TOKEN && !sameToken(req.headers['x-eyes-token'] || '', TOKEN)) return json(res, 401, { error: 'token', message: 'Wrong app password' });
  if (req.method === 'GET' && url.pathname === '/api/modes') return json(res, 200, { modes: publicModes(), today: wallet.today });
  if (req.method !== 'POST' || !['/api/scan', '/api/deep'].includes(url.pathname)) return json(res, 404, { error: 'not found' });

  const mode = byId.get(url.searchParams.get('mode') || 'auto');
  if (!mode || mode.live) return json(res, 400, { error: 'mode', message: 'Unknown mode' });
  if (!allow(who(req))) return json(res, 429, { error: 'busy', message: 'Too many scans in a minute' });
  if (wallet.left() <= 0) return json(res, 402, { error: 'budget', message: 'The budget for today is used up' });
  const jpeg = await body(req, 3_000_000), size = jpegSize(jpeg);
  if (!size) return json(res, 400, { error: 'image', message: 'Send a JPEG picture' });

  const lang = line(url.searchParams.get('lang'), 30) || 'English', q = line(url.searchParams.get('q'), 300), now = line(url.searchParams.get('now'), 60);
  const stop = new AbortController(), started = Date.now();
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
  const say = (event, data) => { if (!res.writableEnded && !res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
  // The person pointed at something else: stop paying for the old answer
  res.on('close', () => { if (!res.writableEnded) stop.abort(); });

  try {
    if (url.pathname === '/api/deep') {
      if (!mode.deep) return say('fail', { code: 'mode', message: 'This mode has no price check' });
      if (DEMO) return say('done', { text: 'Demo: here Claude searches the web for real sold prices' });
      const r = await dig({ mode, jpeg, title: line(url.searchParams.get('title'), 80), lang, signal: stop.signal, onText: (t) => say('text', { t }) });
      wallet.add(r.usd);
      return say('done', { ms: Date.now() - started, usd: r.usd });
    }
    const note = [`Answer in ${lang}.`, now && `Local time: ${now}.`, q && `The person says: ${q}`].filter(Boolean).join('\n');
    let answered = false;
    const quick = !DEMO && process.env.QUICK !== 'off' && mode.shot === 'object'
      ? glance({ jpeg, lang, signal: stop.signal }).then((g) => { wallet.add(g.usd); if (g.name && !answered) say('quick', { title: g.name, ms: Date.now() - started }); }).catch(() => {}) : null;
    const job = { mode, jpeg, size, note, signal: stop.signal, onPart: (p) => { if (p.title) answered = true; say('part', clean(p, size)); } };
    const r = await (DEMO ? demo(job) : look(job));
    answered = true;
    if (r.usd) wallet.add(r.usd);
    const sight = mode.engine ? calculate(mode.engine, clean(r.raw, size)) : clean(r.raw, size);
    delete sight.data;
    say('done', { sight, size, ms: Date.now() - started, usd: r.usd, model: r.model });
    await quick;
  } catch (e) {
    if (!stop.signal.aborted) { const [code, message] = explain(e); console.error(new Date().toISOString(), code, e?.message); say('fail', { code, message }); }
  } finally { res.end(); }
}

function file(req, res, url) {
  const web = join(ROOT, 'web'), path = normalize(join(web, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
  if (!path.startsWith(web + sep) || !existsSync(path) || !statSync(path).isFile()) return json(res, 404, { error: 'not found' });
  res.writeHead(200, {
    'content-type': TYPES[extname(path)] || 'application/octet-stream', 'x-content-type-options': 'nosniff', 'permissions-policy': 'camera=(self), microphone=()',
    'cache-control': url.pathname.startsWith('/vendor/') ? 'public, max-age=604800' : 'no-cache',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(path).pipe(res);
}

export const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://local');
  if (url.pathname.startsWith('/api/')) api(req, res, url).catch((e) => { if (!res.headersSent) json(res, e.code === 413 ? 413 : 500, { error: 'server' }); else res.end(); });
  else if (req.method === 'GET' || req.method === 'HEAD') { try { file(req, res, url); } catch { if (!res.headersSent) json(res, 400, { error: 'path' }); } }
  else json(res, 405, { error: 'method' });
});
server.listen(PORT, () => {
  console.log(`\n  Opus Eyes is running${DEMO ? ' in demo mode, no key needed' : ` on ${MODEL()}`}\n  This computer:  http://localhost:${PORT}\n  Budget today:   $${wallet.left().toFixed(2)} left\n`);
  if (!DEMO && !process.env.ANTHROPIC_API_KEY) console.log('  No ANTHROPIC_API_KEY in .env yet. Add it, or run: npm run demo\n');
  if (!TOKEN) console.log('  APP_TOKEN is empty: fine at home, set it before you put this on the internet\n');
});
