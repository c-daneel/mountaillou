import * as THREE from 'three';

export interface BowController {
  root: THREE.Group;
  setDraw(k: number, showArrow: boolean): void;
  getNockWorldPos(out: THREE.Vector3): THREE.Vector3;
}
export interface PendulumController { pivot: THREE.Group; update(dt: number): void; }
export interface BuiltWeapon {
  mesh: THREE.Group; hand: 'rHand' | 'lHand'; offhandMesh?: THREE.Group;
  carry: 'one' | 'long' | 'bow' | 'dual' | 'staff' | 'censer' | 'crossbow';
  hidesShield: boolean; bow?: BowController; pendulum?: PendulumController;
}

// Shared immutable GPU geometry & base-material caches (userData.shared = true -> NEVER prematurely disposed!)
const geoCache = new Map<string, THREE.BufferGeometry>();
const matCache = new Map<string, THREE.MeshStandardMaterial>();

function sharedGeo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) { g = make(); g.userData.shared = true; geoCache.set(key, g); }
  return g;
}

function mat(hex: number, roughness = 0.65, metalness = 0.15, emissive = 0, emissiveIntensity = 0): THREE.MeshStandardMaterial {
  const key = `${hex}_${roughness}_${metalness}_${emissive}_${emissiveIntensity}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: hex, roughness, metalness, emissive, emissiveIntensity });
    m.userData.shared = true;
    matCache.set(key, m);
  }
  return m;
}

export function disposeUnshared(root: THREE.Object3D): void {
  root.traverse((c) => {
    const mesh = c as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry && !mesh.geometry.userData?.shared) mesh.geometry.dispose();
    const ms = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of ms) if (m && !m.userData?.shared) m.dispose();
  });
}

const gBox = (w: number, h: number, d: number) => sharedGeo(`b_${w}_${h}_${d}`, () => new THREE.BoxGeometry(w, h, d));
const gCyl = (rt: number, rb: number, h: number, s = 8) => sharedGeo(`cy_${rt}_${rb}_${h}_${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s));
const gCone = (r: number, h: number, s = 4) => sharedGeo(`co_${r}_${h}_${s}`, () => new THREE.ConeGeometry(r, h, s));
const gSph = (r: number, w = 8, h = 6) => sharedGeo(`sp_${r}_${w}_${h}`, () => new THREE.SphereGeometry(r, w, h));
const gOct = (r: number, d = 0) => sharedGeo(`oc_${r}_${d}`, () => new THREE.OctahedronGeometry(r, d));
const gTor = (r: number, t: number, rs = 6, ts = 12, arc = Math.PI * 2) =>
  sharedGeo(`to_${r}_${t}_${rs}_${ts}_${arc.toFixed(3)}`, () => new THREE.TorusGeometry(r, t, rs, ts, arc));

function addPart(
  parent: THREE.Object3D, geo: THREE.BufferGeometry, material: THREE.Material,
  pos: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]
): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.position.set(pos[0], pos[1], pos[2]); m.rotation.set(rot[0], rot[1], rot[2]); m.scale.set(scale[0], scale[1], scale[2]);
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m);
  return m;
}

function applyTemperSheen(group: THREE.Group, temperLevel: number): void {
  if (temperLevel <= 0) return;
  const emisHex = temperLevel >= 3 ? 0xff7a1a : temperLevel === 2 ? 0x67e8f9 : 0xfbbf24;
  const emisInt = temperLevel >= 3 ? 0.42 : temperLevel === 2 ? 0.28 : 0.16;
  group.traverse((c) => {
    const mesh = c as THREE.Mesh;
    const m = mesh.material as THREE.MeshStandardMaterial | undefined;
    if (m?.isMeshStandardMaterial && m.metalness >= 0.5) {
      const cloned = m.clone();
      cloned.userData.shared = false;
      cloned.emissive.setHex(emisHex);
      cloned.emissiveIntensity = Math.max(cloned.emissiveIntensity, emisInt);
      mesh.material = cloned;
    }
  });
}

function buildSwordMesh(bladeLen: number, bladeW: number, bladeHex: number, guardHex: number, gripHex: number, emissive = 0, emissiveInt = 0): THREE.Group {
  const g = new THREE.Group();
  const steel = mat(bladeHex, 0.24, 0.86, emissive, emissiveInt), guard = mat(guardHex, 0.32, 0.78), grip = mat(gripHex, 0.82, 0.08);
  addPart(g, gCyl(0.017, 0.019, 0.20, 8), grip, [0, 0, -0.02], [Math.PI / 2, 0, 0]);
  addPart(g, gOct(0.032, 1), guard, [0, 0, -0.14]);
  addPart(g, gBox(0.22, 0.026, 0.028), guard, [0, 0, 0.09]);
  addPart(g, gSph(0.020, 6, 6), guard, [-0.11, 0, 0.09]);
  addPart(g, gSph(0.020, 6, 6), guard, [0.11, 0, 0.09]);
  addPart(g, gBox(bladeW, 0.014, bladeLen * 0.84), steel, [0, 0, 0.10 + bladeLen * 0.42]);
  addPart(g, gCone(bladeW * 0.54, bladeLen * 0.18, 4), steel, [0, 0, 0.10 + bladeLen * 0.93], [Math.PI / 2, Math.PI / 4, 0], [1, 1, 0.35]);
  return g;
}

function buildDirkMesh(bladeHex: number, guardHex: number, emissive = 0): THREE.Group {
  const g = new THREE.Group();
  const steel = mat(bladeHex, 0.26, 0.85, emissive, emissive ? 0.35 : 0), guard = mat(guardHex, 0.35, 0.72), grip = mat(0x282220, 0.85, 0.05);
  addPart(g, gCyl(0.014, 0.015, 0.14, 7), grip, [0, 0, -0.01], [Math.PI / 2, 0, 0]);
  addPart(g, gSph(0.022, 6, 6), guard, [0, 0, -0.09]);
  addPart(g, gBox(0.11, 0.018, 0.020), guard, [0, 0, 0.065]);
  addPart(g, gBox(0.032, 0.010, 0.28), steel, [0, 0, 0.21]);
  addPart(g, gCone(0.018, 0.11, 4), steel, [0, 0, 0.40], [Math.PI / 2, Math.PI / 4, 0], [1, 1, 0.35]);
  return g;
}

function createPendulum(pivot: THREE.Group): PendulumController {
  const wp = new THREE.Vector3(), prev = new THREE.Vector3(), invQ = new THREE.Quaternion();
  const down = new THREE.Vector3(0, -1, 0), locDown = new THREE.Vector3(), accel = new THREE.Vector3();
  let init = false, vx = 0, vz = 0, ax = 0, az = 0;
  return {
    pivot,
    update(dt: number) {
      if (dt <= 0 || dt > 0.25 || !pivot.parent) return;
      pivot.parent.updateWorldMatrix(true, false);
      pivot.getWorldPosition(wp);
      if (!init) { prev.copy(wp); init = true; }
      const invDt = 1 / Math.max(dt, 0.008);
      const dvx = (wp.x - prev.x) * invDt, dvz = (wp.z - prev.z) * invDt;
      prev.copy(wp);
      pivot.parent.getWorldQuaternion(invQ).invert();
      locDown.copy(down).applyQuaternion(invQ).normalize();
      accel.set(-dvx * 0.16, 0, -dvz * 0.16).applyQuaternion(invQ);
      const tx = Math.max(-0.85, Math.min(0.85, Math.atan2(locDown.z + accel.z * 0.12, -locDown.y + 0.001)));
      const tz = Math.max(-0.85, Math.min(0.85, Math.atan2(-(locDown.x + accel.x * 0.12), -locDown.y + 0.001)));
      const d = Math.exp(-5.5 * dt);
      vx = (vx + (tx - ax) * 28 * dt) * d; vz = (vz + (tz - az) * 28 * dt) * d;
      ax = Math.max(-1.05, Math.min(1.05, ax + vx * dt)); az = Math.max(-1.05, Math.min(1.05, az + vz * dt));
      pivot.rotation.set(ax, 0, az);
    },
  };
}

function buildLanternStaffMesh(crystal: boolean): { mesh: THREE.Group; pendulum: PendulumController } {
  const g = new THREE.Group();
  const wood = mat(crystal ? 0x3b2c3d : 0x523620, 0.85, 0.05), brass = mat(0xd4a442, 0.30, 0.80);
  const glow = mat(crystal ? 0x38bdf8 : 0xffaa33, 0.2, 0.1, crystal ? 0x38bdf8 : 0xff881a, 1.8);
  addPart(g, gCyl(0.020, 0.024, 1.58, 8), wood, [0, 0, 0.04], [Math.PI / 2, 0, 0]);
  addPart(g, gCyl(0.025, 0.025, 0.06, 8), brass, [0, 0, 0.78], [Math.PI / 2, 0, 0]);
  addPart(g, gCyl(0.025, 0.025, 0.06, 8), brass, [0, 0, -0.70], [Math.PI / 2, 0, 0]);
  const pivot = new THREE.Group();
  if (crystal) {
    addPart(g, gTor(0.11, 0.016, 6, 14), brass, [0, 0, 0.96], [0, Math.PI / 2, 0]);
    pivot.position.set(0, 0, 0.96);
    addPart(pivot, gOct(0.085, 0), glow, [0, -0.02, 0], [0, 0, 0], [0.85, 1.35, 0.85]);
  } else {
    addPart(g, gTor(0.11, 0.018, 6, 12, Math.PI * 1.15), wood, [0, 0.07, 0.85], [0, Math.PI / 2, -0.4]);
    pivot.position.set(0, 0.15, 0.92);
    addPart(pivot, gCyl(0.008, 0.008, 0.12, 5), brass, [0, -0.06, 0]);
    addPart(pivot, gCyl(0.06, 0.045, 0.03, 6), brass, [0, -0.12, 0]);
    addPart(pivot, gCyl(0.052, 0.048, 0.13, 6), glow, [0, -0.20, 0]);
    addPart(pivot, gCyl(0.048, 0.056, 0.03, 6), brass, [0, -0.27, 0]);
  }
  g.add(pivot);
  return { mesh: g, pendulum: createPendulum(pivot) };
}

function buildMonstranceMesh(brassHex: number, glowHex: number): THREE.Group {
  const g = new THREE.Group(), gold = mat(brassHex, 0.25, 0.85), glow = mat(glowHex, 0.2, 0.2, glowHex, 1.5);
  addPart(g, gCyl(0.018, 0.022, 0.95, 8), gold, [0, 0, 0.24], [Math.PI / 2, 0, 0]);
  addPart(g, gSph(0.045, 8, 6), gold, [0, 0, 0.72]);
  addPart(g, gTor(0.12, 0.018, 8, 16), gold, [0, 0, 0.88]);
  addPart(g, gOct(0.065, 1), glow, [0, 0, 0.88]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    addPart(g, gCone(0.016, 0.09, 4), gold, [Math.cos(a) * 0.16, Math.sin(a) * 0.16, 0.88], [0, 0, a - Math.PI / 2]);
  }
  return g;
}

function buildPendulumCenserMesh(brassHex: number, emberHex: number): { mesh: THREE.Group; pendulum: PendulumController } {
  const g = new THREE.Group(), brass = mat(brassHex, 0.28, 0.82), iron = mat(0x4b5058, 0.45, 0.75), ember = mat(emberHex, 0.3, 0.1, emberHex, 1.8);
  addPart(g, gCyl(0.016, 0.018, 0.22, 8), brass, [0, 0, 0.04], [Math.PI / 2, 0, 0]);
  addPart(g, gTor(0.032, 0.008, 6, 10), brass, [0, 0, 0.17]);
  const pivot = new THREE.Group(); pivot.position.set(0, 0, 0.19);
  addPart(pivot, gCyl(0.007, 0.007, 0.34, 5), iron, [0, -0.17, 0]);
  addPart(pivot, gSph(0.088, 10, 8), brass, [0, -0.39, 0]);
  addPart(pivot, gCone(0.075, 0.10, 8), brass, [0, -0.31, 0]);
  addPart(pivot, gTor(0.085, 0.016, 6, 12), ember, [0, -0.39, 0], [Math.PI / 2, 0, 0]);
  g.add(pivot);
  return { mesh: g, pendulum: createPendulum(pivot) };
}

export function buildArticulatedBow(recurve: boolean): { mesh: THREE.Group; bow: BowController } {
  const root = new THREE.Group();
  const wood = mat(recurve ? 0x6e4726 : 0x7c5028, 0.72, 0.06), horn = mat(recurve ? 0xe4dcc8 : 0x3b281a, 0.48, 0.12);
  const halfLen = recurve ? 0.64 : 0.72, archBase = recurve ? 0.15 : 0.12;
  const buildStaveGeo = (flex: number): THREE.TubeGeometry => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const u = (i / 12) * 2 - 1, au = Math.abs(u);
      let y = au * au * (archBase + flex * 0.10);
      if (recurve && au > 0.72) y -= ((au - 0.72) / 0.28) ** 2 * 0.055;
      pts.push(new THREE.Vector3(0, y, u * halfLen * (1 - flex * 0.055)));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.017, 7, false);
  };
  const staveMesh = new THREE.Mesh(buildStaveGeo(0), wood);
  staveMesh.castShadow = true;
  root.add(staveMesh);
  addPart(root, gCyl(0.021, 0.021, 0.15, 8), mat(0x3a2415, 0.88, 0.04), [0, 0, 0], [Math.PI / 2, 0, 0]);
  const tipTopMesh = addPart(root, gCone(0.017, 0.05, 6), horn, [0, archBase, halfLen], [Math.PI / 2, 0, 0]);
  const tipBotMesh = addPart(root, gCone(0.017, 0.05, 6), horn, [0, archBase, -halfLen], [-Math.PI / 2, 0, 0]);

  const unitCyl = gCyl(0.0042, 0.0042, 1.0, 5), strMat = mat(0xe8dfc8, 0.75, 0.02);
  const strTop = new THREE.Mesh(unitCyl, strMat), strBot = new THREE.Mesh(unitCyl, strMat);
  root.add(strTop, strBot);

  const arrowGroup = new THREE.Group();
  const fletch = mat(0xc83a2b, 0.80, 0.02);
  addPart(arrowGroup, gCyl(0.0055, 0.0055, 0.72, 6), mat(0x9a6d3c, 0.75, 0.04), [0, -0.36, 0]);
  addPart(arrowGroup, gCone(0.015, 0.065, 4), mat(0xcfd6de, 0.25, 0.85), [0, -0.74, 0], [Math.PI, 0, 0]);
  addPart(arrowGroup, gBox(0.003, 0.09, 0.036), fletch, [0, -0.06, 0]);
  addPart(arrowGroup, gBox(0.036, 0.09, 0.003), fletch, [0, -0.06, 0]);
  arrowGroup.visible = false;
  root.add(arrowGroup);

  const tipTop = new THREE.Vector3(), tipBot = new THREE.Vector3(), nockPos = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0), segDir = new THREE.Vector3(), segMid = new THREE.Vector3();
  const placeSeg = (mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) => {
    segDir.subVectors(b, a);
    const len = segDir.length();
    if (len < 1e-4) return;
    mesh.position.copy(segMid.addVectors(a, b).multiplyScalar(0.5));
    mesh.scale.set(1, len, 1);
    mesh.quaternion.setFromUnitVectors(upVec, segDir.divideScalar(len));
  };

  let curDraw = -1;
  const setDraw = (kRaw: number, showArrow: boolean) => {
    const k = Math.max(0, Math.min(1, kRaw));
    arrowGroup.visible = showArrow;
    const zTip = halfLen * (1 - k * 0.055), yTip = archBase + k * 0.10 - (recurve ? 0.055 : 0);
    tipTop.set(0, yTip, zTip); tipBot.set(0, yTip, -zTip);
    tipTopMesh.position.copy(tipTop); tipBotMesh.position.copy(tipBot);
    nockPos.set(0, yTip + k * 0.46, 0);
    placeSeg(strTop, tipTop, nockPos); placeSeg(strBot, tipBot, nockPos);
    arrowGroup.position.copy(nockPos);
    if (Math.abs(k - curDraw) > 0.08) {
      curDraw = k;
      if (!staveMesh.geometry.userData?.shared) staveMesh.geometry.dispose();
      staveMesh.geometry = buildStaveGeo(k);
    }
  };
  setDraw(0, false);
  return {
    mesh: root,
    bow: { root, setDraw, getNockWorldPos: (out) => { root.updateWorldMatrix(true, false); return out.copy(nockPos).applyMatrix4(root.matrixWorld); } },
  };
}

export function buildKnightShield(): THREE.Group {
  const g = new THREE.Group();
  const bodyGeo = sharedGeo('knight_heater_shield', () => {
    const sh = new THREE.Shape();
    sh.moveTo(-0.22, 0.28); sh.lineTo(0.22, 0.28); sh.lineTo(0.21, 0.02);
    sh.quadraticCurveTo(0.16, -0.22, 0, -0.34); sh.quadraticCurveTo(-0.16, -0.22, -0.21, 0.02); sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.024, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2 });
    geo.center(); return geo;
  });
  addPart(g, bodyGeo, mat(0xa61c24, 0.62, 0.12));
  addPart(g, gBox(0.065, 0.54, 0.012), mat(0xdca228, 0.36, 0.68), [0, 0.01, 0.022]);
  addPart(g, gBox(0.38, 0.065, 0.012), mat(0xdca228, 0.36, 0.68), [0, 0.08, 0.022]);
  addPart(g, gSph(0.065, 10, 8), mat(0xb4bcc6, 0.28, 0.85), [0, 0.08, 0.032], [0, 0, 0], [1, 1, 0.55]);
  addPart(g, gBox(0.22, 0.045, 0.035), mat(0x3b2a1c, 0.85, 0.08), [0, 0.04, -0.022]);
  g.rotation.set(0, Math.PI / 2, 0); g.position.set(0.105, -0.11, 0.03);
  return g;
}

export function buildHipScabbard(): THREE.Group {
  const g = new THREE.Group(), brass = mat(0xc89a38, 0.34, 0.78);
  addPart(g, gBox(0.046, 0.024, 0.72), mat(0x452817, 0.82, 0.08), [0, 0, -0.34]);
  addPart(g, gBox(0.052, 0.028, 0.055), brass, [0, 0, -0.01]);
  addPart(g, gCone(0.028, 0.08, 4), brass, [0, 0, -0.73], [-Math.PI / 2, Math.PI / 4, 0]);
  g.position.set(0.168, -0.03, -0.02); g.rotation.set(-0.52, -0.18, 0.16);
  return g;
}

export function buildBackQuiver(): THREE.Group {
  const g = new THREE.Group();
  addPart(g, gCyl(0.056, 0.042, 0.46, 8), mat(0x52311b, 0.82, 0.08));
  addPart(g, gTor(0.058, 0.010, 6, 12), mat(0xc89a38, 0.35, 0.75), [0, 0.21, 0], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    addPart(g, gCyl(0.005, 0.005, 0.20, 5), mat(0x9a6d3c, 0.78, 0.05), [Math.cos(a) * 0.02, 0.28, Math.sin(a) * 0.02]);
    addPart(g, gBox(0.024, 0.06, 0.004), mat(0xd8cfc0, 0.85, 0.02), [Math.cos(a) * 0.02, 0.36, Math.sin(a) * 0.02], [0, a, 0]);
  }
  g.position.set(-0.11, 0.08, -0.165); g.rotation.set(0.12, 0, 0.36);
  return g;
}

export function buildCustomHeadgear(style: string): THREE.Group {
  const g = new THREE.Group();
  if (style === 'knight_helm' || style === 'sentinel_helm') {
    const steel = mat(0xb8c2cc, 0.24, 0.86);
    addPart(g, gSph(0.134, 14, 12), steel, [0, 0.128, 0.01], [0, 0, 0], [0.95, 1.08, 1.05]);
    addPart(g, gCyl(0.120, 0.112, 0.165, 12), steel, [0, 0.052, 0.015]);
    addPart(g, gCone(0.098, 0.125, 6), steel, [0, 0.092, 0.116], [Math.PI / 2, 0, 0], [1, 1, 0.9]);
    addPart(g, gBox(0.132, 0.016, 0.04), mat(0x1b1e24, 0.9, 0.1), [0, 0.124, 0.134]);
    addPart(g, gBox(0.022, 0.055, 0.18), style === 'sentinel_helm' ? mat(0xd9a226, 0.28, 0.82) : steel, [0, 0.252, -0.01]);
    if (style === 'sentinel_helm') addPart(g, gCone(0.032, 0.16, 6), mat(0xb91c1c, 0.8, 0.05), [0, 0.285, -0.06], [-0.85, 0, 0]);
  } else if (style === 'kettle_helm') {
    const iron = mat(0x6d747d, 0.42, 0.74);
    addPart(g, sharedGeo('kettle_dome', () => new THREE.SphereGeometry(0.128, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55)), iron, [0, 0.16, 0]);
    addPart(g, gCyl(0.19, 0.21, 0.022, 14), iron, [0, 0.165, 0]);
  } else if (style === 'warlock_mask') {
    const iron = mat(0x2d2b35, 0.38, 0.78), glow = mat(0xc084fc, 0.2, 0.2, 0xa855f7, 2.0);
    addPart(g, sharedGeo('warlock_face', () => new THREE.SphereGeometry(0.112, 10, 10, -Math.PI * 0.45, Math.PI * 0.9, 0.2, Math.PI * 0.7)), mat(0xd0d6de, 0.22, 0.88), [0, 0.125, 0.03]);
    addPart(g, gTor(0.115, 0.014, 6, 14), iron, [0, 0.22, 0], [Math.PI / 2, 0, 0]);
    for (const s of [-1, 1]) {
      addPart(g, gSph(0.016, 6, 6), glow, [s * 0.038, 0.145, 0.132]);
      addPart(g, gCyl(0.008, 0.016, 0.24, 6), iron, [s * 0.11, 0.32, -0.01], [0, 0, -s * 0.36]);
      addPart(g, gCyl(0.006, 0.011, 0.14, 5), iron, [s * 0.17, 0.38, 0.02], [0.25, 0, -s * 0.75]);
    }
  } else if (style === 'witch_antlers') {
    const bone = mat(0xd6ccb8, 0.72, 0.05);
    addPart(g, gTor(0.112, 0.018, 6, 12), mat(0x2f252b, 0.85, 0.05), [0, 0.21, 0], [Math.PI / 2, 0, 0]);
    for (const s of [-1, 1]) {
      addPart(g, gCyl(0.007, 0.015, 0.22, 6), bone, [s * 0.10, 0.30, 0], [-0.12, 0, -s * 0.42]);
      addPart(g, gCyl(0.005, 0.010, 0.12, 5), bone, [s * 0.16, 0.35, 0.03], [0.2, 0, -s * 0.82]);
    }
  } else if (style === 'stag_skull_boss') {
    const bone = mat(0xe3d8c4, 0.68, 0.06), darkWood = mat(0x3c2c20, 0.88, 0.04), ember = mat(0xff8c24, 0.2, 0.1, 0xff6b1a, 2.2);
    addPart(g, gSph(0.145, 10, 8), bone, [0, 0.15, 0.02], [0, 0, 0], [0.9, 1, 1.25]);
    addPart(g, gCone(0.088, 0.22, 6), bone, [0, 0.07, 0.18], [Math.PI * 0.56, 0, 0]);
    for (const s of [-1, 1]) {
      addPart(g, gSph(0.026, 6, 6), ember, [s * 0.062, 0.15, 0.13]);
      addPart(g, gCyl(0.012, 0.026, 0.54, 7), darkWood, [s * 0.16, 0.42, -0.03], [-0.18, 0, -s * 0.42]);
      addPart(g, gCyl(0.008, 0.016, 0.30, 6), darkWood, [s * 0.31, 0.55, 0.03], [0.35, 0, -s * 0.85]);
      addPart(g, gCyl(0.007, 0.014, 0.26, 6), darkWood, [s * 0.26, 0.68, -0.08], [-0.25, 0, -s * 0.28]);
    }
  } else if (style === 'inquisitor_hat') {
    const cloth = mat(0x231d26, 0.85, 0.04);
    addPart(g, gCyl(0.22, 0.23, 0.018, 16), cloth, [0, 0.21, 0]);
    addPart(g, gCyl(0.105, 0.125, 0.12, 12), cloth, [0, 0.27, 0]);
    addPart(g, gTor(0.116, 0.010, 6, 16), mat(0xd4a442, 0.35, 0.72), [0, 0.225, 0], [Math.PI / 2, 0, 0]);
  }
  return g;
}

function buildMiscProp(id: string): THREE.Group {
  const g = new THREE.Group();
  const wood = mat(0x6c4829, 0.84, 0.05), iron = mat(0x5d646e, 0.36, 0.82), brass = mat(0xd2a442, 0.35, 0.75);
  if (id === 'enemy_crossbow') {
    const inner = new THREE.Group(), w = mat(0x5c3a20, 0.80, 0.06);
    addPart(inner, gBox(0.044, 0.052, 0.66), w, [0, 0.01, 0.22]);
    addPart(inner, gBox(0.68, 0.024, 0.032), mat(0x6e7580, 0.35, 0.80), [0, 0.025, 0.48]);
    addPart(inner, gCyl(0.004, 0.004, 0.68, 5), mat(0xe5decb, 0.75, 0.02), [0, 0.032, 0.34], [0, 0, Math.PI / 2]);
    addPart(inner, gCyl(0.006, 0.006, 0.36, 5), w, [0, 0.042, 0.44], [Math.PI / 2, 0, 0]);
    inner.rotation.set(Math.PI / 2, 0, 0); inner.position.set(0, -0.04, 0.02); g.add(inner);
  } else if (id === 'enemy_halberd' || id === 'npc_halberd') {
    const steel = mat(0xbec6cf, 0.26, 0.85);
    addPart(g, gCyl(0.019, 0.022, 1.85, 8), mat(0x5c3e24, 0.82, 0.06), [0, 0, 0.15], [Math.PI / 2, 0, 0]);
    addPart(g, gCone(0.032, 0.24, 4), steel, [0, 0, 1.18], [Math.PI / 2, Math.PI / 4, 0]);
    addPart(g, gBox(0.18, 0.014, 0.20), steel, [0.09, 0, 0.96]);
    addPart(g, gCone(0.022, 0.12, 4), steel, [-0.07, 0, 0.98], [0, 0, Math.PI / 2]);
  } else if (id === 'enemy_pickaxe') {
    const i2 = mat(0x636870, 0.48, 0.72);
    addPart(g, gCyl(0.018, 0.022, 0.92, 7), mat(0x5a3e28, 0.86, 0.04), [0, 0, 0.26], [Math.PI / 2, 0, 0]);
    addPart(g, gBox(0.46, 0.042, 0.048), i2, [0, 0, 0.68]);
    addPart(g, gCone(0.025, 0.16, 4), i2, [0.27, 0, 0.65], [0, 0, -Math.PI * 0.44]);
    addPart(g, gCone(0.025, 0.16, 4), i2, [-0.27, 0, 0.65], [0, 0, Math.PI * 0.44]);
  } else if (id === 'enemy_torch') {
    addPart(g, gCyl(0.022, 0.017, 0.62, 7), mat(0x4f3520, 0.88, 0.04), [0, 0, 0.18], [Math.PI / 2, 0, 0]);
    addPart(g, gOct(0.085, 1), mat(0xff8c1a, 0.2, 0, 0xff5a00, 2.2), [0, 0, 0.52], [0, 0, 0], [0.85, 0.85, 1.4]);
  } else if (id === 'npc_crook') {
    addPart(g, gCyl(0.018, 0.021, 1.65, 7), wood, [0, 0, 0.14], [Math.PI / 2, 0, 0]);
    addPart(g, gTor(0.10, 0.018, 6, 12, Math.PI * 1.25), wood, [0.07, 0, 0.96], [Math.PI / 2, 0, 0]);
  } else if (id === 'npc_hammer') {
    addPart(g, gCyl(0.018, 0.020, 0.54, 7), wood, [0, 0, 0.14], [Math.PI / 2, 0, 0]);
    addPart(g, gBox(0.18, 0.09, 0.10), iron, [0, 0, 0.40]);
  } else if (id === 'npc_lute') {
    const lute = new THREE.Group();
    addPart(lute, gSph(0.14, 10, 8), wood, [0, 0, 0.02], [0, 0, 0], [0.95, 0.55, 1.25]);
    addPart(lute, gCyl(0.024, 0.030, 0.38, 7), wood, [0, 0, 0.30], [Math.PI / 2, 0, 0]);
    addPart(lute, sharedGeo('lute_hole', () => new THREE.CircleGeometry(0.044, 10)), mat(0x2a1c12, 0.9, 0), [0, 0.078, 0.02], [-Math.PI / 2, 0, 0]);
    lute.rotation.set(0.35, 1.15, 0.42); lute.position.set(0.10, -0.02, 0.06); g.add(lute);
  } else if (id === 'npc_tankard') {
    addPart(g, gCyl(0.068, 0.076, 0.17, 10), wood, [0, 0.02, 0.08]);
    addPart(g, gTor(0.074, 0.008, 6, 12), brass, [0, 0.08, 0.08], [Math.PI / 2, 0, 0]);
    addPart(g, gTor(0.078, 0.008, 6, 12), brass, [0, -0.04, 0.08], [Math.PI / 2, 0, 0]);
  } else if (id === 'npc_basket') {
    addPart(g, gCyl(0.14, 0.10, 0.18, 10), mat(0x9a7846, 0.88, 0.02), [0, -0.10, 0.08]);
    addPart(g, gSph(0.11, 8, 6), mat(0x4c7c3a, 0.85, 0.02), [0, -0.01, 0.08], [0, 0, 0], [1, 0.5, 1]);
  } else if (id === 'npc_tome') {
    const tome = new THREE.Group();
    addPart(tome, gBox(0.20, 0.05, 0.26), mat(0x5a1d1b, 0.82, 0.06));
    addPart(tome, gBox(0.17, 0.042, 0.23), mat(0xe8dec6, 0.9, 0.02), [0.012, 0, 0]);
    addPart(tome, gBox(0.024, 0.056, 0.04), brass, [0.095, 0, 0]);
    tome.rotation.set(-0.55, 0.15, 0.85); tome.position.set(0.04, -0.06, 0.05); g.add(tome);
  } else if (id === 'boss_crook') {
    addPart(g, gCyl(0.030, 0.036, 2.35, 8), iron, [0, 0, 0.22], [Math.PI / 2, 0, 0]);
    addPart(g, gTor(0.17, 0.028, 6, 14, Math.PI * 1.35), iron, [0.11, 0, 1.38], [Math.PI / 2, 0, 0]);
    addPart(g, gOct(0.09, 0), mat(0xff8c24, 0.2, 0.1, 0xff5a1a, 2.0), [0.11, 0, 1.38]);
  }
  return g;
}

const SWORD_SPECS: Record<string, [number, number, number, number, number, number, number, 'one' | 'long', boolean]> = {
  wpn_foix_broadsword: [0.90, 0.056, 0xd0d7e0, 0xd4a442, 0x52261c, 0, 0, 'one', false],
  wpn_tempered_halberd: [1.02, 0.062, 0xdbe2ea, 0xb8862b, 0x3b1f18, 0, 0, 'one', false],
  wpn_silver_blade: [0.96, 0.058, 0xe6f3ff, 0x94a3b8, 0x262f40, 0x38bdf8, 0.24, 'one', false],
  wpn_cathar_greatsword: [1.24, 0.074, 0xf4e8d2, 0xe5a428, 0x5a1e18, 0xff7a1a, 0.45, 'long', true],
};

export function buildWeaponById(weaponId: string, temperLevel = 0): BuiltWeapon {
  let res: BuiltWeapon;
  const sw = SWORD_SPECS[weaponId];
  if (sw) {
    res = { mesh: buildSwordMesh(sw[0], sw[1], sw[2], sw[3], sw[4], sw[5], sw[6]), hand: 'rHand', carry: sw[7], hidesShield: sw[8] };
  } else if (weaponId === 'wpn_lantern_staff' || weaponId === 'wpn_ley_crystal_rod' || weaponId === 'enemy_warlock_staff') {
    const b = buildLanternStaffMesh(weaponId !== 'wpn_lantern_staff');
    res = { mesh: b.mesh, hand: 'rHand', carry: 'staff', hidesShield: true, pendulum: b.pendulum };
  } else if (weaponId === 'wpn_yew_longbow' || weaponId === 'wpn_recurve_horn_bow') {
    const b = buildArticulatedBow(weaponId === 'wpn_recurve_horn_bow');
    res = { mesh: b.mesh, hand: 'lHand', carry: 'bow', hidesShield: true, bow: b.bow };
  } else if (weaponId === 'wpn_sun_monstrance') {
    res = { mesh: buildMonstranceMesh(0xdca834, 0xffe48a), hand: 'rHand', carry: 'staff', hidesShield: false };
  } else if (weaponId === 'wpn_abbey_censer_flail' || weaponId === 'wpn_penitent_censer' || weaponId === 'enemy_bell_flail') {
    const [bHex, eHex, hs] = weaponId === 'wpn_abbey_censer_flail' ? [0xc99636, 0xffaa33, false]
      : weaponId === 'wpn_penitent_censer' ? [0xd4a442, 0xff7722, true] : [0x8a7954, 0xa855f7, true];
    const b = buildPendulumCenserMesh(bHex, eHex);
    res = { mesh: b.mesh, hand: 'rHand', carry: 'censer', hidesShield: hs, pendulum: b.pendulum };
  } else if (weaponId === 'wpn_twin_dirks' || weaponId === 'wpn_nightshade_stiletto') {
    const [bh, gh, em] = weaponId === 'wpn_twin_dirks' ? [0x7d8590, 0x453a30, 0] : [0x3a4052, 0x7c3aed, 0x6d28d9];
    res = { mesh: buildDirkMesh(bh, gh, em), offhandMesh: buildDirkMesh(bh, gh, em), hand: 'rHand', carry: 'dual', hidesShield: true };
  } else if (weaponId.startsWith('enemy_') || weaponId.startsWith('npc_') || weaponId === 'boss_crook') {
    const carry = weaponId === 'enemy_crossbow' ? 'crossbow'
      : weaponId === 'enemy_halberd' || weaponId === 'npc_halberd' ? 'long'
      : weaponId === 'npc_crook' || weaponId === 'boss_crook' ? 'staff' : 'one';
    res = { mesh: buildMiscProp(weaponId), hand: 'rHand', carry, hidesShield: true };
  } else {
    res = { mesh: buildSwordMesh(0.82, 0.052, 0x9aa2ad, 0x6b5b4a, 0x3b281c), hand: 'rHand', carry: 'one', hidesShield: false };
  }
  applyTemperSheen(res.mesh, temperLevel);
  if (res.offhandMesh) applyTemperSheen(res.offhandMesh, temperLevel);
  return res;
}

export function buildRelicMesh(relicId: string): THREE.Group {
  const g = new THREE.Group();
  const glowHex = relicId === 'rel_locket_drowned' ? 0x38bdf8 : relicId === 'rel_hearth_crown' ? 0xff7a1a : relicId === 'rel_corvin_astrolabe' ? 0xc084fc : 0xfbbf24;
  addPart(g, gTor(0.055, 0.011, 6, 12), mat(0xdca438, 0.28, 0.80));
  addPart(g, gOct(0.042, 0), mat(glowHex, 0.22, 0.2, glowHex, 1.4));
  g.position.set(-0.155, -0.02, 0.05);
  return g;
}
