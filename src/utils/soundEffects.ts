export type SampleSfxKind =
  | 'card_add_to_hand'
  | 'core_battle'
  | 'direct_hit'
  | 'game_end'
  | 'remove_from_play'
  | 'tap_snap'
  | 'target'
  | 'character_defeat'
  | 'action_reaction'
  | 'power_increase'
  | 'power_decrease'
  | 'game_start'
  | 'victory'
  | 'defeat';

export type LegacySfxKind =
  | 'card'
  | 'attack'
  | 'damage'
  | 'formify'
  | 'turn'
  | 'timer_warn'
  | 'win'
  | 'loss';

export type SfxKind = SampleSfxKind | LegacySfxKind;

export const SFX_ASSET_PATHS: Record<SampleSfxKind, readonly string[]> = {
  card_add_to_hand: ['/assets/aistudio/card_add_to_hand_92169377.mp3'],
  core_battle: [
    '/assets/aistudio/core_battle_1_f11f12ca.mp3',
    '/assets/aistudio/core_battle_2_7ed024e3.mp3',
    '/assets/aistudio/core_battle_3_c7b99e6f.mp3',
  ],
  direct_hit: [
    '/assets/aistudio/direct_hit_1_da2ae6cf.mp3',
    '/assets/aistudio/direct_hit_2_b20218c7.mp3',
    '/assets/aistudio/direct_hit_3_5b40de6e.mp3',
  ],
  game_end: ['/assets/aistudio/game_end_bd9c7e3c.mp3'],
  remove_from_play: ['/assets/aistudio/remove_from_play_aa07ca5c.mp3'],
  tap_snap: ['/assets/aistudio/tap_snap_4f986ac2.mp3'],
  target: ['/assets/aistudio/target_3fb96f1e.mp3'],
  character_defeat: ['/assets/aistudio/character_defeat_f364779a.mp3'],
  action_reaction: ['/assets/aistudio/action_reaction_8ab3d6a3.mp3'],
  power_increase: ['/assets/aistudio/power_increase_1d93682a.mp3'],
  power_decrease: ['/assets/aistudio/power_decrease_1a2a062f.mp3'],
  game_start: ['/assets/aistudio/game_start_f6f83e1d.mp3'],
  victory: ['/assets/aistudio/victory_07a6a677.mp3'],
  defeat: ['/assets/aistudio/defeat_4d2e25ef.mp3'],
};

export const MUSIC_ASSET_PATHS = {
  cross_over: '/assets/aistudio/cross_over_2_85c42517.mp3',
} as const;

export type MusicTrackKind = keyof typeof MUSIC_ASSET_PATHS;

export const MUSIC_VOLUME_MULTIPLIERS: Partial<Record<MusicTrackKind, number>> = {
  cross_over: 0.5,
};

export const SFX_VOLUME_MULTIPLIERS: Partial<Record<SampleSfxKind, number>> = {
  target: 0.3,
  card_add_to_hand: 0.5,
  tap_snap: 0.65,
  direct_hit: 0.8,
};

export const BATTLE_MUSIC_START_DELAY_MS = 2250;

let sharedAudioCtx: AudioContext | null = null;
let sfxEnabledState = true;
let sfxVolumeState = 0.8; // 0..1
let musicVolumeState = 0.5; // 0..1
let musicMutedState = false;
let preloadStarted = false;

let battleMusicEl: HTMLAudioElement | null = null;
let battleMusicTrack: MusicTrackKind | null = null;
let battleMusicRequested = false;
let battleMusicStartTimer: number | null = null;
let musicSessionSeq = 0;
let activeIntroStop: (() => void) | null = null;

const bufferCache = new Map<string, AudioBuffer>();
const bufferLoading = new Map<string, Promise<AudioBuffer | null>>();
const lastVariantIndex = new Map<SampleSfxKind, number>();

export function setSfxSettings(enabled: boolean, volumePercent: number): void {
  sfxEnabledState = Boolean(enabled);
  const clamped = Number.isFinite(volumePercent)
    ? Math.max(0, Math.min(100, volumePercent))
    : 80;
  sfxVolumeState = clamped / 100;
}

export function isMusicMuted(): boolean {
  return musicMutedState;
}

export function setMusicMuted(muted: boolean): void {
  musicMutedState = Boolean(muted);
  if (!battleMusicEl) return;
  battleMusicEl.volume = getEffectiveMusicVolume(battleMusicTrack);
  if (musicMutedState || musicVolumeState <= 0) {
    battleMusicEl.pause();
  } else if (battleMusicRequested && battleMusicEl.paused) {
    void battleMusicEl.play().catch(() => {});
  }
}

function getEffectiveMusicVolume(track: MusicTrackKind | null): number {
  if (musicMutedState) return 0;
  const multiplier = track ? (MUSIC_VOLUME_MULTIPLIERS[track] ?? 1) : 1;
  return Math.max(0, Math.min(1, musicVolumeState * multiplier));
}

export function setMusicVolume(volumePercent: number): void {
  const clamped = Number.isFinite(volumePercent)
    ? Math.max(0, Math.min(100, volumePercent))
    : 50;
  musicVolumeState = clamped / 100;

  if (!battleMusicEl) return;
  battleMusicEl.volume = getEffectiveMusicVolume(battleMusicTrack);
  if (musicMutedState || musicVolumeState <= 0) {
    battleMusicEl.pause();
  } else if (battleMusicRequested && battleMusicEl.paused) {
    void battleMusicEl.play().catch(() => {});
  }
}

function ensureBattleMusicElement(track: MusicTrackKind): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  const path = MUSIC_ASSET_PATHS[track];
  if (!battleMusicEl || battleMusicTrack !== track) {
    if (battleMusicEl) {
      battleMusicEl.pause();
      battleMusicEl.currentTime = 0;
    }
    const el = new Audio(path);
    el.loop = true;
    el.preload = 'auto';
    el.volume = getEffectiveMusicVolume(track);
    battleMusicEl = el;
    battleMusicTrack = track;
  } else {
    battleMusicEl.loop = true;
    battleMusicEl.volume = getEffectiveMusicVolume(track);
  }
  return battleMusicEl;
}

export function playBattleMusic(track: MusicTrackKind = 'cross_over'): void {
  const el = ensureBattleMusicElement(track);
  if (!el) return;
  battleMusicRequested = true;
  try {
    el.currentTime = 0;
  } catch {
    // Ignore seek errors before metadata loads
  }

  if (!musicMutedState && musicVolumeState > 0) {
    void el.play().catch(() => {});
  }
}

export function stopBattleMusic(): void {
  musicSessionSeq += 1;
  battleMusicRequested = false;

  if (battleMusicStartTimer !== null) {
    window.clearTimeout(battleMusicStartTimer);
    battleMusicStartTimer = null;
  }

  if (activeIntroStop) {
    const stop = activeIntroStop;
    activeIntroStop = null;
    try {
      stop();
    } catch {
      // Ignore stop errors
    }
  }

  if (!battleMusicEl) return;
  battleMusicEl.pause();
  try {
    battleMusicEl.currentTime = 0;
  } catch {
    // Ignore seek errors
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx) return sharedAudioCtx;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function isSampleSfxKind(kind: SfxKind): kind is SampleSfxKind {
  return kind in SFX_ASSET_PATHS;
}

export function pickSfxVariant(kind: SampleSfxKind, randomFn: () => number = Math.random): string {
  const variants = SFX_ASSET_PATHS[kind];
  if (variants.length === 1) return variants[0];
  const prevIdx = lastVariantIndex.get(kind);
  let idx = Math.floor(randomFn() * variants.length);
  if (idx < 0 || idx >= variants.length) idx = 0;
  if (prevIdx !== undefined && idx === prevIdx) {
    idx = (idx + 1 + Math.floor(randomFn() * (variants.length - 1))) % variants.length;
  }
  lastVariantIndex.set(kind, idx);
  return variants[idx];
}

function loadAudioBuffer(path: string): Promise<AudioBuffer | null> {
  const cached = bufferCache.get(path);
  if (cached) return Promise.resolve(cached);
  const inflight = bufferLoading.get(path);
  if (inflight) return inflight;

  const ctx = getAudioContext();
  if (!ctx || typeof fetch !== 'function') return Promise.resolve(null);

  const promise = fetch(path)
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .then((arr) => (arr ? ctx.decodeAudioData(arr) : null))
    .then((decoded) => {
      if (decoded) bufferCache.set(path, decoded);
      return decoded;
    })
    .catch(() => null)
    .finally(() => {
      bufferLoading.delete(path);
    });

  bufferLoading.set(path, promise);
  return promise;
}

export function preloadSfx(): void {
  if (typeof window === 'undefined' || preloadStarted) return;
  preloadStarted = true;
  Object.values(SFX_ASSET_PATHS).forEach((paths) => {
    paths.forEach((p) => {
      void loadAudioBuffer(p);
    });
  });
}

function playSample(
  kind: SampleSfxKind,
  volume: number,
  options?: { onEnded?: () => void; trackAsIntro?: boolean }
): void {
  const onEnded = options?.onEnded;
  let finished = false;
  const finishOnce = () => {
    if (finished) return;
    finished = true;
    if (options?.trackAsIntro) {
      activeIntroStop = null;
    }
    onEnded?.();
  };

  const effectiveVolume = Math.max(
    0,
    Math.min(1, volume * (SFX_VOLUME_MULTIPLIERS[kind] ?? 1))
  );
  if (effectiveVolume <= 0) {
    finishOnce();
    return;
  }
  const path = pickSfxVariant(kind);
  const ctx = getAudioContext();
  const cached = bufferCache.get(path);

  if (ctx && cached) {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = cached;
    gain.gain.value = effectiveVolume;
    source.connect(gain);
    gain.connect(ctx.destination);
    if (options?.trackAsIntro) {
      activeIntroStop = () => {
        source.onended = null;
        try {
          source.stop();
        } catch {
          // Already stopped
        }
      };
    }
    if (onEnded) {
      source.onended = finishOnce;
    }
    source.start(0);
    return;
  }

  // Kick off buffer decode for future zero-latency playback, and play immediately via HTMLAudio.
  void loadAudioBuffer(path);
  if (typeof Audio !== 'undefined') {
    const el = new Audio(path);
    el.volume = effectiveVolume;
    if (options?.trackAsIntro) {
      activeIntroStop = () => {
        el.onended = null;
        el.onerror = null;
        el.pause();
        try {
          el.currentTime = 0;
        } catch {
          // Ignore seek errors
        }
      };
    }
    if (onEnded) {
      el.onended = finishOnce;
      el.onerror = finishOnce;
    }
    void el.play().catch(() => {
      finishOnce();
    });
    return;
  }
  finishOnce();
}

export function playGameStartThenMusic(
  track: MusicTrackKind = 'cross_over',
  enabled?: boolean,
  volumePercent?: number
): void {
  stopBattleMusic();
  const seq = musicSessionSeq;
  const startMusicIfCurrent = () => {
    if (seq !== musicSessionSeq) return;
    playBattleMusic(track);
  };

  const isEnabled = enabled !== undefined ? enabled : sfxEnabledState;
  const volume =
    volumePercent !== undefined
      ? Math.max(0, Math.min(100, volumePercent)) / 100
      : sfxVolumeState;

  if (!isEnabled || volume <= 0) {
    startMusicIfCurrent();
    return;
  }

  // Pre-warm the music element so playback starts precisely on cue.
  ensureBattleMusicElement(track);

  try {
    playSample('game_start', volume, { trackAsIntro: true });
  } catch {
    // Fall through to scheduled music start
  }

  if (typeof window !== 'undefined') {
    battleMusicStartTimer = window.setTimeout(() => {
      battleMusicStartTimer = null;
      startMusicIfCurrent();
    }, BATTLE_MUSIC_START_DELAY_MS);
  } else {
    startMusicIfCurrent();
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  durationSec: number,
  type: OscillatorType,
  gainPeak: number,
  volumeScale: number,
  delaySec = 0
) {
  const scaledPeak = Math.max(0.0001, gainPeak * volumeScale);
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(scaledPeak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playSfx(
  kind: SfxKind,
  enabled?: boolean,
  volumePercent?: number
): void {
  const isEnabled = enabled !== undefined ? enabled : sfxEnabledState;
  if (!isEnabled) return;
  const volume =
    volumePercent !== undefined
      ? Math.max(0, Math.min(100, volumePercent)) / 100
      : sfxVolumeState;
  if (volume <= 0) return;

  try {
    if (isSampleSfxKind(kind)) {
      playSample(kind, volume);
      return;
    }

    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    switch (kind) {
      case 'card':
        playTone(ctx, 460, 0.09, 'triangle', 0.05, volume);
        playTone(ctx, 620, 0.08, 'sine', 0.04, volume, 0.035);
        break;
      case 'attack':
        playTone(ctx, 220, 0.12, 'sawtooth', 0.045, volume);
        playTone(ctx, 330, 0.11, 'triangle', 0.04, volume, 0.04);
        break;
      case 'damage':
        playTone(ctx, 150, 0.16, 'sawtooth', 0.055, volume);
        playTone(ctx, 105, 0.18, 'sine', 0.05, volume, 0.05);
        break;
      case 'formify':
        playTone(ctx, 440, 0.12, 'triangle', 0.045, volume, 0);
        playTone(ctx, 554.37, 0.14, 'triangle', 0.05, volume, 0.055);
        playTone(ctx, 659.25, 0.16, 'sine', 0.055, volume, 0.11);
        playTone(ctx, 880, 0.28, 'sine', 0.06, volume, 0.16);
        break;
      case 'turn':
        playTone(ctx, 523.25, 0.1, 'sine', 0.04, volume);
        playTone(ctx, 659.25, 0.12, 'sine', 0.035, volume, 0.06);
        break;
      case 'timer_warn':
        playTone(ctx, 740, 0.07, 'sine', 0.035, volume);
        break;
      case 'win':
        playTone(ctx, 523.25, 0.14, 'triangle', 0.05, volume, 0);
        playTone(ctx, 659.25, 0.14, 'triangle', 0.05, volume, 0.09);
        playTone(ctx, 783.99, 0.22, 'triangle', 0.055, volume, 0.18);
        break;
      case 'loss':
        playTone(ctx, 329.63, 0.16, 'triangle', 0.045, volume, 0);
        playTone(ctx, 261.63, 0.24, 'triangle', 0.045, volume, 0.12);
        break;
    }
  } catch {
    // Ignore audio errors
  }
}
