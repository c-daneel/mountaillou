import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { WorldData, WorldInstance, WorldRegionData, WorldZoneData, ZoneId } from '../core/types';
import { getZoneHeight } from './Pathfinding';
import { enhanceModelMaterials } from './MaterialEnhancer';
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

export class WorldStreamer {
  private readonly scene: THREE.Scene;
  private readonly loader = new GLTFLoader();
  private readonly modelCache = new Map<string, Promise<THREE.Group>>();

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
  private smokePuffs: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number; speed: number }> = [];
  private flickerLights: Array<{ light: THREE.PointLight; baseIntensity: number; phase: number }> = [];
  private pickupsGroup = new THREE.Group();
  private pickupMeshes = new Map<string, { def: WorldPickupDef; group: THREE.Group; baseY: number }>();
  private snowGroup = new THREE.Group();
  private snowMotes: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number; speed: number }> = [];
  private hoverTileMesh: THREE.Mesh;
  private leyLinesGroup = new THREE.Group();
  private propsGroup = new THREE.Group();
  private partyGroup = new THREE.Group();
  private combatOverlayGroup = new THREE.Group();

  private spawnedProps: SpawnedProp[] = [];
  private heroMeshes: THREE.Group[] = [];
  private heroRings: THREE.Mesh[] = [];
  private raycaster = new THREE.Raycaster();
  private lastStreamCheck = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.worldRoot.add(this.leyLinesGroup);
    this.worldRoot.add(this.zoneLightsGroup);
    this.worldRoot.add(this.smokeGroup);
    this.worldRoot.add(this.snowGroup);
    this.worldRoot.add(this.pickupsGroup);
    this.worldRoot.add(this.propsGroup);
    this.worldRoot.add(this.partyGroup);
    this.worldRoot.add(this.combatOverlayGroup);

    // Crisp 1x1 tabletop tile hover cursor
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
    const h = getZoneHeight(this.activeZone, rx, rz);
    this.hoverTileMesh.position.set(rx, h + 0.08, rz);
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

    // Clear previous zone geometry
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
    this.smokePuffs = [];
    this.snowGroup.clear();
    this.snowMotes = [];
    this.pickupsGroup.clear();
    this.pickupMeshes.clear();
    this.flickerLights = [];
    this.hoverTileMesh.visible = false;
    this.leyLinesGroup.clear();
    this.combatOverlayGroup.clear();
    this.propsGroup.clear();
    this.spawnedProps = [];

    // 1. Sculpted 3D Beveled Tabletop Tile Chunks with Procedural PBR Biome Atlas
    const built = buildTabletopTerrainChunks(zone, gameStore.state.settings.showGrid);
    this.terrainGroup = built.group;
    this.terrainMaterial = built.material;
    this.setTerrainGridVisible = built.setGridVisible;
    this.worldRoot.add(this.terrainGroup);

    // 2. Shimmering Animated Water Surface (Deep Jade-Turquoise Pyrenean River + Clipped Karst Cavern Lake)
    if (zone.id === 'overworld' || zone.id === 'dungeon_mines') {
      const isMine = zone.id === 'dungeon_mines';
      // Clip subterranean karst water strictly inside the cutaway cavern shell [4.4..23.6] so ZERO cyan peeks outside!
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
            for (int i = 0; i < 4; i++) {
              v += a * vnoise(p);
              p = rot * p * 2.04 + vec2(17.3, 9.2);
              a *= 0.5;
            }
            return v;
          }

          void main() {
            vec2 p = vWPos.xz;
            float t = uTime * 0.55;
            // Domain-warped organic flowing Pyrenean mountain stream (ZERO periodic polka dots!)
            vec2 flow = vec2(t * 0.18, -t * 0.62);
            vec2 q = vec2(
              fbm(p * 0.55 + flow),
              fbm(p * 0.55 + vec2(5.2, 1.3) + flow * 0.85)
            );
            float body = fbm(p * 0.88 + q * 1.45 + flow * 1.25);
            // Delicate stretched current streaks & fine golden-hour surface sheen
            float streak = fbm(vec2(p.x * 1.9, p.y * 0.95) + q * 1.6 + flow * 1.9);
            float micro = vnoise(p * 4.5 + q * 2.2 - vec2(0.0, t * 1.8));
            float foam = smoothstep(0.69, 0.86, streak) * 0.28 + smoothstep(0.84, 0.96, micro * streak) * 0.22;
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
      this.worldRoot.add(this.waterMesh);
    }

    // 2b. Atmospheric Dynamic PointLights + Gentle Village Chimney Hearth-Smoke Plumes + Alpine Snow + World Pickups!
    this.buildZoneLights(zone);
    this.buildChimneySmoke(zone);
    this.buildAlpineSnow(zone);
    this.buildInteractivePickups(zone);

    // 3. Seven Hearths Ley-Lines
    this.buildLeyLines(zone);
    this.leyLinesGroup.visible = gameStore.state.settings.showLeyLines;

    // 5. Register Zone Instances (skip static atlas fantasy_* heroes)
    zone.instances.forEach((inst, idx) => {
      if (inst.asset.startsWith('fantasy_')) return;
      const defeatedKey = `${zone.id}:${idx}`;
      if (inst.asset.startsWith('enemy_') && gameStore.state.defeatedEnemyKeys.includes(defeatedKey)) {
        return;
      }

      const kind = this.classifyInstance(inst);
      const holder = new THREE.Group();
      // Preserve explicit Y for bridges, floating boats, jetties, waterfalls, rampart guards & dungeon shells.
      const keepExplicitY =
        zone.id !== 'overworld' ||
        (inst.asset === 'npc_city_guard' && (inst.label || '').includes('Rampart')) ||
        inst.asset === 'terrain_stone_bridge' ||
        inst.asset === 'terrain_river_rowboat' ||
        inst.asset === 'prop_wooden_dock_pier' ||
        inst.asset === 'kit_mill_waterfall_weir' ||
        inst.asset === 'kit_river_cascade_falls' ||
        inst.asset === 'kit_stepping_stone_ford' ||
        inst.asset === 'foliage_river_reeds_lilies';
      let snappedY = keepExplicitY ? inst.y : getTerrainHeightExact(zone, inst.x, inst.z);
      // Organic hillside root-seating for alpine trees, rocks & foliage so downhill bases never hover on steep slopes!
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
        const sr = (inst.asset === 'terrain_boulder_outcrop' || inst.asset.startsWith('rock_')) ? 1.05 : inst.asset.startsWith('foliage_') ? 0.55 : 0.72;
        const minN = Math.min(
          getTerrainHeightExact(zone, inst.x - sr, inst.z),
          getTerrainHeightExact(zone, inst.x + sr, inst.z),
          getTerrainHeightExact(zone, inst.x, inst.z - sr),
          getTerrainHeightExact(zone, inst.x, inst.z + sr)
        );
        const drop = Math.max(0, snappedY - minN);
        snappedY -= Math.min(0.68, drop * 0.72);
      }
      holder.position.set(inst.x, snappedY, inst.z);
      holder.rotation.y = inst.yaw;
      holder.userData = { entityKind: kind, instanceIndex: idx, instance: inst };

      // Add subtle tabletop base beacon for interactive NPCs, enemies, hearths, chests, portals
      if (kind !== 'prop') {
        const ringColor =
          kind === 'enemy'
            ? 0xef4444
            : kind === 'npc'
            ? 0xf59e0b
            : kind === 'hearth'
            ? 0x38bdf8
            : kind === 'portal'
            ? 0xa855f7
            : 0xfacc15;
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.45, 0.62, 24),
          new THREE.MeshBasicMaterial({
            color: ringColor,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.72,
          })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.06;
        ring.userData = { entityKind: kind, instanceIndex: idx, instance: inst };
        holder.add(ring);
      }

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

    this.lastStreamCheck = 0;
  }

  public rebuildPartyMiniatures(): void {
    this.partyGroup.clear();
    this.heroMeshes = [];
    this.heroRings = [];

    gameStore.state.party.forEach((hero, idx) => {
      const holder = new THREE.Group();
      const y = this.activeZone ? getZoneHeight(this.activeZone, hero.gridX, hero.gridZ) : 7.5;
      holder.position.set(hero.gridX, y, hero.gridZ);

      // Selection ring
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.48, 0.68, 28),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(hero.accentColor),
          side: THREE.DoubleSide,
          transparent: true,
          opacity: idx === gameStore.state.selectedHeroIndex ? 0.95 : 0.45,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.08;
      holder.add(ring);
      this.heroRings.push(ring);

      this.partyGroup.add(holder);
      this.heroMeshes.push(holder);

      this.loadModelClone(hero.modelAsset).then((mesh) => {
        // Ensure clean orientation & tabletop miniature scale
        mesh.scale.setScalar(1.0);
        holder.add(mesh);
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
    for (const sp of this.smokePuffs) {
      const cycle = (timeSec * sp.speed + sp.phase) % 1.0;
      sp.mesh.position.set(
        sp.baseX + Math.sin(cycle * 3.2 + sp.phase) * 0.35 + cycle * 0.65,
        sp.baseY + cycle * 2.8,
        sp.baseZ - cycle * 0.35
      );
      const sc = 0.24 + cycle * 0.72;
      sp.mesh.scale.setScalar(sc);
      const mat = sp.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.sin(cycle * Math.PI) * 0.24;
    }
    if (this.snowGroup.visible) {
      for (const sm of this.snowMotes) {
        const cyc = (timeSec * sm.speed + sm.phase) % 1.0;
        sm.mesh.position.set(
          sm.baseX + Math.sin(timeSec * 1.1 + sm.phase * 6.28) * 1.4,
          sm.baseY + (1 - cyc) * 10.5,
          sm.baseZ + Math.cos(timeSec * 0.9 + sm.phase * 6.28) * 1.1
        );
      }
    }
    for (const entry of this.pickupMeshes.values()) {
      if (!entry.group.visible) continue;
      entry.group.position.y = entry.baseY + Math.sin(timeSec * 3.0 + entry.def.x) * 0.1;
      entry.group.rotation.y = timeSec * 0.9;
    }
    // Subtle idle breathing on NPCs & hovering float on River Wraiths / Gargoyles!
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
      const targetY = getZoneHeight(this.activeZone, hero.gridX, hero.gridZ);
      holder.position.x = hero.gridX;
      holder.position.z = hero.gridZ;
      holder.position.y = targetY;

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
    if (entry) {
      entry.group.visible = false;
    }
  }

  public forceStreamNow(focusX: number, focusZ: number): void {
    this.lastStreamCheck = 0;
    this.updateStreaming(focusX, focusZ, performance.now() + 500, 120);
  }

  /**
   * Streams 3D GLB assets within active visibility radius of the camera focus / party,
   * keeping FPS high and memory light across the 192×192 world.
   */
  public updateStreaming(focusX: number, focusZ: number, nowMs: number, batchLimit = 18): void {
    if (nowMs - this.lastStreamCheck < 200) return;
    this.lastStreamCheck = nowMs;

    const loadRadius = this.activeZone.id === 'overworld' ? 54 : 40;
    const hideRadius = this.activeZone.id === 'overworld' ? 68 : 48;
    let queued = 0;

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
            })
            .catch(() => {
              entry.loading = false;
            });
        }
      } else if (d > hideRadius) {
        entry.group.visible = false;
      }
    }
  }

  public pickAtNDC(ndcX: number, ndcY: number, camera: THREE.Camera): PickedWorldEntity | null {
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);

    // 0. Check physical interactive World Pickups (Lore Books, Ore, Herbs, Cask, Bounty Board, Crypt Braziers)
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

    // 1. Check interactive entities first (NPCs, enemies, hearths, chests, portals)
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

    // 2. Fall back to terrain ground click across 32x32 tabletop chunks
    if (this.terrainGroup) {
      const groundHits = this.raycaster.intersectObjects(this.terrainGroup.children, false);
      if (groundHits.length > 0) {
        return {
          kind: 'ground',
          point: groundHits[0].point,
        };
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
    // Subterranean Hearth-Stone in Silver Mines maps to Hearth #5; Crypt Convergence Obelisk maps to 99 (climax obelisk)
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

  private loadModelClone(assetName: string): Promise<THREE.Group> {
    let promise = this.modelCache.get(assetName);
    if (!promise) {
      promise = new Promise<THREE.Group>((resolve, reject) => {
        this.loader.load(
          `./models/${assetName}.glb`,
          (gltf) => {
            const root = gltf.scene;
            enhanceModelMaterials(root, assetName);
            resolve(root);
          },
          undefined,
          (err) => reject(err)
        );
      });
      this.modelCache.set(assetName, promise);
    }
    return promise.then((template) => template.clone(true));
  }

  private buildAlpineSnow(zone: WorldZoneData): void {
    this.snowGroup.visible = gameStore.state.settings.snowFlurries;
    if (zone.id !== 'overworld') return;
    // Gentle alpine snow flurries drifting over High Shepherd Passes & Watchtower Ridge
    const snowZones: Array<[number, number, number]> = [
      [34, 34, 18],
      [160, 34, 16],
    ];
    const moteGeo = new THREE.OctahedronGeometry(0.09, 0);
    const moteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.72 });
    for (const [cx, cz, rad] of snowZones) {
      for (let i = 0; i < 26; i++) {
        const angle = (i / 26) * Math.PI * 2 + i * 0.7;
        const r = ((i * 37) % 100) / 100 * rad;
        const bx = cx + Math.cos(angle) * r;
        const bz = cz + Math.sin(angle) * r;
        const by = getZoneHeight(zone, bx, bz);
        const m = new THREE.Mesh(moteGeo, moteMat);
        this.snowGroup.add(m);
        this.snowMotes.push({
          mesh: m,
          baseX: bx,
          baseY: by,
          baseZ: bz,
          phase: (i * 0.19) % 1,
          speed: 0.09 + (i % 4) * 0.02,
        });
      }
    }
  }

  private buildInteractivePickups(zone: WorldZoneData): void {
    const ALL_PICKUPS: WorldPickupDef[] = [
      // Physical Lore Books & Notes placed on clean, open, dry tiles at their exact story regions!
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
      { id: 'pk_book_18', zone: 'overworld', region: 'valfoix', kind: 'book', x: 85, z: 154, label: "Anselme's Apothecary Compendium", bookId: 'book_18_apothecary_compendium' },
      { id: 'pk_book_19', zone: 'overworld', region: 'valfoix', kind: 'book', x: 100, z: 150, label: "Jaufre's Troubadour Songbook", bookId: 'book_19_troubadour_songbook' },
      { id: 'pk_book_20', zone: 'overworld', region: 'valfoix', kind: 'book', x: 96, z: 136, label: "Sergeant Arnaud's Watch Log", bookId: 'book_20_arnaud_watch_log' },
      { id: 'pk_book_07', zone: 'dungeon_mines', region: 'dungeon_mines', kind: 'book', x: 9, z: 22, label: "Miner's Silver Confession", bookId: 'book_07_miner_confession' },
      { id: 'pk_book_14', zone: 'dungeon_crypt', region: 'dungeon_crypt', kind: 'book', x: 14, z: 16, label: "Father Bernard's Confession", bookId: 'book_14_bernards_confession' },
      // Gatherable Resource Nodes, Gaston's Cask, Valfoix Bounty Board & Crypt Braziers!
      { id: 'pk_herb_lavender_1', zone: 'overworld', region: 'shepherd_passes', kind: 'herb', x: 37, z: 35, label: 'Frost-Lavender Clump', itemId: 'mat_frost_lavender', qty: 2 },
      { id: 'pk_herb_ironroot_1', zone: 'overworld', region: 'hamlet_switchback', kind: 'herb', x: 76, z: 68, label: 'Alpine Ironroot Cluster', itemId: 'mat_ironroot', qty: 2 },
      { id: 'pk_herb_lavender_2', zone: 'overworld', region: 'wheat_farms', kind: 'herb', x: 52, z: 146, label: 'Meadow Frost-Lavender', itemId: 'mat_frost_lavender', qty: 2 },
      { id: 'pk_cask_gaston', zone: 'overworld', region: 'pine_crossroads', kind: 'cask', x: 95, z: 97, label: "Gaston's Mulled-Wine Cask", itemId: 'qst_gaston_cask', qty: 1 },
      { id: 'pk_ore_surface', zone: 'overworld', region: 'silver_mines', kind: 'ore', x: 157, z: 155, label: 'Roman Silver Ore Vein', itemId: 'mat_roman_silver_ore', qty: 2 },
      { id: 'pk_ore_cavern', zone: 'dungeon_mines', region: 'dungeon_mines', kind: 'ore', x: 8, z: 16, label: 'Pure Argentite Vein', itemId: 'mat_roman_silver_ore', qty: 2 },
      { id: 'pk_bounty_valfoix', zone: 'overworld', region: 'valfoix', kind: 'bounty', x: 93, z: 149, label: 'Valfoix Market Bounty Board' },
      { id: 'pk_crypt_brazier_w', zone: 'dungeon_crypt', region: 'dungeon_crypt', kind: 'brazier', x: 13, z: 16, label: 'Ancient Crypt Hearth Brazier' },
      { id: 'pk_crypt_brazier_e', zone: 'dungeon_crypt', region: 'dungeon_crypt', kind: 'brazier', x: 15, z: 16, label: 'Ancient Crypt Hearth Brazier' },
    ];

    for (const def of ALL_PICKUPS) {
      if (def.zone !== zone.id) continue;
      const key = `${zone.id}:${def.id}`;
      if (def.kind !== 'bounty' && def.kind !== 'brazier' && gameStore.state.collectedPickupKeys.includes(key)) {
        continue;
      }

      const grp = new THREE.Group();
      const baseY = getZoneHeight(zone, def.x, def.z) + 0.35;
      const color =
        def.kind === 'book'
          ? 0xfbbf24
          : def.kind === 'ore'
          ? 0x38bdf8
          : def.kind === 'herb'
          ? 0xa855f7
          : def.kind === 'cask'
          ? 0xb45309
          : def.kind === 'bounty'
          ? 0xf59e0b
          : 0xf97316;

      const geo =
        def.kind === 'book'
          ? new THREE.BoxGeometry(0.42, 0.12, 0.56)
          : def.kind === 'ore'
          ? new THREE.OctahedronGeometry(0.32, 0)
          : def.kind === 'cask'
          ? new THREE.CylinderGeometry(0.28, 0.28, 0.55, 10)
          : def.kind === 'bounty'
          ? new THREE.BoxGeometry(0.7, 0.9, 0.14)
          : def.kind === 'brazier'
          ? new THREE.CylinderGeometry(0.35, 0.24, 0.55, 8)
          : new THREE.DodecahedronGeometry(0.26, 0);

      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.45,
          roughness: 0.35,
          metalness: def.kind === 'ore' ? 0.8 : 0.15,
        })
      );
      mesh.userData = { pickupDef: def };

      const beacon = new THREE.Mesh(
        new THREE.RingGeometry(0.34, 0.46, 20).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, side: THREE.DoubleSide })
      );
      beacon.position.y = -0.26;
      beacon.userData = { pickupDef: def };

      grp.add(mesh, beacon);
      grp.position.set(def.x, baseY, def.z);
      grp.userData = { pickupDef: def };
      this.pickupsGroup.add(grp);
      this.pickupMeshes.set(def.id, { def, group: grp, baseY });
    }
  }

  private buildChimneySmoke(zone: WorldZoneData): void {
    if (zone.id !== 'overworld') return;
    // Soft sunlit woodsmoke puffs drifting upward from key Montaillou, Valfoix & Farmstead cottage chimneys!
    const chimneys: Array<[number, number, number]> = [
      [83.2, 11.4, 41.5], [90.2, 11.2, 41.0], [110.2, 9.8, 48.5], [81.2, 9.6, 48.5],
      [84.6, 4.8, 138.8], [108.0, 4.2, 139.2], [89.8, 4.4, 161.0], [111.4, 4.6, 145.2],
      [47.0, 4.3, 139.0], [35.6, 4.2, 148.4],
    ];
    const puffGeo = new THREE.IcosahedronGeometry(0.42, 1);
    for (let c = 0; c < chimneys.length; c++) {
      const [bx, by, bz] = chimneys[c];
      for (let k = 0; k < 4; k++) {
        const mat = new THREE.MeshBasicMaterial({
          color: 0xe6dfd4,
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
        });
        const m = new THREE.Mesh(puffGeo, mat);
        m.position.set(bx, by, bz);
        this.smokeGroup.add(m);
        this.smokePuffs.push({
          mesh: m,
          baseX: bx,
          baseY: by,
          baseZ: bz,
          phase: (k / 4) + c * 0.17,
          speed: 0.14 + (c % 3) * 0.02,
        });
      }
    }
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
      // Warm inviting lantern & hearth light pools inside Montaillou & Valfoix plazas!
      addPt(0xffb454, 96, 10.2, 48.5, 18, 22);
      addPt(0xc048ff, 96, 13.8, 32.8, 18, 14, false); // Château Crypt Grate eerie violet glow
      addPt(0xffb454, 96, 4.2, 149.2, 22, 28); // Valfoix Grand Fountain Square
      addPt(0xff8430, 107.5, 3.2, 139.5, 16, 16); // Master Guilhem's Forge glow
    } else if (zone.id === 'dungeon_mines') {
      // Warm Roman mine lanterns along south entry & bridgehead
      addPt(0xffa43b, 14, 3.2, 20.5, 16, 15);
      addPt(0xff9c38, 10.5, 2.8, 15.5, 12, 13);
      addPt(0xff9c38, 17.5, 2.8, 15.5, 12, 13);
      // Luminous turquoise-cyan subterranean karst lake & crystal dais glow
      addPt(0x38e8ff, 14, 3.2, 6.2, 22, 18, false);
      addPt(0x22d3ee, 9.2, 1.8, 13.5, 10, 12, false);
      addPt(0x22d3ee, 18.8, 1.8, 13.5, 10, 12, false);
    } else if (zone.id === 'dungeon_crypt') {
      // Dramatic warm golden candlelight flanking the Gothic nave & choir galleries
      addPt(0xffad42, 9.2, 3.4, 18.5, 18, 16);
      addPt(0xffad42, 18.8, 3.4, 18.5, 18, 16);
      addPt(0xff9e36, 8.2, 3.6, 11.5, 16, 15);
      addPt(0xff9e36, 19.8, 3.6, 11.5, 16, 15);
      // Blazing molten-ember central pit + glowing purple-crimson stained-glass rose apse!
      addPt(0xff5e1a, 14, 2.2, 12.6, 26, 16);
      addPt(0xc048ff, 14, 4.6, 6.2, 24, 18, false);
    }
  }

  private buildLeyLines(zone: WorldZoneData): void {
    if (!zone.leyLines?.length) return;
    for (const ley of zone.leyLines) {
      const from = new THREE.Vector3(ley.from[0], ley.from[1] + 2.2, ley.from[2]);
      const to = new THREE.Vector3(ley.to[0], ley.to[1] + 2.6, ley.to[2]);
      const mid = from.clone().lerp(to, 0.5);
      mid.y += 11;
      const curve = new THREE.QuadraticBezierCurve3(from, mid, to);
      const pts = curve.getPoints(32);
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const isCleansed = gameStore.state.cleansedHearths.includes(ley.id);
      const mat = new THREE.LineBasicMaterial({
        color: isCleansed ? 0x38bdf8 : 0xf97316,
        transparent: true,
        opacity: 0.65,
      });
      this.leyLinesGroup.add(new THREE.Line(geo, mat));
    }
  }
}
