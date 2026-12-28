import test from 'node:test';
import assert from 'node:assert/strict';
import { Gate, Glue, Tracker, differ, forecast, hash, iou, sharpness } from '../web/eyes.js';

const seeded = (s = 7) => () => (s = (s * 16807) % 2147483647) / 2147483647;

test('two crossing cars keep their numbers', () => {
  const T = new Tracker(), r = seeded(); let a, b;
  for (let i = 0; i < 40; i++) {
    const n = () => (r() - 0.5) * 6;
    T.update([{ x: 100 + i * 20 + n(), y: 300 + n(), w: 200, h: 100, name: 'car' }, { x: 900 - i * 20 + n(), y: 420 + n(), w: 200, h: 100, name: 'car' }], i * 80);
    if (i === 3) [a, b] = T.tracks.map((k) => k.id);
  }
  assert.equal(T.tracks.length, 2);
  assert.ok(T.tracks.find((k) => k.id === a).box.x > 700); assert.ok(T.tracks.find((k) => k.id === b).box.x < 300);
});

test('a short gap does not change the number, a long one does', () => {
  const T = new Tracker(), box = { x: 400, y: 300, w: 200, h: 200, name: 'cup' };
  for (let i = 0; i < 5; i++) T.update([box], i * 80); const { id } = T.pick(1000, 800);
  T.update([], 500); T.update([box], 700); assert.equal(T.pick(1000, 800).id, id);
  T.update([], 1500); T.update([box], 1600); assert.notEqual(T.tracks[0].id, id);
});

test('the gate asks once per thing, and again only for a much better look', () => {
  const G = new Gate(), k = { box: { x: 300, y: 200, w: 300, h: 300 }, vx: 0, vy: 0 }, v = (t, o = {}) => ({ t, sharp: 100, moved: 1, hash: [], track: k, W: 1000, H: 800, object: true, busy: false, ...o });
  assert.equal(G.check(v(0, { sharp: 100 })), 'new'); G.sent(v(0)); k.sure = 60;
  assert.equal(G.check(v(2000)), null); k.box = { x: 100, y: 100, w: 500, h: 500 }; assert.equal(G.check(v(4000)), 'closer'); G.sent(v(4000)); k.sure = 95; assert.equal(G.check(v(9000)), null);
  const f = { box: k.box, vx: 2000, vy: 0 }; assert.equal(G.check(v(12000, { track: f })), null, 'too fast'); assert.equal(G.check(v(12000, { track: { ...f, vx: 0 }, sharp: 20 })), null, 'blurred');
});

const scene = (w, h, ox, oy) => Array.from({ length: w * h }, (_, i) => { const x = (i % w) + ox, y = Math.floor(i / w) + oy; return 128 + 50 * Math.sin(x * 0.31) * Math.cos(y * 0.23) + 40 * Math.sin((x + 2 * y) * 0.11); });

test('labels stay glued when the hand moves and the light changes', () => {
  const G = new Glue(); G.set(scene(96, 72, 0, 0), 96, 72); let r;
  for (let i = 1; i <= 10; i++) r = G.update(scene(96, 72, -1.7 * i, 0.9 * i).map((v) => v + 12));
  assert.ok(Math.abs(r.dx * 96 - 17) < 0.6, `x ${r.dx * 96}`); assert.ok(Math.abs(r.dy * 72 + 9) < 0.6, `y ${r.dy * 72}`);
  for (let i = 0; i < 8; i++) r = G.update(Array.from({ length: 96 * 72 }, (_, k) => (k * 7919) % 255)); assert.equal(r, null);
});

test('hash and sharpness', () => {
  const a = scene(96, 72, 0, 0), b = a.map((v) => v * 0.9 + 20), c = scene(96, 72, 40, 25);
  assert.ok(differ(hash(a, 96, 72), hash(b, 96, 72)) <= 4); assert.ok(differ(hash(a, 96, 72), hash(c, 96, 72)) > 14);
  const crisp = a.map((v, i) => v + ((i % 96 >> 2) + (Math.floor(i / 96) >> 2)) % 2 * 60), soft = crisp.map((v, i) => (v + (crisp[i + 1] ?? v) + (crisp[i - 1] ?? v)) / 3);
  assert.ok(sharpness(crisp, 96, 72) > sharpness(soft, 96, 72));
  assert.equal(iou({ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 10, h: 10 }), 1);
});

test('the forecast follows a rolling ball and a thrown ball', () => {
  const r = seeded(), roll = [], fly = [];
  for (let i = 0; i < 12; i++) { const t = i * 70, s = t / 1000; roll.push([t, 100 + 400 * s + r() * 3, 500 + r() * 3]); fly.push([t, 100 + 300 * s, 600 - 900 * s + 0.5 * 1800 * s * s]); }
  const a = forecast(roll), T = 11 * 0.07 + 1; assert.ok(Math.abs(a.path.at(-1)[0] - (100 + 400 * T)) < 25); assert.ok(a.sure > 80); assert.ok(Math.abs(a.speed - 400) < 30);
  const b = forecast(fly); assert.ok(Math.abs(b.path.at(-1)[1] - (600 - 900 * T + 900 * T * T)) < 15); assert.equal(forecast(roll.slice(0, 3)), null);
});
