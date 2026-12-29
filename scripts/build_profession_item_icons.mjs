/**
 * Generates crisp illustrated 64×64 PNG icons into `textures/items/<id>.png`
 * for all new Pyrenean Professions materials, meals, and crafted gear items.
 * Zero external deps (uses Node built-in zlib for pure PNG encoding).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve('D:/Montaillou/textures/items');
fs.mkdirSync(OUT_DIR, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function makeCanvas(w = 64, h = 64) {
  const data = Buffer.alloc(w * h * 4);
  const blend = (x, y, r, g, b, a = 255) => {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || ix >= w || iy < 0 || iy >= h) return;
    const o = (iy * w + ix) * 4, fa = a / 255;
    data[o] = Math.round(data[o] * (1 - fa) + r * fa);
    data[o + 1] = Math.round(data[o + 1] * (1 - fa) + g * fa);
    data[o + 2] = Math.round(data[o + 2] * (1 - fa) + b * fa);
    data[o + 3] = Math.min(255, Math.round(data[o + 3] + a * (1 - data[o + 3] / 255)));
  };
  const rgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  const bg = (c0, c1) => {
    const [r0, g0, b0] = rgb(c0), [r1, g1, b1] = rgb(c1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const d = Math.min(1, Math.hypot((x - 32) / 34, (y - 32) / 34));
      blend(x, y, r0 + (r1 - r0) * d, g0 + (g1 - g0) * d, b0 + (b1 - b0) * d, 255);
    }
  };
  const circle = (cx, cy, rad, hex, a = 255) => {
    const [r, g, b] = rgb(hex);
    for (let y = Math.floor(cy - rad - 1); y <= Math.ceil(cy + rad + 1); y++)
      for (let x = Math.floor(cx - rad - 1); x <= Math.ceil(cx + rad + 1); x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= rad) blend(x, y, r, g, b, d > rad - 1 ? Math.round(a * (rad - d + 1)) : a);
      }
  };
  const rect = (x0, y0, rw, rh, hex, a = 255) => {
    const [r, g, b] = rgb(hex);
    for (let y = Math.floor(y0); y < Math.ceil(y0 + rh); y++)
      for (let x = Math.floor(x0); x < Math.ceil(x0 + rw); x++) blend(x, y, r, g, b, a);
  };
  const line = (x0, y0, x1, y1, thick, hex, a = 255) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    for (let i = 0; i <= steps; i++) circle(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, thick * 0.5, hex, a);
  };
  return { data, bg, circle, rect, line };
}

const ICONS = {
  mat_mountain_rue(c) {
    c.bg(0x203227, 0x0f1a14);
    c.line(32, 54, 32, 16, 3.5, 0x4b7a3f);
    for (const [x, y] of [[24, 38], [40, 34], [22, 26], [42, 24], [32, 16]]) {
      c.circle(x, y, 6.5, 0x5d964b); c.circle(x - 1, y - 1, 3.5, 0xf2d14b);
    }
  },
  mat_golden_gentian(c) {
    c.bg(0x2a2518, 0x15120c);
    c.line(32, 54, 32, 14, 4, 0x5d823b);
    c.circle(23, 42, 7, 0x4f7432); c.circle(41, 42, 7, 0x4f7432);
    for (const [x, y] of [[26, 22], [38, 22], [32, 14], [24, 30], [40, 30]]) {
      c.circle(x, y, 5.5, 0xf5b922); c.circle(x - 1, y - 1, 2.5, 0xfff099);
    }
  },
  mat_pyrenean_fleece(c) {
    c.bg(0x2b251f, 0x161210);
    for (const [x, y, r] of [[24, 34, 12], [38, 34, 12], [31, 24, 12], [31, 40, 11]]) {
      c.circle(x, y, r, 0xded5c3); c.circle(x - 2, y - 2, r * 0.65, 0xf7f2e8);
    }
    c.line(18, 44, 46, 22, 3, 0xa86c36);
  },
  mat_ewe_tomme(c) {
    c.bg(0x2f2419, 0x17110b);
    c.circle(32, 34, 18, 0xc79238); c.circle(32, 30, 16, 0xf0c965);
    c.line(32, 30, 48, 34, 3, 0x996b24); c.line(32, 30, 36, 48, 3, 0x996b24);
    c.circle(26, 26, 2.5, 0xd8a846); c.circle(36, 23, 2, 0xd8a846);
  },
  mat_raw_venison(c) {
    c.bg(0x2d1a1a, 0x170c0c);
    c.circle(29, 34, 15, 0xa82e2e); c.circle(38, 30, 11, 0xc23c3c);
    c.circle(27, 32, 7, 0xe3786b); c.circle(24, 30, 3.5, 0xf5ebd6);
  },
  mat_ariege_iron_ore(c) {
    c.bg(0x22262e, 0x101318);
    c.circle(28, 36, 15, 0x525864); c.circle(38, 30, 13, 0x676f7d);
    c.circle(26, 30, 6, 0xb87344); c.circle(40, 34, 5, 0xd48e58); c.circle(33, 24, 4, 0xc0cad8);
  },
  con_rue_poultice(c) {
    c.bg(0x1b2e26, 0x0d1813);
    c.circle(32, 36, 15, 0xd8ccb4); c.circle(32, 36, 11, 0x4f9c54);
    c.circle(29, 33, 4.5, 0x8ce07c); c.line(22, 24, 42, 24, 4, 0x946233);
  },
  con_gentian_draught(c) {
    c.bg(0x2b2416, 0x141009);
    c.rect(28, 13, 8, 10, 0x9b7242); c.circle(32, 38, 15, 0xd99b26);
    c.circle(32, 38, 11, 0xfacc15); c.circle(27, 33, 4, 0xfef9c3);
  },
  con_mutton_chestnut_stew(c) {
    c.bg(0x2e1f16, 0x160f0a);
    c.circle(32, 39, 17, 0x5c3b22); c.circle(32, 34, 15, 0x9a4622);
    c.circle(27, 32, 4, 0xd97706); c.circle(37, 35, 4, 0x7c3818); c.circle(33, 29, 3, 0x689f38);
    c.line(24, 18, 26, 11, 2.5, 0xe2e8f0, 150); c.line(36, 16, 38, 10, 2.5, 0xe2e8f0, 150);
  },
  con_trout_herb_broth(c) {
    c.bg(0x182b33, 0x0b151a);
    c.circle(32, 38, 17, 0x52453b); c.circle(32, 33, 14, 0x38a3a5);
    c.circle(28, 32, 4.5, 0xc7e8ca); c.circle(37, 34, 4, 0x94d2bd);
    c.line(26, 17, 27, 10, 2.5, 0xe0f2fe, 160); c.line(36, 16, 37, 9, 2.5, 0xe0f2fe, 160);
  },
  arm_yellow_cross_mantle(c) {
    c.bg(0x2a261c, 0x14120d);
    c.rect(18, 18, 28, 34, 0x4b4237); c.circle(32, 18, 13, 0x5c5144);
    // Iconic Cathar penitent double yellow felt cross
    c.rect(29, 22, 6, 24, 0xfacc15);
    c.rect(22, 27, 20, 4.5, 0xfacc15);
    c.rect(24, 36, 16, 4.5, 0xfacc15);
  },
  arm_shepherd_wool_cloak(c) {
    c.bg(0x262420, 0x13110f);
    c.rect(17, 20, 30, 32, 0x594430);
    for (const x of [22, 29, 36, 42]) c.circle(x, 20, 7, 0xe8dfd0);
    c.line(20, 28, 44, 28, 3.5, 0x8f673e); c.circle(32, 28, 3.5, 0xd4a438);
  },
  wpn_authie_silver_blade(c) {
    c.bg(0x1d2330, 0x0d1017);
    c.line(18, 48, 48, 14, 6, 0xcbd5e1);
    c.line(20, 46, 48, 14, 2.5, 0xf8fafc);
    c.line(16, 38, 28, 50, 4.5, 0xd9a42e);
    c.line(12, 52, 20, 44, 5, 0x6b3e22);
    c.circle(12, 52, 3.5, 0xfacc15);
  },
  ring_good_christian_cord(c) {
    c.bg(0x22202c, 0x100f16);
    for (let a = 0; a < 360; a += 10) {
      const r = (a * Math.PI) / 180;
      c.circle(32 + Math.cos(r) * 14, 34 + Math.sin(r) * 14, 3.6, a % 20 === 0 ? 0xd9a42e : 0xe5dec9);
    }
    c.circle(32, 19, 5, 0x38bdf8); c.circle(31, 18, 2, 0xe0f2fe);
  },
};

for (const [id, draw] of Object.entries(ICONS)) {
  const c = makeCanvas(64, 64);
  draw(c);
  fs.writeFileSync(path.join(OUT_DIR, `${id}.png`), encodePng(64, 64, c.data));
}
console.log(`[ICONS] Wrote ${Object.keys(ICONS).length} PNG icons to textures/items/`);
