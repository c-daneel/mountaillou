import bpy
import json
import os
import math

MODELS_DIR = r"D:\Montaillou\models"
OUT_TS = r"D:\Montaillou\src\world\footprints.ts"

# Non-blocking ground micro-foliage ONLY
NON_BLOCKING = {
    "foliage_sunlit_meadow_wildflowers",
    "foliage_lavender_herb_patch",
    "foliage_woodland_fern_moss_cluster",
    "foliage_river_reeds_lilies",
    "kit_wheat_field_patch",
    "kit_stepping_stone_ford",
    "dng_crypt_ritual_floor_dais",
}

TREE_ASSETS = {
    "terrain_oak_wheat",
    "terrain_pine_cluster",
    "terrain_autumn_birch",
    "kit_weeping_willow_tree",
}

CIRCLE_ASSETS = {
    "terrain_stone_well",
    "prop_town_fountain_plaza",
    "terrain_hearth_stone",
    "dng_crypt_chained_pillar",
    "foliage_berry_hawthorn_bush",
    "foliage_wild_rose_thicket",
    "kit_blight_briar_patch",
    "prop_wildflower_bush_cluster",
}

GATE_ARCH_ASSETS = {
    "terrain_city_gate",
    "kit_toll_gatehouse_arch",
    "terrain_cliff_arch",
    "kit_palisade_wall_gate",
}

STAIR_ASSETS = {
    "kit_stone_staircase_wide",
    "kit_city_wall_stairs",
    "dng_crypt_gallery_stairs",
}

files = sorted(f for f in os.listdir(MODELS_DIR) if f.endswith(".glb"))
specs = {}

for fname in files:
    asset = fname[:-4]
    if asset.startswith(("fantasy_", "enemy_", "npc_", "int_")):
        continue
    fpath = os.path.join(MODELS_DIR, fname)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        bpy.ops.import_scene.gltf(filepath=fpath)
    except Exception as e:
        print(f"WARN import failed {fname}: {e}")
        continue

    # Collect world-space vertices converted to Three.js Y-up:
    # Blender (x, y, z) -> glTF/Three (x, z, -y)
    all_pts = []
    body_pts = []
    trunk_pts = []
    for obj in bpy.context.scene.objects:
        if obj.type != 'MESH':
            continue
        mat = obj.matrix_world
        for v in obj.data.vertices:
            w = mat @ v.co
            tx, ty, tz = w.x, w.z, -w.y
            all_pts.append((tx, ty, tz))
            if 0.12 <= ty <= 1.95:
                body_pts.append((tx, ty, tz))
            if 0.08 <= ty <= 1.45:
                trunk_pts.append((tx, ty, tz))

    if not all_pts:
        continue

    ax0 = min(p[0] for p in all_pts); ax1 = max(p[0] for p in all_pts)
    ay0 = min(p[1] for p in all_pts); ay1 = max(p[1] for p in all_pts)
    az0 = min(p[2] for p in all_pts); az1 = max(p[2] for p in all_pts)

    use_pts = body_pts if len(body_pts) >= 8 else all_pts
    bx0 = min(p[0] for p in use_pts); bx1 = max(p[0] for p in use_pts)
    bz0 = min(p[2] for p in use_pts); bz1 = max(p[2] for p in use_pts)

    def r3(v): return round(float(v), 3)

    if asset in NON_BLOCKING:
        specs[asset] = {
            "kind": "none",
            "minY": r3(ay0),
            "maxY": r3(ay1),
        }
    elif asset == "terrain_stone_bridge":
        # Verified stone arch bridge: travel along local X [-2.22..+2.22], deck Z [-0.72..+0.72]
        # Parapet side walls at Z [-1.16..-0.70] and [+0.70..+1.16]
        # Measure actual arch crown height inside deck walkway (|z| < 0.65)
        deck_end_ys = [p[1] for p in all_pts if abs(p[2]) < 0.60 and abs(p[0]) > 1.85 and p[1] > 0.15]
        deck_mid_ys = [p[1] for p in all_pts if abs(p[2]) < 0.60 and abs(p[0]) < 0.35 and p[1] > 0.25]
        end_y = min(deck_end_ys) if deck_end_ys else 0.31
        # Use median-ish top surface for arch deck
        if deck_end_ys:
            deck_end_ys.sort()
            end_y = deck_end_ys[int(len(deck_end_ys) * 0.55)]
        if deck_mid_ys:
            deck_mid_ys.sort()
            mid_y = deck_mid_ys[int(len(deck_mid_ys) * 0.72)]
        else:
            mid_y = 0.68
        specs[asset] = {
            "kind": "compound",
            "minY": r3(ay0),
            "maxY": r3(ay1),
            "walkSurface": {
                "type": "arch_bridge",
                "x0": r3(ax0),
                "x1": r3(ax1),
                "z0": -0.72,
                "z1": 0.72,
                "endY": r3(end_y),
                "crownY": r3(max(end_y + 0.18, mid_y)),
            },
            "boxes": [
                {"x0": r3(ax0), "x1": r3(ax1), "z0": r3(az0), "z1": -0.70},
                {"x0": r3(ax0), "x1": r3(ax1), "z0": 0.70, "z1": r3(az1)},
            ],
        }
    elif asset in STAIR_ASSETS:
        # Determine exact stair ramp axis and rise direction (+Z vs -Z or +X vs -X) from vertex height gradient!
        cx = 0.5 * (ax0 + ax1)
        cz = 0.5 * (az0 + az1)
        # Measure center-strip max Y at each end along Z and X
        hx = 0.5 * (ax1 - ax0)
        hz = 0.5 * (az1 - az0)
        z_neg = [p[1] for p in all_pts if abs(p[0] - cx) < hx * 0.45 and p[2] < cz - hz * 0.55]
        z_pos = [p[1] for p in all_pts if abs(p[0] - cx) < hx * 0.45 and p[2] > cz + hz * 0.55]
        x_neg = [p[1] for p in all_pts if abs(p[2] - cz) < hz * 0.45 and p[0] < cx - hx * 0.55]
        x_pos = [p[1] for p in all_pts if abs(p[2] - cz) < hz * 0.45 and p[0] > cx + hx * 0.55]
        dz_rise = (max(z_pos) if z_pos else 0) - (max(z_neg) if z_neg else 0)
        dx_rise = (max(x_pos) if x_pos else 0) - (max(x_neg) if x_neg else 0)
        if abs(dz_rise) >= abs(dx_rise):
            axis = "z"
            low_end = az0 if dz_rise > 0 else az1
            high_end = az1 if dz_rise > 0 else az0
            y_low = max(0.0, min(max(z_neg) if z_neg else 0.0, max(z_pos) if z_pos else 0.0) - 0.15)
            # Clear step width inside balustrades
            clear_hx = max(0.58, hx * 0.58)
            specs[asset] = {
                "kind": "compound",
                "minY": r3(ay0),
                "maxY": r3(ay1),
                "walkSurface": {
                    "type": "stair_ramp",
                    "axis": axis,
                    "x0": r3(cx - clear_hx),
                    "x1": r3(cx + clear_hx),
                    "z0": r3(az0),
                    "z1": r3(az1),
                    "lowPos": r3(low_end),
                    "highPos": r3(high_end),
                    "yLow": 0.0,
                    "yHigh": r3(ay1),
                },
                "boxes": [
                    {"x0": r3(ax0), "x1": r3(cx - clear_hx), "z0": r3(az0), "z1": r3(az1)},
                    {"x0": r3(cx + clear_hx), "x1": r3(ax1), "z0": r3(az0), "z1": r3(az1)},
                ],
            }
        else:
            axis = "x"
            low_end = ax0 if dx_rise > 0 else ax1
            high_end = ax1 if dx_rise > 0 else ax0
            clear_hz = max(0.58, hz * 0.58)
            specs[asset] = {
                "kind": "compound",
                "minY": r3(ay0),
                "maxY": r3(ay1),
                "walkSurface": {
                    "type": "stair_ramp",
                    "axis": axis,
                    "x0": r3(ax0),
                    "x1": r3(ax1),
                    "z0": r3(cz - clear_hz),
                    "z1": r3(cz + clear_hz),
                    "lowPos": r3(low_end),
                    "highPos": r3(high_end),
                    "yLow": 0.0,
                    "yHigh": r3(ay1),
                },
                "boxes": [
                    {"x0": r3(ax0), "x1": r3(ax1), "z0": r3(az0), "z1": r3(cz - clear_hz)},
                    {"x0": r3(ax0), "x1": r3(ax1), "z0": r3(cz + clear_hz), "z1": r3(az1)},
                ],
            }
        print(f"STAIR {asset}: axis={axis} low={low_end:.2f}->high={high_end:.2f} yHigh={ay1:.2f} dz={dz_rise:.2f} dx={dx_rise:.2f}")
    elif asset == "prop_wooden_dock_pier":
        deck_ys = [p[1] for p in all_pts if p[1] > 0.05]
        deck_ys.sort()
        deck_y = deck_ys[int(len(deck_ys) * 0.65)] if deck_ys else 0.35
        specs[asset] = {
            "kind": "compound",
            "minY": r3(ay0),
            "maxY": r3(ay1),
            "walkSurface": {
                "type": "flat_deck",
                "x0": r3(ax0),
                "x1": r3(ax1),
                "z0": r3(az0),
                "z1": r3(az1),
                "deckY": r3(deck_y),
            },
            "boxes": [],
        }
    elif asset in GATE_ARCH_ASSETS:
        # Open central archway passage between Left & Right masonry piers
        span_x = ax1 - ax0
        span_z = az1 - az0
        if span_x >= span_z:
            cx = 0.5 * (ax0 + ax1)
            clear_half = max(0.85, span_x * 0.24)
            specs[asset] = {
                "kind": "compound",
                "minY": r3(ay0),
                "maxY": r3(ay1),
                "boxes": [
                    {"x0": r3(ax0), "x1": r3(cx - clear_half), "z0": r3(bz0), "z1": r3(bz1)},
                    {"x0": r3(cx + clear_half), "x1": r3(ax1), "z0": r3(bz0), "z1": r3(bz1)},
                ],
            }
        else:
            cz = 0.5 * (az0 + az1)
            clear_half = max(0.85, span_z * 0.24)
            specs[asset] = {
                "kind": "compound",
                "minY": r3(ay0),
                "maxY": r3(ay1),
                "boxes": [
                    {"x0": r3(bx0), "x1": r3(bx1), "z0": r3(az0), "z1": r3(cz - clear_half)},
                    {"x0": r3(bx0), "x1": r3(bx1), "z0": r3(cz + clear_half), "z1": r3(az1)},
                ],
            }
    elif asset.startswith("tree_") or asset in TREE_ASSETS:
        # Measure actual trunk + low-bough radius in human height band y in [0.08..1.45]
        pts = trunk_pts if len(trunk_pts) >= 6 else use_pts
        cx = 0.5 * (min(p[0] for p in pts) + max(p[0] for p in pts))
        cz = 0.5 * (min(p[2] for p in pts) + max(p[2] for p in pts))
        dists = sorted(math.hypot(p[0] - cx, p[2] - cz) for p in pts)
        # 85th percentile in body band captures low spruce/pine skirts cleanly without overhanging upper canopy
        p85 = dists[int(len(dists) * 0.85)] if dists else 0.60
        is_conifer = any(k in asset for k in ("spruce", "pine", "cypress", "larch"))
        rad = max(0.88 if is_conifer else 0.58, min(1.18, p85 * 0.92))
        specs[asset] = {
            "kind": "circle",
            "cx": r3(cx),
            "cz": r3(cz),
            "radius": r3(rad),
            "minY": r3(ay0),
            "maxY": r3(ay1),
        }
    elif asset in CIRCLE_ASSETS:
        cx = 0.5 * (bx0 + bx1)
        cz = 0.5 * (bz0 + bz1)
        rad = max(0.5 * (bx1 - bx0), 0.5 * (bz1 - bz0))
        if asset == "terrain_stone_well":
            rad = max(rad, 1.05)
        elif asset == "prop_town_fountain_plaza":
            rad = max(rad, 1.75)
        elif asset == "terrain_hearth_stone":
            rad = max(rad, 0.95)
        specs[asset] = {
            "kind": "circle",
            "cx": r3(cx),
            "cz": r3(cz),
            "radius": r3(rad),
            "minY": r3(ay0),
            "maxY": r3(ay1),
        }
    else:
        # Solid oriented bounding box measured in human body band
        specs[asset] = {
            "kind": "obb",
            "x0": r3(bx0),
            "x1": r3(bx1),
            "z0": r3(bz0),
            "z1": r3(bz1),
            "minY": r3(ay0),
            "maxY": r3(ay1),
        }

os.makedirs(os.path.dirname(OUT_TS), exist_ok=True)
ts = """// AUTO-GENERATED by scripts/extract_footprints.py from actual D:\\Montaillou\\models\\*.glb vertex geometry.
// Body-band (y in [0.12..1.95]) exact colliders & walkable surface profiles.

export interface LocalBox {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export type WalkSurfaceSpec =
  | {
      type: 'arch_bridge';
      x0: number;
      x1: number;
      z0: number;
      z1: number;
      endY: number;
      crownY: number;
    }
  | {
      type: 'stair_ramp';
      axis: 'x' | 'z';
      x0: number;
      x1: number;
      z0: number;
      z1: number;
      lowPos: number;
      highPos: number;
      yLow: number;
      yHigh: number;
    }
  | {
      type: 'flat_deck';
      x0: number;
      x1: number;
      z0: number;
      z1: number;
      deckY: number;
    };

export type AssetPhysicsSpec =
  | { kind: 'none'; minY: number; maxY: number }
  | { kind: 'circle'; cx: number; cz: number; radius: number; minY: number; maxY: number }
  | { kind: 'obb'; x0: number; x1: number; z0: number; z1: number; minY: number; maxY: number }
  | {
      kind: 'compound';
      minY: number;
      maxY: number;
      walkSurface?: WalkSurfaceSpec;
      boxes: LocalBox[];
    };

export const ASSET_FOOTPRINTS: Record<string, AssetPhysicsSpec> = """ + json.dumps(specs, indent=2) + """;

export function getAssetFootprint(asset: string): AssetPhysicsSpec | undefined {
  return ASSET_FOOTPRINTS[asset];
}
"""

with open(OUT_TS, "w", encoding="utf-8") as f:
    f.write(ts)

print(f"EXTRACTED_FOOTPRINTS_OK: {len(specs)} static world models -> {OUT_TS}")
