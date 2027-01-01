/**
 * Generates 11 crisp illustrated 64×64 PNG icons into `textures/items/<id>.png`
 * for the new POI materials, consumables, throwable snare, quest seal-ring & Parfait relic ring.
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
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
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
  mat_black_pine_charcoal(c) {
    c.bg(0x281e1a, 0x110c0b);
    c.circle(26, 38, 12, 0x262426); c.circle(39, 36, 11, 0x333033); c.circle(32, 26, 10, 0x1e1d20);
    c.line(22, 34, 30, 42, 2.5, 0xff6b22, 220); c.line(35, 32, 43, 38, 2.2, 0xff9a3c, 220);
    c.circle(29, 36, 3, 0xffd27a, 210);
  },
  mat_aragon_rock_salt(c) {
    c.bg(0x1f2833, 0x10161d);
    c.rect(18, 24, 24, 24, 0xd8dce3); c.rect(22, 18, 22, 22, 0xf2f4f8);
    c.line(18, 24, 42, 24, 2, 0xb2bcc8); c.line(28, 20, 38, 36, 2, 0xffffff, 180);
    c.circle(44, 44, 5, 0xe8edf4); c.circle(16, 44, 4, 0xdce2ec);
  },
  mat_pyrenean_beeswax(c) {
    c.bg(0x322414, 0x171008);
    for (const [x, y] of [[24, 28], [36, 28], [30, 38], [42, 38], [20, 38]]) {
      c.circle(x, y, 7.5, 0xd9921c); c.circle(x, y, 5, 0xf6c343);
    }
    c.circle(32, 48, 4.5, 0xffdf78); c.circle(38, 49, 3, 0xe69f22);
  },
  mat_fadas_spring_moss(c) {
    c.bg(0x142c28, 0x091615);
    c.circle(26, 38, 12, 0x2f7d4e); c.circle(38, 36, 12, 0x45a365); c.circle(32, 28, 11, 0x62c47c);
    for (const [x, y] of [[24, 26], [34, 22], [42, 32], [29, 36]]) c.circle(x, y, 3, 0x9cf7e6, 230);
  },
  con_beeswax_votive(c) {
    c.bg(0x2d2215, 0x140e08);
    c.rect(25, 26, 14, 26, 0xebd18c); c.rect(27, 26, 5, 26, 0xfff0be);
    c.circle(32, 18, 6.5, 0xff9b26, 210); c.circle(32, 17, 3.8, 0xfff2a6);
    c.rect(21, 50, 22, 4, 0x9a773c);
  },
  con_salted_transhumance_ration(c) {
    c.bg(0x2e2119, 0x160f0b);
    c.circle(28, 36, 14, 0x9e3c2c); c.circle(36, 34, 11, 0xb8523d);
    c.rect(18, 42, 28, 9, 0xc99c57);
    for (const [x, y] of [[24, 32], [32, 29], [38, 36], [28, 39]]) c.circle(x, y, 2.2, 0xf4f6f8);
  },
  con_honeyed_hearth_cake(c) {
    c.bg(0x312214, 0x170f08);
    c.circle(32, 37, 17, 0x9d5f26); c.circle(32, 33, 16, 0xd48b35);
    c.circle(32, 29, 13, 0xf6b93b); c.circle(26, 26, 4, 0xffe48a, 210);
    c.line(22, 34, 22, 44, 3, 0xf6b93b); c.line(41, 33, 41, 41, 3, 0xf6b93b);
  },
  con_fadas_dew_draught(c) {
    c.bg(0x13262e, 0x091318);
    c.circle(32, 39, 15, 0x2ec4b6); c.circle(32, 38, 12, 0x6fffe9, 210);
    c.rect(28, 16, 8, 11, 0xc8d8e4); c.rect(27, 12, 10, 5, 0x9e713e);
    c.circle(27, 34, 3.5, 0xffffff, 220);
  },
  thr_poacher_snare(c) {
    c.bg(0x282420, 0x12100e);
    c.circle(32, 34, 17, 0x5c6470); c.circle(32, 34, 12, 0x1e1c1a);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      c.line(32 + Math.cos(a) * 11, 34 + Math.sin(a) * 11, 32 + Math.cos(a) * 16, 34 + Math.sin(a) * 16, 2.5, 0xc6cfd9);
    }
    c.line(14, 50, 26, 42, 3, 0xb88b4a);
  },
  qst_smuggler_seal_ring(c) {
    c.bg(0x1f2630, 0x0e1218);
    c.circle(32, 35, 16, 0xc4cdd8); c.circle(32, 35, 10, 0x181e26);
    c.rect(25, 16, 14, 10, 0xe8eef5); c.circle(32, 21, 3.5, 0x8f2929);
  },
  ring_parfait_consolamentum(c) {
    c.bg(0x24212e, 0x100e18);
    c.circle(32, 35, 16, 0xd4dde8); c.circle(32, 35, 10, 0x1a1724);
    c.circle(32, 18, 7, 0xf7e396); c.circle(32, 18, 4, 0xffffff);
  },
};

for (const [id, fn] of Object.entries(ICONS)) {
  const c = makeCanvas(64, 64);
  fn(c);
  fs.writeFileSync(path.join(OUT_DIR, `${id}.png`), encodePng(64, 64, c.data));
}
console.log(`BUILD_POI_ITEM_ICONS_OK (${Object.keys(ICONS).length} icons)`);
