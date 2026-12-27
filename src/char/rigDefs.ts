// Neutral-pose 17-bone biped skeleton, 5x8 (40-bone) Verlet cape grid,
// region tint indices, procedural surface detail codes, and garment specs.

export type BoneTuple = [name: string, parent: number, offset: [number, number, number]];

export const BONES: BoneTuple[] = [
  ['root', -1, [0, 0, 0]],
  ['hips', 0, [0, 0.95, 0]],
  ['spine', 1, [0, 0.10, 0]],
  ['chest', 2, [0, 0.25, 0]],
  ['head', 3, [0, 0.30, 0]],
  ['lUA', 3, [0.21, 0.22, 0]],
  ['lFA', 5, [0, -0.29, 0]],
  ['lHand', 6, [0, -0.26, 0]],
  ['rUA', 3, [-0.21, 0.22, 0]],
  ['rFA', 8, [0, -0.29, 0]],
  ['rHand', 9, [0, -0.26, 0]],
  ['lTh', 1, [0.10, -0.04, 0]],
  ['lSh', 11, [0, -0.43, 0]],
  ['rTh', 1, [-0.10, -0.04, 0]],
  ['rSh', 13, [0, -0.43, 0]],
  ['lFoot', 12, [0, -0.395, 0]],
  ['rFoot', 14, [0, -0.395, 0]],
];

export const BI: Record<string, number> = {};
export const IX: Record<string, number> = {};
BONES.forEach((b, i) => {
  BI[b[0]] = i;
  IX[b[0]] = i * 3;
});

export const NB = BONES.length; // 17
export const PL = NB * 3 + 2;
export const HY = NB * 3;
export const HZ = NB * 3 + 1;

// 5x8 Verlet cloth cape bone grid (40 bones skinned onto the outfit mesh)
export const CAPE = { NC: 5, NR: 8 } as const;
export const CAPE_T = 0.007;

// Painted body & clothing tint region indices (matching uTint[23] in charAssets.ts)
export const REG = {
  skin: 0,
  hair: 1,
  body: 2,
  arms: 3,
  fore: 4,
  legs: 5,
  legs2: 6,
  feet: 7,
  leather: 8,
  metal: 9,
  brass: 10,
  lips: 11,
  stubble: 12,
  brow: 13,
  iris: 14,
  eyewhite: 15,
  hood: 16,
  cuff: 17,
  trim: 18,
  rope: 19,
  cloak: 20,
  cloak2: 21,
  cloak3: 22,
} as const;

export const DET = {
  cloth: 1,
  quilt: 2,
  mail: 3,
  leather: 4,
  plate: 5,
  brass: 6,
  rope: 7,
  rivets: 8,
  sole: 9,
} as const;

export const NECK = { y0: 1.6, zc: -0.01, ax: 0.095, az: 0.1, zb: 0.075, h: 0.1 } as const;

export const MALE_SHAPE = {
  sh: 0.194,
  shDrop: -0.022,
  trapLift: 0.018,
  neckW: 1.07,
  chestW: 1.24,
  ribW: 1.15,
  waistW: 1.04,
  hipW: 1.0,
  chestD: 1.09,
  waistD: 1.0,
  hipD: 1.0,
  pecFwd: 0.012,
  backPush: 0.008,
  deltX: 0.96,
  deltZ: 0.9,
  armX: 1.06,
  armZ: 1.08,
  foreScale: 1.04,
  thx: 0.1,
  thighScale: 1.08,
  calfScale: 1.08,
} as const;

export interface CloakSpec {
  hem: number;
  flare: number;
  wMul?: number;
  collar: 'band' | 'wrap' | 'cowl' | 'fur' | 'trim';
  clasp: 'iron' | 'brass';
  wrap?: boolean;
  trim?: boolean;
  det?: number;
}

export const CLOAKS: Record<string, CloakSpec> = {
  woolcloak: { hem: 0.44, flare: 0.14, collar: 'band', clasp: 'iron' },
  wrapcloak: { hem: 0.38, flare: 0.22, wMul: 1.12, collar: 'wrap', clasp: 'iron', wrap: true },
  oilcloak: { hem: 0.42, flare: 0.09, collar: 'band', clasp: 'iron', det: DET.leather },
  hoodedcloak: { hem: 0.28, flare: 0.20, collar: 'cowl', clasp: 'iron' },
  furcloak: { hem: 0.38, flare: 0.16, collar: 'fur', clasp: 'brass' },
  noblecloak: { hem: 0.26, flare: 0.22, collar: 'trim', clasp: 'brass', trim: true },
  silkcloak: { hem: 0.26, flare: 0.24, collar: 'trim', clasp: 'iron', trim: true },
};

export interface ArmorSpec {
  shirtT: number;
  cloakTorso: number;
  cloakNeck: number;
  skirt: [number, number, number] | null;
  pauldron: 0 | 1 | 2;
  collar: boolean;
  longSleeve: boolean;
}

export const ARMOR_SPEC: Record<string, ArmorSpec> = {
  shirt: { shirtT: 0.004, cloakTorso: 0, cloakNeck: 0, skirt: null, pauldron: 0, collar: false, longSleeve: false },
  ragtunic: { shirtT: 0.004, cloakTorso: 0, cloakNeck: 0, skirt: [0.78, 0.02, 0.012], pauldron: 0, collar: false, longSleeve: false },
  tunic: { shirtT: 0.004, cloakTorso: 0, cloakNeck: 0, skirt: [0.72, 0.03, 0.012], pauldron: 0, collar: false, longSleeve: false },
  robe: { shirtT: 0.005, cloakTorso: 0.004, cloakNeck: 0.004, skirt: [0.16, 0.11, 0.02], pauldron: 0, collar: true, longSleeve: true },
  jerkin: { shirtT: 0.01, cloakTorso: 0.01, cloakNeck: 0.004, skirt: [0.80, 0.03, 0.013], pauldron: 0, collar: true, longSleeve: false },
  chainshirt: { shirtT: 0.01, cloakTorso: 0.011, cloakNeck: 0.005, skirt: [0.74, 0.03, 0.013], pauldron: 0, collar: true, longSleeve: true },
  mail: { shirtT: 0.011, cloakTorso: 0.012, cloakNeck: 0.005, skirt: [0.62, 0.03, 0.014], pauldron: 0, collar: true, longSleeve: true },
  gambeson: { shirtT: 0.015, cloakTorso: 0.016, cloakNeck: 0.006, skirt: [0.60, 0.03, 0.017], pauldron: 0, collar: true, longSleeve: true },
  brigandine: { shirtT: 0.018, cloakTorso: 0.018, cloakNeck: 0.004, skirt: [0.66, 0.03, 0.018], pauldron: 1, collar: false, longSleeve: true },
  lightplate: { shirtT: 0.018, cloakTorso: 0.018, cloakNeck: 0.005, skirt: [0.72, 0.03, 0.018], pauldron: 1, collar: true, longSleeve: true },
  heavyplate: { shirtT: 0.022, cloakTorso: 0.023, cloakNeck: 0.007, skirt: [0.64, 0.035, 0.022], pauldron: 2, collar: true, longSleeve: true },
};

const NO_ARMOR: ArmorSpec = {
  shirtT: 0.004,
  cloakTorso: 0,
  cloakNeck: 0,
  skirt: null,
  pauldron: 0,
  collar: false,
  longSleeve: false,
};

export function armorSpec(t?: string): ArmorSpec {
  return (t && ARMOR_SPEC[t]) || NO_ARMOR;
}

export const HAT_PART: Record<string, [string, number]> = {
  coif: ['coif', DET.cloth],
  hood: ['hood', DET.cloth],
  leathercap: ['cap', DET.leather],
  straw: ['straw', DET.rope],
  beret: ['beret', DET.cloth],
  wimple: ['wimple', DET.cloth],
};
