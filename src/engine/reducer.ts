import { getCardById, isCharacterCard } from '@/src/data/cardCatalog';
import {
  MAX_BOARD_SLOTS,
  MAX_CORE_ENERGY,
  MAX_SET_SLOTS,
  allocateInstanceId,
  appendLog,
  applyDamageToCharacter,
  applySimultaneousDamageBatch,
  areAbilitiesNegated,
  canActivateCharacterAbility,
  canCharacterAttackTwice,
  cardNameMatches,
  checkCardPlayCondition,
  checkWinCondition,
  controlsCardMatching,
  createBoardCharacterFromCard,
  dealCoreDamage,
  defeatBoardCharacter,
  drawCards,
  findBoardCharacter,
  gainCoreEnergy,
  getActionCardCost,
  getActiveEffects,
  getCombatDamageValue,
  getEffectiveDefense,
  getEffectiveGenerations,
  getEffectivePower,
  getOpponentId,
  getRemainingDefense,
  hasSansFlash,
  isCharacterUnblockable,
  isCharacterUntargetableByOpponent,
  isInstanceInPlay,
  nextRandom,
  performFormify,
  pickFreeSlotIndex,
  resolveSlotAssignments,
  shuffleWithRng,
} from '@/src/engine/effects';
import {
  CustomMatchRules,
  getEffectiveRules,
  getHandDiscardTarget,
  sanitizeCustomRules,
} from '@/src/engine/customRules';
import {
  BattleDefeatTriggerEntry,
  BoardCharacter,
  CardDefinition,
  CardId,
  Deck,
  GameAction,
  GameState,
  PendingInteraction,
  PendingStackItem,
  PlayerId,
  PlayerState,
  SetCard,
  TurnPhase,
} from '@/src/engine/types';

export const STARTING_CORE_HEALTH = 20;
export const STARTING_CORE_ENERGY = 2;
export const STARTING_HAND_SIZE = 4;
export const HAND_LIMIT_THRESHOLD = 7;
export const HAND_DISCARD_TARGET = 6;
export { MAX_CORE_ENERGY, getOpponentId };
export type { CustomMatchRules };

const PHASE_ORDER: TurnPhase[] = [
  'SETUP',
  'DRAW',
  'MAIN',
  'COMBAT_DECLARE_ATTACKERS',
  'COMBAT_DECLARE_BLOCKERS',
  'COMBAT_DAMAGE',
  'END',
];

export function expandDeckEntries(deck: Deck): CardId[] {
  const cards: CardId[] = [];
  for (const entry of deck.entries) {
    for (let i = 0; i < entry.quantity; i++) {
      cards.push(entry.cardId);
    }
  }
  return cards;
}

function formatPublicLogTargets(state: GameState, targetIds: readonly string[] | undefined): string {
  if (!targetIds || targetIds.length === 0) return '';
  const names: string[] = [];
  for (const tid of targetIds) {
    const onBoard = findBoardCharacter(state, tid);
    if (onBoard) {
      names.push(getCardById(onBoard.char.cardId)?.name ?? tid);
      continue;
    }
    const isPublicCardId =
      state.players.player1.discardPile.includes(tid) ||
      state.players.player2.discardPile.includes(tid) ||
      state.players.player1.removedFromPlay.includes(tid) ||
      state.players.player2.removedFromPlay.includes(tid);
    if (isPublicCardId) {
      const def = getCardById(tid);
      if (def) names.push(def.name);
    }
  }
  return names.length > 0 ? ` → ${names.join(', ')}` : '';
}

export function createGameState(
  player1Deck: Deck,
  player2Deck: Deck,
  options?: {
    player1Name?: string;
    player2Name?: string;
    startingPlayerId?: PlayerId;
    seed?: number;
    turnTimerSeconds?: number | null;
    customRules?: CustomMatchRules;
  }
): GameState {
  const seed = (options?.seed ?? 133742) >>> 0;
  const p1Raw = expandDeckEntries(player1Deck);
  const p2Raw = expandDeckEntries(player2Deck);
  const customRules = options?.customRules
    ? sanitizeCustomRules(options.customRules)
    : undefined;
  const startHealth = customRules ? customRules.startingCoreHealth : STARTING_CORE_HEALTH;
  const rawStartEnergy = customRules ? customRules.startingEnergy : STARTING_CORE_ENERGY;
  const startEnergy =
    customRules && customRules.energyCap !== null
      ? Math.min(rawStartEnergy, customRules.energyCap)
      : rawStartEnergy;
  const openingHandSize = customRules ? customRules.openingHandSize : STARTING_HAND_SIZE;

  const initialPlayer = (
    id: PlayerId,
    name: string,
    leaderId: CardId,
    deckCards: CardId[]
  ): PlayerState => ({
    id,
    name,
    leaderId,
    coreHealth: startHealth,
    coreEnergy: startEnergy,
    deck: deckCards,
    hand: [],
    board: [],
    setRow: [],
    discardPile: [],
    removedFromPlay: [],
    tempRemovedCharacters: [],
    usedOncePerGameAbilities: [],
    lockedHandCardIds: [],
    braveDefeatedLastTurn: false,
    braveDefeatedThisTurn: false,
    pendingUndyneSearchCount: 0,
  });

  const startLog = customRules
    ? `Custom Match started — ${startHealth} Core Health, ${startEnergy} starting Core Energy${
        customRules.energyCap === null ? ' (unlimited cap)' : ` (cap ${customRules.energyCap})`
      }, ${openingHandSize} card${openingHandSize === 1 ? '' : 's'} drawn${
        customRules.allowTurnOneCombat ? ', Turn 1 Combat on' : ''
      }.`
    : 'Match started — 20 Core Health, 2 starting Core Energy, 4 cards drawn.';

  let state: GameState = {
    turnNumber: 1,
    activePlayerId: options?.startingPlayerId ?? 'player1',
    phase: 'SETUP',
    winnerId: null,
    turnTimerSeconds: options?.turnTimerSeconds ?? null,
    ...(customRules ? { customRules } : {}),
    rngState: seed || 1,
    nextInstanceCounter: 0,
    players: {
      player1: initialPlayer(
        'player1',
        options?.player1Name ?? 'You',
        player1Deck.leaderId ?? p1Raw[0] ?? '014',
        p1Raw
      ),
      player2: initialPlayer(
        'player2',
        options?.player2Name ?? 'CPU',
        player2Deck.leaderId ?? p2Raw[0] ?? '048',
        p2Raw
      ),
    },
    pendingAttack: [],
    activeResolvingCard: null,
    lastUndoablePlay: null,
    responseWindow: null,
    pendingInteraction: null,
    lastEvent: null,
    lastTutorReveal: null,
    log: [startLog],
  };

  const s1 = shuffleWithRng(state.players.player1.deck, state);
  state = {
    ...s1.state,
    players: {
      ...s1.state.players,
      player1: { ...s1.state.players.player1, deck: s1.shuffled },
    },
  };
  const s2 = shuffleWithRng(state.players.player2.deck, state);
  state = {
    ...s2.state,
    players: {
      ...s2.state.players,
      player2: { ...s2.state.players.player2, deck: s2.shuffled },
    },
  };

  if (openingHandSize > 0) {
    state = drawCards(state, 'player1', openingHandSize);
    state = drawCards(state, 'player2', openingHandSize);
  }

  return state;
}

function recordTutorReveal(
  state: GameState,
  playerId: PlayerId,
  cardIds: CardId[],
  sourceCardId?: CardId
): GameState {
  if (cardIds.length === 0) return state;
  return {
    ...state,
    lastTutorReveal: {
      id: (state.lastTutorReveal?.id ?? 0) + 1,
      playerId,
      cardIds,
      sourceCardId,
    },
  };
}

export function getNextPhase(
  current: TurnPhase,
  turnNumber: number,
  allowTurnOneCombat = false
): TurnPhase {
  // Rulebook p.3: "There is no Combat, Block, or Damage step on the first turn."
  if (turnNumber === 1 && current === 'MAIN' && !allowTurnOneCombat) {
    return 'END';
  }
  const idx = PHASE_ORDER.indexOf(current);
  if (idx === -1 || idx === PHASE_ORDER.length - 1) {
    return 'SETUP';
  }
  return PHASE_ORDER[idx + 1];
}

export function isReactionActivatable(
  state: GameState,
  playerId: PlayerId,
  setCard: SetCard
): boolean {
  const card = getCardById(setCard.cardId);
  if (!card || card.type !== 'Reaction Card') return false;
  // User clarification: Reaction cards only become activatable after the turn they're set/played.
  if (setCard.turnSet >= state.turnNumber) return false;
  if ((card.cost ?? 0) > state.players[playerId].coreEnergy) return false;

  const opp = state.players[getOpponentId(playerId)];
  const player = state.players[playerId];

  switch (card.id) {
    case '006':
      return (
        state.pendingAttack.length > 0 &&
        opp.board.some(
          (c) =>
            state.pendingAttack.some((a) => a.attackerInstanceId === c.instanceId) &&
            !isCharacterUntargetableByOpponent(state, c, playerId)
        )
      );
    case '007':
      // Sleight of Hand triggers on WOULD_BE_DEFEATED
      return false;
    case '012':
      return player.board.some((c) => getCardById(c.cardId)?.class === 'Tough');
    case '020':
      return checkCardPlayCondition(state, playerId, card);
    case '061':
      return (
        state.pendingAttack.length > 0 &&
        opp.board.some(
          (c) =>
            state.pendingAttack.some((a) => a.attackerInstanceId === c.instanceId) &&
            !isCharacterUntargetableByOpponent(state, c, playerId)
        )
      );
    case '072':
      return state.pendingAttack.some((a) =>
        a.blockerInstanceIds.some(
          (bid) => player.board.find((c) => c.instanceId === bid)?.cardId === '065'
        )
      );
    case '073':
      return checkCardPlayCondition(state, playerId, card);
    default:
      return false;
  }
}

export function canPlayActionCardNow(
  state: GameState,
  playerId: PlayerId,
  card: CardDefinition,
  options?: { fromSet?: boolean }
): boolean {
  if (card.type !== 'Action Card') return false;
  const me = state.players[playerId];
  const opp = state.players[getOpponentId(playerId)];
  const isPlayerTurn = state.activePlayerId === playerId;

  if (!options?.fromSet && me.setRow.length >= MAX_SET_SLOTS) return false;

  const isFormifyInstant = card.id === '001' && isPlayerTurn;
  const isSansInstant = card.series === 'Undertale' && hasSansFlash(state, playerId);
  if (state.responseWindow) {
    if (state.responseWindow.priorityPlayerId !== playerId || (!isFormifyInstant && !isSansInstant)) {
      return false;
    }
  } else if (!isFormifyInstant && !isSansInstant) {
    if (!isPlayerTurn || state.phase !== 'MAIN') return false;
  }

  if (card.id === '001') {
    return me.hand.some((cid) => {
      const fc = getCardById(cid);
      return (
        fc &&
        fc.type === 'Character Form' &&
        (fc.cost ?? 99) <= me.coreEnergy &&
        me.board.some((b) => {
          const bc = getCardById(b.cardId);
          return bc && bc.type === 'Core Character' && bc.name === fc.formOf;
        })
      );
    });
  }
  if (card.id === '004') {
    return me.discardPile.some((cid) => {
      const fc = getCardById(cid);
      return (
        fc &&
        fc.type === 'Character Form' &&
        (fc.cost ?? 99) + 2 <= me.coreEnergy &&
        me.board.some((b) => {
          const bc = getCardById(b.cardId);
          return bc && bc.type === 'Core Character' && bc.name === fc.formOf;
        })
      );
    });
  }
  if (card.id === '070') {
    return ['068', '069'].some((fid) => {
      const fc = getCardById(fid);
      return (
        fc &&
        (me.hand.includes(fid) || me.deck.includes(fid)) &&
        (fc.cost ?? 99) <= me.coreEnergy &&
        me.board.some((b) => b.cardId === '062')
      );
    });
  }
  if (card.id === '087') {
    return ['085', '086'].some((fid) => {
      const fc = getCardById(fid);
      return (
        fc &&
        (me.hand.includes(fid) || me.deck.includes(fid)) &&
        (fc.cost ?? 99) <= me.coreEnergy &&
        me.board.some((b) => {
          const bc = getCardById(b.cardId);
          return bc?.type === 'Core Character' && bc.name === fc.formOf;
        })
      );
    });
  }
  if (card.id === '013') {
    return me.coreEnergy >= 1 && me.board.some((c) => getCardById(c.cardId)?.class === 'Strong');
  }

  const cost = getActionCardCost(state, playerId, card);
  if (cost === null || me.coreEnergy < cost) return false;

  if (card.id === '002') {
    return (
      me.board.length < MAX_BOARD_SLOTS &&
      me.discardPile.some((cid) => getCardById(cid)?.type === 'Core Character')
    );
  }
  if (card.id === '003') return me.board.some((c) => c.tapped);
  if (card.id === '005') {
    return me.discardPile.some((cid) => {
      const dc = getCardById(cid);
      return dc && (dc.type === 'Action Card' || dc.type === 'Reaction Card');
    });
  }
  if (card.id === '008') return me.board.some((c) => getCardById(c.cardId)?.class === 'Brave');
  if (card.id === '010') return me.board.some((c) => getCardById(c.cardId)?.class === 'Fast');
  if (card.id === '026') {
    return (
      me.board.some((c) => getCardById(c.cardId)?.name.includes('Light Yagami')) &&
      opp.board.some((c) => !isCharacterUntargetableByOpponent(state, c, playerId))
    );
  }
  if (card.id === '027') {
    return (
      me.board.length > 0 ||
      opp.board.some((c) => !isCharacterUntargetableByOpponent(state, c, playerId))
    );
  }
  if (card.id === '036') return me.board.length > 0;
  if (card.id === '045') {
    return (
      (me.hand.includes('044') || me.deck.includes('044')) &&
      me.board.some((c) => {
        const bc = getCardById(c.cardId);
        return bc?.type === 'Core Character' && bc.name === 'Yuji Itadori';
      })
    );
  }
  if (card.id === '046') {
    return (
      me.board.some((c) => getCardById(c.cardId)?.class === 'Strong') &&
      opp.board.some((c) => !isCharacterUntargetableByOpponent(state, c, playerId))
    );
  }
  if (card.id === '047') {
    return (
      me.board.some((c) => getCardById(c.cardId)?.series === 'Jujutsu Kaisen') &&
      opp.board.some((c) => !isCharacterUntargetableByOpponent(state, c, playerId))
    );
  }
  if (card.id === '055') {
    return me.discardPile.some((cid) => {
      const dc = getCardById(cid);
      return dc && isCharacterCard(dc) && dc.series === 'Attack on Titan';
    });
  }
  if (card.id === '060') return me.board.some((c) => getCardById(c.cardId)?.series === 'SIKTC');
  if (card.id === '078' || card.id === '080') {
    return opp.board.some((c) => !isCharacterUntargetableByOpponent(state, c, playerId));
  }
  if (card.id === '088') {
    return me.board.some((c) => getCardById(c.cardId)?.series === 'Devil May Cry');
  }
  return checkCardPlayCondition(state, playerId, card);
}

export function isSetCardActivatable(
  state: GameState,
  playerId: PlayerId,
  setCard: SetCard
): boolean {
  const card = getCardById(setCard.cardId);
  if (!card) return false;
  if (card.type === 'Reaction Card') {
    return isReactionActivatable(state, playerId, setCard);
  }
  if (card.type === 'Action Card') {
    return canPlayActionCardNow(state, playerId, card, { fromSet: true });
  }
  return false;
}

export function hasAnyLegalBlocker(state: GameState, defenderId: PlayerId): boolean {
  const defenderBoard = state.players[defenderId].board;
  const hasEligibleBlocker = defenderBoard.some(
    (c) => (!c.tapped && !c.exhausted) || Boolean(c.canBlockTappedOrExhaustedThisTurn)
  );
  if (!hasEligibleBlocker) return false;
  const attackerBoard = state.players[getOpponentId(defenderId)].board;
  return state.pendingAttack.some((entry) => {
    const atk = attackerBoard.find((c) => c.instanceId === entry.attackerInstanceId);
    return Boolean(atk && !isCharacterUnblockable(state, atk));
  });
}

export function hasAnyLegalResponse(
  state: GameState,
  responderId: PlayerId,
  upcomingStackItem?: PendingStackItem
): boolean {
  const checkState: GameState =
    upcomingStackItem && !state.responseWindow
      ? {
          ...state,
          responseWindow: {
            id: 'rw_preview',
            openedByAction: upcomingStackItem,
            stack: [upcomingStackItem],
            priorityPlayerId: responderId,
            consecutivePasses: 1,
          },
        }
      : state;

  const p = checkState.players[responderId];

  // 1. Activatable set Reactions and legally playable instant set Actions (e.g. Formify on own turn, Sans Flash)
  if (p.setRow.some((sc) => isSetCardActivatable(checkState, responderId, sc))) {
    return true;
  }

  // 2. Ready Snap abilities
  for (const char of p.board) {
    if (char.tapped || char.exhausted || areAbilitiesNegated(checkState, char)) continue;
    for (const eff of getActiveEffects(checkState, char)) {
      if (eff.trigger !== 'SNAP') continue;
      if (eff.id === '022_a_plus_student') return true;
      if (eff.id === '030_aura_share' && p.board.length > 1) return true;
      if (
        eff.id === '034_silver_eyes' &&
        checkState.players[getOpponentId(responderId)].board.length > 0
      ) {
        return true;
      }
      if (eff.id === '049_stand_back' && p.board.length > 0) return true;
      if (
        (eff.id === '023_confinement' || eff.id === '083_judgement_cut') &&
        checkState.pendingAttack.length > 0
      ) {
        return true;
      }
    }
  }

  // 3. Sans Flash: Undertale Action cards in hand
  if (hasSansFlash(checkState, responderId) && p.setRow.length < MAX_SET_SLOTS) {
    const oppBoard = checkState.players[getOpponentId(responderId)].board;
    const hasLegalOppTarget = oppBoard.some(
      (ch) => !isCharacterUntargetableByOpponent(checkState, ch, responderId)
    );
    const playableUndertale = p.hand.some((cid) => {
      if (p.lockedHandCardIds.includes(cid)) return false;
      const c = getCardById(cid);
      if (!c || c.type !== 'Action Card' || c.series !== 'Undertale') return false;
      if ((c.id === '078' || c.id === '080') && !hasLegalOppTarget) return false;
      const cost = getActionCardCost(checkState, responderId, c);
      return cost !== null && cost <= p.coreEnergy;
    });
    if (playableUndertale) return true;
  }

  // 4. 084 Kyrie (While Fallen): respond to incoming non-combat damage Actions or Abilities
  if (
    upcomingStackItem &&
    upcomingStackItem.sourcePlayerId !== responderId &&
    p.discardPile.includes('084') &&
    p.coreEnergy >= 1 &&
    p.usedKyrieOnTurnNumber !== checkState.turnNumber &&
    p.board.length > 0
  ) {
    const isDamageAction =
      upcomingStackItem.kind === 'PLAY_ACTION' &&
      (upcomingStackItem.cardId === '037' ||
        upcomingStackItem.cardId === '046' ||
        upcomingStackItem.cardId === '078' ||
        upcomingStackItem.cardId === '079');
    const isDamageAbility =
      upcomingStackItem.kind === 'ACTIVATE_ABILITY' &&
      (upcomingStackItem.abilityId === '029_scythe_form' ||
        upcomingStackItem.abilityId === '044_dismantle' ||
        upcomingStackItem.abilityId === '056_cut_down' ||
        upcomingStackItem.abilityId === '059_one_more_scar' ||
        upcomingStackItem.abilityId === '077_spear_of_justice' ||
        upcomingStackItem.abilityId === '083_judgement_cut');
    if (isDamageAction || isDamageAbility) {
      const targetId =
        upcomingStackItem.cardId === '046'
          ? upcomingStackItem.targetIds?.[1]
          : upcomingStackItem.targetIds?.[0];
      const targetedChar = targetId ? p.board.find((c) => c.instanceId === targetId) : undefined;
      if (targetedChar) {
        if (!targetedChar.preventAllDamageThisTurn) return true;
      } else if (p.board.some((c) => !c.preventAllDamageThisTurn)) {
        return true;
      }
    }
  }

  return false;
}

function executeSetupStep(state: GameState): GameState {
  const activeId = state.activePlayerId;
  const player = state.players[activeId];
  const oppId = getOpponentId(activeId);
  const opp = state.players[oppId];

  let next = state;

  // 1. Return temporarily removed characters (086 Vergil DT Teleport)
  const returning: BoardCharacter[] = [];
  const remainingTemp = [];
  for (const tr of player.tempRemovedCharacters) {
    if (tr.returnAtStartOfPlayerTurn === activeId && next.turnNumber >= tr.minTurnNumber) {
      returning.push({ ...tr.character, currentDamage: 0 });
    } else {
      remainingTemp.push(tr);
    }
  }
  let nextBoard = [...player.board];
  let nextDiscard = [...player.discardPile];
  for (const ret of returning) {
    if (nextBoard.length < MAX_BOARD_SLOTS) {
      nextBoard.push({
        ...ret,
        slotIndex: pickFreeSlotIndex(nextBoard, MAX_BOARD_SLOTS, ret.slotIndex),
      });
      next = appendLog(
        next,
        `${getCardById(ret.cardId)?.name ?? 'Character'} returns to ${player.name}'s board from Teleport.`
      );
    } else {
      nextDiscard.push(ret.cardId);
      if (ret.baseCoreCardId) nextDiscard.push(ret.baseCoreCardId);
    }
  }

  // Also check if opponent has tempRemovedCharacters waiting to return on activeId's turn start
  const oppReturning: BoardCharacter[] = [];
  const oppRemainingTemp = [];
  for (const tr of opp.tempRemovedCharacters) {
    if (tr.returnAtStartOfPlayerTurn === activeId && next.turnNumber >= tr.minTurnNumber) {
      oppReturning.push({ ...tr.character, currentDamage: 0 });
    } else {
      oppRemainingTemp.push(tr);
    }
  }
  let oppNextBoard = [...opp.board];
  let oppNextDiscard = [...opp.discardPile];
  for (const ret of oppReturning) {
    if (oppNextBoard.length < MAX_BOARD_SLOTS) {
      oppNextBoard.push({
        ...ret,
        slotIndex: pickFreeSlotIndex(oppNextBoard, MAX_BOARD_SLOTS, ret.slotIndex),
      });
      next = appendLog(
        next,
        `${getCardById(ret.cardId)?.name ?? 'Character'} returns to ${opp.name}'s board from Teleport.`
      );
    } else {
      oppNextDiscard.push(ret.cardId);
      if (ret.baseCoreCardId) oppNextDiscard.push(ret.baseCoreCardId);
    }
  }

  // 2. Untap (respecting freezeUntapCount), remove exhausted, reset defense, clear expired until-next-turn buffs
  const untapTriggers: BoardCharacter[] = [];
  nextBoard = nextBoard.map((c) => {
    let tapped = c.tapped;
    let freezeUntapCount = c.freezeUntapCount;
    if (tapped) {
      if (freezeUntapCount > 0) {
        freezeUntapCount -= 1;
      } else {
        tapped = false;
        untapTriggers.push(c);
      }
    }
    return {
      ...c,
      tapped,
      freezeUntapCount,
      exhausted: false,
      attacksMadeThisTurn: 0,
      currentDamage: 0,
      usedOncePerTurnAbilities: [],
      nextTurnPowerMod: c.nextTurnBuffOwnerId === activeId ? 0 : c.nextTurnPowerMod,
      nextTurnDefenseMod: c.nextTurnBuffOwnerId === activeId ? 0 : c.nextTurnDefenseMod,
      nextTurnBuffOwnerId: c.nextTurnBuffOwnerId === activeId ? undefined : c.nextTurnBuffOwnerId,
      unblockableUntilNextTurnOwnerId:
        c.unblockableUntilNextTurnOwnerId === activeId ? undefined : c.unblockableUntilNextTurnOwnerId,
      untargetableUntilNextTurnOwnerId:
        c.untargetableUntilNextTurnOwnerId === activeId
          ? undefined
          : c.untargetableUntilNextTurnOwnerId,
    };
  });

  // Clear opponent's until-next-turn locks/unblockable tied to activeId
  oppNextBoard = oppNextBoard.map((c) => ({
    ...c,
    unblockableUntilNextTurnOwnerId:
      c.unblockableUntilNextTurnOwnerId === activeId ? undefined : c.unblockableUntilNextTurnOwnerId,
    untargetableUntilNextTurnOwnerId:
      c.untargetableUntilNextTurnOwnerId === activeId
        ? undefined
        : c.untargetableUntilNextTurnOwnerId,
  }));

  // 3. Calculate Core Energy gain (base energy per turn + sum of printed energy from characters controlled)
  const rules = getEffectiveRules(next);
  let energyGain = rules.baseEnergyPerTurn;
  for (const c of nextBoard) {
    energyGain += getEffectiveGenerations(next, c);
  }
  const nextEnergy =
    rules.energyCap === null
      ? player.coreEnergy + energyGain
      : Math.min(rules.energyCap, player.coreEnergy + energyGain);
  const capLabel = rules.energyCap === null ? '∞' : `${rules.energyCap}`;

  // Unlock opponent hand cards locked until activeId's next turn (025 Shinigami Eyes)
  const unlockedOppHandIds = opp.lockedHandCardIds.filter(() => false);

  next = {
    ...next,
    lastUndoablePlay: null,
    players: {
      ...next.players,
      [activeId]: {
        ...player,
        coreEnergy: nextEnergy,
        board: nextBoard,
        discardPile: nextDiscard,
        tempRemovedCharacters: remainingTemp,
        braveDefeatedLastTurn:
          player.braveDefeatedLastTurn ||
          player.braveDefeatedThisTurn ||
          opp.braveDefeatedThisTurn,
        braveDefeatedThisTurn: false,
      },
      [oppId]: {
        ...opp,
        board: oppNextBoard,
        discardPile: oppNextDiscard,
        tempRemovedCharacters: oppRemainingTemp,
        lockedHandCardIds: unlockedOppHandIds,
        braveDefeatedThisTurn: false,
      },
    },
    lastEvent: {
      id: next.nextInstanceCounter + 1,
      type: 'GAIN_ENERGY',
      playerId: activeId,
      amount: nextEnergy - player.coreEnergy,
      summary: `${player.name} gains +${energyGain} Core Energy (${nextEnergy}/${capLabel})`,
    },
  };
  next = appendLog(
    next,
    `${player.name} Setup: untap, +${energyGain} Core Energy (${nextEnergy}/${capLabel}), Defense reset.`
  );

  // 4. Empty deck penalty: lose 2 Core Health in each Startup/Setup phase when deck has 0 cards
  if (next.players[activeId].deck.length === 0) {
    next = dealCoreDamage(next, activeId, 2, '0 cards remaining in deck');
    if (next.winnerId) return next;
  }

  // 5. Trigger UNTAP abilities (018 Chloe Price (Ariel) Costar)
  for (const ch of untapTriggers) {
    if (
      ch.cardId === '018' &&
      !areAbilitiesNegated(next, ch) &&
      !controlsCardMatching(next, activeId, (c) => cardNameMatches(c, 'Rachel Amber'))
    ) {
      const rachelIdx = next.players[activeId].deck.findIndex((cid) => cid === '019');
      if (rachelIdx !== -1) {
        const deckCopy = [...next.players[activeId].deck];
        const [rachelCard] = deckCopy.splice(rachelIdx, 1);
        const shuf = shuffleWithRng(deckCopy, next);
        next = shuf.state;
        next = {
          ...next,
          players: {
            ...next.players,
            [activeId]: {
              ...next.players[activeId],
              deck: shuf.shuffled,
              hand: [...next.players[activeId].hand, rachelCard],
            },
          },
        };
        next = recordTutorReveal(next, activeId, [rachelCard], '018');
        next = appendLog(
          next,
          `Chloe Price (Ariel)'s Costar triggers on Untap — added Rachel Amber to hand!`
        );
      }
    }
  }

  return next;
}

function executeEndStepCleanup(state: GameState): GameState {
  let next = state;
  const activeId = next.activePlayerId;

  // 1. Handle Enchain (045) revert for Ryomen Sukuna (Vessel)
  for (const pid of ['player1', 'player2'] as PlayerId[]) {
    const enchained = next.players[pid].board.filter((c) => c.enchainRevertAtEndOfTurn);
    for (const ch of enchained) {
      if (ch.cardId === '044') {
        const baseId = ch.baseCoreCardId ?? '039';
        const reverted: BoardCharacter = {
          ...ch,
          cardId: baseId,
          baseCoreCardId: undefined,
          currentDamage: 0,
          enchainRevertAtEndOfTurn: false,
        };
        const shuf = shuffleWithRng([...next.players[ch.ownerId].deck, '044'], next);
        next = shuf.state;
        next = {
          ...next,
          players: {
            ...next.players,
            [pid]: {
              ...next.players[pid],
              board: next.players[pid].board.map((b) =>
                b.instanceId === ch.instanceId ? reverted : b
              ),
            },
          },
        };
        next = {
          ...next,
          players: {
            ...next.players,
            [ch.ownerId]: {
              ...next.players[ch.ownerId],
              deck: shuf.shuffled,
            },
          },
        };
        next = appendLog(
          next,
          `Enchain ends: Ryomen Sukuna (Vessel) reverts to ${
            getCardById(baseId)?.name ?? 'Core Character'
          } and shuffles into deck.`
        );
      }
    }
  }

  // 2. Defeat temporary resurrected characters (017 Max Caulfield (Adult))
  for (const pid of ['player1', 'player2'] as PlayerId[]) {
    const tempDefeat = next.players[pid].board.filter((c) => c.defeatAtEndOfTurn);
    for (const ch of tempDefeat) {
      next = defeatBoardCharacter(next, ch.instanceId, { reason: 'Photo Jump end-of-turn' });
    }
  }

  // 3. Undyne end-of-turn search (076: triggers even from discard pile if attacked this turn)
  for (const pid of ['player1', 'player2'] as PlayerId[]) {
    const count = next.players[pid].pendingUndyneSearchCount;
    if (count > 0) {
      let p = next.players[pid];
      const tutoredIds: CardId[] = [];
      for (let i = 0; i < count; i++) {
        const idx = p.deck.indexOf('077');
        if (idx !== -1) {
          const nextDeck = [...p.deck];
          const [card] = nextDeck.splice(idx, 1);
          const shuf = shuffleWithRng(nextDeck, next);
          next = shuf.state;
          tutoredIds.push(card);
          p = {
            ...next.players[pid],
            deck: shuf.shuffled,
            hand: [...p.hand, card],
          };
          next = appendLog(
            next,
            `Undyne's Unbreakable Determination triggers — ${p.name} adds Undyne (True Hero) to hand!`
          );
        }
      }
      next = {
        ...next,
        players: {
          ...next.players,
          [pid]: {
            ...p,
            pendingUndyneSearchCount: 0,
          },
        },
      };
      next = recordTutorReveal(next, pid, tutoredIds, '076');
    }
  }

  // 4. Clear THIS_TURN buffs, unblockable, damage prevention, and end-of-turn ability negation
  for (const pid of ['player1', 'player2'] as PlayerId[]) {
    const p = next.players[pid];
    next = {
      ...next,
      players: {
        ...next.players,
        [pid]: {
          ...p,
          board: p.board.map((c) => ({
            ...c,
            tempPowerMod: 0,
            tempDefenseMod: 0,
            unblockableThisTurn: false,
            preventAllDamageThisTurn: false,
            canBlockTappedOrExhaustedThisTurn: false,
            abilitiesNegatedUntilEndOfTurn: false,
            abilitiesNegatedUntilTurnNumber:
              c.abilitiesNegatedUntilTurnNumber !== undefined &&
              next.turnNumber >= c.abilitiesNegatedUntilTurnNumber
                ? undefined
                : c.abilitiesNegatedUntilTurnNumber,
          })),
        },
      },
    };
  }

  // Update braveDefeatedLastTurn for the upcoming active player before flipping turn
  const nextActive = getOpponentId(activeId);
  const anyBraveDefeatedThisTurn =
    next.players.player1.braveDefeatedThisTurn || next.players.player2.braveDefeatedThisTurn;
  next = {
    ...next,
    players: {
      ...next.players,
      [activeId]: {
        ...next.players[activeId],
        braveDefeatedThisTurn: false,
      },
      [nextActive]: {
        ...next.players[nextActive],
        braveDefeatedLastTurn: anyBraveDefeatedThisTurn,
        braveDefeatedThisTurn: false,
      },
    },
  };

  return next;
}

function resolveEffectByCardId(
  state: GameState,
  playerId: PlayerId,
  card: CardDefinition,
  item: PendingStackItem,
  resolvingStack?: PendingStackItem[]
): GameState {
  let next = state;
  const player = next.players[playerId];
  const oppId = getOpponentId(playerId);
  const opp = next.players[oppId];
  const targetIds = item.targetIds ?? [];

  switch (card.id) {
    case '001': {
      // Formify from hand onto Core Character
      const formId = targetIds[0];
      const baseId = targetIds[1];
      return performFormify(next, playerId, formId, baseId, 'hand');
    }
    case '002': {
      // Reanimation: resurrect fallen Core Character tapped
      const fallenId = targetIds[0];
      const idx = player.discardPile.lastIndexOf(fallenId);
      if (idx === -1 || player.board.length >= MAX_BOARD_SLOTS) return next;
      const nextDiscard = [...player.discardPile];
      nextDiscard.splice(idx, 1);
      const created = createBoardCharacterFromCard(next, fallenId, playerId, playerId, {
        tapped: true,
        slotIndex: pickFreeSlotIndex(player.board, MAX_BOARD_SLOTS),
      });
      next = created.state;
      next = {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...next.players[playerId],
            discardPile: nextDiscard,
            board: [...next.players[playerId].board, created.character],
          },
        },
      };
      return appendLog(
        next,
        `${player.name} resurrects ${getCardById(fallenId)?.name ?? fallenId} tapped.`
      );
    }
    case '003': {
      const targetId = targetIds[0];
      return {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === targetId ? { ...c, tapped: false } : c
            ),
          },
        },
      };
    }
    case '004': {
      // Hand-Me-Down: fallen Character Form onto Core Character
      const formId = targetIds[0];
      const baseId = targetIds[1];
      return performFormify(next, playerId, formId, baseId, 'discard');
    }
    case '005': {
      // Power of the Ancestors: add up to 3 Action/Reaction cards from discard pile to hand
      const nextDiscard = [...player.discardPile];
      const added: CardId[] = [];
      for (const cid of targetIds.slice(0, 3)) {
        const idx = nextDiscard.lastIndexOf(cid);
        if (idx !== -1) {
          nextDiscard.splice(idx, 1);
          added.push(cid);
        }
      }
      next = {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            discardPile: nextDiscard,
            hand: [...player.hand, ...added],
          },
        },
      };
      const addedNames = added.map((cid) => getCardById(cid)?.name ?? cid);
      return appendLog(
        next,
        addedNames.length > 0
          ? `${player.name} returned ${addedNames.join(', ')} from discard to hand (Power of the Ancestors).`
          : `${player.name} returned 0 Action/Reaction cards to hand (Power of the Ancestors).`
      );
    }
    case '006': {
      // The Fang of Leviathan: tap & freeze opponent attacking character
      const targetId = targetIds[0];
      next = {
        ...next,
        players: {
          ...next.players,
          [oppId]: {
            ...opp,
            board: opp.board.map((c) =>
              c.instanceId === targetId
                ? { ...c, tapped: true, freezeUntapCount: c.freezeUntapCount + 1 }
                : c
            ),
          },
        },
        pendingAttack: next.pendingAttack.filter((a) => a.attackerInstanceId !== targetId),
      };
      return appendLog(next, `The Fang of Leviathan taps and freezes the attacking character!`);
    }
    case '008': {
      // Bravado: Brave character can't be blocked this turn
      const targetId = targetIds[0];
      return {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === targetId ? { ...c, unblockableThisTurn: true } : c
            ),
          },
        },
      };
    }
    case '009': {
      // Expert Planning: if you control a Smart character, draw 2
      if (controlsCardMatching(next, playerId, (c) => c.class === 'Smart')) {
        next = drawCards(next, playerId, 2);
        return appendLog(next, `${player.name} draws 2 cards via Expert Planning.`);
      }
      return next;
    }
    case '010': {
      // Blink and You'll Miss It: Fast character deals Power damage to defending player even if blocked, until it dies
      const targetId = targetIds[0];
      return {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === targetId ? { ...c, blinkDirectDamageActive: true } : c
            ),
          },
        },
      };
    }
    case '011': {
      // Law of Nature: Choose Brave->search Cowardly OR Cowardly->search Brave
      const controlsBrave = controlsCardMatching(next, playerId, (c) => c.class === 'Brave');
      const controlsCowardly = controlsCardMatching(next, playerId, (c) => c.class === 'Cowardly');
      const branch =
        item.branchIndex !== undefined
          ? item.branchIndex
          : controlsBrave
            ? 0
            : controlsCowardly
              ? 1
              : -1;
      const wantedClass = branch === 0 ? 'Cowardly' : branch === 1 ? 'Brave' : null;
      if (!wantedClass) return next;
      if ((branch === 0 && !controlsBrave) || (branch === 1 && !controlsCowardly)) return next;

      const candidates = Array.from(
        new Set(
          player.deck.filter((cid) => {
            const c = getCardById(cid);
            return c && isCharacterCard(c) && c.class === wantedClass;
          })
        )
      );
      if (candidates.length === 0) {
        return appendLog(next, `No ${wantedClass} characters remaining in deck.`);
      }
      if (targetIds[0] && candidates.includes(targetIds[0])) {
        const deckCopy = [...player.deck];
        const idx = deckCopy.indexOf(targetIds[0]);
        deckCopy.splice(idx, 1);
        const shuf = shuffleWithRng(deckCopy, next);
        next = shuf.state;
        next = {
          ...next,
          players: {
            ...next.players,
            [playerId]: {
              ...next.players[playerId],
              deck: shuf.shuffled,
              hand: [...next.players[playerId].hand, targetIds[0]],
            },
          },
        };
        next = recordTutorReveal(next, playerId, [targetIds[0]], '011');
        return appendLog(
          next,
          `${player.name} searched ${getCardById(targetIds[0])?.name ?? targetIds[0]} from deck.`
        );
      }
      return {
        ...next,
        pendingInteraction: {
          id: `int_${next.nextInstanceCounter + 1}`,
          kind: 'SEARCH_DECK',
          playerId,
          sourceCardId: '011',
          title: 'Law of Nature',
          description: `Add a ${wantedClass} character from your deck to your hand.`,
          candidateIds: candidates,
          minSelect: 1,
          maxSelect: 1,
        },
      };
    }
    case '012': {
      // Body Guard: Tough character may block this turn even if tapped or exhausted
      const targetId = targetIds[0];
      return {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === targetId
                ? { ...c, canBlockTappedOrExhaustedThisTurn: true }
                : c
            ),
          },
        },
      };
    }
    case '013': {
      // Over-Power: Strong character gets +X Power until end of turn
      const targetId = targetIds[0];
      const x = item.chosenCost ?? 0;
      return {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === targetId ? { ...c, tempPowerMod: c.tempPowerMod + x } : c
            ),
          },
        },
      };
    }
    case '020': {
      // Rewind Time: meta counterspell — undo opponent's last action (attacks, actions, reactions, abilities, or character plays)
      const activeStack = resolvingStack ?? next.responseWindow?.stack;
      if (activeStack) {
        for (let i = activeStack.length - 1; i >= 0; i--) {
          const target = activeStack[i];
          if (
            target.id !== item.id &&
            target.sourcePlayerId !== playerId &&
            !target.countered &&
            target.kind !== 'COMBAT_DAMAGE_STEP' &&
            target.cardId !== '047'
          ) {
            activeStack[i] = { ...target, countered: true };
            if (target.kind === 'DECLARE_ATTACK') {
              next = {
                ...next,
                pendingAttack: [],
                phase: 'END',
              };
              next = appendLog(next, `Rewind Time counters and undoes the attack!`);
            } else if (target.kind === 'PLAY_CHARACTER' && target.sourceInstanceId && target.cardId) {
              const targetOwner = next.players[target.sourcePlayerId];
              if (targetOwner.board.some((c) => c.instanceId === target.sourceInstanceId)) {
                next = {
                  ...next,
                  lastUndoablePlay: null,
                  players: {
                    ...next.players,
                    [target.sourcePlayerId]: {
                      ...targetOwner,
                      board: targetOwner.board.filter((c) => c.instanceId !== target.sourceInstanceId),
                      hand: [...targetOwner.hand, target.cardId],
                    },
                  },
                };
              }
              next = appendLog(
                next,
                `Rewind Time undoes ${getCardById(target.cardId)?.name ?? 'Character'} and returns it to opponent's hand.`
              );
            } else {
              next = appendLog(
                next,
                `Rewind Time counters ${
                  target.cardId ? getCardById(target.cardId)?.name ?? target.kind : target.kind
                }!`
              );
            }
            break;
          }
        }
        return next;
      }
      if (next.lastUndoablePlay && next.lastUndoablePlay.playerId !== playerId) {
        const undo = next.lastUndoablePlay;
        const targetOwner = next.players[undo.playerId];
        if (targetOwner.board.some((c) => c.instanceId === undo.instanceId)) {
          next = {
            ...next,
            lastUndoablePlay: null,
            players: {
              ...next.players,
              [undo.playerId]: {
                ...targetOwner,
                board: targetOwner.board.filter((c) => c.instanceId !== undo.instanceId),
                hand: [...targetOwner.hand, undo.cardId],
              },
            },
          };
          return appendLog(
            next,
            `Rewind Time returns ${getCardById(undo.cardId)?.name ?? 'Character'} to opponent's hand.`
          );
        }
      }
      return next;
    }
    case '021': {
      // Polarized: Choose return all fallen characters to hand OR defeat all Character Forms opponent controls
      const branch = item.branchIndex ?? 0;
      if (branch === 0) {
        const fallenChars = player.discardPile.filter((cid) => {
          const c = getCardById(cid);
          return c && isCharacterCard(c);
        });
        const remainingDiscard = player.discardPile.filter((cid) => {
          const c = getCardById(cid);
          return !(c && isCharacterCard(c));
        });
        next = {
          ...next,
          players: {
            ...next.players,
            [playerId]: {
              ...player,
              discardPile: remainingDiscard,
              hand: [...player.hand, ...fallenChars],
            },
          },
        };
        return appendLog(
          next,
          `Polarized returns ${fallenChars.length} fallen character(s) to hand.`
        );
      }
      const forms = opp.board.filter((c) => getCardById(c.cardId)?.type === 'Character Form');
      for (const f of forms) {
        next = defeatBoardCharacter(next, f.instanceId, { reason: 'Polarized' });
      }
      return next;
    }
    case '026': {
      // The Death Note: defeat opponent character
      const targetId = targetIds[0];
      return defeatBoardCharacter(next, targetId, { reason: 'The Death Note' });
    }
    case '027': {
      // Rewritten: Return a character to owner's hand; Character Form returns as its Core Character instead (Form card discarded)
      const targetId = targetIds[0];
      const found = findBoardCharacter(next, targetId);
      if (!found) return next;
      const { playerId: controllerId, char } = found;
      const owner = next.players[char.ownerId];
      const returnCardId = char.baseCoreCardId ?? char.cardId;
      const nextDiscard =
        char.baseCoreCardId !== undefined ? [...owner.discardPile, char.cardId] : owner.discardPile;

      next = {
        ...next,
        players: {
          ...next.players,
          [controllerId]: {
            ...next.players[controllerId],
            board: next.players[controllerId].board.filter((c) => c.instanceId !== targetId),
          },
        },
        pendingAttack: next.pendingAttack
          .filter((a) => a.attackerInstanceId !== targetId)
          .map((a) => ({
            ...a,
            blockerInstanceIds: a.blockerInstanceIds.filter((id) => id !== targetId),
          })),
      };
      next = {
        ...next,
        players: {
          ...next.players,
          [char.ownerId]: {
            ...next.players[char.ownerId],
            hand: [...next.players[char.ownerId].hand, returnCardId],
            discardPile: nextDiscard,
          },
        },
      };
      return appendLog(
        next,
        `Rewritten returns ${getCardById(returnCardId)?.name ?? returnCardId} to ${
          owner.name
        }'s hand.`
      );
    }
    case '028': {
      // In My New World: defeat all opponent characters with <= 3 Power
      const targets = opp.board.filter((c) => getEffectivePower(next, c) <= 3);
      for (const t of targets) {
        next = defeatBoardCharacter(next, t.instanceId, { reason: 'In My New World' });
      }
      return next;
    }
    case '036': {
      // Combat Ready: +1/+1 or +2/+2 if RWBY
      const targetId = targetIds[0];
      const ch = player.board.find((c) => c.instanceId === targetId);
      if (!ch) return next;
      const bonus = getCardById(ch.cardId)?.series === 'RWBY' ? 2 : 1;
      return {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === targetId
                ? {
                    ...c,
                    tempPowerMod: c.tempPowerMod + bonus,
                    tempDefenseMod: c.tempDefenseMod + bonus,
                  }
                : c
            ),
          },
        },
      };
    }
    case '037': {
      // The Long Memory: deal 20 - self Core Health divided among opponent characters
      const total = Math.max(0, 20 - player.coreHealth);
      const validTargets = opp.board.filter(
        (c) => !isCharacterUntargetableByOpponent(next, c, playerId)
      );
      if (total <= 0 || validTargets.length === 0) return next;
      if (validTargets.length === 1) {
        return applyDamageToCharacter(next, validTargets[0].instanceId, total, {
          reason: 'The Long Memory',
        }).state;
      }
      return {
        ...next,
        pendingInteraction: {
          id: `int_${next.nextInstanceCounter + 1}`,
          kind: 'DIVIDE_DAMAGE',
          playerId,
          sourceCardId: '037',
          title: 'The Long Memory',
          description: `Divide ${total} damage among opponent characters.`,
          candidateIds: validTargets.map((c) => c.instanceId),
          totalAmount: total,
        },
      };
    }
    case '038': {
      // Dust Shopping: search RWBY card from deck
      const candidates = Array.from(
        new Set(player.deck.filter((cid) => getCardById(cid)?.series === 'RWBY'))
      );
      if (candidates.length === 0) return next;
      if (targetIds[0] && candidates.includes(targetIds[0])) {
        const deckCopy = [...player.deck];
        deckCopy.splice(deckCopy.indexOf(targetIds[0]), 1);
        const shuf = shuffleWithRng(deckCopy, next);
        next = shuf.state;
        next = {
          ...next,
          players: {
            ...next.players,
            [playerId]: {
              ...next.players[playerId],
              deck: shuf.shuffled,
              hand: [...next.players[playerId].hand, targetIds[0]],
            },
          },
        };
        next = recordTutorReveal(next, playerId, [targetIds[0]], '038');
        return appendLog(
          next,
          `${player.name} searched ${getCardById(targetIds[0])?.name ?? targetIds[0]} from deck.`
        );
      }
      return {
        ...next,
        pendingInteraction: {
          id: `int_${next.nextInstanceCounter + 1}`,
          kind: 'SEARCH_DECK',
          playerId,
          sourceCardId: '038',
          title: 'Dust Shopping',
          description: 'Add a RWBY series card from your deck to your hand.',
          candidateIds: candidates,
          minSelect: 1,
          maxSelect: 1,
        },
      };
    }
    case '045': {
      // Enchain: Formify Ryomen Sukuna (Vessel) from hand or deck onto Yuji Itadori; revert at end of turn
      const baseId = targetIds[1] ?? targetIds[0];
      const sukunaCard = getCardById('044');
      const baseChar = player.board.find((c) => c.instanceId === baseId);
      const baseCard = baseChar ? getCardById(baseChar.cardId) : undefined;
      if (!sukunaCard || !baseChar || !baseCard || baseCard.type !== 'Core Character' || baseCard.name !== sukunaCard.formOf) {
        return next;
      }
      const zone = player.hand.includes('044') ? 'hand' : player.deck.includes('044') ? 'deck' : null;
      if (!zone) return next;
      next = performFormify(next, playerId, '044', baseId, zone, {
        enchainRevertAtEndOfTurn: true,
      });
      if (zone === 'deck') {
        const shuf = shuffleWithRng(next.players[playerId].deck, next);
        next = {
          ...shuf.state,
          players: {
            ...shuf.state.players,
            [playerId]: {
              ...shuf.state.players[playerId],
              deck: shuf.shuffled,
            },
          },
        };
      }
      return next;
    }
    case '046': {
      // Black Flash: Strong character deals its Power to opponent character
      const ally = player.board.find((c) => c.instanceId === targetIds[0]);
      if (!ally) return next;
      const dmg = getEffectivePower(next, ally);
      return applyDamageToCharacter(next, targetIds[1], dmg, { reason: 'Black Flash' }).state;
    }
    case '047': {
      // Jacob's Ladder: defeat opponent character, cannot be prevented, remove from play
      return defeatBoardCharacter(next, targetIds[0], {
        ignorePrevention: true,
        removeFromPlayInsteadOfDiscard: true,
        reason: "Jacob's Ladder",
      });
    }
    case '055': {
      // The Courageous and Anguished: return fallen Attack on Titan character to hand
      const fallenId = targetIds[0];
      const idx = player.discardPile.lastIndexOf(fallenId);
      if (idx === -1) return next;
      const nextDiscard = [...player.discardPile];
      nextDiscard.splice(idx, 1);
      return {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            discardPile: nextDiscard,
            hand: [...player.hand, fallenId],
          },
        },
      };
    }
    case '060': {
      // Don't Look: SIKTC character can't be blocked or targeted by opponent until your next turn
      const targetId = targetIds[0];
      return {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === targetId
                ? {
                    ...c,
                    unblockableUntilNextTurnOwnerId: playerId,
                    untargetableUntilNextTurnOwnerId: playerId,
                  }
                : c
            ),
          },
        },
      };
    }
    case '061': {
      // It's Already Here: attacking character loses abilities until end of their next turn
      const targetId = targetIds[0];
      next = {
        ...next,
        players: {
          ...next.players,
          [oppId]: {
            ...opp,
            board: opp.board.map((c) =>
              c.instanceId === targetId
                ? {
                    ...c,
                    abilitiesNegatedUntilTurnNumber: next.turnNumber + 2,
                  }
                : c
            ),
          },
        },
      };
      return appendLog(next, `It's Already Here strips the attacker's abilities!`);
    }
    case '070': {
      // A.P.P.S: Formify Iron Man Character Form (068/069) from deck or hand onto Tony Stark
      const formId = targetIds[0];
      const baseId = targetIds[1];
      const zone = player.hand.includes(formId)
        ? 'hand'
        : player.deck.includes(formId)
          ? 'deck'
          : null;
      if (!zone) return next;
      next = performFormify(next, playerId, formId, baseId, zone);
      if (zone === 'deck') {
        const shuf = shuffleWithRng(next.players[playerId].deck, next);
        next = {
          ...shuf.state,
          players: {
            ...shuf.state.players,
            [playerId]: {
              ...shuf.state.players[playerId],
              deck: shuf.shuffled,
            },
          },
        };
      }
      return next;
    }
    case '071': {
      // Assemble!: add Marvel character from deck to hand
      const candidates = Array.from(
        new Set(
          player.deck.filter((cid) => {
            const c = getCardById(cid);
            return c && isCharacterCard(c) && c.series === 'Marvel';
          })
        )
      );
      if (candidates.length === 0) return next;
      if (targetIds[0] && candidates.includes(targetIds[0])) {
        const deckCopy = [...player.deck];
        deckCopy.splice(deckCopy.indexOf(targetIds[0]), 1);
        const shuf = shuffleWithRng(deckCopy, next);
        next = shuf.state;
        next = {
          ...next,
          players: {
            ...next.players,
            [playerId]: {
              ...next.players[playerId],
              deck: shuf.shuffled,
              hand: [...next.players[playerId].hand, targetIds[0]],
            },
          },
        };
        next = recordTutorReveal(next, playerId, [targetIds[0]], '071');
        return appendLog(
          next,
          `${player.name} searched ${getCardById(targetIds[0])?.name ?? targetIds[0]} from deck.`
        );
      }
      return {
        ...next,
        pendingInteraction: {
          id: `int_${next.nextInstanceCounter + 1}`,
          kind: 'SEARCH_DECK',
          playerId,
          sourceCardId: '071',
          title: 'Assemble!',
          description: 'Add a Marvel series character from your deck to your hand.',
          candidateIds: candidates,
          minSelect: 1,
          maxSelect: 1,
        },
      };
    }
    case '072': {
      // Blue Might: Blue Marvel gains Defense equal to attacking character's power
      const blueMarvelId = targetIds[0];
      const attackerId = targetIds[1];
      const attacker = opp.board.find((c) => c.instanceId === attackerId);
      const atkPower = attacker ? getEffectivePower(next, attacker) : 0;
      return {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === blueMarvelId
                ? { ...c, permanentDefenseMod: (c.permanentDefenseMod ?? 0) + atkPower }
                : c
            ),
          },
        },
      };
    }
    case '073': {
      // Hosts of Hoggoth: counter opponent's Action or Reaction card
      const activeStack = resolvingStack ?? next.responseWindow?.stack;
      if (!activeStack) return next;
      for (let i = activeStack.length - 1; i >= 0; i--) {
        if (
          activeStack[i].id !== item.id &&
          activeStack[i].sourcePlayerId !== playerId &&
          !activeStack[i].countered &&
          activeStack[i].cardId !== '047' &&
          (activeStack[i].kind === 'PLAY_ACTION' || activeStack[i].kind === 'PLAY_REACTION')
        ) {
          activeStack[i] = { ...activeStack[i], countered: true };
          next = appendLog(
            next,
            `Hosts of Hoggoth counters ${getCardById(activeStack[i].cardId ?? '')?.name ?? 'card'}!`
          );
          break;
        }
      }
      return next;
    }
    case '078': {
      // Gaster Blaster: deal 4 damage to opponent character
      return applyDamageToCharacter(next, targetIds[0], 4, { reason: 'Gaster Blaster' }).state;
    }
    case '079': {
      // Strongest Attack: flip coin. Heads -> deal 2 dmg to opp char; Tails -> exhaust own char
      const flip = nextRandom(next);
      next = flip.state;
      const isHeads = flip.value >= 0.5;
      const coinResult = isHeads ? 'HEADS' : 'TAILS';
      next = {
        ...next,
        lastEvent: {
          id: next.nextInstanceCounter + 1,
          type: 'COIN_FLIP',
          playerId,
          cardId: '079',
          summary: `Strongest Attack flipped ${coinResult}`,
        },
      };
      next = appendLog(next, `Strongest Attack flips ${coinResult}!`);
      if (isHeads) {
        const oppTargets = opp.board.filter(
          (c) => !isCharacterUntargetableByOpponent(next, c, playerId)
        );
        if (oppTargets.length === 0) return next;
        if (targetIds[0] && oppTargets.some((c) => c.instanceId === targetIds[0])) {
          return applyDamageToCharacter(next, targetIds[0], 2, {
            reason: 'Strongest Attack (Heads)',
          }).state;
        }
        return {
          ...next,
          pendingInteraction: {
            id: `int_${next.nextInstanceCounter + 1}`,
            kind: 'COIN_FLIP_TARGET',
            playerId,
            sourceCardId: '079',
            coinResult: 'HEADS',
            title: 'Strongest Attack — Heads!',
            description: 'Deal 2 damage to an opponent character.',
            candidateIds: oppTargets.map((c) => c.instanceId),
            minSelect: 1,
            maxSelect: 1,
          },
        };
      } else {
        const selfTargets = next.players[playerId].board.filter((c) => !c.exhausted);
        if (selfTargets.length === 0) return next;
        if (targetIds[0] && selfTargets.some((c) => c.instanceId === targetIds[0])) {
          return {
            ...next,
            players: {
              ...next.players,
              [playerId]: {
                ...next.players[playerId],
                board: next.players[playerId].board.map((c) =>
                  c.instanceId === targetIds[0] ? { ...c, exhausted: true } : c
                ),
              },
            },
          };
        }
        return {
          ...next,
          pendingInteraction: {
            id: `int_${next.nextInstanceCounter + 1}`,
            kind: 'COIN_FLIP_TARGET',
            playerId,
            sourceCardId: '079',
            coinResult: 'TAILS',
            title: 'Strongest Attack — Tails',
            description: 'Choose a character you control to exhaust.',
            candidateIds: selfTargets.map((c) => c.instanceId),
            minSelect: 1,
            maxSelect: 1,
          },
        };
      }
    }
    case '080': {
      // False Mercy: chosen opponent character is defeated the next time it attacks
      const targetId = targetIds[0];
      return {
        ...next,
        players: {
          ...next.players,
          [oppId]: {
            ...opp,
            board: opp.board.map((c) =>
              c.instanceId === targetId ? { ...c, trappedByFalseMercy: true } : c
            ),
          },
        },
      };
    }
    case '087': {
      // Trigger: Formify a Devil Trigger form (085/086) from deck or hand onto its matching Core Character (Dante/Vergil)
      const formId = targetIds[0];
      const baseId = targetIds[1];
      const formCard = getCardById(formId);
      const baseChar = player.board.find((c) => c.instanceId === baseId);
      const baseCard = baseChar ? getCardById(baseChar.cardId) : undefined;
      if (!formCard?.formOf || baseCard?.type !== 'Core Character' || baseCard.name !== formCard.formOf) {
        return next;
      }
      const zone = player.hand.includes(formId)
        ? 'hand'
        : player.deck.includes(formId)
          ? 'deck'
          : null;
      if (!zone) return next;
      next = performFormify(next, playerId, formId, baseId, zone);
      if (zone === 'deck') {
        const shuf = shuffleWithRng(next.players[playerId].deck, next);
        next = {
          ...shuf.state,
          players: {
            ...shuf.state.players,
            [playerId]: {
              ...shuf.state.players[playerId],
              deck: shuf.shuffled,
            },
          },
        };
      }
      return next;
    }
    case '088': {
      // Rebellion: DMC character permanently gains +1 Power and only takes battle damage
      const targetId = targetIds[0];
      return {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === targetId
                ? {
                    ...c,
                    permanentPowerMod: c.permanentPowerMod + 1,
                    battleOnlyDamage: true,
                  }
                : c
            ),
          },
        },
      };
    }
    default:
      return next;
  }
}

function resolveAbilityItem(state: GameState, item: PendingStackItem): GameState {
  let next = state;
  const playerId = item.sourcePlayerId;
  const player = next.players[playerId];
  const oppId = getOpponentId(playerId);
  const opp = next.players[oppId];
  const instanceId = item.sourceInstanceId;
  const abilityId = item.abilityId;
  if (!instanceId || !abilityId) return next;

  const char = player.board.find((c) => c.instanceId === instanceId);
  if (!char) return next;
  if (areAbilitiesNegated(next, char)) return next;

  const targetIds = item.targetIds ?? [];

  switch (abilityId) {
    case '014_focus': {
      if (player.deck.length === 0) return next;
      const topCard = player.deck[0];
      return {
        ...next,
        pendingInteraction: {
          id: `int_${next.nextInstanceCounter + 1}`,
          kind: 'LOOK_TOP_DECK_KEEP_OR_DISCARD',
          playerId,
          sourceCardId: '014',
          sourceInstanceId: instanceId,
          title: 'Max Caulfield — Focus',
          description: `Top card of your deck is ${
            getCardById(topCard)?.name ?? topCard
          }. Add it to your hand or discard it?`,
          candidateIds: [topCard],
        },
      };
    }
    case '015_everybody_lies': {
      if (opp.hand.length === 0) return next;
      const rnd = nextRandom(next);
      next = rnd.state;
      const idx = Math.floor(rnd.value * opp.hand.length);
      const pickedId = opp.hand[idx];
      const pickedCard = getCardById(pickedId);
      const revealedName = pickedCard?.name ?? pickedId;
      const isActionCard = pickedCard?.type === 'Action Card';
      if (isActionCard) {
        const nextHand = [...opp.hand];
        nextHand.splice(idx, 1);
        next = {
          ...next,
          players: {
            ...next.players,
            [oppId]: {
              ...opp,
              hand: nextHand,
              discardPile: [...opp.discardPile, pickedId],
            },
          },
        };
        next = appendLog(
          next,
          `Chloe Price reveals ${revealedName} (Action Card) and discards it!`
        );
      } else {
        next = appendLog(
          next,
          `Chloe Price reveals ${revealedName} (not an Action Card).`
        );
      }
      return {
        ...next,
        pendingInteraction: {
          id: `int_${next.nextInstanceCounter + 1}`,
          kind: 'REVEAL_CARD_CONFIRM',
          playerId,
          sourceCardId: '015',
          sourceInstanceId: instanceId,
          title: 'Chloe Price — Everybody Lies',
          description: isActionCard
            ? `Revealed ${revealedName} (Action Card) from ${opp.name}'s hand and discarded it.`
            : `Revealed ${revealedName} from ${opp.name}'s hand (not an Action Card).`,
          candidateIds: [pickedId],
        },
      };
    }
    case '016_good_man': {
      if (player.hand.length === 0) return next;
      if (targetIds[0] && player.hand.includes(targetIds[0])) {
        const nextHand = [...player.hand];
        nextHand.splice(nextHand.indexOf(targetIds[0]), 1);
        const candidates = Array.from(
          new Set(
            player.deck.filter((cid) => {
              const c = getCardById(cid);
              return (
                c &&
                c.series === 'Life is Strange' &&
                (c.type === 'Action Card' || c.type === 'Reaction Card')
              );
            })
          )
        );
        next = {
          ...next,
          players: {
            ...next.players,
            [playerId]: {
              ...player,
              hand: nextHand,
              discardPile: [...player.discardPile, targetIds[0]],
            },
          },
        };
        if (candidates.length === 0) return next;
        return {
          ...next,
          pendingInteraction: {
            id: `int_${next.nextInstanceCounter + 1}`,
            kind: 'SEARCH_DECK',
            playerId,
            sourceCardId: '016',
            sourceInstanceId: instanceId,
            title: 'Frank Bowers — Good Man',
            description: 'Add 1 Life is Strange Action or Reaction card from your deck to your hand.',
            candidateIds: candidates,
            minSelect: 1,
            maxSelect: 1,
          },
        };
      }
      return {
        ...next,
        pendingInteraction: {
          id: `int_${next.nextInstanceCounter + 1}`,
          kind: 'DISCARD_HAND_CARD_THEN_SEARCH',
          playerId,
          sourceCardId: '016',
          sourceInstanceId: instanceId,
          title: 'Frank Bowers — Good Man',
          description: 'Discard 1 card from your hand, then search a Life is Strange Action/Reaction.',
          candidateIds: Array.from(new Set(player.hand)),
          minSelect: 1,
          maxSelect: 1,
          searchFilter: 'LIS_ACTION_OR_REACTION',
        },
      };
    }
    case '017_photo_jump': {
      const fallenId = targetIds[0];
      const idx = player.discardPile.lastIndexOf(fallenId);
      if (idx === -1 || player.board.length >= MAX_BOARD_SLOTS) return next;
      const nextDiscard = [...player.discardPile];
      nextDiscard.splice(idx, 1);
      const created = createBoardCharacterFromCard(next, fallenId, playerId, playerId, {
        tapped: false,
        defeatAtEndOfTurn: true,
        slotIndex: pickFreeSlotIndex(player.board, MAX_BOARD_SLOTS),
      });
      next = created.state;
      return {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...next.players[playerId],
            discardPile: nextDiscard,
            board: [...next.players[playerId].board, created.character],
          },
        },
      };
    }
    case '018_off_the_top': {
      const actionChoices = Array.from(
        new Set(player.discardPile.filter((cid) => getCardById(cid)?.type === 'Action Card'))
      );
      if (actionChoices.length === 0) return next;
      const chosenActionId = targetIds[0];
      if (chosenActionId && actionChoices.includes(chosenActionId)) {
        const chosenCard = getCardById(chosenActionId);
        if (!chosenCard) return next;
        const nextDiscard = [...player.discardPile];
        nextDiscard.splice(nextDiscard.lastIndexOf(chosenActionId), 1);
        next = {
          ...next,
          players: {
            ...next.players,
            [playerId]: {
              ...player,
              discardPile: nextDiscard,
              removedFromPlay: [...player.removedFromPlay, chosenActionId],
            },
          },
        };
        const replayTargets = targetIds.slice(1);
        if (checkCardPlayCondition(next, playerId, chosenCard, replayTargets)) {
          return resolveEffectByCardId(next, playerId, chosenCard, {
            ...item,
            cardId: chosenActionId,
            targetIds: replayTargets,
          });
        }
        return appendLog(next, `Off the Top removes ${chosenCard.name} (no valid targets).`);
      }
      return {
        ...next,
        pendingInteraction: {
          id: `int_${next.nextInstanceCounter + 1}`,
          kind: 'CHOOSE_DISCARD_ACTION_REPLAY',
          playerId,
          sourceCardId: '018',
          sourceInstanceId: instanceId,
          title: 'Chloe Price (Ariel) — Off the Top',
          description: 'Remove 1 discarded Action card from play and execute its effect.',
          candidateIds: actionChoices,
          minSelect: 1,
          maxSelect: 1,
        },
      };
    }
    case '022_a_plus_student': {
      // Return Light Yagami to hand (including baseCoreCardId if formified? Usually 022 is Core Character)
      const returnIds = char.baseCoreCardId ? [char.cardId, char.baseCoreCardId] : [char.cardId];
      next = {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.filter((c) => c.instanceId !== instanceId),
            hand: [...player.hand, ...returnIds],
          },
        },
        pendingAttack: next.pendingAttack
          .filter((a) => a.attackerInstanceId !== instanceId)
          .map((a) => ({
            ...a,
            blockerInstanceIds: a.blockerInstanceIds.filter((id) => id !== instanceId),
          })),
      };
      return appendLog(next, `Light Yagami's A+ Student returns Light Yagami to hand.`);
    }
    case '023_confinement': {
      const targetId = targetIds[0];
      return {
        ...next,
        pendingAttack: next.pendingAttack.map((a) =>
          a.attackerInstanceId === targetId
            ? { ...a, damageToBlockerPrevented: true }
            : a
        ),
      };
    }
    case '025_shinigami_eyes': {
      if (opp.hand.length === 0) return next;
      if (targetIds[0] && opp.hand.includes(targetIds[0])) {
        return {
          ...next,
          players: {
            ...next.players,
            [oppId]: {
              ...opp,
              lockedHandCardIds: [...opp.lockedHandCardIds, targetIds[0]],
            },
          },
        };
      }
      return {
        ...next,
        pendingInteraction: {
          id: `int_${next.nextInstanceCounter + 1}`,
          kind: 'CHOOSE_OPPONENT_HAND_LOCK',
          playerId,
          sourceCardId: '025',
          sourceInstanceId: instanceId,
          title: 'Light Yagami & Ryuk — Shinigami Eyes',
          description: "Inspect opponent's hand and lock 1 card until your next turn.",
          candidateIds: [...opp.hand],
          minSelect: 1,
          maxSelect: 1,
        },
      };
    }
    case '029_scythe_form': {
      return applyDamageToCharacter(next, targetIds[0], 2, { reason: 'Scythe Form' }).state;
    }
    case '030_aura_share': {
      const targetId = targetIds[0];
      return {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === targetId ? { ...c, tempDefenseMod: c.tempDefenseMod + 2 } : c
            ),
          },
        },
      };
    }
    case '031_scorch': {
      if (opp.deck.length === 0) return next;
      const [milled, ...rest] = opp.deck;
      next = {
        ...next,
        players: {
          ...next.players,
          [oppId]: {
            ...opp,
            deck: rest,
            discardPile: [...opp.discardPile, milled],
          },
        },
      };
      return appendLog(
        next,
        `Cinder Fall's Scorch mills ${getCardById(milled)?.name ?? milled} from opponent's deck.`
      );
    }
    case '034_silver_eyes': {
      // Opponent's characters lose 2 Power until end of turn; any whose Power becomes 0 from this effect are defeated.
      const toDefeat: string[] = [];
      const updatedOppBoard = opp.board.map((c) => {
        const beforePower = getEffectivePower(next, c);
        const afterModChar = { ...c, tempPowerMod: c.tempPowerMod - 2 };
        if (beforePower > 0 && beforePower - 2 <= 0) {
          toDefeat.push(c.instanceId);
        }
        return afterModChar;
      });
      next = {
        ...next,
        players: {
          ...next.players,
          [oppId]: {
            ...opp,
            board: updatedOppBoard,
          },
        },
      };
      for (const id of toDefeat) {
        next = defeatBoardCharacter(next, id, { reason: 'Silver Eyes (0 Power)' });
      }
      return next;
    }
    case '040_boogie_woogie': {
      const oppTarget = opp.board.find((c) => c.instanceId === targetIds[0]);
      if (!oppTarget) return next;
      const updatedTodo: BoardCharacter = {
        ...char,
        controllerId: oppId,
        slotIndex: oppTarget.slotIndex,
      };
      const updatedStolen: BoardCharacter = {
        ...oppTarget,
        controllerId: playerId,
        slotIndex: char.slotIndex,
      };
      next = {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map((c) => (c.instanceId === char.instanceId ? updatedStolen : c)),
          },
          [oppId]: {
            ...opp,
            board: opp.board.map((c) => (c.instanceId === oppTarget.instanceId ? updatedTodo : c)),
          },
        },
        pendingAttack: next.pendingAttack
          .filter(
            (a) =>
              a.attackerInstanceId !== char.instanceId &&
              a.attackerInstanceId !== oppTarget.instanceId
          )
          .map((a) => ({
            ...a,
            blockerInstanceIds: a.blockerInstanceIds.filter(
              (id) => id !== char.instanceId && id !== oppTarget.instanceId
            ),
          })),
      };
      return appendLog(
        next,
        `Aoi Todo's Boogie Woogie swaps control with ${
          getCardById(oppTarget.cardId)?.name ?? 'Opponent Character'
        }!`
      );
    }
    case '041_technique_extinguishment': {
      const targetId = targetIds[0];
      return {
        ...next,
        players: {
          ...next.players,
          [oppId]: {
            ...opp,
            board: opp.board.map((c) =>
              c.instanceId === targetId
                ? { ...c, abilitiesNegatedByInstanceId: char.instanceId }
                : c
            ),
          },
        },
      };
    }
    case '043_soul_manipulation': {
      const fallenId = targetIds[0];
      const idx = player.discardPile.lastIndexOf(fallenId);
      const fc = getCardById(fallenId);
      if (idx === -1 || !fc) return next;
      const nextDiscard = [...player.discardPile];
      nextDiscard.splice(idx, 1);
      const copiedChar: BoardCharacter = {
        ...char,
        copiedFromCardId: fallenId,
        copiedPower: fc.power ?? 0,
        copiedDefense: fc.defense ?? 0,
        copiedGenerations: fc.generates ?? 0,
      };
      next = {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            discardPile: nextDiscard,
            removedFromPlay: [...player.removedFromPlay, fallenId],
            board: player.board.map((c) => (c.instanceId === instanceId ? copiedChar : c)),
          },
        },
      };
      return appendLog(next, `Mahito's Soul Manipulation copies ${fc.name}!`);
    }
    case '044_dismantle': {
      const res = applyDamageToCharacter(next, targetIds[0], 4, { reason: 'Dismantle' });
      next = res.state;
      if (res.defeated) {
        next = {
          ...next,
          players: {
            ...next.players,
            [playerId]: {
              ...next.players[playerId],
              board: next.players[playerId].board.map((c) =>
                c.instanceId === instanceId ? { ...c, tapped: false } : c
              ),
            },
          },
        };
        next = appendLog(next, `Dismantle defeated its target — Ryomen Sukuna untaps!`);
      }
      return next;
    }
    case '049_stand_back': {
      const targetId = targetIds[0];
      return {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === targetId ? { ...c, tempDefenseMod: c.tempDefenseMod + 2 } : c
            ),
          },
        },
      };
    }
    case '056_cut_down': {
      return applyDamageToCharacter(next, targetIds[0], 3, { reason: 'Cut Down' }).state;
    }
    case '059_one_more_scar': {
      const res = applyDamageToCharacter(next, targetIds[0], 4, { reason: 'One More Scar' });
      next = res.state;
      if (res.defeated) {
        next = dealCoreDamage(next, playerId, 1, 'One More Scar drawback');
      }
      return next;
    }
    case '062_box_of_scraps': {
      const idx = player.deck.indexOf('070');
      if (idx === -1) return next;
      const deckCopy = [...player.deck];
      deckCopy.splice(idx, 1);
      const shuf = shuffleWithRng(deckCopy, next);
      next = shuf.state;
      next = {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            deck: shuf.shuffled,
            hand: [...player.hand, '070'],
          },
        },
      };
      next = recordTutorReveal(next, playerId, ['070'], '062');
      return appendLog(
        next,
        `${player.name} searched ${getCardById('070')?.name ?? 'A.P.P.S'} from deck.`
      );
    }
    case '066_master_of_mystics': {
      const candidates = Array.from(
        new Set(
          player.deck.filter((cid) => {
            const c = getCardById(cid);
            return c && c.series === 'Marvel' && c.type === 'Reaction Card';
          })
        )
      );
      if (candidates.length === 0) return next;
      if (targetIds[0] && candidates.includes(targetIds[0])) {
        const deckCopy = [...player.deck];
        deckCopy.splice(deckCopy.indexOf(targetIds[0]), 1);
        const shuf = shuffleWithRng(deckCopy, next);
        next = shuf.state;
        next = {
          ...next,
          players: {
            ...next.players,
            [playerId]: {
              ...player,
              deck: shuf.shuffled,
              hand: [...player.hand, targetIds[0]],
            },
          },
        };
        next = recordTutorReveal(next, playerId, [targetIds[0]], '066');
        return appendLog(
          next,
          `${player.name} searched ${getCardById(targetIds[0])?.name ?? targetIds[0]} from deck.`
        );
      }
      return {
        ...next,
        pendingInteraction: {
          id: `int_${next.nextInstanceCounter + 1}`,
          kind: 'SEARCH_DECK',
          playerId,
          sourceCardId: '066',
          sourceInstanceId: instanceId,
          title: 'Doctor Strange — Master of Mystics',
          description: 'Add a Marvel series Reaction card from your deck to your hand.',
          candidateIds: candidates,
          minSelect: 1,
          maxSelect: 1,
        },
      };
    }
    case '067_survival_of_the_fittest': {
      if (player.board.length === 0) return next;
      let minPow = Infinity;
      for (const c of player.board) {
        minPow = Math.min(minPow, getEffectivePower(next, c));
      }
      const lowestChars = player.board.filter((c) => getEffectivePower(next, c) === minPow);
      const chosenSacrifice =
        targetIds[0] && lowestChars.some((c) => c.instanceId === targetIds[0])
          ? lowestChars.find((c) => c.instanceId === targetIds[0])!
          : lowestChars.length === 1
            ? lowestChars[0]
            : null;
      if (!chosenSacrifice) {
        return {
          ...next,
          pendingInteraction: {
            id: `int_${next.nextInstanceCounter + 1}`,
            kind: 'CHOOSE_SACRIFICE_FOR_APOCALYPSE',
            playerId,
            sourceCardId: '067',
            sourceInstanceId: instanceId,
            title: 'Apocalypse — Survival of the Fittest',
            description: 'Choose which lowest-Power character you control to defeat.',
            candidateIds: lowestChars.map((c) => c.instanceId),
            minSelect: 1,
            maxSelect: 1,
          },
        };
      }
      const sacCost = getCardById(chosenSacrifice.cardId)?.cost ?? 0;
      next = defeatBoardCharacter(next, chosenSacrifice.instanceId, {
        reason: 'Survival of the Fittest',
      });
      next = gainCoreEnergy(next, playerId, sacCost);
      return appendLog(
        next,
        `Apocalypse defeats ${getCardById(chosenSacrifice.cardId)?.name ?? 'ally'} and gains +${sacCost} Core Energy.`
      );
    }
    case '069_igor': {
      const targetId = targetIds[0];
      return {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === targetId ? { ...c, preventAllDamageThisTurn: true } : c
            ),
          },
        },
      };
    }
    case '077_spear_of_justice': {
      const hits = opp.board.map((c) => ({
        targetInstanceId: c.instanceId,
        amount: 2,
        reason: 'Spear of Justice',
      }));
      return applySimultaneousDamageBatch(next, hits, { reason: 'Spear of Justice' }).state;
    }
    case '081_style_switch': {
      const branch = item.branchIndex ?? 0;
      const updated = (c: BoardCharacter): BoardCharacter => {
        if (c.instanceId !== instanceId) return c;
        const base = { ...c, tapped: false };
        if (branch === 0) {
          return {
            ...base,
            nextTurnPowerMod: (base.nextTurnPowerMod ?? 0) + 1,
            nextTurnBuffOwnerId: playerId,
          };
        }
        if (branch === 1) {
          return {
            ...base,
            nextTurnDefenseMod: (base.nextTurnDefenseMod ?? 0) + 1,
            nextTurnBuffOwnerId: playerId,
          };
        }
        return {
          ...base,
          unblockableUntilNextTurnOwnerId: playerId,
        };
      };
      next = {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map(updated),
          },
        },
      };
      return appendLog(
        next,
        `Dante activates Style Switch (${
          branch === 0 ? '+1 Power' : branch === 1 ? '+1 Defense' : 'Unblockable'
        }) and untaps!`
      );
    }
    case '082_devil_bringer': {
      const target = opp.board.find((c) => c.instanceId === targetIds[0]);
      if (!target) return next;
      const copiedPow = getEffectivePower(next, target);
      next = {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === instanceId
                ? { ...c, permanentPowerMod: c.permanentPowerMod + copiedPow }
                : c
            ),
          },
        },
      };
      return appendLog(next, `Nero's Devil Bringer permanently gains +${copiedPow} Power!`);
    }
    case '083_judgement_cut': {
      // Return Vergil to hand, deal damage equal to its Power to the attacking character
      const vergilPow = getEffectivePower(next, char);
      const returnIds = char.baseCoreCardId ? [char.cardId, char.baseCoreCardId] : [char.cardId];
      next = {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.filter((c) => c.instanceId !== instanceId),
            hand: [...player.hand, ...returnIds],
          },
        },
        pendingAttack: next.pendingAttack
          .filter((a) => a.attackerInstanceId !== instanceId)
          .map((a) => ({
            ...a,
            blockerInstanceIds: a.blockerInstanceIds.filter((id) => id !== instanceId),
          })),
      };
      next = appendLog(
        next,
        `Vergil's Judgement Cut returns Vergil to hand and deals ${vergilPow} damage to the attacker!`
      );
      return applyDamageToCharacter(next, targetIds[0], vergilPow, { reason: 'Judgement Cut' })
        .state;
    }
    case '086_teleport': {
      const targetId = targetIds[0];
      const oppTarget = opp.board.find((c) => c.instanceId === targetId);
      if (!oppTarget) return next;
      next = {
        ...next,
        players: {
          ...next.players,
          [oppId]: {
            ...opp,
            board: opp.board.filter((c) => c.instanceId !== targetId),
            tempRemovedCharacters: [
              ...opp.tempRemovedCharacters,
              {
                character: oppTarget,
                returnAtStartOfPlayerTurn: playerId,
                minTurnNumber: next.turnNumber + 1,
              },
            ],
          },
        },
      };
      return appendLog(
        next,
        `Vergil (Devil Trigger)'s Teleport removes ${
          getCardById(oppTarget.cardId)?.name ?? 'Character'
        } until start of ${player.name}'s next turn.`
      );
    }
    default:
      return next;
  }
}

function resolveStackTopAndDrain(state: GameState): GameState {
  if (!state.responseWindow) return state;
  let next = state;
  const stack = [...state.responseWindow.stack];
  next = {
    ...next,
    responseWindow: null,
  };

  // Resolve LIFO
  while (stack.length > 0) {
    const top = stack.pop()!;
    if (top.countered) {
      if (top.cardId) {
        const owner = next.players[top.sourcePlayerId];
        next = {
          ...next,
          players: {
            ...next.players,
            [top.sourcePlayerId]: {
              ...owner,
              discardPile: [...owner.discardPile, top.cardId],
            },
          },
        };
      }
      continue;
    }

    if (top.kind === 'PLAY_ACTION' || top.kind === 'PLAY_REACTION') {
      const card = top.cardId ? getCardById(top.cardId) : undefined;
      if (card) {
        next = resolveEffectByCardId(next, top.sourcePlayerId, card, top, stack);
        const owner = next.players[top.sourcePlayerId];
        next = {
          ...next,
          activeResolvingCard: null,
          players: {
            ...next.players,
            [top.sourcePlayerId]: {
              ...owner,
              discardPile: [...owner.discardPile, card.id],
            },
          },
        };
      }
    } else if (top.kind === 'ACTIVATE_ABILITY') {
      next = resolveAbilityItem(next, top);
    } else if (top.kind === 'DECLARE_ATTACK') {
      if (next.pendingInteraction) {
        next = {
          ...next,
          pendingInteraction: {
            ...next.pendingInteraction,
            resumeStep: next.pendingInteraction.resumeStep ?? 'DECLARE_ATTACK_FINISH',
          },
        };
      } else if (next.pendingAttack.length === 0) {
        next = {
          ...next,
          phase: 'END',
        };
      } else {
        next = {
          ...next,
          phase: 'COMBAT_DECLARE_BLOCKERS',
        };
      }
    } else if (top.kind === 'COMBAT_DAMAGE_STEP') {
      if (next.pendingInteraction) {
        next = {
          ...next,
          pendingInteraction: {
            ...next.pendingInteraction,
            resumeStep: next.pendingInteraction.resumeStep ?? 'COMBAT_DAMAGE',
          },
        };
      } else {
        next = advanceCombatDamagePairs(next);
      }
    }
  }

  next = {
    ...next,
    activeResolvingCard: null,
  };

  return checkWinCondition(next);
}

function advanceCombatDamagePairs(state: GameState): GameState {
  let next = state;
  const activeId = next.activePlayerId;
  const defenderId = getOpponentId(activeId);

  let safety = 0;
  while (safety < 20) {
    safety += 1;
    const pair = next.pendingAttack.find((p) => !p.damageResolved);
    if (!pair) break;

    const attacker = next.players[activeId].board.find(
      (c) => c.instanceId === pair.attackerInstanceId
    );

    if (!attacker) {
      next = {
        ...next,
        pendingAttack: next.pendingAttack.map((p) =>
          p.attackerInstanceId === pair.attackerInstanceId ? { ...p, damageResolved: true } : p
        ),
      };
      continue;
    }

    const atkCard = getCardById(attacker.cardId);
    const atkDmg = pair.damageToBlockerPrevented ? 0 : getCombatDamageValue(next, attacker);

    const activeBlockers = pair.blockerInstanceIds
      .map((bid) => next.players[defenderId].board.find((c) => c.instanceId === bid))
      .filter((c): c is BoardCharacter => Boolean(c));

    if (activeBlockers.length === 0) {
      // If blockers were removed before damage (e.g. Vergil Judgement Cut / Light Snap), attack stays blocked.
      // If a shared multi-blocker was defeated by an earlier attacker in this combat, wasBlocked was cleared
      // on this later pair so the attacker goes through unblocked.
      if (!pair.wasBlocked && pair.blockerInstanceIds.length === 0) {
        // Unblocked: deals combat damage directly to defending player's Core Health
        if (atkDmg > 0) {
          next = dealCoreDamage(next, defenderId, atkDmg, `${atkCard?.name ?? 'Attacker'} unblocked`);
        }
      }
      next = {
        ...next,
        pendingAttack: next.pendingAttack.map((p) =>
          p.attackerInstanceId === pair.attackerInstanceId ? { ...p, damageResolved: true } : p
        ),
      };
      if (next.winnerId) return next;
      continue;
    }

    // Compute attacker damage allocation across living blockers in declared order:
    // Each blocker absorbs up to its remaining defense before overflow hits the next blocker;
    // any remaining damage spills onto the last living blocker (never to Core Health).
    const dmgToBlockerMap = new Map<string, number>();
    let remainingAtkDmg = atkDmg;
    activeBlockers.forEach((blk, blkIdx) => {
      if (remainingAtkDmg <= 0) {
        dmgToBlockerMap.set(blk.instanceId, 0);
        return;
      }
      const isLast = blkIdx === activeBlockers.length - 1;
      const remDef = Math.max(0, getRemainingDefense(next, blk));
      const assigned = isLast ? remainingAtkDmg : Math.min(remainingAtkDmg, remDef);
      dmgToBlockerMap.set(blk.instanceId, assigned);
      remainingAtkDmg -= assigned;
    });

    // Check optional damage prevention (084 Kyrie — While Fallen, pay 1 energy to prevent damage to an ally once per turn)
    const declinedIds = pair.kyrieDeclinedInstanceIds ?? [];
    const defPlayer = next.players[defenderId];
    const defProtectedNeo = defPlayer.board.find(
      (c) =>
        c.preventAllDamageThisTurn &&
        getActiveEffects(next, c).some((e) => e.id === '032_illusory')
    );
    const kyrieCandidate = activeBlockers.find(
      (b) =>
        (dmgToBlockerMap.get(b.instanceId) ?? 0) > 0 &&
        !b.preventAllDamageThisTurn &&
        !declinedIds.includes(b.instanceId) &&
        !(
          defProtectedNeo &&
          defProtectedNeo.instanceId !== b.instanceId &&
          !getActiveEffects(next, b).some((e) => e.id === '032_illusory')
        )
    );
    if (
      kyrieCandidate &&
      defPlayer.discardPile.includes('084') &&
      defPlayer.coreEnergy >= 1 &&
      defPlayer.usedKyrieOnTurnNumber !== next.turnNumber
    ) {
      const incomingForCandidate = dmgToBlockerMap.get(kyrieCandidate.instanceId) ?? 0;
      const candidateCard = getCardById(kyrieCandidate.cardId);
      return {
        ...next,
        pendingInteraction: {
          id: `int_${next.nextInstanceCounter + 1}`,
          kind: 'PREVENT_DAMAGE_CHOICE',
          playerId: defenderId,
          sourceCardId: '084',
          targetInstanceId: kyrieCandidate.instanceId,
          pendingDamageAmount: incomingForCandidate,
          preventionKind: 'KYRIE',
          resumeStep: 'COMBAT_DAMAGE',
          title: 'Kyrie — Come Home Safe',
          description: `Pay 1 Core Energy to prevent ${incomingForCandidate} damage to ${
            candidateCard?.name ?? 'your blocker'
          }?`,
        },
      };
    }

    // Snapshot simultaneous blocker combat damage within this pair before applying damage to blockers
    const blockerDamageEntries = activeBlockers.map((blk) => {
      const effs = getActiveEffects(next, blk);
      return {
        blocker: blk,
        cardName: getCardById(blk.cardId)?.name ?? 'Blocker',
        dmgToAttacker: pair.damageToAttackerPrevented ? 0 : getCombatDamageValue(next, blk),
        dmgFromAttacker: dmgToBlockerMap.get(blk.instanceId) ?? 0,
        had052: effs.some((e) => e.id === '052_blitz'),
        had059: effs.some((e) => e.id === '059_scar_drawback'),
      };
    });
    const totalBlockerDmg = blockerDamageEntries.reduce((sum, e) => sum + e.dmgToAttacker, 0);

    // Also check fallen Kyrie for the attacking player's character taking combat damage from blockers
    const atkPlayer = next.players[activeId];
    const atkProtectedNeo = atkPlayer.board.find(
      (c) =>
        c.preventAllDamageThisTurn &&
        getActiveEffects(next, c).some((e) => e.id === '032_illusory')
    );
    const attackerRedirectsToProtectedNeo = Boolean(
      atkProtectedNeo &&
        atkProtectedNeo.instanceId !== attacker.instanceId &&
        !getActiveEffects(next, attacker).some((e) => e.id === '032_illusory')
    );
    if (
      totalBlockerDmg > 0 &&
      !attacker.preventAllDamageThisTurn &&
      !attackerRedirectsToProtectedNeo &&
      !declinedIds.includes(attacker.instanceId) &&
      atkPlayer.discardPile.includes('084') &&
      atkPlayer.coreEnergy >= 1 &&
      atkPlayer.usedKyrieOnTurnNumber !== next.turnNumber
    ) {
      return {
        ...next,
        pendingInteraction: {
          id: `int_${next.nextInstanceCounter + 1}`,
          kind: 'PREVENT_DAMAGE_CHOICE',
          playerId: activeId,
          sourceCardId: '084',
          targetInstanceId: attacker.instanceId,
          pendingDamageAmount: totalBlockerDmg,
          preventionKind: 'KYRIE',
          resumeStep: 'COMBAT_DAMAGE',
          title: 'Kyrie — Come Home Safe',
          description: `Pay 1 Core Energy to prevent ${totalBlockerDmg} damage to ${
            atkCard?.name ?? 'your attacker'
          }?`,
        },
      };
    }

    // 010 Blink and You'll Miss It: Fast character deals Power damage to defending player even if blocked
    if (attacker.blinkDirectDamageActive && !pair.damageToBlockerPrevented) {
      const blinkDmg = getEffectivePower(next, attacker);
      if (blinkDmg > 0) {
        next = dealCoreDamage(
          next,
          defenderId,
          blinkDmg,
          `${atkCard?.name ?? 'Attacker'} (Blink and You'll Miss It)`
        );
      }
    }

    const attackerEffsPre = getActiveEffects(next, attacker);
    const attackerHad039 = attackerEffsPre.some((e) => e.id === '039_divergent_fist');
    const attackerHad052 = attackerEffsPre.some((e) => e.id === '052_blitz');
    const attackerHad059 = attackerEffsPre.some((e) => e.id === '059_scar_drawback');
    const attackerBattleTriggerEntries: BattleDefeatTriggerEntry[] =
      attackerHad039 || attackerHad052 || attackerHad059
        ? [
            {
              controllerId: activeId,
              instanceId: attacker.instanceId,
              had039: attackerHad039,
              had052: attackerHad052,
              had059: attackerHad059,
            },
          ]
        : [];
    const blockerBattleTriggerEntries: BattleDefeatTriggerEntry[] = blockerDamageEntries
      .filter((entry) => entry.dmgToAttacker > 0 && (entry.had052 || entry.had059))
      .map((entry) => ({
        controllerId: defenderId,
        instanceId: entry.blocker.instanceId,
        had052: entry.had052,
        had059: entry.had059,
      }));

    // Simultaneous battle damage: attacker damages living blockers (batch so Neopolitan absorbs simultaneously regardless of blocker order)
    const blockerBatchRes =
      blockerDamageEntries.some((entry) => entry.dmgFromAttacker > 0)
        ? applySimultaneousDamageBatch(
            next,
            blockerDamageEntries
              .filter((entry) => entry.dmgFromAttacker > 0)
              .map((entry) => ({
                targetInstanceId: entry.blocker.instanceId,
                amount: entry.dmgFromAttacker,
                reason: `Battle vs ${atkCard?.name ?? 'Attacker'}`,
              })),
            {
              isBattle: true,
              sourceInstanceId: attacker.instanceId,
              reason: `Battle vs ${atkCard?.name ?? 'Attacker'}`,
              battleTriggerEntries: attackerBattleTriggerEntries,
            }
          )
        : { state: next, defeatedIds: [] as string[] };
    next = blockerBatchRes.state;
    const defeatedBlockersCount = blockerBatchRes.defeatedIds.length;

    // Simultaneous battle damage: combined blockers damage attacker
    let attackerDefeated = false;
    if (totalBlockerDmg > 0) {
      const blockerNames = blockerDamageEntries.map((e) => e.cardName).join(' + ');
      const attackerRes = applyDamageToCharacter(next, attacker.instanceId, totalBlockerDmg, {
        isBattle: true,
        sourceInstanceId: blockerDamageEntries[0]?.blocker.instanceId,
        reason: `Blocked by ${blockerNames}`,
        battleTriggerEntries: blockerBattleTriggerEntries,
      });
      next = attackerRes.state;
      attackerDefeated = attackerRes.defeated;
    }

    // ON_BATTLE_DEFEAT_OPPONENT triggers for Attacker (039 Yuji Itadori, 052 Levi Ackerman, 059 Erica Black Mask)
    if (defeatedBlockersCount > 0 && attackerBattleTriggerEntries.length > 0) {
      for (let k = 0; k < defeatedBlockersCount; k++) {
        next = applyBattleDefeatTriggers(next, attackerBattleTriggerEntries, defenderId);
      }
    }

    // ON_BATTLE_DEFEAT_OPPONENT triggers for Blockers (052 Levi Ackerman, 059 Erica Black Mask)
    if (attackerDefeated && blockerBattleTriggerEntries.length > 0) {
      next = applyBattleDefeatTriggers(next, blockerBattleTriggerEntries, activeId);
    }

    next = {
      ...next,
      pendingAttack: next.pendingAttack.map((p) =>
        p.attackerInstanceId === pair.attackerInstanceId ? { ...p, damageResolved: true } : p
      ),
    };
    if (next.winnerId) return next;
    if (next.pendingInteraction) {
      return checkWinCondition({
        ...next,
        pendingInteraction: {
          ...next.pendingInteraction,
          resumeStep: next.pendingInteraction.resumeStep ?? 'COMBAT_DAMAGE',
        },
      });
    }
  }

  if (next.pendingInteraction) {
    return checkWinCondition({
      ...next,
      pendingInteraction: {
        ...next.pendingInteraction,
        resumeStep: next.pendingInteraction.resumeStep ?? 'COMBAT_DAMAGE',
      },
    });
  }

  // All pairs resolved! Check if Attack Titan (053) can attack a 2nd time, otherwise go to END
  const canContinueAttack = next.players[activeId].board.some(
    (c) =>
      !c.tapped &&
      !c.exhausted &&
      canCharacterAttackTwice(next, c) &&
      c.attacksMadeThisTurn === 1
  );

  return {
    ...next,
    pendingAttack: [],
    phase: canContinueAttack ? 'COMBAT_DECLARE_ATTACKERS' : 'END',
  };
}

function finishAttackDeclarationAfterTriggers(state: GameState): GameState {
  const next = state;
  const activeId = next.activePlayerId;
  const defenderId = getOpponentId(activeId);

  if (next.pendingAttack.length === 0) {
    return {
      ...next,
      phase: 'END',
    };
  }

  // 3. Open ResponseWindow if defender has any legal response (e.g. Rewind Time, Fang of Leviathan, Confinement, Judgement Cut)
  const attackItem: PendingStackItem = {
    id: `stk_${next.nextInstanceCounter + 1}`,
    sourcePlayerId: activeId,
    kind: 'DECLARE_ATTACK',
    resolved: false,
  };
  if (hasAnyLegalResponse(next, defenderId, attackItem)) {
    return {
      ...next,
      nextInstanceCounter: next.nextInstanceCounter + 1,
      responseWindow: {
        id: `rw_${next.nextInstanceCounter + 1}`,
        openedByAction: attackItem,
        stack: [attackItem],
        priorityPlayerId: defenderId,
        consecutivePasses: 1,
      },
    };
  }

  return {
    ...next,
    phase: 'COMBAT_DECLARE_BLOCKERS',
  };
}

function finalizeAttackDeclaration(state: GameState): GameState {
  let next = state;
  const activeId = next.activePlayerId;
  const defenderId = getOpponentId(activeId);

  if (next.pendingAttack.length === 0) {
    return {
      ...next,
      phase: 'END',
    };
  }

  // 1. Trigger 080 False Mercy trap on attacking characters
  for (const pair of [...next.pendingAttack]) {
    const atk = next.players[activeId].board.find(
      (c) => c.instanceId === pair.attackerInstanceId
    );
    if (atk?.trappedByFalseMercy) {
      next = defeatBoardCharacter(next, atk.instanceId, { reason: 'False Mercy trap' });
    }
  }

  // 2. Trigger ON_ATTACKED passives on defender's board: 029 Ruby Rose (Sniper Form), 057 James (Hide)
  const defenders = [...next.players[defenderId].board];
  for (const def of defenders) {
    if (areAbilitiesNegated(next, def)) continue;
    const effs = getActiveEffects(next, def);
    for (const e of effs) {
      if (e.id === '029_sniper_form' || e.id === '057_hide') {
        for (const pair of [...next.pendingAttack]) {
          if (isInstanceInPlay(next, pair.attackerInstanceId)) {
            next = applyDamageToCharacter(next, pair.attackerInstanceId, 1, {
              sourceInstanceId: def.instanceId,
              reason: e.name ?? 'On Attacked passive',
            }).state;
          }
        }
      }
    }
  }

  if (next.pendingInteraction) {
    return checkWinCondition({
      ...next,
      pendingInteraction: {
        ...next.pendingInteraction,
        resumeStep: next.pendingInteraction.resumeStep ?? 'DECLARE_ATTACK_FINISH',
      },
    });
  }

  return finishAttackDeclarationAfterTriggers(next);
}

export function applyAction(state: GameState, action: GameAction): GameState {
  if (state.winnerId) {
    return state;
  }

  if (action.type === 'SET_TURN_TIMER') {
    const normalized =
      typeof action.turnTimerSeconds === 'number' && action.turnTimerSeconds > 0
        ? Math.round(action.turnTimerSeconds)
        : null;
    if ((state.turnTimerSeconds ?? null) === normalized) return state;
    return appendLog(
      {
        ...state,
        turnTimerSeconds: normalized,
      },
      normalized
        ? `Turn timer set to ${Math.floor(normalized / 60)}:${String(normalized % 60).padStart(2, '0')}.`
        : 'Turn timer disabled.'
    );
  }

  if (action.type === 'TIMEOUT_TURN') {
    let next = state;
    const timedTurn = next.turnNumber;

    // 1. Drain any pending response window or interaction first so state cannot deadlock
    let safety = 0;
    while ((next.responseWindow || next.pendingInteraction) && !next.winnerId && safety < 16) {
      safety += 1;
      if (next.pendingInteraction) {
        const inter = next.pendingInteraction;
        const cands = inter.candidateIds ?? [];
        if (inter.kind === 'DIVIDE_DAMAGE' && cands.length > 0) {
          const dist: Record<string, number> = {};
          for (const cid of cands) dist[cid] = 0;
          dist[cands[0]] = inter.totalAmount ?? 0;
          next = applyAction(next, {
            type: 'RESOLVE_INTERACTION',
            playerId: inter.playerId,
            distribution: dist,
          });
        } else {
          next = applyAction(next, {
            type: 'RESOLVE_INTERACTION',
            playerId: inter.playerId,
            selectedIds: cands.length > 0 ? [cands[0]] : undefined,
            accept: false,
          });
        }
      } else if (next.responseWindow) {
        next = applyAction(next, {
          type: 'PASS_PRIORITY',
          playerId: next.responseWindow.priorityPlayerId,
        });
      }
    }

    if (next.winnerId || next.turnNumber !== timedTurn) {
      return next;
    }

    // 2. If combat blockers are pending, auto-confirm current blocker selections and resolve damage
    if (next.phase === 'COMBAT_DECLARE_BLOCKERS') {
      next = applyAction(next, {
        type: 'CONFIRM_BLOCKERS',
        playerId: getOpponentId(next.activePlayerId),
      });
      let dmgSafety = 0;
      while ((next.responseWindow || next.pendingInteraction) && !next.winnerId && dmgSafety < 12) {
        dmgSafety += 1;
        if (next.pendingInteraction) {
          const inter = next.pendingInteraction;
          const cands = inter.candidateIds ?? [];
          next = applyAction(next, {
            type: 'RESOLVE_INTERACTION',
            playerId: inter.playerId,
            selectedIds: cands.length > 0 ? [cands[0]] : undefined,
            accept: false,
          });
        } else if (next.responseWindow) {
          next = applyAction(next, {
            type: 'PASS_PRIORITY',
            playerId: next.responseWindow.priorityPlayerId,
          });
        }
      }
      if (next.winnerId || next.turnNumber !== timedTurn) {
        return next;
      }
    }

    // 3. Enforce hand limit down to (limit - 1) if hand limit is enabled and exceeded
    const timeoutRules = getEffectiveRules(next);
    const activePlayer = next.players[next.activePlayerId];
    if (
      timeoutRules.handSizeLimit !== null &&
      activePlayer.hand.length > timeoutRules.handSizeLimit
    ) {
      const targetHand = getHandDiscardTarget(timeoutRules.handSizeLimit);
      const excessCount = activePlayer.hand.length - targetHand;
      const discarded = activePlayer.hand.slice(-excessCount);
      const nextHand = activePlayer.hand.slice(0, activePlayer.hand.length - excessCount);
      next = {
        ...next,
        players: {
          ...next.players,
          [next.activePlayerId]: {
            ...activePlayer,
            hand: nextHand,
            discardPile: [...activePlayer.discardPile, ...discarded],
          },
        },
      };
      next = appendLog(
        next,
        `${activePlayer.name} timed out and auto-discarded ${discarded.length} card(s) to meet hand limit.`
      );
    }

    const timedOutName = next.players[next.activePlayerId].name;
    next = executeEndStepCleanup({
      ...next,
      responseWindow: null,
      pendingInteraction: null,
      pendingDefeatQueue: undefined,
      activeResolvingCard: null,
    });
    if (next.winnerId) return next;

    next = appendLog(next, `Turn timer expired — ${timedOutName}'s turn ended.`);
    return {
      ...next,
      turnNumber: next.turnNumber + 1,
      activePlayerId: getOpponentId(next.activePlayerId),
      phase: 'SETUP',
      pendingAttack: [],
      responseWindow: null,
      pendingInteraction: null,
      pendingDefeatQueue: undefined,
      activeResolvingCard: null,
    };
  }

  // If a PendingInteraction is active, only RESOLVE_INTERACTION from that player is allowed
  if (state.pendingInteraction) {
    if (action.type !== 'RESOLVE_INTERACTION') return state;
    if (action.playerId !== state.pendingInteraction.playerId) return state;
    return handleResolveInteraction(state, action);
  }

  switch (action.type) {
    case 'PASS_PRIORITY': {
      if (!state.responseWindow) return state;
      if (state.responseWindow.priorityPlayerId !== action.playerId) return state;

      const consecutivePasses = state.responseWindow.consecutivePasses + 1;
      if (consecutivePasses >= 2) {
        return resolveStackTopAndDrain(state);
      }

      return {
        ...state,
        responseWindow: {
          ...state.responseWindow,
          priorityPlayerId: getOpponentId(action.playerId),
          consecutivePasses,
        },
      };
    }

    case 'ADVANCE_PHASE': {
      if (state.responseWindow) return state;
      if (state.activePlayerId !== action.playerId) return state;

      const phaseRules = getEffectiveRules(state);
      // Enforce hand limit before leaving END step when enabled
      if (state.phase === 'END' && phaseRules.handSizeLimit !== null) {
        const activePlayer = state.players[state.activePlayerId];
        if (activePlayer.hand.length > phaseRules.handSizeLimit) {
          return state;
        }
      }

      let next = state;

      if (next.phase === 'SETUP') {
        next = executeSetupStep(next);
        if (next.winnerId) return next;
        return {
          ...next,
          phase: 'DRAW',
        };
      }

      if (next.phase === 'DRAW') {
        const drawCount = phaseRules.cardsDrawnPerTurn;
        if (drawCount <= 0) {
          next = appendLog(
            next,
            `${next.players[next.activePlayerId].name} skips drawing (Draw per turn set to 0).`
          );
        } else {
          const deckCount = next.players[next.activePlayerId].deck.length;
          if (deckCount > 0) {
            const actualDraw = Math.min(drawCount, deckCount);
            next = drawCards(next, next.activePlayerId, actualDraw);
            next = appendLog(
              next,
              `${next.players[next.activePlayerId].name} draws ${actualDraw} card${actualDraw === 1 ? '' : 's'}.`
            );
          } else {
            next = appendLog(
              next,
              `${next.players[next.activePlayerId].name}'s deck is empty — no card drawn.`
            );
          }
        }
        return {
          ...next,
          phase: 'MAIN',
        };
      }

      if (next.phase === 'COMBAT_DECLARE_ATTACKERS') {
        return finalizeAttackDeclaration(next);
      }

      if (next.phase === 'COMBAT_DECLARE_BLOCKERS') {
        return applyAction(next, { type: 'CONFIRM_BLOCKERS', playerId: getOpponentId(action.playerId) });
      }

      if (next.phase === 'COMBAT_DAMAGE') {
        return advanceCombatDamagePairs(next);
      }

      if (next.phase === 'END') {
        next = executeEndStepCleanup(next);
        if (next.winnerId) return next;
        if (next.pendingInteraction) {
          return checkWinCondition({
            ...next,
            pendingInteraction: {
              ...next.pendingInteraction,
              resumeStep: next.pendingInteraction.resumeStep ?? 'END_TURN_FINISH',
            },
          });
        }
        return {
          ...next,
          turnNumber: next.turnNumber + 1,
          activePlayerId: getOpponentId(next.activePlayerId),
          phase: 'SETUP',
          pendingAttack: [],
        };
      }

      // MAIN -> COMBAT_DECLARE_ATTACKERS (or END on Turn 1 unless Turn 1 combat enabled)
      const nextPhase = getNextPhase(next.phase, next.turnNumber, phaseRules.allowTurnOneCombat);
      return {
        ...next,
        phase: nextPhase,
      };
    }

    case 'DISCARD_FOR_HAND_LIMIT': {
      if (state.phase !== 'END' || state.activePlayerId !== action.playerId) return state;
      const limitRules = getEffectiveRules(state);
      if (limitRules.handSizeLimit === null) return state;
      const p = state.players[action.playerId];
      if (p.hand.length <= limitRules.handSizeLimit) return state;
      const targetHand = getHandDiscardTarget(limitRules.handSizeLimit);
      const requiredDiscard = p.hand.length - targetHand;
      if (action.cardIds.length !== requiredDiscard) return state;

      const nextHand = [...p.hand];
      const discarded: CardId[] = [];
      for (const cid of action.cardIds) {
        const idx = nextHand.indexOf(cid);
        if (idx === -1) return state;
        nextHand.splice(idx, 1);
        discarded.push(cid);
      }

      let next: GameState = {
        ...state,
        players: {
          ...state.players,
          [action.playerId]: {
            ...p,
            hand: nextHand,
            discardPile: [...p.discardPile, ...discarded],
          },
        },
      };
      next = appendLog(
        next,
        `${p.name} discards ${discarded.length} card(s) down to ${targetHand}.`
      );
      return next;
    }

    case 'PLAY_CORE_CHARACTER': {
      if (state.responseWindow) return state;
      if (state.activePlayerId !== action.playerId || state.phase !== 'MAIN') return state;

      const player = state.players[action.playerId];
      if (player.board.length >= MAX_BOARD_SLOTS) return state;
      if (!player.hand.includes(action.cardId)) return state;
      if (player.lockedHandCardIds.includes(action.cardId)) return state;

      const card = getCardById(action.cardId);
      if (!card || card.type !== 'Core Character' || card.cost === null) return state;
      if (player.coreEnergy < card.cost) return state;

      const boardSlots = resolveSlotAssignments(player.board, MAX_BOARD_SLOTS);
      if (
        action.slotIndex !== undefined &&
        (action.slotIndex < 0 ||
          action.slotIndex >= MAX_BOARD_SLOTS ||
          boardSlots[action.slotIndex] !== undefined)
      ) {
        return state;
      }
      const chosenSlot = pickFreeSlotIndex(player.board, MAX_BOARD_SLOTS, action.slotIndex);

      const nextHand = [...player.hand];
      nextHand.splice(nextHand.indexOf(action.cardId), 1);

      const created = createBoardCharacterFromCard(
        state,
        card.id,
        action.playerId,
        action.playerId,
        { slotIndex: chosenSlot }
      );
      let next = created.state;
      next = {
        ...next,
        players: {
          ...next.players,
          [action.playerId]: {
            ...next.players[action.playerId],
            coreEnergy: player.coreEnergy - card.cost,
            hand: nextHand,
            board: [...player.board, created.character],
          },
        },
        lastUndoablePlay: {
          playerId: action.playerId,
          kind: 'PLAY_CHARACTER',
          instanceId: created.character.instanceId,
          cardId: card.id,
          turnNumber: next.turnNumber,
        },
        lastEvent: {
          id: next.nextInstanceCounter + 1,
          type: 'PLAY_CARD',
          playerId: action.playerId,
          cardId: card.id,
          summary: `${player.name} played ${card.name}`,
        },
      };
      next = appendLog(next, `${player.name} plays ${card.name} (${card.cost} Energy).`);

      const oppId = getOpponentId(action.playerId);
      const charStackItem: PendingStackItem = {
        id: `stk_${next.nextInstanceCounter + 1}`,
        sourcePlayerId: action.playerId,
        kind: 'PLAY_CHARACTER',
        cardId: card.id,
        sourceInstanceId: created.character.instanceId,
        resolved: false,
      };
      const previewForRewind: GameState = {
        ...next,
        responseWindow: {
          id: 'rw_preview',
          openedByAction: charStackItem,
          stack: [charStackItem],
          priorityPlayerId: oppId,
          consecutivePasses: 1,
        },
      };
      if (
        next.players[oppId].setRow.some(
          (sc) => sc.cardId === '020' && isReactionActivatable(previewForRewind, oppId, sc)
        )
      ) {
        return {
          ...next,
          nextInstanceCounter: next.nextInstanceCounter + 1,
          responseWindow: {
            id: `rw_${next.nextInstanceCounter + 1}`,
            openedByAction: charStackItem,
            stack: [charStackItem],
            priorityPlayerId: oppId,
            consecutivePasses: 1,
          },
        };
      }

      return next;
    }

    case 'SET_CARD': {
      if (state.responseWindow) return state;
      if (state.activePlayerId !== action.playerId || state.phase !== 'MAIN') return state;

      const player = state.players[action.playerId];
      if (player.setRow.length >= MAX_SET_SLOTS) return state;
      if (!player.hand.includes(action.cardId)) return state;
      if (player.lockedHandCardIds.includes(action.cardId)) return state;

      const card = getCardById(action.cardId);
      if (!card || (card.type !== 'Action Card' && card.type !== 'Reaction Card')) return state;

      const setSlots = resolveSlotAssignments(player.setRow, MAX_SET_SLOTS);
      if (
        action.slotIndex !== undefined &&
        (action.slotIndex < 0 ||
          action.slotIndex >= MAX_SET_SLOTS ||
          setSlots[action.slotIndex] !== undefined)
      ) {
        return state;
      }
      const chosenSetSlot = pickFreeSlotIndex(player.setRow, MAX_SET_SLOTS, action.slotIndex);

      const nextHand = [...player.hand];
      nextHand.splice(nextHand.indexOf(action.cardId), 1);

      const allocated = allocateInstanceId(state, 'set');
      const setCard: SetCard = {
        instanceId: allocated.id,
        slotIndex: chosenSetSlot,
        cardId: card.id,
        ownerId: action.playerId,
        turnSet: allocated.state.turnNumber,
      };
      let next: GameState = {
        ...allocated.state,
        players: {
          ...allocated.state.players,
          [action.playerId]: {
            ...player,
            hand: nextHand,
            setRow: [...player.setRow, setCard],
          },
        },
      };
      return appendLog(next, `${player.name} sets a card face-down in Action/Reaction slot.`);
    }

    case 'PLAY_ACTION_CARD': {
      const player = state.players[action.playerId];
      const setCard = action.setInstanceId
        ? player.setRow.find(
            (s) => s.instanceId === action.setInstanceId && s.cardId === action.cardId
          )
        : undefined;

      if (action.setInstanceId) {
        if (!setCard) return state;
      } else {
        if (!player.hand.includes(action.cardId)) return state;
        if (player.lockedHandCardIds.includes(action.cardId)) return state;
        if (player.setRow.length >= MAX_SET_SLOTS) return state;
      }

      const card = getCardById(action.cardId);
      if (!card || card.type !== 'Action Card') return state;

      // Timing validation:
      // - Normally: your MAIN phase without open ResponseWindow
      // - 001 Formify: any point during your turn
      // - Undertale Action cards with Sans on board: any point during either player's turn
      const isFormifyInstant = card.id === '001' && state.activePlayerId === action.playerId;
      const isSansInstant = card.series === 'Undertale' && hasSansFlash(state, action.playerId);

      if (state.responseWindow) {
        if (state.responseWindow.priorityPlayerId !== action.playerId) return state;
        if (!isFormifyInstant && !isSansInstant) return state;
      } else {
        if (!isFormifyInstant && !isSansInstant) {
          if (state.activePlayerId !== action.playerId || state.phase !== 'MAIN') return state;
        }
      }

      const cost = getActionCardCost(
        state,
        action.playerId,
        card,
        action.targetIds,
        action.chosenCost
      );
      if (cost === null || player.coreEnergy < cost) return state;
      if (!checkCardPlayCondition(state, action.playerId, card, action.targetIds)) return state;

      const nextHand = [...player.hand];
      const nextSetRow = setCard
        ? player.setRow.filter((s) => s.instanceId !== setCard.instanceId)
        : player.setRow;
      if (!setCard) {
        nextHand.splice(nextHand.indexOf(card.id), 1);
      }

      const allocated = allocateInstanceId(state, 'stk');
      const stackItem: PendingStackItem = {
        id: allocated.id,
        sourcePlayerId: action.playerId,
        kind: 'PLAY_ACTION',
        cardId: card.id,
        targetIds: action.targetIds,
        chosenCost: action.chosenCost,
        branchIndex: action.branchIndex,
        resolved: false,
      };

      const resolvingSlotIndex = setCard
        ? setCard.slotIndex ?? pickFreeSlotIndex(nextSetRow, MAX_SET_SLOTS, action.slotIndex)
        : pickFreeSlotIndex(player.setRow, MAX_SET_SLOTS, action.slotIndex);
      let next: GameState = {
        ...allocated.state,
        activeResolvingCard: {
          playerId: action.playerId,
          cardId: card.id,
          slotIndex: resolvingSlotIndex,
        },
        players: {
          ...allocated.state.players,
          [action.playerId]: {
            ...player,
            coreEnergy: player.coreEnergy - cost,
            hand: nextHand,
            setRow: nextSetRow,
          },
        },
        lastEvent: {
          id: allocated.state.nextInstanceCounter + 1,
          type: 'PLAY_CARD',
          playerId: action.playerId,
          cardId: card.id,
          summary: setCard
            ? `${player.name} played set ${card.name}`
            : `${player.name} played ${card.name}`,
        },
      };
      const targetSuffix = formatPublicLogTargets(state, action.targetIds);
      next = appendLog(
        next,
        setCard
          ? `${player.name} flips and plays set ${card.name} (${cost} Energy)${targetSuffix}.`
          : `${player.name} plays ${card.name} (${cost} Energy)${targetSuffix}.`
      );

      const oppId = getOpponentId(action.playerId);
      if (next.responseWindow) {
        return {
          ...next,
          responseWindow: {
            ...next.responseWindow,
            stack: [...next.responseWindow.stack, stackItem],
            priorityPlayerId: oppId,
            consecutivePasses: 1,
          },
        };
      }

      if (hasAnyLegalResponse(next, oppId, stackItem)) {
        return {
          ...next,
          responseWindow: {
            id: `rw_${next.nextInstanceCounter + 1}`,
            openedByAction: stackItem,
            stack: [stackItem],
            priorityPlayerId: oppId,
            consecutivePasses: 1,
          },
        };
      }

      next = resolveEffectByCardId(next, action.playerId, card, stackItem);
      return {
        ...next,
        activeResolvingCard: null,
        players: {
          ...next.players,
          [action.playerId]: {
            ...next.players[action.playerId],
            discardPile: [...next.players[action.playerId].discardPile, card.id],
          },
        },
      };
    }

    case 'ACTIVATE_REACTION': {
      const player = state.players[action.playerId];
      const setCard = player.setRow.find((s) => s.instanceId === action.instanceId);
      if (!setCard) return state;
      if (!isReactionActivatable(state, action.playerId, setCard)) return state;

      const card = getCardById(setCard.cardId);
      if (!card) return state;
      const cost = card.cost ?? 0;

      if (state.responseWindow && state.responseWindow.priorityPlayerId !== action.playerId) {
        return state;
      }
      if (!checkCardPlayCondition(state, action.playerId, card, action.targetIds)) {
        return state;
      }

      const allocated = allocateInstanceId(state, 'stk');
      const stackItem: PendingStackItem = {
        id: allocated.id,
        sourcePlayerId: action.playerId,
        kind: 'PLAY_REACTION',
        cardId: card.id,
        setInstanceId: setCard.instanceId,
        targetIds: action.targetIds,
        resolved: false,
      };

      let next: GameState = {
        ...allocated.state,
        activeResolvingCard: {
          playerId: action.playerId,
          cardId: card.id,
          slotIndex: setCard.slotIndex,
        },
        players: {
          ...allocated.state.players,
          [action.playerId]: {
            ...player,
            coreEnergy: player.coreEnergy - cost,
            setRow: player.setRow.filter((s) => s.instanceId !== setCard.instanceId),
          },
        },
        lastEvent: {
          id: allocated.state.nextInstanceCounter + 1,
          type: 'PLAY_CARD',
          playerId: action.playerId,
          cardId: card.id,
          summary: `${player.name} activated ${card.name}!`,
        },
      };
      const targetSuffix = formatPublicLogTargets(state, action.targetIds);
      next = appendLog(next, `${player.name} activates Reaction: ${card.name}${targetSuffix}!`);

      const oppId = getOpponentId(action.playerId);
      if (next.responseWindow) {
        return {
          ...next,
          responseWindow: {
            ...next.responseWindow,
            stack: [...next.responseWindow.stack, stackItem],
            priorityPlayerId: oppId,
            consecutivePasses: 1,
          },
        };
      }

      if (hasAnyLegalResponse(next, oppId, stackItem)) {
        return {
          ...next,
          responseWindow: {
            id: `rw_${next.nextInstanceCounter + 1}`,
            openedByAction: stackItem,
            stack: [stackItem],
            priorityPlayerId: oppId,
            consecutivePasses: 1,
          },
        };
      }

      next = resolveEffectByCardId(next, action.playerId, card, stackItem);
      return {
        ...next,
        activeResolvingCard: null,
        players: {
          ...next.players,
          [action.playerId]: {
            ...next.players[action.playerId],
            discardPile: [...next.players[action.playerId].discardPile, card.id],
          },
        },
      };
    }

    case 'ACTIVATE_ABILITY': {
      // Special case: 084 Kyrie While Fallen in discard pile
      if (action.instanceId === 'fallen:084' && action.abilityId === '084_come_home_safe') {
        const player = state.players[action.playerId];
        if (!player.discardPile.includes('084')) return state;
        if (player.coreEnergy < 1) return state;
        if (player.usedKyrieOnTurnNumber === state.turnNumber) return state;
        const canUseTiming = state.responseWindow
          ? state.responseWindow.priorityPlayerId === action.playerId
          : state.activePlayerId === action.playerId ||
            (state.phase === 'COMBAT_DECLARE_BLOCKERS' &&
              getOpponentId(state.activePlayerId) === action.playerId);
        if (!canUseTiming) {
          return state;
        }
        const targetId = action.targetIds?.[0];
        if (!targetId || !player.board.some((c) => c.instanceId === targetId)) return state;

        let next: GameState = {
          ...state,
          players: {
            ...state.players,
            [action.playerId]: {
              ...player,
              coreEnergy: player.coreEnergy - 1,
              usedKyrieOnTurnNumber: state.turnNumber,
              board: player.board.map((c) =>
                c.instanceId === targetId ? { ...c, preventAllDamageThisTurn: true } : c
              ),
            },
          },
        };
        return appendLog(next, `Kyrie's Come Home Safe (While Fallen) protects an ally this turn!`);
      }

      if (
        !canActivateCharacterAbility(
          state,
          action.playerId,
          action.instanceId,
          action.abilityId,
          action.targetIds
        )
      ) {
        return state;
      }

      const player = state.players[action.playerId];
      const char = player.board.find((c) => c.instanceId === action.instanceId)!;
      const eff = getActiveEffects(state, char).find((e) => e.id === action.abilityId)!;

      // Tap the character immediately as activation cost
      const updatedBoard = player.board.map((c) => {
        if (c.instanceId !== char.instanceId) return c;
        return {
          ...c,
          tapped: true,
          usedOncePerTurnAbilities:
            eff.frequency === 'ONCE_PER_TURN'
              ? [...c.usedOncePerTurnAbilities, action.abilityId]
              : c.usedOncePerTurnAbilities,
          usedOnceWhileInPlayAbilities:
            eff.frequency === 'ONCE_WHILE_IN_PLAY'
              ? [...c.usedOnceWhileInPlayAbilities, action.abilityId]
              : c.usedOnceWhileInPlayAbilities,
        };
      });

      const allocated = allocateInstanceId(state, 'stk');
      const stackItem: PendingStackItem = {
        id: allocated.id,
        sourcePlayerId: action.playerId,
        kind: 'ACTIVATE_ABILITY',
        cardId: char.cardId,
        sourceInstanceId: char.instanceId,
        abilityId: action.abilityId,
        targetIds: action.targetIds,
        branchIndex: action.branchIndex,
        resolved: false,
      };

      let next: GameState = {
        ...allocated.state,
        players: {
          ...allocated.state.players,
          [action.playerId]: {
            ...player,
            board: updatedBoard,
          },
        },
      };
      const targetSuffix = formatPublicLogTargets(state, action.targetIds);
      next = appendLog(
        next,
        `${player.name} activates ${getCardById(char.cardId)?.name ?? 'Character'} — ${
          eff.name ?? action.abilityId
        }${targetSuffix}.`
      );

      const oppId = getOpponentId(action.playerId);
      if (next.responseWindow) {
        return {
          ...next,
          responseWindow: {
            ...next.responseWindow,
            stack: [...next.responseWindow.stack, stackItem],
            priorityPlayerId: oppId,
            consecutivePasses: 1,
          },
        };
      }

      if (hasAnyLegalResponse(next, oppId, stackItem)) {
        return {
          ...next,
          responseWindow: {
            id: `rw_${next.nextInstanceCounter + 1}`,
            openedByAction: stackItem,
            stack: [stackItem],
            priorityPlayerId: oppId,
            consecutivePasses: 1,
          },
        };
      }

      return resolveAbilityItem(next, stackItem);
    }

    case 'DECLARE_ATTACKER': {
      if (state.responseWindow) return state;
      if (state.turnNumber === 1 && !getEffectiveRules(state).allowTurnOneCombat) return state;
      if (
        state.activePlayerId !== action.playerId ||
        state.phase !== 'COMBAT_DECLARE_ATTACKERS'
      ) {
        return state;
      }

      const player = state.players[action.playerId];
      const char = player.board.find((c) => c.instanceId === action.attackerInstanceId);
      if (!char) return state;
      if (char.tapped || char.exhausted) return state;
      if (state.pendingAttack.some((a) => a.attackerInstanceId === char.instanceId)) return state;

      const maxAttacks = canCharacterAttackTwice(state, char) ? 2 : 1;
      if (char.attacksMadeThisTurn >= maxAttacks) return state;

      const nextAttacks = char.attacksMadeThisTurn + 1;
      const becomesExhausted = nextAttacks >= maxAttacks;

      let next: GameState = {
        ...state,
        players: {
          ...state.players,
          [action.playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === char.instanceId
                ? {
                    ...c,
                    attacksMadeThisTurn: nextAttacks,
                    exhausted: becomesExhausted,
                  }
                : c
            ),
          },
        },
        pendingAttack: [
          ...state.pendingAttack,
          {
            attackerInstanceId: char.instanceId,
            blockerInstanceIds: [],
          },
        ],
      };
      return appendLog(
        next,
        `${player.name} declares ${getCardById(char.cardId)?.name ?? 'Character'} as an attacker.`
      );
    }

    case 'UNDECLARE_ATTACKER': {
      if (state.responseWindow) return state;
      if (
        state.activePlayerId !== action.playerId ||
        state.phase !== 'COMBAT_DECLARE_ATTACKERS'
      ) {
        return state;
      }
      if (!state.pendingAttack.some((a) => a.attackerInstanceId === action.attackerInstanceId)) {
        return state;
      }
      const player = state.players[action.playerId];
      return {
        ...state,
        players: {
          ...state.players,
          [action.playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === action.attackerInstanceId
                ? {
                    ...c,
                    attacksMadeThisTurn: Math.max(0, c.attacksMadeThisTurn - 1),
                    exhausted: false,
                  }
                : c
            ),
          },
        },
        pendingAttack: state.pendingAttack.filter(
          (a) => a.attackerInstanceId !== action.attackerInstanceId
        ),
      };
    }

    case 'CONFIRM_ATTACKERS': {
      if (state.responseWindow) return state;
      if (
        state.activePlayerId !== action.playerId ||
        state.phase !== 'COMBAT_DECLARE_ATTACKERS'
      ) {
        return state;
      }
      return finalizeAttackDeclaration(state);
    }

    case 'DECLARE_BLOCKER': {
      if (state.responseWindow) return state;
      const defenderId = getOpponentId(state.activePlayerId);
      if (action.playerId !== defenderId || state.phase !== 'COMBAT_DECLARE_BLOCKERS') {
        return state;
      }

      const attackIdx = state.pendingAttack.findIndex(
        (a) => a.attackerInstanceId === action.attackerInstanceId
      );
      if (attackIdx === -1) return state;

      const attacker = state.players[state.activePlayerId].board.find(
        (c) => c.instanceId === action.attackerInstanceId
      );
      if (!attacker) return state;

      if (action.blockerInstanceId === null) {
        return {
          ...state,
          pendingAttack: state.pendingAttack.map((a, idx) =>
            idx === attackIdx ? { ...a, blockerInstanceIds: [] } : a
          ),
        };
      }

      if (isCharacterUnblockable(state, attacker)) return state;

      const defender = state.players[defenderId];
      const blocker = defender.board.find((c) => c.instanceId === action.blockerInstanceId);
      if (!blocker) return state;

      // Only untapped and unexhausted characters can block (unless 012 Body Guard granted exemption)
      if ((blocker.tapped || blocker.exhausted) && !blocker.canBlockTappedOrExhaustedThisTurn) {
        return state;
      }

      const targetEntry = state.pendingAttack[attackIdx];
      const alreadyBlockingThis = targetEntry.blockerInstanceIds.includes(action.blockerInstanceId);

      // If already blocking this exact attacker, toggle it off
      if (alreadyBlockingThis) {
        return {
          ...state,
          pendingAttack: state.pendingAttack.map((a, idx) =>
            idx === attackIdx
              ? {
                  ...a,
                  blockerInstanceIds: a.blockerInstanceIds.filter(
                    (bid) => bid !== action.blockerInstanceId
                  ),
                }
              : a
          ),
        };
      }

      // A single defender can block multiple attackers simultaneously, and multiple defenders
      // can also block the same attacker: append to this attacker without stripping other attackers.
      return {
        ...state,
        pendingAttack: state.pendingAttack.map((a, idx) =>
          idx === attackIdx
            ? {
                ...a,
                blockerInstanceIds: [...a.blockerInstanceIds, action.blockerInstanceId!],
              }
            : a
        ),
      };
    }

    case 'UNDECLARE_BLOCKER': {
      if (state.responseWindow) return state;
      const defenderId = getOpponentId(state.activePlayerId);
      if (action.playerId !== defenderId || state.phase !== 'COMBAT_DECLARE_BLOCKERS') {
        return state;
      }
      return {
        ...state,
        pendingAttack: state.pendingAttack.map((a) => {
          if (action.attackerInstanceId && a.attackerInstanceId !== action.attackerInstanceId) {
            return a;
          }
          return a.blockerInstanceIds.includes(action.blockerInstanceId)
            ? {
                ...a,
                blockerInstanceIds: a.blockerInstanceIds.filter(
                  (bid) => bid !== action.blockerInstanceId
                ),
              }
            : a;
        }),
      };
    }

    case 'CONFIRM_BLOCKERS': {
      if (state.responseWindow) return state;
      const defenderId = getOpponentId(state.activePlayerId);
      if (action.playerId !== defenderId || state.phase !== 'COMBAT_DECLARE_BLOCKERS') {
        return state;
      }

      let next: GameState = {
        ...state,
        pendingAttack: state.pendingAttack.map((a) => ({
          ...a,
          wasBlocked: a.blockerInstanceIds.length > 0,
        })),
      };

      // Check 076 Undyne on blocking (Rulebook p.7: "If Undyne blocks and is defeated, Undyne's ability still triggers at end of turn")
      // Deduplicate by Undyne instanceId so blocking multiple attackers with one Undyne queues one search.
      const undyneBlockerIds = new Set<string>();
      for (const a of next.pendingAttack) {
        for (const bid of a.blockerInstanceIds) {
          if (undyneBlockerIds.has(bid)) continue;
          const blk = next.players[defenderId].board.find((c) => c.instanceId === bid);
          if (blk && getActiveEffects(next, blk).some((e) => e.id === '076_unbreakable_determination')) {
            undyneBlockerIds.add(bid);
          }
        }
      }
      const undyneBlocks = undyneBlockerIds.size;
      if (undyneBlocks > 0) {
        next = {
          ...next,
          players: {
            ...next.players,
            [defenderId]: {
              ...next.players[defenderId],
              pendingUndyneSearchCount:
                next.players[defenderId].pendingUndyneSearchCount + undyneBlocks,
            },
          },
        };
      }

      const blockParts: string[] = [];
      for (const pair of next.pendingAttack) {
        const atk = next.players[next.activePlayerId].board.find(
          (c) => c.instanceId === pair.attackerInstanceId
        );
        const atkName = atk ? getCardById(atk.cardId)?.name ?? 'Attacker' : 'Attacker';
        if (pair.blockerInstanceIds.length === 0) {
          blockParts.push(`No block on ${atkName}`);
        } else {
          const blkNames = pair.blockerInstanceIds
            .map((bid) => {
              const b = next.players[defenderId].board.find((c) => c.instanceId === bid);
              return b ? getCardById(b.cardId)?.name ?? 'Blocker' : 'Blocker';
            })
            .join(' + ');
          blockParts.push(`${blkNames} blocks ${atkName}`);
        }
      }
      if (blockParts.length > 0) {
        next = appendLog(next, `${next.players[defenderId].name}: ${blockParts.join(' · ')}.`);
      }

      next = {
        ...next,
        phase: 'COMBAT_DAMAGE',
      };

      // Open ResponseWindow if defender can respond before Damage Step (e.g. 072 Blue Might, 030 Jaune Arc, 049 Reiner)
      if (hasAnyLegalResponse(next, defenderId)) {
        const item: PendingStackItem = {
          id: `stk_${next.nextInstanceCounter + 1}`,
          sourcePlayerId: defenderId,
          kind: 'COMBAT_DAMAGE_STEP',
          resolved: false,
        };
        return {
          ...next,
          nextInstanceCounter: next.nextInstanceCounter + 1,
          responseWindow: {
            id: `rw_${next.nextInstanceCounter + 1}`,
            openedByAction: item,
            stack: [item],
            priorityPlayerId: defenderId,
            consecutivePasses: 1,
          },
        };
      }

      return advanceCombatDamagePairs(next);
    }

    case 'FORFEIT': {
      if (state.winnerId) return state;
      const forfeiter = state.players[action.playerId];
      const winnerId = getOpponentId(action.playerId);
      const winner = state.players[winnerId];
      const reasonText = action.reason
        ? `${forfeiter.name} ${action.reason} — ${winner.name} wins by forfeit!`
        : `${forfeiter.name} forfeited — ${winner.name} wins!`;

      const next: GameState = {
        ...state,
        winnerId,
        responseWindow: null,
        pendingInteraction: null,
        pendingDefeatQueue: undefined,
        pendingAttack: [],
        activeResolvingCard: null,
        lastEvent: {
          id: (state.lastEvent?.id ?? 0) + 1,
          type: 'PHASE',
          playerId: winnerId,
          summary: reasonText,
        },
      };
      return appendLog(next, reasonText);
    }

    default:
      return state;
  }
}

function applyBattleDefeatTriggers(
  state: GameState,
  entries: BattleDefeatTriggerEntry[],
  defeatedPlayerId: PlayerId
): GameState {
  let next = state;
  for (const entry of entries) {
    if (entry.had039) {
      next = dealCoreDamage(next, defeatedPlayerId, 1, 'Yuji Itadori — Divergent Fist');
    }
    if (entry.had052 && entry.instanceId && isInstanceInPlay(next, entry.instanceId)) {
      next = {
        ...next,
        players: {
          ...next.players,
          [entry.controllerId]: {
            ...next.players[entry.controllerId],
            board: next.players[entry.controllerId].board.map((c) =>
              c.instanceId === entry.instanceId
                ? { ...c, permanentPowerMod: c.permanentPowerMod + 1 }
                : c
            ),
          },
        },
      };
      next = appendLog(next, `Levi Ackerman's Blitz triggers — permanently gains +1 Power!`);
    }
    if (entry.had059) {
      next = dealCoreDamage(next, entry.controllerId, 1, 'Erica Slaughter — One More Scar');
    }
  }
  return next;
}

function drainPendingDefeatQueue(
  state: GameState,
  inheritedResumeStep?: PendingInteraction['resumeStep']
): GameState {
  let next = state;
  while (
    !next.pendingInteraction &&
    !next.winnerId &&
    next.pendingDefeatQueue &&
    next.pendingDefeatQueue.length > 0
  ) {
    const [entry, ...rest] = next.pendingDefeatQueue;
    next = {
      ...next,
      pendingDefeatQueue: rest.length > 0 ? rest : undefined,
    };
    const found = findBoardCharacter(next, entry.instanceId);
    if (!found) continue;
    next = defeatBoardCharacter(next, entry.instanceId, {
      reason: entry.reason,
      removeFromPlayInsteadOfDiscard: entry.removeFromPlayInsteadOfDiscard,
      battleTriggerEntries: entry.battleTriggerEntries,
    });
    if (
      !next.pendingInteraction &&
      !isInstanceInPlay(next, entry.instanceId) &&
      entry.battleTriggerEntries &&
      entry.battleTriggerEntries.length > 0
    ) {
      next = applyBattleDefeatTriggers(next, entry.battleTriggerEntries, found.playerId);
    }
  }

  if (next.pendingInteraction && inheritedResumeStep && !next.pendingInteraction.resumeStep) {
    next = {
      ...next,
      pendingInteraction: {
        ...next.pendingInteraction,
        resumeStep: inheritedResumeStep,
      },
    };
  }

  return next;
}

function finalizePendingInteractionResolution(
  state: GameState,
  resumeStep?: PendingInteraction['resumeStep']
): GameState {
  let next = state;
  if (next.pendingInteraction && resumeStep && !next.pendingInteraction.resumeStep) {
    next = {
      ...next,
      pendingInteraction: {
        ...next.pendingInteraction,
        resumeStep,
      },
    };
  }

  next = drainPendingDefeatQueue(next, resumeStep);
  if (next.pendingInteraction || next.winnerId) {
    return checkWinCondition(next);
  }

  if (resumeStep === 'COMBAT_DAMAGE') {
    return checkWinCondition(advanceCombatDamagePairs(next));
  }
  if (resumeStep === 'DECLARE_ATTACK_FINISH') {
    return checkWinCondition(finishAttackDeclarationAfterTriggers(next));
  }
  if (resumeStep === 'END_TURN_FINISH') {
    return checkWinCondition({
      ...next,
      turnNumber: next.turnNumber + 1,
      activePlayerId: getOpponentId(next.activePlayerId),
      phase: 'SETUP',
      pendingAttack: [],
    });
  }

  return checkWinCondition(next);
}

function handleResolveInteraction(
  state: GameState,
  action: Extract<GameAction, { type: 'RESOLVE_INTERACTION' }>
): GameState {
  const inter = state.pendingInteraction!;
  const resolved = handleResolveInteractionBody(state, action);
  if (resolved === state) {
    return state;
  }
  return finalizePendingInteractionResolution(resolved, inter.resumeStep);
}

function handleResolveInteractionBody(
  state: GameState,
  action: Extract<GameAction, { type: 'RESOLVE_INTERACTION' }>
): GameState {
  const inter = state.pendingInteraction!;
  const playerId = inter.playerId;
  const player = state.players[playerId];
  const oppId = getOpponentId(playerId);
  const opp = state.players[oppId];

  let next: GameState = {
    ...state,
    pendingInteraction: null,
  };

  switch (inter.kind) {
    case 'LOOK_TOP_DECK_KEEP_OR_DISCARD': {
      if (player.deck.length === 0) return next;
      const [top, ...rest] = player.deck;
      const keep = action.accept !== false;
      next = {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            deck: rest,
            hand: keep ? [...player.hand, top] : player.hand,
            discardPile: keep ? player.discardPile : [...player.discardPile, top],
          },
        },
      };
      return appendLog(
        next,
        `Max Caulfield's Focus ${keep ? 'adds the top card to hand' : `discards ${getCardById(top)?.name ?? top}`}.`
      );
    }

    case 'REVEAL_CARD_CONFIRM': {
      return next;
    }

    case 'DISCARD_HAND_CARD_THEN_SEARCH': {
      const discardId = action.selectedIds?.[0];
      if (!discardId || !player.hand.includes(discardId)) return { ...state };
      const nextHand = [...player.hand];
      nextHand.splice(nextHand.indexOf(discardId), 1);
      const candidates = Array.from(
        new Set(
          player.deck.filter((cid) => {
            const c = getCardById(cid);
            return (
              c &&
              c.series === 'Life is Strange' &&
              (c.type === 'Action Card' || c.type === 'Reaction Card')
            );
          })
        )
      );
      next = {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            hand: nextHand,
            discardPile: [...player.discardPile, discardId],
          },
        },
      };
      if (candidates.length === 0) return next;
      return {
        ...next,
        pendingInteraction: {
          id: `int_${next.nextInstanceCounter + 1}`,
          kind: 'SEARCH_DECK',
          playerId,
          sourceCardId: '016',
          sourceInstanceId: inter.sourceInstanceId,
          title: 'Frank Bowers — Good Man',
          description: 'Add 1 Life is Strange Action or Reaction card from your deck to your hand.',
          candidateIds: candidates,
          minSelect: 1,
          maxSelect: 1,
        },
      };
    }

    case 'SEARCH_DECK': {
      const chosenId = action.selectedIds?.[0];
      if (!chosenId || !player.deck.includes(chosenId)) return { ...state };
      const deckCopy = [...player.deck];
      deckCopy.splice(deckCopy.indexOf(chosenId), 1);
      const shuf = shuffleWithRng(deckCopy, next);
      next = shuf.state;
      next = {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...next.players[playerId],
            deck: shuf.shuffled,
            hand: [...next.players[playerId].hand, chosenId],
          },
        },
      };
      next = recordTutorReveal(next, playerId, [chosenId], inter.sourceCardId);
      const searchSource = inter.title ? ` (${inter.title})` : '';
      return appendLog(
        next,
        `${player.name} searched ${getCardById(chosenId)?.name ?? chosenId} from deck${searchSource}.`
      );
    }

    case 'CHOOSE_OPPONENT_HAND_LOCK': {
      const chosenId = action.selectedIds?.[0];
      if (!chosenId || !opp.hand.includes(chosenId)) return { ...state };
      next = {
        ...next,
        players: {
          ...next.players,
          [oppId]: {
            ...opp,
            lockedHandCardIds: [...opp.lockedHandCardIds, chosenId],
          },
        },
      };
      return appendLog(
        next,
        `Shinigami Eyes locks ${getCardById(chosenId)?.name ?? 'card'} until next turn.`
      );
    }

    case 'DIVIDE_DAMAGE': {
      const dist = action.distribution ?? {};
      const entries = Object.entries(dist);
      const sum = entries.reduce((acc, [, v]) => acc + Math.max(0, v), 0);
      if (sum !== (inter.totalAmount ?? 0)) return { ...state };
      const hits = entries
        .filter(([, amt]) => amt > 0)
        .map(([tid, amt]) => ({ targetInstanceId: tid, amount: amt, reason: 'The Long Memory' }));
      return applySimultaneousDamageBatch(next, hits, { reason: 'The Long Memory' }).state;
    }

    case 'COIN_FLIP_TARGET': {
      const targetId = action.selectedIds?.[0];
      if (!targetId) return next;
      if (inter.coinResult === 'HEADS') {
        return applyDamageToCharacter(next, targetId, 2, {
          reason: 'Strongest Attack (Heads)',
        }).state;
      }
      return {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            board: player.board.map((c) =>
              c.instanceId === targetId ? { ...c, exhausted: true } : c
            ),
          },
        },
      };
    }

    case 'CHOOSE_ACTION_FROM_DISCARD': {
      const chosenId = action.selectedIds?.[0];
      if (!chosenId || !player.discardPile.includes(chosenId)) return { ...state };
      const nextDiscard = [...player.discardPile];
      nextDiscard.splice(nextDiscard.lastIndexOf(chosenId), 1);
      next = {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            discardPile: nextDiscard,
            hand: [...player.hand, chosenId],
          },
        },
      };
      return appendLog(
        next,
        `${player.name} returns ${getCardById(chosenId)?.name ?? chosenId} from discard to hand.`
      );
    }

    case 'CHOOSE_DISCARD_ACTION_REPLAY': {
      const chosenId = action.selectedIds?.[0];
      if (!chosenId || !player.discardPile.includes(chosenId)) return { ...state };
      const chosenCard = getCardById(chosenId);
      if (!chosenCard) return next;
      const nextDiscard = [...player.discardPile];
      nextDiscard.splice(nextDiscard.lastIndexOf(chosenId), 1);
      next = {
        ...next,
        players: {
          ...next.players,
          [playerId]: {
            ...player,
            discardPile: nextDiscard,
            removedFromPlay: [...player.removedFromPlay, chosenId],
          },
        },
      };
      // Auto-pick first legal target if the replayed Action needs one
      const autoTargets = findDefaultTargetForCard(next, playerId, chosenCard);
      if (checkCardPlayCondition(next, playerId, chosenCard, autoTargets)) {
        return resolveEffectByCardId(next, playerId, chosenCard, {
          id: `replay_${next.nextInstanceCounter}`,
          sourcePlayerId: playerId,
          kind: 'PLAY_ACTION',
          cardId: chosenId,
          targetIds: autoTargets,
          resolved: false,
        });
      }
      return appendLog(next, `Off the Top removes ${chosenCard.name} (no legal target).`);
    }

    case 'CHOOSE_SACRIFICE_FOR_APOCALYPSE': {
      const targetId = action.selectedIds?.[0];
      if (!targetId) return { ...state };
      const ch = player.board.find((c) => c.instanceId === targetId);
      if (!ch) return { ...state };
      const cost = getCardById(ch.cardId)?.cost ?? 0;
      next = defeatBoardCharacter(next, targetId, { reason: 'Survival of the Fittest' });
      next = gainCoreEnergy(next, playerId, cost);
      return appendLog(
        next,
        `Apocalypse defeats ${getCardById(ch.cardId)?.name ?? 'ally'} and gains +${cost} Core Energy.`
      );
    }

    case 'PREVENT_DEFEAT_CHOICE': {
      if (action.accept && inter.preventionKind === 'TOMMY' && inter.targetInstanceId) {
        const ctrl = next.players[playerId];
        const char = ctrl.board.find((c) => c.instanceId === inter.targetInstanceId);
        const tommy = ctrl.board.find(
          (c) =>
            c.instanceId !== inter.targetInstanceId &&
            (inter.sourceInstanceId ? c.instanceId === inter.sourceInstanceId : true) &&
            !c.tapped &&
            !c.exhausted &&
            getActiveEffects(next, c).some((e) => e.id === '058_take_the_blame')
        );
        if (char && tommy) {
          const card = getCardById(char.cardId);
          const effDef = getEffectiveDefense(next, char);
          const rescuedChar: BoardCharacter = {
            ...char,
            currentDamage: Math.min(char.currentDamage, Math.max(0, effDef - 1)),
          };
          next = {
            ...next,
            players: {
              ...next.players,
              [playerId]: {
                ...ctrl,
                board: ctrl.board.map((c) =>
                  c.instanceId === char.instanceId ? rescuedChar : c
                ),
              },
            },
          };
          next = appendLog(
            next,
            `${getCardById(tommy.cardId)?.name ?? 'Tommy Mahoney'}'s Take the Blame triggers — defeated instead of ${card?.name ?? 'ally'}!`
          );
          next = defeatBoardCharacter(next, tommy.instanceId, {
            reason: 'Take the Blame sacrifice',
            skipTommy: true,
          });
          if (!isInstanceInPlay(next, tommy.instanceId)) {
            const ctrlAfter = next.players[playerId];
            next = {
              ...next,
              players: {
                ...next.players,
                [playerId]: {
                  ...ctrlAfter,
                  coreHealth: ctrlAfter.coreHealth + 2,
                },
              },
              lastEvent: {
                id: next.nextInstanceCounter + 1,
                type: 'GAIN_HEALTH',
                playerId,
                cardId: tommy.cardId,
                amount: 2,
                summary: `${ctrlAfter.name} gains +2 Core Health (Take the Blame)`,
              },
            };
            next = appendLog(next, `${ctrlAfter.name} gains +2 Core Health from Take the Blame!`);
          }
          return next;
        }
      }

      if (action.accept && inter.preventionKind === 'SLEIGHT_OF_HAND' && inter.targetInstanceId) {
        const ctrl = next.players[playerId];
        const char = ctrl.board.find((c) => c.instanceId === inter.targetInstanceId);
        let sleightIdx = inter.sourceInstanceId
          ? ctrl.setRow.findIndex(
              (sc) =>
                sc.instanceId === inter.sourceInstanceId &&
                sc.cardId === '007' &&
                sc.turnSet < next.turnNumber
            )
          : -1;
        if (sleightIdx === -1) {
          sleightIdx = ctrl.setRow.findIndex(
            (sc) => sc.cardId === '007' && sc.turnSet < next.turnNumber
          );
        }

        if (char && sleightIdx !== -1) {
          const card = getCardById(char.cardId);
          const nextSetRow = [...ctrl.setRow];
          nextSetRow.splice(sleightIdx, 1);
          const returnedIds = char.baseCoreCardId
            ? [char.cardId, char.baseCoreCardId]
            : [char.cardId];
          const nextCounter = next.nextInstanceCounter + 1;
          next = {
            ...next,
            nextInstanceCounter: nextCounter,
            players: {
              ...next.players,
              [playerId]: {
                ...ctrl,
                setRow: nextSetRow,
                board: ctrl.board.filter((c) => c.instanceId !== char.instanceId),
                discardPile: [...ctrl.discardPile, '007'],
                hand:
                  char.ownerId === playerId
                    ? [...ctrl.hand, ...returnedIds]
                    : ctrl.hand,
              },
              ...(char.ownerId !== playerId
                ? {
                    [char.ownerId]: {
                      ...next.players[char.ownerId],
                      hand: [...next.players[char.ownerId].hand, ...returnedIds],
                    },
                  }
                : {}),
            },
            pendingAttack: (() => {
              const currentPairId =
                next.phase === 'COMBAT_DAMAGE' && !next.responseWindow
                  ? next.pendingAttack.find((p) => !p.damageResolved)?.attackerInstanceId
                  : undefined;
              return next.pendingAttack
                .filter((a) => a.attackerInstanceId !== char.instanceId)
                .map((a) => {
                  const hadBlocker = a.blockerInstanceIds.includes(char.instanceId);
                  if (!hadBlocker) return a;
                  const nextBlockers = a.blockerInstanceIds.filter((id) => id !== char.instanceId);
                  const clearedLaterPair =
                    currentPairId !== undefined &&
                    !a.damageResolved &&
                    a.attackerInstanceId !== currentPairId &&
                    nextBlockers.length === 0;
                  return {
                    ...a,
                    blockerInstanceIds: nextBlockers,
                    ...(clearedLaterPair ? { wasBlocked: false } : {}),
                  };
                });
            })(),
            lastEvent: {
              id: nextCounter,
              type: 'PLAY_CARD',
              playerId,
              cardId: '007',
              summary: `Sleight of Hand returns ${card?.name ?? 'Cunning character'} to hand`,
            },
          };
          return appendLog(
            next,
            `Sleight of Hand activates — ${card?.name ?? 'Cunning character'} returns to hand instead of being defeated!`
          );
        }
      }

      // Declined prevention (or no longer valid): proceed with defeat (and let Tommy prompt next if Sleight was declined)
      if (inter.targetInstanceId) {
        const found = findBoardCharacter(next, inter.targetInstanceId);
        if (found) {
          next = defeatBoardCharacter(next, inter.targetInstanceId, {
            reason: inter.defeatReason,
            removeFromPlayInsteadOfDiscard: inter.defeatRemoveFromPlay,
            skipSleightOfHand: true,
            skipTommy: inter.preventionKind === 'TOMMY',
            battleTriggerEntries: inter.battleTriggerEntries,
          });
          if (
            !next.pendingInteraction &&
            !isInstanceInPlay(next, inter.targetInstanceId) &&
            inter.battleTriggerEntries &&
            inter.battleTriggerEntries.length > 0
          ) {
            next = applyBattleDefeatTriggers(next, inter.battleTriggerEntries, found.playerId);
          }
        }
      }
      return next;
    }

    case 'PREVENT_DAMAGE_CHOICE': {
      if (action.accept && inter.targetInstanceId && inter.preventionKind === 'KYRIE') {
        if (player.coreEnergy >= 1) {
          next = {
            ...next,
            players: {
              ...next.players,
              [playerId]: {
                ...player,
                coreEnergy: player.coreEnergy - 1,
                usedKyrieOnTurnNumber: next.turnNumber,
                board: player.board.map((c) =>
                  c.instanceId === inter.targetInstanceId
                    ? { ...c, preventAllDamageThisTurn: true }
                    : c
                ),
              },
            },
          };
          next = appendLog(next, `Kyrie's Come Home Safe prevents damage this turn!`);
        }
      } else if (inter.targetInstanceId) {
        // Declined Kyrie for this target — record per-pair decline without consuming Kyrie's once-per-turn charge
        const activePairIdx = next.pendingAttack.findIndex((p) => !p.damageResolved);
        if (activePairIdx !== -1) {
          next = {
            ...next,
            pendingAttack: next.pendingAttack.map((p, idx) =>
              idx === activePairIdx
                ? {
                    ...p,
                    kyrieDeclinedInstanceIds: [
                      ...(p.kyrieDeclinedInstanceIds ?? []),
                      inter.targetInstanceId!,
                    ],
                  }
                : p
            ),
          };
        }
      }
      return next;
    }

    default:
      return next;
  }
}

export function findDefaultTargetForCard(
  state: GameState,
  playerId: PlayerId,
  card: CardDefinition
): string[] {
  const player = state.players[playerId];
  const opp = state.players[getOpponentId(playerId)];
  const legalOpp = opp.board.filter((c) => !isCharacterUntargetableByOpponent(state, c, playerId));

  switch (card.id) {
    case '002': {
      const c = player.discardPile.find((id) => getCardById(id)?.type === 'Core Character');
      return c ? [c] : [];
    }
    case '003': {
      const t = player.board.find((c) => c.tapped);
      return t ? [t.instanceId] : [];
    }
    case '008': {
      const b = player.board.find((c) => getCardById(c.cardId)?.class === 'Brave');
      return b ? [b.instanceId] : [];
    }
    case '010': {
      const f = player.board.find((c) => getCardById(c.cardId)?.class === 'Fast');
      return f ? [f.instanceId] : [];
    }
    case '012': {
      const t = player.board.find((c) => getCardById(c.cardId)?.class === 'Tough');
      return t ? [t.instanceId] : [];
    }
    case '026':
    case '047':
    case '078':
    case '080':
      return legalOpp[0] ? [legalOpp[0].instanceId] : [];
    case '027':
      return legalOpp[0] ? [legalOpp[0].instanceId] : player.board[0] ? [player.board[0].instanceId] : [];
    case '036':
      return player.board[0] ? [player.board[0].instanceId] : [];
    case '046': {
      const strong = player.board.find((c) => getCardById(c.cardId)?.class === 'Strong');
      return strong && legalOpp[0] ? [strong.instanceId, legalOpp[0].instanceId] : [];
    }
    case '055': {
      const aot = player.discardPile.find((id) => {
        const c = getCardById(id);
        return c && isCharacterCard(c) && c.series === 'Attack on Titan';
      });
      return aot ? [aot] : [];
    }
    case '060': {
      const s = player.board.find((c) => getCardById(c.cardId)?.series === 'SIKTC');
      return s ? [s.instanceId] : [];
    }
    case '088': {
      const d = player.board.find((c) => getCardById(c.cardId)?.series === 'Devil May Cry');
      return d ? [d.instanceId] : [];
    }
    default:
      return [];
  }
}
