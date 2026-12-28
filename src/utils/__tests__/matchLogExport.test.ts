import { describe, expect, it } from 'vitest';
import { PRESET_DECKS } from '@/src/data/presetDecks';
import { createGameState } from '@/src/engine/reducer';
import { formatGameLogText, formatReplayStepsText } from '@/src/utils/matchLogExport';
import { buildReplayFromSession, buildReplayTimeline } from '@/src/utils/replayStorage';

describe('matchLogExport', () => {
  it('formats live game log in strict chronological order (oldest first) without truncating to 24', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
      player1Name: 'Alice',
      player2Name: 'Bob',
      seed: 123,
    });
    const entries = Array.from({ length: 30 }, (_, i) => `[T${Math.floor(i / 5) + 1}] Event ${i + 1}`);
    const text = formatGameLogText({
      players: base.players,
      log: entries,
    });

    const lines = text.split('\n');
    expect(lines[0]).toBe('Core Forge Battle Log — Alice vs Bob (30 entries)');
    expect(lines).toHaveLength(31);
    expect(lines[1]).toBe('1. [T1] Event 1');
    expect(lines[30]).toBe('30. [T6] Event 30');
  });

  it('handles empty game logs cleanly', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
      player1Name: 'Host',
      player2Name: 'Guest',
      seed: 124,
    });
    expect(formatGameLogText({ players: base.players, log: [] })).toBe(
      'Core Forge Battle Log — Host vs Guest (0 entries)'
    );
  });

  it('formats replay steps in exact chronological order', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
      player1Name: 'Alice',
      player2Name: 'Bob',
      seed: 456,
    });
    const replay = buildReplayFromSession({
      id: 'rep_log_test',
      mode: 'cpu',
      viewerPerspective: 'player1',
      setup: {
        player1Deck: PRESET_DECKS[0],
        player2Deck: PRESET_DECKS[1],
        player1Name: 'Alice',
        player2Name: 'Bob',
        startingPlayerId: 'player1',
        seed: 456,
        turnTimerSeconds: null,
      },
      actions: [
        { action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, elapsedMs: 500 },
        { action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, elapsedMs: 1200 },
      ],
      finalState: base,
      durationSeconds: 10,
    });

    const steps = buildReplayTimeline(replay);
    const text = formatReplayStepsText(replay, steps);
    const lines = text.split('\n');

    expect(lines[0]).toBe(`Core Forge Match Steps — Alice vs Bob (${steps.length} steps)`);
    expect(lines[1]).toContain('#1 · T1 · Match started');
    expect(lines[lines.length - 1]).toContain(`#${steps.length} · T`);
  });
});
