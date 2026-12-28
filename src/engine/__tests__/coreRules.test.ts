import { describe, expect, it } from 'vitest';
import {
  CARD_ABILITY_FILTERS,
  cardMatchesAbilityFilter,
  countCardsByAbility,
} from '@/src/data/cardAbilityFilters';
import { BUILDABLE_CARDS, getCardById } from '@/src/data/cardCatalog';
import { PRESET_DECKS } from '@/src/data/presetDecks';
import { chooseCpuAction } from '@/src/engine/cpu';
import { validateDeck } from '@/src/engine/deckValidation';
import {
  CORE_ZAP_DURATION_MS,
  computeDirectStrikeAngleDeg,
  detectBattleTransitions,
  detectCombatSequences,
  detectPowerChanges,
  didActivateActionOrReaction,
  getDefeatDisintegrateMs,
  getRemoveBanishMs,
} from '@/src/components/play/BattleAnimationLayer';
import {
  applyDamageToCharacter,
  createBoardCharacterFromCard,
  getEffectiveDefense,
  canActivateCharacterAbility,
  getEffectivePower,
  getRemainingDefense,
  performFormify,
  resolveSlotAssignments,
} from '@/src/engine/effects';
import {
  HAND_DISCARD_TARGET,
  MAX_CORE_ENERGY,
  STARTING_CORE_ENERGY,
  STARTING_CORE_HEALTH,
  STARTING_HAND_SIZE,
  applyAction,
  createGameState,
  hasAnyLegalBlocker,
  isReactionActivatable,
  isSetCardActivatable,
} from '@/src/engine/reducer';
import { HIDDEN_CARD_ID, sanitizeGameStateForPlayer } from '@/src/engine/sanitize';
import { Deck, GameState } from '@/src/engine/types';
import {
  mergeDecks,
  mergeStats,
  parseAndValidateBackup,
  serializeAllAppData,
} from '@/src/utils/backupSerialization';
import {
  DEFAULT_ATTACK_ANIM_SPEED,
  DEFAULT_USER_PREFERENCES,
  EMPTY_CARD_COSMETICS,
  FOIL_QUOTAS,
  FOIL_UNLOCK_WINS,
  MAX_ATTACK_ANIM_SPEED,
  MIN_ATTACK_ANIM_SPEED,
  countFoilUsage,
  isFoilTierUnlocked,
  sanitizeAttackAnimationSpeed,
  sanitizeCardCosmeticsSnapshot,
  sanitizeFoilCards,
  sanitizePreferences,
} from '@/src/utils/preferencesStorage';
import {
  BATTLE_MUSIC_START_DELAY_MS,
  MUSIC_ASSET_PATHS,
  MUSIC_VOLUME_MULTIPLIERS,
  SFX_ASSET_PATHS,
  SFX_VOLUME_MULTIPLIERS,
  pickSfxVariant,
} from '@/src/utils/soundEffects';
import {
  ReplayRecordedAction,
  buildReplayFromSession,
  buildReplayTimeline,
  parseAndValidateReplay,
  serializeReplayJson,
} from '@/src/utils/replayStorage';
import { computeDeckExportMetrics } from '@/src/utils/deckImageExport';
import { createEmptyStats, recordMatchResult } from '@/src/utils/statsStorage';
import {
  DISCORD_EMBED_COLOR_SKY,
  buildDiscordMatchResultEmbed,
  formatMatchDuration,
  isValidDiscordWebhookUrl,
  validateMatchResultPayload,
} from '@/src/utils/discordWebhook';

function advanceToMain(state: GameState): GameState {
  let s = state;
  if (s.phase === 'SETUP') {
    s = applyAction(s, { type: 'ADVANCE_PHASE', playerId: s.activePlayerId });
  }
  if (s.phase === 'DRAW') {
    s = applyAction(s, { type: 'ADVANCE_PHASE', playerId: s.activePlayerId });
  }
  return s;
}

describe('Core Deck Validation', () => {
  it('validates all 5 preset decks cleanly', () => {
    for (const deck of PRESET_DECKS) {
      const res = validateDeck(deck);
      expect(res.issues).toEqual([]);
      expect(res.isValid).toBe(true);
      expect(res.totalCards).toBe(30);
    }
  });

  it('requires leader to be inside the deck and counts Core A/R toward the 8 off-series limit', () => {
    const deckWithoutLeader: Deck = {
      ...PRESET_DECKS[0],
      entries: PRESET_DECKS[0].entries.map((e) =>
        e.cardId === '063' ? { cardId: '058', quantity: 2 } : e
      ),
    };
    const res1 = validateDeck(deckWithoutLeader);
    expect(res1.isValid).toBe(false);
    expect(res1.issues.some((i) => i.code === 'LEADER_NOT_IN_DECK')).toBe(true);

    // 10 Core A/R cards should exceed 8 off-series limit for a non-Core leader
    const tooManyCoreAR: Deck = {
      id: 'bad_core',
      name: 'Too Many Core AR',
      leaderId: '063',
      updatedAt: '',
      entries: [
        { cardId: '063', quantity: 2 },
        { cardId: '062', quantity: 2 },
        { cardId: '064', quantity: 2 },
        { cardId: '065', quantity: 2 },
        { cardId: '066', quantity: 2 },
        { cardId: '015', quantity: 2 },
        { cardId: '024', quantity: 2 },
        { cardId: '050', quantity: 2 },
        { cardId: '076', quantity: 2 },
        { cardId: '058', quantity: 2 },
        // 10 Core A/R cards
        { cardId: '001', quantity: 2 },
        { cardId: '002', quantity: 2 },
        { cardId: '003', quantity: 2 },
        { cardId: '005', quantity: 2 },
        { cardId: '006', quantity: 2 },
      ],
    };
    const res2 = validateDeck(tooManyCoreAR);
    expect(res2.offSeriesActionReactionCount).toBe(10);
    expect(res2.issues.some((i) => i.code === 'OFF_SERIES_LIMIT')).toBe(true);
  });
});

describe('Core Turn Structure, Setup, and Win Conditions', () => {
  it('starts with 20 Core Health, 2 Energy, 4 cards, draws on Turn 1, and skips Combat on Turn 1', () => {
    const state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 101 });
    expect(state.players.player1.coreHealth).toBe(STARTING_CORE_HEALTH);
    expect(state.players.player2.coreHealth).toBe(STARTING_CORE_HEALTH);
    expect(state.players.player1.coreEnergy).toBe(STARTING_CORE_ENERGY);
    expect(state.players.player1.hand.length).toBe(STARTING_HAND_SIZE);
    expect(state.players.player1.deck.length).toBe(26);

    const afterSetup = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    expect(afterSetup.phase).toBe('DRAW');
    expect(afterSetup.players.player1.coreEnergy).toBe(3);

    const afterDraw = applyAction(afterSetup, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    expect(afterDraw.phase).toBe('MAIN');
    expect(afterDraw.players.player1.hand.length).toBe(5);

    // Turn 1 skips Combat -> goes straight to END
    const afterMain = applyAction(afterDraw, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    expect(afterMain.phase).toBe('END');
  });

  it('caps Core Energy at 10 and deducts 2 Core Health in Setup when deck has 0 cards', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 42 });
    state = {
      ...state,
      turnNumber: 2,
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          coreEnergy: 9,
          deck: [],
        },
      },
    };
    const afterSetup = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    expect(afterSetup.players.player1.coreEnergy).toBe(MAX_CORE_ENERGY);
    expect(afterSetup.players.player1.coreHealth).toBe(18);
  });

  it('enforces hand limit: if > 7 cards at End step, must discard down to 6 before advancing', () => {
    let state = advanceToMain(createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 7 }));
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' }); // Turn 1 MAIN -> END
    expect(state.phase).toBe('END');

    const extraHand = [...state.players.player1.hand, '062', '063', '064', '065']; // 9 cards
    state = {
      ...state,
      players: {
        ...state.players,
        player1: { ...state.players.player1, hand: extraHand },
      },
    };

    // Cannot advance END while > 7 cards
    const blocked = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    expect(blocked.phase).toBe('END');

    // Discard 3 cards (9 -> 6)
    const discarded = applyAction(state, {
      type: 'DISCARD_FOR_HAND_LIMIT',
      playerId: 'player1',
      cardIds: extraHand.slice(0, 3),
    });
    expect(discarded.players.player1.hand.length).toBe(HAND_DISCARD_TARGET);

    const passed = applyAction(discarded, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    expect(passed.activePlayerId).toBe('player2');
    expect(passed.phase).toBe('SETUP');
  });
});

describe('Combat, Blocking, Exhausting vs Tapping, and Card Rules', () => {
  it('declaring an attack exhausts (does not tap) and blocking takes zero excess damage', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 9 });
    // Put a 4-Power attacker on P1 board and 3-Defense blocker on P2 board on Turn 2
    const p1Char = createBoardCharacterFromCard(state, '042', 'player1', 'player1'); // Toji 4/4
    state = p1Char.state;
    const p2Char = createBoardCharacterFromCard(state, '049', 'player2', 'player2'); // Reiner 1/2
    state = p2Char.state;

    state = {
      ...state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'COMBAT_DECLARE_ATTACKERS',
      players: {
        ...state.players,
        player1: { ...state.players.player1, board: [p1Char.character] },
        player2: { ...state.players.player2, board: [p2Char.character], setRow: [], hand: [] },
      },
    };

    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: p1Char.character.instanceId,
    });
    const attackerOnBoard = state.players.player1.board[0];
    expect(attackerOnBoard.exhausted).toBe(true);
    expect(attackerOnBoard.tapped).toBe(false);

    state = applyAction(state, { type: 'CONFIRM_ATTACKERS', playerId: 'player1' });
    // Reiner Braun (049) has a ready Snap ability, opening a ResponseWindow for player2
    expect(state.responseWindow).not.toBeNull();
    expect(state.responseWindow?.priorityPlayerId).toBe('player2');
    state = applyAction(state, { type: 'PASS_PRIORITY', playerId: 'player2' });
    expect(state.phase).toBe('COMBAT_DECLARE_BLOCKERS');

    // Tapped/exhausted cannot block
    state = {
      ...state,
      players: {
        ...state.players,
        player2: {
          ...state.players.player2,
          board: [{ ...p2Char.character, exhausted: true }],
        },
      },
    };
    const illegalBlock = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: p1Char.character.instanceId,
      blockerInstanceId: p2Char.character.instanceId,
    });
    expect(illegalBlock.pendingAttack[0].blockerInstanceIds).toEqual([]);

    // Ready blocker CAN block, and takes 0 excess Core Health damage even though 4 > 2
    state = {
      ...state,
      players: {
        ...state.players,
        player2: {
          ...state.players.player2,
          board: [{ ...p2Char.character, exhausted: false }],
        },
      },
    };
    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: p1Char.character.instanceId,
      blockerInstanceId: p2Char.character.instanceId,
    });
    expect(state.pendingAttack[0].blockerInstanceIds).toEqual([p2Char.character.instanceId]);

    state = applyAction(state, { type: 'CONFIRM_BLOCKERS', playerId: 'player2' });
    if (state.responseWindow) {
      state = applyAction(state, { type: 'PASS_PRIORITY', playerId: 'player2' });
    }
    expect(state.players.player2.coreHealth).toBe(20); // No excess damage!
    expect(state.players.player2.board.length).toBe(0);
    expect(state.players.player2.discardPile).toContain('049');
    expect(getRemainingDefense(state, state.players.player1.board[0])).toBe(3); // Took 1 damage
  });

  it('allows Blink and Youll Miss It (010) to deal direct Core damage even when blocked', () => {
    let state = createGameState(PRESET_DECKS[4], PRESET_DECKS[1], { seed: 12 });
    const fastChar = createBoardCharacterFromCard(state, '052', 'player1', 'player1'); // Levi 3/3 Fast
    state = fastChar.state;
    const blocker = createBoardCharacterFromCard(state, '049', 'player2', 'player2'); // Reiner 1/2
    state = blocker.state;

    state = {
      ...state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          coreEnergy: 5,
          hand: ['010'],
          board: [fastChar.character],
        },
        player2: {
          ...state.players.player2,
          hand: [],
          setRow: [],
          board: [blocker.character],
        },
      },
    };

    state = applyAction(state, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '010',
      targetIds: [fastChar.character.instanceId],
    });
    if (state.responseWindow) {
      state = applyAction(state, {
        type: 'PASS_PRIORITY',
        playerId: state.responseWindow.priorityPlayerId,
      });
    }
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' }); // MAIN -> ATTACKERS
    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: fastChar.character.instanceId,
    });
    state = applyAction(state, { type: 'CONFIRM_ATTACKERS', playerId: 'player1' });
    if (state.responseWindow) {
      state = applyAction(state, { type: 'PASS_PRIORITY', playerId: 'player2' });
    }
    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: fastChar.character.instanceId,
      blockerInstanceId: blocker.character.instanceId,
    });
    state = applyAction(state, { type: 'CONFIRM_BLOCKERS', playerId: 'player2' });
    if (state.responseWindow) {
      state = applyAction(state, { type: 'PASS_PRIORITY', playerId: 'player2' });
    }
    expect(state.players.player2.coreHealth).toBe(17); // 3 Power dealt even though blocked!
  });

  it('allows The Attack Titan (053) to attack twice before exhausting', () => {
    let state = createGameState(PRESET_DECKS[1], PRESET_DECKS[0], { seed: 14 });
    const titan = createBoardCharacterFromCard(state, '053', 'player1', 'player1', {
      baseCoreCardId: '048',
    });
    state = titan.state;
    state = {
      ...state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'COMBAT_DECLARE_ATTACKERS',
      players: {
        ...state.players,
        player1: { ...state.players.player1, board: [titan.character] },
        player2: { ...state.players.player2, board: [], hand: [], setRow: [] },
      },
    };

    // First attack
    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: titan.character.instanceId,
    });
    expect(state.players.player1.board[0].exhausted).toBe(false);
    state = applyAction(state, { type: 'CONFIRM_ATTACKERS', playerId: 'player1' });
    state = applyAction(state, { type: 'CONFIRM_BLOCKERS', playerId: 'player2' });
    expect(state.players.player2.coreHealth).toBe(17);
    expect(state.phase).toBe('COMBAT_DECLARE_ATTACKERS');

    // Second attack
    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: titan.character.instanceId,
    });
    expect(state.players.player1.board[0].exhausted).toBe(true);
    state = applyAction(state, { type: 'CONFIRM_ATTACKERS', playerId: 'player1' });
    state = applyAction(state, { type: 'CONFIRM_BLOCKERS', playerId: 'player2' });
    expect(state.players.player2.coreHealth).toBe(14);
    expect(state.phase).toBe('END');
  });

  it('prevents playing Character Form directly from hand, supports Formify & Armored Titan (054) exception', () => {
    let state = createGameState(PRESET_DECKS[1], PRESET_DECKS[0], { seed: 22 });
    const reiner = createBoardCharacterFromCard(state, '049', 'player1', 'player1');
    state = reiner.state;
    state = {
      ...state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          coreEnergy: 8,
          hand: ['001', '054'],
          board: [reiner.character],
        },
        player2: { ...state.players.player2, hand: [], setRow: [], board: [] },
      },
    };

    // Cannot play Character Form directly from hand
    const illegalPlay = applyAction(state, {
      type: 'PLAY_CORE_CHARACTER',
      playerId: 'player1',
      cardId: '054',
    });
    expect(illegalPlay.players.player1.board.length).toBe(1);

    // Formify 054 onto Reiner Braun (049)
    state = applyAction(state, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '001',
      targetIds: ['054', reiner.character.instanceId],
    });
    expect(state.players.player1.board[0].cardId).toBe('054');
    expect(state.players.player1.board[0].baseCoreCardId).toBe('049');
    expect(state.players.player1.coreEnergy).toBe(4);

    // Play Gaster Blaster / lethal damage onto Armored Titan -> reverts to Reiner Braun while 054 goes to discard!
    state = {
      ...state,
      activePlayerId: 'player2',
      players: {
        ...state.players,
        player2: {
          ...state.players.player2,
          coreEnergy: 6,
          hand: ['078'],
        },
      },
    };
    state = applyAction(state, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player2',
      cardId: '078',
      targetIds: [reiner.character.instanceId],
    });
    expect(state.players.player1.board.length).toBe(1);
    expect(state.players.player1.board[0].cardId).toBe('049');
    expect(state.players.player1.board[0].baseCoreCardId).toBeUndefined();
    expect(state.players.player1.discardPile).toContain('054');
  });

  it('handles Reaction turn-delay and ResponseWindow countering (Hosts of Hoggoth)', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 33 });
    const strange = createBoardCharacterFromCard(state, '066', 'player2', 'player2');
    state = strange.state;
    const p1Char = createBoardCharacterFromCard(state, '063', 'player1', 'player1');
    state = p1Char.state;

    state = {
      ...state,
      turnNumber: 2,
      activePlayerId: 'player2',
      phase: 'MAIN',
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          coreEnergy: 6,
          hand: ['078'],
          board: [p1Char.character],
        },
        player2: {
          ...state.players.player2,
          coreEnergy: 4,
          hand: ['073'],
          board: [strange.character],
        },
      },
    };

    // P2 sets Hosts of Hoggoth (073) on Turn 2
    state = applyAction(state, { type: 'SET_CARD', playerId: 'player2', cardId: '073' });
    expect(state.players.player2.setRow.length).toBe(1);
    // Cannot activate on the same turn it was set
    expect(isReactionActivatable(state, 'player2', state.players.player2.setRow[0])).toBe(false);

    // Advance to P1's Turn 3
    state = {
      ...state,
      turnNumber: 3,
      activePlayerId: 'player1',
      phase: 'MAIN',
    };

    // P1 plays Gaster Blaster targeting Doctor Strange -> opens ResponseWindow!
    state = applyAction(state, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '078',
      targetIds: [strange.character.instanceId],
    });
    expect(state.responseWindow).not.toBeNull();
    expect(state.responseWindow?.priorityPlayerId).toBe('player2');
    expect(isReactionActivatable(state, 'player2', state.players.player2.setRow[0])).toBe(true);

    // P2 activates Hosts of Hoggoth to counter
    state = applyAction(state, {
      type: 'ACTIVATE_REACTION',
      playerId: 'player2',
      instanceId: state.players.player2.setRow[0].instanceId,
    });
    expect(state.responseWindow?.priorityPlayerId).toBe('player1');

    // P1 passes priority -> stack resolves LIFO, Gaster Blaster is countered!
    state = applyAction(state, { type: 'PASS_PRIORITY', playerId: 'player1' });
    expect(state.responseWindow).toBeNull();
    expect(getRemainingDefense(state, state.players.player2.board[0])).toBe(3); // Strange took 0 damage!
  });

  it('preserves Mahito copied stats while Hana Kurusu negates its copied abilities', () => {
    let state = createGameState(PRESET_DECKS[2], PRESET_DECKS[4], { seed: 55 });
    const mahito = createBoardCharacterFromCard(state, '043', 'player1', 'player1');
    state = mahito.state;
    const hana = createBoardCharacterFromCard(state, '041', 'player2', 'player2');
    state = hana.state;

    state = {
      ...state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          board: [mahito.character],
          discardPile: ['042'], // Toji 4/4
        },
        player2: {
          ...state.players.player2,
          board: [hana.character],
          hand: [],
          setRow: [],
        },
      },
    };

    // Mahito copies Toji (4 Power / 4 Defense)
    state = applyAction(state, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: mahito.character.instanceId,
      abilityId: '043_soul_manipulation',
      targetIds: ['042'],
    });
    expect(getEffectivePower(state, state.players.player1.board[0])).toBe(4);
    expect(getEffectiveDefense(state, state.players.player1.board[0])).toBe(4);

    // Switch to P2 Main -> Hana Kurusu removes Mahito's abilities
    state = { ...state, activePlayerId: 'player2', phase: 'MAIN' };
    state = applyAction(state, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player2',
      instanceId: hana.character.instanceId,
      abilityId: '041_technique_extinguishment',
      targetIds: [mahito.character.instanceId],
    });
    // Stats remain!
    expect(getEffectivePower(state, state.players.player1.board[0])).toBe(4);
    expect(getEffectiveDefense(state, state.players.player1.board[0])).toBe(4);
    expect(state.players.player1.board[0].abilitiesNegatedByInstanceId).toBe(
      hana.character.instanceId
    );
  });

  it('runs a full multi-turn CPU vs CPU match without errors or deadlocks', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 2026 });
    let steps = 0;
    while (!state.winnerId && steps < 400 && state.turnNumber <= 12) {
      const actor = state.pendingInteraction
        ? state.pendingInteraction.playerId
        : state.responseWindow
          ? state.responseWindow.priorityPlayerId
          : state.phase === 'COMBAT_DECLARE_BLOCKERS'
            ? state.activePlayerId === 'player1'
              ? 'player2'
              : 'player1'
            : state.activePlayerId;
      const action = chooseCpuAction(state, actor);
      expect(action).not.toBeNull();
      const next = applyAction(state, action!);
      expect(next).not.toBe(state); // CPU should never stall on an illegal no-op
      state = next;
      steps++;
    }
    expect(steps).toBeGreaterThan(20);
  });

  it('handles Rewritten (027) on Character Form, Rusted Knight (035) Still Standing, and Vergil DT (086) Teleport', () => {
    let state = createGameState(PRESET_DECKS[1], PRESET_DECKS[3], { seed: 77 });
    const rusted = createBoardCharacterFromCard(state, '035', 'player1', 'player1', {
      baseCoreCardId: '030',
    });
    state = rusted.state;
    const vergilDt = createBoardCharacterFromCard(state, '086', 'player2', 'player2', {
      baseCoreCardId: '083',
    });
    state = vergilDt.state;

    state = {
      ...state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          coreEnergy: 8,
          hand: ['027'],
          board: [rusted.character],
          setRow: [],
        },
        player2: {
          ...state.players.player2,
          coreEnergy: 8,
          hand: ['078'],
          board: [vergilDt.character],
          setRow: [],
        },
      },
    };

    // Rewritten returns Vergil DT's Core Character (083) to P2's hand and discards the Form (086)
    state = applyAction(state, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '027',
      targetIds: [vergilDt.character.instanceId],
    });
    expect(state.players.player2.board.length).toBe(0);
    expect(state.players.player2.hand).toContain('083');
    expect(state.players.player2.discardPile).toContain('086');

    // Rusted Knight (035, 3 Def) survives fatal 4 damage once with 1 Defense remaining (2 damage)
    state = { ...state, activePlayerId: 'player2', phase: 'MAIN' };
    state = applyAction(state, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player2',
      cardId: '078',
      targetIds: [rusted.character.instanceId],
    });
    expect(state.players.player1.board.length).toBe(1);
    expect(getRemainingDefense(state, state.players.player1.board[0])).toBe(1);

    // Vergil DT (086) Tap Teleport removes opponent character until start of P2's next turn
    const vergil2 = createBoardCharacterFromCard(state, '086', 'player2', 'player2', {
      baseCoreCardId: '083',
    });
    state = {
      ...vergil2.state,
      players: {
        ...vergil2.state.players,
        player2: { ...vergil2.state.players.player2, board: [vergil2.character] },
      },
    };
    state = applyAction(state, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player2',
      instanceId: vergil2.character.instanceId,
      abilityId: '086_teleport',
      targetIds: [rusted.character.instanceId],
    });
    expect(state.players.player1.board.length).toBe(0);
    expect(state.players.player1.tempRemovedCharacters.length).toBe(1);

    // End P2's turn -> P1's turn (still removed), then end P1's turn -> P2's Setup returns Rusted Knight!
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player2' }); // MAIN -> COMBAT
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player2' }); // COMBAT -> END
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player2' }); // END -> P1 SETUP
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' }); // P1 SETUP -> DRAW
    expect(state.players.player1.board.length).toBe(0);
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' }); // P1 DRAW -> MAIN
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' }); // P1 MAIN -> COMBAT
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' }); // P1 COMBAT -> END
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' }); // P1 END -> P2 SETUP
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player2' }); // P2 SETUP -> returns!
    expect(state.players.player1.board.length).toBe(1);
    expect(state.players.player1.board[0].cardId).toBe('035');
  });

  it('allows Rewind Time (020) to counter attacks, action cards, and Core Character plays', () => {
    let state = createGameState(PRESET_DECKS[2], PRESET_DECKS[1], { seed: 91 });
    const maxChar = createBoardCharacterFromCard(state, '014', 'player2', 'player2'); // Max Caulfield
    state = maxChar.state;
    const attacker = createBoardCharacterFromCard(state, '052', 'player1', 'player1'); // Levi 3/3
    state = attacker.state;

    state = {
      ...state,
      turnNumber: 2,
      activePlayerId: 'player2',
      phase: 'MAIN',
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          coreEnergy: 8,
          hand: ['051', '078'],
          board: [attacker.character],
          setRow: [],
        },
        player2: {
          ...state.players.player2,
          coreEnergy: 8,
          hand: ['020', '020'],
          board: [maxChar.character],
          setRow: [],
        },
      },
    };

    // P2 sets 2 copies of Rewind Time on Turn 2
    state = applyAction(state, { type: 'SET_CARD', playerId: 'player2', cardId: '020' });
    state = applyAction(state, { type: 'SET_CARD', playerId: 'player2', cardId: '020' });

    // Advance to P1's Turn 3 MAIN
    state = { ...state, turnNumber: 3, activePlayerId: 'player1', phase: 'MAIN' };

    // 1. P1 plays Core Character (051 Jean) -> Rewind Time ResponseWindow opens -> counters & returns to hand!
    state = applyAction(state, { type: 'PLAY_CORE_CHARACTER', playerId: 'player1', cardId: '051' });
    expect(state.responseWindow).not.toBeNull();
    expect(state.responseWindow?.priorityPlayerId).toBe('player2');
    state = applyAction(state, {
      type: 'ACTIVATE_REACTION',
      playerId: 'player2',
      instanceId: state.players.player2.setRow[0].instanceId,
    });
    state = applyAction(state, { type: 'PASS_PRIORITY', playerId: 'player1' });
    expect(state.responseWindow).toBeNull();
    expect(state.players.player1.board.length).toBe(1); // Only Levi remains
    expect(state.players.player1.hand).toContain('051');

    // 2. P1 declares attack with Levi -> Rewind Time counters the attack and skips to END!
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' }); // MAIN -> COMBAT_DECLARE_ATTACKERS
    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: attacker.character.instanceId,
    });
    state = applyAction(state, { type: 'CONFIRM_ATTACKERS', playerId: 'player1' });
    expect(state.responseWindow).not.toBeNull();
    state = applyAction(state, {
      type: 'ACTIVATE_REACTION',
      playerId: 'player2',
      instanceId: state.players.player2.setRow[0].instanceId,
    });
    state = applyAction(state, { type: 'PASS_PRIORITY', playerId: 'player1' });
    expect(state.responseWindow).toBeNull();
    expect(state.pendingAttack.length).toBe(0);
    expect(state.phase).toBe('END');
    expect(state.players.player2.coreHealth).toBe(20);
  });

  it('sanitizes GameState for remote peer without leaking opponent hand, deck, or set cards', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 42 });
    state = {
      ...state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          hand: ['001', '072', '063'],
          deck: ['064', '065'],
          setRow: [
            { instanceId: 'set_1', cardId: '073', ownerId: 'player1', turnSet: 2 },
          ],
        },
        player2: {
          ...state.players.player2,
          hand: ['048', '055'],
          deck: ['049', '050'],
        },
      },
      pendingInteraction: {
        id: 'int_1',
        kind: 'SEARCH_DECK',
        playerId: 'player1',
        sourceCardId: '016',
        title: 'Private Search',
        description: 'Pick a card',
        candidateIds: ['064', '065'],
      },
    };

    const guestView = sanitizeGameStateForPlayer(state, 'player2');
    expect(guestView.players.player1.hand).toEqual([
      HIDDEN_CARD_ID,
      HIDDEN_CARD_ID,
      HIDDEN_CARD_ID,
    ]);
    expect(guestView.players.player1.deck).toEqual([HIDDEN_CARD_ID, HIDDEN_CARD_ID]);
    expect(guestView.players.player1.setRow[0].cardId).toBe(HIDDEN_CARD_ID);
    expect(guestView.pendingInteraction?.candidateIds).toEqual([]);
    expect(guestView.players.player2.hand).toEqual(['048', '055']);
    expect(guestView.players.player2.deck).toEqual(['049', '050']);
  });

  it('places Core Characters and Set cards into explicitly chosen zone slots', () => {
    const deck = PRESET_DECKS[0];
    let state = createGameState(deck, PRESET_DECKS[1], { seed: 404 });
    state = advanceToMain(state);
    state = {
      ...state,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          coreEnergy: 10,
          hand: ['063', '064', '073'],
          board: [],
          setRow: [],
        },
      },
    };

    // Play Captain America (063) into character zone 2 and Thor (064) into zone 0
    state = applyAction(state, {
      type: 'PLAY_CORE_CHARACTER',
      playerId: 'player1',
      cardId: '063',
      slotIndex: 2,
    });
    state = applyAction(state, {
      type: 'PLAY_CORE_CHARACTER',
      playerId: 'player1',
      cardId: '064',
      slotIndex: 0,
    });
    // Set Hosts of Hoggoth (073) into Action/Reaction zone 1
    state = applyAction(state, {
      type: 'SET_CARD',
      playerId: 'player1',
      cardId: '073',
      slotIndex: 1,
    });

    const boardSlots = resolveSlotAssignments(state.players.player1.board, 4);
    expect(boardSlots[0]?.cardId).toBe('064');
    expect(boardSlots[1]).toBeUndefined();
    expect(boardSlots[2]?.cardId).toBe('063');
    expect(boardSlots[3]).toBeUndefined();

    // Attempting to place into an occupied slot is rejected
    const unchanged = applyAction(state, {
      type: 'PLAY_CORE_CHARACTER',
      playerId: 'player1',
      cardId: '064',
      slotIndex: 2,
    });
    expect(unchanged).toBe(state);

    const setSlots = resolveSlotAssignments(state.players.player1.setRow, 2);
    expect(setSlots[0]).toBeUndefined();
    expect(setSlots[1]?.cardId).toBe('073');
  });

  it('toggles turn timer via SET_TURN_TIMER and safely forces turn end on TIMEOUT_TURN', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
      seed: 909,
      turnTimerSeconds: 90,
    });
    expect(state.turnTimerSeconds).toBe(90);

    // Disable and re-enable timer
    state = applyAction(state, {
      type: 'SET_TURN_TIMER',
      playerId: 'player1',
      turnTimerSeconds: null,
    });
    expect(state.turnTimerSeconds).toBeNull();

    state = applyAction(state, {
      type: 'SET_TURN_TIMER',
      playerId: 'player1',
      turnTimerSeconds: 120,
    });
    expect(state.turnTimerSeconds).toBe(120);

    // Give active player 9 cards in hand (>7 limit) during MAIN phase
    state = advanceToMain(state);
    const active = state.activePlayerId;
    const other = active === 'player1' ? 'player2' : 'player1';
    state = {
      ...state,
      players: {
        ...state.players,
        [active]: {
          ...state.players[active],
          hand: ['063', '064', '065', '066', '067', '068', '069', '070', '071'],
        },
      },
    };

    // Timeout should enforce hand limit down to 6 and advance turn to opponent
    state = applyAction(state, { type: 'TIMEOUT_TURN', playerId: active });
    expect(state.activePlayerId).toBe(other);
    expect(state.phase).toBe('SETUP');
    expect(state.players[active].hand.length).toBe(HAND_DISCARD_TARGET);
    expect(state.responseWindow).toBeNull();
    expect(state.pendingInteraction).toBeNull();
  });

  it('serializes, validates, deserializes, and merges decks, stats, and preferences', () => {
    let statsA = createEmptyStats();
    statsA = recordMatchResult(statsA, {
      id: 'match_1',
      playerDeckId: 'deck_a',
      mode: 'cpu',
      result: 'win',
      turns: 7,
      durationSeconds: 185,
      playerDeckName: 'Alpha',
      playerLeaderId: '063',
      opponentName: 'CPU',
      opponentDeckName: 'Starter',
      opponentLeaderId: '001',
      playerFinalHealth: 11,
      opponentFinalHealth: 0,
      cardsPlayed: 12,
      coreDamageDealt: 15,
      charactersDefeated: 4,
    });
    expect(statsA.wins).toBe(1);
    expect(statsA.currentWinStreak).toBe(1);
    expect(statsA.fastestWinTurns).toBe(7);

    const deckA: Deck = {
      id: 'deck_a',
      name: 'Alpha Deck',
      leaderId: '063',
      entries: [{ cardId: '063', quantity: 2 }],
      updatedAt: '2026-01-02T00:00:00.000Z',
    };
    const prefsA = {
      ...DEFAULT_USER_PREFERENCES,
      playerName: '  Forger One  ',
      defaultTurnTimerEnabled: false,
      defaultTurnTimerSeconds: 150,
      gridDensity: 'compact' as const,
      battleScale: {
        ...DEFAULT_USER_PREFERENCES.battleScale,
        handCardScale: 135,
        boardScale: 112,
      },
      altArtCards: {
        '022': true,
        '044': true,
      },
    };

    const raw = serializeAllAppData(prefsA, [deckA], statsA);
    const parsed = parseAndValidateBackup(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.savedDecks).toHaveLength(1);
      expect(parsed.data.savedDecks[0].name).toBe('Alpha Deck');
      expect(parsed.data.stats.wins).toBe(1);
      expect(parsed.data.preferences.playerName).toBe('Forger One');
      expect(parsed.data.preferences.gridDensity).toBe('compact');
      expect(parsed.data.preferences.defaultTurnTimerEnabled).toBe(false);
      expect(parsed.data.preferences.defaultTurnTimerSeconds).toBe(150);
      expect(parsed.data.preferences.battleScale.handCardScale).toBe(135);
      expect(parsed.data.preferences.battleScale.boardScale).toBe(112);
      expect(parsed.data.preferences.altArtCards['022']).toBe(true);
      expect(parsed.data.preferences.altArtCards['044']).toBe(true);

      // Merging another deck and stat preserves both
      const deckB: Deck = {
        id: 'deck_b',
        name: 'Beta Deck',
        leaderId: '001',
        entries: [{ cardId: '001', quantity: 1 }],
        updatedAt: '2026-01-03T00:00:00.000Z',
      };
      const mergedDecks = mergeDecks([deckB], parsed.data.savedDecks);
      expect(mergedDecks.map((d) => d.id)).toEqual(['deck_b', 'deck_a']);

      const statsB = recordMatchResult(createEmptyStats(), {
        id: 'match_2',
        playerDeckId: 'deck_b',
        mode: 'online',
        result: 'loss',
        turns: 9,
        durationSeconds: 300,
        playerDeckName: 'Beta',
        playerLeaderId: '001',
        opponentName: 'Rival',
        opponentDeckName: 'Omega',
        opponentLeaderId: '064',
        playerFinalHealth: 0,
        opponentFinalHealth: 4,
        cardsPlayed: 10,
        coreDamageDealt: 11,
        charactersDefeated: 2,
      });
      const mergedStats = mergeStats(statsB, parsed.data.stats);
      expect(mergedStats.recentMatches).toHaveLength(2);
      expect(Object.keys(mergedStats.deckStats)).toContain('deck_a');
      expect(Object.keys(mergedStats.deckStats)).toContain('deck_b');
    }

    // Invalid inputs are cleanly rejected
    expect(parseAndValidateBackup('{not json').ok).toBe(false);
    expect(parseAndValidateBackup(JSON.stringify({ format: 'wrong', version: 1 })).ok).toBe(false);
  });

  it('supports multiple defenders blocking the same attacker, multi-attacker blocking, and scoped UNDECLARE_BLOCKER', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 314 });
    // P1 attacks with Toji (042: 4 Power / 4 Defense) and Jean (051: 2 Power / 1 Defense)
    const atk1 = createBoardCharacterFromCard(state, '042', 'player1', 'player1');
    state = atk1.state;
    const atk2 = createBoardCharacterFromCard(state, '051', 'player1', 'player1');
    state = atk2.state;
    // P2 defends with two Levi (052: 3 Power / 3 Defense each)
    const blk1 = createBoardCharacterFromCard(state, '052', 'player2', 'player2');
    state = blk1.state;
    const blk2 = createBoardCharacterFromCard(state, '052', 'player2', 'player2');
    state = blk2.state;

    state = {
      ...state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'COMBAT_DECLARE_ATTACKERS',
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          board: [atk1.character, atk2.character],
          hand: [],
          setRow: [],
        },
        player2: {
          ...state.players.player2,
          board: [blk1.character, blk2.character],
          hand: [],
          setRow: [],
        },
      },
    };

    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk1.character.instanceId,
    });
    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk2.character.instanceId,
    });
    state = applyAction(state, { type: 'CONFIRM_ATTACKERS', playerId: 'player1' });
    expect(state.phase).toBe('COMBAT_DECLARE_BLOCKERS');

    // Assign blk1 to atk2 AND also to atk1 simultaneously (multi-blocking), then remove only atk2 via scoped UNDECLARE_BLOCKER
    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk2.character.instanceId,
      blockerInstanceId: blk1.character.instanceId,
    });
    expect(state.pendingAttack[1].blockerInstanceIds).toEqual([blk1.character.instanceId]);

    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk1.character.instanceId,
      blockerInstanceId: blk1.character.instanceId,
    });
    expect(state.pendingAttack[1].blockerInstanceIds).toEqual([blk1.character.instanceId]);
    expect(state.pendingAttack[0].blockerInstanceIds).toEqual([blk1.character.instanceId]);

    state = applyAction(state, {
      type: 'UNDECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk2.character.instanceId,
      blockerInstanceId: blk1.character.instanceId,
    });
    expect(state.pendingAttack[1].blockerInstanceIds).toEqual([]);
    expect(state.pendingAttack[0].blockerInstanceIds).toEqual([blk1.character.instanceId]);

    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk1.character.instanceId,
      blockerInstanceId: blk2.character.instanceId,
    });
    expect(state.pendingAttack[0].blockerInstanceIds).toEqual([
      blk1.character.instanceId,
      blk2.character.instanceId,
    ]);

    // UNDECLARE_BLOCKER removes only blk2, keeping blk1 assigned, then re-assign blk2
    state = applyAction(state, {
      type: 'UNDECLARE_BLOCKER',
      playerId: 'player2',
      blockerInstanceId: blk2.character.instanceId,
    });
    expect(state.pendingAttack[0].blockerInstanceIds).toEqual([blk1.character.instanceId]);
    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk1.character.instanceId,
      blockerInstanceId: blk2.character.instanceId,
    });

    // Confirm blockers -> combined 6 blocker power defeats Toji (4 Def);
    // Toji's 4 Power defeats blk1 (3 Def) and deals 1 remaining damage to blk2 (3 -> 2 Def)!
    // Unblocked atk2 (Jean Kirstein, 2 Power) deals 2 Core Health damage (20 -> 18).
    state = applyAction(state, { type: 'CONFIRM_BLOCKERS', playerId: 'player2' });
    expect(state.players.player1.board.some((c) => c.instanceId === atk1.character.instanceId)).toBe(false);
    expect(state.players.player2.board.some((c) => c.instanceId === blk1.character.instanceId)).toBe(false);
    const survivingBlk2 = state.players.player2.board.find(
      (c) => c.instanceId === blk2.character.instanceId
    );
    expect(survivingBlk2).toBeDefined();
    expect(getRemainingDefense(state, survivingBlk2!)).toBe(2);
    expect(state.players.player2.coreHealth).toBe(18);
  });

  it('awards immediate victory to the opponent on FORFEIT', () => {
    const state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
      seed: 515,
      player1Name: 'Host',
      player2Name: 'Guest',
    });
    const forfeited = applyAction(state, {
      type: 'FORFEIT',
      playerId: 'player1',
      reason: 'left the room',
    });
    expect(forfeited.winnerId).toBe('player2');
    expect(forfeited.responseWindow).toBeNull();
    expect(forfeited.pendingInteraction).toBeNull();
    expect(forfeited.lastEvent?.summary).toContain('forfeit');
  });

  it('Neopolitan (032) redirects blocking damage, respects preventAllDamageThisTurn, and is order-independent on multi-block & AoE', () => {
    // 1. Protected Neopolitan prevents redirected damage from a blocking ally
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 601 });
    state = { ...state, turnNumber: 3, activePlayerId: 'player1', phase: 'COMBAT_DECLARE_ATTACKERS' };
    const atk = createBoardCharacterFromCard(state, '042', 'player1', 'player1', {
      tapped: false,
    }); // Toji 4/4
    state = atk.state;
    const neo = createBoardCharacterFromCard(state, '032', 'player2', 'player2', {
      tapped: false,
    }); // Neopolitan 0/2 protected by Kyrie/Igor
    state = neo.state;
    const ally = createBoardCharacterFromCard(state, '030', 'player2', 'player2', {
      tapped: false,
    }); // Jaune 2/3
    state = ally.state;
    state = {
      ...state,
      players: {
        ...state.players,
        player1: { ...state.players.player1, board: [atk.character], setRow: [], hand: [] },
        player2: {
          ...state.players.player2,
          board: [{ ...neo.character, preventAllDamageThisTurn: true }, ally.character],
          setRow: [],
          hand: [],
        },
      },
    };

    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk.character.instanceId,
    });
    state = applyAction(state, { type: 'CONFIRM_ATTACKERS', playerId: 'player1' });
    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk.character.instanceId,
      blockerInstanceId: ally.character.instanceId,
    });
    state = applyAction(state, { type: 'CONFIRM_BLOCKERS', playerId: 'player2' });
    // Pass response window if Jaune Snap opened it
    while (state.responseWindow) {
      state = applyAction(state, {
        type: 'PASS_PRIORITY',
        playerId: state.responseWindow.priorityPlayerId,
      });
    }
    expect(state.players.player2.board).toHaveLength(2);
    expect(state.players.player2.board.every((c) => c.currentDamage === 0)).toBe(true);

    // 2. Multi-block order independence: [Neopolitan, Ally] absorbs all simultaneous damage onto Neopolitan
    let mbState = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 602 });
    mbState = {
      ...mbState,
      turnNumber: 3,
      activePlayerId: 'player1',
      phase: 'COMBAT_DECLARE_ATTACKERS',
    };
    const mbAtk = createBoardCharacterFromCard(mbState, '042', 'player1', 'player1', {
      tapped: false,
    }); // Toji 4/4
    mbState = mbAtk.state;
    const mbNeo = createBoardCharacterFromCard(mbState, '032', 'player2', 'player2', {
      tapped: false,
    }); // Neopolitan 0/2
    mbState = mbNeo.state;
    const mbAlly = createBoardCharacterFromCard(mbState, '051', 'player2', 'player2', {
      tapped: false,
    }); // Jean 2/3
    mbState = mbAlly.state;
    mbState = {
      ...mbState,
      players: {
        ...mbState.players,
        player1: { ...mbState.players.player1, board: [mbAtk.character], setRow: [], hand: [] },
        player2: {
          ...mbState.players.player2,
          board: [mbNeo.character, mbAlly.character],
          setRow: [],
          hand: [],
        },
      },
    };
    mbState = applyAction(mbState, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: mbAtk.character.instanceId,
    });
    mbState = applyAction(mbState, { type: 'CONFIRM_ATTACKERS', playerId: 'player1' });
    // Declare Neopolitan FIRST, then Ally SECOND
    mbState = applyAction(mbState, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: mbAtk.character.instanceId,
      blockerInstanceId: mbNeo.character.instanceId,
    });
    mbState = applyAction(mbState, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: mbAtk.character.instanceId,
      blockerInstanceId: mbAlly.character.instanceId,
    });
    mbState = applyAction(mbState, { type: 'CONFIRM_BLOCKERS', playerId: 'player2' });
    // Neopolitan absorbs ALL simultaneous combat damage (2 + 2) and dies; Ally survives at 0 damage!
    expect(mbState.players.player2.board.some((c) => c.instanceId === mbNeo.character.instanceId)).toBe(false);
    const survivor = mbState.players.player2.board.find(
      (c) => c.instanceId === mbAlly.character.instanceId
    );
    expect(survivor).toBeDefined();
    expect(survivor!.currentDamage).toBe(0);

    // 3. Spear of Justice (077) simultaneous AoE with Neopolitan in slot 0 still protects slot 1 ally
    let aoeState = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 603 });
    aoeState = { ...aoeState, turnNumber: 3, activePlayerId: 'player1', phase: 'MAIN' };
    const undyneTh = createBoardCharacterFromCard(aoeState, '077', 'player1', 'player1', {
      tapped: false,
    });
    aoeState = undyneTh.state;
    const aoeNeo = createBoardCharacterFromCard(aoeState, '032', 'player2', 'player2', {
      tapped: false,
    });
    aoeState = aoeNeo.state;
    const aoeAlly = createBoardCharacterFromCard(aoeState, '051', 'player2', 'player2', {
      tapped: false,
    });
    aoeState = aoeAlly.state;
    aoeState = {
      ...aoeState,
      players: {
        ...aoeState.players,
        player1: { ...aoeState.players.player1, board: [undyneTh.character], setRow: [], hand: [] },
        player2: {
          ...aoeState.players.player2,
          board: [aoeNeo.character, aoeAlly.character],
          setRow: [],
          hand: [],
        },
      },
    };
    aoeState = applyAction(aoeState, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: undyneTh.character.instanceId,
      abilityId: '077_spear_of_justice',
    });
    expect(aoeState.players.player2.board.some((c) => c.instanceId === aoeNeo.character.instanceId)).toBe(false);
    const aoeSurvivor = aoeState.players.player2.board.find(
      (c) => c.instanceId === aoeAlly.character.instanceId
    );
    expect(aoeSurvivor).toBeDefined();
    expect(aoeSurvivor!.currentDamage).toBe(0);
  });

  it('Kyrie (084) while fallen: declining on Attacker #1 allows saving Blocker #2, prompts for blocked attackers, and responds to Gaster Blaster', () => {
    // 1. Declining Kyrie on Pair #1 does NOT lock Kyrie out for Pair #2; and Attacker's fallen Kyrie prompts too
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 604 });
    state = { ...state, turnNumber: 3, activePlayerId: 'player1', phase: 'COMBAT_DECLARE_ATTACKERS' };
    const atk1 = createBoardCharacterFromCard(state, '051', 'player1', 'player1', {
      tapped: false,
    }); // Jean 2/3
    state = atk1.state;
    const atk2 = createBoardCharacterFromCard(state, '042', 'player1', 'player1', {
      tapped: false,
    }); // Toji 4/4
    state = atk2.state;
    const blk1 = createBoardCharacterFromCard(state, '051', 'player2', 'player2', {
      tapped: false,
    }); // Jean 2/3
    state = blk1.state;
    const blk2 = createBoardCharacterFromCard(state, '051', 'player2', 'player2', {
      tapped: false,
    }); // Jean 2/3
    state = blk2.state;
    state = {
      ...state,
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          coreEnergy: 3,
          discardPile: ['084'],
          board: [atk1.character, atk2.character],
          setRow: [],
          hand: [],
        },
        player2: {
          ...state.players.player2,
          coreEnergy: 3,
          discardPile: ['084'],
          board: [blk1.character, blk2.character],
          setRow: [],
          hand: [],
        },
      },
    };

    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk1.character.instanceId,
    });
    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk2.character.instanceId,
    });
    state = applyAction(state, { type: 'CONFIRM_ATTACKERS', playerId: 'player1' });
    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk1.character.instanceId,
      blockerInstanceId: blk1.character.instanceId,
    });
    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk2.character.instanceId,
      blockerInstanceId: blk2.character.instanceId,
    });
    state = applyAction(state, { type: 'CONFIRM_BLOCKERS', playerId: 'player2' });

    // Pair #1: defender prompted for blk1 -> DECLINE
    expect(state.pendingInteraction?.kind).toBe('PREVENT_DAMAGE_CHOICE');
    expect(state.pendingInteraction?.playerId).toBe('player2');
    expect(state.pendingInteraction?.targetInstanceId).toBe(blk1.character.instanceId);
    state = applyAction(state, { type: 'RESOLVE_INTERACTION', playerId: 'player2', accept: false });
    // Declining must NOT mark Kyrie used!
    expect(state.players.player2.usedKyrieOnTurnNumber).toBeUndefined();
    expect(state.players.player2.coreEnergy).toBe(3);

    // Pair #1: attacker prompted for atk1 -> ACCEPT (prevents 2 dmg to atk1)
    expect(state.pendingInteraction?.kind).toBe('PREVENT_DAMAGE_CHOICE');
    expect(state.pendingInteraction?.playerId).toBe('player1');
    expect(state.pendingInteraction?.targetInstanceId).toBe(atk1.character.instanceId);
    state = applyAction(state, { type: 'RESOLVE_INTERACTION', playerId: 'player1', accept: true });
    expect(state.players.player1.coreEnergy).toBe(2);
    expect(state.players.player1.usedKyrieOnTurnNumber).toBe(3);

    // Pair #2: defender STILL gets prompted for blk2 because they only declined Pair #1! -> ACCEPT
    expect(state.pendingInteraction?.kind).toBe('PREVENT_DAMAGE_CHOICE');
    expect(state.pendingInteraction?.playerId).toBe('player2');
    expect(state.pendingInteraction?.targetInstanceId).toBe(blk2.character.instanceId);
    state = applyAction(state, { type: 'RESOLVE_INTERACTION', playerId: 'player2', accept: true });

    expect(state.pendingInteraction).toBeNull();
    expect(state.players.player2.coreEnergy).toBe(2);
    expect(state.players.player2.usedKyrieOnTurnNumber).toBe(3);
    // atk1 took 0 dmg (saved), blk1 (2/1) took 2 dmg (declined -> defeated), blk2 took 0 dmg (saved from Toji's 4 dmg!)
    const finalAtk1 = state.players.player1.board.find(
      (c) => c.instanceId === atk1.character.instanceId
    )!;
    const finalBlk1 = state.players.player2.board.find(
      (c) => c.instanceId === blk1.character.instanceId
    );
    const finalBlk2 = state.players.player2.board.find(
      (c) => c.instanceId === blk2.character.instanceId
    )!;
    expect(finalAtk1.currentDamage).toBe(0);
    expect(finalBlk1).toBeUndefined();
    expect(finalBlk2.currentDamage).toBe(0);

    // 2. Fallen Kyrie opens a ResponseWindow against Gaster Blaster (078) and saves the target
    let spellState = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 605 });
    spellState = { ...spellState, turnNumber: 3, activePlayerId: 'player1', phase: 'MAIN' };
    const p2Target = createBoardCharacterFromCard(spellState, '051', 'player2', 'player2', {
      tapped: false,
    });
    spellState = p2Target.state;
    spellState = {
      ...spellState,
      players: {
        ...spellState.players,
        player1: { ...spellState.players.player1, coreEnergy: 6, hand: ['078'], setRow: [] },
        player2: {
          ...spellState.players.player2,
          coreEnergy: 2,
          discardPile: ['084'],
          board: [p2Target.character],
          setRow: [],
          hand: [],
        },
      },
    };
    spellState = applyAction(spellState, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '078',
      targetIds: [p2Target.character.instanceId],
    });
    expect(spellState.responseWindow?.priorityPlayerId).toBe('player2');
    spellState = applyAction(spellState, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player2',
      instanceId: 'fallen:084',
      abilityId: '084_come_home_safe',
      targetIds: [p2Target.character.instanceId],
    });
    spellState = applyAction(spellState, { type: 'PASS_PRIORITY', playerId: 'player2' });
    // Target survives 4-damage Gaster Blaster at 0 damage!
    const savedChar = spellState.players.player2.board.find(
      (c) => c.instanceId === p2Target.character.instanceId
    );
    expect(savedChar).toBeDefined();
    expect(savedChar!.currentDamage).toBe(0);
    expect(spellState.players.player2.coreEnergy).toBe(1);
  });

  it("Tommy Mahoney (058) sacrifices for an ally (+2 Core Health), while Jacob's Ladder (047) bypasses prevention and cannot be countered", () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 606 });
    state = { ...state, turnNumber: 3, activePlayerId: 'player1', phase: 'MAIN' };
    const jjkAlly = createBoardCharacterFromCard(state, '039', 'player1', 'player1', {
      tapped: false,
    });
    state = jjkAlly.state;
    const tommy = createBoardCharacterFromCard(state, '058', 'player2', 'player2', {
      tapped: false,
    });
    state = tommy.state;
    const ally = createBoardCharacterFromCard(state, '051', 'player2', 'player2', {
      tapped: false,
    });
    state = ally.state;
    const strange = createBoardCharacterFromCard(state, '066', 'player2', 'player2', {
      tapped: false,
    });
    state = strange.state;
    const maxChar = createBoardCharacterFromCard(state, '016', 'player2', 'player2', {
      tapped: false,
    });
    state = maxChar.state;
    state = {
      ...state,
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          coreEnergy: 10,
          board: [jjkAlly.character],
          hand: ['078', '047'],
          setRow: [],
        },
        player2: {
          ...state.players.player2,
          coreHealth: 15,
          coreEnergy: 10,
          board: [tommy.character, ally.character, strange.character, maxChar.character],
          setRow: [
            { instanceId: 'set_hosts', cardId: '073', ownerId: 'player2', turnSet: 1 },
            { instanceId: 'set_rewind', cardId: '020', ownerId: 'player2', turnSet: 1 },
          ],
          hand: [],
        },
      },
    };

    // 1. Gaster Blaster (4 dmg) would defeat ally -> Tommy Mahoney opens an optional Snap prompt!
    state = applyAction(state, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '078',
      targetIds: [ally.character.instanceId],
    });
    // Pass response window so Gaster Blaster resolves
    while (state.responseWindow) {
      state = applyAction(state, {
        type: 'PASS_PRIORITY',
        playerId: state.responseWindow.priorityPlayerId,
      });
    }
    expect(state.pendingInteraction?.kind).toBe('PREVENT_DEFEAT_CHOICE');
    expect(state.pendingInteraction?.preventionKind).toBe('TOMMY');
    expect(state.pendingInteraction?.targetInstanceId).toBe(ally.character.instanceId);
    expect(state.pendingInteraction?.sourceInstanceId).toBe(tommy.character.instanceId);

    // 1a. Verify declining keeps Tommy alive and defeats the ally with no heal
    const declinedState = applyAction(state, {
      type: 'RESOLVE_INTERACTION',
      playerId: 'player2',
      accept: false,
    });
    expect(declinedState.pendingInteraction).toBeNull();
    expect(declinedState.players.player2.board.some((c) => c.instanceId === tommy.character.instanceId)).toBe(true);
    expect(declinedState.players.player2.board.some((c) => c.instanceId === ally.character.instanceId)).toBe(false);
    expect(declinedState.players.player2.coreHealth).toBe(15);

    // 1b. Verify accepting sacrifices Tommy, saves ally, and grants +2 Core Health (no 20 HP cap!)
    const over20Prompt: GameState = {
      ...state,
      players: {
        ...state.players,
        player2: { ...state.players.player2, coreHealth: 20 },
      },
    };
    const over20Accepted = applyAction(over20Prompt, {
      type: 'RESOLVE_INTERACTION',
      playerId: 'player2',
      accept: true,
    });
    expect(over20Accepted.players.player2.coreHealth).toBe(22);

    state = applyAction(state, {
      type: 'RESOLVE_INTERACTION',
      playerId: 'player2',
      accept: true,
    });
    expect(state.pendingInteraction).toBeNull();
    expect(state.players.player2.board.some((c) => c.instanceId === tommy.character.instanceId)).toBe(false);
    expect(state.players.player2.board.some((c) => c.instanceId === ally.character.instanceId)).toBe(true);
    expect(state.players.player2.coreHealth).toBe(17);

    // 2. Jacob's Ladder (047, cost 5) cannot be countered by Hosts of Hoggoth (073) or Rewind Time (020) and bypasses prevention
    const tommy2 = createBoardCharacterFromCard(state, '058', 'player2', 'player2', {
      tapped: false,
    });
    state = tommy2.state;
    state = {
      ...state,
      players: {
        ...state.players,
        player1: { ...state.players.player1, coreEnergy: 6 },
        player2: {
          ...state.players.player2,
          board: [...state.players.player2.board, tommy2.character],
        },
      },
    };
    state = applyAction(state, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '047',
      targetIds: [ally.character.instanceId],
    });
    // Neither 073 nor 020 can counter 047, and Tommy #2 cannot prevent it — ally is removed from play!
    expect(state.responseWindow).toBeNull();
    expect(state.pendingInteraction).toBeNull();
    expect(state.players.player2.board.some((c) => c.instanceId === ally.character.instanceId)).toBe(false);
    expect(state.players.player2.board.some((c) => c.instanceId === tommy2.character.instanceId)).toBe(true);
    expect(state.players.player2.removedFromPlay).toContain('051');
  });

  it('Levi Ackerman (052) and Erica Black Mask (059) trigger when defeating an attacker while blocking', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 607 });
    state = { ...state, turnNumber: 3, activePlayerId: 'player1', phase: 'COMBAT_DECLARE_ATTACKERS' };
    const atk1 = createBoardCharacterFromCard(state, '051', 'player1', 'player1', {
      tapped: false,
    }); // Jean 2/3
    state = atk1.state;
    const atk2 = createBoardCharacterFromCard(state, '051', 'player1', 'player1', {
      tapped: false,
    }); // Jean 2/3
    state = atk2.state;
    const levi = createBoardCharacterFromCard(state, '052', 'player2', 'player2', {
      tapped: false,
    }); // Levi 3/4
    state = levi.state;
    const erica = createBoardCharacterFromCard(state, '059', 'player2', 'player2', {
      tapped: false,
    }); // Erica Black Mask 5/5
    state = erica.state;
    state = {
      ...state,
      players: {
        ...state.players,
        player1: { ...state.players.player1, board: [atk1.character, atk2.character], setRow: [], hand: [] },
        player2: { ...state.players.player2, board: [levi.character, erica.character], setRow: [], hand: [] },
      },
    };

    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk1.character.instanceId,
    });
    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk2.character.instanceId,
    });
    state = applyAction(state, { type: 'CONFIRM_ATTACKERS', playerId: 'player1' });
    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk1.character.instanceId,
      blockerInstanceId: levi.character.instanceId,
    });
    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk2.character.instanceId,
      blockerInstanceId: erica.character.instanceId,
    });
    state = applyAction(state, { type: 'CONFIRM_BLOCKERS', playerId: 'player2' });

    const finalLevi = state.players.player2.board.find(
      (c) => c.instanceId === levi.character.instanceId
    )!;
    expect(finalLevi.permanentPowerMod).toBe(1);
    expect(state.players.player2.coreHealth).toBe(19);
  });

  it('braveDefeatedLastTurn rolls over accurately for Max Caulfield Adult (017) and clears on the following turn', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 608 });
    state = {
      ...state,
      turnNumber: 1,
      activePlayerId: 'player1',
      phase: 'END',
      players: {
        ...state.players,
        player1: { ...state.players.player1, hand: [], braveDefeatedThisTurn: false },
        player2: { ...state.players.player2, hand: [], braveDefeatedThisTurn: true },
      },
    };

    // End Turn 1 -> Turn 2 (player2) SETUP -> DRAW -> MAIN
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    expect(state.activePlayerId).toBe('player2');
    expect(state.players.player2.braveDefeatedLastTurn).toBe(true);
    expect(state.players.player2.braveDefeatedThisTurn).toBe(false);

    // Advance Turn 2 completely with NO Brave characters defeated -> Turn 3 (player1)
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player2' }); // SETUP -> DRAW
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player2' }); // DRAW -> MAIN
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player2' }); // MAIN -> COMBAT
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player2' }); // COMBAT -> END
    state = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player2' }); // END -> Turn 3 player1
    expect(state.activePlayerId).toBe('player1');
    expect(state.players.player1.braveDefeatedLastTurn).toBe(false);
  });

  it('Mahito (043) inherits copied Core Character passive abilities such as Luke Cage Unbreakable Skin', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 609 });
    state = { ...state, turnNumber: 3, activePlayerId: 'player1', phase: 'MAIN' };
    const mahito = createBoardCharacterFromCard(state, '043', 'player1', 'player1', {
      tapped: false,
    });
    state = mahito.state;
    state = {
      ...state,
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          board: [mahito.character],
          discardPile: ['064'], // Luke Cage
          setRow: [],
          hand: [],
        },
        player2: {
          ...state.players.player2,
          coreEnergy: 6,
          board: [],
          setRow: [],
          hand: ['078'],
        },
      },
    };
    state = applyAction(state, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: mahito.character.instanceId,
      abilityId: '043_soul_manipulation',
      targetIds: ['064'],
    });
    expect(state.players.player1.board[0].copiedFromCardId).toBe('064');

    // First hit of 4 damage should be prevented by copied Luke Cage's Unbreakable Skin!
    const dmgRes = applyDamageToCharacter(state, mahito.character.instanceId, 4, {
      reason: 'Gaster Blaster',
    });
    expect(dmgRes.defeated).toBe(false);
    expect(dmgRes.state.players.player1.board[0].currentDamage).toBe(0);
    expect(dmgRes.state.players.player1.board[0].usedOnceWhileInPlayAbilities).toContain(
      '064_unbreakable_skin'
    );
  });

  it('runs Easy, Medium, and Hard CPU matches cleanly without errors or deadlocks', () => {
    const difficulties = ['easy', 'medium', 'hard'] as const;
    for (let dIdx = 0; dIdx < difficulties.length; dIdx++) {
      const diff = difficulties[dIdx];
      let state = createGameState(PRESET_DECKS[dIdx % PRESET_DECKS.length], PRESET_DECKS[(dIdx + 2) % PRESET_DECKS.length], {
        seed: 4000 + dIdx * 31,
      });
      let steps = 0;
      while (!state.winnerId && steps < 400 && state.turnNumber <= 12) {
        const actor = state.pendingInteraction
          ? state.pendingInteraction.playerId
          : state.responseWindow
            ? state.responseWindow.priorityPlayerId
            : state.phase === 'COMBAT_DECLARE_BLOCKERS'
              ? state.activePlayerId === 'player1'
                ? 'player2'
                : 'player1'
              : state.activePlayerId;
        const action = chooseCpuAction(state, actor, diff);
        expect(action).not.toBeNull();
        const next = applyAction(state, action!);
        expect(next).not.toBe(state);
        state = next;
        steps++;
      }
      expect(steps).toBeGreaterThan(20);
    }
  });

  it('Hard CPU prioritizes Sukuna Dismantle kill target for untap and spots guaranteed lethal attack', () => {
    // 1. Sukuna Dismantle target selection: 4-def killable enemy vs 6-def unkillable tank
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[2], { seed: 701 });
    const sukuna = createBoardCharacterFromCard(state, '044', 'player2', 'player2', {
      tapped: false,
      baseCoreCardId: '040',
    });
    state = sukuna.state;
    const bigTank = createBoardCharacterFromCard(state, '064', 'player1', 'player1', {
      tapped: false,
    });
    state = bigTank.state;
    const killableThreat = createBoardCharacterFromCard(state, '067', 'player1', 'player1', {
      tapped: false,
    });
    state = killableThreat.state;

    state = {
      ...state,
      turnNumber: 4,
      activePlayerId: 'player2',
      phase: 'MAIN',
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          board: [bigTank.character, killableThreat.character],
        },
        player2: {
          ...state.players.player2,
          coreEnergy: 0,
          hand: [],
          board: [sukuna.character],
        },
      },
    };

    const hardDismantle = chooseCpuAction(state, 'player2', 'hard');
    expect(hardDismantle?.type).toBe('ACTIVATE_ABILITY');
    if (hardDismantle?.type === 'ACTIVATE_ABILITY') {
      expect(hardDismantle.abilityId).toBe('044_dismantle');
      expect(hardDismantle.targetIds).toEqual([killableThreat.character.instanceId]);
    }

    // 2. Guaranteed lethal attack: two 3-power attackers vs one 5/5 blocker when player1 has 3 Core Health
    let lethalState = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 702 });
    const atk1 = createBoardCharacterFromCard(lethalState, '040', 'player2', 'player2', {
      tapped: false,
    });
    lethalState = atk1.state;
    const atk2 = createBoardCharacterFromCard(lethalState, '040', 'player2', 'player2', {
      tapped: false,
    });
    lethalState = atk2.state;
    const blocker = createBoardCharacterFromCard(lethalState, '044', 'player1', 'player1', {
      tapped: false,
      baseCoreCardId: '040',
    });
    lethalState = blocker.state;

    lethalState = {
      ...lethalState,
      turnNumber: 4,
      activePlayerId: 'player2',
      phase: 'COMBAT_DECLARE_ATTACKERS',
      pendingAttack: [],
      players: {
        ...lethalState.players,
        player1: {
          ...lethalState.players.player1,
          coreHealth: 3,
          board: [blocker.character],
        },
        player2: {
          ...lethalState.players.player2,
          board: [atk1.character, atk2.character],
        },
      },
    };

    const hardAtk = chooseCpuAction(lethalState, 'player2', 'hard');
    expect(hardAtk?.type).toBe('DECLARE_ATTACKER');
  });

  it('Sleight of Hand (007) is optional on defeat: accepting returns character to hand, declining defeats normally without leaking hidden set card', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 811 });
    // 031 Cinder Fall is a Cunning character (3/3)
    const cinder = createBoardCharacterFromCard(state, '031', 'player1', 'player1', {
      tapped: false,
    });
    state = cinder.state;
    state = {
      ...state,
      turnNumber: 3,
      activePlayerId: 'player2',
      phase: 'MAIN',
      log: [],
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          hand: [],
          discardPile: [],
          board: [cinder.character],
          setRow: [
            {
              instanceId: 'set_sleight_1',
              cardId: '007',
              ownerId: 'player1',
              turnSet: 1,
              slotIndex: 0,
            },
          ],
        },
      },
    };

    // Deal lethal damage (3) to Cinder Fall
    const damaged = applyDamageToCharacter(state, cinder.character.instanceId, 3, {
      reason: 'Test Lethal Damage',
    });
    const promptedState = damaged.state;

    expect(promptedState.pendingInteraction?.kind).toBe('PREVENT_DEFEAT_CHOICE');
    expect(promptedState.pendingInteraction?.preventionKind).toBe('SLEIGHT_OF_HAND');
    expect(promptedState.pendingInteraction?.playerId).toBe('player1');
    expect(promptedState.pendingInteraction?.targetInstanceId).toBe(cinder.character.instanceId);
    // Character is still on board until the player decides
    expect(promptedState.players.player1.board).toHaveLength(1);

    // Opponent view must not leak Sleight of Hand identity
    const oppView = sanitizeGameStateForPlayer(promptedState, 'player2');
    expect(oppView.pendingInteraction?.sourceCardId).toBeUndefined();
    expect(oppView.pendingInteraction?.preventionKind).toBeUndefined();
    expect(oppView.pendingInteraction?.title).not.toContain('Sleight');

    // Branch A: Player accepts Sleight of Hand -> Cinder returns to hand, 007 discarded
    const accepted = applyAction(promptedState, {
      type: 'RESOLVE_INTERACTION',
      playerId: 'player1',
      accept: true,
    });
    expect(accepted.pendingInteraction).toBeNull();
    expect(accepted.players.player1.board).toHaveLength(0);
    expect(accepted.players.player1.hand).toContain('031');
    expect(accepted.players.player1.setRow).toHaveLength(0);
    expect(accepted.players.player1.discardPile).toContain('007');
    expect(accepted.players.player1.discardPile).not.toContain('031');

    // Branch B: Player declines Sleight of Hand -> 007 stays set, Cinder defeated, no Sleight log leak
    const declined = applyAction(promptedState, {
      type: 'RESOLVE_INTERACTION',
      playerId: 'player1',
      accept: false,
    });
    expect(declined.pendingInteraction).toBeNull();
    expect(declined.players.player1.board).toHaveLength(0);
    expect(declined.players.player1.hand).not.toContain('031');
    expect(declined.players.player1.setRow).toHaveLength(1);
    expect(declined.players.player1.setRow[0].cardId).toBe('007');
    expect(declined.players.player1.discardPile).toContain('031');
    expect(declined.players.player1.discardPile).not.toContain('007');
    expect(declined.log.some((entry) => entry.includes('Sleight of Hand'))).toBe(false);
  });

  it('Sleight of Hand (007) pauses and resumes combat damage cleanly for both accept and decline', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 812 });
    // Attacker: 040 Aoi Todo (3/3), Blocker: 031 Cinder Fall (Cunning 3/3)
    const attacker = createBoardCharacterFromCard(state, '040', 'player1', 'player1', {
      tapped: true,
    });
    state = attacker.state;
    const blocker = createBoardCharacterFromCard(state, '031', 'player2', 'player2', {
      tapped: false,
    });
    state = blocker.state;

    state = {
      ...state,
      turnNumber: 4,
      activePlayerId: 'player1',
      phase: 'COMBAT_DAMAGE',
      pendingAttack: [
        {
          attackerInstanceId: attacker.character.instanceId,
          blockerInstanceIds: [blocker.character.instanceId],
          wasBlocked: true,
        },
      ],
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          board: [attacker.character],
          discardPile: [],
        },
        player2: {
          ...state.players.player2,
          hand: [],
          board: [blocker.character],
          discardPile: [],
          setRow: [
            {
              instanceId: 'set_sleight_2',
              cardId: '007',
              ownerId: 'player2',
              turnSet: 2,
              slotIndex: 0,
            },
          ],
        },
      },
    };

    const combatPrompt = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    expect(combatPrompt.pendingInteraction?.kind).toBe('PREVENT_DEFEAT_CHOICE');
    expect(combatPrompt.pendingInteraction?.playerId).toBe('player2');
    expect(combatPrompt.pendingInteraction?.resumeStep).toBe('COMBAT_DAMAGE');
    expect(combatPrompt.phase).toBe('COMBAT_DAMAGE');

    // Accept returns Cinder Fall to hand and advances cleanly to END
    const afterAccept = applyAction(combatPrompt, {
      type: 'RESOLVE_INTERACTION',
      playerId: 'player2',
      accept: true,
    });
    expect(afterAccept.pendingInteraction).toBeNull();
    expect(afterAccept.phase).toBe('END');
    expect(afterAccept.players.player2.hand).toContain('031');
    expect(afterAccept.players.player2.discardPile).toContain('007');
    expect(afterAccept.players.player1.board).toHaveLength(0);

    // Decline defeats Cinder Fall, keeps 007 set, and advances cleanly to END
    const afterDecline = applyAction(combatPrompt, {
      type: 'RESOLVE_INTERACTION',
      playerId: 'player2',
      accept: false,
    });
    expect(afterDecline.pendingInteraction).toBeNull();
    expect(afterDecline.phase).toBe('END');
    expect(afterDecline.players.player2.discardPile).toContain('031');
    expect(afterDecline.players.player2.setRow).toHaveLength(1);
    expect(afterDecline.players.player1.board).toHaveLength(0);
  });

  it('detects card zone movements, Formify bursts, and cardMoveSpeed preference defaults cleanly', () => {
    expect(sanitizePreferences({}).cardMoveSpeed).toBe('normal');
    expect(sanitizePreferences({ cardMoveSpeed: 'off' }).cardMoveSpeed).toBe('off');
    expect(sanitizePreferences({ cardMoveSpeed: 'fast' }).cardMoveSpeed).toBe('fast');
    expect(sanitizePreferences({ cardMoveSpeed: 'invalid' }).cardMoveSpeed).toBe('normal');
    expect(sanitizePreferences({}).tutorRevealDurationMs).toBe(1800);
    expect(sanitizePreferences({ tutorRevealDurationMs: 1200 }).tutorRevealDurationMs).toBe(1200);
    expect(sanitizePreferences({ tutorRevealDurationMs: 4000 }).tutorRevealDurationMs).toBe(4000);
    expect(sanitizePreferences({ tutorRevealDurationMs: 999 }).tutorRevealDurationMs).toBe(1800);
    expect(sanitizePreferences({}).showEnhancedAnimations).toBe(true);
    expect(sanitizePreferences({ showEnhancedAnimations: false }).showEnhancedAnimations).toBe(false);
    expect(sanitizePreferences({ showEnhancedAnimations: 'yes' }).showEnhancedAnimations).toBe(true);
    expect(sanitizePreferences({ showEntryEffects: false }).showEnhancedAnimations).toBe(false);
    expect(sanitizePreferences({ showTargetingEffects: false }).showEnhancedAnimations).toBe(false);
    expect(
      sanitizePreferences({ showEntryEffects: true, showTargetingEffects: true })
        .showEnhancedAnimations
    ).toBe(true);

    // 1. Deck -> Hand draw (player face-up flip reveal; opponent stays face-down)
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 910 });
    state = { ...state, phase: 'DRAW', activePlayerId: 'player1' };
    const afterDraw = applyAction(state, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    const drawDiff = detectBattleTransitions(state, afterDraw, 'player1');
    expect(drawDiff.movements.some((m) => m.kind === 'draw' && m.fromAnchor === 'player1:deck' && m.toAnchor === 'player1:hand' && !m.faceDown)).toBe(true);

    const oppPerspectiveDiff = detectBattleTransitions(
      sanitizeGameStateForPlayer(state, 'player2'),
      sanitizeGameStateForPlayer(afterDraw, 'player2'),
      'player2'
    );
    expect(oppPerspectiveDiff.movements.some((m) => m.kind === 'draw' && m.faceDown && m.cardId === null)).toBe(true);

    // 2. Formify detection (hand -> board + Formify burst)
    let formBase = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 911 });
    // 049 Reiner Braun -> 054 The Armored Titan (Character Form)
    const reiner = createBoardCharacterFromCard(formBase, '049', 'player1', 'player1', {
      slotIndex: 1,
    });
    formBase = {
      ...reiner.state,
      players: {
        ...reiner.state.players,
        player1: {
          ...reiner.state.players.player1,
          hand: ['054'],
          board: [reiner.character],
        },
      },
    };
    const afterFormify = performFormify(formBase, 'player1', '054', reiner.character.instanceId, 'hand');
    const formDiff = detectBattleTransitions(formBase, afterFormify, 'player1');
    expect(formDiff.formifies).toHaveLength(1);
    expect(formDiff.formifies[0].formCardId).toBe('054');
    expect(formDiff.formifies[0].slotAnchor).toBe('player1:board:1');
    expect(formDiff.movements.some((m) => m.kind === 'formify_in' && m.fromAnchor === 'player1:hand' && m.toAnchor === 'player1:board:1')).toBe(true);

    // 3. Board -> Discard (defeat)
    const defeated = applyDamageToCharacter(formBase, reiner.character.instanceId, 10, {
      reason: 'Test defeat',
    }).state;
    const defeatDiff = detectBattleTransitions(formBase, defeated, 'player1');
    expect(defeatDiff.movements.some((m) => m.kind === 'defeat' && m.fromAnchor === 'player1:board:1' && m.toAnchor === 'player1:discard')).toBe(true);
  });

  it('hasAnyLegalBlocker detects when the defending player has no eligible blockers so block step can auto-skip', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 950 });
    const atk = createBoardCharacterFromCard(state, '067', 'player2', 'player2', {
      tapped: false,
    });
    state = {
      ...atk.state,
      activePlayerId: 'player2',
      phase: 'COMBAT_DECLARE_BLOCKERS',
      pendingAttack: [
        {
          attackerInstanceId: atk.character.instanceId,
          blockerInstanceIds: [],
          wasBlocked: false,
          damageResolved: false,
        },
      ],
      players: {
        ...atk.state.players,
        player1: { ...atk.state.players.player1, board: [] },
        player2: { ...atk.state.players.player2, board: [atk.character] },
      },
    };

    // Empty defender board -> cannot block
    expect(hasAnyLegalBlocker(state, 'player1')).toBe(false);

    // Only tapped/exhausted defender -> cannot block
    const tappedDef = createBoardCharacterFromCard(state, '064', 'player1', 'player1', {
      tapped: true,
    });
    const withTapped = {
      ...tappedDef.state,
      players: {
        ...tappedDef.state.players,
        player1: { ...tappedDef.state.players.player1, board: [tappedDef.character] },
      },
    };
    expect(hasAnyLegalBlocker(withTapped, 'player1')).toBe(false);

    // Tapped defender granted Body Guard exemption -> CAN block
    const withBodyGuard = {
      ...withTapped,
      players: {
        ...withTapped.players,
        player1: {
          ...withTapped.players.player1,
          board: [{ ...tappedDef.character, canBlockTappedOrExhaustedThisTurn: true }],
        },
      },
    };
    expect(hasAnyLegalBlocker(withBodyGuard, 'player1')).toBe(true);

    // Ready untapped defender -> CAN block
    const readyDef = createBoardCharacterFromCard(state, '064', 'player1', 'player1', {
      tapped: false,
    });
    const withReady = {
      ...readyDef.state,
      players: {
        ...readyDef.state.players,
        player1: { ...readyDef.state.players.player1, board: [readyDef.character] },
      },
    };
    expect(hasAnyLegalBlocker(withReady, 'player1')).toBe(true);
  });

  it('deterministically exports, validates, imports, and reconstructs full match replay timelines', () => {
    const setup = {
      player1Deck: PRESET_DECKS[0],
      player2Deck: PRESET_DECKS[1],
      player1Name: 'Tester',
      player2Name: 'CPU (Medium)',
      startingPlayerId: 'player1' as const,
      seed: 424242,
      turnTimerSeconds: 90,
    };

    let state = createGameState(setup.player1Deck, setup.player2Deck, {
      player1Name: setup.player1Name,
      player2Name: setup.player2Name,
      startingPlayerId: setup.startingPlayerId,
      seed: setup.seed,
      turnTimerSeconds: setup.turnTimerSeconds,
    });

    const recorded: ReplayRecordedAction[] = [];
    let guard = 0;
    while (!state.winnerId && guard < 120 && state.turnNumber <= 5) {
      const actor = state.pendingInteraction
        ? state.pendingInteraction.playerId
        : state.responseWindow
          ? state.responseWindow.priorityPlayerId
          : state.phase === 'COMBAT_DECLARE_BLOCKERS'
            ? state.activePlayerId === 'player1'
              ? 'player2'
              : 'player1'
            : state.activePlayerId;
      const action = chooseCpuAction(state, actor);
      expect(action).not.toBeNull();
      const next = applyAction(state, action!);
      if (next !== state) {
        recorded.push({ action: action!, elapsedMs: (guard + 1) * 350 });
        state = next;
      }
      guard++;
    }

    const replay = buildReplayFromSession({
      id: 'replay_test_1',
      mode: 'cpu',
      viewerPerspective: 'player1',
      setup,
      actions: recorded,
      finalState: state,
      durationSeconds: 45,
    });

    const json = serializeReplayJson(replay);
    const parsed = parseAndValidateReplay(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.replay.actions).toHaveLength(recorded.length);
      const timeline = buildReplayTimeline(parsed.replay);
      expect(timeline).toHaveLength(recorded.length + 1);
      expect(timeline[0].summary).toContain('Match started');
      const finalStep = timeline[timeline.length - 1];
      expect(finalStep.state.turnNumber).toBe(state.turnNumber);
      expect(finalStep.state.winnerId).toBe(state.winnerId);
      expect(finalStep.state.players.player1.coreHealth).toBe(state.players.player1.coreHealth);
      expect(finalStep.state.players.player2.coreHealth).toBe(state.players.player2.coreHealth);
      expect(finalStep.state.players.player1.board).toEqual(state.players.player1.board);
      expect(finalStep.state.players.player2.board).toEqual(state.players.player2.board);
    }

    // Rejects invalid JSON, wrong format, and malformed actions
    expect(parseAndValidateReplay('{broken json').ok).toBe(false);
    expect(parseAndValidateReplay(JSON.stringify({ format: 'other', version: 1 })).ok).toBe(false);
    expect(
      parseAndValidateReplay(
        JSON.stringify({
          ...replay,
          actions: [{ action: { type: 'NOT_A_REAL_ACTION', playerId: 'player1' }, elapsedMs: 10 }],
        })
      ).ok
    ).toBe(false);
  });

  it('computes sorted deck grid metrics, brief stats, and energy curve for image export', () => {
    const sampleDeck = PRESET_DECKS[0];
    const metrics = computeDeckExportMetrics(sampleDeck);
    expect(metrics.validation.isValid).toBe(true);
    expect(metrics.validation.totalCards).toBe(30);
    expect(metrics.leader?.id).toBe(sampleDeck.leaderId);
    expect(metrics.sortedItems.length).toBeGreaterThan(0);
    expect(metrics.sortedItems[0].isLeader).toBe(true);
    expect(metrics.averageCost).not.toBeNull();
    const bucketSum = metrics.costBuckets.reduce((sum, b) => sum + b.count, 0);
    expect(bucketSum).toBe(30);
    const seriesSum = metrics.seriesBreakdown.reduce((sum, s) => sum + s.count, 0);
    expect(seriesSum).toBe(30);
  });

  it('categorizes buildable cards across deckbuilder ability filter categories accurately', () => {
    const counts = countCardsByAbility(BUILDABLE_CARDS);
    for (const meta of CARD_ABILITY_FILTERS) {
      expect(counts[meta.id]).toBeGreaterThan(0);
    }

    const expectCardMatches = (cardId: string, category: (typeof CARD_ABILITY_FILTERS)[number]['id']) => {
      const card = getCardById(cardId);
      expect(card).toBeDefined();
      expect(cardMatchesAbilityFilter(card!, category)).toBe(true);
    };

    expectCardMatches('010', 'direct_core_damage');
    expectCardMatches('039', 'direct_core_damage');
    expectCardMatches('013', 'stat_buff');
    expectCardMatches('036', 'stat_buff');
    expectCardMatches('034', 'stat_debuff');
    expectCardMatches('034', 'removal');
    expectCardMatches('011', 'deck_search');
    expectCardMatches('038', 'deck_search');
    expectCardMatches('071', 'deck_search');
    expectCardMatches('009', 'draw');
    expectCardMatches('014', 'draw');
    expectCardMatches('014', 'milling');
    expectCardMatches('031', 'milling');
    expectCardMatches('074', 'discard_recovery');
    expectCardMatches('005', 'discard_recovery');
    expectCardMatches('017', 'discard_recovery');
    expectCardMatches('002', 'discard_recovery');
    expectCardMatches('032', 'damage_prevention');
    expectCardMatches('064', 'damage_prevention');
    expectCardMatches('035', 'damage_prevention');
    expectCardMatches('069', 'damage_prevention');
    expectCardMatches('085', 'damage_prevention');
    expectCardMatches('026', 'removal');
    expectCardMatches('047', 'removal');
    expectCardMatches('027', 'removal');
    expectCardMatches('027', 'bounce');
    expectCardMatches('083', 'bounce');
    expectCardMatches('015', 'hand_disruption');
    expectCardMatches('025', 'hand_disruption');
    expectCardMatches('020', 'counters');
    expectCardMatches('073', 'counters');
    expectCardMatches('001', 'formify');
    expectCardMatches('004', 'formify');
    expectCardMatches('045', 'formify');
    expectCardMatches('070', 'formify');
    expectCardMatches('087', 'formify');
  });

  it('tracks Base Set catalog count (88 buildable cards) and enforces 5/5/3/2 foil caps through backup serialization', () => {
    expect(BUILDABLE_CARDS).toHaveLength(88);
    expect(FOIL_QUOTAS).toEqual({
      silver: 5,
      holographic: 5,
      prismatic: 3,
      radiant: 2,
    });

    // Overflowing every foil tier must clamp cleanly to exact 5/5/3/2 limits and drop invalid foil types
    const oversizedFoils = sanitizeFoilCards({
      '001': 'silver',
      '002': 'silver',
      '003': 'silver',
      '004': 'silver',
      '005': 'silver',
      '006': 'silver',
      '010': 'holographic',
      '011': 'holographic',
      '012': 'holographic',
      '013': 'holographic',
      '014': 'holographic',
      '015': 'holographic',
      '020': 'prismatic',
      '021': 'prismatic',
      '022': 'prismatic',
      '023': 'prismatic',
      '044': 'radiant',
      '056': 'radiant',
      '067': 'radiant',
      '077': 'mythic-invalid',
    });

    expect(countFoilUsage(oversizedFoils)).toEqual({
      silver: 5,
      holographic: 5,
      prismatic: 3,
      radiant: 2,
    });
    expect(oversizedFoils['077']).toBeUndefined();

    // Round-trip both altArtCards and foilCards via playerdata backup export/import
    const prefsWithCustomizations = {
      ...DEFAULT_USER_PREFERENCES,
      altArtCards: { '002': true, '044': true, '077': true },
      foilCards: {
        '001': 'silver' as const,
        '005': 'holographic' as const,
        '022': 'prismatic' as const,
        '044': 'radiant' as const,
      },
    };
    const serialized = serializeAllAppData(prefsWithCustomizations, [], createEmptyStats());
    const parsed = parseAndValidateBackup(serialized);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.preferences.altArtCards).toEqual({
        '002': true,
        '044': true,
        '077': true,
      });
      expect(parsed.data.preferences.foilCards).toEqual({
        '001': 'silver',
        '005': 'holographic',
        '022': 'prismatic',
        '044': 'radiant',
      });
    }
  });

  it('enforces win unlock thresholds of 1/3/10/25 for Silver, Holographic, Prismatic, and Radiant foils', () => {
    expect(FOIL_UNLOCK_WINS).toEqual({
      silver: 1,
      holographic: 3,
      prismatic: 10,
      radiant: 25,
    });

    expect(isFoilTierUnlocked('silver', 0)).toBe(false);
    expect(isFoilTierUnlocked('silver', 1)).toBe(true);

    expect(isFoilTierUnlocked('holographic', 2)).toBe(false);
    expect(isFoilTierUnlocked('holographic', 3)).toBe(true);

    expect(isFoilTierUnlocked('prismatic', 9)).toBe(false);
    expect(isFoilTierUnlocked('prismatic', 10)).toBe(true);

    expect(isFoilTierUnlocked('radiant', 24)).toBe(false);
    expect(isFoilTierUnlocked('radiant', 25)).toBe(true);
  });

  it('sanitizes owner CardCosmeticsSnapshot without viewer win gating and round-trips playerCosmetics in replays', () => {
    const sanitized = sanitizeCardCosmeticsSnapshot({
      altArtCards: { '002': true, '044': false, '077': 'yes' },
      foilCards: {
        '001': 'radiant',
        '002': 'radiant',
        '003': 'radiant',
        '010': 'prismatic',
        '099': 'bogus',
      },
    });
    expect(sanitized.altArtCards).toEqual({ '002': true });
    expect(sanitized.foilCards).toEqual({
      '001': 'radiant',
      '002': 'radiant',
      '010': 'prismatic',
    });
    expect(sanitizeCardCosmeticsSnapshot(null)).toEqual(EMPTY_CARD_COSMETICS);

    const p1Deck = PRESET_DECKS[0];
    const p2Deck = PRESET_DECKS[1];
    const p1Cosmetics = sanitizeCardCosmeticsSnapshot({
      altArtCards: { '002': true },
      foilCards: { '001': 'silver' },
    });
    const p2Cosmetics = sanitizeCardCosmeticsSnapshot({
      altArtCards: { '044': true },
      foilCards: { '044': 'radiant', '056': 'holographic' },
    });
    const baseState = createGameState(p1Deck, p2Deck, { seed: 4242 });
    const replayWithCosmetics = buildReplayFromSession({
      id: 'rep_cosmetics_test',
      mode: 'online',
      viewerPerspective: 'player1',
      setup: {
        player1Deck: p1Deck,
        player2Deck: p2Deck,
        player1Name: 'Host',
        player2Name: 'Guest',
        startingPlayerId: 'player1',
        seed: 4242,
        turnTimerSeconds: 90,
        playerCosmetics: {
          player1: p1Cosmetics,
          player2: p2Cosmetics,
        },
      },
      actions: [],
      finalState: baseState,
      durationSeconds: 15,
    });

    const parsedWith = parseAndValidateReplay(serializeReplayJson(replayWithCosmetics));
    expect(parsedWith.ok).toBe(true);
    if (parsedWith.ok) {
      expect(parsedWith.replay.setup.playerCosmetics).toEqual({
        player1: p1Cosmetics,
        player2: p2Cosmetics,
      });
    }

    // Backward compatibility: older replays without setup.playerCosmetics still parse cleanly
    const legacyReplay = {
      ...replayWithCosmetics,
      setup: {
        ...replayWithCosmetics.setup,
        playerCosmetics: undefined,
      },
    };
    const parsedLegacy = parseAndValidateReplay(JSON.stringify(legacyReplay));
    expect(parsedLegacy.ok).toBe(true);
    if (parsedLegacy.ok) {
      expect(parsedLegacy.replay.setup.playerCosmetics).toBeUndefined();
    }
  });

  it('lets a 5-Defense defender block two 2-Power attackers simultaneously and survive with 1 Defense', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 707 });
    // P1 attacks with Chloe Price (015: 2/2) and Misa Amane (024: 2/2)
    const atk1 = createBoardCharacterFromCard(state, '015', 'player1', 'player1');
    state = atk1.state;
    const atk2 = createBoardCharacterFromCard(state, '024', 'player1', 'player1');
    state = atk2.state;
    // P2 defends with Blue Marvel (065: 2/5)
    const blk = createBoardCharacterFromCard(state, '065', 'player2', 'player2');
    state = blk.state;

    state = {
      ...state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'COMBAT_DECLARE_ATTACKERS',
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          board: [atk1.character, atk2.character],
          hand: [],
          setRow: [],
          discardPile: [],
        },
        player2: {
          ...state.players.player2,
          board: [blk.character],
          hand: [],
          setRow: [],
          discardPile: [],
        },
      },
    };

    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk1.character.instanceId,
    });
    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk2.character.instanceId,
    });
    state = applyAction(state, { type: 'CONFIRM_ATTACKERS', playerId: 'player1' });
    expect(state.phase).toBe('COMBAT_DECLARE_BLOCKERS');

    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk1.character.instanceId,
      blockerInstanceId: blk.character.instanceId,
    });
    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk2.character.instanceId,
      blockerInstanceId: blk.character.instanceId,
    });

    expect(state.pendingAttack[0].blockerInstanceIds).toEqual([blk.character.instanceId]);
    expect(state.pendingAttack[1].blockerInstanceIds).toEqual([blk.character.instanceId]);

    state = applyAction(state, { type: 'CONFIRM_BLOCKERS', playerId: 'player2' });

    // Blue Marvel (2/5) soaked both 2-Power hits (4 total dmg), survives with 1 Defense,
    // defeats both 2/2 attackers, and P2 takes 0 Core Health damage.
    const survivingBlk = state.players.player2.board.find(
      (c) => c.instanceId === blk.character.instanceId
    );
    expect(survivingBlk).toBeDefined();
    expect(getRemainingDefense(state, survivingBlk!)).toBe(1);
    expect(state.players.player1.board).toHaveLength(0);
    expect(state.players.player2.coreHealth).toBe(STARTING_CORE_HEALTH);
  });

  it('leaves later attackers unblocked when a shared multi-blocker is defeated by an earlier attacker', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 808 });
    // P1 attacks with Apocalypse (067: 5/4) and Erica Slaughter (056: 2/3)
    const atk1 = createBoardCharacterFromCard(state, '067', 'player1', 'player1');
    state = atk1.state;
    const atk2 = createBoardCharacterFromCard(state, '056', 'player1', 'player1');
    state = atk2.state;
    // P2 defends with Blue Marvel (065: 2/5, deals Defense 5) blocking BOTH
    const blk = createBoardCharacterFromCard(state, '065', 'player2', 'player2');
    state = blk.state;

    state = {
      ...state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'COMBAT_DECLARE_ATTACKERS',
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          board: [atk1.character, atk2.character],
          hand: [],
          setRow: [],
          discardPile: [],
        },
        player2: {
          ...state.players.player2,
          board: [blk.character],
          hand: [],
          setRow: [],
          discardPile: [],
        },
      },
    };

    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk1.character.instanceId,
    });
    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk2.character.instanceId,
    });
    state = applyAction(state, { type: 'CONFIRM_ATTACKERS', playerId: 'player1' });
    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk1.character.instanceId,
      blockerInstanceId: blk.character.instanceId,
    });
    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk2.character.instanceId,
      blockerInstanceId: blk.character.instanceId,
    });

    state = applyAction(state, { type: 'CONFIRM_BLOCKERS', playerId: 'player2' });

    // Pair 1 (5/4 vs 2/5) trades: both are defeated.
    // Because the shared blocker is now defeated, Pair 2 (2/3) goes through unblocked and deals 2 Core damage.
    expect(state.players.player2.board).toHaveLength(0);
    expect(state.players.player1.board.some((c) => c.instanceId === atk1.character.instanceId)).toBe(false);
    expect(state.players.player1.board.some((c) => c.instanceId === atk2.character.instanceId)).toBe(true);
    expect(state.players.player2.coreHealth).toBe(STARTING_CORE_HEALTH - 2);
  });

  it('handles 4/4 and 3/3 attackers vs a 0/4 multi-blocker: 0/4 is defeated by 4/4 and 3/3 hits Core unblocked', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 818 });
    // P1 attacks with Toji (042: 4/4) and Cinder Fall (031: 3/3)
    const atk1 = createBoardCharacterFromCard(state, '042', 'player1', 'player1');
    state = atk1.state;
    const atk2 = createBoardCharacterFromCard(state, '031', 'player1', 'player1');
    state = atk2.state;
    // P2 defends with a vanilla 0/4 blocker (Kyrie 084: 0/2 with +2 Defense) blocking BOTH in order
    const blk = createBoardCharacterFromCard(state, '084', 'player2', 'player2');
    state = blk.state;

    state = {
      ...state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'COMBAT_DECLARE_ATTACKERS',
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          board: [atk1.character, atk2.character],
          hand: [],
          setRow: [],
          discardPile: [],
        },
        player2: {
          ...state.players.player2,
          board: [{ ...blk.character, tempDefenseMod: 2 }],
          hand: [],
          setRow: [],
          discardPile: [],
        },
      },
    };

    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk1.character.instanceId,
    });
    state = applyAction(state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk2.character.instanceId,
    });
    state = applyAction(state, { type: 'CONFIRM_ATTACKERS', playerId: 'player1' });
    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk1.character.instanceId,
      blockerInstanceId: blk.character.instanceId,
    });
    state = applyAction(state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk2.character.instanceId,
      blockerInstanceId: blk.character.instanceId,
    });

    state = applyAction(state, { type: 'CONFIRM_BLOCKERS', playerId: 'player2' });

    expect(state.players.player2.board).toHaveLength(0);
    expect(state.players.player1.board).toHaveLength(2);
    expect(state.players.player2.coreHealth).toBe(STARTING_CORE_HEALTH - 3);
  });

  it('queues Undyne search once when one Undyne blocks multiple attackers and CPU uses multi-blocking cleanly', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 909 });
    const atk1 = createBoardCharacterFromCard(state, '015', 'player1', 'player1');
    state = atk1.state;
    const atk2 = createBoardCharacterFromCard(state, '024', 'player1', 'player1');
    state = atk2.state;
    // P2 has Undyne (076: 4/3) and Blue Marvel (065: 2/5)
    const undyne = createBoardCharacterFromCard(state, '076', 'player2', 'player2');
    state = undyne.state;
    const blueMarvel = createBoardCharacterFromCard(state, '065', 'player2', 'player2');
    state = blueMarvel.state;

    // Part A: Undyne blocks both 2/2 attackers -> queues exactly 1 Undyne search
    let undyneState: GameState = {
      ...state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'COMBAT_DECLARE_ATTACKERS',
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          board: [atk1.character, atk2.character],
          hand: [],
          setRow: [],
          discardPile: [],
        },
        player2: {
          ...state.players.player2,
          board: [undyne.character],
          hand: [],
          setRow: [],
          discardPile: [],
        },
      },
    };
    undyneState = applyAction(undyneState, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk1.character.instanceId,
    });
    undyneState = applyAction(undyneState, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk2.character.instanceId,
    });
    undyneState = applyAction(undyneState, { type: 'CONFIRM_ATTACKERS', playerId: 'player1' });
    undyneState = applyAction(undyneState, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk1.character.instanceId,
      blockerInstanceId: undyne.character.instanceId,
    });
    undyneState = applyAction(undyneState, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk2.character.instanceId,
      blockerInstanceId: undyne.character.instanceId,
    });
    undyneState = applyAction(undyneState, { type: 'CONFIRM_BLOCKERS', playerId: 'player2' });
    expect(undyneState.players.player2.pendingUndyneSearchCount).toBe(1);

    // Part B: Medium/Hard CPU with only 2/5 Blue Marvel vs two 2/2 attackers multi-blocks both
    let cpuState: GameState = {
      ...state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'COMBAT_DECLARE_ATTACKERS',
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          board: [atk1.character, atk2.character],
          hand: [],
          setRow: [],
          discardPile: [],
        },
        player2: {
          ...state.players.player2,
          board: [blueMarvel.character],
          hand: [],
          setRow: [],
          discardPile: [],
        },
      },
    };
    cpuState = applyAction(cpuState, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk1.character.instanceId,
    });
    cpuState = applyAction(cpuState, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: atk2.character.instanceId,
    });
    cpuState = applyAction(cpuState, { type: 'CONFIRM_ATTACKERS', playerId: 'player1' });

    const firstBlock = chooseCpuAction(cpuState, 'player2', 'hard');
    expect(firstBlock?.type).toBe('DECLARE_BLOCKER');
    cpuState = applyAction(cpuState, firstBlock!);

    const secondBlock = chooseCpuAction(cpuState, 'player2', 'hard');
    expect(secondBlock).toEqual({
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk2.character.instanceId,
      blockerInstanceId: blueMarvel.character.instanceId,
    });
    cpuState = applyAction(cpuState, secondBlock!);

    const confirm = chooseCpuAction(cpuState, 'player2', 'hard');
    expect(confirm?.type).toBe('CONFIRM_BLOCKERS');
    cpuState = applyAction(cpuState, confirm!);

    const survivingCpuBm = cpuState.players.player2.board.find(
      (c) => c.instanceId === blueMarvel.character.instanceId
    );
    expect(survivingCpuBm).toBeDefined();
    expect(getRemainingDefense(cpuState, survivingCpuBm!)).toBe(1);
    expect(cpuState.players.player2.coreHealth).toBe(STARTING_CORE_HEALTH);
  });

  it('Enchain (045) only works on Yuji Itadori (039) and rejects other Core Characters', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 450 });
    const yuji = createBoardCharacterFromCard(state, '039', 'player1', 'player1', { slotIndex: 0 });
    const other = createBoardCharacterFromCard(yuji.state, '040', 'player1', 'player1', { slotIndex: 1 });
    state = {
      ...other.state,
      turnNumber: 3,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...other.state.players,
        player1: {
          ...other.state.players.player1,
          coreEnergy: 5,
          hand: ['045', '044'],
          board: [other.character],
        },
      },
    };

    // Rejected when targeting non-Yuji Core Character (Aoi Todo)
    const afterInvalid = applyAction(state, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '045',
      targetIds: ['044', other.character.instanceId],
    });
    expect(afterInvalid).toBe(state);
    expect(chooseCpuAction(state, 'player1', 'hard')?.type).not.toBe('PLAY_ACTION_CARD');

    // Also add Yuji Itadori onto the board
    state = {
      ...state,
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          board: [yuji.character, other.character],
        },
      },
    };

    // Still rejected on Aoi Todo even with Yuji in play
    const stillInvalid = applyAction(state, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '045',
      targetIds: ['044', other.character.instanceId],
    });
    expect(stillInvalid).toBe(state);

    // Succeeds on Yuji Itadori and reverts at end of turn
    const afterValid = applyAction(state, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '045',
      targetIds: ['044', yuji.character.instanceId],
    });
    const sukuna = afterValid.players.player1.board.find((c) => c.cardId === '044');
    expect(sukuna).toBeDefined();
    expect(sukuna?.enchainRevertAtEndOfTurn).toBe(true);
    expect(afterValid.players.player1.board.find((c) => c.cardId === '040')).toBeDefined();

    // CPU picks Yuji specifically
    const cpuPlay = chooseCpuAction(state, 'player1', 'hard');
    expect(cpuPlay).toEqual({
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '045',
      targetIds: ['044', yuji.character.instanceId],
    });
  });

  it('Trigger (087) only formifies Dante (Sin Devil Trigger) onto Dante and Vergil (Devil Trigger) onto Vergil', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 870 });
    const dante = createBoardCharacterFromCard(state, '081', 'player1', 'player1', { slotIndex: 0 });
    const vergil = createBoardCharacterFromCard(dante.state, '083', 'player1', 'player1', { slotIndex: 1 });
    const nero = createBoardCharacterFromCard(vergil.state, '082', 'player1', 'player1', { slotIndex: 2 });

    // Only Nero on board: neither 085 nor 086 is valid
    state = {
      ...nero.state,
      turnNumber: 4,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...nero.state.players,
        player1: {
          ...nero.state.players.player1,
          coreEnergy: 8,
          hand: ['087', '085', '086'],
          board: [nero.character],
        },
      },
    };
    expect(
      applyAction(state, {
        type: 'PLAY_ACTION_CARD',
        playerId: 'player1',
        cardId: '087',
        targetIds: ['085', nero.character.instanceId],
      })
    ).toBe(state);
    expect(
      applyAction(state, {
        type: 'PLAY_ACTION_CARD',
        playerId: 'player1',
        cardId: '087',
        targetIds: ['086', nero.character.instanceId],
      })
    ).toBe(state);
    expect(chooseCpuAction(state, 'player1', 'hard')?.type).not.toBe('PLAY_ACTION_CARD');

    // Dante and Vergil on board: cross-formifying is rejected
    state = {
      ...state,
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          board: [dante.character, vergil.character],
        },
      },
    };
    expect(
      applyAction(state, {
        type: 'PLAY_ACTION_CARD',
        playerId: 'player1',
        cardId: '087',
        targetIds: ['085', vergil.character.instanceId],
      })
    ).toBe(state);
    expect(
      applyAction(state, {
        type: 'PLAY_ACTION_CARD',
        playerId: 'player1',
        cardId: '087',
        targetIds: ['086', dante.character.instanceId],
      })
    ).toBe(state);

    // Valid: 085 onto Dante
    const afterDanteForm = applyAction(state, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '087',
      targetIds: ['085', dante.character.instanceId],
    });
    expect(afterDanteForm.players.player1.board.find((c) => c.cardId === '085')).toBeDefined();
    expect(afterDanteForm.players.player1.board.find((c) => c.cardId === '083')).toBeDefined();

    // Valid: 086 onto Vergil
    const afterVergilForm = applyAction(state, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '087',
      targetIds: ['086', vergil.character.instanceId],
    });
    expect(afterVergilForm.players.player1.board.find((c) => c.cardId === '086')).toBeDefined();
    expect(afterVergilForm.players.player1.board.find((c) => c.cardId === '081')).toBeDefined();

    // CPU pairs each form strictly with its matching Core Character
    const cpuOnlyVergil = {
      ...state,
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          board: [vergil.character, nero.character],
        },
      },
    };
    expect(chooseCpuAction(cpuOnlyVergil, 'player1', 'hard')).toEqual({
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '087',
      targetIds: ['086', vergil.character.instanceId],
    });

    const cpuOnlyDante = {
      ...state,
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          board: [dante.character, nero.character],
        },
      },
    };
    expect(chooseCpuAction(cpuOnlyDante, 'player1', 'hard')).toEqual({
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '087',
      targetIds: ['085', dante.character.instanceId],
    });
  });

  it('CPU skips 0-power targets for Nero (082) and already-negated targets for Hana Kurusu (041)', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 4182 });
    const nero = createBoardCharacterFromCard(state, '082', 'player1', 'player1', { slotIndex: 0 });
    const zeroPow = createBoardCharacterFromCard(nero.state, '084', 'player2', 'player2', { slotIndex: 0 }); // Kyrie (0 power)
    const highPow = createBoardCharacterFromCard(zeroPow.state, '081', 'player2', 'player2', { slotIndex: 1 }); // Dante (2 power)

    // Only 0-power opponent: CPU must NOT use Nero's Devil Bringer
    state = {
      ...highPow.state,
      turnNumber: 3,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...highPow.state.players,
        player1: {
          ...highPow.state.players.player1,
          coreEnergy: 0,
          hand: [],
          board: [nero.character],
        },
        player2: {
          ...highPow.state.players.player2,
          board: [zeroPow.character],
        },
      },
    };
    expect(chooseCpuAction(state, 'player1', 'hard')?.type).not.toBe('ACTIVATE_ABILITY');
    expect(chooseCpuAction(state, 'player1', 'medium')?.type).not.toBe('ACTIVATE_ABILITY');

    // Add stronger opponent: CPU picks the highest-power target
    const withHighPow = {
      ...state,
      players: {
        ...state.players,
        player2: {
          ...state.players.player2,
          board: [zeroPow.character, highPow.character],
        },
      },
    };
    expect(chooseCpuAction(withHighPow, 'player1', 'hard')).toEqual({
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: nero.character.instanceId,
      abilityId: '082_devil_bringer',
      targetIds: [highPow.character.instanceId],
    });

    // Hana Kurusu: skips character already negated by Hana
    const hana = createBoardCharacterFromCard(withHighPow, '041', 'player1', 'player1', { slotIndex: 0 });
    const negatedOpp = {
      ...highPow.character,
      abilitiesNegatedByInstanceId: hana.character.instanceId,
    };
    const hanaOnlyNegated = {
      ...hana.state,
      turnNumber: 3,
      activePlayerId: 'player1' as const,
      phase: 'MAIN' as const,
      players: {
        ...hana.state.players,
        player1: {
          ...hana.state.players.player1,
          coreEnergy: 0,
          hand: [],
          board: [hana.character],
        },
        player2: {
          ...hana.state.players.player2,
          board: [negatedOpp],
        },
      },
    };
    expect(chooseCpuAction(hanaOnlyNegated, 'player1', 'hard')?.type).not.toBe('ACTIVATE_ABILITY');
    expect(chooseCpuAction(hanaOnlyNegated, 'player1', 'medium')?.type).not.toBe('ACTIVATE_ABILITY');

    // With a fresh second opponent, Hana targets the un-negated opponent
    const hanaWithFreshOpp = {
      ...hanaOnlyNegated,
      players: {
        ...hanaOnlyNegated.players,
        player2: {
          ...hanaOnlyNegated.players.player2,
          board: [negatedOpp, zeroPow.character],
        },
      },
    };
    expect(chooseCpuAction(hanaWithFreshOpp, 'player1', 'hard')).toEqual({
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: hana.character.instanceId,
      abilityId: '041_technique_extinguishment',
      targetIds: [zeroPow.character.instanceId],
    });
  });

  it('allows set face-down Action cards (including Formify) to be played when legal, even on the turn set', () => {
    let state = createGameState(PRESET_DECKS[3], PRESET_DECKS[0], { seed: 919 });
    const dante = createBoardCharacterFromCard(state, '081', 'player1', 'player1', { slotIndex: 0 });
    state = {
      ...dante.state,
      turnNumber: 4,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...dante.state.players,
        player1: {
          ...dante.state.players.player1,
          coreEnergy: 6,
          board: [dante.character],
          hand: ['001', '085'],
          // Occupy 1 other set slot so setting Formify fills the set row to capacity
          setRow: [
            { instanceId: 'set_r1', slotIndex: 1, cardId: '006', ownerId: 'player1', turnSet: 4 },
          ],
          discardPile: [],
        },
        player2: {
          ...dante.state.players.player2,
          board: [],
          hand: [],
          setRow: [],
          discardPile: [],
        },
      },
    };

    // Set Formify (001) face-down into slot 0 (now full set row)
    state = applyAction(state, {
      type: 'SET_CARD',
      playerId: 'player1',
      cardId: '001',
      slotIndex: 0,
    });
    const setFormify = state.players.player1.setRow.find((s) => s.cardId === '001');
    const setReaction = state.players.player1.setRow.find((s) => s.cardId === '006');
    expect(setFormify).toBeDefined();
    expect(setReaction).toBeDefined();

    // Same-turn Reaction card is still NOT activatable; same-turn legal Formify IS playable
    expect(isSetCardActivatable(state, 'player1', setReaction!)).toBe(false);
    expect(isSetCardActivatable(state, 'player1', setFormify!)).toBe(true);

    // During Combat, Formify remains playable anytime on your turn, while Combat Ready (036) waits for MAIN
    const setAction = {
      instanceId: 'set_a1',
      slotIndex: 1,
      cardId: '036',
      ownerId: 'player1' as const,
      turnSet: 4,
    };
    const withActionState: GameState = {
      ...state,
      players: {
        ...state.players,
        player1: {
          ...state.players.player1,
          setRow: [setFormify!, setAction],
        },
      },
    };
    expect(isSetCardActivatable(withActionState, 'player1', setAction)).toBe(true);
    const combatState: GameState = { ...withActionState, phase: 'COMBAT_DECLARE_ATTACKERS' };
    expect(isSetCardActivatable(combatState, 'player1', setFormify!)).toBe(true);
    expect(isSetCardActivatable(combatState, 'player1', setAction)).toBe(false);

    // Flip and play set Formify even with full set row
    const afterFormify = applyAction(combatState, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '001',
      setInstanceId: setFormify!.instanceId,
      targetIds: ['085', dante.character.instanceId],
    });
    expect(
      afterFormify.players.player1.setRow.some((s) => s.instanceId === setFormify!.instanceId)
    ).toBe(false);
    expect(afterFormify.players.player1.board[0].cardId).toBe('085');
    expect(afterFormify.players.player1.discardPile).toContain('001');
  });

  it('Hard CPU deploys Core Characters before Dust Shopping (038) and never searches Dust Shopping into itself', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 942 });
    const oppThreat = createBoardCharacterFromCard(state, '067', 'player2', 'player2', { slotIndex: 0 });
    state = {
      ...oppThreat.state,
      turnNumber: 3,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...oppThreat.state.players,
        player1: {
          ...oppThreat.state.players.player1,
          coreEnergy: 3,
          board: [],
          hand: ['038', '031'],
          deck: ['038', '029'],
          setRow: [],
          discardPile: [],
        },
        player2: {
          ...oppThreat.state.players.player2,
          board: [oppThreat.character],
        },
      },
    };

    // With 3 Energy and an empty board under pressure, Hard CPU plays the Core Character (031) before Dust Shopping (038)
    expect(chooseCpuAction(state, 'player1', 'hard')).toEqual({
      type: 'PLAY_CORE_CHARACTER',
      playerId: 'player1',
      cardId: '031',
    });

    // When resolving Dust Shopping's SEARCH_DECK, Hard CPU never chooses another Dust Shopping (038) if another card exists
    const searchState: GameState = {
      ...state,
      pendingInteraction: {
        id: 'inter_dust',
        kind: 'SEARCH_DECK',
        playerId: 'player1',
        sourceCardId: '038',
        title: 'Dust Shopping',
        description: 'Add a RWBY series card from your deck to your hand.',
        candidateIds: ['038', '029'],
        minSelect: 1,
        maxSelect: 1,
      },
    };
    expect(chooseCpuAction(searchState, 'player1', 'hard')).toEqual({
      type: 'RESOLVE_INTERACTION',
      playerId: 'player1',
      selectedIds: ['029'],
    });
  });

  it('Hard CPU prioritizes Core Characters and saving energy over The Courageous and Anguished (055) under pressure', () => {
    let base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 943 });
    const oppThreat = createBoardCharacterFromCard(base, '067', 'player2', 'player2', { slotIndex: 0 });
    base = {
      ...oppThreat.state,
      turnNumber: 3,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...oppThreat.state.players,
        player1: {
          ...oppThreat.state.players.player1,
          coreEnergy: 3,
          board: [],
          hand: ['055', '052'], // 055 (cost 1) and Levi (cost 3)
          setRow: [],
          discardPile: ['050'], // Erwin (cost 3)
        },
        player2: {
          ...oppThreat.state.players.player2,
          board: [oppThreat.character],
        },
      },
    };

    // 1. Affordable Core Character (052 Levi) is played before 055
    expect(chooseCpuAction(base, 'player1', 'hard')).toEqual({
      type: 'PLAY_CORE_CHARACTER',
      playerId: 'player1',
      cardId: '052',
    });

    // 2. Under pressure with 2 Energy and Levi (cost 3) in hand, skip 055 if only expensive Erwin (cost 3) is in discard
    const savingState: GameState = {
      ...base,
      players: {
        ...base.players,
        player1: {
          ...base.players.player1,
          coreEnergy: 2,
          hand: ['055', '052'],
          discardPile: ['050', '053'], // Erwin (cost 3), Attack Titan Form (cost 4, no base)
        },
      },
    };
    expect(chooseCpuAction(savingState, 'player1', 'hard')).toEqual({
      type: 'ADVANCE_PHASE',
      playerId: 'player1',
    });

    // 3. Under pressure with 2 Energy, if Jean (cost 1) is in discard, recover Jean so CPU can deploy a blocker this turn
    const deployableState: GameState = {
      ...savingState,
      players: {
        ...savingState.players,
        player1: {
          ...savingState.players.player1,
          discardPile: ['050', '053', '051'],
        },
      },
    };
    expect(chooseCpuAction(deployableState, 'player1', 'hard')).toEqual({
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '055',
      targetIds: ['051'],
    });
  });

  it('tracks sourceInstanceId through multi-step Tap/Snap interactions without logging Thinking text', () => {
    const initial = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 944 });
    const base: GameState = {
      ...initial,
      turnNumber: 3,
      activePlayerId: 'player1',
      phase: 'MAIN',
    };

    // 031 Cinder Fall resolves immediately (no pendingInteraction)
    const cinder = createBoardCharacterFromCard(base, '031', 'player1', 'player1');
    const cinderState: GameState = {
      ...cinder.state,
      players: {
        ...cinder.state.players,
        player1: { ...cinder.state.players.player1, board: [cinder.character], coreEnergy: 4 },
        player2: { ...cinder.state.players.player2, deck: ['014', '015'] },
      },
    };
    const afterCinder = applyAction(cinderState, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: cinder.character.instanceId,
      abilityId: '031_scorch',
    });
    expect(afterCinder.pendingInteraction).toBeNull();
    expect(afterCinder.players.player2.discardPile).toContain('014');

    // 016 Frank Bowers keeps sourceInstanceId across both discard and deck-search steps
    const frank1 = createBoardCharacterFromCard(base, '016', 'player1', 'player1');
    const frank2 = createBoardCharacterFromCard(frank1.state, '016', 'player1', 'player1');
    const frankState: GameState = {
      ...frank2.state,
      players: {
        ...frank2.state.players,
        player1: {
          ...frank2.state.players.player1,
          board: [frank1.character, frank2.character],
          hand: ['038'],
          deck: ['020'], // Life is Strange Reaction
          coreEnergy: 4,
        },
      },
    };
    const afterFrankStep1 = applyAction(frankState, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: frank2.character.instanceId,
      abilityId: '016_good_man',
    });
    expect(afterFrankStep1.pendingInteraction?.kind).toBe('DISCARD_HAND_CARD_THEN_SEARCH');
    expect(afterFrankStep1.pendingInteraction?.sourceInstanceId).toBe(frank2.character.instanceId);
    expect(afterFrankStep1.log.some((entry) => entry.toLowerCase().includes('thinking'))).toBe(false);

    const afterFrankStep2 = applyAction(afterFrankStep1, {
      type: 'RESOLVE_INTERACTION',
      playerId: 'player1',
      selectedIds: ['038'],
    });
    expect(afterFrankStep2.pendingInteraction?.kind).toBe('SEARCH_DECK');
    expect(afterFrankStep2.pendingInteraction?.sourceInstanceId).toBe(frank2.character.instanceId);

    // 025 Light Yagami & Ryuk tracks sourceInstanceId while picking opponent hand card to lock
    const light = createBoardCharacterFromCard(base, '025', 'player1', 'player1');
    const lightState: GameState = {
      ...light.state,
      players: {
        ...light.state.players,
        player1: { ...light.state.players.player1, board: [light.character] },
        player2: { ...light.state.players.player2, hand: ['038', '052'] },
      },
    };
    const afterLight = applyAction(lightState, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: light.character.instanceId,
      abilityId: '025_shinigami_eyes',
    });
    expect(afterLight.pendingInteraction?.sourceInstanceId).toBe(light.character.instanceId);

    // 066 Doctor Strange tracks sourceInstanceId while searching deck
    const strange = createBoardCharacterFromCard(base, '066', 'player1', 'player1');
    const strangeState: GameState = {
      ...strange.state,
      players: {
        ...strange.state.players,
        player1: {
          ...strange.state.players.player1,
          board: [strange.character],
          deck: ['072'], // Marvel Reaction
        },
      },
    };
    const afterStrange = applyAction(strangeState, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: strange.character.instanceId,
      abilityId: '066_master_of_mystics',
    });
    expect(afterStrange.pendingInteraction?.sourceInstanceId).toBe(strange.character.instanceId);

    // 067 Apocalypse tracks sourceInstanceId when choosing between tied lowest-Power sacrifices
    const apoc = createBoardCharacterFromCard(base, '067', 'player1', 'player1');
    const low1 = createBoardCharacterFromCard(apoc.state, '051', 'player1', 'player1'); // 1/1
    const low2 = createBoardCharacterFromCard(low1.state, '051', 'player1', 'player1'); // 1/1
    const apocState: GameState = {
      ...low2.state,
      players: {
        ...low2.state.players,
        player1: {
          ...low2.state.players.player1,
          board: [apoc.character, low1.character, low2.character],
        },
      },
    };
    const afterApoc = applyAction(apocState, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: apoc.character.instanceId,
      abilityId: '067_survival_of_the_fittest',
    });
    expect(afterApoc.pendingInteraction?.kind).toBe('CHOOSE_SACRIFICE_FOR_APOCALYPSE');
    expect(afterApoc.pendingInteraction?.sourceInstanceId).toBe(apoc.character.instanceId);
  });

  it('072 Blue Might permanently grants Defense equal to the attacker power across turns', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
      seed: 123,
      startingPlayerId: 'player1',
    });
    const bm = createBoardCharacterFromCard(base, '065', 'player2', 'player2'); // Blue Marvel (2/5)
    const atk = createBoardCharacterFromCard(bm.state, '067', 'player1', 'player1'); // Apocalypse (5/4)
    const state: GameState = {
      ...atk.state,
      turnNumber: 3,
      activePlayerId: 'player1',
      phase: 'COMBAT_DECLARE_BLOCKERS',
      pendingAttack: [
        {
          attackerInstanceId: atk.character.instanceId,
          blockerInstanceIds: [bm.character.instanceId],
        },
      ],
      players: {
        ...atk.state.players,
        player1: {
          ...atk.state.players.player1,
          board: [atk.character],
        },
        player2: {
          ...atk.state.players.player2,
          coreEnergy: 4,
          board: [bm.character],
          setRow: [
            {
              instanceId: 'set_blue_might',
              cardId: '072',
              ownerId: 'player2',
              turnSet: 2,
            },
          ],
        },
      },
      responseWindow: {
        id: 'rw_blue_might',
        openedByAction: {
          id: 'stk_attack',
          kind: 'DECLARE_ATTACK',
          sourcePlayerId: 'player1',
          resolved: false,
        },
        priorityPlayerId: 'player2',
        consecutivePasses: 0,
        stack: [],
      },
    };

    const played = applyAction(state, {
      type: 'ACTIVATE_REACTION',
      playerId: 'player2',
      instanceId: 'set_blue_might',
      targetIds: [bm.character.instanceId, atk.character.instanceId],
    });
    const resolved = applyAction(played, { type: 'PASS_PRIORITY', playerId: 'player1' });

    const bmAfterResolve = resolved.players.player2.board.find(
      (c) => c.instanceId === bm.character.instanceId
    )!;
    expect(bmAfterResolve.permanentDefenseMod).toBe(5);
    expect(bmAfterResolve.tempDefenseMod).toBe(0);
    expect(getEffectiveDefense(resolved, bmAfterResolve)).toBe(10);

    // Advance through END into player2's next turn and confirm defense buff persists
    const endState: GameState = {
      ...resolved,
      phase: 'END',
      pendingAttack: [],
      responseWindow: null,
      players: {
        ...resolved.players,
        player1: {
          ...resolved.players.player1,
          hand: [],
        },
      },
    };
    const nextTurn = applyAction(endState, { type: 'ADVANCE_PHASE', playerId: 'player1' });
    const bmNextTurn = nextTurn.players.player2.board.find(
      (c) => c.instanceId === bm.character.instanceId
    )!;
    expect(bmNextTurn.permanentDefenseMod).toBe(5);
    expect(getEffectiveDefense(nextTurn, bmNextTurn)).toBe(10);
    expect(getCardById('072')?.effects[0].duration).toBe('PERMANENT');
  });

  it('015 Chloe Price opens a REVEAL_CARD_CONFIRM popup while preserving Action discard semantics', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
      seed: 42,
      startingPlayerId: 'player1',
    });
    const chloe = createBoardCharacterFromCard(base, '015', 'player1', 'player1');

    // Case 1: Opponent hand has an Action Card ('001' Formify)
    const actionHandState: GameState = {
      ...chloe.state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...chloe.state.players,
        player1: {
          ...chloe.state.players.player1,
          board: [chloe.character],
        },
        player2: {
          ...chloe.state.players.player2,
          hand: ['001'],
          discardPile: [],
        },
      },
    };
    const activatedAction = applyAction(actionHandState, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: chloe.character.instanceId,
      abilityId: '015_everybody_lies',
    });
    const revealedAction = applyAction(activatedAction, {
      type: 'PASS_PRIORITY',
      playerId: 'player2',
    });
    expect(revealedAction.pendingInteraction?.kind).toBe('REVEAL_CARD_CONFIRM');
    expect(revealedAction.pendingInteraction?.playerId).toBe('player1');
    expect(revealedAction.pendingInteraction?.sourceCardId).toBe('015');
    expect(revealedAction.pendingInteraction?.candidateIds).toEqual(['001']);
    expect(revealedAction.players.player2.hand).toEqual([]);
    expect(revealedAction.players.player2.discardPile).toEqual(['001']);
    expect(revealedAction.log.some((entry) => entry.includes('Formify'))).toBe(true);

    const confirmedAction = applyAction(revealedAction, {
      type: 'RESOLVE_INTERACTION',
      playerId: 'player1',
      accept: true,
    });
    expect(confirmedAction.pendingInteraction).toBeNull();
    expect(confirmedAction.players.player2.discardPile).toEqual(['001']);

    // Case 2: Opponent hand has a non-Action Card ('051')
    const charHandState: GameState = {
      ...chloe.state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...chloe.state.players,
        player1: {
          ...chloe.state.players.player1,
          board: [chloe.character],
        },
        player2: {
          ...chloe.state.players.player2,
          hand: ['051'],
          discardPile: [],
        },
      },
    };
    const activatedChar = applyAction(charHandState, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: chloe.character.instanceId,
      abilityId: '015_everybody_lies',
    });
    const revealedChar = applyAction(activatedChar, {
      type: 'PASS_PRIORITY',
      playerId: 'player2',
    });
    expect(revealedChar.pendingInteraction?.kind).toBe('REVEAL_CARD_CONFIRM');
    expect(revealedChar.pendingInteraction?.candidateIds).toEqual(['051']);
    expect(revealedChar.players.player2.hand).toEqual(['051']);
    expect(revealedChar.players.player2.discardPile).toEqual([]);

    const confirmedChar = applyAction(revealedChar, {
      type: 'RESOLVE_INTERACTION',
      playerId: 'player1',
      accept: true,
    });
    expect(confirmedChar.pendingInteraction).toBeNull();
    expect(confirmedChar.players.player2.hand).toEqual(['051']);

    // Case 3: CPU auto-confirms its own REVEAL_CARD_CONFIRM interaction
    const cpuRevealState: GameState = {
      ...revealedChar,
      pendingInteraction: {
        ...revealedChar.pendingInteraction!,
        playerId: 'player2',
      },
    };
    const cpuChoice = chooseCpuAction(cpuRevealState, 'player2', 'medium');
    expect(cpuChoice).toEqual({
      type: 'RESOLVE_INTERACTION',
      playerId: 'player2',
      accept: true,
    });

    // Case 4: Empty opponent hand produces no reveal popup
    const emptyHandState: GameState = {
      ...chloe.state,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...chloe.state.players,
        player1: {
          ...chloe.state.players.player1,
          board: [chloe.character],
        },
        player2: {
          ...chloe.state.players.player2,
          hand: [],
        },
      },
    };
    const activatedEmpty = applyAction(emptyHandState, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: chloe.character.instanceId,
      abilityId: '015_everybody_lies',
    });
    const afterEmpty = applyAction(activatedEmpty, {
      type: 'PASS_PRIORITY',
      playerId: 'player2',
    });
    expect(afterEmpty.pendingInteraction).toBeNull();
  });

  it('reveals deck-to-hand tutored cards to opponent while excluding Formify-to-board effects', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
      seed: 99,
      startingPlayerId: 'player2',
    });

    // 1. Dust Shopping (038) interactive SEARCH_DECK reveals tutored card publicly
    const shopState: GameState = {
      ...base,
      turnNumber: 3,
      activePlayerId: 'player2',
      phase: 'MAIN',
      players: {
        ...base.players,
        player2: {
          ...base.players.player2,
          coreEnergy: 5,
          hand: ['038'],
          deck: ['035', '032'],
        },
      },
    };
    const playedShop = applyAction(shopState, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player2',
      cardId: '038',
    });
    const afterShopOpen = applyAction(playedShop, {
      type: 'PASS_PRIORITY',
      playerId: 'player1',
    });
    expect(afterShopOpen.pendingInteraction?.kind).toBe('SEARCH_DECK');
    const prevSanitized = sanitizeGameStateForPlayer(afterShopOpen, 'player1');
    const afterShopPick = applyAction(afterShopOpen, {
      type: 'RESOLVE_INTERACTION',
      playerId: 'player2',
      selectedIds: ['035'],
    });
    expect(afterShopPick.lastTutorReveal?.playerId).toBe('player2');
    expect(afterShopPick.lastTutorReveal?.cardIds).toEqual(['035']);
    expect(afterShopPick.lastTutorReveal?.sourceCardId).toBe('038');

    // Sanitized view for player1 still hides player2 hand/deck, but reveals the tutored card
    const nextSanitized = sanitizeGameStateForPlayer(afterShopPick, 'player1');
    expect(nextSanitized.players.player2.hand.every((id) => id === HIDDEN_CARD_ID)).toBe(true);
    expect(nextSanitized.players.player2.deck.every((id) => id === HIDDEN_CARD_ID)).toBe(true);
    expect(nextSanitized.lastTutorReveal?.cardIds).toEqual(['035']);

    // BattleAnimationLayer detects a face-up right-side-up 'tutor' flight for the opponent
    const diff = detectBattleTransitions(prevSanitized, nextSanitized, 'player1');
    const tutorMove = diff.movements.find((m) => m.kind === 'tutor');
    expect(tutorMove).toMatchObject({
      cardId: '035',
      ownerId: 'player2',
      faceDown: false,
      flipReveal: true,
      rotated180: false,
      fromAnchor: 'player2:deck',
      toAnchor: 'player2:hand',
      kind: 'tutor',
    });

    // 2. Box of Scraps (062) direct tutor records lastTutorReveal and logs it
    const stark = createBoardCharacterFromCard(base, '062', 'player2', 'player2');
    const boxState: GameState = {
      ...stark.state,
      turnNumber: 3,
      activePlayerId: 'player2',
      phase: 'MAIN',
      players: {
        ...stark.state.players,
        player2: {
          ...stark.state.players.player2,
          board: [stark.character],
          hand: [],
          deck: ['070', '051'],
        },
      },
    };
    const boxAct = applyAction(boxState, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player2',
      instanceId: stark.character.instanceId,
      abilityId: '062_box_of_scraps',
    });
    const afterBox = applyAction(boxAct, {
      type: 'PASS_PRIORITY',
      playerId: 'player1',
    });
    expect(afterBox.lastTutorReveal?.cardIds).toEqual(['070']);
    expect(afterBox.lastTutorReveal?.sourceCardId).toBe('062');
    expect(afterBox.log.some((entry) => entry.includes('A.P.P.S'))).toBe(true);

    // 3. Undyne (076) end-of-turn search records all tutored cards
    const undyneState: GameState = {
      ...base,
      turnNumber: 2,
      activePlayerId: 'player1',
      phase: 'END',
      players: {
        ...base.players,
        player2: {
          ...base.players.player2,
          pendingUndyneSearchCount: 1,
          hand: [],
          deck: ['077', '051'],
        },
      },
    };
    const afterUndyneEnd = applyAction(undyneState, {
      type: 'ADVANCE_PHASE',
      playerId: 'player1',
    });
    expect(afterUndyneEnd.lastTutorReveal?.playerId).toBe('player2');
    expect(afterUndyneEnd.lastTutorReveal?.cardIds).toEqual(['077']);
    expect(afterUndyneEnd.lastTutorReveal?.sourceCardId).toBe('076');

    // 4. Enchain (045) Formify from deck to board does NOT set lastTutorReveal
    const yuji = createBoardCharacterFromCard(base, '039', 'player2', 'player2');
    const enchainState: GameState = {
      ...yuji.state,
      turnNumber: 3,
      activePlayerId: 'player2',
      phase: 'MAIN',
      lastTutorReveal: null,
      players: {
        ...yuji.state.players,
        player2: {
          ...yuji.state.players.player2,
          coreEnergy: 5,
          board: [yuji.character],
          hand: ['045'],
          deck: ['044', '051'],
        },
      },
    };
    const playedEnchain = applyAction(enchainState, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player2',
      cardId: '045',
      targetIds: [yuji.character.instanceId],
    });
    const afterEnchain = applyAction(playedEnchain, {
      type: 'PASS_PRIORITY',
      playerId: 'player1',
    });
    expect(afterEnchain.players.player2.board[0].cardId).toBe('044');
    expect(afterEnchain.lastTutorReveal).toBeNull();
  });

  it('CPU takes non-lethal Core damage instead of sacrificing a 3/3 energy generator into a 3/4 attacker', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
      seed: 77,
      startingPlayerId: 'player1',
    });
    const atk = createBoardCharacterFromCard(base, '041', 'player1', 'player1'); // Hana Kurusu 3/4, gen 1
    const blk = createBoardCharacterFromCard(atk.state, '040', 'player2', 'player2'); // Aoi Todo 3/3, gen 1
    const makeCombatState = (cpuHealth: number): GameState => ({
      ...blk.state,
      turnNumber: 3,
      activePlayerId: 'player1',
      phase: 'COMBAT_DECLARE_BLOCKERS',
      pendingAttack: [
        {
          attackerInstanceId: atk.character.instanceId,
          blockerInstanceIds: [],
        },
      ],
      players: {
        ...blk.state.players,
        player1: {
          ...blk.state.players.player1,
          coreEnergy: 0,
          board: [atk.character],
          hand: [],
        },
        player2: {
          ...blk.state.players.player2,
          coreEnergy: 0,
          coreHealth: cpuHealth,
          board: [blk.character],
          hand: [],
        },
      },
    });

    // Healthy at 20 HP (or 12 HP): take 3 damage to preserve energy generation parity
    expect(chooseCpuAction(makeCombatState(20), 'player2', 'hard')).toEqual({
      type: 'CONFIRM_BLOCKERS',
      playerId: 'player2',
    });
    expect(chooseCpuAction(makeCombatState(20), 'player2', 'medium')).toEqual({
      type: 'CONFIRM_BLOCKERS',
      playerId: 'player2',
    });
    expect(chooseCpuAction(makeCombatState(12), 'player2', 'hard')).toEqual({
      type: 'CONFIRM_BLOCKERS',
      playerId: 'player2',
    });

    // At 3 HP (lethal) or 5 HP (drops to 2 HP): MUST block to survive
    expect(chooseCpuAction(makeCombatState(3), 'player2', 'hard')).toEqual({
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk.character.instanceId,
      blockerInstanceId: blk.character.instanceId,
    });
    expect(chooseCpuAction(makeCombatState(5), 'player2', 'hard')).toEqual({
      type: 'DECLARE_BLOCKER',
      playerId: 'player2',
      attackerInstanceId: atk.character.instanceId,
      blockerInstanceId: blk.character.instanceId,
    });

    // Also skips trading a generator into a 0-gen equal attacker while healthy at 0 energy
    const zeroGenAtkRaw = createBoardCharacterFromCard(base, '051', 'player1', 'player1');
    const zeroGenAtk = {
      ...zeroGenAtkRaw,
      character: {
        ...zeroGenAtkRaw.character,
        copiedPower: 3,
        copiedDefense: 3,
        copiedGenerations: 0,
      },
    };
    const cindy = createBoardCharacterFromCard(zeroGenAtk.state, '031', 'player2', 'player2'); // 3/3, gen 2
    const badTradeState: GameState = {
      ...cindy.state,
      turnNumber: 3,
      activePlayerId: 'player1',
      phase: 'COMBAT_DECLARE_BLOCKERS',
      pendingAttack: [
        {
          attackerInstanceId: zeroGenAtk.character.instanceId,
          blockerInstanceIds: [],
        },
      ],
      players: {
        ...cindy.state.players,
        player1: {
          ...cindy.state.players.player1,
          coreEnergy: 0,
          board: [zeroGenAtk.character],
          hand: [],
        },
        player2: {
          ...cindy.state.players.player2,
          coreEnergy: 0,
          coreHealth: 18,
          board: [cindy.character],
          hand: [],
        },
      },
    };
    expect(chooseCpuAction(badTradeState, 'player2', 'hard')).toEqual({
      type: 'CONFIRM_BLOCKERS',
      playerId: 'player2',
    });
  });

  it('CPU is block-aware on full boards near lethal, still overrides for guaranteed lethal, avoids bad attacks, and counters smartly', () => {
    // 1. Full board 4x 3/3 vs 4x 3/3 near lethal: CPU holds blockers back instead of exposing lethal crackback
    const makeFullBoardState = (cpuHealth: number, oppHealth: number): GameState => {
      let s = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
        seed: 91,
        startingPlayerId: 'player2',
      });
      const oppBoard = [];
      const cpuBoard = [];
      for (let i = 0; i < 4; i++) {
        const o = createBoardCharacterFromCard(s, '040', 'player1', 'player1');
        s = o.state;
        oppBoard.push(o.character);
        const c = createBoardCharacterFromCard(s, '040', 'player2', 'player2');
        s = c.state;
        cpuBoard.push(c.character);
      }
      return {
        ...s,
        turnNumber: 6,
        activePlayerId: 'player2',
        phase: 'COMBAT_DECLARE_ATTACKERS',
        pendingAttack: [],
        players: {
          ...s.players,
          player1: { ...s.players.player1, coreHealth: oppHealth, coreEnergy: 3, board: oppBoard, hand: ['001', '040'] },
          player2: { ...s.players.player2, coreHealth: cpuHealth, coreEnergy: 0, board: cpuBoard, hand: [] },
        },
      };
    };

    expect(chooseCpuAction(makeFullBoardState(6, 10), 'player2', 'hard')).toEqual({
      type: 'CONFIRM_ATTACKERS',
      playerId: 'player2',
    });
    expect(chooseCpuAction(makeFullBoardState(10, 12), 'player2', 'hard')).toEqual({
      type: 'CONFIRM_ATTACKERS',
      playerId: 'player2',
    });
    // Medium also stops swinging all 4 into lethal crackback at 3 HP
    expect(chooseCpuAction(makeFullBoardState(3, 10), 'player2', 'medium')).toEqual({
      type: 'CONFIRM_ATTACKERS',
      playerId: 'player2',
    });

    // 2. Unblockable attacker + 3 blockers vs 4x 3/3 at 10 HP: swings ONLY the unblockable, holding 3 blockers!
    let unbState = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
      seed: 92,
      startingPlayerId: 'player2',
    });
    const oppFull = [];
    for (let i = 0; i < 4; i++) {
      const o = createBoardCharacterFromCard(unbState, '040', 'player1', 'player1');
      unbState = o.state;
      oppFull.push(o.character);
    }
    const cpuUnbRaw = createBoardCharacterFromCard(unbState, '040', 'player2', 'player2');
    unbState = cpuUnbRaw.state;
    const cpuUnb = { ...cpuUnbRaw.character, unblockableThisTurn: true };
    const cpuDefs = [];
    for (let i = 0; i < 3; i++) {
      const d = createBoardCharacterFromCard(unbState, '040', 'player2', 'player2');
      unbState = d.state;
      cpuDefs.push(d.character);
    }
    unbState = {
      ...unbState,
      turnNumber: 6,
      activePlayerId: 'player2',
      phase: 'COMBAT_DECLARE_ATTACKERS',
      pendingAttack: [],
      players: {
        ...unbState.players,
        player1: { ...unbState.players.player1, coreHealth: 6, coreEnergy: 3, board: oppFull, hand: [] },
        player2: {
          ...unbState.players.player2,
          coreHealth: 10,
          coreEnergy: 0,
          board: [cpuUnb, ...cpuDefs],
          hand: [],
        },
      },
    };
    const firstSwing = chooseCpuAction(unbState, 'player2', 'hard');
    expect(firstSwing).toEqual({
      type: 'DECLARE_ATTACKER',
      playerId: 'player2',
      attackerInstanceId: cpuUnb.instanceId,
    });
    const afterUnb = applyAction(unbState, firstSwing!);
    // Once the unblockable is committed, CPU holds back the remaining 3 blockers (crackback 3 vs 10 HP)
    expect(chooseCpuAction(afterUnb, 'player2', 'hard')).toEqual({
      type: 'CONFIRM_ATTACKERS',
      playerId: 'player2',
    });

    // 3. Guaranteed lethal override: at 1 HP facing 12 crackback, CPU STILL swings unblockable for lethal
    let lethalState = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
      seed: 93,
      startingPlayerId: 'player2',
    });
    const oppThreat = createBoardCharacterFromCard(lethalState, '044', 'player1', 'player1', {
      baseCoreCardId: '040',
    });
    lethalState = oppThreat.state;
    const lethalUnbRaw = createBoardCharacterFromCard(lethalState, '040', 'player2', 'player2');
    lethalState = lethalUnbRaw.state;
    const lethalUnb = { ...lethalUnbRaw.character, unblockableThisTurn: true };
    lethalState = {
      ...lethalState,
      turnNumber: 6,
      activePlayerId: 'player2',
      phase: 'COMBAT_DECLARE_ATTACKERS',
      pendingAttack: [],
      players: {
        ...lethalState.players,
        player1: { ...lethalState.players.player1, coreHealth: 3, board: [oppThreat.character], hand: [] },
        player2: { ...lethalState.players.player2, coreHealth: 1, board: [lethalUnb], hand: [] },
      },
    };
    expect(chooseCpuAction(lethalState, 'player2', 'hard')).toEqual({
      type: 'DECLARE_ATTACKER',
      playerId: 'player2',
      attackerInstanceId: lethalUnb.instanceId,
    });

    // 4. Bad attack avoidance: healthy 3/3 (gen 1) will NOT attack into a strictly bigger 3/4 blocker
    let badAtkState = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
      seed: 94,
      startingPlayerId: 'player2',
    });
    const bigBlk = createBoardCharacterFromCard(badAtkState, '041', 'player1', 'player1'); // 3/4
    const smallAtk = createBoardCharacterFromCard(bigBlk.state, '040', 'player2', 'player2'); // 3/3
    badAtkState = {
      ...smallAtk.state,
      turnNumber: 3,
      activePlayerId: 'player2',
      phase: 'COMBAT_DECLARE_ATTACKERS',
      pendingAttack: [],
      players: {
        ...smallAtk.state.players,
        player1: { ...smallAtk.state.players.player1, coreHealth: 20, board: [bigBlk.character] },
        player2: { ...smallAtk.state.players.player2, coreHealth: 20, board: [smallAtk.character] },
      },
    };
    expect(chooseCpuAction(badAtkState, 'player2', 'hard')).toEqual({
      type: 'CONFIRM_ATTACKERS',
      playerId: 'player2',
    });
    expect(chooseCpuAction(badAtkState, 'player2', 'medium')).toEqual({
      type: 'CONFIRM_ATTACKERS',
      playerId: 'player2',
    });

    // 5. Smart Response Window: skips Rewind Time (020) on a harmless 1-power attack when healthy with blockers,
    // but fires Rewind Time (020) on lethal incoming attack, and skips Hosts of Hoggoth (073) on Jacob's Ladder (047)
    let rwState = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
      seed: 95,
      startingPlayerId: 'player1',
    });
    const weakAtk = createBoardCharacterFromCard(rwState, '014', 'player1', 'player1'); // 1/2
    const maxChar = createBoardCharacterFromCard(weakAtk.state, '014', 'player2', 'player2'); // Max Caulfield (enables 020)
    const cpuBlk = createBoardCharacterFromCard(maxChar.state, '040', 'player2', 'player2'); // 3/3
    rwState = {
      ...cpuBlk.state,
      turnNumber: 4,
      activePlayerId: 'player1',
      phase: 'COMBAT_DECLARE_ATTACKERS',
      pendingAttack: [{ attackerInstanceId: weakAtk.character.instanceId, blockerInstanceIds: [] }],
      responseWindow: {
        id: 'rw_test_1',
        priorityPlayerId: 'player2',
        consecutivePasses: 0,
        openedByAction: {
          id: 'stk_1',
          sourcePlayerId: 'player1',
          kind: 'DECLARE_ATTACK',
          resolved: false,
        },
        stack: [],
      },
      players: {
        ...cpuBlk.state.players,
        player1: { ...cpuBlk.state.players.player1, board: [weakAtk.character] },
        player2: {
          ...cpuBlk.state.players.player2,
          coreHealth: 20,
          coreEnergy: 4,
          board: [maxChar.character, cpuBlk.character],
          setRow: [{ instanceId: 'set_rw', cardId: '020', ownerId: 'player2', turnSet: 2 }],
        },
      },
    };
    expect(chooseCpuAction(rwState, 'player2', 'hard')).toEqual({
      type: 'PASS_PRIORITY',
      playerId: 'player2',
    });

    // At 1 HP with only an exhausted Max Caulfield (no ready blockers), Rewind Time (020) MUST counter the attack
    const lethalRwState: GameState = {
      ...rwState,
      players: {
        ...rwState.players,
        player2: {
          ...rwState.players.player2,
          coreHealth: 1,
          board: [{ ...maxChar.character, exhausted: true }],
        },
      },
    };
    expect(chooseCpuAction(lethalRwState, 'player2', 'hard')).toEqual({
      type: 'ACTIVATE_REACTION',
      playerId: 'player2',
      instanceId: 'set_rw',
    });

    // Hard CPU does NOT waste Hosts of Hoggoth (073) on uncounterable Jacob's Ladder (047)
    const jacobRwState: GameState = {
      ...rwState,
      phase: 'MAIN',
      pendingAttack: [],
      responseWindow: {
        id: 'rw_test_2',
        priorityPlayerId: 'player2',
        consecutivePasses: 0,
        openedByAction: {
          id: 'stk_2',
          sourcePlayerId: 'player1',
          kind: 'PLAY_ACTION',
          cardId: '047',
          resolved: false,
        },
        stack: [],
      },
      players: {
        ...rwState.players,
        player2: {
          ...rwState.players.player2,
          setRow: [{ instanceId: 'set_hosts', cardId: '073', ownerId: 'player2', turnSet: 2 }],
        },
      },
    };
    expect(chooseCpuAction(jacobRwState, 'player2', 'hard')).toEqual({
      type: 'PASS_PRIORITY',
      playerId: 'player2',
    });
  });

  it('sanitizes attack animation preferences, computes converging angles, and detects sequential combat clashes', () => {
    // Preferences defaults & clamping/snapping
    expect(DEFAULT_USER_PREFERENCES.showAttackAnimations).toBe(true);
    expect(DEFAULT_USER_PREFERENCES.attackAnimationSpeed).toBe(DEFAULT_ATTACK_ANIM_SPEED);
    expect(sanitizeAttackAnimationSpeed(10)).toBe(MIN_ATTACK_ANIM_SPEED);
    expect(sanitizeAttackAnimationSpeed(999)).toBe(MAX_ATTACK_ANIM_SPEED);
    expect(sanitizeAttackAnimationSpeed(124)).toBe(120);
    expect(sanitizeAttackAnimationSpeed(126)).toBe(130);
    expect(sanitizeAttackAnimationSpeed('fast')).toBe(DEFAULT_ATTACK_ANIM_SPEED);

    const sanitized = sanitizePreferences({
      showAttackAnimations: false,
      attackAnimationSpeed: 147,
    });
    expect(sanitized.showAttackAnimations).toBe(false);
    expect(sanitized.attackAnimationSpeed).toBe(150);

    // Converging angles toward the center of the opponent's Action/Reaction zone
    expect(computeDirectStrikeAngleDeg(120, -240, true)).toBeGreaterThan(0); // Player left card tilts right
    expect(computeDirectStrikeAngleDeg(-120, -240, true)).toBeLessThan(0); // Player right card tilts left
    expect(computeDirectStrikeAngleDeg(0, -240, true)).toBe(0);
    expect(computeDirectStrikeAngleDeg(120, 240, false)).toBeLessThan(0); // Opponent rotated 180°: leading edge tilts right
    expect(computeDirectStrikeAngleDeg(-120, 240, false)).toBeGreaterThan(0);
    expect(computeDirectStrikeAngleDeg(9999, -10, true)).toBe(16);
    expect(computeDirectStrikeAngleDeg(-9999, -10, true)).toBe(-16);

    // Combat sequence detection: direct attack
    let base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 707 });
    const a1Res = createBoardCharacterFromCard(base, '051', 'player1', 'player1', { slotIndex: 0 });
    base = a1Res.state;
    const a2Res = createBoardCharacterFromCard(base, '039', 'player1', 'player1', { slotIndex: 2 });
    base = a2Res.state;
    const blkRes = createBoardCharacterFromCard(base, '016', 'player2', 'player2', { slotIndex: 1 });
    base = blkRes.state;

    const prevDirect: GameState = {
      ...base,
      turnNumber: 4,
      activePlayerId: 'player1',
      phase: 'COMBAT_DECLARE_BLOCKERS',
      players: {
        ...base.players,
        player1: { ...base.players.player1, board: [a1Res.character] },
        player2: { ...base.players.player2, board: [] },
      },
      pendingAttack: [
        {
          attackerInstanceId: a1Res.character.instanceId,
          blockerInstanceIds: [],
          wasBlocked: false,
          damageResolved: false,
        },
      ],
    };
    const nextDirect: GameState = {
      ...prevDirect,
      phase: 'END',
      pendingAttack: [],
    };
    const directSteps = detectCombatSequences(prevDirect, nextDirect);
    expect(directSteps).toHaveLength(1);
    expect(directSteps[0].isDirect).toBe(true);
    expect(directSteps[0].attackerInstanceId).toBe(a1Res.character.instanceId);
    expect(directSteps[0].attackerDefeated).toBe(false);
    expect(directSteps[0].expectedCoreDamage).toBeGreaterThan(0);

    // Shared multi-blocker: blocker dies on attacker #1, so attacker #2 becomes a direct hit
    const prevMulti: GameState = {
      ...base,
      turnNumber: 4,
      activePlayerId: 'player1',
      phase: 'COMBAT_DAMAGE',
      players: {
        ...base.players,
        player1: { ...base.players.player1, board: [a1Res.character, a2Res.character] },
        player2: { ...base.players.player2, board: [blkRes.character] },
      },
      pendingAttack: [
        {
          attackerInstanceId: a1Res.character.instanceId,
          blockerInstanceIds: [blkRes.character.instanceId],
          wasBlocked: true,
          damageResolved: false,
        },
        {
          attackerInstanceId: a2Res.character.instanceId,
          blockerInstanceIds: [blkRes.character.instanceId],
          wasBlocked: true,
          damageResolved: false,
        },
      ],
    };
    const nextMulti: GameState = {
      ...prevMulti,
      phase: 'END',
      pendingAttack: [],
      players: {
        ...prevMulti.players,
        player2: { ...prevMulti.players.player2, board: [] }, // Blocker defeated on step 1
      },
    };
    const multiSteps = detectCombatSequences(prevMulti, nextMulti);
    expect(multiSteps).toHaveLength(2);
    expect(multiSteps[0].isDirect).toBe(false);
    expect(multiSteps[0].blockers).toHaveLength(1);
    expect(multiSteps[0].blockers[0].defeated).toBe(true);
    expect(multiSteps[0].expectedCoreDamage).toBe(0);
    expect(multiSteps[1].isDirect).toBe(true);
    expect(multiSteps[1].blockers).toHaveLength(0);
    expect(multiSteps[1].expectedCoreDamage).toBeGreaterThan(0);
  });

  it('uses expected timing ranges and detects simultaneous defeats and removals from board or discard', () => {
    expect(getDefeatDisintegrateMs('off')).toBe(0);
    expect(getDefeatDisintegrateMs('fast')).toBeGreaterThanOrEqual(450);
    expect(getDefeatDisintegrateMs('fast')).toBeLessThanOrEqual(650);
    expect(getDefeatDisintegrateMs('normal')).toBeGreaterThanOrEqual(450);
    expect(getDefeatDisintegrateMs('normal')).toBeLessThanOrEqual(650);

    expect(getRemoveBanishMs('off')).toBe(0);
    expect(getRemoveBanishMs('fast')).toBeGreaterThanOrEqual(400);
    expect(getRemoveBanishMs('fast')).toBeLessThanOrEqual(550);
    expect(getRemoveBanishMs('normal')).toBeGreaterThanOrEqual(400);
    expect(getRemoveBanishMs('normal')).toBeLessThanOrEqual(550);

    let base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 808 });
    const c1 = createBoardCharacterFromCard(base, '051', 'player2', 'player2', { slotIndex: 0 });
    base = c1.state;
    const c2 = createBoardCharacterFromCard(base, '039', 'player2', 'player2', { slotIndex: 1 });
    base = c2.state;
    const c3 = createBoardCharacterFromCard(base, '016', 'player2', 'player2', { slotIndex: 2 });
    base = c3.state;

    const prev: GameState = {
      ...base,
      players: {
        ...base.players,
        player2: {
          ...base.players.player2,
          board: [c1.character, c2.character, c3.character],
          discardPile: ['058'],
          removedFromPlay: [],
        },
      },
    };
    const next: GameState = {
      ...prev,
      players: {
        ...prev.players,
        player2: {
          ...prev.players.player2,
          board: [],
          discardPile: ['051', '039'],
          removedFromPlay: ['016', '058'],
        },
      },
    };

    const { movements } = detectBattleTransitions(prev, next, 'player1');
    const defeats = movements.filter((m) => m.kind === 'defeat');
    const removals = movements.filter((m) => m.kind === 'remove');
    expect(defeats).toHaveLength(2);
    expect(removals).toHaveLength(2);
    expect(removals.some((m) => m.cardId === '016' && m.fromAnchor === 'player2:board:2')).toBe(
      true
    );
    expect(removals.some((m) => m.cardId === '058' && m.fromAnchor === 'player2:discard')).toBe(
      true
    );
  });

  it('defaults and sanitizes screenShakeEnabled preference and defines defeat zap duration', () => {
    expect(DEFAULT_USER_PREFERENCES.screenShakeEnabled).toBe(true);
    expect(sanitizePreferences({}).screenShakeEnabled).toBe(true);
    expect(sanitizePreferences({ screenShakeEnabled: false }).screenShakeEnabled).toBe(false);
    expect(sanitizePreferences({ screenShakeEnabled: 'no' }).screenShakeEnabled).toBe(true);
    expect(CORE_ZAP_DURATION_MS).toBeGreaterThanOrEqual(800);
    expect(CORE_ZAP_DURATION_MS).toBeLessThanOrEqual(1500);
  });

  it('stops combat animation steps immediately after the lethal direct blow', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 912 });
    const a1 = createBoardCharacterFromCard(state, '067', 'player1', 'player1', { slotIndex: 0 });
    state = a1.state;
    const a2 = createBoardCharacterFromCard(state, '067', 'player1', 'player1', { slotIndex: 1 });
    state = a2.state;
    const a3 = createBoardCharacterFromCard(state, '067', 'player1', 'player1', { slotIndex: 2 });
    state = a3.state;

    const prev: GameState = {
      ...state,
      turnNumber: 4,
      activePlayerId: 'player1',
      phase: 'COMBAT_DAMAGE',
      pendingAttack: [
        { attackerInstanceId: a1.character.instanceId, blockerInstanceIds: [], wasBlocked: false },
        { attackerInstanceId: a2.character.instanceId, blockerInstanceIds: [], wasBlocked: false },
        { attackerInstanceId: a3.character.instanceId, blockerInstanceIds: [], wasBlocked: false },
      ],
      players: {
        ...state.players,
        player1: { ...state.players.player1, board: [a1.character, a2.character, a3.character] },
        player2: { ...state.players.player2, coreHealth: 6, board: [] },
      },
    };
    const next: GameState = {
      ...prev,
      winnerId: 'player1',
      phase: 'END',
      pendingAttack: [],
      players: {
        ...prev.players,
        player2: { ...prev.players.player2, coreHealth: 0 },
      },
    };

    const steps = detectCombatSequences(prev, next);
    expect(steps.length).toBeGreaterThanOrEqual(1);
    expect(steps.length).toBeLessThan(3);
    expect(steps[steps.length - 1].isDirect).toBe(true);
  });

  it('detects lethal direct attack animations when CONFIRM_BLOCKERS resolves straight to winnerId', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 913 });
    const a1 = createBoardCharacterFromCard(state, '067', 'player1', 'player1', {
      slotIndex: 0,
      tapped: true,
    });
    state = a1.state;
    const a2 = createBoardCharacterFromCard(state, '067', 'player1', 'player1', {
      slotIndex: 1,
      tapped: true,
    });
    state = a2.state;

    const prev: GameState = {
      ...state,
      turnNumber: 4,
      activePlayerId: 'player1',
      phase: 'COMBAT_DECLARE_BLOCKERS',
      pendingAttack: [
        { attackerInstanceId: a1.character.instanceId, blockerInstanceIds: [], wasBlocked: false },
        { attackerInstanceId: a2.character.instanceId, blockerInstanceIds: [], wasBlocked: false },
      ],
      players: {
        ...state.players,
        player1: { ...state.players.player1, board: [a1.character, a2.character] },
        player2: { ...state.players.player2, coreHealth: 3, board: [], hand: [], setRow: [] },
      },
    };

    const next = applyAction(prev, { type: 'CONFIRM_BLOCKERS', playerId: 'player2' });
    expect(next.winnerId).toBe('player1');
    expect(next.phase).toBe('COMBAT_DAMAGE');

    const steps = detectCombatSequences(prev, next);
    expect(steps).toHaveLength(1);
    expect(steps[0].attackerInstanceId).toBe(a1.character.instanceId);
    expect(steps[0].isDirect).toBe(true);

    // Non-resolved transition entering COMBAT_DAMAGE for a response window must still emit no combat steps
    const pausedForResponse: GameState = {
      ...prev,
      phase: 'COMBAT_DAMAGE',
      pendingAttack: prev.pendingAttack.map((p) => ({ ...p, damageResolved: false })),
    };
    expect(detectCombatSequences(prev, pausedForResponse)).toEqual([]);
  });

  it('tracks current controllerId separately from ownerId when stolen characters attack or block', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 4412 });
    const stolenAtk = createBoardCharacterFromCard(base, '014', 'player2', 'player1', {
      slotIndex: 1,
      tapped: true,
    });
    const stolenBlk = createBoardCharacterFromCard(
      stolenAtk.state,
      '015',
      'player1',
      'player2',
      { slotIndex: 2 }
    );
    const prev: GameState = {
      ...stolenBlk.state,
      turnNumber: 4,
      activePlayerId: 'player1',
      phase: 'COMBAT_DAMAGE',
      pendingAttack: [
        {
          attackerInstanceId: stolenAtk.character.instanceId,
          blockerInstanceIds: [stolenBlk.character.instanceId],
          wasBlocked: true,
        },
      ],
      players: {
        ...stolenBlk.state.players,
        player1: { ...stolenBlk.state.players.player1, board: [stolenAtk.character] },
        player2: { ...stolenBlk.state.players.player2, board: [stolenBlk.character] },
      },
    };
    const next: GameState = {
      ...prev,
      phase: 'MAIN',
      pendingAttack: [],
    };

    const steps = detectCombatSequences(prev, next);
    expect(steps).toHaveLength(1);
    expect(steps[0].attackerOwnerId).toBe('player2');
    expect(steps[0].attackerControllerId).toBe('player1');
    expect(steps[0].blockers[0].ownerId).toBe('player1');
    expect(steps[0].blockers[0].controllerId).toBe('player2');
  });

  it('allows Mahito (043) copying Dante (081) to activate Style Switch and untap', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 4413 });
    const mahito = createBoardCharacterFromCard(base, '043', 'player1', 'player1', {
      slotIndex: 0,
    });
    const state: GameState = {
      ...mahito.state,
      activePlayerId: 'player1',
      phase: 'MAIN',
      players: {
        ...mahito.state.players,
        player1: {
          ...mahito.state.players.player1,
          board: [mahito.character],
          discardPile: ['081'],
        },
      },
    };

    const copied = applyAction(state, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: mahito.character.instanceId,
      abilityId: '043_soul_manipulation',
      targetIds: ['081'],
    });
    const copiedMahito = copied.players.player1.board[0];
    expect(copiedMahito.copiedFromCardId).toBe('081');

    const readyMahitoState: GameState = {
      ...copied,
      players: {
        ...copied.players,
        player1: {
          ...copied.players.player1,
          board: [{ ...copiedMahito, tapped: false }],
        },
      },
    };
    expect(
      canActivateCharacterAbility(
        readyMahitoState,
        'player1',
        copiedMahito.instanceId,
        '081_style_switch'
      )
    ).toBe(true);

    const afterStyle = applyAction(readyMahitoState, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: copiedMahito.instanceId,
      abilityId: '081_style_switch',
      branchIndex: 2,
    });
    expect(afterStyle.players.player1.board[0].tapped).toBe(false);
    expect(afterStyle.players.player1.board[0].unblockableUntilNextTurnOwnerId).toBe('player1');
  });

  it('defaults and sanitizes sfxVolume and musicVolume preferences and maps all SFX assets', () => {
    expect(DEFAULT_USER_PREFERENCES.sfxVolume).toBe(80);
    expect(DEFAULT_USER_PREFERENCES.musicVolume).toBe(50);
    expect(sanitizePreferences({}).sfxVolume).toBe(80);
    expect(sanitizePreferences({}).musicVolume).toBe(50);
    expect(sanitizePreferences({ sfxVolume: -10, musicVolume: 150 }).sfxVolume).toBe(0);
    expect(sanitizePreferences({ sfxVolume: -10, musicVolume: 150 }).musicVolume).toBe(100);
    expect(sanitizePreferences({ sfxVolume: 45, musicVolume: 25 }).sfxVolume).toBe(45);
    expect(sanitizePreferences({ sfxVolume: 45, musicVolume: 25 }).musicVolume).toBe(25);

    expect(SFX_VOLUME_MULTIPLIERS.target).toBe(0.3);
    expect(SFX_VOLUME_MULTIPLIERS.card_add_to_hand).toBe(0.5);
    expect(SFX_VOLUME_MULTIPLIERS.tap_snap).toBe(0.65);
    expect(SFX_VOLUME_MULTIPLIERS.direct_hit).toBe(0.8);

    expect(SFX_ASSET_PATHS.card_add_to_hand).toHaveLength(1);
    expect(SFX_ASSET_PATHS.core_battle).toHaveLength(3);
    expect(SFX_ASSET_PATHS.direct_hit).toHaveLength(3);
    expect(SFX_ASSET_PATHS.game_end).toHaveLength(1);
    expect(SFX_ASSET_PATHS.remove_from_play).toHaveLength(1);
    expect(SFX_ASSET_PATHS.tap_snap).toHaveLength(1);
    expect(SFX_ASSET_PATHS.target).toHaveLength(1);
    expect(SFX_ASSET_PATHS.character_defeat).toHaveLength(1);
    expect(SFX_ASSET_PATHS.action_reaction).toEqual([
      '/assets/aistudio/action_reaction_8ab3d6a3.mp3',
    ]);
    expect(SFX_ASSET_PATHS.power_increase).toEqual([
      '/assets/aistudio/power_increase_1d93682a.mp3',
    ]);
    expect(SFX_ASSET_PATHS.power_decrease).toEqual([
      '/assets/aistudio/power_decrease_1a2a062f.mp3',
    ]);
    expect(SFX_ASSET_PATHS.game_start).toEqual([
      '/assets/aistudio/game_start_f6f83e1d.mp3',
    ]);
    expect(SFX_ASSET_PATHS.victory).toEqual([
      '/assets/aistudio/victory_07a6a677.mp3',
    ]);
    expect(SFX_ASSET_PATHS.defeat).toEqual([
      '/assets/aistudio/defeat_4d2e25ef.mp3',
    ]);
    expect(MUSIC_ASSET_PATHS.cross_over).toBe(
      '/assets/aistudio/cross_over_2_85c42517.mp3'
    );
    expect(MUSIC_VOLUME_MULTIPLIERS.cross_over).toBe(0.5);
    expect(BATTLE_MUSIC_START_DELAY_MS).toBe(2250);

    const firstBattle = pickSfxVariant('core_battle', () => 0);
    const secondBattle = pickSfxVariant('core_battle', () => 0);
    expect(secondBattle).not.toBe(firstBattle);

    const firstDirect = pickSfxVariant('direct_hit', () => 0.4);
    const secondDirect = pickSfxVariant('direct_hit', () => 0.4);
    expect(secondDirect).not.toBe(firstDirect);
  });

  it('detects Action/Reaction activation without triggering on set cards or character plays', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 913 });
    const p1Name = base.players.player1.name;

    // Setting an Action/Reaction card face-down should NOT trigger
    const setNext: GameState = {
      ...base,
      log: [...base.log, `[T1] ${p1Name} sets a card face-down in Action/Reaction slot.`],
    };
    expect(didActivateActionOrReaction(base, setNext)).toBe(false);

    // Playing a Character card should NOT trigger
    const charNext: GameState = {
      ...base,
      lastEvent: {
        id: 101,
        type: 'PLAY_CARD',
        playerId: 'player1',
        cardId: '044',
        summary: `${p1Name} played Ryomen Sukuna (Vessel)`,
      },
      log: [...base.log, `[T1] ${p1Name} plays Ryomen Sukuna (Vessel) (4 Energy).`],
    };
    expect(didActivateActionOrReaction(base, charNext)).toBe(false);

    // Activating an Action card (even when lastEvent is overwritten by DAMAGE_CORE) SHOULD trigger
    const actionInstantNext: GameState = {
      ...base,
      lastEvent: {
        id: 102,
        type: 'DAMAGE_CORE',
        playerId: 'player2',
        amount: 3,
        summary: 'Core took 3 damage',
      },
      log: [...base.log, `[T1] ${p1Name} plays Enchain (3 Energy).`],
    };
    expect(didActivateActionOrReaction(base, actionInstantNext)).toBe(true);

    // Activating a Reaction card via activeResolvingCard / PLAY_CARD SHOULD trigger
    const reactionNext: GameState = {
      ...base,
      activeResolvingCard: {
        playerId: 'player1',
        cardId: '007',
        slotIndex: 0,
      },
      lastEvent: {
        id: 103,
        type: 'PLAY_CARD',
        playerId: 'player1',
        cardId: '007',
        summary: `${p1Name} activated Sleight of Hand!`,
      },
      log: [...base.log, `[T1] ${p1Name} activates Reaction: Sleight of Hand!`],
    };
    expect(didActivateActionOrReaction(base, reactionNext)).toBe(true);
  });

  it('detects power increases and decreases once per transition and ignores turn rollovers', () => {
    let state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 914 });
    const nero = createBoardCharacterFromCard(state, '082', 'player1', 'player1', { slotIndex: 0 });
    state = nero.state;
    const opp1 = createBoardCharacterFromCard(state, '067', 'player2', 'player2', { slotIndex: 0 });
    state = opp1.state;
    const opp2 = createBoardCharacterFromCard(state, '067', 'player2', 'player2', { slotIndex: 1 });
    state = opp2.state;

    const prev: GameState = {
      ...state,
      turnNumber: 2,
      phase: 'MAIN',
      players: {
        ...state.players,
        player1: { ...state.players.player1, board: [nero.character] },
        player2: { ...state.players.player2, board: [opp1.character, opp2.character] },
      },
    };

    // Nero gaining +4 reports increased once
    const afterNeroBuff: GameState = {
      ...prev,
      players: {
        ...prev.players,
        player1: {
          ...prev.players.player1,
          board: [
            {
              ...nero.character,
              permanentPowerMod: nero.character.permanentPowerMod + 4,
            },
          ],
        },
      },
    };
    expect(detectPowerChanges(prev, afterNeroBuff)).toEqual({ increased: true, decreased: false });

    // Lowering two opponent characters simultaneously reports decreased once
    const afterSilverEyed: GameState = {
      ...prev,
      players: {
        ...prev.players,
        player2: {
          ...prev.players.player2,
          board: [
            { ...opp1.character, tempPowerMod: opp1.character.tempPowerMod - 2 },
            { ...opp2.character, tempPowerMod: opp2.character.tempPowerMod - 2 },
          ],
        },
      },
    };
    expect(detectPowerChanges(prev, afterSilverEyed)).toEqual({ increased: false, decreased: true });

    // Turn rollover / end-of-turn cleanup ignores expiring buffs
    const afterTurnRollover: GameState = {
      ...prev,
      turnNumber: 3,
      phase: 'DRAW',
      players: {
        ...prev.players,
        player1: { ...prev.players.player1, board: [nero.character] },
      },
    };
    expect(detectPowerChanges(afterNeroBuff, afterTurnRollover)).toEqual({
      increased: false,
      decreased: false,
    });
  });

  it('validates and builds safe sky-blue Discord match result embeds with leader names', () => {
    expect(formatMatchDuration(763)).toBe('12:43');
    expect(formatMatchDuration(3661)).toBe('1:01:01');
    expect(formatMatchDuration(-5)).toBe('0:00');

    expect(
      isValidDiscordWebhookUrl('https://discord.com/api/webhooks/123456789/abc_DEF-123')
    ).toBe(true);
    expect(
      isValidDiscordWebhookUrl('http://discord.com/api/webhooks/123456789/abc_DEF-123')
    ).toBe(false);
    expect(
      isValidDiscordWebhookUrl('https://evil.example/api/webhooks/123456789/abc')
    ).toBe(false);

    expect(validateMatchResultPayload(null)).toBeNull();
    expect(
      validateMatchResultPayload({
        matchId: 'match_1',
        winnerName: 'Alice',
        loserName: 'Bob',
        playerOneName: 'Alice',
        playerOneLeader: 'Gojo',
        playerTwoName: 'Bob',
        playerTwoLeader: 'Dante',
        durationSeconds: 763,
        turns: 0,
      })
    ).toBeNull();

    const validated = validateMatchResultPayload({
      matchId: 'match_42!@#',
      winnerName: '@everyone *Alice*',
      loserName: 'Bob_2',
      playerOneName: '@everyone *Alice*',
      playerOneLeader: 'Gojo Satoru',
      playerTwoName: 'Bob_2',
      playerTwoLeader: 'Dante',
      durationSeconds: 763,
      turns: 18,
    });
    expect(validated).not.toBeNull();
    expect(validated?.matchId).toBe('match_42');

    const embedBody = buildDiscordMatchResultEmbed(validated!);
    expect(embedBody.allowed_mentions).toEqual({ parse: [] });
    expect(embedBody.embeds).toHaveLength(1);
    const embed = embedBody.embeds[0];
    expect(embed.color).toBe(DISCORD_EMBED_COLOR_SKY);
    expect(embed.author.name).toBe('Core');
    expect(embed.title).toBe('MATCH RESULTS');
    expect(embed.description).toContain('\\@everyone \\*Alice\\*');
    expect(embed.description).toContain('Bob\\_2');
    expect(embed.fields).toEqual([
      {
        name: 'PLAYER ONE',
        value: '\\@everyone \\*Alice\\*\nLeader: Gojo Satoru',
        inline: true,
      },
      {
        name: 'PLAYER TWO',
        value: 'Bob\\_2\nLeader: Dante',
        inline: true,
      },
      {
        name: 'DURATION',
        value: '12:43',
        inline: true,
      },
      {
        name: 'TURNS',
        value: '18',
        inline: true,
      },
    ]);

    expect(sanitizePreferences({}).autoSendMatchResultToDiscord).toBe(false);
    expect(
      sanitizePreferences({ autoSendMatchResultToDiscord: true })
        .autoSendMatchResultToDiscord
    ).toBe(true);
  });
});
