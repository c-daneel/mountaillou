import * as THREE from 'three';

export interface BatchedMaterialSet {
  matte: THREE.MeshLambertMaterial; flock: THREE.MeshLambertMaterial;
  metal: THREE.MeshPhongMaterial; emissive: THREE.MeshBasicMaterial; water: THREE.MeshPhongMaterial;
}

let cachedDetailTex: THREE.Texture | null = null;
let cachedFlockTex: THREE.Texture | null = null;
let sharedEmissiveMat: THREE.MeshBasicMaterial | null = null;
let sharedEntityMatteMat: THREE.MeshLambertMaterial | null = null;
let sharedEntityMetalMat: THREE.MeshPhongMaterial | null = null;
let cachedBatchedSet: BatchedMaterialSet | null = null;
let currentEmissiveBoost = 1.55;
let currentHeroBrightness = 1.16;
let batchedWaterTimeUniform: { value: number } | null = null;
export function setBatchedWaterTime(t: number): void { if (batchedWaterTimeUniform) batchedWaterTimeUniform.value = t; }

function loadRepeatTex(url: string): THREE.Texture {
  const tex = new THREE.TextureLoader().load(url, (l) => { l.needsUpdate = true; });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  return tex;
}

export const getDetailTexture = (): THREE.Texture => (cachedDetailTex ??= loadRepeatTex('./textures/detail_triplanar.png'));
export const getFlockDetailTexture = (): THREE.Texture => (cachedFlockTex ??= loadRepeatTex('./textures/tree_flock_detail.png'));

export function getSharedEmissiveMaterial(): THREE.MeshBasicMaterial {
  return (sharedEmissiveMat ??= new THREE.MeshBasicMaterial({
    name: 'VCol_emissive_shared',
    color: new THREE.Color(currentEmissiveBoost, currentEmissiveBoost, currentEmissiveBoost),
    vertexColors: true, toneMapped: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
}

export function setEmissiveGlowBoost(boost: number): void {
  currentEmissiveBoost = boost;
  sharedEmissiveMat?.color.setRGB(boost, boost, boost);
}

export function setHeroBrightnessBoost(boost: number): void {
  currentHeroBrightness = boost;
  sharedEntityMatteMat?.color.setRGB(boost, boost, boost);
}

const NO_SHADOW_EXACT = new Set([
  'kit_stepping_stone_ford', 'kit_blight_briar_patch', 'prop_flowerbed_shrub_planter', 'prop_laundry_garden_patch',
  'prop_livestock_chickens_pigs', 'prop_fallen_log_stump', 'prop_stone_milestone_cairn', 'prop_dungeon_rubble_bones',
  'prop_mine_rail_track', 'prop_mine_ore_vein', 'rock_flat_stepping_outcrop', 'rock_scree_talus_pile',
  'dng_mine_rail_curve_switch', 'dng_crypt_ritual_floor_dais',
]);
const NO_SHADOW_SUBS = ['wildflower', 'reed', 'scree', 'flower', 'moss_pad', 'pebble'];

export function shouldAssetCastShadow(assetName: string): boolean {
  if (assetName.startsWith('foliage_') || assetName.startsWith('kit_wheat') || NO_SHADOW_EXACT.has(assetName)) return false;
  return !NO_SHADOW_SUBS.some((s) => assetName.includes(s));
}

function attachFastWeatheringShader(
  mat: THREE.MeshLambertMaterial | THREE.MeshPhongMaterial,
  opts: { detailStrength: number; mossStrength: number; contactAO: number; foliageRich: number; cacheKey: string }
): void {
  const detailTex = getDetailTexture();
  mat.customProgramCacheKey = () => opts.cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetailTex = { value: detailTex };
    shader.uniforms.uDetailStr = { value: opts.detailStrength };
    shader.uniforms.uMossStr = { value: opts.mossStrength };
    shader.uniforms.uContactAO = { value: opts.contactAO };
    shader.uniforms.uFoliageRich = { value: opts.foliageRich };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uMossStr, uContactAO, uFoliageRich;
        varying vec2 vMontDetUV; varying float vMontMossUp, vMontShade;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 montLocalPos = vec4(transformed, 1.0);
        vec3 montLocalNorm = objectNormal;
        #ifdef USE_BATCHING
          montLocalPos = batchingMatrix * montLocalPos;
          montLocalNorm = mat3(batchingMatrix) * montLocalNorm;
        #endif
        #ifdef USE_INSTANCING
          montLocalPos = instanceMatrix * montLocalPos;
          montLocalNorm = mat3(instanceMatrix) * montLocalNorm;
        #endif
        vec4 montWp = modelMatrix * montLocalPos;
        vMontDetUV = (montWp.xz + vec2(montWp.y * 0.65, -montWp.y * 0.45)) * 0.32;
        vec3 montWorldNorm = mat3(modelMatrix) * montLocalNorm;
        float montUp = (dot(montWorldNorm, montWorldNorm) > 1e-6 ? normalize(montWorldNorm).y : 1.0);
        vMontMossUp = uMossStr > 0.001 ? smoothstep(0.58, 0.92, montUp) * uMossStr : 0.0;
        vMontShade = uFoliageRich * mix(1.0 - uContactAO, 1.0, smoothstep(-0.05, 0.52, transformed.y));`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uDetailTex; uniform float uDetailStr;
        varying vec2 vMontDetUV; varying float vMontMossUp, vMontShade;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 dTex = texture2D(uDetailTex, vMontDetUV).rgb;
        float grainVal = (dTex.r * 0.65 + dTex.g * 0.35) - 0.5;
        diffuseColor.rgb *= (1.0 + grainVal * uDetailStr * 1.45) * mix(vec3(0.97, 0.98, 1.01), vec3(1.03, 1.00, 0.96), dTex.b);
        if (vMontMossUp > 0.001) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.31, 0.16), vMontMossUp * smoothstep(0.48, 0.80, dTex.b));
        diffuseColor.rgb *= vMontShade;`);
  };
  mat.needsUpdate = true;
}

function attachHobbyFlockShader(mat: THREE.MeshLambertMaterial): void {
  const flockTex = getFlockDetailTexture();
  mat.customProgramCacheKey = () => 'mont_hobby_flock_v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlockTex = { value: flockTex };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFlockLocalPos; varying float vFlockUp;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFlockLocalPos = transformed;
        vec3 flockNorm = objectNormal;
        #ifdef USE_BATCHING
          flockNorm = mat3(batchingMatrix) * flockNorm;
        #endif
        #ifdef USE_INSTANCING
          flockNorm = mat3(instanceMatrix) * flockNorm;
        #endif
        vec3 flockWN = mat3(modelMatrix) * flockNorm;
        vFlockUp = (dot(flockWN, flockWN) > 1e-6 ? normalize(flockWN).y : 0.6);`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uFlockTex; varying vec3 vFlockLocalPos; varying float vFlockUp;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 uvA = (vFlockLocalPos.xz + vec2(vFlockLocalPos.y * 0.72, -vFlockLocalPos.y * 0.58)) * 1.45;
        vec2 uvB = (vFlockLocalPos.xy * 2.15 + vec2(-vFlockLocalPos.z * 1.15, vFlockLocalPos.z * 1.05));
        vec3 fA = texture2D(uFlockTex, uvA).rgb; vec3 fB = texture2D(uFlockTex, uvB).rgb;
        float clumpShade = (fA.r * 0.65 + fB.r * 0.35) - 0.5;
        float granule = (fA.g * 0.62 + fB.g * 0.38) - 0.5;
        float sunSpeck = smoothstep(0.52, 0.90, fA.b * 0.6 + fB.b * 0.4) * smoothstep(0.0, 0.75, vFlockUp);
        vec3 tint = mix(vec3(0.92, 0.96, 1.03), vec3(1.05, 1.03, 0.95), clamp(vFlockUp * 0.5 + 0.5, 0.0, 1.0));
        diffuseColor.rgb *= (1.0 + clumpShade * 0.28 + granule * 0.44 + sunSpeck * 0.16) * tint;`);
  };
  mat.needsUpdate = true;
}

export function getBatchedWorldMaterials(): BatchedMaterialSet {
  if (cachedBatchedSet) return cachedBatchedSet;
  const matte = new THREE.MeshLambertMaterial({ name: 'Batched_Matte_Lambert', color: 0xffffff, vertexColors: true });
  attachFastWeatheringShader(matte, { detailStrength: 0.095, mossStrength: 0.085, contactAO: 0.23, foliageRich: 0.96, cacheKey: 'mont_lambert_v7' });
  const flock = new THREE.MeshLambertMaterial({ name: 'Batched_Flock_Lambert', color: 0xffffff, vertexColors: true });
  attachHobbyFlockShader(flock);
  const metal = new THREE.MeshPhongMaterial({
    name: 'Batched_Metal_Phong', color: 0xffffff, vertexColors: true, specular: new THREE.Color(0xcbd5e1), shininess: 68,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  attachFastWeatheringShader(metal, { detailStrength: 0.075, mossStrength: 0, contactAO: 0.18, foliageRich: 1, cacheKey: 'mont_phong_v7' });
  const water = new THREE.MeshPhongMaterial({ name: 'Batched_Water_Phong', color: 0xffffff, vertexColors: true, specular: new THREE.Color(0xcceeff), shininess: 112 });
  const uWaterTime = (batchedWaterTimeUniform = { value: 0 });
  water.customProgramCacheKey = () => 'mont_water_phong_v2';
  water.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = uWaterTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWatPos; varying vec3 vWatNorm;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wlp = vec4(transformed, 1.0);
        #ifdef USE_BATCHING
          wlp = batchingMatrix * wlp;
        #endif
        #ifdef USE_INSTANCING
          wlp = instanceMatrix * wlp;
        #endif
        vWatPos = (modelMatrix * wlp).xyz; vWatNorm = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWaterTime; varying vec3 vWatPos; varying vec3 vWatNorm;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float isFall = 1.0 - abs(vWatNorm.y);
        float w1 = sin(vWatPos.y * 14.0 + uWaterTime * 7.5 + vWatPos.x * 5.0 + vWatPos.z * 5.0);
        float w2 = sin((vWatPos.x * 8.5 - vWatPos.z * 7.5) + uWaterTime * 4.2) * cos((vWatPos.x * 6.5 + vWatPos.z * 9.0) - uWaterTime * 3.4);
        float foam = isFall * smoothstep(0.35, 0.92, w1 * 0.65 + 0.35) * 0.42 + (1.0 - isFall) * smoothstep(0.45, 0.95, w2) * 0.22;
        diffuseColor.rgb = mix(diffuseColor.rgb * (0.94 + 0.08 * w2), vec3(0.84, 0.95, 1.0), clamp(foam, 0.0, 0.55));`);
  };
  return (cachedBatchedSet = { matte, flock, metal, emissive: getSharedEmissiveMaterial(), water });
}

export function classifyMaterialBucket(mat: THREE.Material | THREE.Material[]): 'matte' | 'flock' | 'metal' | 'emissive' | 'water' | 'special' {
  if (Array.isArray(mat)) return 'special';
  if (mat === sharedEmissiveMat || mat.name === 'VCol_emissive_shared') return 'emissive';
  const name = (mat.name || '').toLowerCase();
  if (name.includes('vcol_emissive') || name.includes('vcol_em_')) return 'emissive';
  if (name.includes('vcol_flock') || name === 'batched_flock_lambert') return 'flock';

  if ((mat as THREE.MeshLambertMaterial).isMeshLambertMaterial) {
    const lm = mat as THREE.MeshLambertMaterial;
    return !lm.map && !lm.transparent && lm.opacity >= 0.96 && lm.vertexColors ? 'matte' : 'special';
  }
  if ((mat as THREE.MeshPhongMaterial).isMeshPhongMaterial) {
    const pm = mat as THREE.MeshPhongMaterial;
    if (pm.name === 'Batched_Water_Phong') return 'water';
    return !pm.map && !pm.transparent && pm.opacity >= 0.96 && pm.vertexColors ? 'metal' : 'special';
  }
  const std = mat as THREE.MeshStandardMaterial;
  if (!std.isMeshStandardMaterial || std.map || std.alphaMap || std.transparent || std.opacity < 0.96 || !std.vertexColors) return 'special';
  const emLum = std.emissive ? std.emissive.r * 0.3 + std.emissive.g * 0.59 + std.emissive.b * 0.11 : 0;
  return emLum > 0.06 ? 'emissive' : (std.metalness ?? 0) > 0.45 ? 'metal' : (std.roughness ?? 0.8) < 0.28 ? 'water' : 'matte';
}

function getSharedEntityMatteMaterial(): THREE.MeshLambertMaterial {
  if (!sharedEntityMatteMat) {
    sharedEntityMatteMat = new THREE.MeshLambertMaterial({
      name: 'Entity_Matte_Lambert', color: new THREE.Color(currentHeroBrightness, currentHeroBrightness, currentHeroBrightness), vertexColors: true,
    });
    attachFastWeatheringShader(sharedEntityMatteMat, { detailStrength: 0.05, mossStrength: 0, contactAO: 0.12, foliageRich: 1, cacheKey: 'mont_entity_lambert_v7' });
  }
  return sharedEntityMatteMat;
}

function getSharedEntityMetalMaterial(): THREE.MeshPhongMaterial {
  return (sharedEntityMetalMat ??= new THREE.MeshPhongMaterial({
    name: 'Entity_Metal_Phong', color: 0xffffff, vertexColors: true, specular: new THREE.Color(0xdbeafe), shininess: 76,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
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
            if (isMetal) { mesh.material = isCharacter ? entityMetalMat : batchedMats.metal; mesh.castShadow = false; return; }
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
