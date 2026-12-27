import * as THREE from 'three';
import { preloadCharacterAssets } from '../char/charAssets';
import type { CharacterActorHandle } from '../char/characterActor';
import { createCharacterActor, resolveHeroPreset } from '../char/characterPresets';
import type { HeroState } from '../core/types';

/** Singleton WebGL 3D Paper-Doll Viewer mounted inside the Armory modal. */
class ArmoryPreview3DController {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(34, 240 / 310, 0.1, 20);
  private heroPivot = new THREE.Group();
  private currentAsset: string | null = null;
  private currentHeroClassId: string | null = null;
  private currentActor: CharacterActorHandle | null = null;
  private currentSig = '';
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
    this.camera.position.set(0, 1.16, 3.55);
    this.camera.lookAt(0, 0.88, 0);
    const hemi = new THREE.HemisphereLight(0xeef4ff, 0x3b2c20, 1.2);
    const key = new THREE.DirectionalLight(0xfff1dc, 2.05);
    key.position.set(2.4, 3.4, 2.8);
    const fill = new THREE.DirectionalLight(0x9ec5ff, 0.8);
    fill.position.set(-2.5, 1.8, 2.0);
    const rim = new THREE.DirectionalLight(0xffb86c, 1.35);
    rim.position.set(-1.0, 2.8, -2.6);
    this.scene.add(hemi, key, fill, rim, this.heroPivot);
  }

  private ensureRenderer(): THREE.WebGLRenderer | null {
    if (this.renderer) return this.renderer;
    try {
      const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      r.outputColorSpace = THREE.SRGBColorSpace;
      r.toneMapping = THREE.ACESFilmicToneMapping;
      r.toneMappingExposure = 1.14;
      const el = r.domElement;
      el.className = 'armory-3d-canvas';
      Object.assign(el.style, { width: '100%', height: '100%', display: 'block', cursor: 'grab' });
      el.title = 'Drag to rotate hero';
      el.addEventListener('pointerdown', (e) => {
        this.dragging = true;
        this.dragStartX = e.clientX;
        this.dragStartYaw = this.yaw;
        el.style.cursor = 'grabbing';
        el.setPointerCapture?.(e.pointerId);
      });
      el.addEventListener('pointermove', (e) => {
        if (this.dragging) this.yaw = this.dragStartYaw + (e.clientX - this.dragStartX) * 0.012;
      });
      const end = () => { this.dragging = false; el.style.cursor = 'grab'; };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      return (this.renderer = r);
    } catch { return null; }
  }

  private computeSig(hero: HeroState, t: Record<string, number>): string {
    return `${hero.classId}|w:${hero.weaponId}:${t[hero.weaponId] ?? 0}|a:${hero.armorId}:${t[hero.armorId] ?? 0}|rel:${hero.relicId ?? ''}|rng:${hero.ringId ?? ''}`;
  }

  public mount(host: HTMLElement, hero: HeroState, tempered: Record<string, number>, fallbackImg?: HTMLImageElement | null): void {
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
    const sig = this.computeSig(hero, tempered);
    if (this.currentAsset === hero.modelAsset && this.currentActor) {
      if (this.currentSig !== sig && this.currentActor.rebuildEquipment) {
        this.currentSig = sig;
        this.currentActor.rebuildEquipment(resolveHeroPreset(hero.classId, hero, tempered));
      }
      this.currentActor.setCombatMode(this.previewStance === 'combat');
      if (fallbackImg) fallbackImg.style.opacity = '0';
      this.startLoop();
      return;
    }

    const reqId = ++this.loadReqId;
    if (this.currentActor) {
      this.heroPivot.remove(this.currentActor.root);
      this.currentActor.dispose();
      this.currentActor = null;
    }
    this.currentAsset = hero.modelAsset;
    this.currentSig = sig;
    this.yaw = -0.22;

    preloadCharacterAssets().then((bundle) => {
      if (reqId !== this.loadReqId || !this.mountedHost) return;
      const actor = createCharacterActor(bundle, hero.modelAsset, hero, tempered);
      actor.setCombatMode(this.previewStance === 'combat');
      this.heroPivot.add(actor.root);
      this.currentActor = actor;
      actor.update(0.016, performance.now() * 0.001, this.heroPivot);
      if (fallbackImg) fallbackImg.style.opacity = '0';
      this.startLoop();
    }).catch(() => {});
  }

  public getStance(): 'explore' | 'combat' { return this.previewStance; }

  public setStance(stance: 'explore' | 'combat'): void {
    if (this.previewStance === stance) return;
    this.previewStance = stance;
    this.updateCameraFraming();
    this.currentActor?.setCombatMode(stance === 'combat');
  }

  public toggleStance(): 'explore' | 'combat' {
    const next = this.previewStance === 'explore' ? 'combat' : 'explore';
    this.setStance(next);
    return next;
  }

  private updateCameraFraming(): void {
    const crouch = this.currentHeroClassId === 'rogue' && this.previewStance === 'combat';
    this.camera.position.set(0, crouch ? 0.96 : 1.16, crouch ? 3.15 : 3.55);
    this.camera.lookAt(0, crouch ? 0.68 : 0.88, 0);
  }

  public unmount(): void {
    this.mountedHost = null;
    if (this.rafId !== null) { cancelAnimationFrame(this.rafId); this.rafId = null; }
    this.renderer?.domElement.parentElement?.removeChild(this.renderer.domElement);
  }

  private startLoop(): void {
    if (this.rafId !== null) return;
    this.lastTs = performance.now();
    const tick = (now: number) => {
      if (!this.mountedHost || !this.renderer || !this.renderer.domElement.isConnected) { this.rafId = null; return; }
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
      this.lastTs = now;
      this.heroPivot.rotation.y = this.dragging ? this.yaw : this.yaw + Math.sin(now * 0.0007) * 0.14;
      this.currentActor?.update(dt, now * 0.001, this.heroPivot);
      this.renderer.render(this.scene, this.camera);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }
}

export const armoryPreview3D = new ArmoryPreview3DController();
