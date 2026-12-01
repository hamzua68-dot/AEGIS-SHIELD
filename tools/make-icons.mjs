// Renders the Aegis shield icons (on + off variants) as PNGs with no dependencies.
// Run: node tools/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'extension', 'icons');

const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function inShield(x, y) {
  const top = 0.1 + 0.05 * Math.pow((x - 0.5) / 0.38, 2);
  if (y < top || y > 0.94) return false;
  const hw = y < 0.5 ? 0.38 : 0.38 * Math.sqrt(Math.max(0, 1 - Math.pow((y - 0.5) / 0.44, 2)));
  return Math.abs(x - 0.5) <= hw;
}
function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

function render(size, c1, c2, mark) {
  const buf = Buffer.alloc(size * size * 4);
  const ss = 5;
  const A = hex(c1), B = hex(c2), M = hex(mark);
  const sw = size <= 16 ? 0.1 : 0.08;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
      const u = (x + (sx + 0.5) / ss) / size, v = (y + (sy + 0.5) / ss) / size;
      if (!inShield(u, v)) continue;
      const d = Math.min(distSeg(u, v, 0.32, 0.5, 0.45, 0.63), distSeg(u, v, 0.45, 0.63, 0.69, 0.37));
      let col;
      if (d < sw / 2) col = M;
      else { const t = (v - 0.1) / 0.84; col = A.map((c, i) => c + (B[i] - c) * t); }
      r += col[0]; g += col[1]; b += col[2]; a += 1;
    }
    const n = ss * ss, i = (y * size + x) * 4;
    if (a) { buf[i] = r / a; buf[i + 1] = g / a; buf[i + 2] = b / a; }
    buf[i + 3] = Math.round((a / n) * 255);
  }
  return buf;
}

for (const size of [16, 32, 48, 128]) {
  writeFileSync(join(out, `icon-${size}.png`), png(size, render(size, '#22d3ee', '#2563eb', '#ffffff')));
  writeFileSync(join(out, `icon-off-${size}.png`), png(size, render(size, '#94a3b8', '#475569', '#e2e8f0')));
}
console.log('icons written');
