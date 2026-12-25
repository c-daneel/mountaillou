"""
MONTAILLOU: THE SEVEN HEARTHS — 12-Track Original Medieval Soundtrack Composer

Inspirations:
  - Authentic 14th-century Occitan troubadour ballads, estampies & monastic plainchant
  - The Witcher 3 (hurdy-gurdy drones, bowed folk fiddle/rebec, frame drums, modal fury)
  - Old School RuneScape (memorable, singable harp/lute/recorder melodies)
  - Diablo I & II (Tristram-style 12-string arpeggios, haunting cavern Phrygian dread, abbey bells)

Generates 12 seamless-looping stereo 44.1 kHz WAV tracks + metadata JSON in:
  C:\\Users\\sicky\\.gemini\\antigravity\\scratch\\montaillou-rpg\\audio\\tracks\\
"""

import json
import os
import sys
import time
import wave
import numpy as np

from medieval_instruments import (
    SR,
    StereoCanvas,
    abbey_bell,
    apply_stereo_reverb,
    bow_gamba,
    bow_rebec,
    frame_drum,
    hurdy_gurdy_drone,
    master_and_trim,
    medieval_shawm,
    monastic_choir,
    pluck_12string,
    pluck_harp,
    pluck_lute,
    tambourine,
    wood_recorder,
)

OUT_DIR = os.path.join(os.path.dirname(__file__), "tracks")
os.makedirs(OUT_DIR, exist_ok=True)


def save_wav(path, pcm16):
    with wave.open(path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm16.tobytes())


def humanize(beat_s, rng, ms=9.0):
    return max(0.0, beat_s + rng.uniform(-ms, ms) * 0.001)


def play_melody(canvas, notes, beat_dur, fn, pan=0.0, gain=1.0, rng=None, **kw):
    """Play a list of (beat_offset, midi_note, dur_beats, vel) tuples."""
    if rng is None:
        rng = np.random.default_rng(101)
    for b, m, d, v in notes:
        if m is None:
            continue
        t0 = humanize(b * beat_dur, rng, ms=8.0)
        sig = fn(m, d * beat_dur, vel=v, rng=rng, **kw)
        canvas.add(sig, t0, pan=pan, gain=gain)


def play_arp(canvas, chord_bars, bar_beats, beat_dur, pattern, fn, pan=0.0, gain=1.0, rng=None, **kw):
    """Play medieval lute/harp/12-string arpeggios across chord bars."""
    if rng is None:
        rng = np.random.default_rng(202)
    step = bar_beats / len(pattern)
    for bi, chord in enumerate(chord_bars):
        for si, idx in enumerate(pattern):
            if idx is None:
                continue
            m = chord[idx % len(chord)]
            t0 = humanize((bi * bar_beats + si * step) * beat_dur, rng, ms=10.0)
            vel = 0.78 if si == 0 else (0.64 if si % 2 == 0 else 0.52)
            sig = fn(m, step * beat_dur * 1.45, vel=vel, rng=rng, **kw)
            canvas.add(sig, t0, pan=pan, gain=gain)


# ============================================================================
# TRACK 01: WOODSMOKE OVER MONTAILLOU (Village Option A — OSRS × Troubadour)
# D Dorian • 92 BPM • 3/4 Medieval Waltz • Montaillou Home Leitmotif!
# ============================================================================
def track_01_woodsmoke():
    bpm = 92.0
    bd = 60.0 / bpm
    bars = 16
    bar_beats = 3.0
    total_s = bars * bar_beats * bd
    rng = np.random.default_rng(1001)
    cv = StereoCanvas(total_s)

    # D Dorian progression: Dm - C - G/B - Dm | F - C - Am - Dm (×2 with variation)
    chords = [
        [50, 57, 62, 65], [48, 55, 60, 64], [47, 55, 59, 62], [50, 57, 62, 65],
        [53, 57, 60, 65], [48, 55, 60, 64], [45, 52, 57, 60], [50, 57, 62, 65],
        [50, 57, 62, 65], [53, 57, 60, 65], [55, 59, 62, 67], [50, 57, 62, 65],
        [48, 55, 60, 64], [55, 59, 62, 67], [45, 52, 57, 64], [50, 57, 62, 65],
    ]
    # Gentle 3/4 lute waltz arpeggio
    play_arp(cv, chords, bar_beats, bd, [0, 1, 2, 3, 2, 1], pluck_lute, pan=-0.35, gain=0.88, rng=rng, bright=0.50)

    # Shimmering Occitan harp accents on downbeats & delicate fills
    for bi, ch in enumerate(chords):
        for k, m in enumerate(ch[:3]):
            cv.add(pluck_harp(m + 12, bd * 2.2, vel=0.55 - k * 0.06, rng=rng), bi * 3 * bd + k * 0.045, pan=0.42, gain=0.72)

    # Warm Viola da Gamba pedal roots
    for bi, ch in enumerate(chords):
        cv.add(bow_gamba(ch[0] - 12, 3.0 * bd, vel=0.62, rng=rng), bi * 3 * bd, pan=-0.10, gain=0.72)

    # THE MONTAILLOU HOME LEITMOTIF (Wooden Recorder — singable, nostalgic, wistful!)
    # Section A (bars 0..7)
    rec_a = [
        (0.0, 62, 1.5, 0.78), (1.5, 65, 0.5, 0.70), (2.0, 69, 1.0, 0.80),
        (3.0, 67, 1.5, 0.76), (4.5, 64, 0.5, 0.68), (5.0, 60, 1.0, 0.72),
        (6.0, 62, 1.0, 0.74), (7.0, 67, 1.0, 0.78), (8.0, 65, 1.0, 0.72),
        (9.0, 62, 2.5, 0.76),
        (12.0, 65, 1.5, 0.80), (13.5, 69, 0.5, 0.74), (14.0, 72, 1.0, 0.84),
        (15.0, 71, 1.0, 0.78), (16.0, 69, 1.0, 0.74), (17.0, 67, 1.0, 0.72),
        (18.0, 69, 1.5, 0.80), (19.5, 65, 0.5, 0.70), (20.0, 64, 1.0, 0.74),
        (21.0, 62, 2.6, 0.78),
    ]
    # Section B (bars 8..15 — soaring mountain sunshine lift)
    rec_b = [
        (24.0, 74, 1.5, 0.82), (25.5, 72, 0.5, 0.74), (26.0, 69, 1.0, 0.78),
        (27.0, 72, 1.5, 0.80), (28.5, 69, 0.5, 0.72), (29.0, 65, 1.0, 0.74),
        (30.0, 67, 1.0, 0.78), (31.0, 71, 1.0, 0.82), (32.0, 74, 1.0, 0.84),
        (33.0, 69, 2.4, 0.78),
        (36.0, 72, 1.5, 0.80), (37.5, 69, 0.5, 0.72), (38.0, 67, 1.0, 0.76),
        (39.0, 71, 1.0, 0.78), (40.0, 69, 1.0, 0.74), (41.0, 67, 1.0, 0.72),
        (42.0, 64, 1.5, 0.76), (43.5, 65, 0.5, 0.70), (44.0, 64, 1.0, 0.72),
        (45.0, 62, 2.7, 0.80),
    ]
    play_melody(cv, rec_a + rec_b, bd, wood_recorder, pan=0.14, gain=0.92, rng=rng)

    # Gentle bowed rebec harmony counter-line in Section B
    reb_b = [
        (24.0, 62, 3.0, 0.48), (27.0, 65, 3.0, 0.50), (30.0, 62, 3.0, 0.52), (33.0, 65, 3.0, 0.50),
        (36.0, 64, 3.0, 0.48), (39.0, 62, 3.0, 0.50), (42.0, 60, 3.0, 0.48), (45.0, 57, 2.8, 0.52),
    ]
    play_melody(cv, reb_b, bd, bow_rebec, pan=-0.22, gain=0.58, rng=rng, grit=0.10)

    wet = apply_stereo_reverb(cv.buf, room_size=0.62, wet=0.28, damp_hz=3600.0)
    return master_and_trim(wet, total_s), total_s


# ============================================================================
# TRACK 02: THE THIRTY-NINE HEARTHS (Village Option B — Diablo Tristram × Folk)
# A Aeolian / Dorian • 76 BPM • 4/4 Intimate 12-String & Melancholy Rebec
# ============================================================================
def track_02_thirty_nine_hearths():
    bpm = 76.0
    bd = 60.0 / bpm
    bars = 12
    bar_beats = 4.0
    total_s = bars * bar_beats * bd
    rng = np.random.default_rng(1002)
    cv = StereoCanvas(total_s)

    # Haunting Tristram-inspired modal chords (Am9 - Fmaj7 - Em7 - Am | Dm9 - Bm7b5 - E7sus4 - Am)
    chords = [
        [45, 52, 57, 60, 64, 59], [41, 48, 53, 57, 60, 64], [40, 47, 52, 55, 59, 62], [45, 52, 57, 60, 64, 57],
        [50, 57, 62, 65, 69, 64], [47, 53, 57, 62, 65, 59], [40, 47, 52, 57, 59, 64], [45, 52, 57, 60, 64, 57],
        [45, 52, 57, 60, 64, 59], [43, 50, 55, 59, 62, 66], [41, 48, 53, 57, 60, 64], [45, 52, 57, 60, 64, 57],
    ]
    play_arp(cv, chords, bar_beats, bd, [0, 1, 2, 3, 4, 3, 5, 2], pluck_12string, pan=0.0, gain=0.95, rng=rng)

    # Distant quiet parish bell on bars 0, 4, 8
    for bi, m in [(0, 57), (4, 62), (8, 52)]:
        cv.add(abbey_bell(m, dur=4.8, vel=0.30), bi * 4 * bd, pan=-0.52, gain=0.55)

    # Soft cello/gamba drone undercurrent
    for bi, ch in enumerate(chords):
        cv.add(bow_gamba(ch[0], 4.0 * bd, vel=0.52, rng=rng), bi * 4 * bd, pan=-0.20, gain=0.60)

    # Melancholic solo Bowed Rebec entering on bar 2
    reb = [
        (8.0, 64, 2.0, 0.72), (10.0, 67, 1.0, 0.68), (11.0, 65, 1.0, 0.66),
        (12.0, 64, 2.5, 0.74), (14.5, 62, 1.5, 0.64),
        (16.0, 69, 2.0, 0.76), (18.0, 67, 1.0, 0.70), (19.0, 65, 1.0, 0.68),
        (20.0, 64, 1.5, 0.70), (21.5, 62, 0.5, 0.64), (22.0, 59, 2.0, 0.66),
        (24.0, 64, 2.0, 0.72), (26.0, 60, 2.0, 0.66),
        (28.0, 57, 3.5, 0.70),
        (33.0, 69, 1.5, 0.74), (34.5, 72, 1.5, 0.78), (36.0, 71, 2.0, 0.74), (38.0, 67, 2.0, 0.68),
        (40.0, 65, 1.5, 0.72), (41.5, 64, 1.5, 0.68), (43.0, 62, 1.0, 0.64),
        (44.0, 57, 3.6, 0.74),
    ]
    play_melody(cv, reb, bd, bow_rebec, pan=0.25, gain=0.84, rng=rng, grit=0.15)

    # Faint whisper of monastic hum in final 4 bars
    for bi, m in [(8, 57), (9, 55), (10, 53), (11, 57)]:
        cv.add(monastic_choir(m, 4.0 * bd, vel=0.32, vowel="oo", rng=rng), bi * 4 * bd, pan=0.0, gain=0.45)

    wet = apply_stereo_reverb(cv.buf, room_size=0.78, wet=0.38, damp_hz=2900.0)
    return master_and_trim(wet, total_s), total_s


# ============================================================================
# TRACK 03: MARKET DAY IN VALFOIX (City Option A — 14th-C Estampie × OSRS)
# G Mixolydian • 114 BPM • 6/8 Festive Medieval Trade City Jig
# ============================================================================
def track_03_market_valfoix():
    bpm = 114.0
    bd = 60.0 / bpm  # dotted-quarter = 1.5 beats, 6 eighth-notes = 3 beats per bar
    bars = 16
    bar_beats = 3.0
    total_s = bars * bar_beats * bd
    rng = np.random.default_rng(1003)
    cv = StereoCanvas(total_s)

    # Festive G Mixolydian: G - F - C - G | G - D - F - G
    chords = [
        [55, 62, 67, 71], [53, 60, 65, 69], [48, 55, 60, 64], [55, 62, 67, 71],
        [55, 62, 67, 71], [50, 57, 62, 66], [53, 60, 65, 69], [55, 62, 67, 71],
        [48, 55, 60, 64], [53, 60, 65, 69], [55, 62, 67, 71], [50, 57, 62, 66],
        [48, 55, 60, 64], [53, 60, 65, 69], [50, 57, 62, 66], [55, 62, 67, 71],
    ]
    play_arp(cv, chords, bar_beats, bd, [0, 2, 1, 3, 2, 1], pluck_lute, pan=-0.38, gain=0.90, rng=rng, bright=0.64)

    # Bouncy 6/8 Bodhran Frame Drum + Tambourine groove
    for bi in range(bars):
        b0 = bi * 3.0 * bd
        cv.add(frame_drum(vel=0.78, pitch=92.0, rim=False, rng=rng), b0, pan=-0.12, gain=0.72)
        cv.add(frame_drum(vel=0.45, pitch=98.0, rim=True, rng=rng), b0 + 1.0 * bd, pan=-0.10, gain=0.65)
        cv.add(frame_drum(vel=0.66, pitch=90.0, rim=False, rng=rng), b0 + 1.5 * bd, pan=-0.12, gain=0.70)
        cv.add(frame_drum(vel=0.48, pitch=100.0, rim=True, rng=rng), b0 + 2.5 * bd, pan=-0.10, gain=0.65)
        cv.add(tambourine(vel=0.55, rng=rng), b0 + 1.5 * bd, pan=0.44, gain=0.62)

    # Viola da Gamba bouncy bass
    for bi, ch in enumerate(chords):
        cv.add(bow_gamba(ch[0] - 12, 1.4 * bd, vel=0.62, rng=rng), bi * 3.0 * bd, pan=0.0, gain=0.64)
        cv.add(bow_gamba(ch[1] - 12, 1.3 * bd, vel=0.52, rng=rng), (bi * 3.0 + 1.5) * bd, pan=0.0, gain=0.58)

    # Wooden Recorder jaunty A-section + Shawm festive B-section call-and-response!
    mel_a = [
        (0.0, 67, 0.5, 0.80), (0.5, 71, 0.5, 0.78), (1.0, 74, 0.5, 0.84), (1.5, 72, 1.0, 0.80), (2.5, 71, 0.5, 0.74),
        (3.0, 69, 0.5, 0.78), (3.5, 72, 0.5, 0.82), (4.0, 69, 0.5, 0.76), (4.5, 65, 1.0, 0.78), (5.5, 67, 0.5, 0.74),
        (6.0, 64, 0.5, 0.76), (6.5, 67, 0.5, 0.80), (7.0, 72, 0.5, 0.84), (7.5, 71, 0.5, 0.78), (8.0, 69, 0.5, 0.76), (8.5, 67, 0.5, 0.74),
        (9.0, 67, 1.5, 0.82), (10.5, 74, 1.2, 0.78),
        (12.0, 74, 0.5, 0.82), (12.5, 76, 0.5, 0.84), (13.0, 74, 0.5, 0.80), (13.5, 71, 1.0, 0.78), (14.5, 67, 0.5, 0.74),
        (15.0, 69, 0.5, 0.78), (15.5, 74, 0.5, 0.82), (16.0, 72, 0.5, 0.78), (16.5, 69, 1.0, 0.76), (17.5, 66, 0.5, 0.74),
        (18.0, 65, 0.5, 0.78), (18.5, 69, 0.5, 0.82), (19.0, 72, 0.5, 0.84), (19.5, 69, 0.5, 0.78), (20.0, 67, 0.5, 0.76), (20.5, 65, 0.5, 0.74),
        (21.0, 67, 2.4, 0.84),
    ]
    mel_b = [
        (24.0, 72, 1.0, 0.80), (25.0, 76, 0.5, 0.82), (25.5, 74, 1.0, 0.78), (26.5, 72, 0.5, 0.74),
        (27.0, 69, 1.0, 0.78), (28.0, 72, 0.5, 0.82), (28.5, 69, 1.5, 0.76),
        (30.0, 71, 0.5, 0.78), (30.5, 74, 0.5, 0.82), (31.0, 76, 0.5, 0.84), (31.5, 74, 1.0, 0.80), (32.5, 71, 0.5, 0.76),
        (33.0, 69, 2.2, 0.80),
        (36.0, 72, 0.5, 0.80), (36.5, 71, 0.5, 0.78), (37.0, 69, 0.5, 0.76), (37.5, 67, 1.0, 0.78), (38.5, 64, 0.5, 0.74),
        (39.0, 65, 0.5, 0.78), (39.5, 69, 0.5, 0.82), (40.0, 72, 0.5, 0.84), (40.5, 71, 1.0, 0.80), (41.5, 69, 0.5, 0.76),
        (42.0, 69, 0.5, 0.78), (42.5, 71, 0.5, 0.80), (43.0, 72, 0.5, 0.82), (43.5, 74, 1.0, 0.84), (44.5, 69, 0.5, 0.78),
        (45.0, 67, 2.6, 0.86),
    ]
    play_melody(cv, mel_a, bd, wood_recorder, pan=0.18, gain=0.92, rng=rng)
    play_melody(cv, mel_b, bd, medieval_shawm, pan=0.22, gain=0.68, rng=rng)
    # Folk fiddle doubling key melody highlights in B-section
    play_melody(cv, mel_b[::2], bd, bow_rebec, pan=-0.24, gain=0.62, rng=rng, grit=0.16)

    wet = apply_stereo_reverb(cv.buf, room_size=0.42, wet=0.20, damp_hz=4200.0)
    return master_and_trim(wet, total_s), total_s


# ============================================================================
# TRACK 04: CASKS OF THE GOLDEN FLEECE (City Option B — Witcher 3 Tavern!)
# D Dorian • 122 BPM • 4/4 Stomping Hurdy-Gurdy & Fiddle Drinking Dance
# ============================================================================
def track_04_golden_fleece():
    bpm = 122.0
    bd = 60.0 / bpm
    bars = 16
    bar_beats = 4.0
    total_s = bars * bar_beats * bd
    rng = np.random.default_rng(1004)
    cv = StereoCanvas(total_s)

    # Signature Witcher Hurdy-Gurdy drone on low D + lively trompette buzz!
    buzz_pat = [1.0, 0.0, 0.6, 0.0, 0.9, 0.5, 0.0, 0.7]
    cv.add(hurdy_gurdy_drone(50, total_s, vel=0.72, buzz_bpm=bpm, buzz_pattern=buzz_pat, rng=rng), 0.0, pan=-0.30, gain=0.88)

    chords = [
        [50, 57, 62, 65], [50, 57, 62, 65], [48, 55, 60, 64], [50, 57, 62, 65],
        [53, 57, 60, 65], [48, 55, 60, 64], [55, 59, 62, 67], [50, 57, 62, 65],
        [50, 57, 62, 65], [55, 59, 62, 67], [53, 57, 60, 65], [48, 55, 60, 64],
        [50, 57, 62, 65], [48, 55, 60, 64], [45, 52, 57, 62], [50, 57, 62, 65],
    ]
    play_arp(cv, chords, bar_beats, bd, [0, 2, 1, 3, 0, 2, 3, 1], pluck_lute, pan=0.36, gain=0.84, rng=rng, bright=0.68)

    # Stomping tavern frame-drum & tambourine
    for bi in range(bars):
        b0 = bi * 4.0 * bd
        cv.add(frame_drum(vel=0.88, pitch=84.0, rim=False, rng=rng), b0, pan=0.0, gain=0.82)
        cv.add(frame_drum(vel=0.62, pitch=95.0, rim=True, rng=rng), b0 + 1.0 * bd, pan=0.12, gain=0.72)
        cv.add(frame_drum(vel=0.82, pitch=84.0, rim=False, rng=rng), b0 + 2.0 * bd, pan=0.0, gain=0.80)
        cv.add(frame_drum(vel=0.58, pitch=88.0, rim=False, rng=rng), b0 + 2.5 * bd, pan=-0.10, gain=0.68)
        cv.add(frame_drum(vel=0.70, pitch=98.0, rim=True, rng=rng), b0 + 3.0 * bd, pan=0.12, gain=0.75)
        cv.add(tambourine(vel=0.60, rng=rng), b0 + 1.0 * bd, pan=0.45, gain=0.65)
        cv.add(tambourine(vel=0.65, rng=rng), b0 + 3.0 * bd, pan=0.45, gain=0.68)

    # Fiery dancing Folk Fiddle / Rebec lead!
    fiddle = [
        (0.0, 62, 0.5, 0.85), (0.5, 65, 0.5, 0.82), (1.0, 69, 0.5, 0.88), (1.5, 67, 0.5, 0.82), (2.0, 65, 0.5, 0.80), (2.5, 64, 0.5, 0.78), (3.0, 62, 1.0, 0.85),
        (4.0, 62, 0.5, 0.84), (4.5, 65, 0.5, 0.82), (5.0, 69, 0.5, 0.88), (5.5, 72, 0.5, 0.90), (6.0, 71, 1.0, 0.84), (7.0, 69, 1.0, 0.82),
        (8.0, 67, 0.5, 0.82), (8.5, 69, 0.5, 0.84), (9.0, 72, 1.0, 0.88), (10.0, 67, 0.5, 0.80), (10.5, 64, 0.5, 0.78), (11.0, 60, 1.0, 0.82),
        (12.0, 62, 0.5, 0.84), (12.5, 64, 0.5, 0.82), (13.0, 65, 0.5, 0.84), (13.5, 69, 0.5, 0.86), (14.0, 62, 1.8, 0.88),
        (16.0, 69, 0.5, 0.86), (16.5, 72, 0.5, 0.88), (17.0, 74, 1.0, 0.92), (18.0, 72, 0.5, 0.84), (18.5, 69, 0.5, 0.82), (19.0, 65, 1.0, 0.84),
        (20.0, 67, 0.5, 0.84), (20.5, 69, 0.5, 0.86), (21.0, 72, 1.0, 0.88), (22.0, 69, 0.5, 0.82), (22.5, 67, 0.5, 0.80), (23.0, 64, 1.0, 0.82),
        (24.0, 67, 0.5, 0.84), (24.5, 71, 0.5, 0.88), (25.0, 74, 1.0, 0.92), (26.0, 71, 0.5, 0.84), (26.5, 69, 0.5, 0.82), (27.0, 67, 1.0, 0.84),
        (28.0, 69, 0.5, 0.86), (28.5, 65, 0.5, 0.82), (29.0, 64, 0.5, 0.80), (29.5, 60, 0.5, 0.78), (30.0, 62, 1.8, 0.90),
    ]
    # Repeat with higher octave flourishes in second half
    fiddle2 = [(b + 32.0, m + (12 if m <= 64 and b % 4 == 0 else 0), d, v) for (b, m, d, v) in fiddle]
    play_melody(cv, fiddle + fiddle2, bd, bow_rebec, pan=0.14, gain=0.92, rng=rng, grit=0.22)
    # Recorder pops in to double the chorus!
    play_melody(cv, fiddle2[::2], bd, wood_recorder, pan=-0.22, gain=0.64, rng=rng)

    wet = apply_stereo_reverb(cv.buf, room_size=0.38, wet=0.20, damp_hz=4000.0)
    return master_and_trim(wet, total_s), total_s


# ============================================================================
# TRACK 05: THE HIGH SHEPHERD PASSES (Explore Option A — Skyrim × OSRS)
# E Dorian • 86 BPM • 4/4 Sweeping Alpine Panorama
# ============================================================================
def track_05_shepherd_passes():
    bpm = 86.0
    bd = 60.0 / bpm
    bars = 12
    bar_beats = 4.0
    total_s = bars * bar_beats * bd
    rng = np.random.default_rng(1005)
    cv = StereoCanvas(total_s)

    chords = [
        [52, 59, 64, 67], [50, 57, 62, 66], [49, 57, 61, 64], [52, 59, 64, 67],
        [55, 59, 62, 67], [50, 57, 62, 66], [45, 52, 57, 61], [52, 59, 64, 67],
        [55, 59, 62, 67], [57, 61, 64, 69], [50, 57, 62, 66], [52, 59, 64, 67],
    ]
    # Rolling Occitan Harp panoramic arpeggios
    play_arp(cv, chords, bar_beats, bd, [0, 1, 2, 3, 2, 1, 3, 2], pluck_harp, pan=-0.34, gain=0.92, rng=rng)
    # Warm Lute picking counter-rhythm
    play_arp(cv, chords, bar_beats, bd, [0, None, 2, 1, 3, None, 2, 0], pluck_lute, pan=0.38, gain=0.72, rng=rng, bright=0.48)

    # Wide Viola da Gamba + soft airy choir swell on mountain horizons
    for bi, ch in enumerate(chords):
        cv.add(bow_gamba(ch[0] - 12, 4.0 * bd, vel=0.68, rng=rng), bi * 4 * bd, pan=-0.15, gain=0.78)
        if bi in (0, 4, 8, 9):
            cv.add(monastic_choir(ch[1], 4.0 * bd, vel=0.38, vowel="oh", rng=rng), bi * 4 * bd, pan=0.15, gain=0.52)

    # Soaring alpine Wooden Recorder melody
    flute = [
        (0.0, 64, 2.0, 0.78), (2.0, 67, 1.0, 0.74), (3.0, 71, 1.0, 0.80),
        (4.0, 69, 2.0, 0.78), (6.0, 66, 2.0, 0.74),
        (8.0, 64, 1.5, 0.76), (9.5, 66, 0.5, 0.72), (10.0, 69, 2.0, 0.78),
        (12.0, 64, 3.4, 0.76),
        (16.0, 71, 2.0, 0.82), (18.0, 74, 1.0, 0.84), (19.0, 76, 1.0, 0.86),
        (20.0, 74, 1.5, 0.82), (21.5, 71, 0.5, 0.76), (22.0, 69, 2.0, 0.78),
        (24.0, 73, 2.0, 0.80), (26.0, 71, 1.0, 0.76), (27.0, 69, 1.0, 0.74),
        (28.0, 64, 3.4, 0.78),
        (32.0, 74, 2.0, 0.82), (34.0, 76, 2.0, 0.84),
        (36.0, 73, 2.0, 0.80), (38.0, 71, 1.0, 0.76), (39.0, 69, 1.0, 0.74),
        (40.0, 66, 2.0, 0.76), (42.0, 69, 2.0, 0.78),
        (44.0, 64, 3.6, 0.82),
    ]
    play_melody(cv, flute, bd, wood_recorder, pan=0.12, gain=0.94, rng=rng, breath=0.16)

    wet = apply_stereo_reverb(cv.buf, room_size=0.80, wet=0.36, damp_hz=3500.0)
    return master_and_trim(wet, total_s), total_s


# ============================================================================
# TRACK 06: WHISPERING PINE ROAD (Explore Option B — Witcher Wilderness)
# D Aeolian • 98 BPM • 6/8 Restless Misty Forest Travel
# ============================================================================
def track_06_whispering_pines():
    bpm = 98.0
    bd = 60.0 / bpm
    bars = 16
    bar_beats = 3.0
    total_s = bars * bar_beats * bd
    rng = np.random.default_rng(1006)
    cv = StereoCanvas(total_s)

    # Low Hurdy-Gurdy forest drone (no harsh buzz — brooding & earthy)
    cv.add(hurdy_gurdy_drone(50, total_s, vel=0.52, buzz_bpm=0.0, rng=rng), 0.0, pan=-0.25, gain=0.72)

    chords = [
        [50, 57, 62, 65], [46, 53, 58, 62], [48, 55, 60, 64], [50, 57, 62, 65],
        [53, 57, 60, 65], [48, 55, 60, 64], [46, 53, 58, 62], [45, 52, 57, 61],
        [50, 57, 62, 65], [46, 53, 58, 62], [55, 58, 62, 67], [50, 57, 62, 65],
        [46, 53, 58, 62], [48, 55, 60, 64], [45, 52, 57, 64], [50, 57, 62, 65],
    ]
    play_arp(cv, chords, bar_beats, bd, [0, 1, 2, 3, 2, 1], pluck_lute, pan=0.32, gain=0.84, rng=rng, bright=0.55)

    # Muted hoofbeat frame drum heartbeat
    for bi in range(bars):
        b0 = bi * 3.0 * bd
        cv.add(frame_drum(vel=0.52, pitch=78.0, rim=False, rng=rng), b0, pan=-0.10, gain=0.62)
        cv.add(frame_drum(vel=0.34, pitch=84.0, rim=False, rng=rng), b0 + 1.5 * bd, pan=-0.10, gain=0.55)
        if bi % 2 == 1:
            cv.add(frame_drum(vel=0.32, pitch=94.0, rim=True, rng=rng), b0 + 2.5 * bd, pan=0.14, gain=0.50)

    # Haunting modal Rebec fiddle lament
    mel = [
        (0.0, 69, 1.5, 0.78), (1.5, 67, 0.5, 0.72), (2.0, 65, 1.0, 0.76),
        (3.0, 62, 1.5, 0.78), (4.5, 65, 0.5, 0.72), (5.0, 67, 1.0, 0.76),
        (6.0, 64, 1.5, 0.74), (7.5, 62, 0.5, 0.70), (8.0, 60, 1.0, 0.72),
        (9.0, 62, 2.5, 0.78),
        (12.0, 65, 1.5, 0.80), (13.5, 69, 0.5, 0.76), (14.0, 72, 1.0, 0.82),
        (15.0, 70, 1.0, 0.78), (16.0, 69, 1.0, 0.76), (17.0, 67, 1.0, 0.74),
        (18.0, 65, 1.5, 0.78), (19.5, 62, 0.5, 0.72), (20.0, 64, 1.0, 0.74),
        (21.0, 61, 2.5, 0.76),
        (24.0, 74, 1.5, 0.84), (25.5, 72, 0.5, 0.78), (26.0, 70, 1.0, 0.80),
        (27.0, 69, 1.5, 0.80), (28.5, 65, 0.5, 0.74), (29.0, 62, 1.0, 0.76),
        (30.0, 67, 1.5, 0.82), (31.5, 70, 0.5, 0.78), (32.0, 69, 1.0, 0.80),
        (33.0, 65, 2.4, 0.78),
        (36.0, 70, 1.5, 0.80), (37.5, 69, 0.5, 0.74), (38.0, 67, 1.0, 0.76),
        (39.0, 64, 1.5, 0.76), (40.5, 65, 0.5, 0.72), (41.0, 67, 1.0, 0.76),
        (42.0, 64, 1.5, 0.76), (43.5, 62, 0.5, 0.72), (44.0, 61, 1.0, 0.74),
        (45.0, 62, 2.7, 0.82),
    ]
    play_melody(cv, mel, bd, bow_rebec, pan=0.16, gain=0.90, rng=rng, grit=0.20)

    wet = apply_stereo_reverb(cv.buf, room_size=0.72, wet=0.34, damp_hz=3100.0)
    return master_and_trim(wet, total_s), total_s


# ============================================================================
# TRACK 07: ECHOES OF THE ROMAN SILVER VEIN (Dungeon Option A — Diablo I/II)
# E Phrygian • 68 BPM • 4/4 Subterranean Karst Cavern & 12-String Dread
# ============================================================================
def track_07_silver_vein():
    bpm = 68.0
    bd = 60.0 / bpm
    bars = 10
    bar_beats = 4.0
    total_s = bars * bar_beats * bd
    rng = np.random.default_rng(1007)
    cv = StereoCanvas(total_s)

    # E Phrygian ominous chords (Em - F/E - Dm/E - Em - Cmaj7#11 - F - Em)
    chords = [
        [40, 47, 52, 55, 59], [40, 48, 53, 57, 60], [40, 47, 52, 55, 59], [40, 50, 53, 57, 62],
        [40, 47, 52, 55, 60], [41, 48, 53, 57, 64], [43, 50, 55, 59, 62], [41, 48, 53, 57, 60],
        [40, 47, 52, 53, 59], [40, 47, 52, 55, 59],
    ]
    # Sparse echoing Diablo 12-string plucks
    play_arp(cv, chords, bar_beats, bd, [0, None, 1, 2, 4, None, 3, 2], pluck_12string, pan=0.0, gain=0.92, rng=rng)

    # Deep cavernous Viola da Gamba & faint subterranean bell harmonics
    for bi, ch in enumerate(chords):
        cv.add(bow_gamba(ch[0], 4.0 * bd, vel=0.65, rng=rng), bi * 4 * bd, pan=-0.22, gain=0.76)
        if bi in (0, 3, 5, 8):
            cv.add(abbey_bell(ch[2] + 12, dur=5.2, vel=0.38), (bi * 4 + 0.5) * bd, pan=0.45 if bi % 2 == 0 else -0.45, gain=0.62)

    # Distant hollow cavern drum beats (like undead pickaxes echoing far below)
    for bi in range(bars):
        b0 = bi * 4.0 * bd
        cv.add(frame_drum(vel=0.58, pitch=62.0, rim=False, rng=rng), b0, pan=0.0, gain=0.68)
        if bi % 2 == 1:
            cv.add(frame_drum(vel=0.38, pitch=65.0, rim=False, rng=rng), b0 + 2.5 * bd, pan=0.25, gain=0.55)

    # Eerie Phrygian minor-second bowed Rebec ghost-phrase
    ghost = [
        (6.0, 64, 2.0, 0.56), (8.0, 65, 2.5, 0.62), (10.5, 64, 1.5, 0.54),
        (16.0, 67, 1.5, 0.58), (17.5, 65, 1.5, 0.62), (19.0, 64, 2.5, 0.58),
        (24.0, 72, 2.0, 0.60), (26.0, 71, 1.5, 0.58), (27.5, 67, 1.5, 0.54), (29.0, 65, 2.5, 0.60),
        (33.0, 64, 3.0, 0.58), (36.0, 59, 3.2, 0.52),
    ]
    play_melody(cv, ghost, bd, bow_rebec, pan=0.24, gain=0.72, rng=rng, grit=0.25)

    wet = apply_stereo_reverb(cv.buf, room_size=0.95, wet=0.48, damp_hz=2400.0)
    return master_and_trim(wet, total_s), total_s


# ============================================================================
# TRACK 08: VESPERS OF SAINTE-CROIX (Dungeon Option B — 14th-C Plainchant)
# D Phrygian / Dorian Organum • 64 BPM • Abbey Choir, Bells & Viola da Gamba
# ============================================================================
def track_08_vespers_abbey():
    bpm = 64.0
    bd = 60.0 / bpm
    bars = 10
    bar_beats = 4.0
    total_s = bars * bar_beats * bd
    rng = np.random.default_rng(1008)
    cv = StereoCanvas(total_s)

    # Authentic medieval parallel-fifth & fourth organum monastic choir phrases!
    chant = [
        (0.0, 50, 57, 4.0, "oh"), (4.0, 51, 58, 4.0, "oo"), (8.0, 53, 60, 4.0, "ah"), (12.0, 50, 57, 4.0, "oh"),
        (16.0, 55, 62, 4.0, "ah"), (20.0, 53, 60, 4.0, "oh"), (24.0, 51, 58, 4.0, "oo"), (28.0, 50, 57, 4.0, "oh"),
        (32.0, 48, 55, 4.0, "oo"), (36.0, 50, 57, 4.0, "oh"),
    ]
    for b, m1, m2, d, vow in chant:
        t0 = b * bd
        cv.add(monastic_choir(m1, d * bd, vel=0.72, vowel=vow, rng=rng), t0, pan=-0.28, gain=0.88)
        cv.add(monastic_choir(m2, d * bd, vel=0.66, vowel=vow, rng=rng), t0 + 0.03, pan=0.28, gain=0.84)
        cv.add(bow_gamba(m1 - 12, d * bd, vel=0.58, rng=rng), t0, pan=0.0, gain=0.72)

    # Solemn tolling Bronze Abbey Bell
    for bi, m in [(0, 50), (2, 57), (4, 55), (6, 51), (8, 50)]:
        cv.add(abbey_bell(m, dur=5.6, vel=0.52), bi * 4 * bd, pan=-0.40 if bi % 2 == 0 else 0.40, gain=0.76)

    # Delicate lonely harp tears echoing inside the ruined cloister
    harp_notes = [
        (2.0, 62, 2.0, 0.56), (3.0, 65, 2.0, 0.54), (6.0, 63, 2.0, 0.56), (7.0, 62, 2.0, 0.52),
        (10.0, 69, 2.0, 0.58), (11.0, 65, 2.0, 0.54), (14.0, 62, 2.5, 0.55),
        (18.0, 67, 2.0, 0.58), (19.0, 70, 2.0, 0.60), (22.0, 69, 2.0, 0.56), (23.0, 65, 2.0, 0.54),
        (26.0, 63, 2.0, 0.56), (27.0, 62, 2.0, 0.54), (30.0, 57, 2.5, 0.52),
        (34.0, 60, 2.0, 0.54), (35.0, 64, 2.0, 0.54), (38.0, 62, 3.0, 0.58),
    ]
    play_melody(cv, harp_notes, bd, pluck_harp, pan=0.18, gain=0.78, rng=rng)

    wet = apply_stereo_reverb(cv.buf, room_size=0.96, wet=0.50, damp_hz=2600.0)
    return master_and_trim(wet, total_s), total_s


# ============================================================================
# TRACK 09: STEEL ON THE CROSSROADS (Combat Option A — Witcher 3 Battle Fury!)
# D Dorian / Aeolian • 136 BPM • 4/4 Fierce Hurdy-Gurdy, Fiddle & War Tapan
# ============================================================================
def track_09_steel_crossroads():
    bpm = 136.0
    bd = 60.0 / bpm
    bars = 16
    bar_beats = 4.0
    total_s = bars * bar_beats * bd
    rng = np.random.default_rng(1009)
    cv = StereoCanvas(total_s)

    # Aggressive Witcher-style Hurdy-Gurdy with fierce buzzing rhythmic trompette!
    buzz_pat = [1.0, 0.6, 0.0, 0.9, 1.0, 0.0, 0.8, 0.6]
    cv.add(hurdy_gurdy_drone(50, total_s, vel=0.80, buzz_bpm=bpm, buzz_pattern=buzz_pat, rng=rng), 0.0, pan=-0.34, gain=0.92)

    # Pounding medieval War Tapan & Frame Drum battle rhythm
    for bi in range(bars):
        b0 = bi * 4.0 * bd
        cv.add(frame_drum(vel=0.96, pitch=72.0, rim=False, rng=rng), b0, pan=0.0, gain=0.92)
        cv.add(frame_drum(vel=0.68, pitch=96.0, rim=True, rng=rng), b0 + 0.5 * bd, pan=0.18, gain=0.74)
        cv.add(frame_drum(vel=0.82, pitch=78.0, rim=False, rng=rng), b0 + 1.5 * bd, pan=-0.12, gain=0.85)
        cv.add(frame_drum(vel=0.92, pitch=70.0, rim=False, rng=rng), b0 + 2.0 * bd, pan=0.0, gain=0.90)
        cv.add(frame_drum(vel=0.74, pitch=100.0, rim=True, rng=rng), b0 + 3.0 * bd, pan=0.18, gain=0.78)
        cv.add(frame_drum(vel=0.72, pitch=76.0, rim=False, rng=rng), b0 + 3.5 * bd, pan=-0.14, gain=0.80)
        cv.add(tambourine(vel=0.62, rng=rng), b0 + 1.0 * bd, pan=0.42, gain=0.62)
        cv.add(tambourine(vel=0.68, rng=rng), b0 + 3.0 * bd, pan=0.42, gain=0.65)

    # Driving Lute power-fifth ostinato
    chords = [
        [50, 57, 62, 65], [50, 57, 62, 65], [46, 53, 58, 62], [48, 55, 60, 64],
        [50, 57, 62, 65], [48, 55, 60, 64], [46, 53, 58, 62], [45, 52, 57, 61],
        [53, 60, 65, 69], [48, 55, 60, 64], [46, 53, 58, 62], [50, 57, 62, 65],
        [46, 53, 58, 62], [55, 58, 62, 67], [45, 52, 57, 61], [50, 57, 62, 65],
    ]
    play_arp(cv, chords, bar_beats, bd, [0, 1, 2, 1, 0, 3, 2, 1], pluck_lute, pan=0.38, gain=0.86, rng=rng, bright=0.74)

    # Viola da Gamba growling bass
    for bi, ch in enumerate(chords):
        cv.add(bow_gamba(ch[0] - 12, 2.0 * bd, vel=0.76, rng=rng), bi * 4 * bd, pan=-0.12, gain=0.76)
        cv.add(bow_gamba(ch[0] - 12, 1.8 * bd, vel=0.70, rng=rng), (bi * 4 + 2.0) * bd, pan=-0.12, gain=0.72)

    # Slashing, ferocious Bowed Folk Fiddle riff!
    riff = [
        (0.0, 62, 0.5, 0.90), (0.5, 62, 0.5, 0.85), (1.0, 69, 0.5, 0.94), (1.5, 67, 0.5, 0.88), (2.0, 65, 0.5, 0.86), (2.5, 67, 0.5, 0.88), (3.0, 69, 1.0, 0.92),
        (4.0, 74, 0.5, 0.94), (4.5, 72, 0.5, 0.88), (5.0, 70, 0.5, 0.88), (5.5, 69, 0.5, 0.86), (6.0, 67, 0.5, 0.86), (6.5, 65, 0.5, 0.84), (7.0, 64, 1.0, 0.88),
        (8.0, 65, 0.5, 0.88), (8.5, 69, 0.5, 0.90), (9.0, 70, 1.0, 0.92), (10.0, 69, 0.5, 0.86), (10.5, 65, 0.5, 0.84), (11.0, 62, 1.0, 0.88),
        (12.0, 64, 0.5, 0.86), (12.5, 67, 0.5, 0.90), (13.0, 72, 1.0, 0.94), (14.0, 70, 0.5, 0.88), (14.5, 69, 0.5, 0.86), (15.0, 67, 1.0, 0.88),
        (16.0, 62, 0.5, 0.90), (16.5, 65, 0.5, 0.88), (17.0, 69, 0.5, 0.92), (17.5, 74, 0.5, 0.96), (18.0, 72, 1.0, 0.90), (19.0, 69, 1.0, 0.88),
        (20.0, 67, 0.5, 0.86), (20.5, 70, 0.5, 0.90), (21.0, 69, 0.5, 0.88), (21.5, 65, 0.5, 0.86), (22.0, 64, 1.0, 0.88), (23.0, 62, 1.0, 0.86),
        (24.0, 70, 0.5, 0.90), (24.5, 69, 0.5, 0.88), (25.0, 65, 0.5, 0.86), (25.5, 62, 0.5, 0.84), (26.0, 65, 1.0, 0.88), (27.0, 67, 1.0, 0.90),
        (28.0, 69, 1.0, 0.92), (29.0, 64, 0.5, 0.86), (29.5, 67, 0.5, 0.88), (30.0, 61, 1.8, 0.92),
    ]
    riff2 = [(b + 32.0, m + (12 if b in (0.0, 4.0, 16.0, 24.0) else 0), d, v) for (b, m, d, v) in riff]
    play_melody(cv, riff + riff2, bd, bow_rebec, pan=0.12, gain=0.95, rng=rng, grit=0.28)
    # Brassy medieval shawm battle cries in second half!
    shawm_hits = [
        (32.0, 69, 1.5, 0.84), (36.0, 72, 1.5, 0.86), (40.0, 70, 1.5, 0.84), (44.0, 69, 1.8, 0.86),
        (48.0, 70, 1.5, 0.86), (52.0, 74, 1.5, 0.88), (56.0, 73, 1.8, 0.88), (60.0, 74, 2.6, 0.90),
    ]
    play_melody(cv, shawm_hits, bd, medieval_shawm, pan=-0.20, gain=0.66, rng=rng)

    wet = apply_stereo_reverb(cv.buf, room_size=0.48, wet=0.22, damp_hz=3800.0)
    return master_and_trim(wet, total_s), total_s


# ============================================================================
# TRACK 10: SHIELDWALL OF VALFOIX (Combat Option B — Tactical War March)
# A Aeolian • 124 BPM • 3/4 Disciplined Martial Table-Top Combat
# ============================================================================
def track_10_shieldwall():
    bpm = 124.0
    bd = 60.0 / bpm
    bars = 16
    bar_beats = 3.0
    total_s = bars * bar_beats * bd
    rng = np.random.default_rng(1010)
    cv = StereoCanvas(total_s)

    chords = [
        [45, 52, 57, 60], [45, 52, 57, 60], [43, 50, 55, 59], [45, 52, 57, 60],
        [41, 48, 53, 57], [43, 50, 55, 59], [40, 47, 52, 56], [45, 52, 57, 60],
        [50, 57, 62, 65], [48, 55, 60, 64], [43, 50, 55, 59], [45, 52, 57, 60],
        [41, 48, 53, 57], [50, 57, 62, 65], [40, 47, 52, 56], [45, 52, 57, 60],
    ]
    play_arp(cv, chords, bar_beats, bd, [0, 1, 2, 3, 2, 1], pluck_lute, pan=-0.34, gain=0.88, rng=rng, bright=0.66)
    play_arp(cv, chords, bar_beats, bd, [3, None, 2, None, 1, 2], pluck_harp, pan=0.38, gain=0.70, rng=rng)

    # Disciplined 3/4 martial tabor & tapan drums
    for bi in range(bars):
        b0 = bi * 3.0 * bd
        cv.add(frame_drum(vel=0.90, pitch=74.0, rim=False, rng=rng), b0, pan=0.0, gain=0.88)
        cv.add(frame_drum(vel=0.62, pitch=98.0, rim=True, rng=rng), b0 + 1.0 * bd, pan=0.14, gain=0.72)
        cv.add(frame_drum(vel=0.68, pitch=98.0, rim=True, rng=rng), b0 + 2.0 * bd, pan=-0.14, gain=0.74)
        cv.add(frame_drum(vel=0.55, pitch=78.0, rim=False, rng=rng), b0 + 2.5 * bd, pan=0.0, gain=0.68)

    for bi, ch in enumerate(chords):
        cv.add(bow_gamba(ch[0] - 12, 2.8 * bd, vel=0.74, rng=rng), bi * 3 * bd, pan=-0.12, gain=0.76)

    # Heroic brassy Shawm & Rebec tactical march theme
    march = [
        (0.0, 69, 1.5, 0.84), (1.5, 72, 0.5, 0.80), (2.0, 71, 1.0, 0.82),
        (3.0, 69, 1.0, 0.84), (4.0, 64, 1.0, 0.80), (5.0, 67, 1.0, 0.82),
        (6.0, 67, 1.5, 0.84), (7.5, 69, 0.5, 0.80), (8.0, 71, 1.0, 0.84),
        (9.0, 69, 2.5, 0.86),
        (12.0, 65, 1.5, 0.84), (13.5, 69, 0.5, 0.80), (14.0, 72, 1.0, 0.86),
        (15.0, 71, 1.5, 0.84), (16.5, 67, 0.5, 0.78), (17.0, 64, 1.0, 0.80),
        (18.0, 64, 1.0, 0.82), (19.0, 68, 1.0, 0.86), (20.0, 71, 1.0, 0.88),
        (21.0, 69, 2.5, 0.88),
        (24.0, 74, 1.5, 0.88), (25.5, 72, 0.5, 0.82), (26.0, 69, 1.0, 0.84),
        (27.0, 72, 1.5, 0.86), (28.5, 71, 0.5, 0.80), (29.0, 67, 1.0, 0.82),
        (30.0, 67, 1.0, 0.82), (31.0, 71, 1.0, 0.86), (32.0, 74, 1.0, 0.88),
        (33.0, 72, 2.4, 0.86),
        (36.0, 69, 1.5, 0.86), (37.5, 65, 0.5, 0.80), (38.0, 69, 1.0, 0.84),
        (39.0, 74, 1.5, 0.88), (40.5, 72, 0.5, 0.82), (41.0, 71, 1.0, 0.86),
        (42.0, 68, 1.5, 0.88), (43.5, 64, 0.5, 0.82), (44.0, 71, 1.0, 0.88),
        (45.0, 69, 2.7, 0.90),
    ]
    play_melody(cv, march[:22], bd, medieval_shawm, pan=0.16, gain=0.78, rng=rng)
    play_melody(cv, march[22:], bd, bow_rebec, pan=-0.16, gain=0.90, rng=rng, grit=0.22)

    wet = apply_stereo_reverb(cv.buf, room_size=0.52, wet=0.24, damp_hz=3600.0)
    return master_and_trim(wet, total_s), total_s


# ============================================================================
# TRACK 11: THE SEVENTH BEACON BURNS (Boss Option A — Watchtower Occult 7/8!)
# E Phrygian Dominant • 132 BPM • 7/8 Asymmetric Ritual Meter (2+2+3)!
# ============================================================================
def track_11_seventh_beacon():
    bpm = 132.0
    eight_s = (60.0 / bpm) * 0.5  # 1 eighth-note step
    bars = 16
    bar_steps = 7  # 7/8 = 2 + 2 + 3 hypnotic Witcher/Balkan/Occult pulse!
    total_s = bars * bar_steps * eight_s
    rng = np.random.default_rng(1011)
    cv = StereoCanvas(total_s)

    # Snarling E Hurdy-Gurdy drone
    cv.add(hurdy_gurdy_drone(52, total_s, vel=0.76, buzz_bpm=bpm, buzz_pattern=[1.0, 0.0, 0.8, 0.0, 1.0, 0.0, 0.7], rng=rng), 0.0, pan=-0.32, gain=0.88)

    # 7/8 War Tapan & Censer Chime percussion (BOOM-ta BOOM-ta BOOM-ta-ta!)
    for bi in range(bars):
        s0 = bi * 7 * eight_s
        cv.add(frame_drum(vel=0.96, pitch=68.0, rim=False, rng=rng), s0, pan=0.0, gain=0.92)
        cv.add(frame_drum(vel=0.60, pitch=98.0, rim=True, rng=rng), s0 + 1 * eight_s, pan=0.18, gain=0.70)
        cv.add(frame_drum(vel=0.84, pitch=74.0, rim=False, rng=rng), s0 + 2 * eight_s, pan=-0.14, gain=0.84)
        cv.add(frame_drum(vel=0.62, pitch=98.0, rim=True, rng=rng), s0 + 3 * eight_s, pan=0.18, gain=0.70)
        cv.add(frame_drum(vel=0.92, pitch=68.0, rim=False, rng=rng), s0 + 4 * eight_s, pan=0.0, gain=0.90)
        cv.add(tambourine(vel=0.70, rng=rng), s0 + 4 * eight_s, pan=0.45, gain=0.68)
        cv.add(frame_drum(vel=0.68, pitch=96.0, rim=True, rng=rng), s0 + 5 * eight_s, pan=-0.16, gain=0.72)
        cv.add(frame_drum(vel=0.75, pitch=76.0, rim=False, rng=rng), s0 + 6 * eight_s, pan=0.10, gain=0.78)

    # E Phrygian Dominant scale: E(64), F(65), G#(68), A(69), B(71), C(72), D(74), E(76)
    chords = [
        [40, 47, 52, 56], [40, 47, 52, 56], [41, 48, 53, 57], [40, 47, 52, 56],
        [45, 52, 57, 60], [41, 48, 53, 57], [40, 47, 52, 56], [40, 47, 52, 56],
    ] * 2
    for bi, ch in enumerate(chords):
        s0 = bi * 7 * eight_s
        for si, idx in enumerate([0, 2, 1, 3, 0, 2, 3]):
            cv.add(pluck_lute(ch[idx] + 12, eight_s * 1.4, vel=0.74 if si in (0, 4) else 0.58, bright=0.76, rng=rng), s0 + si * eight_s, pan=0.36, gain=0.80)
        cv.add(bow_gamba(ch[0], 7 * eight_s, vel=0.76, rng=rng), s0, pan=-0.15, gain=0.78)
        if bi % 2 == 0:
            cv.add(monastic_choir(ch[2], 14 * eight_s, vel=0.58, vowel="ah", rng=rng), s0, pan=0.0, gain=0.72)
        if bi in (0, 4, 8, 12):
            cv.add(abbey_bell(ch[2], dur=4.2, vel=0.45), s0, pan=-0.45, gain=0.65)

    # Fiery Phrygian Dominant Bowed Rebec solo!
    mel_steps = [
        (0, 64, 2), (2, 68, 2), (4, 69, 2), (6, 68, 1),
        (7, 65, 2), (9, 64, 2), (11, 68, 3),
        (14, 72, 2), (16, 71, 2), (18, 69, 2), (20, 68, 1),
        (21, 65, 2), (23, 64, 5),
        (28, 69, 2), (30, 72, 2), (32, 74, 2), (34, 72, 1),
        (35, 71, 2), (37, 69, 2), (39, 68, 3),
        (42, 65, 2), (44, 68, 2), (46, 69, 2), (48, 65, 1),
        (49, 64, 7),
    ]
    mel_all = mel_steps + [(s + 56, m + (12 if s % 14 == 0 else 0), d) for (s, m, d) in mel_steps]
    for st, m, d in mel_all:
        cv.add(bow_rebec(m, d * eight_s, vel=0.88, grit=0.28, rng=rng), st * eight_s, pan=0.14, gain=0.94)

    wet = apply_stereo_reverb(cv.buf, room_size=0.66, wet=0.30, damp_hz=3200.0)
    return master_and_trim(wet, total_s), total_s


# ============================================================================
# TRACK 12: REQUIEM OF THE HOLLOW SHEPHERD (Final Boss — Montaillou Crypt!)
# D Phrygian / Aeolian • 138 BPM • 4/4 — Dark Echo of Montaillou Leitmotif!
# ============================================================================
def track_12_hollow_shepherd():
    bpm = 138.0
    bd = 60.0 / bpm
    bars = 16
    bar_beats = 4.0
    total_s = bars * bar_beats * bd
    rng = np.random.default_rng(1012)
    cv = StereoCanvas(total_s)

    # Thundering Hurdy-Gurdy + Double War Tapan + Doom Abbey Bells!
    cv.add(hurdy_gurdy_drone(50, total_s, vel=0.82, buzz_bpm=bpm, buzz_pattern=[1.0, 0.7, 0.8, 0.0, 1.0, 0.6, 0.9, 0.7], rng=rng), 0.0, pan=-0.30, gain=0.90)

    # Epic boss chords: Dm - Eb (Phrygian!) - Bb - A7 | Dm - C - Bb - A7 (×2)
    chords = [
        [50, 57, 62, 65], [51, 58, 63, 67], [46, 53, 58, 62], [45, 52, 57, 61],
        [50, 57, 62, 65], [48, 55, 60, 64], [46, 53, 58, 62], [45, 52, 57, 61],
        [50, 57, 62, 65], [53, 60, 65, 69], [51, 58, 63, 67], [45, 52, 57, 61],
        [46, 53, 58, 62], [48, 55, 60, 64], [51, 58, 63, 67], [45, 52, 57, 61],
    ]
    # Frantic 12-string Lute arpeggios
    play_arp(cv, chords, bar_beats, bd, [0, 1, 2, 3, 2, 3, 1, 2], pluck_12string, pan=0.0, gain=0.78, rng=rng)

    # Cathedral War Tapan thunder + Doom Bells
    for bi, ch in enumerate(chords):
        b0 = bi * 4.0 * bd
        cv.add(frame_drum(vel=1.0, pitch=64.0, rim=False, rng=rng), b0, pan=0.0, gain=0.96)
        cv.add(frame_drum(vel=0.78, pitch=70.0, rim=False, rng=rng), b0 + 0.75 * bd, pan=-0.16, gain=0.82)
        cv.add(frame_drum(vel=0.82, pitch=96.0, rim=True, rng=rng), b0 + 1.5 * bd, pan=0.22, gain=0.76)
        cv.add(frame_drum(vel=0.96, pitch=64.0, rim=False, rng=rng), b0 + 2.0 * bd, pan=0.0, gain=0.94)
        cv.add(frame_drum(vel=0.76, pitch=72.0, rim=False, rng=rng), b0 + 3.0 * bd, pan=0.14, gain=0.82)
        cv.add(frame_drum(vel=0.80, pitch=68.0, rim=False, rng=rng), b0 + 3.5 * bd, pan=-0.14, gain=0.84)
        cv.add(bow_gamba(ch[0] - 12, 4.0 * bd, vel=0.82, rng=rng), b0, pan=-0.18, gain=0.84)

        # Soaring tragic Cathedral Choir singing organum fifths!
        vow = "ah" if bi % 2 == 0 else "oh"
        cv.add(monastic_choir(ch[1], 4.0 * bd, vel=0.74, vowel=vow, rng=rng), b0, pan=-0.35, gain=0.84)
        cv.add(monastic_choir(ch[2], 4.0 * bd, vel=0.72, vowel=vow, rng=rng), b0 + 0.02, pan=0.35, gain=0.82)

        if bi in (0, 4, 8, 12, 14):
            cv.add(abbey_bell(ch[0], dur=4.8, vel=0.60), b0, pan=-0.42 if bi % 4 == 0 else 0.42, gain=0.82)

    # DARK PHRYGIAN ECHO OF MONTAILLOU'S HOME LEITMOTIF (D - F - A -> D - Eb - A!)
    boss_mel = [
        # Bars 0..7: Ferocious bowed Rebec storm
        (0.0, 62, 1.0, 0.92), (1.0, 65, 1.0, 0.90), (2.0, 69, 2.0, 0.96),
        (4.0, 70, 1.5, 0.94), (5.5, 67, 0.5, 0.88), (6.0, 63, 2.0, 0.92),
        (8.0, 62, 1.0, 0.90), (9.0, 65, 1.0, 0.92), (10.0, 70, 1.5, 0.94), (11.5, 69, 0.5, 0.88),
        (12.0, 69, 1.5, 0.94), (13.5, 67, 0.5, 0.88), (14.0, 64, 1.0, 0.90), (15.0, 61, 1.0, 0.92),
        (16.0, 74, 1.5, 0.96), (17.5, 72, 0.5, 0.90), (18.0, 69, 1.0, 0.92), (19.0, 65, 1.0, 0.90),
        (20.0, 72, 1.5, 0.94), (21.5, 70, 0.5, 0.88), (22.0, 67, 2.0, 0.92),
        (24.0, 70, 1.0, 0.92), (25.0, 69, 1.0, 0.90), (26.0, 65, 1.0, 0.90), (27.0, 62, 1.0, 0.88),
        (28.0, 64, 2.0, 0.92), (30.0, 61, 2.0, 0.94),
        # Bars 8..15: Soaring high-octave tragic climax!
        (32.0, 74, 1.5, 0.96), (33.5, 77, 0.5, 0.92), (34.0, 81, 2.0, 0.98),
        (36.0, 77, 1.5, 0.94), (37.5, 74, 0.5, 0.90), (38.0, 72, 2.0, 0.92),
        (40.0, 75, 1.5, 0.96), (41.5, 74, 0.5, 0.90), (42.0, 70, 1.0, 0.92), (43.0, 67, 1.0, 0.90),
        (44.0, 69, 2.0, 0.94), (46.0, 73, 2.0, 0.96),
        (48.0, 74, 1.0, 0.94), (49.0, 70, 1.0, 0.92), (50.0, 65, 1.0, 0.90), (51.0, 70, 1.0, 0.92),
        (52.0, 72, 1.5, 0.94), (53.5, 70, 0.5, 0.88), (54.0, 67, 2.0, 0.92),
        (56.0, 75, 1.5, 0.96), (57.5, 74, 0.5, 0.92), (58.0, 70, 1.0, 0.92), (59.0, 67, 1.0, 0.90),
        (60.0, 69, 2.0, 0.96), (62.0, 61, 1.8, 0.96),
    ]
    play_melody(cv, boss_mel, bd, bow_rebec, pan=0.15, gain=0.96, rng=rng, grit=0.28)
    # Ceremonial War-Shawm doubling key climax phrases
    play_melody(cv, boss_mel[24::2], bd, medieval_shawm, pan=-0.20, gain=0.68, rng=rng)

    wet = apply_stereo_reverb(cv.buf, room_size=0.78, wet=0.32, damp_hz=3200.0)
    return master_and_trim(wet, total_s), total_s


TRACK_DEFS = [
    ("01_woodsmoke_montaillou", "Woodsmoke Over Montaillou", "village", "Option A", "D Dorian • 3/4", 92, "OSRS × Occitan Troubadour", "Montaillou Home Village (Day)", ["Medieval Lute", "Occitan Harp", "Wooden Recorder", "Viola da Gamba", "Bowed Rebec"], "Cozy mountain village waltz introducing the Montaillou Home Leitmotif—chimney woodsmoke, stone cottages, and wistful warmth.", track_01_woodsmoke),
    ("02_thirty_nine_hearths", "The Thirty-Nine Hearths", "village", "Option B", "A Aeolian • 4/4", 76, "Diablo Tristram × Pyrenean Folk", "Montaillou Village (Dusk / Mystery)", ["12-String Lute-Guitar", "Bowed Rebec", "Abbey Bell", "Viola da Gamba", "Monastic Choir"], "Intimate shimmering 12-string arpeggios and melancholic fiddle—cozy village warmth shadowed by secrets under the hilltop château.", track_02_thirty_nine_hearths),
    ("03_market_day_valfoix", "Market Day in Valfoix", "city", "Option A", "G Mixolydian • 6/8", 114, "14th-C Estampie × OSRS Town", "Walled City of Valfoix (Square)", ["Medieval Lute", "Wooden Recorder", "Medieval Shawm", "Bodhrán Frame Drum", "Tambourine"], "Festive medieval 6/8 jig for Valfoix's sunlit trade square, Master Guilhem's forge, and bustling market stalls.", track_03_market_valfoix),
    ("04_golden_fleece_tavern", "Casks of the Golden Fleece", "city", "Option B", "D Dorian • 4/4", 122, "The Witcher 3 × Tavern Dance", "Golden Fleece Tavern & Inn", ["Hurdy-Gurdy (Drone + Buzz)", "Bowed Folk Fiddle", "Medieval Lute", "Frame Drum", "Tambourine"], "Stomping firelit tavern dance powered by a buzzing hurdy-gurdy wheel and dancing folk fiddle—pure inn energy.", track_04_golden_fleece),
    ("05_high_shepherd_passes", "The High Shepherd Passes", "explore", "Option A", "E Dorian • 4/4", 86, "Skyrim × OSRS Mountain Journey", "Alpine Passes & Golden Wheat Farms", ["Occitan Harp", "Wooden Recorder", "Medieval Lute", "Viola da Gamba", "Monastic Choir"], "Sweeping panoramic harp arpeggios and soaring alpine wood-flute across windswept Pyrenean ridges and golden valley farms.", track_05_shepherd_passes),
    ("06_whispering_pine_road", "Whispering Pine Road", "explore", "Option B", "D Aeolian • 6/8", 98, "Witcher Wilderness × Folk Lament", "Whispering Pine Forest & River Road", ["Hurdy-Gurdy Drone", "Bowed Rebec", "Medieval Lute", "Frame Drum"], "Earthy forest travel theme with a brooding hurdy-gurdy pedal, hoofbeat drum pulse, and haunting fiddle melody.", track_06_whispering_pines),
    ("07_roman_silver_vein", "Echoes of the Roman Silver Vein", "dungeon", "Option A", "E Phrygian • 4/4", 68, "Diablo I & II × Cavern Horror", "Old Roman Silver Mines & Karst Pools", ["12-String Lute-Guitar", "Cavern Bells", "Viola da Gamba", "Hollow Frame Drum", "Bowed Rebec"], "Sparse Phrygian 12-string plucks echoing across flooded limestone caverns with distant undead pickaxe drum pulses.", track_07_silver_vein),
    ("08_vespers_sainte_croix", "Vespers of Sainte-Croix", "dungeon", "Option B", "D Phrygian • Plainchant", 64, "14th-C Organum × Gothic Dread", "Sunken Abbey & Weeping River Shrine", ["Monastic Choir (Organum)", "Cast-Bronze Abbey Bell", "Occitan Harp", "Viola da Gamba"], "Authentic medieval parallel-fifth monastic plainchant, tolling bronze abbey bells, and lonely harp tears in the ruins.", track_08_vespers_abbey),
    ("09_steel_on_crossroads", "Steel on the Crossroads", "combat", "Option A", "D Aeolian • 4/4", 136, "The Witcher 3 × Folk-Battle Fury", "Road Ambush & Outdoor Skirmish", ["Hurdy-Gurdy (Buzz)", "Bowed Folk Fiddle", "War Tapan & Frame Drum", "Medieval Lute", "Medieval Shawm"], "Fierce, adrenaline-pumping folk-metal medieval battle energy—slashing fiddle riffs over pounding tapan drums and hurdy-gurdy.", track_09_steel_crossroads),
    ("10_shieldwall_valfoix", "Shieldwall of Valfoix", "combat", "Option B", "A Aeolian • 3/4", 124, "Medieval War March × OSRS Tactics", "Tactical Turn-Based Skirmishes", ["Medieval Shawm", "Bowed Rebec", "Medieval Lute", "Occitan Harp", "Martial Tabor & Tapan"], "Calculated, punchy 3/4 medieval war march built for long turn-based tactical fights without listener fatigue.", track_10_shieldwall),
    ("11_seventh_beacon_burns", "The Seventh Beacon Burns", "boss", "Option A", "E Phrygian Dominant • 7/8", 132, "Witcher Occult × Balkan-Medieval", "Watchtower Ridge Boss (Master Corvin)", ["Hurdy-Gurdy", "Bowed Rebec", "Monastic Choir", "War Tapan 7/8", "Abbey Bell"], "Hypnotic 7/8 asymmetrical occult ritual showdown atop the burning cliffside watchtower.", track_11_seventh_beacon),
    ("12_hollow_shepherd_requiem", "Requiem of the Hollow Shepherd", "boss", "Option B", "D Phrygian • 4/4", 138, "Diablo × Witcher × Tragic Choir", "Final Boss (Montaillou Sunken Crypt)", ["Full Medieval Ensemble", "Cathedral Choir", "Doom Abbey Bell", "Hurdy-Gurdy", "Bowed Rebec", "War Tapan"], "Grand tragic final boss theme weaving a dark Phrygian echo of Montaillou's home melody into roaring choir, bells, and drums.", track_12_hollow_shepherd),
]


def main():
    only = set(sys.argv[1:])
    meta_list = []
    t_all = time.time()
    for tid, title, cat, opt, mode, bpm, insp, where, insts, desc, fn in TRACK_DEFS:
        if only and tid not in only:
            continue
        t0 = time.time()
        pcm, dur_s = fn()
        wav_path = os.path.join(OUT_DIR, f"{tid}.wav")
        save_wav(wav_path, pcm)
        dt = time.time() - t0
        print(f"  OK {tid:<28} {dur_s:5.1f}s  ({os.path.getsize(wav_path)/1024/1024:.2f} MB)  [{dt:.2f}s]")
        meta_list.append({
            "id": tid, "title": title, "category": cat, "option": opt,
            "mode": mode, "bpm": bpm, "inspiration": insp, "where": where,
            "instruments": insts, "desc": desc, "duration": round(dur_s, 2),
        })

    if not only:
        with open(os.path.join(OUT_DIR, "soundtrack_manifest.json"), "w", encoding="utf-8") as f:
            json.dump({"tracks": meta_list}, f, indent=2)
    print(f"SOUNDTRACK_COMPOSED_OK: {len(meta_list)} tracks in {time.time()-t_all:.1f}s")


if __name__ == "__main__":
    main()
