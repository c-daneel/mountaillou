import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { HeroClassId, HeroState } from '../core/types';
import { HERO_CLASSES } from '../data/classes';
import { enhanceModelMaterials } from './MaterialEnhancer';

export type GearSocketName =
  | 'Socket_Weapon_Main'
  | 'Socket_Weapon_Off'
  | 'Socket_Chest'
  | 'Socket_Pauldron_L'
  | 'Socket_Pauldron_R'
  | 'Socket_Cloak'
  | 'Socket_Head'
  | 'Socket_Relic_Hip'
  | 'Socket_Relic_Float'
  | 'Socket_Ring';

type WeaponVisualStyle = 'sword' | 'greatsword' | 'dirk_dual' | 'staff' | 'bow' | 'monstrance' | 'censer';

interface WeaponVisualSpec {
  glb: string;
  style: WeaponVisualStyle;
  hidesShield: boolean;
  scale?: number;
}

interface ArmorOverlayPart {
  socket: GearSocketName;
  glb: string;
  scale?: number;
}

interface ArmorVisualSpec {
  /** Target linear-ish sRGB color [r,g,b] (0..1) used to re-hue the hero's __armor_matte layer cleanly */
  matteRgb: [number, number, number];
  /** Target sRGB color [r,g,b] for __armor_metal layer */
  metalRgb: [number, number, number];
  matteRoughness: number;
  matteMetalness: number;
  metalRoughness: number;
  metalMetalness: number;
  hideDefaultMantle: boolean;
  overlays: ArmorOverlayPart[];
}

interface RelicVisualSpec {
  socket: GearSocketName;
  glb: string;
  floating?: boolean;
  scale?: number;
}

interface RingVisualSpec {
  glb: string;
  glowColor: number;
  scale?: number;
}

export const WEAPON_VISUALS: Record<string, WeaponVisualSpec> = {
  wpn_foix_broadsword: { glb: 'gear_wpn_foix_broadsword', style: 'sword', hidesShield: false },
  wpn_lantern_staff: { glb: 'gear_wpn_lantern_staff', style: 'staff', hidesShield: true },
  wpn_yew_longbow: { glb: 'gear_wpn_yew_longbow', style: 'bow', hidesShield: true },
  wpn_sun_monstrance: { glb: 'gear_wpn_sun_monstrance', style: 'monstrance', hidesShield: false },
  wpn_twin_dirks: { glb: 'gear_wpn_twin_dirks', style: 'dirk_dual', hidesShield: true },
  wpn_tempered_halberd: { glb: 'gear_wpn_tempered_halberd', style: 'sword', hidesShield: false },
  wpn_recurve_horn_bow: { glb: 'gear_wpn_recurve_horn_bow', style: 'bow', hidesShield: true },
  wpn_ley_crystal_rod: { glb: 'gear_wpn_ley_crystal_rod', style: 'staff', hidesShield: true },
  wpn_silver_blade: { glb: 'gear_wpn_silver_blade', style: 'sword', hidesShield: false },
  wpn_abbey_censer_flail: { glb: 'gear_wpn_abbey_censer_flail', style: 'monstrance', hidesShield: false },
  wpn_nightshade_stiletto: { glb: 'gear_wpn_nightshade_stiletto', style: 'dirk_dual', hidesShield: true },
  wpn_cathar_greatsword: { glb: 'gear_wpn_cathar_greatsword', style: 'greatsword', hidesShield: true },
  wpn_penitent_censer: { glb: 'gear_wpn_penitent_censer', style: 'censer', hidesShield: true },
};

export const ARMOR_VISUALS: Record<string, ArmorVisualSpec> = {
  arm_fluted_cuirass: {
    matteRgb: [0.36, 0.39, 0.44],
    metalRgb: [0.70, 0.74, 0.80],
    matteRoughness: 0.48,
    matteMetalness: 0.42,
    metalRoughness: 0.24,
    metalMetalness: 0.85,
    hideDefaultMantle: true,
    overlays: [
      { socket: 'Socket_Chest', glb: 'gear_arm_fluted_cuirass_chest' },
      { socket: 'Socket_Pauldron_L', glb: 'gear_arm_fluted_cuirass_shL' },
      { socket: 'Socket_Pauldron_R', glb: 'gear_arm_fluted_cuirass_shR' },
    ],
  },
  arm_indigo_mantle: {
    matteRgb: [0.16, 0.22, 0.48],
    metalRgb: [0.78, 0.56, 0.28],
    matteRoughness: 0.82,
    matteMetalness: 0.04,
    metalRoughness: 0.34,
    metalMetalness: 0.72,
    hideDefaultMantle: true,
    overlays: [
      { socket: 'Socket_Chest', glb: 'gear_arm_indigo_mantle_chest' },
      { socket: 'Socket_Cloak', glb: 'gear_arm_indigo_mantle_cape' },
    ],
  },
  arm_wolf_fur_jerkin: {
    matteRgb: [0.42, 0.29, 0.18],
    metalRgb: [0.56, 0.54, 0.50],
    matteRoughness: 0.80,
    matteMetalness: 0.05,
    metalRoughness: 0.42,
    metalMetalness: 0.62,
    hideDefaultMantle: true,
    overlays: [
      { socket: 'Socket_Chest', glb: 'gear_arm_wolf_fur_jerkin_chest' },
      { socket: 'Socket_Cloak', glb: 'gear_arm_wolf_fur_jerkin_cape' },
    ],
  },
  arm_abbey_vestments: {
    matteRgb: [0.18, 0.16, 0.18],
    metalRgb: [0.85, 0.68, 0.28],
    matteRoughness: 0.84,
    matteMetalness: 0.04,
    metalRoughness: 0.30,
    metalMetalness: 0.78,
    hideDefaultMantle: true,
    overlays: [{ socket: 'Socket_Chest', glb: 'gear_arm_abbey_vestments_chest' }],
  },
  arm_shadow_leathers: {
    matteRgb: [0.17, 0.18, 0.22],
    metalRgb: [0.46, 0.42, 0.36],
    matteRoughness: 0.72,
    matteMetalness: 0.10,
    metalRoughness: 0.40,
    metalMetalness: 0.68,
    hideDefaultMantle: true,
    overlays: [
      { socket: 'Socket_Chest', glb: 'gear_arm_shadow_leathers_chest' },
      { socket: 'Socket_Pauldron_L', glb: 'gear_arm_shadow_leathers_shL' },
      { socket: 'Socket_Pauldron_R', glb: 'gear_arm_shadow_leathers_shR' },
    ],
  },
  arm_valfoix_brigandine: {
    matteRgb: [0.58, 0.12, 0.15],
    metalRgb: [0.54, 0.56, 0.62],
    matteRoughness: 0.64,
    matteMetalness: 0.14,
    metalRoughness: 0.26,
    metalMetalness: 0.84,
    hideDefaultMantle: true,
    overlays: [
      { socket: 'Socket_Chest', glb: 'gear_arm_valfoix_brigandine_chest' },
      { socket: 'Socket_Pauldron_L', glb: 'gear_arm_valfoix_brigandine_shL' },
      { socket: 'Socket_Pauldron_R', glb: 'gear_arm_valfoix_brigandine_shR' },
    ],
  },
  arm_silverweave_cloak: {
    matteRgb: [0.24, 0.38, 0.66],
    metalRgb: [0.86, 0.90, 0.96],
    matteRoughness: 0.64,
    matteMetalness: 0.18,
    metalRoughness: 0.20,
    metalMetalness: 0.88,
    hideDefaultMantle: true,
    overlays: [
      { socket: 'Socket_Chest', glb: 'gear_arm_silverweave_cloak_chest' },
      { socket: 'Socket_Cloak', glb: 'gear_arm_silverweave_cloak_cape' },
    ],
  },
  arm_bearhide_hauberk: {
    matteRgb: [0.30, 0.25, 0.22],
    metalRgb: [0.62, 0.64, 0.68],
    matteRoughness: 0.84,
    matteMetalness: 0.06,
    metalRoughness: 0.38,
    metalMetalness: 0.70,
    hideDefaultMantle: true,
    overlays: [
      { socket: 'Socket_Chest', glb: 'gear_arm_bearhide_hauberk_chest' },
      { socket: 'Socket_Cloak', glb: 'gear_arm_bearhide_hauberk_cape' },
    ],
  },
  arm_sentinel_plate: {
    matteRgb: [0.66, 0.70, 0.78],
    metalRgb: [0.82, 0.85, 0.91],
    matteRoughness: 0.32,
    matteMetalness: 0.64,
    metalRoughness: 0.18,
    metalMetalness: 0.92,
    hideDefaultMantle: true,
    overlays: [
      { socket: 'Socket_Chest', glb: 'gear_arm_sentinel_plate_chest' },
      { socket: 'Socket_Pauldron_L', glb: 'gear_arm_sentinel_plate_shL' },
      { socket: 'Socket_Pauldron_R', glb: 'gear_arm_sentinel_plate_shR' },
      { socket: 'Socket_Cloak', glb: 'gear_arm_sentinel_plate_cape' },
      { socket: 'Socket_Head', glb: 'gear_arm_sentinel_plate_head' },
    ],
  },
};

export const RELIC_VISUALS: Record<string, RelicVisualSpec> = {
  rel_shepherd_charm: { socket: 'Socket_Relic_Hip', glb: 'gear_rel_shepherd_charm', scale: 1.05 },
  rel_locket_drowned: { socket: 'Socket_Relic_Hip', glb: 'gear_rel_locket_drowned', scale: 1.08 },
  rel_abbey_rosary: { socket: 'Socket_Relic_Hip', glb: 'gear_rel_abbey_rosary', scale: 1.05 },
  rel_corvin_astrolabe: { socket: 'Socket_Relic_Float', glb: 'gear_rel_corvin_astrolabe', floating: true, scale: 1.0 },
  rel_hearth_crown: { socket: 'Socket_Head', glb: 'gear_rel_hearth_crown', scale: 1.02 },
};

export const RING_VISUALS: Record<string, RingVisualSpec> = {
  ring_soot_sparks: { glb: 'gear_ring_soot_sparks', glowColor: 0xff6b24 },
  ring_karst_signet: { glb: 'gear_ring_karst_signet', glowColor: 0x7dd3fc },
  ring_warm_ash: { glb: 'gear_ring_warm_ash', glowColor: 0xf59e0b },
  ring_inquisitor_seal: { glb: 'gear_ring_inquisitor_seal', glowColor: 0xf43f5e },
  ring_smuggler_band: { glb: 'gear_ring_smuggler_band', glowColor: 0x34d399 },
};

// Hero-class scale adjustments for armor overlays so crouched Rogue & taller Knight both fit seamlessly!
const CLASS_OVERLAY_SCALE: Record<HeroClassId, number> = {
  knight: 1.05,
  mage: 0.98,
  ranger: 0.98,
  cleric: 1.00,
  rogue: 0.88,
};

interface AttachedGearState {
  signature: string;
  reqId: number;
  attachedNodes: THREE.Object3D[];
  floatingNodes: Array<{ node: THREE.Object3D; baseY: number; phase: number }>;
  uniqueMats: THREE.Material[];
  uniqueGeos: THREE.BufferGeometry[];
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Dynamically re-hues a cloned SkinnedMesh's vertex colors while preserving its baked AO shading!
 * Passing targetRgb=null cleanly restores the original hero starting armor colors.
 */
function recolorSkinnedArmorMesh(
  mesh: THREE.Mesh,
  targetRgb: [number, number, number] | null,
  roughness: number | null,
  metalness: number | null,
  state: AttachedGearState
): void {
  const geo = mesh.geometry as THREE.BufferGeometry | undefined;
  if (!geo) return;
  const colAttr = geo.getAttribute('color') as THREE.BufferAttribute | undefined;

  // Ensure this hero instance has its own cloned BufferGeometry & Material before modifying!
  if (!mesh.userData.__eqGeoCloned && colAttr) {
    const clonedGeo = geo.clone();
    const origCopy = new Float32Array(clonedGeo.getAttribute('color').array as ArrayLike<number>);
    clonedGeo.userData.__origColors = origCopy;
    mesh.geometry = clonedGeo;
    mesh.userData.__eqGeoCloned = true;
    state.uniqueGeos.push(clonedGeo);
  }
  if (!mesh.userData.__eqMatCloned && mesh.material && !Array.isArray(mesh.material)) {
    const origMat = mesh.material as THREE.MeshStandardMaterial;
    const clonedMat = origMat.clone();
    clonedMat.userData.__origRoughness = origMat.roughness;
    clonedMat.userData.__origMetalness = origMat.metalness;
    mesh.material = clonedMat;
    mesh.userData.__eqMatCloned = true;
    state.uniqueMats.push(clonedMat);
  }

  const activeGeo = mesh.geometry as THREE.BufferGeometry;
  const activeCol = activeGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
  const origArr = activeGeo.userData.__origColors as Float32Array | undefined;
  const activeMat = mesh.material as THREE.MeshStandardMaterial | undefined;

  if (activeCol && origArr) {
    const dst = activeCol.array as Float32Array | Uint16Array | Uint8Array;
    const itemSize = activeCol.itemSize;
    const isUint16 = dst instanceof Uint16Array;
    const isUint8 = dst instanceof Uint8Array;

    if (!targetRgb) {
      // Restore untouched signature hero armor colors!
      if (isUint16 || isUint8) {
        for (let i = 0; i < origArr.length; i++) dst[i] = origArr[i];
      } else {
        dst.set(origArr);
      }
      activeCol.needsUpdate = true;
    } else {
      const tr = srgbToLinear(targetRgb[0]);
      const tg = srgbToLinear(targetRgb[1]);
      const tb = srgbToLinear(targetRgb[2]);
      const scaleNorm = isUint16 ? 65535 : isUint8 ? 255 : 1.0;

      for (let i = 0; i < origArr.length; i += itemSize) {
        const r = origArr[i] / scaleNorm;
        const g = origArr[i + 1] / scaleNorm;
        const b = origArr[i + 2] / scaleNorm;
        // Extract baked AO & crease luminance, lifting dark robes cleanly so metallic/crimson armors pop!
        const lum = Math.min(1.0, Math.sqrt(Math.max(0.0, 0.299 * r + 0.587 * g + 0.114 * b)));
        const shade = 0.42 + 0.68 * Math.min(1.0, lum * 1.45);
        dst[i] = Math.min(1.0, tr * shade) * scaleNorm;
        dst[i + 1] = Math.min(1.0, tg * shade) * scaleNorm;
        dst[i + 2] = Math.min(1.0, tb * shade) * scaleNorm;
      }
      activeCol.needsUpdate = true;
    }
  }

  if (activeMat) {
    if (roughness !== null && metalness !== null) {
      activeMat.roughness = roughness;
      activeMat.metalness = metalness;
    } else if (activeMat.userData.__origRoughness !== undefined) {
      activeMat.roughness = activeMat.userData.__origRoughness;
      activeMat.metalness = activeMat.userData.__origMetalness;
    }
    activeMat.needsUpdate = true;
  }
}

function applyWeaponGripPose(
  obj: THREE.Object3D,
  style: WeaponVisualStyle,
  classId: HeroClassId,
  isOffhand: boolean
): void {
  obj.position.set(0, 0, 0);
  obj.rotation.set(0, 0, 0);

  if (style === 'sword') {
    obj.rotation.set(0.24, 0, isOffhand ? 0.14 : -0.14);
    if (classId === 'rogue') obj.rotation.x = 0.42;
  } else if (style === 'greatsword') {
    obj.rotation.set(0.22, 0, -0.16);
    obj.position.set(0, 0.04, 0.02);
  } else if (style === 'dirk_dual') {
    if (classId === 'ranger' && isOffhand) {
      obj.rotation.set(0.72, -0.25, 0.55);
      obj.position.set(-0.04, -0.02, 0.08);
    } else {
      obj.rotation.set(0.45, 0, isOffhand ? 0.28 : -0.28);
    }
  } else if (style === 'staff') {
    obj.rotation.set(0.04, 0, 0);
    // Keep staff iron butt nicely above ground even on crouched Rogue
    if (classId === 'rogue') obj.position.set(0, 0.36, 0);
    else if (classId === 'knight') obj.position.set(0, 0.12, 0);
  } else if (style === 'bow') {
    if (classId === 'ranger') {
      // Align bow & frost-arrow cleanly with Benoit's extended archer aim line!
      obj.rotation.set(0.0, 0.78, 0.04);
      obj.position.set(0.02, 0.02, 0.02);
    } else {
      obj.rotation.set(0.0, 0.0, 0.0);
      obj.position.set(0, 0.02, 0.04);
    }
  } else if (style === 'monstrance') {
    obj.rotation.set(0.14, 0, 0);
    obj.position.set(0.02, 0.0, 0.065);
  } else if (style === 'censer') {
    obj.rotation.set(0.10, 0, 0);
    if (classId === 'rogue') obj.position.set(0, 0.14, 0);
  }
}

function applyTemperSheen(gearObj: THREE.Object3D, temperTier: number): void {
  if (temperTier <= 0) return;
  gearObj.traverse((child) => {
    const m = child as THREE.Mesh;
    if (!m.isMesh || !m.material || Array.isArray(m.material)) return;
    const mat = (m.material as THREE.MeshStandardMaterial).clone();
    if (temperTier === 1) {
      mat.roughness = Math.max(0.14, mat.roughness * 0.85);
    } else if (temperTier === 2) {
      // +2 Silver-Inlaid bright cool argent sheen
      mat.metalness = Math.min(0.95, mat.metalness + 0.14);
      mat.roughness = Math.max(0.12, mat.roughness * 0.72);
      mat.emissive.setHex(0x6bb8ff);
      mat.emissiveIntensity = Math.max(mat.emissiveIntensity, 0.14);
    } else if (temperTier >= 3) {
      // +3 Hearth-Blessed warm glowing golden ember aura!
      mat.metalness = Math.min(0.95, mat.metalness + 0.12);
      mat.roughness = Math.max(0.12, mat.roughness * 0.75);
      mat.emissive.setHex(0xff8c24);
      mat.emissiveIntensity = Math.max(mat.emissiveIntensity, 0.28);
    }
    m.material = mat;
  });
}

/**
 * Shared 3D Hero Equipment Visuals Manager:
 * Synchronizes EVERY equipped Weapon, Armor, Relic, Ring, and Tempering tier onto any live
 * animated Three.js hero rig (used in Exploration, Combat, AND the live 3D Armory Paper-Doll!).
 */
export class HeroEquipmentVisuals {
  private readonly loader: GLTFLoader;
  private readonly gearCache = new Map<string, Promise<THREE.Group>>();
  private readonly heroStates = new WeakMap<THREE.Object3D, AttachedGearState>();
  private readonly activeFloating = new Set<{ node: THREE.Object3D; baseY: number; phase: number; root: THREE.Object3D }>();

  constructor() {
    this.loader = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath('./draco/');
    this.loader.setDRACOLoader(draco);
  }

  public loadGearClone(glbStem: string): Promise<THREE.Group> {
    let p = this.gearCache.get(glbStem);
    if (!p) {
      p = new Promise<THREE.Group>((resolve, reject) => {
        this.loader.load(
          `./models/gear/${glbStem}.glb`,
          (gltf) => {
            const root = gltf.scene;
            root.updateMatrixWorld(true);
            enhanceModelMaterials(root, glbStem);
            root.traverse((c) => {
              const m = c as THREE.Mesh;
              if (m.isMesh) {
                m.castShadow = true;
                m.receiveShadow = true;
                m.frustumCulled = false;
              }
            });
            resolve(root);
          },
          undefined,
          (err) => reject(err)
        );
      });
      this.gearCache.set(glbStem, p);
    }
    return p.then((tpl) => tpl.clone(true));
  }

  /**
   * Synchronize a rigged hero Object3D to visually match `hero` (Weapon, Armor, Relic, Ring, Tempering).
   * Safe to call repeatedly whenever equipment changes — de-duplicates via signature and cleans up previous gear!
   */
  public syncHero(
    visualRoot: THREE.Object3D,
    hero: Pick<HeroState, 'classId' | 'weaponId' | 'armorId' | 'relicId' | 'ringId'>,
    temperedLevels: Record<string, number> = {},
    onUpdated?: () => void
  ): void {
    const wTier = temperedLevels[hero.weaponId] ?? 0;
    const aTier = temperedLevels[hero.armorId] ?? 0;
    const sig = `${hero.classId}|w:${hero.weaponId}:${wTier}|a:${hero.armorId}:${aTier}|rel:${hero.relicId ?? ''}|rng:${hero.ringId ?? ''}`;

    let st = this.heroStates.get(visualRoot);
    if (!st) {
      st = { signature: '', reqId: 0, attachedNodes: [], floatingNodes: [], uniqueMats: [], uniqueGeos: [] };
      this.heroStates.set(visualRoot, st);
    }
    if (st.signature === sig) return;
    st.signature = sig;
    const reqId = ++st.reqId;

    // Clear previously attached dynamic gear meshes
    this.clearAttached(visualRoot, st);

    const def = HERO_CLASSES[hero.classId];
    const isStarterWeapon = hero.weaponId === def.startingWeapon;
    const isStarterArmor = hero.armorId === def.startingArmor;
    const wSpec = WEAPON_VISUALS[hero.weaponId];
    const aSpec = ARMOR_VISUALS[hero.armorId];
    const relSpec = hero.relicId ? RELIC_VISUALS[hero.relicId] : undefined;
    const rngSpec = hero.ringId ? RING_VISUALS[hero.ringId] : undefined;

    // 1. Find all sockets & modular slot SkinnedMeshes on the hero rig
    const sockets = new Map<string, THREE.Object3D>();
    const armorMeshes: Array<{ mesh: THREE.Mesh; isMetal: boolean }> = [];
    const mantleMeshes: THREE.Object3D[] = [];
    const defaultWeaponMeshes: THREE.Object3D[] = [];
    const defaultShieldMeshes: THREE.Object3D[] = [];

    visualRoot.traverse((child) => {
      const nm = child.name;
      if (nm.startsWith('Socket_')) {
        sockets.set(nm, child);
      }
      const m = child as THREE.Mesh;
      if (!m.isMesh) return;
      if (nm.includes('__default_weapon_')) {
        defaultWeaponMeshes.push(m);
      } else if (nm.includes('__default_shield_')) {
        defaultShieldMeshes.push(m);
      } else if (nm.includes('__mantle_')) {
        mantleMeshes.push(m);
      } else if (nm.includes('__armor_')) {
        armorMeshes.push({ mesh: m, isMetal: nm.endsWith('_metal') });
      }
    });

    // 2. Toggle built-in default weapon, shield/offhand, and mantle visibility cleanly!
    for (const m of defaultWeaponMeshes) {
      m.visible = isStarterWeapon;
    }
    const hideShield = !isStarterWeapon && Boolean(wSpec?.hidesShield);
    for (const m of defaultShieldMeshes) {
      m.visible = !hideShield;
    }
    const hideMantle = !isStarterArmor && Boolean(aSpec?.hideDefaultMantle);
    for (const m of mantleMeshes) {
      m.visible = !hideMantle;
    }

    // 3. Re-style hero's built-in armor layer (preserve original look for starter armor; re-hue for new armor!)
    for (const { mesh, isMetal } of armorMeshes) {
      if (isStarterArmor || !aSpec) {
        recolorSkinnedArmorMesh(mesh, null, null, null, st);
      } else {
        recolorSkinnedArmorMesh(
          mesh,
          isMetal ? aSpec.metalRgb : aSpec.matteRgb,
          isMetal ? aSpec.metalRoughness : aSpec.matteRoughness,
          isMetal ? aSpec.metalMetalness : aSpec.matteMetalness,
          st
        );
      }
    }

    // Apply tempering sheen to starter weapon if starter weapon is tempered!
    if (isStarterWeapon && wTier > 0) {
      for (const m of defaultWeaponMeshes) applyTemperSheen(m, wTier);
    }

    // 4. Queue all dynamic 3D GLB attachments (Weapon, Armor Overlays, Relic, Ring)!
    const jobs: Array<{
      socketName: GearSocketName;
      glb: string;
      scale: number;
      setup?: (clone: THREE.Group) => void;
    }> = [];

    // 4a. Equipped non-starter Weapon (single-hand or dual-wield!)
    if (!isStarterWeapon && wSpec) {
      const wScale = (wSpec.scale ?? 1.0) * (hero.classId === 'rogue' ? 0.90 : 1.0);
      jobs.push({
        socketName: 'Socket_Weapon_Main',
        glb: wSpec.glb,
        scale: wScale,
        setup: (clone) => {
          applyWeaponGripPose(clone, wSpec.style, hero.classId, false);
          applyTemperSheen(clone, wTier);
        },
      });
      if (wSpec.style === 'dirk_dual') {
        jobs.push({
          socketName: 'Socket_Weapon_Off',
          glb: wSpec.glb,
          scale: wScale,
          setup: (clone) => {
            applyWeaponGripPose(clone, wSpec.style, hero.classId, true);
            applyTemperSheen(clone, wTier);
          },
        });
      }
    }

    // 4b. Equipped non-starter Armor 3D Overlays (Pauldrons, Chest/Gorget/Pelt, Cape, Castellan Coronet!)
    if (!isStarterArmor && aSpec) {
      const ovScale = CLASS_OVERLAY_SCALE[hero.classId] ?? 1.0;
      const hasCrownRelic = hero.relicId === 'rel_hearth_crown';
      for (const part of aSpec.overlays) {
        // If wearing the Ember Crown relic on Head, let the Crown shine instead of overlapping Castellan Head coronet!
        if (part.socket === 'Socket_Head' && hasCrownRelic) continue;
        jobs.push({
          socketName: part.socket,
          glb: part.glb,
          scale: (part.scale ?? 1.0) * ovScale,
          setup: (clone) => {
            if (part.socket === 'Socket_Head' && hero.classId === 'rogue') {
              clone.position.set(0, -0.02, 0.015);
              clone.rotation.x = 0.18;
            }
            applyTemperSheen(clone, aTier);
          },
        });
      }
    }

    // 4c. Equipped Relic (Hip Charm / Locket / Rosary / Floating Astrolabe / Ember Crown!)
    if (relSpec) {
      const rScale = (relSpec.scale ?? 1.0) * (hero.classId === 'rogue' ? 0.92 : 1.0);
      jobs.push({
        socketName: relSpec.socket,
        glb: relSpec.glb,
        scale: rScale,
        setup: (clone) => {
          if (relSpec.socket === 'Socket_Head' && hero.classId === 'rogue') {
            clone.position.set(0, -0.025, 0.015);
            clone.rotation.x = 0.18;
          }
          if (relSpec.floating) {
            const floatItem = {
              node: clone,
              baseY: clone.position.y,
              phase: Math.random() * Math.PI * 2,
              root: visualRoot,
            };
            st!.floatingNodes.push(floatItem);
            this.activeFloating.add(floatItem);
          }
        },
      });
    }

    // 4d. Equipped Ring (Sculpted Signet + Glowing Gem on hero's hand!)
    if (rngSpec) {
      jobs.push({
        socketName: 'Socket_Ring',
        glb: rngSpec.glb,
        scale: rngSpec.scale ?? 1.0,
      });
    }

    if (jobs.length === 0) {
      onUpdated?.();
      return;
    }

    Promise.all(
      jobs.map(async (job) => {
        const sock = sockets.get(job.socketName);
        if (!sock) return;
        try {
          const clone = await this.loadGearClone(job.glb);
          if (st!.reqId !== reqId) return; // Superseded by a newer equip change!
          clone.name = `Equipped_${job.glb}`;
          clone.scale.setScalar(job.scale);
          job.setup?.(clone);
          sock.add(clone);
          st!.attachedNodes.push(clone);
        } catch (err) {
          console.warn(`[HeroEquipmentVisuals] Failed loading gear ${job.glb}:`, err);
        }
      })
    ).then(() => {
      if (st!.reqId === reqId) {
        onUpdated?.();
      }
    });
  }

  /** Animate floating relics (e.g. Corvin's Acoustic Astrolabe gentle hover & spin) cleanly in RAF loop! */
  public update(timeSec: number): void {
    for (const item of Array.from(this.activeFloating)) {
      if (!item.node.parent) {
        this.activeFloating.delete(item);
        continue;
      }
      item.node.position.y = item.baseY + Math.sin(timeSec * 2.4 + item.phase) * 0.06;
      item.node.rotation.y = timeSec * 1.15 + item.phase;
      item.node.rotation.z = Math.sin(timeSec * 1.5 + item.phase) * 0.14;
    }
  }

  public disposeHero(visualRoot: THREE.Object3D): void {
    const st = this.heroStates.get(visualRoot);
    if (!st) return;
    this.clearAttached(visualRoot, st);
    for (const m of st.uniqueMats) m.dispose();
    for (const g of st.uniqueGeos) g.dispose();
    st.uniqueMats = [];
    st.uniqueGeos = [];
    this.heroStates.delete(visualRoot);
  }

  private clearAttached(visualRoot: THREE.Object3D, st: AttachedGearState): void {
    for (const node of st.attachedNodes) {
      node.parent?.remove(node);
    }
    st.attachedNodes = [];
    for (const f of Array.from(this.activeFloating)) {
      if (f.root === visualRoot) this.activeFloating.delete(f);
    }
    st.floatingNodes = [];
  }
}

export const heroEquipmentVisuals = new HeroEquipmentVisuals();
