import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { HeroState } from '../core/types';
import { heroEquipmentVisuals } from '../engine/HeroEquipmentVisuals';
import { enhanceModelMaterials } from '../engine/MaterialEnhancer';

interface CachedHeroPreviewTemplate {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

/**
 * Lightweight singleton WebGL 3D Paper-Doll Viewer mounted inside the Armory modal.
 * - Renders the ACTUAL animated 3D hero playing their Idle clip with their LIVE equipped
 *   Weapon, Armor, Relic, Ring, and Tempering sheen!
 * - Supports smooth pointer-drag 360° turntable rotation.
 * - Uses ONE shared WebGLRenderer singleton and pauses immediately when closed (0 GPU cost during play!).
 */
class ArmoryPreview3DController {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private heroPivot: THREE.Group;
  private loader: GLTFLoader;
  private cache = new Map<string, Promise<CachedHeroPreviewTemplate>>();

  private currentAsset: string | null = null;
  private currentHeroRoot: THREE.Group | null = null;
  private currentHeroClassId: string | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private activeAction: THREE.AnimationAction | null = null;
  private previewStance: 'explore' | 'combat' = 'explore';
  private rafId: number | null = null;
  private lastTs = 0;
  private loadReqId = 0;

  private yaw = -0.22;
  private dragging = false;
  private dragStartX = 0;
  private dragStartYaw = 0;
  private mountedHost: HTMLElement | null = null;

  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 240 / 310, 0.1, 20);
    this.camera.position.set(0, 1.18, 3.65);
    this.camera.lookAt(0, 0.86, 0);

    // Warm Pyrenean armory studio 3-point lighting
    const hemi = new THREE.HemisphereLight(0xeef4ff, 0x3b2c20, 1.15);
    const key = new THREE.DirectionalLight(0xfff1dc, 2.0);
    key.position.set(2.4, 3.4, 2.8);
    const fill = new THREE.DirectionalLight(0x9ec5ff, 0.78);
    fill.position.set(-2.5, 1.8, 2.0);
    const rim = new THREE.DirectionalLight(0xffb86c, 1.35);
    rim.position.set(-1.0, 2.8, -2.6);
    this.scene.add(hemi, key, fill, rim);

    this.heroPivot = new THREE.Group();
    this.scene.add(this.heroPivot);

    this.loader = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath('./draco/');
    this.loader.setDRACOLoader(draco);
  }

  private ensureRenderer(): THREE.WebGLRenderer | null {
    if (this.renderer) return this.renderer;
    try {
      const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      r.outputColorSpace = THREE.SRGBColorSpace;
      r.toneMapping = THREE.ACESFilmicToneMapping;
      r.toneMappingExposure = 1.14;
      r.domElement.className = 'armory-3d-canvas';
      r.domElement.style.width = '100%';
      r.domElement.style.height = '100%';
      r.domElement.style.display = 'block';
      r.domElement.style.cursor = 'grab';
      r.domElement.title = 'Drag to rotate hero';
      this.bindDrag(r.domElement);
      this.renderer = r;
      return r;
    } catch {
      return null;
    }
  }

  private bindDrag(el: HTMLCanvasElement): void {
    el.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.dragStartX = e.clientX;
      this.dragStartYaw = this.yaw;
      el.style.cursor = 'grabbing';
      el.setPointerCapture?.(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.yaw = this.dragStartYaw + (e.clientX - this.dragStartX) * 0.012;
    });
    const endDrag = () => {
      this.dragging = false;
      el.style.cursor = 'grab';
    };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
  }

  private loadHeroTemplate(assetName: string): Promise<CachedHeroPreviewTemplate> {
    let p = this.cache.get(assetName);
    if (!p) {
      p = new Promise((resolve, reject) => {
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
      this.cache.set(assetName, p);
    }
    return p;
  }

  public mount(
    host: HTMLElement,
    hero: HeroState,
    temperedLevels: Record<string, number>,
    fallbackImg?: HTMLImageElement | null
  ): void {
    const renderer = this.ensureRenderer();
    if (!renderer) return;

    this.mountedHost = host;
    const rect = host.getBoundingClientRect();
    const w = Math.max(180, Math.round(rect.width || 220));
    const h = Math.max(220, Math.round(rect.height || 270));
    renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    if (renderer.domElement.parentElement !== host) {
      host.innerHTML = '';
      host.appendChild(renderer.domElement);
    }

    this.currentHeroClassId = hero.classId;
    this.updateCameraFraming();

    const sameAsset = this.currentAsset === hero.modelAsset && this.currentHeroRoot !== null;
    if (sameAsset && this.currentHeroRoot) {
      heroEquipmentVisuals.syncHero(this.currentHeroRoot, hero, temperedLevels);
      this.applyPreviewStance(0.24);
      if (fallbackImg) fallbackImg.style.opacity = '0';
      this.startLoop();
      return;
    }

    const reqId = ++this.loadReqId;
    this.clearCurrentHero();
    this.currentAsset = hero.modelAsset;
    this.yaw = -0.22;

    this.loadHeroTemplate(hero.modelAsset)
      .then(({ scene: tpl, animations }) => {
        if (reqId !== this.loadReqId || !this.mountedHost) return;
        const clone = SkeletonUtils.clone(tpl) as THREE.Group;
        clone.traverse((c) => {
          if ((c as THREE.SkinnedMesh).isSkinnedMesh) c.frustumCulled = false;
        });
        this.heroPivot.add(clone);
        this.currentHeroRoot = clone;

        if (animations.length > 0) {
          this.mixer = new THREE.AnimationMixer(clone);
          this.actions.clear();
          for (const clip of animations) {
            const clean = clip.name.replace(/\.\d+$/, '').trim().toLowerCase();
            this.actions.set(clean, this.mixer.clipAction(clip));
          }
          this.applyPreviewStance(0);
          this.mixer.update(0.01);
        }

        heroEquipmentVisuals.syncHero(clone, hero, temperedLevels, () => {
          if (reqId === this.loadReqId && fallbackImg) {
            fallbackImg.style.opacity = '0';
          }
        });
        this.startLoop();
      })
      .catch(() => {
        // Keep static portrait fallback visible if WebGL load fails
      });
  }

  public getStance(): 'explore' | 'combat' {
    return this.previewStance;
  }

  public setStance(stance: 'explore' | 'combat'): void {
    if (this.previewStance === stance) return;
    this.previewStance = stance;
    this.updateCameraFraming();
    this.applyPreviewStance(0.30);
  }

  public toggleStance(): 'explore' | 'combat' {
    const next = this.previewStance === 'explore' ? 'combat' : 'explore';
    this.setStance(next);
    return next;
  }

  private updateCameraFraming(): void {
    // Rogue now stands naturally upright in Explore stance and crouches low ONLY in Combat stance!
    const crouchedRogue = this.currentHeroClassId === 'rogue' && this.previewStance === 'combat';
    this.camera.position.set(0, crouchedRogue ? 0.96 : 1.16, crouchedRogue ? 3.15 : 3.55);
    this.camera.lookAt(0, crouchedRogue ? 0.68 : 0.88, 0);
  }

  private applyPreviewStance(fadeSec: number): void {
    if (!this.mixer || this.actions.size === 0) return;
    const preferred =
      this.previewStance === 'combat'
        ? ['combatidle', 'exploreidle', 'idle']
        : ['exploreidle', 'idle', 'combatidle'];
    let nextAct: THREE.AnimationAction | undefined;
    for (const k of preferred) {
      nextAct = this.actions.get(k);
      if (nextAct) break;
    }
    if (!nextAct) nextAct = this.actions.values().next().value;
    if (!nextAct || nextAct === this.activeAction) return;

    nextAct.reset();
    nextAct.setLoop(THREE.LoopRepeat, Infinity);
    nextAct.enabled = true;
    nextAct.setEffectiveWeight(1);
    nextAct.play();
    if (this.activeAction && fadeSec > 0) {
      this.activeAction.crossFadeTo(nextAct, fadeSec, true);
    } else if (this.activeAction) {
      this.activeAction.stop();
    }
    this.activeAction = nextAct;
  }

  public unmount(): void {
    this.mountedHost = null;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.renderer && this.renderer.domElement.parentElement) {
      this.renderer.domElement.parentElement.removeChild(this.renderer.domElement);
    }
  }

  private clearCurrentHero(): void {
    if (this.mixer) {
      this.mixer.stopAllAction();
      if (this.currentHeroRoot) this.mixer.uncacheRoot(this.currentHeroRoot);
      this.mixer = null;
    }
    this.actions.clear();
    this.activeAction = null;
    if (this.currentHeroRoot) {
      heroEquipmentVisuals.disposeHero(this.currentHeroRoot);
      this.heroPivot.remove(this.currentHeroRoot);
      this.currentHeroRoot = null;
    }
  }

  private startLoop(): void {
    if (this.rafId !== null) return;
    this.lastTs = performance.now();
    const tick = (now: number) => {
      if (!this.mountedHost || !this.renderer || !this.renderer.domElement.isConnected) {
        this.rafId = null;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
      this.lastTs = now;

      if (!this.dragging) {
        // Subtle living turntable sway when idle
        this.heroPivot.rotation.y = this.yaw + Math.sin(now * 0.0007) * 0.14;
      } else {
        this.heroPivot.rotation.y = this.yaw;
      }

      this.mixer?.update(dt);
      heroEquipmentVisuals.update(now * 0.001);
      this.renderer.render(this.scene, this.camera);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }
}

export const armoryPreview3D = new ArmoryPreview3DController();
