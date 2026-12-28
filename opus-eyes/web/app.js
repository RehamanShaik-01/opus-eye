// The conductor: camera -> fast eyes on the phone -> one good picture to Claude -> paint the answer.
import { Gate, Glue, Tracker, forecast, hash, sharpness } from './eyes.js';
import { detect, load } from './detector.js';
import { Painter } from './draw.js';
import { modes as getModes, stream } from './api.js';

const $ = (id) => document.getElementById(id), cam = $('cam'), paint = new Painter($('over'));
const save = JSON.parse(localStorage.getItem('eyes') || '{}'), keep = () => localStorage.setItem('eyes', JSON.stringify(save));
save.auto ??= true;
const query = new URLSearchParams(location.search);

let MODES = [], mode = { id: 'auto', name: 'Auto', about: 'Point at anything', shot: 'object' };
let tracker = new Tracker(), gate = new Gate(), glue = new Glue();
let scan = null;      // the scan that is running now
let shown = null;     // the answer on the screen: { sight, size, area, track, mode }
let frozen = false, view = null, seen = 0, lastGrey = null;

// ---------- camera
const GW = 96; let GH = 72;
const small = document.createElement('canvas'), smallG = small.getContext('2d', { willReadFrequently: true });
const cut = document.createElement('canvas'), cutG = cut.getContext('2d');

async function camera() {
  if (query.get('video')) { cam.src = query.get('video'); cam.loop = true; return cam.play(); }
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('The camera works only over https or on localhost');
  const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } });
  cam.srcObject = s; await cam.play();
  const track = s.getVideoTracks()[0], can = track.getCapabilities?.() || {};
  if (can.torch) { let on = false; $('light').hidden = false; $('light').onclick = () => track.applyConstraints({ advanced: [{ torch: (on = !on) }] }); }
  track.onended = () => camera().catch(() => {}); // another app took the camera
}

function grey() {
  GH = Math.max(24, Math.round((GW * cam.videoHeight) / cam.videoWidth)); small.width = GW; small.height = GH;
  smallG.drawImage(cam, 0, 0, GW, GH);
  const d = smallG.getImageData(0, 0, GW, GH).data, g = new Float32Array(GW * GH);
  for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
  return g;
}

// ---------- the fast loop, about 12 times a second
function look(t) {
  if (!cam.videoWidth || frozen || document.hidden || t - seen < 80) return;
  seen = t;
  const W = cam.videoWidth, H = cam.videoHeight, g = grey();
  let moved = 0; if (lastGrey?.length === g.length) { for (let i = 0; i < g.length; i++) moved += Math.abs(g[i] - lastGrey[i]); moved /= g.length; } else moved = 99;
  lastGrey = g;
  const object = mode.shot === 'object', boxes = object ? detect(cam, t) : null;
  if (boxes) tracker.update(boxes, t);
  view = { t, W, H, sharp: sharpness(g, GW, GH), moved, hash: hash(g, GW, GH), track: boxes ? tracker.pick(W, H) : null, object, busy: !!scan };
  if (shown && !shown.track) { shown.shift = glue.update(g); if (!shown.shift && !scan) hide(); }
  if (shown?.track && !tracker.tracks.includes(shown.track) && !scan) hide();
  if (save.auto && !mode.live && mode.id !== 'ask' && gate.check(view)) ask();
}

// ---------- the slow half: one picture to Claude
function picture(area) {
  const max = mode.big ? 1568 : 784 + (mode.shot === 'full' ? 252 : 0), k = Math.min(1, max / Math.max(area.w, area.h));
  const w = Math.round(area.w * k), h = Math.round(area.h * k);
  cut.width = w; cut.height = h; cutG.drawImage(cam, area.x, area.y, area.w, area.h, 0, 0, w, h);
  return new Promise((r) => cut.toBlob(r, 'image/jpeg', mode.big ? 0.8 : 0.72));
}
function areaOf(track) {
  const { W, H } = view;
  if (track) { const m = 0.14, b = track.box, x = Math.max(0, b.x - b.w * m), y = Math.max(0, b.y - b.h * m); return { x, y, w: Math.min(W - x, b.w * (1 + 2 * m)), h: Math.min(H - y, b.h * (1 + 2 * m)) }; }
  // only the part of the camera picture that is on the screen
  const k = Math.max(innerWidth / W, innerHeight / H), vw = Math.min(W, innerWidth / k), vh = Math.min(H, innerHeight / k);
  if (mode.shot !== 'full') { const s = Math.min(vw, vh) * 0.92; return { x: (W - s) / 2, y: (H - s) / 2, w: s, h: s }; }
  return { x: (W - vw) / 2, y: (H - vh) / 2, w: vw, h: vh };
}

async function ask({ track = view?.track, q = '' } = {}) {
  if (!view || mode.live) return;
  scan?.stop.abort();
  const me = (scan = { stop: new AbortController(), track, t: performance.now() }), area = areaOf(track), used = mode;
  gate.sent({ ...view, track }); $('shot').classList.add('busy');
  const ref = lastGrey, gh = GH;
  try {
    const jpeg = await picture(area);
    const place = (sight, size, more = {}) => { if (scan !== me) return; if (!shown || shown.scan !== me) { shown = { scan: me, track, area, mode: used, jpeg }; if (!track) glue.set(ref, GW, gh); } Object.assign(shown, { sight, size: size || shown.size }, more); card(); };
    await stream('/api/scan', { params: { mode: used.id, lang: save.lang || 'English', now: new Date().toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }), ...(q ? { q } : {}) }, jpeg, token: save.token, signal: me.stop.signal }, (name, d) => {
      if (scan !== me) return;
      if (name === 'quick') place({ title: d.title, line: 'Looking closer', facts: [], items: [] }, null, { quick: true });
      if (name === 'part' && d.title) place({ ...d, items: [] }, null, { quick: true });
      if (name === 'done') { if (track) track.sure = d.sight.sure; place(d.sight, d.size, { quick: false }); speed(performance.now() - me.t, d.usd); if (save.voice) speak(d.sight); }
    });
  } catch (e) {
    if (e.name !== 'AbortError' && scan === me) { if (track) track.asks = 0; toast(e.message); if (e.code === 'token') $('settings').showModal(); }
  } finally { if (scan === me) { scan = null; $('shot').classList.remove('busy'); } }
}

async function prices() {
  if (!shown) return;
  const box = $('deepText'), at = shown; box.hidden = false; box.textContent = 'Searching for real sales…'; $('deep').hidden = true;
  let text = '';
  try { await stream('/api/deep', { params: { mode: at.mode.id, title: at.sight.title, lang: save.lang || 'English' }, jpeg: at.jpeg, token: save.token }, (name, d) => { if (name === 'text') text += d.t; if (name === 'done' && d.text) text = d.text; if (text && shown === at) box.textContent = text.trim(); }); }
  catch (e) { box.textContent = e.message; }
}

// ---------- the screen
const put = (id, v) => { if ($(id).textContent !== v) $(id).textContent = v; };
function card() {
  const s = shown.sight, first = $('card').hidden;
  $('card').hidden = !(s.title || s.line);
  put('title', s.title || ''); put('line', s.line || ''); put('next', s.next || ''); put('alert', s.alert || '');
  put('sure', s.sure && !shown.quick ? `${s.sure}%` : ''); $('sure').className = `sure ${s.sure >= 85 ? 'good' : s.sure >= 60 ? 'ok' : 'bad'}`;
  const f = (s.facts || []).map((x) => `${x.k}\u0000${x.v}`).join('\u0001');
  if ($('facts').dataset.f !== f) { $('facts').dataset.f = f; $('facts').replaceChildren(...(s.facts || []).map((x) => { const d = document.createElement('div'), a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = x.k; b.textContent = x.v; d.append(a, b); return d; })); }
  if (first || shown.quick) { $('deepText').hidden = true; $('deepText').textContent = ''; }
  $('deep').hidden = !(shown.mode.deep && !shown.quick && s.title) || !$('deepText').hidden;
}
function hide() { shown = null; $('card').hidden = true; }
function speed(ms, usd) { $('speed').hidden = false; $('speed').textContent = `${(ms / 1000).toFixed(1)} s${usd ? `  ${(usd * 100).toFixed(1)}¢` : ''}`; save.total = (save.total || 0) + (usd || 0); save.scans = (save.scans || 0) + 1; keep(); }
let toastT; function toast(t) { $('speed').hidden = false; $('speed').textContent = t; clearTimeout(toastT); toastT = setTimeout(() => { if ($('speed').textContent === t) $('speed').hidden = true; }, 5000); }
function speak(s) { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance([s.title, s.line].filter(Boolean).join('. ')); speechSynthesis.speak(u); } catch {} }

const inFrame = (i) => { const { area, size, shift } = shown, k = area.w / size.w, dx = (shift?.dx || 0) * view.W, dy = (shift?.dy || 0) * view.H; return { ...i, x: area.x + i.x1 * k + dx, y: area.y + i.y1 * k + dy, w: (i.x2 - i.x1) * k, h: (i.y2 - i.y1) * k }; };
let labels = [];
function frame(t) {
  look(t); labels = [];
  if (view) {
    paint.begin(view.W, view.H);
    const k = view.track, dt = Math.min(0.15, (t - view.t) / 1000);
    if (k && !frozen) {
      const b = { x: k.box.x + k.vx * dt, y: k.box.y + k.vy * dt, w: k.box.w, h: k.box.h }, r = paint.corners(b, scan?.track === k ? '#ff9b54' : '#fff', k.id, scan?.track === k ? t : 0);
      if (mode.live) { const f = forecast(k.trail); if (f && f.speed > view.W * 0.04) { paint.path(f.path); const [x, y] = f.path.at(-1); paint.label('In 1 second', paint.x(x), paint.y(y), { tone: 'good', sub: `${f.sure}% steady` }); } else paint.label(k.name, r.x, r.y - 34, { sub: 'standing still' }); }
      else if (shown?.track === k && shown.sight.title) paint.label(shown.sight.title, r.x, r.y - 38, { size: 15 });
    } else if (view.object && !frozen && !shown) { const s = Math.min(view.W, view.H) * 0.5; paint.corners({ x: (view.W - s) / 2, y: (view.H - s) / 2, w: s, h: s }, 'rgba(255,255,255,.55)'); }
    if (shown?.size) {
      for (const i of shown.sight.items || []) { const r = paint.item(inFrame(i)); if (r) labels.push([r, i]); }
      const p = (x, y) => { const q = inFrame({ x1: x, y1: y, x2: x, y2: y }); return [q.x, q.y]; };
      for (const l of shown.sight.lines || []) { const [x1, y1] = p(l.x1, l.y1), [x2, y2] = p(l.x2, l.y2); paint.line({ ...l, x1, y1, x2, y2 }); }
      for (const r of shown.sight.rings || []) { const [x, y] = p(r.x, r.y); paint.ring({ ...r, x, y, r: (r.r * shown.area.w) / shown.size.w }); }
    }
  }
  requestAnimationFrame(frame);
}

function setMode(m) { mode = m; save.mode = m.id; keep(); put('modeName', m.name); put('modeAbout', m.about); scan?.stop.abort(); scan = null; $('shot').classList.remove('busy'); tracker = new Tracker(); gate = new Gate(); hide(); }
function list() {
  const groups = Map.groupBy ? Map.groupBy(MODES, (m) => m.group) : MODES.reduce((a, m) => a.set(m.group, [...(a.get(m.group) || []), m]), new Map());
  $('modeList').replaceChildren(...[...groups].flatMap(([g, l]) => { const h = document.createElement('h3'), d = document.createElement('div'); h.textContent = g; d.className = 'grid'; d.append(...l.map((m) => { const b = document.createElement('button'), s = document.createElement('small'); b.textContent = m.name; s.textContent = m.about; b.append(s); b.className = m.id === mode.id ? 'on' : ''; b.onclick = () => { setMode(m); $('modes').close(); if (m.id === 'ask') $('askBox').showModal(); }; return b; })); return [h, d]; }));
}

$('modeBtn').onclick = () => { list(); $('modes').showModal(); };
$('gear').onclick = () => { $('lang').value = save.lang || ''; $('token').value = save.token || ''; $('auto').checked = save.auto; $('voice').checked = !!save.voice; put('spent', save.scans ? `${save.scans} scans on this phone, $${(save.total || 0).toFixed(2)}` : ''); $('settings').showModal(); };
$('settings').addEventListener('close', () => { save.lang = $('lang').value.trim(); save.token = $('token').value.trim(); save.auto = $('auto').checked; save.voice = $('voice').checked; keep(); refresh(); });
$('shot').onclick = () => { if (mode.id === 'ask') $('askBox').showModal(); else ask(); };
$('ask').onclick = () => $('askBox').showModal();
$('askForm').onsubmit = (e) => { e.preventDefault(); const q = $('askText').value.trim(); $('askBox').close(); $('askText').blur(); if (!q) return; const m = MODES.find((x) => x.id === 'ask'); if (m && mode.id !== 'ask') setMode(m); ask({ track: null, q }); };
$('hold').onclick = () => { frozen = !frozen; $('hold').classList.toggle('on', frozen); if (frozen) cam.pause(); else { cam.play(); gate.last = performance.now(); } };
$('deep').onclick = prices;
$('over').onclick = (e) => {
  const l = labels.find(([r]) => e.clientX >= r.x && e.clientX <= r.x + r.w && e.clientY >= r.y && e.clientY <= r.y + r.h);
  if (l) { l[1].open = !l[1].open; return; }
  if (!view) return; const [x, y] = paint.toFrame(e.clientX, e.clientY), k = tracker.at(x, y);
  if (k) { tracker.current = k; k.asks = 0; ask({ track: k }); }
};

async function refresh() { try { MODES = (await getModes(save.token)).modes; const m = MODES.find((x) => x.id === (query.get('mode') || save.mode)); if (m && m.id !== mode.id) setMode(m); return true; } catch (e) { toast(e.message); if (e.code === 'token') $('gear').onclick(); return false; } }
$('go').onclick = async () => {
  $('go').disabled = true; $('go').textContent = 'Starting…';
  try { await camera(); $('start').hidden = true; await refresh(); requestAnimationFrame(frame); load(); navigator.wakeLock?.request('screen').catch(() => {}); }
  catch (e) { put('startMsg', e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it in the browser settings for this site and reload.' : e.message); $('go').disabled = false; $('go').textContent = 'Try again'; }
};
if (query.has('go')) $('go').click();
