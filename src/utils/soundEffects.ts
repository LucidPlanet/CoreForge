type SfxKind = 'card' | 'attack' | 'damage' | 'formify' | 'turn' | 'timer_warn' | 'win' | 'loss';

let sharedAudioCtx: AudioContext | null = null;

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

function playTone(
  ctx: AudioContext,
  freq: number,
  durationSec: number,
  type: OscillatorType,
  gainPeak: number,
  delaySec = 0
) {
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playSfx(kind: SfxKind, enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }

  try {
    switch (kind) {
      case 'card':
        playTone(ctx, 460, 0.09, 'triangle', 0.05);
        playTone(ctx, 620, 0.08, 'sine', 0.04, 0.035);
        break;
      case 'attack':
        playTone(ctx, 220, 0.12, 'sawtooth', 0.045);
        playTone(ctx, 330, 0.11, 'triangle', 0.04, 0.04);
        break;
      case 'damage':
        playTone(ctx, 150, 0.16, 'sawtooth', 0.055);
        playTone(ctx, 105, 0.18, 'sine', 0.05, 0.05);
        break;
      case 'formify':
        playTone(ctx, 440, 0.12, 'triangle', 0.045, 0);
        playTone(ctx, 554.37, 0.14, 'triangle', 0.05, 0.055);
        playTone(ctx, 659.25, 0.16, 'sine', 0.055, 0.11);
        playTone(ctx, 880, 0.28, 'sine', 0.06, 0.16);
        break;
      case 'turn':
        playTone(ctx, 523.25, 0.1, 'sine', 0.04);
        playTone(ctx, 659.25, 0.12, 'sine', 0.035, 0.06);
        break;
      case 'timer_warn':
        playTone(ctx, 740, 0.07, 'sine', 0.035);
        break;
      case 'win':
        playTone(ctx, 523.25, 0.14, 'triangle', 0.05, 0);
        playTone(ctx, 659.25, 0.14, 'triangle', 0.05, 0.09);
        playTone(ctx, 783.99, 0.22, 'triangle', 0.055, 0.18);
        break;
      case 'loss':
        playTone(ctx, 329.63, 0.16, 'triangle', 0.045, 0);
        playTone(ctx, 261.63, 0.24, 'triangle', 0.045, 0.12);
        break;
    }
  } catch {
    // Ignore audio context errors
  }
}
