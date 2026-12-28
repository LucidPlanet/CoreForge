import { GameState } from '@/src/engine/types';
import { CoreForgeReplay, ReplayStep } from '@/src/utils/replayStorage';

/**
 * Copies text to the clipboard using the async Clipboard API when available,
 * with a hidden-textarea execCommand fallback for restricted mobile WebViews / PWAs.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

/**
 * Formats an active game's battle log in strict chronological order (oldest first).
 */
export function formatGameLogText(state: Pick<GameState, 'players' | 'log'>): string {
  const p1 = state.players.player1.name;
  const p2 = state.players.player2.name;
  const lines = state.log;
  const header = `Core Forge Battle Log — ${p1} vs ${p2} (${lines.length} ${
    lines.length === 1 ? 'entry' : 'entries'
  })`;
  if (lines.length === 0) return header;
  return [header, ...lines.map((line, i) => `${i + 1}. ${line}`)].join('\n');
}

/**
 * Formats a replay's complete step-by-step timeline in strict chronological order.
 */
export function formatReplayStepsText(
  replay: Pick<CoreForgeReplay, 'setup'>,
  steps: readonly ReplayStep[]
): string {
  const p1 = replay.setup.player1Name;
  const p2 = replay.setup.player2Name;
  const header = `Core Forge Match Steps — ${p1} vs ${p2} (${steps.length} ${
    steps.length === 1 ? 'step' : 'steps'
  })`;
  if (steps.length === 0) return header;
  return [
    header,
    ...steps.map((s) => `#${s.index + 1} · T${s.turnNumber} · ${s.summary}`),
  ].join('\n');
}
