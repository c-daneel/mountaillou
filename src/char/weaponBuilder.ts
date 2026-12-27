import * as THREE from 'three';

export interface BowController {
  root: THREE.Group;
  setDraw(k: number, showArrow: boolean): void;
  getNockWorldPos(out: THREE.Vector3): THREE.Vector3;
}

export interface PendulumController {
  pivot: THREE.Group;
  update(dt: number): void;
}

export interface BuiltWeapon {
  mesh: THREE.Group;
  hand: 'rHand' | 'lHand';
  offhandMesh?: THREE.Group;
  carry: 'one' | 'long' | 'bow' | 'dual' | 'staff' | 'censer' | 'crossbow';
  hidesShield: boolean;
  bow?: BowController;
  pendulum?: PendulumController;
}

function mat(hex: number, roughness = 0.65, metalness = 0.15, emissive = 0x000000, emissiveIntensity = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: hex,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
  });
}

function applyTemperSheen(group: THREE.Group, temperLevel: number): void {
  if (temperLevel <= 0) return;
  const emisHex = temperLevel >= 3 ? 0xff7a1a : temperLevel === 2 ? 0x67e8f9 : 0xfbbf24;
  const emisInt = temperLevel >= 3 ? 0.42 : temperLevel === 2 ? 0.28 : 0.16;
  group.traverse((c) => {
    const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m && m.isMeshStandardMaterial && m.metalness >= 0.5) {
      m.emissive.setHex(emisHex);
      m.emissiveIntensity = Math.max(m.emissiveIntensity, emisInt);
    }
  });
}

function addPart(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  material: THREE.Material,
  pos: [number, number, number] = [0, 0, 0],
  rot: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1]
): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.position.set(pos[0], pos[1], pos[2]);
  m.rotation.set(rot[0], rot[1], rot[2]);
  m.scale.set(scale[0], scale[1], scale[2]);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

// ─── Swords & Dirks (origin = palm center, blade extends along +Z) ──────

function buildSwordMesh(opts: {
  bladeLen: number;
  bladeW: number;
  bladeHex: number;
  guardHex: number;
  gripHex: number;
  emissive?: number;
  emissiveInt?: number;
}): THREE.Group {
  const g = new THREE.Group();
  const steel = mat(opts.bladeHex, 0.24, 0.86, opts.emissive ?? 0, opts.emissiveInt ?? 0);
  const guardM = mat(opts.guardHex, 0.32, 0.78);
  const gripM = mat(opts.gripHex, 0.82, 0.08);

  // Leather grip centered at origin along Z
  addPart(g, new THREE.CylinderGeometry(0.017, 0.019, 0.20, 8), gripM, [0, 0, -0.02], [Math.PI / 2, 0, 0]);
  // Pommel
  addPart(g, new THREE.OctahedronGeometry(0.032, 1), guardM, [0, 0, -0.14]);
  // Crossguard
  addPart(g, new THREE.BoxGeometry(0.22, 0.026, 0.028), guardM, [0, 0, 0.09]);
  addPart(g, new THREE.SphereGeometry(0.020, 6, 6), guardM, [-0.11, 0, 0.09]);
  addPart(g, new THREE.SphereGeometry(0.020, 6, 6), guardM, [0.11, 0, 0.09]);
  // Tapered double-edged blade along +Z
  const bLen = opts.bladeLen;
  const blade = new THREE.BoxGeometry(opts.bladeW, 0.014, bLen * 0.84);
  addPart(g, blade, steel, [0, 0, 0.10 + bLen * 0.42]);
  const tip = new THREE.ConeGeometry(opts.bladeW * 0.54, bLen * 0.18, 4);
  addPart(g, tip, steel, [0, 0, 0.10 + bLen * 0.84 + bLen * 0.09], [Math.PI / 2, Math.PI / 4, 0], [1, 1, 0.35]);
  return g;
}

function buildDirkMesh(bladeHex: number, guardHex: number, emissive = 0): THREE.Group {
  const g = new THREE.Group();
  const steel = mat(bladeHex, 0.26, 0.85, emissive, emissive ? 0.35 : 0);
  const guardM = mat(guardHex, 0.35, 0.72);
  const gripM = mat(0x282220, 0.85, 0.05);
  addPart(g, new THREE.CylinderGeometry(0.014, 0.015, 0.14, 7), gripM, [0, 0, -0.01], [Math.PI / 2, 0, 0]);
  addPart(g, new THREE.SphereGeometry(0.022, 6, 6), guardM, [0, 0, -0.09]);
  addPart(g, new THREE.BoxGeometry(0.11, 0.018, 0.020), guardM, [0, 0, 0.065]);
  addPart(g, new THREE.BoxGeometry(0.032, 0.010, 0.28), steel, [0, 0, 0.21]);
  addPart(g, new THREE.ConeGeometry(0.018, 0.11, 4), steel, [0, 0, 0.40], [Math.PI / 2, Math.PI / 4, 0], [1, 1, 0.35]);
  return g;
}

// ─── Staves, Monstrance & 2-DOF Pendulum Censers ─────────────────────────

function createPendulum(pivot: THREE.Group): PendulumController {
  const worldPos = new THREE.Vector3();
  const prevPos = new THREE.Vector3();
  const invQuat = new THREE.Quaternion();
  const worldDown = new THREE.Vector3(0, -1, 0);
  const localDown = new THREE.Vector3();
  const accel = new THREE.Vector3();
  let init = false;
  let vx = 0, vz = 0;
  let ax = 0, az = 0;

  return {
    pivot,
    update(dt: number) {
      if (dt <= 0 || dt > 0.25) return;
      pivot.parent?.updateWorldMatrix(true, false);
      pivot.getWorldPosition(worldPos);
      if (!init) {
        prevPos.copy(worldPos);
        init = true;
      }
      const dvx = (worldPos.x - prevPos.x) / Math.max(dt, 0.008);
      const dvz = (worldPos.z - prevPos.z) / Math.max(dt, 0.008);
      prevPos.copy(worldPos);

      // Compute world-down direction in parent local space so chain hangs vertically with damped swing!
      if (pivot.parent) {
        pivot.parent.getWorldQuaternion(invQuat).invert();
        localDown.copy(worldDown).applyQuaternion(invQuat).normalize();
        accel.set(-dvx * 0.16, 0, -dvz * 0.16).applyQuaternion(invQuat);
        const targetX = Math.atan2(localDown.z + accel.z * 0.12, -localDown.y + 0.001);
        const targetZ = Math.atan2(-(localDown.x + accel.x * 0.12), -localDown.y + 0.001);
        const clampedTX = Math.max(-0.85, Math.min(0.85, targetX));
        const clampedTZ = Math.max(-0.85, Math.min(0.85, targetZ));
        vx += (clampedTX - ax) * 28 * dt;
        vz += (clampedTZ - az) * 28 * dt;
        const d = Math.exp(-5.5 * dt);
        vx *= d; vz *= d;
        ax = Math.max(-1.05, Math.min(1.05, ax + vx * dt));
        az = Math.max(-1.05, Math.min(1.05, az + vz * dt));
        pivot.rotation.set(ax, 0, az);
      }
    },
  };
}

function buildLanternStaffMesh(crystalStyle: boolean): { mesh: THREE.Group; pendulum: PendulumController } {
  const g = new THREE.Group();
  const wood = mat(crystalStyle ? 0x3b2c3d : 0x523620, 0.85, 0.05);
  const brass = mat(0xd4a442, 0.30, 0.80);
  const glow = mat(
    crystalStyle ? 0x38bdf8 : 0xffaa33,
    0.2,
    0.1,
    crystalStyle ? 0x38bdf8 : 0xff881a,
    1.8
  );

  // Staff shaft along Z: -0.78 butt to +0.88 crook tip
  addPart(g, new THREE.CylinderGeometry(0.020, 0.024, 1.58, 8), wood, [0, 0, 0.04], [Math.PI / 2, 0, 0]);
  addPart(g, new THREE.CylinderGeometry(0.025, 0.025, 0.06, 8), brass, [0, 0, 0.78], [Math.PI / 2, 0, 0]);
  addPart(g, new THREE.CylinderGeometry(0.025, 0.025, 0.06, 8), brass, [0, 0, -0.70], [Math.PI / 2, 0, 0]);

  const pivot = new THREE.Group();
  if (crystalStyle) {
    // Ley-Crystal Rod with ornate floating hearth prism
    addPart(g, new THREE.TorusGeometry(0.11, 0.016, 6, 14), brass, [0, 0, 0.96], [0, Math.PI / 2, 0]);
    pivot.position.set(0, 0, 0.96);
    addPart(pivot, new THREE.OctahedronGeometry(0.085, 0), glow, [0, -0.02, 0], [0, 0, 0], [0.85, 1.35, 0.85]);
  } else {
    // Curved shepherd-crook lantern hook + hanging brass lantern pendulum
    addPart(g, new THREE.TorusGeometry(0.11, 0.018, 6, 12, Math.PI * 1.15), wood, [0, 0.07, 0.85], [0, Math.PI / 2, -0.4]);
    pivot.position.set(0, 0.15, 0.92);
    addPart(pivot, new THREE.CylinderGeometry(0.008, 0.008, 0.12, 5), brass, [0, -0.06, 0]);
    addPart(pivot, new THREE.CylinderGeometry(0.06, 0.045, 0.03, 6), brass, [0, -0.12, 0]);
    addPart(pivot, new THREE.CylinderGeometry(0.052, 0.048, 0.13, 6), glow, [0, -0.20, 0]);
    addPart(pivot, new THREE.CylinderGeometry(0.048, 0.056, 0.03, 6), brass, [0, -0.27, 0]);
  }
  g.add(pivot);
  return { mesh: g, pendulum: createPendulum(pivot) };
}

function buildMonstranceMesh(brassHex: number, glowHex: number): THREE.Group {
  const g = new THREE.Group();
  const gold = mat(brassHex, 0.25, 0.85);
  const glow = mat(glowHex, 0.2, 0.2, glowHex, 1.5);
  addPart(g, new THREE.CylinderGeometry(0.018, 0.022, 0.95, 8), gold, [0, 0, 0.24], [Math.PI / 2, 0, 0]);
  addPart(g, new THREE.SphereGeometry(0.045, 8, 6), gold, [0, 0, 0.72]);
  // Sunburst ring + radiant crystal core
  addPart(g, new THREE.TorusGeometry(0.12, 0.018, 8, 16), gold, [0, 0, 0.88]);
  addPart(g, new THREE.OctahedronGeometry(0.065, 1), glow, [0, 0, 0.88]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    addPart(g, new THREE.ConeGeometry(0.016, 0.09, 4), gold, [Math.cos(a) * 0.16, Math.sin(a) * 0.16, 0.88], [0, 0, a - Math.PI / 2]);
  }
  return g;
}

function buildPendulumCenserMesh(brassHex: number, emberHex: number): { mesh: THREE.Group; pendulum: PendulumController } {
  const g = new THREE.Group();
  const brass = mat(brassHex, 0.28, 0.82);
  const iron = mat(0x4b5058, 0.45, 0.75);
  const ember = mat(emberHex, 0.3, 0.1, emberHex, 1.8);
  // Short grip handle + ring
  addPart(g, new THREE.CylinderGeometry(0.016, 0.018, 0.22, 8), brass, [0, 0, 0.04], [Math.PI / 2, 0, 0]);
  addPart(g, new THREE.TorusGeometry(0.032, 0.008, 6, 10), brass, [0, 0, 0.17]);
  const pivot = new THREE.Group();
  pivot.position.set(0, 0, 0.19);
  addPart(pivot, new THREE.CylinderGeometry(0.007, 0.007, 0.34, 5), iron, [0, -0.17, 0]);
  // Ornate brass thurible censer vessel hanging cleanly at end of chain
  addPart(pivot, new THREE.SphereGeometry(0.088, 10, 8), brass, [0, -0.39, 0]);
  addPart(pivot, new THREE.ConeGeometry(0.075, 0.10, 8), brass, [0, -0.31, 0]);
  addPart(pivot, new THREE.TorusGeometry(0.085, 0.016, 6, 12), ember, [0, -0.39, 0], [Math.PI / 2, 0, 0]);
  g.add(pivot);
  return { mesh: g, pendulum: createPendulum(pivot) };
}

// ─── Dynamic Articulated Bow (RAZOR-STRAIGHT string at idle/walk, FULL DRAW on Attack!) ─

export function buildArticulatedBow(recurve: boolean): { mesh: THREE.Group; bow: BowController } {
  const root = new THREE.Group();
  const wood = mat(recurve ? 0x6e4726 : 0x7c5028, 0.72, 0.06);
  const horn = mat(recurve ? 0xe4dcc8 : 0x3b281a, 0.48, 0.12);
  const gripMat = mat(0x3a2415, 0.88, 0.04);
  const stringMat = mat(0xe8dfc8, 0.75, 0.02);
  const arrowWood = mat(0x9a6d3c, 0.75, 0.04);
  const steel = mat(0xcfd6de, 0.25, 0.85);
  const fletchMat = mat(0xc83a2b, 0.80, 0.02);

  // Stave spans along Z (-0.68 .. +0.68), bow belly curves toward -Y (aim direction when lUA.x = -90°!),
  // string faces +Y (toward archer's cheek when aiming!).
  const halfLen = recurve ? 0.64 : 0.72;
  const archBase = recurve ? 0.15 : 0.12;

  const buildStaveGeo = (flex: number): THREE.TubeGeometry => {
    const pts: THREE.Vector3[] = [];
    const segs = 12;
    for (let i = 0; i <= segs; i++) {
      const u = (i / segs) * 2 - 1; // -1..+1
      const au = Math.abs(u);
      const z = u * halfLen * (1 - flex * 0.055);
      let y = (au * au) * (archBase + flex * 0.10);
      if (recurve && au > 0.72) {
        const ru = (au - 0.72) / 0.28;
        y -= ru * ru * 0.055; // recurve tip sweep forward
      }
      pts.push(new THREE.Vector3(0, y, z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    return new THREE.TubeGeometry(curve, 18, 0.017, 7, false);
  };

  const staveMesh = new THREE.Mesh(buildStaveGeo(0), wood);
  staveMesh.castShadow = true;
  root.add(staveMesh);

  // Leather grip wrap at center
  addPart(root, new THREE.CylinderGeometry(0.021, 0.021, 0.15, 8), gripMat, [0, 0, 0], [Math.PI / 2, 0, 0]);

  // Horn tip nocks
  const tipTopMesh = addPart(root, new THREE.ConeGeometry(0.017, 0.05, 6), horn, [0, archBase, halfLen], [Math.PI / 2, 0, 0]);
  const tipBotMesh = addPart(root, new THREE.ConeGeometry(0.017, 0.05, 6), horn, [0, archBase, -halfLen], [-Math.PI / 2, 0, 0]);

  // Two live string segments: tipTop -> nock and tipBot -> nock (unit Y cylinder scaled dynamically!)
  const unitCyl = new THREE.CylinderGeometry(0.0042, 0.0042, 1.0, 5);
  const strTop = new THREE.Mesh(unitCyl, stringMat);
  const strBot = new THREE.Mesh(unitCyl, stringMat);
  root.add(strTop, strBot);

  // Toggleable 3D nocked arrow (hidden when draw == 0 & !showArrow!)
  const arrowGroup = new THREE.Group();
  // Arrow extends from nock (0, 0, 0) along -Y (aim direction) of length 0.72m
  addPart(arrowGroup, new THREE.CylinderGeometry(0.0055, 0.0055, 0.72, 6), arrowWood, [0, -0.36, 0]);
  addPart(arrowGroup, new THREE.ConeGeometry(0.015, 0.065, 4), steel, [0, -0.74, 0], [Math.PI, 0, 0]);
  addPart(arrowGroup, new THREE.BoxGeometry(0.003, 0.09, 0.036), fletchMat, [0, -0.06, 0]);
  addPart(arrowGroup, new THREE.BoxGeometry(0.036, 0.09, 0.003), fletchMat, [0, -0.06, 0]);
  arrowGroup.visible = false;
  root.add(arrowGroup);

  const tipTop = new THREE.Vector3();
  const tipBot = new THREE.Vector3();
  const nockPos = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const segDir = new THREE.Vector3();
  const segMid = new THREE.Vector3();

  const placeSegment = (mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) => {
    segDir.subVectors(b, a);
    const len = segDir.length();
    if (len < 1e-4) return;
    segMid.addVectors(a, b).multiplyScalar(0.5);
    mesh.position.copy(segMid);
    mesh.scale.set(1, len, 1);
    mesh.quaternion.setFromUnitVectors(upVec, segDir.divideScalar(len));
  };

  let curDraw = -1;
  const setDraw = (kRaw: number, showArrow: boolean) => {
    const k = Math.max(0, Math.min(1, kRaw));
    arrowGroup.visible = showArrow;
    const zTip = halfLen * (1 - k * 0.055);
    const yTip = archBase + k * 0.10 - (recurve ? 0.055 : 0);
    tipTop.set(0, yTip, zTip);
    tipBot.set(0, yTip, -zTip);
    tipTopMesh.position.copy(tipTop);
    tipBotMesh.position.copy(tipBot);

    // At k = 0: nock lies EXACTLY on the straight chord between tipTop and tipBot!
    const pull = k * 0.46;
    nockPos.set(0, yTip + pull, 0);
    placeSegment(strTop, tipTop, nockPos);
    placeSegment(strBot, tipBot, nockPos);
    arrowGroup.position.copy(nockPos);

    // Rebuild flexed stave only when draw changes visibly
    if (Math.abs(k - curDraw) > 0.08) {
      curDraw = k;
      staveMesh.geometry.dispose();
      staveMesh.geometry = buildStaveGeo(k);
    }
  };
  setDraw(0, false);

  return {
    mesh: root,
    bow: {
      root,
      setDraw,
      getNockWorldPos(out: THREE.Vector3): THREE.Vector3 {
        root.updateWorldMatrix(true, false);
        return out.copy(nockPos).applyMatrix4(root.matrixWorld);
      },
    },
  };
}

// ─── Knight Foix Heater Shield (Left Forearm) & Left-Hip Scabbard ────────

export function buildKnightShield(): THREE.Group {
  const g = new THREE.Group();
  const rimMat = mat(0xb4bcc6, 0.28, 0.85);
  const redMat = mat(0xa61c24, 0.62, 0.12);
  const goldMat = mat(0xdca228, 0.36, 0.68);
  const backMat = mat(0x3b2a1c, 0.85, 0.08);

  // Tapered medieval heater shield profile
  const shape = new THREE.Shape();
  shape.moveTo(-0.22, 0.28);
  shape.lineTo(0.22, 0.28);
  shape.lineTo(0.21, 0.02);
  shape.quadraticCurveTo(0.16, -0.22, 0, -0.34);
  shape.quadraticCurveTo(-0.16, -0.22, -0.21, 0.02);
  shape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.024, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2 });
  bodyGeo.center();
  addPart(g, bodyGeo, redMat, [0, 0, 0]);
  // Gold cross & central iron boss on outer face (+Z in shield frame)
  addPart(g, new THREE.BoxGeometry(0.065, 0.54, 0.012), goldMat, [0, 0.01, 0.022]);
  addPart(g, new THREE.BoxGeometry(0.38, 0.065, 0.012), goldMat, [0, 0.08, 0.022]);
  addPart(g, new THREE.SphereGeometry(0.065, 10, 8), rimMat, [0, 0.08, 0.032], [0, 0, 0], [1, 1, 0.55]);
  // Leather arm strap on back
  addPart(g, new THREE.BoxGeometry(0.22, 0.045, 0.035), backMat, [0, 0.04, -0.022]);

  // Orient shield cleanly on outer face of left forearm (+X outward standoff so 0% torso clipping!)
  g.rotation.set(0, Math.PI / 2, 0);
  g.position.set(0.105, -0.11, 0.03);
  return g;
}

export function buildHipScabbard(): THREE.Group {
  const g = new THREE.Group();
  const leather = mat(0x452817, 0.82, 0.08);
  const brass = mat(0xc89a38, 0.34, 0.78);
  addPart(g, new THREE.BoxGeometry(0.046, 0.024, 0.72), leather, [0, 0, -0.34]);
  addPart(g, new THREE.BoxGeometry(0.052, 0.028, 0.055), brass, [0, 0, -0.01]);
  addPart(g, new THREE.ConeGeometry(0.028, 0.08, 4), brass, [0, 0, -0.73], [-Math.PI / 2, Math.PI / 4, 0]);
  // Mounted on LEFT hip (+X) angled smoothly backward, completely clear of right sword arm & left shield!
  g.position.set(0.168, -0.03, -0.02);
  g.rotation.set(-0.52, -0.18, 0.16);
  return g;
}

export function buildBackQuiver(): THREE.Group {
  const g = new THREE.Group();
  const leather = mat(0x52311b, 0.82, 0.08);
  const brass = mat(0xc89a38, 0.35, 0.75);
  const shaft = mat(0x9a6d3c, 0.78, 0.05);
  const fletch = mat(0xd8cfc0, 0.85, 0.02);
  addPart(g, new THREE.CylinderGeometry(0.056, 0.042, 0.46, 8), leather, [0, 0, 0]);
  addPart(g, new THREE.TorusGeometry(0.058, 0.010, 6, 12), brass, [0, 0.21, 0], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    addPart(g, new THREE.CylinderGeometry(0.005, 0.005, 0.20, 5), shaft, [Math.cos(a) * 0.02, 0.28, Math.sin(a) * 0.02]);
    addPart(g, new THREE.BoxGeometry(0.024, 0.06, 0.004), fletch, [Math.cos(a) * 0.02, 0.36, Math.sin(a) * 0.02], [0, a, 0]);
  }
  // Seated cleanly high behind right shoulder blade, clear of cape mantle
  g.position.set(-0.11, 0.08, -0.165);
  g.rotation.set(0.12, 0.0, 0.36);
  return g;
}

// ─── Custom Medieval Helmets, Masks, Boss Antlers & Gargoyle Wings ───────

export function buildCustomHeadgear(style: string): THREE.Group {
  const g = new THREE.Group();
  if (style === 'knight_helm' || style === 'sentinel_helm') {
    const steel = mat(0xb8c2cc, 0.24, 0.86);
    const dark = mat(0x1b1e24, 0.9, 0.1);
    const gold = mat(0xd9a226, 0.28, 0.82);
    const plume = mat(0xb91c1c, 0.8, 0.05);
    // Dome + visor chin guard (sits cleanly over jawline so zero chin/beard peeks below visor)
    addPart(g, new THREE.SphereGeometry(0.134, 14, 12), steel, [0, 0.128, 0.01], [0, 0, 0], [0.95, 1.08, 1.05]);
    addPart(g, new THREE.CylinderGeometry(0.120, 0.112, 0.165, 12), steel, [0, 0.052, 0.015]);
    // Pointed knight visor snout + dark eye slit
    addPart(g, new THREE.ConeGeometry(0.098, 0.125, 6), steel, [0, 0.092, 0.116], [Math.PI / 2, 0, 0], [1.0, 1.0, 0.90]);
    addPart(g, new THREE.BoxGeometry(0.132, 0.016, 0.04), dark, [0, 0.124, 0.134]);
    // Crest comb (extra gilded crest for Castellan Sentinel Plate!)
    addPart(g, new THREE.BoxGeometry(0.022, 0.055, 0.18), style === 'sentinel_helm' ? gold : steel, [0, 0.252, -0.01]);
    if (style === 'sentinel_helm') {
      addPart(g, new THREE.ConeGeometry(0.032, 0.16, 6), plume, [0, 0.285, -0.06], [-0.85, 0, 0]);
    }
  } else if (style === 'kettle_helm') {
    const iron = mat(0x6d747d, 0.42, 0.74);
    addPart(g, new THREE.SphereGeometry(0.128, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), iron, [0, 0.16, 0.0]);
    addPart(g, new THREE.CylinderGeometry(0.19, 0.21, 0.022, 14), iron, [0, 0.165, 0.0]);
  } else if (style === 'warlock_mask') {
    const silver = mat(0xd0d6de, 0.22, 0.88);
    const iron = mat(0x2d2b35, 0.38, 0.78);
    const glow = mat(0xc084fc, 0.2, 0.2, 0xa855f7, 2.0);
    addPart(g, new THREE.SphereGeometry(0.112, 10, 10, -Math.PI * 0.45, Math.PI * 0.9, 0.2, Math.PI * 0.7), silver, [0, 0.125, 0.03]);
    addPart(g, new THREE.SphereGeometry(0.016, 6, 6), glow, [0.038, 0.145, 0.132]);
    addPart(g, new THREE.SphereGeometry(0.016, 6, 6), glow, [-0.038, 0.145, 0.132]);
    // Iron antlered ritual crown
    addPart(g, new THREE.TorusGeometry(0.115, 0.014, 6, 14), iron, [0, 0.22, 0.0], [Math.PI / 2, 0, 0]);
    for (const s of [-1, 1]) {
      addPart(g, new THREE.CylinderGeometry(0.008, 0.016, 0.24, 6), iron, [s * 0.11, 0.32, -0.01], [0, 0, -s * 0.36]);
      addPart(g, new THREE.CylinderGeometry(0.006, 0.011, 0.14, 5), iron, [s * 0.17, 0.38, 0.02], [0.25, 0, -s * 0.75]);
    }
  } else if (style === 'witch_antlers') {
    const bone = mat(0xd6ccb8, 0.72, 0.05);
    const dark = mat(0x2f252b, 0.85, 0.05);
    addPart(g, new THREE.TorusGeometry(0.112, 0.018, 6, 12), dark, [0, 0.21, 0], [Math.PI / 2, 0, 0]);
    for (const s of [-1, 1]) {
      addPart(g, new THREE.CylinderGeometry(0.007, 0.015, 0.22, 6), bone, [s * 0.10, 0.30, 0], [-0.12, 0, -s * 0.42]);
      addPart(g, new THREE.CylinderGeometry(0.005, 0.010, 0.12, 5), bone, [s * 0.16, 0.35, 0.03], [0.2, 0, -s * 0.82]);
    }
  } else if (style === 'stag_skull_boss') {
    const bone = mat(0xe3d8c4, 0.68, 0.06);
    const darkWood = mat(0x3c2c20, 0.88, 0.04);
    const ember = mat(0xff8c24, 0.2, 0.1, 0xff6b1a, 2.2);
    // Bleached stag skull cranium & snout
    addPart(g, new THREE.SphereGeometry(0.145, 10, 8), bone, [0, 0.15, 0.02], [0, 0, 0], [0.9, 1.0, 1.25]);
    addPart(g, new THREE.ConeGeometry(0.088, 0.22, 6), bone, [0, 0.07, 0.18], [Math.PI * 0.56, 0, 0]);
    // Glowing hollow eye sockets
    addPart(g, new THREE.SphereGeometry(0.026, 6, 6), ember, [0.062, 0.15, 0.13]);
    addPart(g, new THREE.SphereGeometry(0.026, 6, 6), ember, [-0.062, 0.15, 0.13]);
    // Towering branched stag antlers
    for (const s of [-1, 1]) {
      addPart(g, new THREE.CylinderGeometry(0.012, 0.026, 0.54, 7), darkWood, [s * 0.16, 0.42, -0.03], [-0.18, 0, -s * 0.42]);
      addPart(g, new THREE.CylinderGeometry(0.008, 0.016, 0.30, 6), darkWood, [s * 0.31, 0.55, 0.03], [0.35, 0, -s * 0.85]);
      addPart(g, new THREE.CylinderGeometry(0.007, 0.014, 0.26, 6), darkWood, [s * 0.26, 0.68, -0.08], [-0.25, 0, -s * 0.28]);
    }
  } else if (style === 'inquisitor_hat') {
    const cloth = mat(0x231d26, 0.85, 0.04);
    const gold = mat(0xd4a442, 0.35, 0.72);
    addPart(g, new THREE.CylinderGeometry(0.22, 0.23, 0.018, 16), cloth, [0, 0.21, 0]);
    addPart(g, new THREE.CylinderGeometry(0.105, 0.125, 0.12, 12), cloth, [0, 0.27, 0]);
    addPart(g, new THREE.TorusGeometry(0.116, 0.010, 6, 16), gold, [0, 0.225, 0], [Math.PI / 2, 0, 0]);
  }
  return g;
}

// ─── Crossbow, Enemy Weapons & NPC Occupation Props ──────────────────────

function buildCrossbowMesh(): THREE.Group {
  const root = new THREE.Group();
  const g = new THREE.Group();
  const wood = mat(0x5c3a20, 0.80, 0.06);
  const iron = mat(0x6e7580, 0.35, 0.80);
  const str = mat(0xe5decb, 0.75, 0.02);
  // Build stock along +Z then rotate +90° around X so stock points cleanly along -Y (forward when forearm raised!)
  addPart(g, new THREE.BoxGeometry(0.044, 0.052, 0.66), wood, [0, 0.01, 0.22]);
  addPart(g, new THREE.BoxGeometry(0.68, 0.024, 0.032), iron, [0, 0.025, 0.48]);
  // Taut crossbow string
  addPart(g, new THREE.CylinderGeometry(0.004, 0.004, 0.68, 5), str, [0, 0.032, 0.34], [0, 0, Math.PI / 2]);
  // Loaded bolt on rail
  addPart(g, new THREE.CylinderGeometry(0.006, 0.006, 0.36, 5), wood, [0, 0.042, 0.44], [Math.PI / 2, 0, 0]);
  g.rotation.set(Math.PI / 2, 0, 0);
  g.position.set(0, -0.04, 0.02);
  root.add(g);
  return root;
}

function buildHalberdMesh(): THREE.Group {
  const g = new THREE.Group();
  const wood = mat(0x5c3e24, 0.82, 0.06);
  const steel = mat(0xbec6cf, 0.26, 0.85);
  addPart(g, new THREE.CylinderGeometry(0.019, 0.022, 1.85, 8), wood, [0, 0, 0.15], [Math.PI / 2, 0, 0]);
  addPart(g, new THREE.ConeGeometry(0.032, 0.24, 4), steel, [0, 0, 1.18], [Math.PI / 2, Math.PI / 4, 0]);
  addPart(g, new THREE.BoxGeometry(0.18, 0.014, 0.20), steel, [0.09, 0, 0.96]);
  addPart(g, new THREE.ConeGeometry(0.022, 0.12, 4), steel, [-0.07, 0, 0.98], [0, 0, Math.PI / 2]);
  return g;
}

function buildPickaxeMesh(): THREE.Group {
  const g = new THREE.Group();
  const wood = mat(0x5a3e28, 0.86, 0.04);
  const iron = mat(0x636870, 0.48, 0.72);
  addPart(g, new THREE.CylinderGeometry(0.018, 0.022, 0.92, 7), wood, [0, 0, 0.26], [Math.PI / 2, 0, 0]);
  addPart(g, new THREE.BoxGeometry(0.46, 0.042, 0.048), iron, [0, 0, 0.68]);
  addPart(g, new THREE.ConeGeometry(0.025, 0.16, 4), iron, [0.27, 0, 0.65], [0, 0, -Math.PI * 0.44]);
  addPart(g, new THREE.ConeGeometry(0.025, 0.16, 4), iron, [-0.27, 0, 0.65], [0, 0, Math.PI * 0.44]);
  return g;
}

function buildTorchMesh(): THREE.Group {
  const g = new THREE.Group();
  const wood = mat(0x4f3520, 0.88, 0.04);
  const flame = mat(0xff8c1a, 0.2, 0.0, 0xff5a00, 2.2);
  addPart(g, new THREE.CylinderGeometry(0.022, 0.017, 0.62, 7), wood, [0, 0, 0.18], [Math.PI / 2, 0, 0]);
  addPart(g, new THREE.OctahedronGeometry(0.085, 1), flame, [0, 0, 0.52], [0, 0, 0], [0.85, 0.85, 1.4]);
  return g;
}

function buildNpcPropMesh(propId: string): THREE.Group {
  const g = new THREE.Group();
  const wood = mat(0x6c4829, 0.84, 0.05);
  const iron = mat(0x5d646e, 0.36, 0.82);
  const brass = mat(0xd2a442, 0.35, 0.75);
  if (propId === 'npc_crook') {
    addPart(g, new THREE.CylinderGeometry(0.018, 0.021, 1.65, 7), wood, [0, 0, 0.14], [Math.PI / 2, 0, 0]);
    addPart(g, new THREE.TorusGeometry(0.10, 0.018, 6, 12, Math.PI * 1.25), wood, [0.07, 0, 0.96], [Math.PI / 2, 0, 0]);
  } else if (propId === 'npc_hammer') {
    addPart(g, new THREE.CylinderGeometry(0.018, 0.020, 0.54, 7), wood, [0, 0, 0.14], [Math.PI / 2, 0, 0]);
    addPart(g, new THREE.BoxGeometry(0.18, 0.09, 0.10), iron, [0, 0, 0.40]);
  } else if (propId === 'npc_lute') {
    const lute = new THREE.Group();
    addPart(lute, new THREE.SphereGeometry(0.14, 10, 8), wood, [0, 0, 0.02], [0, 0, 0], [0.95, 0.55, 1.25]);
    addPart(lute, new THREE.CylinderGeometry(0.024, 0.030, 0.38, 7), wood, [0, 0, 0.30], [Math.PI / 2, 0, 0]);
    addPart(lute, new THREE.CircleGeometry(0.044, 10), mat(0x2a1c12, 0.9, 0), [0, 0.078, 0.02], [-Math.PI / 2, 0, 0]);
    // Cradled diagonally across the troubadour's chest (neck pointing toward left fretting hand!)
    lute.rotation.set(0.35, 1.15, 0.42);
    lute.position.set(0.10, -0.02, 0.06);
    g.add(lute);
  } else if (propId === 'npc_tankard') {
    addPart(g, new THREE.CylinderGeometry(0.068, 0.076, 0.17, 10), wood, [0, 0.02, 0.08]);
    addPart(g, new THREE.TorusGeometry(0.074, 0.008, 6, 12), brass, [0, 0.08, 0.08], [Math.PI / 2, 0, 0]);
    addPart(g, new THREE.TorusGeometry(0.078, 0.008, 6, 12), brass, [0, -0.04, 0.08], [Math.PI / 2, 0, 0]);
  } else if (propId === 'npc_basket') {
    addPart(g, new THREE.CylinderGeometry(0.14, 0.10, 0.18, 10), mat(0x9a7846, 0.88, 0.02), [0, -0.10, 0.08]);
    addPart(g, new THREE.SphereGeometry(0.11, 8, 6), mat(0x4c7c3a, 0.85, 0.02), [0, -0.01, 0.08], [0, 0, 0], [1, 0.5, 1]);
  } else if (propId === 'npc_tome') {
    const tome = new THREE.Group();
    addPart(tome, new THREE.BoxGeometry(0.20, 0.05, 0.26), mat(0x5a1d1b, 0.82, 0.06), [0, 0, 0]);
    addPart(tome, new THREE.BoxGeometry(0.17, 0.042, 0.23), mat(0xe8dec6, 0.9, 0.02), [0.012, 0, 0]);
    addPart(tome, new THREE.BoxGeometry(0.024, 0.056, 0.04), brass, [0.095, 0, 0]);
    // Cradled neatly upright against palm & forearm
    tome.rotation.set(-0.55, 0.15, 0.85);
    tome.position.set(0.04, -0.06, 0.05);
    g.add(tome);
  } else if (propId === 'boss_crook') {
    addPart(g, new THREE.CylinderGeometry(0.030, 0.036, 2.35, 8), iron, [0, 0, 0.22], [Math.PI / 2, 0, 0]);
    addPart(g, new THREE.TorusGeometry(0.17, 0.028, 6, 14, Math.PI * 1.35), iron, [0.11, 0, 1.38], [Math.PI / 2, 0, 0]);
    addPart(g, new THREE.OctahedronGeometry(0.09, 0), mat(0xff8c24, 0.2, 0.1, 0xff5a1a, 2.0), [0.11, 0, 1.38]);
  }
  return g;
}

// ─── Unified Weapon Factory ──────────────────────────────────────────────

export function buildWeaponById(weaponId: string, temperLevel = 0): BuiltWeapon {
  let res: BuiltWeapon;

  switch (weaponId) {
    case 'wpn_foix_broadsword':
      res = {
        mesh: buildSwordMesh({ bladeLen: 0.90, bladeW: 0.056, bladeHex: 0xd0d7e0, guardHex: 0xd4a442, gripHex: 0x52261c }),
        hand: 'rHand',
        carry: 'one',
        hidesShield: false,
      };
      break;
    case 'wpn_tempered_halberd':
      res = {
        mesh: buildSwordMesh({ bladeLen: 1.02, bladeW: 0.062, bladeHex: 0xdbe2ea, guardHex: 0xb8862b, gripHex: 0x3b1f18 }),
        hand: 'rHand',
        carry: 'one',
        hidesShield: false,
      };
      break;
    case 'wpn_silver_blade':
      res = {
        mesh: buildSwordMesh({ bladeLen: 0.96, bladeW: 0.058, bladeHex: 0xe6f3ff, guardHex: 0x94a3b8, gripHex: 0x262f40, emissive: 0x38bdf8, emissiveInt: 0.24 }),
        hand: 'rHand',
        carry: 'one',
        hidesShield: false,
      };
      break;
    case 'wpn_cathar_greatsword':
      res = {
        mesh: buildSwordMesh({ bladeLen: 1.24, bladeW: 0.074, bladeHex: 0xf4e8d2, guardHex: 0xe5a428, gripHex: 0x5a1e18, emissive: 0xff7a1a, emissiveInt: 0.45 }),
        hand: 'rHand',
        carry: 'long',
        hidesShield: true,
      };
      break;
    case 'wpn_lantern_staff': {
      const built = buildLanternStaffMesh(false);
      res = { mesh: built.mesh, hand: 'rHand', carry: 'staff', hidesShield: true, pendulum: built.pendulum };
      break;
    }
    case 'wpn_ley_crystal_rod': {
      const built = buildLanternStaffMesh(true);
      res = { mesh: built.mesh, hand: 'rHand', carry: 'staff', hidesShield: true, pendulum: built.pendulum };
      break;
    }
    case 'wpn_yew_longbow': {
      const built = buildArticulatedBow(false);
      res = { mesh: built.mesh, hand: 'lHand', carry: 'bow', hidesShield: true, bow: built.bow };
      break;
    }
    case 'wpn_recurve_horn_bow': {
      const built = buildArticulatedBow(true);
      res = { mesh: built.mesh, hand: 'lHand', carry: 'bow', hidesShield: true, bow: built.bow };
      break;
    }
    case 'wpn_sun_monstrance':
      res = {
        mesh: buildMonstranceMesh(0xdca834, 0xffe48a),
        hand: 'rHand',
        carry: 'staff',
        hidesShield: false,
      };
      break;
    case 'wpn_abbey_censer_flail': {
      const built = buildPendulumCenserMesh(0xc99636, 0xffaa33);
      res = { mesh: built.mesh, hand: 'rHand', carry: 'censer', hidesShield: false, pendulum: built.pendulum };
      break;
    }
    case 'wpn_penitent_censer': {
      const built = buildPendulumCenserMesh(0xd4a442, 0xff7722);
      res = { mesh: built.mesh, hand: 'rHand', carry: 'censer', hidesShield: true, pendulum: built.pendulum };
      break;
    }
    case 'wpn_twin_dirks':
      res = {
        mesh: buildDirkMesh(0x7d8590, 0x453a30),
        offhandMesh: buildDirkMesh(0x7d8590, 0x453a30),
        hand: 'rHand',
        carry: 'dual',
        hidesShield: true,
      };
      break;
    case 'wpn_nightshade_stiletto':
      res = {
        mesh: buildDirkMesh(0x3a4052, 0x7c3aed, 0x6d28d9),
        offhandMesh: buildDirkMesh(0x3a4052, 0x7c3aed, 0x6d28d9),
        hand: 'rHand',
        carry: 'dual',
        hidesShield: true,
      };
      break;
    case 'enemy_crossbow':
      res = { mesh: buildCrossbowMesh(), hand: 'rHand', carry: 'crossbow', hidesShield: true };
      break;
    case 'enemy_halberd':
    case 'npc_halberd':
      res = { mesh: buildHalberdMesh(), hand: 'rHand', carry: 'long', hidesShield: true };
      break;
    case 'enemy_pickaxe':
      res = { mesh: buildPickaxeMesh(), hand: 'rHand', carry: 'one', hidesShield: true };
      break;
    case 'enemy_torch':
      res = { mesh: buildTorchMesh(), hand: 'rHand', carry: 'one', hidesShield: true };
      break;
    case 'enemy_warlock_staff': {
      const built = buildLanternStaffMesh(true);
      res = { mesh: built.mesh, hand: 'rHand', carry: 'staff', hidesShield: true, pendulum: built.pendulum };
      break;
    }
    case 'enemy_bell_flail': {
      const built = buildPendulumCenserMesh(0x8a7954, 0xa855f7);
      res = { mesh: built.mesh, hand: 'rHand', carry: 'censer', hidesShield: true, pendulum: built.pendulum };
      break;
    }
    case 'npc_crook':
    case 'npc_hammer':
    case 'npc_lute':
    case 'npc_tankard':
    case 'npc_basket':
    case 'npc_tome':
    case 'boss_crook':
      res = {
        mesh: buildNpcPropMesh(weaponId),
        hand: 'rHand',
        carry: weaponId === 'npc_crook' || weaponId === 'boss_crook' ? 'staff' : 'one',
        hidesShield: true,
      };
      break;
    default:
      res = {
        mesh: buildSwordMesh({ bladeLen: 0.82, bladeW: 0.052, bladeHex: 0x9aa2ad, guardHex: 0x6b5b4a, gripHex: 0x3b281c }),
        hand: 'rHand',
        carry: 'one',
        hidesShield: false,
      };
      break;
  }

  applyTemperSheen(res.mesh, temperLevel);
  if (res.offhandMesh) applyTemperSheen(res.offhandMesh, temperLevel);
  return res;
}

export function buildRelicMesh(relicId: string): THREE.Group {
  const g = new THREE.Group();
  const gold = mat(0xdca438, 0.28, 0.80);
  const glowHex =
    relicId === 'rel_locket_drowned'
      ? 0x38bdf8
      : relicId === 'rel_hearth_crown'
      ? 0xff7a1a
      : relicId === 'rel_corvin_astrolabe'
      ? 0xc084fc
      : 0xfbbf24;
  const glow = mat(glowHex, 0.22, 0.2, glowHex, 1.4);
  addPart(g, new THREE.TorusGeometry(0.055, 0.011, 6, 12), gold);
  addPart(g, new THREE.OctahedronGeometry(0.042, 0), glow);
  g.position.set(-0.155, -0.02, 0.05);
  return g;
}
