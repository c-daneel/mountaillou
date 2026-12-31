import * as THREE from 'three';
import { getCharAssetsSync, preloadCharacterAssets, type CharAssetBundle } from '../char/charAssets';
import type { CharacterActorHandle } from '../char/characterActor';
import { createCharacterActor, resolveHeroPreset } from '../char/characterPresets';
import type { HeroState } from '../core/types';

/** Singleton WebGL 3D Paper-Doll Viewer with pooled hero rigs for instant (<1ms) tab switching. */
class ArmoryPreview3DController {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(34, 240 / 310, 0.1, 20);
  private heroPivot = new THREE.Group();
  private actorPool = new Map<string, { actor: CharacterActorHandle; sig: string }>();
  private activeClassId: string | null = null;
  private previewStance: 'explore' | 'combat' = 'explore';
  private rafId: number | null = null; private lastTs = 0; private loadReqId = 0;
  private lastW = 0; private lastH = 0;
  private yaw = -0.22; private dragging = false; private dragStartX = 0; private dragStartYaw = 0;
  private mountedHost: HTMLElement | null = null;

  constructor() {
    this.camera.position.set(0, 1.24, 3.68); this.camera.lookAt(0, 0.96, 0);
    const hemi = new THREE.HemisphereLight(0xeef4ff, 0x3b2c20, 1.2);
    const key = new THREE.DirectionalLight(0xfff1dc, 2.05); key.position.set(2.4, 3.4, 2.8);
    const fill = new THREE.DirectionalLight(0x9ec5ff, 0.8); fill.position.set(-2.5, 1.8, 2.0);
    const rim = new THREE.DirectionalLight(0xffb86c, 1.35); rim.position.set(-1.0, 2.8, -2.6);
    this.scene.add(hemi, key, fill, rim, this.heroPivot);
  }
  private ensureRenderer(): THREE.WebGLRenderer | null {
    if (this.renderer) return this.renderer;
    try {
      const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); r.outputColorSpace = THREE.SRGBColorSpace;
      r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.14;
      const el = r.domElement; el.className = 'armory-3d-canvas'; el.title = 'Drag to rotate hero';
      Object.assign(el.style, { width: '100%', height: '100%', display: 'block', cursor: 'grab' });
      el.addEventListener('pointerdown', (e) => {
        this.dragging = true; this.dragStartX = e.clientX; this.dragStartYaw = this.yaw;
        el.style.cursor = 'grabbing'; el.setPointerCapture?.(e.pointerId);
      });
      el.addEventListener('pointermove', (e) => { if (this.dragging) this.yaw = this.dragStartYaw + (e.clientX - this.dragStartX) * 0.012; });
      const end = () => { this.dragging = false; el.style.cursor = 'grab'; };
      el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
      return (this.renderer = r);
    } catch { return null; }
  }
  public isAvailable(): boolean { return Boolean(this.ensureRenderer()); }
  private computeSig(hero: HeroState, t: Record<string, number>): string {
    return `${hero.classId}|w:${hero.weaponId}:${t[hero.weaponId] ?? 0}|a:${hero.armorId}:${t[hero.armorId] ?? 0}|rel:${hero.relicId ?? ''}|rng:${hero.ringId ?? ''}`;
  }
  private ensurePooledActor(bundle: CharAssetBundle, hero: HeroState, tempered: Record<string, number>, visible: boolean): { actor: CharacterActorHandle; sig: string } {
    const sig = this.computeSig(hero, tempered);
    let entry = this.actorPool.get(hero.classId);
    if (!entry) {
      const actor = createCharacterActor(bundle, hero.modelAsset, hero, tempered);
      actor.setCombatMode(this.previewStance === 'combat');
      actor.root.visible = visible;
      this.heroPivot.add(actor.root);
      actor.update(0.016, performance.now() * 0.001, this.heroPivot);
      entry = { actor, sig };
      this.actorPool.set(hero.classId, entry);
    } else if (entry.sig !== sig && entry.actor.rebuildEquipment) {
      entry.sig = sig;
      entry.actor.rebuildEquipment(resolveHeroPreset(hero.classId, hero, tempered));
    }
    return entry;
  }
  public prewarmParty(party: HeroState[], tempered: Record<string, number>): void {
    const bundle = getCharAssetsSync();
    if (!bundle) { preloadCharacterAssets().then(() => this.prewarmParty(party, tempered)).catch(() => {}); return; }
    let added = false;
    for (const h of party) { if (!this.actorPool.has(h.classId)) added = true; this.ensurePooledActor(bundle, h, tempered, h.classId === this.activeClassId); }
    if (added) this.ensureRenderer()?.compile(this.scene, this.camera);
  }
  private activateSync(bundle: CharAssetBundle, hero: HeroState, tempered: Record<string, number>, party?: HeroState[]): void {
    const entry = this.ensurePooledActor(bundle, hero, tempered, true);
    for (const [cid, e] of this.actorPool) e.actor.root.visible = cid === hero.classId;
    this.activeClassId = hero.classId;
    entry.actor.setCombatMode(this.previewStance === 'combat');
    this.updateCameraFraming();
    const now = performance.now();
    this.heroPivot.rotation.y = this.dragging ? this.yaw : this.yaw + Math.sin(now * 0.0007) * 0.14;
    entry.actor.update(0.001, now * 0.001, this.heroPivot);
    this.renderer?.render(this.scene, this.camera);
    this.startLoop();
    if (party && party.some((h) => !this.actorPool.has(h.classId))) {
      window.setTimeout(() => this.prewarmParty(party, tempered), 0);
    }
  }
  public mount(host: HTMLElement, hero: HeroState, tempered: Record<string, number>, fallbackImg?: HTMLImageElement | null, party?: HeroState[]): void {
    const renderer = this.ensureRenderer();
    if (!renderer) { if (fallbackImg) fallbackImg.style.display = 'block'; return; }
    if (fallbackImg) fallbackImg.style.display = 'none';
    this.mountedHost = host;
    const rect = host.getBoundingClientRect(), w = Math.max(180, Math.round(rect.width || 220)), h = Math.max(220, Math.round(rect.height || 270));
    if (w !== this.lastW || h !== this.lastH) {
      this.lastW = w; this.lastH = h;
      renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    }
    if (renderer.domElement.parentElement !== host) { host.innerHTML = ''; host.appendChild(renderer.domElement); }
    const syncBundle = getCharAssetsSync();
    if (syncBundle) { this.activateSync(syncBundle, hero, tempered, party); return; }
    const reqId = ++this.loadReqId;
    preloadCharacterAssets().then((bundle) => {
      if (reqId !== this.loadReqId || !this.mountedHost) return;
      this.activateSync(bundle, hero, tempered, party);
    }).catch(() => {});
  }
  public getStance(): 'explore' | 'combat' { return this.previewStance; }
  public setStance(stance: 'explore' | 'combat'): void {
    if (this.previewStance === stance) return;
    this.previewStance = stance; this.updateCameraFraming();
    if (this.activeClassId) {
      const e = this.actorPool.get(this.activeClassId);
      if (e) { e.actor.setCombatMode(stance === 'combat'); e.actor.update(0.001, performance.now() * 0.001, this.heroPivot); this.renderer?.render(this.scene, this.camera); }
    }
  }
  public toggleStance(): 'explore' | 'combat' { const next = this.previewStance === 'explore' ? 'combat' : 'explore'; this.setStance(next); return next; }
  private updateCameraFraming(): void {
    const crouch = this.activeClassId === 'rogue' && this.previewStance === 'combat';
    this.camera.position.set(0, crouch ? 1.02 : 1.24, crouch ? 3.25 : 3.68); this.camera.lookAt(0, crouch ? 0.74 : 0.96, 0);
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
      const rect = this.mountedHost.getBoundingClientRect(), w = Math.max(120, Math.round(rect.width)), h = Math.max(140, Math.round(rect.height));
      if (w > 0 && h > 0 && (Math.abs(w - this.lastW) > 1 || Math.abs(h - this.lastH) > 1)) {
        this.lastW = w; this.lastH = h; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000)); this.lastTs = now;
      this.heroPivot.rotation.y = this.dragging ? this.yaw : this.yaw + Math.sin(now * 0.0007) * 0.14;
      if (this.activeClassId) this.actorPool.get(this.activeClassId)?.actor.update(dt, now * 0.001, this.heroPivot);
      this.renderer.render(this.scene, this.camera); this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }
}

export const armoryPreview3D = new ArmoryPreview3DController();
