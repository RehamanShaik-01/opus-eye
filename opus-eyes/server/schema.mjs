// One answer shape for every mode. One shape = one compiled schema = no extra wait when you switch modes.
// The order matters: Claude writes the fields top to bottom, so the name reaches the screen first.
const text = (description) => ({ type: 'string', description });
const int = { type: 'integer' };
const object = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });

export const TONES = ['good', 'ok', 'bad', 'info'];

export const SIGHT = object({
  title: text('What it is, 1 to 6 words, the most specific name the picture supports'),
  sure: { type: 'integer', description: '0 to 100' },
  line: text('One short line under the name'),
  facts: { type: 'array', items: object({ k: text('Fact name'), v: text('Fact value with its unit') }) },
  items: {
    type: 'array',
    description: 'Things found inside the picture, only when the mode asks for them',
    items: object({ label: text('Short label'), note: text('Extra words or empty'), tone: { type: 'string', enum: TONES }, x1: int, y1: int, x2: int, y2: int }),
  },
  next: text('The one thing to do now, or empty'),
  alert: text('A real risk or doubt, or empty'),
  data: { type: 'array', description: 'key=value lines for the calculator, only when the mode asks', items: { type: 'string' } },
});

export const EMPTY = { title: '', sure: 0, line: '', facts: [], items: [], next: '', alert: '', data: [] };

const str = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const num = (v, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : lo);

// The schema fixes the shape, this fixes the sizes: long lines are cut and boxes stay inside the picture.
export function clean(raw, size) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
  return {
    title: str(r.title, 60),
    sure: num(r.sure, 0, 100),
    line: str(r.line, 110),
    facts: list(r.facts, 6).map((f) => ({ k: str(f?.k, 24), v: str(f?.v, 48) })).filter((f) => f.k && f.v),
    items: list(r.items, 24)
      .map((i) => ({
        label: str(i?.label, 48), note: str(i?.note, 90), tone: TONES.includes(i?.tone) ? i.tone : 'info',
        x1: num(Math.min(i?.x1, i?.x2), 0, size.w), y1: num(Math.min(i?.y1, i?.y2), 0, size.h),
        x2: num(Math.max(i?.x1, i?.x2), 0, size.w), y2: num(Math.max(i?.y1, i?.y2), 0, size.h),
      }))
      .filter((i) => i.label && i.x2 > i.x1 && i.y2 > i.y1),
    next: str(r.next, 160),
    alert: str(r.alert, 160),
    data: list(r.data, 40).map((d) => str(d, 400)).filter(Boolean),
  };
}
