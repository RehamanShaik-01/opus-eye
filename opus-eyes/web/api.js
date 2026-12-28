// Talks to our own server. The answer arrives in pieces, every piece is drawn right away.
export async function stream(path, { params, jpeg, token, signal }, on) {
  const r = await fetch(`${path}?${new URLSearchParams(params)}`, { method: 'POST', body: jpeg, signal, headers: { 'content-type': 'image/jpeg', ...(token ? { 'x-eyes-token': token } : {}) } });
  if (!r.ok) { const e = await r.json().catch(() => ({})); throw Object.assign(new Error(e.message || `Server said ${r.status}`), { code: e.error || r.status }); }
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '', finished = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    rest += value;
    const parts = rest.split('\n\n'); rest = parts.pop();
    for (const p of parts) {
      const name = /^event: (.*)$/m.exec(p)?.[1], data = /^data: (.*)$/m.exec(p)?.[1];
      if (!name || !data) continue;
      const d = JSON.parse(data);
      if (name === 'fail') throw Object.assign(new Error(d.message), { code: d.code });
      if (name === 'done') finished = true;
      on(name, d);
    }
  }
  if (!finished) throw Object.assign(new Error('The connection was cut. Scan again'), { code: 'cut' });
}
export async function modes(token) {
  const r = await fetch('/api/modes', { headers: token ? { 'x-eyes-token': token } : {} });
  if (r.status === 401) throw Object.assign(new Error('Type the app password in the settings'), { code: 'token' });
  if (!r.ok) throw new Error('The server does not answer');
  return r.json();
}
