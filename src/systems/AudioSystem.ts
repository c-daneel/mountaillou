import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { SoundtrackManifest, SoundtrackTrack } from '../core/types';
import { getRegionConfig } from '../data/regions';

export type SfxKind =
  | 'click' | 'sword' | 'bow' | 'fire' | 'frost' | 'bell' | 'smoke' | 'coin'
  | 'page' | 'trap' | 'levelup' | 'telegraph' | 'magic' | 'heal' | 'hearth' | 'victory';

type ToneSpec = [OscillatorType, number, number, number, number?, number?];
type NoiseSpec = [number, number, number];
const SFX_TONES: Partial<Record<SfxKind, ToneSpec[]>> = {
  click: [['triangle', 520, 340, 0.065, 0, 0.45]],
  sword: [['sawtooth', 260, 72, 0.16, 0, 0.9]],
  bow: [['triangle', 680, 190, 0.12, 0, 0.7]],
  fire: [['sawtooth', 180, 90, 0.24, 0, 0.6]],
  frost: [['sine', 1320, 880, 0.15, 0, 0.6], ['triangle', 1760, 1180, 0.18, 0.05, 0.5]],
  bell: [['sine', 587, 582, 0.55, 0, 0.85], ['sine', 1174, 1168, 0.35, 0, 0.45]],
  coin: [['sine', 1480, 1520, 0.09, 0, 0.65], ['sine', 1975, 2020, 0.14, 0.07, 0.65]],
  trap: [['square', 380, 120, 0.09, 0, 0.8]],
  telegraph: [['sawtooth', 110, 62, 0.38, 0, 0.95], ['triangle', 165, 92, 0.35, 0.06, 0.7]],
  magic: [['sine', 360, 740, 0.25, 0, 0.8], ['triangle', 540, 1080, 0.22, 0.04, 0.4]],
  heal: [392, 494, 587].map((f, i) => ['triangle', f, f * 1.01, 0.32, i * 0.08, 0.65]),
  hearth: [392, 494, 587].map((f, i) => ['triangle', f, f * 1.01, 0.32, i * 0.08, 0.65]),
  levelup: [392, 494, 587, 784, 988].map((f, i) => ['triangle', f, f * 1.01, 0.34, i * 0.075, 0.8]),
  victory: [440, 554, 659, 880].map((f, i) => ['triangle', f, f * 1.01, 0.36, i * 0.085, 0.75]),
};
const SFX_NOISE: Partial<Record<SfxKind, NoiseSpec>> = {
  sword: [0.11, 2200, 0.55], bow: [0.09, 1400, 0.4], fire: [0.28, 420, 1.0],
  smoke: [0.32, 700, 0.85], page: [0.14, 3200, 0.45], trap: [0.08, 1800, 0.6],
};

export class AudioSystem {
  private tracks: SoundtrackTrack[] = [];
  private currentTrackId: string | null = null;
  private activeAudio: HTMLAudioElement | null = null;
  private fadingAudio: HTMLAudioElement | null = null;
  private pendingPlayAudio: HTMLAudioElement | null = null;
  private fadeRaf = 0;
  private unlocked = false;
  private audioCtx: AudioContext | null = null;
  private ambientGain: GainNode | null = null;
  private ambientFilter: BiquadFilterNode | null = null;
  private ambientRunning = false;

  public init(manifest: SoundtrackManifest): void {
    this.tracks = manifest.tracks;
    const onUserGesture = () => {
      if (!this.unlocked) {
        this.unlocked = true;
        this.syncContextTrack();
        this.syncAmbientSoundscape();
      } else if (this.pendingPlayAudio && this.pendingPlayAudio === this.activeAudio) {
        if (!gameStore.state.settings.musicMuted) {
          this.pendingPlayAudio.play().then(() => { this.pendingPlayAudio = null; }).catch(() => {});
        } else {
          this.pendingPlayAudio = null;
        }
      }
      if (this.audioCtx?.state === 'suspended') this.audioCtx.resume().catch(() => {});
    };
    if (typeof window !== 'undefined') {
      for (const ev of ['pointerdown', 'click', 'keydown'] as const) {
        window.addEventListener(ev, onUserGesture, { passive: true });
      }
    }
    eventBus.on('audio:contextChanged', () => { this.syncContextTrack(); this.syncAmbientSoundscape(); });
    eventBus.on('audio:playTrack', ({ trackId, manual }) => {
      if (manual) {
        const curVol = gameStore.state.settings.musicVolume;
        gameStore.updateSettings(
          { autoRegionMusic: false, preferredTrackOverride: trackId, musicMuted: false, musicVolume: curVol <= 0.01 ? 0.5 : curVol },
          { silentUi: false }
        );
        return;
      }
      this.playTrack(trackId);
    });
  }

  public getTracks(): SoundtrackTrack[] { return this.tracks; }
  public getCurrentTrack(): SoundtrackTrack | null {
    return this.currentTrackId ? this.tracks.find((t) => t.id === this.currentTrackId) ?? null : null;
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.audioCtx = new Ctx();
    }
    if (this.audioCtx.state === 'suspended') this.audioCtx.resume().catch(() => {});
    return this.audioCtx;
  }

  private syncAmbientSoundscape(): void {
    const { ambientAudio, sfxVolume } = gameStore.state.settings;
    if (!this.unlocked) return;
    if (!ambientAudio || sfxVolume <= 0.02) {
      this.ambientGain?.gain.setTargetAtTime(0.0001, this.audioCtx?.currentTime ?? 0, 0.25);
      return;
    }
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    if (!this.ambientRunning) {
      try {
        const len = ctx.sampleRate * 2;
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const out = buf.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.95 * b2 + w * 0.048;
          out[i] = (b0 + b1 + b2 + w * 0.02) * 0.35;
        }
        const src = ctx.createBufferSource();
        src.buffer = buf; src.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass'; filter.frequency.value = 340; filter.Q.value = 1.2;
        const gain = ctx.createGain();
        gain.gain.value = 0.0001;
        src.connect(filter); filter.connect(gain); gain.connect(ctx.destination); src.start();
        this.ambientFilter = filter; this.ambientGain = gain; this.ambientRunning = true;
      } catch { return; }
    }
    if (this.ambientFilter && this.ambientGain) {
      const reg = gameStore.state.currentRegionId;
      const [freq, g] =
        reg === 'river_shrine' || reg === 'wheat_farms' ? [620, 0.042] :
        reg === 'shepherd_passes' || reg === 'watchtower_ridge' ? [480, 0.045] :
        reg === 'dungeon_mines' || reg === 'dungeon_crypt' ? [160, 0.032] : [320, 0.035];
      this.ambientFilter.frequency.setTargetAtTime(freq, ctx.currentTime, 0.5);
      this.ambientGain.gain.setTargetAtTime(g * sfxVolume, ctx.currentTime, 0.5);
    }
  }

  public syncContextTrack(): void {
    const { settings, mode, currentRegionId, combat } = gameStore.state;
    if (this.activeAudio) {
      this.activeAudio.muted = settings.musicMuted;
      if (!settings.musicMuted) {
        if (!this.fadeRaf) this.activeAudio.volume = Math.max(0, Math.min(1, settings.musicVolume));
        if (this.activeAudio.paused && this.unlocked) {
          this.activeAudio.play().catch(() => { this.pendingPlayAudio = this.activeAudio; });
        }
      }
    }
    if (settings.musicMuted) {
      if (this.fadingAudio) { this.fadingAudio.muted = true; this.fadingAudio.pause(); this.fadingAudio = null; }
      if (this.fadeRaf) { cancelAnimationFrame(this.fadeRaf); this.fadeRaf = 0; }
      if (this.activeAudio) this.activeAudio.volume = 0;
      return;
    }
    let targetTrackId: string;
    if (!settings.autoRegionMusic && settings.preferredTrackOverride) {
      targetTrackId = settings.preferredTrackOverride;
    } else if (mode === 'party_select') {
      targetTrackId = '01_woodsmoke_montaillou';
    } else if (mode === 'combat' && combat) {
      const boss = combat.units.find((u) => !u.isHero && u.isBoss && u.hp > 0);
      targetTrackId = boss?.def?.bossTrackId ?? getRegionConfig(combat.regionId || currentRegionId).combatTrackId;
    } else {
      const cfg = getRegionConfig(currentRegionId);
      targetTrackId = settings.lighting === 'twilight' ? cfg.altTrackId : cfg.defaultTrackId;
    }
    if (targetTrackId !== this.currentTrackId || !this.activeAudio) this.playTrack(targetTrackId);
  }

  public playTrack(trackId: string): void {
    if (!this.tracks.some((t) => t.id === trackId)) return;
    this.currentTrackId = trackId;
    if (!this.unlocked) return;
    if (this.fadingAudio) { this.fadingAudio.pause(); this.fadingAudio = null; }
    if (this.fadeRaf) { cancelAnimationFrame(this.fadeRaf); this.fadeRaf = 0; }

    const oldAudio = this.activeAudio;
    const nextAudio = new Audio(`./audio/${trackId}.mp3`);
    nextAudio.loop = true; nextAudio.volume = 0; nextAudio.muted = gameStore.state.settings.musicMuted;
    this.activeAudio = nextAudio; this.fadingAudio = oldAudio; this.pendingPlayAudio = null;
    if (!gameStore.state.settings.musicMuted) {
      nextAudio.play().catch(() => { if (this.activeAudio === nextAudio) this.pendingPlayAudio = nextAudio; });
    }
    const start = performance.now(), startOldVol = oldAudio ? oldAudio.volume : 0;
    const step = (now: number) => {
      const { musicVolume, musicMuted } = gameStore.state.settings;
      const t = Math.max(0, Math.min(1, (now - start) / 900));
      if (this.activeAudio === nextAudio) {
        nextAudio.muted = musicMuted;
        nextAudio.volume = musicMuted ? 0 : Math.max(0, Math.min(1, musicVolume * t));
      }
      if (oldAudio) {
        oldAudio.muted = musicMuted;
        oldAudio.volume = musicMuted ? 0 : Math.max(0, Math.min(1, startOldVol * (1 - t)));
      }
      if (t < 1 && !musicMuted) this.fadeRaf = requestAnimationFrame(step);
      else { oldAudio?.pause(); this.fadingAudio = null; this.fadeRaf = 0; }
    };
    this.fadeRaf = requestAnimationFrame(step);
    if (gameStore.state.activeModal === 'settings') gameStore.emitChange();
  }

  public playSfx(kind: SfxKind): void {
    const { sfxVolume } = gameStore.state.settings;
    if (sfxVolume <= 0.01) return;
    try {
      const ctx = this.ensureAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime, vol = 0.14 * sfxVolume;
      for (const [type, f0, f1, dur, delay = 0, gs = 1] of SFX_TONES[kind] ?? []) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f0, now + delay);
        o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + delay + dur);
        g.gain.setValueAtTime(vol * gs, now + delay);
        g.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
        o.connect(g); g.connect(ctx.destination);
        o.start(now + delay); o.stop(now + delay + dur + 0.01);
      }
      const n = SFX_NOISE[kind];
      if (n) {
        const [dur, freq, gs] = n;
        const len = Math.max(256, Math.floor(ctx.sampleRate * dur));
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
        const src = ctx.createBufferSource(); src.buffer = buf;
        const flt = ctx.createBiquadFilter(); flt.type = 'bandpass'; flt.frequency.value = freq;
        const g = ctx.createGain();
        g.gain.setValueAtTime(vol * gs, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + dur);
        src.connect(flt); flt.connect(g); g.connect(ctx.destination); src.start(now);
      }
    } catch { /* non-critical */ }
  }
}

export const audioSystem = new AudioSystem();
