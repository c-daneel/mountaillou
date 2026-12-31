import * as THREE from 'three';
import { assetUrl } from '../core/dataLoader';
import type { CliffGeneratorParams, CliffRockPreset, GameSettings, MountainRockMode, RockVisualStyle, WorldZoneData } from '../core/types';
import { getAssetFootprint } from '../world/footprints';
import { setActiveCliffPhysicsConfig } from '../world/WorldPhysics';
import { buildRiverSystem, CANONICAL_WORLD_SEED, ensureZoneTerrainUnpacked } from '../world/worldMath';
import { resolveGroundAtlas, setDefaultBiomeAtlasImage } from './GroundTextureStyles';
import { getDetailTexture, WORLD_LIGHT_FIELD_PARS_GLSL, worldLightFieldUniforms } from './MaterialEnhancer';
import { cloneCliffPresetParams, generateCliffGeometryFromSelection, getCliffSettingsSignature, resolveEffectiveMountainMode, selectCliffFaces } from './ProceduralCliffBuilder';
import { sharedWaterUniforms } from './WaterStyles';

const SLOT_TABLE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 2, 9, 11, 7, 8, 6, 10];
let cachedAtlasTex: THREE.Texture | null = null;
interface TerrainGroundUniforms { uBiomeAtlas: { value: THREE.Texture }; uCustomSlotBits: { value: number }; uMicroDetail: { value: number }; }
const liveTerrainUniforms = new Set<TerrainGroundUniforms>();
let lastSyncedGroundSettings: GameSettings | null = null;
let currentGroundAtlasState: { texture: THREE.Texture | null; customSlotBits: number; microDetail: number } = { texture: null, customSlotBits: 0, microDetail: 1.0 };
let currentRockStyle: RockVisualStyle = 'classic', currentMountainRockMode: MountainRockMode = 'style';
let currentCliffPreset: CliffRockPreset = 'auto_regional', currentCliffParams: CliffGeneratorParams = cloneCliffPresetParams('auto_regional');
let currentCliffSig = getCliffSettingsSignature(currentCliffPreset, currentCliffParams, currentRockStyle, currentMountainRockMode);
const rockStyleModeUniform = { value: 0 }, mtnCalmModeUniform = { value: 0 }, cliffActiveUniform = { value: 1 };
const cliffAtlasUniform = { value: null as THREE.Texture | null }, cliffCustomSlotBitsUniform = { value: 0 }, cliffMicroDetailUniform = { value: 1.0 };
const cliffFallbackTex = (() => { const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType); t.needsUpdate = true; return t; })();
const cliffSplatAUniform = { value: cliffFallbackTex as THREE.Texture }, cliffSplatBUniform = { value: cliffFallbackTex as THREE.Texture }, cliffUseSplatUniform = { value: 0 }, cliffZoneSizeUniform = { value: new THREE.Vector2(960, 960) };
const liveCliffRebuilders = new Set<() => void>();
let cachedCliffMatFlat: THREE.MeshLambertMaterial | null = null, cachedCliffMatSmooth: THREE.MeshLambertMaterial | null = null, cachedSwGl: boolean | null = null;
const rockStyleToMode = (s: RockVisualStyle): number => s === 'textured_limestone' ? 1 : s === 'stratified_karst' ? 2 : s === 'chiseled_slabs' ? 3 : s === 'painterly_gouache' ? 4 : 0;
const mtnModeToCalm = (s: RockVisualStyle, m: MountainRockMode): number => { const e = resolveEffectiveMountainMode(s, m); return e === 'pure_terrain' ? 2 : e === 'broad_planar' ? 1 : 0; };
function isSoftwareGlEnv(): boolean {
  if (cachedSwGl !== null) return cachedSwGl;
  if (typeof window === 'undefined' || typeof document === 'undefined' || window.location?.search?.includes('hq=1')) return (cachedSwGl = false);
  try {
    const c = document.createElement('canvas'); c.width = c.height = 1;
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return (cachedSwGl = false);
    const dbg = gl.getExtension('WEBGL_debug_renderer_info'), r = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return (cachedSwGl = /SwiftShader|llvmpipe|Software/i.test(r));
  } catch { return (cachedSwGl = false); }
}

function buildCliffRockMaterial(flat: boolean): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: flat }), detailTex = getDetailTexture();
  if (!cliffAtlasUniform.value) cliffAtlasUniform.value = currentGroundAtlasState.texture ?? getBiomeAtlasTexture();
  mat.customProgramCacheKey = () => `mont_proc_cliff_lambert_v7_${flat ? 'flat' : 'smooth'}`;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uBiomeAtlas: cliffAtlasUniform, uCustomSlotBits: cliffCustomSlotBitsUniform, uMicroDetail: cliffMicroDetailUniform, uSplatA: cliffSplatAUniform, uSplatB: cliffSplatBUniform, uUseSplat: cliffUseSplatUniform, uZoneSize: cliffZoneSizeUniform, uDetailTex: { value: detailTex }, uRockStyleMode: rockStyleModeUniform, ...worldLightFieldUniforms });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aCliffMeta; attribute vec3 aCliffTerrN;\nvarying vec3 vCliffWPos, vCliffWNorm, vCliffViewPos, vCliffTerrWN, vCliffTerrViewN; varying vec4 vCliffMeta;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCliffWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvec3 cwn = mat3(modelMatrix) * objectNormal; vCliffWNorm = dot(cwn, cwn) > 1e-6 ? normalize(cwn) : vec3(0.0, 1.0, 0.0);\nvec3 ctn = mat3(modelMatrix) * aCliffTerrN; vCliffTerrWN = dot(ctn, ctn) > 1e-6 ? normalize(ctn) : vec3(0.0, 1.0, 0.0); vCliffTerrViewN = (viewMatrix * vec4(vCliffTerrWN, 0.0)).xyz; vCliffMeta = aCliffMeta;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvCliffViewPos = -mvPosition.xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uBiomeAtlas, uDetailTex, uSplatA, uSplatB; uniform vec2 uZoneSize; uniform float uRockStyleMode, uCustomSlotBits, uMicroDetail, uUseSplat;
        varying vec3 vCliffWPos, vCliffWNorm, vCliffViewPos, vCliffTerrWN, vCliffTerrViewN; varying vec4 vCliffMeta;
        ${WORLD_LIGHT_FIELD_PARS_GLSL}
        float cliffIsCustomSlot(float s) { return mod(floor(uCustomSlotBits / exp2(floor(s + 0.5))), 2.0) > 0.5 ? 1.0 : 0.0; }
        vec3 cliffSampleSlotRaw(float col, float row, vec2 worldUV) { vec2 u = clamp(fract(worldUV), vec2(0.011), vec2(0.989)); return textureLod(uBiomeAtlas, vec2((col + u.x) * 0.25, 1.0 - (row + 1.0 - u.y) * 0.3333333), 0.0).rgb; }
        vec3 cliffSampleBiome(float slot, vec2 wxz, float sc) {
          float s = floor(slot + 0.5), col = mod(s, 4.0), row = floor(s * 0.25);
          if (cliffIsCustomSlot(s) < 0.5) return cliffSampleSlotRaw(col, row, wxz * sc);
          vec3 bc = cliffSampleSlotRaw(col, row, wxz * (sc * (0.92 + 0.22 * uMicroDetail)));
          if (s != 3.0 && s != 4.0 && s != 6.0 && s != 11.0 && uMicroDetail > 0.02) { vec2 rz = vec2(wxz.x * 0.799 - wxz.y * 0.602, wxz.x * 0.602 + wxz.y * 0.799); bc = mix(bc, cliffSampleSlotRaw(col, row, rz * (sc * 0.29) + vec2(0.37, 0.61)), clamp(uMicroDetail, 0.0, 1.6) * 0.22); }
          return mix(vec3(dot(bc, vec3(0.3333))), bc, 0.96 + 0.08 * clamp(uMicroDetail, 0.0, 1.6));
        }
        vec3 cliffMatchGroundGrass(vec3 wp) {
          float macro = (0.91 + 0.09 * sin(wp.x * 0.042 + 0.5) * cos(wp.z * 0.048 - 0.3)) * (0.96 + 0.04 * sin(wp.x * 0.19 - wp.z * 0.16));
          float mP = 0.5 + 0.5 * sin(wp.x * 0.11 + wp.z * 0.09) * cos(wp.x * 0.08 - wp.z * 0.13), mD = 0.5 + 0.5 * sin(wp.x * 0.028 + sin(wp.z * 0.024) * 1.8) * cos(wp.z * 0.032 - wp.x * 0.016);
          vec3 sunM = mix(mix(vec3(0.42, 0.50, 0.22), vec3(0.66, 0.56, 0.26), smoothstep(0.24, 0.78, mD * 0.65 + mP * 0.35)), vec3(0.46, 0.44, 0.26), smoothstep(46.0, 92.0, wp.y) * 0.34);
          vec3 bt = cliffSampleBiome(0.0, wp.xz, 0.28), gc = mix(bt, bt * 0.64 + sunM * 0.40, mix(0.56, 0.16, cliffIsCustomSlot(0.0)));
          if (uUseSplat > 0.5) {
            vec2 sUv = (clamp(wp.xz, vec2(0.5), uZoneSize - vec2(1.5)) + 0.5) / uZoneSize; vec4 spA = textureLod(uSplatA, sUv, 0.0), spB = textureLod(uSplatB, sUv, 0.0);
            float vN = (sin(wp.x * 1.9 + cos(wp.z * 1.7) * 1.3) * 0.45 + cos(wp.z * 3.8 - wp.x * 3.2) * 0.33 + sin(wp.x * 7.6 + wp.z * 6.9) * 0.22) * 0.10;
            float dryW = smoothstep(0.28, 0.72, spB.g + vN), forW = smoothstep(0.28, 0.72, spB.r + vN), cropW = smoothstep(0.28, 0.66, spA.a + vN * 0.85);
            float dirtW = smoothstep(0.28, 0.58, spA.r + vN), flagW = smoothstep(0.30, 0.58, spA.b + vN * 0.52), cobW = smoothstep(0.30, 0.58, spA.g + vN * 0.48);
            if (dryW > 0.01) { vec3 c1 = cliffSampleBiome(1.0, wp.xz, 0.28); gc = mix(gc, mix(c1 * 0.70 + sunM * 0.34, c1 * 0.90 + sunM * 0.10, cliffIsCustomSlot(1.0)), dryW); }
            if (forW > 0.01) { vec3 c2 = cliffSampleBiome(2.0, wp.xz, 0.28); gc = mix(gc, mix(c2 * 0.74 + sunM * 0.24, c2 * 0.92 + sunM * 0.08, cliffIsCustomSlot(2.0)), forW); }
            if (cropW > 0.01) gc = mix(gc, cliffSampleBiome(3.0, wp.xz, 0.42), cropW);
            if (dirtW > 0.01) { float rN = 0.5 + 0.5 * sin(wp.x * 1.7 + wp.z * 1.5 + mP * 3.0), vg = smoothstep(0.18, 0.36, spA.r) * (1.0 - smoothstep(0.48, 0.68, spA.r)); vec3 dC = cliffSampleBiome(5.0, wp.xz, 0.28) * (0.91 + 0.14 * rN); gc = mix(gc, mix(dC, dC * 0.91 + vec3(0.03, 0.025, 0.01), vg * 0.45), dirtW); }
            if (flagW > 0.01) gc = mix(gc, cliffSampleBiome(6.0, wp.xz, 0.54), flagW); if (cobW > 0.01) gc = mix(gc, cliffSampleBiome(4.0, wp.xz, 0.54), cobW);
          }
          return gc * macro;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float gW = clamp(vCliffMeta.x, 0.0, 0.98), toeW = clamp(vCliffMeta.y, 0.0, 0.86);
        if (uRockStyleMode > 0.5) {
          vec3 wn = normalize(vCliffWNorm + vec3(0.0, 1e-5, 0.0)), tw = pow(abs(wn), vec3(4.0)); tw /= max(tw.x + tw.y + tw.z, 1e-4);
          vec3 rockTex = cliffSampleBiome(7.0, vCliffWPos.zy, 0.24) * tw.x + cliffSampleBiome(7.0, vCliffWPos.xz, 0.24) * tw.y + cliffSampleBiome(7.0, vCliffWPos.xy, 0.24) * tw.z;
          vec2 dUv = (vCliffWPos.xz + vec2(vCliffWPos.y * 0.68, -vCliffWPos.y * 0.52)) * 0.30;
          vec3 det = textureLod(uDetailTex, dUv, 0.0).rgb, detHi = textureLod(uDetailTex, dUv * 2.35 + vec2(0.37, 0.19), 0.0).rgb;
          float grain = (det.r * 0.55 + detHi.g * 0.45) - 0.5, rockTexMix = uRockStyleMode < 1.5 ? 0.56 : uRockStyleMode < 2.5 ? 0.72 : uRockStyleMode < 3.5 ? 0.38 : 0.42;
          float detAmp = uRockStyleMode < 1.5 ? 0.46 : uRockStyleMode < 2.5 ? 0.52 : uRockStyleMode < 3.5 ? 0.28 : 0.32;
          vec3 warmLime = diffuseColor.rgb * mix(vec3(1.06, 1.02, 0.91), vec3(0.98, 1.00, 1.04), vCliffMeta.w), matchGrass = cliffMatchGroundGrass(vCliffWPos);
          vec3 texRock = mix(warmLime, warmLime * (0.48 + rockTex * 1.08), rockTexMix) * (1.0 + grain * detAmp);
          texRock = mix(texRock, matchGrass * 0.92, smoothstep(0.36, 0.78, wn.y) * smoothstep(0.46, 0.80, det.b) * (1.0 - vCliffMeta.w) * 0.28);
          if (uRockStyleMode > 3.5) { float band = smoothstep(0.16, 0.84, 0.5 + 0.5 * sin(vCliffMeta.z * 6.28318 + grain * 1.4)); texRock = mix(mix(texRock * vec3(0.88, 0.92, 1.02), texRock * vec3(1.10, 1.03, 0.90), band), mix(texRock, vec3(0.44, 0.50, 0.62), 0.34), vCliffMeta.w * 0.60); }
          else if (uRockStyleMode > 2.5) texRock *= vec3(1.03, 1.01, 0.96); else if (uRockStyleMode < 1.5) texRock = mix(texRock, texRock * vec3(0.94, 0.96, 1.02), vCliffMeta.w * 0.42);
          float gMix = gW > 0.005 ? smoothstep(0.08, 0.86, clamp(gW + (grain * 0.26 + (det.b - 0.5) * 0.16) * (1.0 - gW), 0.0, 1.0)) : 0.0;
          if (toeW > 0.01) texRock = mix(texRock, mix(texRock * 0.65, matchGrass * 0.60 + cliffSampleBiome(5.0, vCliffWPos.xz, 0.28) * vec3(0.32, 0.30, 0.24), 0.54), toeW * (1.0 - gMix) * 0.72);
          if (gMix > 0.005) { float halo = gMix * (1.0 - gMix) * 4.0; texRock = mix(mix(texRock, texRock * vec3(0.85, 0.89, 0.74) + matchGrass * 0.16, halo * 0.36), matchGrass, gMix); }
          diffuseColor.rgb = texRock;
        } else if (gW > 0.005 || toeW > 0.01) {
          vec3 det = textureLod(uDetailTex, (vCliffWPos.xz + vec2(vCliffWPos.y * 0.68, -vCliffWPos.y * 0.52)) * 0.30, 0.0).rgb, matchGrass = cliffMatchGroundGrass(vCliffWPos), cCol = diffuseColor.rgb;
          float gMix = gW > 0.005 ? smoothstep(0.06, 0.86, clamp(gW + (det.r - 0.5) * 0.24 * (1.0 - gW), 0.0, 1.0)) : 0.0;
          if (toeW > 0.01) cCol = mix(cCol, mix(cCol * 0.72, matchGrass * 0.62 + cliffSampleBiome(5.0, vCliffWPos.xz, 0.28) * vec3(0.30, 0.28, 0.22), 0.50), toeW * (1.0 - gMix) * 0.62);
          if (gMix > 0.005) cCol = mix(cCol, matchGrass, gMix);
          diffuseColor.rgb = cCol;
        }`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        if (uRockStyleMode > 1.5 && uRockStyleMode < 2.5) {
          vec3 wn = normalize(vCliffWNorm + vec3(0.0, 1e-5, 0.0)); float bedS = sin(vCliffWPos.y * 2.15 + sin(vCliffWPos.x * 0.12 + vCliffWPos.z * 0.11) * 1.9), jointS = sin(vCliffWPos.x * 0.58 - vCliffWPos.z * 0.52 + bedS * 0.65);
          vec3 vSN = normalize((viewMatrix * vec4(normalize(wn + vec3(jointS * 0.16, bedS * 0.26, -jointS * 0.15)), 0.0)).xyz + vec3(0.0, 0.0, 1e-5));
          if (dot(vSN, normal) < 0.0) vSN = -vSN; normal = normalize(mix(normal, vSN, (1.0 - vCliffMeta.x) * 0.62));
        } else if (uRockStyleMode > 3.5) { vec3 faceN = normalize(cross(dFdx(vCliffViewPos), dFdy(vCliffViewPos)) + vec3(0.0, 0.0, 1e-5)); if (dot(faceN, normal) < 0.0) faceN = -faceN; normal = normalize(mix(normal, faceN, 0.36 * (1.0 - vCliffMeta.x))); }
        float rimN = smoothstep(0.06, 0.84, vCliffMeta.x); if (rimN > 0.01) { vec3 tVN = normalize(vCliffTerrViewN + vec3(0.0, 0.0, 1e-5)); if (dot(tVN, normal) < 0.0) tVN = -tVN; normal = normalize(mix(normal, tVN, rimN)); }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\nvec3 cLightN = normalize(mix(normalize(vCliffWNorm + vec3(0.0, 1e-5, 0.0)), normalize(vCliffTerrWN + vec3(0.0, 1e-5, 0.0)), smoothstep(0.06, 0.84, vCliffMeta.x)));\nreflectedLight.directDiffuse += diffuseColor.rgb * evalWorldLightField(vCliffWPos, cLightN, uWorldLightRange.x, uWorldLightRange.y) * mix(0.40, 0.38, smoothstep(0.2, 0.9, vCliffMeta.x));`);
  };
  return mat;
}
function getCliffRockMaterial(style: RockVisualStyle = currentRockStyle): THREE.MeshLambertMaterial {
  return (style === 'stratified_karst' || style === 'painterly_gouache') ? (cachedCliffMatSmooth ??= buildCliffRockMaterial(false)) : (cachedCliffMatFlat ??= buildCliffRockMaterial(true));
}

export function syncTerrainCliffStyle(settings: GameSettings): boolean {
  const sig = getCliffSettingsSignature(settings.cliffPreset, settings.cliffParams, settings.rockStyle, settings.mountainRockMode);
  rockStyleModeUniform.value = rockStyleToMode(settings.rockStyle); mtnCalmModeUniform.value = mtnModeToCalm(settings.rockStyle, settings.mountainRockMode); cliffActiveUniform.value = settings.cliffPreset === 'terrain_only' ? 0 : 1;
  if (sig === currentCliffSig) return false;
  currentRockStyle = settings.rockStyle; currentMountainRockMode = settings.mountainRockMode;
  currentCliffPreset = settings.cliffPreset; currentCliffParams = { ...settings.cliffParams }; currentCliffSig = sig;
  setActiveCliffPhysicsConfig({ preset: currentCliffPreset, params: currentCliffParams, rockStyle: currentRockStyle, mountainMode: currentMountainRockMode });
  for (const rebuild of liveCliffRebuilders) rebuild();
  return true;
}
export function mapTileTypeToAtlasSlot(tt: number, isOverworld: boolean): number { return tt === 6 ? (isOverworld ? 6 : 11) : tt === 15 ? (isOverworld ? 10 : 7) : SLOT_TABLE[tt] ?? 0; }

export function getBiomeAtlasTexture(): THREE.Texture {
  if (cachedAtlasTex) return cachedAtlasTex;
  const tex = new THREE.TextureLoader().load(assetUrl('./textures/biome_atlas_rgba.png'), (l) => {
    l.needsUpdate = true; setDefaultBiomeAtlasImage(l.image as CanvasImageSource);
    if (lastSyncedGroundSettings) syncTerrainGroundStyle(lastSyncedGroundSettings);
  });
  tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.generateMipmaps = false; tex.flipY = true;
  return (cachedAtlasTex = tex);
}

export function syncTerrainGroundStyle(settings: GameSettings): void {
  lastSyncedGroundSettings = settings;
  const resolved = resolveGroundAtlas(settings, getBiomeAtlasTexture());
  currentGroundAtlasState = resolved;
  cliffAtlasUniform.value = resolved.texture; cliffCustomSlotBitsUniform.value = resolved.customSlotBits; cliffMicroDetailUniform.value = resolved.microDetail;
  for (const u of liveTerrainUniforms) { u.uBiomeAtlas.value = resolved.texture; u.uCustomSlotBits.value = resolved.customSlotBits; u.uMicroDetail.value = resolved.microDetail; }
}

export function getTerrainHeightExact(zone: WorldZoneData, x: number, z: number): number {
  ensureZoneTerrainUnpacked(zone);
  const W = zone.width, D = zone.depth, cx = Math.max(0, Math.min(W - 1.001, x)), cz = Math.max(0, Math.min(D - 1.001, z));
  const x0 = Math.floor(cx), z0 = Math.floor(cz), fx = cx - x0, fz = cz - z0, r0 = z0 * W + x0, r1 = r0 + W;
  return ((zone.height[r0] ?? 0) * (1 - fx) + (zone.height[r0 + 1] ?? 0) * fx) * (1 - fz) + ((zone.height[r1] ?? 0) * (1 - fx) + (zone.height[r1 + 1] ?? 0) * fx) * fz;
}

function buildPackedBiomeMapTexture(zone: WorldZoneData): THREE.DataTexture {
  ensureZoneTerrainUnpacked(zone);
  const W = zone.width, D = zone.depth, isOverworld = zone.id === 'overworld', slots = new Uint8Array(W * D), data = new Uint8Array(W * D * 4);
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const idx = z * W + x, tt = zone.tileType[idx] ?? 0, h = zone.height[idx] ?? 0;
    slots[idx] = isOverworld && h >= 92.0 && tt !== 8 ? 10 : mapTileTypeToAtlasSlot(tt, isOverworld);
  }
  for (let z = 0; z < D; z++) {
    const r0 = z * W, r1 = Math.min(D - 1, z + 1) * W;
    for (let x = 0; x < W; x++) {
      const x1 = Math.min(W - 1, x + 1), out = (r0 + x) * 4;
      data[out] = slots[r0 + x]; data[out + 1] = slots[r0 + x1]; data[out + 2] = slots[r1 + x]; data[out + 3] = slots[r1 + x1];
    }
  }
  const tex = new THREE.DataTexture(data, W, D, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.flipY = false; tex.needsUpdate = true;
  return tex;
}

export interface MicroFloraChunk { cx: number; cz: number; visible: boolean; meshes: THREE.Mesh[]; instId?: number; }
export interface MicroFloraBundle { group: THREE.Group; chunks: MicroFloraChunk[]; setChunkVisible?: (ch: MicroFloraChunk, vis: boolean) => void; ensureFloraNear?: (fx: number, fz: number, radius?: number) => void; dispose: () => void; }
interface PrimitiveTemplate { pos: Float32Array; norm: Float32Array; idx: Uint16Array; vCount: number; iCount: number; }
interface FloraRec { kind: number; x: number; y: number; z: number; s: number; yaw: number; r: number; g: number; b: number; }
const _ID_MAT = new THREE.Matrix4();
class DynamicBatch {
  public readonly mesh: THREE.BatchedMesh;
  private capI: number; private capV: number; private capIdx: number; private usedI = 0; private usedV = 0; private usedIdx = 0;
  constructor(mat: THREE.Material, castShadow: boolean, receiveShadow: boolean, capI: number, capV: number, capIdx: number) {
    this.capI = capI; this.capV = Math.max(65536, capV); this.capIdx = Math.max(65536, capIdx);
    const bm = new THREE.BatchedMesh(this.capI, this.capV, this.capIdx, mat);
    bm.castShadow = castShadow; bm.receiveShadow = receiveShadow; bm.perObjectFrustumCulled = true; bm.sortObjects = false;
    bm.frustumCulled = bm.visible = bm.matrixAutoUpdate = false; bm.updateMatrix(); this.mesh = bm;
  }
  public addGeo(geo: THREE.BufferGeometry): number {
    const vc = geo.getAttribute('position').count, ic = geo.getIndex()!.count;
    if (this.usedV + vc > this.capV || this.usedIdx + ic > this.capIdx) {
      this.capV = Math.max(this.capV * 2, this.usedV + vc + 16384); this.capIdx = Math.max(this.capIdx * 2, this.usedIdx + ic + 32768);
      this.mesh.setGeometrySize(this.capV, this.capIdx);
    }
    const gid = this.mesh.addGeometry(geo); this.usedV += vc; this.usedIdx += ic; return gid;
  }
  public addInst(gid: number): number {
    if (this.usedI + 1 > this.capI) { this.capI = Math.max(this.capI * 2, this.usedI + 32); this.mesh.setInstanceCount(this.capI); }
    const id = this.mesh.addInstance(gid); this.mesh.setMatrixAt(id, _ID_MAT); this.mesh.setVisibleAt(id, true);
    this.usedI++; this.mesh.visible = true; return id;
  }
  public dispose(): void { this.mesh.dispose(); }
}

function toTemplate(src: THREE.BufferGeometry): PrimitiveTemplate {
  const posAttr = src.getAttribute('position'); if (!src.getAttribute('normal')) src.computeVertexNormals();
  const normAttr = src.getAttribute('normal'), vCount = posAttr.count, pos = new Float32Array(vCount * 3), norm = new Float32Array(vCount * 3);
  for (let i = 0; i < vCount; i++) {
    const o = i * 3;
    pos[o] = posAttr.getX(i); pos[o + 1] = posAttr.getY(i); pos[o + 2] = posAttr.getZ(i);
    norm[o] = normAttr.getX(i); norm[o + 1] = normAttr.getY(i); norm[o + 2] = normAttr.getZ(i);
  }
  const srcIdx = src.getIndex(), idx = srcIdx ? Uint16Array.from({ length: srcIdx.count }, (_, i) => srcIdx.getX(i)) : Uint16Array.from({ length: vCount }, (_, i) => i);
  src.dispose(); return { pos, norm, idx, vCount, iCount: idx.length };
}

function bakeMergedFloraGeo(templates: PrimitiveTemplate[], items: FloraRec[]): THREE.BufferGeometry {
  let totalV = 0, totalI = 0;
  for (const it of items) { totalV += templates[it.kind].vCount; totalI += templates[it.kind].iCount; }
  const pos = new Float32Array(totalV * 3), norm = new Float32Array(totalV * 3), col = new Float32Array(totalV * 3), idx = new Uint32Array(totalI);
  let vOff = 0, iOff = 0;
  for (const it of items) {
    const t = templates[it.kind], cy = Math.cos(it.yaw), sy = Math.sin(it.yaw), sc = it.s;
    for (let i = 0; i < t.vCount; i++) {
      const si = i * 3, di = (vOff + i) * 3, px = t.pos[si] * sc, py = t.pos[si + 1] * sc, pz = t.pos[si + 2] * sc, nx = t.norm[si], ny = t.norm[si + 1], nz = t.norm[si + 2];
      pos[di] = px * cy + pz * sy + it.x; pos[di + 1] = py + it.y; pos[di + 2] = -px * sy + pz * cy + it.z;
      norm[di] = nx * cy + nz * sy; norm[di + 1] = ny; norm[di + 2] = -nx * sy + nz * cy;
      col[di] = it.r; col[di + 1] = it.g; col[di + 2] = it.b;
    }
    for (let i = 0; i < t.iCount; i++) idx[iOff + i] = t.idx[i] + vOff;
    vOff += t.vCount; iOff += t.iCount;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.computeBoundingSphere();
  return geo;
}

function makeBladeTemplate(blades: number, phase: number, halfW: number, offR: number, baseH: number, hStep: number, hMod: number): PrimitiveTemplate {
  const g = new THREE.BufferGeometry(), v: number[] = [], n: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + phase, ca = Math.cos(a), sa = Math.sin(a), px = -sa * halfW, pz = ca * halfW, ox = ca * offR, oz = sa * offR;
    v.push(ox + px, 0, oz + pz, ox - px, 0, oz - pz, ox + ca * 0.14, baseH + (b % hMod) * hStep, oz + sa * 0.14);
    n.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  return toTemplate(g);
}

function blurChannel(buf: Float32Array, tmp: Float32Array, W: number, D: number, passes: number): void {
  for (let p = 0; p < passes; p++) {
    for (let z = 0; z < D; z++) for (let x = 0, r = z * W; x < W; x++) {
      const xm2 = x > 1 ? x - 2 : 0, xm1 = x > 0 ? x - 1 : 0, xp1 = x + 1 < W ? x + 1 : W - 1, xp2 = x + 2 < W ? x + 2 : W - 1;
      tmp[r + x] = (buf[r + xm2] + buf[r + xm1] * 4 + buf[r + x] * 6 + buf[r + xp1] * 4 + buf[r + xp2]) * 0.0625;
    }
    for (let z = 0; z < D; z++) {
      const zm2 = (z > 1 ? z - 2 : 0) * W, zm1 = (z > 0 ? z - 1 : 0) * W, z0 = z * W, zp1 = (z + 1 < D ? z + 1 : D - 1) * W, zp2 = (z + 2 < D ? z + 2 : D - 1) * W;
      for (let x = 0; x < W; x++) buf[z0 + x] = (tmp[zm2 + x] + tmp[zm1 + x] * 4 + tmp[z0 + x] * 6 + tmp[zp1 + x] * 4 + tmp[zp2 + x]) * 0.0625;
    }
  }
}

function buildSmoothOverworldSplatTextures(zone: WorldZoneData): { splatA: THREE.DataTexture; splatB: THREE.DataTexture } {
  ensureZoneTerrainUnpacked(zone);
  const W = zone.width, D = zone.depth, N = W * D, dataA = new Uint8Array(N * 4), dataB = new Uint8Array(N * 4), buf = new Float32Array(N), tmp = new Float32Array(N);
  const fillAndPack = (target: Uint8Array, ch: number, passes: number, pred: (tt: number, h: number) => number) => {
    for (let i = 0; i < N; i++) buf[i] = pred(zone.tileType[i] ?? 0, zone.height[i] ?? 0);
    blurChannel(buf, tmp, W, D, passes);
    for (let i = 0; i < N; i++) target[i * 4 + ch] = Math.max(0, Math.min(255, Math.round(buf[i] * 255)));
  };
  fillAndPack(dataA, 0, 2, (tt) => (tt === 5 ? 1 : 0)); fillAndPack(dataA, 1, 2, (tt) => (tt === 4 ? 1 : 0));
  fillAndPack(dataA, 2, 2, (tt) => (tt === 6 || tt === 14 ? 1 : 0)); fillAndPack(dataA, 3, 3, (tt) => (tt === 3 ? 1 : 0));
  fillAndPack(dataB, 0, 3, (tt) => (tt === 2 ? 1 : 0)); fillAndPack(dataB, 1, 3, (tt, h) => (tt === 1 || tt === 9 || (tt === 8 && h < 16) ? 1 : 0));
  fillAndPack(dataB, 2, 3, (tt, h) => (tt === 7 || (tt === 8 && h >= 16) ? 1 : 0)); fillAndPack(dataB, 3, 3, (tt, h) => (tt === 10 || tt === 15 || (h >= 92 && tt !== 8) ? 1 : 0));
  const mkTex = (d: Uint8Array) => {
    const t = new THREE.DataTexture(d, W, D, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.flipY = false; t.needsUpdate = true; return t;
  };
  return { splatA: mkTex(dataA), splatB: mkTex(dataB) };
}

const BLDG_FLORA_CLEAR = new Set([
  'terrain_cottage', 'terrain_watermill', 'terrain_tavern_inn', 'terrain_smithy_forge', 'terrain_chateau_ruin',
  'bldg_carnesses_chapel', 'kit_occitan_ostal_a', 'kit_occitan_ostal_b', 'kit_alpine_buron_hut',
  'kit_comus_bell_chapel', 'kit_valfoix_parish_church', 'kit_castellas_garrison_hall', 'kit_thermal_arcaded_hospice',
]);

export function buildBatchedMicroFlora(zone: WorldZoneData): MicroFloraBundle {
  const group = new THREE.Group(), chunks: MicroFloraChunk[] = [];
  if (zone.id.startsWith('int_')) return { group, chunks, dispose: () => {} };
  const isSub = zone.id !== 'overworld', W = zone.width, D = zone.depth;
  const tuftTpl = makeBladeTemplate(4, 0.35, 0.06, 0, 0.24, 0.08, 2), reedTpl = makeBladeTemplate(5, 0.15, 0.038, 0.09, 0.52, 0.14, 3);
  const shrubRaw = new THREE.BufferGeometry(), fVerts: number[] = [], fNorms: number[] = [];
  for (let b = 0; b < 6; b++) {
    const a = (b / 6) * Math.PI * 2 + (b % 2) * 0.22, ca = Math.cos(a), sa = Math.sin(a), px = -sa * 0.075, pz = ca * 0.075, reach = 0.26 + (b % 3) * 0.05;
    const hMid = 0.17 + (b % 2) * 0.05, hTip = 0.11 + (b % 3) * 0.04, bx1 = ca * 0.02 + px, bz1 = sa * 0.02 + pz, bx2 = ca * 0.02 - px, bz2 = sa * 0.02 - pz;
    const mx1 = ca * reach * 0.56 + px * 0.8, mz1 = sa * reach * 0.56 + pz * 0.8, mx2 = ca * reach * 0.56 - px * 0.8, mz2 = sa * reach * 0.56 - pz * 0.8;
    fVerts.push(bx1, 0, bz1, mx1, hMid, mz1, bx2, 0, bz2, bx2, 0, bz2, mx1, hMid, mz1, mx2, hMid, mz2, mx1, hMid, mz1, ca * reach, hTip, sa * reach, mx2, hMid, mz2);
    for (let k = 0; k < 9; k++) fNorms.push(ca * 0.25, 0.96, sa * 0.25);
  }
  shrubRaw.setAttribute('position', new THREE.Float32BufferAttribute(fVerts, 3)); shrubRaw.setAttribute('normal', new THREE.Float32BufferAttribute(fNorms, 3));
  const rockRaw = new THREE.OctahedronGeometry(0.16, 1); rockRaw.scale(1.32, 0.56, 1.12);
  const allTpls = [tuftTpl, reedTpl, toTemplate(shrubRaw), toTemplate(rockRaw), toTemplate(new THREE.OctahedronGeometry(0.068, 0))];
  const leafMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide });
  leafMat.customProgramCacheKey = () => 'mont_flora_upnormal_v2_wl1';
  leafMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, worldLightFieldUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFloraWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloraWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vFloraWPos;\n${WORLD_LIGHT_FIELD_PARS_GLSL}`)
      .replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse += diffuseColor.rgb * evalWorldLightField(vFloraWPos, vec3(0.0, 1.0, 0.0), uWorldLightRange.x, uWorldLightRange.y) * 0.36;`);
  };
  const bldgBlocked = new Uint8Array(W * D);
  for (const inst of zone.instances) {
    if (isSub) {
      if (inst.asset.startsWith('enemy_') || inst.asset.startsWith('animal_') || inst.asset.startsWith('npc_')) continue;
      const bx = Math.round(inst.x), bz = Math.round(inst.z), r2 = inst.asset.includes('rail') ? 2 : 1;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const xx = bx + dx, zz = bz + dz; if (xx >= 0 && xx < W && zz >= 0 && zz < D && dx * dx + dz * dz <= r2) bldgBlocked[zz * W + xx] = 1; }
    } else if (inst.asset.startsWith('bldg_') || inst.asset.startsWith('kit_abbey') || inst.asset.startsWith('kit_watch') || BLDG_FLORA_CLEAR.has(inst.asset)) {
      const bx = Math.round(inst.x), bz = Math.round(inst.z);
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) { const xx = bx + dx, zz = bz + dz; if (xx >= 0 && xx < W && zz >= 0 && zz < D && dx * dx + dz * dz <= 7) bldgBlocked[zz * W + xx] = 1; }
    }
  }
  const pal = (arr: number[]) => arr.map((hex): [number, number, number] => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; });
  const grassP = pal(isSub ? [0x2a5a44, 0x35694e, 0x244c3b, 0x3f6e4c] : [0x4c6830, 0x5c7738, 0x6d8240, 0x7a8546, 0x425b2a]), rockP = pal(isSub ? [0x5c626e, 0x706a62, 0x4c525e, 0x7c7870] : [0x8b8374, 0x767066, 0x9b9180, 0x67655b]);
  const flowerP = pal(isSub ? [0x38d8d0, 0x7c5ca8, 0xd8a84a] : [0xe8c84a, 0xf2ebe0, 0xd87c4a, 0x9f7ce0]), reedP = pal(isSub ? [0x285a48, 0x346b56, 0x204b3c] : [0x446631, 0x54773a, 0x648040, 0x3b592b]), shrubP = pal(isSub ? [0x285c44, 0x336b4e, 0x224c38, 0x3d6e4a] : [0x46642c, 0x547234, 0x627c3b, 0x3f5b28, 0x6b7b3e]);
  const CELL = !isSub && W >= 400 ? 64 : 48;
  const floraBatch = new DynamicBatch(leafMat, false, true, !isSub && W >= 400 ? 256 : 64, !isSub && W >= 400 ? 524288 : 131072, !isSub && W >= 400 ? 786432 : 262144);
  group.add(floraBatch.mesh);
  const setChunkVisible = (ch: MicroFloraChunk, vis: boolean) => { ch.visible = vis; if (ch.instId !== undefined) floraBatch.mesh.setVisibleAt(ch.instId, vis); };
  if (!isSub && W >= 400) {
    // Lazy chunk-streamed micro-flora for 960×960 overworld: zero upfront whole-map scan!
    const builtCells = new Set<string>(), cols = Math.ceil(W / CELL), rows = Math.ceil(D / CELL);
    const buildCell = (qx: number, qz: number) => {
      const k = `${qx}_${qz}`;
      if (builtCells.has(k) || qx < 0 || qz < 0 || qx >= cols || qz >= rows) return;
      builtCells.add(k);
      let seed = ((Math.imul(qx + 17, 73856093) ^ Math.imul(qz + 31, 19349663) ^ 4242) >>> 0);
      const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
      const pickPal = (p: Array<[number, number, number]>) => p[(rnd() * p.length) | 0];
      const list: FloraRec[] = [];
      const x0 = Math.max(10, qx * CELL), x1 = Math.min(W - 10, (qx + 1) * CELL);
      const z0 = Math.max(14, qz * CELL), z1 = Math.min(D - 12, (qz + 1) * CELL);
      for (let gz = z0; gz < z1; gz += 2) for (let gx = x0; gx < x1; gx += 2) {
        const idx = gz * W + gx, tt = zone.tileType[idx], h = zone.height[idx];
        const adj = (t: number) => zone.tileType[idx - 1] === t || zone.tileType[idx + 1] === t || zone.tileType[idx - W] === t || zone.tileType[idx + W] === t;
        if ((tt === 9 || (tt !== 8 && adj(8))) && tt !== 4 && tt !== 5 && tt !== 6 && h < 2.2) {
          const rx = gx + (rnd() - 0.5) * 1.4, rz = gz + (rnd() - 0.5) * 1.4, ry = getTerrainHeightExact(zone, rx, rz);
          if (ry > -0.15 && ry < 1.3) {
            if (rnd() < 0.55) { const [r, g, b] = pickPal(reedP); list.push({ kind: 1, x: rx, y: Math.max(0.02, ry - 0.04), z: rz, s: 0.8 + rnd() * 0.65, yaw: rnd() * Math.PI * 2, r, g, b }); }
            if (rnd() < 0.42) { const [r, g, b] = pickPal(rockP); list.push({ kind: 3, x: rx + (rnd() - 0.5) * 0.7, y: Math.max(-0.02, ry - 0.04), z: rz + (rnd() - 0.5) * 0.7, s: 0.72 + rnd() * 0.9, yaw: rnd() * Math.PI * 2, r, g, b }); }
          }
        }
        if ((tt !== 0 && tt !== 1 && tt !== 2 && tt !== 9) || h < 0.35 || h > 106.0 || Math.abs((zone.height[idx + 1] ?? h) - h) + Math.abs((zone.height[idx + W] ?? h) - h) > 0.88) continue;
        const rx = gx + (rnd() - 0.5) * 1.75, rz = gz + (rnd() - 0.5) * 1.75;
        if (bldgBlocked[Math.round(rz) * W + Math.round(rx)]) continue;
        const ry = getTerrainHeightExact(zone, rx, rz), roll = rnd(), nearRoad = adj(4) || adj(5);
        if (nearRoad && roll < 0.32) { const [r, g, b] = pickPal(rockP); list.push({ kind: 3, x: rx, y: ry - 0.02, z: rz, s: 0.48 + rnd() * 0.55, yaw: rnd() * Math.PI * 2, r, g, b }); }
        else if (roll < 0.44) { const [r, g, b] = pickPal(grassP); list.push({ kind: 0, x: rx, y: ry - 0.02, z: rz, s: 0.75 + rnd() * 0.75, yaw: rnd() * Math.PI * 2, r, g, b }); }
        else if (roll < 0.56) { const [r, g, b] = pickPal(shrubP); list.push({ kind: 2, x: rx, y: ry - 0.04, z: rz, s: 0.62 + rnd() * 0.85, yaw: rnd() * Math.PI * 2, r, g, b }); }
        else if (roll < 0.66) { const [r, g, b] = pickPal(rockP); list.push({ kind: 3, x: rx, y: ry + 0.01, z: rz, s: 0.55 + rnd() * 0.85, yaw: rnd() * Math.PI * 2, r, g, b }); }
        else if (roll < 0.74 && tt !== 2) { const [r, g, b] = pickPal(flowerP); list.push({ kind: 4, x: rx, y: ry + 0.14, z: rz, s: 0.65 + rnd() * 0.65, yaw: rnd() * Math.PI * 2, r, g, b }); }
      }
      if (!list.length) return;
      const geo0 = bakeMergedFloraGeo(allTpls, list), instId = floraBatch.addInst(floraBatch.addGeo(geo0));
      geo0.dispose(); group.matrixWorldNeedsUpdate = true;
      chunks.push({ cx: qx * CELL + CELL * 0.5, cz: qz * CELL + CELL * 0.5, visible: true, meshes: [], instId });
    };
    const ensureFloraNear = (fx: number, fz: number, radius = 84) => {
      const effR = isSoftwareGlEnv() ? Math.min(radius, 52) : radius;
      const qx0 = Math.max(0, Math.floor((fx - effR) / CELL)), qx1 = Math.min(cols - 1, Math.floor((fx + effR) / CELL));
      const qz0 = Math.max(0, Math.floor((fz - effR) / CELL)), qz1 = Math.min(rows - 1, Math.floor((fz + effR) / CELL));
      let builtNow = 0;
      for (let qz = qz0; qz <= qz1 && builtNow < 12; qz++) for (let qx = qx0; qx <= qx1 && builtNow < 12; qx++) {
        const k = `${qx}_${qz}`;
        if (!builtCells.has(k) && Math.hypot(qx * CELL + CELL * 0.5 - fx, qz * CELL + CELL * 0.5 - fz) <= effR + CELL * 0.65) { buildCell(qx, qz); builtNow++; }
      }
    };
    return { group, chunks, setChunkVisible, ensureFloraNear, dispose: () => { floraBatch.dispose(); leafMat.dispose(); } };
  }
  const allBuckets = new Map<string, { qx: number; qz: number; list: FloraRec[] }>(), pushRec = (rec: FloraRec) => { const qx = Math.floor(rec.x / CELL), qz = Math.floor(rec.z / CELL), k = `${qx}_${qz}`; let b = allBuckets.get(k); if (!b) { b = { qx, qz, list: [] }; allBuckets.set(k, b); } b.list.push(rec); };
  let seed = 4242, tuftC = 0, reedC = 0, shrubC = 0, rockC = 0, flowerC = 0;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }, pickPal = (p: Array<[number, number, number]>) => p[(rnd() * p.length) | 0];
  for (let gz = isSub ? 6 : 14; gz < D - (isSub ? 6 : 12); gz += 2) for (let gx = isSub ? 6 : 10; gx < W - (isSub ? 6 : 10); gx += 2) {
    const idx = gz * W + gx, tt = zone.tileType[idx], h = zone.height[idx], adj = (t: number) => zone.tileType[idx - 1] === t || zone.tileType[idx + 1] === t || zone.tileType[idx - W] === t || zone.tileType[idx + W] === t;
    if (isSub) {
      if (tt === 12 || tt === 15 || h < -0.8 || h > 2.4 || (zone.waterLevel > -1.5 && h < zone.waterLevel + 0.04)) continue;
      const rx = gx + (rnd() - 0.5) * 1.45, rz = gz + (rnd() - 0.5) * 1.45;
      if (bldgBlocked[Math.round(rz) * W + Math.round(rx)]) continue;
      const ry = getTerrainHeightExact(zone, rx, rz), nearW = zone.waterLevel > -1.5 && adj(8), nearWall = adj(12), roll = rnd();
      if (nearW && roll < 0.55 && reedC < 650) { reedC++; const [r, g, b] = pickPal(reedP); pushRec({ kind: 1, x: rx, y: Math.max(zone.waterLevel + 0.01, ry - 0.03), z: rz, s: 0.65 + rnd() * 0.55, yaw: rnd() * Math.PI * 2, r, g, b }); }
      else if ((tt === 2 || tt === 1 || nearW) && roll < 0.34 && shrubC < 900) { shrubC++; const [r, g, b] = pickPal(shrubP); pushRec({ kind: 2, x: rx, y: ry - 0.02, z: rz, s: 0.55 + rnd() * 0.65, yaw: rnd() * Math.PI * 2, r, g, b }); }
      else if ((tt === 2 || tt === 1 || nearWall || nearW) && roll < 0.56 && tuftC < 1600) { tuftC++; const [r, g, b] = pickPal(grassP); pushRec({ kind: 0, x: rx, y: ry - 0.01, z: rz, s: 0.65 + rnd() * 0.65, yaw: rnd() * Math.PI * 2, r, g, b }); }
      else if (roll < (nearWall ? 0.88 : 0.44) && rockC < 2600) { rockC++; const [r, g, b] = pickPal(rockP); pushRec({ kind: 3, x: rx, y: ry - 0.01, z: rz, s: 0.45 + rnd() * 0.72, yaw: rnd() * Math.PI * 2, r, g, b }); }
      else if (tt === 10 && roll < 0.65 && flowerC < 320) { flowerC++; const [r, g, b] = pickPal(flowerP); pushRec({ kind: 4, x: rx, y: ry + 0.05, z: rz, s: 0.6 + rnd() * 0.5, yaw: rnd() * Math.PI * 2, r, g, b }); }
      continue;
    }
    if ((tt === 9 || (tt !== 8 && adj(8))) && tt !== 4 && tt !== 5 && tt !== 6 && h < 2.2) {
      const rx = gx + (rnd() - 0.5) * 1.4, rz = gz + (rnd() - 0.5) * 1.4, ry = getTerrainHeightExact(zone, rx, rz);
      if (ry > -0.15 && ry < 1.3) {
        if (rnd() < 0.62 && reedC < 850) { reedC++; const [r, g, b] = pickPal(reedP); pushRec({ kind: 1, x: rx, y: Math.max(0.02, ry - 0.04), z: rz, s: 0.8 + rnd() * 0.65, yaw: rnd() * Math.PI * 2, r, g, b }); }
        if (rnd() < 0.50 && rockC < 1800) { rockC++; const [r, g, b] = pickPal(rockP); pushRec({ kind: 3, x: rx + (rnd() - 0.5) * 0.7, y: Math.max(-0.02, ry - 0.04), z: rz + (rnd() - 0.5) * 0.7, s: 0.72 + rnd() * 0.9, yaw: rnd() * Math.PI * 2, r, g, b }); }
      }
    }
    if ((tt !== 0 && tt !== 1 && tt !== 2 && tt !== 9) || h < 0.35 || h > 14.5 || Math.abs((zone.height[idx + 1] ?? h) - h) + Math.abs((zone.height[idx + W] ?? h) - h) > 0.78) continue;
    const rx = gx + (rnd() - 0.5) * 1.75, rz = gz + (rnd() - 0.5) * 1.75;
    if (bldgBlocked[Math.round(rz) * W + Math.round(rx)]) continue;
    const ry = getTerrainHeightExact(zone, rx, rz), roll = rnd(), nearRoad = adj(4) || adj(5);
    if (nearRoad && roll < 0.35 && rockC < 1800) { rockC++; const [r, g, b] = pickPal(rockP); pushRec({ kind: 3, x: rx, y: ry - 0.02, z: rz, s: 0.48 + rnd() * 0.55, yaw: rnd() * Math.PI * 2, r, g, b }); }
    else if (roll < 0.48 && tuftC < 3600) { tuftC++; const [r, g, b] = pickPal(grassP); pushRec({ kind: 0, x: rx, y: ry - 0.02, z: rz, s: 0.75 + rnd() * 0.75, yaw: rnd() * Math.PI * 2, r, g, b }); }
    else if (roll < 0.62 && shrubC < 950) { shrubC++; const [r, g, b] = pickPal(shrubP); pushRec({ kind: 2, x: rx, y: ry - 0.04, z: rz, s: 0.62 + rnd() * 0.85, yaw: rnd() * Math.PI * 2, r, g, b }); }
    else if (roll < 0.74 && rockC < 1800) { rockC++; const [r, g, b] = pickPal(rockP); pushRec({ kind: 3, x: rx, y: ry + 0.01, z: rz, s: 0.55 + rnd() * 0.85, yaw: rnd() * Math.PI * 2, r, g, b }); }
    else if (roll < 0.84 && tt !== 2 && flowerC < 800) { flowerC++; const [r, g, b] = pickPal(flowerP); pushRec({ kind: 4, x: rx, y: ry + 0.14, z: rz, s: 0.65 + rnd() * 0.65, yaw: rnd() * Math.PI * 2, r, g, b }); }
  }
  for (const { qx, qz, list } of allBuckets.values()) {
    const geo0 = bakeMergedFloraGeo(allTpls, list), instId = floraBatch.addInst(floraBatch.addGeo(geo0));
    geo0.dispose(); chunks.push({ cx: qx * CELL + CELL * 0.5, cz: qz * CELL + CELL * 0.5, visible: true, meshes: [], instId });
  }
  return { group, chunks, setChunkVisible, dispose: () => { floraBatch.dispose(); leafMat.dispose(); } };
}

function karstHash3(x: number, y: number, z: number): number { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2147483647)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function karstNoise2(x: number, z: number): number {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = karstHash3(xi, 11, zi), b = karstHash3(xi + 1, 11, zi), c = karstHash3(xi, 11, zi + 1), d = karstHash3(xi + 1, 11, zi + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
const CLIFF_KEEP_CLEAR_PREFIXES = [
  'bldg_', 'kit_occitan_', 'kit_alpine_', 'kit_comus_', 'kit_valfoix_', 'kit_castellas_', 'kit_thermal_', 'kit_abbey_', 'kit_castrum_', 'kit_drystone_', 'kit_palisade_', 'kit_bastion_', 'kit_montsegur_', 'kit_city_', 'kit_river_quay', 'kit_churchyard_', 'kit_camurac_', 'kit_cliff_ledge', 'kit_cliff_stone_steps',
  'kit_cliff_overhang', 'kit_canyon_natural_arch', 'kit_chasm_stone_bridge', 'kit_timber_trestle', 'kit_stone_staircase', 'kit_retaining_wall', 'kit_limestone_cave', 'kit_cliff_crypt', 'kit_granary_cellar', 'kit_smuggler_cliff', 'kit_mine_', 'kit_quarry_', 'kit_smelting_', 'kit_watchtower_', 'kit_stone_millrace', 'kit_toll_gatehouse', 'kit_inquisition_', 'kit_border_watch',
];
const CLIFF_KEEP_CLEAR_EXACT = new Set([
  'terrain_cottage', 'terrain_tavern_inn', 'terrain_smithy_forge', 'terrain_watermill', 'terrain_watchtower', 'terrain_chateau_ruin', 'terrain_mine_entrance', 'terrain_stone_bridge', 'terrain_city_gate', 'terrain_city_corner_tower', 'terrain_cliff_arch', 'terrain_stone_well', 'prop_town_fountain_plaza', 'kit_watch_chapel_knoll', 'kit_standing_stone_ring', 'prop_wooden_dock_pier', 'kit_stepping_stone_ford',
]);

function buildCliffExcludeMask(zone: WorldZoneData): Uint8Array {
  const W = zone.width, D = zone.depth, mask = new Uint8Array(W * D);
  for (let z = 0; z < D; z++) for (let x = 0, row = z * W; x < W; x++) {
    const idx = row + x, tt = zone.tileType[idx];
    if (tt !== 8 && tt !== 13 && tt !== 4 && tt !== 5 && tt !== 6 && tt !== 3) continue;
    mask[idx] = 1; const r = tt === 8 || tt === 13 ? 2 : 1, h0 = zone.height[idx];
    for (let dz = -r; dz <= r; dz++) {
      const nz = z + dz; if (nz < 0 || nz >= D) continue;
      for (let dx = -r; dx <= r; dx++) { const nx = x + dx; if (nx >= 0 && nx < W && (tt !== 8 && tt !== 13 || zone.height[nz * W + nx] < h0 + 2.4)) mask[nz * W + nx] = 1; }
    }
  }
  for (const inst of zone.instances) {
    const a = inst.asset;
    if (!CLIFF_KEEP_CLEAR_EXACT.has(a) && !CLIFF_KEEP_CLEAR_PREFIXES.some((p) => a.startsWith(p))) continue;
    const fp = getAssetFootprint(a), sc = inst.scale || 1; let rad = 2.6 * sc;
    if (fp) {
      if (fp.kind === 'obb') rad = Math.hypot(Math.max(Math.abs(fp.x0), Math.abs(fp.x1)), Math.max(Math.abs(fp.z0), Math.abs(fp.z1))) * sc + 1.3;
      else if (fp.kind === 'circle') rad = fp.radius * sc + 1.2;
      else if (fp.kind === 'compound') { let m = 2.0; for (const b of fp.boxes) m = Math.max(m, Math.hypot(Math.max(Math.abs(b.x0), Math.abs(b.x1)), Math.max(Math.abs(b.z0), Math.abs(b.z1)))); rad = m * sc + 1.4; }
    }
    const r2 = rad * rad, ri = Math.ceil(rad), x0 = Math.max(0, Math.floor(inst.x - ri)), x1 = Math.min(W - 1, Math.ceil(inst.x + ri));
    for (let z = Math.max(0, Math.floor(inst.z - ri)); z <= Math.min(D - 1, Math.ceil(inst.z + ri)); z++)
      for (let x = x0, row = z * W, dz = z - inst.z; x <= x1; x++) if ((x - inst.x) ** 2 + dz * dz <= r2) mask[row + x] = 1;
  }
  return mask;
}

export interface TerrainChunkLOD { mesh?: THREE.Mesh; cx: number; cz: number; tier: -1 | 0 | 1 | 2 | 3; setTier: (t: -1 | 0 | 1 | 2 | 3) => void; dispose: () => void; }

function buildOuterSkirt(zone: WorldZoneData): THREE.Mesh {
  const W = zone.width, D = zone.depth, STEP = Math.max(2, Math.round(W / 120)), rings = W >= 400 ? [0, 56, 165, 340, 560] : [0, 18, 52, 130], perim: Array<{ x: number; z: number; h: number; ox: number; oz: number }> = [];
  const addEdge = (x: number, z: number, ox: number, oz: number) => perim.push({ x, z, h: zone.height[Math.max(0, Math.min(D - 1, Math.round(z))) * W + Math.max(0, Math.min(W - 1, Math.round(x)))] ?? 12.0, ox, oz });
  for (let x = 0; x < W - 1; x += STEP) addEdge(x, 0, 0, -1); for (let z = 0; z < D - 1; z += STEP) addEdge(W - 1, z, 1, 0);
  for (let x = W - 1; x > 0; x -= STEP) addEdge(x, D - 1, 0, 1); for (let z = D - 1; z > 0; z -= STEP) addEdge(0, z, -1, 0);
  const P = perim.length, R = rings.length, positions = new Float32Array(P * R * 3), colors = new Float32Array(P * R * 3), indices: number[] = [];
  const cLowGrass = new THREE.Color(0x6d7c3e), cForest = new THREE.Color(0x425a2e), cRock = new THREE.Color(0x9e9789), cSnow = new THREE.Color(0xedf2f8), cMist = new THREE.Color(0x9cb4cc), tmp = new THREE.Color();
  for (let r = 0; r < R; r++) {
    const dist = rings[r], t = r / (R - 1);
    for (let i = 0; i < P; i++) {
      const p = perim[i], rx = p.x - W * 0.5, rz = p.z - D * 0.5, rl = Math.hypot(rx, rz) || 1;
      const dx = p.ox * 0.55 + (rx / rl) * 0.45, dz = p.oz * 0.55 + (rz / rl) * 0.45, dl = Math.hypot(dx, dz) || 1;
      const wx = p.x + (dx / dl) * dist, wz = p.z + (dz / dl) * dist;
      const ridgeA = 1 - Math.abs(Math.sin(wx * 0.009 + wz * 0.008) * Math.cos(wx * 0.007 - wz * 0.011));
      const ridgeB = Math.abs(Math.sin(wx * 0.022 - wz * 0.017)) * 24.0;
      const northBoost = wz < 80 ? Math.min(48, (80 - wz) * 0.18) : 0;
      const baseEdgeH = r === 0 ? p.h - 0.04 : Math.max(p.h, zone.waterLevel + 2.0);
      const wy = r === 0 ? baseEdgeH : baseEdgeH + (18 * t + 110 * t * t * ridgeA + ridgeB * t + northBoost * t);
      const vIdx = (r * P + i) * 3;
      positions[vIdx] = wx; positions[vIdx + 1] = wy; positions[vIdx + 2] = wz;
      if (wy >= 104) tmp.copy(cSnow); else if (wy >= 68) tmp.copy(cRock).lerp(cSnow, (wy - 68) / 36); else if (wy >= 44) tmp.copy(cForest).lerp(cRock, (wy - 44) / 24); else tmp.copy(cLowGrass).lerp(cForest, Math.min(1, t * 1.1));
      tmp.lerp(cMist, t * t * 0.40); colors[vIdx] = tmp.r; colors[vIdx + 1] = tmp.g; colors[vIdx + 2] = tmp.b;
    }
  }
  for (let r = 0; r < R - 1; r++) for (let i = 0; i < P; i++) { const ni = (i + 1) % P, a = r * P + i, b = r * P + ni, c = (r + 1) * P + i, d = (r + 1) * P + ni; indices.push(a, b, c, b, d, c); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3)); geo.setAttribute('color', new THREE.BufferAttribute(colors, 3)); geo.setIndex(indices); geo.computeVertexNormals(); geo.computeBoundingSphere();
  const skirt = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  skirt.receiveShadow = true; skirt.castShadow = skirt.matrixAutoUpdate = false; skirt.updateMatrix(); return skirt;
}

export function buildTabletopTerrainChunks(zone: WorldZoneData, showTileGrid: boolean, initialFocusX = 695, initialFocusZ = 540) {
  const W = zone.width, D = zone.depth, isOverworld = zone.id === 'overworld', useSplat = isOverworld && W >= 400;
  const dummyTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  dummyTex.needsUpdate = true;
  const splats = useSplat ? buildSmoothOverworldSplatTextures(zone) : { splatA: dummyTex, splatB: dummyTex };
  if (isOverworld) { cliffSplatAUniform.value = splats.splatA; cliffSplatBUniform.value = splats.splatB; cliffUseSplatUniform.value = useSplat ? 1.0 : 0.0; cliffZoneSizeUniform.value.set(W, D); }
  const biomeMapTex = useSplat ? dummyTex : buildPackedBiomeMapTexture(zone);
  let riverMaskTex = dummyTex;
  if (useSplat) {
    const riv = buildRiverSystem(CANONICAL_WORLD_SEED, W, D), rmBytes = new Uint8Array(W * D * 4);
    for (let i = 0; i < W * D; i++) {
      const d = riv.waterDistGrid[i], o = i * 4;
      const bed = d < 0.65 ? Math.max(0, Math.min(1, (0.65 - d) / 1.55)) : 0;
      const wet = d > -0.7 && d < 1.55 ? Math.max(0, Math.min(1, 1.0 - Math.max(0, d) / 1.55)) : 0;
      rmBytes[o] = Math.round(bed * 255); rmBytes[o + 1] = Math.round(wet * 255); rmBytes[o + 2] = 0; rmBytes[o + 3] = 255;
    }
    riverMaskTex = new THREE.DataTexture(rmBytes, W, D, THREE.RGBAFormat, THREE.UnsignedByteType);
    riverMaskTex.minFilter = riverMaskTex.magFilter = THREE.LinearFilter;
    riverMaskTex.wrapS = riverMaskTex.wrapT = THREE.ClampToEdgeWrapping;
    riverMaskTex.flipY = false; riverMaskTex.needsUpdate = true;
  }
  const uniforms = {
    uBiomeAtlas: { value: currentGroundAtlasState.texture ?? getBiomeAtlasTexture() }, uCustomSlotBits: { value: currentGroundAtlasState.customSlotBits }, uMicroDetail: { value: currentGroundAtlasState.microDetail },
    uBiomeMap: { value: biomeMapTex }, uSplatA: { value: splats.splatA }, uSplatB: { value: splats.splatB }, uRiverMaskTex: { value: riverMaskTex }, uUseSplat: { value: useSplat ? 1.0 : 0.0 },
    uZoneSize: { value: new THREE.Vector2(W, D) }, uGrid: { value: showTileGrid ? 1.0 : 0.0 }, uWaterLevel: { value: zone.waterLevel }, uIsOverworld: { value: isOverworld ? 1.0 : 0.0 },
    ...worldLightFieldUniforms, uWaterParamsE: sharedWaterUniforms.uWaterParamsE, uBedTintCol: sharedWaterUniforms.uBedTintCol, uRockStyleMode: rockStyleModeUniform, uMtnCalmMode: mtnCalmModeUniform, uCliffActive: cliffActiveUniform,
  };
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff }); liveTerrainUniforms.add(uniforms);
  material.addEventListener('dispose', () => { liveTerrainUniforms.delete(uniforms); if (riverMaskTex !== dummyTex) riverMaskTex.dispose(); });
  material.customProgramCacheKey = () => 'mont_terrain_lambert_v19_seamless_cliffs';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uWaterLevel, uIsOverworld;\nvarying vec3 vWPos, vWNorm, vViewPos; varying vec4 vTData;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wp = modelMatrix * vec4(transformed, 1.0); vec3 wn = normalize(mat3(modelMatrix) * objectNormal); vWPos = wp.xyz; vWNorm = wn;
        float macro1 = 0.91 + 0.09 * sin(wp.x * 0.042 + 0.5) * cos(wp.z * 0.048 - 0.3), macro2 = 0.96 + 0.04 * sin(wp.x * 0.19 - wp.z * 0.16);
        float slope = clamp(1.0 - wn.y, 0.0, 1.0), rockMix = smoothstep(0.155, 0.45, slope) * 0.97;
        float snowMix = uIsOverworld > 0.5 ? smoothstep(68.0, 96.0, wp.y) * smoothstep(0.24, 0.66, wn.y) * 0.95 : 0.0;
        float dryMask = smoothstep(uWaterLevel - 0.04, uWaterLevel + 0.16, wp.y), snowFade = uIsOverworld > 0.5 ? (1.0 - smoothstep(70.0, 94.0, wp.y)) : 1.0;
        vTData = vec4(macro1 * macro2, rockMix, snowMix, smoothstep(0.72, 0.90, wn.y) * dryMask * snowFade * (1.0 - smoothstep(14.0, 26.0, length(cameraPosition - wp.xyz))));`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n        vViewPos = -mvPosition.xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uBiomeAtlas, uBiomeMap, uSplatA, uSplatB, uRiverMaskTex; uniform vec2 uZoneSize;
        uniform float uGrid, uIsOverworld, uUseSplat, uCustomSlotBits, uMicroDetail, uRockStyleMode, uMtnCalmMode, uCliffActive;
        uniform vec4 uWaterParamsE; uniform vec3 uBedTintCol;
        varying vec3 vWPos, vWNorm, vViewPos; varying vec4 vTData;
        ${WORLD_LIGHT_FIELD_PARS_GLSL}
        float isCustomSlot(float s) { return mod(floor(uCustomSlotBits / exp2(floor(s + 0.5))), 2.0) > 0.5 ? 1.0 : 0.0; }
        vec3 sampleSlotLod(float col, float row, vec2 worldUV) { vec2 localUV = clamp(fract(worldUV), vec2(0.011), vec2(0.989)); return textureLod(uBiomeAtlas, vec2((col + localUV.x) * 0.25, 1.0 - (row + 1.0 - localUV.y) * 0.3333333), 0.0).rgb; }
        vec3 sampleBiomeCol(float slot, vec2 worldXZ) {
          float s = floor(slot + 0.5), col = mod(s, 4.0), row = floor(s * 0.25), scale = (s == 4.0 || s == 6.0 || s == 11.0) ? 0.54 : (s == 3.0 ? 0.42 : 0.28);
          if (isCustomSlot(s) < 0.5) return sampleSlotLod(col, row, worldXZ * scale);
          vec3 baseCol = sampleSlotLod(col, row, worldXZ * (scale * (0.92 + 0.22 * uMicroDetail)));
          if (s != 3.0 && s != 4.0 && s != 6.0 && s != 11.0 && uMicroDetail > 0.02) { vec2 rotXZ = vec2(worldXZ.x * 0.799 - worldXZ.y * 0.602, worldXZ.x * 0.602 + worldXZ.y * 0.799); baseCol = mix(baseCol, sampleSlotLod(col, row, rotXZ * (scale * 0.29) + vec2(0.37, 0.61)), clamp(uMicroDetail, 0.0, 1.6) * 0.22); }
          return mix(vec3(dot(baseCol, vec3(0.3333))), baseCol, 0.96 + 0.08 * clamp(uMicroDetail, 0.0, 1.6));
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (uIsOverworld < 0.5 && vWPos.y < -1.8) discard;
        vec3 sWN = normalize(vWNorm + vec3(0.0, 1e-5, 0.0)), groundCol = vec3(0.45);
        float fragSlope = clamp(1.0 - sWN.y, 0.0, 1.0), pureMtn = uMtnCalmMode > 1.5 ? smoothstep(42.0, 54.0, vWPos.y) : 0.0, use3DCliff = uIsOverworld * uCliffActive * (1.0 - pureMtn);
        float rockMask = mix(smoothstep(0.155, 0.45, fragSlope), smoothstep(0.32, 0.56, fragSlope), use3DCliff) * 0.97, snowMask = vTData.z;
        if (uUseSplat > 0.5) {
          vec2 sUv = (clamp(vWPos.xz, vec2(0.5), uZoneSize - vec2(1.5)) + 0.5) / uZoneSize;
          vec4 spA = textureLod(uSplatA, sUv, 0.0), spB = textureLod(uSplatB, sUv, 0.0);
          float vN = (sin(vWPos.x * 1.9 + cos(vWPos.z * 1.7) * 1.3) * 0.45 + cos(vWPos.z * 3.8 - vWPos.x * 3.2) * 0.33 + sin(vWPos.x * 7.6 + vWPos.z * 6.9) * 0.22) * 0.10;
          float dryW = smoothstep(0.28, 0.72, spB.g + vN), forW = smoothstep(0.28, 0.72, spB.r + vN), cropW = smoothstep(0.28, 0.66, spA.a + vN * 0.85);
          float dirtW = smoothstep(0.28, 0.58, spA.r + vN), flagW = smoothstep(0.30, 0.58, spA.b + vN * 0.52), cobW = smoothstep(0.30, 0.58, spA.g + vN * 0.48);
          float pavedRoadMask = clamp(max(cobW, max(flagW, dirtW * 0.88)), 0.0, 1.0), splatRockGate = mix(1.0, smoothstep(0.28, 0.50, fragSlope), use3DCliff);
          float foothillCalm = uMtnCalmMode > 1.5 ? (1.0 - smoothstep(26.0, 44.0, vWPos.y) * (1.0 - smoothstep(0.16, 0.34, fragSlope))) : 1.0;
          rockMask = clamp(max(rockMask, smoothstep(0.28, 0.68, spB.b + vN * 0.85) * 0.82 * foothillCalm * splatRockGate) * (1.0 - pavedRoadMask * 0.88), 0.0, 1.0);
          snowMask = clamp(max(vTData.z, smoothstep(0.34, 0.72, spB.a + vN * 0.6)), 0.0, 1.0);
          if (snowMask < 0.995 && rockMask < 0.995) {
            float mPatch = 0.5 + 0.5 * sin(vWPos.x * 0.11 + vWPos.z * 0.09) * cos(vWPos.x * 0.08 - vWPos.z * 0.13);
            if (max(cobW, max(flagW, dirtW)) < 0.995) {
              float mDry = 0.5 + 0.5 * sin(vWPos.x * 0.028 + sin(vWPos.z * 0.024) * 1.8) * cos(vWPos.z * 0.032 - vWPos.x * 0.016);
              vec3 sunMeadow = mix(vec3(0.42, 0.50, 0.22), vec3(0.66, 0.56, 0.26), smoothstep(0.24, 0.78, mDry * 0.65 + mPatch * 0.35));
              sunMeadow = mix(sunMeadow, vec3(0.46, 0.44, 0.26), smoothstep(46.0, 92.0, vWPos.y) * 0.34);
              if (max(dryW, max(forW, cropW)) < 0.995) {
                vec3 baseTurf = sampleBiomeCol(0.0, vWPos.xz);
                groundCol = mix(baseTurf, baseTurf * 0.64 + sunMeadow * 0.40, mix(0.56, 0.16, isCustomSlot(0.0)));
              }
              if (dryW > 0.01) { vec3 dryC = sampleBiomeCol(1.0, vWPos.xz); groundCol = mix(groundCol, mix(dryC * 0.70 + sunMeadow * 0.34, dryC * 0.90 + sunMeadow * 0.10, isCustomSlot(1.0)), dryW); }
              if (forW > 0.01) { vec3 forC = sampleBiomeCol(2.0, vWPos.xz); groundCol = mix(groundCol, mix(forC * 0.74 + sunMeadow * 0.24, forC * 0.92 + sunMeadow * 0.08, isCustomSlot(2.0)), forW); }
              if (cropW > 0.01) groundCol = mix(groundCol, sampleBiomeCol(3.0, vWPos.xz), cropW);
            }
            if (dirtW > 0.01 && max(flagW, cobW) < 0.995) {
              float rutN = 0.5 + 0.5 * sin(vWPos.x * 1.7 + vWPos.z * 1.5 + mPatch * 3.0);
              vec3 dCol = sampleBiomeCol(5.0, vWPos.xz) * (0.91 + 0.14 * rutN);
              float verge = smoothstep(0.18, 0.36, spA.r) * (1.0 - smoothstep(0.48, 0.68, spA.r));
              dCol = mix(dCol, dCol * 0.91 + vec3(0.03, 0.025, 0.01), verge * 0.45);
              groundCol = mix(groundCol, dCol, dirtW);
            }
            if (flagW > 0.01 && cobW < 0.995) groundCol = mix(groundCol, sampleBiomeCol(6.0, vWPos.xz), flagW);
            if (cobW > 0.01) groundCol = mix(groundCol, sampleBiomeCol(4.0, vWPos.xz), cobW);
          }
        } else {
          vec2 c0 = floor(vWPos.xz), f = fract(vWPos.xz), w = f * f * (3.0 - 2.0 * f);
          vec4 slots = floor(textureLod(uBiomeMap, (clamp(c0, vec2(0.0), uZoneSize - vec2(1.0)) + 0.5) / uZoneSize, 0.0) * 255.0 + 0.5);
          float s00 = slots.r, s10 = slots.g, s01 = slots.b, s11 = slots.a;
          if (s00 == s10 && s00 == s01 && s00 == s11) groundCol = sampleBiomeCol(s00, vWPos.xz);
          else {
            vec3 c00 = sampleBiomeCol(s00, vWPos.xz), c10 = (s10 == s00) ? c00 : sampleBiomeCol(s10, vWPos.xz);
            vec3 c01 = (s01 == s00) ? c00 : ((s01 == s10) ? c10 : sampleBiomeCol(s01, vWPos.xz));
            vec3 c11 = (s11 == s00) ? c00 : ((s11 == s10) ? c10 : ((s11 == s01) ? c01 : sampleBiomeCol(s11, vWPos.xz)));
            groundCol = mix(mix(c00, c10, w.x), mix(c01, c11, w.x), w.y);
          }
          float isRockTile = step(6.5, s00) * step(s00, 7.5);
          rockMask = clamp(max(vTData.y, isRockTile * 0.82), 0.0, 1.0);
        }
        if (rockMask > 0.01 && snowMask < 0.995) {
          vec2 rA = vec2(vWPos.x * 0.891 - vWPos.z * 0.454, vWPos.x * 0.454 + vWPos.z * 0.891);
          vec2 rB = vec2(vWPos.x * 0.485 - vWPos.z * 0.875, vWPos.x * 0.875 + vWPos.z * 0.485);
          vec3 tw = pow(abs(sWN), vec3(4.0));
          tw /= max(tw.x + tw.y + tw.z, 1e-4);
          vec3 cliffTex = vec3(0.0); float twSum = 0.0, octW = 0.35 * (1.0 - smoothstep(82.0, 108.0, length(vViewPos)));
          if (tw.x > 0.01) { vec2 uvX = vWPos.zy * 0.30; vec3 cX = sampleBiomeCol(7.0, uvX); cliffTex += (octW > 0.01 ? mix(cX, sampleBiomeCol(7.0, uvX * 2.1 + vec2(0.31, 0.17)), octW) : cX) * tw.x; twSum += tw.x; }
          if (tw.y > 0.01) { vec2 uvY = rA * 0.30; vec3 cY = sampleBiomeCol(7.0, uvY); cliffTex += (octW > 0.01 ? mix(cY, sampleBiomeCol(7.0, uvY * 2.1 + vec2(0.19, 0.43)), octW) : cY) * tw.y; twSum += tw.y; }
          if (tw.z > 0.01) { vec2 uvZ = vWPos.xy * 0.30; vec3 cZ = sampleBiomeCol(7.0, uvZ); cliffTex += (octW > 0.01 ? mix(cZ, sampleBiomeCol(7.0, uvZ * 2.1 + vec2(0.31, 0.17)), octW) : cZ) * tw.z; twSum += tw.z; }
          cliffTex /= max(twSum, 1e-4);
          float hiCalm = uMtnCalmMode > 1.5 ? smoothstep(42.0, 62.0, vWPos.y) : 0.0;
          float bed = mix(smoothstep(-0.35, 0.35, sin(vWPos.y * 1.75 + sin(rA.x * 0.072 + rB.y * 0.064) * 2.4)), 0.5 + 0.35 * sin(rA.x * 0.045 + rB.y * 0.038), hiCalm);
          float cleave = smoothstep(0.24, 0.76, 0.5 + 0.5 * sin(rA.x * 0.52 + vWPos.y * 0.36) * cos(rB.x * 0.48 - vWPos.y * 0.28));
          float facetLight = 0.82 + 0.24 * clamp(sWN.y * 0.55 + (sWN.x * 0.52 + sWN.z * 0.38) * 0.45 + 0.22, 0.0, 1.0);
          vec3 karstTone = mix(vec3(0.46, 0.44, 0.40), vec3(0.76, 0.73, 0.67), smoothstep(0.16, 0.84, bed * 0.56 + cleave * 0.44));
          vec3 cliffCol = mix(cliffTex, karstTone * (uRockStyleMode > 0.5 ? vec3(1.04, 1.01, 0.92) : vec3(1.0)), uIsOverworld * mix(0.60, 0.28, isCustomSlot(7.0))) * facetLight;
          float shelfMoss = smoothstep(0.64, 0.88, sWN.y) * (1.0 - smoothstep(58.0, 74.0, vWPos.y)) * uIsOverworld;
          cliffCol = mix(cliffCol, groundCol * 0.84 + vec3(0.08, 0.09, 0.04), shelfMoss * (uRockStyleMode > 0.5 ? 0.58 : 0.42));
          if (uIsOverworld < 0.5) cliffCol *= 0.44;
          float effRockM = uRockStyleMode > 0.5 ? smoothstep(0.06, 0.94, rockMask + (cleave - 0.5) * 0.16 * (1.0 - rockMask)) : rockMask;
          groundCol = mix(groundCol, cliffCol, effRockM);
        }
        if (snowMask > 0.01) { vec3 snC = sampleBiomeCol(10.0, vWPos.xz); groundCol = snowMask >= 0.995 ? snC : mix(groundCol, snC, snowMask); }
        if (uUseSplat > 0.5 && (uWaterParamsE.y > 0.01 || uWaterParamsE.z > 0.5)) {
          vec2 rmUv = (clamp(vWPos.xz, vec2(0.5), uZoneSize - vec2(1.5)) + 0.5) / uZoneSize;
          vec2 rMask = textureLod(uRiverMaskTex, rmUv, 0.0).rg;
          if (uWaterParamsE.z > 0.5 && rMask.r > 0.02) {
            vec2 p1 = vWPos.xz * 2.15, p2 = vWPos.xz * 4.8 + vec2(3.7, 1.9);
            vec2 c1 = floor(p1), f1 = fract(p1) - 0.5, c2 = floor(p2), f2 = fract(p2) - 0.5;
            float h1 = fract(sin(dot(c1, vec2(127.1, 311.7))) * 43758.5453), h2 = fract(sin(dot(c2, vec2(269.5, 183.3))) * 43758.5453);
            float cob1 = smoothstep(0.46, 0.16, length(f1 + (vec2(h1, fract(h1 * 17.3)) - 0.5) * 0.28));
            float cob2 = smoothstep(0.44, 0.15, length(f2 + (vec2(h2, fract(h2 * 13.7)) - 0.5) * 0.24));
            vec3 gravelBase = uBedTintCol * (0.72 + 0.24 * sin(vWPos.x * 0.45 + vWPos.z * 0.38));
            vec3 stoneLight = mix(uBedTintCol * 1.18, vec3(0.76, 0.72, 0.62), h1 * 0.55), stoneDark = uBedTintCol * 0.56;
            vec3 bedCol = mix(mix(gravelBase, mix(stoneDark, stoneLight, h1), cob1 * 0.68), mix(stoneDark * 0.85, stoneLight * 0.96, h2), cob2 * 0.45);
            groundCol = mix(groundCol, bedCol, smoothstep(0.05, 0.72, rMask.r));
          }
          if (uWaterParamsE.y > 0.01 && rMask.g > 0.02) {
            groundCol = mix(groundCol, groundCol * vec3(0.56, 0.58, 0.54), smoothstep(0.04, 0.85, rMask.g) * uWaterParamsE.y * 0.78);
          }
        }
        groundCol *= vTData.x;
        if (uGrid > 0.5 && vTData.w > 0.02) {
          vec2 tf = fract(vWPos.xz + 0.5), dEdge = min(tf, 1.0 - tf); float minD = min(dEdge.x, dEdge.y), seam = 1.0 - smoothstep(0.012, 0.026, minD);
          groundCol = mix(groundCol, groundCol * 0.86, seam * vTData.w * 0.22);
        }
        diffuseColor.rgb = groundCol;`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        if (uIsOverworld > 0.5 && rockMask > 0.04) {
          vec2 nA = vec2(vWPos.x * 0.891 - vWPos.z * 0.454, vWPos.x * 0.454 + vWPos.z * 0.891);
          vec2 nB = vec2(vWPos.x * 0.485 - vWPos.z * 0.875, vWPos.x * 0.875 + vWPos.z * 0.485);
          float bedWarp = sin(nA.x * 0.08 + nB.y * 0.07) * 2.2 + cos(nA.y * 0.21 - nB.x * 0.17) * 0.65;
          float bedStep = sin(vWPos.y * 2.25 + bedWarp);
          float jointA = sin(nA.x * 0.86 + bedStep * 0.75) * cos(nB.x * 0.92 - vWPos.y * 0.42);
          float jointB = cos(nB.y * 1.15 - nA.y * 0.65 + vWPos.y * 0.55);
          vec3 wPerturb = normalize(sWN + vec3(jointA * 0.28 + jointB * 0.14, bedStep * 0.36, -jointA * 0.24 + jointB * 0.16) + vec3(0.0, 1e-5, 0.0));
          vec3 vStrataRaw = (viewMatrix * vec4(wPerturb, 0.0)).xyz;
          float vSLen = length(vStrataRaw);
          vec3 vStrataN = vSLen > 1e-5 ? vStrataRaw / vSLen : normal;
          if (dot(vStrataN, normal) < 0.0) vStrataN = -vStrataN;
          float pertScale = uMtnCalmMode > 1.5 ? mix(0.86, 0.14, smoothstep(40.0, 58.0, vWPos.y)) : (uMtnCalmMode > 0.5 ? mix(0.86, 0.44, smoothstep(42.0, 70.0, vWPos.y)) : 0.86);
          normal = normalize(mix(normal, vStrataN, smoothstep(0.18, 0.82, rockMask) * pertScale));
        }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse += diffuseColor.rgb * evalWorldLightField(vWPos, sWN, uWorldLightRange.x, uWorldLightRange.y) * mix(0.68, 0.38, uIsOverworld);`);
  };
  const group = new THREE.Group(), terrainChunks: TerrainChunkLOD[] = [];
  const cliffExcludeMask = isOverworld ? buildCliffExcludeMask(zone) : null;
  const buildChunkGeo = (cx: number, cz: number, segX: number, segZ: number, step: number, defH = 0) => {
    const cols = Math.max(1, Math.ceil(segX / step)), rows = Math.max(1, Math.ceil(segZ / step)), geo = new THREE.PlaneGeometry(segX, segZ, cols, rows);
    geo.rotateX(-Math.PI / 2); const pos = geo.attributes.position as THREE.BufferAttribute;
    const slAt = (k: number) => Math.hypot((zone.height[k + 1] - zone.height[k - 1]) * 0.5, (zone.height[k + W] - zone.height[k - W]) * 0.5);
    for (let r = 0; r <= rows; r++) {
      const gz = Math.min(D - 1, cz + Math.round((r / rows) * segZ));
      for (let c = 0; c <= cols; c++) {
        const gx = Math.min(W - 1, cx + Math.round((c / cols) * segX)), idx = gz * W + gx, h = zone.height[idx] ?? defH;
        let vx = gx, vy = h, vz = gz;
        if (isOverworld && cliffExcludeMask && step <= 2 && r > 0 && r < rows && c > 0 && c < cols && !cliffExcludeMask[idx] && gx > 2 && gx < W - 3 && gz > 2 && gz < D - 3) {
          const gxH = (zone.height[idx + 1] - zone.height[idx - 1]) * 0.5, gzH = (zone.height[idx + W] - zone.height[idx - W]) * 0.5, sl = Math.hypot(gxH, gzH), tt = zone.tileType[idx];
          if (sl >= 0.38 || ((tt === 7 || tt === 15) && sl >= 0.24)) {
            const minNbrSl = Math.min(slAt(idx - 1), slAt(idx + 1), slAt(idx - W), slAt(idx + W)), invS = 1 / Math.max(sl, 1e-4), nx = -gxH * invS, nz = -gzH * invS;
            const rw = Math.min(1, Math.max((sl - 0.34) / 0.48, tt === 7 || tt === 15 ? 0.45 : 0)), strGate = Math.max(0, Math.min(1, (minNbrSl - 0.45) / 0.45));
            const strata = Math.sin(h * 1.45 + karstNoise2(gx * 0.08, gz * 0.08) * 3.2) * 0.10, recGate = Math.max(0, Math.min(1, (minNbrSl - 0.88) / 0.40));
            const skipHighRecess = h >= 46 && resolveEffectiveMountainMode(currentRockStyle, currentMountainRockMode) === 'pure_terrain';
            const recess = sl >= 0.96 && recGate > 0 && currentCliffPreset !== 'terrain_only' && !skipHighRecess ? -0.42 * rw * recGate : 0;
            const push = Math.max(-0.50, Math.min(0.10, strata * rw * strGate + recess));
            vx = gx + nx * push; vz = gz + nz * push;
          }
        }
        pos.setXYZ(r * (cols + 1) + c, vx, vy, vz);
      }
    }
    geo.computeVertexNormals();
    if (step > 1) {
      const nrm = geo.attributes.normal as THREE.BufferAttribute, idx0 = geo.getIndex()!;
      const pArr = Array.from(pos.array as Float32Array), nArr = Array.from(nrm.array as Float32Array), iArr = Array.from(idx0.array);
      const addSkirt = (ring: number[], flip: boolean) => {
        const base = pArr.length / 3;
        for (const vi of ring) { pArr.push(pos.getX(vi), pos.getY(vi) - 0.55, pos.getZ(vi)); nArr.push(nrm.getX(vi), nrm.getY(vi), nrm.getZ(vi)); }
        for (let k = 0; k < ring.length - 1; k++) { const a = ring[k], b = ring[k + 1], a2 = base + k, b2 = base + k + 1; if (flip) iArr.push(a, a2, b, b, a2, b2); else iArr.push(a, b, a2, b, b2, a2); }
      };
      const nc = cols + 1, eN: number[] = [], eS: number[] = [], eW: number[] = [], eE: number[] = [];
      for (let c = 0; c <= cols; c++) { eN.push(c); eS.push(rows * nc + c); }
      for (let r = 0; r <= rows; r++) { eW.push(r * nc); eE.push(r * nc + cols); }
      addSkirt(eN, false); addSkirt(eS, true); addSkirt(eW, true); addSkirt(eE, false);
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.Float32BufferAttribute(pArr, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nArr, 3));
      out.setIndex(new THREE.Uint32BufferAttribute(new Uint32Array(iArr), 1)); out.computeBoundingSphere(); geo.dispose(); return out;
    }
    geo.deleteAttribute('uv');
    geo.setIndex(new THREE.Uint32BufferAttribute(new Uint32Array(geo.getIndex()!.array), 1));
    geo.computeBoundingSphere(); return geo;
  };
  const CHUNK = isOverworld && W >= 400 ? 64 : 48, STEPS: readonly [number, number, number, number] = [1, 2, 4, 8];
  const cliffMat = isOverworld ? getCliffRockMaterial() : null;
  const swGl = isSoftwareGlEnv(), maxCliffTier = swGl ? 0 : 3;
  const terrainBatchSh = new DynamicBatch(material, true, true, isOverworld ? 256 : 32, isOverworld ? 327680 : 65536, isOverworld ? 1572864 : 327680);
  const terrainBatchNo = new DynamicBatch(material, false, true, isOverworld ? 256 : 32, isOverworld ? 262144 : 65536, isOverworld ? 1048576 : 327680);
  group.add(terrainBatchSh.mesh, terrainBatchNo.mesh);
  let cliffBatch: DynamicBatch | null = isOverworld && cliffMat ? new DynamicBatch(cliffMat, false, true, 256, 393216, 1572864) : null;
  if (cliffBatch) group.add(cliffBatch.mesh);
  const zoneCliffRebuilders: Array<() => void> = [], pendingCliffJobs: Array<() => void> = [];
  let cliffPumpTimer = 0;
  const scheduleCliffPump = (delayMs = 14) => {
    if (cliffPumpTimer || pendingCliffJobs.length === 0 || typeof setTimeout !== 'function') return;
    cliffPumpTimer = setTimeout(() => {
      cliffPumpTimer = 0; let done = 0;
      while (pendingCliffJobs.length > 0 && done < 4) { pendingCliffJobs.shift()!(); done++; }
      if (pendingCliffJobs.length > 0) scheduleCliffPump(14);
    }, delayMs) as unknown as number;
  };
  for (let cz = 0; cz < D - 1; cz += CHUNK) for (let cx = 0; cx < W - 1; cx += CHUNK) {
    const segX = Math.min(CHUNK, W - 1 - cx), segZ = Math.min(CHUNK, D - 1 - cz), midX = cx + segX * 0.5, midZ = cz + segZ * 0.5;
    let minH = Infinity, maxH = -Infinity;
    for (let z = cz; z <= cz + segZ; z += 4) for (let x = cx, r0 = z * W; x <= cx + segX; x += 4) { const h = zone.height[r0 + x] ?? 0; if (h < minH) minH = h; if (h > maxH) maxH = h; }
    const canCast = (maxH - minH) > 2.2, initDist = Math.hypot(midX - initialFocusX, midZ - initialFocusZ);
    const startTier: -1 | 0 | 1 | 2 | 3 = !isOverworld ? 0 : initDist <= 76 ? 0 : initDist <= 156 ? 1 : initDist <= 225 ? 2 : initDist <= 380 ? 3 : -1;
    const shGeoIds = [-1, -1], noGeoIds = [-1, -1, -1, -1];
    let shInst = -1, noInst = -1;
    const applyTerrainTier = (t: -1 | 0 | 1 | 2 | 3) => {
      if (t === -1) { if (shInst >= 0) terrainBatchSh.mesh.setVisibleAt(shInst, false); if (noInst >= 0) terrainBatchNo.mesh.setVisibleAt(noInst, false); return; }
      const useSh = canCast && t <= 1, b = useSh ? terrainBatchSh : terrainBatchNo, ids = useSh ? shGeoIds : noGeoIds;
      if (useSh && noInst >= 0) terrainBatchNo.mesh.setVisibleAt(noInst, false);
      if (!useSh && shInst >= 0) terrainBatchSh.mesh.setVisibleAt(shInst, false);
      if (ids[t] < 0) { const g = buildChunkGeo(cx, cz, segX, segZ, STEPS[t], 0.4); ids[t] = b.addGeo(g); g.dispose(); }
      let inst = useSh ? shInst : noInst;
      if (inst < 0) { inst = b.addInst(ids[t]); if (useSh) shInst = inst; else noInst = inst; }
      else { b.mesh.setGeometryIdAt(inst, ids[t]); b.mesh.setVisibleAt(inst, true); }
    };
    if (startTier !== -1) applyTerrainTier(startTier);
    const cliffGeoIds = [-2, -2, -2, -2];
    let cliffInst = -1, cliffQueued = false;
    const buildCliffNow = (t: -1 | 0 | 1 | 2 | 3) => {
      if (!cliffBatch) return;
      if (t === -1 || t > maxCliffTier || currentCliffPreset === 'terrain_only') { if (cliffInst >= 0) cliffBatch.mesh.setVisibleAt(cliffInst, false); return; }
      const lod: 0 | 1 | 2 | 3 = swGl ? 2 : (t as 0 | 1 | 2 | 3);
      if (cliffGeoIds[lod] === -2) {
        const faces = selectCliffFaces(zone, { bounds: { x0: cx, z0: cz, x1: cx + segX - 1, z1: cz + segZ - 1 }, minSlope: currentCliffParams.slopeThreshold, rockStyle: currentRockStyle, mountainMode: currentMountainRockMode });
        const cg = generateCliffGeometryFromSelection(faces, currentCliffParams, { preset: currentCliffPreset, lodTier: lod, waterLevel: zone.waterLevel, zone, rockStyle: currentRockStyle, mountainMode: currentMountainRockMode }).geometry;
        cliffGeoIds[lod] = cg.attributes.position && cg.attributes.position.count > 0 ? cliffBatch.addGeo(cg) : -1;
        cg.dispose();
      }
      const gid = cliffGeoIds[lod];
      if (gid < 0) { if (cliffInst >= 0) cliffBatch.mesh.setVisibleAt(cliffInst, false); return; }
      if (cliffInst < 0) cliffInst = cliffBatch.addInst(gid);
      else { cliffBatch.mesh.setGeometryIdAt(cliffInst, gid); cliffBatch.mesh.setVisibleAt(cliffInst, true); }
    };
    const chunk: TerrainChunkLOD = { cx: midX, cz: midZ, tier: startTier, setTier: (t) => { chunk.tier = t; applyTerrainTier(t); syncCliffForTier(t); }, dispose: () => {} };
    function syncCliffForTier(t: -1 | 0 | 1 | 2 | 3, initDelay = 14): void {
      if (!cliffBatch) return;
      if (t === -1 || t > maxCliffTier || currentCliffPreset === 'terrain_only') { if (cliffInst >= 0) cliffBatch.mesh.setVisibleAt(cliffInst, false); return; }
      const lod: 0 | 1 | 2 | 3 = swGl ? 2 : (t as 0 | 1 | 2 | 3);
      if (t === 0 || cliffGeoIds[lod] !== -2 || typeof setTimeout !== 'function') { buildCliffNow(t); return; }
      if (!cliffQueued) { cliffQueued = true; pendingCliffJobs.push(() => { cliffQueued = false; buildCliffNow(chunk.tier); }); scheduleCliffPump(initDelay); }
    }
    if (cliffBatch) { syncCliffForTier(startTier, 320); zoneCliffRebuilders.push(() => { cliffGeoIds.fill(-2); cliffInst = -1; cliffQueued = false; syncCliffForTier(chunk.tier, 14); }); }
    terrainChunks.push(chunk);
  }
  const rebuildAllCliffs = () => {
    pendingCliffJobs.length = 0;
    const nextMat = isOverworld ? getCliffRockMaterial(currentRockStyle) : null;
    if (cliffBatch && nextMat) { group.remove(cliffBatch.mesh); cliffBatch.dispose(); cliffBatch = new DynamicBatch(nextMat, false, true, 256, 393216, 1572864); group.add(cliffBatch.mesh); group.matrixWorldNeedsUpdate = true; }
    for (const fn of zoneCliffRebuilders) fn();
  };
  if (zoneCliffRebuilders.length > 0) liveCliffRebuilders.add(rebuildAllCliffs);
  material.addEventListener('dispose', () => {
    if (zoneCliffRebuilders.length > 0) liveCliffRebuilders.delete(rebuildAllCliffs);
    pendingCliffJobs.length = 0; if (cliffPumpTimer) clearTimeout(cliffPumpTimer);
    terrainBatchSh.dispose(); terrainBatchNo.dispose(); cliffBatch?.dispose();
  });
  if (isOverworld) {
    const skirtMesh = buildOuterSkirt(zone); group.add(skirtMesh);
    terrainChunks.push({ mesh: skirtMesh, cx: W * 0.5, cz: D * 0.5, tier: 0, setTier: () => {}, dispose: () => skirtMesh.geometry.dispose() });
  }
  return { group, terrainChunks, material, setGridVisible: (v: boolean) => { uniforms.uGrid.value = v ? 1.0 : 0.0; } };
}
