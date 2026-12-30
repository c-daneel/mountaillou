/**
 * Montaillou — Houdini-Style Procedural Rock Cliff Generator CLI
 * --------------------------------------------------------------
 * Usage:
 *   node scripts/cliff_generator_cli.mjs --region=montaillou --preset=pyrenean_karst
 *   node scripts/cliff_generator_cli.mjs --bounds=660,500,740,560 --blockScale=1.2 --strataStepping=0.75 --out=out.glb
 *   node scripts/cliff_generator_cli.mjs --selection=faces.json --preset=craggy_slate --out=custom_cliff.glb
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const ROOT = path.resolve('D:/Montaillou');
const args = Object.fromEntries(
  process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => {
    const eq = a.indexOf('=');
    return eq > 0 ? [a.slice(2, eq), a.slice(eq + 1)] : [a.slice(2), 'true'];
  }),
);

const tmp = path.join(os.tmpdir(), `mont_cliff_cli_${process.pid}_${Date.now()}.mjs`);
await esbuild.build({
  stdin: {
    contents: `
      export {
        selectCliffFaces, generateCliffGeometryFromSelection,
        cloneCliffPresetParams, clampCliffParams, CLIFF_PRESET_MAP,
      } from './src/engine/ProceduralCliffBuilder.ts';
      export { ensureZoneTerrainUnpacked } from './src/world/worldMath.ts';
    `,
    resolveDir: ROOT,
    loader: 'ts',
  },
  bundle: true, format: 'esm', platform: 'node', outfile: tmp, logLevel: 'silent',
});

function writeSimpleVColGlb(outPath, geometry) {
  const pos = geometry.getAttribute('position').array;
  const nrm = geometry.getAttribute('normal').array;
  const colF = geometry.getAttribute('color').array;
  const nv = pos.length / 3;
  const colU8 = new Uint8Array(nv * 4);
  for (let i = 0; i < nv; i++) {
    colU8[i * 4] = Math.max(0, Math.min(255, Math.round(colF[i * 3] * 255)));
    colU8[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(colF[i * 3 + 1] * 255)));
    colU8[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(colF[i * 3 + 2] * 255)));
    colU8[i * 4 + 3] = 255;
  }
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nv; i++) {
    for (let k = 0; k < 3; k++) {
      const v = pos[i * 3 + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  const pBuf = Buffer.from(pos.buffer, pos.byteOffset, pos.byteLength);
  const nBuf = Buffer.from(nrm.buffer, nrm.byteOffset, nrm.byteLength);
  const cBuf = Buffer.from(colU8.buffer, colU8.byteOffset, colU8.byteLength);
  const binRaw = Buffer.concat([pBuf, nBuf, cBuf]);
  const binPad = (4 - (binRaw.length % 4)) % 4;
  const bin = binPad ? Buffer.concat([binRaw, Buffer.alloc(binPad)]) : binRaw;
  const gltf = {
    asset: { version: '2.0', generator: 'Montaillou ProceduralCliffBuilder CLI' },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'ProceduralRockCliff' }],
    materials: [{ name: 'VCol_matte', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.92 } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, material: 0, mode: 4 }] }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: pBuf.length, target: 34962 },
      { buffer: 0, byteOffset: pBuf.length, byteLength: nBuf.length, target: 34962 },
      { buffer: 0, byteOffset: pBuf.length + nBuf.length, byteLength: cBuf.length, target: 34962 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: nv, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count: nv, type: 'VEC3' },
      { bufferView: 2, componentType: 5121, normalized: true, count: nv, type: 'VEC4' },
    ],
  };
  const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonBuf = jsonPad ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonRaw;
  const totalLen = 12 + 8 + jsonBuf.length + 8 + bin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(totalLen, 8);
  const jHdr = Buffer.alloc(8); jHdr.writeUInt32LE(jsonBuf.length, 0); jHdr.writeUInt32LE(0x4e4f534a, 4);
  const bHdr = Buffer.alloc(8); bHdr.writeUInt32LE(bin.length, 0); bHdr.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(outPath, Buffer.concat([header, jHdr, jsonBuf, bHdr, bin]));
}

try {
  const mod = await import(pathToFileURL(tmp).href);
  const preset = args.preset || 'auto_regional';
  const baseParams = mod.cloneCliffPresetParams(preset);
  const overridePatch = {};
  for (const k of Object.keys(baseParams)) if (args[k] !== undefined) overridePatch[k] = Number(args[k]);
  const params = mod.clampCliffParams(overridePatch, baseParams);

  let faces, ow = null;
  if (args.selection) {
    faces = JSON.parse(fs.readFileSync(args.selection, 'utf8'));
  } else {
    const world = JSON.parse(fs.readFileSync(path.join(ROOT, 'world/world_data.json'), 'utf8'));
    ow = world.zones.overworld;
    mod.ensureZoneTerrainUnpacked(ow);
    const filter = { minSlope: params.slopeThreshold };
    if (args.region) filter.regionIds = new Set(args.region.split(','));
    if (args.bounds) {
      const [x0, z0, x1, z1] = args.bounds.split(',').map(Number);
      filter.bounds = { x0, z0, x1, z1 };
    }
    faces = mod.selectCliffFaces(ow, filter);
  }
  const t0 = performance.now();
  const lodTier = args.lod === '3' ? 3 : args.lod === '2' ? 2 : args.lod === '1' ? 1 : 0;
  const out = mod.generateCliffGeometryFromSelection(faces, params, { preset, lodTier, zone: ow ?? undefined });
  const ms = (performance.now() - t0).toFixed(1);
  console.log(`CLIFF_GEN_OK: preset=${preset} faces=${faces.length} rocks=${out.rockCount} tris=${out.triCount} time=${ms}ms`);
  if (args.out && out.triCount > 0) {
    writeSimpleVColGlb(path.resolve(args.out), out.geometry);
    console.log(`WROTE_GLB: ${path.resolve(args.out)}`);
  }
  out.geometry.dispose();
} finally {
  if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
}
