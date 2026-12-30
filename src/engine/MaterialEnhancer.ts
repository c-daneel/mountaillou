import * as THREE from 'three';
import { assetUrl } from '../core/dataLoader';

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
  matte: THREE.MeshLambertMaterial; flock: THREE.MeshLambertMaterial;
  metal: THREE.MeshPhongMaterial; emissive: THREE.MeshBasicMaterial; water: THREE.MeshPhongMaterial;
}

let cachedDetailTex: THREE.Texture | null = null, cachedFlockTex: THREE.Texture | null = null;
let sharedEmissiveMat: THREE.MeshBasicMaterial | null = null, sharedEntityMatteMat: THREE.MeshLambertMaterial | null = null, sharedEntityMetalMat: THREE.MeshPhongMaterial | null = null;
let cachedBatchedSet: BatchedMaterialSet | null = null, currentEmissiveBoost = 1.55, currentHeroBrightness = 1.16, batchedWaterTimeUniform: { value: number } | null = null;
export function setBatchedWaterTime(t: number): void { if (batchedWaterTimeUniform) batchedWaterTimeUniform.value = t; }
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
  const detailTex = getDetailTexture();
  mat.customProgramCacheKey = () => `${opts.cacheKey}_wl1`;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uDetailTex: { value: detailTex }, uDetailStr: { value: opts.detailStrength },
      uMossStr: { value: opts.mossStrength }, uContactAO: { value: opts.contactAO },
      uFoliageRich: { value: opts.foliageRich }, ...worldLightFieldUniforms,
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uMossStr, uContactAO, uFoliageRich;\nvarying vec2 vMontDetUV; varying float vMontMossUp, vMontShade; varying vec3 vMontWPos, vMontWNorm;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 montLocalPos = vec4(transformed, 1.0); vec3 montLocalNorm = objectNormal;
        #ifdef USE_BATCHING
          montLocalPos = batchingMatrix * montLocalPos; montLocalNorm = mat3(batchingMatrix) * montLocalNorm;
        #endif
        #ifdef USE_INSTANCING
          montLocalPos = instanceMatrix * montLocalPos; montLocalNorm = mat3(instanceMatrix) * montLocalNorm;
        #endif
        vec4 montWp = modelMatrix * montLocalPos; vMontWPos = montWp.xyz;
        vMontDetUV = (montWp.xz + vec2(montWp.y * 0.65, -montWp.y * 0.45)) * 0.32;
        vec3 montWorldNorm = mat3(modelMatrix) * montLocalNorm;
        vMontWNorm = (dot(montWorldNorm, montWorldNorm) > 1e-6 ? normalize(montWorldNorm) : vec3(0.0, 1.0, 0.0));
        vMontMossUp = uMossStr > 0.001 ? smoothstep(0.58, 0.92, vMontWNorm.y) * uMossStr : 0.0;
        vMontShade = uFoliageRich * mix(1.0 - uContactAO, 1.0, smoothstep(-0.05, 0.52, transformed.y));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uDetailTex; uniform float uDetailStr;\nvarying vec2 vMontDetUV; varying float vMontMossUp, vMontShade; varying vec3 vMontWPos, vMontWNorm;\n${WORLD_LIGHT_FIELD_PARS_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 dTex = texture2D(uDetailTex, vMontDetUV).rgb; float grainVal = (dTex.r * 0.65 + dTex.g * 0.35) - 0.5;
        diffuseColor.rgb *= (1.0 + grainVal * uDetailStr * 1.45) * mix(vec3(0.97, 0.98, 1.01), vec3(1.03, 1.00, 0.96), dTex.b);
        if (vMontMossUp > 0.001) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.31, 0.16), vMontMossUp * smoothstep(0.48, 0.80, dTex.b));
        diffuseColor.rgb *= vMontShade;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse += diffuseColor.rgb * evalWorldLightField(vMontWPos, vMontWNorm, uWorldLightRange.x, uWorldLightRange.y) * 0.36;`);
  };
  mat.needsUpdate = true;
}

function attachHobbyFlockShader(mat: THREE.MeshLambertMaterial): void {
  const flockTex = getFlockDetailTexture();
  mat.customProgramCacheKey = () => 'mont_hobby_flock_v2_wl1';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uFlockTex: { value: flockTex }, ...worldLightFieldUniforms });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vFlockLocalPos, vMontWPos, vMontWNorm; varying float vFlockUp;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFlockLocalPos = transformed; vec4 flockLp = vec4(transformed, 1.0); vec3 flockNorm = objectNormal;
        #ifdef USE_BATCHING
          flockLp = batchingMatrix * flockLp; flockNorm = mat3(batchingMatrix) * flockNorm;
        #endif
        #ifdef USE_INSTANCING
          flockLp = instanceMatrix * flockLp; flockNorm = mat3(instanceMatrix) * flockNorm;
        #endif
        vMontWPos = (modelMatrix * flockLp).xyz;
        vec3 flockWN = mat3(modelMatrix) * flockNorm;
        vMontWNorm = (dot(flockWN, flockWN) > 1e-6 ? normalize(flockWN) : vec3(0.0, 1.0, 0.0));
        vFlockUp = vMontWNorm.y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uFlockTex;\nvarying vec3 vFlockLocalPos, vMontWPos, vMontWNorm; varying float vFlockUp;\n${WORLD_LIGHT_FIELD_PARS_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 uvA = (vFlockLocalPos.xz + vec2(vFlockLocalPos.y * 0.72, -vFlockLocalPos.y * 0.58)) * 1.45;
        vec2 uvB = (vFlockLocalPos.xy * 2.15 + vec2(-vFlockLocalPos.z * 1.15, vFlockLocalPos.z * 1.05));
        vec3 fA = texture2D(uFlockTex, uvA).rgb, fB = texture2D(uFlockTex, uvB).rgb;
        float clumpShade = (fA.r * 0.65 + fB.r * 0.35) - 0.5, granule = (fA.g * 0.62 + fB.g * 0.38) - 0.5;
        float sunSpeck = smoothstep(0.52, 0.90, fA.b * 0.6 + fB.b * 0.4) * smoothstep(0.0, 0.75, vFlockUp);
        vec3 tint = mix(vec3(0.92, 0.96, 1.03), vec3(1.05, 1.03, 0.95), clamp(vFlockUp * 0.5 + 0.5, 0.0, 1.0));
        diffuseColor.rgb *= (1.0 + clumpShade * 0.28 + granule * 0.44 + sunSpeck * 0.16) * tint;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse += diffuseColor.rgb * evalWorldLightField(vMontWPos, vMontWNorm, uWorldLightRange.x, uWorldLightRange.y) * 0.38;`);
  };
  mat.needsUpdate = true;
}
export function getBatchedWorldMaterials(): BatchedMaterialSet {
  if (cachedBatchedSet) return cachedBatchedSet;
  const matte = new THREE.MeshLambertMaterial({ name: 'Batched_Matte_Lambert', color: 0xffffff, vertexColors: true });
  attachFastWeatheringShader(matte, { detailStrength: 0.095, mossStrength: 0.085, contactAO: 0.23, foliageRich: 0.96, cacheKey: 'mont_lambert_v7' });
  const flock = new THREE.MeshLambertMaterial({ name: 'Batched_Flock_Lambert', color: 0xffffff, vertexColors: true }); attachHobbyFlockShader(flock);
  const metal = new THREE.MeshPhongMaterial({ name: 'Batched_Metal_Phong', color: 0xffffff, vertexColors: true, specular: new THREE.Color(0xcbd5e1), shininess: 68, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  attachFastWeatheringShader(metal, { detailStrength: 0.075, mossStrength: 0, contactAO: 0.18, foliageRich: 1, cacheKey: 'mont_phong_v7' });
  const water = new THREE.MeshPhongMaterial({ name: 'Batched_Water_Phong', color: 0xffffff, vertexColors: true, specular: new THREE.Color(0xcceeff), shininess: 112 });
  const uWaterTime = (batchedWaterTimeUniform = { value: 0 });
  water.customProgramCacheKey = () => 'mont_water_phong_v3_wl1';
  water.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uWaterTime, ...worldLightFieldUniforms });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWatPos; varying vec3 vWatNorm;').replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wlp = vec4(transformed, 1.0);
        #ifdef USE_BATCHING
          wlp = batchingMatrix * wlp;
        #endif
        #ifdef USE_INSTANCING
          wlp = instanceMatrix * wlp;
        #endif
        vWatPos = (modelMatrix * wlp).xyz; vWatNorm = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uWaterTime; varying vec3 vWatPos; varying vec3 vWatNorm;\n${WORLD_LIGHT_FIELD_PARS_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float isFall = 1.0 - abs(vWatNorm.y), w1 = sin(vWatPos.y * 14.0 + uWaterTime * 7.5 + vWatPos.x * 5.0 + vWatPos.z * 5.0);
        float w2 = sin((vWatPos.x * 8.5 - vWatPos.z * 7.5) + uWaterTime * 4.2) * cos((vWatPos.x * 6.5 + vWatPos.z * 9.0) - uWaterTime * 3.4);
        float foam = isFall * smoothstep(0.35, 0.92, w1 * 0.65 + 0.35) * 0.42 + (1.0 - isFall) * smoothstep(0.45, 0.95, w2) * 0.22;
        diffuseColor.rgb = mix(diffuseColor.rgb * (0.94 + 0.08 * w2), vec3(0.84, 0.95, 1.0), clamp(foam, 0.0, 0.55));`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse += diffuseColor.rgb * evalWorldLightField(vWatPos, vWatNorm, uWorldLightRange.x, uWorldLightRange.y) * 0.36;`);
  };
  return (cachedBatchedSet = { matte, flock, metal, emissive: getSharedEmissiveMaterial(), water });
}
export function classifyMaterialBucket(mat: THREE.Material | THREE.Material[]): 'matte' | 'flock' | 'metal' | 'emissive' | 'water' | 'special' {
  if (Array.isArray(mat)) return 'special';
  if (mat === sharedEmissiveMat || mat.name === 'VCol_emissive_shared') return 'emissive';
  const name = (mat.name || '').toLowerCase();
  if (name.includes('vcol_emissive') || name.includes('vcol_em_')) return 'emissive';
  if (name.includes('vcol_flock') || name === 'batched_flock_lambert') return 'flock';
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
  const castShadow = shouldAssetCastShadow(assetName);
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
      const std = rawMat as THREE.MeshStandardMaterial;
      if (std.isMeshStandardMaterial && !std.transparent && std.opacity >= 0.96) {
        const emLum = std.emissive ? std.emissive.r * 0.3 + std.emissive.g * 0.59 + std.emissive.b * 0.11 : 0;
        const isMetal = (std.metalness ?? 0) > 0.45;
        const isWaterPart = (std.roughness ?? 0.8) < 0.28 && !isMetal && Boolean(std.color && std.color.b > std.color.r * 1.15);
        if (isWaterPart && !std.map && std.vertexColors) { mesh.material = batchedMats.water; return; }
        if (emLum <= 0.06 && !isWaterPart) {
          if (!std.map && std.vertexColors) {
            if (isMetal) { mesh.material = isCharacter ? entityMetalMat : batchedMats.metal; return; }
            mesh.material = isCharacter ? entityMatteMat : batchedMats.matte; return;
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
