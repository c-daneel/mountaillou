"""
MONTAILLOU: THE SEVEN HEARTHS — Studio 12-Plate 3D Pose & Animation Review Compositor
Assembles the actual rendered 3D Blender pose tiles from scratch/anim_tiles/ into 12 crisp
studio-labeled 16:9 PNG review plates matching the 12 Concept Art Bible plates 1:1!
"""

import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ART_DIR = r"C:\Users\sicky\.gemini\antigravity\brain\b4e86e6d-1ca4-4c1c-a8e9-583766a21fcd"
TILES_DIR = os.path.join(ART_DIR, "scratch", "anim_tiles")
OUT_DIR = ART_DIR

BG_DARK = (34, 33, 31)
PANEL_BG = (38, 37, 35)
BORDER_GOLD = (146, 122, 82)
BANNER_FILL = (214, 198, 166)
BANNER_BORDER = (112, 92, 62)
BANNER_TEXT = (40, 30, 18)
COL_HEADER_TEXT = (232, 206, 148)
CAPTION_TEXT = (224, 205, 162)
SUB_TEXT = (165, 152, 126)


def load_font(size: int, bold: bool = False):
    candidates = [
        r"C:\Windows\Fonts\georgiab.ttf" if bold else r"C:\Windows\Fonts\georgia.ttf",
        r"C:\Windows\Fonts\timesbd.ttf" if bold else r"C:\Windows\Fonts\times.ttf",
        r"C:\Windows\Fonts\segoeuib.ttf" if bold else r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\arialbd.ttf" if bold else r"C:\Windows\Fonts\arial.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                pass
    return ImageFont.load_default()


def draw_centered_text(draw: ImageDraw.ImageDraw, cx: int, cy: int, text: str, font, fill):
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    draw.text((cx - tw // 2, cy - th // 2 - bbox[1] // 2), text, font=font, fill=fill)


def draw_parchment_banner(draw: ImageDraw.ImageDraw, width: int, title: str):
    f_title = load_font(34, bold=True)
    bbox = draw.textbbox((0, 0), title, font=f_title)
    tw = bbox[2] - bbox[0]
    bw = min(width - 140, max(760, tw + 110))
    bh = 62
    x0 = (width - bw) // 2
    y0 = 24
    x1 = x0 + bw
    y1 = y0 + bh

    # Decorative ribbon tails
    tail_l = [(x0 - 38, y0 + 10), (x0 + 6, y0 + 10), (x0 + 6, y1 - 6), (x0 - 38, y1 - 6), (x0 - 20, (y0 + y1) // 2 + 2)]
    tail_r = [(x1 + 38, y0 + 10), (x1 - 6, y0 + 10), (x1 - 6, y1 - 6), (x1 + 38, y1 - 6), (x1 + 20, (y0 + y1) // 2 + 2)]
    draw.polygon(tail_l, fill=(176, 160, 130), outline=BANNER_BORDER)
    draw.polygon(tail_r, fill=(176, 160, 130), outline=BANNER_BORDER)

    draw.rounded_rectangle([x0, y0, x1, y1], radius=8, fill=BANNER_FILL, outline=BANNER_BORDER, width=3)
    draw.rounded_rectangle([x0 + 5, y0 + 5, x1 - 5, y1 - 5], radius=5, outline=(165, 144, 108), width=1)
    draw_centered_text(draw, width // 2, y0 + bh // 2, title, f_title, BANNER_TEXT)


def compute_shared_crop_box(tile_paths: list):
    """
    Compute ONE shared subject-framing crop box across all displayed tiles of a character
    (ignoring the floor/background gradient cleanly via per-pixel contrast against border rows),
    so every character zooms in crisp & large while preserving 100% HONEST relative height
    and hover altitude between ExploreIdle, Walk, CombatIdle, and Attack!
    """
    x_min, y_min = 10**9, 10**9
    x_max, y_max = -1, -1
    base_w, base_h = 0, 0

    for tp in tile_paths:
        if not os.path.exists(tp):
            continue
        arr = np.asarray(Image.open(tp).convert("RGB"), dtype=np.int16)
        h, w, _ = arr.shape
        base_w, base_h = w, h
        # Reference background color per row from the left/right 12px strips (handles wall/floor horizon cleanly!)
        bg_row = (arr[:, :12, :].mean(axis=1) + arr[:, -12:, :].mean(axis=1)) * 0.5  # (h, 3)
        diff = np.abs(arr - bg_row[:, None, :]).max(axis=2)
        mask = diff > 14
        ys, xs = np.where(mask)
        if len(xs) > 30:
            x_min = min(x_min, int(xs.min()))
            x_max = max(x_max, int(xs.max()))
            y_min = min(y_min, int(ys.min()))
            y_max = max(y_max, int(ys.max()))

    if base_w == 0 or x_max <= x_min or y_max <= y_min:
        return None

    # Generous studio breathing room (12% sides, 11% top, 14% bottom for floor contact shadow)
    sw = x_max - x_min
    sh = y_max - y_min
    cx0 = max(0, int(x_min - sw * 0.14 - 10))
    cx1 = min(base_w, int(x_max + sw * 0.14 + 10))
    cy0 = max(0, int(y_min - sh * 0.12 - 10))
    cy1 = min(base_h, int(y_max + sh * 0.15 + 14))
    # Ensure minimum box size so small silhouettes don't over-zoom blurrily
    if (cx1 - cx0) < base_w * 0.42:
        mid = (cx0 + cx1) // 2
        half = int(base_w * 0.21)
        cx0 = max(0, mid - half)
        cx1 = min(base_w, mid + half)
    if (cy1 - cy0) < base_h * 0.45:
        mid = (cy0 + cy1) // 2
        half = int(base_h * 0.225)
        cy0 = max(0, mid - half)
        cy1 = min(base_h, mid + half)
    return (cx0, cy0, cx1, cy1)


def paste_tile_fit(canvas: Image.Image, tile_path: str, box, crop_box=None):
    x0, y0, x1, y1 = box
    bw = x1 - x0
    bh = y1 - y0
    if not os.path.exists(tile_path):
        draw = ImageDraw.Draw(canvas)
        draw.rectangle([x0, y0, x1, y1], fill=(54, 34, 34), outline=(180, 70, 70), width=2)
        draw_centered_text(draw, (x0 + x1) // 2, (y0 + y1) // 2, f"MISSING:\n{os.path.basename(tile_path)}", load_font(16), (240, 160, 160))
        return
    im = Image.open(tile_path).convert("RGB")
    if crop_box is not None:
        cx0, cy0, cx1, cy1 = crop_box
        cx0 = max(0, min(im.width - 2, cx0))
        cy0 = max(0, min(im.height - 2, cy0))
        cx1 = max(cx0 + 2, min(im.width, cx1))
        cy1 = max(cy0 + 2, min(im.height, cy1))
        im = im.crop((cx0, cy0, cx1, cy1))
    iw, ih = im.size
    scale = min(bw / iw, bh / ih)
    nw = max(1, int(round(iw * scale)))
    nh = max(1, int(round(ih * scale)))
    im_r = im.resize((nw, nh), Image.Resampling.LANCZOS)
    px = x0 + (bw - nw) // 2
    py = y0 + (bh - nh) // 2
    canvas.paste(im_r, (px, py))


def build_hero_plate(out_name: str, banner_title: str, model_prefix: str, slots: list):
    """Build a 1920x1080 3x2 Hero 3D Pose Verification Plate matching Plates 1-5 1:1."""
    W, H = 1920, 1080
    img = Image.new("RGB", (W, H), BG_DARK)
    draw = ImageDraw.Draw(img)
    draw_parchment_banner(draw, W, banner_title)

    f_cap = load_font(22, bold=False)
    margin_x = 56
    top_y = 108
    bot_y = H - 24
    cols, rows = 3, 2
    gap_x, gap_y = 26, 20
    cell_w = (W - 2 * margin_x - (cols - 1) * gap_x) // cols
    cell_h = (bot_y - top_y - (rows - 1) * gap_y) // rows
    cap_h = 40

    tile_paths = [os.path.join(TILES_DIR, f"{model_prefix}__{sk}.png") for sk, _ in slots[:6]]
    shared_crop = compute_shared_crop_box(tile_paths)

    for idx, (slot_key, caption) in enumerate(slots[:6]):
        c = idx % cols
        r = idx // cols
        x0 = margin_x + c * (cell_w + gap_x)
        y0 = top_y + r * (cell_h + gap_y)
        x1 = x0 + cell_w
        y1 = y0 + cell_h
        draw.rounded_rectangle([x0, y0, x1, y1], radius=8, fill=PANEL_BG, outline=(74, 67, 56), width=2)
        tile_path = os.path.join(TILES_DIR, f"{model_prefix}__{slot_key}.png")
        paste_tile_fit(img, tile_path, (x0 + 8, y0 + 8, x1 - 8, y1 - cap_h), crop_box=shared_crop)
        draw_centered_text(draw, (x0 + x1) // 2, y1 - cap_h // 2 - 2, caption, f_cap, CAPTION_TEXT)

    out_path = os.path.join(OUT_DIR, out_name)
    img.save(out_path, optimize=True)
    print(f"COMPOSED_PLATE: {out_path}")


def build_grid_plate(out_name: str, banner_title: str, columns: list):
    """
    Build a 1920x1080 multi-character 3-row 3D Pose Verification Plate matching Plates 6-12 1:1.
    columns = list of (col_header, model_prefix, [(slot_key, caption), (slot_key, caption), (slot_key, caption)])
    """
    W, H = 1920, 1080
    img = Image.new("RGB", (W, H), BG_DARK)
    draw = ImageDraw.Draw(img)
    draw_parchment_banner(draw, W, banner_title)

    ncols = len(columns)
    f_head = load_font(24 if ncols <= 3 else 20, bold=True)
    f_cap = load_font(18 if ncols <= 3 else 15, bold=False)

    margin_x = 42
    head_y = 104
    head_h = 38
    top_y = head_y + head_h + 6
    bot_y = H - 20
    gap_x = 22 if ncols <= 3 else 16
    gap_y = 12
    col_w = (W - 2 * margin_x - (ncols - 1) * gap_x) // ncols
    row_h = (bot_y - top_y - 2 * gap_y) // 3
    cap_h = 30

    for ci, (col_header, prefix, row_specs) in enumerate(columns):
        cx0 = margin_x + ci * (col_w + gap_x)
        cx1 = cx0 + col_w
        # Subtle column header bar
        draw.line([(cx0 + 16, head_y + head_h - 4), (cx1 - 16, head_y + head_h - 4)], fill=BORDER_GOLD, width=2)
        draw_centered_text(draw, (cx0 + cx1) // 2, head_y + head_h // 2 - 3, col_header, f_head, COL_HEADER_TEXT)

        col_tiles = [os.path.join(TILES_DIR, f"{prefix}__{sk}.png") for sk, _ in row_specs[:3]]
        shared_crop = compute_shared_crop_box(col_tiles)

        for ri, (slot_key, caption) in enumerate(row_specs[:3]):
            ry0 = top_y + ri * (row_h + gap_y)
            ry1 = ry0 + row_h
            draw.rounded_rectangle([cx0, ry0, cx1, ry1], radius=6, fill=PANEL_BG, outline=(70, 64, 54), width=1)
            tile_path = os.path.join(TILES_DIR, f"{prefix}__{slot_key}.png")
            paste_tile_fit(img, tile_path, (cx0 + 6, ry0 + 5, cx1 - 6, ry1 - cap_h), crop_box=shared_crop)
            draw_centered_text(draw, (cx0 + cx1) // 2, ry1 - cap_h // 2 - 1, caption, f_cap, CAPTION_TEXT)

    out_path = os.path.join(OUT_DIR, out_name)
    img.save(out_path, optimize=True)
    print(f"COMPOSED_PLATE: {out_path}")


def main():
    # PLATES 1-5: THE 5 PLAYABLE HEROES
    build_hero_plate(
        "3d_plate_01_ser_alaric.png",
        "SER ALARIC — LIVE 3D POSE & ANIMATION SHEET",
        "fantasy_knight",
        [
            ("explore_idle", "1. EXPLORATION IDLE (RELAXED)"),
            ("explore_walk", "2. EXPLORATION WALK"),
            ("combat_idle",  "3. COMBAT STANCE (COMBAT IDLE)"),
            ("attack",       "4. ATTACK — STEEL CLEAVE"),
            ("cast",         "5. CAST — BASTION VOW"),
            ("use_item",     "6. USE ITEM (DRINK TONIC)"),
        ],
    )
    build_hero_plate(
        "3d_plate_02_mireille.png",
        "MIREILLE OF TOULOUSE — LIVE 3D POSE & ANIMATION SHEET",
        "fantasy_mage",
        [
            ("explore_idle", "1. EXPLORATION IDLE (RELAXED)"),
            ("explore_walk", "2. EXPLORATION WALK"),
            ("combat_idle",  "3. COMBAT STANCE (COMBAT IDLE)"),
            ("attack",       "4. ATTACK — EMBER BOLT"),
            ("cast",         "5. CAST — LEYLINE NOVA"),
            ("use_item",     "6. USE ITEM (DRINK TONIC)"),
        ],
    )
    build_hero_plate(
        "3d_plate_03_benoit.png",
        "BENOIT THE CRAG-WALKER — LIVE 3D POSE & ANIMATION SHEET",
        "fantasy_ranger",
        [
            ("explore_idle", "1. EXPLORATION IDLE (RELAXED)"),
            ("explore_walk", "2. EXPLORATION WALK"),
            ("combat_idle",  "3. COMBAT STANCE (COMBAT IDLE)"),
            ("attack",       "4. ATTACK — CRAG ARROW"),
            ("cast",         "5. CAST — MARK OF THE QUARRY"),
            ("use_item",     "6. USE ITEM / THROW"),
        ],
    )
    build_hero_plate(
        "3d_plate_04_brother_tomas.png",
        "BROTHER TOMAS — LIVE 3D POSE & ANIMATION SHEET",
        "fantasy_cleric",
        [
            ("explore_idle", "1. EXPLORATION IDLE (RELAXED)"),
            ("explore_walk", "2. EXPLORATION WALK"),
            ("combat_idle",  "3. COMBAT STANCE (COMBAT IDLE)"),
            ("attack",       "4. ATTACK — RADIANT CENSER"),
            ("cast",         "5. CAST — HEARTH BENEDICTION"),
            ("use_item",     "6. USE ITEM (DRINK TONIC)"),
        ],
    )
    build_hero_plate(
        "3d_plate_05_corinne.png",
        "CORINNE ASH-STEP — LIVE 3D POSE & ANIMATION SHEET",
        "fantasy_rogue",
        [
            ("explore_idle", "1. EXPLORATION IDLE (RELAXED)"),
            ("explore_walk", "2. EXPLORATION WALK"),
            ("combat_idle",  "3. COMBAT STANCE (COMBAT IDLE)"),
            ("attack",       "4. ATTACK — TWIN DIRKS LUNGE"),
            ("cast",         "5. CAST — ALCHEMICAL FLASH"),
            ("throw",        "6. USE ITEM / THROW"),
        ],
    )

    # PLATE 6: ROAD & ABBEY FOES
    build_grid_plate(
        "3d_plate_06_road_abbey_foes.png",
        "ROAD & ABBEY FOES — LIVE 3D POSE & ANIMATION SHEET",
        [
            ("ROAD BRIGAND", "enemy_brigand", [
                ("explore_idle", "OVERWORLD IDLE — RELAXED PATROL"),
                ("combat_idle",  "COMBAT STANCE — ALERT"),
                ("signature",    "SIGNATURE ATTACK — AXE CHOP"),
            ]),
            ("BRIGAND CROSSBOWMAN", "enemy_brigand_archer", [
                ("explore_idle", "OVERWORLD IDLE — AT EASE"),
                ("combat_idle",  "COMBAT STANCE — AIMING"),
                ("signature",    "SIGNATURE ATTACK — BOLT SHOT"),
            ]),
            ("HOLLOW ABBEY PENITENT", "enemy_abbey_penitent", [
                ("explore_idle", "OVERWORLD IDLE — SOMBER VIGIL"),
                ("combat_idle",  "COMBAT STANCE — CURSED GUARD"),
                ("signature",    "SIGNATURE ATTACK — TOLLING FLAIL"),
            ]),
        ],
    )

    # PLATE 7: BLACK HEARTH COVEN
    build_grid_plate(
        "3d_plate_07_black_hearth_coven.png",
        "THE BLACK HEARTH COVEN — LIVE 3D POSE & ANIMATION SHEET",
        [
            ("COVEN TORCH-ACOLYTE", "enemy_coven_acolyte", [
                ("explore_idle", "OVERWORLD IDLE — SILENT VIGIL"),
                ("combat_idle",  "COMBAT STANCE — ZEALOT GUARD"),
                ("signature",    "SIGNATURE ATTACK — SICKLE HEX"),
            ]),
            ("BLACK HEARTH WITCH", "enemy_coven_witch", [
                ("explore_idle", "OVERWORLD IDLE — BROODING"),
                ("combat_idle",  "COMBAT STANCE — HEXWEAVER"),
                ("signature",    "SIGNATURE CAST — BLIGHT HEX"),
            ]),
            ("MASTER CORVIN (WARLOCK BOSS)", "enemy_coven_warlock", [
                ("explore_idle", "OVERWORLD IDLE — REGAL MENACE"),
                ("combat_idle",  "COMBAT STANCE — RITUAL FURY"),
                ("signature",    "SIGNATURE CAST — SEVENTH BEACON"),
            ]),
        ],
    )

    # PLATE 8: PYRENEAN BEASTS & SENTINEL
    build_grid_plate(
        "3d_plate_08_pyrenean_beasts.png",
        "PYRENEAN BEASTS & SENTINEL — LIVE 3D POSE & ANIMATION SHEET",
        [
            ("PYRENEAN DIRE WOLF", "enemy_dire_wolf", [
                ("explore_idle", "OVERWORLD IDLE — WILD PROWL"),
                ("combat_idle",  "COMBAT STANCE — PACK STALKER"),
                ("signature",    "SIGNATURE ATTACK — LUNGE BITE"),
            ]),
            ("TUSKED MOUNTAIN BOAR", "enemy_wild_boar", [
                ("explore_idle", "OVERWORLD IDLE — FORAGING"),
                ("combat_idle",  "COMBAT STANCE — CHARGE READY"),
                ("signature",    "SIGNATURE ATTACK — TUSK GORE"),
            ]),
            ("CORRUPTED CAVE BEAR", "enemy_mountain_bear", [
                ("explore_idle", "OVERWORLD IDLE — ALL FOURS"),
                ("combat_idle",  "COMBAT STANCE — REARING ROAR"),
                ("signature",    "SIGNATURE ATTACK — CRUSHING SLAM"),
            ]),
            ("CLOISTER STONE GARGOYLE", "enemy_stone_gargoyle", [
                ("explore_idle", "OVERWORLD IDLE — STONE PERCH"),
                ("combat_idle",  "COMBAT STANCE — WINGED HOVER"),
                ("signature",    "SIGNATURE ATTACK — SWOOPING REND"),
            ]),
        ],
    )

    # PLATE 9: UNDEAD, SPIRITS & FINAL BOSS
    build_grid_plate(
        "3d_plate_09_undead_final_boss.png",
        "UNDEAD, SPIRITS & FINAL BOSS — LIVE 3D POSE & ANIMATION SHEET",
        [
            ("DROWNED RIVER WRAITH", "enemy_river_wraith", [
                ("explore_idle", "OVERWORLD IDLE — HAUNTING DRIFT"),
                ("combat_idle",  "COMBAT STANCE — FROST SCREAM"),
                ("signature",    "SIGNATURE ATTACK — CHILL GRASP"),
            ]),
            ("CATACOMB GHOUL", "enemy_crypt_ghoul", [
                ("explore_idle", "OVERWORLD IDLE — CRYPT LURK"),
                ("combat_idle",  "COMBAT STANCE — FERAL SNARL"),
                ("signature",    "SIGNATURE ATTACK — REND CLAWS"),
            ]),
            ("RISEN ROMAN MINER", "enemy_skeletal_miner", [
                ("explore_idle", "OVERWORLD IDLE — HOLLOW GUARD"),
                ("combat_idle",  "COMBAT STANCE — PICKAXE READY"),
                ("signature",    "SIGNATURE ATTACK — SILVER VEIN CLEAVE"),
            ]),
            ("THE HOLLOW SHEPHERD (BOSS)", "enemy_wicker_fiend", [
                ("explore_idle", "OVERWORLD IDLE — ANCIENT EFFIGY"),
                ("combat_idle",  "COMBAT STANCE — HEARTH AWAKENED"),
                ("signature",    "SIGNATURE ATTACK — HEARTHFIRE SLAM"),
            ]),
        ],
    )

    # PLATE 10: VALFOIX ARTISANS & GUARD
    build_grid_plate(
        "3d_plate_10_valfoix_artisans.png",
        "VALFOIX ARTISANS & GUARD — LIVE 3D NPC POSE SHEET",
        [
            ("MASTER GUILHEM (SMITH)", "npc_blacksmith", [
                ("idle", "LIVING TOWN IDLE — AT EASE"),
                ("walk", "NATURAL WALK — HEAVY STRIDE"),
                ("talk", "TALK / CRAFT GESTURE"),
            ]),
            ("MASTER ANSELME (APOTH.)", "npc_apothecary", [
                ("idle", "LIVING TOWN IDLE — SCHOLARLY"),
                ("walk", "NATURAL WALK — GENTLE STRIDE"),
                ("talk", "TALK / INSPECT GESTURE"),
            ]),
            ("VALFOIX CITY GUARD", "npc_city_guard", [
                ("idle", "LIVING TOWN IDLE — GATE WATCH"),
                ("walk", "NATURAL WALK — TOWN PATROL"),
                ("talk", "TALK / HAIL GESTURE"),
            ]),
            ("INQUISITOR MATTHIEU", "npc_inquisitor", [
                ("idle", "LIVING TOWN IDLE — SEVERE POISE"),
                ("walk", "NATURAL WALK — MEASURED STRIDE"),
                ("talk", "TALK / DECREE GESTURE"),
            ]),
        ],
    )

    # PLATE 11: VALFOIX INN, CHURCH & MARKET
    build_grid_plate(
        "3d_plate_11_valfoix_inn_church.png",
        "VALFOIX INN, CHURCH & MARKET — LIVE 3D NPC POSE SHEET",
        [
            ("GASTON (TAVERN KEEPER)", "npc_tavern_keeper", [
                ("idle", "LIVING TOWN IDLE — AT THE BAR"),
                ("walk", "NATURAL WALK — BRISK STRIDE"),
                ("talk", "TALK / CHEERS GESTURE"),
            ]),
            ("FATHER BERNARD (PRIEST)", "npc_village_priest", [
                ("idle", "LIVING TOWN IDLE — SERENE"),
                ("walk", "NATURAL WALK — CALM STRIDE"),
                ("talk", "TALK / BLESSING GESTURE"),
            ]),
            ("BERTRAN (PEDDLER)", "npc_merchant_peddler", [
                ("idle", "LIVING TOWN IDLE — MARKET REST"),
                ("walk", "NATURAL WALK — ROAD STRIDE"),
                ("talk", "TALK / HAGGLE GESTURE"),
            ]),
            ("TROUBADOUR BARD", "npc_bard_troubadour", [
                ("idle", "LIVING TOWN IDLE — SOFT STRUM"),
                ("walk", "NATURAL WALK — LILTING STRIDE"),
                ("talk", "TALK / BALLAD PERFORMANCE"),
            ]),
        ],
    )

    # PLATE 12: MONTAILLOU FOLK & FLOCK
    build_grid_plate(
        "3d_plate_12_montaillou_folk_flock.png",
        "MONTAILLOU FOLK & FLOCK — LIVE 3D POSE SHEET",
        [
            ("PIERRE — SHEPHERD / VILLAGER", "npc_villager_man", [
                ("idle", "LIVING VILLAGE IDLE — SHEPHERD REST"),
                ("walk", "NATURAL WALK — PASTURE STRIDE"),
                ("talk", "TALK / VALLEY NEWS GESTURE"),
            ]),
            ("BEATRICE — VILLAGER WOMAN", "npc_villager_woman", [
                ("idle", "LIVING VILLAGE IDLE — MARKET CHAT"),
                ("walk", "NATURAL WALK — MARKET STRIDE"),
                ("talk", "TALK / WARM GREETING"),
            ]),
            ("SHEPHERD'S SHEEP FLOCK", "npc_sheep_flock", [
                ("idle", "PASTURE IDLE — GRAZING & WATCHING"),
                ("walk", "FLOCK WALK — TROTTING TOGETHER"),
                ("talk", "FLOCK FIDGET — HEAD LIFT & BLEAT"),
            ]),
        ],
    )


if __name__ == "__main__":
    main()
