import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { WorldData, WorldInstance, WorldRegionData, WorldZoneData, ZoneId } from '../core/types';
import { enhanceModelMaterials, shouldAssetCastShadow } from './MaterialEnhancer';
import { getZoneHeight } from './Pathfinding';
import { buildTabletopTerrainChunks, getTerrainHeightExact } from './TabletopTerrain';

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
  loaded: boolean;
  loading: boolean;
  kind: 'prop' | 'npc' | 'enemy' | 'hearth' | 'chest' | 'portal';
}

interface StaticPlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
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
  meshes: THREE.InstancedMesh[];
}

interface ExtractedSubmesh {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  localMatrix: THREE.Matrix4;
  castShadow: boolean;
  receiveShadow: boolean;
}

export class WorldStreamer {
  private readonly scene: THREE.Scene;
  private readonly loader = new GLTFLoader();
  private readonly dracoLoader = new DRACOLoader();
  private readonly modelCache = new Map<string, Promise<THREE.Group>>();
  private readonly submeshCache = new Map<string, Promise<ExtractedSubmesh[]>>();

  public worldData!: WorldData;
  public activeZone!: WorldZoneData;

  private worldRoot = new THREE.Group();
  private terrainGroup: THREE.Group | null = null;
  private terrainMaterial: THREE.MeshStandardMaterial | null = null;
  private setTerrainGridVisible: ((v: boolean) => void) | null = null;
  private waterMesh: THREE.Mesh | null = null;
  private waterUniforms: { uTime: { value: number } } | null = null;
  private zoneLightsGroup = new THREE.Group();
  private smokeGroup = new THREE.Group();
  private smokeInstanced: THREE.InstancedMesh | null = null;
  private smokePuffs: Array<{ baseX: number; baseY: number; baseZ: number; phase: number; speed: number }> = [];
  private flickerLights: Array<{ light: THREE.PointLight; baseIntensity: number; phase: number }> = [];
  private pickupsGroup = new THREE.Group();
  private pickupMeshes = new Map<string, { def: WorldPickupDef; group: THREE.Group; baseY: number }>();
  private snowGroup = new THREE.Group();
  private snowInstanced: THREE.InstancedMesh | null = null;
  private snowMotes: Array<{ baseX: number; baseY: number; baseZ: number; phase: number; speed: number }> = [];
  private readonly animDummy = new THREE.Object3D();
  private hoverTileMesh: THREE.Mesh;
  private leyLinesGroup = new THREE.Group();
  private instancedPropsGroup = new THREE.Group();
  private propsGroup = new THREE.Group();
  private partyGroup = new THREE.Group();
  private combatOverlayGroup = new THREE.Group();

  private spawnedProps: SpawnedProp[] = [];
  private instancedBuckets: InstancedPropBucket[] = [];
  private heroMeshes: THREE.Group[] = [];
  private heroRings: THREE.Mesh[] = [];
  private raycaster = new THREE.Raycaster();
  private lastStreamCheck = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // Self-hosted Draco WASM multi-worker decoder (decodes 8.4x smaller GLBs off the main thread!)
    this.dracoLoader.setDecoderPath('./draco/');
    this.dracoLoader.setDecoderConfig({ type: 'wasm' });
    this.dracoLoader.setWorkerLimit(4);
    this.dracoLoader.preload();
    this.loader.setDRACOLoader(this.dracoLoader);

    this.worldRoot.add(this.leyLinesGroup);
    this.worldRoot.add(this.zoneLightsGroup);
    this.worldRoot.add(this.smokeGroup);
    this.worldRoot.add(this.snowGroup);
    this.worldRoot.add(this.pickupsGroup);
    this.worldRoot.add(this.instancedPropsGroup);
    this.worldRoot.add(this.propsGroup);
    this.worldRoot.add(this.partyGroup);
    this.worldRoot.add(this.combatOverlayGroup);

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

    this.scene.add(this.worldRoot);

    eventBus.on('world:settingsChanged', () => {
      if (this.setTerrainGridVisible) {
        this.setTerrainGridVisible(gameStore.state.settings.showGrid);
      }
      this.leyLinesGroup.visible = gameStore.state.settings.showLeyLines;
      this.snowGroup.visible = gameStore.state.settings.snowFlurries;
    });
  }

  private getBaseClearedY(zone: WorldZoneData, x: number, z: number, r = 0.48): number {
    const c = getTerrainHeightExact(zone, x, z);
    const n1 = getTerrainHeightExact(zone, x - r, z);
    const n2 = getTerrainHeightExact(zone, x + r, z);
    const n3 = getTerrainHeightExact(zone, x, z - r);
    const n4 = getTerrainHeightExact(zone, x, z + r);
    // Lift miniature base slightly above highest point inside base footprint so terrain NEVER pokes through!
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
    this.loadZone(gameStore.state.zone);
    this.rebuildPartyMiniatures();
    // Immediately stream Montaillou/spawn assets so opening view populates rapidly!
    const leader = gameStore.state.party[0];
    this.forceStreamNow(leader?.gridX ?? 96, leader?.gridZ ?? 51);
  }

  public refreshLeyLines(): void {
    this.leyLinesGroup.clear();
    if (this.activeZone) this.buildLeyLines(this.activeZone);
    this.leyLinesGroup.visible = gameStore.state.settings.showLeyLines;
  }

  public loadZone(zoneId: ZoneId): void {
    const zone = this.worldData.zones[zoneId];
    if (!zone) return;
    this.activeZone = zone;

    if (this.terrainGroup) {
      this.terrainGroup.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      this.worldRoot.remove(this.terrainGroup);
      this.terrainGroup = null;
    }
    if (this.terrainMaterial) {
      this.terrainMaterial.dispose();
      this.terrainMaterial = null;
    }
    this.setTerrainGridVisible = null;
    if (this.waterMesh) {
      this.worldRoot.remove(this.waterMesh);
      this.waterMesh.geometry.dispose();
      (this.waterMesh.material as THREE.Material).dispose();
      this.waterMesh = null;
      this.waterUniforms = null;
    }
    this.zoneLightsGroup.clear();
    this.smokeGroup.clear();
    this.smokeInstanced = null;
    this.smokePuffs = [];
    this.snowGroup.clear();
    this.snowInstanced = null;
    this.snowMotes = [];
    this.pickupsGroup.clear();
    this.pickupMeshes.clear();
    this.flickerLights = [];
    this.hoverTileMesh.visible = false;
    this.leyLinesGroup.clear();
    this.combatOverlayGroup.clear();
    this.instancedPropsGroup.clear();
    this.instancedBuckets = [];
    this.propsGroup.clear();
    this.spawnedProps = [];

    // 1. Sculpted 3D Tabletop Terrain Chunks + Instanced Micro-Flora
    const built = buildTabletopTerrainChunks(zone, gameStore.state.settings.showGrid);
    this.terrainGroup = built.group;
    this.terrainMaterial = built.material;
    this.setTerrainGridVisible = built.setGridVisible;
    this.worldRoot.add(this.terrainGroup);

    // 2. Shimmering Animated Water Surface
    if (zone.id === 'overworld' || zone.id === 'dungeon_mines') {
      const isMine = zone.id === 'dungeon_mines';
      const wSpanX = isMine ? 19.2 : zone.width;
      const wSpanZ = isMine ? 19.2 : zone.depth;
      const wGeo = new THREE.PlaneGeometry(wSpanX, wSpanZ, 1, 1);
      wGeo.rotateX(-Math.PI / 2);
      const uTime = { value: 0 };
      this.waterUniforms = { uTime };
      const wMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime,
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
          uniform vec3 uDeepCol;
          uniform vec3 uShallowCol;
          uniform vec3 uFoamCol;
          uniform float uAlpha;
          varying vec3 vWPos;

          float hash21(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }

          float vnoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            float a = hash21(i);
            float b = hash21(i + vec2(1.0, 0.0));
            float c = hash21(i + vec2(0.0, 1.0));
            float d = hash21(i + vec2(1.0, 1.0));
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          }

          float fbm(vec2 p) {
            float v = 0.0;
            float a = 0.5;
            mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
            for (int i = 0; i < 3; i++) {
              v += a * vnoise(p);
              p = rot * p * 2.04 + vec2(17.3, 9.2);
              a *= 0.5;
            }
            return v;
          }

          void main() {
            vec2 p = vWPos.xz;
            float t = uTime * 0.55;
            vec2 flow = vec2(t * 0.18, -t * 0.62);
            vec2 q = vec2(
              fbm(p * 0.55 + flow),
              fbm(p * 0.55 + vec2(5.2, 1.3) + flow * 0.85)
            );
            float body = fbm(p * 0.88 + q * 1.45 + flow * 1.25);
            float streak = fbm(vec2(p.x * 1.9, p.y * 0.95) + q * 1.6 + flow * 1.9);
            float foam = smoothstep(0.69, 0.86, streak) * 0.34;
            vec3 col = mix(uDeepCol, uShallowCol, smoothstep(0.24, 0.78, body));
            col = mix(col, uFoamCol, clamp(foam, 0.0, 0.36));
            gl_FragColor = vec4(col, uAlpha);
          }
        `,
      });
      this.waterMesh = new THREE.Mesh(wGeo, wMat);
      this.waterMesh.position.set(
        zone.width * 0.5,
        isMine ? 0.06 : zone.waterLevel,
        zone.depth * 0.5
      );
      this.waterMesh.matrixAutoUpdate = false;
      this.waterMesh.updateMatrix();
      this.worldRoot.add(this.waterMesh);
    }

    // 2b. Atmospheric Lights, Chimney Smoke, Alpine Snow & World Pickups
    this.buildZoneLights(zone);
    this.buildChimneySmoke(zone);
    this.buildAlpineSnow(zone);
    this.buildInteractivePickups(zone);

    // 3. Seven Hearths Ley-Lines
    this.buildLeyLines(zone);
    this.leyLinesGroup.visible = gameStore.state.settings.showLeyLines;

    // 4. Bucket Static Props by (asset, 64x64 Quadrant) for TRUE GPU Instancing + Hardware Frustum Culling!
    const bucketMap = new Map<string, InstancedPropBucket>();
    const QUAD = 32;

    // Shared ring geometry & materials for interactive entities (polygonOffset eliminates ground Z-fighting!)
    const sharedRingGeo = new THREE.RingGeometry(0.46, 0.63, 24);
    const mkRingMat = (color: number) =>
      new THREE.MeshBasicMaterial({
        color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
    const sharedRingMats: Record<string, THREE.MeshBasicMaterial> = {
      enemy: mkRingMat(0xef4444),
      npc: mkRingMat(0xf59e0b),
      hearth: mkRingMat(0x38bdf8),
      portal: mkRingMat(0xa855f7),
      chest: mkRingMat(0xfacc15),
    };

    zone.instances.forEach((inst, idx) => {
      if (inst.asset.startsWith('fantasy_')) return;
      const defeatedKey = `${zone.id}:${idx}`;
      if (inst.asset.startsWith('enemy_') && gameStore.state.defeatedEnemyKeys.includes(defeatedKey)) {
        return;
      }

      const kind = this.classifyInstance(inst);
      const snappedY = this.computeSnappedY(zone, inst);

      // STATIC PROPS -> GPU InstancedMesh grouped by asset + 32x32 spatial quadrant!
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
            meshes: [],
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
        return;
      }

      // INTERACTIVE ENTITIES (NPCs, Enemies, Hearths, Chests, Portals) -> individual groups
      const entityY =
        kind === 'npc' || kind === 'enemy'
          ? (inst.asset === 'npc_city_guard' && (inst.label || '').includes('Rampart')
              ? snappedY
              : this.getBaseClearedY(zone, inst.x, inst.z, 0.48))
          : snappedY;
      const holder = new THREE.Group();
      holder.position.set(inst.x, entityY, inst.z);
      holder.rotation.y = inst.yaw;
      holder.userData = { entityKind: kind, instanceIndex: idx, instance: inst };

      const ring = new THREE.Mesh(sharedRingGeo, sharedRingMats[kind] ?? sharedRingMats.chest);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.025;
      ring.userData = { entityKind: kind, instanceIndex: idx, instance: inst };
      holder.add(ring);

      this.propsGroup.add(holder);
      this.spawnedProps.push({
        index: idx,
        inst,
        group: holder,
        loaded: false,
        loading: false,
        kind,
      });
    });

    // Finalize spatial bounding centers & radii for every instanced quadrant bucket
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

    this.lastStreamCheck = 0;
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
    if (
      !keepExplicitY &&
      (inst.asset.startsWith('tree_') ||
        inst.asset.startsWith('foliage_') ||
        inst.asset.startsWith('rock_') ||
        inst.asset === 'terrain_pine_cluster' ||
        inst.asset === 'terrain_autumn_birch' ||
        inst.asset === 'terrain_oak_wheat' ||
        inst.asset === 'kit_weeping_willow_tree' ||
        inst.asset === 'terrain_boulder_outcrop' ||
        inst.asset === 'prop_wildflower_bush_cluster')
    ) {
      const sr =
        inst.asset === 'terrain_boulder_outcrop' || inst.asset.startsWith('rock_')
          ? 1.05
          : inst.asset.startsWith('foliage_')
          ? 0.55
          : 0.72;
      const minN = Math.min(
        getTerrainHeightExact(zone, inst.x - sr, inst.z),
        getTerrainHeightExact(zone, inst.x + sr, inst.z),
        getTerrainHeightExact(zone, inst.x, inst.z - sr),
        getTerrainHeightExact(zone, inst.x, inst.z + sr)
      );
      const drop = Math.max(0, snappedY - minN);
      snappedY -= Math.min(0.68, drop * 0.72);
    }
    return snappedY;
  }

  public rebuildPartyMiniatures(): void {
    this.partyGroup.clear();
    this.heroMeshes = [];
    this.heroRings = [];

    gameStore.state.party.forEach((hero, idx) => {
      const holder = new THREE.Group();
      const y = this.activeZone ? this.getBaseClearedY(this.activeZone, hero.gridX, hero.gridZ, 0.48) : 7.5;
      holder.position.set(hero.gridX, y, hero.gridZ);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.49, 0.67, 24),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(hero.accentColor),
          side: THREE.DoubleSide,
          transparent: true,
          opacity: idx === gameStore.state.selectedHeroIndex ? 0.92 : 0.45,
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

      this.loadModelClone(hero.modelAsset).then((mesh) => {
        mesh.scale.setScalar(1.0);
        holder.add(mesh);
        eventBus.emit('scene:shadowsDirty');
      });
    });
  }

  public syncPartyPositions(timeSec: number): void {
    if (!this.activeZone) return;
    if (this.waterUniforms) {
      this.waterUniforms.uTime.value = timeSec;
    }
    for (const fl of this.flickerLights) {
      fl.light.intensity = fl.baseIntensity * (0.92 + 0.08 * Math.sin(timeSec * 6.5 + fl.phase));
    }
    if (this.smokeInstanced && this.smokePuffs.length > 0) {
      const dummy = this.animDummy;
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
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        this.smokeInstanced.setMatrixAt(i, dummy.matrix);
      }
      this.smokeInstanced.instanceMatrix.needsUpdate = true;
    }
    if (this.snowGroup.visible && this.snowInstanced && this.snowMotes.length > 0) {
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
    for (const sp of this.spawnedProps) {
      if (!sp.group.visible || !sp.loaded) continue;
      if (sp.inst.asset === 'enemy_river_wraith' || sp.inst.asset === 'enemy_stone_gargoyle') {
        const baseY = getZoneHeight(this.activeZone, sp.inst.x, sp.inst.z);
        sp.group.position.y = baseY + 0.18 + Math.sin(timeSec * 2.8 + sp.index) * 0.14;
      } else if (sp.kind === 'npc') {
        const breathe = 1.0 + Math.sin(timeSec * 2.4 + sp.index) * 0.015;
        sp.group.scale.set(1, breathe, 1);
      }
    }
    gameStore.state.party.forEach((hero, idx) => {
      const holder = this.heroMeshes[idx];
      if (!holder) return;
      const targetY = this.getBaseClearedY(this.activeZone, hero.gridX, hero.gridZ, 0.48);
      if (
        Math.abs(holder.position.x - hero.gridX) > 0.01 ||
        Math.abs(holder.position.z - hero.gridZ) > 0.01 ||
        Math.abs(holder.position.y - targetY) > 0.01
      ) {
        holder.position.x = hero.gridX;
        holder.position.z = hero.gridZ;
        holder.position.y = targetY;
        eventBus.emit('scene:shadowsDirty');
      }

      const ring = this.heroRings[idx];
      if (ring) {
        const mat = ring.material as THREE.MeshBasicMaterial;
        const isSelected = idx === gameStore.state.selectedHeroIndex;
        mat.opacity = isSelected ? 0.78 + Math.sin(timeSec * 4) * 0.18 : 0.35;
      }
    });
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
   * Streams both GPU-instanced static quadrant buckets AND interactive entities around focus.
   * Priority-sorts closest assets first so the immediate view pops in almost instantaneously!
   */
  public updateStreaming(focusX: number, focusZ: number, nowMs: number, batchLimit = 28): void {
    if (nowMs - this.lastStreamCheck < 180) return;
    this.lastStreamCheck = nowMs;

    const perfMode = gameStore.state.settings.graphicsQuality === 'performance';
    const loadRadius = this.activeZone.id === 'overworld' ? (perfMode ? 38 : 48) : 42;
    const hideRadius = this.activeZone.id === 'overworld' ? (perfMode ? 48 : 60) : 50;
    let queued = 0;

    // 1. Stream Interactive Entities (NPCs, Enemies, Hearths, Chests, Portals)
    for (const entry of this.spawnedProps) {
      if (
        entry.kind === 'enemy' &&
        gameStore.state.defeatedEnemyKeys.includes(`${this.activeZone.id}:${entry.index}`)
      ) {
        entry.group.visible = false;
        continue;
      }
      const d = Math.hypot(entry.inst.x - focusX, entry.inst.z - focusZ);
      if (d <= loadRadius) {
        entry.group.visible = true;
        if (!entry.loaded && !entry.loading && queued < batchLimit) {
          entry.loading = true;
          queued++;
          this.loadModelClone(entry.inst.asset)
            .then((clone) => {
              clone.scale.setScalar(entry.inst.scale || 1);
              clone.traverse((child) => {
                if ((child as THREE.Mesh).isMesh) {
                  child.userData = {
                    entityKind: entry.kind,
                    instanceIndex: entry.index,
                    instance: entry.inst,
                  };
                }
              });
              entry.group.add(clone);
              entry.loaded = true;
              entry.loading = false;
              eventBus.emit('scene:shadowsDirty');
            })
            .catch(() => {
              entry.loading = false;
            });
        }
      } else if (d > hideRadius) {
        entry.group.visible = false;
      }
    }

    // 1b. Distance-cull far pickups so off-screen pickup beacons don't burn draw calls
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

    // 2. Stream GPU-Instanced Static Prop Buckets (nearest buckets first!)
    const activeZoneRef = this.activeZone;
    const pendingBuckets: Array<{ bucket: InstancedPropBucket; dist: number }> = [];

    for (const bucket of this.instancedBuckets) {
      const distToEdge = Math.max(0, Math.hypot(bucket.cx - focusX, bucket.cz - focusZ) - bucket.radius);
      if (distToEdge <= loadRadius) {
        if (bucket.loaded) {
          for (const im of bucket.meshes) im.visible = true;
        } else if (!bucket.loading) {
          pendingBuckets.push({ bucket, dist: distToEdge });
        }
      } else if (distToEdge > hideRadius && bucket.loaded) {
        for (const im of bucket.meshes) im.visible = false;
      }
    }

    pendingBuckets.sort((a, b) => a.dist - b.dist);

    const dummyObj = new THREE.Object3D();
    const finalMat = new THREE.Matrix4();

    for (const { bucket } of pendingBuckets) {
      if (queued >= batchLimit) break;
      bucket.loading = true;
      queued++;
      this.loadAssetSubmeshes(bucket.asset)
        .then((submeshes) => {
          if (this.activeZone !== activeZoneRef) return;
          const count = bucket.placements.length;
          const created: THREE.InstancedMesh[] = [];
          const castShadow = shouldAssetCastShadow(bucket.asset);

          for (const sub of submeshes) {
            const im = new THREE.InstancedMesh(sub.geometry, sub.material, count);
            im.castShadow = castShadow && sub.castShadow;
            im.receiveShadow = true;

            for (let i = 0; i < count; i++) {
              const p = bucket.placements[i];
              dummyObj.position.set(p.x, p.y, p.z);
              dummyObj.rotation.set(0, p.yaw, 0);
              dummyObj.scale.setScalar(p.scale);
              dummyObj.updateMatrix();
              finalMat.multiplyMatrices(dummyObj.matrix, sub.localMatrix);
              im.setMatrixAt(i, finalMat);
            }

            im.instanceMatrix.needsUpdate = true;
            im.computeBoundingSphere();
            im.frustumCulled = true;
            im.matrixAutoUpdate = false;
            im.updateMatrix();
            this.instancedPropsGroup.add(im);
            created.push(im);
          }

          bucket.meshes = created;
          bucket.loaded = true;
          bucket.loading = false;
          eventBus.emit('scene:shadowsDirty');
        })
        .catch(() => {
          bucket.loading = false;
        });
    }
  }

  public pickAtNDC(ndcX: number, ndcY: number, camera: THREE.Camera): PickedWorldEntity | null {
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);

    const pickupTargets: THREE.Object3D[] = [];
    for (const p of this.pickupMeshes.values()) {
      if (p.group.visible) pickupTargets.push(p.group);
    }
    const pickupHits = this.raycaster.intersectObjects(pickupTargets, true);
    if (pickupHits.length > 0) {
      let obj: THREE.Object3D | null = pickupHits[0].object;
      while (obj && !obj.userData?.pickupDef) obj = obj.parent;
      if (obj?.userData?.pickupDef) {
        return {
          kind: 'pickup',
          point: pickupHits[0].point,
          pickup: obj.userData.pickupDef as WorldPickupDef,
        };
      }
    }

    const interactTargets: THREE.Object3D[] = [];
    for (const p of this.spawnedProps) {
      if (p.kind !== 'prop' && p.group.visible) {
        interactTargets.push(p.group);
      }
    }
    const entityHits = this.raycaster.intersectObjects(interactTargets, true);
    if (entityHits.length > 0) {
      const hit = entityHits[0];
      let obj: THREE.Object3D | null = hit.object;
      while (obj && !obj.userData?.entityKind) obj = obj.parent;
      if (obj?.userData?.entityKind) {
        const kind = obj.userData.entityKind as PickedWorldEntity['kind'];
        const inst = obj.userData.instance as WorldInstance;
        const idx = obj.userData.instanceIndex as number;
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

    if (this.terrainGroup) {
      const groundHits = this.raycaster.intersectObjects(this.terrainGroup.children, false);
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
    if (inst.asset.startsWith('npc_') && inst.asset !== 'npc_sheep_flock') return 'npc';
    if (inst.asset.startsWith('enemy_')) return 'enemy';
    if (inst.asset === 'terrain_hearth_stone') return 'hearth';
    if (inst.asset === 'terrain_loot_chest') return 'chest';
    if (
      inst.asset === 'terrain_mine_entrance' ||
      inst.asset === 'kit_cliff_crypt_grate' ||
      inst.asset === 'dng_crypt_south_gate_wall' ||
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
    if (inst.asset === 'kit_cliff_crypt_grate' || lbl.includes('crypt')) return 'dungeon_crypt';
    return undefined;
  }

  private loadModelTemplate(assetName: string): Promise<THREE.Group> {
    let promise = this.modelCache.get(assetName);
    if (!promise) {
      promise = new Promise<THREE.Group>((resolve, reject) => {
        this.loader.load(
          `./models/${assetName}.glb`,
          (gltf) => {
            const root = gltf.scene;
            root.updateMatrixWorld(true);
            enhanceModelMaterials(root, assetName);
            resolve(root);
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
    return this.loadModelTemplate(assetName).then((template) => template.clone(true));
  }

  private loadAssetSubmeshes(assetName: string): Promise<ExtractedSubmesh[]> {
    let promise = this.submeshCache.get(assetName);
    if (!promise) {
      promise = this.loadModelTemplate(assetName).then((root) => {
        root.updateMatrixWorld(true);
        const list: ExtractedSubmesh[] = [];
        root.traverse((child) => {
          const m = child as THREE.Mesh;
          if (!m.isMesh || !m.geometry) return;
          list.push({
            geometry: m.geometry,
            material: m.material,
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
    const snowZones: Array<[number, number, number]> = [
      [34, 34, 18],
      [160, 34, 16],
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

  private buildInteractivePickups(zone: WorldZoneData): void {
    const ALL_PICKUPS: WorldPickupDef[] = [
      { id: 'pk_book_01', zone: 'overworld', region: 'montaillou', kind: 'book', x: 94, z: 48, label: 'Montaillou Parish Register', bookId: 'book_01_parish_register' },
      { id: 'pk_book_02', zone: 'overworld', region: 'shepherd_passes', kind: 'book', x: 38, z: 38, label: 'Treatise of the Seven Warm Stones', bookId: 'book_02_seven_warm_stones' },
      { id: 'pk_book_15', zone: 'overworld', region: 'shepherd_passes', kind: 'book', x: 31, z: 31, label: 'Charcoal Rubbing of Stone #1', bookId: 'book_15_shepherd_rubbing' },
      { id: 'pk_book_03', zone: 'overworld', region: 'pine_crossroads', kind: 'book', x: 87, z: 96, label: 'Sealed Brigand Orders', bookId: 'book_03_brigand_orders' },
      { id: 'pk_book_04', zone: 'overworld', region: 'wheat_farms', kind: 'book', x: 24, z: 161, label: 'Coven Herbal Ledger', bookId: 'book_04_coven_herbal_ledger' },
      { id: 'pk_book_16', zone: 'overworld', region: 'wheat_farms', kind: 'book', x: 44, z: 152, label: "Miller's Harvest Log", bookId: 'book_16_millers_harvest_log' },
      { id: 'pk_book_05', zone: 'overworld', region: 'river_shrine', kind: 'book', x: 26, z: 89, label: 'Drowned Locket Inscription', bookId: 'book_05_drowned_locket' },
      { id: 'pk_book_17', zone: 'overworld', region: 'river_shrine', kind: 'book', x: 33, z: 92, label: "Ferryman's Tollbook", bookId: 'book_17_ferryman_tollbook' },
      { id: 'pk_book_06', zone: 'overworld', region: 'silver_mines', kind: 'book', x: 154, z: 150, label: 'Roman Quarry Survey Tablet', bookId: 'book_06_roman_quarry_tablet' },
      { id: 'pk_book_08', zone: 'overworld', region: 'sunken_abbey', kind: 'book', x: 158, z: 104, label: 'Chronicle of Sainte-Croix', bookId: 'book_08_abbey_chronicle' },
      { id: 'pk_book_09', zone: 'overworld', region: 'watchtower_ridge', kind: 'book', x: 162, z: 32, label: 'Watchtower Acoustic Chart', bookId: 'book_09_watchtower_chart' },
      { id: 'pk_book_21', zone: 'overworld', region: 'watchtower_ridge', kind: 'book', x: 157, z: 38, label: "Corvin's Ritual Notes", bookId: 'book_21_corvin_ritual_notes' },
      { id: 'pk_book_10', zone: 'overworld', region: 'valfoix', kind: 'book', x: 96, z: 141, label: 'Inquisitor Tribunal Dossier', bookId: 'book_10_tribunal_dossier' },
      { id: 'pk_book_11', zone: 'overworld', region: 'valfoix', kind: 'book', x: 89, z: 144, label: 'Charter of Valfoix', bookId: 'book_11_valfoix_charter' },
      { id: 'pk_book_12', zone: 'overworld', region: 'valfoix', kind: 'book', x: 106, z: 142, label: "Master Guilhem's Smithing Treatise", bookId: 'book_12_smith_treatise' },
      { id: 'pk_book_18', zone: 'overworld', region: 'valfoix', kind: 'book', x: 86.8, z: 154.6, label: "Anselme's Apothecary Compendium", bookId: 'book_18_apothecary_compendium' },
      { id: 'pk_book_19', zone: 'overworld', region: 'valfoix', kind: 'book', x: 100, z: 150, label: "Jaufre's Troubadour Songbook", bookId: 'book_19_troubadour_songbook' },
      { id: 'pk_book_20', zone: 'overworld', region: 'valfoix', kind: 'book', x: 96, z: 136, label: "Sergeant Arnaud's Watch Log", bookId: 'book_20_arnaud_watch_log' },
      { id: 'pk_book_07', zone: 'dungeon_mines', region: 'dungeon_mines', kind: 'book', x: 9, z: 22, label: "Miner's Silver Confession", bookId: 'book_07_miner_confession' },
      { id: 'pk_book_14', zone: 'dungeon_crypt', region: 'dungeon_crypt', kind: 'book', x: 14, z: 16, label: "Father Bernard's Confession", bookId: 'book_14_bernards_confession' },
      { id: 'pk_herb_lavender_1', zone: 'overworld', region: 'shepherd_passes', kind: 'herb', x: 37, z: 35, label: 'Frost-Lavender Clump', itemId: 'mat_frost_lavender', qty: 2 },
      { id: 'pk_herb_ironroot_1', zone: 'overworld', region: 'hamlet_switchback', kind: 'herb', x: 76, z: 68, label: 'Alpine Ironroot Cluster', itemId: 'mat_ironroot', qty: 2 },
      { id: 'pk_herb_lavender_2', zone: 'overworld', region: 'wheat_farms', kind: 'herb', x: 52, z: 146, label: 'Meadow Frost-Lavender', itemId: 'mat_frost_lavender', qty: 2 },
      { id: 'pk_cask_gaston', zone: 'overworld', region: 'pine_crossroads', kind: 'cask', x: 95, z: 97, label: "Gaston's Mulled-Wine Cask", itemId: 'qst_gaston_cask', qty: 1 },
      { id: 'pk_ore_surface', zone: 'overworld', region: 'silver_mines', kind: 'ore', x: 157, z: 155, label: 'Roman Silver Ore Vein', itemId: 'mat_roman_silver_ore', qty: 2 },
      { id: 'pk_ore_cavern', zone: 'dungeon_mines', region: 'dungeon_mines', kind: 'ore', x: 7.5, z: 18.2, label: 'Pure Argentite Vein', itemId: 'mat_roman_silver_ore', qty: 2 },
      { id: 'pk_bounty_valfoix', zone: 'overworld', region: 'valfoix', kind: 'bounty', x: 90.4, z: 142.4, label: 'Valfoix Market Bounty Board' },
      { id: 'pk_crypt_brazier_w', zone: 'dungeon_crypt', region: 'dungeon_crypt', kind: 'brazier', x: 13, z: 16, label: 'Ancient Crypt Hearth Brazier' },
      { id: 'pk_crypt_brazier_e', zone: 'dungeon_crypt', region: 'dungeon_crypt', kind: 'brazier', x: 15, z: 16, label: 'Ancient Crypt Hearth Brazier' },
    ];

    // Shared materials for crafted multi-part world pickup miniatures (ZERO ugly raw neon boxes!)
    const matLeather = new THREE.MeshStandardMaterial({ color: 0x5c231c, roughness: 0.72, metalness: 0.05 });
    const matParchment = new THREE.MeshStandardMaterial({ color: 0xeadbc0, roughness: 0.85, metalness: 0.0 });
    const matBrass = new THREE.MeshStandardMaterial({ color: 0xd4a246, roughness: 0.34, metalness: 0.82, emissive: 0x5a3e10, emissiveIntensity: 0.25 });
    const matOak = new THREE.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.80, metalness: 0.05 });
    const matIron = new THREE.MeshStandardMaterial({ color: 0x3b3d42, roughness: 0.42, metalness: 0.82 });
    const matRockDark = new THREE.MeshStandardMaterial({ color: 0x484d57, roughness: 0.88, metalness: 0.08 });
    const matSilverVein = new THREE.MeshStandardMaterial({ color: 0x9bd3f0, roughness: 0.26, metalness: 0.88, emissive: 0x1e6088, emissiveIntensity: 0.38 });
    const matHerbLeaf = new THREE.MeshStandardMaterial({ color: 0x3b5e36, roughness: 0.82, metalness: 0.0 });
    const matHerbBloom = new THREE.MeshStandardMaterial({ color: 0x9b66d4, roughness: 0.72, metalness: 0.0, emissive: 0x482274, emissiveIntensity: 0.32 });
    const matCoalGlow = new THREE.MeshStandardMaterial({ color: 0xff6b24, roughness: 0.38, emissive: 0xff5a12, emissiveIntensity: 1.5 });
    const beaconGeo = new THREE.RingGeometry(0.32, 0.42, 20).rotateX(-Math.PI / 2);

    const buildCraftedPickup = (def: WorldPickupDef): THREE.Group => {
      const prop = new THREE.Group();
      if (def.kind === 'book') {
        // Medieval leather-bound tome with recessed cream pages, raised spine & brass corner clasps
        const coverBot = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.025, 0.46), matLeather);
        const pages = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.075, 0.42), matParchment);
        pages.position.set(0.012, 0.05, 0);
        const coverTop = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.025, 0.46), matLeather);
        coverTop.position.y = 0.10;
        const spine = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.125, 0.46), matLeather);
        spine.position.set(-0.165, 0.05, 0);
        const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.09, 0.08), matBrass);
        clasp.position.set(0.175, 0.05, 0);
        const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.016, 12), matBrass);
        seal.position.set(0.01, 0.118, 0);
        prop.add(coverBot, pages, coverTop, spine, clasp, seal);
        prop.rotation.z = 0.14;
      } else if (def.kind === 'ore') {
        // Faceted dark slate boulder studded with gleaming silver crystal shards
        const baseRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), matRockDark);
        baseRock.scale.set(1.2, 0.72, 1.0);
        const c1 = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), matSilverVein);
        c1.position.set(0.08, 0.16, 0.04);
        c1.scale.set(0.7, 1.5, 0.7);
        c1.rotation.z = -0.25;
        const c2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), matSilverVein);
        c2.position.set(-0.10, 0.14, -0.05);
        c2.scale.set(0.7, 1.35, 0.7);
        c2.rotation.z = 0.35;
        prop.add(baseRock, c1, c2);
      } else if (def.kind === 'herb') {
        // Bound herbalist sprig of Pyrenean Frost-Lavender blossoms
        for (let k = 0; k < 5; k++) {
          const ang = (k / 5) * Math.PI * 2;
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.34, 6), matHerbLeaf);
          stem.position.set(Math.cos(ang) * 0.06, 0.14, Math.sin(ang) * 0.06);
          stem.rotation.set(Math.sin(ang) * 0.28, 0, -Math.cos(ang) * 0.28);
          const bloom = new THREE.Mesh(new THREE.DodecahedronGeometry(0.065, 0), matHerbBloom);
          bloom.position.set(Math.cos(ang) * 0.12, 0.30, Math.sin(ang) * 0.12);
          prop.add(stem, bloom);
        }
      } else if (def.kind === 'cask') {
        // Iron-hooped oak mulled-wine barrel
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.50, 12), matOak);
        body.position.y = 0.25;
        const hoop1 = new THREE.Mesh(new THREE.CylinderGeometry(0.252, 0.252, 0.045, 12), matIron);
        hoop1.position.y = 0.12;
        const hoop2 = new THREE.Mesh(new THREE.CylinderGeometry(0.252, 0.252, 0.045, 12), matIron);
        hoop2.position.y = 0.38;
        prop.add(body, hoop1, hoop2);
      } else if (def.kind === 'bounty') {
        // Anchored directly on the sculpted terrain_bounty_board GLB: add a subtle brass guild wax-seal click target (ZERO duplicate board!)
        const hitBox = new THREE.Mesh(
          new THREE.BoxGeometry(1.1, 1.8, 0.7),
          new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false })
        );
        hitBox.position.y = 0.9;
        const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 14), matBrass);
        seal.rotation.x = Math.PI / 2;
        seal.position.set(0, 1.38, 0.22);
        prop.add(hitBox, seal);
      } else {
        // Iron temple tripod brazier bowl with glowing hearth embers
        const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.26, 0.36, 8), matIron);
        stand.position.y = 0.18;
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.18, 0.22, 10), matIron);
        bowl.position.y = 0.42;
        const coals = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), matCoalGlow);
        coals.scale.set(1.1, 0.48, 1.1);
        coals.position.y = 0.52;
        prop.add(stand, bowl, coals);
      }
      prop.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) {
          c.castShadow = true;
          c.receiveShadow = true;
          c.userData = { pickupDef: def };
        }
      });
      return prop;
    };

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
      const ringColor =
        def.kind === 'book'
          ? 0xeab308
          : def.kind === 'ore'
          ? 0x38bdf8
          : def.kind === 'herb'
          ? 0xa855f7
          : def.kind === 'cask'
          ? 0xd97706
          : def.kind === 'bounty'
          ? 0xf59e0b
          : 0xf97316;

      const prop = buildCraftedPickup(def);
      const beacon = new THREE.Mesh(
        beaconGeo,
        new THREE.MeshBasicMaterial({
          color: ringColor,
          transparent: true,
          opacity: 0.52,
          side: THREE.DoubleSide,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -4,
        })
      );
      beacon.position.y = isFloatingKind ? -0.13 : 0.02;
      beacon.userData = { pickupDef: def };

      grp.add(prop, beacon);
      grp.position.set(def.x, baseY, def.z);
      grp.userData = { pickupDef: def };
      this.pickupsGroup.add(grp);
      this.pickupMeshes.set(def.id, { def, group: grp, baseY });
    }
  }

  private buildChimneySmoke(zone: WorldZoneData): void {
    if (zone.id !== 'overworld') return;
    const chimneys: Array<[number, number, number]> = [
      [83.2, 11.4, 41.5], [90.2, 11.2, 41.0], [110.2, 9.8, 48.5], [81.2, 9.6, 48.5],
      [84.6, 4.8, 138.8], [108.0, 4.2, 139.2], [89.8, 4.4, 161.0], [111.4, 4.6, 145.2],
      [47.0, 4.3, 139.0], [35.6, 4.2, 148.4],
    ];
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
    const puffGeo = new THREE.IcosahedronGeometry(0.42, 0);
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

  private buildZoneLights(zone: WorldZoneData): void {
    const addPt = (hex: number, x: number, y: number, z: number, intensity: number, dist: number, flicker = true) => {
      const l = new THREE.PointLight(hex, intensity, dist, 1.5);
      l.position.set(x, y, z);
      this.zoneLightsGroup.add(l);
      if (flicker) {
        this.flickerLights.push({ light: l, baseIntensity: intensity, phase: x * 0.7 + z * 1.1 });
      }
    };

    if (zone.id === 'overworld') {
      addPt(0xffb454, 96, 10.2, 48.5, 18, 22);
      addPt(0xc048ff, 96, 13.8, 32.8, 18, 14, false);
      addPt(0xffb454, 96, 4.2, 149.2, 22, 28);
      addPt(0xff8430, 107.5, 3.2, 139.5, 16, 16);
    } else if (zone.id === 'dungeon_mines') {
      addPt(0xffa43b, 14, 3.2, 20.5, 16, 15);
      addPt(0xff9c38, 10.5, 2.8, 15.5, 12, 13);
      addPt(0xff9c38, 17.5, 2.8, 15.5, 12, 13);
      addPt(0x38e8ff, 14, 3.2, 6.2, 22, 18, false);
      addPt(0x22d3ee, 9.2, 1.8, 13.5, 10, 12, false);
      addPt(0x22d3ee, 18.8, 1.8, 13.5, 10, 12, false);
    } else if (zone.id === 'dungeon_crypt') {
      addPt(0xffad42, 9.2, 3.4, 18.5, 18, 16);
      addPt(0xffad42, 18.8, 3.4, 18.5, 18, 16);
      addPt(0xff9e36, 8.2, 3.6, 11.5, 16, 15);
      addPt(0xff9e36, 19.8, 3.6, 11.5, 16, 15);
      addPt(0xff5e1a, 14, 2.2, 12.6, 26, 16);
      addPt(0xc048ff, 14, 4.6, 6.2, 24, 18, false);
    }
  }

  private buildLeyLines(zone: WorldZoneData): void {
    if (zone.id !== 'overworld' || !zone.leyLines?.length) return;
    for (const ley of zone.leyLines) {
      const from = new THREE.Vector3(ley.from[0], ley.from[1] + 2.2, ley.from[2]);
      const to = new THREE.Vector3(ley.to[0], ley.to[1] + 2.6, ley.to[2]);
      const mid = from.clone().lerp(to, 0.5);
      mid.y += 11;
      const curve = new THREE.QuadraticBezierCurve3(from, mid, to);
      const pts = curve.getPoints(24);
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const isCleansed = gameStore.state.cleansedHearths.includes(ley.id);
      const mat = new THREE.LineBasicMaterial({
        color: isCleansed ? 0x38bdf8 : 0xf97316,
        transparent: true,
        opacity: 0.65,
      });
      const line = new THREE.Line(geo, mat);
      line.matrixAutoUpdate = false;
      line.updateMatrix();
      this.leyLinesGroup.add(line);
    }
  }
}
