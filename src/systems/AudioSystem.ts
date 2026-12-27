import { eventBus } from '../core/eventBus';
import { gameStore } from '../core/gameState';
import type { SoundtrackManifest, SoundtrackTrack } from '../core/types';
import { getRegionConfig } from '../data/regions';

export type SfxKind =
  | 'click'
  | 'sword'
  | 'bow'
  | 'fire'
  | 'frost'
  | 'bell'
  | 'smoke'
  | 'coin'
  | 'page'
  | 'trap'
  | 'levelup'
  | 'telegraph'
  | 'magic'
  | 'heal'
  | 'hearth'
  | 'victory';

export class AudioSystem {
  private tracks: SoundtrackTrack[] = [];
  private currentTrackId: string | null = null;
  private activeAudio: HTMLAudioElement | null = null;
  private fadingAudio: HTMLAudioElement | null = null;
  private pendingPlayAudio: HTMLAudioElement | null = null;
  private fadeRaf = 0;
  private unlocked = false;
  private audioCtx: AudioContext | null = null;

  // Procedural ambient soundscape bed (subtle alpine wind / hearth crackle / cavern resonance)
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
          this.pendingPlayAudio
            .play()
            .then(() => {
              this.pendingPlayAudio = null;
            })
            .catch(() => {});
        } else {
          this.pendingPlayAudio = null;
        }
      }
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', onUserGesture, { passive: true });
    window.addEventListener('click', onUserGesture, { passive: true });
    window.addEventListener('keydown', onUserGesture, { passive: true });

    eventBus.on('audio:contextChanged', () => {
      this.syncContextTrack();
      this.syncAmbientSoundscape();
    });
    eventBus.on('audio:playTrack', ({ trackId, manual }) => {
      if (manual) {
        const curVol = gameStore.state.settings.musicVolume;
        gameStore.updateSettings(
          {
            autoRegionMusic: false,
            preferredTrackOverride: trackId,
            musicMuted: false,
            musicVolume: curVol <= 0.01 ? 0.5 : curVol,
          },
          { silentUi: false }
        );
        return;
      }
      this.playTrack(trackId);
    });
  }

  public getTracks(): SoundtrackTrack[] {
    return this.tracks;
  }

  public getCurrentTrack(): SoundtrackTrack | null {
    if (!this.currentTrackId) return null;
    return this.tracks.find((t) => t.id === this.currentTrackId) ?? null;
  }

  private ensureAudioContext(): AudioContext | null {
    if (!this.audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.audioCtx = new Ctx();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  private syncAmbientSoundscape(): void {
    const { ambientAudio, sfxVolume } = gameStore.state.settings;
    if (!this.unlocked) return;

    if (!ambientAudio || sfxVolume <= 0.02) {
      if (this.ambientGain && this.audioCtx) {
        this.ambientGain.gain.setTargetAtTime(0.0001, this.audioCtx.currentTime, 0.25);
      }
      return;
    }

    const ctx = this.ensureAudioContext();
    if (!ctx) return;

    if (!this.ambientRunning) {
      try {
        const bufferSize = ctx.sampleRate * 2;
        const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const output = noiseBuffer.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < bufferSize; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.997 * b0 + white * 0.029;
          b1 = 0.985 * b1 + white * 0.032;
          b2 = 0.950 * b2 + white * 0.048;
          output[i] = (b0 + b1 + b2 + white * 0.02) * 0.35;
        }
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        src.loop = true;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 340;
        filter.Q.value = 1.2;

        const gain = ctx.createGain();
        gain.gain.value = 0.0001;

        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start();

        this.ambientFilter = filter;
        this.ambientGain = gain;
        this.ambientRunning = true;
      } catch {
        return;
      }
    }

    if (this.ambientFilter && this.ambientGain) {
      const reg = gameStore.state.currentRegionId;
      let freq = 320;
      let targetGain = 0.035 * sfxVolume;
      if (reg === 'river_shrine' || reg === 'wheat_farms') {
        freq = 620; // rushing river brook
        targetGain = 0.042 * sfxVolume;
      } else if (reg === 'shepherd_passes' || reg === 'watchtower_ridge') {
        freq = 480; // alpine ridge wind
        targetGain = 0.045 * sfxVolume;
      } else if (reg === 'dungeon_mines' || reg === 'dungeon_crypt') {
        freq = 160; // deep underground cavern hum
        targetGain = 0.032 * sfxVolume;
      }
      this.ambientFilter.frequency.setTargetAtTime(freq, ctx.currentTime, 0.5);
      this.ambientGain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.5);
    }
  }

  public syncContextTrack(): void {
    const { settings, mode, currentRegionId, combat } = gameStore.state;

    if (this.activeAudio) {
      this.activeAudio.muted = settings.musicMuted;
      if (!settings.musicMuted) {
        if (!this.fadeRaf) {
          this.activeAudio.volume = Math.max(0, Math.min(1, settings.musicVolume));
        }
        if (this.activeAudio.paused && this.unlocked) {
          this.activeAudio.play().catch(() => {
            this.pendingPlayAudio = this.activeAudio;
          });
        }
      }
    }

    if (settings.musicMuted) {
      if (this.fadingAudio) {
        this.fadingAudio.muted = true;
        this.fadingAudio.pause();
        this.fadingAudio = null;
      }
      if (this.fadeRaf) {
        cancelAnimationFrame(this.fadeRaf);
        this.fadeRaf = 0;
      }
      if (this.activeAudio) {
        this.activeAudio.volume = 0;
      }
      return;
    }

    let targetTrackId: string;

    if (!settings.autoRegionMusic && settings.preferredTrackOverride) {
      targetTrackId = settings.preferredTrackOverride;
    } else if (mode === 'party_select') {
      targetTrackId = '01_woodsmoke_montaillou';
    } else if (mode === 'combat' && combat) {
      const bossUnit = combat.units.find((u) => !u.isHero && u.isBoss && u.hp > 0);
      if (bossUnit?.def?.bossTrackId) {
        targetTrackId = bossUnit.def.bossTrackId;
      } else {
        targetTrackId = getRegionConfig(combat.regionId || currentRegionId).combatTrackId;
      }
    } else {
      const cfg = getRegionConfig(currentRegionId);
      targetTrackId = settings.lighting === 'twilight' ? cfg.altTrackId : cfg.defaultTrackId;
    }

    if (targetTrackId !== this.currentTrackId || !this.activeAudio) {
      this.playTrack(targetTrackId);
    }
  }

  public playTrack(trackId: string): void {
    const found = this.tracks.find((t) => t.id === trackId);
    if (!found) return;

    this.currentTrackId = trackId;

    if (!this.unlocked) {
      return;
    }

    if (this.fadingAudio) {
      this.fadingAudio.pause();
      this.fadingAudio = null;
    }
    if (this.fadeRaf) {
      cancelAnimationFrame(this.fadeRaf);
      this.fadeRaf = 0;
    }

    const oldAudio = this.activeAudio;
    const nextAudio = new Audio(`./audio/${trackId}.mp3`);
    nextAudio.loop = true;
    nextAudio.volume = 0;
    nextAudio.muted = gameStore.state.settings.musicMuted;

    this.activeAudio = nextAudio;
    this.fadingAudio = oldAudio;
    this.pendingPlayAudio = null;

    if (!gameStore.state.settings.musicMuted) {
      nextAudio.play().catch(() => {
        if (this.activeAudio === nextAudio) {
          this.pendingPlayAudio = nextAudio;
        }
      });
    }

    const start = performance.now();
    const duration = 900;
    const startOldVol = oldAudio ? oldAudio.volume : 0;

    const step = (now: number) => {
      const { musicVolume, musicMuted } = gameStore.state.settings;
      const t = Math.max(0, Math.min(1, (now - start) / duration));
      if (this.activeAudio === nextAudio) {
        nextAudio.muted = musicMuted;
        nextAudio.volume = musicMuted ? 0 : Math.max(0, Math.min(1, musicVolume * t));
      }
      if (oldAudio) {
        oldAudio.muted = musicMuted;
        oldAudio.volume = musicMuted ? 0 : Math.max(0, Math.min(1, startOldVol * (1 - t)));
      }
      if (t < 1 && !musicMuted) {
        this.fadeRaf = requestAnimationFrame(step);
      } else {
        if (oldAudio) oldAudio.pause();
        this.fadingAudio = null;
        this.fadeRaf = 0;
      }
    };
    this.fadeRaf = requestAnimationFrame(step);
    if (gameStore.state.activeModal === 'settings') {
      gameStore.emitChange();
    }
  }

  public playSfx(kind: SfxKind): void {
    const { sfxVolume } = gameStore.state.settings;
    if (sfxVolume <= 0.01) return;
    try {
      const ctx = this.ensureAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const vol = 0.14 * sfxVolume;

      const playTone = (
        type: OscillatorType,
        f0: number,
        f1: number,
        dur: number,
        delay = 0,
        gainScale = 1.0
      ) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f0, now + delay);
        o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + delay + dur);
        g.gain.setValueAtTime(vol * gainScale, now + delay);
        g.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
        o.connect(g);
        g.connect(ctx.destination);
        o.start(now + delay);
        o.stop(now + delay + dur + 0.01);
      };

      const playNoiseBurst = (dur: number, filterFreq: number, gainScale = 0.7) => {
        const len = Math.max(256, Math.floor(ctx.sampleRate * dur));
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const flt = ctx.createBiquadFilter();
        flt.type = 'bandpass';
        flt.frequency.value = filterFreq;
        const g = ctx.createGain();
        g.gain.setValueAtTime(vol * gainScale, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + dur);
        src.connect(flt);
        flt.connect(g);
        g.connect(ctx.destination);
        src.start(now);
      };

      switch (kind) {
        case 'click':
          playTone('triangle', 520, 340, 0.065, 0, 0.45);
          break;
        case 'sword':
          playTone('sawtooth', 260, 72, 0.16, 0, 0.9);
          playNoiseBurst(0.11, 2200, 0.55);
          break;
        case 'bow':
          playTone('triangle', 680, 190, 0.12, 0, 0.7);
          playNoiseBurst(0.09, 1400, 0.4);
          break;
        case 'fire':
          playNoiseBurst(0.28, 420, 1.0);
          playTone('sawtooth', 180, 90, 0.24, 0, 0.6);
          break;
        case 'frost':
          playTone('sine', 1320, 880, 0.15, 0, 0.6);
          playTone('triangle', 1760, 1180, 0.18, 0.05, 0.5);
          break;
        case 'bell':
          playTone('sine', 587, 582, 0.55, 0, 0.85);
          playTone('sine', 1174, 1168, 0.35, 0, 0.45);
          break;
        case 'smoke':
          playNoiseBurst(0.32, 700, 0.85);
          break;
        case 'coin':
          playTone('sine', 1480, 1520, 0.09, 0, 0.65);
          playTone('sine', 1975, 2020, 0.14, 0.07, 0.65);
          break;
        case 'page':
          playNoiseBurst(0.14, 3200, 0.45);
          break;
        case 'trap':
          playTone('square', 380, 120, 0.09, 0, 0.8);
          playNoiseBurst(0.08, 1800, 0.6);
          break;
        case 'telegraph':
          playTone('sawtooth', 110, 62, 0.38, 0, 0.95);
          playTone('triangle', 165, 92, 0.35, 0.06, 0.7);
          break;
        case 'magic':
          playTone('sine', 360, 740, 0.25, 0, 0.8);
          playTone('triangle', 540, 1080, 0.22, 0.04, 0.4);
          break;
        case 'heal':
        case 'hearth':
          [392, 494, 587].forEach((f, idx) => playTone('triangle', f, f * 1.01, 0.32, idx * 0.08, 0.65));
          break;
        case 'levelup':
          [392, 494, 587, 784, 988].forEach((f, idx) =>
            playTone('triangle', f, f * 1.01, 0.34, idx * 0.075, 0.8)
          );
          break;
        case 'victory':
          [440, 554, 659, 880].forEach((f, idx) => playTone('triangle', f, f * 1.01, 0.36, idx * 0.085, 0.75));
          break;
      }
    } catch {
      // Non-critical SFX fallback
    }
  }
}

export const audioSystem = new AudioSystem();
