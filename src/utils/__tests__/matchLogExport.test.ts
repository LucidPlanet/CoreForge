import { describe, expect, it } from 'vitest';
import { PRESET_DECKS } from '@/src/data/presetDecks';
import { createBoardCharacterFromCard, defeatBoardCharacter } from '@/src/engine/effects';
import { applyAction, createGameState } from '@/src/engine/reducer';
import {
  buildDetailedStepBreakdown,
  diffStateLog,
  formatGameLogText,
  formatReplayStepsText,
} from '@/src/utils/matchLogExport';
import { buildReplayFromSession, buildReplayTimeline } from '@/src/utils/replayStorage';

describe('matchLogExport', () => {
  it('diffStateLog extracts newly appended lines across the 120-entry sliding window', () => {
    const prev = Array.from({ length: 120 }, (_, i) => `[T1] line ${i + 1}`);
    const next = [...prev.slice(3), '[T2] line 121', '[T2] line 122', '[T2] line 123'];
    expect(diffStateLog(prev, next)).toEqual([
      '[T2] line 121',
      '[T2] line 122',
      '[T2] line 123',
    ]);
  });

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

  it('includes removal reason in state.log for Jacob\'s Ladder', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 55 });
    const created = createBoardCharacterFromCard(state, '014', 'player2', 'player2');
    state = {
      ...created.state,
      players: {
        ...created.state.players,
        player2: {
          ...created.state.players.player2,
          board: [...created.state.players.player2.board, created.character],
        },
      },
    };
    const after = defeatBoardCharacter(state, created.character.instanceId, {
      ignorePrevention: true,
      removeFromPlayInsteadOfDiscard: true,
      reason: "Jacob's Ladder",
    });
    expect(after.log[after.log.length - 1]).toContain("Jacob's Ladder");
    expect(after.log[after.log.length - 1]).toContain('removed from play');
  });

  it('captures drawn card, face-down set card, ability name & target, Jacob\'s Ladder, and combat details', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
      player1Name: 'Alice',
      player2Name: 'Bob',
      startingPlayerId: 'player1',
      seed: 456,
    });

    // DRAW reveals exact card drawn
    const drawPrev = {
      ...base,
      phase: 'DRAW' as const,
      players: {
        ...base.players,
        player1: { ...base.players.player1, deck: ['014', ...base.players.player1.deck] },
      },
    };
    const drawNext = applyAction(drawPrev, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    const drawStep = buildDetailedStepBreakdown(drawPrev, drawNext, {
      type: 'ADVANCE_PHASE',
      playerId: 'player1',
    });
    expect(drawStep.summary).toContain('draws');

    // SET_CARD reveals exact card set face-down
    const setPrev = {
      ...base,
      phase: 'MAIN' as const,
      players: {
        ...base.players,
        player1: { ...base.players.player1, hand: ['001'] },
      },
    };
    const setNext = applyAction(setPrev, {
      type: 'SET_CARD',
      playerId: 'player1',
      cardId: '001',
      slotIndex: 0,
    });
    const setStep = buildDetailedStepBreakdown(setPrev, setNext, {
      type: 'SET_CARD',
      playerId: 'player1',
      cardId: '001',
      slotIndex: 0,
    });
    expect(setStep.summary).toContain('Formify');
    expect(setStep.summary).toContain('face-down');

    // ACTIVATE_ABILITY logs character + ability name
    const withCharRaw = createBoardCharacterFromCard(
      { ...base, phase: 'MAIN' as const },
      '014',
      'player1',
      'player1'
    );
    const withCharState = {
      ...withCharRaw.state,
      players: {
        ...withCharRaw.state.players,
        player1: {
          ...withCharRaw.state.players.player1,
          board: [withCharRaw.character],
        },
      },
    };
    const abNext = applyAction(withCharState, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: withCharRaw.character.instanceId,
      abilityId: '014_focus',
    });
    const abStep = buildDetailedStepBreakdown(withCharState, abNext, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: withCharRaw.character.instanceId,
      abilityId: '014_focus',
    });
    expect(abStep.summary).toContain('Max Caulfield');
    expect(abStep.summary).toContain('Focus');

    // CONFIRM_BLOCKERS with no blockers logs "No block", Core damage, and Core Health totals
    const withAtkRaw = createBoardCharacterFromCard(
      { ...base, turnNumber: 2, phase: 'COMBAT_DECLARE_BLOCKERS' as const },
      '014',
      'player1',
      'player1'
    );
    const combatPrev = {
      ...withAtkRaw.state,
      players: {
        ...withAtkRaw.state.players,
        player1: {
          ...withAtkRaw.state.players.player1,
          board: [withAtkRaw.character],
        },
      },
      pendingAttack: [{ attackerInstanceId: withAtkRaw.character.instanceId, blockerInstanceIds: [] }],
    };
    const combatNext = applyAction(combatPrev, {
      type: 'CONFIRM_BLOCKERS',
      playerId: 'player2',
    });
    const combatStep = buildDetailedStepBreakdown(combatPrev, combatNext, {
      type: 'CONFIRM_BLOCKERS',
      playerId: 'player2',
    });
    expect(combatStep.summary).toContain('No block');
    expect(combatStep.summary).toContain('Core damage');
    expect(combatStep.summary).toContain('Core Health:');
  });

  it('formats full detailed replay log with setup, deck lists, turn snapshots, and final result', () => {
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
        { action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, elapsedMs: 1800 },
        { action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, elapsedMs: 2400 },
        { action: { type: 'FORFEIT', playerId: 'player2', reason: 'conceded' }, elapsedMs: 3000 },
      ],
      finalState: { ...base, winnerId: 'player1' },
      durationSeconds: 10,
    });

    const steps = buildReplayTimeline(replay);
    const text = formatReplayStepsText(replay, steps);

    expect(text).toContain('=== CORE FORGE MATCH LOG ===');
    expect(text).toContain('Leader:');
    expect(text).toContain('Starting Core Health: 20 / 20 · First Turn: Alice');
    expect(text).toContain('Alice Deck —');
    expect(text).toContain('Bob Deck —');
    expect(text).toContain('--- Turn 1 · Alice ---');
    expect(text).toContain('[End of T1]');
    expect(text).toContain('=== RESULT ===');
    expect(text).toContain('Winner: Alice');
    expect(text).toContain('Final Core Health:');
  });
});
