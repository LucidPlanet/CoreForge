import { describe, expect, it } from 'vitest';
import { PRESET_DECKS } from '@/src/data/presetDecks';
import {
  DEFAULT_CUSTOM_RULES,
  countModifiedCustomRules,
  sanitizeCustomRules,
} from '@/src/engine/customRules';
import { applyAction, createGameState, getNextPhase } from '@/src/engine/reducer';
import { gainCoreEnergy } from '@/src/engine/effects';
import {
  buildReplayFromSession,
  buildReplayTimeline,
  parseAndValidateReplay,
} from '@/src/utils/replayStorage';

const deckA = PRESET_DECKS[0];
const deckB = PRESET_DECKS[1];

describe('Custom Match Rules', () => {
  it('sanitizes bounds and preserves null disabled states', () => {
    const clean = sanitizeCustomRules({
      startingCoreHealth: 999,
      startingEnergy: -5,
      energyCap: null,
      baseEnergyPerTurn: 0,
      openingHandSize: 100,
      cardsDrawnPerTurn: -1,
      handSizeLimit: null,
      allowTurnOneCombat: true,
    });
    expect(clean).toEqual({
      startingCoreHealth: 99,
      startingEnergy: 0,
      energyCap: null,
      baseEnergyPerTurn: 0,
      openingHandSize: 15,
      cardsDrawnPerTurn: 0,
      handSizeLimit: null,
      allowTurnOneCombat: true,
    });
    expect(countModifiedCustomRules(clean)).toBe(8);
    expect(countModifiedCustomRules(DEFAULT_CUSTOM_RULES)).toBe(0);
  });

  it('applies starting core health, energy, cap clamp, and opening hand size', () => {
    const state = createGameState(deckA, deckB, {
      seed: 42,
      customRules: {
        ...DEFAULT_CUSTOM_RULES,
        startingCoreHealth: 35,
        startingEnergy: 12,
        energyCap: 6,
        openingHandSize: 0,
      },
    });
    expect(state.players.player1.coreHealth).toBe(35);
    expect(state.players.player2.coreHealth).toBe(35);
    expect(state.players.player1.coreEnergy).toBe(6);
    expect(state.players.player2.coreEnergy).toBe(6);
    expect(state.players.player1.hand.length).toBe(0);
    expect(state.players.player2.hand.length).toBe(0);
  });

  it('supports unlimited energy cap and custom base energy per turn', () => {
    let state = createGameState(deckA, deckB, {
      seed: 42,
      startingPlayerId: 'player1',
      customRules: {
        ...DEFAULT_CUSTOM_RULES,
        startingEnergy: 12,
        energyCap: null,
        baseEnergyPerTurn: 3,
      },
    });
    expect(state.players.player1.coreEnergy).toBe(12);
    state = gainCoreEnergy(state, 'player1', 5);
    expect(state.players.player1.coreEnergy).toBe(17);

    // SETUP -> DRAW grants +3 base energy (no cap)
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    expect(state.phase).toBe('DRAW');
    expect(state.players.player1.coreEnergy).toBe(20);
  });

  it('supports disabling Draw per turn (0) and multi-card Draw per turn', () => {
    let noDraw = createGameState(deckA, deckB, {
      seed: 7,
      startingPlayerId: 'player1',
      customRules: {
        ...DEFAULT_CUSTOM_RULES,
        openingHandSize: 2,
        cardsDrawnPerTurn: 0,
      },
    });
    noDraw = applyAction(noDraw, { type: 'ADVANCE_PHASE', playerId: 'player1' }); // SETUP -> DRAW
    noDraw = applyAction(noDraw, { type: 'ADVANCE_PHASE', playerId: 'player1' }); // DRAW -> MAIN
    expect(noDraw.players.player1.hand.length).toBe(2);

    let drawThree = createGameState(deckA, deckB, {
      seed: 7,
      startingPlayerId: 'player1',
      customRules: {
        ...DEFAULT_CUSTOM_RULES,
        openingHandSize: 2,
        cardsDrawnPerTurn: 3,
      },
    });
    drawThree = applyAction(drawThree, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    drawThree = applyAction(drawThree, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    expect(drawThree.players.player1.hand.length).toBe(5);
  });

  it('supports disabling hand size limit and custom hand size limits', () => {
    // No limit allows leaving END with 10 cards in hand
    let unlimited = createGameState(deckA, deckB, {
      seed: 11,
      startingPlayerId: 'player1',
      customRules: {
        ...DEFAULT_CUSTOM_RULES,
        openingHandSize: 10,
        handSizeLimit: null,
      },
    });
    unlimited = { ...unlimited, phase: 'END' };
    const afterEnd = applyAction(unlimited, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    expect(afterEnd.turnNumber).toBe(2);
    expect(afterEnd.players.player1.hand.length).toBe(10);

    // Custom limit of 4 blocks leaving END with 5 cards until discarding down to 3
    let limited = createGameState(deckA, deckB, {
      seed: 11,
      startingPlayerId: 'player1',
      customRules: {
        ...DEFAULT_CUSTOM_RULES,
        openingHandSize: 5,
        handSizeLimit: 4,
      },
    });
    limited = { ...limited, phase: 'END' };
    const blocked = applyAction(limited, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    expect(blocked.turnNumber).toBe(1);
    const toDiscard = limited.players.player1.hand.slice(0, 2);
    const discarded = applyAction(limited, {
      type: 'DISCARD_FOR_HAND_LIMIT',
      playerId: 'player1',
      cardIds: toDiscard,
    });
    expect(discarded.players.player1.hand.length).toBe(3);
    const ended = applyAction(discarded, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    expect(ended.turnNumber).toBe(2);
  });

  it('supports enabling Turn 1 combat', () => {
    expect(getNextPhase('MAIN', 1, false)).toBe('END');
    expect(getNextPhase('MAIN', 1, true)).toBe('COMBAT_DECLARE_ATTACKERS');

    let state = createGameState(deckA, deckB, {
      seed: 9,
      startingPlayerId: 'player1',
      customRules: {
        ...DEFAULT_CUSTOM_RULES,
        allowTurnOneCombat: true,
      },
    });
    state = { ...state, phase: 'MAIN' };
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    expect(state.phase).toBe('COMBAT_DECLARE_ATTACKERS');
  });

  it('preserves customRules across replay export, parse, and timeline rebuild', () => {
    const customRules = {
      startingCoreHealth: 30,
      startingEnergy: 5,
      energyCap: null,
      baseEnergyPerTurn: 2,
      openingHandSize: 6,
      cardsDrawnPerTurn: 2,
      handSizeLimit: null,
      allowTurnOneCombat: true,
    };
    const setup = {
      player1Deck: deckA,
      player2Deck: deckB,
      player1Name: 'Host',
      player2Name: 'Guest',
      startingPlayerId: 'player1' as const,
      seed: 12345,
      turnTimerSeconds: null,
      customRules,
    };
    let finalState = createGameState(deckA, deckB, {
      player1Name: 'Host',
      player2Name: 'Guest',
      startingPlayerId: 'player1',
      seed: 12345,
      turnTimerSeconds: null,
      customRules,
    });
    finalState = applyAction(finalState, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    const replay = buildReplayFromSession({
      id: 'custom_replay_test',
      mode: 'online',
      viewerPerspective: 'player1',
      setup,
      actions: [{ action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, elapsedMs: 500 }],
      finalState,
      durationSeconds: 10,
    });
    const parsed = parseAndValidateReplay(JSON.stringify(replay));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.replay.setup.customRules).toEqual(customRules);
    const timeline = buildReplayTimeline(parsed.replay);
    expect(timeline[0].state.players.player1.coreHealth).toBe(30);
    expect(timeline[1].state.players.player1.coreEnergy).toBe(7);
  });
});
