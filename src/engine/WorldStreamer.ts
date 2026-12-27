import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { preloadCharacterAssets } from '../char/charAssets';
import type { CharacterActorHandle } from '../char/characterActor';
import { createCharacterActor } from '../char/characterPresets';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { WorldData, WorldInstance, WorldRegionData, WorldZoneData, ZoneId } from '../core/types';
import { getZonePhysics, type WalkSurfaceInstance } from '../world/WorldPhysics';
import { characterAnimator } from './CharacterAnimator';
import { heroEquipmentVisuals } from './HeroEquipmentVisuals';
import {
  classifyMaterialBucket,
  enhanceModelMaterials,
  getBatchedWorldMaterials,
  getDetailTexture,
  shouldAssetCastShadow,
} from './MaterialEnhancer';
import { getZoneHeight } from './Pathfinding';
import {
  buildInteriorZoneData,
  getInteriorIdForBuilding,
  getInteriorMeta,
  isEnterableBuildingAsset,
  isInteriorZone,
  MOVED_INDOOR_NPC_LABELS,
} from './InteriorZones';
import {
  buildBatchedMicroFlora,
  buildTabletopTerrainChunks,
  getTerrainHeightExact,
  type MicroFloraBundle,
  type TerrainChunkLOD,
} from './TabletopTerrain';

export interface WorldPickupDef {
  id: string;
  zone: ZoneId;
  region: string;
  kind: 'book' | 'ore' | 'herb' | 'cask' | 'bounty' | 'brazier';
  x: number;
  z: number;
  label: string;
  bookId?: string;
  itemId?: string;
  qty?: number;
}

export interface PickedWorldEntity {
  kind: 'ground' | 'npc' | 'enemy' | 'hearth' | 'chest' | 'portal' | 'pickup';
  point: THREE.Vector3;
  instanceIndex?: number;
  instance?: WorldInstance;
  hearthNumber?: number;
  portalTargetZone?: ZoneId;
  pickup?: WorldPickupDef;
}

interface SpawnedProp {
  index: number;
  inst: WorldInstance;
  group: THREE.Group;
  hitProxy: THREE.Mesh;
  baseY: number;
  loaded: boolean;
  loading: boolean;
  kind: 'prop' | 'npc' | 'enemy' | 'wildlife' | 'hearth' | 'chest' | 'portal';
}

interface CachedModelTemplate {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

interface StaticPlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
}

type BatchPoolKey = 'matteShadow' | 'matteNoShadow' | 'flock' | 'metal' | 'emissive' | 'water';

interface BatchedPool {
  key: BatchPoolKey;
  mesh: THREE.BatchedMesh;
  geoIds: Map<string, number>;
  capInstances: number;
  capVerts: number;
  capIndices: number;
  usedInstances: number;
  usedVerts: number;
  usedIndices: number;
}

interface TreeLodRef {
  kind: 'conifer' | 'broadleaf';
  idx: number;
  matrix: THREE.Matrix4;
}

interface InstancedPropBucket {
  key: string; // `${asset}|${qx}_${qz}`
  asset: string;
  cx: number;
  cz: number;
  radius: number;
  placements: StaticPlacement[];
  loaded: boolean;
  loading: boolean;
  visible: boolean;
  batchedHandles: Array<{ pool: BatchedPool; instIds: number[] }>;
  fallbackMeshes: THREE.InstancedMesh[];
  lodRefs?: TreeLodRef[];
}

interface ExtractedSubmesh {
  subKey: string;
  geometry: THREE.BufferGeometry;
  batchedGeo: THREE.BufferGeometry | null;
  material: THREE.Material | THREE.Material[];
  bucket: 'matte' | 'flock' | 'metal' | 'emissive' | 'water' | 'special';
  localMatrix: THREE.Matrix4;
  castShadow: boolean;
  receiveShadow: boolean;
}

interface LightAnchor {
  hex: number;
  x: number;
  y: number;
  z: number;
  baseIntensity: number;
  dist: number;
  flicker: boolean;
  phase: number;
}

/**
 * Normalizes any vertex-colored BufferGeometry into a strict canonical indexed layout:
 *   position: Float32(3), normal: Float32(3), color: Float32(3), index: Uint32/Uint16
 * Required so all 150+ static GLBs pack seamlessly into 5 single-draw THREE.BatchedMesh pools!
 */
function normalizeGeometryForBatch(src: THREE.BufferGeometry): THREE.BufferGeometry | null {
  const posAttr = src.getAttribute('position');
  if (!posAttr || posAttr.count === 0) return null;

  const vCount = posAttr.count;
  const out = new THREE.BufferGeometry();

  // Position (Float32 x 3)
  const posArr = new Float32Array(vCount * 3);
  for (let i = 0; i < vCount; i++) {
    const o = i * 3;
    posArr[o] = posAttr.getX(i);
    posArr[o + 1] = posAttr.getY(i);
    posArr[o + 2] = posAttr.getZ(i);
  }
  out.setAttribute('position', new THREE.BufferAttribute(posArr, 3));

  // Normal (Float32 x 3)
  const normAttr = src.getAttribute('normal');
  const normArr = new Float32Array(vCount * 3);
  if (normAttr && normAttr.count === vCount) {
    for (let i = 0; i < vCount; i++) {
      const o = i * 3;
      normArr[o] = normAttr.getX(i);
      normArr[o + 1] = normAttr.getY(i);
      normArr[o + 2] = normAttr.getZ(i);
    }
    out.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  }

  // Color (Float32 x 3 — safely converts VEC4/Uint16/Uint8 normalized glTF COLOR_0!)
  const colAttr = src.getAttribute('color');
  const colArr = new Float32Array(vCount * 3);
  if (colAttr && colAttr.count === vCount) {
    for (let i = 0; i < vCount; i++) {
      const o = i * 3;
      colArr[o] = colAttr.getX(i);
      colArr[o + 1] = colAttr.getY(i);
      colArr[o + 2] = colAttr.getZ(i);
    }
  } else {
    colArr.fill(1.0);
  }
  out.setAttribute('color', new THREE.BufferAttribute(colArr, 3));

  // Index buffer (always indexed so BatchedMesh multiDrawElements works uniformly!)
  const srcIdx = src.getIndex();
  if (srcIdx) {
    const idxArr = new Uint32Array(srcIdx.count);
    for (let i = 0; i < srcIdx.count; i++) idxArr[i] = srcIdx.getX(i);
    out.setIndex(new THREE.BufferAttribute(idxArr, 1));
  } else {
    const idxArr = new Uint32Array(vCount);
    for (let i = 0; i < vCount; i++) idxArr[i] = i;
    out.setIndex(new THREE.BufferAttribute(idxArr, 1));
  }

  if (!normAttr || normAttr.count !== vCount) {
    out.computeVertexNormals();
  }
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/**
 * Merges multiple colored primitive BufferGeometries (with pre-baked transforms & vertex colors)
 * into a SINGLE draw-call BufferGeometry for crafted world pickups!
 */
function mergeColoredParts(parts: Array<{ geo: THREE.BufferGeometry; colorHex: number }>): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  const prepared = parts.map(({ geo, colorHex }) => {
    const g = geo.index ? geo : geo;
    const pos = g.getAttribute('position');
    const idx = g.getIndex();
    const vCount = pos.count;
    const iCount = idx ? idx.count : vCount;
    totalVerts += vCount;
    totalIndices += iCount;
    return { g, vCount, iCount, col: new THREE.Color(colorHex) };
  });

  const posOut = new Float32Array(totalVerts * 3);
  const normOut = new Float32Array(totalVerts * 3);
  const colOut = new Float32Array(totalVerts * 3);
  const idxOut = new Uint32Array(totalIndices);

  let vOff = 0;
  let iOff = 0;
  for (const { g, vCount, iCount, col } of prepared) {
    const pos = g.getAttribute('position');
    let norm = g.getAttribute('normal');
    if (!norm) {
      g.computeVertexNormals();
      norm = g.getAttribute('normal');
    }
    for (let i = 0; i < vCount; i++) {
      const o = (vOff + i) * 3;
      posOut[o] = pos.getX(i);
      posOut[o + 1] = pos.getY(i);
      posOut[o + 2] = pos.getZ(i);
      normOut[o] = norm.getX(i);
      normOut[o + 1] = norm.getY(i);
      normOut[o + 2] = norm.getZ(i);
      colOut[o] = col.r;
      colOut[o + 1] = col.g;
      colOut[o + 2] = col.b;
    }
    const idx = g.getIndex();
    if (idx) {
      for (let i = 0; i < iCount; i++) idxOut[iOff + i] = idx.getX(i) + vOff;
    } else {
      for (let i = 0; i < iCount; i++) idxOut[iOff + i] = i + vOff;
    }
    vOff += vCount;
    iOff += iCount;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normOut, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colOut, 3));
  merged.setIndex(new THREE.BufferAttribute(idxOut, 1));
  merged.computeBoundingSphere();
  return merged;
}

export class WorldStreamer {
  private readonly scene: THREE.Scene;
  private readonly loader = new GLTFLoader();
  private readonly dracoLoader = new DRACOLoader();
  private readonly modelCache = new Map<string, Promise<CachedModelTemplate>>();
  private readonly submeshCache = new Map<string, Promise<ExtractedSubmesh[]>>();

  public worldData!: WorldData;
  public activeZone!: WorldZoneData;

  private worldRoot = new THREE.Group();
  private terrainGroup: THREE.Group | null = null;
  private terrainMeshes: THREE.Mesh[] = [];
  private terrainChunks: TerrainChunkLOD[] = [];
  private microFlora: MicroFloraBundle | null = null;
  private microFloraTimer = 0;
  private terrainMaterial: THREE.MeshLambertMaterial | null = null;
  private entityRingsInstanced: THREE.InstancedMesh | null = null;
  private entityRingEntries: Array<{ idx: number; x: number; y: number; z: number; scale: number; color: number; isPickup: boolean; entity?: SpawnedProp; pickupId?: string }> = [];
  private setTerrainGridVisible: ((v: boolean) => void) | null = null;
  private waterGroup = new THREE.Group();
  private waterUniforms: { uTime: { value: number } } | null = null;
  private waterMaterial: THREE.ShaderMaterial | null = null;
  private zoneLightsGroup = new THREE.Group();
  private lightAnchors: LightAnchor[] = [];
  private activeLights: Array<{ light: THREE.PointLight; anchor: LightAnchor | null }> = [];
  private smokeGroup = new THREE.Group();
  private smokeInstanced: THREE.InstancedMesh | null = null;
  private smokePuffs: Array<{ baseX: number; baseY: number; baseZ: number; phase: number; speed: number }> = [];
  private pickupsGroup = new THREE.Group();
  private pickupMeshes = new Map<string, { def: WorldPickupDef; group: THREE.Group; hitProxy: THREE.Mesh; baseY: number }>();
  private snowGroup = new THREE.Group();
  private snowInstanced: THREE.InstancedMesh | null = null;
  private snowMotes: Array<{ baseX: number; baseY: number; baseZ: number; phase: number; speed: number }> = [];
  private readonly animDummy = new THREE.Object3D();
  private readonly batchDummy = new THREE.Object3D();
  private readonly batchFinalMat = new THREE.Matrix4();
  private hoverTileMesh: THREE.Mesh;
  private hoverOutlineMesh: THREE.Mesh;
  private hoverOutlineMat: THREE.ShaderMaterial;
  private hoverOutlineCache = new Map<string, THREE.BufferGeometry>();
  private hoverOutlineKey: string | null = null;
  private hoverOutlineFollowObj: THREE.Object3D | null = null;
  private hoverOutlineReqId = 0;
  private hoverDoorFrameMesh: THREE.LineSegments;
  private instancedPropsGroup = new THREE.Group();
  private distantTreeLodGroup = new THREE.Group();
  private distantConiferLod: THREE.InstancedMesh | null = null;
  private distantBroadleafLod: THREE.InstancedMesh | null = null;
  private readonly zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private batchedPools = new Map<BatchPoolKey, BatchedPool>();
  private propsGroup = new THREE.Group();
  private partyGroup = new THREE.Group();
  private combatOverlayGroup = new THREE.Group();

  private spawnedProps: SpawnedProp[] = [];
  private instancedBuckets: InstancedPropBucket[] = [];
  private heroMeshes: THREE.Group[] = [];
  private heroVisualRoots: Array<THREE.Group | null> = [];
  private heroRings: THREE.Mesh[] = [];
  private lastHeroCoords: Array<{ x: number; z: number }> = [];
  private heroAnimLocks = new Set<number>();
  private partyRebuildGen = 0;
  private walkSurfaceProxies: THREE.Mesh[] = [];
  private lastFocusX = 182;
  private lastFocusZ = 58;
  private raycaster = new THREE.Raycaster();
  private readonly pickNdc = new THREE.Vector2();
  private readonly pickProxyBuf: THREE.Object3D[] = [];
  private readonly terrainPickBuf: THREE.Object3D[] = [];
  private lastStreamCheck = 0;
  private lastAmbientAnimMs = 0;

  // Shared invisible hit-proxy geometries/material for instant O(1) hover & click raycasting!
  private readonly hitProxyMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  private readonly entityHitGeo = new THREE.CylinderGeometry(0.62, 0.62, 1.85, 8);
  private readonly pickupHitGeo = new THREE.CylinderGeometry(0.55, 0.55, 1.05, 8);
  private readonly buildingHitGeo = new THREE.BoxGeometry(3.2, 2.8, 3.2);
  private buildingHitProxies: THREE.Mesh[] = [];
  private interiorFloorPickMesh: THREE.Mesh | null = null;
  private readonly cachedPickupGeos = new Map<string, THREE.BufferGeometry>();
  private readonly sharedPickupMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    vertexColors: true,
  });

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // Self-hosted Draco WASM multi-worker decoder (decodes GLBs off the main thread!)
    this.dracoLoader.setDecoderPath('./draco/');
    this.dracoLoader.setDecoderConfig({ type: 'wasm' });
    this.dracoLoader.setWorkerLimit(4);
    this.dracoLoader.preload();
    this.loader.setDRACOLoader(this.dracoLoader);

    this.entityHitGeo.translate(0, 0.92, 0);
    this.pickupHitGeo.translate(0, 0.48, 0);
    this.buildingHitGeo.translate(0, 1.4, 0);

    this.worldRoot.add(this.zoneLightsGroup);
    this.worldRoot.add(this.smokeGroup);
    this.worldRoot.add(this.snowGroup);
    this.worldRoot.add(this.pickupsGroup);
    this.worldRoot.add(this.instancedPropsGroup);
    this.worldRoot.add(this.distantTreeLodGroup);
    this.worldRoot.add(this.propsGroup);
    this.worldRoot.add(this.partyGroup);
    this.worldRoot.add(this.combatOverlayGroup);
    this.worldRoot.add(this.waterGroup);

    const hoverGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.96, 0.04, 0.96));
    const hoverFrame = new THREE.LineSegments(
      hoverGeo,
      new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.92 })
    );
    const hoverFill = new THREE.Mesh(
      new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    );
    hoverFill.add(hoverFrame);
    hoverFill.visible = false;
    this.hoverTileMesh = hoverFill;
    this.worldRoot.add(this.hoverTileMesh);

    // Smooth-normal inverted-hull 3D hover outline (1 single draw call ONLY while hovering an object/person/building/item!)
    this.hoverOutlineMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      uniforms: {
        uColor: { value: new THREE.Color(0xfbbf24) },
        uOpacity: { value: 0.92 },
        uOutlineWidth: { value: 0.048 },
      },
      vertexShader: `
        uniform float uOutlineWidth;
        void main() {
          vec3 n = length(normal) > 1e-4 ? normalize(normal) : vec3(0.0, 1.0, 0.0);
          vec3 extruded = position + n * uOutlineWidth;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(extruded, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        void main() {
          gl_FragColor = vec4(uColor, uOpacity);
        }
      `,
    });
    this.hoverOutlineMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.hoverOutlineMat);
    this.hoverOutlineMesh.visible = false;
    this.hoverOutlineMesh.frustumCulled = false;
    this.hoverOutlineMesh.renderOrder = 25;
    this.worldRoot.add(this.hoverOutlineMesh);

    // Subtle doorway outline frame for interior exit portals (which have no solid doorway mesh)
    this.hoverDoorFrameMesh = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(2.1, 2.2, 0.45)),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.95 })
    );
    this.hoverDoorFrameMesh.visible = false;
    this.hoverDoorFrameMesh.renderOrder = 26;
    this.worldRoot.add(this.hoverDoorFrameMesh);

    this.scene.add(this.worldRoot);
    characterAnimator.attachScene(this.scene);

    eventBus.on('world:settingsChanged', () => {
      if (this.setTerrainGridVisible) {
        const show = gameStore.state.mode === 'combat' || gameStore.state.settings.showGrid;
        this.setTerrainGridVisible(show);
      }
      this.snowGroup.visible = gameStore.state.settings.snowFlurries;
    });

    eventBus.on('mode:changed', ({ mode }) => {
      if (this.setTerrainGridVisible) {
        this.setTerrainGridVisible(mode === 'combat' || gameStore.state.settings.showGrid);
      }
      if (mode !== 'combat') {
        characterAnimator.setCombatParticipants(null);
      }
    });

    eventBus.on('equipment:changed', ({ heroIndex }) => {
      this.syncHeroEquipment(heroIndex);
    });

    eventBus.on('crypt:unsealed', () => {
      if (this.activeZone?.id === 'overworld') {
        const hasCryptLight = this.lightAnchors.some((a) => a.hex === 0xc048ff);
        if (!hasCryptLight) {
          const cc = this.activeZone.poiAnchors?.cryptCleft ?? [160, 14, 34];
          this.lightAnchors.push({
            hex: 0xc048ff,
            x: cc[0],
            y: cc[1],
            z: cc[2],
            baseIntensity: 18,
            dist: 15,
            flicker: false,
            phase: 1.4,
          });
        }
        this.forceStreamNow(this.lastFocusX, this.lastFocusZ);
      }
    });
  }

  private getBaseClearedY(zone: WorldZoneData, x: number, z: number, r = 0.48): number {
    if (isInteriorZone(zone.id)) return 0.018;
    const c = getZoneHeight(zone, x, z);
    const n1 = getZoneHeight(zone, x - r, z);
    const n2 = getZoneHeight(zone, x + r, z);
    const n3 = getZoneHeight(zone, x, z - r);
    const n4 = getZoneHeight(zone, x, z + r);
    return Math.max(c, n1, n2, n3, n4) + 0.018;
  }

  public setHoverTile(gx: number | null, gz: number | null): void {
    if (gx === null || gz === null || !this.activeZone) {
      this.hoverTileMesh.visible = false;
      return;
    }
    const rx = Math.round(gx);
    const rz = Math.round(gz);
    if (rx < 1 || rz < 1 || rx >= this.activeZone.width - 1 || rz >= this.activeZone.depth - 1) {
      this.hoverTileMesh.visible = false;
      return;
    }
    const h = this.getBaseClearedY(this.activeZone, rx, rz, 0.45);
    this.hoverTileMesh.position.set(rx, h + 0.03, rz);
    this.hoverTileMesh.visible = true;
  }

  public clearHoverHighlight(): void {
    this.hoverTileMesh.visible = false;
    this.hoverOutlineMesh.visible = false;
    this.hoverDoorFrameMesh.visible = false;
    this.hoverOutlineKey = null;
    this.hoverOutlineFollowObj = null;
    this.hoverOutlineReqId++;
  }

  /**
   * Highlights the hovered target:
   * - Walkable ground -> crisp ground tile highlight
   * - Interactive object / building / person / item -> hides ground tile and outlines the 3D object itself!
   */
  public setHoverPick(pick: PickedWorldEntity | null): void {
    if (!pick || !this.activeZone) {
      this.clearHoverHighlight();
      return;
    }

    if (pick.kind === 'ground') {
      this.hoverOutlineMesh.visible = false;
      this.hoverDoorFrameMesh.visible = false;
      this.hoverOutlineKey = null;
      this.hoverOutlineFollowObj = null;
      this.hoverOutlineReqId++;
      this.setHoverTile(pick.point.x, pick.point.z);
      return;
    }

    // Hovering an interactive object/building/person/item -> hide ground tile square!
    this.hoverTileMesh.visible = false;
    this.hoverDoorFrameMesh.visible = false;

    // Color & thickness tuned by interaction type
    let outlineColor = 0xfbbf24;
    let outlineWidth = 0.048;
    if (pick.kind === 'enemy') {
      outlineColor = 0xf87171; // Crimson red: engage combat
      outlineWidth = 0.046;
    } else if (pick.kind === 'npc') {
      outlineColor = 0xfbbf24; // Warm gold: speak / trade
      outlineWidth = 0.042;
    } else if (pick.kind === 'portal') {
      outlineColor = 0x38bdf8; // Sky cyan: enter building / portal
      outlineWidth = 0.068;
    } else if (pick.kind === 'hearth') {
      outlineColor = 0xfb923c; // Hearth ember orange: cleanse
      outlineWidth = 0.056;
    } else if (pick.kind === 'chest') {
      outlineColor = 0xfde047; // Treasure gold: loot
      outlineWidth = 0.048;
    } else if (pick.kind === 'pickup' && pick.pickup) {
      const pk = pick.pickup.kind;
      outlineColor =
        pk === 'book'
          ? 0xfde047
          : pk === 'herb'
          ? 0x34d399
          : pk === 'ore'
          ? 0x38bdf8
          : 0xfbbf24;
      outlineWidth = pk === 'bounty' ? 0.052 : 0.036;
    }

    this.hoverOutlineMat.uniforms.uColor.value.setHex(outlineColor);
    this.hoverOutlineMat.uniforms.uOutlineWidth.value = outlineWidth;

    // Case 1: World Pickup (book, herb, ore, cask, brazier, or bounty board)
    if (pick.kind === 'pickup' && pick.pickup) {
      const def = pick.pickup;
      if (def.kind === 'bounty') {
        const boardInst = this.activeZone.instances.find((i) => i.asset === 'terrain_bounty_board');
        if (boardInst) {
          const bKey = `asset:terrain_bounty_board`;
          const snappedY = this.computeSnappedY(this.activeZone, boardInst);
          this.applyStaticAssetOutline(
            bKey,
            'terrain_bounty_board',
            boardInst.x,
            snappedY,
            boardInst.z,
            boardInst.yaw || 0,
            boardInst.scale || 1
          );
          return;
        }
      }
      const entry = this.pickupMeshes.get(def.id);
      if (entry && entry.group.visible) {
        const meshObj = entry.group.children[0];
        if (meshObj) {
          const cacheKey = `pickup:${def.kind}`;
          this.applyLiveObjectOutline(cacheKey, meshObj);
          return;
        }
      }
      this.hoverOutlineMesh.visible = false;
      return;
    }

    // Case 2: Spawned Interactive Prop (NPC, Enemy, Hearth, Chest, Dungeon/Crypt Portal, Interior Exit)
    if (pick.instanceIndex !== undefined) {
      const sp = this.spawnedProps.find((p) => p.index === pick.instanceIndex);
      if (sp && sp.group.visible) {
        // Interior doorway exit marker has no solid mesh -> highlight glowing doorway frame!
        if (sp.kind === 'portal' && sp.inst.y < -5) {
          this.hoverOutlineMesh.visible = false;
          this.hoverOutlineFollowObj = null;
          this.hoverDoorFrameMesh.position.set(sp.inst.x, 1.1, sp.inst.z);
          this.hoverDoorFrameMesh.visible = true;
          return;
        }
        if (sp.loaded) {
          const cacheKey = `asset:${sp.inst.asset}`;
          this.applyLiveObjectOutline(cacheKey, sp.group);
          return;
        }
      }

      // Case 3: Batched Enterable Overworld Building (use building proxy transform + cached GLB template!)
      const bProxy = this.buildingHitProxies.find((bp) => bp.userData?.instanceIndex === pick.instanceIndex);
      if (bProxy && pick.instance) {
        const cacheKey = `asset:${pick.instance.asset}`;
        this.applyStaticAssetOutline(
          cacheKey,
          pick.instance.asset,
          bProxy.position.x,
          bProxy.position.y,
          bProxy.position.z,
          bProxy.rotation.y,
          bProxy.scale.x
        );
        return;
      }
    }

    this.hoverOutlineMesh.visible = false;
  }

  private buildSmoothOutlineGeometry(root: THREE.Object3D): THREE.BufferGeometry {
    root.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const relMat = new THREE.Matrix4();
    const posChunks: number[] = [];
    const idxChunks: number[] = [];
    let vertOffset = 0;
    const vTmp = new THREE.Vector3();

    root.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible || !mesh.geometry) return;
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (!mat || (!Array.isArray(mat) && mat.visible === false)) return;
      if (mesh === this.hoverOutlineMesh) return;

      const geo = mesh.geometry;
      const posAttr = geo.getAttribute('position');
      if (!posAttr || posAttr.count === 0) return;

      relMat.multiplyMatrices(invRoot, mesh.matrixWorld);
      for (let i = 0; i < posAttr.count; i++) {
        vTmp.fromBufferAttribute(posAttr, i).applyMatrix4(relMat);
        posChunks.push(vTmp.x, vTmp.y, vTmp.z);
      }

      const index = geo.getIndex();
      if (index) {
        for (let i = 0; i < index.count; i++) {
          idxChunks.push(index.getX(i) + vertOffset);
        }
      } else {
        for (let i = 0; i < posAttr.count; i++) {
          idxChunks.push(i + vertOffset);
        }
      }
      vertOffset += posAttr.count;
    });

    const out = new THREE.BufferGeometry();
    if (vertOffset === 0) return out;

    const posArr = new Float32Array(posChunks);
    const normArr = new Float32Array(posArr.length);

    // Average face normals across coincident vertex positions (1mm quantization) so sharp 90-deg edges stay watertight!
    const smoothSums = new Map<string, [number, number, number]>();
    const vertKeys = new Array<string>(vertOffset);
    for (let i = 0; i < vertOffset; i++) {
      const o = i * 3;
      const k = `${Math.round(posArr[o] * 1000)},${Math.round(posArr[o + 1] * 1000)},${Math.round(posArr[o + 2] * 1000)}`;
      vertKeys[i] = k;
      if (!smoothSums.has(k)) smoothSums.set(k, [0, 0, 0]);
    }

    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    const pC = new THREE.Vector3();
    const ab = new THREE.Vector3();
    const ac = new THREE.Vector3();
    const fn = new THREE.Vector3();

    for (let i = 0; i + 2 < idxChunks.length; i += 3) {
      const ia = idxChunks[i];
      const ib = idxChunks[i + 1];
      const ic = idxChunks[i + 2];
      pA.set(posArr[ia * 3], posArr[ia * 3 + 1], posArr[ia * 3 + 2]);
      pB.set(posArr[ib * 3], posArr[ib * 3 + 1], posArr[ib * 3 + 2]);
      pC.set(posArr[ic * 3], posArr[ic * 3 + 1], posArr[ic * 3 + 2]);
      ab.subVectors(pB, pA);
      ac.subVectors(pC, pA);
      fn.crossVectors(ab, ac);
      if (fn.lengthSq() < 1e-12) continue;
      fn.normalize();
      const sA = smoothSums.get(vertKeys[ia])!;
      sA[0] += fn.x; sA[1] += fn.y; sA[2] += fn.z;
      const sB = smoothSums.get(vertKeys[ib])!;
      sB[0] += fn.x; sB[1] += fn.y; sB[2] += fn.z;
      const sC = smoothSums.get(vertKeys[ic])!;
      sC[0] += fn.x; sC[1] += fn.y; sC[2] += fn.z;
    }

    for (let i = 0; i < vertOffset; i++) {
      const s = smoothSums.get(vertKeys[i])!;
      const len = Math.hypot(s[0], s[1], s[2]);
      const o = i * 3;
      if (len > 1e-5) {
        normArr[o] = s[0] / len;
        normArr[o + 1] = s[1] / len;
        normArr[o + 2] = s[2] / len;
      } else {
        normArr[o] = 0;
        normArr[o + 1] = 1;
        normArr[o + 2] = 0;
      }
    }

    out.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    out.setIndex(vertOffset > 65535 ? new THREE.Uint32BufferAttribute(idxChunks, 1) : new THREE.Uint16BufferAttribute(idxChunks, 1));
    out.computeBoundingSphere();
    return out;
  }

  private applyLiveObjectOutline(cacheKey: string, targetObj: THREE.Object3D): void {
    this.hoverOutlineReqId++;
    let geo = this.hoverOutlineCache.get(cacheKey);
    if (!geo) {
      geo = this.buildSmoothOutlineGeometry(targetObj);
      this.hoverOutlineCache.set(cacheKey, geo);
    }
    if (this.hoverOutlineMesh.geometry !== geo) {
      this.hoverOutlineMesh.geometry = geo;
    }
    this.hoverOutlineKey = cacheKey;
    this.hoverOutlineFollowObj = targetObj;
    this.syncHoverOutlineTransform();
    this.hoverOutlineMesh.visible = true;
  }

  private applyStaticAssetOutline(
    cacheKey: string,
    assetName: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
    scale: number
  ): void {
    const reqId = ++this.hoverOutlineReqId;
    this.hoverOutlineFollowObj = null;

    const showGeo = (geo: THREE.BufferGeometry) => {
      if (reqId !== this.hoverOutlineReqId) return;
      if (this.hoverOutlineMesh.geometry !== geo) {
        this.hoverOutlineMesh.geometry = geo;
      }
      this.hoverOutlineKey = cacheKey;
      this.hoverOutlineMesh.position.set(x, y, z);
      this.hoverOutlineMesh.rotation.set(0, yaw, 0);
      this.hoverOutlineMesh.scale.set(scale, scale, scale);
      this.hoverOutlineMesh.updateMatrixWorld(true);
      this.hoverOutlineMesh.visible = true;
    };

    const cached = this.hoverOutlineCache.get(cacheKey);
    if (cached) {
      showGeo(cached);
      return;
    }

    this.loadModelTemplate(assetName)
      .then((tpl) => {
        let geo = this.hoverOutlineCache.get(cacheKey);
        if (!geo) {
          geo = this.buildSmoothOutlineGeometry(tpl.scene);
          this.hoverOutlineCache.set(cacheKey, geo);
        }
        showGeo(geo);
      })
      .catch(() => {
        if (reqId === this.hoverOutlineReqId) this.hoverOutlineMesh.visible = false;
      });
  }

  private syncHoverOutlineTransform(): void {
    const target = this.hoverOutlineFollowObj;
    if (!target || !target.visible) {
      if (target && !target.visible) this.hoverOutlineMesh.visible = false;
      return;
    }
    target.updateMatrixWorld(true);
    target.matrixWorld.decompose(
      this.hoverOutlineMesh.position,
      this.hoverOutlineMesh.quaternion,
      this.hoverOutlineMesh.scale
    );
  }

  public getCombatOverlayGroup(): THREE.Group {
    return this.combatOverlayGroup;
  }

  public getHeroGroup(index: number): THREE.Group | undefined {
    return this.heroMeshes[index];
  }

  public getPropEntry(instanceIndex: number): SpawnedProp | undefined {
    return this.spawnedProps.find((p) => p.index === instanceIndex);
  }

  public init(worldData: WorldData): void {
    this.worldData = worldData;
    const montSpawn = worldData.zones.overworld.poiAnchors?.montaillouSpawn;
    const leader = gameStore.state.party[0];
    const sx = leader?.gridX ?? montSpawn?.[0] ?? 168;
    const sz = leader?.gridZ ?? montSpawn?.[1] ?? 65;
    this.lastFocusX = sx;
    this.lastFocusZ = sz;
    this.loadZone(gameStore.state.zone);
    this.rebuildPartyMiniatures();
    this.updateStreaming(sx, sz, performance.now() + 500, 64, 68);
  }

  public reloadWorld(worldData: WorldData): void {
    this.worldData = worldData;
    const montSpawn = worldData.zones.overworld.poiAnchors?.montaillouSpawn;
    const leader = gameStore.state.party[0];
    const sx = leader?.gridX ?? montSpawn?.[0] ?? 168;
    const sz = leader?.gridZ ?? montSpawn?.[1] ?? 65;
    this.lastFocusX = sx;
    this.lastFocusZ = sz;
    this.loadZone(gameStore.state.zone);
    this.rebuildPartyMiniatures();
    this.updateStreaming(sx, sz, performance.now() + 500, 96, 80);
  }

  private disposeBatchedPools(): void {
    for (const pool of this.batchedPools.values()) {
      this.instancedPropsGroup.remove(pool.mesh);
      pool.mesh.dispose();
    }
    this.batchedPools.clear();
  }

  private initBatchedPools(zoneKind: 'overworld' | 'dungeon' | 'interior'): void {
    this.disposeBatchedPools();
    const mats = getBatchedWorldMaterials();

    const makePool = (
      key: BatchPoolKey,
      material: THREE.Material,
      castShadow: boolean,
      receiveShadow: boolean,
      capInstances: number,
      capVerts: number,
      capIndices: number
    ) => {
      const bm = new THREE.BatchedMesh(capInstances, capVerts, capIndices, material);
      bm.castShadow = castShadow;
      bm.receiveShadow = receiveShadow;
      bm.perObjectFrustumCulled = true;
      bm.sortObjects = true; // Front-to-back opaque sorting maximizes GPU Early-Z rejection!
      bm.frustumCulled = false; // Individual instances are frustum-culled via perObjectFrustumCulled
      bm.visible = false; // Keep hidden until at least 1 geometry+instance initializes its GPU attributes!
      bm.matrixAutoUpdate = false;
      bm.updateMatrix();
      this.instancedPropsGroup.add(bm);
      this.batchedPools.set(key, {
        key,
        mesh: bm,
        geoIds: new Map(),
        capInstances,
        capVerts,
        capIndices,
        usedInstances: 0,
        usedVerts: 0,
        usedIndices: 0,
      });
    };

    if (zoneKind === 'overworld') {
      // Generous GPU pools sized for wide zero-pop-in streaming (zero mid-walk buffer reallocations!)
      makePool('matteShadow', mats.matte, true, true, 1536, 165000, 330000);
      makePool('matteNoShadow', mats.matte, false, true, 512, 48000, 96000);
      makePool('flock', mats.flock, true, true, 768, 65536, 180000);
      makePool('metal', mats.metal, false, true, 256, 32768, 65536);
      makePool('emissive', mats.emissive, false, false, 384, 24576, 49152);
      makePool('water', mats.water, false, true, 64, 16384, 32768);
    } else if (zoneKind === 'interior') {
      // Compact Uint16-indexed GPU pools sized for bespoke single-room interior dioramas (4x faster upload!)
      makePool('matteShadow', mats.matte, true, true, 32, 32768, 65536);
      makePool('matteNoShadow', mats.matte, false, true, 16, 8192, 16384);
      makePool('flock', mats.flock, false, true, 8, 4096, 8192);
      makePool('metal', mats.metal, false, true, 16, 16384, 32768);
      makePool('emissive', mats.emissive, false, false, 16, 8192, 16384);
      makePool('water', mats.water, false, true, 8, 4096, 8192);
    } else {
      makePool('matteShadow', mats.matte, true, true, 320, 131072, 262144);
      makePool('matteNoShadow', mats.matte, false, true, 128, 32768, 65536);
      makePool('flock', mats.flock, true, true, 64, 16384, 32768);
      makePool('metal', mats.metal, false, true, 128, 32768, 65536);
      makePool('emissive', mats.emissive, false, false, 128, 24576, 49152);
      makePool('water', mats.water, false, true, 32, 8192, 16384);
    }
  }

  private getOrAddBatchedGeometry(pool: BatchedPool, subKey: string, geo: THREE.BufferGeometry): number {
    const existing = pool.geoIds.get(subKey);
    if (existing !== undefined) return existing;

    const vCount = geo.getAttribute('position').count;
    const iCount = geo.getIndex()!.count;

    if (pool.usedVerts + vCount > pool.capVerts || pool.usedIndices + iCount > pool.capIndices) {
      const nextVerts = Math.max(pool.capVerts * 2, pool.usedVerts + vCount + 16384);
      const nextIndices = Math.max(pool.capIndices * 2, pool.usedIndices + iCount + 32768);
      pool.mesh.setGeometrySize(nextVerts, nextIndices);
      pool.capVerts = nextVerts;
      pool.capIndices = nextIndices;
    }

    const geoId = pool.mesh.addGeometry(geo);
    pool.usedVerts += vCount;
    pool.usedIndices += iCount;
    pool.geoIds.set(subKey, geoId);
    return geoId;
  }

  private addBatchedInstances(
    pool: BatchedPool,
    geoId: number,
    placements: StaticPlacement[],
    localMatrix: THREE.Matrix4
  ): number[] {
    const count = placements.length;
    if (pool.usedInstances + count > pool.capInstances) {
      const nextCap = Math.max(pool.capInstances * 2, pool.usedInstances + count + 128);
      pool.mesh.setInstanceCount(nextCap);
      pool.capInstances = nextCap;
    }

    const ids: number[] = new Array(count);
    const dummy = this.batchDummy;
    const finalMat = this.batchFinalMat;
    for (let i = 0; i < count; i++) {
      const p = placements[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      finalMat.multiplyMatrices(dummy.matrix, localMatrix);
      const id = pool.mesh.addInstance(geoId);
      pool.mesh.setMatrixAt(id, finalMat);
      pool.mesh.setVisibleAt(id, true);
      ids[i] = id;
    }
    pool.usedInstances += count;
    if (pool.usedInstances > 0) pool.mesh.visible = true;
    return ids;
  }

  public loadZone(zoneId: ZoneId): void {
    const zone = this.worldData.zones[zoneId] ?? buildInteriorZoneData(zoneId, this.worldData);
    if (!zone) return;
    this.activeZone = zone;
    const isInt = isInteriorZone(zoneId);

    if (this.microFloraTimer) {
      window.clearTimeout(this.microFloraTimer);
      this.microFloraTimer = 0;
    }
    if (this.microFlora) {
      this.worldRoot.remove(this.microFlora.group);
      this.microFlora.dispose();
      this.microFlora = null;
    }
    if (this.entityRingsInstanced) {
      this.worldRoot.remove(this.entityRingsInstanced);
      this.entityRingsInstanced.geometry.dispose();
      (this.entityRingsInstanced.material as THREE.Material).dispose();
      this.entityRingsInstanced = null;
    }
    this.entityRingEntries = [];
    for (const tc of this.terrainChunks) {
      tc.highGeo?.dispose();
      tc.lowGeo?.dispose();
    }
    this.terrainChunks = [];
    if (this.terrainGroup) {
      this.worldRoot.remove(this.terrainGroup);
      this.terrainGroup = null;
    }
    this.terrainMeshes = [];
    if (this.terrainMaterial) {
      this.terrainMaterial.dispose();
      this.terrainMaterial = null;
    }
    this.setTerrainGridVisible = null;

    while (this.waterGroup.children.length > 0) {
      const m = this.waterGroup.children[0] as THREE.Mesh;
      m.geometry?.dispose();
      this.waterGroup.remove(m);
    }
    if (this.waterMaterial) {
      this.waterMaterial.dispose();
      this.waterMaterial = null;
    }
    this.waterUniforms = null;

    this.zoneLightsGroup.clear();
    this.lightAnchors = [];
    this.activeLights = [];
    this.smokeGroup.clear();
    this.smokeInstanced = null;
    this.smokePuffs = [];
    this.snowGroup.clear();
    this.snowInstanced = null;
    this.snowMotes = [];
    this.pickupsGroup.clear();
    this.pickupMeshes.clear();
    this.clearHoverHighlight();
    this.combatOverlayGroup.clear();
    this.disposeBatchedPools();
    this.disposeDistantTreeLods();
    this.instancedPropsGroup.clear();
    this.instancedBuckets = [];
    this.buildingHitProxies = [];
    for (const wp of this.walkSurfaceProxies) {
      this.worldRoot.remove(wp);
      wp.geometry.dispose();
    }
    this.walkSurfaceProxies = [];
    if (this.interiorFloorPickMesh) {
      this.worldRoot.remove(this.interiorFloorPickMesh);
      this.interiorFloorPickMesh.geometry.dispose();
      this.interiorFloorPickMesh = null;
    }
    this.propsGroup.clear();
    this.spawnedProps = [];
    this.lastHeroCoords = [];
    characterAnimator.clearByPrefix('ent_');

    // 1. Sculpted 3D Tabletop Terrain Chunks (skipped inside bespoke interior dioramas so floor planks have 0 Z-fighting!)
    if (isInt) {
      const floorPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(10.0, 8.8).rotateX(-Math.PI / 2),
        this.hitProxyMat
      );
      floorPlane.position.set(7.0, 0.0, 7.0);
      floorPlane.updateMatrixWorld(true);
      this.interiorFloorPickMesh = floorPlane;
      this.worldRoot.add(floorPlane);
      this.terrainMeshes = [floorPlane];
    } else {
      const built = buildTabletopTerrainChunks(zone, gameStore.state.settings.showGrid, this.lastFocusX, this.lastFocusZ);
      this.terrainGroup = built.group;
      this.terrainMeshes = built.terrainMeshes;
      this.terrainChunks = built.terrainChunks;
      this.terrainMaterial = built.material;
      this.setTerrainGridVisible = built.setGridVisible;
      this.worldRoot.add(this.terrainGroup);

      // Build invisible low-poly click proxies for bridges, staircases, and docks so raycasts hit
      // the walkable deck surface rather than the underwater riverbed or recessed dirt beneath!
      this.buildWalkSurfaceProxies(zone);
    }

    if (zone.id === 'overworld') {
      const zoneRef = zone;
      this.microFloraTimer = window.setTimeout(() => {
        this.microFloraTimer = 0;
        if (this.activeZone !== zoneRef) return;
        const flora = buildBatchedMicroFlora(zoneRef);
        flora.group.matrixAutoUpdate = false;
        flora.group.updateMatrix();
        this.microFlora = flora;
        this.worldRoot.add(flora.group);
        this.updateMicroFloraVisibility(this.lastFocusX, this.lastFocusZ);
      }, 180);
    }

    // 2. Smart Chunked Animated Water Surface (ZERO draw calls / pixel work in dry mountain towns!)
    this.buildChunkedWater(zone);

    // 2b. Dynamic Proximity Light Pool, Chimney Smoke, Alpine Snow & Merged World Pickups
    this.buildZoneLights(zone);
    this.buildChimneySmoke(zone);
    this.buildAlpineSnow(zone);
    this.buildInteractivePickups(zone);

    // 3. Initialize Single-Draw BatchedMesh Pools + Bucket Static Props by (asset, 32x32 Quadrant)
    this.initBatchedPools(zone.id === 'overworld' ? 'overworld' : isInt ? 'interior' : 'dungeon');

    const bucketMap = new Map<string, InstancedPropBucket>();
    const QUAD = 32;

    // Shared color lookup for single-draw InstancedMesh ground rings (collapses 35+ ring draw calls -> 1!)
    const ringColors: Record<string, number> = {
      enemy: 0xef4444,
      npc: 0xf59e0b,
      hearth: 0x38bdf8,
      portal: 0xa855f7,
      chest: 0xfacc15,
    };
    const pendingRings: Array<{ x: number; y: number; z: number; scale: number; color: number; isPickup: boolean; entity?: SpawnedProp; pickupId?: string }> = [];

    // Register pickup beacon rings into the same unified single-draw InstancedMesh!
    for (const [pid, pEntry] of this.pickupMeshes.entries()) {
      const def = pEntry.def;
      const isFloatingKind = def.kind === 'book';
      const ringColor =
        def.kind === 'book' ? 0xeab308 : def.kind === 'ore' ? 0x38bdf8 : def.kind === 'herb' ? 0xa855f7 : def.kind === 'cask' ? 0xd97706 : def.kind === 'bounty' ? 0xf59e0b : 0xf97316;
      pendingRings.push({
        x: def.x,
        y: pEntry.baseY + (isFloatingKind ? -0.13 : 0.02),
        z: def.z,
        scale: 0.70,
        color: ringColor,
        isPickup: true,
        pickupId: pid,
      });
    }

    zone.instances.forEach((inst, idx) => {
      if (inst.asset.startsWith('fantasy_')) return;
      // Iconic townsfolk & shopkeepers who now live inside their buildings do not duplicate outdoors!
      if (zone.id === 'overworld' && inst.asset.startsWith('npc_') && inst.label && MOVED_INDOOR_NPC_LABELS.has(inst.label)) {
        return;
      }
      const defeatedKey = `${zone.id}:${idx}`;
      if (inst.asset.startsWith('enemy_') && gameStore.state.defeatedEnemyKeys.includes(defeatedKey)) {
        return;
      }

      const kind = this.classifyInstance(inst);
      const snappedY = this.computeSnappedY(zone, inst);

      if (kind === 'prop') {
        const qx = zone.id === 'overworld' ? Math.floor(inst.x / QUAD) : 0;
        const qz = zone.id === 'overworld' ? Math.floor(inst.z / QUAD) : 0;
        const bKey = `${inst.asset}|${qx}_${qz}`;
        let bucket = bucketMap.get(bKey);
        if (!bucket) {
          bucket = {
            key: bKey,
            asset: inst.asset,
            cx: 0,
            cz: 0,
            radius: 0,
            placements: [],
            loaded: false,
            loading: false,
            visible: false,
            batchedHandles: [],
            fallbackMeshes: [],
          };
          bucketMap.set(bKey, bucket);
        }
        bucket.placements.push({
          x: inst.x,
          y: snappedY,
          z: inst.z,
          yaw: inst.yaw,
          scale: inst.scale || 1,
        });

        // Register a 0-draw-call invisible hit proxy for every enterable overworld building!
        if (zone.id === 'overworld' && isEnterableBuildingAsset(inst.asset)) {
          const proxy = new THREE.Mesh(this.buildingHitGeo, this.hitProxyMat);
          proxy.position.set(inst.x, snappedY, inst.z);
          proxy.rotation.y = inst.yaw || 0;
          const sc = inst.scale || 1;
          proxy.scale.set(sc, sc, sc);
          proxy.userData = {
            entityKind: 'portal',
            instanceIndex: idx,
            instance: inst,
            portalTargetZone: getInteriorIdForBuilding(idx),
          };
          proxy.updateMatrixWorld(true);
          this.instancedPropsGroup.add(proxy);
          this.buildingHitProxies.push(proxy);
        }
        return;
      }

      const isInteriorDoor = isInt && kind === 'portal' && inst.y < -5;
      const entityY = isInteriorDoor
        ? 0.0
        : kind === 'npc' || kind === 'enemy' || kind === 'wildlife'
        ? (inst.asset === 'npc_city_guard' && (inst.label || '').includes('Rampart')
            ? snappedY
            : isInt
            ? 0.0
            : getZoneHeight(zone, inst.x, inst.z))
        : snappedY;
      const holder = new THREE.Group();
      holder.position.set(inst.x, isInteriorDoor ? 0.0 : entityY, inst.z);
      holder.rotation.y = inst.yaw;
      holder.userData = { entityKind: kind, instanceIndex: idx, instance: inst };

      // Lightweight invisible raycast cylinder (0 draw calls, 100x faster picking than high-poly character meshes!)
      const hitProxy = new THREE.Mesh(this.entityHitGeo, this.hitProxyMat);
      hitProxy.userData = { entityKind: kind, instanceIndex: idx, instance: inst };
      if (kind === 'portal' || kind === 'hearth') hitProxy.scale.set(1.6, 1.4, 1.6);
      holder.add(hitProxy);

      this.propsGroup.add(holder);
      const spEntry: SpawnedProp = {
        index: idx,
        inst,
        group: holder,
        hitProxy,
        baseY: entityY,
        loaded: isInteriorDoor, // Interior doorway needs no 3D prop mesh—only its warm threshold ring + hit proxy!
        loading: false,
        kind,
      };
      this.spawnedProps.push(spEntry);
      // Living RPG aesthetic: NO plastic ground rings under standing NPCs, enemies, or wildlife!
      // Keep clean glowing rings ONLY for Hearths, Chests, Interior Doors, and Dungeon Portals.
      if (
        inst.label !== 'Collapsed Château Masonry' &&
        kind !== 'npc' &&
        kind !== 'enemy' &&
        kind !== 'wildlife'
      ) {
        pendingRings.push({
          x: inst.x,
          y: entityY + 0.035,
          z: inst.z,
          scale: isInteriorDoor ? 1.15 : 1.0,
          color: isInteriorDoor ? 0xf59e0b : ringColors[kind] ?? 0xfacc15,
          isPickup: false,
          entity: spEntry,
        });
      }
    });

    // Build ONE single InstancedMesh for ALL entity & pickup ground rings across the zone!
    if (pendingRings.length > 0) {
      const ringGeo = new THREE.RingGeometry(0.46, 0.63, 20).rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
      const im = new THREE.InstancedMesh(ringGeo, ringMat, pendingRings.length);
      im.frustumCulled = false;
      im.matrixAutoUpdate = false;
      im.updateMatrix();
      const dummy = new THREE.Object3D();
      const col = new THREE.Color();
      for (let i = 0; i < pendingRings.length; i++) {
        const pr = pendingRings[i];
        dummy.position.set(pr.x, pr.y, pr.z);
        dummy.scale.setScalar(pr.scale);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        col.setHex(pr.color);
        im.setColorAt(i, col);
        this.entityRingEntries.push({
          idx: i,
          x: pr.x,
          y: pr.y,
          z: pr.z,
          scale: pr.scale,
          color: pr.color,
          isPickup: pr.isPickup,
          entity: pr.entity,
          pickupId: pr.pickupId,
        });
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.worldRoot.add(im);
      this.entityRingsInstanced = im;
    }

    for (const b of bucketMap.values()) {
      let sx = 0, sz = 0;
      for (const p of b.placements) { sx += p.x; sz += p.z; }
      b.cx = sx / b.placements.length;
      b.cz = sz / b.placements.length;
      let maxR = 4;
      for (const p of b.placements) {
        const d = Math.hypot(p.x - b.cx, p.z - b.cz);
        if (d > maxR) maxR = d;
      }
      b.radius = maxR + 6;
      this.instancedBuckets.push(b);
    }

    if (zone.id === 'overworld') {
      this.buildDistantTreeLods();
    }

    this.lastStreamCheck = 0;
  }

  private disposeDistantTreeLods(): void {
    if (this.distantConiferLod) {
      this.distantTreeLodGroup.remove(this.distantConiferLod);
      this.distantConiferLod.geometry.dispose();
      (this.distantConiferLod.material as THREE.Material).dispose();
      this.distantConiferLod = null;
    }
    if (this.distantBroadleafLod) {
      this.distantTreeLodGroup.remove(this.distantBroadleafLod);
      this.distantBroadleafLod.geometry.dispose();
      (this.distantBroadleafLod.material as THREE.Material).dispose();
      this.distantBroadleafLod = null;
    }
  }

  private getTreeLodSpec(
    asset: string
  ): { kind: 'conifer' | 'broadleaf'; color: number; sx: number; sy: number } | null {
    switch (asset) {
      case 'terrain_pine_cluster':
        return { kind: 'conifer', color: 0x35612f, sx: 1.15, sy: 1.05 };
      case 'tree_alpine_cypress':
        return { kind: 'conifer', color: 0x2a522c, sx: 0.72, sy: 1.2 };
      case 'tree_tall_larch_gold':
        return { kind: 'conifer', color: 0xd6922c, sx: 0.96, sy: 1.15 };
      case 'tree_snow_dusted_spruce':
        return { kind: 'conifer', color: 0x9ab5b0, sx: 1.08, sy: 1.1 };
      case 'tree_windswept_crag_pine':
        return { kind: 'conifer', color: 0x3d6336, sx: 1.0, sy: 0.85 };
      case 'tree_blighted_deadwood':
        return { kind: 'conifer', color: 0x52485c, sx: 0.85, sy: 0.9 };
      case 'tree_beech_canopy':
        return { kind: 'broadleaf', color: 0x4b7d32, sx: 1.25, sy: 1.08 };
      case 'tree_ancient_gnarled_oak':
      case 'terrain_oak_wheat':
        return { kind: 'broadleaf', color: 0x3f6e2b, sx: 1.22, sy: 1.04 };
      case 'tree_crimson_maple':
        return { kind: 'broadleaf', color: 0xcc4726, sx: 1.05, sy: 0.94 };
      case 'terrain_autumn_birch':
        return { kind: 'broadleaf', color: 0xd99e36, sx: 0.92, sy: 0.96 };
      case 'tree_young_birch_sapling_grove':
        return { kind: 'broadleaf', color: 0xbda83c, sx: 0.82, sy: 0.82 };
      case 'tree_blossoming_apple_orchard':
        return { kind: 'broadleaf', color: 0xd99aa6, sx: 0.95, sy: 0.82 };
      case 'kit_weeping_willow_tree':
        return { kind: 'broadleaf', color: 0x5f8c3f, sx: 1.15, sy: 1.02 };
      default:
        return null;
    }
  }

  /**
   * Builds 2 ultra-lean InstancedMeshes (conifers + broadleafs, ~20 tris/tree, 2 draw calls total!)
   * covering ALL 536 overworld trees synchronously at frame 0 so distant forests are 100% lush
   * from startup and hand off seamlessly to full-detail GLBs out at ~90 tiles!
   */
  private buildDistantTreeLods(): void {
    const mergeParts = (
      parts: Array<{ geo: THREE.BufferGeometry; shade: [number, number, number] }>
    ): THREE.BufferGeometry => {
      let totalV = 0;
      let totalI = 0;
      for (const p of parts) {
        const g = p.geo;
        totalV += g.getAttribute('position').count;
        totalI += g.getIndex() ? g.getIndex()!.count : g.getAttribute('position').count;
      }
      const pos = new Float32Array(totalV * 3);
      const norm = new Float32Array(totalV * 3);
      const col = new Float32Array(totalV * 3);
      const idx = new Uint16Array(totalI);
      let vOff = 0;
      let iOff = 0;
      for (const p of parts) {
        const g = p.geo;
        if (!g.getAttribute('normal')) g.computeVertexNormals();
        const pa = g.getAttribute('position');
        const na = g.getAttribute('normal');
        for (let i = 0; i < pa.count; i++) {
          const o = (vOff + i) * 3;
          pos[o] = pa.getX(i); pos[o + 1] = pa.getY(i); pos[o + 2] = pa.getZ(i);
          norm[o] = na.getX(i); norm[o + 1] = na.getY(i); norm[o + 2] = na.getZ(i);
          col[o] = p.shade[0]; col[o + 1] = p.shade[1]; col[o + 2] = p.shade[2];
        }
        const gi = g.getIndex();
        if (gi) {
          for (let i = 0; i < gi.count; i++) idx[iOff + i] = gi.getX(i) + vOff;
          iOff += gi.count;
        } else {
          for (let i = 0; i < pa.count; i++) idx[iOff + i] = vOff + i;
          iOff += pa.count;
        }
        vOff += pa.count;
        g.dispose();
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
      out.setAttribute('color', new THREE.BufferAttribute(col, 3));
      out.setIndex(new THREE.BufferAttribute(idx, 1));
      out.computeBoundingSphere();
      return out;
    };

    // Sculpted 3-tier slender alpine conifer LOD (~30 tris, matches full-detail pine/larch proportions 1:1!)
    const cTrunk = new THREE.CylinderGeometry(0.09, 0.16, 1.35, 5);
    cTrunk.translate(0, 0.67, 0);
    const cLower = new THREE.ConeGeometry(0.88, 1.55, 6);
    cLower.translate(0, 1.8, 0);
    const cMid = new THREE.ConeGeometry(0.66, 1.45, 6);
    cMid.translate(0, 2.75, 0);
    const cUpper = new THREE.ConeGeometry(0.42, 1.25, 6);
    cUpper.translate(0, 3.65, 0);
    const coniferGeo = mergeParts([
      { geo: cTrunk, shade: [0.34, 0.28, 0.23] },
      { geo: cLower, shade: [0.76, 0.79, 0.76] },
      { geo: cMid, shade: [0.90, 0.92, 0.89] },
      { geo: cUpper, shade: [1.0, 1.0, 1.0] },
    ]);

    // Sculpted broadleaf deciduous LOD (~30 tris, matches full-detail oak/beech/maple proportions 1:1!)
    const bTrunk = new THREE.CylinderGeometry(0.12, 0.21, 1.65, 5);
    bTrunk.translate(0, 0.82, 0);
    const bCrown1 = new THREE.IcosahedronGeometry(1.06, 0);
    bCrown1.scale(1.08, 0.84, 1.02);
    bCrown1.translate(0, 2.55, 0);
    const bCrown2 = new THREE.IcosahedronGeometry(0.76, 0);
    bCrown2.translate(0.36, 3.05, -0.2);
    const bCrown3 = new THREE.IcosahedronGeometry(0.68, 0);
    bCrown3.translate(-0.34, 2.85, 0.24);
    const broadleafGeo = mergeParts([
      { geo: bTrunk, shade: [0.34, 0.28, 0.22] },
      { geo: bCrown1, shade: [0.84, 0.86, 0.82] },
      { geo: bCrown2, shade: [1.0, 1.0, 1.0] },
      { geo: bCrown3, shade: [0.92, 0.94, 0.90] },
    ]);

    const conEntries: Array<{ bucket: InstancedPropBucket; mat: THREE.Matrix4; color: number }> = [];
    const broEntries: Array<{ bucket: InstancedPropBucket; mat: THREE.Matrix4; color: number }> = [];
    const dummy = new THREE.Object3D();

    for (const bucket of this.instancedBuckets) {
      const spec = this.getTreeLodSpec(bucket.asset);
      if (!spec) continue;
      bucket.lodRefs = [];
      for (const p of bucket.placements) {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.set(p.scale * spec.sx, p.scale * spec.sy, p.scale * spec.sx);
        dummy.updateMatrix();
        const mCopy = dummy.matrix.clone();
        if (spec.kind === 'conifer') {
          const idx = conEntries.length;
          conEntries.push({ bucket, mat: mCopy, color: spec.color });
          bucket.lodRefs.push({ kind: 'conifer', idx, matrix: mCopy });
        } else {
          const idx = broEntries.length;
          broEntries.push({ bucket, mat: mCopy, color: spec.color });
          bucket.lodRefs.push({ kind: 'broadleaf', idx, matrix: mCopy });
        }
      }
    }

    const col = new THREE.Color();
    if (conEntries.length > 0) {
      const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
      const im = new THREE.InstancedMesh(coniferGeo, mat, conEntries.length);
      im.castShadow = false;
      im.receiveShadow = true;
      im.frustumCulled = false;
      im.matrixAutoUpdate = false;
      im.updateMatrix();
      for (let i = 0; i < conEntries.length; i++) {
        im.setMatrixAt(i, conEntries[i].mat);
        col.setHex(conEntries[i].color);
        im.setColorAt(i, col);
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.distantTreeLodGroup.add(im);
      this.distantConiferLod = im;
    } else {
      coniferGeo.dispose();
    }

    if (broEntries.length > 0) {
      const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
      const im = new THREE.InstancedMesh(broadleafGeo, mat, broEntries.length);
      im.castShadow = false;
      im.receiveShadow = true;
      im.frustumCulled = false;
      im.matrixAutoUpdate = false;
      im.updateMatrix();
      for (let i = 0; i < broEntries.length; i++) {
        im.setMatrixAt(i, broEntries[i].mat);
        col.setHex(broEntries[i].color);
        im.setColorAt(i, col);
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.distantTreeLodGroup.add(im);
      this.distantBroadleafLod = im;
    } else {
      broadleafGeo.dispose();
    }
  }

  private setBucketLodVisible(bucket: InstancedPropBucket, showLod: boolean): void {
    const refs = bucket.lodRefs;
    if (!refs || refs.length === 0) return;
    let conDirty = false;
    let broDirty = false;
    for (let i = 0; i < refs.length; i++) {
      const r = refs[i];
      if (r.kind === 'conifer' && this.distantConiferLod) {
        this.distantConiferLod.setMatrixAt(r.idx, showLod ? r.matrix : this.zeroMatrix);
        conDirty = true;
      } else if (r.kind === 'broadleaf' && this.distantBroadleafLod) {
        this.distantBroadleafLod.setMatrixAt(r.idx, showLod ? r.matrix : this.zeroMatrix);
        broDirty = true;
      }
    }
    if (conDirty && this.distantConiferLod) this.distantConiferLod.instanceMatrix.needsUpdate = true;
    if (broDirty && this.distantBroadleafLod) this.distantBroadleafLod.instanceMatrix.needsUpdate = true;
  }

  /**
   * Emits frustum-culled 32x32 water quads ONLY over chunks containing water,
   * driven by 2 fast pre-baked detail texture taps instead of a 12-octave FBM noise loop!
   */
  private buildChunkedWater(zone: WorldZoneData): void {
    if (zone.id !== 'overworld' && zone.id !== 'dungeon_mines') return;
    const isMine = zone.id === 'dungeon_mines';
    const waterY = isMine ? 0.06 : zone.waterLevel;
    const uTime = { value: 0 };
    this.waterUniforms = { uTime };

    const detailTex = getDetailTexture();
    const wMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime,
        uNoiseTex: { value: detailTex },
        uDeepCol: { value: new THREE.Color(isMine ? 0x093c4f : 0x0f475e) },
        uShallowCol: { value: new THREE.Color(isMine ? 0x1aa8ad : 0x1f7688) },
        uFoamCol: { value: new THREE.Color(isMine ? 0x8ef5ff : 0xcdeaf2) },
        uAlpha: { value: isMine ? 0.86 : 0.82 },
      },
      vertexShader: `
        varying vec3 vWPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform sampler2D uNoiseTex;
        uniform vec3 uDeepCol;
        uniform vec3 uShallowCol;
        uniform vec3 uFoamCol;
        uniform float uAlpha;
        varying vec3 vWPos;

        void main() {
          vec2 p = vWPos.xz * 0.095;
          float t = uTime * 0.055;
          vec4 n1 = texture2D(uNoiseTex, p + vec2(t * 0.45, -t * 1.15));
          vec4 n2 = texture2D(uNoiseTex, p * 1.65 + vec2(-t * 0.35, -t * 1.45) + (n1.rg - 0.5) * 0.16);
          float body = clamp(n1.b * 0.55 + n2.r * 0.45, 0.0, 1.0);
          float foam = smoothstep(0.66, 0.84, n2.g * 0.65 + n1.b * 0.35) * 0.34;
          vec3 col = mix(uDeepCol, uShallowCol, smoothstep(0.22, 0.78, body));
          col = mix(col, uFoamCol, clamp(foam, 0.0, 0.36));
          gl_FragColor = vec4(col, uAlpha);
        }
      `,
    });
    this.waterMaterial = wMat;

    if (isMine) {
      const geo = new THREE.PlaneGeometry(19.2, 19.2, 1, 1);
      geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, wMat);
      m.position.set(zone.width * 0.5, waterY, zone.depth * 0.5);
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      this.waterGroup.add(m);
      return;
    }

    // Emit tight 2x2 water micro-cells ONLY over actual river/pond tiles (strictly inside [0..W-1, 0..D-1])
    // merged into ONE single indexed BufferGeometry (1 draw call, ZERO overhanging water carpets!).
    const W = zone.width;
    const D = zone.depth;
    const CELL = 2;
    const pos: number[] = [];
    const idxArr: number[] = [];
    let vBase = 0;
    for (let cz = 0; cz < D - 1; cz += CELL) {
      for (let cx = 0; cx < W - 1; cx += CELL) {
        const xEnd = Math.min(W - 1, cx + CELL);
        const zEnd = Math.min(D - 1, cz + CELL);
        let hasWater = false;
        const z0 = Math.max(0, cz - 1);
        const z1 = Math.min(D - 1, zEnd + 1);
        const x0 = Math.max(0, cx - 1);
        const x1 = Math.min(W - 1, xEnd + 1);
        for (let z = z0; z <= z1 && !hasWater; z++) {
          const row = z * W;
          for (let x = x0; x <= x1; x++) {
            const idx = row + x;
            if (zone.tileType[idx] === 8 || zone.height[idx] < waterY + 0.04) {
              hasWater = true;
              break;
            }
          }
        }
        if (!hasWater) continue;
        pos.push(
          cx, waterY, cz,
          xEnd, waterY, cz,
          cx, waterY, zEnd,
          xEnd, waterY, zEnd
        );
        idxArr.push(vBase, vBase + 2, vBase + 1, vBase + 1, vBase + 2, vBase + 3);
        vBase += 4;
      }
    }
    if (vBase > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idxArr);
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, wMat);
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      this.waterGroup.add(m);
    }
  }

  private computeSnappedY(zone: WorldZoneData, inst: WorldInstance): number {
    const keepExplicitY =
      zone.id !== 'overworld' ||
      (inst.asset === 'npc_city_guard' && (inst.label || '').includes('Rampart')) ||
      inst.asset === 'kit_stone_staircase_wide' ||
      inst.asset === 'kit_retaining_wall_straight' ||
      inst.asset === 'terrain_stone_bridge' ||
      inst.asset === 'terrain_river_rowboat' ||
      inst.asset === 'prop_wooden_dock_pier' ||
      inst.asset === 'kit_mill_waterfall_weir' ||
      inst.asset === 'kit_river_cascade_falls' ||
      inst.asset === 'kit_stepping_stone_ford' ||
      inst.asset === 'foliage_river_reeds_lilies';
    let snappedY = keepExplicitY ? inst.y : getTerrainHeightExact(zone, inst.x, inst.z);
    if (keepExplicitY) return snappedY;

    const a = inst.asset;
    const sc = inst.scale || 1;
    let sr = 0;
    let sinkExtra = 0;
    let maxSink = 0;

    if (a === 'terrain_cliff_arch') {
      sr = 1.95 * sc;
      sinkExtra = 0.18;
      maxSink = 2.6;
    } else if (a === 'kit_cliff_crypt_grate') {
      sr = 1.85 * sc;
      sinkExtra = 0.14;
      maxSink = 1.8;
    } else if (a === 'kit_retaining_wall_curved') {
      sr = 2.0 * sc;
      sinkExtra = 0.14;
      maxSink = 1.8;
    } else if (a === 'terrain_boulder_outcrop' || a.startsWith('rock_')) {
      sr = 1.55 * sc;
      sinkExtra = 0.15;
      maxSink = 2.4;
    } else if (a === 'prop_fallen_log_stump') {
      sr = 1.15 * sc;
      sinkExtra = 0.10;
      maxSink = 1.4;
    } else if (a === 'prop_laundry_garden_patch' || a === 'kit_wheat_field_patch') {
      sr = 1.85 * sc;
      sinkExtra = 0.08;
      maxSink = 1.1;
    } else if (a.startsWith('foliage_') || a === 'prop_wildflower_bush_cluster') {
      sr = 0.72 * sc;
      sinkExtra = 0.08;
      maxSink = 0.95;
    } else if (
      a.startsWith('tree_') ||
      a === 'terrain_pine_cluster' ||
      a === 'terrain_autumn_birch' ||
      a === 'terrain_oak_wheat' ||
      a === 'kit_weeping_willow_tree'
    ) {
      sr = 0.80 * sc;
      sinkExtra = 0.10;
      maxSink = 1.15;
    } else if (
      a.startsWith('prop_') ||
      a === 'terrain_stone_shrine_wayside' ||
      a === 'terrain_camp_tent' ||
      a === 'terrain_standing_stone'
    ) {
      sr = 0.95 * sc;
      sinkExtra = 0.06;
      maxSink = 0.65;
    }

    if (sr > 0) {
      const d = sr * 0.7071;
      const minN = Math.min(
        getTerrainHeightExact(zone, inst.x - sr, inst.z),
        getTerrainHeightExact(zone, inst.x + sr, inst.z),
        getTerrainHeightExact(zone, inst.x, inst.z - sr),
        getTerrainHeightExact(zone, inst.x, inst.z + sr),
        getTerrainHeightExact(zone, inst.x - d, inst.z - d),
        getTerrainHeightExact(zone, inst.x + d, inst.z - d),
        getTerrainHeightExact(zone, inst.x - d, inst.z + d),
        getTerrainHeightExact(zone, inst.x + d, inst.z + d)
      );
      const drop = Math.max(0, snappedY - minN);
      const sink = Math.min(maxSink, drop + (drop > 0.08 ? sinkExtra : 0));
      snappedY -= sink;
    }
    return snappedY;
  }

  public rebuildPartyMiniatures(): void {
    const gen = ++this.partyRebuildGen;
    characterAnimator.clearByPrefix('hero_');
    for (const vr of this.heroVisualRoots) {
      if (vr) heroEquipmentVisuals.disposeHero(vr);
    }
    this.partyGroup.clear();
    this.heroMeshes = [];
    this.heroVisualRoots = [];
    this.heroRings = [];
    this.lastHeroCoords = [];

    gameStore.state.party.forEach((hero, idx) => {
      const holder = new THREE.Group();
      const y = this.activeZone
        ? isInteriorZone(this.activeZone.id)
          ? 0.0
          : getZoneHeight(this.activeZone, hero.gridX, hero.gridZ)
        : 7.5;
      holder.position.set(hero.gridX, y, hero.gridZ);

      // Subtle soft RPG selection halo (visible only on the active hero, NO thick plastic base!)
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.42, 0.52, 24),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(hero.accentColor),
          side: THREE.DoubleSide,
          transparent: true,
          opacity: idx === gameStore.state.selectedHeroIndex ? 0.58 : 0.0,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -4,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.025;
      holder.add(ring);
      this.heroRings.push(ring);

      this.partyGroup.add(holder);
      this.heroMeshes.push(holder);
      this.heroVisualRoots.push(null);
      this.lastHeroCoords.push({ x: hero.gridX, z: hero.gridZ });

      preloadCharacterAssets().then((bundle) => {
        if (gen !== this.partyRebuildGen) return;
        const liveHero = gameStore.state.party[idx] ?? hero;
        const actor = createCharacterActor(bundle, liveHero.modelAsset, liveHero, gameStore.state.temperedLevels);
        holder.add(actor.root);
        this.heroVisualRoots[idx] = actor.root;
        characterAnimator.registerActor(`hero_${idx}`, actor, {
          worldAnchor: holder,
          inCombat: gameStore.state.mode === 'combat',
        });
        const wTier = gameStore.state.temperedLevels[liveHero.weaponId] ?? 0;
        const aTier = gameStore.state.temperedLevels[liveHero.armorId] ?? 0;
        const initSig = `${liveHero.classId}|w:${liveHero.weaponId}:${wTier}|a:${liveHero.armorId}:${aTier}|rel:${liveHero.relicId ?? ''}|rng:${liveHero.ringId ?? ''}`;
        heroEquipmentVisuals.registerHeroActor(actor.root, actor, initSig);
        eventBus.emit('scene:shadowsDirty');
      });
    });
  }

  public syncHeroEquipment(heroIndex?: number): void {
    const party = gameStore.state.party;
    const indices =
      heroIndex !== undefined
        ? [heroIndex]
        : party.map((_, i) => i);
    for (const idx of indices) {
      const hero = party[idx];
      const root = this.heroVisualRoots[idx];
      if (!hero || !root) continue;
      heroEquipmentVisuals.syncHero(root, hero, gameStore.state.temperedLevels, () => {
        eventBus.emit('scene:shadowsDirty');
      });
    }
  }

  public setHeroAnimLock(heroIndex: number, locked: boolean, finalX?: number, finalZ?: number): void {
    if (locked) {
      this.heroAnimLocks.add(heroIndex);
    } else {
      this.heroAnimLocks.delete(heroIndex);
      if (finalX !== undefined && finalZ !== undefined) {
        this.lastHeroCoords[heroIndex] = { x: finalX, z: finalZ };
      }
    }
  }

  public syncPartyPositions(timeSec: number): void {
    if (!this.activeZone) return;
    if (this.waterUniforms) {
      this.waterUniforms.uTime.value = timeSec;
    }

    for (let i = 0; i < this.activeLights.length; i++) {
      const slot = this.activeLights[i];
      if (slot.anchor && slot.anchor.flicker) {
        slot.light.intensity = slot.anchor.baseIntensity * (0.92 + 0.08 * Math.sin(timeSec * 6.5 + slot.anchor.phase));
      }
    }

    // Throttle subtle ambient particle transforms (30Hz) & skip completely when off-screen!
    const nowMs = timeSec * 1000;
    const doAmbientTick = nowMs - this.lastAmbientAnimMs >= 32;
    if (doAmbientTick) {
      this.lastAmbientAnimMs = nowMs;

      if (this.smokeInstanced && this.smokePuffs.length > 0) {
        let smokeVis = false;
        const chimneys = this.activeZone.poiAnchors?.chimneys;
        if (chimneys && chimneys.length > 0) {
          for (let c = 0; c < chimneys.length; c++) {
            if (Math.hypot(this.lastFocusX - chimneys[c][0], this.lastFocusZ - chimneys[c][2]) < 62) {
              smokeVis = true;
              break;
            }
          }
        } else {
          smokeVis = true;
        }
        this.smokeGroup.visible = smokeVis;
        if (smokeVis) {
          const dummy = this.animDummy;
          dummy.rotation.set(0, 0, 0);
          for (let i = 0; i < this.smokePuffs.length; i++) {
            const sp = this.smokePuffs[i];
            const cycle = (timeSec * sp.speed + sp.phase) % 1.0;
            dummy.position.set(
              sp.baseX + Math.sin(cycle * 3.2 + sp.phase) * 0.35 + cycle * 0.65,
              sp.baseY + cycle * 2.8,
              sp.baseZ - cycle * 0.35
            );
            const sc = (0.24 + cycle * 0.72) * Math.sin(cycle * Math.PI);
            dummy.scale.setScalar(Math.max(0.01, sc));
            dummy.updateMatrix();
            this.smokeInstanced.setMatrixAt(i, dummy.matrix);
          }
          this.smokeInstanced.instanceMatrix.needsUpdate = true;
        }
      }

      if (this.snowInstanced && this.snowMotes.length > 0 && gameStore.state.settings.snowFlurries) {
        const sZones = this.activeZone.poiAnchors?.snowZones;
        const nearSnow = sZones
          ? sZones.some(([sx, sz, rad]) => Math.hypot(this.lastFocusX - sx, this.lastFocusZ - sz) < rad + 48)
          : true;
        this.snowGroup.visible = nearSnow;
        if (nearSnow) {
          const dummy = this.animDummy;
          dummy.scale.setScalar(1);
          dummy.rotation.set(0, 0, 0);
          for (let i = 0; i < this.snowMotes.length; i++) {
            const sm = this.snowMotes[i];
            const cyc = (timeSec * sm.speed + sm.phase) % 1.0;
            dummy.position.set(
              sm.baseX + Math.sin(timeSec * 1.1 + sm.phase * 6.28) * 1.4,
              sm.baseY + (1 - cyc) * 10.5,
              sm.baseZ + Math.cos(timeSec * 0.9 + sm.phase * 6.28) * 1.1
            );
            dummy.updateMatrix();
            this.snowInstanced.setMatrixAt(i, dummy.matrix);
          }
          this.snowInstanced.instanceMatrix.needsUpdate = true;
        }
      }

      for (const entry of this.pickupMeshes.values()) {
        if (!entry.group.visible) continue;
        if (entry.def.kind === 'book') {
          const bookProp = entry.group.children[0];
          if (bookProp) {
            bookProp.position.y = Math.sin(timeSec * 2.2 + entry.def.x) * 0.045;
            bookProp.rotation.y = timeSec * 0.55;
          }
        }
      }

      // Skeletal Idle animations now drive all breathing, hovering, strumming, hammering, and grazing!
    }

    // Keep live 3D hover outline glued to bobbing books / animated characters & softly pulsing
    if (this.hoverOutlineMesh.visible) {
      if (this.hoverOutlineFollowObj) {
        this.syncHoverOutlineTransform();
      }
      this.hoverOutlineMat.uniforms.uOpacity.value = 0.84 + Math.sin(timeSec * 5.2) * 0.14;
    }

    const party = gameStore.state.party;
    const selIdx = gameStore.state.selectedHeroIndex;
    const inCombat = gameStore.state.mode === 'combat';
    for (let idx = 0; idx < party.length; idx++) {
      const hero = party[idx];
      const holder = this.heroMeshes[idx];
      if (!holder) continue;
      if (!this.heroAnimLocks.has(idx)) {
        const last = this.lastHeroCoords[idx];
        if (!last || Math.abs(last.x - hero.gridX) > 0.005 || Math.abs(last.z - hero.gridZ) > 0.005) {
          const targetY = isInteriorZone(this.activeZone.id)
            ? 0.0
            : getZoneHeight(this.activeZone, hero.gridX, hero.gridZ);
          holder.position.set(hero.gridX, targetY, hero.gridZ);
          if (last) {
            last.x = hero.gridX;
            last.z = hero.gridZ;
          } else {
            this.lastHeroCoords[idx] = { x: hero.gridX, z: hero.gridZ };
          }
          eventBus.emit('scene:shadowsDirty');
        }
      }

      const ring = this.heroRings[idx];
      if (ring) {
        const mat = ring.material as THREE.MeshBasicMaterial;
        if (idx === selIdx) {
          ring.visible = true;
          mat.opacity = 0.52 + Math.sin(timeSec * 3.8) * 0.14;
        } else if (inCombat) {
          ring.visible = true;
          mat.opacity = 0.24;
        } else {
          ring.visible = false;
        }
      }
    }
  }

  public hideCollectedPickup(pickupId: string): void {
    const entry = this.pickupMeshes.get(pickupId);
    if (entry) entry.group.visible = false;
  }

  public hideDefeatedEnemy(instanceIndex: number): void {
    const entry = this.spawnedProps.find((p) => p.index === instanceIndex);
    if (entry) entry.group.visible = false;
  }

  public forceStreamNow(focusX: number, focusZ: number): void {
    this.lastStreamCheck = 0;
    this.updateStreaming(focusX, focusZ, performance.now() + 500, 160);
  }

  /**
   * Streams single-draw BatchedMesh static prop buckets, interactive entities,
   * distance-culled micro-flora chunks, and the dynamic proximity point-light pool!
   */
  public updateStreaming(
    focusX: number,
    focusZ: number,
    nowMs: number,
    batchLimit = 28,
    radiusOverride?: number,
    camDist = 24
  ): void {
    if (nowMs - this.lastStreamCheck < 160) return;
    this.lastStreamCheck = nowMs;
    this.lastFocusX = focusX;
    this.lastFocusZ = focusZ;

    const perfMode = gameStore.state.settings.graphicsQuality === 'performance';
    const isPartySelect = gameStore.state.mode === 'party_select';
    const zoomBoost = Math.max(0, (camDist - 24) * 0.85);
    const loadRadius =
      radiusOverride ??
      (this.activeZone.id === 'overworld'
        ? (isPartySelect ? 54 : (perfMode ? 88 : 112) + zoomBoost)
        : 48);
    const hideRadius =
      this.activeZone.id === 'overworld'
        ? (perfMode ? 104 : 132) + zoomBoost
        : 56;
    let queued = 0;

    // 0A. Dynamically assign proximity PointLight pool to closest anchors!
    this.updateActiveLightPool(focusX, focusZ);

    // 0B. Distance-cull static-merged 48x48 micro-flora chunks + lazy-swap distant terrain LODs!
    this.updateMicroFloraVisibility(focusX, focusZ, zoomBoost);
    for (let i = 0; i < this.terrainChunks.length; i++) {
      const tc = this.terrainChunks[i];
      if (this.activeZone.id !== 'overworld') continue;
      const useLow = Math.hypot(tc.cx - focusX, tc.cz - focusZ) > 84 + zoomBoost * 0.5;
      if (useLow !== tc.isLow) {
        tc.isLow = useLow;
        if (useLow) {
          tc.ensureLow();
          if (tc.lowGeo) tc.mesh.geometry = tc.lowGeo;
        } else {
          tc.ensureHigh();
          if (tc.highGeo) tc.mesh.geometry = tc.highGeo;
        }
      }
    }

    // 1. Stream Interactive Entities (NPCs, Enemies, Hearths, Chests, Portals)
    const entLoad =
      this.activeZone.id === 'overworld' && !radiusOverride
        ? (isPartySelect ? 44 : (perfMode ? 52 : 68) + zoomBoost * 0.7)
        : loadRadius;
    const entHide =
      this.activeZone.id === 'overworld' && !radiusOverride
        ? (perfMode ? 64 : 84) + zoomBoost * 0.7
        : hideRadius;
    for (const entry of this.spawnedProps) {
      // Dynamic concealment of the endgame Sunken Crypt cleft behind Château de Montaillou:
      // Before 7/7 Hearth-Stones are cleansed, show ONLY the ordinary Collapsed Château Masonry rubble;
      // once all 7 Hearth-Stones converge, hide the rubble and reveal the glowing Sunken Crypt grate!
      if (entry.inst.asset === 'kit_cliff_crypt_grate' && !gameStore.isCryptUnlocked()) {
        entry.group.visible = false;
        continue;
      }
      if (entry.inst.label === 'Collapsed Château Masonry' && gameStore.isCryptUnlocked()) {
        entry.group.visible = false;
        continue;
      }
      if (
        entry.kind === 'enemy' &&
        gameStore.state.defeatedEnemyKeys.includes(`${this.activeZone.id}:${entry.index}`)
      ) {
        entry.group.visible = false;
        continue;
      }
      const d = Math.hypot(entry.inst.x - focusX, entry.inst.z - focusZ);
      if (d <= entLoad) {
        entry.group.visible = true;
        if (!entry.loaded && !entry.loading && queued < batchLimit) {
          entry.loading = true;
          queued++;
          const isAnimatedEnt =
            entry.kind === 'npc' || entry.kind === 'enemy' || entry.kind === 'wildlife';
          if (isAnimatedEnt) {
            const zoneRefEnt = this.activeZone;
            preloadCharacterAssets()
              .then((bundle) => {
                if (this.activeZone !== zoneRefEnt) {
                  entry.loading = false;
                  return;
                }
                const actor = createCharacterActor(bundle, entry.inst.asset);
                const s = entry.inst.scale || 1;
                if (Math.abs(s - 1) > 0.01) actor.root.scale.multiplyScalar(s);
                entry.group.add(actor.root);
                entry.loaded = true;
                entry.loading = false;
                const engagedInCombat =
                  gameStore.state.mode === 'combat' &&
                  Boolean(
                    gameStore.state.combat?.units.some(
                      (u) => !u.isHero && u.worldInstanceIndex === entry.index
                    )
                  );
                characterAnimator.registerActor(`ent_${entry.index}`, actor, {
                  worldAnchor: entry.group,
                  inCombat: engagedInCombat,
                });
                eventBus.emit('scene:shadowsDirty');
              })
              .catch(() => {
                entry.loading = false;
              });
          } else {
            this.loadModelClone(entry.inst.asset)
              .then((clone) => {
                clone.scale.setScalar(entry.inst.scale || 1);
                entry.group.add(clone);
                entry.loaded = true;
                entry.loading = false;
                eventBus.emit('scene:shadowsDirty');
              })
              .catch(() => {
                entry.loading = false;
              });
          }
        }
      } else if (d > entHide) {
        entry.group.visible = false;
      }
    }

    // 1b. Distance-cull far pickups
    for (const entry of this.pickupMeshes.values()) {
      const key = `${this.activeZone.id}:${entry.def.id}`;
      if (
        entry.def.kind !== 'bounty' &&
        entry.def.kind !== 'brazier' &&
        gameStore.state.collectedPickupKeys.includes(key)
      ) {
        entry.group.visible = false;
        continue;
      }
      const d = Math.hypot(entry.def.x - focusX, entry.def.z - focusZ);
      entry.group.visible = d <= hideRadius;
    }

    // 1c. Compact unified entity/pickup ground rings so ONLY visible rings are submitted (im.count = visCount!)
    if (this.entityRingsInstanced && this.entityRingEntries.length > 0) {
      const dummy = this.batchDummy;
      const col = new THREE.Color();
      dummy.rotation.set(0, 0, 0);
      let visCount = 0;
      for (let i = 0; i < this.entityRingEntries.length; i++) {
        const re = this.entityRingEntries[i];
        let vis = false;
        let rx = re.x, ry = re.y, rz = re.z;
        if (re.isPickup && re.pickupId) {
          const pe = this.pickupMeshes.get(re.pickupId);
          vis = Boolean(pe && pe.group.visible);
        } else if (re.entity) {
          vis = re.entity.group.visible;
          rx = re.entity.group.position.x;
          ry = re.entity.group.position.y + 0.025;
          rz = re.entity.group.position.z;
        }
        if (vis) {
          dummy.position.set(rx, ry, rz);
          dummy.scale.setScalar(re.scale);
          dummy.updateMatrix();
          this.entityRingsInstanced.setMatrixAt(visCount, dummy.matrix);
          col.setHex(re.color);
          this.entityRingsInstanced.setColorAt(visCount, col);
          visCount++;
        }
      }
      this.entityRingsInstanced.count = visCount;
      this.entityRingsInstanced.visible = visCount > 0;
      this.entityRingsInstanced.instanceMatrix.needsUpdate = true;
      if (this.entityRingsInstanced.instanceColor) this.entityRingsInstanced.instanceColor.needsUpdate = true;
    }

    // 2. Stream Single-Draw BatchedMesh Static Prop Buckets (nearest buckets first!)
    const activeZoneRef = this.activeZone;
    const pendingBuckets: Array<{ bucket: InstancedPropBucket; dist: number }> = [];

    for (const bucket of this.instancedBuckets) {
      // Proper AAA horizon draw distances:
      // - Landmarks/buildings/walls stay visible across the valley (~112+ tiles)
      // - Full-detail trees & rocks stream far outside gameplay (~88+ tiles) with 3D distant tree LODs beyond!
      // - Small clutter & wheat stay visible far past the camera frustum (~66+ tiles)
      let bLoad = loadRadius;
      let bHide = hideRadius;
      if (this.activeZone.id === 'overworld' && !isPartySelect && !radiusOverride) {
        const a = bucket.asset;
        if (a.startsWith('prop_') || a.startsWith('foliage_') || a.startsWith('kit_wheat') || a.startsWith('kit_stepping') || a === 'npc_sheep_flock') {
          bLoad = (perfMode ? 50 : 66) + zoomBoost * 0.7;
          bHide = bLoad + 14;
        } else if (a.startsWith('tree_') || a.startsWith('rock_') || a.startsWith('terrain_pine') || a.startsWith('terrain_autumn') || a.startsWith('terrain_oak') || a.startsWith('terrain_boulder') || a.startsWith('kit_weeping')) {
          bLoad = (perfMode ? 68 : 88) + zoomBoost;
          bHide = bLoad + 18;
        }
      }
      const distToEdge = Math.max(0, Math.hypot(bucket.cx - focusX, bucket.cz - focusZ) - bucket.radius);
      if (distToEdge <= bLoad) {
        if (bucket.loaded) {
          if (!bucket.visible) {
            bucket.visible = true;
            for (const h of bucket.batchedHandles) {
              for (const id of h.instIds) h.pool.mesh.setVisibleAt(id, true);
            }
            for (const im of bucket.fallbackMeshes) im.visible = true;
            this.setBucketLodVisible(bucket, false);
          }
        } else if (!bucket.loading) {
          pendingBuckets.push({ bucket, dist: distToEdge });
        }
      } else if (distToEdge > bHide && bucket.loaded && bucket.visible) {
        bucket.visible = false;
        for (const h of bucket.batchedHandles) {
          for (const id of h.instIds) h.pool.mesh.setVisibleAt(id, false);
        }
        for (const im of bucket.fallbackMeshes) im.visible = false;
        this.setBucketLodVisible(bucket, true);
      }
    }

    pendingBuckets.sort((a, b) => a.dist - b.dist);

    for (const { bucket } of pendingBuckets) {
      if (queued >= batchLimit) break;
      bucket.loading = true;
      queued++;
      this.loadAssetSubmeshes(bucket.asset)
        .then((submeshes) => {
          if (this.activeZone !== activeZoneRef) return;
          const castShadow = shouldAssetCastShadow(bucket.asset);
          const handles: Array<{ pool: BatchedPool; instIds: number[] }> = [];
          const fallbacks: THREE.InstancedMesh[] = [];

          for (const sub of submeshes) {
            if (sub.bucket !== 'special' && sub.batchedGeo) {
              const subShadow = castShadow && sub.castShadow;
              let poolKey: BatchPoolKey;
              if (sub.bucket === 'emissive') poolKey = 'emissive';
              else if (sub.bucket === 'water') poolKey = 'water';
              else if (sub.bucket === 'metal') poolKey = 'metal';
              else if (sub.bucket === 'flock') poolKey = 'flock';
              else poolKey = subShadow ? 'matteShadow' : 'matteNoShadow';

              const pool = this.batchedPools.get(poolKey);
              if (pool) {
                const geoId = this.getOrAddBatchedGeometry(pool, sub.subKey, sub.batchedGeo);
                const instIds = this.addBatchedInstances(pool, geoId, bucket.placements, sub.localMatrix);
                handles.push({ pool, instIds });
                continue;
              }
            }

            // Rare special (textured/transparent) static submesh fallback -> GPU InstancedMesh
            const count = bucket.placements.length;
            const im = new THREE.InstancedMesh(sub.geometry, sub.material, count);
            im.castShadow = castShadow && sub.castShadow;
            im.receiveShadow = true;
            for (let i = 0; i < count; i++) {
              const p = bucket.placements[i];
              this.batchDummy.position.set(p.x, p.y, p.z);
              this.batchDummy.rotation.set(0, p.yaw, 0);
              this.batchDummy.scale.setScalar(p.scale);
              this.batchDummy.updateMatrix();
              this.batchFinalMat.multiplyMatrices(this.batchDummy.matrix, sub.localMatrix);
              im.setMatrixAt(i, this.batchFinalMat);
            }
            im.instanceMatrix.needsUpdate = true;
            im.computeBoundingSphere();
            im.frustumCulled = true;
            im.matrixAutoUpdate = false;
            im.updateMatrix();
            this.instancedPropsGroup.add(im);
            fallbacks.push(im);
          }

          bucket.batchedHandles = handles;
          bucket.fallbackMeshes = fallbacks;
          bucket.loaded = true;
          bucket.loading = false;
          bucket.visible = true;
          this.setBucketLodVisible(bucket, false);
          eventBus.emit('scene:shadowsDirty');
        })
        .catch(() => {
          bucket.loading = false;
        });
    }
  }

  public pickAtNDC(ndcX: number, ndcY: number, camera: THREE.Camera): PickedWorldEntity | null {
    this.pickNdc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pickNdc, camera);

    // 1. Instant Hit-Proxy Raycast for Pickups (16-tri cylinders instead of high-poly meshes!)
    this.pickProxyBuf.length = 0;
    for (const p of this.pickupMeshes.values()) {
      if (p.group.visible) this.pickProxyBuf.push(p.hitProxy);
    }
    if (this.pickProxyBuf.length > 0) {
      const pickupHits = this.raycaster.intersectObjects(this.pickProxyBuf, false);
      if (pickupHits.length > 0) {
        const def = pickupHits[0].object.userData?.pickupDef as WorldPickupDef | undefined;
        if (def) {
          return { kind: 'pickup', point: pickupHits[0].point, pickup: def };
        }
      }
    }

    // 2. Instant Hit-Proxy Raycast for Interactive Entities (NPCs, Enemies, Hearths, Chests, Portals)
    this.pickProxyBuf.length = 0;
    for (let i = 0; i < this.spawnedProps.length; i++) {
      const p = this.spawnedProps[i];
      if (p.kind !== 'prop' && p.kind !== 'wildlife' && p.group.visible) {
        this.pickProxyBuf.push(p.hitProxy);
      }
    }
    if (this.pickProxyBuf.length > 0) {
      const entityHits = this.raycaster.intersectObjects(this.pickProxyBuf, false);
      if (entityHits.length > 0) {
        const hit = entityHits[0];
        const ud = hit.object.userData;
        if (ud?.entityKind) {
          const kind = ud.entityKind as PickedWorldEntity['kind'];
          const inst = ud.instance as WorldInstance;
          const idx = ud.instanceIndex as number;
          return {
            kind,
            point: hit.point,
            instanceIndex: idx,
            instance: inst,
            hearthNumber: this.extractHearthNumber(inst),
            portalTargetZone: this.extractPortalZone(inst),
          };
        }
      }
    }

    // 2b. Enterable Overworld Buildings (0-draw-call invisible box proxies, checked after NPCs/entities!)
    if (this.buildingHitProxies.length > 0) {
      this.pickProxyBuf.length = 0;
      const cx = camera.position.x;
      const cz = camera.position.z;
      for (let i = 0; i < this.buildingHitProxies.length; i++) {
        const bp = this.buildingHitProxies[i];
        if (Math.hypot(bp.position.x - cx, bp.position.z - cz) <= 55) {
          this.pickProxyBuf.push(bp);
        }
      }
      if (this.pickProxyBuf.length > 0) {
        const bHits = this.raycaster.intersectObjects(this.pickProxyBuf, false);
        if (bHits.length > 0) {
          const hit = bHits[0];
          const ud = hit.object.userData;
          if (ud?.portalTargetZone) {
            return {
              kind: 'portal',
              point: hit.point,
              instanceIndex: ud.instanceIndex as number,
              instance: ud.instance as WorldInstance,
              portalTargetZone: ud.portalTargetZone as ZoneId,
            };
          }
        }
      }
    }

    // 3. Nearby-Chunk-Only Terrain + Walkable Surface (bridges, stairs, docks) Raycast
    if (this.terrainMeshes.length > 0 || this.walkSurfaceProxies.length > 0) {
      this.terrainPickBuf.length = 0;
      const cx = camera.position.x;
      const cz = camera.position.z;
      for (let i = 0; i < this.terrainMeshes.length; i++) {
        const m = this.terrainMeshes[i];
        const bs = m.geometry.boundingSphere;
        if (!bs || Math.hypot(bs.center.x - cx, bs.center.z - cz) <= 105 + bs.radius) {
          this.terrainPickBuf.push(m);
        }
      }
      for (let i = 0; i < this.walkSurfaceProxies.length; i++) {
        const wp = this.walkSurfaceProxies[i];
        if (Math.hypot(wp.position.x - cx, wp.position.z - cz) <= 110) {
          this.terrainPickBuf.push(wp);
        }
      }
      const groundHits = this.raycaster.intersectObjects(this.terrainPickBuf, false);
      if (groundHits.length > 0) {
        return { kind: 'ground', point: groundHits[0].point };
      }
    }

    return null;
  }

  public findRegionForPoint(x: number, z: number): WorldRegionData {
    const zoneRegions = this.worldData.regions.filter((r) => r.zone === this.activeZone.id);
    if (zoneRegions.length === 1) return zoneRegions[0];
    let best = zoneRegions[0] ?? this.worldData.regions[0];
    let bestD = Infinity;
    for (const r of zoneRegions) {
      const d = Math.hypot(r.cam.x - x, r.cam.z - z);
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
    return best;
  }

  public findNearbyEnemies(centerX: number, centerZ: number, radius: number): number[] {
    const res: number[] = [];
    for (const entry of this.spawnedProps) {
      if (entry.kind !== 'enemy' || !entry.group.visible) continue;
      const key = `${this.activeZone.id}:${entry.index}`;
      if (gameStore.state.defeatedEnemyKeys.includes(key)) continue;
      if (Math.hypot(entry.inst.x - centerX, entry.inst.z - centerZ) <= radius) {
        res.push(entry.index);
      }
    }
    return res;
  }

  private classifyInstance(inst: WorldInstance): SpawnedProp['kind'] {
    if (inst.asset === 'npc_sheep_flock') return 'wildlife';
    if (inst.asset.startsWith('npc_')) return 'npc';
    if (inst.asset.startsWith('enemy_')) return 'enemy';
    if (inst.asset === 'terrain_hearth_stone') return 'hearth';
    if (inst.asset === 'terrain_loot_chest') return 'chest';
    if (
      inst.asset === 'terrain_mine_entrance' ||
      inst.asset === 'kit_cliff_crypt_grate' ||
      inst.asset === 'dng_crypt_south_gate_wall' ||
      inst.label === 'Collapsed Château Masonry' ||
      (inst.asset === 'terrain_chateau_ruin' && (inst.label || '').toLowerCase().includes('crypt')) ||
      (inst.label || '').toLowerCase().includes('dungeon portal') ||
      (inst.label || '').toLowerCase().includes('exit')
    ) {
      return 'portal';
    }
    return 'prop';
  }

  private extractHearthNumber(inst: WorldInstance): number | undefined {
    const m = (inst.label || '').match(/#(\d+)/);
    if (m) return Number(m[1]);
    if (this.activeZone?.id === 'dungeon_mines') return 5;
    if (this.activeZone?.id === 'dungeon_crypt') return 99;
    return undefined;
  }

  private extractPortalZone(inst: WorldInstance): ZoneId | undefined {
    const lbl = (inst.label || '').toLowerCase();
    if (this.activeZone.id !== 'overworld') return 'overworld';
    if (inst.asset === 'terrain_mine_entrance' || lbl.includes('mine')) return 'dungeon_mines';
    if (
      inst.asset === 'kit_cliff_crypt_grate' ||
      inst.label === 'Collapsed Château Masonry' ||
      lbl.includes('crypt')
    ) {
      return 'dungeon_crypt';
    }
    return undefined;
  }

  private loadModelTemplate(assetName: string): Promise<CachedModelTemplate> {
    let promise = this.modelCache.get(assetName);
    if (!promise) {
      promise = new Promise<CachedModelTemplate>((resolve, reject) => {
        this.loader.load(
          `./models/${assetName}.glb`,
          (gltf) => {
            const root = gltf.scene;
            root.updateMatrixWorld(true);
            enhanceModelMaterials(root, assetName);
            resolve({ scene: root, animations: gltf.animations ?? [] });
          },
          undefined,
          (err) => reject(err)
        );
      });
      this.modelCache.set(assetName, promise);
    }
    return promise;
  }

  public loadModelClone(assetName: string): Promise<THREE.Group> {
    return this.loadModelTemplate(assetName).then((template) => template.scene.clone(true));
  }

  public spawnCharacterActor(assetName: string): Promise<CharacterActorHandle> {
    return preloadCharacterAssets().then((bundle) => createCharacterActor(bundle, assetName));
  }

  private buildWalkSurfaceProxies(zone: WorldZoneData): void {
    const phys = getZonePhysics(zone);
    for (const ws of phys.walkSurfaces) {
      const geo = this.createWalkSurfaceProxyGeometry(ws);
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, this.hitProxyMat);
      mesh.position.set(ws.x, ws.y, ws.z);
      mesh.rotation.y = ws.yaw;
      mesh.updateMatrixWorld(true);
      this.worldRoot.add(mesh);
      this.walkSurfaceProxies.push(mesh);
    }
  }

  private createWalkSurfaceProxyGeometry(ws: WalkSurfaceInstance): THREE.BufferGeometry | null {
    const spec = ws.spec;
    const sc = ws.scale;
    const x0 = spec.x0 * sc;
    const x1 = spec.x1 * sc;
    const z0 = spec.z0 * sc;
    const z1 = spec.z1 * sc;
    const pos: number[] = [];
    const idx: number[] = [];

    if (spec.type === 'arch_bridge') {
      const segs = 8;
      const halfLen = Math.max(0.1, (x1 - x0) * 0.5);
      const midX = (x0 + x1) * 0.5;
      for (let i = 0; i <= segs; i++) {
        const lx = x0 + (x1 - x0) * (i / segs);
        const u = Math.min(1, Math.abs(lx - midX) / Math.max(0.1, halfLen * 0.96));
        const ly = (spec.endY + (spec.crownY - spec.endY) * (1 - u * u)) * sc + 0.04;
        pos.push(lx, ly, z0, lx, ly, z1);
        if (i < segs) {
          const b = i * 2;
          idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
    } else if (spec.type === 'stair_ramp') {
      if (spec.axis === 'z') {
        const lo = spec.lowPos * sc;
        const hi = spec.highPos * sc;
        const yAt = (lz: number) => {
          const t = Math.max(0, Math.min(1, (lz - lo) / (hi - lo || 1e-5)));
          return (spec.yLow + (spec.yHigh - spec.yLow) * t) * sc + 0.04;
        };
        pos.push(x0, yAt(z0), z0, x1, yAt(z0), z0, x0, yAt(z1), z1, x1, yAt(z1), z1);
      } else {
        const lo = spec.lowPos * sc;
        const hi = spec.highPos * sc;
        const yAt = (lx: number) => {
          const t = Math.max(0, Math.min(1, (lx - lo) / (hi - lo || 1e-5)));
          return (spec.yLow + (spec.yHigh - spec.yLow) * t) * sc + 0.04;
        };
        pos.push(x0, yAt(x0), z0, x1, yAt(x1), z0, x0, yAt(x0), z1, x1, yAt(x1), z1);
      }
      idx.push(0, 2, 1, 1, 2, 3);
    } else {
      const ly = spec.deckY * sc + 0.04;
      pos.push(x0, ly, z0, x1, ly, z0, x0, ly, z1, x1, ly, z1);
      idx.push(0, 2, 1, 1, 2, 3);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    return geo;
  }

  private loadAssetSubmeshes(assetName: string): Promise<ExtractedSubmesh[]> {
    let promise = this.submeshCache.get(assetName);
    if (!promise) {
      promise = this.loadModelTemplate(assetName).then(({ scene: root }) => {
        root.updateMatrixWorld(true);
        const list: ExtractedSubmesh[] = [];
        let subIdx = 0;
        root.traverse((child) => {
          const m = child as THREE.Mesh;
          if (!m.isMesh || !m.geometry) return;
          const bucket = classifyMaterialBucket(m.material);
          const batchedGeo = bucket !== 'special' ? normalizeGeometryForBatch(m.geometry) : null;
          list.push({
            subKey: `${assetName}#${subIdx++}`,
            geometry: m.geometry,
            batchedGeo,
            material: m.material,
            bucket,
            localMatrix: m.matrixWorld.clone(),
            castShadow: m.castShadow,
            receiveShadow: m.receiveShadow,
          });
        });
        return list;
      });
      this.submeshCache.set(assetName, promise);
    }
    return promise;
  }

  private buildAlpineSnow(zone: WorldZoneData): void {
    this.snowGroup.visible = gameStore.state.settings.snowFlurries;
    if (zone.id !== 'overworld') return;
    const snowZones: Array<[number, number, number]> = zone.poiAnchors?.snowZones ?? [
      [74, 42, 22],
      [182, 34, 18],
      [205, 200, 16],
    ];
    for (const [cx, cz, rad] of snowZones) {
      for (let i = 0; i < 22; i++) {
        const angle = (i / 22) * Math.PI * 2 + i * 0.7;
        const r = (((i * 37) % 100) / 100) * rad;
        const bx = cx + Math.cos(angle) * r;
        const bz = cz + Math.sin(angle) * r;
        const by = getZoneHeight(zone, bx, bz);
        this.snowMotes.push({
          baseX: bx,
          baseY: by,
          baseZ: bz,
          phase: (i * 0.19) % 1,
          speed: 0.09 + (i % 4) * 0.02,
        });
      }
    }
    const moteGeo = new THREE.OctahedronGeometry(0.09, 0);
    const moteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.72 });
    const im = new THREE.InstancedMesh(moteGeo, moteMat, this.snowMotes.length);
    im.frustumCulled = false;
    this.snowGroup.add(im);
    this.snowInstanced = im;
  }

  /**
   * Builds and caches ONE single merged vertex-colored BufferGeometry per pickup type
   * (cuts Valfoix pickups from 67 draw calls -> 7 draw calls!).
   */
  private getMergedPickupGeometry(kind: WorldPickupDef['kind']): THREE.BufferGeometry {
    const cached = this.cachedPickupGeos.get(kind);
    if (cached) return cached;

    const parts: Array<{ geo: THREE.BufferGeometry; colorHex: number }> = [];
    const add = (g: THREE.BufferGeometry, colorHex: number, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
      if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
      if (rx || ry || rz) {
        const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
        g.applyMatrix4(m);
      }
      if (tx || ty || tz) g.translate(tx, ty, tz);
      parts.push({ geo: g, colorHex });
    };

    if (kind === 'book') {
      add(new THREE.BoxGeometry(0.36, 0.025, 0.46), 0x5c231c);
      add(new THREE.BoxGeometry(0.32, 0.075, 0.42), 0xeadbc0, 0.012, 0.05, 0);
      add(new THREE.BoxGeometry(0.36, 0.025, 0.46), 0x5c231c, 0, 0.10, 0);
      add(new THREE.BoxGeometry(0.04, 0.125, 0.46), 0x5c231c, -0.165, 0.05, 0);
      add(new THREE.BoxGeometry(0.04, 0.09, 0.08), 0xd4a246, 0.175, 0.05, 0);
      add(new THREE.CylinderGeometry(0.055, 0.055, 0.016, 10), 0xd4a246, 0.01, 0.118, 0);
    } else if (kind === 'ore') {
      add(new THREE.IcosahedronGeometry(0.28, 0), 0x484d57, 0, 0, 0, 0, 0, 0, 1.2, 0.72, 1.0);
      add(new THREE.OctahedronGeometry(0.14, 0), 0x9bd3f0, 0.08, 0.16, 0.04, 0, 0, -0.25, 0.7, 1.5, 0.7);
      add(new THREE.OctahedronGeometry(0.11, 0), 0x9bd3f0, -0.10, 0.14, -0.05, 0, 0, 0.35, 0.7, 1.35, 0.7);
    } else if (kind === 'herb') {
      for (let k = 0; k < 5; k++) {
        const ang = (k / 5) * Math.PI * 2;
        add(new THREE.CylinderGeometry(0.018, 0.024, 0.34, 6), 0x3b5e36, Math.cos(ang) * 0.06, 0.14, Math.sin(ang) * 0.06, Math.sin(ang) * 0.28, 0, -Math.cos(ang) * 0.28);
        add(new THREE.OctahedronGeometry(0.068, 0), 0x9b66d4, Math.cos(ang) * 0.12, 0.30, Math.sin(ang) * 0.12);
      }
    } else if (kind === 'cask') {
      add(new THREE.CylinderGeometry(0.24, 0.24, 0.50, 10), 0x6b4426, 0, 0.25, 0);
      add(new THREE.CylinderGeometry(0.252, 0.252, 0.045, 10), 0x3b3d42, 0, 0.12, 0);
      add(new THREE.CylinderGeometry(0.252, 0.252, 0.045, 10), 0x3b3d42, 0, 0.38, 0);
    } else if (kind === 'bounty') {
      add(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 12), 0xd4a246, 0, 1.38, 0.22, Math.PI / 2, 0, 0);
    } else {
      add(new THREE.CylinderGeometry(0.14, 0.26, 0.36, 8), 0x3b3d42, 0, 0.18, 0);
      add(new THREE.CylinderGeometry(0.34, 0.18, 0.22, 10), 0x3b3d42, 0, 0.42, 0);
      add(new THREE.OctahedronGeometry(0.22, 0), 0xff6b24, 0, 0.52, 0, 0, 0, 0, 1.1, 0.48, 1.1);
    }

    const merged = mergeColoredParts(parts);
    if (kind === 'book') merged.rotateZ(0.14);
    this.cachedPickupGeos.set(kind, merged);
    return merged;
  }

  private buildInteractivePickups(zone: WorldZoneData): void {
    const DUNGEON_PICKUPS: WorldPickupDef[] = [
      { id: 'pk_book_07', zone: 'dungeon_mines', region: 'dungeon_mines', kind: 'book', x: 9, z: 22, label: "Miner's Silver Confession", bookId: 'book_07_miner_confession' },
      { id: 'pk_book_14', zone: 'dungeon_crypt', region: 'dungeon_crypt', kind: 'book', x: 14, z: 16, label: "Father Bernard's Confession", bookId: 'book_14_bernards_confession' },
      { id: 'pk_ore_cavern', zone: 'dungeon_mines', region: 'dungeon_mines', kind: 'ore', x: 7.5, z: 18.2, label: 'Pure Argentite Vein', itemId: 'mat_roman_silver_ore', qty: 2 },
      { id: 'pk_crypt_brazier_w', zone: 'dungeon_crypt', region: 'dungeon_crypt', kind: 'brazier', x: 13, z: 16, label: 'Ancient Crypt Hearth Brazier' },
      { id: 'pk_crypt_brazier_e', zone: 'dungeon_crypt', region: 'dungeon_crypt', kind: 'brazier', x: 15, z: 16, label: 'Ancient Crypt Hearth Brazier' },
    ];
    const ALL_PICKUPS: WorldPickupDef[] =
      zone.id === 'overworld' && zone.pickups && zone.pickups.length > 0
        ? (zone.pickups as WorldPickupDef[])
        : DUNGEON_PICKUPS;

    for (const def of ALL_PICKUPS) {
      if (def.zone !== zone.id) continue;
      const key = `${zone.id}:${def.id}`;
      if (def.kind !== 'bounty' && def.kind !== 'brazier' && gameStore.state.collectedPickupKeys.includes(key)) {
        continue;
      }

      const grp = new THREE.Group();
      const groundY = this.getBaseClearedY(zone, def.x, def.z, 0.35);
      const isFloatingKind = def.kind === 'book';
      const baseY = isFloatingKind ? groundY + 0.16 : groundY;

      // Single merged geometry draw call per pickup (beacon ring merged into unified entityRingsInstanced!)
      const propMesh = new THREE.Mesh(this.getMergedPickupGeometry(def.kind), this.sharedPickupMat);
      propMesh.castShadow = def.kind !== 'bounty';
      propMesh.receiveShadow = true;

      const hitProxy = new THREE.Mesh(this.pickupHitGeo, this.hitProxyMat);
      if (def.kind === 'bounty') hitProxy.scale.set(1.6, 1.8, 1.4);
      hitProxy.userData = { pickupDef: def };

      grp.add(propMesh, hitProxy);
      grp.position.set(def.x, baseY, def.z);
      grp.userData = { pickupDef: def };
      this.pickupsGroup.add(grp);
      this.pickupMeshes.set(def.id, { def, group: grp, hitProxy, baseY });
    }
  }

  private buildChimneySmoke(zone: WorldZoneData): void {
    if (zone.id !== 'overworld') return;
    const chimneys: Array<[number, number, number]> = zone.poiAnchors?.chimneys ?? [];
    if (chimneys.length === 0) return;
    for (let c = 0; c < chimneys.length; c++) {
      const [bx, by, bz] = chimneys[c];
      for (let k = 0; k < 3; k++) {
        this.smokePuffs.push({
          baseX: bx,
          baseY: by,
          baseZ: bz,
          phase: k / 3 + c * 0.17,
          speed: 0.14 + (c % 3) * 0.02,
        });
      }
    }
    const puffGeo = new THREE.OctahedronGeometry(0.40, 0);
    const puffMat = new THREE.MeshBasicMaterial({
      color: 0xe6dfd4,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    const im = new THREE.InstancedMesh(puffGeo, puffMat, this.smokePuffs.length);
    im.frustumCulled = false;
    this.smokeGroup.add(im);
    this.smokeInstanced = im;
  }

  /**
   * Maintains a compact fixed-size PointLight pool (2 in overworld, 4 in dungeons) dynamically
   * bound to the nearest active anchors -> cuts per-pixel PointLight BRDF math by 50% with ZERO
   * visual difference (Montaillou & Valfoix anchors are 100u apart and never overlap)!
   */
  private buildZoneLights(zone: WorldZoneData): void {
    const addAnchor = (hex: number, x: number, y: number, z: number, baseIntensity: number, dist: number, flicker = true) => {
      this.lightAnchors.push({ hex, x, y, z, baseIntensity, dist, flicker, phase: x * 0.7 + z * 1.1 });
    };

    if (zone.id === 'overworld') {
      const anchors = zone.poiAnchors?.lightAnchors ?? [];
      for (const a of anchors) {
        addAnchor(a.hex, a.x, a.y, a.z, a.intensity, a.dist, a.flicker ?? true);
      }
      // Only illuminate the hidden NW Château Crypt cleft with violet light AFTER all 7 Hearths unseal it!
      if (gameStore.isCryptUnlocked()) {
        const cc = zone.poiAnchors?.cryptCleft ?? [160, 14, 34];
        addAnchor(0xc048ff, cc[0], cc[1], cc[2], 18, 15, false);
      }
    } else if (zone.id === 'dungeon_mines') {
      addAnchor(0xffa43b, 14, 3.2, 20.5, 16, 15);
      addAnchor(0xff9c38, 10.5, 2.8, 15.5, 12, 13);
      addAnchor(0xff9c38, 17.5, 2.8, 15.5, 12, 13);
      addAnchor(0x38e8ff, 14, 3.2, 6.2, 22, 18, false);
      addAnchor(0x22d3ee, 9.2, 1.8, 13.5, 10, 12, false);
      addAnchor(0x22d3ee, 18.8, 1.8, 13.5, 10, 12, false);
    } else if (zone.id === 'dungeon_crypt') {
      addAnchor(0xffad42, 9.2, 3.4, 18.5, 18, 16);
      addAnchor(0xffad42, 18.8, 3.4, 18.5, 18, 16);
      addAnchor(0xff9e36, 8.2, 3.6, 11.5, 16, 15);
      addAnchor(0xff9e36, 19.8, 3.6, 11.5, 16, 15);
      addAnchor(0xff5e1a, 14, 2.2, 12.6, 26, 16);
      addAnchor(0xc048ff, 14, 4.6, 6.2, 24, 18, false);
    } else if (isInteriorZone(zone.id)) {
      const meta = getInteriorMeta(zone.id, this.worldData);
      if (meta) {
        for (const l of meta.lights) {
          addAnchor(l.hex, l.x, l.y, l.z, l.intensity, l.dist, l.flicker ?? true);
        }
      }
    }

    const poolSize = zone.id === 'overworld' ? 2 : Math.min(4, this.lightAnchors.length);
    for (let i = 0; i < poolSize; i++) {
      const l = new THREE.PointLight(0xffb454, 0, 20, 1.5);
      this.zoneLightsGroup.add(l);
      this.activeLights.push({ light: l, anchor: null });
    }
    this.updateActiveLightPool(this.lastFocusX, this.lastFocusZ);
  }

  private updateMicroFloraVisibility(focusX: number, focusZ: number, zoomBoost = 0): void {
    if (!this.microFlora) return;
    const perfMode = gameStore.state.settings.graphicsQuality === 'performance';
    const maxD = (perfMode ? 62 : 80) + zoomBoost * 0.5;
    const { chunks } = this.microFlora;
    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      const vis = Math.hypot(ch.cx - focusX, ch.cz - focusZ) <= maxD;
      if (vis === ch.visible) continue;
      ch.visible = vis;
      for (let j = 0; j < ch.meshes.length; j++) {
        ch.meshes[j].visible = vis;
      }
    }
  }

  private updateActiveLightPool(focusX: number, focusZ: number): void {
    if (this.activeLights.length === 0 || this.lightAnchors.length === 0) return;
    const ranked = this.lightAnchors
      .map((a) => ({ a, d: Math.hypot(a.x - focusX, a.z - focusZ) }))
      .sort((u, v) => u.d - v.d);

    for (let i = 0; i < this.activeLights.length; i++) {
      const slot = this.activeLights[i];
      const pick = ranked[i];
      if (pick && pick.d <= pick.a.dist + 42) {
        slot.anchor = pick.a;
        slot.light.color.setHex(pick.a.hex);
        slot.light.position.set(pick.a.x, pick.a.y, pick.a.z);
        slot.light.distance = pick.a.dist;
        slot.light.intensity = pick.a.baseIntensity;
      } else {
        slot.anchor = null;
        slot.light.intensity = 0;
      }
    }
  }
}
