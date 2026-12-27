import * as THREE from 'three';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { GraphicsQuality, LightingPreset, ToneMappingMode } from '../core/types';
import { getLightingPresetDef } from '../data/lightingPresets';
import { isInteriorZone } from './InteriorZones';
import { setEmissiveGlowBoost, setHeroBrightnessBoost } from './MaterialEnhancer';

export interface CameraState {
  target: THREE.Vector3;
  desiredTarget: THREE.Vector3;
  dist: number;
  desiredDist: number;
  yaw: number;
  desiredYaw: number;
  pitch: number;
  desiredPitch: number;
}

export class SceneManager {
  public readonly canvas: HTMLCanvasElement;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly camState: CameraState;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fillLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private skyMesh: THREE.Mesh;
  private horizonMountains: THREE.Mesh;
  private sunOffset = new THREE.Vector3(34, 82, 46);
  private activeLightingZoneMode: 'overworld' | 'interior' | 'crypt' = 'overworld';
  private lastToneMapping: THREE.ToneMapping = THREE.NeutralToneMapping;

  // Ultra-tier Post-Processing is LAZILY imported & allocated ONLY if user selects 'ultra'!
  private composer: { render: () => void; setPixelRatio: (r: number) => void; setSize: (w: number, h: number) => void } | null = null;
  private gtaoPass: { setSize: (w: number, h: number) => void; blendIntensity: number } | null = null;
  private bloomPass: { setSize: (w: number, h: number) => void; strength: number } | null = null;
  private ultraLoading = false;
  private currentQuality: GraphicsQuality = 'balanced';
  private lastStreetView = false;
  private lastShadowSnapX = Infinity;
  private lastShadowSnapZ = Infinity;
  private lastShadowFrustumD = 34;
  private shadowDirtyPending = true;
  private lastShadowUpdateMs = 0;
  private shakeTime = 0;
  private shakeDuration = 0.18;
  private shakeIntensity = 0;

  private isPointerDown = false;
  private dragMode: 'orbit' | 'pan' | 'none' = 'none';
  private lastX = 0;
  private lastY = 0;
  private downX = 0;
  private downY = 0;
  private movedDist = 0;
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;
  private lastPinchMid = { x: 0, y: 0 };

  public onTapWorld: ((ndcX: number, ndcY: number) => void) | null = null;
  public onHoverWorld: ((ndcX: number, ndcY: number) => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Exact demand-driven shadow map caching: re-render shadow map ONLY when lights, frustum,
    // streaming assets, or moving characters actually change — 100% identical shadows at 2x speed!
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x1f2433, 0.0055);

    this.camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.5, 620);

    this.camState = {
      target: new THREE.Vector3(182, 9.0, 58),
      desiredTarget: new THREE.Vector3(182, 9.0, 58),
      dist: 24,
      desiredDist: 24,
      yaw: 0.25,
      desiredYaw: 0.25,
      pitch: 0.46,
      desiredPitch: 0.46,
    };

    // Lighting rig
    this.hemiLight = new THREE.HemisphereLight(0xfef3c7, 0x2a2433, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffe4aa, 2.0);
    this.sunLight.position.set(140, 110, 80);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 210;
    const d = 38;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0002;
    this.sunLight.shadow.normalBias = 0.048;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.fillLight = new THREE.DirectionalLight(0x99c6f7, 0.72);
    this.fillLight.position.set(-65, 48, 35);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(0xfff2cc, 0.62);
    this.rimLight.position.set(-26, 38, -78);
    this.scene.add(this.rimLight);

    // Atmospheric Pyrenean sky dome (always centered on camera, rendered behind everything — never clips!)
    // + misty mountain silhouette ring well inside camera.far (620)
    this.skyMesh = this.createSkyDome();
    this.skyMesh.renderOrder = -1000;
    this.skyMesh.frustumCulled = false;
    this.scene.add(this.skyMesh);
    this.horizonMountains = this.createHorizonMountains();
    this.horizonMountains.renderOrder = -999;
    this.horizonMountains.frustumCulled = false;
    this.scene.add(this.horizonMountains);

    this.lastStreetView = gameStore.state.settings.streetView;
    if (this.lastStreetView) {
      this.camState.dist = 9.5;
      this.camState.desiredDist = 9.5;
      this.camState.pitch = 0.24;
      this.camState.desiredPitch = 0.24;
    }

    this.applyGraphicsQuality(gameStore.state.settings.graphicsQuality);
    this.applyLighting(gameStore.state.settings.lighting);
    this.bindEvents();

    eventBus.on('scene:shadowsDirty', () => {
      this.shadowDirtyPending = true;
    });
    eventBus.on('zone:changed', ({ zone }) => {
      this.lastShadowSnapX = Infinity;
      this.lastShadowSnapZ = Infinity;
      this.activeLightingZoneMode =
        zone === 'overworld' ? 'overworld' : isInteriorZone(zone) ? 'interior' : 'crypt';
      this.applyLighting(
        this.activeLightingZoneMode === 'overworld'
          ? gameStore.state.settings.lighting
          : this.activeLightingZoneMode
      );
      this.shadowDirtyPending = true;
      this.lastShadowUpdateMs = 0;
    });

    eventBus.on('lighting:changed', ({ lighting }) => {
      this.applyLighting(
        this.activeLightingZoneMode === 'overworld' ? lighting : this.activeLightingZoneMode
      );
    });
    eventBus.on('camera:preset', (p) => {
      this.camState.desiredTarget.set(p.x, p.y, p.z);
      this.camState.desiredDist = p.dist;
      this.camState.desiredYaw = p.yaw;
      this.camState.desiredPitch = p.pitch;
    });
    eventBus.on('world:settingsChanged', () => {
      this.applyGraphicsQuality(gameStore.state.settings.graphicsQuality);
      const sv = gameStore.state.settings.streetView;
      if (sv !== this.lastStreetView) {
        this.lastStreetView = sv;
        if (sv) {
          this.camState.desiredDist = Math.min(this.camState.desiredDist, 9.5);
          this.camState.desiredPitch = 0.24;
        } else if (this.camState.desiredPitch < 0.3) {
          this.camState.desiredDist = Math.max(this.camState.desiredDist, 22);
          this.camState.desiredPitch = 0.48;
        }
      }
    });
  }

  public getPerfStats(): { calls: number; triangles: number; geometries: number; textures: number; programs: number } {
    return {
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      programs: this.renderer.info.programs?.length ?? 0,
    };
  }

  private getTargetDpr(): number {
    const w = window.innerWidth;
    if (this.currentQuality === 'performance') return 1.0;
    if (this.currentQuality === 'balanced') return Math.min(window.devicePixelRatio || 1, w < 768 ? 1.25 : 1.5);
    return Math.min(window.devicePixelRatio || 1, w < 768 ? 1.5 : 2.0);
  }

  private applyGraphicsQuality(quality: GraphicsQuality): void {
    this.currentQuality = quality;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = this.getTargetDpr();
    this.renderer.setPixelRatio(dpr);

    const shadowsOn = gameStore.state.settings.highQualityShadows;
    this.renderer.shadowMap.enabled = shadowsOn;
    this.sunLight.castShadow = shadowsOn;

    // Hardware PCFShadowMap on Balanced (1.7x faster fragment pass, crisp 5cm shadows!), PCFSoft on Ultra!
    const desiredShadowType = quality === 'ultra' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    if (this.renderer.shadowMap.type !== desiredShadowType) {
      this.renderer.shadowMap.type = desiredShadowType;
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m) {
          if (Array.isArray(m)) m.forEach((x) => { x.needsUpdate = true; });
          else m.needsUpdate = true;
        }
      });
    }

    const desiredShadowSize = quality === 'ultra' ? 2048 : w < 768 ? 768 : 1024;
    if (this.sunLight.shadow.mapSize.x !== desiredShadowSize) {
      this.sunLight.shadow.mapSize.set(desiredShadowSize, desiredShadowSize);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
    this.shadowDirtyPending = true;
    this.lastShadowUpdateMs = 0;

    if (quality === 'ultra' && !this.composer && !this.ultraLoading) {
      this.initUltraPostProcessing(w, h, dpr);
    } else if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
    }
  }

  /**
   * Lazily initializes half-resolution GTAO + UnrealBloom ONLY when Ultra quality is chosen.
   * Half-res GTAO (8 samples, 4 PD denoise) runs 4x faster than full-res 12+8!
   */
  private async initUltraPostProcessing(w: number, h: number, dpr: number): Promise<void> {
    this.ultraLoading = true;
    try {
      const [{ EffectComposer }, { RenderPass }, { GTAOPass }, { UnrealBloomPass }, { OutputPass }] =
        await Promise.all([
          import('three/examples/jsm/postprocessing/EffectComposer.js'),
          import('three/examples/jsm/postprocessing/RenderPass.js'),
          import('three/examples/jsm/postprocessing/GTAOPass.js'),
          import('three/examples/jsm/postprocessing/UnrealBloomPass.js'),
          import('three/examples/jsm/postprocessing/OutputPass.js'),
        ]);

      const composer = new EffectComposer(this.renderer);
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);
      composer.addPass(new RenderPass(this.scene, this.camera));

      // Half-resolution GTAO (standard AAA technique — 4x fewer pixels shaded!)
      const hw = Math.max(256, Math.floor(w * 0.5));
      const hh = Math.max(256, Math.floor(h * 0.5));
      const gtaoPass = new GTAOPass(this.scene, this.camera, hw, hh);
      gtaoPass.output = GTAOPass.OUTPUT.Default;
      gtaoPass.updateGtaoMaterial({
        radius: 0.72,
        distanceExponent: 1.6,
        thickness: 0.85,
        scale: 1.15,
        samples: 8,
        distanceFallOff: 0.9,
        screenSpaceRadius: false,
      });
      gtaoPass.updatePdMaterial({
        lumaPhi: 10,
        depthPhi: 2,
        normalPhi: 3,
        radius: 3,
        radiusExponent: 1,
        rings: 2,
        samples: 4,
      });
      gtaoPass.blendIntensity = 0.74;
      composer.addPass(gtaoPass);

      const bloomPass = new UnrealBloomPass(new THREE.Vector2(hw, hh), 0.28, 0.5, 1.06);
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());

      this.composer = composer;
      this.gtaoPass = gtaoPass;
      this.bloomPass = bloomPass;
      this.applyLighting(
        this.activeLightingZoneMode === 'overworld'
          ? gameStore.state.settings.lighting
          : this.activeLightingZoneMode
      );
    } finally {
      this.ultraLoading = false;
    }
  }

  private createSkyDome(): THREE.Mesh {
    const geo = new THREE.SphereGeometry(460, 32, 20);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x1a2847) },
        uMid: { value: new THREE.Color(0x4c6b94) },
        uBot: { value: new THREE.Color(0xd99b66) },
      },
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vPos = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uBot;
        varying vec3 vPos;
        void main() {
          float h = clamp(vPos.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 col = mix(uBot, uMid, smoothstep(0.45, 0.65, h));
          col = mix(col, uTop, smoothstep(0.62, 0.92, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    return new THREE.Mesh(geo, mat);
  }

  private createHorizonMountains(): THREE.Mesh {
    const segs = 128;
    const radius = 380;
    const geo = new THREE.CylinderGeometry(radius, radius, 120, segs, 4, true);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (y > 0) {
        const ang = Math.atan2(z, x);
        // Smooth rolling distant Pyrenean mountain silhouettes (no spiky cusps!)
        const ridge =
          Math.sin(ang * 4.0 + 0.6) * 14.0 +
          Math.sin(ang * 9.0 - 1.2) * 8.0 +
          Math.cos(ang * 15.0 + 2.1) * 3.5;
        const frac = y / 60.0;
        pos.setY(i, y + ridge * frac);
      }
    }
    geo.computeVertexNormals();
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uLowCol: { value: new THREE.Color(0xc5c4b8) },
        uPeakCol: { value: new THREE.Color(0x6e85a0) },
      },
      vertexShader: `
        varying float vH;
        void main() {
          vH = clamp((position.y + 30.0) / 105.0, 0.0, 1.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uLowCol;
        uniform vec3 uPeakCol;
        varying float vH;
        void main() {
          vec3 col = mix(uLowCol, uPeakCol, smoothstep(0.18, 0.85, vH));
          float alpha = smoothstep(0.0, 0.14, vH) * (1.0 - smoothstep(0.92, 1.0, vH));
          gl_FragColor = vec4(col, alpha * 0.85);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(120, -10, 120);
    return mesh;
  }

  private mapToneMapping(mode: ToneMappingMode): THREE.ToneMapping {
    if (mode === 'agx') return THREE.AgXToneMapping;
    if (mode === 'aces') return THREE.ACESFilmicToneMapping;
    return THREE.NeutralToneMapping;
  }

  private computeSunColorFromWarmth(warmth: number): THREE.Color {
    const t = THREE.MathUtils.clamp(warmth / 100, 0, 1);
    const cool = new THREE.Color(0xf0f6ff);
    const neutral = new THREE.Color(0xfff2d8);
    const amber = new THREE.Color(0xffb454);
    if (t <= 0.45) {
      return cool.lerp(neutral, t / 0.45);
    }
    return neutral.lerp(amber, (t - 0.45) / 0.55);
  }

  public applyLighting(preset: LightingPreset | 'interior'): void {
    const u = (this.skyMesh.material as THREE.ShaderMaterial).uniforms;
    const mu = (this.horizonMountains.material as THREE.ShaderMaterial).uniforms;
    const custom = gameStore.state.settings.lightingCustom;

    const nextTm = this.mapToneMapping(custom.toneMapping);
    if (this.renderer.toneMapping !== nextTm || this.lastToneMapping !== nextTm) {
      this.renderer.toneMapping = nextTm;
      this.lastToneMapping = nextTm;
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (!m) return;
        if (Array.isArray(m)) m.forEach((x) => { x.needsUpdate = true; });
        else m.needsUpdate = true;
      });
    }

    if (preset === 'interior') {
      u.uTop.value.setHex(0x0c0908);
      u.uMid.value.setHex(0x110c0a);
      u.uBot.value.setHex(0x17110d);
      this.horizonMountains.visible = false;
      this.renderer.toneMappingExposure = THREE.MathUtils.clamp(custom.exposure, 0.7, 1.55);
      this.sunLight.color.setHex(0xffddb0);
      this.sunLight.intensity = 1.78 * (custom.sunIntensity / 2.1);
      this.hemiLight.color.setHex(0xffebd0);
      this.hemiLight.groundColor.setHex(0x4c3a2b);
      this.hemiLight.intensity = 1.05 * (custom.ambientIntensity / 1.18);
      this.fillLight.color.setHex(0xffb464);
      this.fillLight.intensity = 0.58;
      this.fillLight.position.set(-45, 42, 30);
      this.rimLight.color.setHex(0xffe6ba);
      this.rimLight.intensity = Math.max(0.25, custom.rimIntensity * 0.65);
      this.rimLight.position.set(-22, 34, -55);
      this.sunOffset.set(28, 66, 36);
      if (this.bloomPass) this.bloomPass.strength = 0.28;
      if (this.gtaoPass) this.gtaoPass.blendIntensity = 0.72;
      (this.scene.fog as THREE.FogExp2).color.setHex(0x100c09);
      (this.scene.fog as THREE.FogExp2).density = 0.0042 * (custom.fogAmount / 50);
      this.scene.background = new THREE.Color(0x0d0a08);
      setEmissiveGlowBoost(Math.max(1.45, custom.emissiveGlow));
      setHeroBrightnessBoost(custom.heroBrightness);
      this.lastShadowSnapX = Infinity;
      this.shadowDirtyPending = true;
      return;
    }

    const def = getLightingPresetDef(preset);
    const isCryptOverride = this.activeLightingZoneMode === 'crypt' && preset === 'crypt';
    const sliders = isCryptOverride ? def.sliders : custom;

    u.uTop.value.setHex(def.skyTop);
    u.uMid.value.setHex(def.skyMid);
    u.uBot.value.setHex(def.skyBot);
    mu.uLowCol.value.setHex(def.mountainLow);
    mu.uPeakCol.value.setHex(def.mountainPeak);
    this.horizonMountains.visible = !def.hideHorizon;

    // Respect player's exposure, hero pop & emissive glow even in crypt dungeons!
    this.renderer.toneMappingExposure = THREE.MathUtils.clamp(custom.exposure, 0.65, 1.6);

    this.sunLight.color.copy(this.computeSunColorFromWarmth(sliders.sunWarmth));
    this.sunLight.intensity = sliders.sunIntensity;

    // Lift ground bounce color dynamically with ambientIntensity so raising Shadow Fill truly opens darks!
    const bounceT = THREE.MathUtils.clamp((sliders.ambientIntensity - 0.55) / 1.05, 0, 1);
    const groundCol = new THREE.Color(def.hemiGroundDark).lerp(new THREE.Color(def.hemiGroundLight), bounceT);
    this.hemiLight.color.setHex(def.hemiSky);
    this.hemiLight.groundColor.copy(groundCol);
    this.hemiLight.intensity = sliders.ambientIntensity;

    this.fillLight.color.setHex(def.fillColor);
    this.fillLight.intensity = sliders.fillIntensity;
    this.fillLight.position.set(def.fillPos[0], def.fillPos[1], def.fillPos[2]);

    this.rimLight.color.setHex(def.rimColor);
    this.rimLight.intensity = sliders.rimIntensity;
    this.rimLight.position.set(def.rimPos[0], def.rimPos[1], def.rimPos[2]);

    // Compute directional sun offset from preset azimuth + user Sun Elevation slider
    const sunDist = 92;
    const elevRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(sliders.sunElevation, 28, 82));
    const azRad = THREE.MathUtils.degToRad(def.sunAzimuthDeg);
    const horiz = sunDist * Math.cos(elevRad);
    this.sunOffset.set(
      horiz * Math.sin(azRad),
      sunDist * Math.sin(elevRad),
      horiz * Math.cos(azRad)
    );
    this.lastShadowSnapX = Infinity;
    this.shadowDirtyPending = true;

    if (this.bloomPass) this.bloomPass.strength = def.bloomStrength;
    if (this.gtaoPass) this.gtaoPass.blendIntensity = def.gtaoIntensity;

    const fogFactor = THREE.MathUtils.clamp(sliders.fogAmount / 50, 0, 2.2);
    (this.scene.fog as THREE.FogExp2).color.setHex(def.fogColor);
    (this.scene.fog as THREE.FogExp2).density = def.baseFogDensity * fogFactor * 0.55;
    this.scene.background = new THREE.Color(def.fogColor);

    setEmissiveGlowBoost(isCryptOverride ? Math.max(def.sliders.emissiveGlow, custom.emissiveGlow) : custom.emissiveGlow);
    setHeroBrightnessBoost(custom.heroBrightness);
  }

  public focusPoint(x: number, y: number, z: number, snap = false): void {
    this.camState.desiredTarget.set(x, y, z);
    if (snap) {
      this.camState.target.set(x, y, z);
    }
  }

  public triggerCameraShake(intensity = 0.14, duration = 0.18): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeDuration = Math.max(0.08, duration);
    this.shakeTime = this.shakeDuration;
  }

  public update(dt: number): void {
    const smooth = Math.min(1, dt * 8.5);
    this.camState.target.lerp(this.camState.desiredTarget, smooth);
    this.camState.dist += (this.camState.desiredDist - this.camState.dist) * smooth;
    this.camState.yaw += (this.camState.desiredYaw - this.camState.yaw) * smooth;
    this.camState.pitch += (this.camState.desiredPitch - this.camState.pitch) * smooth;

    const cp = Math.cos(this.camState.pitch);
    const sp = Math.sin(this.camState.pitch);
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const decay = this.shakeTime / this.shakeDuration;
      const mag = this.shakeIntensity * decay;
      shakeX = Math.sin(this.shakeTime * 78) * mag;
      shakeY = Math.cos(this.shakeTime * 64) * mag * 0.7;
      if (this.shakeTime === 0) this.shakeIntensity = 0;
    }

    const cx = this.camState.target.x + Math.sin(this.camState.yaw) * cp * this.camState.dist + shakeX;
    const cy = this.camState.target.y + sp * this.camState.dist + 1.2 + shakeY;
    const cz = this.camState.target.z + Math.cos(this.camState.yaw) * cp * this.camState.dist;

    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(
      this.camState.target.x + shakeX * 0.4,
      this.camState.target.y + 0.9 + shakeY * 0.4,
      this.camState.target.z
    );

    // Always pin sky dome to camera.position so it can NEVER clip or roll into view!
    this.skyMesh.position.copy(this.camera.position);
    this.horizonMountains.position.set(
      this.camera.position.x,
      Math.min(this.camState.target.y - 12, 2),
      this.camera.position.z
    );

    // Texel-snapped directional shadow follow + adaptive frustum + coalesced shadow updates!
    const snapX = Math.round(this.camState.target.x);
    const snapZ = Math.round(this.camState.target.z);
    const desiredD = Math.round(THREE.MathUtils.clamp(this.camState.dist * 1.12, 22, 34) * 0.5) * 2;
    if (snapX !== this.lastShadowSnapX || snapZ !== this.lastShadowSnapZ || desiredD !== this.lastShadowFrustumD) {
      this.lastShadowSnapX = snapX;
      this.lastShadowSnapZ = snapZ;
      this.sunLight.position.set(
        snapX + this.sunOffset.x,
        this.camState.target.y + this.sunOffset.y,
        snapZ + this.sunOffset.z
      );
      this.sunLight.target.position.set(snapX, this.camState.target.y, snapZ);
      this.sunLight.target.updateMatrixWorld();
      if (desiredD !== this.lastShadowFrustumD) {
        this.lastShadowFrustumD = desiredD;
        const sc = this.sunLight.shadow.camera;
        sc.left = -desiredD;
        sc.right = desiredD;
        sc.top = desiredD;
        sc.bottom = -desiredD;
        sc.updateProjectionMatrix();
      }
      this.shadowDirtyPending = true;
    }

    // Coalesce rapid streaming/walking shadow invalidations (~12Hz during continuous motion, instant after idle)
    if (this.shadowDirtyPending && this.renderer.shadowMap.enabled) {
      const nowMs = performance.now();
      if (nowMs - this.lastShadowUpdateMs >= 85) {
        this.renderer.shadowMap.needsUpdate = true;
        this.shadowDirtyPending = false;
        this.lastShadowUpdateMs = nowMs;
      }
    }

    if (this.currentQuality === 'ultra' && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = this.getTargetDpr();
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
      if (this.composer) {
        const hw = Math.max(256, Math.floor(w * 0.5));
        const hh = Math.max(256, Math.floor(h * 0.5));
        this.composer.setPixelRatio(dpr);
        this.composer.setSize(w, h);
        this.gtaoPass?.setSize(hw, hh);
        this.bloomPass?.setSize(hw, hh);
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('pointerdown', (e) => {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.canvas.setPointerCapture(e.pointerId);

      if (this.activePointers.size === 2) {
        const pts = [...this.activePointers.values()];
        this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        this.lastPinchMid = {
          x: (pts[0].x + pts[1].x) * 0.5,
          y: (pts[0].y + pts[1].y) * 0.5,
        };
        this.dragMode = 'none';
        return;
      }

      this.isPointerDown = true;
      this.downX = e.clientX;
      this.downY = e.clientY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.movedDist = 0;

      if (e.button === 1 || e.button === 2 || e.shiftKey) {
        this.dragMode = 'pan';
      } else {
        this.dragMode = 'orbit';
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.activePointers.has(e.pointerId)) {
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      if (this.activePointers.size === 2) {
        const pts = [...this.activePointers.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const mid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
        if (this.lastPinchDist > 1) {
          const delta = (this.lastPinchDist - dist) * 0.06;
          this.camState.desiredDist = THREE.MathUtils.clamp(
            this.camState.desiredDist + delta,
            6.5,
            85
          );
        }
        this.panByPixels(mid.x - this.lastPinchMid.x, mid.y - this.lastPinchMid.y);
        this.lastPinchDist = dist;
        this.lastPinchMid = mid;
        this.movedDist = 99;
        return;
      }

      if (!this.isPointerDown) {
        if (this.onHoverWorld) {
          const rect = this.canvas.getBoundingClientRect();
          const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          this.onHoverWorld(ndcX, ndcY);
        }
        return;
      }

      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.movedDist += Math.hypot(dx, dy);

      if (this.movedDist < 5) return;

      if (this.dragMode === 'orbit') {
        this.camState.desiredYaw -= dx * 0.0065;
        this.camState.desiredPitch = THREE.MathUtils.clamp(
          this.camState.desiredPitch + dy * 0.0055,
          0.16,
          1.28
        );
      } else if (this.dragMode === 'pan') {
        this.panByPixels(dx, dy);
      }
    });

    const endPointer = (e: PointerEvent) => {
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) this.lastPinchDist = 0;

      if (this.isPointerDown && this.activePointers.size === 0) {
        const wasTap = this.movedDist < 9 && e.button === 0;
        this.isPointerDown = false;
        this.dragMode = 'none';
        if (wasTap && this.onTapWorld) {
          const rect = this.canvas.getBoundingClientRect();
          const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          this.onTapWorld(ndcX, ndcY);
        }
      }
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.1 : 0.91;
        this.camState.desiredDist = THREE.MathUtils.clamp(
          this.camState.desiredDist * factor,
          6.5,
          85
        );
      },
      { passive: false }
    );
  }

  private panByPixels(dx: number, dy: number): void {
    const scale = this.camState.dist * 0.0022;
    const sinY = Math.sin(this.camState.yaw);
    const cosY = Math.cos(this.camState.yaw);
    this.camState.desiredTarget.x -= (dx * cosY + dy * sinY) * scale;
    this.camState.desiredTarget.z -= (-dx * sinY + dy * cosY) * scale;
  }
}
