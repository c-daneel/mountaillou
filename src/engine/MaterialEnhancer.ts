import * as THREE from 'three';

/**
 * Montaillou Real-Time Triplanar PBR Detail, Micro-Normal & Contact-AO Enhancer
 * ----------------------------------------------------------------------------
 * Upgrades every loaded GLB MeshStandardMaterial in Three.js from flat solid-color
 * polygons into richly textured, tactile hand-painted miniature plaster/stone/timber:
 *  1. World-space triplanar micro-albedo grain (pitted limestone, aged wood grain,
 *     warm/cool masonry mottling, subtle moss tint on upward-facing ledges).
 *  2. Real screen-space bump normal perturbation (dFdx/dFdy) so directional sunlight
 *     and IBL speculars catch real stone/wood/roof micro-relief with zero UV seams.
 *  3. Grounded Contact Ambient Occlusion darkening near local Y = 0 so every building,
 *     wall, pillar, tree, and miniature seats physically into the diorama floor.
 *  4. Selective HDR emissive boost (> 1.15) for glowing windows, lanterns, flames,
 *     crystals, stained glass & Hearth-Stone runes so UnrealBloom halos ONLY lights!
 */

let cachedDetailTex: THREE.DataTexture | null = null;

function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function vNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
}

function fbmWrap(u: number, v: number, baseFreq: number, seed: number): number {
  let sum = 0;
  let amp = 0.55;
  let freq = baseFreq;
  for (let o = 0; o < 3; o++) {
    sum += amp * vNoise(u * freq, v * freq, freq, seed + o * 37);
    freq *= 2;
    amp *= 0.45;
  }
  return sum;
}

function getDetailTexture(): THREE.DataTexture {
  if (cachedDetailTex) return cachedDetailTex;
  const SZ = 256;
  const data = new Uint8Array(SZ * SZ * 4);
  for (let py = 0; py < SZ; py++) {
    const v = py / SZ;
    for (let px = 0; px < SZ; px++) {
      const u = px / SZ;
      // R: crisp multi-octave stone/plaster grain + micro-pitting
      const g1 = fbmWrap(u, v, 8, 13);
      const g2 = fbmWrap(u, v, 24, 41);
      const pit = hash2(px, py, 79) < 0.08 ? -0.22 : 0.0;
      const stoneH = Math.max(0, Math.min(1, g1 * 0.58 + g2 * 0.42 + pit));

      // G: fine weathered wood-fiber / stratified masonry streaks
      const streak = fbmWrap(u * 0.5, v * 2.0, 12, 107) * 0.65 + fbmWrap(u, v, 28, 131) * 0.35;

      // B: macro mottled weathering / moss patina
      const mottle = fbmWrap(u, v, 5, 211);

      const idx = (py * SZ + px) * 4;
      data[idx] = Math.round(stoneH * 255);
      data[idx + 1] = Math.round(Math.max(0, Math.min(1, streak)) * 255);
      data[idx + 2] = Math.round(Math.max(0, Math.min(1, mottle)) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, SZ, SZ, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  cachedDetailTex = tex;
  return tex;
}

export function enhanceModelMaterials(root: THREE.Object3D, assetName: string): void {
  const detailTex = getDetailTexture();
  const isCharacter =
    assetName.startsWith('fantasy_') ||
    assetName.startsWith('npc_') ||
    assetName.startsWith('enemy_');
  const isFoliage =
    assetName.includes('pine') ||
    assetName.includes('birch') ||
    assetName.includes('oak') ||
    assetName.includes('willow') ||
    assetName.includes('bush') ||
    assetName.includes('wheat') ||
    assetName.includes('flower');

  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const rawMat of mats) {
      const mat = rawMat as THREE.MeshStandardMaterial;
      if (!mat || !mat.isMeshStandardMaterial || mat.userData.__montEnhanced) continue;
      mat.userData.__montEnhanced = true;

      // 1. Selective HDR emissive boost for glowing windows, lanterns, fire, crystals, stained glass & runes!
      const emLum =
        mat.emissive ? mat.emissive.r * 0.3 + mat.emissive.g * 0.59 + mat.emissive.b * 0.11 : 0;
      const isEmissive = emLum > 0.06;
      if (isEmissive) {
        // Push real light sources & magic comfortably above UnrealBloom threshold (1.06)
        mat.emissiveIntensity = Math.max(mat.emissiveIntensity || 1.0, 1.95);
        mat.roughness = Math.min(mat.roughness ?? 0.4, 0.35);
        continue;
      }

      // 2. Tune physical PBR roughness/metalness for natural miniature craft (no shiny toy plastic!)
      const isMetal = (mat.metalness ?? 0) > 0.45;
      const isWaterPart =
        (mat.roughness ?? 0.8) < 0.28 &&
        !isMetal &&
        mat.color &&
        mat.color.b > mat.color.r * 1.15;

      if (isWaterPart) {
        mat.roughness = 0.14;
        mat.metalness = 0.12;
        mat.envMapIntensity = 1.25;
        continue;
      }

      if (isMetal) {
        mat.roughness = Math.max(0.28, Math.min(0.50, mat.roughness ?? 0.36));
        mat.envMapIntensity = 1.65; // Crisp metallic specular gleam even with subtle scene IBL!
      } else if (isFoliage) {
        mat.roughness = 0.92;
        mat.envMapIntensity = 0.25; // Deep velvety pine & autumn leaves (ZERO pale white sky washout!)
      } else if (isCharacter) {
        mat.roughness = Math.max(0.48, Math.min(0.84, mat.roughness ?? 0.68));
        mat.envMapIntensity = 0.95;
      } else {
        mat.roughness = Math.max(0.72, Math.min(0.94, mat.roughness ?? 0.86));
        mat.envMapIntensity = 0.60;
      }

      // 3. Inject fast world-space Triplanar Micro-Detail PBR + Distance-Faded Bump Normal + Contact AO!
      const detailStrength = isCharacter ? 0.10 : isFoliage ? 0.12 : 0.20;
      const bumpStrength = isCharacter ? 0.12 : isFoliage ? 0.06 : 0.30;
      const mossStrength = isCharacter || isFoliage || isMetal ? 0.0 : 0.14;
      const contactAO = isCharacter ? 0.14 : isFoliage ? 0.22 : 0.32;
      const foliageRich = isFoliage ? 0.78 : 1.0;

      mat.customProgramCacheKey = () =>
        `mont_triplanar_v2_${detailStrength.toFixed(2)}_${bumpStrength.toFixed(2)}_${foliageRich.toFixed(2)}`;

      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uDetailTex = { value: detailTex };
        shader.uniforms.uDetailStr = { value: detailStrength };
        shader.uniforms.uBumpStr = { value: bumpStrength };
        shader.uniforms.uMossStr = { value: mossStrength };
        shader.uniforms.uContactAO = { value: contactAO };
        shader.uniforms.uFoliageRich = { value: foliageRich };

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            varying vec3 vMontWPos;
            varying vec3 vMontWNorm;
            varying float vMontLocalY;`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vec4 montWp = modelMatrix * vec4(transformed, 1.0);
            vMontWPos = montWp.xyz;
            vMontWNorm = normalize(mat3(modelMatrix) * objectNormal);
            vMontLocalY = transformed.y;`
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform sampler2D uDetailTex;
            uniform float uDetailStr;
            uniform float uBumpStr;
            uniform float uMossStr;
            uniform float uContactAO;
            uniform float uFoliageRich;
            varying vec3 vMontWPos;
            varying vec3 vMontWNorm;
            varying float vMontLocalY;

            vec3 sampleMontTriplanar(vec3 wp, vec3 wn, float freq) {
              vec3 w = abs(wn);
              w = pow(w, vec3(3.0));
              w /= max(0.001, w.x + w.y + w.z);
              vec3 tx = texture2D(uDetailTex, wp.zy * freq).rgb;
              vec3 ty = texture2D(uDetailTex, wp.xz * freq).rgb;
              vec3 tz = texture2D(uDetailTex, wp.xy * freq).rgb;
              return tx * w.x + ty * w.y + tz * w.z;
            }`
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            vec3 dFine = sampleMontTriplanar(vMontWPos, vMontWNorm, 0.85);
            vec3 dMacro = sampleMontTriplanar(vMontWPos, vMontWNorm, 0.24);
            // Rich surface pitting + masonry/wood warmth variation (breaks flat untextured polygons!)
            float grainVal = (dFine.r * 0.62 + dFine.g * 0.38) - 0.5;
            float mottleVal = dMacro.b - 0.5;
            diffuseColor.rgb *= (1.0 + grainVal * uDetailStr * 1.45 + mottleVal * uDetailStr * 0.95);

            // Subtle warm-ochre vs cool-slate mineral tint shift per micro-patch
            diffuseColor.rgb *= mix(vec3(0.95, 0.96, 1.02), vec3(1.04, 1.00, 0.94), dMacro.r);

            // Subtle organic moss & dust weathering on upward-facing stonework ledges
            if (uMossStr > 0.001) {
              float upMask = smoothstep(0.52, 0.92, vMontWNorm.y) * smoothstep(0.46, 0.78, dMacro.b);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.31, 0.16), upMask * uMossStr);
            }

            // Rich saturation & depth on pine/birch/oak canopies so sunlit foliage never bleaches pale
            diffuseColor.rgb *= uFoliageRich;

            // Grounded Contact AO near base (seats every building, wall, pillar & prop into the ground!)
            float baseFade = smoothstep(-0.05, 0.56, vMontLocalY);
            diffuseColor.rgb *= mix(1.0 - uContactAO, 1.0, baseFade);`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
            vec3 dRough = sampleMontTriplanar(vMontWPos, vMontWNorm, 0.85);
            roughnessFactor = clamp(roughnessFactor + (dRough.r - 0.5) * 0.18, 0.24, 0.97);`
          )
          .replace(
            '#include <normal_fragment_maps>',
            `#include <normal_fragment_maps>
            // Distance-faded screen-space analytical micro-normal bump (crisp up close, smooth & artifact-free afar!)
            float montCamD = length(cameraPosition - vMontWPos);
            float montBumpFade = 1.0 - smoothstep(18.0, 48.0, montCamD);
            if (uBumpStr * montBumpFade > 0.01) {
              vec3 dBump = sampleMontTriplanar(vMontWPos, vMontWNorm, 1.05);
              float hBump = dBump.r * 0.68 + dBump.g * 0.32;
              vec3 dPosX = dFdx(vViewPosition);
              vec3 dPosY = dFdy(vViewPosition);
              float dHx = dFdx(hBump);
              float dHy = dFdy(hBump);
              vec3 r1 = cross(dPosY, normal);
              vec3 r2 = cross(normal, dPosX);
              float det = dot(dPosX, r1);
              if (abs(det) > 1e-6) {
                vec3 surfGrad = sign(det) * (dHx * r1 + dHy * r2);
                normal = normalize(abs(det) * normal - surfGrad * (uBumpStr * montBumpFade));
              }
            }`
          );
      };
      mat.needsUpdate = true;
    }
  });
}
