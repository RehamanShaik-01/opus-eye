// The size is read from the JPEG itself. Claude answers in pixels of the picture it got,
// so a wrong size here would move every box on the screen.
export function jpegSize(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
    if (m === 0xda || m === 0xd9) return null;
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

// Claude pays for a picture in squares of 28 x 28 pixels
export const imageTokens = (w, h) => Math.ceil(w / 28) * Math.ceil(h / 28);
