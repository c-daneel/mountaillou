import * as THREE from 'three';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { GraphicsQuality, LightingPreset, ToneMappingMode } from '../core/types';
import { getLightingPresetDef } from '../data/lightingPresets';
import { isInteriorZone } from './InteriorZones';
import { setEmissiveGlowBoost, setHeroBrightnessBoost } from './MaterialEnhancer';

export interface CameraState {
  target: THREE.Vector3; desiredTarget: THREE.Vector3;
  dist: number; desiredDist: number; yaw: number; desiredYaw: number; pitch: number; desiredPitch: number;
}

export class SceneManager {
  public readonly canvas: HTMLCanvasElement; public readonly renderer: THREE.WebGLRenderer; public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera; public readonly camState: CameraState;
  private sunLight: THREE.DirectionalLight; private hemiLight: THREE.HemisphereLight; private fillLight: THREE.DirectionalLight; private rimLight: THREE.DirectionalLight;
  private skyMesh: THREE.Mesh; private horizonMountains: THREE.Mesh; private sunOffset = new THREE.Vector3(34, 82, 46);
  private activeLightingZoneMode: 'overworld' | 'interior' | 'crypt' = 'overworld'; private lastToneMapping: THREE.ToneMapping = THREE.NeutralToneMapping; private lastSyncedHours = -1;
  private composer: { render: () => void; setPixelRatio: (r: number) => void; setSize: (w: number, h: number) => void } | null = null;
  private gtaoPass: { setSize: (w: number, h: number) => void; blendIntensity: number } | null = null;
  private bloomPass: { setSize: (w: number, h: number) => void; strength: number } | null = null;
  private ultraLoading = false; private currentQuality: GraphicsQuality = 'balanced'; private lastStreetView = false; private lastShadowsOn: boolean | null = null; private readonly isSoftwareGl: boolean;
  private lastShadowFrustumD = 34; private shadowTick = 0; private readonly prevCamPos = new THREE.Vector3(); private readonly shadowC = new THREE.Vector3(); private readonly shadowL = new THREE.Vector3();
  private readonly shadowR = new THREE.Vector3(); private readonly shadowU = new THREE.Vector3(); private readonly rayTmp = new THREE.Vector3();
  private shakeTime = 0; private shakeDuration = 0.18; private shakeIntensity = 0;
  private isPointerDown = false; private dragMode: 'orbit' | 'pan' | 'click' | 'none' = 'none'; private activeButton = 0;
  private lastX = 0; private lastY = 0; private movedDist = 0; private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0; private lastPinchMid = { x: 0, y: 0 };
  public onTapWorld: ((ndcX: number, ndcY: number) => void) | null = null; public onHoverWorld: ((ndcX: number, ndcY: number) => void) | null = null; public onManualPan: (() => void) | null = null;
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.isSoftwareGl = (() => {
      if (typeof window !== 'undefined' && window.location.search.includes('hq=1')) return false;
      try {
        const c = document.createElement('canvas'); c.width = c.height = 1;
        const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
        if (!gl) return false;
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const r = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|Software/i.test(r);
      } catch { return false; }
    })();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.isSoftwareGl, stencil: true, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.NeutralToneMapping; this.renderer.toneMappingExposure = 1.06;
    Object.assign(this.renderer.shadowMap, { enabled: true, type: THREE.PCFShadowMap, autoUpdate: false, needsUpdate: true });
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.FogExp2(0x1f2433, 0.0055);
    this.camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.5, 2400);
    this.camState = { target: new THREE.Vector3(695, 9.0, 535), desiredTarget: new THREE.Vector3(695, 9.0, 535), dist: 24, desiredDist: 24, yaw: 0.25, desiredYaw: 0.25, pitch: 0.46, desiredPitch: 0.46 };
    this.hemiLight = new THREE.HemisphereLight(0xfef3c7, 0x2a2433, 0.95); this.scene.add(this.hemiLight);
    this.sunLight = new THREE.DirectionalLight(0xffe4aa, 2.0);
    this.sunLight.position.set(140, 110, 80); this.sunLight.castShadow = true; this.sunLight.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sunLight.shadow.camera, { near: 10, far: 210, left: -38, right: 38, top: 38, bottom: -38 });
    this.sunLight.shadow.bias = -0.0002; this.sunLight.shadow.normalBias = 0.048;
    this.scene.add(this.sunLight, this.sunLight.target);
    this.fillLight = new THREE.DirectionalLight(0x99c6f7, 0.72); this.fillLight.position.set(-65, 48, 35);
    this.rimLight = new THREE.DirectionalLight(0xfff2cc, 0.62); this.rimLight.position.set(-26, 38, -78);
    this.scene.add(this.fillLight, this.rimLight);
    this.skyMesh = this.createSkyDome(); this.skyMesh.renderOrder = -1000; this.skyMesh.frustumCulled = false;
    this.horizonMountains = this.createHorizonMountains(); this.horizonMountains.renderOrder = -999; this.horizonMountains.frustumCulled = false;
    this.scene.add(this.skyMesh, this.horizonMountains);
    this.lastStreetView = gameStore.state.settings.streetView;
    if (this.lastStreetView) { this.camState.dist = this.camState.desiredDist = 9.5; this.camState.pitch = this.camState.desiredPitch = 0.24; }
    this.applyGraphicsQuality(gameStore.state.settings.graphicsQuality); this.applyLighting(gameStore.state.settings.lighting); this.bindEvents();
    eventBus.on('scene:shadowsDirty', () => { if (!this.isSoftwareGl) this.renderer.shadowMap.needsUpdate = true; });
    eventBus.on('zone:changed', ({ zone }) => {
      this.activeLightingZoneMode = zone === 'overworld' ? 'overworld' : isInteriorZone(zone) ? 'interior' : 'crypt';
      this.applyLighting(this.activeLightingZoneMode === 'overworld' ? gameStore.state.settings.lighting : this.activeLightingZoneMode);
      this.renderer.shadowMap.needsUpdate = true;
    });
    eventBus.on('lighting:changed', ({ lighting }) => { this.applyLighting(this.activeLightingZoneMode === 'overworld' ? lighting : this.activeLightingZoneMode); });
    eventBus.on('state:changed', () => { const h = gameStore.state.timeOfDayHours ?? 10.5; if (this.activeLightingZoneMode === 'overworld' && Math.abs(h - this.lastSyncedHours) > 1e-4) this.syncTimeOfDay(h); });
    eventBus.on('camera:preset', (p) => { this.camState.desiredTarget.set(p.x, p.y, p.z); this.camState.desiredDist = p.dist; this.camState.desiredYaw = p.yaw; this.camState.desiredPitch = p.pitch; });
    eventBus.on('world:settingsChanged', () => {
      this.applyGraphicsQuality(gameStore.state.settings.graphicsQuality);
      const sv = gameStore.state.settings.streetView;
      if (sv !== this.lastStreetView) {
        this.lastStreetView = sv;
        if (sv) { this.camState.desiredDist = Math.min(this.camState.desiredDist, 9.5); this.camState.desiredPitch = 0.24; }
        else if (this.camState.desiredPitch < 0.3) { this.camState.desiredDist = Math.max(this.camState.desiredDist, 22); this.camState.desiredPitch = 0.48; }
      }
    });
  }
  public getPerfStats() {
    const { render, memory, programs } = this.renderer.info;
    return { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures, programs: programs?.length ?? 0 };
  }
  private getTargetDpr(): number {
    if (this.isSoftwareGl) return 1.0;
    const w = window.innerWidth, dpr = window.devicePixelRatio || 1;
    return this.currentQuality === 'performance' ? 1.0 : Math.min(dpr, this.currentQuality === 'balanced' ? (w < 768 ? 1.25 : 1.5) : (w < 768 ? 1.5 : 2.0));
  }
  private markAllMaterialsDirty(): void {
    this.scene.traverse((o) => { const m = (o as THREE.Mesh).material; if (Array.isArray(m)) m.forEach((x) => { x.needsUpdate = true; }); else if (m) m.needsUpdate = true; });
  }
  private applyGraphicsQuality(quality: GraphicsQuality): void {
    this.currentQuality = quality;
    const w = window.innerWidth, h = window.innerHeight, dpr = this.getTargetDpr();
    this.renderer.setPixelRatio(dpr);
    const shadowsOn = gameStore.state.settings.highQualityShadows, shadowsChanged = this.lastShadowsOn !== shadowsOn;
    this.lastShadowsOn = shadowsOn;
    this.renderer.shadowMap.enabled = this.sunLight.castShadow = shadowsOn; this.renderer.shadowMap.autoUpdate = false;
    const desiredShadowType = quality === 'ultra' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    if (this.renderer.shadowMap.type !== desiredShadowType || shadowsChanged) { this.renderer.shadowMap.type = desiredShadowType; this.markAllMaterialsDirty(); }
    const maxTex = this.renderer.capabilities.maxTextureSize || 2048;
    const desiredShadowSize = this.isSoftwareGl ? 1024 : quality === 'ultra' ? Math.min(4096, maxTex) : quality === 'performance' || w < 768 ? 1024 : 2048;
    if (this.sunLight.shadow.mapSize.x !== desiredShadowSize) { this.sunLight.shadow.mapSize.set(desiredShadowSize, desiredShadowSize); this.sunLight.shadow.map?.dispose(); this.sunLight.shadow.map = null; }
    this.renderer.shadowMap.needsUpdate = true;
    if (quality === 'ultra' && !this.composer && !this.ultraLoading) this.initUltraPostProcessing(w, h, dpr);
    else if (this.composer) { this.composer.setPixelRatio(dpr); this.composer.setSize(w, h); }
  }
  private async initUltraPostProcessing(w: number, h: number, dpr: number): Promise<void> {
    this.ultraLoading = true;
    try {
      const [{ EffectComposer }, { RenderPass }, { GTAOPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
        import('three/examples/jsm/postprocessing/EffectComposer.js'), import('three/examples/jsm/postprocessing/RenderPass.js'),
        import('three/examples/jsm/postprocessing/GTAOPass.js'), import('three/examples/jsm/postprocessing/UnrealBloomPass.js'), import('three/examples/jsm/postprocessing/OutputPass.js'),
      ]);
      const rt = new THREE.WebGLRenderTarget(Math.max(1, Math.floor(w * dpr)), Math.max(1, Math.floor(h * dpr)), { type: THREE.HalfFloatType, stencilBuffer: true });
      const composer = new EffectComposer(this.renderer, rt);
      composer.setPixelRatio(dpr); composer.setSize(w, h); composer.addPass(new RenderPass(this.scene, this.camera));
      const hw = Math.max(256, Math.floor(w * 0.5)), hh = Math.max(256, Math.floor(h * 0.5)), gtaoPass = new GTAOPass(this.scene, this.camera, hw, hh);
      gtaoPass.output = GTAOPass.OUTPUT.Default;
      gtaoPass.updateGtaoMaterial({ radius: 0.72, distanceExponent: 1.6, thickness: 0.85, scale: 1.15, samples: 8, distanceFallOff: 0.9, screenSpaceRadius: false });
      gtaoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 3, radiusExponent: 1, rings: 2, samples: 4 });
      gtaoPass.blendIntensity = 0.74;
      const bloomPass = new UnrealBloomPass(new THREE.Vector2(hw, hh), 0.28, 0.5, 1.06);
      composer.addPass(gtaoPass); composer.addPass(bloomPass); composer.addPass(new OutputPass());
      this.composer = composer; this.gtaoPass = gtaoPass; this.bloomPass = bloomPass;
      this.applyLighting(this.activeLightingZoneMode === 'overworld' ? gameStore.state.settings.lighting : this.activeLightingZoneMode);
    } finally { this.ultraLoading = false; }
  }
  private createSkyDome(): THREE.Mesh {
    return new THREE.Mesh(new THREE.SphereGeometry(1850, 32, 20), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false,
      uniforms: { uTop: { value: new THREE.Color(0x1a2847) }, uMid: { value: new THREE.Color(0x4c6b94) }, uBot: { value: new THREE.Color(0xd99b66) } },
      vertexShader: `varying vec3 vPos; void main() { vPos = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uTop, uMid, uBot; varying vec3 vPos; void main() { float h = clamp(vPos.y * 0.5 + 0.5, 0.0, 1.0); gl_FragColor = vec4(mix(mix(uBot, uMid, smoothstep(0.45, 0.65, h)), uTop, smoothstep(0.62, 0.92, h)), 1.0); }`,
    }));
  }
  private createHorizonMountains(): THREE.Mesh {
    const geo = new THREE.CylinderGeometry(1420, 1420, 480, 224, 8, true), pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > -30) {
        const ang = Math.atan2(pos.getZ(i), pos.getX(i)), t = Math.max(0, (y + 30) / 270);
        const ridge = (1 - Math.abs(Math.sin(ang * 5.0 + 0.4))) * 142 + (1 - Math.abs(Math.cos(ang * 11.0 - 1.1))) * 78 + (1 - Math.abs(Math.sin(ang * 19.0 + 2.1))) * 34 + Math.sin(ang * 31.0 + 0.7) * 16;
        pos.setY(i, y + ridge * t);
      }
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthTest: true, depthWrite: false, fog: false,
      uniforms: { uLowCol: { value: new THREE.Color(0x6d7d74) }, uPeakCol: { value: new THREE.Color(0xdbe6f2) } },
      vertexShader: `varying float vH; void main() { vH = clamp((position.y + 80.0) / 420.0, 0.0, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uLowCol, uPeakCol; varying float vH; void main() { vec3 mid = mix(uLowCol, uPeakCol, 0.42); vec3 col = mix(mix(uLowCol, mid, smoothstep(0.14, 0.56, vH)), uPeakCol, smoothstep(0.60, 0.86, vH)); gl_FragColor = vec4(col, smoothstep(0.0, 0.08, vH) * (1.0 - smoothstep(0.95, 1.0, vH)) * 0.94); }`,
    }));
    mesh.position.set(480, 32, 480);
    return mesh;
  }
  private mapToneMapping(mode: ToneMappingMode): THREE.ToneMapping { return mode === 'agx' ? THREE.AgXToneMapping : mode === 'aces' ? THREE.ACESFilmicToneMapping : THREE.NeutralToneMapping; }
  private computeSunColorFromWarmth(warmth: number): THREE.Color {
    const t = THREE.MathUtils.clamp(warmth / 100, 0, 1), cool = new THREE.Color(0xf0f6ff), neutral = new THREE.Color(0xfff2d8), amber = new THREE.Color(0xffb454);
    return t <= 0.45 ? cool.lerp(neutral, t / 0.45) : neutral.lerp(amber, (t - 0.45) / 0.55);
  }
  public applyLighting(preset: LightingPreset | 'interior'): void {
    const u = (this.skyMesh.material as THREE.ShaderMaterial).uniforms, mu = (this.horizonMountains.material as THREE.ShaderMaterial).uniforms;
    const custom = gameStore.state.settings.lightingCustom, nextTm = this.mapToneMapping(custom.toneMapping);
    if (this.renderer.toneMapping !== nextTm || this.lastToneMapping !== nextTm) { this.renderer.toneMapping = this.lastToneMapping = nextTm; this.markAllMaterialsDirty(); }
    const fog = this.scene.fog as THREE.FogExp2;
    if (preset === 'interior') {
      u.uTop.value.setHex(0x0c0908); u.uMid.value.setHex(0x110c0a); u.uBot.value.setHex(0x17110d); this.horizonMountains.visible = false;
      this.renderer.toneMappingExposure = THREE.MathUtils.clamp(custom.exposure, 0.7, 1.55);
      this.sunLight.color.setHex(0xffddb0); this.sunLight.intensity = 1.78 * (custom.sunIntensity / 2.1);
      this.hemiLight.color.setHex(0xffebd0); this.hemiLight.groundColor.setHex(0x4c3a2b); this.hemiLight.intensity = 1.05 * (custom.ambientIntensity / 1.18);
      this.fillLight.color.setHex(0xffb464); this.fillLight.intensity = 0.58; this.fillLight.position.set(-45, 42, 30);
      this.rimLight.color.setHex(0xffe6ba); this.rimLight.intensity = Math.max(0.25, custom.rimIntensity * 0.65); this.rimLight.position.set(-22, 34, -55);
      this.sunOffset.set(28, 66, 36);
      if (this.bloomPass) this.bloomPass.strength = 0.28; if (this.gtaoPass) this.gtaoPass.blendIntensity = 0.72;
      fog.color.setHex(0x100c09); fog.density = 0.0042 * (custom.fogAmount / 50); this.scene.background = new THREE.Color(0x0d0a08);
      setEmissiveGlowBoost(Math.max(1.45, custom.emissiveGlow)); setHeroBrightnessBoost(custom.heroBrightness);
      this.renderer.shadowMap.needsUpdate = true; return;
    }
    const def = getLightingPresetDef(preset), isCryptOverride = this.activeLightingZoneMode === 'crypt' && preset === 'crypt', sliders = isCryptOverride ? def.sliders : custom;
    u.uTop.value.setHex(def.skyTop); u.uMid.value.setHex(def.skyMid); u.uBot.value.setHex(def.skyBot);
    mu.uLowCol.value.setHex(def.mountainLow); mu.uPeakCol.value.setHex(def.mountainPeak); this.horizonMountains.visible = !def.hideHorizon;
    this.renderer.toneMappingExposure = THREE.MathUtils.clamp(custom.exposure, 0.65, 1.6);
    this.sunLight.color.copy(this.computeSunColorFromWarmth(sliders.sunWarmth)); this.sunLight.intensity = sliders.sunIntensity;
    const bounceT = THREE.MathUtils.clamp((sliders.ambientIntensity - 0.55) / 1.05, 0, 1);
    this.hemiLight.color.setHex(def.hemiSky); this.hemiLight.groundColor.copy(new THREE.Color(def.hemiGroundDark).lerp(new THREE.Color(def.hemiGroundLight), bounceT)); this.hemiLight.intensity = sliders.ambientIntensity;
    this.fillLight.color.setHex(def.fillColor); this.fillLight.intensity = sliders.fillIntensity; this.fillLight.position.set(...def.fillPos);
    this.rimLight.color.setHex(def.rimColor); this.rimLight.intensity = sliders.rimIntensity; this.rimLight.position.set(...def.rimPos);
    const elevRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(sliders.sunElevation, 28, 82)), azRad = THREE.MathUtils.degToRad(def.sunAzimuthDeg), horiz = 92 * Math.cos(elevRad);
    this.sunOffset.set(horiz * Math.sin(azRad), 92 * Math.sin(elevRad), horiz * Math.cos(azRad));
    this.renderer.shadowMap.needsUpdate = true;
    if (this.bloomPass) this.bloomPass.strength = def.bloomStrength; if (this.gtaoPass) this.gtaoPass.blendIntensity = def.gtaoIntensity;
    fog.color.setHex(def.fogColor); fog.density = def.baseFogDensity * THREE.MathUtils.clamp(sliders.fogAmount / 50, 0, 2.2) * 0.34; this.scene.background = new THREE.Color(def.fogColor);
    setEmissiveGlowBoost(isCryptOverride ? Math.max(def.sliders.emissiveGlow, custom.emissiveGlow) : custom.emissiveGlow); setHeroBrightnessBoost(custom.heroBrightness);
    if (this.activeLightingZoneMode === 'overworld') this.syncTimeOfDay(gameStore.state.timeOfDayHours ?? 10.5);
  }
  public syncTimeOfDay(hours: number): void {
    if (this.activeLightingZoneMode !== 'overworld') return;
    this.lastSyncedHours = hours;
    const h = ((hours % 24) + 24) % 24;
    const def = getLightingPresetDef(gameStore.state.settings.lighting), sliders = gameStore.state.settings.lightingCustom;
    const u = (this.skyMesh.material as THREE.ShaderMaterial).uniforms, mu = (this.horizonMountains.material as THREE.ShaderMaterial).uniforms;
    const fog = this.scene.fog as THREE.FogExp2;
    // Bright day window (8.0..17.0) preserves the crisp tabletop daylight preset verbatim
    let duskT = 0, nightT = 0;
    if (h >= 17.0 && h < 20.5) { duskT = Math.sin(((h - 17.0) / 3.5) * Math.PI); nightT = THREE.MathUtils.smoothstep(h, 18.2, 20.5); }
    else if (h >= 20.5 || h < 5.5) { nightT = 1; }
    else if (h >= 5.5 && h < 8.0) { duskT = Math.sin(((h - 5.5) / 2.5) * Math.PI); nightT = 1 - THREE.MathUtils.smoothstep(h, 5.5, 7.6); }
    const baseSkyTop = new THREE.Color(def.skyTop), baseSkyMid = new THREE.Color(def.skyMid), baseSkyBot = new THREE.Color(def.skyBot);
    const duskCol = new THREE.Color(0xe68448), nightTop = new THREE.Color(0x0a1124), nightMid = new THREE.Color(0x162442), nightBot = new THREE.Color(0x223254);
    u.uTop.value.copy(baseSkyTop).lerp(nightTop, nightT * 0.88);
    u.uMid.value.copy(baseSkyMid).lerp(duskCol, duskT * 0.45).lerp(nightMid, nightT * 0.85);
    u.uBot.value.copy(baseSkyBot).lerp(duskCol, duskT * 0.65).lerp(nightBot, nightT * 0.82);
    mu.uLowCol.value.setHex(def.mountainLow).lerp(new THREE.Color(0x283652), nightT * 0.80);
    mu.uPeakCol.value.setHex(def.mountainPeak).lerp(new THREE.Color(0x1b263d), nightT * 0.82);
    const baseSunCol = this.computeSunColorFromWarmth(sliders.sunWarmth);
    this.sunLight.color.copy(baseSunCol).lerp(new THREE.Color(0xff9442), duskT * 0.60).lerp(new THREE.Color(0x7ca6e8), nightT * 0.90);
    this.sunLight.intensity = sliders.sunIntensity * (1 - nightT * 0.78 - duskT * 0.24);
    const bounceT = THREE.MathUtils.clamp((sliders.ambientIntensity - 0.55) / 1.05, 0, 1);
    const baseGround = new THREE.Color(def.hemiGroundDark).lerp(new THREE.Color(def.hemiGroundLight), bounceT);
    this.hemiLight.color.setHex(def.hemiSky).lerp(new THREE.Color(0x5272ab), nightT * 0.84);
    this.hemiLight.groundColor.copy(baseGround).lerp(new THREE.Color(0x3a2a24), duskT * 0.30).lerp(new THREE.Color(0x161d2e), nightT * 0.78);
    this.hemiLight.intensity = sliders.ambientIntensity * (1 - nightT * 0.56 - duskT * 0.14);
    this.fillLight.color.setHex(def.fillColor).lerp(new THREE.Color(0xd9824c), duskT * 0.32).lerp(new THREE.Color(0x4a6da6), nightT * 0.84);
    this.fillLight.intensity = sliders.fillIntensity * (1 - nightT * 0.68 - duskT * 0.18);
    this.rimLight.color.setHex(def.rimColor).lerp(new THREE.Color(0xffbe78), duskT * 0.35).lerp(new THREE.Color(0x88b0e8), nightT * 0.82);
    this.rimLight.intensity = sliders.rimIntensity * (1 - nightT * 0.48 - duskT * 0.10);
    if (this.bloomPass) this.bloomPass.strength = def.bloomStrength + nightT * 0.10 + duskT * 0.05;
    fog.color.setHex(def.fogColor).lerp(new THREE.Color(0x52362a), duskT * 0.35).lerp(new THREE.Color(0x151e34), nightT * 0.85);
    this.scene.background = fog.color.clone();
    setEmissiveGlowBoost(sliders.emissiveGlow + nightT * 0.95 + duskT * 0.35);
  }
  public focusPoint(x: number, y: number, z: number, snap = false): void {
    const cs = this.camState; cs.desiredTarget.set(x, y, z);
    if (snap) {
      cs.target.set(x, y, z); cs.dist = cs.desiredDist; cs.yaw = cs.desiredYaw; cs.pitch = cs.desiredPitch;
      const cp = Math.cos(cs.pitch), sp = Math.sin(cs.pitch);
      this.camera.position.set(cs.target.x + Math.sin(cs.yaw) * cp * cs.dist, cs.target.y + sp * cs.dist + 1.2, cs.target.z + Math.cos(cs.yaw) * cp * cs.dist);
      this.camera.lookAt(cs.target.x, cs.target.y + 0.9, cs.target.z); this.camera.updateMatrixWorld();
      this.onManualPan?.();
    }
  }
  public triggerCameraShake(intensity = 0.14, duration = 0.18): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity); this.shakeDuration = Math.max(0.08, duration); this.shakeTime = this.shakeDuration;
  }
  public isDraggingCamera(): boolean { return this.isPointerDown && (this.dragMode === 'orbit' || this.dragMode === 'pan'); }
  public update(dt: number): void { this.updateCamera(dt); this.render(); }
  public render(): void { if (this.currentQuality === 'ultra' && this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera); }
  public updateCamera(dt: number): void {
    const s = 1 - Math.exp(-8.5 * dt), cs = this.camState;
    cs.target.lerp(cs.desiredTarget, s); cs.dist += (cs.desiredDist - cs.dist) * s; cs.yaw += (cs.desiredYaw - cs.yaw) * s; cs.pitch += (cs.desiredPitch - cs.pitch) * s;
    let shakeX = 0, shakeY = 0;
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const mag = this.shakeIntensity * (this.shakeTime / this.shakeDuration);
      shakeX = Math.sin(this.shakeTime * 78) * mag; shakeY = Math.cos(this.shakeTime * 64) * mag * 0.7;
      if (this.shakeTime === 0) this.shakeIntensity = 0;
    }
    const cp = Math.cos(cs.pitch), sp = Math.sin(cs.pitch);
    this.camera.position.set(cs.target.x + Math.sin(cs.yaw) * cp * cs.dist + shakeX, cs.target.y + sp * cs.dist + 1.2 + shakeY, cs.target.z + Math.cos(cs.yaw) * cp * cs.dist);
    this.camera.lookAt(cs.target.x + shakeX * 0.4, cs.target.y + 0.9 + shakeY * 0.4, cs.target.z);
    this.camera.updateMatrixWorld();
    this.skyMesh.position.copy(this.camera.position);
    this.horizonMountains.position.set(this.camera.position.x, Math.min(cs.target.y - 26, 22), this.camera.position.z);
    this.shadowL.copy(this.sunOffset).normalize(); this.shadowU.set(0, 1, 0);
    if (Math.abs(this.shadowL.y) > 0.98) this.shadowU.set(0, 0, 1);
    this.shadowR.crossVectors(this.shadowU, this.shadowL).normalize(); this.shadowU.crossVectors(this.shadowL, this.shadowR).normalize();
    const isOw = this.activeLightingZoneMode === 'overworld', isDng = this.activeLightingZoneMode === 'crypt';
    const minB = isOw || isDng ? -6 : -2, maxB = isOw ? 966 : isDng ? 176 : 24;
    const maxHoriz = isOw ? Math.min(144, cs.dist * 1.48 + 38) : isDng ? Math.min(118, cs.dist * 1.38 + 38) : 32;
    const yHigh = cs.target.y + (isOw ? Math.min(48, 11 + cs.dist * 0.36) : 6);
    const yLow = isOw ? Math.max(-0.5, cs.target.y - Math.min(48, cs.dist * 0.52 + 6)) : -0.5;
    let minR = Infinity, maxR = -Infinity, minU = Infinity, maxU = -Infinity, sumL = 0, cnt = 0;
    const includePt = (wx: number, wy: number, wz: number) => {
      const cx = THREE.MathUtils.clamp(wx, minB, maxB), cz = THREE.MathUtils.clamp(wz, minB, maxB);
      const r = cx * this.shadowR.x + wy * this.shadowR.y + cz * this.shadowR.z;
      const u = cx * this.shadowU.x + wy * this.shadowU.y + cz * this.shadowU.z;
      const l = cx * this.shadowL.x + wy * this.shadowL.y + cz * this.shadowL.z;
      if (r < minR) minR = r; if (r > maxR) maxR = r; if (u < minU) minU = u; if (u > maxU) maxU = u;
      sumL += l; cnt++;
    };
    const camP = this.camera.position;
    includePt(cs.target.x, cs.target.y, cs.target.z); includePt(camP.x, cs.target.y, camP.z);
    for (const [nx, ny] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      this.rayTmp.set(nx, ny, 0.5).unproject(this.camera).sub(camP).normalize();
      const tCap = maxHoriz / (Math.hypot(this.rayTmp.x, this.rayTmp.z) || 1e-4);
      for (const py of [yHigh, yLow]) {
        const t = this.rayTmp.y < -0.035 ? THREE.MathUtils.clamp((py - camP.y) / this.rayTmp.y, 2, tCap) : tCap;
        includePt(camP.x + this.rayTmp.x * t, py, camP.z + this.rayTmp.z * t);
      }
    }
    const desiredD = Math.ceil(THREE.MathUtils.clamp(Math.max((maxR - minR) * 0.5, (maxU - minU) * 0.5) + 14, 26, 118) / 4) * 4;
    const sunDist = Math.max(105, desiredD + 56), farDist = sunDist + desiredD + 76;
    if (desiredD !== this.lastShadowFrustumD) {
      this.lastShadowFrustumD = desiredD; const sc = this.sunLight.shadow.camera;
      sc.left = -desiredD; sc.right = desiredD; sc.top = desiredD; sc.bottom = -desiredD; sc.near = 5; sc.far = farDist; sc.updateProjectionMatrix();
    }
    const tx = (2 * desiredD) / (this.sunLight.shadow.mapSize.x || 2048);
    const midR = Math.round(((minR + maxR) * 0.5) / tx) * tx, midU = Math.round(((minU + maxU) * 0.5) / tx) * tx, midL = sumL / Math.max(1, cnt);
    this.shadowC.set(0, 0, 0).addScaledVector(this.shadowR, midR).addScaledVector(this.shadowU, midU).addScaledVector(this.shadowL, midL);
    this.sunLight.shadow.normalBias = THREE.MathUtils.clamp(tx * 0.88, 0.044, 0.115);
    this.sunLight.position.copy(this.shadowC).addScaledVector(this.shadowL, sunDist); this.sunLight.target.position.copy(this.shadowC);
    this.sunLight.target.updateMatrixWorld(); this.sunLight.updateMatrixWorld();
    if (this.renderer.shadowMap.enabled) {
      const cadence = this.isSoftwareGl ? 36 : 3;
      const moveSq = this.isSoftwareGl ? 16.0 : 1e-3;
      if (this.camera.position.distanceToSquared(this.prevCamPos) > moveSq) { this.prevCamPos.copy(this.camera.position); this.renderer.shadowMap.needsUpdate = true; }
      else if (((this.shadowTick = (this.shadowTick + 1) & 0xffff) % cadence) === 0) this.renderer.shadowMap.needsUpdate = true;
    }
  }
  private eventToNdc(e: PointerEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1];
  }
  private bindEvents(): void {
    window.addEventListener('resize', () => {
      const w = window.innerWidth, h = window.innerHeight, dpr = this.getTargetDpr();
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false);
      if (this.composer) {
        const hw = Math.max(256, Math.floor(w * 0.5)), hh = Math.max(256, Math.floor(h * 0.5));
        this.composer.setPixelRatio(dpr); this.composer.setSize(w, h); this.gtaoPass?.setSize(hw, hh); this.bloomPass?.setSize(hw, hh);
      }
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    const blockMid = (e: MouseEvent) => { if (e.button === 1) e.preventDefault(); };
    this.canvas.addEventListener('mousedown', blockMid); this.canvas.addEventListener('auxclick', blockMid);
    this.canvas.addEventListener('pointerdown', (e) => {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.canvas.setPointerCapture(e.pointerId);
      if (this.activePointers.size === 2) {
        const [p0, p1] = [...this.activePointers.values()];
        this.lastPinchDist = Math.hypot(p0.x - p1.x, p0.y - p1.y); this.lastPinchMid = { x: (p0.x + p1.x) * 0.5, y: (p0.y + p1.y) * 0.5 };
        this.dragMode = 'none'; return;
      }
      this.isPointerDown = true; this.activeButton = e.button; this.lastX = e.clientX; this.lastY = e.clientY; this.movedDist = 0;
      if (e.pointerType === 'touch') this.dragMode = 'orbit';
      else if (e.button === 1) { e.preventDefault(); this.dragMode = e.shiftKey ? 'pan' : 'orbit'; }
      else if (e.button === 0) this.dragMode = e.shiftKey ? 'pan' : 'click';
      else this.dragMode = 'none';
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.activePointers.has(e.pointerId)) this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.activePointers.size === 2) {
        const [p0, p1] = [...this.activePointers.values()];
        const dist = Math.hypot(p0.x - p1.x, p0.y - p1.y), mid = { x: (p0.x + p1.x) * 0.5, y: (p0.y + p1.y) * 0.5 };
        if (this.lastPinchDist > 1) this.camState.desiredDist = THREE.MathUtils.clamp(this.camState.desiredDist + (this.lastPinchDist - dist) * 0.06, 6.5, 85);
        this.panByPixels(mid.x - this.lastPinchMid.x, mid.y - this.lastPinchMid.y);
        this.lastPinchDist = dist; this.lastPinchMid = mid; this.movedDist = 99; return;
      }
      if (!this.isPointerDown) { if (this.onHoverWorld) { const [nx, ny] = this.eventToNdc(e); this.onHoverWorld(nx, ny); } return; }
      const dx = e.clientX - this.lastX, dy = e.clientY - this.lastY;
      this.lastX = e.clientX; this.lastY = e.clientY; this.movedDist += Math.hypot(dx, dy);
      if (e.pointerType !== 'touch') {
        if (this.activeButton === 1) this.dragMode = e.shiftKey ? 'pan' : 'orbit';
        else if (this.activeButton === 0 && e.shiftKey) this.dragMode = 'pan';
        if (this.dragMode === 'click') { if (this.onHoverWorld) { const [nx, ny] = this.eventToNdc(e); this.onHoverWorld(nx, ny); } return; }
      } else if (this.movedDist < 5) return;
      if (this.dragMode === 'orbit') { this.camState.desiredYaw -= dx * 0.0065; this.camState.desiredPitch = THREE.MathUtils.clamp(this.camState.desiredPitch + dy * 0.0055, 0.16, 1.28); }
      else if (this.dragMode === 'pan') this.panByPixels(dx, dy);
    });
    const endPointer = (e: PointerEvent) => {
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) this.lastPinchDist = 0;
      if (this.isPointerDown && this.activePointers.size === 0) {
        const prevMode = this.dragMode, dist = this.movedDist;
        this.isPointerDown = false; this.dragMode = 'none';
        const wasTap = e.type === 'pointerup' && e.button === 0 && (e.pointerType === 'touch' ? dist < 12 : prevMode === 'click');
        if (wasTap && this.onTapWorld) { const [nx, ny] = this.eventToNdc(e); this.onTapWorld(nx, ny); }
      }
    };
    this.canvas.addEventListener('pointerup', endPointer); this.canvas.addEventListener('pointercancel', endPointer);
    this.canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.camState.desiredDist = THREE.MathUtils.clamp(this.camState.desiredDist * (e.deltaY > 0 ? 1.1 : 0.91), 6.5, 85); }, { passive: false });
  }
  private panByPixels(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    const scale = this.camState.dist * 0.0022, sinY = Math.sin(this.camState.yaw), cosY = Math.cos(this.camState.yaw);
    this.camState.desiredTarget.x -= (dx * cosY + dy * sinY) * scale; this.camState.desiredTarget.z -= (-dx * sinY + dy * cosY) * scale;
    this.onManualPan?.();
  }
}
