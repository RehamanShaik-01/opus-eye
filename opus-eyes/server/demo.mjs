// Demo answers, so you can see the whole app work before you have an API key.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const f = (o) => Object.entries(o).map(([k, v]) => ({ k, v }));
const base = { title: '', sure: 90, line: '', facts: [], items: [], next: '', alert: '', data: [] };

const ANSWERS = {
  cars: () => ({ ...base, title: 'Demo: BMW M5 (F90)', sure: 94, line: '4.4 V8 twin turbo, all wheel drive', facts: f({ Power: '600 hp', '0-100 km/h': '3.4 s', 'Top speed': '305 km/h', Years: '2018 to 2023', 'Used price': '$55k to $95k' }) }),
  menu: (s) => ({ ...base, title: 'Demo: take the grilled fish', line: 'Local, fresh and the kitchen is known for it', items: [0, 1, 2].map((i) => ({ label: ['Grilled sea bass', 'Spicy noodle soup', 'Garlic rice'][i], note: ['lemon, herbs, 18', 'very hot, 11', 'simple side, 5'][i], tone: ['good', 'bad', 'info'][i], x1: s.w * 0.12, x2: s.w * 0.7, y1: s.h * (0.2 + i * 0.2), y2: s.h * (0.27 + i * 0.2) })), facts: f({ Language: 'demo', 'Usual price': '11 to 18' }) }),
  poker: () => ({ ...base, title: 'Demo hand', data: ['hand=As Kd', 'board=Qs Js 2h', 'players=2'] }),
  blackjack: () => ({ ...base, title: 'Demo hand', data: ['hand=T 6', 'dealer=T'] }),
  roulette: () => ({ ...base, title: 'Demo board', data: ['wheel=european', 'spins=17,4,32,17,0,26,8,11,30,4,17,9'] }),
  pool: (s) => ({ ...base, title: 'Demo table', data: [`corners=${[[0.25, 0.3], [0.75, 0.3], [0.95, 0.8], [0.05, 0.8]].map(([x, y]) => `${Math.round(x * s.w)},${Math.round(y * s.h)}`).join(' ')}`, 'long=12', 'aim=any'],
    items: [['cue', 0.45, 0.68], ['3 solid', 0.66, 0.45], ['stripe', 0.35, 0.42]].map(([label, x, y]) => ({ label, note: '', tone: 'info', x1: (x - 0.02) * s.w, x2: (x + 0.02) * s.w, y1: y * s.h - 0.02 * s.w, y2: y * s.h + 0.02 * s.w })) }),
};

export async function demo({ mode, size, onPart }) {
  const full = (ANSWERS[mode.id] || (() => ({ ...base, title: `Demo: ${mode.name}`, line: mode.about, facts: f({ Status: 'the app works', 'Next step': 'add your API key' }) })))(size);
  await wait(350); onPart?.({ title: full.title });
  await wait(250); onPart?.({ ...full, facts: full.facts.slice(0, 2), items: [] });
  await wait(300);
  return { raw: full, usd: 0, model: 'demo', usage: null };
}
