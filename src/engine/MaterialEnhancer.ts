import * as THREE from 'three';
import { assetUrl } from '../core/dataLoader';
import { isTreeAssetName, sharedTreeUniforms } from './TreeTextureStyles';

export const MAX_WORLD_FIELD_LIGHTS = 128;
const LG_DIM = 64, LG_CELL = 8.0, LI_W = 256, LI_H = 64, LI_CAP = LI_W * LI_H;
export const worldLightFieldData = new Float32Array(MAX_WORLD_FIELD_LIGHTS * 2 * 4);
export const worldLightFieldTex = new THREE.DataTexture(worldLightFieldData, MAX_WORLD_FIELD_LIGHTS, 2, THREE.RGBAFormat, THREE.FloatType);
const worldLightGridData = new Uint8Array(LG_DIM * LG_DIM * 4), worldLightIndexData = new Uint8Array(LI_CAP * 4);
const worldLightGridTex = new THREE.DataTexture(worldLightGridData, LG_DIM, LG_DIM, THREE.RGBAFormat, THREE.UnsignedByteType);
const worldLightIndexTex = new THREE.DataTexture(worldLightIndexData, LI_W, LI_H, THREE.RGBAFormat, THREE.UnsignedByteType);
for (const t of [worldLightFieldTex, worldLightGridTex, worldLightIndexTex]) {
  t.minFilter = t.magFilter = THREE.NearestFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = false; t.flipY = false; t.needsUpdate = true;
}
const lgFdCnt = new Uint8Array(LG_DIM * LG_DIM), lgExCnt = new Uint8Array(LG_DIM * LG_DIM);
const lgBase = new Uint16Array(LG_DIM * LG_DIM), lgFdWr = new Uint16Array(LG_DIM * LG_DIM), lgExWr = new Uint16Array(LG_DIM * LG_DIM);

export const worldLightFieldUniforms = {
  uWorldLightTex: { value: worldLightFieldTex }, uWorldLightRange: { value: new THREE.Vector2(0, 0) },
  uWorldLightGridTex: { value: worldLightGridTex }, uWorldLightIndexTex: { value: worldLightIndexTex },
  uWorldLightGridOrigin: { value: new THREE.Vector3(0, 0, 1 / LG_CELL) },
};

export function rebuildWorldLightClusterGrid(focusX: number, focusZ: number, splitIdx: number, totalCount: number): void {
  const ox = Math.floor(focusX / LG_CELL) * LG_CELL - LG_DIM * LG_CELL * 0.5, oz = Math.floor(focusZ / LG_CELL) * LG_CELL - LG_DIM * LG_CELL * 0.5;
  worldLightFieldUniforms.uWorldLightGridOrigin.value.set(ox, oz, 1 / LG_CELL);
  lgFdCnt.fill(0); lgExCnt.fill(0);
  if (totalCount <= 0) { worldLightGridData.fill(0); worldLightGridTex.needsUpdate = true; return; }
  const invC = 1 / LG_CELL, maxC = LG_DIM - 1;
  const scanCells = (fn: (i: number, c: number, isExactField: boolean) => void) => {
    for (let i = 0; i < totalCount; i++) {
      const o = i * 4, lx = worldLightFieldData[o], lz = worldLightFieldData[o + 2], rBase = worldLightFieldData[o + 3], rBase2 = rBase * rBase, rW = rBase * 1.35, rW2 = rW * rW, isFld = i >= splitIdx;
      const gx0 = Math.max(0, Math.floor((lx - rW - ox) * invC)), gx1 = Math.min(maxC, Math.floor((lx + rW - ox) * invC));
      const gz0 = Math.max(0, Math.floor((lz - rW - oz) * invC)), gz1 = Math.min(maxC, Math.floor((lz + rW - oz) * invC));
      for (let gz = gz0; gz <= gz1; gz++) {
        const cz0 = oz + gz * LG_CELL, dz = lz < cz0 ? cz0 - lz : lz > cz0 + LG_CELL ? lz - (cz0 + LG_CELL) : 0, dz2 = dz * dz, row = gz * LG_DIM;
        for (let gx = gx0; gx <= gx1; gx++) {
          const cx0 = ox + gx * LG_CELL, dx = lx < cx0 ? cx0 - lx : lx > cx0 + LG_CELL ? lx - (cx0 + LG_CELL) : 0, d2 = dx * dx + dz2;
          if (d2 <= rW2) fn(i, row + gx, isFld && d2 <= rBase2);
        }
      }
    }
  };
  scanCells((_, c, isExactField) => { if (isExactField) { if (lgFdCnt[c] < 24) lgFdCnt[c]++; } else if (lgExCnt[c] < 20) lgExCnt[c]++; });
  let cursor = 0;
  for (let c = 0; c < LG_DIM * LG_DIM; c++) {
    const avail = LI_CAP - cursor, fUse = Math.min(lgFdCnt[c], avail), eUse = Math.min(lgExCnt[c], avail - fUse), o = c * 4;
    lgBase[c] = cursor; lgFdWr[c] = cursor; lgExWr[c] = cursor + fUse;
    worldLightGridData[o] = cursor & 255; worldLightGridData[o + 1] = cursor >> 8; worldLightGridData[o + 2] = eUse; worldLightGridData[o + 3] = fUse;
    cursor += fUse + eUse;
  }
  scanCells((i, c, isExactField) => {
    const co = c * 4;
    if (isExactField) { const w = lgFdWr[c]; if (w < lgBase[c] + worldLightGridData[co + 3]) { worldLightIndexData[w * 4] = i; lgFdWr[c] = w + 1; } }
    else { const w = lgExWr[c]; if (w < lgBase[c] + worldLightGridData[co + 3] + worldLightGridData[co + 2]) { worldLightIndexData[w * 4] = i; lgExWr[c] = w + 1; } }
  });
  worldLightGridTex.needsUpdate = true; worldLightIndexTex.needsUpdate = true;
}

export const WORLD_LIGHT_FIELD_PARS_GLSL = `
uniform sampler2D uWorldLightTex, uWorldLightGridTex, uWorldLightIndexTex;
uniform vec2 uWorldLightRange; uniform vec3 uWorldLightGridOrigin;
int fetchClusterLightIdx(int idx) {
  return int(texelFetch(uWorldLightIndexTex, ivec2(idx & 255, idx >> 8), 0).r * 255.0 + 0.5);
}
ivec4 sampleLightCell(vec3 wPos) {
  vec2 g = (wPos.xz - uWorldLightGridOrigin.xy) * uWorldLightGridOrigin.z;
  if (g.x < 0.0 || g.x >= 64.0 || g.y < 0.0 || g.y >= 64.0) return ivec4(0);
  return ivec4(texelFetch(uWorldLightGridTex, ivec2(int(g.x), int(g.y)), 0) * 255.0 + 0.5);
}
vec3 evalWorldLightField(vec3 wPos, vec3 wNorm, float startIdx, float endIdx) {
  if (endIdx <= startIdx + 0.5) return vec3(0.0);
  ivec4 cell = sampleLightCell(wPos); if (cell.a <= 0) return vec3(0.0);
  int base = cell.r + (cell.g << 8);
  vec3 acc = vec3(0.0), nrm = length(wNorm) > 1e-4 ? normalize(wNorm) : vec3(0.0, 1.0, 0.0);
  for (int k = 0; k < 24; k++) {
    if (k >= cell.a) break;
    int li = fetchClusterLightIdx(base + k);
    vec4 posRad = texelFetch(uWorldLightTex, ivec2(li, 0), 0); vec3 dVec = posRad.xyz - wPos;
    float rad = posRad.w, d2 = dot(dVec, dVec); if (d2 >= rad * rad) continue;
    float d = sqrt(d2), t = 1.0 - d / max(rad, 0.1);
    acc += texelFetch(uWorldLightTex, ivec2(li, 1), 0).rgb * (clamp(dot(nrm, dVec / max(d, 0.001)), 0.0, 1.0) * 0.68 + 0.32) * ((t * t) / (1.0 + 0.28 * d + 0.11 * d2));
  }
  return acc;
}
`;

export interface BatchedMaterialSet {
  matte: THREE.MeshLambertMaterial; bark: THREE.MeshLambertMaterial; flock: THREE.MeshLambertMaterial; flag: THREE.MeshLambertMaterial;
  metal: THREE.MeshPhongMaterial; emissive: THREE.MeshBasicMaterial; water: THREE.MeshPhongMaterial;
}

let cachedDetailTex: THREE.Texture | null = null, cachedFlockTex: THREE.Texture | null = null;
let sharedEmissiveMat: THREE.MeshBasicMaterial | null = null, sharedEntityMatteMat: THREE.MeshLambertMaterial | null = null, sharedEntityMetalMat: THREE.MeshPhongMaterial | null = null;
let cachedBatchedSet: BatchedMaterialSet | null = null, currentEmissiveBoost = 1.55, currentHeroBrightness = 1.16;
let batchedWaterTimeUniform: { value: number } | null = null, batchedFlagTimeUniform: { value: number } | null = null;
export function setBatchedWaterTime(t: number): void {
  if (batchedWaterTimeUniform) batchedWaterTimeUniform.value = t;
  if (batchedFlagTimeUniform) batchedFlagTimeUniform.value = t;
}
export function getFlagWindDisplacementSample(uRaw: number, vRaw: number, timeSec: number, phase = 0): { along: number; lat: number; lift: number } {
  const u = Math.max(0, Math.min(1, uRaw)), v = Math.max(-1, Math.min(1, vRaw)), env = u * (0.30 + 0.70 * u), gust = 0.96 + 0.24 * Math.sin(timeSec * 1.65 + phase * 0.6);
  const fw1 = Math.sin(u * 5.6 - timeSec * 7.2 + phase), fw2 = Math.sin(u * 11.2 - timeSec * 11.8 + v * 1.15 + phase * 1.7), fw3 = Math.sin(u * 17.0 - timeSec * 16.4 - v * 0.8 + phase * 2.3) * u;
  return {
    along: 0.036 + u * 0.96 - 0.030 * env * (fw1 * fw1 + 0.4 * fw2 * fw2),
    lat: (env * gust * (0.155 * fw1 + 0.055 * fw2 + 0.022 * fw3)) || 0,
    lift: (env * (-0.036 * (2.0 - gust) + 0.034 * Math.sin(u * 6.4 - timeSec * 7.6 + phase + 1.1) + 0.016 * v * fw2)) || 0,
  };
}
function loadRepeatTex(url: string): THREE.Texture {
  const tex = new THREE.TextureLoader().load(assetUrl(url), (l) => { l.needsUpdate = true; });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true; return tex;
}
export const getDetailTexture = (): THREE.Texture => (cachedDetailTex ??= loadRepeatTex('./textures/detail_triplanar.png'));
export const getFlockDetailTexture = (): THREE.Texture => (cachedFlockTex ??= loadRepeatTex('./textures/tree_flock_detail.png'));
export function getSharedEmissiveMaterial(): THREE.MeshBasicMaterial {
  return (sharedEmissiveMat ??= new THREE.MeshBasicMaterial({ name: 'VCol_emissive_shared', color: new THREE.Color(currentEmissiveBoost, currentEmissiveBoost, currentEmissiveBoost), vertexColors: true, toneMapped: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
}
export function setEmissiveGlowBoost(boost: number): void { currentEmissiveBoost = boost; sharedEmissiveMat?.color.setRGB(boost, boost, boost); }
export function setHeroBrightnessBoost(boost: number): void { currentHeroBrightness = boost; sharedEntityMatteMat?.color.setRGB(boost, boost, boost); }

const NO_SHADOW_EXACT = new Set([
  'kit_stepping_stone_ford', 'prop_mine_rail_track', 'dng_mine_rail_curve_switch', 'dng_crypt_ritual_floor_dais',
  'prop_wildflower_bush_cluster', 'prop_flowerbed_shrub_planter', 'prop_laundry_garden_patch', 'kit_wheat_field_patch',
  'prop_cobble_road_Border', 'prop_wooden_plank_walkway', 'prop_dungeon_rubble_bones',
]);
const NO_SHADOW_SUBS = ['moss_pad', 'pebble'];

export function shouldAssetCastShadow(assetName: string): boolean {
  return !assetName.startsWith('foliage_') && !NO_SHADOW_EXACT.has(assetName) && !NO_SHADOW_SUBS.some((s) => assetName.includes(s));
}

function attachFastWeatheringShader(mat: THREE.MeshLambertMaterial | THREE.MeshPhongMaterial, opts: { detailStrength: number; mossStrength: number; contactAO: number; foliageRich: number; cacheKey: string }): void {
  const detailTex = getDetailTexture(); mat.customProgramCacheKey = () => `${opts.cacheKey}_wl1`;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uDetailTex: { value: detailTex }, uDetailStr: { value: opts.detailStrength }, uMossStr: { value: opts.mossStrength }, uContactAO: { value: opts.contactAO }, uFoliageRich: { value: opts.foliageRich }, ...worldLightFieldUniforms });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uMossStr, uContactAO, uFoliageRich;\nvarying vec2 vMontDetUV; varying float vMontMossUp, vMontShade; varying vec3 vMontWPos, vMontWNorm;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvec4 montLocalPos = vec4(transformed, 1.0); vec3 montLocalNorm = objectNormal;\n#ifdef USE_BATCHING\nmontLocalPos = batchingMatrix * montLocalPos; montLocalNorm = mat3(batchingMatrix) * montLocalNorm;\n#endif\n#ifdef USE_INSTANCING\nmontLocalPos = instanceMatrix * montLocalPos; montLocalNorm = mat3(instanceMatrix) * montLocalNorm;\n#endif\n`
        + `vec4 montWp = modelMatrix * montLocalPos; vMontWPos = montWp.xyz; vMontDetUV = (montWp.xz + vec2(montWp.y * 0.65, -montWp.y * 0.45)) * 0.32;\n`
        + `vec3 montWorldNorm = mat3(modelMatrix) * montLocalNorm; vMontWNorm = (dot(montWorldNorm, montWorldNorm) > 1e-6 ? normalize(montWorldNorm) : vec3(0.0, 1.0, 0.0));\nvMontMossUp = uMossStr > 0.001 ? smoothstep(0.58, 0.92, vMontWNorm.y) * uMossStr : 0.0; vMontShade = uFoliageRich * mix(1.0 - uContactAO, 1.0, smoothstep(-0.05, 0.52, transformed.y));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uDetailTex; uniform float uDetailStr;\nvarying vec2 vMontDetUV; varying float vMontMossUp, vMontShade; varying vec3 vMontWPos, vMontWNorm;\n${WORLD_LIGHT_FIELD_PARS_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nvec3 dTex = texture2D(uDetailTex, vMontDetUV).rgb; float grainVal = (dTex.r * 0.65 + dTex.g * 0.35) - 0.5;\ndiffuseColor.rgb *= (1.0 + grainVal * uDetailStr * 1.45) * mix(vec3(0.97, 0.98, 1.01), vec3(1.03, 1.00, 0.96), dTex.b);\nif (vMontMossUp > 0.001) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.31, 0.16), vMontMossUp * smoothstep(0.48, 0.80, dTex.b)); diffuseColor.rgb *= vMontShade;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\nreflectedLight.directDiffuse += diffuseColor.rgb * evalWorldLightField(vMontWPos, vMontWNorm, uWorldLightRange.x, uWorldLightRange.y) * 0.36;`);
  };
  mat.needsUpdate = true;
}

function attachTreeCanopyShader(mat: THREE.MeshLambertMaterial): void {
  const flockTex = getFlockDetailTexture(); mat.customProgramCacheKey = () => 'mont_tree_canopy_v3_wl1';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uFlockTex: { value: flockTex }, ...sharedTreeUniforms, ...worldLightFieldUniforms });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec2 aTreeMeta;\nvarying vec3 vFlockLocalPos, vMontWPos, vMontWNorm; varying vec2 vTreeMeta; varying float vFlockUp;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvFlockLocalPos = transformed; vTreeMeta = aTreeMeta; vec4 flockLp = vec4(transformed, 1.0); vec3 flockNorm = objectNormal;\n#ifdef USE_BATCHING\nflockLp = batchingMatrix * flockLp; flockNorm = mat3(batchingMatrix) * flockNorm;\n#endif\n#ifdef USE_INSTANCING\nflockLp = instanceMatrix * flockLp; flockNorm = mat3(instanceMatrix) * flockNorm;\n#endif\n`
        + `vMontWPos = (modelMatrix * flockLp).xyz; vec3 flockWN = mat3(modelMatrix) * flockNorm; vMontWNorm = (dot(flockWN, flockWN) > 1e-6 ? normalize(flockWN) : vec3(0.0, 1.0, 0.0)); vFlockUp = vMontWNorm.y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uFlockTex, uTreeCanopyTex;\nuniform vec3 uConiferDark, uConiferLit, uBroadDark, uBroadLit, uGoldDark, uGoldLit, uRussetDark, uRussetLit, uTreeSunDir;\nuniform vec4 uTreeParamsA, uTreeParamsB;\nvarying vec3 vFlockLocalPos, vMontWPos, vMontWNorm; varying vec2 vTreeMeta; varying float vFlockUp;\n${WORLD_LIGHT_FIELD_PARS_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nbool isPureClassic = uTreeParamsB.w > 0.5 && abs(uTreeParamsA.x - 1.0) < 0.01 && uTreeParamsA.z < 0.01 && abs(uTreeParamsA.w - 1.0) < 0.01;\n`
        + `if (isPureClassic) {\n  vec2 uvA = (vFlockLocalPos.xz + vec2(vFlockLocalPos.y * 0.72, -vFlockLocalPos.y * 0.58)) * 1.45, uvB = (vFlockLocalPos.xy * 2.15 + vec2(-vFlockLocalPos.z * 1.15, vFlockLocalPos.z * 1.05));\n`
        + `  vec3 fA = texture2D(uFlockTex, uvA).rgb, fB = texture2D(uFlockTex, uvB).rgb; float clumpShade = (fA.r * 0.65 + fB.r * 0.35) - 0.5, granule = (fA.g * 0.62 + fB.g * 0.38) - 0.5;\n`
        + `  float sunSpeck = smoothstep(0.52, 0.90, fA.b * 0.6 + fB.b * 0.4) * smoothstep(0.0, 0.75, vFlockUp);\n`
        + `  diffuseColor.rgb *= (1.0 + clumpShade * 0.28 + granule * 0.44 + sunSpeck * 0.16) * mix(vec3(0.92, 0.96, 1.03), vec3(1.05, 1.03, 0.95), clamp(vFlockUp * 0.5 + 0.5, 0.0, 1.0));\n} else {\n`
        + `  float detK = uTreeParamsA.x, invScale = 1.0 / max(0.35, uTreeParamsA.y), harmK = uTreeParamsA.z, depthK = uTreeParamsA.w;\n  bool isConifer = vTreeMeta.x < 0.5; vec2 uv1, uv2; float pat = 0.5, tip = 0.0, h0 = 0.5, hU = 0.5, hV = 0.5;\n`
        + `  if (isConifer) {\n    float ang = atan(vFlockLocalPos.x, vFlockLocalPos.z + 1e-5) * 0.1591549 + 0.5;\n    uv1 = vec2(ang * 2.4 * invScale, vFlockLocalPos.y * 0.42 * uTreeParamsB.x * invScale); uv2 = uv1 * 2.15 + vec2(0.37, 0.19);\n`
        + `    vec4 s1 = texture2D(uTreeCanopyTex, uv1), s2 = texture2D(uTreeCanopyTex, uv2); pat = s1.g * 0.68 + s2.g * 0.32; tip = s1.b * 0.65 + s2.b * 0.35; h0 = s1.a;\n`
        + `    hU = texture2D(uTreeCanopyTex, uv1 + vec2(0.014, 0.0)).a; hV = texture2D(uTreeCanopyTex, uv1 + vec2(0.0, 0.014)).a;\n`
        + `  } else {\n    uv1 = (vFlockLocalPos.xz + vec2(vFlockLocalPos.y * 0.62, -vFlockLocalPos.y * 0.48)) * 0.34 * invScale;\n    uv2 = (vFlockLocalPos.xy * 0.54 + vec2(-vFlockLocalPos.z, vFlockLocalPos.z) * 0.32) * invScale;\n`
        + `    vec4 s1 = texture2D(uTreeCanopyTex, uv1), s2 = texture2D(uTreeCanopyTex, uv2); pat = s1.r * 0.65 + s2.r * 0.35; tip = s1.b * 0.6 + s2.b * 0.4; h0 = s1.a * 0.65 + s2.a * 0.35;\n`
        + `    hU = texture2D(uTreeCanopyTex, uv1 + vec2(0.014, 0.0)).a; hV = texture2D(uTreeCanopyTex, uv1 + vec2(0.0, 0.014)).a;\n  }\n`
        + `  vec3 nrm = normalize(vMontWNorm); float fMix = uTreeParamsB.y;\n  if (fMix > 0.01) {\n    vec3 geoN = cross(dFdx(vMontWPos), dFdy(vMontWPos)); float gLen = length(geoN);\n`
        + `    if (gLen > 1e-5) { geoN /= gLen; if (dot(geoN, nrm) < 0.0) geoN = -geoN; nrm = normalize(mix(nrm, geoN, fMix)); }\n  }\n`
        + `  vec3 upRef = abs(nrm.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0), tangU = normalize(cross(upRef, nrm)), tangV = cross(nrm, tangU);\n`
        + `  vec3 bumpN = normalize(nrm + (tangU * (h0 - hU) + tangV * (h0 - hV)) * (5.6 * depthK * detK));\n`
        + `  float sunDot = dot(bumpN, uTreeSunDir) * 0.5 + 0.5, crownAO = mix(1.0 - 0.34 * depthK, 1.0 + 0.16 * depthK, smoothstep(0.06, 0.92, vTreeMeta.y));\n`
        + `  float shadeVal = clamp(pat * 0.54 + sunDot * 0.46, 0.0, 1.0); if (uTreeParamsB.z > 0.5) shadeVal = mix(shadeVal, floor(shadeVal * 3.5 + 0.5) / 3.5, 0.68);\n`
        + `  vec3 rawC = diffuseColor.rgb; float paleMask = smoothstep(0.46, 0.78, min(rawC.r, min(rawC.g, rawC.b))), isGreen = smoothstep(-0.01, 0.06, rawC.g - rawC.r * 1.05), isGold = smoothstep(0.32, 0.68, rawC.g / max(rawC.r, 0.01));\n`
        + `  vec3 dCol = mix(mix(uRussetDark, uGoldDark, isGold), isConifer ? uConiferDark : uBroadDark, isGreen), lCol = mix(mix(uRussetLit, uGoldLit, isGold), isConifer ? uConiferLit : uBroadLit, isGreen);\n`
        + `  vec3 palCol = mix(dCol, lCol, clamp((shadeVal - 0.5) * (1.15 * detK) + 0.5, 0.0, 1.0)), rawTex = rawC * (1.0 + (pat - 0.5) * 0.78 * detK + (sunDot - 0.5) * 0.54 * depthK);\n`
        + `  float reliefMul = mix(1.0, 0.62 + 0.76 * sunDot, clamp(fMix * 0.85 + 0.28 * depthK, 0.0, 1.0));\n`
        + `  vec3 col = mix(rawTex, palCol, clamp(harmK, 0.0, 1.0) * (1.0 - paleMask)) * crownAO * reliefMul * (1.0 + tip * 0.28 * detK * smoothstep(0.15, 0.85, sunDot));\n`
        + `  if (uTreeParamsB.z > 0.5) col *= mix(vec3(0.76, 0.86, 1.12), vec3(1.14, 1.05, 0.86), smoothstep(0.18, 0.82, sunDot)); diffuseColor.rgb = col;\n}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\nreflectedLight.directDiffuse += diffuseColor.rgb * evalWorldLightField(vMontWPos, vMontWNorm, uWorldLightRange.x, uWorldLightRange.y) * 0.38;`);
  };
  mat.needsUpdate = true;
}
function attachTreeBarkShader(mat: THREE.MeshLambertMaterial): void {
  const detailTex = getDetailTexture(); mat.customProgramCacheKey = () => 'mont_tree_bark_v1_wl1';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uDetailTex: { value: detailTex }, ...sharedTreeUniforms, ...worldLightFieldUniforms });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec2 aTreeMeta;\nvarying vec3 vBarkLocalPos, vMontWPos, vMontWNorm; varying vec2 vTreeMeta, vMontDetUV;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvBarkLocalPos = transformed; vTreeMeta = aTreeMeta; vec4 bLp = vec4(transformed, 1.0); vec3 bNorm = objectNormal;\n#ifdef USE_BATCHING\nbLp = batchingMatrix * bLp; bNorm = mat3(batchingMatrix) * bNorm;\n#endif\n#ifdef USE_INSTANCING\nbLp = instanceMatrix * bLp; bNorm = mat3(instanceMatrix) * bNorm;\n#endif\n`
        + `vec4 bWp = modelMatrix * bLp; vMontWPos = bWp.xyz; vMontDetUV = (bWp.xz + vec2(bWp.y * 0.65, -bWp.y * 0.45)) * 0.32; vec3 bWN = mat3(modelMatrix) * bNorm; vMontWNorm = dot(bWN, bWN) > 1e-6 ? normalize(bWN) : vec3(0.0, 1.0, 0.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uDetailTex, uTreeBarkTex;\nuniform vec3 uBarkDark, uBarkLit, uBirchCol, uTreeSunDir;\nuniform vec4 uTreeParamsA, uTreeParamsB;\nvarying vec3 vBarkLocalPos, vMontWPos, vMontWNorm; varying vec2 vTreeMeta, vMontDetUV;\n${WORLD_LIGHT_FIELD_PARS_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nif (uTreeParamsB.w > 0.5 && uTreeParamsA.z < 0.01) {\n  vec3 dTex = texture2D(uDetailTex, vMontDetUV).rgb; diffuseColor.rgb *= (1.0 + ((dTex.r * 0.65 + dTex.g * 0.35) - 0.5) * 0.14) * mix(0.77, 1.0, smoothstep(-0.05, 0.52, vBarkLocalPos.y));\n} else {\n`
        + `  float ang = atan(vBarkLocalPos.x, vBarkLocalPos.z + 1e-5) * 0.1591549 + 0.5, depthK = uTreeParamsA.w, detK = uTreeParamsA.x;\n  vec2 bUv = vec2(ang * 2.2, vBarkLocalPos.y * 0.58); vec4 bS = texture2D(uTreeBarkTex, bUv);\n`
        + `  float hU = texture2D(uTreeBarkTex, bUv + vec2(0.016, 0.0)).a, furrowLit = 1.0 + (bS.a - hU) * 1.4 * depthK;\n  bool isBirch = vTreeMeta.x > 1.5;\n`
        + `  vec3 barkPal = isBirch ? uBirchCol * (0.28 + 0.72 * bS.g) : mix(uBarkDark, uBarkLit, clamp((bS.r - 0.5) * detK + 0.5, 0.0, 1.0));\n`
        + `  vec3 rawBark = diffuseColor.rgb * (0.68 + 0.64 * (isBirch ? bS.g : bS.r));\n  vec3 col = mix(rawBark, barkPal, clamp(uTreeParamsA.z, 0.0, 1.0)) * furrowLit;\n`
        + `  float rootMoss = smoothstep(0.28, 0.02, vTreeMeta.y) * bS.b * 0.58;\n  col = mix(col, vec3(0.18, 0.25, 0.13), rootMoss) * mix(0.76, 1.04, smoothstep(0.0, 0.35, vTreeMeta.y));\n  diffuseColor.rgb = col;\n}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\nreflectedLight.directDiffuse += diffuseColor.rgb * evalWorldLightField(vMontWPos, vMontWNorm, uWorldLightRange.x, uWorldLightRange.y) * 0.36;`);
  };
  mat.needsUpdate = true;
}
function attachFlagWindShader(mat: THREE.MeshLambertMaterial): void {
  const detailTex = getDetailTexture(), uFlagTime = (batchedFlagTimeUniform = { value: 0 }); mat.customProgramCacheKey = () => 'mont_flag_wind_v1_wl1';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uDetailTex: { value: detailTex }, uFlagTime, ...worldLightFieldUniforms });
    const vNorm = `#include <beginnormal_vertex>\nmat4 flagBM = mat4(1.0);\n#ifdef USE_BATCHING\nflagBM = batchingMatrix;\n#endif\n#ifdef USE_INSTANCING\nflagBM = instanceMatrix;\n#endif\n`
      + `mat4 flagWM = modelMatrix * flagBM; vec3 flagPoleW = flagWM[3].xyz; float flagPhase = dot(flagPoleW.xz, vec2(0.37, 0.23)) + flagPoleW.y * 0.41;\n`
      + `float flagWindAng = 0.24 + 0.14 * sin(uFlagTime * 0.38 + flagPhase * 0.25); vec3 flagWorldWind = vec3(cos(flagWindAng), 0.0, sin(flagWindAng));\n`
      + `vec2 flagDir = vec2(dot(flagWorldWind, normalize(flagWM[0].xyz)), dot(flagWorldWind, normalize(flagWM[2].xyz))); float flagDirLen = length(flagDir); flagDir = flagDirLen > 1e-4 ? (flagDir / flagDirLen) : vec2(1.0, 0.0); vec2 flagPerp = vec2(-flagDir.y, flagDir.x);\n`
      + `float flagU = clamp((position.x - 0.036) / 0.96, 0.0, 1.0), flagV = clamp(position.y / 0.30, -1.0, 1.0), flagEnv = flagU * (0.30 + 0.70 * flagU), flagGust = 0.96 + 0.24 * sin(uFlagTime * 1.65 + flagPhase * 0.6);\n`
      + `float fw1 = sin(flagU * 5.6 - uFlagTime * 7.2 + flagPhase), fw2 = sin(flagU * 11.2 - uFlagTime * 11.8 + flagV * 1.15 + flagPhase * 1.7), fw3 = sin(flagU * 17.0 - uFlagTime * 16.4 - flagV * 0.8 + flagPhase * 2.3) * flagU;\n`
      + `float flagLat = flagEnv * flagGust * (0.155 * fw1 + 0.055 * fw2 + 0.022 * fw3), flagLift = flagEnv * (-0.036 * (2.0 - flagGust) + 0.034 * sin(flagU * 6.4 - uFlagTime * 7.6 + flagPhase + 1.1) + 0.016 * flagV * fw2), flagAlong = position.x - 0.030 * flagEnv * (fw1 * fw1 + 0.4 * fw2 * fw2);\n`
      + `vec3 flagDispPos = vec3(flagAlong * flagDir.x + (position.z + flagLat) * flagPerp.x, position.y + flagLift, flagAlong * flagDir.y + (position.z + flagLat) * flagPerp.y);\n`
      + `float dFw1 = 5.6 * cos(flagU * 5.6 - uFlagTime * 7.2 + flagPhase), dFw2 = 11.2 * cos(flagU * 11.2 - uFlagTime * 11.8 + flagV * 1.15 + flagPhase * 1.7);\n`
      + `float slopeLat = flagGust * (((0.30 + 1.40 * flagU) / 0.96) * (0.155 * fw1 + 0.055 * fw2) + (flagEnv / 0.96) * (0.155 * dFw1 + 0.055 * dFw2));\n`
      + `vec2 rotNxz = objectNormal.x * flagDir + objectNormal.z * flagPerp - (objectNormal.z * slopeLat) * flagDir; objectNormal = normalize(vec3(rotNxz.x, objectNormal.y, rotNxz.y)); vFlagFoldShade = clamp(1.0 + 0.16 * slopeLat * sign(position.z + 1e-5), 0.78, 1.22);`;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uFlagTime; varying vec2 vMontDetUV; varying vec3 vMontWPos, vMontWNorm; varying float vFlagFoldShade;`)
      .replace('#include <beginnormal_vertex>', vNorm)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed = flagDispPos; vMontWPos = (flagWM * vec4(transformed, 1.0)).xyz; vMontDetUV = vec2(position.x, position.y) * 2.4; vec3 montWorldNorm = mat3(flagWM) * objectNormal; vMontWNorm = dot(montWorldNorm, montWorldNorm) > 1e-6 ? normalize(montWorldNorm) : vec3(0.0, 1.0, 0.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uDetailTex; varying vec2 vMontDetUV; varying vec3 vMontWPos, vMontWNorm; varying float vFlagFoldShade;\n${WORLD_LIGHT_FIELD_PARS_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nvec3 dTex = texture2D(uDetailTex, vMontDetUV).rgb; diffuseColor.rgb *= (1.0 + ((dTex.r * 0.6 + dTex.g * 0.4) - 0.5) * 0.14) * vFlagFoldShade;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\nreflectedLight.directDiffuse += diffuseColor.rgb * evalWorldLightField(vMontWPos, vMontWNorm, uWorldLightRange.x, uWorldLightRange.y) * 0.42;`);
  };
  mat.needsUpdate = true;
}
export function getBatchedWorldMaterials(): BatchedMaterialSet {
  if (cachedBatchedSet) return cachedBatchedSet;
  const matte = new THREE.MeshLambertMaterial({ name: 'Batched_Matte_Lambert', color: 0xffffff, vertexColors: true });
  attachFastWeatheringShader(matte, { detailStrength: 0.095, mossStrength: 0.085, contactAO: 0.23, foliageRich: 0.96, cacheKey: 'mont_lambert_v7' });
  const bark = new THREE.MeshLambertMaterial({ name: 'Batched_Bark_Lambert', color: 0xffffff, vertexColors: true }); attachTreeBarkShader(bark);
  const flock = new THREE.MeshLambertMaterial({ name: 'Batched_Flock_Lambert', color: 0xffffff, vertexColors: true }); attachTreeCanopyShader(flock);
  const flag = new THREE.MeshLambertMaterial({ name: 'Batched_Flag_Lambert', color: 0xffffff, vertexColors: true }); flag.userData.shared = true; attachFlagWindShader(flag);
  const metal = new THREE.MeshPhongMaterial({ name: 'Batched_Metal_Phong', color: 0xffffff, vertexColors: true, specular: new THREE.Color(0xcbd5e1), shininess: 68, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  attachFastWeatheringShader(metal, { detailStrength: 0.075, mossStrength: 0, contactAO: 0.18, foliageRich: 1, cacheKey: 'mont_phong_v7' });
  const water = new THREE.MeshPhongMaterial({ name: 'Batched_Water_Phong', color: 0xffffff, vertexColors: true, specular: new THREE.Color(0xcceeff), shininess: 112 });
  const uWaterTime = (batchedWaterTimeUniform = { value: 0 });
  water.customProgramCacheKey = () => 'mont_water_phong_v3_wl1';
  water.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uWaterTime, ...worldLightFieldUniforms });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWatPos; varying vec3 vWatNorm;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvec4 wlp = vec4(transformed, 1.0);\n#ifdef USE_BATCHING\nwlp = batchingMatrix * wlp;\n#endif\n#ifdef USE_INSTANCING\nwlp = instanceMatrix * wlp;\n#endif\nvWatPos = (modelMatrix * wlp).xyz; vWatNorm = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uWaterTime; varying vec3 vWatPos; varying vec3 vWatNorm;\n${WORLD_LIGHT_FIELD_PARS_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nfloat isFall = 1.0 - abs(vWatNorm.y), w1 = sin(vWatPos.y * 14.0 + uWaterTime * 7.5 + vWatPos.x * 5.0 + vWatPos.z * 5.0), w2 = sin((vWatPos.x * 8.5 - vWatPos.z * 7.5) + uWaterTime * 4.2) * cos((vWatPos.x * 6.5 + vWatPos.z * 9.0) - uWaterTime * 3.4);\n`
        + `float foam = isFall * smoothstep(0.35, 0.92, w1 * 0.65 + 0.35) * 0.42 + (1.0 - isFall) * smoothstep(0.45, 0.95, w2) * 0.22; diffuseColor.rgb = mix(diffuseColor.rgb * (0.94 + 0.08 * w2), vec3(0.84, 0.95, 1.0), clamp(foam, 0.0, 0.55));`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\nreflectedLight.directDiffuse += diffuseColor.rgb * evalWorldLightField(vWatPos, vWatNorm, uWorldLightRange.x, uWorldLightRange.y) * 0.36;`);
  };
  return (cachedBatchedSet = { matte, bark, flock, flag, metal, emissive: getSharedEmissiveMaterial(), water });
}
export function classifyMaterialBucket(mat: THREE.Material | THREE.Material[]): 'matte' | 'bark' | 'flock' | 'flag' | 'metal' | 'emissive' | 'water' | 'special' {
  if (Array.isArray(mat)) return 'special';
  if (mat === sharedEmissiveMat || mat.name === 'VCol_emissive_shared') return 'emissive';
  const name = (mat.name || '').toLowerCase();
  if (name.includes('vcol_emissive') || name.includes('vcol_em_')) return 'emissive';
  if (name.includes('vcol_bark') || name === 'batched_bark_lambert') return 'bark';
  if (name.includes('vcol_flock') || name === 'batched_flock_lambert') return 'flock';
  if (name.includes('vcol_flag') || name === 'batched_flag_lambert') return 'flag';
  if ((mat as THREE.MeshLambertMaterial).isMeshLambertMaterial) { const lm = mat as THREE.MeshLambertMaterial; return !lm.map && !lm.transparent && lm.opacity >= 0.96 && lm.vertexColors ? 'matte' : 'special'; }
  if ((mat as THREE.MeshPhongMaterial).isMeshPhongMaterial) { const pm = mat as THREE.MeshPhongMaterial; return pm.name === 'Batched_Water_Phong' ? 'water' : !pm.map && !pm.transparent && pm.opacity >= 0.96 && pm.vertexColors ? 'metal' : 'special'; }
  const std = mat as THREE.MeshStandardMaterial;
  if (!std.isMeshStandardMaterial || std.map || std.alphaMap || std.transparent || std.opacity < 0.96 || !std.vertexColors) return 'special';
  const emLum = std.emissive ? std.emissive.r * 0.3 + std.emissive.g * 0.59 + std.emissive.b * 0.11 : 0;
  return emLum > 0.06 ? 'emissive' : (std.metalness ?? 0) > 0.45 ? 'metal' : (std.roughness ?? 0.8) < 0.28 ? 'water' : 'matte';
}
function getSharedEntityMatteMaterial(): THREE.MeshLambertMaterial {
  if (!sharedEntityMatteMat) {
    sharedEntityMatteMat = new THREE.MeshLambertMaterial({ name: 'Entity_Matte_Lambert', color: new THREE.Color(currentHeroBrightness, currentHeroBrightness, currentHeroBrightness), vertexColors: true });
    attachFastWeatheringShader(sharedEntityMatteMat, { detailStrength: 0.05, mossStrength: 0, contactAO: 0.12, foliageRich: 1, cacheKey: 'mont_entity_lambert_v7' });
  }
  return sharedEntityMatteMat;
}
function getSharedEntityMetalMaterial(): THREE.MeshPhongMaterial {
  return (sharedEntityMetalMat ??= new THREE.MeshPhongMaterial({ name: 'Entity_Metal_Phong', color: 0xffffff, vertexColors: true, specular: new THREE.Color(0xdbeafe), shininess: 76, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
}

export function enhanceModelMaterials(root: THREE.Object3D, assetName: string): void {
  const castShadow = shouldAssetCastShadow(assetName), isTree = isTreeAssetName(assetName);
  const isCharacter = assetName.startsWith('fantasy_') || assetName.startsWith('npc_') || assetName.startsWith('enemy_');
  const emissiveMat = getSharedEmissiveMaterial(), entityMatteMat = getSharedEntityMatteMaterial();
  const entityMetalMat = getSharedEntityMetalMaterial(), batchedMats = getBatchedWorldMaterials();

  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadow; mesh.receiveShadow = true;
    const rawMat = mesh.material;
    if (!Array.isArray(rawMat) && rawMat) {
      const mName = (rawMat.name || '').toLowerCase();
      if (mName.includes('vcol_emissive') || mName.includes('vcol_em_') || mName.includes('_emissive')) {
        mesh.material = emissiveMat; mesh.castShadow = false; mesh.receiveShadow = false; return;
      }
      if (mName.includes('vcol_flock')) { mesh.material = batchedMats.flock; return; }
      if (mName.includes('vcol_flag')) { mesh.material = batchedMats.flag; mesh.castShadow = false; return; }
      const std = rawMat as THREE.MeshStandardMaterial;
      if (std.isMeshStandardMaterial && !std.transparent && std.opacity >= 0.96) {
        const emLum = std.emissive ? std.emissive.r * 0.3 + std.emissive.g * 0.59 + std.emissive.b * 0.11 : 0;
        const isMetal = (std.metalness ?? 0) > 0.45;
        const isWaterPart = (std.roughness ?? 0.8) < 0.28 && !isMetal && Boolean(std.color && std.color.b > std.color.r * 1.15);
        if (isWaterPart && !std.map && std.vertexColors) { mesh.material = batchedMats.water; return; }
        if (emLum <= 0.06 && !isWaterPart) {
          if (!std.map && std.vertexColors) {
            if (isMetal) { mesh.material = isCharacter ? entityMetalMat : batchedMats.metal; return; }
            mesh.material = isCharacter ? entityMatteMat : isTree ? batchedMats.bark : batchedMats.matte; return;
          }
          if (std.map && !isMetal) {
            mesh.material = new THREE.MeshLambertMaterial({ name: std.name, color: std.color.clone(), map: std.map, vertexColors: std.vertexColors, side: std.side });
            std.dispose(); return;
          }
        }
      }
    }
    for (const m of Array.isArray(rawMat) ? rawMat : [rawMat]) {
      const mat = m as THREE.MeshStandardMaterial;
      if (mat?.isMeshStandardMaterial) { mat.envMap = null; mat.envMapIntensity = 0; }
    }
  });
}
