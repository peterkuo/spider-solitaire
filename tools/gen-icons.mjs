import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
}

function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), input, u32(crc32(input))]);
}

function roundedRect(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - (hw - r);
  const dy = Math.abs(py - cy) - (hh - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function inSpade(x, y) {
  const sy = -y;
  const lx = x + 0.2, rx = x - 0.2, hy = sy + 0.1;
  const left = Math.hypot(lx, hy) < 0.24;
  const right = Math.hypot(rx, hy) < 0.24;
  const tip = sy > -0.02 && sy < 0.48 && Math.abs(x) < (0.48 - sy) * 0.9;
  const stem = sy < -0.14 && sy > -0.44 && Math.abs(x) < 0.08 + (-0.14 - sy) * 0.35;
  return left || right || tip || stem;
}

function renderPNG(size) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const bg = [0x2c, 0x4e, 0x41];
  const bgDark = [0x1b, 0x32, 0x29];
  const ivory = [0xfb, 0xf9, 0xf4];
  const border = [0xc5, 0xbc, 0xa8];
  const ink = [0x22, 0x20, 0x1d];
  const gold = [0xd8, 0xb8, 0x62];
  const slotLine = [0x88, 0xa8, 0x99];

  const ss = 2;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let rAcc = 0, gAcc = 0, bAcc = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / size;
          const v = (y + (sy + 0.5) / ss) / size;
          const rad = Math.hypot(u - 0.5, v - 0.5);
          const t = Math.min(1, rad / 0.72);
          let col = [
            bg[0] + (bgDark[0] - bg[0]) * t * 0.65,
            bg[1] + (bgDark[1] - bg[1]) * t * 0.65,
            bg[2] + (bgDark[2] - bg[2]) * t * 0.65
          ];

          // Top completed-suit indicator bars (symbolizing 8 K->A sets)
          for (let i = 0; i < 8; i++) {
            const cx = 0.145 + i * 0.101;
            const d = roundedRect(u, v, cx, 0.16, 0.036, 0.055, 0.012);
            if (d < 0) col = i < 5 ? gold : slotLine;
          }

          // Three cascading spade cards symbolizing same-suit Spider sequence
          const cards = [
            { cx: 0.36, cy: 0.48, tone: ivory },
            { cx: 0.50, cy: 0.58, tone: ivory },
            { cx: 0.64, cy: 0.68, tone: ivory }
          ];
          for (let i = 0; i < cards.length; i++) {
            const card = cards[i];
            const dSh = roundedRect(u - 0.014, v - 0.016, card.cx, card.cy, 0.165, 0.215, 0.032);
            if (dSh < 0 && roundedRect(u, v, card.cx, card.cy, 0.165, 0.215, 0.032) >= 0) {
              col = [col[0] * 0.55, col[1] * 0.55, col[2] * 0.55];
            }
            const d = roundedRect(u, v, card.cx, card.cy, 0.165, 0.215, 0.032);
            if (d < 0) {
              col = d > -0.012 ? (i === 2 ? gold : border) : card.tone;
              const sxp = (u - card.cx) / 0.18;
              const syp = (v - (card.cy + 0.02)) / 0.18;
              if (inSpade(sxp, syp)) col = ink;
              const cp = Math.hypot(u - (card.cx - 0.095), v - (card.cy - 0.13));
              if (cp < 0.026) col = ink;
            }
          }

          rAcc += col[0]; gAcc += col[1]; bAcc += col[2];
        }
      }
      const off = y * (size * 3 + 1) + 1 + x * 3;
      raw[off] = Math.round(rAcc / (ss * ss));
      raw[off + 1] = Math.round(gAcc / (ss * ss));
      raw[off + 2] = Math.round(bAcc / (ss * ss));
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(size), u32(size), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  writeFileSync(`icons/app-${n}.png`, renderPNG(n));
}
console.log('Generated spider-solitaire icons: 180, 192, 512');
