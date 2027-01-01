/**
 * Montaillou — Artisanal High-Detail POI Builders #1–#8
 */

import * as THREE from 'three';
import {
  PAL, hash, hexToLinRgb, addKarstRock, addCoursedMasonryBox, addRadialArch,
  addSlateGableRoof, addSpokedWheel, addCooperedBarrel, addBurlapSack,
  addFacetedCanopy, addLogPile, addIronLantern, addCandlestick, addSmallWindow,
} from './poi_art_helpers.mjs';

export const POI_BUILDERS_1_8 = {
  // #1. Charcoal-Burner's Smoking Turf Kiln (Carbonièra) — Concept poi_01 + Image 7 fix
  poi_charcoal_kiln(b) {
    // Grounded soot-darkened earthen hearth clearing pad
    b.cylY(1.42, 1.48, 0.0, 0.06, 18, PAL.earthDark, 0, 0);
    b.cylY(1.12, 1.24, 0.04, 0.09, 16, PAL.soot, -0.32, 0.04);

    // Sculpted earth-and-turf Carbonièra dome (Lathe profile + faceted mossy turf cap patches)
    const domePts = [
      [0.94, 0.02], [0.92, 0.24], [0.84, 0.52], [0.70, 0.80],
      [0.48, 1.04], [0.24, 1.20], [0.16, 1.26], [0.13, 1.18], [0.001, 1.14],
    ];
    b.lathe(domePts, 16, PAL.earth, -0.32, 0.0, 0.04, 0, 0, 0, 'matte', 0.96);
    // Faceted mossy turf patches hugging upper mound
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      const rr = 0.50 + (i % 2) * 0.14;
      const py = 0.78 - (i % 2) * 0.18;
      b.ico(0.22, PAL.moss[i % PAL.moss.length], -0.32 + Math.cos(a) * rr, py, 0.04 + Math.sin(a) * rr, 1.15, 0.42, 0.95, 0.3, a, -0.2);
    }
    // Stone-collared smoke flue crown + glowing embers inside
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      addKarstRock(b, { seed: 11 + i, x: -0.32 + Math.cos(a) * 0.20, yBase: 1.15, z: 0.04 + Math.sin(a) * 0.20, w: 0.14, h: 0.12, d: 0.12, rotY: a });
    }
    b.cylY(0.14, 0.15, 1.09, 1.24, 10, PAL.ember, -0.32, 0.04, 'emissive');

    // 5 stone-lined draft vent arches around base glowing with warm amber embers
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.42;
      const vx = -0.32 + Math.cos(a) * 0.90;
      const vz = 0.04 + Math.sin(a) * 0.90;
      const tx = -Math.sin(a), tz = Math.cos(a);
      addKarstRock(b, { seed: 30 + i * 3, x: vx + tx * 0.16, yBase: 0.02, z: vz + tz * 0.16, w: 0.22, h: 0.28, d: 0.22, rotY: a });
      addKarstRock(b, { seed: 31 + i * 3, x: vx - tx * 0.16, yBase: 0.02, z: vz - tz * 0.16, w: 0.22, h: 0.28, d: 0.22, rotY: a });
      addKarstRock(b, { seed: 32 + i * 3, x: vx, yBase: 0.24, z: vz, w: 0.34, h: 0.16, d: 0.24, rotY: a });
      b.ico(0.11, PAL.ember, vx - Math.cos(a) * 0.04, 0.14, vz - Math.sin(a) * 0.04, 1.0, 0.72, 1.0, 0, a, 0, 'emissive');
    }

    // Proper 4-post timber pole wood-shed lean-to (+X/-Z): rafters & bark roof planks sit ON TOP of posts (ZERO posts stabbing through!)
    const sx0 = 0.44, sx1 = 1.18, szF = -0.14, szB = -0.96;
    const hFront = 1.32, hBack = 1.04;
    // 4 grounded corner bark posts terminating strictly BELOW roof deck
    b.cylY(0.055, 0.068, 0.02, hFront + 0.02, 7, PAL.bark[0], sx0, szF);
    b.cylY(0.055, 0.068, 0.02, hFront + 0.02, 7, PAL.bark[0], sx1, szF);
    b.cylY(0.055, 0.068, 0.02, hBack + 0.02, 7, PAL.bark[1], sx0, szB);
    b.cylY(0.055, 0.068, 0.02, hBack + 0.02, 7, PAL.bark[1], sx1, szB);
    // Diagonal side braces & solid grounded slatted rear wood-shed wall (grounds all rafters & stacked cordwood!)
    b.tubeSegment([sx0, 0.78, szB], [sx0, 1.04, szB + 0.26], 0.032, 0.032, 5, PAL.oakDark);
    b.tubeSegment([sx1, 0.78, szB], [sx1, 1.04, szB + 0.26], 0.032, 0.032, 5, PAL.oakDark);
    b.boxY(sx1 - sx0 + 0.04, 0.032, hBack + 0.04, 0.05, PAL.oakDark, (sx0 + sx1) * 0.5, szB);
    // Grounded stacked-cordwood cradle sleeper beams under shed (strictly inside log ends -> 0 Z-fighting!)
    b.boxY(sx1 - sx0 - 0.10, 0.032, 0.42, 0.34, PAL.oakDark, (sx0 + sx1) * 0.5, (szF + szB) * 0.5 - 0.06);
    // Front & rear oak purlin beams resting ON TOP of posts
    const shedX = (sx0 + sx1) * 0.5;
    const shedW = sx1 - sx0 + 0.24;
    b.cyl(0.048, 0.048, shedW, 7, PAL.oakDark, shedX, hFront + 0.035, szF, 0, 0, Math.PI * 0.5);
    b.cyl(0.048, 0.048, shedW, 7, PAL.oakDark, shedX, hBack + 0.035, szB, 0, 0, Math.PI * 0.5);
    // Continuous stepped split-bark roof shell + rafters resting cleanly ON TOP of purlins (ZERO posts piercing roof, 0 floating islands!)
    const dy = hFront - hBack, dz = szF - szB;
    const slopeAng = Math.atan2(dy, dz);
    const cosA = Math.cos(slopeAng), sinA = Math.sin(slopeAng);
    const midZ = (szF + szB) * 0.5, midY = (hFront + hBack) * 0.5 + 0.085;
    for (let i = 0; i < 4; i++) {
      const rx = sx0 + (i / 3) * (sx1 - sx0);
      b.tubeSegment(
        [rx, hBack + 0.055 - sinA * 0.14, szB - cosA * 0.14],
        [rx, hFront + 0.055 + sinA * 0.16, szF + cosA * 0.16],
        0.030, 0.030, 6, PAL.oakMid,
      );
    }
    // Single watertight stepped split-bark plank roof mesh seated directly on rafters/purlins (touches front & back posts' AABB!)
    {
      const nPlanks = 6;
      const xL = shedX - (shedW + 0.06) * 0.5, xR = shedX + (shedW + 0.06) * 0.5;
      const roofSpan = Math.hypot(dy, dz) + 0.30;
      const thick = 0.042, step = 0.018;
      const ny = cosA, nz = -sinA; // outward normal of back-sloping roof (front higher than back)
      const pt = (f, lift, x) => {
        const s = (f - 0.5) * roofSpan;
        return [x, midY + s * sinA + ny * lift, midZ + s * cosA + nz * lift];
      };
      for (let p = 0; p < nPlanks; p++) {
        const f0 = p / nPlanks, f1 = (p + 1) / nPlanks;
        const pos = [];
        const q = (a, c, d, e) => pos.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], a[0], a[1], a[2], d[0], d[1], d[2], e[0], e[1], e[2]);
        const a = pt(f0, thick + step, xL), cP = pt(f0, thick + step, xR);
        const dP = pt(f1, thick, xR), eP = pt(f1, thick, xL);
        q(a, eP, dP, cP); // top plank face
        const prevL = p === 0 ? 0 : thick;
        q(pt(f0, prevL, xL), a, cP, pt(f0, prevL, xR)); // step lip
        if (p === nPlanks - 1) q(eP, pt(f1, 0, xL), pt(f1, 0, xR), dP); // front fascia
        q(pt(f0, 0, xL), pt(f1, 0, xL), eP, a); // left side edge
        q(pt(f0, 0, xR), cP, dP, pt(f1, 0, xR)); // right side edge
        if (p === 0) q(pt(0, 0, xL), pt(0, 0, xR), pt(1, 0, xR), pt(1, 0, xL)); // underside soffit
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.computeVertexNormals();
        b.buckets.matte.push({ geo: g, rgb: hexToLinRgb(PAL.bark[p % PAL.bark.length], 0.94 + (p % 3) * 0.04) });
      }
    }
    // Stacked cordwood logs neatly tucked under shelter + front split firewood stack
    addLogPile(b, shedX, 0.035, midZ - 0.06, 5, 4, 0.52, 0.056, 0);
    addLogPile(b, 0.78, 0.035, 0.58, 4, 3, 0.54, 0.054, -0.35);
    // 2 cinched charcoal sacks + coopered water barrel + iron charcoal rake & spade
    addBurlapSack(b, 0.40, 0.03, 0.86, 0.78, { hex: PAL.oakWeathered, rotY: 0.4 });
    addBurlapSack(b, 0.12, 0.03, 1.04, 0.72, { hex: PAL.soot, rotY: -0.6 });
    addCooperedBarrel(b, 1.12, 0.035, 0.18, 0.17, 0.42);
    // Long-handled iron charcoal rake leaned cleanly against shed front post
    b.tubeSegment([0.52, 0.04, 0.24], [0.46, 1.24, -0.10], 0.020, 0.020, 6, PAL.oakLight);
    b.boxY(0.28, 0.03, 0.08, 0.04, PAL.iron, 0.52, 0.24, 0.2, 'metal');
    for (let t = -2; t <= 2; t++) b.boxY(0.022, 0.015, 0.075, 0.022, PAL.iron, 0.52 + t * 0.058, 0.26, 0.2, 'metal');
  },

  // #2. Hollow Giant Beech & Bon Homme Dead-Drop (Arbre dels Parfaits) — Concept poi_02 + Image 6 fix
  poi_hollow_beech_cache(b) {
    // Mossy woodland root mound
    b.cylY(1.26, 1.36, 0.0, 0.07, 16, PAL.earth, 0, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      b.ico(0.28, PAL.moss[i % PAL.moss.length], Math.cos(a) * 0.92, 0.06, Math.sin(a) * 0.92, 1.2, 0.25, 1.1, 0, a, 0);
    }

    // 8 sinuous gnarled buttress roots radiating outward (cleanly above y=0.01, zero below-ground dip!)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.25;
      if (Math.sin(a) > 0.78 && Math.abs(Math.cos(a)) < 0.45) continue;
      const ca = Math.cos(a), sa = Math.sin(a);
      b.tubeChain(
        [
          [ca * 0.32, 0.68, sa * 0.32 - 0.10],
          [ca * 0.56, 0.34, sa * 0.56 - 0.06],
          [ca * 0.88, 0.14, sa * 0.88],
          [ca * 1.18, 0.078, sa * 1.18],
        ],
        [0.18, 0.14, 0.095, 0.040], 7, PAL.bark[i % PAL.bark.length],
      );
    }

    // Sculpted fluted multi-ribbed ancient beech trunk framing a deep arched front hollow,
    // continuing organically into 6 spreading boughs (each continuous chain starts at y=0.042 -> y0=0.000 & 0 floating islands!)
    const boughs = [
      { pts: [[-0.40, 0.042, -0.06], [-0.46, 0.65, -0.10], [-0.42, 1.40, -0.12], [-0.56, 2.05, -0.18], [-0.94, 2.58, -0.26], [-1.18, 2.86, -0.30]], rads: [0.25, 0.22, 0.20, 0.16, 0.11, 0.06], col: PAL.bark[0] },
      { pts: [[0.40, 0.042, -0.06], [0.46, 0.65, -0.10], [0.42, 1.42, -0.14], [0.58, 2.08, -0.14], [0.98, 2.60, -0.14], [1.20, 2.88, -0.10]], rads: [0.25, 0.22, 0.20, 0.16, 0.11, 0.06], col: PAL.bark[1] },
      { pts: [[0.0, 0.042, -0.36], [0.0, 0.72, -0.38], [0.0, 1.54, -0.30], [-0.08, 2.28, -0.24], [-0.14, 2.98, -0.18], [0.04, 3.36, -0.12]], rads: [0.30, 0.27, 0.24, 0.19, 0.13, 0.06], col: PAL.bark[2] },
      { pts: [[-0.32, 0.042, 0.22], [-0.36, 0.72, 0.18], [-0.26, 1.48, 0.10], [-0.42, 2.18, 0.26], [-0.74, 2.72, 0.56]], rads: [0.19, 0.17, 0.15, 0.12, 0.06], col: PAL.bark[1] },
      { pts: [[0.32, 0.042, 0.22], [0.36, 0.72, 0.18], [0.26, 1.48, 0.10], [0.44, 2.16, 0.30], [0.76, 2.68, 0.58]], rads: [0.19, 0.17, 0.15, 0.12, 0.06], col: PAL.bark[0] },
      { pts: [[0.0, 0.025, -0.62], [0.04, 0.85, -0.64], [0.08, 1.72, -0.60], [0.14, 2.38, -0.74], [0.24, 2.84, -0.94]], rads: [0.19, 0.17, 0.14, 0.11, 0.06], col: PAL.bark[2] },
    ];
    for (const bg of boughs) b.tubeChain(bg.pts, bg.rads, 8, bg.col);

    // Dark hollow shadow cavity inside root-arch + flat stone shelf + strapped leather Parfait satchel!
    b.boxY(0.32, 0.035, 0.94, 0.18, PAL.soot, 0.0, -0.10);
    addKarstRock(b, { seed: 44, x: 0.0, yBase: 0.035, z: 0.24, w: 0.52, h: 0.20, d: 0.42, rotY: 0.08 });
    // Strapped leather courier satchel resting cleanly on the hollow stone slab (all layers >= 22mm apart)
    b.boxY(0.28, 0.19, 0.35, 0.16, PAL.leather, -0.02, 0.24, 0.14);
    b.boxY(0.32, 0.30, 0.38, 0.21, PAL.oakDark, -0.02, 0.24, 0.14); // top flap
    for (const sx of [-0.08, 0.08]) {
      b.boxY(0.036, 0.21, 0.41, 0.27, PAL.bark[2], -0.02 + sx, 0.24, 0.14);
      b.boxY(0.046, 0.24, 0.29, 0.030, PAL.brass, -0.02 + sx, 0.405, 0.14, 'metal');
    }

    // Chiseled karst marker boulder (+X/+Z) with inlaid white-chalk Cathar Dove mark
    addKarstRock(b, { seed: 52, x: 0.68, yBase: 0.035, z: 0.60, w: 0.54, h: 0.58, d: 0.42, rotY: -0.35, mossy: true });
    // Crisp chalk dove emblem on front face of marker stone (staggered in Z so wings don't Z-fight!)
    b.box(0.14, 0.045, 0.028, PAL.salt, 0.64, 0.32, 0.855, -0.35, 'matte', 0, 0.18);
    b.box(0.055, 0.14, 0.028, PAL.salt, 0.68, 0.38, 0.89, -0.35, 'matte', 0, -0.42);
    b.box(0.055, 0.12, 0.028, PAL.salt, 0.60, 0.35, 0.925, -0.35, 'matte', 0, 0.55);

    // 28 Multi-tiered faceted autumn-russet & golden beech foliage clusters (ZERO smooth egg spheres!)
    addFacetedCanopy(b, [
      [-1.08, 2.90, -0.26, 0.54, 0.34, 0.48], [-0.74, 2.74, -0.36, 0.50, 0.32, 0.46],
      [-0.86, 3.16, -0.08, 0.46, 0.30, 0.42], [-0.46, 3.18, -0.34, 0.52, 0.34, 0.48],
      [1.08, 2.92, -0.10, 0.54, 0.34, 0.48], [0.76, 2.72, -0.22, 0.50, 0.32, 0.46],
      [0.86, 3.18, 0.12, 0.46, 0.30, 0.44], [0.46, 3.22, -0.24, 0.52, 0.34, 0.48],
      [0.02, 3.48, -0.12, 0.62, 0.38, 0.56], [-0.28, 3.42, 0.18, 0.48, 0.30, 0.44],
      [0.32, 3.40, 0.20, 0.48, 0.30, 0.44], [0.00, 3.20, -0.58, 0.52, 0.32, 0.48],
      [-0.74, 2.78, 0.54, 0.48, 0.30, 0.44], [-0.42, 2.94, 0.58, 0.44, 0.28, 0.42],
      [0.74, 2.74, 0.56, 0.48, 0.30, 0.44], [0.42, 2.92, 0.58, 0.44, 0.28, 0.42],
      [0.02, 2.96, 0.62, 0.46, 0.28, 0.42], [0.22, 2.88, -0.88, 0.52, 0.32, 0.48],
      [-0.24, 2.86, -0.84, 0.50, 0.30, 0.46], [0.62, 2.90, -0.68, 0.46, 0.30, 0.44],
      [-0.64, 2.92, -0.68, 0.46, 0.30, 0.44], [-0.98, 2.66, 0.22, 0.42, 0.26, 0.40],
      [0.98, 2.66, 0.26, 0.42, 0.26, 0.40], [0.04, 3.64, -0.04, 0.46, 0.28, 0.44],
      [-0.52, 3.36, -0.06, 0.42, 0.26, 0.38], [0.54, 3.34, -0.04, 0.42, 0.26, 0.38],
    ], PAL.autumn, 21);
  },

  // #3. Fairy Moss-Spring & Pre-Christian Dolmen (Font de las Fadas) — Concept poi_03
  poi_fairy_moss_dolmen(b) {
    // Mossy stepped limestone spring ring (14 interlocking varied-height watertight karst blocks enclosing spring water!)
    b.cylY(1.38, 1.44, 0.0, 0.08, 18, PAL.moss[0], 0, 0);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.12;
      const rad = 1.05 + (i % 2) * 0.04;
      addKarstRock(b, {
        seed: 70 + i * 3,
        x: Math.cos(a) * rad, yBase: i % 2 === 0 ? 0.018 : 0.036, z: Math.sin(a) * (rad - 0.03),
        w: 0.50, h: 0.22 + (i % 3) * 0.055 + (i % 2) * 0.028, d: 0.42, rotY: a + 0.25, mossy: i % 2 === 0,
      });
    }
    // Submerged stepped stone basin floor & crystal-clear spring water cleanly enclosed by the 14-stone curb
    b.cylY(0.86, 0.92, 0.035, 0.11, 16, PAL.karst[1], 0, 0.06);
    b.cylY(0.96, 0.98, 0.14, 0.19, 18, PAL.water, 0, 0.02, 'water');

    // 3 massive watertight chiseled megalithic orthostats seated cleanly into the lower underside of the capstone
    addKarstRock(b, { seed: 91, x: -0.74, yBase: 0.025, z: -0.20, w: 0.60, h: 1.56, d: 0.86, rotY: 0.16, rotZ: -0.07, mossy: false });
    addKarstRock(b, { seed: 92, x: 0.72, yBase: 0.025, z: -0.18, w: 0.58, h: 1.54, d: 0.82, rotY: -0.14, rotZ: 0.06, mossy: false });
    addKarstRock(b, { seed: 93, x: -0.02, yBase: 0.025, z: -0.72, w: 1.06, h: 1.52, d: 0.52, rotY: 0.04, rotX: 0.06, mossy: false });
    // Narrow concealed stone tenon cores inside orthostats (>= 11cm below capstone top) so upper moss tufts are 1-hop grounded
    b.boxY(0.18, 0.032, 1.81, 0.18, PAL.karst[1], -0.70, -0.20);
    b.boxY(0.18, 0.032, 1.81, 0.18, PAL.karst[1], 0.68, -0.18);

    // Massive watertight angled megalithic dolmen capstone seated solidly across all 3 orthostats (zero cracks, zero punch-through!)
    addKarstRock(b, { seed: 95, x: -0.02, yBase: 1.40, z: -0.24, w: 2.22, h: 0.52, d: 1.46, rotY: 0.05, rotX: -0.05, rotZ: 0.04, mossy: false });
    // Lush olive moss tufts crowning the upper capstone surface & spring pool rim
    for (const [mx, my, mz, sx] of [[-0.58, 1.90, -0.20, 0.34], [0.56, 1.89, -0.22, 0.30], [-0.92, 0.28, 0.64, 0.24], [0.82, 0.26, 0.72, 0.22]]) {
      b.ico(1, PAL.moss[2], mx, my, mz, sx, 0.11, sx * 0.85, 0.1, mx * 3, 0);
    }

    // Gnarled hawthorn offering tree (+X/+Z) with continuous grounded trunk->boughs + tied white votive ribbons
    b.tubeChain([[1.08, 0.035, 0.42], [1.14, 0.62, 0.44], [1.06, 1.24, 0.46], [0.92, 1.72, 0.42], [0.58, 1.92, 0.46]], [0.15, 0.12, 0.10, 0.075, 0.045], 7, PAL.bark[0]);
    b.tubeChain([[1.08, 0.035, 0.42], [1.14, 0.78, 0.40], [1.22, 1.54, 0.34], [1.28, 2.02, 0.22]], [0.13, 0.10, 0.075, 0.04], 7, PAL.bark[1]);
    addFacetedCanopy(b, [
      [1.18, 2.12, 0.28, 0.42, 0.28, 0.38], [0.84, 2.04, 0.46, 0.36, 0.24, 0.34],
      [1.32, 1.92, 0.48, 0.34, 0.24, 0.32], [1.06, 2.26, 0.12, 0.36, 0.24, 0.34],
    ], PAL.autumn, 33);
    // Fluttering white linen votive ribbons tied along the overhanging hawthorn bough + warm fairy motes
    for (const [rx, ry, rz] of [[0.66, 1.74, 0.46], [0.80, 1.66, 0.44], [0.96, 1.56, 0.44]]) {
      b.box(0.045, 0.28, 0.024, PAL.salt, rx, ry, rz, 0.25, 'matte', 0.08, 0.06);
      b.ico(0.032, PAL.candle, rx, ry + 0.16, rz, 1, 1, 1, 0, 0, 0, 'emissive');
    }
    // Subtle warm fairy motes resting on spring rim stones
    for (const [fx, fy, fz] of [[-0.68, 0.32, 0.86], [0.64, 0.34, 0.82]]) {
      b.ico(0.034, PAL.candle, fx, fy, fz, 1, 1, 1, 0, 0, 0, 'emissive');
    }
  },

  // #4. Poacher's Deadfall & Bear-Claw Hollow (Trapa del Caçaire) — Concept poi_04 + Images 4 & 5 fix (NO YELLOW CONE!)
  poi_poacher_deadfall(b) {
    b.cylY(1.36, 1.42, 0.0, 0.06, 16, PAL.earth, 0, 0);

    // Sculpted 5-slab stratified karst bear-den cave-mouth overhang (-Z)
    addKarstRock(b, { seed: 121, x: -0.78, yBase: 0.035, z: -0.64, w: 0.92, h: 1.46, d: 0.86, rotY: 0.22, mossy: true });
    addKarstRock(b, { seed: 122, x: 0.38, yBase: 0.035, z: -0.76, w: 0.84, h: 1.44, d: 0.82, rotY: -0.28, mossy: true });
    addKarstRock(b, { seed: 123, x: -0.24, yBase: 0.96, z: -0.58, w: 1.66, h: 0.48, d: 1.06, rotY: 0.06, rotX: 0.10, mossy: false });
    addKarstRock(b, { seed: 124, x: -0.18, yBase: 1.28, z: -0.64, w: 1.32, h: 0.34, d: 0.74, rotY: -0.12, mossy: false });
    // Dark recessed cave-mouth shadow interior
    b.boxY(0.84, 0.035, 0.98, 0.32, PAL.soot, -0.20, -0.82);

    // Heavy lashed A-frame deadfall shear-legs + single continuous beveled bridge gantry (0 sharp-turn pinch, 0 floats!)
    b.tubeChain([[-0.88, 0.04, 0.62], [-0.76, 1.14, 0.28], [-0.64, 1.24, 0.26], [0.14, 1.24, 0.26], [0.22, 1.14, 0.28], [0.16, 0.04, 0.62]], [0.058, 0.054, 0.052, 0.052, 0.054, 0.058], 7, PAL.bark[0]);
    b.tubeChain([[-0.60, 0.04, -0.08], [-0.74, 1.34, 0.26]], [0.058, 0.048], 7, PAL.bark[1]);
    b.tubeChain([[0.36, 0.04, -0.08], [0.24, 1.34, 0.26]], [0.058, 0.048], 7, PAL.bark[1]);
    for (const lx of [-0.74, 0.24]) b.ico(0.095, PAL.rope, lx, 1.25, 0.26, 1.1, 1.2, 1.1);
    // Twin vertical hemp suspension ropes holding heavy barked deadfall drop-log (cleanly below crossbeam!)
    b.tubeSegment([-0.46, 0.64, 0.26], [-0.46, 1.16, 0.26], 0.018, 0.018, 5, PAL.rope);
    b.tubeSegment([-0.04, 0.64, 0.26], [-0.04, 1.16, 0.26], 0.018, 0.018, 5, PAL.rope);
    b.cyl(0.11, 0.125, 0.86, 8, PAL.bark[0], -0.25, 0.64, 0.26, 0, 0, Math.PI * 0.5);
    b.cyl(0.138, 0.138, 0.12, 8, PAL.rope, -0.25, 0.64, 0.26, 0, 0, Math.PI * 0.5, 'matte', 0.96, true);

    // Woven criss-cross rope snare-net spread cleanly on the forest floor beneath the deadfall (warp & weft strictly non-coplanar!)
    for (let i = -2; i <= 2; i++) {
      b.boxY(0.76, 0.075, 0.096, 0.024, PAL.rope, -0.25, 0.26 + i * 0.14);
      b.boxY(0.024, 0.100, 0.122, 0.62, PAL.rope, -0.25 + i * 0.16, 0.26);
    }

    // Hollowed salt-bait log (+Z front) with faceted white Aragon rock-salt crystals + branched shed deer antlers
    b.cyl(0.12, 0.14, 0.78, 8, PAL.bark[1], -0.14, 0.15, 0.86, 0, 0.28, Math.PI * 0.5);
    for (const [sx, sz, sr] of [[-0.22, 0.88, 0.07], [-0.08, 0.84, 0.085], [0.04, 0.82, 0.06]]) {
      b.ico(sr, PAL.salt, sx, 0.26, sz, 1.1, 0.75, 1.0, 0.3, sx * 5, 0.2);
    }
    // Branched shed deer antlers (left front)
    b.tubeChain([[-0.96, 0.045, 0.78], [-0.78, 0.12, 0.92], [-0.54, 0.16, 0.98]], [0.026, 0.020, 0.014], 5, PAL.bone);
    b.tubeSegment([-0.82, 0.10, 0.88], [-0.74, 0.24, 0.82], 0.018, 0.010, 5, PAL.bone);
    b.tubeSegment([-0.68, 0.14, 0.94], [-0.62, 0.28, 0.86], 0.016, 0.009, 5, PAL.bone);

    // Rugged pine tree-stand lookout (+X) — OPEN timber platform, grounded corner stilts, rope guardrails & hanging rung ladder (NO YELLOW CONE!)
    const tx = 0.96, tz = -0.02;
    b.tubeChain([[tx, 0.035, tz], [tx - 0.02, 1.15, tz - 0.02], [tx, 2.25, tz], [tx + 0.02, 2.74, tz]], [0.16, 0.13, 0.10, 0.045], 8, PAL.bark[2]);
    // Open planked hunting platform (y=1.44..1.50) supported by 4 grounded timber stilts rising right up to railing height (1.90m)!
    for (let p = -2; p <= 2; p++) {
      b.boxY(0.72, 1.44, 1.50, 0.11, p % 2 === 0 ? PAL.oakMid : PAL.oakLight, tx, tz + p * 0.13);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      b.boxY(0.055, 0.035, 1.90, 0.055, PAL.oakDark, tx + sx * 0.32, tz + sz * 0.30);
      b.tubeSegment([tx, 1.06, tz], [tx + sx * 0.30, 1.44, tz + sz * 0.28], 0.028, 0.026, 5, PAL.oakMid);
    }
    // Rope guardrails around open lookout platform
    for (const sz of [-0.30, 0.30]) b.tubeSegment([tx - 0.32, 1.82, tz + sz], [tx + 0.32, 1.82, tz + sz], 0.018, 0.018, 5, PAL.rope);
    for (const sx of [-0.32, 0.32]) b.tubeSegment([tx + sx, 1.82, tz - 0.30], [tx + sx, 1.82, tz + 0.30], 0.018, 0.018, 5, PAL.rope);
    // Hanging rope-and-rung ladder descending from front of platform to ground
    b.tubeSegment([tx - 0.14, 0.035, tz + 0.38], [tx - 0.14, 1.46, tz + 0.32], 0.016, 0.016, 5, PAL.rope);
    b.tubeSegment([tx + 0.14, 0.035, tz + 0.38], [tx + 0.14, 1.46, tz + 0.32], 0.016, 0.016, 5, PAL.rope);
    for (let r = 0; r < 6; r++) {
      const ry = 0.20 + r * 0.21;
      const rz = tz + 0.38 - (r / 6) * 0.06;
      b.cyl(0.018, 0.018, 0.32, 6, PAL.oakLight, tx, ry, rz, 0, 0, Math.PI * 0.5);
    }
    // Natural dark Pyrenean pine foliage tiers crowning the top of the lookout tree (NOT a yellow cone!)
    addFacetedCanopy(b, [
      [tx - 0.26, 2.38, tz + 0.12, 0.36, 0.20, 0.34], [tx + 0.28, 2.40, tz - 0.10, 0.36, 0.20, 0.34],
      [tx, 2.44, tz - 0.26, 0.34, 0.20, 0.34], [tx, 2.66, tz, 0.36, 0.22, 0.36],
      [tx, 2.86, tz, 0.24, 0.20, 0.24],
    ], PAL.pineLeaf, 44);
  },

  // #5. Inquisition Road-Cordon & Yellow-Cross Toll Bar (Barratge del Tribunal) — Concept poi_05 + Image 3 "too high" fix!
  poi_inquisition_cordon(b) {
    // ── LEFT (-X) COURSED-STONE GUARDHOUSE (x in [-2.56, -1.56], 130mm clear of fulcrum at -1.36!) ──
    b.boxY(1.36, 0.0, 0.14, 1.84, PAL.plinth, -1.93, -0.02);
    addCoursedMasonryBox(b, -2.06, 0.10, 1.98, -0.08, 1.00, 1.42, { quoinRows: 5, coreColor: PAL.stones[2], seed: 50 });
    // Gable wall triangles + grounded pitched-pentagon spine strictly tucked inside slate roof -> 0 poke-through, 0 Z-fighting & 0 floats!
    b.prismZ(1.28, -0.08, [[-2.48, 0.032], [-1.64, 0.032], [-1.64, 1.92], [-2.06, 2.56], [-2.48, 1.92]], PAL.plaster[0]);
    b.prismZ(1.22, -0.08, [[-2.54, 1.94], [-1.58, 1.94], [-2.06, 2.64]], PAL.plaster[0]);
    for (const sz of [-1, 1]) {
      const gz = -0.08 + sz * 0.65;
      b.boxY(0.90, 2.00, 2.06, 0.036, PAL.oakDark, -2.06, gz);
      b.boxY(0.065, 2.08, 2.60, 0.036, PAL.oakDark, -2.06, gz);
    }
    // Arched stone doorway facing road (+X) with radial voussoirs & recessed plank door (cleanly clear of masonry, spine & fulcrum!)
    b.boxY(0.104, 0.032, 1.24, 0.64, PAL.oakDark, -1.564, -0.08);
    for (let p = -2; p <= 2; p++) b.boxY(0.020, 0.16, 1.22, 0.088, p % 2 ? PAL.oakMid : PAL.oakDark, -1.484, -0.08 + p * 0.120);
    addRadialArch(b, -0.08, 1.24, -1.540, 0.28, 0.44, 0.12, 7, 'x', PAL.stones, PAL.quoins[0]);
    // Shuttered leaded window centered on +Z face (130mm clear of corner quoins!)
    addSmallWindow(b, -2.06, 1.16, 0.62, 0.32, 0.38, 1, 'z');
    // Hand-laid overlapping dark-slate gable roof
    addSlateGableRoof(b, { xC: -2.06, zC: -0.08, wX: 1.02, dZ: 1.44, yEave: 1.96, yPeak: 2.68, ridgeAxis: 'z', overhangSide: 0.16, overhangGable: 0.16, courses: 5, cols: 6 });
    // Grounded wrought-iron guardhouse lamp-post (+Z front corner -> 0 Z-fighting & 0 floats!)
    b.cylY(0.026, 0.034, 0.032, 1.84, 6, PAL.iron, -1.58, 0.78, 'metal');
    addIronLantern(b, -1.58, 1.56, 0.78, 0.84);
    // Bishop's pennant mast + crimson/gold Foix banner
    b.cylY(0.038, 0.048, 0.032, 3.48, 7, PAL.oakDark, -2.38, 0.48);
    b.boxY(0.56, 3.08, 3.40, 0.032, PAL.crimson, -2.08, 0.48);
    b.boxY(0.56, 3.20, 3.28, 0.072, PAL.yellowCross, -2.08, 0.48);
    // Iron-bound oak confiscation chest (domed lid inset 25mm from sides -> 0 Z-fighting!) + coopered barrel beside guardhouse (+Z)
    b.boxY(0.62, 0.032, 0.46, 0.42, PAL.oakDark, -1.96, 0.94);
    b.cyl(0.20, 0.20, 0.56, 8, PAL.oakMid, -1.96, 0.46, 0.94, 0, 0, Math.PI * 0.5);
    for (const bx of [-2.16, -1.76]) b.boxY(0.06, 0.052, 0.66, 0.465, PAL.iron, bx, 0.94, 0, 'metal');
    b.boxY(0.10, 0.34, 0.46, 0.036, PAL.brass, -1.96, 1.185, 0, 'metal');
    addCooperedBarrel(b, -2.38, 0.035, 0.88, 0.16, 0.40);

    // ── WAIST-HEIGHT PIVOTED COUNTERWEIGHT TOLL BARRIER (y ≈ 1.00m — FIXED from 2.32m!) ──
    // Fulcrum post at x=-1.36 (w=0.14 -> -1.43..-1.29, >= 70mm clear of door planks & >= 24mm wider than r=0.044 struts!)
    b.boxY(0.14, 0.032, 1.24, 0.16, PAL.oakDark, -1.36, 0.0);
    b.tubeSegment([-1.36, 0.035, -0.34], [-1.36, 1.12, 0.0], 0.038, 0.034, 6, PAL.oakMid);
    b.tubeSegment([-1.36, 0.035, 0.34], [-1.36, 1.12, 0.0], 0.038, 0.034, 6, PAL.oakMid);
    b.boxY(0.18, 0.94, 1.14, 0.22, PAL.iron, -1.36, 0.0, 0, 'metal');
    // Opposite catch-fork post (+1.44)
    b.boxY(1.06, 0.0, 0.14, 1.52, PAL.plinth, 1.92, 0.0);
    b.boxY(0.20, 0.032, 1.18, 0.20, PAL.oakDark, 1.44, 0.0);
    b.boxY(0.24, 0.94, 1.14, 0.24, PAL.iron, 1.44, 0.0, 0, 'metal');
    // Single continuous vertex-welded red-and-cream striped toll barrier beam (y = 0.97..1.09m -> 0 floats, 0 Z-fighting!)
    {
      const segs = 11, xStart = -1.84, xEnd = 1.66, y0 = 0.97, y1 = 1.09, hz = 0.056;
      for (let i = 0; i < segs; i++) {
        const xa = xStart + (i / segs) * (xEnd - xStart);
        const xb = xStart + ((i + 1) / segs) * (xEnd - xStart);
        const col = i % 2 === 0 ? PAL.crimson : PAL.parchment;
        const pos = [];
        const q = (a, c, d, e) => pos.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], a[0], a[1], a[2], d[0], d[1], d[2], e[0], e[1], e[2]);
        q([xa, y0, hz], [xb, y0, hz], [xb, y1, hz], [xa, y1, hz]); // +Z
        q([xb, y0, -hz], [xa, y0, -hz], [xa, y1, -hz], [xb, y1, -hz]); // -Z
        q([xa, y1, hz], [xb, y1, hz], [xb, y1, -hz], [xa, y1, -hz]); // +Y
        q([xa, y0, -hz], [xb, y0, -hz], [xb, y0, hz], [xa, y0, hz]); // -Y
        if (i === 0) q([xa, y0, -hz], [xa, y0, hz], [xa, y1, hz], [xa, y1, -hz]);
        if (i === segs - 1) q([xb, y0, hz], [xb, y0, -hz], [xb, y1, -hz], [xb, y1, hz]);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.computeVertexNormals();
        b.buckets.matte.push({ geo: g, rgb: hexToLinRgb(col, 1.0) });
      }
    }
    // Heavy iron-strapped timber counterweight block strictly on -X tail
    b.boxY(0.40, 0.86, 1.20, 0.26, PAL.oakDark, -1.78, 0.0);
    for (const wx of [-1.88, -1.68]) b.boxY(0.055, 0.84, 1.22, 0.30, PAL.iron, wx, 0.0, 0, 'metal');

    // ── RIGHT (+X) TRIBUNAL EDICT NOTICE BOARD (YELLOW CROSSES) & TRIPOD BRAZIER ──
    b.boxY(0.11, 0.032, 1.92, 0.11, PAL.oakDark, 1.70, -0.22);
    b.boxY(0.11, 0.032, 1.92, 0.11, PAL.oakDark, 2.36, -0.22);
    // Grounded timber notice panel (w=0.48 -> 1.79..2.27, >= 35mm clear of side posts, d=0.18 -> -0.31..-0.13!)
    b.boxY(0.48, 0.032, 1.82, 0.18, PAL.oakMid, 2.03, -0.22);
    // Stepped dark-slate mini-gable hood crowning notice board (0 Z-fighting & grounded on posts!)
    addSlateGableRoof(b, { xC: 2.03, zC: -0.22, wX: 0.64, dZ: 0.32, yEave: 1.88, yPeak: 2.08, ridgeAxis: 'x', overhangSide: 0.10, overhangGable: 0.10, courses: 2, cols: 3 });
    // Two crisp flush double-barred Yellow Penitent Crosses (split-arm bars on SAME plane z=-0.105 -> 0 Z-fighting & 0 floats!)
    for (const cx of [1.91, 2.15]) {
      b.boxY(0.056, 1.18, 1.64, 0.022, PAL.yellowCross, cx, -0.105);
      for (const s of [-1, 1]) {
        b.boxY(0.068, 1.44, 1.51, 0.022, PAL.yellowCross, cx + s * 0.064, -0.105);
        b.boxY(0.048, 1.28, 1.34, 0.022, PAL.yellowCross, cx + s * 0.054, -0.105);
      }
    }
    // Wrought-iron tripod cresset brazier burning orange embers (+X/+Z, inner grate plate cleanly inset 30mm from basket wall!)
    const bx = 1.94, bz = 0.44;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      b.tubeChain([[bx + Math.cos(a) * 0.22, 0.032, bz + Math.sin(a) * 0.22], [bx + Math.cos(a) * 0.12, 0.56, bz + Math.sin(a) * 0.12], [bx + Math.cos(a) * 0.16, 0.78, bz + Math.sin(a) * 0.16]], [0.024, 0.022, 0.020], 5, PAL.iron, 'metal');
    }
    b.cylY(0.22, 0.16, 0.54, 0.78, 8, PAL.iron, bx, bz, 'metal', 1, true);
    b.cylY(0.11, 0.11, 0.56, 0.60, 8, PAL.iron, bx, bz, 'metal');
    b.ico(0.16, PAL.ember, bx, 0.72, bz, 1.15, 0.75, 1.15, 0, 0.4, 0, 'emissive');
  },

  // #6. Wayside Occitan Oratoire & Pilgrim Rain-Shelter (Oratòri del Camin) — Concept poi_06
  poi_wayside_oratoire(b) {
    b.boxY(2.74, 0.0, 0.12, 1.70, PAL.plinth, 0, 0);

    // ── LEFT (-X) ROMANESQUE WAYSIDE SHRINE ──
    addCoursedMasonryBox(b, -0.74, 0.10, 1.14, -0.06, 1.14, 1.14, { quoinRows: 4, coreColor: PAL.stones[1], seed: 61 });
    // Flanking grounded niche piers strictly inset from rear quoins (d=0.84 -> -0.43..+0.41) & overlapping gable cleanly (y=1.99 vs 1.96 -> 0 Z-fighting!)
    b.boxY(0.20, 0.032, 1.99, 0.84, PAL.stones[2], -1.12, -0.01);
    b.boxY(0.20, 0.032, 1.99, 0.84, PAL.stones[2], -0.36, -0.01);
    b.prismZ(0.24, -0.46, [[-1.16, 0.032], [-0.32, 0.032], [-0.32, 1.94], [-0.74, 2.54], [-1.16, 1.94]], PAL.stones[1]);
    b.prismZ(0.90, -0.06, [[-1.24, 1.96], [-0.24, 1.96], [-0.74, 2.54]], PAL.stones[2]);
    // Radial 7-voussoir Romanesque arch over front niche + recessed warm sanctuary glow
    addRadialArch(b, -0.74, 1.56, 0.44, 0.30, 0.44, 0.12, 7, 'z', PAL.stones, PAL.quoins[0]);
    b.boxY(0.58, 1.16, 1.88, 0.06, PAL.soot, -0.74, -0.22);
    // Sculpted limestone Virgin-and-Child figurine inside niche
    b.lathe([[0.001, 0], [0.14, 0], [0.13, 0.22], [0.10, 0.44], [0.06, 0.50], [0.085, 0.58], [0.05, 0.65], [0.001, 0.66]], 10, PAL.parchment, -0.74, 1.15, -0.06);
    // 3 glowing beeswax votives on wrought-iron tray (inset 30mm clear of flanking piers!) + scrolled wrought-iron grille
    b.boxY(0.50, 1.16, 1.20, 0.16, PAL.iron, -0.74, 0.18, 0, 'metal');
    for (const vx of [-0.90, -0.74, -0.58]) {
      b.cylY(0.026, 0.030, 1.17, 1.30, 6, PAL.linen, vx, 0.18);
      b.ico(0.030, PAL.candle, vx, 1.33, 0.18, 0.9, 1.5, 0.9, 0, 0, 0, 'emissive');
    }
    for (const gx of [-0.96, -0.85, -0.74, -0.63, -0.52]) {
      b.cylY(0.014, 0.014, 1.16, 1.86, 5, PAL.iron, gx, 0.36, 'metal');
    }
    b.boxY(0.52, 1.36, 1.40, 0.032, PAL.iron, -0.74, 0.36, 0, 'metal');
    b.boxY(0.52, 1.62, 1.66, 0.032, PAL.iron, -0.74, 0.36, 0, 'metal');
    // Grounded concealed stone backing pier supporting front arch keystone & votive candle flames (below roof eave 1.98!)
    b.boxY(0.36, 0.032, 1.92, 0.88, PAL.stones[1], -0.74, 0.02);
    // Hand-laid overlapping dark-slate gable roof + carved stone Latin cross finial (1-piece prismZ!)
    addSlateGableRoof(b, { xC: -0.74, zC: -0.06, wX: 1.12, dZ: 1.16, yEave: 1.98, yPeak: 2.58, ridgeAxis: 'z', overhangSide: 0.14, overhangGable: 0.14, courses: 4, cols: 5 });
    b.prismZ(0.09, -0.34, [
      [-0.785, 2.52], [-0.695, 2.52], [-0.695, 2.65], [-0.60, 2.65], [-0.60, 2.72],
      [-0.695, 2.72], [-0.695, 2.78], [-0.785, 2.78], [-0.785, 2.72], [-0.88, 2.72],
      [-0.88, 2.65], [-0.785, 2.65],
    ], PAL.quoins[0]);

    // ── RIGHT (+X) TIMBER PILGRIM RAIN-SHELTER ──
    const pxs = [0.06, 1.18], pzs = [-0.62, 0.56];
    for (const px of pxs) for (const pz of pzs) {
      const ph = pz < 0 ? 1.98 : 1.72;
      b.boxY(0.18, 0.032, 0.20, 0.18, PAL.quoins[1], px, pz);
      b.boxY(0.11, 0.032, ph + 0.02, 0.11, PAL.oakDark, px, pz);
    }
    // Knee braces & rear timber backrest boards
    b.tubeSegment([0.06, 1.56, -0.62], [0.34, 1.92, -0.62], 0.03, 0.03, 5, PAL.oakMid);
    b.tubeSegment([1.18, 1.56, -0.62], [0.90, 1.92, -0.62], 0.03, 0.03, 5, PAL.oakMid);
    for (let r = 0; r < 3; r++) b.boxY(1.06, 0.56 + r * 0.24, 0.74 + r * 0.24, 0.05, PAL.oakMid, 0.62, -0.60);
    // Header beams (d=0.16 proud >= 22mm of 0.11 posts!) + outer rafters + stepped lean-to roof
    b.boxY(1.26, 1.92, 2.02, 0.16, PAL.oakDark, 0.62, -0.62);
    b.boxY(1.26, 1.66, 1.76, 0.16, PAL.oakDark, 0.62, 0.56);
    for (const rx of [0.10, 1.14]) {
      b.tubeSegment([rx, 2.02, -0.74], [rx, 1.72, 0.70], 0.032, 0.032, 6, PAL.oakDark);
    }
    {
      const nRows = 5, xL = -0.06, xR = 1.30;
      const zB = -0.76, zF = 0.72, yB = 2.06, yF = 1.72;
      const ang = Math.atan2(yB - yF, zF - zB);
      const ny = Math.cos(ang), nz = Math.sin(ang);
      const thick = 0.045, step = 0.018;
      const pt = (f, lift, x) => [x, yF + (yB - yF) * f + ny * lift, zF + (zB - zF) * f + nz * lift];
      for (let r = 0; r < nRows; r++) {
        const f0 = r / nRows, f1 = (r + 1) / nRows;
        const pos = [];
        const q = (a, c, d, e) => pos.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], a[0], a[1], a[2], d[0], d[1], d[2], e[0], e[1], e[2]);
        const a = pt(f0, thick + step, xL), cP = pt(f0, thick + step, xR);
        const dP = pt(f1, thick, xR), eP = pt(f1, thick, xL);
        q(a, cP, dP, eP);
        const prevL = r === 0 ? 0 : thick;
        q(pt(f0, prevL, xL), pt(f0, prevL, xR), cP, a);
        if (r === nRows - 1) q(eP, dP, pt(f1, 0, xR), pt(f1, 0, xL));
        q(pt(f0, 0, xL), a, eP, pt(f1, 0, xL));
        q(pt(f0, 0, xR), pt(f1, 0, xR), dP, cP);
        if (r === 0) q(pt(0, 0, xL), pt(1, 0, xL), pt(1, 0, xR), pt(0, 0, xR));
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.computeVertexNormals();
        b.buckets.matte.push({ geo: g, rgb: hexToLinRgb(r % 2 ? PAL.oakLight : PAL.oakMid, 0.94 + (r % 2) * 0.06) });
      }
    }
    // Mortised pilgrim oak bench + satchel + 3-staff wooden walking-stick rack
    b.boxY(0.10, 0.032, 0.46, 0.38, PAL.oakDark, 0.26, -0.20);
    b.boxY(0.10, 0.032, 0.46, 0.38, PAL.oakDark, 0.98, -0.20);
    b.boxY(1.04, 0.44, 0.52, 0.42, PAL.oakLight, 0.62, -0.20);
    b.boxY(0.24, 0.50, 0.70, 0.18, PAL.leather, 0.94, -0.18, 0.22);
    // Staff rack (+X edge) holding 3 walking staves
    b.boxY(0.06, 0.032, 0.72, 0.50, PAL.oakDark, 1.24, 0.18);
    for (let s = 0; s < 3; s++) {
      b.cyl(0.018, 0.022, 1.38, 6, s % 2 ? PAL.oakLight : PAL.oakMid, 1.20, 0.72, 0.02 + s * 0.16, 0.12, 0, -0.16);
    }
  },

  // #7. Overturned Salt-Smuggler's Mule Cart & Spilled Casks (Carreta Trencada) — Concept poi_07 + Image 2 fix!
  poi_smuggler_cart(b) {
    // Dusty mountain road base + dark spilled wine pools (cleanly mortised -> 0 Z-fighting!)
    b.cylY(1.36, 1.42, 0.0, 0.055, 16, PAL.earth, 0, 0);
    b.cylY(0.42, 0.46, 0.025, 0.082, 12, PAL.wine, 0.72, 0.64);
    b.cylY(0.26, 0.30, 0.025, 0.080, 10, PAL.wine, 0.92, -0.34);

    // Chiseled mossy karst roadside boulder that wrecked the cart (-X/-Z, clear of cart headboard!)
    addKarstRock(b, { seed: 141, x: -0.96, yBase: 0.018, z: -0.52, w: 0.92, h: 0.88, d: 0.80, rotY: 0.45, mossy: true });
    addKarstRock(b, { seed: 142, x: -1.12, yBase: 0.038, z: 0.12, w: 0.48, h: 0.38, d: 0.46, rotY: -0.3 });

    // Overturned plank-and-slat wooden mule cart rolled onto its side (y=0.68 keeps lowest rim cleanly >= +0.02!)
    const cartMat = new THREE.Matrix4().compose(
      new THREE.Vector3(-0.04, 0.68, -0.10),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.76, 0.28, -0.08)),
      new THREE.Vector3(1, 1, 1),
    );
    const addCartPart = (geo, hex, bucket = 'matte', shade = 1) => {
      geo.applyMatrix4(cartMat);
      geo.computeVertexNormals();
      b.buckets[bucket].push({ geo, rgb: hexToLinRgb(hex, shade) });
    };
    // 5 individual oak deck planks + 3 cross-bearers (non-coplanar, crisp gaps!)
    for (let p = -2; p <= 2; p++) {
      const g = new THREE.BoxGeometry(1.40, 0.052, 0.155);
      g.translate(0, 0.01, p * 0.185);
      addCartPart(g, p % 2 === 0 ? PAL.oakMid : PAL.oakLight);
    }
    for (const bx of [-0.52, 0, 0.52]) {
      const g = new THREE.BoxGeometry(0.082, 0.075, 0.96);
      g.translate(bx, -0.068, 0);
      addCartPart(g, PAL.oakDark);
    }
    // Mortised slatted sideboards (rails nailed cleanly OUTSIDE stanchions -> 0 Z-fighting!)
    for (const sz of [-0.45, 0.45]) {
      const sOut = sz > 0 ? 1 : -1;
      for (const sx of [-0.62, -0.20, 0.22, 0.62]) {
        const st = new THREE.BoxGeometry(0.058, 0.46, 0.058);
        st.translate(sx, 0.24, sz);
        addCartPart(st, PAL.oakDark);
      }
      for (const ry of [0.14, 0.28, 0.42]) {
        const len = (sz > 0 && ry === 0.28) ? 0.88 : 1.36;
        const ox = (sz > 0 && ry === 0.28) ? -0.22 : 0;
        const rail = new THREE.BoxGeometry(len, 0.072, 0.032);
        rail.translate(ox, ry, sz + sOut * 0.068);
        addCartPart(rail, PAL.oakMid);
      }
    }
    // Rear headboard (>= 22mm clear of deck plank ends!) + iron axle beam + twin tapered oak mule shafts
    const hb = new THREE.BoxGeometry(0.052, 0.44, 0.86);
    hb.translate(-0.76, 0.24, 0);
    addCartPart(hb, PAL.oakDark);
    const axle = new THREE.CylinderGeometry(0.044, 0.044, 1.40, 8);
    axle.rotateX(Math.PI * 0.5);
    axle.translate(-0.08, -0.14, 0);
    addCartPart(axle, PAL.iron, 'metal');
    for (const sz of [-0.28, 0.28]) {
      const sh = new THREE.BoxGeometry(0.84, 0.062, 0.062);
      sh.translate(1.06, -0.02, sz);
      addCartPart(sh, PAL.oakLight);
    }

    // Two REAL 10-spoked iron-rimmed medieval cart wheels! (outer wheel cleanly clear of sideboard rails!)
    const axleHubPos = new THREE.Vector3(-0.08, -0.14, -0.68).applyMatrix4(cartMat);
    addSpokedWheel(b, axleHubPos.x, axleHubPos.y, axleHubPos.z, 0.42, 10, 0.76, 0.28, -0.08);
    // Detached wheel lying angled on the dirt beside the cart (clear of splintered planks & rock!)
    addSpokedWheel(b, -0.64, 0.22, 0.78, 0.40, 10, Math.PI * 0.5 - 0.12, 0.35, 0.08);
    // Grounded splintered oak debris struts wedged under tilted cart, upper wheel & mule shafts (0 floats!)
    b.tubeChain([[-0.42, 0.035, 0.12], [-0.24, 1.16, -0.78], [-0.14, 1.24, -0.26], [0.45, 1.18, -0.44]], [0.038, 0.034, 0.032, 0.028], 6, PAL.oakDark);
    b.tubeChain([[1.02, 0.035, -0.20], [1.05, 0.62, -0.20]], [0.034, 0.030], 6, PAL.oakDark);
    b.tubeChain([[0.13, 0.035, 0.53], [0.13, 0.62, 0.53]], [0.032, 0.028], 6, PAL.oakDark);

    // Scattered splintered oak planks on the ground (cleanly separated from wheel, rock & each other!)
    b.box(0.54, 0.036, 0.09, PAL.oakLight, 0.18, 0.115, 0.92, 0.42);
    b.box(0.42, 0.032, 0.08, PAL.oakMid, -0.08, 0.112, 1.14, -0.28);

    // 2 Sculpted cinched burlap salt sacks spilling glistening white Aragon rock-salt crystal mounds!
    addBurlapSack(b, 0.18, 0.035, 0.56, 0.88, { hex: PAL.linen, rotY: 0.65, tipped: true, spillHex: PAL.salt });
    addBurlapSack(b, 0.54, 0.035, -0.58, 0.80, { hex: PAL.parchment, rotY: -1.1, tipped: true, spillHex: PAL.salt });

    // 2 Coopered iron-hooped oak wine casks lying beside spilled wine
    addCooperedBarrel(b, 0.66, 0.24, 0.26, 0.21, 0.50, 0, 0.52, Math.PI * 0.5 - 0.10);
    addCooperedBarrel(b, 0.86, 0.22, -0.22, 0.19, 0.46, 0, -0.45, Math.PI * 0.5 - 0.08);
  },

  // #8. Transhumance Spring-Trough & Shepherd's Tally Cairn (Abeurador dels Pastres) — Concept poi_08
  poi_shepherd_trough_cairn(b) {
    // Cobblestone apron base + staggered proud cobbles strictly outside trough & cairn footprints -> 0 Z-fighting!
    b.boxY(2.68, 0.0, 0.09, 1.82, PAL.plinth, 0, 0);
    for (let rx = -4; rx <= 4; rx++) for (let rz = -2; rz <= 2; rz++) {
      const hsh = hash(rx * 23.7 + rz * 13.1);
      if (hsh < 0.28) continue;
      const px = rx * 0.28 + (hsh - 0.5) * 0.04;
      const pz = rz * 0.34 + (hsh - 0.5) * 0.04;
      if (px > -1.42 && px < 0.42 && pz > -0.44 && pz < 0.86) continue; // skip trough & salt block zone
      if (px > 0.22 && pz > -0.68 && pz < 0.56) continue; // skip cairn zone
      b.boxY(0.20, 0.055, 0.125 + (hsh - 0.5) * 0.015, 0.22, PAL.stones[Math.floor(hsh * PAL.stones.length)], px, pz);
    }

    // ── LEFT (-X) STEPPED KARST SPRING HEADWALL & MONOLITHIC LIMESTONE TROUGH ──
    addKarstRock(b, { seed: 161, x: -0.96, yBase: 0.032, z: -0.58, w: 0.92, h: 1.24, d: 0.62, rotY: 0.10, mossy: true });
    addKarstRock(b, { seed: 162, x: -0.28, yBase: 0.032, z: -0.66, w: 0.72, h: 0.84, d: 0.52, rotY: -0.14, mossy: true });
    // Carved hollowed wooden log spring-spout projecting out over trough + pouring turquoise water stream
    b.tubeSegment([-0.86, 0.92, -0.44], [-0.56, 0.84, -0.06], 0.078, 0.068, 8, PAL.oakDark);
    b.tubeChain([[-0.56, 0.82, -0.06], [-0.48, 0.72, 0.04], [-0.44, 0.54, 0.08]], [0.036, 0.032, 0.044], 7, PAL.water, 'water');
    // Chiseled thick-walled monolithic limestone watering trough (all 4 walls grounded y=0.032, end walls 20mm below coping -> 0 Z-fighting!)
    b.boxY(1.56, 0.032, 0.22, 0.90, PAL.stones[1], -0.44, 0.16);
    b.boxY(1.44, 0.032, 0.66, 0.14, PAL.stones[2], -0.44, -0.18);
    b.boxY(1.44, 0.032, 0.66, 0.14, PAL.stones[2], -0.44, 0.50);
    b.boxY(0.14, 0.032, 0.62, 0.50, PAL.stones[3], -1.06, 0.16);
    b.boxY(0.14, 0.032, 0.62, 0.50, PAL.stones[3], 0.18, 0.16);
    // Chamfered dressed stone rim coping (staggered >= 20mm proud on all sides!)
    b.boxY(1.54, 0.64, 0.73, 0.20, PAL.quoins[0], -0.44, -0.18);
    b.boxY(1.54, 0.64, 0.73, 0.20, PAL.quoins[0], -0.44, 0.50);
    b.boxY(1.06, 0.52, 0.60, 0.48, PAL.water, -0.44, 0.16, 0, 'water');
    // Carved stone pedestal & crystalline white Aragon rock-salt lick block (clear of trough wall!)
    addKarstRock(b, { seed: 168, x: -1.16, yBase: 0.032, z: 0.72, w: 0.34, h: 0.22, d: 0.34, rotY: 0.25 });
    b.boxY(0.24, 0.19, 0.43, 0.24, PAL.salt, -1.16, 0.72, 0.25);

    // ── RIGHT (+X) AUTHENTIC MULTI-TIERED DRY-STONE SHEPHERD TALLY CAIRN ──
    const cx = 0.88, cz = -0.06;
    b.cylY(0.10, 0.28, 0.032, 1.44, 8, PAL.mortar, cx, cz);
    // Interlocking dry-stone tiers overlapped cleanly by 40mm so NO horizontal faces are within 12mm!
    const tiers = [
      { y: 0.035, r: 0.44, n: 6, h: 0.24 },
      { y: 0.21, r: 0.37, n: 6, h: 0.24 },
      { y: 0.40, r: 0.31, n: 5, h: 0.23 },
      { y: 0.59, r: 0.25, n: 5, h: 0.22 },
      { y: 0.78, r: 0.19, n: 4, h: 0.21 },
      { y: 0.97, r: 0.13, n: 3, h: 0.20 },
    ];
    tiers.forEach((t, ti) => {
      for (let k = 0; k < t.n; k++) {
        const a = (k / t.n) * Math.PI * 2 + ti * 0.88;
        addKarstRock(b, {
          seed: 317 + ti * 43 + k * 19,
          x: cx + Math.cos(a) * t.r * 0.64, yBase: t.y + (k % 2) * 0.038, z: cz + Math.sin(a) * t.r * 0.64,
          w: t.r * 0.78, h: t.h, d: t.r * 0.60, rotY: a + ti * 0.77 + k * 0.37,
          rotX: ((k + ti) % 2 ? 0.18 : -0.15), rotZ: (k % 2 ? -0.14 : 0.16),
          mossy: ti <= 1 && k % 2 === 0,
        });
      }
    });
    addKarstRock(b, { seed: 299, x: cx, yBase: 1.15, z: cz, w: 0.28, h: 0.18, d: 0.26, rotY: 0.4 });
    // 5 notched juniper shepherd's tally-sticks (talhas) bristling from summit
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      b.tubeSegment([cx, 1.18, cz], [cx + Math.cos(a) * 0.26, 1.62, cz + Math.sin(a) * 0.26], 0.020, 0.014, 5, i % 2 ? PAL.oakLight : PAL.oakMid);
    }
  },
};
