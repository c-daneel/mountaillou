/**
 * Generates crisp illustrated 64x64 PNG icons into textures/items/<id>.png
 * for all 55 new modular armor pieces (head, torso, cloak, gloves, legs, boots)
 * across all 11 armor sets while preserving the 11 original bespoke PNG icons.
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
  const rgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  const shade = (hex, k) => {
    const [r, g, b] = rgb(hex);
    return (Math.min(255, Math.max(0, Math.round(r * k))) << 16) |
      (Math.min(255, Math.max(0, Math.round(g * k))) << 8) |
      Math.min(255, Math.max(0, Math.round(b * k)));
  };
  const blend = (x, y, r, g, b, a = 255) => {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || ix >= w || iy < 0 || iy >= h) return;
    const o = (iy * w + ix) * 4, fa = a / 255;
    data[o] = Math.round(data[o] * (1 - fa) + r * fa);
    data[o + 1] = Math.round(data[o + 1] * (1 - fa) + g * fa);
    data[o + 2] = Math.round(data[o + 2] * (1 - fa) + b * fa);
    data[o + 3] = Math.min(255, Math.round(data[o + 3] + a * (1 - data[o + 3] / 255)));
  };
  const bg = (c0, c1) => {
    const [r0, g0, b0] = rgb(c0), [r1, g1, b1] = rgb(c1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const d = Math.min(1, Math.hypot((x - 32) / 36, (y - 32) / 36));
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
  const ell = (cx, cy, rx, ry, hex, a = 255) => {
    const [r, g, b] = rgb(hex);
    for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++)
      for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
        const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
        if (d <= 1) blend(x, y, r, g, b, d > 0.88 ? Math.round(a * ((1 - d) / 0.12)) : a);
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
  const poly = (pts, hex, a = 255) => {
    const [r, g, b] = rgb(hex);
    let minY = h, maxY = 0, minX = w, maxX = 0;
    for (const [px, py] of pts) { minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py); }
    for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(h - 1, Math.ceil(maxY)); y++) {
      for (let x = Math.max(0, Math.floor(minX)); x <= Math.min(w - 1, Math.ceil(maxX)); x++) {
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [xi, yi] = pts[i], [xj, yj] = pts[j];
          if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi)) inside = !inside;
        }
        if (inside) blend(x, y, r, g, b, a);
      }
    }
  };
  return { data, shade, bg, circle, ell, rect, line, poly };
}

const SETS = {
  fluted:       { bg0: 0x262c38, bg1: 0x11141c, main: 0xb4c2d6, trim: 0xdba938, accent: 0xb02428, head: 'armet',   legs: 'plate',   boots: 'sabaton', gloves: 'plate',   cloak: 'mantle',  torso: 'plate' },
  indigo:       { bg0: 0x1c223c, bg1: 0x0d1020, main: 0x2d4388, trim: 0xd4a442, accent: 0x6b2840, head: 'hood',    legs: 'hose',    boots: 'boot',    gloves: 'cuff',    cloak: 'hooded',  torso: 'robe' },
  wolf:         { bg0: 0x232d22, bg1: 0x111711, main: 0x3b5c37, trim: 0xa29684, accent: 0x6e4a2b, head: 'hood',    legs: 'leather', boots: 'riding',  gloves: 'bracer',  cloak: 'fur',     torso: 'jerkin' },
  abbey:        { bg0: 0x26222c, bg1: 0x121018, main: 0x3a3444, trim: 0xe0d2a8, accent: 0xd4a638, head: 'hood',    legs: 'hose',    boots: 'boot',    gloves: 'cuff',    cloak: 'scapular',torso: 'robe' },
  shadow:       { bg0: 0x20212b, bg1: 0x0e0f15, main: 0x2e313e, trim: 0xa82e3b, accent: 0x1e1d24, head: 'hood',    legs: 'leather', boots: 'boot',    gloves: 'bracer',  cloak: 'oil',     torso: 'jerkin' },
  valfoix:      { bg0: 0x331d21, bg1: 0x160c0f, main: 0x8e272f, trim: 0xd4a43a, accent: 0xb0bac8, head: 'barbute', legs: 'plate',   boots: 'boot',    gloves: 'bracer',  cloak: 'mantle',  torso: 'brig' },
  silverweave:  { bg0: 0x1d2b44, bg1: 0x0c1322, main: 0x38569c, trim: 0xdbe6f6, accent: 0x38bdf8, head: 'circlet', legs: 'hose',    boots: 'boot',    gloves: 'cuff',    cloak: 'silk',    torso: 'robe' },
  bearhide:     { bg0: 0x2f231a, bg1: 0x15100c, main: 0x61402a, trim: 0xb59572, accent: 0x3e2a1d, head: 'furhood', legs: 'leather', boots: 'riding',  gloves: 'bracer',  cloak: 'fur',     torso: 'gamb' },
  sentinel:     { bg0: 0x352a1b, bg1: 0x16120c, main: 0xc8d2e2, trim: 0xf0be3c, accent: 0xb52028, head: 'winged',  legs: 'plate',   boots: 'sabaton', gloves: 'plate',   cloak: 'noble',   torso: 'plate' },
  yellow_cross: { bg0: 0x2d271c, bg1: 0x14120d, main: 0x4c4238, trim: 0xf2c828, accent: 0x6c5e4e, head: 'hood',    legs: 'hose',    boots: 'shoe',    gloves: 'cuff',    cloak: 'cross',   torso: 'crossrobe' },
  shepherd:     { bg0: 0x2e2a23, bg1: 0x151310, main: 0xd4ccb8, trim: 0x8f6b46, accent: 0x5c4734, head: 'beret',   legs: 'leather', boots: 'riding',  gloves: 'mitten',  cloak: 'wool',    torso: 'gamb' },
};

const PIECE_IDS = {
  fluted:       { head: 'arm_fluted_helm',       torso: 'arm_fluted_cuirass',    cloak: 'arm_fluted_cloak',       gloves: 'arm_fluted_gloves',       legs: 'arm_fluted_legs',       boots: 'arm_fluted_boots' },
  indigo:       { head: 'arm_indigo_hood',       torso: 'arm_indigo_robe',       cloak: 'arm_indigo_mantle',      gloves: 'arm_indigo_gloves',       legs: 'arm_indigo_legs',       boots: 'arm_indigo_boots' },
  wolf:         { head: 'arm_wolf_hood',         torso: 'arm_wolf_fur_jerkin',   cloak: 'arm_wolf_cloak',         gloves: 'arm_wolf_gloves',         legs: 'arm_wolf_legs',         boots: 'arm_wolf_boots' },
  abbey:        { head: 'arm_abbey_hood',        torso: 'arm_abbey_vestments',   cloak: 'arm_abbey_cloak',        gloves: 'arm_abbey_gloves',        legs: 'arm_abbey_legs',        boots: 'arm_abbey_boots' },
  shadow:       { head: 'arm_shadow_hood',       torso: 'arm_shadow_leathers',   cloak: 'arm_shadow_cloak',       gloves: 'arm_shadow_gloves',       legs: 'arm_shadow_legs',       boots: 'arm_shadow_boots' },
  valfoix:      { head: 'arm_valfoix_helm',      torso: 'arm_valfoix_brigandine',cloak: 'arm_valfoix_cloak',      gloves: 'arm_valfoix_gloves',      legs: 'arm_valfoix_legs',      boots: 'arm_valfoix_boots' },
  silverweave:  { head: 'arm_silverweave_head',  torso: 'arm_silverweave_robe',  cloak: 'arm_silverweave_cloak',  gloves: 'arm_silverweave_gloves',  legs: 'arm_silverweave_legs',  boots: 'arm_silverweave_boots' },
  bearhide:     { head: 'arm_bearhide_hood',     torso: 'arm_bearhide_hauberk',  cloak: 'arm_bearhide_cloak',     gloves: 'arm_bearhide_gloves',     legs: 'arm_bearhide_legs',     boots: 'arm_bearhide_boots' },
  sentinel:     { head: 'arm_sentinel_helm',     torso: 'arm_sentinel_plate',    cloak: 'arm_sentinel_cloak',     gloves: 'arm_sentinel_gloves',     legs: 'arm_sentinel_legs',     boots: 'arm_sentinel_boots' },
  yellow_cross: { head: 'arm_yellow_cross_hood', torso: 'arm_yellow_cross_robe', cloak: 'arm_yellow_cross_mantle',gloves: 'arm_yellow_cross_gloves', legs: 'arm_yellow_cross_legs', boots: 'arm_yellow_cross_boots' },
  shepherd:     { head: 'arm_shepherd_hood',     torso: 'arm_shepherd_wool_mail',cloak: 'arm_shepherd_wool_cloak',gloves: 'arm_shepherd_gloves',     legs: 'arm_shepherd_legs',     boots: 'arm_shepherd_boots' },
};

function drawHead(c, s) {
  c.bg(s.bg0, s.bg1);
  if (s.head === 'armet' || s.head === 'winged') {
    if (s.head === 'winged') {
      c.poly([[18, 28], [8, 12], [18, 18], [22, 24]], s.trim);
      c.poly([[46, 28], [56, 12], [46, 18], [42, 24]], s.trim);
      c.line(32, 9, 32, 20, 6, s.accent);
    }
    c.ell(32, 30, 16, 17, s.main);
    c.ell(28, 24, 9, 8, c.shade(s.main, 1.18), 160);
    c.poly([[17, 30], [47, 30], [44, 46], [32, 51], [20, 46]], c.shade(s.main, 0.88));
    c.rect(20, 29, 24, 4, 0x10131a);
    c.line(18, 28, 46, 28, 2.5, s.trim);
    c.line(22, 47, 42, 47, 3, s.trim);
    c.rect(31, 14, 2.5, 36, s.trim, 190);
  } else if (s.head === 'barbute') {
    c.ell(32, 29, 16, 16, s.accent);
    c.poly([[16, 30], [48, 30], [46, 50], [38, 50], [36, 34], [28, 34], [26, 50], [18, 50]], c.shade(s.accent, 0.9));
    c.rect(29, 33, 6, 17, 0x12141a);
    c.line(18, 25, 46, 25, 2.5, s.trim);
    c.circle(32, 16, 3, s.trim);
  } else if (s.head === 'circlet') {
    c.ell(32, 36, 19, 11, s.trim);
    c.ell(32, 37, 15, 8, s.bg0);
    c.poly([[32, 14], [38, 28], [32, 33], [26, 28]], s.trim);
    c.poly([[32, 19], [36, 27], [32, 32], [28, 27]], s.accent);
    c.circle(31, 24, 2, 0xffffff, 220);
  } else if (s.head === 'beret') {
    c.ell(32, 30, 21, 12, s.main);
    c.ell(28, 27, 13, 6, c.shade(s.main, 1.15), 180);
    c.ell(32, 38, 16, 5, s.trim);
    c.circle(32, 18, 3, s.accent);
  } else {
    c.poly([[32, 12], [48, 24], [50, 48], [32, 54], [14, 48], [16, 24]], s.main);
    c.ell(32, 31, 11, 13, 0x121018);
    c.poly([[16, 44], [48, 44], [52, 54], [12, 54]], c.shade(s.main, 0.85));
    c.line(21, 21, 20, 42, 2.5, s.trim);
    c.line(43, 21, 44, 42, 2.5, s.trim);
    if (s.head === 'furhood') { for (const [x, y] of [[20, 24], [24, 19], [32, 17], [40, 19], [44, 24], [20, 38], [44, 38]]) c.circle(x, y, 4.5, s.trim); }
  }
}

function drawTorso(c, s) {
  c.bg(s.bg0, s.bg1);
  if (s.torso === 'robe' || s.torso === 'crossrobe') {
    c.poly([[22, 14], [42, 14], [52, 26], [46, 32], [42, 25], [47, 54], [17, 54], [22, 25], [18, 32], [12, 26]], s.main);
    c.rect(29, 16, 6, 38, s.trim);
    c.rect(19, 34, 26, 4, s.accent);
    c.circle(32, 36, 3, s.trim);
    if (s.torso === 'crossrobe') { c.rect(22, 23, 20, 4.5, s.trim); c.rect(24, 32, 16, 4.5, s.trim); }
  } else {
    c.poly([[20, 14], [44, 14], [50, 25], [45, 52], [19, 52], [14, 25]], s.main);
    for (let y = 20; y <= 46; y += 6) c.line(20, y, 44, y, 1.5, c.shade(s.main, 0.78), 160);
    c.line(22, 16, 42, 40, 4, s.accent);
    c.rect(18, 36, 28, 4.5, s.trim);
    c.rect(29, 35, 6, 6, 0xe8bc40);
  }
}

function drawCloak(c, s) {
  c.bg(s.bg0, s.bg1);
  c.poly([[22, 16], [42, 16], [52, 52], [32, 56], [12, 52]], s.main);
  c.poly([[25, 18], [39, 18], [46, 51], [18, 51]], c.shade(s.main, 0.86));
  c.line(15, 51, 32, 55, 3, s.trim); c.line(32, 55, 49, 51, 3, s.trim);
  if (s.cloak === 'fur') { for (const x of [20, 26, 32, 38, 44]) c.circle(x, 18, 5.5, s.trim); }
  else { c.ell(32, 17, 13, 6, c.shade(s.main, 1.15)); }
  c.circle(26, 21, 3.2, s.trim); c.circle(38, 21, 3.2, s.trim); c.line(26, 21, 38, 21, 2.5, s.trim);
}

function drawGloves(c, s) {
  c.bg(s.bg0, s.bg1);
  for (const [ox, flip] of [[22, -1], [42, 1]]) {
    c.poly([[ox - 6, 48], [ox + 6, 48], [ox + 8, 28], [ox - 8, 28]], s.main);
    c.ell(ox, 23, 7, 8, s.gloves === 'cuff' ? s.trim : s.main);
    c.circle(ox + flip * 7, 26, 4, s.gloves === 'cuff' ? s.trim : c.shade(s.main, 0.92));
    c.rect(ox - 8, 36, 16, 4, s.trim);
    if (s.gloves === 'plate') { c.line(ox - 6, 22, ox + 6, 22, 2.5, s.trim); c.line(ox - 6, 44, ox + 6, 44, 2, s.trim); }
  }
}

function drawLegs(c, s) {
  c.bg(s.bg0, s.bg1);
  const col = s.legs === 'plate' ? (s.main === 0x8e272f ? s.accent : s.main) : s.main;
  c.rect(18, 12, 28, 11, c.shade(col, 0.92));
  c.poly([[18, 21], [30, 21], [28, 53], [19, 53]], col);
  c.poly([[34, 21], [46, 21], [45, 53], [36, 53]], col);
  c.rect(18, 12, 28, 4, s.trim);
  if (s.legs === 'plate') {
    c.ell(24, 34, 6.5, 5, c.shade(col, 1.18)); c.ell(40, 34, 6.5, 5, c.shade(col, 1.18));
    c.line(19, 34, 29, 34, 2, s.trim); c.line(35, 34, 45, 34, 2, s.trim);
  } else {
    c.rect(19, 33, 10, 3.5, s.trim); c.rect(35, 33, 10, 3.5, s.trim);
  }
}

function drawBoots(c, s) {
  c.bg(s.bg0, s.bg1);
  const col = s.boots === 'sabaton' ? s.main : (s.boots === 'riding' ? s.accent : c.shade(s.main, 0.78));
  for (const [bx, dir] of [[22, -1], [40, 1]]) {
    const topY = s.boots === 'shoe' ? 34 : s.boots === 'riding' ? 14 : 20;
    c.rect(bx - 6, topY, 12, 46 - topY, col);
    c.ell(bx + dir * 5, 46, 9, 5.5, col);
    c.rect(bx - 7, 49, 18, 4, 0x161210);
    c.rect(bx - 7, topY, 14, 5, s.trim);
    if (s.boots === 'sabaton') { c.line(bx - 4, 43, bx + dir * 10, 45, 2, s.trim); c.line(bx - 5, 33, bx + 5, 33, 2, s.trim); }
  }
}

const DRAW_FN = { head: drawHead, torso: drawTorso, cloak: drawCloak, gloves: drawGloves, legs: drawLegs, boots: drawBoots };
let written = 0, kept = 0;
for (const [setId, pieces] of Object.entries(PIECE_IDS)) {
  const style = SETS[setId];
  for (const [slot, itemId] of Object.entries(pieces)) {
    const dest = path.join(OUT_DIR, `${itemId}.png`);
    if (fs.existsSync(dest)) { kept++; continue; }
    const c = makeCanvas(64, 64);
    DRAW_FN[slot](c, style);
    fs.writeFileSync(dest, encodePng(64, 64, c.data));
    written++;
  }
}
console.log(`[MODULAR_ICONS] Generated ${written} new PNG icons (preserved ${kept} existing icons) in textures/items/`);
