/**
 * Montaillou — Artisanal High-Detail POI Builders #9–#16
 */

import * as THREE from 'three';
import {
  PAL, hash, hexToLinRgb, addKarstRock, addCoursedMasonryBox, addRadialArch,
  addSlateGableRoof, addHippedSlateRoof, addConicalSlateRoof,
  addSpokedWheel, addCooperedBarrel, addBurlapSack, addDove,
  addLogPile, addIronLantern, addCandlestick, addSmallWindow,
} from './poi_art_helpers.mjs';

export const POI_BUILDERS_9_16 = {
  // #9. Communal Vaulted Bread Oven (Forn Comunal) — Concept poi_09
  poi_communal_bread_oven(b) {
    // Cobblestone bakehouse plaza apron
    b.boxY(3.02, 0.0, 0.12, 2.62, PAL.plinth, 0, 0);

    // Coursed limestone bakehouse body (-X) with alternating corner quoins
    addCoursedMasonryBox(b, -0.38, 0.10, 1.66, -0.22, 1.94, 1.86, { quoinRows: 6, coreColor: PAL.stones[1], seed: 90 });
    // Gable triangles
    b.prismZ(1.80, -0.22, [[-1.33, 1.62], [0.57, 1.62], [-0.38, 2.40]], PAL.stones[2]);
    // Recessed arched brick oven mouth + glowing woodfire hearth (all planes >= 22mm apart!)
    b.boxY(0.86, 0.76, 1.38, 0.12, PAL.soot, -0.38, 0.68);
    addRadialArch(b, -0.38, 0.94, 0.74, 0.34, 0.50, 0.14, 9, 'z', PAL.brick, PAL.brick[0]);
    b.boxY(1.16, 0.62, 0.70, 0.32, PAL.quoins[0], -0.38, 0.80); // hearth sill shelf
    b.ico(0.22, PAL.ember, -0.38, 0.88, 0.70, 1.35, 0.72, 0.75, 0, 0, 0, 'emissive');
    // Lower arched firewood storage vault packed with split logs
    b.boxY(0.74, 0.032, 0.56, 0.14, PAL.soot, -0.38, 0.68);
    addRadialArch(b, -0.38, 0.32, 0.73, 0.28, 0.39, 0.11, 7, 'z', PAL.stones, PAL.quoins[1]);
    addLogPile(b, -0.38, 0.09, 0.68, 4, 2, 0.34, 0.044, 0);

    // Hand-laid overlapping dark-slate gable roof + grounded corbelled dressed-stone chimney stack
    addSlateGableRoof(b, { xC: -0.38, zC: -0.22, wX: 1.98, dZ: 1.90, yEave: 1.64, yPeak: 2.44, ridgeAxis: 'z', overhangSide: 0.18, overhangGable: 0.18, courses: 6, cols: 8 });
    b.boxY(0.42, 0.032, 2.94, 0.42, PAL.stones[2], -0.38, -0.74);
    b.boxY(0.50, 2.78, 2.89, 0.50, PAL.quoins[0], -0.38, -0.74);
    b.boxY(0.56, 2.87, 2.98, 0.56, PAL.quoins[1], -0.38, -0.74);
    b.boxY(0.26, 2.92, 3.04, 0.26, PAL.soot, -0.38, -0.74);

    // Side stacked firewood rack (-X) + 2 wooden baker's peels leaned against front corner + flour tub
    addLogPile(b, -1.26, 0.09, 0.94, 4, 3, 0.46, 0.048, 0.18);
    for (const [px, pz, tilt] of [[-1.12, 0.74, 0.12], [-0.94, 0.76, -0.06]]) {
      b.boxY(0.24, 0.035, 0.42, 0.036, PAL.oakLight, px, pz, tilt);
      b.tubeSegment([px, 0.38, pz], [px + 0.08, 1.52, pz - 0.14], 0.020, 0.020, 6, PAL.oakMid);
    }
    addCooperedBarrel(b, -0.08, 0.035, 1.10, 0.16, 0.36);

    // Mortised oak baker's cooling trestle table (+X) with draped linen cloth & 5 scored golden country boules
    const tx = 0.98, tz = 0.34;
    for (const dx of [-0.34, 0.34]) {
      b.boxY(0.08, 0.032, 0.74, 0.54, PAL.oakDark, tx + dx, tz);
    }
    b.boxY(0.54, 0.032, 0.77, 0.66, PAL.oakDark, tx, tz); // grounded central trestle core -> supports side drapes & all 5 loaves!
    b.boxY(0.96, 0.70, 0.79, 0.62, PAL.oakLight, tx, tz);
    // Draped linen cloth across middle of cooling table (strictly non-coplanar with legs, core & tabletop!)
    b.boxY(0.56, 0.75, 0.84, 0.68, PAL.linen, tx, tz);
    b.boxY(0.56, 0.56, 0.73, 0.038, PAL.linen, tx, tz + 0.36);
    b.boxY(0.56, 0.56, 0.73, 0.038, PAL.linen, tx, tz - 0.36);
    // 5 scored crusty golden country loaves (all seated cleanly atop grounded trestle span)
    for (const [lx, lz, sc] of [[tx - 0.24, tz - 0.12, 1.0], [tx, tz - 0.10, 1.12], [tx + 0.22, tz - 0.08, 0.96], [tx - 0.14, tz + 0.14, 1.05], [tx + 0.16, tz + 0.14, 1.0]]) {
      b.ico(0.105 * sc, PAL.bread[Math.round(Math.abs(lx * 10)) % PAL.bread.length], lx, 0.87, lz, 1.18, 0.68, 1.02, 0, lx * 3, 0, 'matte', 1.0, 1);
    }
  },

  // #10. Roofed Stone Wash-House & Wool-Fulling Basin (Lavoir & Batan) — Concept poi_10 + Image 1 fix (HIPPED ROOF, ZERO WALL POKE-THROUGH!)
  poi_roofed_lavoir(b) {
    // Grounded flagstone lavoir deck
    b.boxY(3.28, 0.0, 0.14, 2.48, PAL.plinth, 0, 0);

    // Coursed-stone sunken wash-house basin (non-coplanar end vs long walls -> 0 Z-fighting!)
    b.boxY(2.26, 0.032, 0.50, 0.22, PAL.stones[1], -0.06, -0.72);
    b.boxY(2.26, 0.032, 0.50, 0.22, PAL.stones[1], -0.06, 0.72);
    b.boxY(0.22, 0.032, 0.48, 1.16, PAL.stones[2], -1.08, 0);
    b.boxY(0.22, 0.032, 0.48, 1.16, PAL.stones[2], 0.96, 0);
    // Dressed angled limestone scrubbing ledges (pèiras de lavar) inset 40mm clear of end basin walls -> 0 Z-fighting!
    b.box(1.74, 0.10, 0.30, PAL.quoins[0], -0.06, 0.48, 0.58, 0, 'matte', -0.34, 0);
    b.box(1.74, 0.10, 0.30, PAL.quoins[0], -0.06, 0.48, -0.58, 0, 'matte', 0.34, 0);
    // Clear turquoise spring water (inset 20mm inside basin walls -> 0 Z-fighting!) + stone water-inlet spout (-X)
    b.boxY(1.76, 0.34, 0.42, 1.10, PAL.water, -0.06, 0, 0, 'water');
    b.boxY(0.42, 0.032, 0.66, 0.34, PAL.stones[3], -1.26, 0);
    b.boxY(0.32, 0.56, 0.64, 0.14, PAL.oakDark, -1.08, 0);
    b.tubeChain([[-0.96, 0.58, 0], [-0.88, 0.48, 0], [-0.84, 0.36, 0]], [0.032, 0.028, 0.038], 6, PAL.water, 'water');

    // Open 4-post heavy oak pavilion timber frame (all 4 corner posts grounded y=0.032..2.22 -> 0 floating islands!)
    const pxL = -1.32, pxR = 1.20, pzB = -0.96, pzF = 0.96;
    const yEave = 2.18;
    for (const px of [pxL, pxR]) for (const pz of [pzB, pzF]) {
      b.boxY(0.24, 0.032, 0.24, 0.24, PAL.quoins[1], px, pz);
      b.boxY(0.16, 0.032, yEave + 0.04, 0.16, PAL.oakDark, px, pz);
      const sx = px < 0 ? 1 : -1, sz = pz < 0 ? 1 : -1;
      b.tubeSegment([px, yEave - 0.44, pz], [px + sx * 0.42, yEave - 0.02, pz], 0.042, 0.042, 6, PAL.oakMid);
      b.tubeSegment([px, yEave - 0.44, pz], [px, yEave - 0.02, pz + sz * 0.40], 0.042, 0.042, 6, PAL.oakMid);
    }
    // Perimeter oak wall-plates (non-coplanar Y depths -> 0 Z-fighting, all resting on grounded corner posts!)
    const pavX = (pxL + pxR) * 0.5;
    const pavW = pxR - pxL;
    b.boxY(pavW + 0.20, yEave - 0.14, yEave + 0.02, 0.14, PAL.oakDark, pavX, pzB);
    b.boxY(pavW + 0.20, yEave - 0.14, yEave + 0.02, 0.14, PAL.oakDark, pavX, pzF);
    b.boxY(0.14, yEave - 0.10, yEave + 0.06, (pzF - pzB) + 0.18, PAL.oakMid, pxL, 0);
    b.boxY(0.14, yEave - 0.10, yEave + 0.06, (pzF - pzB) + 0.18, PAL.oakMid, pxR, 0);

    // 4-slope hipped hand-laid dark-slate shingle roof (ZERO protruding gable wall!)
    addHippedSlateRoof(b, pavX, 0, pavW + 0.52, (pzF - pzB) + 0.52, yEave, 2.96, 1.12, 5);

    // Coopered wooden wash-tubs & wooden laundry paddles
    addCooperedBarrel(b, -1.32, 0.035, 0.48, 0.22, 0.34);
    addCooperedBarrel(b, 0.94, 0.035, -0.84, 0.20, 0.32);
    b.box(0.26, 0.032, 0.10, PAL.oakLight, -0.44, 0.54, 0.60, 0.25, 'matte', -0.34, 0);

    // Sunny-side A-frame wooden drying horse (+X) with grounded lower drying-bench & draped folded cloths (0 floats!)
    const dx = 1.46;
    b.tubeChain([[dx - 0.16, 0.035, -0.68], [dx, 1.18, -0.68], [dx + 0.16, 0.035, -0.68]], [0.035, 0.035, 0.035], 6, PAL.oakDark);
    b.tubeChain([[dx - 0.16, 0.035, 0.68], [dx, 1.18, 0.68], [dx + 0.16, 0.035, 0.68]], [0.035, 0.035, 0.035], 6, PAL.oakDark);
    b.boxY(0.06, 0.035, 1.16, 1.18, PAL.oakDark, dx, 0.0); // grounded slatted wooden drying spine -> supports all 3 cloths!
    b.cyl(0.032, 0.032, 1.46, 7, PAL.oakMid, dx, 1.16, 0, Math.PI * 0.5, 0, 0);
    for (const [cz, len, col] of [[-0.45, 0.44, PAL.indigo], [0.04, 0.48, PAL.saffron], [0.45, 0.40, PAL.linen]]) {
      b.cyl(0.056, 0.056, 0.26, 8, col, dx, 1.16, cz, Math.PI * 0.5, 0, 0);
      b.box(0.036, len, 0.24, col, dx - 0.064, 1.16 - len * 0.5, cz, 0, 'matte', 0, -0.07);
      b.box(0.036, len * 0.92, 0.24, col, dx + 0.064, 1.16 - len * 0.46, cz, 0, 'matte', 0, 0.07, 0.92);
    }
  },

  // #11. Confiscated & Boarded Heretic Ostal (Ostal Confiscat) — Concept poi_11
  poi_confiscated_ostal(b) {
    // Flagstone yard & low weathered dry-stone garden wall curbs (strictly clear of plinth, wall quoins & corner!)
    b.boxY(2.88, 0.0, 0.12, 1.88, PAL.plinth, 0, 0);
    b.boxY(0.84, 0.032, 0.44, 0.16, PAL.stones[1], -0.82, 0.80);
    b.boxY(0.16, 0.032, 0.42, 0.44, PAL.stones[2], -1.30, 0.46);

    // Coursed-stone lower ostal facade + half-timbered limewash upper gable (narrow grounded spine tucked >=95mm inside roof!)
    addCoursedMasonryBox(b, -0.10, 0.10, 1.76, -0.36, 2.38, 0.98, { quoinRows: 6, coreColor: PAL.stones[1], seed: 110 });
    b.boxY(0.38, 0.032, 2.37, 0.80, PAL.plaster[0], -0.10, -0.36);
    b.prismZ(0.84, -0.36, [[-1.26, 1.72], [1.06, 1.72], [-0.10, 2.58]], PAL.plaster[0]);
    // Half-timbered gable tie-beam, flanking queen-posts & diagonal oak braces (strictly clear of lower wall & window!)
    b.boxY(2.42, 1.72, 1.82, 0.026, PAL.oakDark, -0.10, 0.158);
    b.boxY(0.095, 1.79, 2.30, 0.028, PAL.oakDark, -0.44, 0.095);
    b.boxY(0.095, 1.79, 2.30, 0.028, PAL.oakDark, 0.24, 0.095);
    b.tubeSegment([-0.82, 1.82, 0.14], [-0.10, 2.40, 0.14], 0.034, 0.034, 5, PAL.oakDark);
    b.tubeSegment([0.62, 1.82, 0.14], [-0.10, 2.40, 0.14], 0.034, 0.034, 5, PAL.oakDark);
    addSmallWindow(b, -0.10, 2.10, 0.06, 0.34, 0.32, 1, 'z');
    addSmallWindow(b, -0.92, 1.18, 0.12, 0.30, 0.36, 1, 'z');
    // Hand-laid overlapping dark-slate gable roof
    addSlateGableRoof(b, { xC: -0.10, zC: -0.36, wX: 2.42, dZ: 1.04, yEave: 1.74, yPeak: 2.60, ridgeAxis: 'z', overhangSide: 0.18, overhangGable: 0.16, courses: 5, cols: 5 });

    // Recessed 5-plank dark-oak doorway nailed shut with crossed planks + Latin writ + crimson wax seal (all Z planes >= 18mm apart!)
    b.boxY(0.86, 0.032, 1.54, 0.18, PAL.oakDark, -0.16, 0.16); // front z=0.25
    for (let p = -2; p <= 2; p++) b.boxY(0.14, 0.14, 1.50, 0.030, p % 2 ? PAL.oakMid : PAL.oakDark, -0.16 + p * 0.155, 0.295); // 0.28..0.31
    // Two stone threshold steps + grounded oak door-brace stanchion (0.33..0.415 -> grounds writ & wax seal!)
    b.boxY(1.06, 0.032, 0.15, 0.34, PAL.quoins[0], -0.16, 0.38);
    b.boxY(0.10, 0.032, 1.16, 0.085, PAL.oakDark, -0.16, 0.372);
    // Heavy crossed confiscation boards nailed diagonally across doorway (strictly layered in Z!)
    b.box(1.12, 0.14, 0.032, PAL.oakLight, -0.16, 0.92, 0.342, 0, 'matte', 0, 0.52);
    b.box(1.12, 0.14, 0.032, PAL.oakLight, -0.16, 0.92, 0.392, 0, 'matte', 0, -0.52);
    // Parchment writ & big crimson wax Tribunal seal at intersection
    b.boxY(0.28, 0.80, 1.12, 0.020, PAL.parchment, -0.16, 0.436);
    b.cyl(0.085, 0.085, 0.024, 10, PAL.crimson, -0.16, 0.92, 0.464, Math.PI * 0.5, 0, 0);

    // Draped Yellow Tribunal Banner with inlaid crimson Occitan Cross on SAME Z plane (30mm right of threshold step -> 0 Z-fighting!)
    b.boxY(0.54, 0.032, 1.68, 0.06, PAL.oakDark, 0.68, 0.21); // 0.18..0.24 -> maxZ+0.04=0.28!
    b.cyl(0.022, 0.022, 0.62, 6, PAL.oakDark, 0.68, 1.68, 0.272, 0, 0, Math.PI * 0.5);
    const bz = 0.272; // 0.261..0.283 (>= 21mm clear of 0.24 AND <= 0.280!)
    b.boxY(0.50, 1.50, 1.64, 0.022, PAL.yellowCross, 0.68, bz);
    b.boxY(0.50, 0.84, 0.98, 0.022, PAL.yellowCross, 0.68, bz);
    b.boxY(0.072, 0.98, 1.50, 0.022, PAL.crimson, 0.68, bz);
    for (const s of [-1, 1]) {
      b.boxY(0.14, 1.22, 1.30, 0.022, PAL.crimson, 0.68 + s * 0.115, bz);
      b.boxY(0.20, 1.31, 1.49, 0.022, PAL.yellowCross, 0.68 + s * 0.145, bz);
      b.boxY(0.20, 0.99, 1.21, 0.022, PAL.yellowCross, 0.68 + s * 0.145, bz);
      b.boxY(0.055, 1.22, 1.30, 0.022, PAL.yellowCross, 0.68 + s * 0.222, bz);
    }

    // Overturned 8-spoked wooden spinning wheel & trestle in yard (-X/+Z, lifted so rim >= 0.02!)
    b.boxY(0.62, 0.032, 0.18, 0.22, PAL.oakDark, -0.82, 0.52, 0.38);
    addSpokedWheel(b, -0.92, 0.30, 0.52, 0.26, 8, 0.36, 0.28, 0.22);

    // Stone-curbed bulkhead cellar stairwell (+X/+Z) with ajar iron-strapped wooden doors
    b.boxY(0.76, 0.032, 0.46, 0.78, PAL.stones[2], 0.96, 0.44);
    b.boxY(0.56, 0.16, 0.40, 0.60, PAL.soot, 0.96, 0.44);
    b.box(0.66, 0.055, 0.70, PAL.oakDark, 0.96, 0.52, 0.40, 0, 'matte', -0.34, 0);
    b.box(0.68, 0.030, 0.07, PAL.iron, 0.96, 0.50, 0.52, 0, 'metal', -0.34, 0);
  },

  // #12. Stone Dovecote Tower & Straw-Skep Apiary Wall (Colombier & Apièr) — Concept poi_12
  poi_colombier_apiary(b) {
    // Dressed garden flagstone terrace
    b.boxY(3.18, 0.0, 0.14, 2.00, PAL.plinth, 0, 0);

    // ── LEFT (-X) CYLINDRICAL COURSED-STONE COLOMBIER DOVECOTE TOWER ──
    const tx = -0.82, tz = -0.06;
    b.cylY(0.84, 0.90, 0.032, 0.41, 16, PAL.stones[2], tx, tz);
    b.cylY(0.74, 0.78, 0.032, 2.86, 16, PAL.stones[1], tx, tz);
    // Grounded central oak timber mast up to finial
    b.cylY(0.10, 0.12, 0.032, 4.02, 8, PAL.oakDark, tx, tz);
    // Recessed arched oak access door at tower base (+Z)
    b.boxY(0.46, 0.032, 1.06, 0.14, PAL.oakDark, tx, tz + 0.74);
    addRadialArch(b, tx, 0.92, tz + 0.78, 0.22, 0.32, 0.12, 7, 'z', PAL.stones, PAL.quoins[0]);
    // Two projecting stone rat-guard string-course ledges (clear of yEave=2.84!)
    b.cylY(0.92, 0.88, 1.94, 2.04, 16, PAL.quoins[0], tx, tz);
    b.cylY(0.88, 0.84, 2.68, 2.78, 16, PAL.quoins[1], tx, tz);
    // Two staggered tiers of recessed dark pigeon flight-holes (16 holes!)
    for (let tier = 0; tier < 2; tier++) {
      const hy = tier === 0 ? 2.24 : 2.50;
      for (let i = 0; i < 8; i++) {
        const a = ((i + tier * 0.5) / 8) * Math.PI * 2;
        b.box(0.12, 0.14, 0.10, PAL.soot, tx + Math.sin(a) * 0.73, hy, tz + Math.cos(a) * 0.73, a);
      }
    }
    // Layered overlapping conical dark-slate shingle roof + iron finial + 4 sculpted perched white doves!
    addConicalSlateRoof(b, tx, tz, 0.96, 2.84, 1.12, 5);
    b.cylY(0.032, 0.048, 3.92, 4.16, 8, PAL.iron, tx, tz, 'metal');
    b.ico(0.06, PAL.brass, tx, 4.02, tz, 1, 1, 1, 0, 0, 0, 'metal');
    for (const [dx, dy, dz, yaw] of [
      [tx + 0.12, 2.06, tz + 0.74, 0.4], [tx - 0.50, 2.06, tz + 0.56, -0.8],
      [tx + 0.68, 2.06, tz + 0.30, 1.1], [tx - 0.18, 2.78, tz + 0.72, -0.2],
    ]) {
      addDove(b, dx, dy, dz, yaw);
    }

    // ── RIGHT (+X) COURSED-STONE APIÈR WALL WITH TWIN ARCHED BEE-BOLE ALCOVES ──
    addCoursedMasonryBox(b, 0.66, 0.04, 1.66, -0.18, 1.68, 0.82, { quoinRows: 5, coreColor: PAL.stones[2], seed: 120 });
    b.boxY(1.78, 1.64, 1.76, 0.92, PAL.quoins[0], 0.66, -0.18);
    // Twin Romanesque arched bee-bole recesses housing 2 shelves of 8 Lathe-coiled golden straw bee-skeps (strictly clear of corner quoins -> 0 Z-fighting!)
    for (const ax of [0.32, 1.00]) {
      b.boxY(0.50, 0.34, 1.32, 0.14, PAL.soot, ax, 0.18);
      addRadialArch(b, ax, 1.12, 0.24, 0.24, 0.34, 0.14, 7, 'z', PAL.stones, PAL.quoins[0]);
      for (const sy of [0.36, 0.80]) {
        b.boxY(0.48, sy - 0.04, sy + 0.02, 0.24, PAL.oakMid, ax, 0.16);
        for (const ox of [-0.13, 0.13]) {
          const skepPts = [
            [0.001, 0], [0.105, 0], [0.115, 0.05], [0.102, 0.09], [0.112, 0.14],
            [0.098, 0.18], [0.102, 0.22], [0.078, 0.27], [0.044, 0.31], [0.001, 0.33],
          ];
          b.lathe(skepPts, 10, ox < 0 ? PAL.straw[0] : PAL.straw[1], ax + ox, sy - 0.005, 0.14);
          b.boxY(0.040, sy + 0.04, sy + 0.10, 0.04, PAL.soot, ax + ox, 0.24);
        }
      }
    }
    // Stone-curbed blooming purple Pyrenean lavender garden beds along front (+Z, grounded curb reaches 0.24 -> 0 floats!)
    b.boxY(1.52, 0.032, 0.24, 0.56, PAL.stones[3], 0.66, 0.56);
    for (let i = 0; i < 6; i++) {
      const lx = 0.06 + i * 0.24;
      b.ico(0.16, PAL.moss[i % PAL.moss.length], lx, 0.24, 0.56, 1.1, 0.72, 1.0, 0.2, i, 0);
      for (let s = 0; s < 3; s++) {
        b.cone(0.042, 0.20, 6, PAL.lavender[(i + s) % PAL.lavender.length], lx + (s - 1) * 0.06, 0.36, 0.56 + (s % 2 ? 0.04 : -0.04));
      }
    }
  },

  // #13. Authentic Montaillou Foganha Hearth & Fireside Bench (La Foganha — Interior) — Concept poi_13
  poi_foganha_hearth(b) {
    // Dressed flagstone hearth apron
    b.boxY(1.68, 0.0, 0.10, 1.48, PAL.plinth, 0, -0.08);
    // Coursed-stone hearth piers & tall flue-backplate (-0.59..-0.11 -> 40mm clear of -0.63 & 20mm clear of -0.09, grounds arch & quoins!)
    addCoursedMasonryBox(b, -0.60, 0.032, 1.28, -0.34, 0.36, 0.68, { quoinRows: 4, coreColor: PAL.stones[1], seed: 131 });
    addCoursedMasonryBox(b, 0.60, 0.032, 1.28, -0.34, 0.36, 0.68, { quoinRows: 4, coreColor: PAL.stones[1], seed: 132 });
    // Grounded firebox flue-backplate strictly inside piers (w=0.72, z=-0.34, d=0.42 -> -0.55..-0.13, grounds upper chimney quoins cleanly!)
    b.boxY(0.72, 0.032, 2.50, 0.42, PAL.soot, 0, -0.34);
    // Brick-lined firebox arch (strictly clear of z=0.00 pier front & -0.11 backplate!) + heavy chamfered oak mantel beam on stone corbels
    addRadialArch(b, 0, 0.88, -0.06, 0.38, 0.50, 0.060, 7, 'z', PAL.brick, PAL.quoins[0]);
    for (const sx of [-0.60, 0.60]) b.boxY(0.24, 1.16, 1.30, 0.16, PAL.quoins[0], sx, 0.09);
    b.boxY(1.64, 1.26, 1.42, 0.82, PAL.oakDark, 0, -0.26);
    // Stepped/tapered coursed-stone smoke-hood & chimney breast (y=1.38..2.52)
    b.prismZ(0.68, -0.32, [[-0.78, 1.38], [0.78, 1.38], [0.46, 2.18], [-0.46, 2.18]], PAL.stones[2]);
    addCoursedMasonryBox(b, 0, 2.16, 2.52, -0.36, 0.90, 0.54, { quoinRows: 2, coreColor: PAL.stones[1], seed: 135, groundCore: false });

    // Glowing split-log fire-bed + wrought-iron andirons (chenets) + cremalh chain + Lathe-turned bellied copper cauldron!
    b.cyl(0.065, 0.072, 0.56, 7, PAL.bark[0], 0, 0.16, -0.26, 0, 0.32, Math.PI * 0.5);
    b.cyl(0.060, 0.068, 0.52, 7, PAL.bark[2], 0, 0.19, -0.24, 0, -0.45, Math.PI * 0.5);
    b.ico(0.20, PAL.ember, 0, 0.24, -0.26, 1.35, 0.72, 0.95, 0, 0, 0, 'emissive');
    for (const ax of [-0.26, 0.26]) {
      b.boxY(0.045, 0.032, 0.42, 0.045, PAL.iron, ax, -0.05, 0, 'metal');
      b.boxY(0.038, 0.12, 0.18, 0.34, PAL.iron, ax, -0.24, 0, 'metal');
      b.ico(0.048, PAL.iron, ax, 0.44, -0.05, 1, 1, 1, 0, 0, 0, 'metal');
    }
    // Iron trammel chain (cremalh) + Lathe-turned bellied copper cauldron
    b.cylY(0.018, 0.018, 0.74, 1.28, 6, PAL.iron, 0, -0.24, 'metal');
    const potPts = [
      [0.001, 0], [0.14, 0.02], [0.22, 0.10], [0.24, 0.20], [0.20, 0.30],
      [0.16, 0.35], [0.20, 0.38], [0.17, 0.38], [0.15, 0.34], [0.001, 0.30],
    ];
    b.lathe(potPts, 14, PAL.copper, 0, 0.42, -0.24, 0, 0, 0, 'metal');
    b.cyl(0.21, 0.21, 0.025, 14, PAL.iron, 0, 0.76, -0.24, 0, 0, 0, 'metal', 1, true);

    // Hanging cured hams, garlic braids & dried herb bundles tucked cleanly under mantel (grounded by piers/backplate -> 0 Z-fighting, 0 floats!)
    b.lathe([[0.001, 0], [0.09, 0.06], [0.10, 0.16], [0.055, 0.26], [0.025, 0.32], [0.001, 0.33]], 8, PAL.crimson, -0.44, 0.94, 0.04);
    b.lathe([[0.001, 0], [0.08, 0.05], [0.09, 0.14], [0.05, 0.23], [0.02, 0.28], [0.001, 0.29]], 8, PAL.brick[0], -0.26, 0.98, -0.14);
    for (let g = 0; g < 3; g++) b.ico(0.048, PAL.linen, 0.44, 1.18 - g * 0.075, 0.04, 1.0, 0.9, 1.0);
    b.cone(0.075, 0.24, 7, PAL.moss[1], 0.36, 1.12, -0.02, Math.PI, 0, 0);

    // Fireside oak settle bench (+Z) with crimson bolster cushion & stoneware wine jug
    const bz = 0.44;
    for (const bx of [-0.48, 0.48]) b.boxY(0.10, 0.032, 0.44, 0.34, PAL.oakDark, bx, bz);
    b.boxY(0.92, 0.20, 0.26, 0.06, PAL.oakDark, 0, bz);
    b.boxY(1.20, 0.42, 0.50, 0.38, PAL.oakMid, 0, bz);
    b.boxY(0.84, 0.48, 0.56, 0.30, PAL.crimson, -0.10, bz);
    b.lathe([[0.001, 0], [0.048, 0], [0.068, 0.08], [0.058, 0.14], [0.028, 0.18], [0.036, 0.21], [0.001, 0.19]], 10, PAL.terracotta, 0.44, 0.48, bz);
  },

  // #14. False-Wall Solier Hayloft & Parfait Reading Hideout (Amagatall del Solier — Interior) — Concept poi_14
  poi_solier_hideout(b) {
    // Planked oak loft deck (individual floorboards, strictly non-coplanar with base!)
    b.boxY(1.64, 0.0, 0.06, 1.22, PAL.oakDark, 0, 0);
    for (let p = -3; p <= 3; p++) b.boxY(1.56, 0.035, 0.095, 0.145, p % 2 ? PAL.oakMid : PAL.oakLight, 0, p * 0.165);

    // Timber-framed board partition walls (back, left, right) + front corner posts + overhead cross-plates (zero coplanar overlap!)
    b.boxY(1.52, 0.032, 2.02, 0.12, PAL.oakDark, 0, -0.52);
    b.boxY(0.12, 0.032, 1.96, 0.76, PAL.oakDark, -0.74, -0.06); // z=-0.44..+0.32 (>=20mm clear of back wall & front post!)
    b.boxY(0.12, 0.032, 1.96, 0.76, PAL.oakDark, 0.74, -0.06);
    b.boxY(0.11, 0.032, 1.98, 0.11, PAL.oakDark, -0.74, 0.42);
    b.boxY(0.11, 0.032, 1.98, 0.11, PAL.oakDark, 0.74, 0.42);
    b.boxY(1.66, 2.00, 2.14, 0.14, PAL.oakMid, 0, -0.52);
    b.boxY(1.66, 2.00, 2.14, 0.14, PAL.oakMid, 0, 0.42);
    for (const jx of [-0.64, 0.64]) b.boxY(0.095, 1.84, 1.93, 0.76, PAL.oakLight, jx, -0.06);

    // Center dividing false-wall partition along x=-0.04 separating left hayloft from right Parfait sanctuary!
    b.boxY(0.075, 0.032, 1.96, 0.15, PAL.oakDark, -0.04, -0.355); // grounded rear hinge jamb strip (z=-0.43..-0.28, >=22mm clear of floorboard -0.2575!)
    b.boxY(0.11, 0.032, 1.98, 0.11, PAL.oakMid, -0.04, 0.42);     // grounded front latch jamb post (z=0.365..0.475)
    b.boxY(0.075, 1.66, 1.96, 0.60, PAL.oakDark, -0.04, 0.04);    // doorway lintel header above secret opening (z=-0.26..+0.34)

    // Wrought-iron vertical hinge barrels anchored directly to the rear jamb of the center partition
    b.cylY(0.018, 0.018, 0.36, 0.50, 7, PAL.iron, -0.095, -0.26, 'metal');
    b.cylY(0.018, 0.018, 1.26, 1.40, 7, PAL.iron, -0.095, -0.26, 'metal');

    // Secret tongue-and-groove plank & Z-brace door pivoted around its REAL rear hinge pin (-0.095, -0.26), swung ajar into left hayloft!
    {
      const doorMat = new THREE.Matrix4().compose(
        new THREE.Vector3(-0.095, 0, -0.26),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.48, 0)),
        new THREE.Vector3(1, 1, 1),
      );
      const addDoorGeo = (geo, hex, bucket = 'matte', shade = 1) => {
        geo.applyMatrix4(doorMat);
        geo.computeVertexNormals();
        b.buckets[bucket].push({ geo, rgb: hexToLinRgb(hex, shade) });
      };
      // 4 distinct vertical oak planks (w=0.054 -> [-0.027..+0.027], y=0.042..1.62 grounded inside floorboards!)
      const plankBands = [[0.025, 0.140], [0.155, 0.270], [0.285, 0.400], [0.415, 0.530]];
      plankBands.forEach(([z0, z1], idx) => {
        const g = new THREE.BoxGeometry(0.054, 1.62 - 0.042, z1 - z0);
        g.translate(0, (0.042 + 1.62) * 0.5, (z0 + z1) * 0.5);
        addDoorGeo(g, idx % 2 === 0 ? PAL.oakMid : PAL.oakLight, 'matte', 0.96 + (idx % 2) * 0.06);
      });
      // Top & bottom horizontal oak ledgers on inner (+X) sanctuary face ([+0.007..+0.041], >=14mm clear of ±0.027 & strap hinges!)
      for (const ly of [0.28, 1.42]) {
        const led = new THREE.BoxGeometry(0.034, 0.085, 0.47);
        led.translate(0.024, ly, 0.278);
        addDoorGeo(led, PAL.oakDark);
      }
      // Diagonal oak Z-brace between bottom-hinge & top-latch ledgers on inner (+X) face ([+0.007..+0.041])
      const pA = new THREE.Vector3(0.024, 0.32, 0.07);
      const pB = new THREE.Vector3(0.024, 1.38, 0.48);
      const zDir = new THREE.Vector3().subVectors(pB, pA);
      const zMid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
      const zBrace = new THREE.BoxGeometry(0.034, zDir.length(), 0.068);
      zBrace.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), zDir.clone().normalize()),
      ));
      zBrace.translate(zMid.x, zMid.y, zMid.z);
      addDoorGeo(zBrace, PAL.oakDark);
      // 2 wrought-iron strap hinges on outer (-X) hayloft face ([-0.041..-0.007], >=14mm clear of planks & Z-brace!)
      for (const hy of [0.43, 1.33]) {
        const st = new THREE.BoxGeometry(0.034, 0.048, 0.38);
        st.translate(-0.024, hy, 0.19);
        addDoorGeo(st, PAL.iron, 'metal');
      }
      // Wrought-iron pull-ring handle near latch edge on outer (-X) face
      const ring = new THREE.TorusGeometry(0.042, 0.011, 6, 12);
      ring.rotateY(Math.PI * 0.5);
      ring.translate(-0.048, 0.88, 0.46);
      addDoorGeo(ring, PAL.iron, 'metal');
    }

    // Outer left loft: twine-bound stacked golden hay bales tucked against far-left wall (>=140mm clear of open door!)
    for (const [hx, hy0, hy1, hz, ry, col] of [
      [-0.50, 0.035, 0.40, -0.22, 0.06, PAL.straw[0]],
      [-0.51, 0.48, 0.82, -0.24, -0.10, PAL.straw[1]],
    ]) {
      b.boxY(0.32, hy0, hy1, 0.38, col, hx, hz, ry);
      const ca = Math.cos(ry), sa = Math.sin(ry);
      for (const tx of [-0.08, 0.08]) {
        b.boxY(0.028, Math.max(0.035, hy0 - 0.022), hy1 + 0.022, 0.43, PAL.rope, hx + tx * ca, hz - tx * sa, ry);
      }
    }
    // Wooden loft ladder (6 rungs) leaned against left front beam (>=120mm in front of open door tip!)
    b.tubeSegment([-0.58, 0.035, 0.56], [-0.58, 2.06, 0.34], 0.026, 0.026, 6, PAL.oakLight);
    b.tubeSegment([-0.28, 0.035, 0.56], [-0.28, 2.06, 0.34], 0.026, 0.026, 6, PAL.oakLight);
    for (let r = 0; r < 6; r++) {
      const f = (r + 0.7) / 6.5;
      b.cyl(0.018, 0.018, 0.32, 6, PAL.oakMid, -0.43, 0.035 + f * 2.02, 0.56 - f * 0.22, 0, 0, Math.PI * 0.5);
    }
    // 3-tine wrought-iron pitchfork leaned against hay bales (clear of open door!)
    b.tubeSegment([-0.34, 0.34, 0.04], [-0.36, 1.54, -0.26], 0.018, 0.018, 6, PAL.oakLight);
    b.boxY(0.22, 0.28, 0.33, 0.034, PAL.iron, -0.34, 0.04, 0.2, 'metal');
    for (const tx of [-0.08, 0, 0.08]) b.cylY(0.008, 0.012, 0.04, 0.29, 5, PAL.iron, -0.34 + tx, 0.04, 'metal');

    // Hidden right Parfait sanctuary (now 100% open & visible from the front cutout!): bedroll + candle chest + Gospel lectern + stool
    b.boxY(0.46, 0.035, 0.22, 0.40, PAL.straw[2], 0.38, -0.24);
    b.boxY(0.28, 0.035, 0.48, 0.30, PAL.oakDark, 0.52, 0.12);
    addCandlestick(b, 0.625, 0.455, 0.12, 0.85);
    // X-frame oak Gospel lectern with open illuminated parchment codex (grounded column reaches 1.02 -> 0 floats!)
    const lx = 0.20, lz = -0.08;
    b.boxY(0.38, 0.035, 1.02, 0.26, PAL.oakMid, lx, lz);
    b.box(0.44, 0.055, 0.34, PAL.oakLight, lx, 0.94, lz, 0, 'matte', 0.36, 0);
    b.box(0.36, 0.024, 0.25, PAL.leather, lx, 0.995, lz + 0.018, 0, 'matte', 0.36, 0);
    b.box(0.15, 0.026, 0.23, PAL.parchment, lx - 0.085, 1.032, lz + 0.030, 0, 'matte', 0.36, 0.06);
    b.box(0.15, 0.026, 0.23, PAL.parchment, lx + 0.085, 1.032, lz + 0.030, 0, 'matte', 0.36, -0.06);
    b.box(0.08, 0.020, 0.08, PAL.crimson, lx - 0.095, 1.076, lz + 0.015, 0, 'matte', 0.36, 0.06);
    // 3-legged turned wooden stool
    const sx = 0.34, sz = 0.32;
    b.cylY(0.16, 0.16, 0.38, 0.44, 10, PAL.oakLight, sx, sz);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      b.tubeSegment([sx + Math.cos(a) * 0.13, 0.035, sz + Math.sin(a) * 0.13], [sx + Math.cos(a) * 0.08, 0.40, sz + Math.sin(a) * 0.08], 0.022, 0.020, 6, PAL.oakDark);
    }
  },

  // #15. Rock-Cut Smuggler's Trapdoor & Cheese/Wine Vault (Cava Sosterranha) — Concept poi_15
  poi_smuggler_cellar(b) {
    // Dressed flagstone cellar vault surround framing recessed stepped tunnel shaft (strictly non-coplanar!)
    b.boxY(1.62, 0.0, 0.22, 1.42, PAL.stones[1], 0, 0);
    // Recessed dark shaft & 3 descending stone steps into the bypass tunnel (each step >= 22mm below 0.22!)
    b.boxY(0.86, 0.035, 0.25, 0.84, PAL.soot, -0.26, 0.12);
    b.boxY(0.76, 0.14, 0.29, 0.20, PAL.quoins[0], -0.26, 0.42);
    b.boxY(0.76, 0.10, 0.24, 0.20, PAL.stones[2], -0.26, 0.20);
    b.boxY(0.76, 0.06, 0.19, 0.20, PAL.stones[3], -0.26, -0.02);
    // Stone curb trim around hatch opening
    b.boxY(0.98, 0.19, 0.30, 0.10, PAL.quoins[0], -0.26, 0.56);
    b.boxY(0.98, 0.19, 0.30, 0.10, PAL.quoins[0], -0.26, -0.32);

    // Heavy planked oak trapdoor propped open at ~64 deg with iron strap hinges, pull-ring & iron stay-bar
    const hx = -0.26, hz = -0.30, ang = -1.12;
    b.boxY(0.06, 0.032, 0.74, 0.06, PAL.iron, hx, hz - 0.12, 0, 'metal'); // grounded rear doorstop stanchion (supports pull-ring!)
    b.box(0.88, 0.075, 0.88, PAL.oakDark, hx, 0.54, hz - 0.14, 0, 'matte', ang, 0);
    for (const sx of [-0.28, 0.28]) {
      b.box(0.08, 0.115, 0.84, PAL.iron, hx + sx, 0.54, hz - 0.14, 0, 'metal', ang, 0);
    }
    b.addGeo(new THREE.TorusGeometry(0.055, 0.014, 6, 12), PAL.iron, 'metal', hx, 0.76, hz - 0.06, 0.3, 0, 0);
    b.tubeSegment([hx + 0.42, 0.20, hz + 0.24], [hx + 0.42, 0.68, hz - 0.08], 0.016, 0.016, 5, PAL.iron, 'metal');

    // Timber barrel-rack cradle holding 2 coopered oak wine casks (+X/-Z, upright strictly clear of barrel end caps -> 0 Z-fighting!)
    b.boxY(0.56, 0.032, 0.28, 0.48, PAL.oakDark, 0.48, -0.34);
    b.boxY(0.44, 0.032, 0.88, 0.06, PAL.oakDark, 0.34, -0.38);
    addCooperedBarrel(b, 0.48, 0.42, -0.36, 0.20, 0.48, 0, 0.18, Math.PI * 0.5);
    addCooperedBarrel(b, 0.48, 0.78, -0.36, 0.16, 0.42, 0, -0.14, Math.PI * 0.5);

    // 3-tier pegged pine cheese-aging shelf (+X/+Z) with grounded backboard & center upright (0 Z-fighting, 0 floats!)
    const cx = 0.50, cz = 0.36;
    b.boxY(0.54, 0.032, 0.96, 0.036, PAL.oakDark, cx, cz - 0.27);
    b.boxY(0.055, 0.032, 0.96, 0.34, PAL.oakDark, cx, cz);
    for (const dx of [-0.25, 0.25]) for (const dz of [-0.20, 0.20]) {
      b.boxY(0.052, 0.032, 0.96, 0.052, PAL.oakMid, cx + dx, cz + dz);
    }
    for (const sy of [0.28, 0.58, 0.88]) {
      b.boxY(0.62, sy - 0.03, sy + 0.02, 0.32, PAL.oakLight, cx, cz);
      b.cylY(0.11, 0.11, sy - 0.005, sy + 0.11, 12, PAL.cheese[0], cx - 0.13, cz);
      b.cylY(0.10, 0.10, sy - 0.005, sy + 0.10, 12, PAL.cheese[1], cx + 0.13, cz);
    }

    // Cinched smuggler burlap sack & warm wrought-iron cage lantern seated on a grounded stone lantern block!
    addBurlapSack(b, -0.60, 0.18, -0.44, 0.54, { hex: PAL.linen, rotY: 0.5 });
    b.boxY(0.22, 0.032, 0.44, 0.22, PAL.stones[2], -0.63, 0.54);
    addIronLantern(b, -0.63, 0.24, 0.54, 0.92);
  },

  // #16. Sacristy Ledger Chest & Altar Burial Slab (Sagristia & Lausa Funerària) — Concept poi_16
  poi_sacristy_burial_slab(b) {
    // Coursed church flagstone sanctuary floor
    b.boxY(1.82, 0.0, 0.10, 1.52, PAL.plinth, 0, 0);

    // Mengarde Clergue's carved limestone burial floor-slab (-X/+Z) with bevelled border & Occitan cross-fleury relief
    b.boxY(0.84, 0.032, 0.26, 1.12, PAL.stones[1], -0.36, 0.16);
    b.boxY(0.72, 0.15, 0.245, 1.00, PAL.quoins[0], -0.36, 0.16);
    // Incised fleury cross relief (arms staggered by 22mm so intersection never Z-fights!)
    b.boxY(0.09, 0.24, 0.30, 0.64, PAL.stones[3], -0.36, 0.18);
    b.boxY(0.42, 0.275, 0.335, 0.09, PAL.stones[3], -0.36, 0.04);
    for (const [fx, fz] of [[-0.36, -0.14], [-0.36, 0.50], [-0.57, 0.04], [-0.15, 0.04]]) {
      b.ico(0.055, PAL.quoins[0], fx, 0.30, fz, 1.0, 0.45, 1.0);
    }
    b.ico(0.09, PAL.moss[1], -0.14, 0.26, 0.54, 1.2, 0.45, 0.85);

    // Adjacent pried-up priest-hole flagstone (+X/+Z) revealing dark subterranean cache shaft
    b.boxY(0.48, 0.035, 0.14, 0.46, PAL.soot, 0.54, 0.44);
    b.boxY(0.50, 0.165, 0.245, 0.48, PAL.quoins[1], 0.66, 0.50, 0.28);

    // Carved Romanesque limestone credence altar (-Z) — all Z faces strictly separated by >= 22mm -> 0 Z-fighting & 0 floats!
    b.boxY(1.42, 0.032, 0.20, 0.72, PAL.stones[2], -0.04, -0.44); // altar predella step (-0.80..-0.08)
    b.boxY(1.18, 0.032, 1.00, 0.58, PAL.stones[1], -0.04, -0.42); // grounded core (-0.71..-0.13)
    // Twin Romanesque front colonnette pillars with bases & capitals (at z=-0.20 -> -0.27..-0.13? No, -0.21 -> -0.275..-0.145!)
    for (const px of [-0.46, 0.38]) {
      b.boxY(0.16, 0.17, 0.29, 0.13, PAL.quoins[0], px, -0.21);
      b.cylY(0.062, 0.068, 0.27, 0.84, 10, PAL.quoins[1], px, -0.21);
      b.boxY(0.17, 0.80, 0.93, 0.14, PAL.quoins[0], px, -0.21);
    }
    // Moulded limestone mensa altar slab + draped linen altar cloth with golden fringe (strictly >= 22mm apart!)
    b.boxY(1.42, 0.91, 1.02, 0.58, PAL.quoins[0], -0.04, -0.44); // -0.73..-0.15
    b.boxY(1.26, 0.99, 1.06, 0.64, PAL.linen, -0.04, -0.44); // -0.76..-0.12
    b.boxY(1.26, 0.73, 1.00, 0.030, PAL.linen, -0.04, -0.098);
    b.boxY(1.26, 0.65, 0.705, 0.028, PAL.brass, -0.04, -0.082, 0, 'metal');
    // Carved stone retable backplate (-0.79..-0.61 -> 1-hop grounds all 4 candlesticks & censer at -0.56!)
    b.boxY(1.30, 0.032, 1.54, 0.18, PAL.stones[2], -0.04, -0.70);
    for (const cx of [-0.56, -0.34, 0.26, 0.48]) {
      addCandlestick(b, cx, 1.035, -0.565, 0.92);
    }
    // Hanging brass thurible censer from iron wall bracket on retable
    b.boxY(0.04, 1.42, 1.46, 0.22, PAL.iron, -0.04, -0.60, 0, 'metal');
    b.cylY(0.012, 0.012, 1.18, 1.44, 5, PAL.brass, -0.04, -0.57, 'metal');
    b.lathe([[0.001, 0], [0.05, 0.02], [0.085, 0.09], [0.075, 0.14], [0.03, 0.20], [0.001, 0.22]], 10, PAL.brass, -0.04, 1.06, -0.57, 0, 0, 0, 'metal');

    // Domed-lid wrought-iron-strapped oak Parish Register & Tribunal Ledger chest (+X, lid 20mm inset from body -> 0 Z-fighting!)
    const rx = 0.56, rz = 0.04;
    b.boxY(0.60, 0.032, 0.42, 0.42, PAL.oakDark, rx, rz);
    b.cyl(0.20, 0.20, 0.55, 10, PAL.oakMid, rx, 0.42, rz, 0, 0, Math.PI * 0.5);
    for (const sx of [-0.20, 0.20]) b.boxY(0.055, 0.052, 0.62, 0.46, PAL.iron, rx + sx, rz, 0, 'metal');
    b.boxY(0.10, 0.30, 0.42, 0.036, PAL.brass, rx, rz + 0.235, 0, 'metal');
    // Open parchment Parish Register book resting atop chest lid
    b.boxY(0.32, 0.60, 0.66, 0.24, PAL.parchment, rx, rz, 0.14);
  },
};
