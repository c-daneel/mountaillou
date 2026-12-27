import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { preloadCharacterAssets } from '../char/charAssets';
import type { CharacterActorHandle } from '../char/characterActor';
import { createCharacterActor } from '../char/characterPresets';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { WorldData, WorldInstance, WorldRegionData, WorldZoneData, ZoneId } from '../core/types';
import { DEFAULT_WORLD_SEED } from '../world/ProceduralWorldGenerator';
import { buildRiverSystem } from '../world/worldMath';
import { computeSnappedY, getZonePhysics, type WalkSurfaceInstance } from '../world/WorldPhysics';
import { characterAnimator } from './CharacterAnimator';
import { heroEquipmentVisuals } from './HeroEquipmentVisuals';
import { buildInteriorZoneData, getInteriorIdForBuilding, getInteriorMeta, isEnterableBuildingAsset, isInteriorZone, MOVED_INDOOR_NPC_LABELS } from './InteriorZones';
import { classifyMaterialBucket, enhanceModelMaterials, getBatchedWorldMaterials, getDetailTexture, shouldAssetCastShadow } from './MaterialEnhancer';
import { findNearestWalkable, getZoneHeight, isTileWalkable } from './Pathfinding';
import { buildBatchedMicroFlora, buildTabletopTerrainChunks, type MicroFloraBundle, type TerrainChunkLOD } from './TabletopTerrain';

export interface WorldPickupDef {
  id: string; zone: ZoneId; region: string; kind: 'book' | 'ore' | 'herb' | 'cask' | 'bounty' | 'brazier';
  x: number; z: number; label: string; bookId?: string; itemId?: string; qty?: number;
}
export interface PickedWorldEntity {
  kind: 'ground' | 'npc' | 'enemy' | 'hearth' | 'chest' | 'portal' | 'pickup';
  point: THREE.Vector3; instanceIndex?: number; instance?: WorldInstance;
  hearthNumber?: number; portalTargetZone?: ZoneId; pickup?: WorldPickupDef;
}
interface SpawnedProp {
  index: number; inst: WorldInstance; group: THREE.Group; hitProxy: THREE.Mesh; baseY: number;
  loaded: boolean; loading: boolean; kind: 'prop' | 'npc' | 'enemy' | 'wildlife' | 'hearth' | 'chest' | 'portal';
}
interface CachedModelTemplate { scene: THREE.Group; animations: THREE.AnimationClip[]; }
interface StaticPlacement { x: number; y: number; z: number; yaw: number; scale: number; }
type BatchPoolKey = 'matteShadow' | 'matteNoShadow' | 'flock' | 'metal' | 'emissive' | 'water';
interface BatchedPool {
  key: BatchPoolKey; mesh: THREE.BatchedMesh; geoIds: Map<string, number>;
  capInstances: number; capVerts: number; capIndices: number; usedInstances: number; usedVerts: number; usedIndices: number;
}
interface TreeLodRef { kind: 'conifer' | 'broadleaf'; idx: number; matrix: THREE.Matrix4; }
interface InstancedPropBucket {
  key: string; asset: string; cx: number; cz: number; radius: number; placements: StaticPlacement[];
  loaded: boolean; loading: boolean; visible: boolean;
  batchedHandles: Array<{ pool: BatchedPool; instIds: number[] }>; fallbackMeshes: THREE.InstancedMesh[]; lodRefs?: TreeLodRef[];
}
interface ExtractedSubmesh {
  subKey: string; geometry: THREE.BufferGeometry; batchedGeo: THREE.BufferGeometry | null;
  material: THREE.Material | THREE.Material[]; bucket: 'matte' | 'flock' | 'metal' | 'emissive' | 'water' | 'special';
  localMatrix: THREE.Matrix4; castShadow: boolean; receiveShadow: boolean;
}
interface LightAnchor { hex: number; x: number; y: number; z: number; baseIntensity: number; dist: number; flicker: boolean; phase: number; }

function normalizeGeometryForBatch(src: THREE.BufferGeometry): THREE.BufferGeometry | null {
  const posAttr = src.getAttribute('position');
  if (!posAttr || posAttr.count === 0) return null;
  const vCount = posAttr.count, out = new THREE.BufferGeometry();
  const posArr = new Float32Array(vCount * 3), normArr = new Float32Array(vCount * 3), colArr = new Float32Array(vCount * 3);
  const normAttr = src.getAttribute('normal'), colAttr = src.getAttribute('color');
  const hasNorm = Boolean(normAttr && normAttr.count === vCount), hasCol = Boolean(colAttr && colAttr.count === vCount);
  if (!hasCol) colArr.fill(1.0);
  for (let i = 0; i < vCount; i++) {
    const o = i * 3;
    posArr[o] = posAttr.getX(i); posArr[o + 1] = posAttr.getY(i); posArr[o + 2] = posAttr.getZ(i);
    if (hasNorm) { normArr[o] = normAttr.getX(i); normArr[o + 1] = normAttr.getY(i); normArr[o + 2] = normAttr.getZ(i); }
    if (hasCol) { colArr[o] = colAttr.getX(i); colArr[o + 1] = colAttr.getY(i); colArr[o + 2] = colAttr.getZ(i); }
  }
  out.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  if (hasNorm) out.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  out.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  const srcIdx = src.getIndex();
  const idxArr = srcIdx ? Uint32Array.from({ length: srcIdx.count }, (_, i) => srcIdx.getX(i)) : Uint32Array.from({ length: vCount }, (_, i) => i);
  out.setIndex(new THREE.BufferAttribute(idxArr, 1));
  if (!hasNorm) out.computeVertexNormals();
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

function mergeColoredParts(parts: Array<{ geo: THREE.BufferGeometry; colorHex?: number; shade?: [number, number, number] }>): THREE.BufferGeometry {
  let totalV = 0, totalI = 0;
  const prep = parts.map((p) => {
    const vCount = p.geo.getAttribute('position').count, idx = p.geo.getIndex(), iCount = idx ? idx.count : vCount;
    totalV += vCount; totalI += iCount;
    const c = p.shade ?? (() => { const col = new THREE.Color(p.colorHex ?? 0xffffff); return [col.r, col.g, col.b] as [number, number, number]; })();
    return { g: p.geo, vCount, iCount, c };
  });
  const posOut = new Float32Array(totalV * 3), normOut = new Float32Array(totalV * 3), colOut = new Float32Array(totalV * 3);
  const idxOut = totalV > 65535 ? new Uint32Array(totalI) : new Uint16Array(totalI);
  let vOff = 0, iOff = 0;
  for (const { g, vCount, iCount, c } of prep) {
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position'), norm = g.getAttribute('normal'), idx = g.getIndex();
    for (let i = 0; i < vCount; i++) {
      const o = (vOff + i) * 3;
      posOut[o] = pos.getX(i); posOut[o + 1] = pos.getY(i); posOut[o + 2] = pos.getZ(i);
      normOut[o] = norm.getX(i); normOut[o + 1] = norm.getY(i); normOut[o + 2] = norm.getZ(i);
      colOut[o] = c[0]; colOut[o + 1] = c[1]; colOut[o + 2] = c[2];
    }
    for (let i = 0; i < iCount; i++) idxOut[iOff + i] = (idx ? idx.getX(i) : i) + vOff;
    vOff += vCount; iOff += iCount; g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normOut, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colOut, 3));
  merged.setIndex(new THREE.BufferAttribute(idxOut, 1));
  merged.computeBoundingSphere();
  return merged;
}

const TREE_LOD_SPECS: Record<string, { kind: 'conifer' | 'broadleaf'; color: number; sx: number; sy: number }> = {
  terrain_pine_cluster: { kind: 'conifer', color: 0x35612f, sx: 1.15, sy: 1.05 },
  tree_alpine_cypress: { kind: 'conifer', color: 0x2a522c, sx: 0.72, sy: 1.2 },
  tree_tall_larch_gold: { kind: 'conifer', color: 0xd6922c, sx: 0.96, sy: 1.15 },
  tree_snow_dusted_spruce: { kind: 'conifer', color: 0x9ab5b0, sx: 1.08, sy: 1.1 },
  tree_windswept_crag_pine: { kind: 'conifer', color: 0x3d6336, sx: 1.0, sy: 0.85 },
  tree_blighted_deadwood: { kind: 'conifer', color: 0x52485c, sx: 0.85, sy: 0.9 },
  tree_beech_canopy: { kind: 'broadleaf', color: 0x4b7d32, sx: 1.25, sy: 1.08 },
  tree_ancient_gnarled_oak: { kind: 'broadleaf', color: 0x3f6e2b, sx: 1.22, sy: 1.04 },
  terrain_oak_wheat: { kind: 'broadleaf', color: 0x3f6e2b, sx: 1.22, sy: 1.04 },
  tree_crimson_maple: { kind: 'broadleaf', color: 0xcc4726, sx: 1.05, sy: 0.94 },
  terrain_autumn_birch: { kind: 'broadleaf', color: 0xd99e36, sx: 0.92, sy: 0.96 },
  tree_young_birch_sapling_grove: { kind: 'broadleaf', color: 0xbda83c, sx: 0.82, sy: 0.82 },
  tree_blossoming_apple_orchard: { kind: 'broadleaf', color: 0xd99aa6, sx: 0.95, sy: 0.82 },
  kit_weeping_willow_tree: { kind: 'broadleaf', color: 0x5f8c3f, sx: 1.15, sy: 1.02 },
};

const DUNGEON_PICKUPS: WorldPickupDef[] = [
  { id: 'pk_book_07', zone: 'dungeon_mines', region: 'dungeon_mines', kind: 'book', x: 9, z: 22, label: "Miner's Silver Confession", bookId: 'book_07_miner_confession' },
  { id: 'pk_book_14', zone: 'dungeon_crypt', region: 'dungeon_crypt', kind: 'book', x: 14, z: 16, label: "Father Bernard's Confession", bookId: 'book_14_bernards_confession' },
  { id: 'pk_ore_cavern', zone: 'dungeon_mines', region: 'dungeon_mines', kind: 'ore', x: 7.5, z: 18.2, label: 'Pure Argentite Vein', itemId: 'mat_roman_silver_ore', qty: 2 },
  { id: 'pk_crypt_brazier_w', zone: 'dungeon_crypt', region: 'dungeon_crypt', kind: 'brazier', x: 13, z: 16, label: 'Ancient Crypt Hearth Brazier' },
  { id: 'pk_crypt_brazier_e', zone: 'dungeon_crypt', region: 'dungeon_crypt', kind: 'brazier', x: 15, z: 16, label: 'Ancient Crypt Hearth Brazier' },
];

const PICKUP_RING_COLORS: Record<WorldPickupDef['kind'], number> = {
  book: 0xeab308, ore: 0x38bdf8, herb: 0xa855f7, cask: 0xd97706, bounty: 0xf59e0b, brazier: 0xf97316,
};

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
  private hoverStencilMesh: THREE.Mesh;
  private hoverOutlineMesh: THREE.Mesh;
  private hoverOutlineMat: THREE.ShaderMaterial;
  private hoverOutlineCache = new Map<string, THREE.BufferGeometry>();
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
  private readonly hitProxyMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  private readonly entityHitGeo = new THREE.CylinderGeometry(0.62, 0.62, 1.85, 8);
  private readonly pickupHitGeo = new THREE.CylinderGeometry(0.55, 0.55, 1.05, 8);
  private readonly buildingHitGeo = new THREE.BoxGeometry(3.2, 2.8, 3.2);
  private buildingHitProxies: THREE.Mesh[] = [];
  private interiorFloorPickMesh: THREE.Mesh | null = null;
  private readonly cachedPickupGeos = new Map<string, THREE.BufferGeometry>();
  private readonly sharedPickupMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.dracoLoader.setDecoderPath('./draco/');
    this.dracoLoader.setDecoderConfig({ type: 'wasm' });
    this.dracoLoader.setWorkerLimit(4);
    this.dracoLoader.preload();
    this.loader.setDRACOLoader(this.dracoLoader);
    this.raycaster.layers.enable(2);
    this.entityHitGeo.translate(0, 0.92, 0);
    this.pickupHitGeo.translate(0, 0.48, 0);
    this.buildingHitGeo.translate(0, 1.4, 0);
    this.worldRoot.add(
      this.zoneLightsGroup, this.smokeGroup, this.snowGroup, this.pickupsGroup,
      this.instancedPropsGroup, this.distantTreeLodGroup, this.propsGroup,
      this.partyGroup, this.combatOverlayGroup, this.waterGroup
    );
    this.hoverTileMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.22, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
    );
    this.hoverTileMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.96, 0.04, 0.96)), new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.92 })));
    this.hoverTileMesh.visible = false;
    this.worldRoot.add(this.hoverTileMesh);
    const stencilMat = new THREE.MeshBasicMaterial({
      colorWrite: false, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
      stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc,
      stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.ReplaceStencilOp,
    });
    this.hoverStencilMesh = new THREE.Mesh(new THREE.BufferGeometry(), stencilMat);
    this.hoverStencilMesh.visible = false; this.hoverStencilMesh.frustumCulled = false; this.hoverStencilMesh.renderOrder = 24;
    this.worldRoot.add(this.hoverStencilMesh);
    this.hoverOutlineMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthTest: true, depthWrite: false,
      stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc,
      stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.ReplaceStencilOp,
      uniforms: { uColor: { value: new THREE.Color(0xfbbf24) }, uOpacity: { value: 0.94 }, uOutlineWidth: { value: 0.048 } },
      vertexShader: `uniform float uOutlineWidth; void main() { vec3 n = length(normal) > 1e-4 ? normalize(normal) : vec3(0.0, 1.0, 0.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position + n * uOutlineWidth, 1.0); }`,
      fragmentShader: `uniform vec3 uColor; uniform float uOpacity; void main() { gl_FragColor = vec4(uColor, uOpacity); }`,
    });
    this.hoverOutlineMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.hoverOutlineMat);
    this.hoverOutlineMesh.visible = false; this.hoverOutlineMesh.frustumCulled = false; this.hoverOutlineMesh.renderOrder = 25;
    this.worldRoot.add(this.hoverOutlineMesh);
    this.hoverDoorFrameMesh = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(2.1, 2.2, 0.45)), new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.95 }));
    this.hoverDoorFrameMesh.visible = false; this.hoverDoorFrameMesh.renderOrder = 26;
    this.worldRoot.add(this.hoverDoorFrameMesh);
    this.scene.add(this.worldRoot);
    characterAnimator.attachScene(this.scene);
    eventBus.on('world:settingsChanged', () => {
      this.setTerrainGridVisible?.(gameStore.state.mode === 'combat' || gameStore.state.settings.showGrid);
      this.snowGroup.visible = gameStore.state.settings.snowFlurries;
    });
    eventBus.on('mode:changed', ({ mode }) => {
      this.setTerrainGridVisible?.(mode === 'combat' || gameStore.state.settings.showGrid);
      if (mode !== 'combat') characterAnimator.setCombatParticipants(null);
    });
    eventBus.on('equipment:changed', ({ heroIndex }) => this.syncHeroEquipment(heroIndex));
    eventBus.on('crypt:unsealed', () => {
      if (this.activeZone?.id !== 'overworld') return;
      if (!this.lightAnchors.some((a) => a.hex === 0xc048ff)) {
        const cc = this.activeZone.poiAnchors?.cryptCleft ?? [160, 14, 34];
        this.lightAnchors.push({ hex: 0xc048ff, x: cc[0], y: cc[1], z: cc[2], baseIntensity: 18, dist: 15, flicker: false, phase: 1.4 });
      }
      this.forceStreamNow(this.lastFocusX, this.lastFocusZ);
    });
  }
  private getBaseClearedY(zone: WorldZoneData, x: number, z: number, r = 0.48): number {
    if (isInteriorZone(zone.id)) return 0.018;
    return Math.max(getZoneHeight(zone, x, z), getZoneHeight(zone, x - r, z), getZoneHeight(zone, x + r, z), getZoneHeight(zone, x, z - r), getZoneHeight(zone, x, z + r)) + 0.018;
  }
  public setHoverTile(gx: number | null, gz: number | null): void {
    if (gx === null || gz === null || !this.activeZone) { this.hoverTileMesh.visible = false; return; }
    const rx = Math.round(gx), rz = Math.round(gz);
    if (rx < 1 || rz < 1 || rx >= this.activeZone.width - 1 || rz >= this.activeZone.depth - 1) { this.hoverTileMesh.visible = false; return; }
    const ok = isTileWalkable(this.activeZone, rx, rz);
    const fill = this.hoverTileMesh.material as THREE.MeshBasicMaterial, edge = (this.hoverTileMesh.children[0] as THREE.LineSegments).material as THREE.LineBasicMaterial;
    fill.color.setHex(ok ? 0xf59e0b : 0xef4444); fill.opacity = ok ? 0.24 : 0.11; edge.color.setHex(ok ? 0xfbbf24 : 0xf87171); edge.opacity = ok ? 0.92 : 0.45;
    this.hoverTileMesh.position.set(rx, this.getBaseClearedY(this.activeZone, rx, rz, 0.45) + 0.03, rz);
    this.hoverTileMesh.visible = true;
  }
  public clearHoverHighlight(): void {
    this.hoverTileMesh.visible = this.hoverStencilMesh.visible = this.hoverOutlineMesh.visible = this.hoverDoorFrameMesh.visible = false;
    this.hoverOutlineFollowObj = null; this.hoverOutlineReqId++;
  }
  public setHoverPick(pick: PickedWorldEntity | null): void {
    if (!pick || !this.activeZone) { this.clearHoverHighlight(); return; }
    if (pick.kind === 'ground') {
      this.hoverStencilMesh.visible = this.hoverOutlineMesh.visible = this.hoverDoorFrameMesh.visible = false;
      this.hoverOutlineFollowObj = null; this.hoverOutlineReqId++;
      this.setHoverTile(pick.point.x, pick.point.z);
      return;
    }
    this.hoverTileMesh.visible = this.hoverDoorFrameMesh.visible = false;
    const styleMap: Record<string, [number, number]> = {
      enemy: [0xf87171, 0.046], npc: [0xfbbf24, 0.042], portal: [0x38bdf8, 0.068],
      hearth: [0xfb923c, 0.056], chest: [0xfde047, 0.048],
    };
    let [outlineColor, outlineWidth] = styleMap[pick.kind] ?? [0xfbbf24, 0.048];
    if (pick.kind === 'pickup' && pick.pickup) {
      const pk = pick.pickup.kind;
      outlineColor = pk === 'book' ? 0xfde047 : pk === 'herb' ? 0x34d399 : pk === 'ore' ? 0x38bdf8 : 0xfbbf24;
      outlineWidth = pk === 'bounty' ? 0.052 : 0.036;
    }
    this.hoverOutlineMat.uniforms.uColor.value.setHex(outlineColor);
    this.hoverOutlineMat.uniforms.uOutlineWidth.value = outlineWidth;
    if (pick.kind === 'pickup' && pick.pickup) {
      const def = pick.pickup;
      if (def.kind === 'bounty') {
        const b = this.activeZone.instances.find((i) => i.asset === 'terrain_bounty_board');
        if (b) { this.applyStaticAssetOutline('asset:terrain_bounty_board', 'terrain_bounty_board', b.x, computeSnappedY(this.activeZone, b), b.z, b.yaw || 0, b.scale || 1); return; }
      }
      const entry = this.pickupMeshes.get(def.id);
      if (entry?.group.visible && entry.group.children[0]) { this.applyLiveObjectOutline(`pickup:${def.kind}`, entry.group.children[0]); return; }
      this.hoverStencilMesh.visible = this.hoverOutlineMesh.visible = false;
      return;
    }
    if (pick.instanceIndex !== undefined) {
      const sp = this.spawnedProps.find((p) => p.index === pick.instanceIndex);
      if (sp?.group.visible) {
        if (sp.kind === 'portal' && sp.inst.y < -5) {
          this.hoverStencilMesh.visible = this.hoverOutlineMesh.visible = false; this.hoverOutlineFollowObj = null;
          this.hoverDoorFrameMesh.position.set(sp.inst.x, 1.1, sp.inst.z); this.hoverDoorFrameMesh.visible = true;
          return;
        }
        if (sp.loaded) { this.applyLiveObjectOutline(sp.kind === 'npc' || sp.kind === 'enemy' ? null : `asset:${sp.inst.asset}`, sp.group); return; }
      }
      const bProxy = this.buildingHitProxies.find((bp) => bp.userData?.instanceIndex === pick.instanceIndex);
      if (bProxy && pick.instance) {
        this.applyStaticAssetOutline(`asset:${pick.instance.asset}`, pick.instance.asset, bProxy.position.x, bProxy.position.y, bProxy.position.z, bProxy.rotation.y, bProxy.scale.x);
        return;
      }
    }
    this.hoverStencilMesh.visible = this.hoverOutlineMesh.visible = false;
  }
  private buildSmoothOutlineGeometry(root: THREE.Object3D): THREE.BufferGeometry {
    root.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert(), relMat = new THREE.Matrix4(), vTmp = new THREE.Vector3();
    const posChunks: number[] = [], idxChunks: number[] = [];
    let vertOffset = 0;
    root.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible || !mesh.geometry || mesh === this.hoverOutlineMesh || mesh === this.hoverStencilMesh) return;
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (!mat || (!Array.isArray(mat) && mat.visible === false)) return;
      const posAttr = mesh.geometry.getAttribute('position');
      if (!posAttr || posAttr.count === 0) return;
      const sm = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? (mesh as THREE.SkinnedMesh) : null;
      relMat.multiplyMatrices(invRoot, mesh.matrixWorld);
      for (let i = 0; i < posAttr.count; i++) {
        if (sm) sm.getVertexPosition(i, vTmp); else vTmp.fromBufferAttribute(posAttr, i);
        vTmp.applyMatrix4(relMat); posChunks.push(vTmp.x, vTmp.y, vTmp.z);
      }
      const index = mesh.geometry.getIndex();
      for (let i = 0; i < (index ? index.count : posAttr.count); i++) idxChunks.push((index ? index.getX(i) : i) + vertOffset);
      vertOffset += posAttr.count;
    });
    const out = new THREE.BufferGeometry();
    if (vertOffset === 0) return out;
    const posArr = new Float32Array(posChunks), normArr = new Float32Array(posArr.length);
    const smoothSums = new Map<string, [number, number, number]>(), vertKeys = new Array<string>(vertOffset);
    for (let i = 0; i < vertOffset; i++) {
      const o = i * 3, k = `${Math.round(posArr[o] * 1000)},${Math.round(posArr[o + 1] * 1000)},${Math.round(posArr[o + 2] * 1000)}`;
      vertKeys[i] = k;
      if (!smoothSums.has(k)) smoothSums.set(k, [0, 0, 0]);
    }
    const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3(), ab = new THREE.Vector3(), ac = new THREE.Vector3(), fn = new THREE.Vector3();
    for (let i = 0; i + 2 < idxChunks.length; i += 3) {
      const ia = idxChunks[i], ib = idxChunks[i + 1], ic = idxChunks[i + 2];
      pA.set(posArr[ia * 3], posArr[ia * 3 + 1], posArr[ia * 3 + 2]);
      pB.set(posArr[ib * 3], posArr[ib * 3 + 1], posArr[ib * 3 + 2]);
      pC.set(posArr[ic * 3], posArr[ic * 3 + 1], posArr[ic * 3 + 2]);
      fn.crossVectors(ab.subVectors(pB, pA), ac.subVectors(pC, pA));
      if (fn.lengthSq() < 1e-12) continue;
      fn.normalize();
      for (const idx of [ia, ib, ic]) { const s = smoothSums.get(vertKeys[idx])!; s[0] += fn.x; s[1] += fn.y; s[2] += fn.z; }
    }
    for (let i = 0; i < vertOffset; i++) {
      const s = smoothSums.get(vertKeys[i])!, len = Math.hypot(s[0], s[1], s[2]), o = i * 3;
      if (len > 1e-5) { normArr[o] = s[0] / len; normArr[o + 1] = s[1] / len; normArr[o + 2] = s[2] / len; }
      else { normArr[o] = 0; normArr[o + 1] = 1; normArr[o + 2] = 0; }
    }
    out.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    out.setIndex(vertOffset > 65535 ? new THREE.Uint32BufferAttribute(idxChunks, 1) : new THREE.Uint16BufferAttribute(idxChunks, 1));
    out.computeBoundingSphere();
    return out;
  }
  private applyLiveObjectOutline(cacheKey: string | null, targetObj: THREE.Object3D): void {
    this.hoverOutlineReqId++;
    let geo = cacheKey ? this.hoverOutlineCache.get(cacheKey) : undefined;
    if (!geo) {
      geo = this.buildSmoothOutlineGeometry(targetObj);
      if (cacheKey) this.hoverOutlineCache.set(cacheKey, geo);
      else if (this.hoverOutlineMesh.geometry && !Array.from(this.hoverOutlineCache.values()).includes(this.hoverOutlineMesh.geometry)) this.hoverOutlineMesh.geometry.dispose();
    }
    if (this.hoverOutlineMesh.geometry !== geo) this.hoverOutlineMesh.geometry = this.hoverStencilMesh.geometry = geo;
    this.hoverOutlineFollowObj = targetObj;
    this.syncHoverOutlineTransform();
    this.hoverStencilMesh.visible = this.hoverOutlineMesh.visible = true;
  }
  private applyStaticAssetOutline(cacheKey: string, assetName: string, x: number, y: number, z: number, yaw: number, scale: number): void {
    const reqId = ++this.hoverOutlineReqId;
    this.hoverOutlineFollowObj = null;
    const showGeo = (geo: THREE.BufferGeometry) => {
      if (reqId !== this.hoverOutlineReqId) return;
      if (this.hoverOutlineMesh.geometry !== geo) this.hoverOutlineMesh.geometry = this.hoverStencilMesh.geometry = geo;
      for (const m of [this.hoverStencilMesh, this.hoverOutlineMesh]) {
        m.position.set(x, y, z); m.rotation.set(0, yaw, 0); m.scale.setScalar(scale); m.updateMatrixWorld(true); m.visible = true;
      }
    };
    const cached = this.hoverOutlineCache.get(cacheKey);
    if (cached) { showGeo(cached); return; }
    this.loadModelTemplate(assetName)
      .then((tpl) => {
        let geo = this.hoverOutlineCache.get(cacheKey);
        if (!geo) { geo = this.buildSmoothOutlineGeometry(tpl.scene); this.hoverOutlineCache.set(cacheKey, geo); }
        showGeo(geo);
      })
      .catch(() => { if (reqId === this.hoverOutlineReqId) this.hoverStencilMesh.visible = this.hoverOutlineMesh.visible = false; });
  }
  private syncHoverOutlineTransform(): void {
    const target = this.hoverOutlineFollowObj;
    if (!target || !target.visible) { if (target && !target.visible) this.hoverStencilMesh.visible = this.hoverOutlineMesh.visible = false; return; }
    target.updateMatrixWorld(true);
    target.matrixWorld.decompose(this.hoverOutlineMesh.position, this.hoverOutlineMesh.quaternion, this.hoverOutlineMesh.scale);
    this.hoverStencilMesh.position.copy(this.hoverOutlineMesh.position);
    this.hoverStencilMesh.quaternion.copy(this.hoverOutlineMesh.quaternion);
    this.hoverStencilMesh.scale.copy(this.hoverOutlineMesh.scale);
  }
  public getCombatOverlayGroup(): THREE.Group { return this.combatOverlayGroup; }
  public getHeroGroup(index: number): THREE.Group | undefined { return this.heroMeshes[index]; }
  public getPropEntry(instanceIndex: number): SpawnedProp | undefined { return this.spawnedProps.find((p) => p.index === instanceIndex); }
  private initWithWorld(worldData: WorldData, batchLimit: number, radius: number): void {
    this.worldData = worldData;
    const montSpawn = worldData.zones.overworld.poiAnchors?.montaillouSpawn, leader = gameStore.state.party[0];
    this.lastFocusX = leader?.gridX ?? montSpawn?.[0] ?? 168;
    this.lastFocusZ = leader?.gridZ ?? montSpawn?.[1] ?? 65;
    this.loadZone(gameStore.state.zone);
    this.rebuildPartyMiniatures();
    this.updateStreaming(this.lastFocusX, this.lastFocusZ, performance.now() + 500, batchLimit, radius);
  }
  public init(worldData: WorldData): void { this.initWithWorld(worldData, 64, 68); }
  public reloadWorld(worldData: WorldData): void { this.initWithWorld(worldData, 96, 80); }
  private disposeBatchedPools(): void {
    for (const pool of this.batchedPools.values()) { this.instancedPropsGroup.remove(pool.mesh); pool.mesh.dispose(); }
    this.batchedPools.clear();
  }
  private initBatchedPools(zoneKind: 'overworld' | 'dungeon' | 'interior'): void {
    this.disposeBatchedPools();
    const mats = getBatchedWorldMaterials();
    const caps: Record<typeof zoneKind, Array<[BatchPoolKey, THREE.Material, boolean, boolean, number, number, number]>> = {
      overworld: [
        ['matteShadow', mats.matte, true, true, 1536, 165000, 330000], ['matteNoShadow', mats.matte, false, true, 512, 48000, 96000],
        ['flock', mats.flock, true, true, 768, 65536, 180000], ['metal', mats.metal, false, true, 256, 32768, 65536],
        ['emissive', mats.emissive, false, false, 384, 24576, 49152], ['water', mats.water, false, true, 64, 16384, 32768],
      ],
      interior: [
        ['matteShadow', mats.matte, true, true, 32, 32768, 65536], ['matteNoShadow', mats.matte, false, true, 16, 8192, 16384],
        ['flock', mats.flock, false, true, 8, 4096, 8192], ['metal', mats.metal, false, true, 16, 16384, 32768],
        ['emissive', mats.emissive, false, false, 16, 8192, 16384], ['water', mats.water, false, true, 8, 4096, 8192],
      ],
      dungeon: [
        ['matteShadow', mats.matte, true, true, 320, 131072, 262144], ['matteNoShadow', mats.matte, false, true, 128, 32768, 65536],
        ['flock', mats.flock, true, true, 64, 16384, 32768], ['metal', mats.metal, false, true, 128, 32768, 65536],
        ['emissive', mats.emissive, false, false, 128, 24576, 49152], ['water', mats.water, false, true, 32, 8192, 16384],
      ],
    };
    for (const [key, material, castShadow, receiveShadow, capInstances, capVerts, capIndices] of caps[zoneKind]) {
      const bm = new THREE.BatchedMesh(capInstances, capVerts, capIndices, material);
      bm.castShadow = castShadow; bm.receiveShadow = receiveShadow;
      bm.perObjectFrustumCulled = bm.sortObjects = true;
      bm.frustumCulled = bm.visible = bm.matrixAutoUpdate = false;
      bm.updateMatrix();
      this.instancedPropsGroup.add(bm);
      this.batchedPools.set(key, { key, mesh: bm, geoIds: new Map(), capInstances, capVerts, capIndices, usedInstances: 0, usedVerts: 0, usedIndices: 0 });
    }
  }
  private getOrAddBatchedGeometry(pool: BatchedPool, subKey: string, geo: THREE.BufferGeometry): number {
    const existing = pool.geoIds.get(subKey);
    if (existing !== undefined) return existing;
    const vCount = geo.getAttribute('position').count, iCount = geo.getIndex()!.count;
    if (pool.usedVerts + vCount > pool.capVerts || pool.usedIndices + iCount > pool.capIndices) {
      pool.capVerts = Math.max(pool.capVerts * 2, pool.usedVerts + vCount + 16384);
      pool.capIndices = Math.max(pool.capIndices * 2, pool.usedIndices + iCount + 32768);
      pool.mesh.setGeometrySize(pool.capVerts, pool.capIndices);
    }
    const geoId = pool.mesh.addGeometry(geo);
    pool.usedVerts += vCount; pool.usedIndices += iCount; pool.geoIds.set(subKey, geoId);
    return geoId;
  }
  private addBatchedInstances(pool: BatchedPool, geoId: number, placements: StaticPlacement[], localMatrix: THREE.Matrix4): number[] {
    const count = placements.length;
    if (pool.usedInstances + count > pool.capInstances) {
      pool.capInstances = Math.max(pool.capInstances * 2, pool.usedInstances + count + 128);
      pool.mesh.setInstanceCount(pool.capInstances);
    }
    const ids = new Array<number>(count), dummy = this.batchDummy, finalMat = this.batchFinalMat;
    for (let i = 0; i < count; i++) {
      const p = placements[i];
      dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.yaw, 0); dummy.scale.setScalar(p.scale); dummy.updateMatrix();
      finalMat.multiplyMatrices(dummy.matrix, localMatrix);
      const id = pool.mesh.addInstance(geoId);
      pool.mesh.setMatrixAt(id, finalMat); pool.mesh.setVisibleAt(id, true);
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
    if (this.microFloraTimer) { window.clearTimeout(this.microFloraTimer); this.microFloraTimer = 0; }
    if (this.microFlora) { this.worldRoot.remove(this.microFlora.group); this.microFlora.dispose(); this.microFlora = null; }
    if (this.entityRingsInstanced) {
      this.worldRoot.remove(this.entityRingsInstanced);
      this.entityRingsInstanced.geometry.dispose(); (this.entityRingsInstanced.material as THREE.Material).dispose();
      this.entityRingsInstanced = null;
    }
    this.entityRingEntries = [];
    for (const tc of this.terrainChunks) { tc.highGeo?.dispose(); tc.lowGeo?.dispose(); }
    this.terrainChunks = [];
    if (this.terrainGroup) { this.worldRoot.remove(this.terrainGroup); this.terrainGroup = null; }
    this.terrainMeshes = [];
    this.terrainMaterial?.dispose(); this.terrainMaterial = null; this.setTerrainGridVisible = null;
    while (this.waterGroup.children.length > 0) { const m = this.waterGroup.children[0] as THREE.Mesh; m.geometry?.dispose(); this.waterGroup.remove(m); }
    this.waterMaterial?.dispose(); this.waterMaterial = null; this.waterUniforms = null;
    this.zoneLightsGroup.clear(); this.lightAnchors = []; this.activeLights = [];
    this.smokeGroup.clear(); this.smokeInstanced = null; this.smokePuffs = [];
    this.snowGroup.clear(); this.snowInstanced = null; this.snowMotes = [];
    this.pickupsGroup.clear(); this.pickupMeshes.clear();
    this.clearHoverHighlight(); this.combatOverlayGroup.clear();
    this.disposeBatchedPools(); this.disposeDistantTreeLods();
    this.instancedPropsGroup.clear(); this.instancedBuckets = []; this.buildingHitProxies = [];
    for (const wp of this.walkSurfaceProxies) { this.worldRoot.remove(wp); wp.geometry.dispose(); }
    this.walkSurfaceProxies = [];
    if (this.interiorFloorPickMesh) { this.worldRoot.remove(this.interiorFloorPickMesh); this.interiorFloorPickMesh.geometry.dispose(); this.interiorFloorPickMesh = null; }
    this.propsGroup.clear(); this.spawnedProps = []; this.lastHeroCoords = [];
    characterAnimator.clearByPrefix('ent_');
    if (isInt) {
      const floorPlane = new THREE.Mesh(new THREE.PlaneGeometry(10.0, 8.8).rotateX(-Math.PI / 2), this.hitProxyMat);
      floorPlane.layers.set(2); floorPlane.position.set(7.0, 0, 7.0); floorPlane.updateMatrixWorld(true);
      this.interiorFloorPickMesh = floorPlane; this.worldRoot.add(floorPlane); this.terrainMeshes = [floorPlane];
    } else {
      const built = buildTabletopTerrainChunks(zone, gameStore.state.settings.showGrid, this.lastFocusX, this.lastFocusZ);
      this.terrainGroup = built.group; this.terrainMeshes = built.terrainMeshes;
      this.terrainChunks = built.terrainChunks; this.terrainMaterial = built.material;
      this.setTerrainGridVisible = built.setGridVisible; this.worldRoot.add(this.terrainGroup);
      this.buildWalkSurfaceProxies(zone);
    }
    if (zone.id === 'overworld') {
      const zoneRef = zone;
      this.microFloraTimer = window.setTimeout(() => {
        this.microFloraTimer = 0;
        if (this.activeZone !== zoneRef) return;
        const flora = buildBatchedMicroFlora(zoneRef);
        flora.group.matrixAutoUpdate = false; flora.group.updateMatrix();
        this.microFlora = flora; this.worldRoot.add(flora.group);
        this.updateMicroFloraVisibility(this.lastFocusX, this.lastFocusZ);
      }, 180);
    }
    this.buildChunkedWater(zone);
    this.buildZoneLights(zone);
    this.buildChimneySmoke(zone);
    this.buildAlpineSnow(zone);
    this.buildInteractivePickups(zone);
    this.initBatchedPools(zone.id === 'overworld' ? 'overworld' : isInt ? 'interior' : 'dungeon');
    const bucketMap = new Map<string, InstancedPropBucket>(), QUAD = 32, usedEntityTiles = new Set<string>();
    const ringColors: Record<string, number> = { enemy: 0xef4444, npc: 0xf59e0b, hearth: 0x38bdf8, portal: 0xa855f7, chest: 0xfacc15 };
    const pendingRings: Array<{ x: number; y: number; z: number; scale: number; color: number; isPickup: boolean; entity?: SpawnedProp; pickupId?: string }> = [];
    for (const [pid, pEntry] of this.pickupMeshes.entries()) {
      const def = pEntry.def;
      pendingRings.push({ x: def.x, y: pEntry.baseY + (def.kind === 'book' ? -0.13 : 0.02), z: def.z, scale: 0.70, color: PICKUP_RING_COLORS[def.kind], isPickup: true, pickupId: pid });
    }
    zone.instances.forEach((inst, idx) => {
      if (inst.asset.startsWith('fantasy_')) return;
      if (zone.id === 'overworld' && inst.asset.startsWith('npc_') && inst.label && MOVED_INDOOR_NPC_LABELS.has(inst.label)) return;
      if (inst.asset.startsWith('enemy_') && gameStore.state.defeatedEnemyKeys.includes(`${zone.id}:${idx}`)) return;
      const kind = this.classifyInstance(inst), snappedY = computeSnappedY(zone, inst);
      if (kind === 'prop') {
        const bKey = `${inst.asset}|${zone.id === 'overworld' ? Math.floor(inst.x / QUAD) : 0}_${zone.id === 'overworld' ? Math.floor(inst.z / QUAD) : 0}`;
        let bucket = bucketMap.get(bKey);
        if (!bucket) {
          bucket = { key: bKey, asset: inst.asset, cx: 0, cz: 0, radius: 0, placements: [], loaded: false, loading: false, visible: false, batchedHandles: [], fallbackMeshes: [] };
          bucketMap.set(bKey, bucket);
        }
        bucket.placements.push({ x: inst.x, y: snappedY, z: inst.z, yaw: inst.yaw, scale: inst.scale || 1 });
        if (zone.id === 'overworld' && isEnterableBuildingAsset(inst.asset)) {
          const proxy = new THREE.Mesh(this.buildingHitGeo, this.hitProxyMat);
          proxy.layers.set(2); proxy.position.set(inst.x, snappedY, inst.z); proxy.rotation.y = inst.yaw || 0; proxy.scale.setScalar(inst.scale || 1);
          proxy.userData = { entityKind: 'portal', instanceIndex: idx, instance: inst, portalTargetZone: getInteriorIdForBuilding(idx) };
          proxy.updateMatrixWorld(true); this.instancedPropsGroup.add(proxy); this.buildingHitProxies.push(proxy);
        }
        return;
      }
      const isInteriorDoor = isInt && kind === 'portal' && inst.y < -5, isRampart = inst.asset === 'npc_city_guard' && (inst.label || '').includes('Rampart');
      let placedInst = inst;
      if ((kind === 'npc' || kind === 'enemy') && !isRampart) {
        let pt = findNearestWalkable(zone, Math.round(inst.x), Math.round(inst.z), 3);
        if (usedEntityTiles.has(`${pt.x},${pt.z}`)) {
          outer: for (let r = 1; r <= 2; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
            if (!usedEntityTiles.has(`${pt.x + dx},${pt.z + dz}`) && isTileWalkable(zone, pt.x + dx, pt.z + dz)) { pt = { x: pt.x + dx, z: pt.z + dz }; break outer; }
          }
        }
        usedEntityTiles.add(`${pt.x},${pt.z}`);
        if (pt.x !== inst.x || pt.z !== inst.z) placedInst = { ...inst, x: pt.x, z: pt.z };
      }
      const entityY = isInteriorDoor ? 0 : (kind === 'npc' || kind === 'enemy' || kind === 'wildlife') ? (isRampart ? snappedY : isInt ? 0 : getZoneHeight(zone, placedInst.x, placedInst.z)) : snappedY;
      const holder = new THREE.Group();
      holder.position.set(placedInst.x, isInteriorDoor ? 0 : entityY, placedInst.z);
      holder.rotation.y = placedInst.yaw;
      holder.userData = { entityKind: kind, instanceIndex: idx, instance: placedInst };
      const hitProxy = new THREE.Mesh(this.entityHitGeo, this.hitProxyMat);
      hitProxy.layers.set(2);
      hitProxy.userData = { entityKind: kind, instanceIndex: idx, instance: placedInst };
      if (kind === 'portal' || kind === 'hearth') hitProxy.scale.set(1.6, 1.4, 1.6);
      holder.add(hitProxy); this.propsGroup.add(holder);
      const spEntry: SpawnedProp = { index: idx, inst: placedInst, group: holder, hitProxy, baseY: entityY, loaded: isInteriorDoor, loading: false, kind };
      this.spawnedProps.push(spEntry);
      if (inst.label !== 'Collapsed Château Masonry' && kind !== 'npc' && kind !== 'enemy' && kind !== 'wildlife') {
        pendingRings.push({ x: inst.x, y: entityY + 0.035, z: inst.z, scale: isInteriorDoor ? 1.15 : 1.0, color: isInteriorDoor ? 0xf59e0b : ringColors[kind] ?? 0xfacc15, isPickup: false, entity: spEntry });
      }
    });
    if (pendingRings.length > 0) {
      const im = new THREE.InstancedMesh(
        new THREE.RingGeometry(0.46, 0.63, 20).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.68, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
        pendingRings.length
      );
      im.frustumCulled = im.matrixAutoUpdate = false; im.updateMatrix();
      const dummy = new THREE.Object3D(), col = new THREE.Color();
      for (let i = 0; i < pendingRings.length; i++) {
        const pr = pendingRings[i];
        dummy.position.set(pr.x, pr.y, pr.z); dummy.scale.setScalar(pr.scale); dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix); col.setHex(pr.color); im.setColorAt(i, col);
        this.entityRingEntries.push({ idx: i, ...pr });
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.worldRoot.add(im); this.entityRingsInstanced = im;
    }
    for (const b of bucketMap.values()) {
      let sx = 0, sz = 0, maxR = 4;
      for (const p of b.placements) { sx += p.x; sz += p.z; }
      b.cx = sx / b.placements.length; b.cz = sz / b.placements.length;
      for (const p of b.placements) maxR = Math.max(maxR, Math.hypot(p.x - b.cx, p.z - b.cz));
      b.radius = maxR + 6;
      this.instancedBuckets.push(b);
    }
    if (zone.id === 'overworld') this.buildDistantTreeLods();
    this.lastStreamCheck = 0;
  }
  private disposeDistantTreeLods(): void {
    for (const im of [this.distantConiferLod, this.distantBroadleafLod]) {
      if (!im) continue;
      this.distantTreeLodGroup.remove(im); im.geometry.dispose(); (im.material as THREE.Material).dispose();
    }
    this.distantConiferLod = this.distantBroadleafLod = null;
  }
  private buildDistantTreeLods(): void {
    const tr = (g: THREE.BufferGeometry, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => { if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz); g.translate(x, y, z); return g; };
    const coniferGeo = mergeColoredParts([
      { geo: tr(new THREE.CylinderGeometry(0.09, 0.16, 1.35, 5), 0, 0.67, 0), shade: [0.34, 0.28, 0.23] },
      { geo: tr(new THREE.ConeGeometry(0.88, 1.55, 6), 0, 1.8, 0), shade: [0.76, 0.79, 0.76] },
      { geo: tr(new THREE.ConeGeometry(0.66, 1.45, 6), 0, 2.75, 0), shade: [0.90, 0.92, 0.89] },
      { geo: tr(new THREE.ConeGeometry(0.42, 1.25, 6), 0, 3.65, 0), shade: [1.0, 1.0, 1.0] },
    ]);
    const broadleafGeo = mergeColoredParts([
      { geo: tr(new THREE.CylinderGeometry(0.12, 0.21, 1.65, 5), 0, 0.82, 0), shade: [0.34, 0.28, 0.22] },
      { geo: tr(new THREE.IcosahedronGeometry(1.06, 0), 0, 2.55, 0, 1.08, 0.84, 1.02), shade: [0.84, 0.86, 0.82] },
      { geo: tr(new THREE.IcosahedronGeometry(0.76, 0), 0.36, 3.05, -0.2), shade: [1.0, 1.0, 1.0] },
      { geo: tr(new THREE.IcosahedronGeometry(0.68, 0), -0.34, 2.85, 0.24), shade: [0.92, 0.94, 0.90] },
    ]);
    const conEntries: Array<{ mat: THREE.Matrix4; color: number }> = [], broEntries: Array<{ mat: THREE.Matrix4; color: number }> = [];
    const dummy = new THREE.Object3D();
    for (const bucket of this.instancedBuckets) {
      const spec = TREE_LOD_SPECS[bucket.asset];
      if (!spec) continue;
      bucket.lodRefs = [];
      for (const p of bucket.placements) {
        dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.yaw, 0); dummy.scale.set(p.scale * spec.sx, p.scale * spec.sy, p.scale * spec.sx); dummy.updateMatrix();
        const mCopy = dummy.matrix.clone(), list = spec.kind === 'conifer' ? conEntries : broEntries;
        bucket.lodRefs.push({ kind: spec.kind, idx: list.length, matrix: mCopy });
        list.push({ mat: mCopy, color: spec.color });
      }
    }
    const buildLodMesh = (geo: THREE.BufferGeometry, entries: Array<{ mat: THREE.Matrix4; color: number }>) => {
      if (entries.length === 0) { geo.dispose(); return null; }
      const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true }), entries.length);
      im.castShadow = im.frustumCulled = im.matrixAutoUpdate = false; im.receiveShadow = true; im.updateMatrix();
      const col = new THREE.Color();
      entries.forEach((e, i) => { im.setMatrixAt(i, e.mat); col.setHex(e.color); im.setColorAt(i, col); });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.distantTreeLodGroup.add(im);
      return im;
    };
    this.distantConiferLod = buildLodMesh(coniferGeo, conEntries);
    this.distantBroadleafLod = buildLodMesh(broadleafGeo, broEntries);
  }
  private setBucketLodVisible(bucket: InstancedPropBucket, showLod: boolean): void {
    if (!bucket.lodRefs?.length) return;
    let conDirty = false, broDirty = false;
    for (const r of bucket.lodRefs) {
      if (r.kind === 'conifer' && this.distantConiferLod) { this.distantConiferLod.setMatrixAt(r.idx, showLod ? r.matrix : this.zeroMatrix); conDirty = true; }
      else if (r.kind === 'broadleaf' && this.distantBroadleafLod) { this.distantBroadleafLod.setMatrixAt(r.idx, showLod ? r.matrix : this.zeroMatrix); broDirty = true; }
    }
    if (conDirty && this.distantConiferLod) this.distantConiferLod.instanceMatrix.needsUpdate = true;
    if (broDirty && this.distantBroadleafLod) this.distantBroadleafLod.instanceMatrix.needsUpdate = true;
  }
  private buildChunkedWater(zone: WorldZoneData): void {
    if (zone.id !== 'overworld' && zone.id !== 'dungeon_mines') return;
    const isMine = zone.id === 'dungeon_mines', waterY = isMine ? 0.06 : zone.waterLevel, uTime = { value: 0 };
    this.waterUniforms = { uTime };
    const wMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: {
        uTime, uNoiseTex: { value: getDetailTexture() },
        uDeepCol: { value: new THREE.Color(isMine ? 0x093c4f : 0x0f475e) },
        uShallowCol: { value: new THREE.Color(isMine ? 0x1aa8ad : 0x1f7688) },
        uFoamCol: { value: new THREE.Color(isMine ? 0x8ef5ff : 0xcdeaf2) },
        uAlpha: { value: isMine ? 0.86 : 0.82 },
      },
      vertexShader: `attribute vec2 aFlow; varying vec3 vWPos; varying vec2 vFlow;
        void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vWPos = wp.xyz; vFlow = aFlow; gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: `uniform float uTime, uAlpha; uniform sampler2D uNoiseTex; uniform vec3 uDeepCol, uShallowCol, uFoamCol; varying vec3 vWPos; varying vec2 vFlow;
        void main() {
          vec2 p = vWPos.xz * 0.095, fl = length(vFlow) > 0.01 ? normalize(vFlow) : vec2(1.0, 0.0), perp = vec2(-fl.y, fl.x);
          float t = uTime * 0.095;
          vec4 n1 = texture2D(uNoiseTex, p - fl * t + perp * sin(uTime * 0.65) * 0.012);
          vec4 n2 = texture2D(uNoiseTex, p * 1.65 - fl * (t * 1.42) + (n1.rg - 0.5) * 0.14);
          float body = clamp(n1.b * 0.55 + n2.r * 0.45, 0.0, 1.0);
          float foam = smoothstep(0.66, 0.84, n2.g * 0.65 + n1.b * 0.35) * 0.34;
          gl_FragColor = vec4(mix(mix(uDeepCol, uShallowCol, smoothstep(0.22, 0.78, body)), uFoamCol, clamp(foam, 0.0, 0.36)), uAlpha);
        }`,
    });
    this.waterMaterial = wMat;
    if (isMine) {
      const geo = new THREE.PlaneGeometry(19.2, 19.2).rotateX(-Math.PI / 2);
      const fl = new Float32Array(geo.getAttribute('position').count * 2);
      for (let i = 0; i < fl.length; i += 2) { fl[i] = 0; fl[i + 1] = 1; }
      geo.setAttribute('aFlow', new THREE.BufferAttribute(fl, 2));
      const m = new THREE.Mesh(geo, wMat); m.position.set(zone.width * 0.5, waterY, zone.depth * 0.5); m.matrixAutoUpdate = false; m.updateMatrix();
      this.waterGroup.add(m); return;
    }
    const W = zone.width, D = zone.depth, pos: number[] = [], flow: number[] = [], idxArr: number[] = [];
    const rivers = buildRiverSystem(this.worldData.seed || DEFAULT_WORLD_SEED, W, D);
    const pushV = (vx: number, vz: number) => {
      pos.push(vx, waterY, vz);
      const s = rivers.nearestSample(vx, vz).sample;
      flow.push(s.tx, s.tz);
    };
    let vBase = 0;
    for (let cz = 0; cz < D - 1; cz += 2) for (let cx = 0; cx < W - 1; cx += 2) {
      const xEnd = Math.min(W - 1, cx + 2), zEnd = Math.min(D - 1, cz + 2);
      let hasWater = false;
      for (let z = Math.max(0, cz - 1); z <= Math.min(D - 1, zEnd + 1) && !hasWater; z++) {
        for (let x = Math.max(0, cx - 1); x <= Math.min(W - 1, xEnd + 1); x++) {
          if (zone.tileType[z * W + x] === 8 || zone.height[z * W + x] < waterY + 0.04) { hasWater = true; break; }
        }
      }
      if (!hasWater) continue;
      pushV(cx, cz); pushV(xEnd, cz); pushV(cx, zEnd); pushV(xEnd, zEnd);
      idxArr.push(vBase, vBase + 2, vBase + 1, vBase + 1, vBase + 2, vBase + 3); vBase += 4;
    }
    if (vBase > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2));
      geo.setIndex(idxArr); geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, wMat); m.matrixAutoUpdate = false; m.updateMatrix(); this.waterGroup.add(m);
    }
  }
  public rebuildPartyMiniatures(): void {
    const gen = ++this.partyRebuildGen;
    characterAnimator.clearByPrefix('hero_');
    for (const vr of this.heroVisualRoots) if (vr) heroEquipmentVisuals.disposeHero(vr);
    this.partyGroup.clear();
    this.heroMeshes = []; this.heroVisualRoots = []; this.heroRings = []; this.lastHeroCoords = [];
    gameStore.state.party.forEach((hero, idx) => {
      const holder = new THREE.Group();
      const y = this.activeZone ? (isInteriorZone(this.activeZone.id) ? 0 : getZoneHeight(this.activeZone, hero.gridX, hero.gridZ)) : 7.5;
      holder.position.set(hero.gridX, y, hero.gridZ);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.42, 0.52, 24),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(hero.accentColor), side: THREE.DoubleSide, transparent: true, opacity: idx === gameStore.state.selectedHeroIndex ? 0.58 : 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
      );
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.025;
      holder.add(ring); this.heroRings.push(ring);
      this.partyGroup.add(holder); this.heroMeshes.push(holder); this.heroVisualRoots.push(null);
      this.lastHeroCoords.push({ x: hero.gridX, z: hero.gridZ });
      preloadCharacterAssets().then((bundle) => {
        if (gen !== this.partyRebuildGen) return;
        const liveHero = gameStore.state.party[idx] ?? hero;
        const actor = createCharacterActor(bundle, liveHero.modelAsset, liveHero, gameStore.state.temperedLevels);
        holder.add(actor.root); this.heroVisualRoots[idx] = actor.root;
        characterAnimator.registerActor(`hero_${idx}`, actor, { worldAnchor: holder, inCombat: gameStore.state.mode === 'combat' });
        const tl = gameStore.state.temperedLevels;
        const initSig = `${liveHero.classId}|w:${liveHero.weaponId}:${tl[liveHero.weaponId] ?? 0}|a:${liveHero.armorId}:${tl[liveHero.armorId] ?? 0}|rel:${liveHero.relicId ?? ''}|rng:${liveHero.ringId ?? ''}`;
        heroEquipmentVisuals.registerHeroActor(actor.root, actor, initSig);
        eventBus.emit('scene:shadowsDirty');
      });
    });
  }
  public syncHeroEquipment(heroIndex?: number): void {
    const party = gameStore.state.party;
    for (const idx of heroIndex !== undefined ? [heroIndex] : party.map((_, i) => i)) {
      const hero = party[idx], root = this.heroVisualRoots[idx];
      if (hero && root) heroEquipmentVisuals.syncHero(root, hero, gameStore.state.temperedLevels, () => eventBus.emit('scene:shadowsDirty'));
    }
  }
  public setHeroAnimLock(heroIndex: number, locked: boolean, finalX?: number, finalZ?: number): void {
    if (locked) this.heroAnimLocks.add(heroIndex);
    else {
      this.heroAnimLocks.delete(heroIndex);
      if (finalX !== undefined && finalZ !== undefined) this.lastHeroCoords[heroIndex] = { x: finalX, z: finalZ };
    }
  }
  public syncPartyPositions(timeSec: number): void {
    if (!this.activeZone) return;
    if (this.waterUniforms) this.waterUniforms.uTime.value = timeSec;
    for (const slot of this.activeLights) {
      if (slot.anchor?.flicker) slot.light.intensity = slot.anchor.baseIntensity * (0.92 + 0.08 * Math.sin(timeSec * 6.5 + slot.anchor.phase));
    }
    const nowMs = timeSec * 1000;
    if (nowMs - this.lastAmbientAnimMs >= 32) {
      this.lastAmbientAnimMs = nowMs;
      if (this.smokeInstanced && this.smokePuffs.length > 0) {
        const chimneys = this.activeZone.poiAnchors?.chimneys;
        const smokeVis = !chimneys?.length || chimneys.some(([x, , z]) => Math.hypot(this.lastFocusX - x, this.lastFocusZ - z) < 62);
        this.smokeGroup.visible = smokeVis;
        if (smokeVis) {
          this.animDummy.rotation.set(0, 0, 0);
          for (let i = 0; i < this.smokePuffs.length; i++) {
            const sp = this.smokePuffs[i], cyc = (timeSec * sp.speed + sp.phase) % 1;
            this.animDummy.position.set(sp.baseX + Math.sin(cyc * 3.2 + sp.phase) * 0.35 + cyc * 0.65, sp.baseY + cyc * 2.8, sp.baseZ - cyc * 0.35);
            this.animDummy.scale.setScalar(Math.max(0.01, (0.24 + cyc * 0.72) * Math.sin(cyc * Math.PI)));
            this.animDummy.updateMatrix(); this.smokeInstanced.setMatrixAt(i, this.animDummy.matrix);
          }
          this.smokeInstanced.instanceMatrix.needsUpdate = true;
        }
      }
      if (this.snowInstanced && this.snowMotes.length > 0 && gameStore.state.settings.snowFlurries) {
        const sZones = this.activeZone.poiAnchors?.snowZones;
        const nearSnow = !sZones || sZones.some(([sx, sz, rad]) => Math.hypot(this.lastFocusX - sx, this.lastFocusZ - sz) < rad + 48);
        this.snowGroup.visible = nearSnow;
        if (nearSnow) {
          this.animDummy.scale.setScalar(1); this.animDummy.rotation.set(0, 0, 0);
          for (let i = 0; i < this.snowMotes.length; i++) {
            const sm = this.snowMotes[i], cyc = (timeSec * sm.speed + sm.phase) % 1;
            this.animDummy.position.set(sm.baseX + Math.sin(timeSec * 1.1 + sm.phase * 6.28) * 1.4, sm.baseY + (1 - cyc) * 10.5, sm.baseZ + Math.cos(timeSec * 0.9 + sm.phase * 6.28) * 1.1);
            this.animDummy.updateMatrix(); this.snowInstanced.setMatrixAt(i, this.animDummy.matrix);
          }
          this.snowInstanced.instanceMatrix.needsUpdate = true;
        }
      }
      for (const entry of this.pickupMeshes.values()) {
        if (entry.group.visible && entry.def.kind === 'book' && entry.group.children[0]) {
          entry.group.children[0].position.y = Math.sin(timeSec * 2.2 + entry.def.x) * 0.045;
          entry.group.children[0].rotation.y = timeSec * 0.55;
        }
      }
    }
    if (this.hoverOutlineMesh.visible) {
      if (this.hoverOutlineFollowObj) this.syncHoverOutlineTransform();
      this.hoverOutlineMat.uniforms.uOpacity.value = 0.84 + Math.sin(timeSec * 5.2) * 0.14;
    }
    const party = gameStore.state.party, selIdx = gameStore.state.selectedHeroIndex, inCombat = gameStore.state.mode === 'combat';
    for (let idx = 0; idx < party.length; idx++) {
      const hero = party[idx], holder = this.heroMeshes[idx];
      if (!holder) continue;
      if (!this.heroAnimLocks.has(idx)) {
        const last = this.lastHeroCoords[idx];
        if (!last || Math.abs(last.x - hero.gridX) > 0.005 || Math.abs(last.z - hero.gridZ) > 0.005) {
          holder.position.set(hero.gridX, isInteriorZone(this.activeZone.id) ? 0 : getZoneHeight(this.activeZone, hero.gridX, hero.gridZ), hero.gridZ);
          this.lastHeroCoords[idx] = { x: hero.gridX, z: hero.gridZ };
          eventBus.emit('scene:shadowsDirty');
        }
      }
      const ring = this.heroRings[idx];
      if (ring) {
        ring.visible = idx === selIdx || inCombat;
        (ring.material as THREE.MeshBasicMaterial).opacity = idx === selIdx ? 0.52 + Math.sin(timeSec * 3.8) * 0.14 : 0.24;
      }
    }
  }
  public hideCollectedPickup(pickupId: string): void { const e = this.pickupMeshes.get(pickupId); if (e) e.group.visible = false; }
  public hideDefeatedEnemy(instanceIndex: number): void { const e = this.spawnedProps.find((p) => p.index === instanceIndex); if (e) e.group.visible = false; }
  public forceStreamNow(focusX: number, focusZ: number): void { this.lastStreamCheck = 0; this.updateStreaming(focusX, focusZ, performance.now() + 500, 160); }
  public updateStreaming(focusX: number, focusZ: number, nowMs: number, batchLimit = 28, radiusOverride?: number, camDist = 24): void {
    if (nowMs - this.lastStreamCheck < 160) return;
    this.lastStreamCheck = nowMs; this.lastFocusX = focusX; this.lastFocusZ = focusZ;
    const perfMode = gameStore.state.settings.graphicsQuality === 'performance';
    const isPartySelect = gameStore.state.mode === 'party_select', zoomBoost = Math.max(0, (camDist - 24) * 0.85);
    const loadRadius = radiusOverride ?? (this.activeZone.id === 'overworld' ? (isPartySelect ? 54 : (perfMode ? 88 : 112) + zoomBoost) : 48);
    const hideRadius = this.activeZone.id === 'overworld' ? (perfMode ? 104 : 132) + zoomBoost : 56;
    let queued = 0;
    this.updateActiveLightPool(focusX, focusZ);
    this.updateMicroFloraVisibility(focusX, focusZ, zoomBoost);
    if (this.activeZone.id === 'overworld') {
      for (const tc of this.terrainChunks) {
        const useLow = Math.hypot(tc.cx - focusX, tc.cz - focusZ) > 84 + zoomBoost * 0.5;
        if (useLow === tc.isLow) continue;
        tc.isLow = useLow;
        if (useLow) { tc.ensureLow(); if (tc.lowGeo) tc.mesh.geometry = tc.lowGeo; }
        else { tc.ensureHigh(); if (tc.highGeo) tc.mesh.geometry = tc.highGeo; }
      }
    }
    const entLoad = this.activeZone.id === 'overworld' && !radiusOverride ? (isPartySelect ? 44 : (perfMode ? 52 : 68) + zoomBoost * 0.7) : loadRadius;
    const entHide = this.activeZone.id === 'overworld' && !radiusOverride ? (perfMode ? 64 : 84) + zoomBoost * 0.7 : hideRadius;
    for (const entry of this.spawnedProps) {
      if ((entry.inst.asset === 'kit_cliff_crypt_grate' && !gameStore.isCryptUnlocked())
        || (entry.inst.label === 'Collapsed Château Masonry' && gameStore.isCryptUnlocked())
        || (entry.kind === 'enemy' && gameStore.state.defeatedEnemyKeys.includes(`${this.activeZone.id}:${entry.index}`))) {
        entry.group.visible = false; continue;
      }
      const d = Math.hypot(entry.inst.x - focusX, entry.inst.z - focusZ);
      if (d <= entLoad) {
        entry.group.visible = true;
        if (!entry.loaded && !entry.loading && queued < batchLimit) {
          entry.loading = true; queued++;
          if (entry.kind === 'npc' || entry.kind === 'enemy' || entry.kind === 'wildlife') {
            const zoneRefEnt = this.activeZone;
            preloadCharacterAssets().then((bundle) => {
              if (this.activeZone !== zoneRefEnt) { entry.loading = false; return; }
              const actor = createCharacterActor(bundle, entry.inst.asset), s = entry.inst.scale || 1;
              if (Math.abs(s - 1) > 0.01) actor.root.scale.multiplyScalar(s);
              entry.group.add(actor.root); entry.loaded = true; entry.loading = false;
              const inCombat = gameStore.state.mode === 'combat' && Boolean(gameStore.state.combat?.units.some((u) => !u.isHero && u.worldInstanceIndex === entry.index));
              characterAnimator.registerActor(`ent_${entry.index}`, actor, { worldAnchor: entry.group, inCombat });
              eventBus.emit('scene:shadowsDirty');
            }).catch(() => { entry.loading = false; });
          } else {
            this.loadModelClone(entry.inst.asset).then((clone) => {
              clone.scale.setScalar(entry.inst.scale || 1); entry.group.add(clone); entry.loaded = true; entry.loading = false;
              eventBus.emit('scene:shadowsDirty');
            }).catch(() => { entry.loading = false; });
          }
        }
      } else if (d > entHide) entry.group.visible = false;
    }
    for (const entry of this.pickupMeshes.values()) {
      const key = `${this.activeZone.id}:${entry.def.id}`;
      if (entry.def.kind !== 'bounty' && entry.def.kind !== 'brazier' && gameStore.state.collectedPickupKeys.includes(key)) { entry.group.visible = false; continue; }
      entry.group.visible = Math.hypot(entry.def.x - focusX, entry.def.z - focusZ) <= hideRadius;
    }
    if (this.entityRingsInstanced && this.entityRingEntries.length > 0) {
      const dummy = this.batchDummy, col = new THREE.Color();
      dummy.rotation.set(0, 0, 0);
      let visCount = 0;
      for (const re of this.entityRingEntries) {
        let vis = false, rx = re.x, ry = re.y, rz = re.z;
        if (re.isPickup && re.pickupId) vis = Boolean(this.pickupMeshes.get(re.pickupId)?.group.visible);
        else if (re.entity) { vis = re.entity.group.visible; rx = re.entity.group.position.x; ry = re.entity.group.position.y + 0.025; rz = re.entity.group.position.z; }
        if (vis) {
          dummy.position.set(rx, ry, rz); dummy.scale.setScalar(re.scale); dummy.updateMatrix();
          this.entityRingsInstanced.setMatrixAt(visCount, dummy.matrix); col.setHex(re.color); this.entityRingsInstanced.setColorAt(visCount++, col);
        }
      }
      this.entityRingsInstanced.count = visCount; this.entityRingsInstanced.visible = visCount > 0;
      this.entityRingsInstanced.instanceMatrix.needsUpdate = true;
      if (this.entityRingsInstanced.instanceColor) this.entityRingsInstanced.instanceColor.needsUpdate = true;
    }
    const activeZoneRef = this.activeZone, pendingBuckets: Array<{ bucket: InstancedPropBucket; dist: number }> = [];
    for (const bucket of this.instancedBuckets) {
      let bLoad = loadRadius, bHide = hideRadius;
      if (this.activeZone.id === 'overworld' && !isPartySelect && !radiusOverride) {
        const a = bucket.asset;
        if (a.startsWith('prop_') || a.startsWith('foliage_') || a.startsWith('kit_wheat') || a.startsWith('kit_stepping') || a === 'npc_sheep_flock') { bLoad = (perfMode ? 50 : 66) + zoomBoost * 0.7; bHide = bLoad + 14; }
        else if (TREE_LOD_SPECS[a] || a.startsWith('rock_') || a === 'terrain_boulder_outcrop') { bLoad = (perfMode ? 68 : 88) + zoomBoost; bHide = bLoad + 18; }
      }
      const distToEdge = Math.max(0, Math.hypot(bucket.cx - focusX, bucket.cz - focusZ) - bucket.radius);
      if (distToEdge <= bLoad) {
        if (bucket.loaded) {
          if (!bucket.visible) {
            bucket.visible = true;
            for (const h of bucket.batchedHandles) for (const id of h.instIds) h.pool.mesh.setVisibleAt(id, true);
            for (const im of bucket.fallbackMeshes) im.visible = true;
            this.setBucketLodVisible(bucket, false);
          }
        } else if (!bucket.loading) pendingBuckets.push({ bucket, dist: distToEdge });
      } else if (distToEdge > bHide && bucket.loaded && bucket.visible) {
        bucket.visible = false;
        for (const h of bucket.batchedHandles) for (const id of h.instIds) h.pool.mesh.setVisibleAt(id, false);
        for (const im of bucket.fallbackMeshes) im.visible = false;
        this.setBucketLodVisible(bucket, true);
      }
    }
    pendingBuckets.sort((a, b) => a.dist - b.dist);
    for (const { bucket } of pendingBuckets) {
      if (queued >= batchLimit) break;
      bucket.loading = true; queued++;
      this.loadAssetSubmeshes(bucket.asset).then((submeshes) => {
        if (this.activeZone !== activeZoneRef) return;
        const castShadow = shouldAssetCastShadow(bucket.asset);
        const handles: Array<{ pool: BatchedPool; instIds: number[] }> = [], fallbacks: THREE.InstancedMesh[] = [];
        for (const sub of submeshes) {
          if (sub.bucket !== 'special' && sub.batchedGeo) {
            const poolKey: BatchPoolKey = sub.bucket === 'matte' ? (castShadow && sub.castShadow ? 'matteShadow' : 'matteNoShadow') : sub.bucket;
            const pool = this.batchedPools.get(poolKey);
            if (pool) {
              handles.push({ pool, instIds: this.addBatchedInstances(pool, this.getOrAddBatchedGeometry(pool, sub.subKey, sub.batchedGeo), bucket.placements, sub.localMatrix) });
              continue;
            }
          }
          const im = new THREE.InstancedMesh(sub.geometry, sub.material, bucket.placements.length);
          im.castShadow = castShadow && sub.castShadow; im.receiveShadow = im.frustumCulled = true; im.matrixAutoUpdate = false;
          bucket.placements.forEach((p, i) => {
            this.batchDummy.position.set(p.x, p.y, p.z); this.batchDummy.rotation.set(0, p.yaw, 0); this.batchDummy.scale.setScalar(p.scale); this.batchDummy.updateMatrix();
            im.setMatrixAt(i, this.batchFinalMat.multiplyMatrices(this.batchDummy.matrix, sub.localMatrix));
          });
          im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.updateMatrix();
          this.instancedPropsGroup.add(im); fallbacks.push(im);
        }
        bucket.batchedHandles = handles; bucket.fallbackMeshes = fallbacks; bucket.loaded = bucket.visible = true; bucket.loading = false;
        this.setBucketLodVisible(bucket, false);
        eventBus.emit('scene:shadowsDirty');
      }).catch(() => { bucket.loading = false; });
    }
  }
  public pickAtNDC(ndcX: number, ndcY: number, camera: THREE.Camera): PickedWorldEntity | null {
    this.pickNdc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pickNdc, camera);
    this.pickProxyBuf.length = 0;
    for (const p of this.pickupMeshes.values()) if (p.group.visible) this.pickProxyBuf.push(p.hitProxy);
    if (this.pickProxyBuf.length > 0) {
      const hits = this.raycaster.intersectObjects(this.pickProxyBuf, false);
      const def = hits[0]?.object.userData?.pickupDef as WorldPickupDef | undefined;
      if (def) return { kind: 'pickup', point: hits[0].point, pickup: def };
    }
    this.pickProxyBuf.length = 0;
    for (const p of this.spawnedProps) if (p.kind !== 'prop' && p.kind !== 'wildlife' && p.group.visible) this.pickProxyBuf.push(p.hitProxy);
    if (this.pickProxyBuf.length > 0) {
      const hit = this.raycaster.intersectObjects(this.pickProxyBuf, false)[0];
      if (hit?.object.userData?.entityKind) {
        const ud = hit.object.userData, inst = ud.instance as WorldInstance;
        return { kind: ud.entityKind, point: hit.point, instanceIndex: ud.instanceIndex, instance: inst, hearthNumber: this.extractHearthNumber(inst), portalTargetZone: this.extractPortalZone(inst) };
      }
    }
    const cx = camera.position.x, cz = camera.position.z;
    if (this.buildingHitProxies.length > 0) {
      this.pickProxyBuf.length = 0;
      for (const bp of this.buildingHitProxies) if (Math.hypot(bp.position.x - cx, bp.position.z - cz) <= 55) this.pickProxyBuf.push(bp);
      const hit = this.pickProxyBuf.length ? this.raycaster.intersectObjects(this.pickProxyBuf, false)[0] : undefined;
      if (hit?.object.userData?.portalTargetZone) {
        const ud = hit.object.userData;
        return { kind: 'portal', point: hit.point, instanceIndex: ud.instanceIndex, instance: ud.instance, portalTargetZone: ud.portalTargetZone };
      }
    }
    if (this.terrainMeshes.length > 0 || this.walkSurfaceProxies.length > 0) {
      this.terrainPickBuf.length = 0;
      for (const m of this.terrainMeshes) { const bs = m.geometry.boundingSphere; if (!bs || Math.hypot(bs.center.x - cx, bs.center.z - cz) <= 105 + bs.radius) this.terrainPickBuf.push(m); }
      for (const wp of this.walkSurfaceProxies) if (Math.hypot(wp.position.x - cx, wp.position.z - cz) <= 110) this.terrainPickBuf.push(wp);
      const hit = this.raycaster.intersectObjects(this.terrainPickBuf, false)[0];
      if (hit) return { kind: 'ground', point: hit.point };
    }
    return null;
  }
  public findRegionForPoint(x: number, z: number): WorldRegionData {
    const zoneRegions = this.worldData.regions.filter((r) => r.zone === this.activeZone.id);
    if (zoneRegions.length === 1) return zoneRegions[0];
    let best = zoneRegions[0] ?? this.worldData.regions[0], bestD = Infinity;
    for (const r of zoneRegions) { const d = Math.hypot(r.cam.x - x, r.cam.z - z); if (d < bestD) { bestD = d; best = r; } }
    return best;
  }
  public findNearbyEnemies(centerX: number, centerZ: number, radius: number): number[] {
    const res: number[] = [];
    for (const e of this.spawnedProps) {
      if (e.kind === 'enemy' && e.group.visible && !gameStore.state.defeatedEnemyKeys.includes(`${this.activeZone.id}:${e.index}`) && Math.hypot(e.inst.x - centerX, e.inst.z - centerZ) <= radius) res.push(e.index);
    }
    return res;
  }
  private classifyInstance(inst: WorldInstance): SpawnedProp['kind'] {
    if (inst.asset === 'npc_sheep_flock') return 'wildlife';
    if (inst.asset.startsWith('npc_')) return 'npc';
    if (inst.asset.startsWith('enemy_')) return 'enemy';
    if (inst.asset === 'terrain_hearth_stone') return 'hearth';
    if (inst.asset === 'terrain_loot_chest') return 'chest';
    const lbl = (inst.label || '').toLowerCase();
    if (inst.asset === 'terrain_mine_entrance' || inst.asset === 'kit_cliff_crypt_grate' || inst.asset === 'dng_crypt_south_gate_wall'
      || inst.label === 'Collapsed Château Masonry' || (inst.asset === 'terrain_chateau_ruin' && lbl.includes('crypt'))
      || lbl.includes('dungeon portal') || lbl.includes('exit')) return 'portal';
    return 'prop';
  }
  private extractHearthNumber(inst: WorldInstance): number | undefined {
    const m = (inst.label || '').match(/#(\d+)/);
    return m ? Number(m[1]) : this.activeZone?.id === 'dungeon_mines' ? 5 : this.activeZone?.id === 'dungeon_crypt' ? 99 : undefined;
  }
  private extractPortalZone(inst: WorldInstance): ZoneId | undefined {
    if (this.activeZone.id !== 'overworld') return 'overworld';
    const lbl = (inst.label || '').toLowerCase();
    if (inst.asset === 'terrain_mine_entrance' || lbl.includes('mine')) return 'dungeon_mines';
    if (inst.asset === 'kit_cliff_crypt_grate' || inst.label === 'Collapsed Château Masonry' || lbl.includes('crypt')) return 'dungeon_crypt';
    return undefined;
  }
  private loadModelTemplate(assetName: string): Promise<CachedModelTemplate> {
    let p = this.modelCache.get(assetName);
    if (!p) {
      p = new Promise<CachedModelTemplate>((resolve, reject) => {
        this.loader.load(`./models/${assetName}.glb`, (gltf) => {
          gltf.scene.updateMatrixWorld(true);
          this.fixGlbGeometryDefects(gltf.scene, assetName);
          enhanceModelMaterials(gltf.scene, assetName);
          resolve({ scene: gltf.scene, animations: gltf.animations ?? [] });
        }, undefined, reject);
      });
      this.modelCache.set(assetName, p);
    }
    return p;
  }
  public loadModelClone(assetName: string): Promise<THREE.Group> { return this.loadModelTemplate(assetName).then((t) => t.scene.clone(true)); }
  public spawnCharacterActor(assetName: string): Promise<CharacterActorHandle> { return preloadCharacterAssets().then((b) => createCharacterActor(b, assetName)); }
  private fixGlbGeometryDefects(root: THREE.Object3D, assetName: string): void {
    if (assetName === 'tree_windswept_crag_pine' || assetName === 'tree_snow_dusted_spruce') {
      const bands = [0, 1, 2, 3, 4].map(() => ({ sx: 0, sz: 0, n: 0 }));
      let crownTopY = 0;
      const barkMeshes: THREE.Mesh[] = [];
      root.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh || !m.geometry) return;
        const pa = m.geometry.getAttribute('position'), ca = m.geometry.getAttribute('color'); if (!pa) return;
        const mName = (!Array.isArray(m.material) && m.material?.name || '').toLowerCase();
        const isFlock = mName.includes('flock');
        let hasBark = false;
        for (let i = 0; i < pa.count; i++) {
          const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
          const r = ca ? ca.getX(i) : 0, g = ca ? ca.getY(i) : 1;
          if (isFlock || g > r * 1.08) {
            if (y > crownTopY) crownTopY = y;
            const bi = Math.max(0, Math.min(4, Math.floor((y - 0.6) / 0.95)));
            bands[bi].sx += x; bands[bi].sz += z; bands[bi].n++;
          } else hasBark = true;
        }
        if (hasBark) barkMeshes.push(m);
      });
      const spine = bands.map((b, i) => (b.n ? [b.sx / b.n, b.sz / b.n] : i > 0 && bands[i - 1].n ? [bands[i - 1].sx / bands[i - 1].n, bands[i - 1].sz / bands[i - 1].n] : [0, 0]));
      for (const m of barkMeshes) {
        const pa = m.geometry.getAttribute('position'), ca = m.geometry.getAttribute('color');
        const trBands = [0, 1, 2, 3, 4].map(() => ({ sx: 0, sz: 0, n: 0 }));
        for (let i = 0; i < pa.count; i++) {
          if (ca && ca.getY(i) > ca.getX(i) * 1.08) continue;
          const bi = Math.max(0, Math.min(4, Math.floor((pa.getY(i) - 0.6) / 0.95)));
          trBands[bi].sx += pa.getX(i); trBands[bi].sz += pa.getZ(i); trBands[bi].n++;
        }
        for (let i = 0; i < pa.count; i++) {
          if (ca && ca.getY(i) > ca.getX(i) * 1.08) continue;
          const y = pa.getY(i); if (y < 0.55) continue;
          const bf = Math.max(0, Math.min(3.999, (y - 0.6) / 0.95)), b0 = Math.floor(bf), b1 = Math.min(4, b0 + 1), fr = bf - b0;
          const tx = trBands[b0].n ? trBands[b0].sx / trBands[b0].n : 0, tz = trBands[b0].n ? trBands[b0].sz / trBands[b0].n : 0;
          const lx = spine[b0][0] * (1 - fr) + spine[b1][0] * fr, lz = spine[b0][1] * (1 - fr) + spine[b1][1] * fr;
          const t = Math.min(1, (y - 0.55) / 1.25), blend = t * t * (3 - 2 * t);
          let nx = pa.getX(i) + (lx - tx) * blend, nz = pa.getZ(i) + (lz - tz) * blend, ny = y;
          if (crownTopY > 1.5 && ny > crownTopY - 0.25) ny = crownTopY - 0.25;
          pa.setXYZ(i, nx, ny, nz);
        }
        pa.needsUpdate = true; m.geometry.computeBoundingBox(); m.geometry.computeBoundingSphere();
      }
      return;
    }
    if (assetName === 'prop_campfire_traveler') {
      root.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh || !m.geometry) return;
        const mName = (!Array.isArray(m.material) && m.material?.name || '').toLowerCase();
        if (mName.includes('emissive') || mName.includes('metal')) return;
        if (m.geometry.index) m.geometry = m.geometry.toNonIndexed();
        const pa = m.geometry.getAttribute('position'), ca = m.geometry.getAttribute('color'); if (!pa) return;
        for (let i = 0; i + 2 < pa.count; i += 3) {
          const y0 = pa.getY(i), y1 = pa.getY(i + 1), y2 = pa.getY(i + 2);
          if (Math.max(y0, y1, y2) <= 0.012 && Math.min(y0, y1, y2) >= -0.015) {
            const cHash = ca ? Math.round(ca.getX(i) * 40) + Math.round(ca.getY(i) * 40) : 0;
            const lift = 0.008 + (cHash % 3) * 0.004;
            for (let k = 0; k < 3; k++) {
              const x = pa.getX(i + k), z = pa.getZ(i + k), r = Math.hypot(x, z);
              pa.setY(i + k, r > 0.72 ? -0.028 : lift);
            }
          } else if (Math.min(y0, y1, y2) > 0.56 && Math.max(y0, y1, y2) < 0.605 && ca && ca.getX(i) > 0.105) {
            for (let k = 0; k < 3; k++) pa.setY(i + k, pa.getY(i + k) + 0.007);
          }
        }
        pa.needsUpdate = true; m.geometry.computeBoundingSphere();
      });
      return;
    }
    if (!assetName.startsWith('int_') && !assetName.startsWith('dng_')) return;
    // Deconflict coplanar different-color floor, wall, beam & trim patches inside house/dungeon GLBs (0 z-fighting!)
    root.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh || !m.geometry) return;
      const mName = (!Array.isArray(m.material) && m.material?.name || '').toLowerCase();
      if (mName.includes('emissive') || mName.includes('metal') || mName.includes('water')) return;
      if (m.geometry.index) m.geometry = m.geometry.toNonIndexed();
      const pa = m.geometry.getAttribute('position'), ca = m.geometry.getAttribute('color'); if (!pa || !ca) return;
      interface Patch {
        nx: number; ny: number; nz: number; d: number; cKey: string; area: number;
        minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number;
        tris: number[]; layer: number;
      }
      const byNorm = new Map<string, Map<string, Patch>>();
      for (let i = 0; i + 2 < pa.count; i += 3) {
        const x0 = pa.getX(i), y0 = pa.getY(i), z0 = pa.getZ(i);
        const x1 = pa.getX(i + 1), y1 = pa.getY(i + 1), z1 = pa.getZ(i + 1);
        const x2 = pa.getX(i + 2), y2 = pa.getY(i + 2), z2 = pa.getZ(i + 2);
        const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0, vx = x2 - x0, vy = y2 - y0, vz = z2 - z0;
        const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx, len = Math.hypot(cx, cy, cz);
        if (len < 1e-6) continue;
        const nx = cx / len, ny = cy / len, nz = cz / len, d = nx * x0 + ny * y0 + nz * z0, area = 0.5 * len;
        const nKey = `${Math.round(nx * 8)},${Math.round(ny * 8)},${Math.round(nz * 8)}`;
        const cKey = `${Math.round(ca.getX(i) * 14)},${Math.round(ca.getY(i) * 14)},${Math.round(ca.getZ(i) * 14)}`;
        const pKey = `${Math.round(d * 130)}|${cKey}`;
        let group = byNorm.get(nKey); if (!group) { group = new Map(); byNorm.set(nKey, group); }
        let p = group.get(pKey);
        if (!p) {
          p = { nx, ny, nz, d, cKey, area: 0, minX: 1e9, maxX: -1e9, minY: 1e9, maxY: -1e9, minZ: 1e9, maxZ: -1e9, tris: [], layer: 0 };
          group.set(pKey, p);
        }
        p.area += area; p.tris.push(i);
        p.minX = Math.min(p.minX, x0, x1, x2); p.maxX = Math.max(p.maxX, x0, x1, x2);
        p.minY = Math.min(p.minY, y0, y1, y2); p.maxY = Math.max(p.maxY, y0, y1, y2);
        p.minZ = Math.min(p.minZ, z0, z1, z2); p.maxZ = Math.max(p.maxZ, z0, z1, z2);
      }
      let dirty = false;
      for (const group of byNorm.values()) {
        const list = Array.from(group.values()).sort((a, b) => b.area - a.area);
        for (const p of list) {
          if (p.ny > 0.92 && Math.abs(p.d) < 0.008 && p.maxX - p.minX > 6.0 && p.maxZ - p.minZ > 5.0) {
            for (const t of p.tris) for (let k = 0; k < 3; k++) pa.setY(t + k, pa.getY(t + k) - 0.015);
            p.d -= 0.015; dirty = true;
          }
        }
        for (let b = 0; b < list.length; b++) {
          const B = list[b]; let maxL = -1;
          for (let a = 0; a < b; a++) {
            const A = list[a];
            if (A.cKey === B.cKey || Math.abs(A.d - B.d) > 0.0075) continue;
            const ox = Math.min(A.maxX, B.maxX) - Math.max(A.minX, B.minX);
            const oy = Math.min(A.maxY, B.maxY) - Math.max(A.minY, B.minY);
            const oz = Math.min(A.maxZ, B.maxZ) - Math.max(A.minZ, B.minZ);
            const posCnt = (ox > 0.015 ? 1 : 0) + (oy > 0.015 ? 1 : 0) + (oz > 0.015 ? 1 : 0);
            if (posCnt >= 2 && ox > -0.008 && oy > -0.008 && oz > -0.008) maxL = Math.max(maxL, A.layer);
          }
          if (maxL >= 0) {
            B.layer = Math.min(4, maxL + 1);
            const off = 0.0075 * B.layer;
            for (const t of B.tris) for (let k = 0; k < 3; k++) {
              pa.setXYZ(t + k, pa.getX(t + k) + B.nx * off, pa.getY(t + k) + B.ny * off, pa.getZ(t + k) + B.nz * off);
            }
            dirty = true;
          }
        }
      }
      if (dirty) { pa.needsUpdate = true; m.geometry.computeBoundingSphere(); }
    });
  }
  private buildWalkSurfaceProxies(zone: WorldZoneData): void {
    for (const ws of getZonePhysics(zone).walkSurfaces) {
      const geo = this.createWalkSurfaceProxyGeometry(ws);
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, this.hitProxyMat);
      mesh.layers.set(2);
      mesh.position.set(ws.x, ws.y, ws.z); mesh.rotation.y = ws.yaw; mesh.updateMatrixWorld(true);
      this.worldRoot.add(mesh); this.walkSurfaceProxies.push(mesh);
    }
  }
  private createWalkSurfaceProxyGeometry(ws: WalkSurfaceInstance): THREE.BufferGeometry | null {
    const spec = ws.spec, sc = ws.scale, x0 = spec.x0 * sc, x1 = spec.x1 * sc, z0 = spec.z0 * sc, z1 = spec.z1 * sc;
    const pos: number[] = [], idx: number[] = [];
    if (spec.type === 'arch_bridge') {
      const segs = 8, halfLen = Math.max(0.1, (x1 - x0) * 0.5), midX = (x0 + x1) * 0.5;
      for (let i = 0; i <= segs; i++) {
        const lx = x0 + (x1 - x0) * (i / segs), u = Math.min(1, Math.abs(lx - midX) / Math.max(0.1, halfLen * 0.96));
        const ly = (spec.endY + (spec.crownY - spec.endY) * (1 - u * u)) * sc + 0.04;
        pos.push(lx, ly, z0, lx, ly, z1);
        if (i < segs) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
      }
    } else if (spec.type === 'stair_ramp') {
      const lo = spec.lowPos * sc, hi = spec.highPos * sc;
      const yAt = (v: number) => (spec.yLow + (spec.yHigh - spec.yLow) * Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1e-5)))) * sc + 0.04;
      if (spec.axis === 'z') pos.push(x0, yAt(z0), z0, x1, yAt(z0), z0, x0, yAt(z1), z1, x1, yAt(z1), z1);
      else pos.push(x0, yAt(x0), z0, x1, yAt(x1), z0, x0, yAt(x0), z1, x1, yAt(x1), z1);
      idx.push(0, 2, 1, 1, 2, 3);
    } else {
      const ly = spec.deckY * sc + 0.04;
      pos.push(x0, ly, z0, x1, ly, z0, x0, ly, z1, x1, ly, z1);
      idx.push(0, 2, 1, 1, 2, 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeBoundingSphere();
    return geo;
  }
  private loadAssetSubmeshes(assetName: string): Promise<ExtractedSubmesh[]> {
    let p = this.submeshCache.get(assetName);
    if (!p) {
      p = this.loadModelTemplate(assetName).then(({ scene: root }) => {
        root.updateMatrixWorld(true);
        const list: ExtractedSubmesh[] = [];
        let subIdx = 0;
        root.traverse((child) => {
          const m = child as THREE.Mesh;
          if (!m.isMesh || !m.geometry) return;
          const bucket = classifyMaterialBucket(m.material);
          list.push({ subKey: `${assetName}#${subIdx++}`, geometry: m.geometry, batchedGeo: bucket !== 'special' ? normalizeGeometryForBatch(m.geometry) : null, material: m.material, bucket, localMatrix: m.matrixWorld.clone(), castShadow: m.castShadow, receiveShadow: m.receiveShadow });
        });
        return list;
      });
      this.submeshCache.set(assetName, p);
    }
    return p;
  }
  private buildAlpineSnow(zone: WorldZoneData): void {
    this.snowGroup.visible = gameStore.state.settings.snowFlurries;
    if (zone.id !== 'overworld') return;
    const snowZones = zone.poiAnchors?.snowZones ?? [[74, 42, 22], [182, 34, 18], [205, 200, 16]];
    for (const [cx, cz, rad] of snowZones) for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + i * 0.7, r = (((i * 37) % 100) / 100) * rad;
      const bx = cx + Math.cos(a) * r, bz = cz + Math.sin(a) * r;
      this.snowMotes.push({ baseX: bx, baseY: getZoneHeight(zone, bx, bz), baseZ: bz, phase: (i * 0.19) % 1, speed: 0.09 + (i % 4) * 0.02 });
    }
    const im = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.09, 0), new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.72 }), this.snowMotes.length);
    im.frustumCulled = false; this.snowGroup.add(im); this.snowInstanced = im;
  }
  private getMergedPickupGeometry(kind: WorldPickupDef['kind']): THREE.BufferGeometry {
    const cached = this.cachedPickupGeos.get(kind);
    if (cached) return cached;
    const parts: Array<{ geo: THREE.BufferGeometry; colorHex: number }> = [];
    const add = (g: THREE.BufferGeometry, colorHex: number, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
      if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
      if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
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
    const list: WorldPickupDef[] = zone.id === 'overworld' && zone.pickups?.length ? (zone.pickups as WorldPickupDef[]) : DUNGEON_PICKUPS;
    for (const def of list) {
      if (def.zone !== zone.id) continue;
      if (def.kind !== 'bounty' && def.kind !== 'brazier' && gameStore.state.collectedPickupKeys.includes(`${zone.id}:${def.id}`)) continue;
      const grp = new THREE.Group(), groundY = this.getBaseClearedY(zone, def.x, def.z, 0.35), baseY = def.kind === 'book' ? groundY + 0.16 : groundY;
      const propMesh = new THREE.Mesh(this.getMergedPickupGeometry(def.kind), this.sharedPickupMat);
      propMesh.castShadow = def.kind !== 'bounty'; propMesh.receiveShadow = true;
      const hitProxy = new THREE.Mesh(this.pickupHitGeo, this.hitProxyMat);
      hitProxy.layers.set(2);
      if (def.kind === 'bounty') hitProxy.scale.set(1.6, 1.8, 1.4);
      hitProxy.userData = { pickupDef: def };
      grp.add(propMesh, hitProxy); grp.position.set(def.x, baseY, def.z); grp.userData = { pickupDef: def };
      this.pickupsGroup.add(grp); this.pickupMeshes.set(def.id, { def, group: grp, hitProxy, baseY });
    }
  }
  private buildChimneySmoke(zone: WorldZoneData): void {
    const chimneys = zone.id === 'overworld' ? zone.poiAnchors?.chimneys : undefined;
    if (!chimneys?.length) return;
    chimneys.forEach(([bx, by, bz], c) => {
      for (let k = 0; k < 3; k++) this.smokePuffs.push({ baseX: bx, baseY: by, baseZ: bz, phase: k / 3 + c * 0.17, speed: 0.14 + (c % 3) * 0.02 });
    });
    const im = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.40, 0), new THREE.MeshBasicMaterial({ color: 0xe6dfd4, transparent: true, opacity: 0.22, depthWrite: false }), this.smokePuffs.length);
    im.frustumCulled = false; this.smokeGroup.add(im); this.smokeInstanced = im;
  }
  private buildZoneLights(zone: WorldZoneData): void {
    const addAnchor = (hex: number, x: number, y: number, z: number, baseIntensity: number, dist: number, flicker = true) => {
      this.lightAnchors.push({ hex, x, y, z, baseIntensity, dist, flicker, phase: x * 0.7 + z * 1.1 });
    };
    if (zone.id === 'overworld') {
      for (const a of zone.poiAnchors?.lightAnchors ?? []) addAnchor(a.hex, a.x, a.y, a.z, a.intensity, a.dist, a.flicker ?? true);
      if (gameStore.isCryptUnlocked()) { const cc = zone.poiAnchors?.cryptCleft ?? [160, 14, 34]; addAnchor(0xc048ff, cc[0], cc[1], cc[2], 18, 15, false); }
    } else if (zone.id === 'dungeon_mines') {
      for (const l of [[0xffa43b, 14, 3.2, 20.5, 16, 15, 1], [0xff9c38, 10.5, 2.8, 15.5, 12, 13, 1], [0xff9c38, 17.5, 2.8, 15.5, 12, 13, 1], [0x38e8ff, 14, 3.2, 6.2, 22, 18, 0], [0x22d3ee, 9.2, 1.8, 13.5, 10, 12, 0], [0x22d3ee, 18.8, 1.8, 13.5, 10, 12, 0]] as const) {
        addAnchor(l[0], l[1], l[2], l[3], l[4], l[5], Boolean(l[6]));
      }
    } else if (zone.id === 'dungeon_crypt') {
      for (const l of [[0xffad42, 9.2, 3.4, 18.5, 18, 16, 1], [0xffad42, 18.8, 3.4, 18.5, 18, 16, 1], [0xff9e36, 8.2, 3.6, 11.5, 16, 15, 1], [0xff9e36, 19.8, 3.6, 11.5, 16, 15, 1], [0xff5e1a, 14, 2.2, 12.6, 26, 16, 1], [0xc048ff, 14, 4.6, 6.2, 24, 18, 0]] as const) {
        addAnchor(l[0], l[1], l[2], l[3], l[4], l[5], Boolean(l[6]));
      }
    } else if (isInteriorZone(zone.id)) {
      for (const l of getInteriorMeta(zone.id, this.worldData)?.lights ?? []) addAnchor(l.hex, l.x, l.y, l.z, l.intensity, l.dist, l.flicker ?? true);
    }
    const poolSize = zone.id === 'overworld' ? 2 : Math.min(4, this.lightAnchors.length);
    for (let i = 0; i < poolSize; i++) {
      const l = new THREE.PointLight(0xffb454, 0, 20, 1.5);
      this.zoneLightsGroup.add(l); this.activeLights.push({ light: l, anchor: null });
    }
    this.updateActiveLightPool(this.lastFocusX, this.lastFocusZ);
  }
  private updateMicroFloraVisibility(focusX: number, focusZ: number, zoomBoost = 0): void {
    if (!this.microFlora) return;
    const maxD = (gameStore.state.settings.graphicsQuality === 'performance' ? 62 : 80) + zoomBoost * 0.5;
    for (const ch of this.microFlora.chunks) {
      const vis = Math.hypot(ch.cx - focusX, ch.cz - focusZ) <= maxD;
      if (vis === ch.visible) continue;
      ch.visible = vis;
      for (const m of ch.meshes) m.visible = vis;
    }
  }
  private updateActiveLightPool(focusX: number, focusZ: number): void {
    if (this.activeLights.length === 0 || this.lightAnchors.length === 0) return;
    const ranked = this.lightAnchors.map((a) => ({ a, d: Math.hypot(a.x - focusX, a.z - focusZ) })).sort((u, v) => u.d - v.d);
    this.activeLights.forEach((slot, i) => {
      const pick = ranked[i];
      if (pick && pick.d <= pick.a.dist + 42) {
        slot.anchor = pick.a; slot.light.color.setHex(pick.a.hex);
        slot.light.position.set(pick.a.x, pick.a.y, pick.a.z); slot.light.distance = pick.a.dist; slot.light.intensity = pick.a.baseIntensity;
      } else { slot.anchor = null; slot.light.intensity = 0; }
    });
  }
}