"""
MONTAILLOU TABLETOP RPG — Kit Batch 2: Valfoix & Switchback Fortification/Market Kit (Blender 5.2.1)

Builds, exports (.glb + mobile WebGL2 .json), and renders 4-angle studio QA sheets for:
  1. kit_toll_gatehouse_arch — Road-spanning Switchback Stone Toll Gatehouse (5.2u X x 2.4u Y x 3.8u Z)
  2. kit_city_wall_catwalk   — Seamless Interlocking Valfoix Curtain Wall + Oak Rampart Catwalk (4.2u EXACT X x 1.55u Y x 3.3u Z)
  3. kit_city_wall_stairs    — Interlocking Valfoix Curtain Wall + Interior Stone Access Staircase (4.2u X x 2.4u Y x 3.3u Z)
  4. kit_market_stall_green  — Valfoix Vibrant Green-and-Cream Striped Produce Stall (2.2u X x 1.5u Y x 2.3u Z)
  5. kit_market_stall_blue   — Valfoix Vibrant Blue-and-Cream Striped Draper/Spice/Pottery Stall (2.2u X x 1.5u Y x 2.3u Z)

Matches approved concept artworks:
  - concept_v2_02a_switchback (warm limestone masonry, red terracotta pantile roofs, red-and-white toll drop-bar)
  - concept_v2_05a_valfoix    (coursed Valfoix limestone walls, timber rampart catwalk, vibrant striped market stalls)

Scale: 1.0 Blender unit = 1 tactical tile. Front faces -Y; grounded cleanly at Z = 0.
Supports CLI filtering via `-- <id_or_alias>`.
"""

import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Matrix, Vector

BLENDER_DIR = os.path.dirname(os.path.abspath(__file__))
if BLENDER_DIR not in sys.path:
    sys.path.insert(0, BLENDER_DIR)

from fantasy_shared import (
    clear_scene,
    export_and_verify_terrain,
    loft_tube,
    make_bmesh_obj,
    make_pbr_mat,
    rot_deg,
)
from terrain_buildings import (
    add_corner_quoins,
    add_medieval_window,
    add_rustic_wall_stones,
    add_wooden_barrel,
    bm_add_beam_between,
    bm_add_chamfer_box,
    bm_add_cyl_between,
    bm_add_gable_tri,
)
from terrain_valfoix_life import (
    add_burlap_sack,
    add_cobble_pad,
    add_terracotta_amphora,
    bm_add_icosphere,
)


# ---------------------------------------------------------------------------
# Shared Architectural & Kit BMesh Helpers (Zero Booleans, Zero Z-Fighting)
# ---------------------------------------------------------------------------

def bm_add_plain_box(bm, center, size, rot_mat3=None):
    """Fast 12-tri oriented box (no bevel) for dense small details like pantiles & slats."""
    bm_add_chamfer_box(bm, center, size, rot_mat3=rot_mat3, bevel=0.0, segs=1)


def bm_add_elliptical_arch_wall(
    bm,
    x_min,
    x_max,
    y_min,
    y_max,
    z_bot,
    z_top,
    arch_cx,
    arch_half_w,
    arch_rise,
    arch_spring_z,
    arch_segs=20,
):
    """
    Create a clean watertight masonry wall along X pierced by an open elliptical/semicircular arch.
    Produces left/right solid piers plus a smooth quad-strip spandrel and barrel-vault soffit.
    """
    rx = arch_half_w
    rz = arch_rise

    def add_pier(xa, xb):
        if xb - xa < 1e-4:
            return
        bm_add_chamfer_box(
            bm,
            Vector((0.5 * (xa + xb), 0.5 * (y_min + y_max), 0.5 * (z_bot + z_top))),
            (xb - xa, y_max - y_min, z_top - z_bot),
            bevel=0.0,
        )

    add_pier(x_min, arch_cx - rx)
    add_pier(arch_cx + rx, x_max)

    f_in, f_out, b_in, b_out = [], [], [], []
    for i in range(arch_segs + 1):
        ang = math.pi * (i / float(arch_segs))  # 0 (right) -> pi (left)
        ax = arch_cx + math.cos(ang) * rx
        az = arch_spring_z + math.sin(ang) * rz
        f_in.append(bm.verts.new(Vector((ax, y_min, az))))
        f_out.append(bm.verts.new(Vector((ax, y_min, z_top))))
        b_in.append(bm.verts.new(Vector((ax, y_max, az))))
        b_out.append(bm.verts.new(Vector((ax, y_max, z_top))))

    for i in range(arch_segs):
        bm.faces.new((f_in[i], f_out[i], f_out[i + 1], f_in[i + 1]))
        bm.faces.new((b_in[i + 1], b_out[i + 1], b_out[i], b_in[i]))
        bm.faces.new((f_in[i], f_in[i + 1], b_in[i + 1], b_in[i]))
        bm.faces.new((f_out[i + 1], f_out[i], b_out[i], b_out[i + 1]))

    bm.faces.new((f_in[0], b_in[0], b_out[0], f_out[0]))
    bm.faces.new((f_out[-1], b_out[-1], b_in[-1], f_in[-1]))


def add_elliptical_voussoirs(
    bm_quoin,
    bm_stone_d,
    arch_cx,
    wall_y,
    arch_half_w,
    arch_rise,
    arch_spring_z,
    count=15,
    normal_y=-1.0,
    depth=0.085,
    radial_h=0.20,
    z_jamb_bot=0.14,
):
    """Sculpt radiating limestone voussoir wedges + proud keystone & jamb quoins around an elliptical arch."""
    vy_pos = wall_y + normal_y * (depth * 0.32)
    # Alternating dressed stone jamb blocks below spring line
    n_jamb = max(2, int((arch_spring_z - z_jamb_bot) / 0.26))
    j_step = (arch_spring_z - z_jamb_bot) / float(n_jamb)
    for sx in (-1.0, 1.0):
        for ji in range(n_jamb):
            jz = z_jamb_bot + (ji + 0.5) * j_step
            bm_add_chamfer_box(
                bm_quoin if (ji % 2 == 0) else bm_stone_d,
                Vector((arch_cx + sx * (arch_half_w + 0.095), vy_pos, jz)),
                (0.20, depth, j_step * 0.88),
                bevel=0.012,
            )

    # Radiating voussoirs tangent to ellipse
    for vi in range(count):
        ang = math.pi * ((vi + 0.5) / float(count))
        is_key = (vi == count // 2)
        px = arch_cx + math.cos(ang) * arch_half_w
        pz = arch_spring_z + math.sin(ang) * arch_rise
        # Outward normal of ellipse: (cos(ang)/rx, sin(ang)/rz)
        nx = math.cos(ang) / max(1e-4, arch_half_w)
        nz = math.sin(ang) / max(1e-4, arch_rise)
        nlen = math.hypot(nx, nz)
        nx /= nlen
        nz /= nlen
        rh = radial_h * (1.30 if is_key else 1.0)
        dp = depth * (1.32 if is_key else 1.0)
        cx = px + nx * (rh * 0.48)
        cz = pz + nz * (rh * 0.48)
        # Approximate arc length of this wedge
        tx = -math.sin(ang) * arch_half_w
        tz = math.cos(ang) * arch_rise
        seg_arc = (math.hypot(tx, tz) * (math.pi / float(count))) * (1.02 if is_key else 0.90)
        # Rotate local +Z along outward normal (nx, 0, nz)
        rot_y = math.atan2(nx, nz)
        rmat = Matrix.Rotation(rot_y, 3, "Y")
        bm_add_chamfer_box(
            bm_quoin if (is_key or vi % 2 == 0) else bm_stone_d,
            Vector((cx, wall_y + normal_y * (dp * 0.38), cz)),
            (seg_arc, dp, rh),
            rmat,
            bevel=0.011,
        )


def add_terracotta_pantile_roof(
    bm_tile_a,
    bm_tile_b,
    bm_ridge,
    bm_wood,
    cx,
    cy,
    half_len_x,
    half_span_y,
    z_eave,
    z_peak,
    overhang_x=0.16,
    overhang_y=0.22,
    courses=6,
    cols=14,
    seed=11,
):
    """
    Build a watertight Occitan / Pyrenean red terracotta pantile gable roof (ridge along X)
    matching concept_v2_02a_switchback: solid timber sheathing, exposed eaves rafter tails,
    staggered ribbed terracotta barrel-tiles, and overlapping half-round ridge cap tiles.
    """
    rng = random.Random(seed)
    dx_half = half_len_x + overhang_x
    dy_half = half_span_y + overhang_y
    rise = z_peak - z_eave
    run = half_span_y
    slope_ang = math.atan2(rise, run)

    # Lift roof plane +0.055 so gable masonry stays cleanly beneath sheathing
    z_e = z_eave + 0.055
    z_p = z_peak + 0.055
    z_eave_tip = z_e - overhang_y * (rise / run)
    slope_len = math.hypot(dy_half, z_p - z_eave_tip)
    sheath_thick = 0.068

    for sy in (-1.0, 1.0):
        mid_y = cy + sy * (dy_half * 0.5)
        mid_z = 0.5 * (z_p + z_eave_tip)
        rx = -sy * slope_ang
        rmat = Matrix.Rotation(rx, 3, "X")
        n_out = rmat @ Vector((0, 0, 1))
        d_slope = rmat @ Vector((0, sy, 0))  # pointing down-slope toward eave

        # 1. Solid timber sheathing board
        bm_add_chamfer_box(
            bm_wood,
            Vector((cx, mid_y, mid_z)) - n_out * (sheath_thick * 0.52),
            (dx_half * 2.0, slope_len + 0.04, sheath_thick),
            rmat,
            bevel=0.008,
        )
        # 2. Eave fascia board & gable verge bargeboards
        eave_pt = Vector((cx, cy + sy * dy_half, z_eave_tip)) - n_out * 0.04
        bm_add_plain_box(bm_wood, eave_pt, (dx_half * 2.02, 0.045, 0.075), rmat)
        for sx_g in (-1.0, 1.0):
            gx = cx + sx_g * (dx_half - 0.03)
            bm_add_plain_box(
                bm_wood,
                Vector((gx, mid_y, mid_z)) - n_out * 0.025,
                (0.065, slope_len + 0.05, 0.095),
                rmat,
            )
        # Exposed rafter tails tucked under eave
        n_raf = max(4, cols // 2)
        for ri in range(n_raf):
            rx_pos = cx - (dx_half - 0.14) + (2.0 * (dx_half - 0.14)) * (ri / float(max(1, n_raf - 1)))
            rp = Vector((rx_pos, cy + sy * (dy_half - 0.14), z_eave_tip + 0.14 * (rise / run))) - n_out * 0.085
            bm_add_plain_box(bm_wood, rp, (0.058, 0.34, 0.062), rmat)

        # 3. Terracotta pantile courses: broad pan base + raised barrel-rib cap for authentic Mediterranean tile relief!
        col_w = (dx_half * 2.0 - 0.04) / float(cols)
        course_l = (slope_len + 0.04) / float(courses)
        for ci in range(courses):
            # Bottom-up overlap so lower tiles tuck neatly beneath upper tiles
            t_s = (ci + 0.5) / float(courses)
            # Distance from peak down slope
            dist_from_peak = (1.0 - t_s) * slope_len
            base_c = Vector((cx, cy, z_p)) + d_slope * dist_from_peak
            # Slight wedge tilt so lower edge sits proud of tile below
            t_rot = Matrix.Rotation(rx + sy * math.radians(3.5), 3, "X")
            for ki in range(cols):
                tx = cx - (dx_half - 0.02) + (ki + 0.5) * col_w
                tile_bm = bm_tile_a if ((ci + ki + rng.randint(0, 1)) % 2 == 0) else bm_tile_b
                t_pos = Vector((tx, base_c.y, base_c.z)) + n_out * (0.024 + rng.uniform(-0.004, 0.005))
                # Flat-curved pan tile body
                bm_add_plain_box(tile_bm, t_pos, (col_w * 0.96, course_l * 1.12, 0.028), t_rot)
                # Raised curved terracotta barrel rib along seam!
                rib_pos = t_pos + Vector((col_w * 0.44, 0.0, 0.0)) + n_out * 0.024
                if ki < cols - 1:
                    bm_add_plain_box(tile_bm, rib_pos, (col_w * 0.38, course_l * 1.14, 0.036), t_rot)

    # 4. Overlapping terracotta half-round ridge cap tiles along X
    n_ridge = max(6, cols - 1)
    r_step = (dx_half * 2.0 + 0.04) / float(n_ridge)
    for ri in range(n_ridge):
        rx_pos = cx - (dx_half + 0.02) + (ri + 0.5) * r_step
        bm_add_chamfer_box(
            bm_ridge,
            Vector((rx_pos, cy, z_p + 0.068)),
            (r_step * 1.06, 0.175, 0.105),
            bevel=0.032,
            segs=1,
        )


def add_hanging_lantern(bm_iron, bm_glow, mount_pt, normal_dir, arm_len=0.30, drop=0.14):
    """Build a wrought-iron medieval wall bracket with a warm glowing amber glass lantern."""
    mp = Vector(mount_pt)
    n = Vector(normal_dir).normalized()
    up = Vector((0, 0, 1))
    rt = up.cross(n).normalized()
    rm = Matrix(((rt.x, n.x, up.x), (rt.y, n.y, up.y), (rt.z, n.z, up.z)))

    # Wall mounting plate
    bm_add_chamfer_box(bm_iron, mp + n * 0.018, (0.08, 0.032, 0.24), rm, bevel=0.005)
    # Horizontal arm + diagonal scroll brace
    tip = mp + n * arm_len + up * 0.05
    bm_add_cyl_between(bm_iron, mp + n * 0.02 + up * 0.05, tip, 0.016, 0.014, segs=6)
    bm_add_cyl_between(bm_iron, mp + n * 0.02 - up * 0.11, mp + n * (arm_len * 0.72) + up * 0.05, 0.013, 0.013, segs=6)
    # Chain link drop
    l_top = tip - up * drop
    bm_add_cyl_between(bm_iron, tip, l_top, 0.012, 0.012, segs=6)
    # Peaked lantern cap & base plate
    bm_add_cyl_between(bm_iron, l_top + up * 0.05, l_top - up * 0.04, 0.020, 0.115, segs=6)
    l_bot = l_top - up * 0.25
    bm_add_cyl_between(bm_iron, l_bot + up * 0.02, l_bot - up * 0.03, 0.085, 0.045, segs=6)
    # Warm glowing amber glass core
    bm_add_cyl_between(bm_glow, l_bot + up * 0.02, l_top - up * 0.04, 0.068, 0.084, segs=6)
    # 4 iron corner cage ribs around glass
    for k in range(4):
        ang = math.pi * 0.25 + k * math.pi * 0.5
        off_b = Vector((math.cos(ang) * 0.082, math.sin(ang) * 0.082, 0.0))
        off_t = Vector((math.cos(ang) * 0.098, math.sin(ang) * 0.098, 0.0))
        bm_add_cyl_between(bm_iron, l_bot + up * 0.02 + off_b, l_top - up * 0.04 + off_t, 0.010, 0.010, segs=5)


def add_arrow_slit(bm_quoin, bm_slit, pos, normal_dir, height=0.58):
    """Add a clean proud dressed-stone arrow-slit embrasure with deep dark cross-loop."""
    n = Vector(normal_dir).normalized()
    up = Vector((0, 0, 1))
    rt = up.cross(n).normalized()
    rm = Matrix(((rt.x, n.x, up.x), (rt.y, n.y, up.y), (rt.z, n.z, up.z)))
    p = Vector(pos)
    bm_add_chamfer_box(bm_quoin, p + n * 0.018, (0.21, 0.056, height), rm, bevel=0.010)
    bm_add_plain_box(bm_slit, p + n * 0.044, (0.052, 0.020, height * 0.80), rm)
    bm_add_plain_box(bm_slit, p + n * 0.044 + up * 0.05, (0.145, 0.020, 0.044), rm)


# ---------------------------------------------------------------------------
# Shared Valfoix Curtain Wall Core Builder (used by BOTH Catwalk & Stairs!)
# ---------------------------------------------------------------------------

def build_valfoix_curtain_wall_core(
    bm_stone,
    bm_stone_d,
    bm_quoin,
    bm_slit,
    bm_oak,
    bm_oak_d,
    bm_iron,
    bm_cobble,
    rng,
    stair_opening=False,
):
    """
    Build the exact interlocking Valfoix crenellated curtain wall + timber rampart catwalk:
      - Width X: -2.10 to +2.10 (4.20u EXACT so segments at 4.0u centers overlap cleanly with ZERO gaps!)
      - Outer -Y stone wall face: y = -0.775 (plinth toe) / -0.70 (shaft)
      - Inner +Y stone wall face: y = +0.14
      - Top crenellations: 4 merlons at x = -1.50, -0.50, +0.50, +1.50, peaking at Z = 3.30 EXACT!
      - Timber rampart catwalk deck: Z = 2.78, Y = -0.40 .. +0.75 (supported by oak corbel knee-braces)
    """
    wall_hx = 2.10       # 4.20u EXACT width
    y_plinth_f = -0.775  # outer -Y toe
    y_shaft_f = -0.700   # outer -Y main masonry face
    y_shaft_b = 0.140    # inner +Y main masonry face
    z_plinth = 0.42
    z_deck = 2.76
    z_merlon_top = 3.30

    # 1. Battered stone foundation plinth (Z = 0.0 .. 0.42, full 4.20u span)
    bm_add_chamfer_box(
        bm_stone_d,
        Vector((0.0, 0.5 * (y_plinth_f + y_shaft_b + 0.04), z_plinth * 0.5)),
        (wall_hx * 2.0, (y_shaft_b + 0.04) - y_plinth_f, z_plinth),
        bevel=0.022,
    )
    # Beveled plinth water-table cap ledge along outer -Y face
    bm_add_chamfer_box(
        bm_quoin,
        Vector((0.0, y_plinth_f + 0.045, z_plinth + 0.02)),
        (wall_hx * 2.0, 0.10, 0.065),
        bevel=0.014,
    )

    # 2. Main coursed limestone curtain wall shaft (Z = 0.40 .. 2.76, full 4.20u span)
    bm_add_chamfer_box(
        bm_stone,
        Vector((0.0, 0.5 * (y_shaft_f + y_shaft_b), 0.5 * (0.40 + z_deck))),
        (wall_hx * 2.0, y_shaft_b - y_shaft_f, z_deck - 0.40),
        bevel=0.008,
    )

    # 3. Horizontal limestone stringcourse molding + corbel teeth along outer -Y face
    bm_add_chamfer_box(
        bm_stone_d,
        Vector((0.0, y_shaft_f - 0.032, z_deck - 0.06)),
        (wall_hx * 2.0, 0.11, 0.11),
        bevel=0.014,
    )
    # Machicolation corbel blocks strictly within [-1.84, +1.84] (zero seam collision at ±2.0!)
    for ci in range(11):
        cx_c = -1.75 + ci * 0.35
        bm_add_chamfer_box(
            bm_stone_d,
            Vector((cx_c, y_shaft_f - 0.032, z_deck - 0.18)),
            (0.12, 0.11, 0.14),
            bevel=0.012,
        )

    # 4. Outer -Y Parapet Breastwork + 4 Thick Stone Merlons & Embrasures (1.00u repeat pitch!)
    p_y_f = y_shaft_f - 0.02
    p_y_b = y_shaft_f + 0.28  # -0.42
    p_cy = 0.5 * (p_y_f + p_y_b)
    p_th = p_y_b - p_y_f  # 0.30
    bm_add_chamfer_box(
        bm_stone,
        Vector((0.0, p_cy, z_deck + 0.11)),
        (wall_hx * 2.0, p_th, 0.22),
        bevel=0.010,
    )
    # Embrasure stone sill slabs between merlons
    for ex in (-2.00, -1.00, 0.00, 1.00, 2.00):
        ew = 0.20 if abs(ex) > 1.9 else 0.44
        ex_c = ex - 0.01 if ex > 1.9 else (ex + 0.01 if ex < -1.9 else ex)
        bm_add_chamfer_box(
            bm_quoin,
            Vector((ex_c, p_cy, z_deck + 0.225)),
            (ew, p_th + 0.035, 0.042),
            bevel=0.008,
        )
    # 4 Periodic Stone Merlons with Chamfered Lighter Limestone Capstones (peak Z = 3.30 EXACT!)
    m_h = 0.26
    m_z = z_deck + 0.22 + m_h * 0.5
    cap_z = z_merlon_top - 0.035
    for mx in (-1.50, -0.50, 0.50, 1.50):
        bm_add_chamfer_box(bm_stone, Vector((mx, p_cy, m_z)), (0.56, p_th, m_h), bevel=0.012)
        bm_add_chamfer_box(bm_quoin, Vector((mx, p_cy, cap_z)), (0.62, p_th + 0.065, 0.070), bevel=0.016)

    # 5. Outer -Y Masonry Storytelling: Raised Pilaster Quoins, Relief Ashlar Stones & 3 Cross Arrow-Slits!
    # Keep all relief masonry inside [-1.85, +1.85] so adjacent walls at 4.0u centers NEVER collide!
    for qx in (-1.78, 1.78):
        for ci in range(7):
            qz = 0.58 + ci * 0.29
            qw = 0.26 if (ci % 2 == 0) else 0.17
            bm_add_chamfer_box(
                bm_quoin if (ci % 2 == 0) else bm_stone_d,
                Vector((qx, y_shaft_f - 0.018, qz)),
                (qw, 0.055, 0.24),
                bevel=0.012,
            )
    add_rustic_wall_stones(
        bm_quoin,
        Vector((0.0, y_shaft_f, 1.50)),
        Vector((0, -1, 0)),
        Vector((1, 0, 0)),
        3.20,
        0.58,
        2.35,
        count=18,
        depth=0.026,
        rng=rng,
    )
    add_rustic_wall_stones(
        bm_stone_d,
        Vector((0.0, y_shaft_f, 1.50)),
        Vector((0, -1, 0)),
        Vector((1, 0, 0)),
        3.20,
        0.58,
        2.35,
        count=12,
        depth=0.022,
        rng=rng,
    )
    # 3 crisp cross-loop arrow slits on outer -Y face
    for sx in (-1.00, 0.00, 1.00):
        add_arrow_slit(bm_quoin, bm_slit, Vector((sx, y_shaft_f, 1.66)), Vector((0, -1, 0)), height=0.58)
    # Two forged iron masonry tie-plates on outer face
    for tx in (-1.45, 1.45):
        bm_add_plain_box(bm_iron, Vector((tx, y_shaft_f - 0.018, 2.18)), (0.045, 0.022, 0.26))
        bm_add_plain_box(bm_iron, Vector((tx, y_shaft_f - 0.018, 2.18)), (0.14, 0.022, 0.036))

    # Interior +Y subtle relief masonry blocks
    add_rustic_wall_stones(
        bm_quoin,
        Vector((0.0, y_shaft_b, 1.15)),
        Vector((0, 1, 0)),
        Vector((1, 0, 0)),
        3.30,
        0.52,
        1.85,
        count=14,
        depth=0.024,
        rng=rng,
    )

    # 6. Interior +Y Weathered Oak Timber Rampart Catwalk Deck & Diagonal Corbel Braces!
    walk_z = 2.78  # top of oak planks
    y_walk_in = -0.40
    y_walk_out = 0.74  # leaves room for handrail posts up to +0.775 (1.55u EXACT depth!)
    # Continuous timber wall-ledger beams bolted along interior stone face
    bm_add_chamfer_box(bm_oak_d, Vector((0.0, y_shaft_b + 0.045, walk_z - 0.13)), (wall_hx * 2.0, 0.10, 0.12), bevel=0.008)
    bm_add_chamfer_box(bm_oak_d, Vector((0.0, y_shaft_b + 0.045, walk_z - 0.86)), (wall_hx * 2.0, 0.10, 0.10), bevel=0.008)
    # Outer edge fascia stringer beam under walkway overhang
    bm_add_chamfer_box(bm_oak_d, Vector((0.0, y_walk_out - 0.04, walk_z - 0.11)), (wall_hx * 2.0, 0.095, 0.12), bevel=0.008)

    # 6 Heavy Transverse Joist Beams + Diagonal Oak Corbel Knee-Braces + Stone Wall Pockets
    brace_xs = (-1.75, -1.05, -0.35, 0.35, 1.05, 1.75)
    for bx in brace_xs:
        # Stone corbel pocket anchored in wall
        bm_add_chamfer_box(bm_stone_d, Vector((bx, y_shaft_b + 0.055, walk_z - 0.90)), (0.16, 0.16, 0.18), bevel=0.014)
        # Transverse cantilever floor joist
        bm_add_chamfer_box(bm_oak_d, Vector((bx, 0.42, walk_z - 0.10)), (0.095, 0.68, 0.11), bevel=0.008)
        # Diagonal oak corbel brace supporting outer edge of walkway
        bm_add_beam_between(
            bm_oak_d,
            Vector((bx, y_shaft_b + 0.04, walk_z - 0.85)),
            Vector((bx, y_walk_out - 0.06, walk_z - 0.11)),
            0.088,
            0.092,
            bevel=0.008,
        )
        # Iron strap bracket securing brace head
        bm_add_plain_box(bm_iron, Vector((bx, y_walk_out - 0.04, walk_z - 0.11)), (0.112, 0.045, 0.135))

    # Longitudinal Weathered Oak Catwalk Planks (8 crisp planks running full 4.20u span!)
    n_planks = 8
    plank_span = y_walk_out - y_walk_in
    pw = plank_span / float(n_planks)
    for pi in range(n_planks):
        py = y_walk_in + (pi + 0.5) * pw
        tbm = bm_oak if (pi % 2 == 0) else bm_oak_d
        bm_add_chamfer_box(
            tbm,
            Vector((0.0, py, walk_z - 0.026)),
            (wall_hx * 2.0, pw * 0.90, 0.054),
            bevel=0.006,
        )

    # 7. Interior Wooden Safety Railing along +Y Edge of Catwalk (y = +0.725, top Z = 3.28)
    rail_y = 0.725
    # If stair_opening=True, leave a clean open doorway at x in [-1.72, -0.94] for upper stair landing!
    if not stair_opening:
        for rx in brace_xs:
            bm_add_chamfer_box(bm_oak_d, Vector((rx, rail_y, walk_z + 0.25)), (0.078, 0.078, 0.54), bevel=0.008)
        # Continuous top handrail, mid rail & kickboard (4.20u exact span!)
        bm_add_chamfer_box(bm_oak, Vector((0.0, rail_y, walk_z + 0.49)), (wall_hx * 2.0, 0.095, 0.068), bevel=0.010)
        bm_add_chamfer_box(bm_oak_d, Vector((0.0, rail_y, walk_z + 0.26)), (wall_hx * 2.0, 0.060, 0.052), bevel=0.006)
        bm_add_chamfer_box(bm_oak_d, Vector((0.0, rail_y, walk_z + 0.05)), (wall_hx * 2.0, 0.048, 0.075), bevel=0.006)
    else:
        # Left short rail stub [-2.10 .. -1.78] + Right continuous rail [-0.94 .. +2.10]
        for rx in (-1.82, -0.94, -0.35, 0.35, 1.05, 1.75):
            bm_add_chamfer_box(bm_oak_d, Vector((rx, rail_y, walk_z + 0.25)), (0.082, 0.082, 0.54), bevel=0.008)
        for xa, xb in [(-wall_hx, -1.78), (-0.98, wall_hx)]:
            cx_r = 0.5 * (xa + xb)
            w_r = xb - xa
            bm_add_chamfer_box(bm_oak, Vector((cx_r, rail_y, walk_z + 0.49)), (w_r, 0.095, 0.068), bevel=0.010)
            bm_add_chamfer_box(bm_oak_d, Vector((cx_r, rail_y, walk_z + 0.26)), (w_r, 0.060, 0.052), bevel=0.006)
            bm_add_chamfer_box(bm_oak_d, Vector((cx_r, rail_y, walk_z + 0.05)), (w_r, 0.048, 0.075), bevel=0.006)

    # 8. Grounded Interior Base Cobble Curb along +Y foot of wall (Z = 0.0 .. 0.05)
    if not stair_opening:
        bm_add_chamfer_box(bm_cobble, Vector((0.0, y_shaft_b + 0.14, 0.025)), (wall_hx * 2.0 - 0.04, 0.28, 0.050), bevel=0.010)


# ===========================================================================
# 1. KIT_TOLL_GATEHOUSE_ARCH — Switchback Stone Toll Gatehouse (5.2 x 2.4 x 3.8)
# ===========================================================================

def build_kit_toll_gatehouse_arch():
    clear_scene()
    rng = random.Random(2101)
    objs = []

    # Concept v2_02a Switchback Palette: warm weathered Pyrenean limestone, vibrant terracotta pantiles,
    # weathered oak timber, forged iron, crisp red-and-white painted toll barrier!
    mat_stone = make_pbr_mat("Toll_Limestone", "#968c7c", roughness=0.85, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("Toll_StoneDark", "#7d7466", roughness=0.87, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Toll_Quoin", "#aba190", roughness=0.81, mobile_mat_type=0)
    mat_cobble = make_pbr_mat("Toll_Cobble", "#726c62", roughness=0.88, mobile_mat_type=0)
    mat_tile_a = make_pbr_mat("Toll_TerracottaA", "#a9452a", roughness=0.78, mobile_mat_type=0)
    mat_tile_b = make_pbr_mat("Toll_TerracottaB", "#913821", roughness=0.82, mobile_mat_type=0)
    mat_ridge = make_pbr_mat("Toll_TerracottaRidge", "#ba5234", roughness=0.76, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Toll_Oak", "#503926", roughness=0.82, mobile_mat_type=0)
    mat_wood_l = make_pbr_mat("Toll_WoodLight", "#6e5135", roughness=0.80, mobile_mat_type=0)
    mat_shutter = make_pbr_mat("Toll_ShutterGreen", "#3e523a", roughness=0.82, mobile_mat_type=0)
    mat_bar_red = make_pbr_mat("Toll_BarRed", "#a82420", roughness=0.74, mobile_mat_type=0)
    mat_bar_wht = make_pbr_mat("Toll_BarWhite", "#ebe2d0", roughness=0.76, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Toll_Iron", "#2b2d33", metallic=0.82, roughness=0.38, mobile_mat_type=1)
    mat_glow = make_pbr_mat(
        "Toll_LanternGlow",
        "#ffbe4f",
        roughness=0.25,
        emission_hex="#ffab30",
        emission_strength=3.0,
        mobile_mat_type=3,
    )

    bm_stone = bmesh.new()
    bm_stone_d = bmesh.new()
    bm_quoin = bmesh.new()
    bm_cobble = bmesh.new()
    bm_tile_a = bmesh.new()
    bm_tile_b = bmesh.new()
    bm_ridge = bmesh.new()
    bm_oak = bmesh.new()
    bm_wood_l = bmesh.new()
    bm_shutter = bmesh.new()
    bm_bar_red = bmesh.new()
    bm_bar_wht = bmesh.new()
    bm_iron = bmesh.new()
    bm_glow = bmesh.new()

    # Exact Footprint & Clear Road Span:
    # Total X: [-2.60 .. +2.60] = 5.20u
    # Total Y: [-1.20 .. +1.20] = 2.40u
    # Total Z: [0.00  ..  3.80] = 3.80u
    arch_cx = -0.22
    arch_half_w = 1.30  # 2.60u EXACT clear drive-through width! (x = -1.52 .. +1.08)
    arch_spring_z = 1.26
    arch_rise = 1.12    # crown Z = 2.38 (generous road/wagon/hero clearance!)

    main_x0 = -2.14     # left stone pier x = -2.14 .. -1.52 (0.62u thick)
    main_x1 = 1.66      # right stone pier x = +1.08 .. +1.66 (0.58u thick)
    main_cx = 0.5 * (main_x0 + main_x1)
    main_hx = 0.5 * (main_x1 - main_x0)
    main_hy = 0.86      # stone tunnel depth 1.72u (roof overhangs to ±1.14 = 2.28u; cobble pad ±1.20 = 2.40u)
    z_eave = 2.86
    z_peak = 3.68       # +0.055 sheathing lift +0.068 ridge cap = ~3.80u EXACT!

    # 1. Cobblestone Roadway Apron through Archway (low Z = 0.0..0.044 so minis/wagons pass cleanly!)
    bm_add_chamfer_box(bm_cobble, Vector((arch_cx, 0.0, 0.020)), (arch_half_w * 2.0 + 0.14, 2.40, 0.040), bevel=0.010)
    for ri in range(7):
        ry = -1.02 + ri * 0.34
        for ci in range(7):
            rx = arch_cx - 1.14 + ci * 0.38 + (0.09 if ri % 2 == 1 else -0.06)
            if abs(rx - arch_cx) > arch_half_w - 0.06:
                continue
            bm_add_plain_box(
                bm_stone_d if ((ri + ci) % 2 == 0) else bm_cobble,
                Vector((rx, ry, 0.043)),
                (0.32, 0.28, 0.016),
                rot_deg(0, 0, rng.uniform(-2.5, 2.5)),
            )

    # 2. Central Stone Arched Gatehouse Block + Gable Attic Triangles
    # Stepped battered plinths under left & right piers
    bm_add_chamfer_box(bm_stone_d, Vector((0.5 * (main_x0 + (arch_cx - arch_half_w)), 0.0, 0.17)), (0.70, main_hy * 2.0 + 0.12, 0.34), bevel=0.024)
    bm_add_chamfer_box(bm_stone_d, Vector((0.5 * ((arch_cx + arch_half_w) + main_x1), 0.0, 0.17)), (0.66, main_hy * 2.0 + 0.12, 0.34), bevel=0.024)

    bm_add_elliptical_arch_wall(
        bm_stone,
        x_min=main_x0,
        x_max=main_x1,
        y_min=-main_hy,
        y_max=main_hy,
        z_bot=0.0,
        z_top=z_eave,
        arch_cx=arch_cx,
        arch_half_w=arch_half_w,
        arch_rise=arch_rise,
        arch_spring_z=arch_spring_z,
        arch_segs=20,
    )
    # Watertight stone gable attic prism on top of main arch wall
    bm_add_gable_tri(bm_stone, main_x0, main_x1, -main_hy, main_hy, z_eave - 0.02, z_peak, ridge_axis="X")

    # Radiating Stone Voussoirs + Proud Keystones on BOTH Front (-Y) and Back (+Y) faces!
    add_elliptical_voussoirs(
        bm_quoin, bm_stone_d, arch_cx, -main_hy, arch_half_w, arch_rise, arch_spring_z,
        count=15, normal_y=-1.0, depth=0.095, radial_h=0.22,
    )
    add_elliptical_voussoirs(
        bm_quoin, bm_stone_d, arch_cx, main_hy, arch_half_w, arch_rise, arch_spring_z,
        count=15, normal_y=1.0, depth=0.090, radial_h=0.21,
    )
    # Corner quoins wrapping the main arch block corners + scattered relief ashlar stones
    add_corner_quoins(bm_quoin, main_cx, 0.0, main_hx, main_hy, 0.36, z_eave - 0.08, courses=8, q_len=0.26, q_short=0.14, q_thick=0.030, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((main_cx, -main_hy, 2.55)), Vector((0, -1, 0)), Vector((1, 0, 0)), 3.20, 2.40, 2.80, count=8, depth=0.024, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((main_cx, main_hy, 2.55)), Vector((0, 1, 0)), Vector((1, 0, 0)), 3.20, 2.40, 2.80, count=8, depth=0.024, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((main_x0, 0.0, 2.00)), Vector((-1, 0, 0)), Vector((0, 1, 0)), 1.35, 0.50, 3.10, count=9, depth=0.024, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((main_x1, 0.0, 2.85)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.35, 2.45, 3.20, count=6, depth=0.024, rng=rng)

    # Recessed Arched Wooden Guard Door inside the right (+X) archway tunnel wall (concept_v2_02a detail!)
    in_door_x = arch_cx + arch_half_w - 0.015  # x = +1.065, facing -X into the road tunnel!
    bm_add_chamfer_box(bm_quoin, Vector((in_door_x, 0.0, 0.68)), (0.075, 0.78, 1.24), bevel=0.012)
    bm_add_chamfer_box(bm_oak, Vector((in_door_x - 0.028, 0.0, 0.66)), (0.042, 0.62, 1.14), bevel=0.006)
    for pz in (0.34, 0.96):
        bm_add_plain_box(bm_iron, Vector((in_door_x - 0.052, 0.06, pz)), (0.016, 0.44, 0.036))

    # Pitched Red Terracotta Pantile Gable Roof over Main Archway!
    add_terracotta_pantile_roof(
        bm_tile_a, bm_tile_b, bm_ridge, bm_oak,
        cx=main_cx, cy=0.0, half_len_x=main_hx, half_span_y=main_hy,
        z_eave=z_eave, z_peak=z_peak,
        overhang_x=0.16, overhang_y=0.24, courses=6, cols=15, seed=2101,
    )

    # 3. Attached Smaller Red-Tiled Stone Guard-Booth Wing on +X Side (x = +1.60 .. +2.48, roof to +2.60!)
    gb_x0, gb_x1 = 1.60, 2.48
    gb_cx = 0.5 * (gb_x0 + gb_x1)
    gb_hx = 0.5 * (gb_x1 - gb_x0)
    gb_hy = 0.72
    gb_eave = 1.98
    gb_peak = 2.52
    # Plinth + main stone walls + gable attic
    bm_add_chamfer_box(bm_stone_d, Vector((gb_cx, 0.0, 0.17)), (gb_hx * 2.0 + 0.12, gb_hy * 2.0 + 0.14, 0.34), bevel=0.022)
    bm_add_chamfer_box(bm_stone, Vector((gb_cx, 0.0, 0.5 * (0.32 + gb_eave))), (gb_hx * 2.0, gb_hy * 2.0, gb_eave - 0.32), bevel=0.012)
    bm_add_gable_tri(bm_stone, gb_x0, gb_x1, -gb_hy, gb_hy, gb_eave - 0.02, gb_peak, ridge_axis="X")
    # Quoins wrapping the +X outer corners of guard-booth
    for sy in (-1.0, 1.0):
        for ci in range(6):
            qz = 0.44 + ci * 0.25
            lx = 0.22 if (ci % 2 == 0) else 0.13
            ly = 0.13 if (ci % 2 == 0) else 0.22
            bm_add_chamfer_box(
                bm_quoin,
                Vector((gb_x1 + 0.026 - lx * 0.5, sy * (gb_hy + 0.026 - ly * 0.5), qz)),
                (lx, ly, 0.21),
                bevel=0.011,
            )
    add_rustic_wall_stones(bm_quoin, Vector((gb_x1, 0.0, 1.20)), Vector((1, 0, 0)), Vector((0, 1, 0)), 1.05, 0.48, 1.95, count=7, depth=0.024, rng=rng)
    add_rustic_wall_stones(bm_quoin, Vector((gb_cx, gb_hy, 1.20)), Vector((0, 1, 0)), Vector((1, 0, 0)), 0.65, 0.48, 1.85, count=5, depth=0.022, rng=rng)

    # Shuttered Glowing Medieval Window on front (-Y) face of +X Guard-Booth Wing!
    add_medieval_window(
        bm_oak, bm_glow, bm_iron, bm_shutter,
        center=Vector((gb_cx + 0.02, -gb_hy, 1.24)),
        normal=Vector((0, -1, 0)),
        width=0.42, height=0.50, has_shutters=True, shutter_open_deg=18.0,
    )
    # Small side shuttered lookout slit on +X wall of guard-booth
    add_arrow_slit(bm_quoin, bm_iron, Vector((gb_x1, 0.0, 1.26)), Vector((1, 0, 0)), height=0.44)

    # Pitched Red Terracotta Pantile Roof over +X Guard-Booth Wing
    add_terracotta_pantile_roof(
        bm_tile_a, bm_tile_b, bm_ridge, bm_oak,
        cx=gb_cx, cy=0.0, half_len_x=gb_hx, half_span_y=gb_hy,
        z_eave=gb_eave, z_peak=gb_peak,
        overhang_x=0.12, overhang_y=0.20, courses=4, cols=6, seed=2102,
    )

    # 4. Matching Lower Red-Tiled Stone Buttress Winglet on -X Side (x = -2.52 .. -2.10, balances silhouette per concept_v2_02a!)
    lw_x0, lw_x1 = -2.50, -2.10
    lw_cx = 0.5 * (lw_x0 + lw_x1)
    lw_hx = 0.5 * (lw_x1 - lw_x0)
    lw_hy = 0.62
    lw_eave = 1.66
    lw_peak = 2.08
    bm_add_chamfer_box(bm_stone_d, Vector((lw_cx, 0.0, 0.16)), (lw_hx * 2.0 + 0.10, lw_hy * 2.0 + 0.12, 0.32), bevel=0.020)
    bm_add_chamfer_box(bm_stone, Vector((lw_cx, 0.0, 0.5 * (0.30 + lw_eave))), (lw_hx * 2.0, lw_hy * 2.0, lw_eave - 0.30), bevel=0.012)
    bm_add_gable_tri(bm_stone, lw_x0, lw_x1, -lw_hy, lw_hy, lw_eave - 0.02, lw_peak, ridge_axis="X")
    add_terracotta_pantile_roof(
        bm_tile_a, bm_tile_b, bm_ridge, bm_oak,
        cx=lw_cx, cy=0.0, half_len_x=lw_hx, half_span_y=lw_hy,
        z_eave=lw_eave, z_peak=lw_peak,
        overhang_x=0.09, overhang_y=0.16, courses=3, cols=4, seed=2103,
    )

    # 5. Glowing Hanging Medieval Iron Lantern on +X Front Pier / Guard-Booth Corner!
    add_hanging_lantern(bm_iron, bm_glow, mount_pt=Vector((1.40, -main_hy, 2.02)), normal_dir=Vector((0, -1, 0)), arm_len=0.28, drop=0.14)

    # 6. Pivoted Red-and-White Striped Wooden Toll Drop-Bar with Iron Counterweight across Road (-Y face)!
    bar_y = -main_hy - 0.18  # -1.04 (cleanly proud of arch voussoirs, inside ±1.20 footprint!)
    piv_x = arch_cx - arch_half_w - 0.10   # -1.62 (in front of left stone pier)
    cat_x = arch_cx + arch_half_w + 0.10   # +1.18 (in front of right stone pier)
    bar_z = 0.96

    # Left Heavy Oak Pivot Post (split twin-cheek cradle + iron pivot axle & base collar)
    bm_add_chamfer_box(bm_stone_d, Vector((piv_x, bar_y, 0.08)), (0.26, 0.26, 0.16), bevel=0.018)
    for dy_c in (-0.068, 0.068):
        bm_add_chamfer_box(bm_oak, Vector((piv_x, bar_y + dy_c, 0.66)), (0.11, 0.055, 1.18), bevel=0.008)
    bm_add_chamfer_box(bm_oak, Vector((piv_x, bar_y, 0.42)), (0.12, 0.18, 0.62), bevel=0.008)
    bm_add_chamfer_box(bm_iron, Vector((piv_x, bar_y, 0.22)), (0.14, 0.21, 0.045), bevel=0.004)
    # Forged iron pivot bolt & cheek plates
    bm_add_cyl_between(bm_iron, Vector((piv_x, bar_y - 0.13, bar_z)), Vector((piv_x, bar_y + 0.13, bar_z)), 0.026, segs=8)
    bm_add_plain_box(bm_iron, Vector((piv_x, bar_y - 0.10, bar_z)), (0.14, 0.018, 0.14))
    bm_add_plain_box(bm_iron, Vector((piv_x, bar_y + 0.10, bar_z)), (0.14, 0.018, 0.14))

    # Right Heavy Oak Catch/Rest Fork Post
    bm_add_chamfer_box(bm_stone_d, Vector((cat_x, bar_y, 0.08)), (0.24, 0.24, 0.16), bevel=0.018)
    bm_add_chamfer_box(bm_oak, Vector((cat_x, bar_y, 0.52)), (0.12, 0.12, 0.88), bevel=0.008)
    for dy_f in (-0.062, 0.062):
        bm_add_chamfer_box(bm_oak, Vector((cat_x, bar_y + dy_f, 1.00)), (0.11, 0.036, 0.20), bevel=0.006)
    bm_add_chamfer_box(bm_iron, Vector((cat_x, bar_y, 0.90)), (0.14, 0.17, 0.040), bevel=0.004)

    # Red-and-White Alternating Painted Toll Boom Pole (spans counterweight tail x=-2.24 to catch x=+1.28!)
    p_tail = Vector((-2.24, bar_y, bar_z + 0.04))
    p_tip = Vector((cat_x + 0.12, bar_y, bar_z - 0.03))
    n_stripes = 12
    for si in range(n_stripes):
        t0 = si / float(n_stripes)
        t1 = (si + 1) / float(n_stripes)
        s0 = p_tail.lerp(p_tip, t0)
        s1 = p_tail.lerp(p_tip, t1)
        r0 = 0.056 - 0.016 * t0
        r1 = 0.056 - 0.016 * t1
        tbm = bm_bar_red if (si % 2 == 0) else bm_bar_wht
        bm_add_cyl_between(tbm, s0, s1, r0, r1, segs=8)
    # Iron end-cap ferrule at boom tip
    bm_add_cyl_between(bm_iron, p_tip, p_tip + Vector((0.06, 0, -0.002)), 0.044, 0.038, segs=8)

    # Heavy Forged Iron Counterweight Drum + Straps Bolted on the -X Tail!
    cw_c = p_tail + Vector((0.08, 0.0, 0.0))
    bm_add_chamfer_box(bm_iron, cw_c, (0.28, 0.24, 0.26), bevel=0.024)
    # Extra iron strap bands & counterweight lifting ring
    bm_add_plain_box(bm_iron, cw_c + Vector((0.18, 0.0, 0.0)), (0.045, 0.13, 0.13))
    bm_add_cyl_between(bm_iron, cw_c + Vector((0.0, 0.0, 0.13)), cw_c + Vector((0.0, 0.0, 0.20)), 0.022, segs=8)

    # 7. Storytelling Guard Props: Oak Toll Barrel & Notice Board beside Guard-Booth
    add_wooden_barrel(bm_wood_l, bm_iron, None, Vector((2.16, -gb_hy - 0.22, 0.0)), radius=0.17, height=0.46)
    # Small wooden toll-tariff notice plaque mounted beside the right arch jamb
    bm_add_chamfer_box(bm_oak, Vector((1.40, -main_hy - 0.03, 1.30)), (0.34, 0.042, 0.42), bevel=0.006)
    bm_add_plain_box(bm_bar_wht, Vector((1.40, -main_hy - 0.052, 1.30)), (0.26, 0.014, 0.32))

    parts = [
        ("Toll_Limestone", bm_stone, mat_stone, False),
        ("Toll_StoneDark", bm_stone_d, mat_stone_d, False),
        ("Toll_Quoins", bm_quoin, mat_quoin, False),
        ("Toll_Cobble", bm_cobble, mat_cobble, False),
        ("Toll_TileA", bm_tile_a, mat_tile_a, False),
        ("Toll_TileB", bm_tile_b, mat_tile_b, False),
        ("Toll_TileRidge", bm_ridge, mat_ridge, False),
        ("Toll_Oak", bm_oak, mat_oak, False),
        ("Toll_WoodLight", bm_wood_l, mat_wood_l, False),
        ("Toll_Shutters", bm_shutter, mat_shutter, False),
        ("Toll_BarRed", bm_bar_red, mat_bar_red, True),
        ("Toll_BarWhite", bm_bar_wht, mat_bar_wht, True),
        ("Toll_Iron", bm_iron, mat_iron, True),
        ("Toll_LanternGlow", bm_glow, mat_glow, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("kit_toll_gatehouse_arch", objs, mobile_target_tris=7500)


# ===========================================================================
# 2. KIT_CITY_WALL_CATWALK — Seamless Valfoix Curtain Wall + Oak Catwalk (4.2 x 1.55 x 3.3)
# ===========================================================================

def build_kit_city_wall_catwalk():
    clear_scene()
    rng = random.Random(2201)
    objs = []

    # Exact Valfoix Warm Limestone & Weathered Oak Rampart Palette (matching terrain_city_gate & concept_v2_05a!)
    mat_stone = make_pbr_mat("Wall_Limestone", "#958b7b", roughness=0.84, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("Wall_StoneDark", "#807768", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("Wall_Quoin", "#a69c8b", roughness=0.80, mobile_mat_type=0)
    mat_cobble = make_pbr_mat("Wall_Cobble", "#736e65", roughness=0.88, mobile_mat_type=0)
    mat_oak = make_pbr_mat("Wall_OakPlank", "#684c31", roughness=0.82, mobile_mat_type=0)
    mat_oak_d = make_pbr_mat("Wall_OakBeam", "#4c3623", roughness=0.83, mobile_mat_type=0)
    mat_iron = make_pbr_mat("Wall_Iron", "#2b2d33", metallic=0.80, roughness=0.38, mobile_mat_type=1)
    mat_slit = make_pbr_mat("Wall_SlitDark", "#1d1b1a", roughness=0.92, mobile_mat_type=0)

    bm_stone = bmesh.new()
    bm_stone_d = bmesh.new()
    bm_quoin = bmesh.new()
    bm_cobble = bmesh.new()
    bm_oak = bmesh.new()
    bm_oak_d = bmesh.new()
    bm_iron = bmesh.new()
    bm_slit = bmesh.new()

    build_valfoix_curtain_wall_core(
        bm_stone, bm_stone_d, bm_quoin, bm_slit, bm_oak, bm_oak_d, bm_iron, bm_cobble,
        rng=rng, stair_opening=False,
    )

    parts = [
        ("Wall_Limestone", bm_stone, mat_stone, False),
        ("Wall_StoneDark", bm_stone_d, mat_stone_d, False),
        ("Wall_Quoins", bm_quoin, mat_quoin, False),
        ("Wall_Cobble", bm_cobble, mat_cobble, False),
        ("Wall_OakPlank", bm_oak, mat_oak, False),
        ("Wall_OakBeam", bm_oak_d, mat_oak_d, False),
        ("Wall_Iron", bm_iron, mat_iron, True),
        ("Wall_Slits", bm_slit, mat_slit, False),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("kit_city_wall_catwalk", objs, mobile_target_tris=7500)


# ===========================================================================
# 3. KIT_CITY_WALL_STAIRS — Interlocking Valfoix Curtain Wall + Interior Stone Stairs (4.2 x 2.4 x 3.3)
# ===========================================================================

def build_kit_city_wall_stairs():
    clear_scene()
    rng = random.Random(2301)
    objs = []

    mat_stone = make_pbr_mat("StairWall_Limestone", "#958b7b", roughness=0.84, mobile_mat_type=0)
    mat_stone_d = make_pbr_mat("StairWall_StoneDark", "#807768", roughness=0.86, mobile_mat_type=0)
    mat_quoin = make_pbr_mat("StairWall_Quoin", "#a69c8b", roughness=0.80, mobile_mat_type=0)
    mat_cobble = make_pbr_mat("StairWall_Cobble", "#736e65", roughness=0.88, mobile_mat_type=0)
    mat_oak = make_pbr_mat("StairWall_OakPlank", "#684c31", roughness=0.82, mobile_mat_type=0)
    mat_oak_d = make_pbr_mat("StairWall_OakBeam", "#4c3623", roughness=0.83, mobile_mat_type=0)
    mat_barrel = make_pbr_mat("StairWall_BarrelWood", "#7a5634", roughness=0.80, mobile_mat_type=0)
    mat_ash = make_pbr_mat("StairWall_HalberdPole", "#8b6944", roughness=0.78, mobile_mat_type=0)
    mat_steel = make_pbr_mat("StairWall_Steel", "#8e949c", metallic=0.86, roughness=0.30, mobile_mat_type=1)
    mat_iron = make_pbr_mat("StairWall_Iron", "#2b2d33", metallic=0.80, roughness=0.38, mobile_mat_type=1)
    mat_slit = make_pbr_mat("StairWall_SlitDark", "#1d1b1a", roughness=0.92, mobile_mat_type=0)

    bm_stone = bmesh.new()
    bm_stone_d = bmesh.new()
    bm_quoin = bmesh.new()
    bm_cobble = bmesh.new()
    bm_oak = bmesh.new()
    bm_oak_d = bmesh.new()
    bm_barrel = bmesh.new()
    bm_ash = bmesh.new()
    bm_steel = bmesh.new()
    bm_iron = bmesh.new()
    bm_slit = bmesh.new()

    # 1. Exact Matching Valfoix Curtain Wall + Oak Rampart Catwalk with Open Landing Doorway!
    build_valfoix_curtain_wall_core(
        bm_stone, bm_stone_d, bm_quoin, bm_slit, bm_oak, bm_oak_d, bm_iron, bm_cobble,
        rng=rng, stair_opening=True,
    )

    # 2. Grounded Cobblestone Courtyard Apron beneath the Staircase (Y: +0.14 .. +1.625 -> total depth 2.40u EXACT!)
    y_st_in = 0.72
    y_st_out = 1.60    # outer face of staircase masonry (total Y = 1.625 - (-0.775) = 2.40u!)
    y_st_cy = 0.5 * (y_st_in + y_st_out)
    st_depth = y_st_out - y_st_in  # 0.88u wide staircase!
    bm_add_chamfer_box(bm_cobble, Vector((0.0, 0.88, 0.024)), (4.14, 1.49, 0.048), bevel=0.012)

    # 3. Sturdy Stone Upper Stair Landing (x = -1.84 .. -0.94, z = 0.0 .. 2.74) with Under-Arch Recess!
    # Build arched masonry substructure supporting the upper landing & upper flight (x = -1.84 .. +0.30)
    # Tall under-stair storage arch 1 under landing & upper steps: x = -1.62 .. -0.36 (1.26u wide open arch!)
    bm_add_elliptical_arch_wall(
        bm_stone,
        x_min=-1.84,
        x_max=-0.16,
        y_min=y_st_in,
        y_max=y_st_out,
        z_bot=0.04,
        z_top=2.24,
        arch_cx=-1.00,
        arch_half_w=0.58,
        arch_rise=0.52,
        arch_spring_z=1.22,
        arch_segs=14,
    )
    # Stone voussoirs framing the tall under-stair storage arch on +Y courtyard face
    add_elliptical_voussoirs(
        bm_quoin, bm_stone_d, arch_cx=-1.00, wall_y=y_st_out, arch_half_w=0.58, arch_rise=0.52, arch_spring_z=1.22,
        count=11, normal_y=1.0, depth=0.065, radial_h=0.14, z_jamb_bot=0.12,
    )
    # Upper stone landing block above arch from x = -1.84 .. -0.94 up to catwalk level (z = 2.74)
    bm_add_chamfer_box(bm_stone, Vector((-1.39, y_st_cy, 2.48)), (0.90, st_depth, 0.52), bevel=0.012)
    # Timber plank decking over the stone landing matching the catwalk (z = 2.78)
    for pi in range(5):
        py = y_st_in + 0.08 + pi * 0.175
        bm_add_chamfer_box(bm_oak if pi % 2 == 0 else bm_oak_d, Vector((-1.39, py, 2.755)), (0.90, 0.158, 0.052), bevel=0.006)
    # Outer corner quoins on the tall left landing pier (-X, +Y corner)
    for ci in range(7):
        qz = 0.24 + ci * 0.34
        bm_add_chamfer_box(bm_quoin, Vector((-1.80, y_st_out + 0.016, qz)), (0.18 if ci % 2 == 0 else 0.12, 0.05, 0.28), bevel=0.010)

    # Lower arched stone stair-carriage wall under mid/lower flight (x = -0.16 .. +1.12, z up to sloped stairs)
    # Secondary low vaulted barrel niche at x = +0.34 (arch width 0.62u)
    bm_add_elliptical_arch_wall(
        bm_stone,
        x_min=-0.16,
        x_max=0.92,
        y_min=y_st_in,
        y_max=y_st_out,
        z_bot=0.04,
        z_top=1.18,
        arch_cx=0.38,
        arch_half_w=0.32,
        arch_rise=0.28,
        arch_spring_z=0.66,
        arch_segs=12,
    )
    add_elliptical_voussoirs(
        bm_quoin, bm_stone_d, arch_cx=0.38, wall_y=y_st_out, arch_half_w=0.32, arch_rise=0.28, arch_spring_z=0.66,
        count=9, normal_y=1.0, depth=0.055, radial_h=0.11, z_jamb_bot=0.10,
    )

    # 4. 11 Thick Chamfered Stone & Timber-Edged Steps descending cleanly from X=-0.94 (Z=2.76) down to X=+1.86 (Z=0.08)!
    n_steps = 11
    x_st_top = -0.94
    x_st_bot = 1.86
    dx_step = (x_st_bot - x_st_top) / float(n_steps)
    z_st_top = 2.74
    z_st_bot = 0.06
    dz_step = (z_st_top - z_st_bot) / float(n_steps)

    for si in range(n_steps):
        sx0 = x_st_top + si * dx_step
        sx1 = sx0 + dx_step
        step_top_z = z_st_top - (si + 1) * dz_step + dz_step * 0.12
        # Solid masonry backing step carriage down to arch crown / floor
        sub_bot_z = 2.20 if (sx0 < -0.18) else (1.14 if (sx0 < 0.90) else 0.04)
        if step_top_z - 0.08 > sub_bot_z:
            bm_add_chamfer_box(
                bm_stone,
                Vector((0.5 * (sx0 + sx1), y_st_cy, 0.5 * (sub_bot_z + step_top_z - 0.06))),
                (dx_step + 0.03, st_depth, (step_top_z - 0.06) - sub_bot_z),
                bevel=0.008,
            )
        # Chamfered dressed limestone step tread slab with slight proud nosing!
        bm_add_chamfer_box(
            bm_quoin if (si % 2 == 0) else bm_stone_d,
            Vector((0.5 * (sx0 + sx1) + 0.015, y_st_cy, step_top_z - 0.045)),
            (dx_step + 0.05, st_depth + 0.04, 0.095),
            bevel=0.012,
        )
        # Weathered oak timber nosing strip inlaid along front of each tread
        bm_add_plain_box(
            bm_oak,
            Vector((sx1 + 0.02, y_st_cy, step_top_z - 0.012)),
            (0.045, st_depth - 0.04, 0.032),
        )

    # 5. Sturdy Weathered Oak Stair Balustrade, Newel Posts & Sloped Handrails along +Y Outer Edge!
    b_y = y_st_out - 0.05  # +1.55 (handrail outer width stays inside +1.625!)
    # Landing back guardrail (-X side of landing, x = -1.80) and outer landing rail (y = +1.55)
    bm_add_chamfer_box(bm_oak_d, Vector((-1.80, b_y, 2.74 + 0.27)), (0.095, 0.095, 0.62), bevel=0.008)
    bm_add_chamfer_box(bm_oak_d, Vector((-0.94, b_y, 2.74 + 0.27)), (0.095, 0.095, 0.62), bevel=0.008)
    # Landing -X side rail connecting catwalk edge to landing corner
    bm_add_chamfer_box(bm_oak, Vector((-1.80, 0.5 * (0.725 + b_y), 3.27)), (0.088, b_y - 0.725 + 0.08, 0.068), bevel=0.010)
    bm_add_chamfer_box(bm_oak_d, Vector((-1.80, 0.5 * (0.725 + b_y), 3.04)), (0.058, b_y - 0.725, 0.052), bevel=0.006)
    # Landing +Y outer rail
    bm_add_chamfer_box(bm_oak, Vector((-1.37, b_y, 3.27)), (0.94, 0.095, 0.068), bevel=0.010)
    bm_add_chamfer_box(bm_oak_d, Vector((-1.37, b_y, 3.04)), (0.86, 0.058, 0.052), bevel=0.006)

    # Sloped stair stringer beam, intermediate balusters, bottom newel post & sloped handrail!
    p_hr_top = Vector((-0.94, b_y, 3.27))
    p_hr_bot = Vector((1.84, b_y, 0.78))
    bm_add_beam_between(bm_oak, p_hr_top, p_hr_bot, 0.092, 0.068, bevel=0.010)
    bm_add_beam_between(bm_oak_d, p_hr_top - Vector((0, 0, 0.24)), p_hr_bot - Vector((0, 0, 0.24)), 0.056, 0.050, bevel=0.006)
    bm_add_beam_between(bm_oak_d, Vector((-0.94, b_y, 2.70)), Vector((1.84, b_y, 0.16)), 0.078, 0.105, bevel=0.008)

    # Vertical newel & intermediate balustrade posts down the flight
    for t_p in (0.28, 0.56, 0.82, 1.0):
        px = -0.94 + t_p * (1.84 - (-0.94))
        pz_top = 3.27 + t_p * (0.78 - 3.27)
        pz_bot = max(0.05, 2.66 + t_p * (0.06 - 2.66))
        is_end = (t_p > 0.95)
        w_p = 0.105 if is_end else 0.070
        bm_add_chamfer_box(bm_oak_d, Vector((px, b_y, 0.5 * (pz_bot + pz_top))), (w_p, w_p, pz_top - pz_bot), bevel=0.008)
        if is_end:
            bm_add_chamfer_box(bm_oak, Vector((px, b_y, pz_top + 0.04)), (0.135, 0.135, 0.065), bevel=0.014)

    # 6. Storytelling Garrison Props under the Stairs: Coopered Barrels + Leaning Medieval Halberd!
    # Two plump oak garrison barrels tucked inside the tall under-stair stone arch
    add_wooden_barrel(bm_barrel, bm_iron, None, Vector((-1.18, 1.16, 0.048)), radius=0.19, height=0.54)
    add_wooden_barrel(bm_barrel, bm_iron, None, Vector((-0.78, 1.24, 0.048)), radius=0.17, height=0.48)
    # Third smaller supply keg tucked inside the lower stone arch alcove
    add_wooden_barrel(bm_barrel, bm_iron, None, Vector((0.38, 1.18, 0.048)), radius=0.15, height=0.42)
    # Small wooden garrison ammo crate beside left barrel
    bm_add_chamfer_box(bm_oak, Vector((-1.22, 0.82, 0.24)), (0.34, 0.28, 0.36), bevel=0.010)
    bm_add_plain_box(bm_iron, Vector((-1.22, 0.96, 0.24)), (0.35, 0.018, 0.04))

    # Leaning Medieval Halberd resting cleanly against the central stone arch pier (100% outside masonry!)
    # Pier outer +Y face is at y=1.60; halberd rests slightly proud at y=1.66->1.63 leaning gently toward the stair!
    h_bot = Vector((-0.44, 1.66, 0.05))
    h_top = Vector((-0.14, 1.63, 1.92))
    h_axis = (h_top - h_bot).normalized()
    # Ash-wood pole + iron butt ferrule + steel socket
    bm_add_cyl_between(bm_ash, h_bot + h_axis * 0.10, h_top - h_axis * 0.34, 0.024, 0.021, segs=8)
    bm_add_cyl_between(bm_iron, h_bot, h_bot + h_axis * 0.11, 0.014, 0.026, segs=8)
    bm_add_cyl_between(bm_steel, h_top - h_axis * 0.36, h_top - h_axis * 0.02, 0.026, 0.016, segs=6)
    # Tall diamond spear finial tip rising proudly above socket
    bm_add_cyl_between(bm_steel, h_top - h_axis * 0.04, h_top + h_axis * 0.28, 0.028, 0.004, segs=4)
    # Broad forged steel crescent halberd axe blade (facing -X into open arch) & rear fluke spike (+X)!
    h_mid = h_top - h_axis * 0.20
    # Local frame: blade lies cleanly in the XZ plane (parallel to wall so it catches light & never clips pier!)
    h_nrm_y = Vector((0, 1, 0))
    h_blade_dir = h_nrm_y.cross(h_axis).normalized()  # along wall X
    h_side = h_axis.cross(h_blade_dir).normalized()   # outward +Y
    h_rot = Matrix((
        (h_blade_dir.x, h_side.x, h_axis.x),
        (h_blade_dir.y, h_side.y, h_axis.y),
        (h_blade_dir.z, h_side.z, h_axis.z),
    ))
    bm_add_chamfer_box(bm_steel, h_mid - h_blade_dir * 0.105, (0.20, 0.020, 0.28), h_rot, bevel=0.006)
    bm_add_cyl_between(bm_steel, h_mid + h_blade_dir * 0.02, h_mid + h_blade_dir * 0.17 - h_axis * 0.05, 0.022, 0.004, segs=4)

    parts = [
        ("StairWall_Limestone", bm_stone, mat_stone, False),
        ("StairWall_StoneDark", bm_stone_d, mat_stone_d, False),
        ("StairWall_Quoins", bm_quoin, mat_quoin, False),
        ("StairWall_Cobble", bm_cobble, mat_cobble, False),
        ("StairWall_OakPlank", bm_oak, mat_oak, False),
        ("StairWall_OakBeam", bm_oak_d, mat_oak_d, False),
        ("StairWall_BarrelWood", bm_barrel, mat_barrel, False),
        ("StairWall_HalberdPole", bm_ash, mat_ash, True),
        ("StairWall_Steel", bm_steel, mat_steel, True),
        ("StairWall_Iron", bm_iron, mat_iron, True),
        ("StairWall_Slits", bm_slit, mat_slit, False),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("kit_city_wall_stairs", objs, mobile_target_tris=7500)


# ---------------------------------------------------------------------------
# Shared Valfoix Market Stall Frame & Scalloped Striped Awning Helper
# ---------------------------------------------------------------------------

def build_market_stall_structure(
    bm_base,
    bm_cob_a,
    bm_cob_b,
    bm_oak,
    bm_plank,
    bm_iron,
    bm_color,
    bm_cream,
    bm_gold,
    rng,
    tilted_rack=False,
    raised_riser=False,
    seed=1,
):
    """
    Build the shared 2.2u x 1.5u x 2.3u Valfoix Market Stall architecture:
      - Grounded beveled cobblestone pad (2.16 x 1.48 x 0.062)
      - Carved oak timber posts with stone plinth bases, iron straps, rafters & knee-braces
      - Draped 7-stripe scalloped canvas awning (ZERO rafter poke-through!) with golden cord trim
      - Sturdy oak merchant counter (optional angled produce rack or stepped textile riser)
    Returns (z_pad, counter_z).
    """
    z_pad = 0.062
    add_cobble_pad(bm_base, bm_cob_a, bm_cob_b, 0.0, 0.0, 2.16, 1.48, z_h=z_pad, nx=7, ny=5, seed=seed)

    px_l, px_r = -0.90, 0.90
    py_front, py_back = -0.42, 0.54
    z_front_top = 1.74
    z_back_top = 2.16

    for sx in (px_l, px_r):
        # Front & back corner oak posts seated in carved stone sockets + iron straps
        for py, z_top in [(py_front, z_front_top), (py_back, z_back_top)]:
            bm_add_chamfer_box(bm_cob_a, Vector((sx, py, z_pad + 0.055)), (0.17, 0.17, 0.11), bevel=0.014)
            bm_add_chamfer_box(bm_oak, Vector((sx, py, 0.5 * (z_pad + z_top))), (0.095, 0.095, z_top - z_pad), bevel=0.010)
            bm_add_chamfer_box(bm_iron, Vector((sx, py, z_pad + 0.14)), (0.112, 0.112, 0.028), bevel=0.004)
        # Side sloped rafters tucked strictly below canvas awning
        bm_add_beam_between(bm_oak, Vector((sx, py_front - 0.18, z_front_top - 0.11)), Vector((sx, py_back + 0.14, z_back_top + 0.01)), 0.076, 0.078)
        # Side diagonal knee-braces
        bm_add_beam_between(bm_oak, Vector((sx, py_front, z_front_top - 0.36)), Vector((sx, py_front + 0.28, z_front_top + 0.04)), 0.054, 0.056)
        bm_add_beam_between(bm_oak, Vector((sx, py_back, z_back_top - 0.36)), Vector((sx, py_back - 0.28, z_back_top - 0.15)), 0.054, 0.056)
        # Side lower tie rails
        bm_add_chamfer_box(bm_oak, Vector((sx, 0.5 * (py_front + py_back), 0.74)), (0.068, py_back - py_front, 0.072), bevel=0.007)

    # Front carved header beam, rear ridge beam, center purlin, center rafter & inward knee-braces
    bm_add_chamfer_box(bm_oak, Vector((0.0, py_front, z_front_top - 0.05)), (2.06, 0.084, 0.084), bevel=0.009)
    bm_add_chamfer_box(bm_oak, Vector((0.0, py_back, z_back_top - 0.05)), (2.06, 0.084, 0.084), bevel=0.009)
    bm_add_chamfer_box(bm_oak, Vector((0.0, 0.5 * (py_front + py_back), 0.5 * (z_front_top + z_back_top) - 0.095)), (1.92, 0.062, 0.062), bevel=0.007)
    bm_add_beam_between(bm_oak, Vector((0.0, py_front - 0.16, z_front_top - 0.11)), Vector((0.0, py_back + 0.12, z_back_top + 0.00)), 0.060, 0.062)
    for sx_s in (-1.0, 1.0):
        px = sx_s * 0.90
        bm_add_beam_between(bm_oak, Vector((px, py_front, z_front_top - 0.38)), Vector((px - sx_s * 0.30, py_front, z_front_top - 0.05)), 0.054, 0.056)
        bm_add_beam_between(bm_oak, Vector((px, py_back, z_back_top - 0.38)), Vector((px - sx_s * 0.30, py_back, z_back_top - 0.05)), 0.054, 0.056)
    # Rear horizontal rail for display & stability
    bm_add_chamfer_box(bm_oak, Vector((0.0, py_back, 1.18)), (1.80, 0.062, 0.066), bevel=0.007)

    # Draped 7-Stripe Scalloped Canvas Awning (2.20u wide X x 1.48u deep Y, peaking cleanly at Z ~ 2.30u!)
    n_stripes = 7
    aw_x0, aw_x1 = -1.10, 1.10
    aw_y_front = py_front - 0.31   # -0.73
    aw_y_back = py_back + 0.20     # +0.74 (total awning depth ~1.47u!)
    aw_z_front = z_front_top - 0.01
    aw_z_back = z_back_top + 0.11  # ridge Z = 2.30u!
    cloth_thick = 0.026

    def awning_z(x, tv):
        z_lin = aw_z_back + (aw_z_front - aw_z_back) * tv
        bay_sag = -0.020 * abs(math.sin(x * math.pi / 0.90)) * math.sin(tv * math.pi)
        slope_sag = -0.012 * math.sin(tv * math.pi)
        return z_lin + bay_sag + slope_sag + 0.036

    u_per_stripe = 4
    v_steps = 8
    stripe_w = (aw_x1 - aw_x0) / float(n_stripes)

    for si in range(n_stripes):
        tbm = bm_color if (si % 2 == 0) else bm_cream
        sx0 = aw_x0 + si * stripe_w
        sx1 = sx0 + stripe_w

        # A. Sloped main roof stripe sheet
        top_g, bot_g = [], []
        for iv in range(v_steps + 1):
            tv = iv / float(v_steps)
            vy = aw_y_back + (aw_y_front - aw_y_back) * tv
            rt, rb = [], []
            for iu in range(u_per_stripe + 1):
                tu = iu / float(u_per_stripe)
                vx = sx0 + (sx1 - sx0) * tu
                vz = awning_z(vx, tv)
                rt.append(tbm.verts.new(Vector((vx, vy, vz + cloth_thick * 0.5))))
                rb.append(tbm.verts.new(Vector((vx, vy, vz - cloth_thick * 0.5))))
            top_g.append(rt)
            bot_g.append(rb)

        for iv in range(v_steps):
            for iu in range(u_per_stripe):
                tbm.faces.new((top_g[iv][iu], top_g[iv][iu + 1], top_g[iv + 1][iu + 1], top_g[iv + 1][iu]))
                tbm.faces.new((bot_g[iv][iu + 1], bot_g[iv][iu], bot_g[iv + 1][iu], bot_g[iv + 1][iu + 1]))
        for iv in range(v_steps):
            tbm.faces.new((top_g[iv][0], top_g[iv + 1][0], bot_g[iv + 1][0], bot_g[iv][0]))
            tbm.faces.new((bot_g[iv][-1], bot_g[iv + 1][-1], top_g[iv + 1][-1], top_g[iv][-1]))
        for iu in range(u_per_stripe):
            tbm.faces.new((top_g[0][iu + 1], top_g[0][iu], bot_g[0][iu], bot_g[0][iu + 1]))
            tbm.faces.new((top_g[-1][iu], top_g[-1][iu + 1], bot_g[-1][iu + 1], bot_g[-1][iu]))

        # B. Scalloped Hanging Front Valance Flap (-Y eave) + Golden Trim Cord!
        val_segs = 8
        vf_top, vf_bot, vb_top, vb_bot = [], [], [], []
        cord_pts = []
        for iu in range(val_segs + 1):
            tu = iu / float(val_segs)
            vx = sx0 + (sx1 - sx0) * tu
            vz_top = awning_z(vx, 1.0)
            # Crisp rounded semicircular scallop per stripe
            scallop_drop = 0.145 + 0.068 * math.sin(tu * math.pi)
            vz_bot = vz_top - scallop_drop
            vf_top.append(tbm.verts.new(Vector((vx, aw_y_front - cloth_thick * 0.5, vz_top))))
            vf_bot.append(tbm.verts.new(Vector((vx, aw_y_front - cloth_thick * 0.5, vz_bot))))
            vb_top.append(tbm.verts.new(Vector((vx, aw_y_front + cloth_thick * 0.5, vz_top))))
            vb_bot.append(tbm.verts.new(Vector((vx, aw_y_front + cloth_thick * 0.5, vz_bot))))
            cord_pts.append(Vector((vx, aw_y_front - cloth_thick * 0.35, vz_bot)))

        for iu in range(val_segs):
            tbm.faces.new((vf_top[iu], vf_top[iu + 1], vf_bot[iu + 1], vf_bot[iu]))
            tbm.faces.new((vb_top[iu + 1], vb_top[iu], vb_bot[iu], vb_bot[iu + 1]))
            tbm.faces.new((vf_bot[iu], vf_bot[iu + 1], vb_bot[iu + 1], vb_bot[iu]))
            tbm.faces.new((vf_top[iu + 1], vf_top[iu], vb_top[iu], vb_top[iu + 1]))
        tbm.faces.new((vf_top[0], vf_bot[0], vb_bot[0], vb_top[0]))
        tbm.faces.new((vb_top[-1], vb_bot[-1], vf_bot[-1], vf_top[-1]))
        loft_tube(bm_gold, cord_pts, [0.011] * len(cord_pts), segs=5)

    # C. Scalloped Side Valance Flaps on -X and +X eaves!
    for side_x, x_edge in [(-1.0, aw_x0), (1.0, aw_x1)]:
        sv_segs = 10
        sf_t, sf_b, sb_t, sb_b = [], [], [], []
        sc_pts = []
        for iv in range(sv_segs + 1):
            tv = iv / float(sv_segs)
            vy = aw_y_back + (aw_y_front - aw_y_back) * tv
            vz_t = awning_z(x_edge, tv)
            drop = 0.11 + 0.045 * abs(math.sin(tv * math.pi * 4.0))
            vz_b = vz_t - drop
            sf_t.append(bm_color.verts.new(Vector((x_edge + side_x * cloth_thick * 0.45, vy, vz_t))))
            sf_b.append(bm_color.verts.new(Vector((x_edge + side_x * cloth_thick * 0.45, vy, vz_b))))
            sb_t.append(bm_color.verts.new(Vector((x_edge - side_x * cloth_thick * 0.45, vy, vz_t))))
            sb_b.append(bm_color.verts.new(Vector((x_edge - side_x * cloth_thick * 0.45, vy, vz_b))))
            sc_pts.append(Vector((x_edge + side_x * cloth_thick * 0.35, vy, vz_b)))
        for iv in range(sv_segs):
            bm_color.faces.new((sf_t[iv], sf_t[iv + 1], sf_b[iv + 1], sf_b[iv]))
            bm_color.faces.new((sb_t[iv + 1], sb_t[iv], sb_b[iv], sb_b[iv + 1]))
            bm_color.faces.new((sf_b[iv], sf_b[iv + 1], sb_b[iv + 1], sb_b[iv]))
        bm_color.faces.new((sf_t[0], sf_b[0], sb_b[0], sb_t[0]))
        bm_color.faces.new((sb_t[-1], sb_b[-1], sf_b[-1], sf_t[-1]))
        loft_tube(bm_gold, sc_pts, [0.009] * len(sc_pts), segs=4)

    # D. Sturdy Oak Merchant Counter (X: -0.88 .. +0.88, Y: -0.46 .. +0.16, top Z = 0.78)
    counter_z = 0.78
    c_y0, c_y1 = -0.46, 0.14
    c_cy = 0.5 * (c_y0 + c_y1)
    c_d = c_y1 - c_y0
    # Lower storage shelf + slatted front wooden apron panel
    bm_add_chamfer_box(bm_plank, Vector((0.0, c_cy, z_pad + 0.16)), (1.72, c_d - 0.08, 0.045), bevel=0.005)
    # 9 vertical front counter apron planks + horizontal rails
    for pi in range(9):
        px = -0.78 + pi * 0.195
        bm_add_chamfer_box(bm_plank, Vector((px, c_y0 + 0.02, 0.5 * (z_pad + counter_z))), (0.175, 0.036, counter_z - z_pad - 0.04), bevel=0.005)
    bm_add_chamfer_box(bm_oak, Vector((0.0, c_y0 + 0.005, z_pad + 0.09)), (1.76, 0.052, 0.068), bevel=0.006)
    bm_add_chamfer_box(bm_oak, Vector((0.0, c_y0 + 0.005, counter_z - 0.07)), (1.78, 0.056, 0.068), bevel=0.006)
    # Side counter modesty panels
    for sx in (-0.86, 0.86):
        bm_add_chamfer_box(bm_plank, Vector((sx, c_cy, 0.5 * (z_pad + counter_z))), (0.040, c_d - 0.04, counter_z - z_pad - 0.04), bevel=0.005)
    # Thick planked oak tabletop
    for ti in range(4):
        ty = c_y0 - 0.02 + (ti + 0.5) * ((c_d + 0.08) / 4.0)
        bm_add_chamfer_box(bm_plank, Vector((0.0, ty, counter_z)), (1.84, (c_d + 0.08) / 4.0 - 0.012, 0.048), bevel=0.006)

    if tilted_rack:
        # Angled rear display timber riser wedge (so produce crates tilt ~15 deg forward toward shoppers!)
        bm_add_chamfer_box(bm_oak, Vector((0.0, c_y1 - 0.06, counter_z + 0.085)), (1.76, 0.12, 0.13), bevel=0.008)
        # Front lip rail stopping tilted crates from sliding off
        bm_add_chamfer_box(bm_oak, Vector((0.0, c_y0 - 0.03, counter_z + 0.036)), (1.80, 0.042, 0.044), bevel=0.006)

    if raised_riser:
        # Clean stepped rear display shelf for tall textiles & amphorae
        bm_add_chamfer_box(bm_plank, Vector((0.0, c_y1 - 0.07, counter_z + 0.13)), (1.74, 0.24, 0.042), bevel=0.006)
        for rx in (-0.72, 0.0, 0.72):
            bm_add_chamfer_box(bm_oak, Vector((rx, c_y1 - 0.07, counter_z + 0.065)), (0.065, 0.20, 0.11), bevel=0.005)

    return z_pad, counter_z


def add_slatted_crate_shell(bm_crate, center, size=(0.38, 0.30, 0.13), rot_mat3=None):
    """Build an open wooden slatted market display crate ready to hold custom wares."""
    c = Vector(center)
    rm = rot_mat3 if rot_mat3 is not None else Matrix.Identity(3)
    w, d, h = size
    thick = 0.020
    bm_add_chamfer_box(bm_crate, c + (rm @ Vector((0, 0, thick * 0.5))), (w, d, thick), rm, bevel=0.004)
    for sy in (-1.0, 1.0):
        for rz in (h * 0.30, h * 0.76):
            bm_add_plain_box(bm_crate, c + (rm @ Vector((0, sy * (d * 0.5 - thick * 0.5), rz))), (w, thick, h * 0.38), rm)
    for sx in (-1.0, 1.0):
        for rz in (h * 0.30, h * 0.76):
            bm_add_plain_box(bm_crate, c + (rm @ Vector((sx * (w * 0.5 - thick * 0.5), 0, rz))), (thick, d - thick * 1.4, h * 0.38), rm)
        for sy in (-1.0, 1.0):
            bm_add_plain_box(bm_crate, c + (rm @ Vector((sx * (w * 0.5 - 0.014), sy * (d * 0.5 - 0.014), h * 0.5))), (0.028, 0.028, h), rm)


# ===========================================================================
# 4. KIT_MARKET_STALL_GREEN — Vibrant Green-and-Cream Produce Stall (2.2 x 1.5 x 2.3)
# ===========================================================================

def build_kit_market_stall_green():
    clear_scene()
    rng = random.Random(2401)
    objs = []

    # Vibrant Valfoix Green-and-Cream Greengrocer Palette (concept_v2_05a!)
    mat_base = make_pbr_mat("MktG_BaseStone", "#6e6860", roughness=0.88, mobile_mat_type=0)
    mat_cob_a = make_pbr_mat("MktG_CobbleA", "#8b8376", roughness=0.85, mobile_mat_type=0)
    mat_cob_b = make_pbr_mat("MktG_CobbleB", "#766f65", roughness=0.87, mobile_mat_type=0)
    mat_oak = make_pbr_mat("MktG_OakFrame", "#4c3523", roughness=0.80, mobile_mat_type=0)
    mat_plank = make_pbr_mat("MktG_CounterWood", "#6e4f33", roughness=0.81, mobile_mat_type=0)
    mat_crate = make_pbr_mat("MktG_CrateWood", "#8c6943", roughness=0.84, mobile_mat_type=0)
    mat_green = make_pbr_mat("MktG_AwningGreen", "#2e6d36", roughness=0.84, mobile_mat_type=0)
    mat_cream = make_pbr_mat("MktG_AwningCream", "#ece0c6", roughness=0.85, mobile_mat_type=0)
    mat_gold = make_pbr_mat("MktG_TrimGold", "#d4a43b", roughness=0.74, mobile_mat_type=0)
    mat_iron = make_pbr_mat("MktG_Iron", "#2b2d33", metallic=0.82, roughness=0.38, mobile_mat_type=1)
    # Fresh produce materials (matte organic roughness!)
    mat_cab_out = make_pbr_mat("MktG_CabbageOuter", "#3d7f32", roughness=0.76, mobile_mat_type=0)
    mat_cab_in = make_pbr_mat("MktG_CabbageHeart", "#86b84b", roughness=0.74, mobile_mat_type=0)
    mat_onion_a = make_pbr_mat("MktG_OnionGold", "#cc8c2e", roughness=0.72, mobile_mat_type=0)
    mat_onion_b = make_pbr_mat("MktG_OnionCopper", "#b36c22", roughness=0.74, mobile_mat_type=0)
    mat_leek_w = make_pbr_mat("MktG_LeekWhite", "#ece9d8", roughness=0.76, mobile_mat_type=0)
    mat_herb_d = make_pbr_mat("MktG_HerbDark", "#2f6629", roughness=0.82, mobile_mat_type=0)
    mat_herb_l = make_pbr_mat("MktG_HerbBright", "#599438", roughness=0.80, mobile_mat_type=0)
    mat_burlap = make_pbr_mat("MktG_Burlap", "#a68d63", roughness=0.90, mobile_mat_type=0)
    mat_rope = make_pbr_mat("MktG_Rope", "#bfa372", roughness=0.88, mobile_mat_type=0)

    bm_base = bmesh.new()
    bm_cob_a = bmesh.new()
    bm_cob_b = bmesh.new()
    bm_oak = bmesh.new()
    bm_plank = bmesh.new()
    bm_crate = bmesh.new()
    bm_green = bmesh.new()
    bm_cream = bmesh.new()
    bm_gold = bmesh.new()
    bm_iron = bmesh.new()
    bm_cab_out = bmesh.new()
    bm_cab_in = bmesh.new()
    bm_onion_a = bmesh.new()
    bm_onion_b = bmesh.new()
    bm_leek_w = bmesh.new()
    bm_herb_d = bmesh.new()
    bm_herb_l = bmesh.new()
    bm_burlap = bmesh.new()
    bm_rope = bmesh.new()

    z_pad, counter_z = build_market_stall_structure(
        bm_base, bm_cob_a, bm_cob_b, bm_oak, bm_plank, bm_iron,
        bm_green, bm_cream, bm_gold, rng=rng, tilted_rack=True, raised_riser=False, seed=2401,
    )

    # 1. Four Tilted Wooden Display Crates on the Angled Produce Counter!
    # Tilt ~15 deg forward toward -Y shoppers so all produce shines in isometric view!
    tilt_rm = Matrix.Rotation(math.radians(-15.0), 3, "X")
    crate_y = -0.15
    crate_z = counter_z + 0.088
    crate_size = (0.39, 0.36, 0.13)

    # --- Crate 1 (Far Left, x = -0.65): Bright Green Sculpted Leafy Cabbages! ---
    c1 = Vector((-0.65, crate_y, crate_z))
    add_slatted_crate_shell(bm_crate, c1, crate_size, tilt_rm)
    for ix in range(3):
        for iy in range(2):
            lx = -0.115 + ix * 0.115 + rng.uniform(-0.008, 0.008)
            ly = -0.075 + iy * 0.145 + rng.uniform(-0.008, 0.008)
            lz = 0.118 + (0.024 if ix == 1 else 0.0)
            cp = c1 + (tilt_rm @ Vector((lx, ly, lz)))
            # Pale-lime cabbage heart + 4 overlapping outer emerald crinkled leaf lobes
            bm_add_icosphere(bm_cab_in, cp, 0.062, (1.0, 1.0, 0.94), tilt_rm, subdivs=1)
            for li in range(4):
                la = li * (math.pi * 0.5) + rng.uniform(-0.25, 0.25)
                l_off = tilt_rm @ Vector((math.cos(la) * 0.030, math.sin(la) * 0.030, -0.006))
                bm_add_icosphere(bm_cab_out, cp + l_off, 0.052, (1.12, 0.85, 0.94), tilt_rm @ rot_deg(0, 0, math.degrees(la)), subdivs=1)
    # Two overflowing top cabbages perched proudly on the pile
    for tcx, tcy, tcz in [(-0.05, 0.01, 0.188), (0.06, -0.02, 0.182)]:
        cp_top = c1 + (tilt_rm @ Vector((tcx, tcy, tcz)))
        bm_add_icosphere(bm_cab_in, cp_top, 0.060, (1.0, 1.0, 0.94), tilt_rm, subdivs=1)
        for li in range(4):
            la = li * (math.pi * 0.5) + 0.4
            bm_add_icosphere(bm_cab_out, cp_top + (tilt_rm @ Vector((math.cos(la) * 0.030, math.sin(la) * 0.030, -0.008))), 0.050, (1.1, 0.84, 0.92), tilt_rm, subdivs=1)

    # --- Crate 2 (Center-Left, x = -0.22): Plump Golden-Amber Onions! ---
    c2 = Vector((-0.22, crate_y, crate_z))
    add_slatted_crate_shell(bm_crate, c2, crate_size, tilt_rm)
    for layer, (nx, ny, lz_b) in enumerate([(4, 3, 0.072), (3, 2, 0.125), (2, 1, 0.168)]):
        for ix in range(nx):
            for iy in range(ny):
                lx = -((nx - 1) * 0.5) * 0.084 + ix * 0.084 + rng.uniform(-0.008, 0.008)
                ly = -((ny - 1) * 0.5) * 0.088 + iy * 0.088 + rng.uniform(-0.008, 0.008)
                op = c2 + (tilt_rm @ Vector((lx, ly, lz_b + rng.uniform(-0.006, 0.008))))
                obm = bm_onion_a if ((ix + iy + layer) % 2 == 0) else bm_onion_b
                bm_add_icosphere(obm, op, 0.044 * rng.uniform(0.92, 1.08), (1.02, 1.02, 0.88), tilt_rm, subdivs=1)
                # Little pinched golden-tan onion sprout tip
                bm_add_cyl_between(bm_rope, op + (tilt_rm @ Vector((0, 0, 0.032))), op + (tilt_rm @ Vector((0, 0, 0.068))), 0.012, 0.004, segs=5)

    # --- Crate 3 (Center-Right, x = +0.22): Bundled Crisp Fresh White-and-Green Leeks! ---
    c3 = Vector((0.22, crate_y, crate_z))
    add_slatted_crate_shell(bm_crate, c3, crate_size, tilt_rm)
    for row_z, n_leeks in [(0.072, 6), (0.115, 5), (0.152, 4)]:
        for li in range(n_leeks):
            lx = -((n_leeks - 1) * 0.5) * 0.056 + li * 0.056 + rng.uniform(-0.006, 0.006)
            p0 = c3 + (tilt_rm @ Vector((lx, -0.15, row_z)))
            p_mid = c3 + (tilt_rm @ Vector((lx, 0.02, row_z + 0.010)))
            p_top = c3 + (tilt_rm @ Vector((lx, 0.18, row_z + 0.026)))
            # Crisp white leek bulb stalk
            bm_add_cyl_between(bm_leek_w, p0, p_mid, 0.024, 0.021, segs=6)
            # Fanned dark-green leafy tops
            bm_add_cyl_between(bm_cab_out, p_mid, p_top, 0.022, 0.034, segs=6)
            bm_add_plain_box(bm_herb_l, p_top + (tilt_rm @ Vector((0.008, 0.03, 0.008))), (0.042, 0.075, 0.014), tilt_rm @ rot_deg(8, 0, rng.uniform(-12, 12)))
    # Twine band tying the leek bundle
    bm_add_plain_box(bm_rope, c3 + (tilt_rm @ Vector((0.0, -0.02, 0.14))), (0.31, 0.018, 0.055), tilt_rm)

    # --- Crate 4 (Far Right, x = +0.65): Lush Fragrant Fresh Herbs & Leafy Greens! ---
    c4 = Vector((0.65, crate_y, crate_z))
    add_slatted_crate_shell(bm_crate, c4, crate_size, tilt_rm)
    for bi in range(18):
        lx = rng.uniform(-0.135, 0.135)
        ly = rng.uniform(-0.115, 0.115)
        lz = rng.uniform(0.110, 0.195)
        hp = c4 + (tilt_rm @ Vector((lx, ly, lz)))
        hbm = bm_herb_d if (bi % 3 == 0) else (bm_herb_l if bi % 3 == 1 else bm_cab_in)
        bm_add_icosphere(hbm, hp, rng.uniform(0.048, 0.068), (1.18, 0.95, 0.88), tilt_rm @ rot_deg(rng.uniform(-20, 20), 0, rng.uniform(0, 180)), subdivs=1)
    # Tied rosemary/parsley sprigs peeking out over front edge
    for sx_h in (-0.09, 0.0, 0.09):
        bm_add_cyl_between(bm_herb_d, c4 + (tilt_rm @ Vector((sx_h, -0.06, 0.16))), c4 + (tilt_rm @ Vector((sx_h, -0.22, 0.19))), 0.018, 0.028, segs=5)
        bm_add_plain_box(bm_rope, c4 + (tilt_rm @ Vector((sx_h, -0.10, 0.17))), (0.042, 0.016, 0.036), tilt_rm)

    # 2. Foreground & Side Cobblestone Storytelling Props: Burlap Sacks + Floor Harvest Crate!
    # Left front open burlap sack overflowing with golden onions!
    add_burlap_sack(bm_burlap, bm_rope, bm_onion_a, Vector((-0.74, -0.56, z_pad)), radius=0.16, height=0.38, yaw_deg=18.0, is_open=True, seed=241)
    # Extra onion bulbs cresting the open sack mouth
    for oi in range(5):
        oa = oi * 1.25
        bm_add_icosphere(bm_onion_b if oi % 2 == 0 else bm_onion_a, Vector((-0.74 + math.cos(oa) * 0.055, -0.56 + math.sin(oa) * 0.050, z_pad + 0.365)), 0.034, (1.0, 1.0, 0.88), subdivs=1)
    # Tied closed burlap sack beside it
    add_burlap_sack(bm_burlap, bm_rope, None, Vector((-0.44, -0.58, z_pad)), radius=0.145, height=0.35, yaw_deg=-24.0, is_open=False, seed=242)

    # Right front ground harvest crate brimming with bright green cabbages!
    gc = Vector((0.64, -0.57, z_pad))
    gc_rm = rot_deg(0, 0, -14.0)
    add_slatted_crate_shell(bm_crate, gc, (0.38, 0.28, 0.17), gc_rm)
    for ix, iy, lz in [(-0.09, -0.04, 0.13), (0.08, -0.03, 0.13), (0.0, 0.04, 0.16)]:
        gp = gc + (gc_rm @ Vector((ix, iy, lz)))
        bm_add_icosphere(bm_cab_in, gp, 0.062, (1.0, 1.0, 0.92), gc_rm, subdivs=1)
        for li in range(4):
            la = li * math.pi * 0.5 + 0.3
            bm_add_icosphere(bm_cab_out, gp + Vector((math.cos(la) * 0.032, math.sin(la) * 0.032, -0.008)), 0.050, (1.1, 0.85, 0.92), subdivs=1)

    # Under-counter backup crate & sack (visible from rear & side 3/4 angles!)
    add_burlap_sack(bm_burlap, bm_rope, None, Vector((0.0, -0.14, z_pad + 0.18)), radius=0.16, height=0.34, yaw_deg=10.0, is_open=False, seed=243)
    add_slatted_crate_shell(bm_crate, Vector((-0.46, -0.14, z_pad + 0.18)), (0.36, 0.28, 0.16))

    # 3. Hanging Dried Herb & Onion Bundles dangling from front oak header beam corners!
    for sx_h, h_seed in [(-0.76, 1), (0.76, 2)]:
        tp = Vector((sx_h, -0.44, 1.66))
        bm_add_cyl_between(bm_rope, tp, tp - Vector((0, 0, 0.14)), 0.012, 0.014, segs=5)
        for bi in range(4):
            ang = bi * 1.57 + h_seed
            bp = tp + Vector((math.cos(ang) * 0.030, math.sin(ang) * 0.030, -0.22 - (bi % 2) * 0.04))
            bm_add_icosphere(bm_herb_d if bi % 2 == 0 else bm_herb_l, bp, 0.048, (0.82, 0.82, 1.55), subdivs=1)

    parts = [
        ("MktG_BaseStone", bm_base, mat_base, False),
        ("MktG_CobbleA", bm_cob_a, mat_cob_a, False),
        ("MktG_CobbleB", bm_cob_b, mat_cob_b, False),
        ("MktG_OakFrame", bm_oak, mat_oak, False),
        ("MktG_CounterWood", bm_plank, mat_plank, False),
        ("MktG_CrateWood", bm_crate, mat_crate, False),
        ("MktG_AwningGreen", bm_green, mat_green, True),
        ("MktG_AwningCream", bm_cream, mat_cream, True),
        ("MktG_TrimGold", bm_gold, mat_gold, True),
        ("MktG_Iron", bm_iron, mat_iron, True),
        ("MktG_CabbageOuter", bm_cab_out, mat_cab_out, True),
        ("MktG_CabbageHeart", bm_cab_in, mat_cab_in, True),
        ("MktG_OnionGold", bm_onion_a, mat_onion_a, True),
        ("MktG_OnionCopper", bm_onion_b, mat_onion_b, True),
        ("MktG_LeekWhite", bm_leek_w, mat_leek_w, True),
        ("MktG_HerbDark", bm_herb_d, mat_herb_d, True),
        ("MktG_HerbBright", bm_herb_l, mat_herb_l, True),
        ("MktG_Burlap", bm_burlap, mat_burlap, True),
        ("MktG_Rope", bm_rope, mat_rope, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("kit_market_stall_green", objs, mobile_target_tris=7500)


# ===========================================================================
# 5. KIT_MARKET_STALL_BLUE — Vibrant Blue-and-Cream Draper/Spice/Pottery Stall (2.2 x 1.5 x 2.3)
# ===========================================================================

def add_cloth_bolt(bm_cloth, bm_tie, center, length=0.38, radius=0.068, yaw_deg=0.0, pitch_deg=0.0):
    """Sculpt a neatly rolled & tied medieval bolt of dyed wool cloth."""
    c = Vector(center)
    rm = rot_deg(pitch_deg, 0.0, yaw_deg)
    p0 = c + (rm @ Vector((-length * 0.5, 0, 0)))
    p1 = c + (rm @ Vector((length * 0.5, 0, 0)))
    bm_add_cyl_between(bm_cloth, p0, p1, radius, radius, segs=10)
    # Hemp ribbon band cinched around bolt center
    bm_add_cyl_between(bm_tie, c + (rm @ Vector((-0.022, 0, 0))), c + (rm @ Vector((0.022, 0, 0))), radius * 1.05, radius * 1.05, segs=10)


def add_wooden_spice_bowl(bm_bowl, bm_spice, bm_scoop, base_pos, radius=0.105, height=0.072, yaw_deg=0.0):
    """Lathe-turned wooden spice bowl overflowing with a conical mound of rich medieval spice + wooden scoop."""
    c = Vector(base_pos)
    segs = 12
    profile = [
        (0.00, radius * 0.62),
        (height * 0.35, radius * 0.94),
        (height * 0.85, radius * 1.02),
        (height, radius * 0.98),
        (height, radius * 0.84),
        (height * 0.72, radius * 0.78),
    ]
    v_rings = []
    for pz, pr in profile:
        v_rings.append([
            bm_bowl.verts.new(c + Vector((math.cos(2.0 * math.pi * k / segs) * pr, math.sin(2.0 * math.pi * k / segs) * pr, pz)))
            for k in range(segs)
        ])
    for ri in range(len(v_rings) - 1):
        ra, rb = v_rings[ri], v_rings[ri + 1]
        for k in range(segs):
            nk = (k + 1) % segs
            bm_bowl.faces.new((ra[k], ra[nk], rb[nk], rb[k]))
    bm_bowl.faces.new(list(reversed(v_rings[0])))
    bm_bowl.faces.new(v_rings[-1])

    # Conical overflowing spice mound
    bm_add_icosphere(bm_spice, c + Vector((0, 0, height * 0.94)), radius * 0.86, (1.0, 1.0, 0.68), subdivs=1)

    # Tiny wooden spice scoop tucked into the mound
    if bm_scoop is not None:
        rm = rot_deg(0, 0, yaw_deg)
        s0 = c + (rm @ Vector((0.01, 0.0, height * 1.04)))
        s1 = c + (rm @ Vector((radius * 1.15, 0.0, height * 1.48)))
        bm_add_cyl_between(bm_scoop, s0, s1, 0.011, 0.008, segs=5)


def add_wicker_basket(bm_wicker_a, bm_wicker_b, base_pos, radius=0.17, height=0.26, yaw_deg=0.0):
    """Sculpt a woven medieval wicker market basket with alternating horizontal weave rings and braided rim."""
    c = Vector(base_pos)
    segs = 12
    n_rings = 5
    for ri in range(n_rings):
        z0 = height * (ri / float(n_rings))
        z1 = height * ((ri + 1) / float(n_rings))
        r0 = radius * (0.76 + 0.24 * (ri / float(n_rings)))
        r1 = radius * (0.76 + 0.24 * ((ri + 1) / float(n_rings)))
        tbm = bm_wicker_a if (ri % 2 == 0) else bm_wicker_b
        bm_add_cyl_between(tbm, c + Vector((0, 0, z0)), c + Vector((0, 0, z1)), r0, r1, segs=segs, cap=(ri == 0))
    # Thick rolled braided rim collar
    rim_pts = [
        c + Vector((math.cos(2.0 * math.pi * k / 12.0) * radius * 1.02, math.sin(2.0 * math.pi * k / 12.0) * radius * 1.02, height))
        for k in range(13)
    ]
    loft_tube(bm_wicker_b, rim_pts, [0.020] * len(rim_pts), segs=6, cap_start=False, cap_end=False)


def build_kit_market_stall_blue():
    clear_scene()
    rng = random.Random(2501)
    objs = []

    # Vibrant Valfoix Royal-Blue-and-Cream Draper/Pottery/Spice Palette (concept_v2_05a!)
    mat_base = make_pbr_mat("MktB_BaseStone", "#6e6860", roughness=0.88, mobile_mat_type=0)
    mat_cob_a = make_pbr_mat("MktB_CobbleA", "#8b8376", roughness=0.85, mobile_mat_type=0)
    mat_cob_b = make_pbr_mat("MktB_CobbleB", "#766f65", roughness=0.87, mobile_mat_type=0)
    mat_oak = make_pbr_mat("MktB_OakFrame", "#453020", roughness=0.80, mobile_mat_type=0)
    mat_plank = make_pbr_mat("MktB_CounterWood", "#6b4c30", roughness=0.81, mobile_mat_type=0)
    mat_blue = make_pbr_mat("MktB_AwningBlue", "#24508f", roughness=0.84, mobile_mat_type=0)
    mat_cream = make_pbr_mat("MktB_AwningCream", "#ece0c6", roughness=0.85, mobile_mat_type=0)
    mat_gold = make_pbr_mat("MktB_TrimGold", "#d4a43b", roughness=0.74, mobile_mat_type=0)
    mat_iron = make_pbr_mat("MktB_Iron", "#2b2d33", metallic=0.82, roughness=0.38, mobile_mat_type=1)
    # Folded wool cloth bolts
    mat_crimson = make_pbr_mat("MktB_WoolCrimson", "#912328", roughness=0.86, mobile_mat_type=0)
    mat_indigo = make_pbr_mat("MktB_WoolIndigo", "#243866", roughness=0.86, mobile_mat_type=0)
    mat_saffron = make_pbr_mat("MktB_WoolSaffron", "#cc952b", roughness=0.84, mobile_mat_type=0)
    # Glazed terracotta amphorae & ceramic jugs (slightly satin-matte glaze ~0.72)
    mat_clay_a = make_pbr_mat("MktB_Terracotta", "#b05332", roughness=0.72, mobile_mat_type=0)
    mat_clay_b = make_pbr_mat("MktB_GlazeTeal", "#3c6873", roughness=0.72, mobile_mat_type=0)
    # Spices & bowls & wicker
    mat_bowl = make_pbr_mat("MktB_BowlWood", "#543822", roughness=0.78, mobile_mat_type=0)
    mat_sp_red = make_pbr_mat("MktB_SpicePaprika", "#ba351a", roughness=0.88, mobile_mat_type=0)
    mat_sp_yel = make_pbr_mat("MktB_SpiceSaffron", "#e2a622", roughness=0.86, mobile_mat_type=0)
    mat_sp_plm = make_pbr_mat("MktB_SpiceClove", "#6e3b5c", roughness=0.88, mobile_mat_type=0)
    mat_wick_a = make_pbr_mat("MktB_WickerLight", "#b08c54", roughness=0.88, mobile_mat_type=0)
    mat_wick_b = make_pbr_mat("MktB_WickerDark", "#8c693a", roughness=0.90, mobile_mat_type=0)

    bm_base = bmesh.new()
    bm_cob_a = bmesh.new()
    bm_cob_b = bmesh.new()
    bm_oak = bmesh.new()
    bm_plank = bmesh.new()
    bm_blue = bmesh.new()
    bm_cream = bmesh.new()
    bm_gold = bmesh.new()
    bm_iron = bmesh.new()
    bm_crimson = bmesh.new()
    bm_indigo = bmesh.new()
    bm_saffron = bmesh.new()
    bm_clay_a = bmesh.new()
    bm_clay_b = bmesh.new()
    bm_bowl = bmesh.new()
    bm_sp_red = bmesh.new()
    bm_sp_yel = bmesh.new()
    bm_sp_plm = bmesh.new()
    bm_wick_a = bmesh.new()
    bm_wick_b = bmesh.new()

    z_pad, counter_z = build_market_stall_structure(
        bm_base, bm_cob_a, bm_cob_b, bm_oak, bm_plank, bm_iron,
        bm_blue, bm_cream, bm_gold, rng=rng, tilted_rack=False, raised_riser=True, seed=2501,
    )
    top_z = counter_z + 0.026
    riser_z = counter_z + 0.152

    # 1. Folded & Rolled Bolts of Crimson, Indigo & Saffron Wool Cloth (Left Half of Counter + Riser!)
    # Pyramid stack of rolled bolts on the left counter & stepped riser
    add_cloth_bolt(bm_crimson, bm_gold, Vector((-0.60, -0.02, riser_z + 0.068)), length=0.42, radius=0.068, yaw_deg=6.0)
    add_cloth_bolt(bm_indigo, bm_cream, Vector((-0.58, 0.11, riser_z + 0.068)), length=0.40, radius=0.066, yaw_deg=-4.0)
    add_cloth_bolt(bm_saffron, bm_crimson, Vector((-0.59, 0.05, riser_z + 0.184)), length=0.38, radius=0.064, yaw_deg=2.0)

    # Folded rectangular wool cloth stacks on front-left counter
    bm_add_chamfer_box(bm_indigo, Vector((-0.62, -0.26, top_z + 0.045)), (0.34, 0.24, 0.088), rot_deg(0, 0, 5.0), bevel=0.016)
    bm_add_chamfer_box(bm_crimson, Vector((-0.61, -0.26, top_z + 0.125)), (0.31, 0.22, 0.075), rot_deg(0, 0, -4.0), bevel=0.016)
    bm_add_chamfer_box(bm_cream, Vector((-0.60, -0.26, top_z + 0.188)), (0.27, 0.19, 0.054), rot_deg(0, 0, 8.0), bevel=0.014)

    # Graceful Draped Crimson Wool Cloth Swatch cascading over the front-left counter edge!
    d_rows, d_cols = 7, 5
    d_thick = 0.016
    df_g, db_g = [], []
    for r in range(d_rows):
        tv = r / float(d_rows - 1)
        rf, rb = [], []
        for c in range(d_cols):
            tu = (c / float(d_cols - 1)) * 2.0 - 1.0
            vx = -0.62 + tu * 0.14
            if tv < 0.35:
                # Across counter top toward front lip
                st = tv / 0.35
                vy = -0.34 - st * 0.16
                vz = top_z + 0.018
            else:
                # Hanging down over counter apron with soft ripples
                st = (tv - 0.35) / 0.65
                vy = -0.50 - 0.018 * math.sin(st * math.pi) - 0.010 * math.cos(tu * math.pi * 2.0) * st
                vz = top_z + 0.015 - st * 0.42
            rf.append(bm_crimson.verts.new(Vector((vx, vy - d_thick * 0.5, vz))))
            rb.append(bm_crimson.verts.new(Vector((vx, vy + d_thick * 0.5, vz))))
        df_g.append(rf)
        db_g.append(rb)
    for r in range(d_rows - 1):
        for c in range(d_cols - 1):
            bm_crimson.faces.new((df_g[r][c], df_g[r][c + 1], df_g[r + 1][c + 1], df_g[r + 1][c]))
            bm_crimson.faces.new((db_g[r][c + 1], db_g[r][c], db_g[r + 1][c], db_g[r + 1][c + 1]))
    for r in range(d_rows - 1):
        bm_crimson.faces.new((df_g[r][0], df_g[r + 1][0], db_g[r + 1][0], db_g[r][0]))
        bm_crimson.faces.new((db_g[r][-1], db_g[r + 1][-1], df_g[r + 1][-1], df_g[r][-1]))
    for c in range(d_cols - 1):
        bm_crimson.faces.new((df_g[0][c + 1], df_g[0][c], db_g[0][c], db_g[0][c + 1]))
        bm_crimson.faces.new((df_g[-1][c], df_g[-1][c + 1], db_g[-1][c + 1], db_g[-1][c]))

    # 2. Four Turned Wooden Spice Bowls heaped with Saffron, Paprika, Turmeric & Clove Spices (Front-Center!)
    spice_specs = [
        ((-0.24, -0.32, top_z), 0.100, bm_sp_yel, 22.0),
        ((-0.02, -0.30, top_z), 0.105, bm_sp_red, -18.0),
        ((0.20, -0.32, top_z), 0.100, bm_sp_plm, 35.0),
        ((-0.13, -0.10, top_z), 0.095, bm_saffron, -40.0),
    ]
    for spos, srad, sbm, syaw in spice_specs:
        add_wooden_spice_bowl(bm_bowl, sbm, bm_plank, Vector(spos), radius=srad, height=0.070, yaw_deg=syaw)

    # 3. Glazed Terracotta Amphorae & Handled Ceramic Jugs (Right Counter + Riser + Ground!)
    add_terracotta_amphora(bm_clay_a, Vector((0.56, 0.06, riser_z)), scale=0.88, yaw_deg=18.0)
    add_terracotta_amphora(bm_clay_b, Vector((0.30, 0.07, riser_z)), scale=0.72, yaw_deg=-25.0)
    add_terracotta_amphora(bm_clay_a, Vector((0.58, -0.24, top_z)), scale=0.66, yaw_deg=42.0)
    # Tall showcase terracotta wine amphora standing on cobblestones beside right post!
    add_terracotta_amphora(bm_clay_a, Vector((0.76, -0.58, z_pad)), scale=1.12, yaw_deg=-15.0)
    add_terracotta_amphora(bm_clay_b, Vector((0.50, -0.60, z_pad)), scale=0.78, yaw_deg=30.0)

    # 4. Woven Wicker Baskets on the Cobblestones (Front-Left & Center-Right!)
    # Basket 1 (front-left) overflowing with rolled cream & indigo linen skeins!
    b1 = Vector((-0.24, -0.58, z_pad))
    add_wicker_basket(bm_wick_a, bm_wick_b, b1, radius=0.175, height=0.25)
    add_cloth_bolt(bm_cream, bm_blue, b1 + Vector((-0.05, 0.0, 0.25)), length=0.24, radius=0.052, yaw_deg=65.0, pitch_deg=26.0)
    add_cloth_bolt(bm_indigo, bm_gold, b1 + Vector((0.05, 0.02, 0.27)), length=0.25, radius=0.050, yaw_deg=-40.0, pitch_deg=-22.0)

    # Basket 2 (under-counter / side) filled with warm saffron spice & small ceramic jar
    b2 = Vector((0.14, -0.58, z_pad))
    add_wicker_basket(bm_wick_b, bm_wick_a, b2, radius=0.145, height=0.21)
    bm_add_icosphere(bm_sp_yel, b2 + Vector((0, 0, 0.20)), 0.12, (1.0, 1.0, 0.56), subdivs=1)

    # Two softly draped wool cloth lengths (indigo & crimson) hanging over the rear oak rail!
    for cx_sw, w_sw, h_sw, sbm in [(-0.24, 0.34, 0.48, bm_indigo), (0.24, 0.30, 0.42, bm_crimson)]:
        # Folded saddle over rail + thin front & back hanging cloth leaves with golden hem stripe
        bm_add_chamfer_box(sbm, Vector((cx_sw, 0.54, 1.215)), (w_sw, 0.086, 0.036), bevel=0.010)
        for dy_l in (-0.042, 0.042):
            bm_add_chamfer_box(sbm, Vector((cx_sw, 0.54 + dy_l, 1.21 - h_sw * 0.5)), (w_sw, 0.018, h_sw), bevel=0.005)
            bm_add_plain_box(bm_gold, Vector((cx_sw, 0.54 + dy_l + (0.011 if dy_l > 0 else -0.011), 1.21 - h_sw + 0.05)), (w_sw - 0.01, 0.008, 0.028))

    parts = [
        ("MktB_BaseStone", bm_base, mat_base, False),
        ("MktB_CobbleA", bm_cob_a, mat_cob_a, False),
        ("MktB_CobbleB", bm_cob_b, mat_cob_b, False),
        ("MktB_OakFrame", bm_oak, mat_oak, False),
        ("MktB_CounterWood", bm_plank, mat_plank, False),
        ("MktB_AwningBlue", bm_blue, mat_blue, True),
        ("MktB_AwningCream", bm_cream, mat_cream, True),
        ("MktB_TrimGold", bm_gold, mat_gold, True),
        ("MktB_Iron", bm_iron, mat_iron, True),
        ("MktB_WoolCrimson", bm_crimson, mat_crimson, True),
        ("MktB_WoolIndigo", bm_indigo, mat_indigo, True),
        ("MktB_WoolSaffron", bm_saffron, mat_saffron, True),
        ("MktB_Terracotta", bm_clay_a, mat_clay_a, True),
        ("MktB_GlazeTeal", bm_clay_b, mat_clay_b, True),
        ("MktB_BowlWood", bm_bowl, mat_bowl, True),
        ("MktB_SpicePaprika", bm_sp_red, mat_sp_red, True),
        ("MktB_SpiceSaffron", bm_sp_yel, mat_sp_yel, True),
        ("MktB_SpiceClove", bm_sp_plm, mat_sp_plm, True),
        ("MktB_WickerLight", bm_wick_a, mat_wick_a, True),
        ("MktB_WickerDark", bm_wick_b, mat_wick_b, True),
    ]
    for name, bm, mat, sm in parts:
        if len(bm.verts) > 0:
            objs.append(make_bmesh_obj(name, bm, mat, smooth=sm))
        else:
            bm.free()

    export_and_verify_terrain("kit_market_stall_blue", objs, mobile_target_tris=7500)


# ---------------------------------------------------------------------------
# Entrypoint with Optional CLI Target Filtering
# ---------------------------------------------------------------------------

BUILDERS = {
    "kit_toll_gatehouse_arch": build_kit_toll_gatehouse_arch,
    "kit_city_wall_catwalk": build_kit_city_wall_catwalk,
    "kit_city_wall_stairs": build_kit_city_wall_stairs,
    "kit_market_stall_green": build_kit_market_stall_green,
    "kit_market_stall_blue": build_kit_market_stall_blue,
}

ALIASES = {
    "toll": "kit_toll_gatehouse_arch",
    "gatehouse": "kit_toll_gatehouse_arch",
    "catwalk": "kit_city_wall_catwalk",
    "wall": "kit_city_wall_catwalk",
    "stairs": "kit_city_wall_stairs",
    "green": "kit_market_stall_green",
    "blue": "kit_market_stall_blue",
}


if __name__ == "__main__":
    raw_args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else list(BUILDERS.keys())
    targets = []
    for a in raw_args:
        key = ALIASES.get(a, a)
        if key in BUILDERS and key not in targets:
            targets.append(key)
    for t in targets:
        print(f"\n=== Building {t} ===")
        BUILDERS[t]()
    print("\n[KIT BATCH 2] All requested Valfoix & Switchback Kit models built, exported & QA-rendered!")
