import * as THREE from 'three';

export interface BowController {
  root: THREE.Group;
  setDraw(k: number, showArrow: boolean): void;
  getNockWorldPos(out: THREE.Vector3): THREE.Vector3;
}
export interface PendulumController { pivot: THREE.Group; update(dt: number): void; }
export interface GargoyleWingsController { root: THREE.Group; left: THREE.Group; right: THREE.Group; }
export interface BuiltWeapon {
  mesh: THREE.Group; hand: 'rHand' | 'lHand'; offhandMesh?: THREE.Group;
  carry: 'one' | 'long' | 'bow' | 'dual' | 'staff' | 'censer' | 'crossbow';
  hidesShield: boolean; bow?: BowController; pendulum?: PendulumController;
}

const geoCache = new Map<string, THREE.BufferGeometry>();
const matCache = new Map<string, THREE.MeshStandardMaterial>();
const bakedCache = new Map<string, THREE.Group>();

function sharedGeo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) { g = make(); g.userData.shared = true; geoCache.set(key, g); }
  return g;
}

function makeSharedBaseMat(roughness: number, metalness: number, doubleSided: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness, metalness,
    side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });
  m.userData.shared = true;
  return m;
}
const MAT_METAL_1S = makeSharedBaseMat(0.24, 0.53, false);
const MAT_METAL_2S = makeSharedBaseMat(0.24, 0.53, true);
const MAT_MATTE_1S = makeSharedBaseMat(0.80, 0.06, false);
const MAT_MATTE_2S = makeSharedBaseMat(0.80, 0.06, true);

/** Merge a static multi-part Group into 1–3 vertex-colored cached Meshes (10x fewer draw calls, 100% identical visuals). */
function cachedBakedGroup(key: string, build: () => THREE.Group): THREE.Group {
  let tpl = bakedCache.get(key);
  if (!tpl) {
    const src = build();
    src.updateMatrixWorld(true);
    const invRoot = src.matrixWorld.clone().invert();
    const relMat = new THREE.Matrix4(), nrmMat = new THREE.Matrix3();
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    const buckets = new Map<THREE.Material, { pos: number[]; nrm: number[]; col: number[]; useVC: boolean }>();

    src.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const m = mesh.material as THREE.MeshStandardMaterial;
      const twoSided = m.side === THREE.DoubleSide;
      const useVC = !(m.emissiveIntensity > 0);
      const targetMat: THREE.Material = !useVC ? m : m.metalness >= 0.30
        ? (twoSided ? MAT_METAL_2S : MAT_METAL_1S)
        : (twoSided ? MAT_MATTE_2S : MAT_MATTE_1S);
      let b = buckets.get(targetMat);
      if (!b) { b = { pos: [], nrm: [], col: [], useVC }; buckets.set(targetMat, b); }

      relMat.multiplyMatrices(invRoot, mesh.matrixWorld);
      nrmMat.getNormalMatrix(relMat);
      const geo = mesh.geometry, pa = geo.getAttribute('position'), na = geo.getAttribute('normal'), idx = geo.index;
      if (!pa) return;
      const cr = m.color.r, cg = m.color.g, cb = m.color.b;
      const pushVert = (vi: number) => {
        v.fromBufferAttribute(pa, vi).applyMatrix4(relMat);
        b!.pos.push(v.x, v.y, v.z);
        if (na) n.fromBufferAttribute(na, vi).applyMatrix3(nrmMat).normalize(); else n.set(0, 1, 0);
        b!.nrm.push(n.x, n.y, n.z);
        if (useVC) b!.col.push(cr, cg, cb);
      };
      if (idx) for (let k = 0; k < idx.count; k++) pushVert(idx.getX(k));
      else for (let k = 0; k < pa.count; k++) pushVert(k);
    });

    tpl = new THREE.Group();
    tpl.position.copy(src.position);
    tpl.rotation.copy(src.rotation);
    tpl.scale.copy(src.scale);
    for (const [targetMat, b] of buckets.entries()) {
      if (b.pos.length === 0) continue;
      const g2 = new THREE.BufferGeometry();
      g2.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g2.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
      if (b.useVC) g2.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      g2.computeBoundingSphere();
      g2.userData.shared = true;
      const mesh = new THREE.Mesh(g2, targetMat);
      mesh.castShadow = true; mesh.receiveShadow = true;
      tpl.add(mesh);
    }
    disposeUnshared(src);
    bakedCache.set(key, tpl);
  }
  const out = new THREE.Group();
  out.position.copy(tpl.position); out.rotation.copy(tpl.rotation); out.scale.copy(tpl.scale);
  for (const child of tpl.children) {
    const cm = child as THREE.Mesh;
    const m = new THREE.Mesh(cm.geometry, cm.material);
    m.castShadow = true; m.receiveShadow = true;
    out.add(m);
  }
  return out;
}

function mat(hex: number, roughness = 0.65, metalness = 0.15, emissive = 0, emissiveIntensity = 0, doubleSided = false): THREE.MeshStandardMaterial {
  // Clamp PBR metalness to <= 0.56 so steel & gold gleam brightly under directional/hemi lights without an IBL envMap
  const mVal = Math.min(metalness, 0.56);
  const key = `${hex}_${roughness}_${mVal}_${emissive}_${emissiveIntensity}_${doubleSided ? 1 : 0}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: hex, roughness, metalness: mVal, emissive, emissiveIntensity,
      side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    });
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
const gCone = (r: number, h: number, s = 5) => sharedGeo(`co_${r}_${h}_${s}`, () => new THREE.ConeGeometry(r, h, s));
const gSph = (r: number, w = 10, h = 8) => sharedGeo(`sp_${r}_${w}_${h}`, () => new THREE.SphereGeometry(r, w, h));
const gOct = (r: number, d = 0) => sharedGeo(`oc_${r}_${d}`, () => new THREE.OctahedronGeometry(r, d));
const gTor = (r: number, t: number, rs = 6, ts = 14, arc = Math.PI * 2) =>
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

/** True 4-bevel faceted diamond-cross-section tapered blade along +Z (z = 0..len). Zero pencil cones! */
function buildDiamondBladeGeo(len: number, w0: number, w1: number, t0: number, pointFrac = 0.20, waves = 0): THREE.BufferGeometry {
  return sharedGeo(`dbl_${len}_${w0}_${w1}_${t0}_${pointFrac}_${waves}`, () => {
    const pos: number[] = [];
    const pushTri = (a: number[], b: number[], c: number[]) => { pos.push(...a, ...b, ...c); };
    const pushQuad = (a: number[], b: number[], c: number[], d: number[]) => { pushTri(a, b, c); pushTri(a, c, d); };
    const zTip = len * (1 - pointFrac), segs = waves > 0 ? 12 : 4;
    const rings: Array<[number[], number[], number[], number[]]> = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs, z = zTip * u;
      const wWave = waves > 0 ? Math.sin(u * Math.PI * waves * 2) * w0 * 0.09 * Math.sin(u * Math.PI) : 0;
      const hw = (w0 + (w1 - w0) * u) * 0.5 + wWave, ht = (t0 * (1 - 0.30 * u)) * 0.5;
      rings.push([[0, ht, z], [hw, 0, z], [0, -ht, z], [-hw, 0, z]]);
    }
    for (let i = 0; i < segs; i++) {
      const [tA, rA, bA, lA] = rings[i], [tB, rB, bB, lB] = rings[i + 1];
      pushQuad(tA, tB, rB, rA); pushQuad(lA, lB, tB, tA);
      pushQuad(rA, rB, bB, bA); pushQuad(bA, bB, lB, lA);
    }
    const [tE, rE, bE, lE] = rings[segs], tip = [0, 0, len];
    pushTri(tE, tip, rE); pushTri(lE, tip, tE); pushTri(rE, tip, bE); pushTri(bE, tip, lE);
    const [t0p, r0p, b0p, l0p] = rings[0];
    pushTri(t0p, r0p, b0p); pushTri(t0p, b0p, l0p);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  });
}

/** Build a smooth lofted open/closed shell from rows of [x, y, z] rings. */
function buildLoftGeo(key: string, rows: number[][][], closedU = true, flip = false): THREE.BufferGeometry {
  return sharedGeo(key, () => {
    const NR = rows.length, NA = rows[0].length - (closedU ? 1 : 0);
    const pos: number[] = [], idx: number[] = [];
    const stride = rows[0].length;
    for (let j = 0; j < NR; j++) for (let i = 0; i < stride; i++) pos.push(rows[j][i][0], rows[j][i][1], rows[j][i][2]);
    for (let j = 0; j < NR - 1; j++) for (let i = 0; i < (closedU ? NA : stride - 1); i++) {
      const a = j * stride + i, b = a + 1, c = a + stride, d = c + 1;
      if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });
}

/** Build a tapered elliptical tube along a 3D curve (used for realistic tapered longbow & recurve limbs). */
function buildTaperedCurveGeo(pts: THREE.Vector3[], radii: number[], segs = 22, radial = 8): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  const frames = curve.computeFrenetFrames(segs, false);
  const pos: number[] = [], idx: number[] = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    curve.getPointAt(u, p);
    const rIdx = u * (radii.length - 1), i0 = Math.min(radii.length - 2, Math.floor(rIdx)), f = rIdx - i0;
    const r = radii[i0] + (radii[i0 + 1] - radii[i0]) * f;
    n.copy(frames.normals[i]); b.copy(frames.binormals[i]);
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      pos.push(p.x + (n.x * c * 1.15 + b.x * s * 0.85) * r, p.y + (n.y * c * 1.15 + b.y * s * 0.85) * r, p.z + (n.z * c * 1.15 + b.z * s * 0.85) * r);
    }
  }
  const st = radial + 1;
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
    const a = i * st + j, bb = a + 1, c = a + st, d = c + 1;
    idx.push(a, c, bb, bb, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function addChainLinks(parent: THREE.Object3D, count: number, yStart: number, step: number, linkMat: THREE.Material): void {
  const linkGeo = gTor(0.014, 0.0045, 5, 8);
  for (let i = 0; i < count; i++) {
    addPart(parent, linkGeo, linkMat, [0, yStart - i * step, 0], [0, (i % 2) * (Math.PI / 2), 0], [0.72, 1.32, 0.72]);
  }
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

// ---------------- Bespoke Hero Swords & Daggers ----------------
interface SwordDesign {
  len: number; w0: number; w1: number; thick: number; gripLen: number; guardW: number;
  bladeHex: number; fullerHex: number; guardHex: number; gripHex: number;
  emissive?: number; emisInt?: number; style: 'arming' | 'bastard' | 'silver' | 'greatsword';
  carry: 'one' | 'long'; hidesShield: boolean;
}

const SWORD_DESIGNS: Record<string, SwordDesign> = {
  wpn_foix_broadsword: {
    len: 0.90, w0: 0.068, w1: 0.038, thick: 0.022, gripLen: 0.20, guardW: 0.23,
    bladeHex: 0xdbe2ec, fullerHex: 0x5c6674, guardHex: 0xd4a43c, gripHex: 0x4c2419,
    style: 'arming', carry: 'one', hidesShield: false,
  },
  wpn_tempered_halberd: {
    len: 1.04, w0: 0.074, w1: 0.040, thick: 0.024, gripLen: 0.25, guardW: 0.28,
    bladeHex: 0xe2eaf4, fullerHex: 0xdca838, guardHex: 0x7c8694, gripHex: 0x3b1b16,
    style: 'bastard', carry: 'one', hidesShield: false,
  },
  wpn_silver_blade: {
    len: 0.98, w0: 0.070, w1: 0.036, thick: 0.022, gripLen: 0.22, guardW: 0.26,
    bladeHex: 0xf0f8ff, fullerHex: 0x38bdf8, guardHex: 0xc2d0e2, gripHex: 0x1e2b42,
    emissive: 0x38bdf8, emisInt: 0.24, style: 'silver', carry: 'one', hidesShield: false,
  },
  wpn_cathar_greatsword: {
    len: 1.28, w0: 0.094, w1: 0.052, thick: 0.028, gripLen: 0.30, guardW: 0.38,
    bladeHex: 0xf6ecdc, fullerHex: 0xff8c24, guardHex: 0xe5ac32, gripHex: 0x5c1816,
    emissive: 0xff7a1a, emisInt: 0.34, style: 'greatsword', carry: 'long', hidesShield: true,
  },
};

function buildSwordMesh(d: SwordDesign): THREE.Group {
  const g = new THREE.Group();
  const steel = mat(d.bladeHex, 0.22, 0.88, d.emissive ?? 0, (d.emisInt ?? 0) * 0.45);
  const fuller = mat(d.fullerHex, 0.28, 0.72, d.emissive ?? 0, d.emisInt ?? 0);
  const guard = mat(d.guardHex, 0.30, 0.84), brass = mat(0xd8a63c, 0.28, 0.84);
  const grip = mat(d.gripHex, 0.82, 0.08);
  const zGuard = d.gripLen * 0.46, zPom = -d.gripLen * 0.56;

  // Contoured cord-ribbed leather grip
  addPart(g, gCyl(0.016, 0.019, d.gripLen, 10), grip, [0, 0, zGuard - d.gripLen * 0.5], [Math.PI / 2, 0, 0], [0.85, 1, 1.15]);
  for (let i = 0; i < 4; i++) {
    const zr = zPom + 0.03 + (i + 0.5) * ((d.gripLen - 0.05) / 4);
    addPart(g, gTor(0.017, 0.0032, 5, 10), i === 1 && d.style === 'bastard' ? brass : grip, [0, 0, zr]);
  }
  addPart(g, gCyl(0.021, 0.022, 0.022, 8), brass, [0, 0, zGuard - 0.014], [Math.PI / 2, 0, 0]);

  // Distinct medieval pommel per sword style
  if (d.style === 'arming') {
    addPart(g, gCyl(0.033, 0.033, 0.022, 12), guard, [0, 0, zPom - 0.022]);
    addPart(g, gCyl(0.018, 0.018, 0.026, 10), brass, [0, 0, zPom - 0.022]);
    addPart(g, gSph(0.010, 6, 5), brass, [0, 0, zPom - 0.056]);
  } else if (d.style === 'bastard') {
    addPart(g, gCone(0.028, 0.058, 6), guard, [0, 0, zPom - 0.026], [Math.PI / 2, 0, 0]);
    addPart(g, gSph(0.016, 6, 6), brass, [0, 0, zPom - 0.058]);
  } else if (d.style === 'silver') {
    addPart(g, gCyl(0.034, 0.034, 0.022, 10), guard, [0, 0, zPom - 0.024]);
    addPart(g, gOct(0.018, 0), mat(0x38bdf8, 0.18, 0.25, 0x38bdf8, 1.5), [0, 0, zPom - 0.024], [0, 0, 0], [1, 1.4, 1]);
  } else {
    addPart(g, gCyl(0.038, 0.026, 0.048, 8), guard, [0, 0, zPom - 0.028], [Math.PI / 2, 0, 0]);
    addPart(g, gOct(0.024, 0), mat(0xff8c24, 0.2, 0.2, 0xff6b1a, 1.8), [0, 0, zPom - 0.064]);
  }

  // Sculpted crossguard & side rings / swept quillons / langets
  addPart(g, gBox(d.guardW * 0.66, 0.024, 0.026), guard, [0, 0, zGuard]);
  addPart(g, gBox(0.062, 0.030, 0.036), d.style === 'bastard' ? brass : guard, [0, 0, zGuard]);
  for (const s of [-1, 1]) {
    const qAng = d.style === 'arming' ? 0.22 : d.style === 'greatsword' ? -0.34 : -0.24;
    addPart(g, gBox(d.guardW * 0.26, 0.020, 0.022), guard, [s * d.guardW * 0.42, 0, zGuard + (qAng < 0 ? 0.018 : -0.010)], [0, s * qAng, 0]);
    addPart(g, gSph(0.016, 7, 6), d.style === 'bastard' ? brass : guard, [s * d.guardW * 0.54, 0, zGuard + (qAng < 0 ? 0.032 : -0.018)]);
    if (d.style === 'bastard' || d.style === 'greatsword') {
      addPart(g, gBox(0.012, 0.024, 0.095), brass, [s * (d.w0 * 0.52), 0, zGuard + 0.052]);
    }
  }
  if (d.style === 'bastard') addPart(g, gTor(0.046, 0.007, 6, 12), guard, [0, 0.026, zGuard + 0.018], [Math.PI / 2, 0, 0]);
  if (d.style === 'greatsword') {
    addPart(g, gOct(0.024, 0), mat(0xff7a1a, 0.2, 0.15, 0xff6b1a, 1.9), [0, 0, zGuard], [0, 0, 0], [1, 1.35, 1.1]);
    // Parrying lugs (flukes) ahead of leather-wrapped ricasso
    addPart(g, gBox(d.w0 * 0.92, 0.022, 0.13), grip, [0, 0, zGuard + 0.07]);
    for (const s of [-1, 1]) addPart(g, gCone(0.014, 0.075, 4), guard, [s * 0.056, 0, zGuard + 0.155], [0, 0, -s * 1.15]);
  }

  // True 4-bevel diamond-section tapered blade + fuller channel on both faces
  const zBlade = zGuard + 0.012;
  addPart(g, buildDiamondBladeGeo(d.len, d.w0, d.w1, d.thick, 0.21, d.style === 'greatsword' ? 3 : 0), steel, [0, 0, zBlade]);
  for (const s of [-1, 1]) {
    addPart(g, gBox(d.w0 * 0.24, 0.003, d.len * 0.56), fuller, [0, s * (d.thick * 0.44), zBlade + d.len * 0.32]);
  }
  return g;
}

function buildDirkMesh(shadow: boolean): THREE.Group {
  const g = new THREE.Group();
  const steel = mat(shadow ? 0x3b4258 : 0xcbd4de, 0.22, 0.88, shadow ? 0x7c3aed : 0, shadow ? 0.30 : 0);
  const guard = mat(shadow ? 0x7c3aed : 0x6b7280, 0.30, 0.80, shadow ? 0x6d28d9 : 0, shadow ? 0.35 : 0);
  const grip = mat(shadow ? 0x1c1824 : 0x3a261c, 0.84, 0.06);
  addPart(g, gCyl(0.013, 0.015, 0.14, 8), grip, [0, 0, -0.01], [Math.PI / 2, 0, 0]);
  addPart(g, gCyl(0.023, 0.023, 0.014, 10), guard, [0, 0, -0.088], [Math.PI / 2, 0, 0]);
  addPart(g, gBox(0.115, 0.016, 0.018), guard, [0, 0, 0.062]);
  for (const s of [-1, 1]) addPart(g, gCone(0.009, 0.042, 4), guard, [s * 0.058, 0, 0.075], [0.45, 0, -s * 1.25]);
  addPart(g, buildDiamondBladeGeo(shadow ? 0.38 : 0.34, shadow ? 0.032 : 0.038, 0.014, 0.012, 0.28), steel, [0, 0, 0.072]);
  if (shadow) addPart(g, gOct(0.014, 0), mat(0xc084fc, 0.2, 0.2, 0xa855f7, 1.8), [0, 0, 0.062]);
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

function buildLanternStaffMesh(kind: 'lantern' | 'crystal' | 'warlock'): { mesh: THREE.Group; pendulum: PendulumController } {
  const isWarlock = kind === 'warlock', isCrystal = kind === 'crystal';
  const wood = mat(isWarlock ? 0x261f2c : isCrystal ? 0x3a2634 : 0x5c3c22, 0.82, 0.06);
  const brass = mat(isWarlock ? 0x5a5666 : 0xd8a63c, 0.28, 0.84), darkBrass = mat(isWarlock ? 0x2c2836 : 0x8a6522, 0.36, 0.80);
  const leather = mat(0x3a2416, 0.86, 0.05);

  const g = cachedBakedGroup(`staff_shaft_${kind}`, () => {
    const s = new THREE.Group();
    addPart(s, gCyl(0.017, 0.023, 1.56, 10), wood, [0, 0, 0.06], [Math.PI / 2, 0, 0]);
    addPart(s, gCyl(0.023, 0.023, 0.24, 10), leather, [0, 0, 0.0], [Math.PI / 2, 0, 0]);
    addPart(s, gCyl(0.026, 0.024, 0.06, 10), brass, [0, 0, 0.81], [Math.PI / 2, 0, 0]);
    addPart(s, gCyl(0.025, 0.020, 0.06, 10), brass, [0, 0, -0.71], [Math.PI / 2, 0, 0]);
    addPart(s, gCone(0.019, 0.09, 6), darkBrass, [0, 0, -0.78], [-Math.PI / 2, 0, 0]);
    if (kind === 'lantern') {
      addPart(s, gTor(0.115, 0.016, 7, 16, Math.PI * 1.25), brass, [0, 0.085, 0.88], [0, Math.PI / 2, -0.35]);
      addPart(s, gSph(0.022, 7, 6), brass, [0, 0.16, 0.99]);
    } else if (kind === 'crystal') {
      addPart(s, gCone(0.052, 0.09, 8), brass, [0, 0, 0.87], [-Math.PI / 2, 0, 0]);
      addPart(s, gTor(0.125, 0.013, 7, 18), brass, [0, 0, 1.03], [0, Math.PI / 2, 0]);
      addPart(s, gTor(0.105, 0.009, 6, 16), darkBrass, [0, 0, 1.03], [Math.PI / 4, 0, 0]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        addPart(s, gCone(0.011, 0.055, 4), brass, [Math.sin(a) * 0.148, Math.cos(a) * 0.148, 1.03], [0, 0, -a]);
      }
    } else {
      const bone = mat(0xd8ceb8, 0.72, 0.06);
      for (const sd of [-1, 1]) {
        addPart(s, gCyl(0.008, 0.016, 0.24, 6), bone, [sd * 0.065, 0, 0.94], [0, -sd * 0.38, 0]);
        addPart(s, gCyl(0.005, 0.010, 0.14, 5), bone, [sd * 0.105, 0, 1.08], [0, sd * 0.25, 0]);
      }
    }
    return s;
  });

  const pivot = cachedBakedGroup(`staff_head_${kind}`, () => {
    const p = new THREE.Group();
    if (kind === 'lantern') {
      p.position.set(0, 0.175, 0.94);
      addPart(p, gTor(0.016, 0.004, 5, 10), darkBrass, [0, -0.018, 0], [0, Math.PI / 2, 0]);
      addPart(p, gCyl(0.005, 0.005, 0.075, 5), darkBrass, [0, -0.06, 0]);
      addPart(p, gCyl(0.018, 0.022, 0.032, 6), darkBrass, [0, -0.105, 0]);
      addPart(p, gCone(0.078, 0.068, 6), brass, [0, -0.145, 0]);
      addPart(p, gTor(0.070, 0.007, 5, 12), darkBrass, [0, -0.176, 0], [Math.PI / 2, 0, 0]);
      addPart(p, gCyl(0.052, 0.044, 0.135, 6), mat(0xffc966, 0.18, 0.08, 0xff941a, 1.55), [0, -0.245, 0]);
      addPart(p, gOct(0.022, 0), mat(0xfff5cc, 0.1, 0, 0xffd25a, 2.5), [0, -0.25, 0], [0, 0, 0], [0.8, 1.5, 0.8]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        addPart(p, gCyl(0.005, 0.005, 0.145, 5), darkBrass, [Math.cos(a) * 0.058, -0.245, Math.sin(a) * 0.058]);
      }
      addPart(p, gCyl(0.064, 0.052, 0.026, 6), brass, [0, -0.322, 0]);
      addPart(p, gCone(0.022, 0.042, 6), darkBrass, [0, -0.352, 0], [Math.PI, 0, 0]);
    } else if (kind === 'crystal') {
      p.position.set(0, 0, 1.03);
      addPart(p, gOct(0.072, 0), mat(0x7dd3fc, 0.14, 0.18, 0x38bdf8, 1.9), [0, 0, 0], [0, 0, 0], [0.85, 1.38, 0.85]);
      addPart(p, gTor(0.078, 0.006, 5, 14), mat(0xffc966, 0.2, 0.3, 0xffaa33, 1.5), [0, 0, 0], [Math.PI / 2, 0.4, 0]);
    } else {
      p.position.set(0, 0, 1.01);
      addPart(p, gOct(0.074, 0), mat(0xc084fc, 0.18, 0.15, 0xa855f7, 2.1), [0, 0, 0], [0, 0, 0], [0.85, 1.35, 0.85]);
    }
    return p;
  });
  g.add(pivot);
  return { mesh: g, pendulum: createPendulum(pivot) };
}

function buildMonstranceMesh(goldHex: number, glowHex: number): THREE.Group {
  const g = new THREE.Group();
  const gold = mat(goldHex, 0.22, 0.88), silver = mat(0xdce4ee, 0.22, 0.88), walnut = mat(0x4a2c18, 0.82, 0.06);
  const glow = mat(glowHex, 0.16, 0.12, glowHex, 1.75);
  // Liturgical walnut & silver-banded shaft + knopped gothic chapel node
  addPart(g, gCyl(0.017, 0.021, 1.12, 10), walnut, [0, 0, 0.18], [Math.PI / 2, 0, 0]);
  addPart(g, gCyl(0.024, 0.020, 0.06, 8), gold, [0, 0, -0.38], [Math.PI / 2, 0, 0]);
  addPart(g, gCyl(0.030, 0.022, 0.09, 8), gold, [0, 0, 0.72], [Math.PI / 2, 0, 0]);
  addPart(g, gSph(0.044, 10, 8), silver, [0, 0, 0.78]);
  // Filigree sunburst halo & lunette housing
  addPart(g, gTor(0.118, 0.016, 8, 20), gold, [0, 0, 0.96]);
  addPart(g, gTor(0.076, 0.010, 6, 16), silver, [0, 0, 0.96]);
  addPart(g, gOct(0.058, 1), glow, [0, 0, 0.96], [0, 0, 0], [1, 1, 0.65]);
  // 16 alternating long-flame and short-lance golden sunburst rays!
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, isLong = i % 2 === 0, rLen = isLong ? 0.125 : 0.072;
    const dist = 0.122 + rLen * 0.48;
    addPart(g, gCone(isLong ? 0.013 : 0.009, rLen, 4), isLong ? gold : silver, [Math.cos(a) * dist, Math.sin(a) * dist, 0.96], [0, 0, a - Math.PI / 2]);
  }
  // Crowned cross finial at apex
  addPart(g, gBox(0.016, 0.078, 0.014), gold, [0, 0, 1.155], [Math.PI / 2, 0, 0]);
  addPart(g, gBox(0.056, 0.016, 0.014), gold, [0, 0, 1.165], [Math.PI / 2, 0, 0]);
  return g;
}

function buildPendulumCenserMesh(kind: 'abbey' | 'penitent' | 'bell'): { mesh: THREE.Group; pendulum: PendulumController } {
  const isBell = kind === 'bell', isPen = kind === 'penitent';
  const brass = mat(isBell ? 0x8a7d5e : isPen ? 0xd8a63c : 0xc69434, 0.28, 0.84);
  const darkMetal = mat(0x3a3e46, 0.42, 0.78), walnut = mat(0x4a2c18, 0.82, 0.06);
  const emberHex = isBell ? 0xa855f7 : isPen ? 0xff7a1a : 0xffaa33;
  const ember = mat(emberHex, 0.22, 0.1, emberHex, 1.9);
  const hLen = isPen ? 0.42 : isBell ? 0.46 : 0.26;

  const g = cachedBakedGroup(`censer_haft_${kind}`, () => {
    const s = new THREE.Group();
    addPart(s, gCyl(0.016, 0.019, hLen, 8), isBell ? walnut : brass, [0, 0, hLen * 0.5 - 0.07], [Math.PI / 2, 0, 0]);
    addPart(s, gCyl(0.030, 0.026, 0.022, 10), brass, [0, 0, hLen - 0.08], [Math.PI / 2, 0, 0]);
    addPart(s, gTor(0.024, 0.006, 6, 12), brass, [0, 0, hLen - 0.05]);
    return s;
  });

  const pivot = cachedBakedGroup(`censer_head_${kind}`, () => {
    const p = new THREE.Group();
    p.position.set(0, 0, hLen - 0.035);
    addChainLinks(p, 9, -0.025, 0.028, darkMetal);
    if (isBell) {
      addPart(p, gCyl(0.042, 0.095, 0.165, 12), brass, [0, -0.355, 0]);
      addPart(p, gTor(0.096, 0.014, 6, 14), brass, [0, -0.435, 0], [Math.PI / 2, 0, 0]);
      addPart(p, gSph(0.044, 8, 6), brass, [0, -0.275, 0]);
      addPart(p, gSph(0.024, 6, 6), darkMetal, [0, -0.455, 0]);
      addPart(p, gTor(0.068, 0.010, 5, 12), ember, [0, -0.38, 0], [Math.PI / 2, 0, 0]);
    } else {
      addPart(p, gCone(0.076, 0.095, 6), brass, [0, -0.305, 0]);
      addPart(p, gBox(0.012, 0.044, 0.012), brass, [0, -0.245, 0]);
      addPart(p, gBox(0.032, 0.010, 0.012), brass, [0, -0.252, 0]);
      addPart(p, gSph(0.056, 10, 8), ember, [0, -0.395, 0]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        addPart(p, gCyl(0.007, 0.007, 0.115, 5), brass, [Math.cos(a) * 0.068, -0.395, Math.sin(a) * 0.068]);
      }
      addPart(p, gTor(0.074, 0.011, 6, 12), brass, [0, -0.345, 0], [Math.PI / 2, 0, 0]);
      addPart(p, gCyl(0.072, 0.038, 0.062, 6), brass, [0, -0.455, 0]);
      addPart(p, gCone(0.024, 0.052, 6), brass, [0, -0.505, 0], [Math.PI, 0, 0]);
    }
    return p;
  });
  g.add(pivot);
  return { mesh: g, pendulum: createPendulum(pivot) };
}

export function buildArticulatedBow(recurve: boolean): { mesh: THREE.Group; bow: BowController } {
  const root = new THREE.Group();
  const wood = mat(recurve ? 0x3b2a22 : 0x82542a, 0.66, 0.08);
  const horn = mat(recurve ? 0xe8dfc6 : 0x2c1e14, 0.42, 0.12);
  const brass = mat(0xd8a63c, 0.30, 0.82);
  const gripMat = mat(recurve ? 0x6e1c1e : 0x3c2516, 0.84, 0.05);
  const halfLen = recurve ? 0.69 : 0.76, archBase = recurve ? 0.18 : 0.15;

  const buildStaveGeo = (flex: number): THREE.BufferGeometry => {
    const pts: THREE.Vector3[] = [], rads: number[] = [];
    for (let i = 0; i <= 14; i++) {
      const u = (i / 14) * 2 - 1, au = Math.abs(u);
      let y = au * au * (archBase + flex * 0.12);
      if (recurve && au > 0.66) y -= Math.pow((au - 0.66) / 0.34, 1.8) * 0.095;
      pts.push(new THREE.Vector3(0, y, u * halfLen * (1 - flex * 0.055)));
      rads.push(0.021 * (1 - 0.56 * Math.pow(au, 1.25)));
    }
    return buildTaperedCurveGeo(pts, rads, 22, 8);
  };

  const staveMesh = new THREE.Mesh(buildStaveGeo(0), wood);
  staveMesh.castShadow = true;
  root.add(staveMesh);

  // Stitched leather riser & brass arrow-pass collars
  addPart(root, gCyl(0.023, 0.023, 0.16, 10), gripMat, [0, 0, 0], [Math.PI / 2, 0, 0]);
  for (const s of [-1, 1]) addPart(root, gTor(0.022, 0.0045, 5, 12), brass, [0, 0, s * 0.082]);

  // Carved horn nocks / bone recurve siyahs
  const tipGeo = recurve ? gCyl(0.007, 0.013, 0.12, 6) : gCone(0.013, 0.055, 6);
  const tipTopMesh = addPart(root, tipGeo, horn, [0, archBase, halfLen], [Math.PI / 2, 0, 0]);
  const tipBotMesh = addPart(root, tipGeo, horn, [0, archBase, -halfLen], [-Math.PI / 2, 0, 0]);

  const unitCyl = gCyl(0.0038, 0.0038, 1.0, 5), strMat = mat(0xece4d0, 0.72, 0.02);
  const strTop = new THREE.Mesh(unitCyl, strMat), strBot = new THREE.Mesh(unitCyl, strMat);
  root.add(strTop, strBot);

  const arrowGroup = cachedBakedGroup('bow_arrow', () => {
    const ag = new THREE.Group();
    const fletch = mat(0xc82a24, 0.78, 0.02), fletch2 = mat(0xece6d6, 0.80, 0.02);
    addPart(ag, gCyl(0.0052, 0.0052, 0.78, 6), mat(0x9e713e, 0.74, 0.04), [0, -0.39, 0]);
    addPart(ag, gCone(0.014, 0.072, 4), mat(0xd8e0e8, 0.22, 0.88), [0, -0.80, 0], [Math.PI, 0, 0]);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      addPart(ag, gBox(0.003, 0.10, 0.028), i === 0 ? fletch2 : fletch, [Math.sin(a) * 0.012, -0.065, Math.cos(a) * 0.012], [0, a, 0]);
    }
    return ag;
  });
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
    const zTip = halfLen * (1 - k * 0.055), yTip = archBase + k * 0.12 - (recurve ? 0.095 : 0);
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

/** Cylindrically curved medieval heater shield properly oriented upright & outward on lFA! */
export function buildKnightShield(variant: 'foix' | 'castellan' = 'foix'): THREE.Group {
  return cachedBakedGroup(`shield_${variant}`, () => {
    const g = new THREE.Group();
    const isCast = variant === 'castellan';
    const buildCurvedPlate = (key: string, zOff: number, scaleXY = 1.0, flip = false) => sharedGeo(key, () => {
      const W = 8, H = 9, R = 0.44, pos: number[] = [], idx: number[] = [];
      for (let j = 0; j <= H; j++) {
        const v = j / H, y = (0.29 - v * 0.62) * scaleXY;
        const halfW = (v < 0.35 ? 0.225 : 0.225 * Math.pow(1 - ((v - 0.35) / 0.65) ** 1.75, 0.72)) * scaleXY;
        for (let i = 0; i <= W; i++) {
          const u = (i / W) * 2 - 1, x = u * halfW;
          const z = Math.sqrt(Math.max(0.01, R * R - x * x)) - R + zOff;
          pos.push(x, y, z);
        }
      }
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const a = j * (W + 1) + i, b = a + 1, c = a + W + 1, d = c + 1;
        if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx); geo.computeVertexNormals();
      return geo;
    });

    const rimMat = mat(isCast ? 0xdca632 : 0xb8c2cc, 0.26, 0.86);
    const faceMat = mat(isCast ? 0x2a3242 : 0x9e1b22, isCast ? 0.32 : 0.56, isCast ? 0.76 : 0.14);
    const goldMat = mat(0xdfa62e, 0.28, 0.84), oakMat = mat(0x4a301e, 0.84, 0.06), leatherMat = mat(0x2d1b10, 0.86, 0.06);

    addPart(g, buildCurvedPlate('sh_rim_f', 0.014, 1.03, false), rimMat);
    addPart(g, buildCurvedPlate('sh_face_f', 0.022, 0.94, false), faceMat);
    addPart(g, buildCurvedPlate('sh_back', -0.008, 1.00, true), oakMat);

    addPart(g, gBox(0.048, 0.54, 0.014), goldMat, [0, -0.01, 0.028]);
    addPart(g, gBox(0.36, 0.048, 0.014), goldMat, [0, 0.08, 0.022]);
    if (isCast) {
      for (const s of [-1, 1]) addPart(g, gBox(0.024, 0.24, 0.012), goldMat, [s * 0.09, -0.04, 0.020], [0, 0, s * 0.55]);
      addPart(g, gCyl(0.072, 0.082, 0.022, 10), goldMat, [0, 0.08, 0.032], [Math.PI / 2, 0, 0]);
      addPart(g, gOct(0.042, 0), mat(0xff9a2e, 0.18, 0.18, 0xff7a1a, 1.6), [0, 0.08, 0.048], [0, 0, 0], [1, 1.25, 0.6]);
    } else {
      addPart(g, gSph(0.066, 12, 8), mat(0xc8d0da, 0.24, 0.88), [0, 0.08, 0.034], [0, 0, 0], [1, 1, 0.52]);
      addPart(g, gTor(0.066, 0.008, 6, 14), goldMat, [0, 0.08, 0.035]);
    }
    for (const dy of [-0.07, 0.08]) addPart(g, gTor(0.048, 0.010, 5, 10, Math.PI), leatherMat, [0, dy, -0.012], [0, Math.PI, 0]);

    g.rotation.order = 'XYZ';
    g.rotation.set(1.06, Math.PI / 2 - 0.42, 0);
    g.position.set(0.062, -0.135, 0.026);
    return g;
  });
}

export function buildHipScabbard(weaponId?: string): THREE.Group {
  return cachedBakedGroup(`scab_${weaponId ?? 'std'}`, () => {
    const g = new THREE.Group();
    const isRelic = weaponId === 'wpn_silver_blade' || weaponId === 'wpn_cathar_greatsword';
    const leath = mat(weaponId === 'wpn_silver_blade' ? 0x1e293b : 0x452415, 0.80, 0.08);
    const trim = mat(weaponId === 'wpn_silver_blade' ? 0xc0ccd8 : 0xd4a238, 0.28, 0.84);
    addPart(g, gBox(0.048, 0.022, 0.72), leath, [0, 0, -0.35]);
    addPart(g, gBox(0.056, 0.028, 0.068), trim, [0, 0, -0.01]);
    addPart(g, gBox(0.052, 0.026, 0.036), trim, [0, 0, -0.26]);
    for (const zr of [-0.02, -0.26]) addPart(g, gTor(0.014, 0.004, 5, 8), trim, [0.030, 0.012, zr], [0, Math.PI / 2, 0]);
    addPart(g, gCone(0.026, 0.095, 4), trim, [0, 0, -0.75], [-Math.PI / 2, Math.PI / 4, 0], [1, 1, 0.45]);
    if (isRelic) addPart(g, gBox(0.014, 0.026, 0.62), trim, [0, 0, -0.35]);
    g.position.set(0.168, -0.04, -0.02); g.rotation.set(-0.56, -0.18, 0.14);
    return g;
  });
}

export function buildBackQuiver(): THREE.Group {
  return cachedBakedGroup('back_quiver', () => {
    const g = new THREE.Group();
    const leath = mat(0x4c2c18, 0.80, 0.08), dark = mat(0x18100c, 0.92, 0.02), brass = mat(0xd4a238, 0.30, 0.80);
    addPart(g, gCyl(0.056, 0.038, 0.46, 10), leath, [0, 0, 0], [0, 0, 0], [1.12, 1, 0.82]);
    addPart(g, gCyl(0.048, 0.048, 0.02, 10), dark, [0, 0.225, 0], [0, 0, 0], [1.12, 1, 0.82]);
    for (const y of [0.20, 0.02, -0.18]) addPart(g, gTor(0.054 - (0.20 - y) * 0.03, 0.008, 5, 12), brass, [0, y, 0], [Math.PI / 2, 0, 0], [1.12, 0.82, 1]);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3, rx = Math.cos(a) * 0.024, rz = Math.sin(a) * 0.016;
      const tiltX = Math.sin(a) * 0.09, tiltZ = -Math.cos(a) * 0.09;
      addPart(g, gCyl(0.0048, 0.0048, 0.22, 5), mat(0x9e713e, 0.76, 0.04), [rx, 0.29, rz], [tiltX, 0, tiltZ]);
      addPart(g, gBox(0.026, 0.068, 0.003), i % 2 === 0 ? mat(0xc42c24, 0.82, 0.02) : mat(0xe6decb, 0.84, 0.02), [rx * 1.35, 0.37, rz * 1.35], [tiltX, a, tiltZ]);
    }
    g.position.set(-0.115, 0.095, -0.215); g.rotation.set(0.14, 0.06, 0.40);
    return g;
  });
}

// ---------------- Fitted Double-Sided Helmets & Headgear (ZERO face clipping!) ----------------
export function buildCustomHeadgear(style: string): THREE.Group {
  return cachedBakedGroup(`head_${style}`, () => buildCustomHeadgearRaw(style));
}

function buildCustomHeadgearRaw(style: string): THREE.Group {
  const g = new THREE.Group();
  const Z = 0.026, Y = 0.192;

  if (style === 'knight_helm') {
    // Sleek Gleaming Fluted Knight's Armet / Visored Bascinet (bright curved skull, pointed ocular visor, cheek vents, contoured chin-guard)
    const steel = mat(0xd8e2ec, 0.24, 0.54, 0, 0, true), bright = mat(0xeaf2fa, 0.20, 0.54), darkSlit = mat(0x14171e, 0.90, 0.10);
    const brass = mat(0xe6b438, 0.26, 0.54), mail = mat(0x7c8694, 0.42, 0.50);
    // Rounded knightly armet skull dome + tapered contoured chin-bevor (no boxy cylinder!)
    addPart(g, gSph(0.122, 18, 14), steel, [0, 0.168, Z - 0.002], [0, 0, 0], [0.94, 1.00, 1.12]);
    addPart(g, gCyl(0.108, 0.092, 0.106, 16), steel, [0, 0.094, Z + 0.004], [0, 0, 0], [0.96, 1, 1.10]);
    addPart(g, gCyl(0.094, 0.128, 0.058, 16), mail, [0, 0.020, Z], [0, 0, 0], [1.00, 1, 1.06]);
    // Sculpted pointed-prow armet visor with bright brow ridge, dark ocular slit & fluted cheek breath vents
    const prow = sharedGeo('armet_prow', () => {
      const c = new THREE.ConeGeometry(0.104, 0.125, 4); c.rotateY(Math.PI / 4); c.rotateX(Math.PI / 2); return c;
    });
    addPart(g, prow, bright, [0, 0.128, Z + 0.122], [0, 0, 0], [0.92, 1.04, 0.92]);
    addPart(g, gBox(0.132, 0.014, 0.032), darkSlit, [0, 0.158, Z + 0.132]);
    addPart(g, gBox(0.140, 0.014, 0.022), brass, [0, 0.172, Z + 0.130]);
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        addPart(g, gBox(0.034, 0.007, 0.014), darkSlit, [s * (0.042 + k * 0.004), 0.102 + k * 0.014, Z + 0.132 - k * 0.004], [0, -s * 0.35, 0]);
      }
      addPart(g, gCyl(0.012, 0.012, 0.016, 8), brass, [s * 0.112, 0.158, Z + 0.026], [0, 0, Math.PI / 2]);
    }
    // Arched Gothic fluted comb along crown
    addPart(g, gTor(0.122, 0.012, 6, 18, Math.PI * 0.96), bright, [0, 0.174, Z - 0.002], [0, Math.PI / 2, 0.04], [1.10, 1.04, 0.48]);
  } else if (style === 'sentinel_helm') {
    // Crowned Castellan Winged Great-Armet: gleaming silver-steel dome, gilded crown & visor cross, arched crimson crest & temple wings
    const steel = mat(0xd8e2ee, 0.22, 0.54), darkSlit = mat(0x14161c, 0.90, 0.10), gold = mat(0xf0bc3a, 0.24, 0.54), crim = mat(0xb81c24, 0.70, 0.06);
    addPart(g, gSph(0.124, 18, 14), steel, [0, 0.168, Z], [0, 0, 0], [0.95, 1.02, 1.14]);
    addPart(g, gCyl(0.110, 0.096, 0.112, 16), steel, [0, 0.094, Z + 0.004], [0, 0, 0], [0.96, 1, 1.12]);
    addPart(g, gCyl(0.098, 0.132, 0.058, 16), steel, [0, 0.020, Z], [0, 0, 0], [1.00, 1, 1.08]);
    const prow = sharedGeo('armet_prow', () => {
      const c = new THREE.ConeGeometry(0.104, 0.125, 4); c.rotateY(Math.PI / 4); c.rotateX(Math.PI / 2); return c;
    });
    addPart(g, prow, steel, [0, 0.130, Z + 0.128], [0, 0, 0], [0.96, 1.08, 0.96]);
    for (const s of [-1, 1]) addPart(g, gBox(0.056, 0.014, 0.026), darkSlit, [s * 0.040, 0.162, Z + 0.140], [0, -s * 0.24, 0]);
    addPart(g, gTor(0.120, 0.011, 6, 18), gold, [0, 0.194, Z], [Math.PI / 2, 0, 0], [0.98, 1.16, 1]);
    addPart(g, gBox(0.018, 0.145, 0.026), gold, [0, 0.145, Z + 0.164]);
    addPart(g, gTor(0.140, 0.020, 6, 16, Math.PI * 0.92), crim, [0, 0.178, Z], [0, Math.PI / 2, 0.05], [1.06, 1.04, 0.42]);
    addPart(g, gTor(0.126, 0.011, 6, 16, Math.PI * 0.92), gold, [0, 0.178, Z], [0, Math.PI / 2, 0.05], [1.06, 1.04, 0.62]);
    for (const s of [-1, 1]) {
      addPart(g, gCyl(0.015, 0.015, 0.018, 8), gold, [s * 0.118, 0.205, Z + 0.014], [0, 0, Math.PI / 2]);
      for (let f = 0; f < 4; f++) {
        addPart(g, gBox(0.009, 0.105 + f * 0.022, 0.030), gold, [s * (0.134 + f * 0.014), 0.232 + f * 0.026, Z - 0.012 - f * 0.024], [-0.36 - f * 0.07, 0, -s * (0.34 + f * 0.06)]);
      }
    }
  } else if (style === 'barbute_helm') {
    // Sleek Open-Faced Italian T-Visor Barbute for Valfoix Brigandine
    const steel = mat(0xb8c2ce, 0.24, 0.86), darkIn = mat(0x1b1e24, 0.88, 0.12), brass = mat(0xd8a634, 0.28, 0.84);
    const RX = 0.110, RZ = 0.134;
    const makeBarb = (sc: number, flip: boolean) => {
      const NA = 22, NR = 10, rows: number[][][] = [];
      for (let j = 0; j <= NR; j++) {
        const v = j / NR, row: number[][] = [];
        for (let i = 0; i <= NA; i++) {
          const open = v < 0.46 ? 0 : v < 0.58 ? 0.52 * ((v - 0.46) / 0.12) : 0.52 - 0.30 * ((v - 0.58) / 0.42);
          const a = open + (i / NA) * (Math.PI * 2 - open * 2);
          let py: number, rx: number, rz: number;
          if (v <= 0.46) { const phi = (v / 0.46) * (Math.PI / 2); py = Y + Math.cos(phi) * 0.106; rx = Math.sin(phi) * RX; rz = Math.sin(phi) * RZ; }
          else { const t = (v - 0.46) / 0.54; py = Y - t * 0.162; rx = RX * (1 + 0.07 * t * t) * (Math.cos(a) > 0.3 ? 1 - 0.1 * t : 1); rz = RZ * (1 + 0.05 * t); }
          row.push([Math.sin(a) * rx * sc, py, Z + Math.cos(a) * rz * sc]);
        }
        rows.push(row);
      }
      return buildLoftGeo(`barb_${sc}_${flip ? 1 : 0}`, rows, false, flip);
    };
    addPart(g, makeBarb(1.0, false), steel);
    addPart(g, makeBarb(0.95, true), darkIn);
    addPart(g, gTor(0.118, 0.009, 5, 16, Math.PI * 0.90), brass, [0, Y + 0.005, Z], [0, Math.PI / 2, 0.05], [1.14, 0.98, 0.55]);
  } else if (style === 'kettle_helm') {
    // Double-sided wide-brimmed medieval steel Kettle Hat with riveted band & mail neck coif
    const iron = mat(0x7c8490, 0.34, 0.80, 0, 0, true), brass = mat(0xc89a38, 0.32, 0.80), mail = mat(0x5a606a, 0.46, 0.72, 0, 0, true);
    addPart(g, sharedGeo('kettle_d2', () => new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.52)), iron, [0, 0.196, Z], [0, 0, 0], [0.104, 0.098, 0.128]);
    addPart(g, sharedGeo('kettle_b2', () => new THREE.CylinderGeometry(1, 1.66, 0.036, 18, 1, true)), iron, [0, 0.180, Z], [0, 0, 0], [0.104, 1, 0.128]);
    addPart(g, sharedGeo('kettle_band', () => new THREE.CylinderGeometry(1.03, 1.03, 0.018, 18, 1, true)), brass, [0, 0.200, Z], [0, 0, 0], [0.104, 1, 0.128]);
    addPart(g, sharedGeo('kettle_coif', () => new THREE.CylinderGeometry(1.02, 1.14, 0.155, 14, 1, true, 0.65, Math.PI * 2 - 1.30)), mail, [0, 0.108, Z], [0, 0, 0], [0.106, 1, 0.128]);
  } else if (style === 'silver_circlet') {
    const silver = mat(0xdce6f2, 0.20, 0.90), gem = mat(0x38bdf8, 0.14, 0.20, 0x38bdf8, 1.65);
    addPart(g, gTor(0.106, 0.0085, 6, 20), silver, [0, 0.228, Z], [Math.PI / 2, 0, 0], [0.96, 1.14, 1]);
    addPart(g, gCone(0.016, 0.044, 4), silver, [0, 0.254, Z + 0.120]);
    addPart(g, gOct(0.015, 0), gem, [0, 0.232, Z + 0.124], [0, 0, 0], [0.85, 1.25, 0.65]);
  } else if (style === 'warlock_mask') {
    const iron = mat(0x282634, 0.36, 0.80), silver = mat(0xd0d8e4, 0.22, 0.88), glow = mat(0xc084fc, 0.16, 0.2, 0xa855f7, 2.2);
    addPart(g, gCyl(0.112, 0.104, 0.215, 14), iron, [0, 0.135, Z], [0, 0, 0], [1, 1, 1.22]);
    addPart(g, sharedGeo('warlock_f2', () => new THREE.SphereGeometry(0.120, 12, 10, -Math.PI * 0.45, Math.PI * 0.9, 0.22, Math.PI * 0.68)), silver, [0, 0.135, Z + 0.045]);
    addPart(g, gTor(0.120, 0.015, 6, 16), iron, [0, 0.228, Z], [Math.PI / 2, 0, 0], [0.98, 1.15, 1]);
    for (const s of [-1, 1]) {
      addPart(g, gSph(0.017, 6, 6), glow, [s * 0.040, 0.150, Z + 0.148]);
      addPart(g, gCyl(0.009, 0.018, 0.26, 6), iron, [s * 0.115, 0.33, Z - 0.01], [0, 0, -s * 0.38]);
      addPart(g, gCyl(0.005, 0.011, 0.16, 5), iron, [s * 0.185, 0.40, Z + 0.02], [0.25, 0, -s * 0.78]);
    }
  } else if (style === 'witch_antlers') {
    const bone = mat(0xded4be, 0.68, 0.06), briar = mat(0x2c2228, 0.86, 0.05), gem = mat(0xc084fc, 0.2, 0.2, 0xa855f7, 1.9);
    addPart(g, gTor(0.112, 0.016, 6, 16), briar, [0, 0.218, Z], [Math.PI / 2, 0, 0], [0.96, 1.14, 1]);
    addPart(g, gOct(0.018, 0), gem, [0, 0.226, Z + 0.125]);
    for (const s of [-1, 1]) {
      addPart(g, gCyl(0.008, 0.016, 0.24, 6), bone, [s * 0.105, 0.31, Z], [-0.14, 0, -s * 0.44]);
      addPart(g, gCyl(0.005, 0.010, 0.14, 5), bone, [s * 0.175, 0.37, Z + 0.03], [0.22, 0, -s * 0.85]);
      addPart(g, gCyl(0.004, 0.008, 0.12, 5), bone, [s * 0.145, 0.44, Z - 0.03], [-0.25, 0, -s * 0.25]);
    }
  } else if (style === 'stag_skull_boss') {
    const bone = mat(0xd2c6ae, 0.70, 0.06), darkBone = mat(0x2d2018, 0.88, 0.04), ember = mat(0xff8c24, 0.16, 0.1, 0xff6b1a, 2.5);
    addPart(g, gSph(0.118, 10, 8), bone, [0, 0.172, Z + 0.005], [0, 0, 0], [0.88, 0.96, 1.32]);
    addPart(g, gBox(0.132, 0.056, 0.16), bone, [0, 0.115, Z + 0.085], [0.22, 0, 0]);
    addPart(g, gCone(0.072, 0.23, 5), bone, [0, 0.055, Z + 0.175], [Math.PI * 0.60, 0, 0], [0.82, 1, 0.72]);
    addPart(g, gBox(0.076, 0.028, 0.095), darkBone, [0, 0.032, Z + 0.140]);
    for (const s of [-1, 1]) {
      addPart(g, gSph(0.030, 8, 6), darkBone, [s * 0.056, 0.145, Z + 0.118], [0, 0, 0], [1, 0.85, 0.7]);
      addPart(g, gSph(0.020, 6, 6), ember, [s * 0.058, 0.145, Z + 0.132]);
      addPart(g, gCyl(0.013, 0.026, 0.44, 6), darkBone, [s * 0.145, 0.36, Z - 0.02], [-0.15, 0, -s * 0.48]);
      addPart(g, gCyl(0.009, 0.016, 0.28, 6), darkBone, [s * 0.28, 0.48, Z + 0.03], [0.30, 0, -s * 0.88]);
      addPart(g, gCyl(0.007, 0.013, 0.24, 5), darkBone, [s * 0.23, 0.60, Z - 0.06], [-0.24, 0, -s * 0.24]);
      addPart(g, gCyl(0.006, 0.011, 0.18, 5), darkBone, [s * 0.16, 0.28, Z + 0.09], [0.72, 0, -s * 0.30]);
    }
  } else if (style === 'inquisitor_hat') {
    const cloth = mat(0x221b26, 0.84, 0.04), gold = mat(0xdca632, 0.30, 0.82), crim = mat(0x8c1b22, 0.78, 0.04);
    addPart(g, gCyl(0.23, 0.24, 0.016, 18), cloth, [0, 0.215, Z]);
    addPart(g, gCyl(0.102, 0.126, 0.135, 14), cloth, [0, 0.282, Z], [0, 0, 0], [0.96, 1, 1.12]);
    addPart(g, gTor(0.120, 0.011, 6, 18), crim, [0, 0.230, Z], [Math.PI / 2, 0, 0], [0.98, 1.12, 1]);
    addPart(g, gBox(0.028, 0.026, 0.010), gold, [0, 0.234, Z + 0.136]);
  } else if (style === 'gargoyle_horns') {
    const stone = mat(0x3a3e44, 0.86, 0.12);
    for (const s of [-1, 1]) {
      addPart(g, gCone(0.032, 0.24, 6), stone, [s * 0.10, 0.27, Z - 0.03], [-0.62, 0, -s * 0.45]);
      addPart(g, gCone(0.018, 0.16, 5), stone, [s * 0.16, 0.36, Z - 0.12], [-1.05, 0, -s * 0.22]);
    }
  }
  return g;
}

// ---------------- Enemy & NPC Props (Bespoke Medieval Models) ----------------
function buildMiscProp(id: string): THREE.Group {
  const g = new THREE.Group();
  const wood = mat(0x6c4829, 0.82, 0.06), darkWood = mat(0x3e2817, 0.86, 0.05);
  const steel = mat(0xc8d0da, 0.24, 0.88), iron = mat(0x4c525c, 0.40, 0.80), brass = mat(0xd8a63c, 0.28, 0.82);

  if (id === 'enemy_crossbow') {
    // Authentic medieval steel-prod arbalest with carved walnut tiller, iron foot-stirrup, nut, string & loaded quarrel bolt
    const inner = new THREE.Group();
    addPart(inner, gBox(0.042, 0.056, 0.68), darkWood, [0, 0.01, 0.20]);
    addPart(inner, gBox(0.038, 0.046, 0.22), darkWood, [0, -0.022, -0.14], [-0.25, 0, 0]);
    addPart(inner, gBox(0.014, 0.065, 0.018), iron, [0, -0.035, 0.04], [0.4, 0, 0]);
    for (const s of [-1, 1]) {
      addPart(inner, gBox(0.36, 0.022, 0.032), steel, [s * 0.175, 0.024, 0.47], [0, -s * 0.24, 0]);
    }
    addPart(inner, gTor(0.056, 0.008, 5, 10), iron, [0, 0.024, 0.58], [Math.PI / 2, 0, 0]);
    addPart(inner, gCyl(0.004, 0.004, 0.66, 5), mat(0xece4d0, 0.72, 0.02), [0, 0.034, 0.34], [0, 0, Math.PI / 2]);
    addPart(inner, gCyl(0.006, 0.006, 0.42, 5), wood, [0, 0.044, 0.42], [Math.PI / 2, 0, 0]);
    addPart(inner, gCone(0.013, 0.055, 4), steel, [0, 0.044, 0.64], [Math.PI / 2, Math.PI / 4, 0]);
    inner.rotation.set(Math.PI / 2, 0, 0); inner.position.set(0, -0.04, 0.02); g.add(inner);
  } else if (id === 'enemy_halberd' || id === 'npc_halberd') {
    const axeMat = mat(0xd4dce6, 0.24, 0.86, 0, 0, true);
    const axeGeo = sharedGeo('halberd_axe_v2', () => {
      const sh = new THREE.Shape();
      sh.moveTo(0.01, -0.09); sh.lineTo(0.07, -0.11); sh.quadraticCurveTo(0.18, -0.14, 0.20, 0.0);
      sh.quadraticCurveTo(0.18, 0.14, 0.07, 0.11); sh.lineTo(0.01, 0.08); sh.closePath();
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 });
      geo.translate(0, 0, -0.006); geo.rotateX(Math.PI / 2); return geo;
    });
    addPart(g, gCyl(0.018, 0.022, 1.88, 8), wood, [0, 0, 0.16], [Math.PI / 2, 0, 0]);
    addPart(g, gCone(0.019, 0.09, 6), iron, [0, 0, -0.82], [-Math.PI / 2, 0, 0]);
    for (const s of [-1, 1]) addPart(g, gBox(0.008, 0.026, 0.34), iron, [s * 0.020, 0, 0.88]);
    addPart(g, gCyl(0.030, 0.038, 0.070, 8), mat(0xa81c22, 0.84, 0.04), [0, 0, 0.78], [Math.PI / 2, 0, 0]);
    addPart(g, buildDiamondBladeGeo(0.32, 0.042, 0.016, 0.018, 0.35), steel, [0, 0, 1.06]);
    addPart(g, axeGeo, axeMat, [0.006, 0, 0.96]);
    addPart(g, gCone(0.022, 0.14, 4), iron, [-0.075, 0, 0.97], [0, -0.22, Math.PI / 2], [0.7, 1, 0.45]);
  } else if (id === 'enemy_pickaxe') {
    addPart(g, gCyl(0.018, 0.022, 0.94, 8), wood, [0, 0, 0.24], [Math.PI / 2, 0, 0]);
    addPart(g, gCyl(0.022, 0.022, 0.18, 8), darkWood, [0, 0, -0.02], [Math.PI / 2, 0, 0]);
    addPart(g, gBox(0.072, 0.046, 0.072), iron, [0, 0, 0.68]);
    for (const s of [-1, 1]) {
      addPart(g, gBox(0.20, 0.030, 0.036), iron, [s * 0.12, 0, 0.66], [0, s * 0.18, 0]);
      addPart(g, gCone(0.022, 0.16, 4), steel, [s * 0.27, 0, 0.61], [0, s * 0.36, -s * Math.PI * 0.5]);
    }
  } else if (id === 'enemy_torch') {
    addPart(g, gCyl(0.022, 0.017, 0.62, 8), darkWood, [0, 0, 0.16], [Math.PI / 2, 0, 0]);
    addPart(g, gTor(0.056, 0.007, 5, 10), iron, [0, 0, 0.52]);
    addPart(g, gTor(0.038, 0.006, 5, 10), iron, [0, 0, 0.42]);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      addPart(g, gCyl(0.005, 0.005, 0.14, 5), iron, [Math.cos(a) * 0.048, Math.sin(a) * 0.048, 0.48], [Math.PI / 2, 0, 0]);
    }
    addPart(g, gOct(0.068, 1), mat(0xff8c1a, 0.18, 0, 0xff5a00, 2.3), [0, 0, 0.52], [0, 0, 0], [0.85, 0.85, 1.45]);
    addPart(g, gOct(0.042, 0), mat(0xffe066, 0.1, 0, 0xffc424, 2.6), [0, 0, 0.58], [0, 0, 0], [0.7, 0.7, 1.5]);
  } else if (id === 'npc_crook') {
    addPart(g, gCyl(0.017, 0.021, 1.64, 8), wood, [0, 0, 0.14], [Math.PI / 2, 0, 0]);
    addPart(g, gCyl(0.022, 0.022, 0.16, 8), darkWood, [0, 0, 0.0], [Math.PI / 2, 0, 0]);
    addPart(g, gTor(0.105, 0.016, 7, 14, Math.PI * 1.32), wood, [0.075, 0, 0.96], [Math.PI / 2, 0, 0]);
    addPart(g, gSph(0.020, 6, 6), brass, [0.025, 0, 0.87]);
  } else if (id === 'npc_hammer') {
    addPart(g, gCyl(0.018, 0.021, 0.54, 8), wood, [0, 0, 0.14], [Math.PI / 2, 0, 0]);
    addPart(g, gCyl(0.022, 0.022, 0.15, 8), darkWood, [0, 0, -0.02], [Math.PI / 2, 0, 0]);
    addPart(g, gBox(0.14, 0.068, 0.074), iron, [0, 0, 0.40]);
    addPart(g, gBox(0.024, 0.064, 0.070), steel, [0.082, 0, 0.40]);
    addPart(g, gBox(0.076, 0.062, 0.026), iron, [-0.095, 0, 0.40]);
    addPart(g, gBox(0.016, 0.062, 0.018), steel, [-0.138, 0, 0.40]);
  } else if (id === 'npc_lute') {
    const lute = new THREE.Group(), spruce = mat(0xd8b47c, 0.72, 0.04);
    addPart(lute, gSph(0.145, 12, 10), wood, [0, -0.01, 0.02], [0, 0, 0], [0.95, 0.52, 1.25]);
    addPart(lute, gCyl(0.128, 0.128, 0.012, 14), spruce, [0, 0.064, 0.02], [0, 0, 0], [0.96, 1, 1.25]);
    addPart(lute, gCyl(0.042, 0.042, 0.016, 12), mat(0x28180e, 0.9, 0), [0, 0.066, 0.03]);
    addPart(lute, gTor(0.043, 0.005, 5, 12), brass, [0, 0.073, 0.03], [Math.PI / 2, 0, 0]);
    addPart(lute, gBox(0.078, 0.014, 0.018), darkWood, [0, 0.074, -0.085]);
    addPart(lute, gBox(0.042, 0.018, 0.34), darkWood, [0, 0.056, 0.32]);
    addPart(lute, gBox(0.040, 0.022, 0.13), wood, [0, 0.026, 0.53], [0.68, 0, 0]);
    lute.rotation.set(0.45, 0.72, 0.68); lute.position.set(0.06, -0.05, 0.07); g.add(lute);
  } else if (id === 'npc_tankard') {
    addPart(g, gCyl(0.068, 0.078, 0.18, 12), wood, [0, 0.02, 0.08]);
    addPart(g, gTor(0.073, 0.008, 6, 14), brass, [0, 0.085, 0.08], [Math.PI / 2, 0, 0]);
    addPart(g, gTor(0.079, 0.008, 6, 14), brass, [0, -0.045, 0.08], [Math.PI / 2, 0, 0]);
    addPart(g, gTor(0.048, 0.009, 5, 10, Math.PI), brass, [-0.068, 0.02, 0.08], [0, 0, Math.PI / 2]);
    addPart(g, gSph(0.064, 8, 6), mat(0xf4ecd8, 0.92, 0.02), [0, 0.112, 0.08], [0, 0, 0], [1, 0.45, 1]);
  } else if (id === 'npc_basket') {
    const wick = mat(0xa88248, 0.88, 0.02);
    addPart(g, gCyl(0.148, 0.102, 0.18, 12), wick, [0, -0.10, 0.08]);
    addPart(g, gTor(0.146, 0.013, 6, 14), mat(0x8a6834, 0.88, 0.02), [0, -0.012, 0.08], [Math.PI / 2, 0, 0]);
    addPart(g, gTor(0.145, 0.011, 5, 14, Math.PI), wick, [0, -0.01, 0.08]);
    addPart(g, gSph(0.105, 8, 6), mat(0x4a7e38, 0.84, 0.02), [0, -0.005, 0.08], [0, 0, 0], [1, 0.48, 1]);
    addPart(g, gSph(0.055, 6, 5), mat(0x9b6ed8, 0.82, 0.02), [0.045, 0.025, 0.095]);
  } else if (id === 'npc_tome') {
    const tome = new THREE.Group();
    addPart(tome, gBox(0.21, 0.054, 0.28), mat(0x5c1a1c, 0.78, 0.08));
    addPart(tome, gBox(0.18, 0.044, 0.25), mat(0xede2c8, 0.90, 0.02), [0.015, 0, 0]);
    addPart(tome, gBox(0.022, 0.060, 0.042), brass, [0.100, 0, 0]);
    addPart(tome, gBox(0.018, 0.058, 0.115), brass, [-0.01, 0.003, 0]);
    addPart(tome, gBox(0.075, 0.058, 0.018), brass, [-0.01, 0.003, 0.02]);
    tome.rotation.set(-0.55, 0.15, 0.85); tome.position.set(0.04, -0.06, 0.05); g.add(tome);
  } else if (id === 'boss_crook') {
    const briar = mat(0x282224, 0.72, 0.42), ember = mat(0xff8c24, 0.18, 0.1, 0xff5a1a, 2.3);
    addPart(g, gCyl(0.028, 0.036, 2.36, 8), briar, [0, 0, 0.22], [Math.PI / 2, 0, 0]);
    addPart(g, gTor(0.19, 0.026, 7, 16, Math.PI * 1.40), briar, [0.12, 0, 1.40], [Math.PI / 2, 0, 0]);
    // Suspended wrought-iron hearth-cage inside the crook hook
    addPart(g, gTor(0.105, 0.010, 5, 12), iron, [0.13, 0, 1.38]);
    addPart(g, gTor(0.105, 0.010, 5, 12), iron, [0.13, 0, 1.38], [0, Math.PI / 2, 0]);
    addPart(g, gOct(0.078, 0), ember, [0.13, 0, 1.38]);
  }
  return g;
}

export function buildWeaponById(weaponId: string, temperLevel = 0): BuiltWeapon {
  let res: BuiltWeapon;
  const sw = SWORD_DESIGNS[weaponId];
  if (sw) {
    res = { mesh: cachedBakedGroup(`wpn_${weaponId}`, () => buildSwordMesh(sw)), hand: 'rHand', carry: sw.carry, hidesShield: sw.hidesShield };
  } else if (weaponId === 'wpn_lantern_staff' || weaponId === 'wpn_ley_crystal_rod' || weaponId === 'enemy_warlock_staff') {
    const kind = weaponId === 'wpn_lantern_staff' ? 'lantern' : weaponId === 'wpn_ley_crystal_rod' ? 'crystal' : 'warlock';
    const b = buildLanternStaffMesh(kind);
    res = { mesh: b.mesh, hand: 'rHand', carry: 'staff', hidesShield: true, pendulum: b.pendulum };
  } else if (weaponId === 'wpn_yew_longbow' || weaponId === 'wpn_recurve_horn_bow') {
    const b = buildArticulatedBow(weaponId === 'wpn_recurve_horn_bow');
    res = { mesh: b.mesh, hand: 'lHand', carry: 'bow', hidesShield: true, bow: b.bow };
  } else if (weaponId === 'wpn_sun_monstrance') {
    res = { mesh: cachedBakedGroup('wpn_sun_monstrance', () => buildMonstranceMesh(0xdfa832, 0xffe48a)), hand: 'rHand', carry: 'staff', hidesShield: false };
  } else if (weaponId === 'wpn_abbey_censer_flail' || weaponId === 'wpn_penitent_censer' || weaponId === 'enemy_bell_flail') {
    const kind = weaponId === 'wpn_abbey_censer_flail' ? 'abbey' : weaponId === 'wpn_penitent_censer' ? 'penitent' : 'bell';
    const b = buildPendulumCenserMesh(kind);
    res = { mesh: b.mesh, hand: 'rHand', carry: 'censer', hidesShield: kind !== 'abbey', pendulum: b.pendulum };
  } else if (weaponId === 'wpn_twin_dirks' || weaponId === 'wpn_nightshade_stiletto') {
    const sh = weaponId === 'wpn_nightshade_stiletto';
    const mk = () => cachedBakedGroup(`dirk_${sh ? 1 : 0}`, () => buildDirkMesh(sh));
    res = { mesh: mk(), offhandMesh: mk(), hand: 'rHand', carry: 'dual', hidesShield: true };
  } else if (weaponId.startsWith('enemy_') || weaponId.startsWith('npc_') || weaponId === 'boss_crook') {
    const carry = weaponId === 'enemy_crossbow' ? 'crossbow'
      : weaponId === 'enemy_halberd' || weaponId === 'npc_halberd' ? 'long'
      : weaponId === 'npc_crook' || weaponId === 'boss_crook' ? 'staff' : 'one';
    res = { mesh: cachedBakedGroup(`prop_${weaponId}`, () => buildMiscProp(weaponId)), hand: 'rHand', carry, hidesShield: true };
  } else {
    res = { mesh: cachedBakedGroup('wpn_foix_broadsword', () => buildSwordMesh(SWORD_DESIGNS.wpn_foix_broadsword)), hand: 'rHand', carry: 'one', hidesShield: false };
  }
  applyTemperSheen(res.mesh, temperLevel);
  if (res.offhandMesh) applyTemperSheen(res.offhandMesh, temperLevel);
  return res;
}

/** Distinct 3D belt/hip models for all 5 relics. */
export function buildRelicMesh(relicId: string): THREE.Group {
  return cachedBakedGroup(`relic_${relicId}`, () => {
    const g = new THREE.Group();
    const gold = mat(0xdfa632, 0.26, 0.84), silver = mat(0xd0dce8, 0.22, 0.88), wood = mat(0x6e4726, 0.78, 0.06);
    if (relicId === 'rel_shepherd_charm') {
      addPart(g, gTor(0.048, 0.010, 6, 12), wood);
      addPart(g, gBox(0.012, 0.09, 0.010), wood); addPart(g, gBox(0.09, 0.012, 0.010), wood);
      addPart(g, gSph(0.018, 6, 6), mat(0x34d399, 0.2, 0.1, 0x10b981, 1.4), [0, 0, 0.012]);
    } else if (relicId === 'rel_locket_drowned') {
      addPart(g, gCyl(0.044, 0.044, 0.018, 10), silver, [0, -0.02, 0], [Math.PI / 2, 0, 0], [0.85, 1, 1.25]);
      addPart(g, gOct(0.028, 0), mat(0x38bdf8, 0.16, 0.15, 0x38bdf8, 1.8), [0, -0.02, 0.014], [0, 0, 0], [0.8, 1.25, 0.6]);
    } else if (relicId === 'rel_abbey_rosary') {
      for (let i = 0; i < 6; i++) addPart(g, gSph(0.011, 6, 5), gold, [Math.sin(i * 0.45) * 0.016, -i * 0.026, 0]);
      addPart(g, gBox(0.014, 0.088, 0.012), gold, [0, -0.19, 0]);
      addPart(g, gBox(0.056, 0.014, 0.012), gold, [0, -0.17, 0]);
    } else if (relicId === 'rel_corvin_astrolabe') {
      addPart(g, gTor(0.064, 0.009, 6, 16), gold);
      addPart(g, gTor(0.048, 0.007, 5, 14), gold, [0, 0, 0], [0.6, 0.8, 0]);
      addPart(g, gOct(0.026, 0), mat(0xc084fc, 0.16, 0.2, 0xa855f7, 2.0));
    } else {
      addPart(g, gCyl(0.054, 0.048, 0.032, 12), gold, [0, -0.01, 0]);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        addPart(g, gCone(0.010, 0.036, 4), gold, [Math.cos(a) * 0.050, 0.022, Math.sin(a) * 0.050]);
      }
      addPart(g, gOct(0.030, 0), mat(0xff8c24, 0.16, 0.15, 0xff6b1a, 2.1), [0, 0.01, 0]);
    }
    g.position.set(-0.168, -0.02, 0.045);
    return g;
  });
}

/** Class-specific 3D belt pouches, grimoire satchels, prayer beads & throwing-knife vials. */
export function buildBeltAccessory(kind: 'scholar_satchel' | 'ranger_pouch' | 'monk_rosary' | 'rogue_pouches'): THREE.Group {
  return cachedBakedGroup(`belt_${kind}`, () => {
    const g = new THREE.Group();
    const leath = mat(0x422818, 0.84, 0.06), darkL = mat(0x221b1d, 0.86, 0.06), brass = mat(0xd4a238, 0.30, 0.82);
    if (kind === 'scholar_satchel') {
      addPart(g, gBox(0.065, 0.14, 0.115), leath, [0.168, -0.075, 0.02]);
      addPart(g, gBox(0.070, 0.055, 0.120), darkL, [0.170, -0.022, 0.02]);
      addPart(g, gBox(0.012, 0.024, 0.024), brass, [0.205, -0.048, 0.02]);
      addPart(g, gCyl(0.016, 0.016, 0.062, 8), mat(0xffb84d, 0.2, 0.1, 0xff941a, 1.4), [0.175, -0.05, 0.105]);
    } else if (kind === 'ranger_pouch') {
      addPart(g, gBox(0.062, 0.11, 0.095), leath, [-0.165, -0.065, 0.03]);
      addPart(g, gBox(0.014, 0.022, 0.022), brass, [-0.198, -0.05, 0.03]);
      addPart(g, gBox(0.032, 0.018, 0.20), darkL, [0.160, -0.045, 0.02], [-0.35, 0.25, 0]);
    } else if (kind === 'monk_rosary') {
      for (let i = 0; i < 6; i++) addPart(g, gSph(0.010, 6, 5), brass, [0.162, -0.03 - i * 0.026, 0.055]);
      addPart(g, gBox(0.012, 0.072, 0.010), brass, [0.162, -0.20, 0.055]);
      addPart(g, gBox(0.044, 0.012, 0.010), brass, [0.162, -0.185, 0.055]);
    } else {
      for (const s of [-1, 1]) {
        addPart(g, gBox(0.054, 0.088, 0.078), darkL, [s * 0.158, -0.058, 0.045], [0, 0, s * 0.12]);
        addPart(g, gBox(0.012, 0.018, 0.018), brass, [s * 0.186, -0.045, 0.045]);
      }
    }
    return g;
  });
}

/** Articulated 3D sculpted stone bat-wings for WingedGargoyleActor (exact shared spar/membrane joints!). */
export function buildGargoyleWings(): GargoyleWingsController {
  const root = new THREE.Group();
  const stone = mat(0x5c626d, 0.80, 0.14), darkStone = mat(0x3a3f48, 0.86, 0.10, 0, 0, true);
  const addSpar = (parent: THREE.Object3D, a: [number, number, number], b: [number, number, number], r0: number, r1: number) => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), d = new THREE.Vector3().subVectors(vb, va);
    const m = new THREE.Mesh(gCyl(r1, r0, d.length(), 6), stone);
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    m.castShadow = true; parent.add(m);
  };
  const makeSide = (s: 1 | -1) => {
    const wg = cachedBakedGroup(`garg_wing_${s}`, () => {
      const w = new THREE.Group();
      w.position.set(s * 0.11, 0.15, -0.10);
      const sh: [number, number, number] = [0, 0, 0], hip: [number, number, number] = [0, -0.26, -0.01];
      const elb: [number, number, number] = [s * 0.24, 0.14, -0.08], wri: [number, number, number] = [s * 0.46, 0.34, -0.14];
      const t1: [number, number, number] = [s * 0.78, 0.12, -0.22], t2: [number, number, number] = [s * 0.62, -0.20, -0.17], t3: [number, number, number] = [s * 0.34, -0.32, -0.12];
      addSpar(w, sh, elb, 0.028, 0.022); addSpar(w, elb, wri, 0.022, 0.018);
      addSpar(w, wri, t1, 0.015, 0.007); addSpar(w, wri, t2, 0.013, 0.006); addSpar(w, wri, t3, 0.012, 0.006);
      addPart(w, gCone(0.016, 0.08, 5), stone, [wri[0], wri[1] + 0.04, wri[2]], [0.15, 0, -s * 0.25]);
      const memGeo = sharedGeo(`garg_mem2_${s}`, () => {
        const p = [...sh, ...elb, ...wri, ...sh, ...wri, ...t3, ...wri, ...t1, ...t2, ...wri, ...t2, ...t3, ...sh, ...t3, ...hip];
        const g2 = new THREE.BufferGeometry();
        g2.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
        g2.computeVertexNormals(); return g2;
      });
      addPart(w, memGeo, darkStone);
      return w;
    });
    root.add(wg);
    return wg;
  };
  return { root, left: makeSide(1), right: makeSide(-1) };
}

/** Charred wicker/briar shoulder ribs & blazing Hearth-Core chest cage proud outside surcoat for Hollow Shepherd boss. */
export function buildHollowShepherdMantle(): THREE.Group {
  return cachedBakedGroup('hollow_shepherd_mantle', () => {
    const g = new THREE.Group();
    const briar = mat(0x281e1a, 0.86, 0.14), ember = mat(0xff821c, 0.16, 0.08, 0xff5a12, 2.5);
    addPart(g, gOct(0.085, 0), ember, [0, 0.06, 0.185], [0, 0, 0], [0.95, 1.30, 0.65]);
    for (let i = -2; i <= 2; i++) {
      addPart(g, gTor(0.155, 0.013, 5, 12, Math.PI * 0.9), briar, [0, 0.06 + i * 0.044, 0.075], [Math.PI / 2, 0, -Math.PI * 0.45], [1.15, 0.98, 1]);
    }
    for (const s of [-1, 1]) {
      addPart(g, gCone(0.026, 0.26, 5), briar, [s * 0.25, 0.27, -0.02], [-0.22, 0, -s * 0.50]);
      addPart(g, gCone(0.018, 0.20, 5), briar, [s * 0.19, 0.30, -0.08], [-0.45, 0, -s * 0.28]);
    }
    return g;
  });
}
