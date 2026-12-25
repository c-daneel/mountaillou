"""
MONTAILLOU — Physical-Modeling Medieval Instrument Synthesizer (NumPy + SciPy)

Authentic period instruments synthesized at 44.1 kHz stereo:
  - Medieval Lute (Karplus-Strong plucked gut string + lute soundboard formants)
  - 12-String Acoustic Lute-Guitar (Diablo Tristram-style detuned double-course)
  - Occitan / Celtic Harp (warm finger-plucked resonant harp)
  - Medieval Bowed Rebec / Folk Fiddle (rosin bow + 3-band wooden body formants + vibrato)
  - Viola da Gamba (deep bowed bass string)
  - Hurdy-Gurdy (continuous wheel drone + rhythmic trompette buzz wheel)
  - Wooden Recorder / Flute (air-jet chiff + hollow wood bore)
  - Medieval Shawm / War-Horn (double-reed conical bore)
  - Monastic Choir (multi-voice vocal-tract formant pad: Ah / Oh / Oo)
  - Cast-Bronze Abbey Bell (true campanology inharmonic partials)
  - Medieval Frame Drum (Bodhran / War Tapan) & Tambourine
  - Lush Stereo Early-Reflections + Multi-Tap Cathedral/Valley Reverb & Mastering
"""

import math
import numpy as np
from scipy.signal import butter, lfilter, sosfilt

SR = 44100


def note_freq(midi_note):
    return 440.0 * (2.0 ** ((midi_note - 69.0) / 12.0))


def _biquad_bp(x, fc, q, sr=SR):
    fc = max(30.0, min(fc, sr * 0.45))
    w0 = 2.0 * math.pi * fc / sr
    alpha = math.sin(w0) / (2.0 * max(0.25, q))
    b0 = alpha
    b1 = 0.0
    b2 = -alpha
    a0 = 1.0 + alpha
    a1 = -2.0 * math.cos(w0)
    a2 = 1.0 - alpha
    return lfilter([b0 / a0, b1 / a0, b2 / a0], [1.0, a1 / a0, a2 / a0], x)


def _lp(x, fc, order=2, sr=SR):
    fc = max(40.0, min(fc, sr * 0.46))
    sos = butter(order, fc / (sr * 0.5), btype="low", output="sos")
    return sosfilt(sos, x)


def _hp(x, fc, order=2, sr=SR):
    fc = max(20.0, min(fc, sr * 0.45))
    sos = butter(order, fc / (sr * 0.5), btype="high", output="sos")
    return sosfilt(sos, x)


def _adsr(n, a_s, d_s, s_lvl, r_s, sr=SR):
    na = max(1, int(a_s * sr))
    nd = max(1, int(d_s * sr))
    nr = max(1, int(r_s * sr))
    env = np.ones(n, dtype=np.float64) * s_lvl
    if na < n:
        env[:na] = np.linspace(0.0, 1.0, na)
    d_end = min(n, na + nd)
    if d_end > na:
        env[na:d_end] = np.linspace(1.0, s_lvl, d_end - na)
    r_start = max(0, n - nr)
    if r_start < n:
        env[r_start:] *= np.linspace(1.0, 0.0, n - r_start) ** 1.3
    return env


def karplus_strong(freq, dur, decay=0.9965, bright=0.58, pick_pos=0.22, rng=None):
    """Fractional-length Karplus-Strong plucked string with pick-position comb filtering."""
    if rng is None:
        rng = np.random.default_rng(int(freq * 100) & 0xFFFF)
    n_samples = max(64, int(dur * SR))
    period = max(4.0, SR / max(32.0, freq))
    N = int(period)
    frac = period - N

    # Exciter: warm filtered noise burst + soft thumb/plectrum impulse
    exc = rng.standard_normal(N)
    exc = _lp(exc, min(SR * 0.42, freq * (3.5 + bright * 9.0)), order=2)
    # Pick-position comb notch (authentic lute/harp pluck timbre)
    p_shift = max(1, int(N * pick_pos))
    if p_shift < N:
        exc = exc - 0.65 * np.roll(exc, p_shift)
    exc -= np.mean(exc)
    peak = np.max(np.abs(exc)) + 1e-9
    exc /= peak

    out = np.zeros(n_samples, dtype=np.float64)
    buf = exc.copy()
    # One-pole brightness damping coefficient
    b = 0.5 * (1.0 - 0.42 * (1.0 - bright))
    a_prev = 0.0
    # Vectorized block Karplus-Strong per period for ultra-fast crisp synthesis!
    pos = 0
    # Slight pitch-dependent natural decay
    d_eff = decay ** (1.0 + 0.12 * (freq / 440.0))
    while pos < n_samples:
        chunk = min(N, n_samples - pos)
        out[pos : pos + chunk] = buf[:chunk]
        # Lowpass string damping filter across ring buffer
        rolled = np.roll(buf, 1)
        rolled[0] = a_prev
        a_prev = buf[-1]
        buf = d_eff * ((1.0 - b) * buf + b * rolled)
        # Subtle linear fractional-delay interpolation for dead-on concert tuning!
        if frac > 1e-4:
            buf = (1.0 - frac) * buf + frac * np.roll(buf, 1)
        pos += chunk

    # Gentle release fade at tail
    fade = min(int(0.05 * SR), n_samples // 4)
    if fade > 1:
        out[-fade:] *= np.linspace(1.0, 0.0, fade)
    return out


# ============================================================================
# PERIOD MEDIEVAL INSTRUMENTS
# ============================================================================

def pluck_lute(midi_note, dur, vel=0.8, bright=0.52, rng=None):
    """Warm gut-strung 14th-century Medieval Lute with woody pear-body resonance."""
    f = note_freq(midi_note)
    s = karplus_strong(f, dur + 0.35, decay=0.9948, bright=bright, pick_pos=0.24, rng=rng)
    # Pear-shaped wooden lute body formants
    body = 0.28 * _biquad_bp(s, 225.0, 2.2) + 0.22 * _biquad_bp(s, 470.0, 2.5)
    sig = _lp(s * 0.82 + body, 5200.0, order=2)
    return sig * vel * 0.48


def pluck_12string(midi_note, dur, vel=0.8, rng=None):
    """Diablo Tristram-inspired shimmering 12-string lute-guitar (paired octave/unison courses)."""
    f = note_freq(midi_note)
    s1 = karplus_strong(f, dur + 0.55, decay=0.9968, bright=0.66, pick_pos=0.19, rng=rng)
    # Paired second string: octave up on bass notes, +4.5 cents shimmer on treble
    f2 = f * (2.002 if midi_note < 57 else 1.0026)
    s2 = karplus_strong(f2, dur + 0.55, decay=0.9960, bright=0.72, pick_pos=0.27, rng=rng)
    # Slight 6ms pluck strum stagger between strings in the course
    stagger = int(0.006 * SR)
    s2 = np.concatenate([np.zeros(stagger), s2[:-stagger]])
    body = 0.25 * _biquad_bp(s1, 195.0, 2.0) + 0.20 * _biquad_bp(s1, 410.0, 2.4)
    L = (s1 * 0.72 + s2 * 0.34 + body) * vel * 0.44
    R = (s1 * 0.46 + s2 * 0.62 + body) * vel * 0.44
    return np.stack([L, R], axis=1)


def pluck_harp(midi_note, dur, vel=0.75, rng=None):
    """Luminous Occitan / Celtic Folk Harp."""
    f = note_freq(midi_note)
    s = karplus_strong(f, dur + 0.75, decay=0.9974, bright=0.45, pick_pos=0.38, rng=rng)
    body = 0.22 * _biquad_bp(s, 310.0, 2.0) + 0.16 * _biquad_bp(s, 690.0, 2.2)
    sig = _lp(s * 0.85 + body, 4600.0, order=2)
    return sig * vel * 0.45


def bow_rebec(midi_note, dur, vel=0.75, vibrato_hz=5.3, vibrato_depth=0.010, grit=0.18, rng=None):
    """Expressive Medieval Bowed Rebec / Folk Fiddle (Witcher-style passionate folk string)."""
    if rng is None:
        rng = np.random.default_rng(int(midi_note * 31))
    n = max(64, int((dur + 0.16) * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f0 = note_freq(midi_note)

    # Delayed natural vibrato & subtle expressive pitch scoop into the note
    vib_env = np.clip((t - 0.12) / 0.22, 0.0, 1.0)
    scoop = 1.0 - 0.012 * np.exp(-t / 0.045)
    f_inst = f0 * scoop * (1.0 + vibrato_depth * vib_env * np.sin(2.0 * math.pi * vibrato_hz * t))
    phase = 2.0 * math.pi * np.cumsum(f_inst) / SR

    # Additive band-limited bowed-string spectrum (warmer natural gut-string rolloff)
    sig = np.zeros(n, dtype=np.float64)
    for k in range(1, 9):
        if f0 * k >= SR * 0.40:
            break
        amp = (1.0 / (k ** 1.48)) * (1.0 + 0.14 * math.sin(k * 1.3))
        sig += amp * np.sin(k * phase)

    # Subtle woody bow-hair friction
    rosin = _biquad_bp(rng.standard_normal(n), min(3200.0, f0 * 3.5 + 750.0), 2.2) * (grit * 0.55)
    raw = sig + rosin

    # Wooden medieval rebec/fiddle body formants (warm wood, zero harsh nasal buzz)
    b1 = _biquad_bp(raw, 285.0, 2.2) * 0.65
    b2 = _biquad_bp(raw, 680.0, 2.5) * 0.42
    b3 = _biquad_bp(raw, 1850.0, 3.0) * 0.18
    out = _lp(raw * 0.34 + b1 + b2 + b3, 3400.0, order=2)

    env = _adsr(n, min(0.065, dur * 0.22), 0.10, 0.78, min(0.11, dur * 0.30))
    return out * env * vel * 0.32


def bow_gamba(midi_note, dur, vel=0.75, rng=None):
    """Deep, velvety Viola da Gamba / Medieval Bowed Cello bass."""
    if rng is None:
        rng = np.random.default_rng(int(midi_note * 19))
    n = max(64, int((dur + 0.28) * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f0 = note_freq(midi_note)
    vib = 1.0 + 0.005 * np.clip((t - 0.2) / 0.3, 0.0, 1.0) * np.sin(2.0 * math.pi * 4.4 * t)
    phase = 2.0 * math.pi * np.cumsum(f0 * vib) / SR

    sig = np.zeros(n, dtype=np.float64)
    for k in range(1, 9):
        if f0 * k >= SR * 0.4:
            break
        sig += (1.0 / (k ** 1.25)) * np.sin(k * phase)
    body = _biquad_bp(sig, 150.0, 2.0) * 0.65 + _biquad_bp(sig, 420.0, 2.5) * 0.38
    out = _lp(sig * 0.42 + body, 1900.0, order=2)
    env = _adsr(n, min(0.16, dur * 0.3), 0.20, 0.85, 0.26)
    return out * env * vel * 0.42


def hurdy_gurdy_drone(root_midi, dur, vel=0.55, buzz_bpm=0.0, buzz_pattern=None, rng=None):
    """Authentic Medieval Hurdy-Gurdy: rosined wooden wheel drone (root + fifth) + rhythmic trompette buzz."""
    if rng is None:
        rng = np.random.default_rng(int(root_midi * 73))
    n = max(64, int(dur * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f1 = note_freq(root_midi)
    f5 = note_freq(root_midi + 7)
    # Subtle wooden wheel speed wobble (~1.8 Hz)
    wob = 1.0 + 0.0022 * np.sin(2.0 * math.pi * 1.85 * t)
    p1 = 2.0 * math.pi * np.cumsum(f1 * wob) / SR
    p5 = 2.0 * math.pi * np.cumsum(f5 * wob) / SR

    drone = np.zeros(n, dtype=np.float64)
    for k in range(1, 7):
        drone += (0.85 / (k ** 1.45)) * np.sin(k * p1)
        if k <= 5:
            drone += (0.38 / (k ** 1.50)) * np.sin(k * p5)

    # Trompette buzzing bridge pulses (warm woody rhythmic snap, never harsh!)
    if buzz_bpm > 0 and buzz_pattern:
        step_dur = 60.0 / buzz_bpm / 2.0  # eighth-note steps
        buzz_env = np.zeros(n, dtype=np.float64)
        total_steps = int(dur / step_dur)
        for st in range(total_steps):
            lvl = buzz_pattern[st % len(buzz_pattern)]
            if lvl > 0:
                i0 = int(st * step_dur * SR)
                blen = min(int(0.085 * SR), n - i0)
                if blen > 4:
                    tt = np.linspace(0.0, 1.0, blen)
                    buzz_env[i0 : i0 + blen] += lvl * (np.sin(tt * math.pi) ** 0.75)
        buzz_tone = np.zeros(n, dtype=np.float64)
        for k in range(2, 9):
            buzz_tone += (0.28 / (k ** 1.1)) * np.sin(k * p1)
        buzz_tone = _biquad_bp(buzz_tone + rng.standard_normal(n) * 0.08, 980.0, 2.0)
        drone = drone + buzz_tone * buzz_env * 0.72

    # Warm wooden hurdy-gurdy resonator box
    out = _biquad_bp(drone, 220.0, 1.8) * 0.58 + _biquad_bp(drone, 620.0, 2.2) * 0.38 + drone * 0.22
    out = _lp(out, 2100.0, order=2)
    env = _adsr(n, 0.35, 0.2, 0.95, 0.45)
    return out * env * vel * 0.16


def wood_recorder(midi_note, dur, vel=0.72, breath=0.12, rng=None):
    """Lyrical Medieval Wooden Recorder / Folk Flute with gentle breath chiff."""
    if rng is None:
        rng = np.random.default_rng(int(midi_note * 47))
    n = max(64, int((dur + 0.12) * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f0 = note_freq(midi_note)
    vib_env = np.clip((t - 0.14) / 0.22, 0.0, 1.0)
    f_inst = f0 * (1.0 + 0.008 * vib_env * np.sin(2.0 * math.pi * 5.0 * t))
    phase = 2.0 * math.pi * np.cumsum(f_inst) / SR

    # Hollow wooden bore: strong fundamental, gentle 2nd, woody 3rd
    tone = 1.0 * np.sin(phase) + 0.26 * np.sin(2.0 * phase) + 0.11 * np.sin(3.0 * phase) + 0.04 * np.sin(4.0 * phase)
    # Initial air-jet chiff
    chiff_env = np.exp(-t / 0.032)
    air = _biquad_bp(rng.standard_normal(n), min(4500.0, f0 * 2.2), 2.4) * (breath * 0.35 + chiff_env * 0.42)
    out = _lp(tone + air, 5200.0, order=2)
    env = _adsr(n, min(0.055, dur * 0.22), 0.10, 0.82, min(0.12, dur * 0.3))
    return out * env * vel * 0.34


def medieval_shawm(midi_note, dur, vel=0.68, rng=None):
    """Bright Medieval Double-Reed Shawm / Ceremonial Horn."""
    if rng is None:
        rng = np.random.default_rng(int(midi_note * 59))
    n = max(64, int((dur + 0.12) * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f0 = note_freq(midi_note)
    vib = 1.0 + 0.007 * np.clip((t - 0.12) / 0.2, 0.0, 1.0) * np.sin(2.0 * math.pi * 5.2 * t)
    phase = 2.0 * math.pi * np.cumsum(f0 * vib) / SR

    sig = np.zeros(n, dtype=np.float64)
    for k in range(1, 10):
        if f0 * k >= SR * 0.42:
            break
        sig += (1.0 / (k ** 0.92)) * np.sin(k * phase)
    # Conical double-reed formants
    out = _biquad_bp(sig, 720.0, 2.4) * 0.55 + _biquad_bp(sig, 1550.0, 2.8) * 0.45 + sig * 0.18
    out = _lp(out, 3800.0, order=2)
    env = _adsr(n, 0.04, 0.08, 0.85, 0.10)
    return out * env * vel * 0.28


def monastic_choir(midi_note, dur, vel=0.60, vowel="ah", rng=None):
    """3-voice Gregorian / Occitan Monastic Choir with vocal-tract formant filtering."""
    if rng is None:
        rng = np.random.default_rng(int(midi_note * 83))
    n = max(64, int((dur + 0.55) * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f0 = note_freq(midi_note)

    raw = np.zeros(n, dtype=np.float64)
    for det, v_rate in [(-0.0045, 4.7), (0.0, 5.1), (0.0048, 5.4)]:
        fi = f0 * (1.0 + det) * (1.0 + 0.006 * np.sin(2.0 * math.pi * v_rate * t))
        ph = 2.0 * math.pi * np.cumsum(fi) / SR
        for k in range(1, 11):
            if f0 * k >= SR * 0.42:
                break
            raw += (1.0 / (k ** 1.1)) * np.sin(k * ph)
    raw /= 3.0

    formants = {
        "ah": [(680.0, 5.0, 0.65), (1150.0, 6.0, 0.45), (2550.0, 7.0, 0.16)],
        "oh": [(460.0, 5.0, 0.70), (840.0, 6.0, 0.42), (2450.0, 7.0, 0.12)],
        "oo": [(330.0, 5.0, 0.78), (740.0, 6.0, 0.30), (2350.0, 7.0, 0.08)],
    }.get(vowel, [(680.0, 5.0, 0.65), (1150.0, 6.0, 0.45)])

    out = np.zeros(n, dtype=np.float64)
    for fc, q, g in formants:
        out += _biquad_bp(raw, fc, q) * g
    out = _lp(out + raw * 0.06, 3600.0, order=2)
    env = _adsr(n, min(0.45, dur * 0.35), 0.25, 0.88, 0.52)
    return out * env * vel * 0.42


def abbey_bell(midi_note, dur=4.5, vel=0.65):
    """Authentic Cast-Bronze Abbey Church Bell with campanology inharmonic partials."""
    n = max(64, int(dur * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f0 = note_freq(midi_note)
    partials = [
        (0.500, 0.55, 3.8),   # Hum
        (1.000, 1.00, 2.9),   # Prime
        (1.183, 0.62, 2.2),   # Minor 3rd Tierce (iconic medieval bell sadness!)
        (1.506, 0.38, 1.7),   # Quint
        (2.000, 0.48, 1.4),   # Nominal
        (2.514, 0.22, 0.9),   # Superquint
        (3.011, 0.14, 0.65),  # Octave nominal
    ]
    sig = np.zeros(n, dtype=np.float64)
    for ratio, amp, tau in partials:
        if f0 * ratio < SR * 0.44:
            sig += amp * np.exp(-t / tau) * np.sin(2.0 * math.pi * (f0 * ratio) * t)
    # Soft metallic clapper strike
    strike = np.exp(-t / 0.008) * np.sin(2.0 * math.pi * f0 * 4.2 * t) * 0.25
    env_att = np.clip(t / 0.006, 0.0, 1.0)
    return (sig + strike) * env_att * vel * 0.34


def frame_drum(vel=0.8, pitch=84.0, rim=False, rng=None):
    """Medieval Bodhran / Frame Drum & War Tapan with natural skin pitch drop."""
    if rng is None:
        rng = np.random.default_rng(int(pitch * 13))
    dur = 0.22 if rim else 0.42
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    if rim:
        click = _biquad_bp(rng.standard_normal(n), 920.0, 2.8) * np.exp(-t / 0.022)
        skin = np.sin(2.0 * math.pi * (pitch * 2.1) * t) * np.exp(-t / 0.055)
        return (click * 0.85 + skin * 0.45) * vel * 0.52
    # Deep resonant goatskin drum with realistic downward pitch bend on strike
    f_inst = pitch * (1.0 + 0.58 * np.exp(-t / 0.028))
    ph = 2.0 * math.pi * np.cumsum(f_inst) / SR
    skin = np.sin(ph) * np.exp(-t / 0.18) + 0.38 * np.sin(1.59 * ph) * np.exp(-t / 0.09)
    thump = _lp(rng.standard_normal(n), 460.0, order=2) * np.exp(-t / 0.020) * 0.68
    return (skin + thump) * vel * 0.78


def tambourine(vel=0.45, rng=None):
    """Crisp medieval brass-jingle tambourine / censer shake."""
    if rng is None:
        rng = np.random.default_rng(912)
    n = int(0.16 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    nz = _hp(rng.standard_normal(n), 5200.0, order=2)
    # Metallic jingle partials
    jin = (
        np.sin(2.0 * math.pi * 6400.0 * t)
        + 0.7 * np.sin(2.0 * math.pi * 8150.0 * t)
        + 0.5 * np.sin(2.0 * math.pi * 9720.0 * t)
    )
    env = np.exp(-t / 0.048) * (1.0 + 0.4 * np.sin(2.0 * math.pi * 38.0 * t))
    return (nz * 0.6 + jin * 0.12) * env * vel * 0.28


# ============================================================================
# STEREO MIXER, CATHEDRAL/VALLEY REVERB & BROADCAST MASTERING
# ============================================================================

class StereoCanvas:
    def __init__(self, dur_s, sr=SR):
        self.sr = sr
        self.n = int((dur_s + 2.5) * sr)
        self.buf = np.zeros((self.n, 2), dtype=np.float64)

    def add(self, sig, start_s, pan=0.0, gain=1.0):
        """Mix mono or stereo buffer at start_s with equal-power stereo panning (-1..+1)."""
        i0 = int(start_s * self.sr)
        if i0 >= self.n or i0 < 0:
            return
        if sig.ndim == 2:
            m = min(sig.shape[0], self.n - i0)
            self.buf[i0 : i0 + m] += sig[:m] * gain
        else:
            m = min(sig.shape[0], self.n - i0)
            ang = (max(-1.0, min(1.0, pan)) + 1.0) * 0.25 * math.pi
            self.buf[i0 : i0 + m, 0] += sig[:m] * (math.cos(ang) * gain)
            self.buf[i0 : i0 + m, 1] += sig[:m] * (math.sin(ang) * gain)


def apply_stereo_reverb(stereo, room_size=0.68, wet=0.28, damp_hz=3400.0):
    """Lush algorithmic stereo Schroeder/FDN reverb (stone cathedral / Pyrenean valley)."""
    n = stereo.shape[0]
    mono = 0.5 * (stereo[:, 0] + stereo[:, 1])
    # Prime-length comb delays (in samples at 44.1 kHz) for zero metallic ringing
    delays_L = [1553, 1987, 2411, 2903]
    delays_R = [1609, 2053, 2477, 2999]
    fb = 0.70 + 0.18 * room_size

    def comb_bank(x, delays):
        acc = np.zeros(n, dtype=np.float64)
        for d in delays:
            d_sc = max(200, int(d * (0.65 + 0.65 * room_size)))
            # Multi-tap exponential impulse response approximation (vectorized, fast & silky!)
            y = np.zeros(n, dtype=np.float64)
            g = 1.0
            shift = d_sc
            while shift < n and g > 0.008:
                y[shift:] += g * x[: n - shift]
                g *= fb
                shift += d_sc
            acc += y
        return acc / len(delays)

    rev_L = _lp(comb_bank(mono, delays_L), damp_hz, order=2)
    rev_R = _lp(comb_bank(mono, delays_R), damp_hz, order=2)

    # Gentle early reflections for tactile acoustic space
    for ms, gL, gR in [(18, 0.22, 0.14), (31, 0.14, 0.21), (47, 0.12, 0.10)]:
        sh = int(ms * 0.001 * SR)
        if sh < n:
            rev_L[sh:] += stereo[: n - sh, 0] * gL
            rev_R[sh:] += stereo[: n - sh, 1] * gR

    out = np.empty_like(stereo)
    out[:, 0] = stereo[:, 0] * (1.0 - wet * 0.35) + rev_L * wet
    out[:, 1] = stereo[:, 1] * (1.0 - wet * 0.35) + rev_R * wet
    return out


def master_and_trim(stereo, target_dur_s, loop_crossfade_s=0.6):
    """Seamless loop tail wrap, subtle warmth limiter, and -1.2 dBFS peak normalization."""
    n_target = int(target_dur_s * SR)
    out = stereo[:n_target].copy()
    # Wrap reverb tail seamlessly back into beginning for click-free infinite looping!
    tail = stereo[n_target:]
    wrap_n = min(tail.shape[0], n_target // 3)
    if wrap_n > 0:
        fade = np.linspace(1.0, 0.0, wrap_n)[:, None]
        out[:wrap_n] += tail[:wrap_n] * fade * 0.85

    # Remove DC offset
    out -= np.mean(out, axis=0, keepdims=True)
    # Gentle musical soft-saturation for analog warmth
    rms = np.sqrt(np.mean(out ** 2)) + 1e-9
    out = out / (rms * 4.8)
    out = np.tanh(out * 1.15)
    peak = np.max(np.abs(out)) + 1e-9
    out = out * (0.86 / peak)

    # Tiny 12ms fade in/out guard for zero boundary click
    g = min(int(0.012 * SR), n_target // 10)
    out[:g] *= np.linspace(0.0, 1.0, g)[:, None]
    out[-g:] *= np.linspace(1.0, 0.0, g)[:, None]
    return (np.clip(out, -1.0, 1.0) * 32767.0).astype(np.int16)
