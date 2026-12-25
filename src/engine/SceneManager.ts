import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { LightingPreset } from '../core/types';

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
  private skyMesh: THREE.Mesh;
  private horizonMountains: THREE.Mesh;
  private composer: EffectComposer;
  private gtaoPass: GTAOPass;
  private bloomPass: UnrealBloomPass;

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
    const maxDpr = window.innerWidth < 768 ? 1.5 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x1f2433, 0.0055);

    this.camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.25, 420);

    this.camState = {
      target: new THREE.Vector3(96, 7.6, 51),
      desiredTarget: new THREE.Vector3(96, 7.6, 51),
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
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 250;
    const d = 46;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.fillLight = new THREE.DirectionalLight(0x93c5fd, 0.45);
    this.fillLight.position.set(-70, 50, -60);
    this.scene.add(this.fillLight);

    // Atmospheric Pyrenean sky dome + distant misty mountain silhouette ring
    this.skyMesh = this.createSkyDome();
    this.scene.add(this.skyMesh);
    this.horizonMountains = this.createHorizonMountains();
    this.scene.add(this.horizonMountains);

    // Physical Image-Based Lighting (IBL) via PMREM RoomEnvironment so stone, iron, gold & water gleam naturally!
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = envRT.texture;
    this.scene.environmentIntensity = 0.62;
    pmrem.dispose();

    // AAA Post-Processing Pipeline: Render -> Ground Truth Ambient Occlusion (GTAO) -> Selective HDR Bloom -> ACES Output!
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.composer = new EffectComposer(this.renderer);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, w < 768 ? 1.5 : 2));
    this.composer.setSize(w, h);

    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    this.gtaoPass = new GTAOPass(this.scene, this.camera, w, h);
    this.gtaoPass.output = GTAOPass.OUTPUT.Default;
    this.gtaoPass.updateGtaoMaterial({
      radius: 0.72,
      distanceExponent: 1.6,
      thickness: 0.85,
      scale: 1.15,
      samples: 12,
      distanceFallOff: 0.9,
      screenSpaceRadius: false,
    });
    this.gtaoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 4,
      radiusExponent: 1,
      rings: 2,
      samples: 8,
    });
    this.gtaoPass.blendIntensity = 0.72;
    this.composer.addPass(this.gtaoPass);

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.34, 0.52, 1.06);
    this.composer.addPass(this.bloomPass);

    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);

    this.applyLighting(gameStore.state.settings.lighting);
    this.bindEvents();

    eventBus.on('lighting:changed', ({ lighting }) => this.applyLighting(lighting));
    eventBus.on('camera:preset', (p) => {
      this.camState.desiredTarget.set(p.x, p.y, p.z);
      this.camState.desiredDist = p.dist;
      this.camState.desiredYaw = p.yaw;
      this.camState.desiredPitch = p.pitch;
    });
    eventBus.on('world:settingsChanged', () => {
      this.renderer.shadowMap.enabled = gameStore.state.settings.highQualityShadows;
      if (gameStore.state.settings.streetView) {
        this.camState.desiredDist = Math.min(this.camState.desiredDist, 9.5);
        this.camState.desiredPitch = 0.24;
      } else if (this.camState.desiredPitch < 0.3) {
        this.camState.desiredDist = Math.max(this.camState.desiredDist, 22);
        this.camState.desiredPitch = 0.48;
      }
    });
  }

  private createSkyDome(): THREE.Mesh {
    const geo = new THREE.SphereGeometry(280, 24, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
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
          vec3 col = mix(uBot, uMid, smoothstep(0.42, 0.64, h));
          col = mix(col, uTop, smoothstep(0.62, 0.92, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    return new THREE.Mesh(geo, mat);
  }

  private createHorizonMountains(): THREE.Mesh {
    // Sculpted 360-deg misty distant Pyrenean alpine mountain range backdrop (banishes bare horizon!)
    const segs = 128;
    const radius = 215;
    const geo = new THREE.CylinderGeometry(radius, radius, 68, segs, 4, true);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (y > 0) {
        const ang = Math.atan2(z, x);
        const ridge =
          Math.sin(ang * 5.0 + 0.6) * 14.0 +
          Math.sin(ang * 13.0 - 1.2) * 7.5 +
          Math.cos(ang * 23.0 + 2.1) * 3.8 +
          Math.abs(Math.sin(ang * 9.0)) * 9.0;
        const frac = y / 34.0;
        pos.setY(i, y + ridge * frac);
      }
    }
    geo.computeVertexNormals();
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uLowCol: { value: new THREE.Color(0xc5c4b8) },
        uPeakCol: { value: new THREE.Color(0x6e85a0) },
      },
      vertexShader: `
        varying float vH;
        void main() {
          vH = clamp((position.y + 10.0) / 55.0, 0.0, 1.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uLowCol;
        uniform vec3 uPeakCol;
        varying float vH;
        void main() {
          vec3 col = mix(uLowCol, uPeakCol, smoothstep(0.15, 0.85, vH));
          float alpha = smoothstep(0.0, 0.12, vH) * (1.0 - smoothstep(0.92, 1.0, vH));
          gl_FragColor = vec4(col, alpha * 0.92);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(96, 12, 96);
    return mesh;
  }

  public applyLighting(preset: LightingPreset): void {
    const u = (this.skyMesh.material as THREE.ShaderMaterial).uniforms;
    const mu = (this.horizonMountains.material as THREE.ShaderMaterial).uniforms;
    if (preset === 'golden') {
      // Rich sunlit Occitan golden-hour contrast (deep emerald pines, warm terracotta, velvet shadows — ZERO chalky washout!)
      u.uTop.value.setHex(0x3a628f);
      u.uMid.value.setHex(0x88aec9);
      u.uBot.value.setHex(0xdfd3bc);
      mu.uLowCol.value.setHex(0xc8c5b8);
      mu.uPeakCol.value.setHex(0x758ca6);
      this.horizonMountains.visible = true;
      this.sunLight.color.setHex(0xffd28e);
      this.sunLight.intensity = 2.35;
      this.hemiLight.color.setHex(0xdcebff);
      this.hemiLight.groundColor.setHex(0x2c2219);
      this.hemiLight.intensity = 0.46;
      this.fillLight.color.setHex(0x8bb8e8);
      this.fillLight.intensity = 0.26;
      this.scene.environmentIntensity = 0.20;
      this.bloomPass.strength = 0.24;
      this.gtaoPass.blendIntensity = 0.78;
      (this.scene.fog as THREE.FogExp2).color.setHex(0xc7c3b6);
      (this.scene.fog as THREE.FogExp2).density = 0.0024;
    } else if (preset === 'twilight') {
      u.uTop.value.setHex(0x0d152e);
      u.uMid.value.setHex(0x2a3357);
      u.uBot.value.setHex(0x8c5646);
      mu.uLowCol.value.setHex(0x3b364d);
      mu.uPeakCol.value.setHex(0x1f2542);
      this.horizonMountains.visible = true;
      this.sunLight.color.setHex(0xff9b62);
      this.sunLight.intensity = 1.45;
      this.hemiLight.color.setHex(0x818cf8);
      this.hemiLight.groundColor.setHex(0x181422);
      this.hemiLight.intensity = 0.48;
      this.fillLight.color.setHex(0x6366f1);
      this.fillLight.intensity = 0.34;
      this.scene.environmentIntensity = 0.22;
      this.bloomPass.strength = 0.38;
      this.gtaoPass.blendIntensity = 0.80;
      (this.scene.fog as THREE.FogExp2).color.setHex(0x212136);
      (this.scene.fog as THREE.FogExp2).density = 0.0048;
    } else {
      // Crypt / Dungeon — Pure floating Dwarven-Forge diorama darkness + dramatic glowing candlelight & crisp bloom!
      u.uTop.value.setHex(0x050508);
      u.uMid.value.setHex(0x07060b);
      u.uBot.value.setHex(0x0a080f);
      this.horizonMountains.visible = false;
      this.sunLight.color.setHex(0xffba66);
      this.sunLight.intensity = 1.38;
      this.hemiLight.color.setHex(0x8e82ba);
      this.hemiLight.groundColor.setHex(0x1d1622);
      this.hemiLight.intensity = 0.62;
      this.fillLight.color.setHex(0xfb923c);
      this.fillLight.intensity = 0.56;
      this.scene.environmentIntensity = 0.24;
      this.bloomPass.strength = 0.36;
      this.gtaoPass.blendIntensity = 0.82;
      (this.scene.fog as THREE.FogExp2).color.setHex(0x08070d);
      (this.scene.fog as THREE.FogExp2).density = 0.0080;
    }
  }

  public focusPoint(x: number, y: number, z: number, snap = false): void {
    this.camState.desiredTarget.set(x, y, z);
    if (snap) {
      this.camState.target.set(x, y, z);
    }
  }

  public update(dt: number): void {
    const smooth = Math.min(1, dt * 8.5);
    this.camState.target.lerp(this.camState.desiredTarget, smooth);
    this.camState.dist += (this.camState.desiredDist - this.camState.dist) * smooth;
    this.camState.yaw += (this.camState.desiredYaw - this.camState.yaw) * smooth;
    this.camState.pitch += (this.camState.desiredPitch - this.camState.pitch) * smooth;

    const cp = Math.cos(this.camState.pitch);
    const sp = Math.sin(this.camState.pitch);
    const cx = this.camState.target.x + Math.sin(this.camState.yaw) * cp * this.camState.dist;
    const cy = this.camState.target.y + sp * this.camState.dist + 1.2;
    const cz = this.camState.target.z + Math.cos(this.camState.yaw) * cp * this.camState.dist;

    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(
      this.camState.target.x,
      this.camState.target.y + 0.9,
      this.camState.target.z
    );

    // Keep sky dome & shadow frustum centered near camera target
    this.skyMesh.position.copy(this.camState.target);
    this.horizonMountains.position.set(
      this.camState.target.x,
      this.camState.target.y - 6,
      this.camState.target.z
    );
    this.sunLight.position.set(
      this.camState.target.x + 48,
      this.camState.target.y + 68,
      this.camState.target.z + 32
    );
    this.sunLight.target.position.copy(this.camState.target);
    this.sunLight.target.updateMatrixWorld();

    this.composer.render();
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, w < 768 ? 1.5 : 2);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
      this.gtaoPass.setSize(w, h);
      this.bloomPass.setSize(w, h);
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

      // Two-finger pinch zoom + pan on mobile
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
