// Everything that talks to Claude lives here.
import Anthropic from '@anthropic-ai/sdk';
import { CORE } from './modes.mjs';
import { SIGHT } from './schema.mjs';
import { partial } from './partial.mjs';
import { cost } from './guard.mjs';

export const MODEL = () => process.env.MODEL || 'claude-opus-5-6';
const EFFORT = () => /** @type {'low'|'medium'|'high'} */ (process.env.EFFORT || 'low');
const FAST = 'claude-haiku-5-5';

let shared;
// One client for the whole server: the connection stays open, so the next scan skips the handshake.
const client = () => (shared ??= new Anthropic({ timeout: 25_000, maxRetries: 1 }));

/** @param {Buffer} jpeg */
const picture = (jpeg) => ({ type: /** @type {const} */ ('image'), source: { type: /** @type {const} */ ('base64'), media_type: /** @type {const} */ ('image/jpeg'), data: jpeg.toString('base64') } });

export class Refused extends Error {}
export class Unfinished extends Error {}

/**
 * The main look. Calls onPart many times while the answer is being written, returns the full answer.
 * @param {{mode: any, jpeg: Buffer, size: {w:number,h:number}, note: string, signal?: AbortSignal, onPart?: (r: any) => void}} job
 */
export async function look({ mode, jpeg, size, note, signal, onPart }) {
  const model = MODEL();
  const stream = client().beta.messages.stream({
    model,
    max_tokens: 4000,
    // The rules never change, so they are cached. Everything that changes comes after them.
    system: [
      { type: 'text', text: CORE },
      { type: 'text', text: mode.prompt, cache_control: { type: 'ephemeral' } },
    ],
    messages: [{ role: 'user', content: [picture(jpeg), { type: 'text', text: `The picture is ${size.w} x ${size.h} pixels.\n${note}` }] }],
    output_config: { effort: EFFORT(), format: { type: 'json_schema', schema: SIGHT } },
    // When a safety check stops Opus on a harmless picture, the API lets another Claude finish the job.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
  }, { signal });

  let text = '', shown = '';
  stream.on('text', (delta) => {
    text += delta;
    if (!onPart) return;
    const p = partial(text), key = p && JSON.stringify(p);
    if (key && key !== shown) { shown = key; onPart(p); }
  });
  const end = await stream.finalMessage();
  if (end.stop_reason === 'refusal') throw new Refused('Claude declined this picture');
  if (end.stop_reason !== 'end_turn') throw new Unfinished(`Stopped early: ${end.stop_reason}`);
  return { raw: JSON.parse(text), usd: cost(model, end.usage), model: end.model, usage: end.usage };
}

/**
 * The fast lane: Haiku says the name in a few words while Opus is still looking.
 * @param {{jpeg: Buffer, lang: string, signal?: AbortSignal}} job
 */
export async function glance({ jpeg, lang, signal }) {
  const r = await client().messages.create({
    model: FAST,
    max_tokens: 60,
    thinking: { type: 'disabled' },
    output_config: { effort: 'low' },
    system: `Name the main thing in the picture in 1 to 5 words, in ${lang}. Only the name. If you are not sure of the exact model, give the broader name. If nothing is recognisable, answer with a single dash.`,
    messages: [{ role: 'user', content: [picture(jpeg)] }],
  }, { signal });
  const name = r.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim().replace(/[.\n].*$/s, '');
  return { name: r.stop_reason === 'end_turn' && name.length > 1 ? name.slice(0, 48) : '', usd: cost(FAST, r.usage) };
}

/**
 * The slow, thorough look: Claude searches the web for real sold prices. Runs only when somebody taps "Check prices".
 * @param {{mode: any, jpeg: Buffer, title: string, lang: string, signal?: AbortSignal, onText: (t: string) => void}} job
 */
export async function dig({ mode, jpeg, title, lang, signal, onText }) {
  const model = MODEL();
  /** @type {import('@anthropic-ai/sdk/resources/beta/messages/messages').BetaMessageParam[]} */
  const messages = [{
    role: 'user',
    content: [picture(jpeg), { type: 'text', text: `The camera app thinks this is: ${title || 'unknown'}. Mode: ${mode.name}.
Find what this exact thing really sells for. Search for sold or completed listings first, asking prices second.
Answer in ${lang}, in at most 6 short lines of plain text: the exact version, the range it sold for with the dates, what copies in this condition bring, where it sells best, what would change the price. Say so when you only found asking prices or a different version.` }],
  }];
  let usd = 0;
  for (let turn = 0; turn < 3; turn++) {
    const stream = client().beta.messages.stream({
      model, max_tokens: 6000, messages,
      output_config: { effort: 'low' },
      tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 4 }],
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    }, { signal, timeout: 90_000 });
    stream.on('text', onText);
    const end = await stream.finalMessage();
    usd += cost(model, end.usage) + (end.usage.server_tool_use?.web_search_requests || 0) * 0.01;
    if (end.stop_reason === 'refusal') throw new Refused('Claude declined this picture');
    if (end.stop_reason !== 'pause_turn') return { usd };
    messages.push({ role: 'assistant', content: end.content });
  }
  return { usd };
}
