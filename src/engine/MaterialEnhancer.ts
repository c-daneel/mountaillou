import * as THREE from 'three';

/**
 * Montaillou Ultra-Fast Hybrid Lambert/Phong Material & Contact-AO Enhancer (v7)
 * ------------------------------------------------------------------------------
 *  - Matte stone, timber, plaster, foliage, cloth & skin use MeshLambertMaterial +
 *    single-tap world-space weathering, subtle mossy top-blending & Contact AO
 *    (ZERO GGX Cook-Torrance, ZERO PMREM octahedral cubemap sampling, ZERO dFdx/dFdy
 *    tangent-frame overhead!).
 *  - Metallic armor, weapons, ironwork, gold & water use MeshPhongMaterial with crisp
 *    specular highlights in ~6 GPU instructions (no 12-tap PMREM required!).
 *  - All VCol_emissive windows, flames, coals, hex orbs & vials share ONE HDR
 *    MeshBasicMaterial inside a single BatchedMesh draw call!
 */

let cachedDetailTex: THREE.Texture | null = null;
let cachedFlockTex: THREE.Texture | null = null;
let sharedEmissiveMat: THREE.MeshBasicMaterial | null = null;

export interface BatchedMaterialSet {
  matte: THREE.MeshLambertMaterial;
  flock: THREE.MeshLambertMaterial;
  metal: THREE.MeshPhongMaterial;
  emissive: THREE.MeshBasicMaterial;
  water: THREE.MeshPhongMaterial;
}

let cachedBatchedSet: BatchedMaterialSet | null = null;

export function getDetailTexture(): THREE.Texture {
  if (cachedDetailTex) return cachedDetailTex;

  const loader = new THREE.TextureLoader();
  const tex = loader.load('./textures/detail_triplanar.png', (loaded) => {
    loaded.needsUpdate = true;
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  cachedDetailTex = tex;
  return tex;
}

// Retained as no-op for API compatibility (MeshPhongMaterial specular replaces heavy PMREM cubemap!)
export function setSharedEnvMap(_envTex: THREE.Texture | null): void {}

let currentEmissiveBoost = 1.55;
let currentHeroBrightness = 1.16;

export function getSharedEmissiveMaterial(): THREE.MeshBasicMaterial {
  if (!sharedEmissiveMat) {
    sharedEmissiveMat = new THREE.MeshBasicMaterial({
      name: 'VCol_emissive_shared',
      color: new THREE.Color(currentEmissiveBoost, currentEmissiveBoost, currentEmissiveBoost),
      vertexColors: true,
      toneMapped: true,
    });
  }
  return sharedEmissiveMat;
}

export function setEmissiveGlowBoost(boost: number): void {
  currentEmissiveBoost = boost;
  if (sharedEmissiveMat) {
    sharedEmissiveMat.color.setRGB(boost, boost, boost);
  }
}

export function setHeroBrightnessBoost(boost: number): void {
  currentHeroBrightness = boost;
  if (sharedEntityMatteMat) {
    sharedEntityMatteMat.color.setRGB(boost, boost, boost);
  }
}

export function shouldAssetCastShadow(assetName: string): boolean {
  if (assetName.startsWith('foliage_')) return false;
  if (assetName.startsWith('kit_wheat')) return false;
  if (assetName === 'kit_stepping_stone_ford') return false;
  if (
    assetName === 'kit_blight_briar_patch' ||
    assetName === 'prop_flowerbed_shrub_planter' ||
    assetName === 'prop_laundry_garden_patch' ||
    assetName === 'prop_livestock_chickens_pigs' ||
    assetName === 'prop_fallen_log_stump' ||
    assetName === 'prop_stone_milestone_cairn' ||
    assetName === 'prop_dungeon_rubble_bones' ||
    assetName === 'prop_mine_rail_track' ||
    assetName === 'prop_mine_ore_vein' ||
    assetName === 'rock_flat_stepping_outcrop' ||
    assetName === 'rock_scree_talus_pile' ||
    assetName === 'dng_mine_rail_curve_switch' ||
    assetName === 'dng_crypt_ritual_floor_dais'
  ) {
    return false;
  }
  if (
    assetName.includes('wildflower') ||
    assetName.includes('reed') ||
    assetName.includes('scree') ||
    assetName.includes('flower') ||
    assetName.includes('moss_pad') ||
    assetName.includes('pebble')
  ) {
    return false;
  }
  return true;
}

function attachFastWeatheringShader(
  mat: THREE.MeshLambertMaterial | THREE.MeshPhongMaterial,
  opts: {
    detailStrength: number;
    mossStrength: number;
    contactAO: number;
    foliageRich: number;
    cacheKey: string;
  }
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
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uMossStr;
        uniform float uContactAO;
        uniform float uFoliageRich;
        varying vec2 vMontDetUV;
        varying float vMontMossUp;
        varying float vMontShade;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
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
        vMontShade = uFoliageRich * mix(1.0 - uContactAO, 1.0, smoothstep(-0.05, 0.52, transformed.y));`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uDetailTex;
        uniform float uDetailStr;
        varying vec2 vMontDetUV;
        varying float vMontMossUp;
        varying float vMontShade;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 dTex = texture2D(uDetailTex, vMontDetUV).rgb;
        float grainVal = (dTex.r * 0.65 + dTex.g * 0.35) - 0.5;
        diffuseColor.rgb *= (1.0 + grainVal * uDetailStr * 1.45) * mix(vec3(0.97, 0.98, 1.01), vec3(1.03, 1.00, 0.96), dTex.b);
        if (vMontMossUp > 0.001) {
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.31, 0.16), vMontMossUp * smoothstep(0.48, 0.80, dTex.b));
        }
        diffuseColor.rgb *= vMontShade;`
      );
  };
  mat.needsUpdate = true;
}

export function getFlockDetailTexture(): THREE.Texture {
  if (cachedFlockTex) return cachedFlockTex;

  const loader = new THREE.TextureLoader();
  const tex = loader.load('./textures/tree_flock_detail.png', (loaded) => {
    loaded.needsUpdate = true;
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  cachedFlockTex = tex;
  return tex;
}

function attachHobbyFlockShader(mat: THREE.MeshLambertMaterial): void {
  const flockTex = getFlockDetailTexture();
  mat.customProgramCacheKey = () => 'mont_hobby_flock_v1';

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlockTex = { value: flockTex };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vFlockLocalPos;
        varying float vFlockUp;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFlockLocalPos = transformed;
        vec3 flockNorm = objectNormal;
        #ifdef USE_BATCHING
          flockNorm = mat3(batchingMatrix) * flockNorm;
        #endif
        #ifdef USE_INSTANCING
          flockNorm = mat3(instanceMatrix) * flockNorm;
        #endif
        vec3 flockWN = mat3(modelMatrix) * flockNorm;
        vFlockUp = (dot(flockWN, flockWN) > 1e-6 ? normalize(flockWN).y : 0.6);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uFlockTex;
        varying vec3 vFlockLocalPos;
        varying float vFlockUp;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Seamless dual-octave 3D object-local Woodland Scenics hobby sponge-flock grain (zero UV seams!)
        vec2 uvA = (vFlockLocalPos.xz + vec2(vFlockLocalPos.y * 0.72, -vFlockLocalPos.y * 0.58)) * 1.45;
        vec2 uvB = (vFlockLocalPos.xy * 2.15 + vec2(-vFlockLocalPos.z * 1.15, vFlockLocalPos.z * 1.05));
        vec3 fA = texture2D(uFlockTex, uvA).rgb;
        vec3 fB = texture2D(uFlockTex, uvB).rgb;
        float clumpShade = (fA.r * 0.65 + fB.r * 0.35) - 0.5;
        float granule = (fA.g * 0.62 + fB.g * 0.38) - 0.5;
        float sunSpeck = smoothstep(0.52, 0.90, fA.b * 0.6 + fB.b * 0.4) * smoothstep(0.0, 0.75, vFlockUp);
        float mult = 1.0 + clumpShade * 0.28 + granule * 0.44 + sunSpeck * 0.16;
        // Subtle cool-moss shadow depth vs warm sunlit hobby-flock tint
        vec3 tint = mix(vec3(0.92, 0.96, 1.03), vec3(1.05, 1.03, 0.95), clamp(vFlockUp * 0.5 + 0.5, 0.0, 1.0));
        diffuseColor.rgb *= mult * tint;`
      );
  };
  mat.needsUpdate = true;
}

export function getBatchedWorldMaterials(): BatchedMaterialSet {
  if (cachedBatchedSet) return cachedBatchedSet;

  const matte = new THREE.MeshLambertMaterial({
    name: 'Batched_Matte_Lambert',
    color: 0xffffff,
    vertexColors: true,
  });
  attachFastWeatheringShader(matte, {
    detailStrength: 0.095,
    mossStrength: 0.085,
    contactAO: 0.23,
    foliageRich: 0.96,
    cacheKey: 'mont_lambert_v7',
  });

  const flock = new THREE.MeshLambertMaterial({
    name: 'Batched_Flock_Lambert',
    color: 0xffffff,
    vertexColors: true,
  });
  attachHobbyFlockShader(flock);

  const metal = new THREE.MeshPhongMaterial({
    name: 'Batched_Metal_Phong',
    color: 0xffffff,
    vertexColors: true,
    specular: new THREE.Color(0xcbd5e1),
    shininess: 68,
  });
  attachFastWeatheringShader(metal, {
    detailStrength: 0.075,
    mossStrength: 0.0,
    contactAO: 0.18,
    foliageRich: 1.0,
    cacheKey: 'mont_phong_v7',
  });

  const water = new THREE.MeshPhongMaterial({
    name: 'Batched_Water_Phong',
    color: 0xffffff,
    vertexColors: true,
    specular: new THREE.Color(0xbfe8ff),
    shininess: 96,
  });

  cachedBatchedSet = {
    matte,
    flock,
    metal,
    emissive: getSharedEmissiveMaterial(),
    water,
  };
  return cachedBatchedSet;
}

export function classifyMaterialBucket(mat: THREE.Material | THREE.Material[]): 'matte' | 'flock' | 'metal' | 'emissive' | 'water' | 'special' {
  if (Array.isArray(mat)) return 'special';
  if (mat === sharedEmissiveMat || mat.name === 'VCol_emissive_shared') return 'emissive';
  const name = (mat.name || '').toLowerCase();
  if (name.includes('vcol_emissive') || name.includes('vcol_em_')) return 'emissive';
  if (name.includes('vcol_flock') || name === 'batched_flock_lambert') return 'flock';

  if ((mat as THREE.MeshLambertMaterial).isMeshLambertMaterial) {
    const lm = mat as THREE.MeshLambertMaterial;
    if (!lm.map && !lm.transparent && lm.opacity >= 0.96 && lm.vertexColors) return 'matte';
    return 'special';
  }

  if ((mat as THREE.MeshPhongMaterial).isMeshPhongMaterial) {
    const pm = mat as THREE.MeshPhongMaterial;
    if (pm.name === 'Batched_Water_Phong') return 'water';
    if (!pm.map && !pm.transparent && pm.opacity >= 0.96 && pm.vertexColors) return 'metal';
    return 'special';
  }

  const std = mat as THREE.MeshStandardMaterial;
  if (!std.isMeshStandardMaterial) return 'special';
  if (std.map || std.alphaMap || std.transparent || std.opacity < 0.96) return 'special';
  if (!std.vertexColors) return 'special';

  const emLum = std.emissive ? std.emissive.r * 0.3 + std.emissive.g * 0.59 + std.emissive.b * 0.11 : 0;
  if (emLum > 0.06) return 'emissive';
  if ((std.metalness ?? 0) > 0.45) return 'metal';
  if ((std.roughness ?? 0.8) < 0.28) return 'water';
  return 'matte';
}

let sharedEntityMatteMat: THREE.MeshLambertMaterial | null = null;
function getSharedEntityMatteMaterial(): THREE.MeshLambertMaterial {
  if (!sharedEntityMatteMat) {
    sharedEntityMatteMat = new THREE.MeshLambertMaterial({
      name: 'Entity_Matte_Lambert',
      color: new THREE.Color(currentHeroBrightness, currentHeroBrightness, currentHeroBrightness),
      vertexColors: true,
    });
    attachFastWeatheringShader(sharedEntityMatteMat, {
      detailStrength: 0.05,
      mossStrength: 0.0,
      contactAO: 0.12,
      foliageRich: 1.0,
      cacheKey: 'mont_entity_lambert_v7',
    });
  }
  return sharedEntityMatteMat;
}

let sharedEntityMetalMat: THREE.MeshPhongMaterial | null = null;
function getSharedEntityMetalMaterial(): THREE.MeshPhongMaterial {
  if (!sharedEntityMetalMat) {
    sharedEntityMetalMat = new THREE.MeshPhongMaterial({
      name: 'Entity_Metal_Phong',
      color: 0xffffff,
      vertexColors: true,
      specular: new THREE.Color(0xdbeafe),
      shininess: 76,
    });
  }
  return sharedEntityMetalMat;
}

export function enhanceModelMaterials(root: THREE.Object3D, assetName: string): void {
  const castShadow = shouldAssetCastShadow(assetName);
  const isCharacter =
    assetName.startsWith('fantasy_') ||
    assetName.startsWith('npc_') ||
    assetName.startsWith('enemy_');

  const emissiveMat = getSharedEmissiveMaterial();
  const entityMatteMat = getSharedEntityMatteMaterial();
  const entityMetalMat = getSharedEntityMetalMaterial();
  const batchedMats = getBatchedWorldMaterials();

  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;

    const rawMat = mesh.material;
    if (!Array.isArray(rawMat) && rawMat) {
      const mName = (rawMat.name || '').toLowerCase();
      if (mName.includes('vcol_emissive') || mName.includes('vcol_em_') || mName.includes('_emissive')) {
        mesh.material = emissiveMat;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        return;
      }
      if (mName.includes('vcol_flock')) {
        mesh.material = batchedMats.flock;
        return;
      }

      const std = rawMat as THREE.MeshStandardMaterial;
      if (std.isMeshStandardMaterial && !std.transparent && std.opacity >= 0.96) {
        const emLum = std.emissive ? std.emissive.r * 0.3 + std.emissive.g * 0.59 + std.emissive.b * 0.11 : 0;
        const isMetal = (std.metalness ?? 0) > 0.45;
        const isWaterPart =
          (std.roughness ?? 0.8) < 0.28 &&
          !isMetal &&
          std.color &&
          std.color.b > std.color.r * 1.15;

        if (isWaterPart && !std.map && std.vertexColors) {
          mesh.material = batchedMats.water;
          return;
        }

        if (emLum <= 0.06 && !isWaterPart) {
          if (!std.map && std.vertexColors) {
            if (isMetal) {
              mesh.material = isCharacter ? entityMetalMat : batchedMats.metal;
              // Metallic hardware/trim/buckles don't need separate shadow-map passes (matte/body casts crisp full silhouette!)
              mesh.castShadow = false;
              return;
            }
            mesh.material = isCharacter ? entityMatteMat : batchedMats.matte;
            return;
          }
          // Textured character skins -> crisp lightweight MeshLambertMaterial (zero MeshPhysicalMaterial!)
          if (std.map && !isMetal) {
            const lambert = new THREE.MeshLambertMaterial({
              name: std.name,
              color: std.color.clone(),
              map: std.map,
              vertexColors: std.vertexColors,
              side: std.side,
            });
            mesh.material = lambert;
            std.dispose();
            return;
          }
        }
      }
    }

    // Fallback for rare transparent/glass/aura materials: convert to clean Lambert/Phong without envMap!
    const mats = Array.isArray(rawMat) ? rawMat : [rawMat];
    for (const m of mats) {
      const mat = m as THREE.MeshStandardMaterial;
      if (!mat || !mat.isMeshStandardMaterial) continue;
      mat.envMap = null;
      mat.envMapIntensity = 0.0;
    }
  });
}
