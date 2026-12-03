'use strict';

/**
 * Gera icon.png e logo.png do add-on sem dependências externas.
 * Uso: node scripts/make-icons.js
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

// ---------- PNG ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const o = y * (stride + 1);
    raw[o] = 0; // filtro: nenhum
    rgba.copy(raw, o + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

// ---------- desenho ----------

function hex(color) {
  const v = color.replace('#', '');
  return [
    parseInt(v.slice(0, 2), 16),
    parseInt(v.slice(2, 4), 16),
    parseInt(v.slice(4, 6), 16)
  ];
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function blend(buf, i, r, g, b, a) {
  if (a <= 0) return;
  const da = buf[i + 3] / 255;
  const outA = a + da * (1 - a);
  if (outA <= 0) return;
  buf[i] = Math.round((r * a + buf[i] * da * (1 - a)) / outA);
  buf[i + 1] = Math.round((g * a + buf[i + 1] * da * (1 - a)) / outA);
  buf[i + 2] = Math.round((b * a + buf[i + 2] * da * (1 - a)) / outA);
  buf[i + 3] = Math.round(outA * 255);
}

function sdRoundRect(px, py, x, y, w, h, r) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const qx = Math.abs(px - cx) - (w / 2 - r);
  const qy = Math.abs(py - cy) - (h / 2 - r);
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp01((pax * bax + pay * bay) / (bax * bax + bay * bay));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function paintRoundRect(buf, size, x, y, w, h, r, color, alpha = 1) {
  const [cr, cg, cb] = hex(color);
  for (let py = Math.max(0, Math.floor(y) - 2); py < Math.min(size, Math.ceil(y + h) + 2); py += 1) {
    for (let px = Math.max(0, Math.floor(x) - 2); px < Math.min(size, Math.ceil(x + w) + 2); px += 1) {
      const sd = sdRoundRect(px + 0.5, py + 0.5, x, y, w, h, r);
      const a = clamp01(0.5 - sd) * alpha;
      blend(buf, (py * size + px) * 4, cr, cg, cb, a);
    }
  }
}

function paintCapsule(buf, size, ax, ay, bx, by, radius, color, alpha = 1) {
  const [cr, cg, cb] = hex(color);
  const minX = Math.max(0, Math.floor(Math.min(ax, bx) - radius) - 2);
  const maxX = Math.min(size, Math.ceil(Math.max(ax, bx) + radius) + 2);
  const minY = Math.max(0, Math.floor(Math.min(ay, by) - radius) - 2);
  const maxY = Math.min(size, Math.ceil(Math.max(ay, by) + radius) + 2);
  for (let py = minY; py < maxY; py += 1) {
    for (let px = minX; px < maxX; px += 1) {
      const sd = sdSegment(px + 0.5, py + 0.5, ax, ay, bx, by) - radius;
      const a = clamp01(0.5 - sd) * alpha;
      blend(buf, (py * size + px) * 4, cr, cg, cb, a);
    }
  }
}

function paintGradient(buf, size, from, to) {
  const [r1, g1, b1] = hex(from);
  const [r2, g2, b2] = hex(to);
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const t = (px / size + py / size) / 2;
      blend(
        buf,
        (py * size + px) * 4,
        Math.round(r1 + (r2 - r1) * t),
        Math.round(g1 + (g2 - g1) * t),
        Math.round(b1 + (b2 - b1) * t),
        1
      );
    }
  }
}

// ---------- arte ----------

const S = 512;
const LAYOUT = {
  bars: [
    { x: 130, top: 302, width: 52 },
    { x: 230, top: 254, width: 52 },
    { x: 330, top: 206, width: 52 }
  ],
  bottom: 386,
  arrow: [
    [120, 268],
    [210, 206],
    [286, 254],
    [392, 136]
  ],
  barbLeft: [340, 136],
  barbDown: [392, 188]
};

function drawGlyph(buf, barColor, barAlphas, arrowColor) {
  LAYOUT.bars.forEach((bar, idx) => {
    paintCapsule(
      buf,
      S,
      bar.x + bar.width / 2,
      bar.top + bar.width / 2,
      bar.x + bar.width / 2,
      LAYOUT.bottom - bar.width / 2,
      bar.width / 2,
      barColor,
      barAlphas[idx]
    );
  });
  const pts = LAYOUT.arrow;
  for (let i = 0; i < pts.length - 1; i += 1) {
    paintCapsule(buf, S, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 11, arrowColor, 1);
  }
  const tip = pts[pts.length - 1];
  paintCapsule(buf, S, tip[0], tip[1], LAYOUT.barbLeft[0], LAYOUT.barbLeft[1], 11, arrowColor, 1);
  paintCapsule(buf, S, tip[0], tip[1], LAYOUT.barbDown[0], LAYOUT.barbDown[1], 11, arrowColor, 1);
}

function makeIcon() {
  const buf = Buffer.alloc(S * S * 4);
  paintGradient(buf, S, '#6366F1', '#4338CA');
  // recorta cantos arredondados (mantém transparência fora do retângulo)
  const cut = Buffer.alloc(S * S * 4);
  cut.set(buf);
  buf.fill(0);
  const mask = Buffer.alloc(S * S * 4);
  paintRoundRect(mask, S, 8, 8, S - 16, S - 16, 104, '#FFFFFF', 1);
  for (let i = 0; i < buf.length; i += 4) {
    const a = mask[i + 3] / 255;
    buf[i] = cut[i];
    buf[i + 1] = cut[i + 1];
    buf[i + 2] = cut[i + 2];
    buf[i + 3] = Math.round(cut[i + 3] * a);
  }
  drawGlyph(buf, '#FFFFFF', [0.6, 0.8, 1], '#6EE7B7');
  return buf;
}

function makeLogo() {
  const buf = Buffer.alloc(S * S * 4);
  drawGlyph(buf, '#4F46E5', [0.55, 0.78, 1], '#059669');
  return buf;
}

const outDir = path.resolve(__dirname, '..', 'addon');
fs.writeFileSync(path.join(outDir, 'icon.png'), encodePng(S, S, makeIcon()));
fs.writeFileSync(path.join(outDir, 'logo.png'), encodePng(S, S, makeLogo()));
console.log('icon.png e logo.png gerados em', outDir);
