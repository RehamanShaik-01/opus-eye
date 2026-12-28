// Claude streams JSON a few letters at a time. This reads the unfinished text, so the name shows up
// while the facts are still being written. Returns null until there is something to show.
export function partial(text) {
  const start = text.indexOf('{');
  if (start < 0) return null;
  const s = text.slice(start);
  try { return JSON.parse(s); } catch {}
  const stack = [];
  let inside = false, escaped = false, safe = -1, safeStack = [];
  // "safe" = the last place where the text can be cut and closed without breaking the JSON
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inside) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inside = false;
      continue;
    }
    if (c === '"') inside = true;
    else if (c === '{' || c === '[') { stack.push(c === '{' ? '}' : ']'); if (c === '[') { safe = i + 1; safeStack = [...stack]; } }
    else if (c === '}' || c === ']') { stack.pop(); safe = i + 1; safeStack = [...stack]; }
    else if (c === ',') { safe = i; safeStack = [...stack]; }
  }
  // a string value that is still being written is shown as it grows
  if (inside) {
    let cut = s.length;
    if (escaped) cut -= 1;
    const u = /\\u[0-9a-fA-F]{0,3}$/.exec(s.slice(0, cut));
    if (u) cut = u.index;
    const v = close(s.slice(0, cut) + '"', stack);
    if (v) return v;
  }
  return safe > 0 ? close(s.slice(0, safe), safeStack) : null;
}

function close(s, stack) {
  try { return JSON.parse(s + [...stack].reverse().join('')); } catch { return null; }
}
