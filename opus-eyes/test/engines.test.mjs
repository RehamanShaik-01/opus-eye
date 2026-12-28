import test from 'node:test';
import assert from 'node:assert/strict';
import { moves, blackjack } from '../server/engines/blackjack.mjs';
import { odds, parse, poker, strength } from '../server/engines/poker.mjs';
import { roulette } from '../server/engines/roulette.mjs';
import { bestShot, homography, pool } from '../server/engines/pool.mjs';

test('blackjack agrees with the published basic strategy', () => {
  const V = { A: 1, T: 10 }, best = (hand, up) => moves(hand.split(' ').map((c) => V[c] || +c), V[up] || +up).list[0][0];
  for (const [hand, up, move] of [['T 6', 'T', 'Hit'], ['T 6', '6', 'Stand'], ['T 2', '3', 'Hit'], ['T 2', '4', 'Stand'], ['6 5', '6', 'Double'], ['6 4', '9', 'Double'], ['5 4', '2', 'Hit'], ['5 4', '3', 'Double'],
    ['A 7', '2', 'Stand'], ['A 7', '3', 'Double'], ['A 7', '9', 'Hit'], ['A 8', '6', 'Stand'], ['8 8', 'T', 'Split'], ['9 9', '7', 'Stand'], ['9 9', '9', 'Split'], ['T T', '6', 'Stand'], ['A A', 'T', 'Split'], ['5 5', '5', 'Double'], ['4 4', '5', 'Split'], ['3 3', '2', 'Split'], ['6 6', '7', 'Hit']])
    assert.equal(best(hand, up), move, `${hand} against ${up}`);
  assert.equal(blackjack({ hand: 'A K', dealer: '5' }).title, 'Blackjack');
  assert.equal(blackjack({ hand: 'T', dealer: '5' }), null);
  assert.match(blackjack({ hand: 'T 6', dealer: '6' }).facts.at(-1).v, /^42%$/);
});

test('poker ranks hands in the right order', () => {
  const s = (t) => strength(parse(t));
  const order = ['Ah Kd 9c 7s 2d', '2h 2d 9c 7s Ad', '2h 2d 3c 3s 4d', '2h 2d 2c 3s 4d', 'Ah 2d 3c 4s 5d', '2h 3d 4c 5s 6d', '2h 9h 4h 5h 6h', '2h 2d 2c 3s 3d', '2h 2d 2c 2s 3d', 'Ah 2h 3h 4h 5h', '9s Ts Js Qs Ks'];
  for (let i = 1; i < order.length; i++) assert.ok(s(order[i]) > s(order[i - 1]), order[i]);
  assert.equal(s('As Ks Qs Js Ts 2d 2c'), s('As Ks Qs Js Ts 9d 9c'));
  assert.ok(s('Ah Ad Kc Ks 2d 2c 3h') > s('Ah Ad Kc Ks 2d 2c 2h') === false);
});

test('poker odds match known numbers', () => {
  const near = (hand, board, players, want) => { const o = odds(parse(hand), parse(board), players, 40000); assert.ok(Math.abs(o.share - want) < 0.015, `${hand} ${o.share}`); };
  near('As Ad', '', 2, 0.852); near('Ks Kd', '', 2, 0.824); near('As Ks', '', 2, 0.67); near('7h 2d', '', 2, 0.346); near('As Ad', '', 6, 0.493);
  assert.equal(poker({ hand: 'As As', board: '' }), null);
  assert.equal(poker({ hand: 'As Kd', board: 'Qs Js Ts' }).sure, 100);
});

test('roulette tells the truth about the odds', () => {
  const r = roulette({ wheel: 'european', spins: '17,4,32,17,0' });
  assert.equal(r.title, 'Every number: 2.70%');
  assert.equal(r.facts[2].v, '2.70% of every bet');
  assert.match(roulette({ wheel: 'american', spins: '37,1' }).facts[2].v, /5\.26%/);
  const fair = Array.from({ length: 370 }, (_, i) => i % 37).join(), rigged = Array.from({ length: 370 }, (_, i) => (i % 3 ? i % 37 : 17)).join();
  assert.match(roulette({ wheel: 'european', spins: fair }).next, /passes/);
  assert.equal(roulette({ wheel: 'european', spins: rigged }).title, 'This wheel looks uneven');
});

test('pool maps the table and finds the open pot', () => {
  const eye = [[300, 200], [900, 200], [1150, 700], [50, 700]], real = [[0, 0], [2540, 0], [2540, 1270], [0, 1270]];
  const up = homography(real, eye), down = homography(eye, real);
  for (const p of [[100, 100], [1270, 635], [2500, 1200]]) down(up(p)).forEach((v, i) => assert.ok(Math.abs(v - p[i]) < 0.01));
  const ball = (label, at) => { const [x, y] = up(at), r = 11; return { label, note: '', tone: 'info', x1: x - r, x2: x + r, y1: y - r * 1.64, y2: y + r * 0.36 }; };
  const table = { corners: eye.map((p) => p.join()).join(' '), long: '12', aim: 'any' };
  // white, target and the bottom right corner pocket stand on one line: a full ball shot
  const s = pool(table, { items: [ball('cue', [1540, 770]), ball('3 solid', [2040, 1020])] });
  assert.equal(s.title, '3 solid to the bottom right pocket');
  assert.ok(parseInt(s.facts[0].v, 10) <= 2);
  assert.equal(s.lines.length, 2);
  assert.ok(Math.hypot(s.lines[1].x2 - 1150, s.lines[1].y2 - 700) < 2);
  // somebody stands in the way of that line
  const b = pool(table, { items: [ball('cue', [1540, 770]), ball('3 solid', [2040, 1020]), ball('8', [2290, 1145])] });
  assert.notEqual(b.title, '3 solid to the bottom right pocket');
  assert.equal(bestShot([100, 100], [], []), null);
  assert.equal(pool({ corners: '1,2 3,4' }, { items: [] }), null);
});
