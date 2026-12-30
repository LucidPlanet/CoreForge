import { getCardById, isCharacterCard } from '@/src/data/cardCatalog';
import {
  BattleDefeatTriggerEntry,
  BoardCharacter,
  CardDefinition,
  CardId,
  EffectSpec,
  GameState,
  PlayerId,
  PlayerState,
} from '@/src/engine/types';

export const MAX_BOARD_SLOTS = 4;
export const MAX_SET_SLOTS = 2;
export const MAX_CORE_ENERGY = 10;

export function getOpponentId(playerId: PlayerId): PlayerId {
  return playerId === 'player1' ? 'player2' : 'player1';
}

export function nextRandom(state: GameState): { state: GameState; value: number } {
  // Deterministic Mulberry32/LCG step so engine remains 100% pure
  const nextRng = (Math.imul(1664525, state.rngState >>> 0) + 1013904223) >>> 0;
  return {
    state: { ...state, rngState: nextRng },
    value: nextRng / 4294967296,
  };
}

export function shuffleWithRng<T>(
  items: readonly T[],
  state: GameState
): { state: GameState; shuffled: T[] } {
  const arr = [...items];
  let curr = state;
  for (let i = arr.length - 1; i > 0; i--) {
    const res = nextRandom(curr);
    curr = res.state;
    const j = Math.floor(res.value * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return { state: curr, shuffled: arr };
}

export function allocateInstanceId(
  state: GameState,
  prefix: string
): { state: GameState; id: string } {
  const nextCounter = state.nextInstanceCounter + 1;
  return {
    state: { ...state, nextInstanceCounter: nextCounter },
    id: `${prefix}_${nextCounter}`,
  };
}

export function appendLog(state: GameState, line: string): GameState {
  const nextLog = [...state.log, `[T${state.turnNumber}] ${line}`];
  return {
    ...state,
    log: nextLog.length > 120 ? nextLog.slice(nextLog.length - 120) : nextLog,
  };
}

export function findBoardCharacter(
  state: GameState,
  instanceId: string
): { playerId: PlayerId; char: BoardCharacter; index: number } | null {
  for (const pid of ['player1', 'player2'] as PlayerId[]) {
    const idx = state.players[pid].board.findIndex((c) => c.instanceId === instanceId);
    if (idx !== -1) {
      return { playerId: pid, char: state.players[pid].board[idx], index: idx };
    }
  }
  return null;
}

export function isInstanceInPlay(state: GameState, instanceId: string): boolean {
  return findBoardCharacter(state, instanceId) !== null;
}

export function cardNameMatches(card: CardDefinition, query: string): boolean {
  return card.name.toLowerCase().includes(query.toLowerCase());
}

export function areAbilitiesNegated(state: GameState, char: BoardCharacter): boolean {
  if (char.abilitiesNegatedUntilEndOfTurn) return true;
  if (
    char.abilitiesNegatedUntilTurnNumber !== undefined &&
    state.turnNumber <= char.abilitiesNegatedUntilTurnNumber
  ) {
    return true;
  }
  if (char.abilitiesNegatedByInstanceId) {
    // 041 Hana Kurusu: negated until Hana Kurusu leaves play
    const hanaLocation = findBoardCharacter(state, char.abilitiesNegatedByInstanceId);
    if (hanaLocation && !hanaLocation.char.abilitiesNegatedUntilEndOfTurn) {
      return true;
    }
  }
  return false;
}

export function getActiveEffects(state: GameState, char: BoardCharacter): EffectSpec[] {
  if (areAbilitiesNegated(state, char)) return [];
  const sourceCardId = char.copiedFromCardId ?? char.cardId;
  const card = getCardById(sourceCardId);
  return card ? card.effects : [];
}

export function controlsCardMatching(
  state: GameState,
  playerId: PlayerId,
  predicate: (card: CardDefinition, char: BoardCharacter) => boolean
): boolean {
  return state.players[playerId].board.some((char) => {
    const card = getCardById(char.cardId);
    return card ? predicate(card, char) : false;
  });
}

export function getEffectivePower(state: GameState, char: BoardCharacter): number {
  const card = getCardById(char.cardId);
  if (!card) return 0;

  let power = char.copiedPower ?? card.power ?? 0;
  power += char.permanentPowerMod + char.tempPowerMod + (char.nextTurnPowerMod ?? 0);

  const controller = state.players[char.controllerId];

  // Passive self auras (only when abilities are active)
  if (!areAbilitiesNegated(state, char)) {
    const activeEffects = getActiveEffects(state, char);
    for (const eff of activeEffects) {
      if (eff.id === '019_trust') {
        if (controlsCardMatching(state, char.controllerId, (c) => cardNameMatches(c, 'Chloe Price'))) {
          power += 2;
        }
      }
      if (eff.id === '050_rage') {
        const fallenAot = controller.discardPile.filter((cid) => {
          const fc = getCardById(cid);
          return fc && isCharacterCard(fc) && fc.series === 'Attack on Titan';
        }).length;
        power += fallenAot;
      }
    }
  }

  // Board-wide ally auras from non-negated allies
  if (card.class === 'Brave') {
    const alphysCount = controller.board.filter((ally) => {
      if (areAbilitiesNegated(state, ally)) return false;
      return getActiveEffects(state, ally).some((e) => e.id === '075_passionate');
    }).length;
    power += alphysCount;
  }

  return Math.max(0, power);
}

export function getEffectiveDefense(state: GameState, char: BoardCharacter): number {
  const card = getCardById(char.cardId);
  if (!card) return 0;

  let defense = char.copiedDefense ?? card.defense ?? 0;
  defense += (char.permanentDefenseMod ?? 0) + char.tempDefenseMod + (char.nextTurnDefenseMod ?? 0);

  const controller = state.players[char.controllerId];

  if (!areAbilitiesNegated(state, char)) {
    const activeEffects = getActiveEffects(state, char);
    for (const eff of activeEffects) {
      if (eff.id === '019_trust') {
        if (controlsCardMatching(state, char.controllerId, (c) => cardNameMatches(c, 'Chloe Price'))) {
          defense += 2;
        }
      }
      if (eff.id === '050_rage') {
        const fallenAot = controller.discardPile.filter((cid) => {
          const fc = getCardById(cid);
          return fc && isCharacterCard(fc) && fc.series === 'Attack on Titan';
        }).length;
        defense += fallenAot;
      }
    }
  }

  if (card.series === 'Marvel') {
    const capCount = controller.board.filter((ally) => {
      if (ally.instanceId === char.instanceId) return false;
      if (areAbilitiesNegated(state, ally)) return false;
      return getActiveEffects(state, ally).some((e) => e.id === '063_first_avenger');
    }).length;
    defense += capCount;
  }

  return Math.max(0, defense);
}

export function getRemainingDefense(state: GameState, char: BoardCharacter): number {
  return Math.max(0, getEffectiveDefense(state, char) - char.currentDamage);
}

export function getEffectiveGenerations(state: GameState, char: BoardCharacter): number {
  const card = getCardById(char.cardId);
  if (!card) return 0;
  return char.copiedGenerations ?? card.generates ?? 0;
}

export function getCombatDamageValue(state: GameState, char: BoardCharacter): number {
  const hasQuantumStrength =
    !areAbilitiesNegated(state, char) &&
    getActiveEffects(state, char).some((e) => e.action === 'DAMAGE_BY_DEFENSE');
  if (hasQuantumStrength) {
    return getRemainingDefense(state, char);
  }
  return getEffectivePower(state, char);
}

export function canCharacterAttackTwice(state: GameState, char: BoardCharacter): boolean {
  if (areAbilitiesNegated(state, char)) return false;
  return getActiveEffects(state, char).some((e) => e.action === 'ATTACK_TWICE');
}

export function isCharacterUnblockable(state: GameState, char: BoardCharacter): boolean {
  if (char.unblockableThisTurn) return true;
  if (char.unblockableUntilNextTurnOwnerId) return true;
  if (!areAbilitiesNegated(state, char)) {
    return getActiveEffects(state, char).some(
      (e) => e.trigger === 'PASSIVE' && e.action === 'UNBLOCKABLE'
    );
  }
  return false;
}

export function isCharacterUntargetableByOpponent(
  state: GameState,
  char: BoardCharacter,
  actingPlayerId: PlayerId
): boolean {
  if (!char.untargetableUntilNextTurnOwnerId) return false;
  return char.controllerId !== actingPlayerId;
}

export function hasSansFlash(state: GameState, playerId: PlayerId): boolean {
  return state.players[playerId].board.some((char) => {
    if (areAbilitiesNegated(state, char)) return false;
    return getActiveEffects(state, char).some((e) => e.id === '074_sans_flash');
  });
}

export function getActionCardCost(
  state: GameState,
  playerId: PlayerId,
  card: CardDefinition,
  targetIds?: string[],
  chosenCost?: number
): number | null {
  if (card.id === '001' || card.id === '004' || card.id === '070' || card.id === '087') {
    const formCardId = targetIds?.[0];
    if (!formCardId) return null;
    const formCard = getCardById(formCardId);
    if (!formCard || formCard.cost === null) return null;
    return card.id === '004' ? formCard.cost + 2 : formCard.cost;
  }
  if (card.id === '013') {
    if (chosenCost === undefined || chosenCost < 0) return null;
    return chosenCost;
  }
  if (card.id === '078') {
    // Costs 5 Core Energy if you control an Undertale series character (otherwise 6)
    const controlsUndertale = controlsCardMatching(
      state,
      playerId,
      (c) => c.series === 'Undertale'
    );
    return controlsUndertale ? 5 : 6;
  }
  return card.cost;
}

export function getLegalFormifyFormsForBase(
  state: GameState,
  playerId: PlayerId,
  actionCardId: string,
  baseInstanceId: string
): CardDefinition[] {
  if (
    actionCardId !== '001' &&
    actionCardId !== '004' &&
    actionCardId !== '070' &&
    actionCardId !== '087'
  ) {
    return [];
  }
  const player = state.players[playerId];
  const baseChar = player.board.find((c) => c.instanceId === baseInstanceId);
  const baseCard = baseChar ? getCardById(baseChar.cardId) : undefined;
  if (!baseChar || !baseCard || baseCard.type !== 'Core Character') return [];
  if (actionCardId === '070' && baseCard.id !== '062') return [];

  const sourcePool =
    actionCardId === '001'
      ? player.hand
      : actionCardId === '004'
        ? player.discardPile
        : [...player.hand, ...player.deck];

  const uniqueFormIds = Array.from(new Set(sourcePool));
  const forms: CardDefinition[] = [];
  for (const cid of uniqueFormIds) {
    const fc = getCardById(cid);
    if (!fc || fc.type !== 'Character Form' || fc.cost === null) continue;
    if (actionCardId === '070' && fc.id !== '068' && fc.id !== '069') continue;
    if (actionCardId === '087' && fc.id !== '085' && fc.id !== '086') continue;
    if (actionCardId !== '070' && baseCard.name !== fc.formOf) continue;
    const cost = actionCardId === '004' ? fc.cost + 2 : fc.cost;
    if (cost > player.coreEnergy) continue;
    forms.push(fc);
  }
  return forms;
}

export function getValidFormifyBaseIds(
  state: GameState,
  playerId: PlayerId,
  actionCardId: string
): string[] {
  const player = state.players[playerId];
  return player.board
    .filter(
      (c) => getLegalFormifyFormsForBase(state, playerId, actionCardId, c.instanceId).length > 0
    )
    .map((c) => c.instanceId);
}

export function checkCardPlayCondition(
  state: GameState,
  playerId: PlayerId,
  card: CardDefinition,
  targetIds?: string[]
): boolean {
  const player = state.players[playerId];
  const opp = state.players[getOpponentId(playerId)];

  switch (card.id) {
    case '001': {
      // Formify from hand onto matching Core Character on board
      const formId = targetIds?.[0];
      const baseId = targetIds?.[1];
      if (!formId || !baseId) return false;
      if (!player.hand.includes(formId)) return false;
      const formCard = getCardById(formId);
      const baseChar = player.board.find((c) => c.instanceId === baseId);
      if (!formCard || formCard.type !== 'Character Form' || !baseChar) return false;
      const baseCard = getCardById(baseChar.cardId);
      return Boolean(baseCard && baseCard.type === 'Core Character' && baseCard.name === formCard.formOf);
    }
    case '002': {
      if (player.board.length >= MAX_BOARD_SLOTS) return false;
      const fallenId = targetIds?.[0];
      if (!fallenId || !player.discardPile.includes(fallenId)) return false;
      const fc = getCardById(fallenId);
      return Boolean(fc && fc.type === 'Core Character');
    }
    case '003': {
      const targetId = targetIds?.[0];
      return Boolean(targetId && player.board.some((c) => c.instanceId === targetId && c.tapped));
    }
    case '004': {
      // Hand-Me-Down: fallen Character Form onto matching Core Character on board
      const formId = targetIds?.[0];
      const baseId = targetIds?.[1];
      if (!formId || !baseId) return false;
      if (!player.discardPile.includes(formId)) return false;
      const formCard = getCardById(formId);
      const baseChar = player.board.find((c) => c.instanceId === baseId);
      if (!formCard || formCard.type !== 'Character Form' || !baseChar) return false;
      const baseCard = getCardById(baseChar.cardId);
      return Boolean(baseCard && baseCard.type === 'Core Character' && baseCard.name === formCard.formOf);
    }
    case '005': {
      // Power of the Ancestors: up to 3 Action/Reaction cards from discard pile
      if (!targetIds || targetIds.length === 0 || targetIds.length > 3) return false;
      // Validate counts against discard pile
      const available = new Map<CardId, number>();
      for (const cid of player.discardPile) {
        const c = getCardById(cid);
        if (c && (c.type === 'Action Card' || c.type === 'Reaction Card')) {
          available.set(cid, (available.get(cid) ?? 0) + 1);
        }
      }
      for (const tid of targetIds) {
        const count = available.get(tid) ?? 0;
        if (count <= 0) return false;
        available.set(tid, count - 1);
      }
      return true;
    }
    case '006': {
      // Fang of Leviathan: opponent attacking character
      const targetId = targetIds?.[0];
      return Boolean(
        targetId &&
          state.pendingAttack.some((a) => a.attackerInstanceId === targetId) &&
          opp.board.some(
            (c) => c.instanceId === targetId && !isCharacterUntargetableByOpponent(state, c, playerId)
          )
      );
    }
    case '008': {
      const targetId = targetIds?.[0];
      return Boolean(
        targetId &&
          player.board.some((c) => {
            const cc = getCardById(c.cardId);
            return c.instanceId === targetId && cc?.class === 'Brave';
          })
      );
    }
    case '009': {
      return controlsCardMatching(state, playerId, (c) => c.class === 'Smart');
    }
    case '010': {
      const targetId = targetIds?.[0];
      return Boolean(
        targetId &&
          player.board.some((c) => {
            const cc = getCardById(c.cardId);
            return c.instanceId === targetId && cc?.class === 'Fast';
          })
      );
    }
    case '011': {
      return (
        controlsCardMatching(state, playerId, (c) => c.class === 'Brave') ||
        controlsCardMatching(state, playerId, (c) => c.class === 'Cowardly')
      );
    }
    case '012': {
      const targetId = targetIds?.[0];
      return Boolean(
        targetId &&
          player.board.some((c) => {
            const cc = getCardById(c.cardId);
            return c.instanceId === targetId && cc?.class === 'Tough';
          })
      );
    }
    case '013': {
      const targetId = targetIds?.[0];
      return Boolean(
        targetId &&
          player.board.some((c) => {
            const cc = getCardById(c.cardId);
            return c.instanceId === targetId && cc?.class === 'Strong';
          })
      );
    }
    case '020': {
      // Rewind Time: must control a Max Caulfield card, and have something to undo
      const hasMax = controlsCardMatching(state, playerId, (c) => cardNameMatches(c, 'Max Caulfield'));
      if (!hasMax) return false;
      if (state.responseWindow) {
        const top =
          state.responseWindow.stack.length > 0
            ? state.responseWindow.stack[state.responseWindow.stack.length - 1]
            : state.responseWindow.openedByAction;
        return (
          top.sourcePlayerId !== playerId &&
          !top.countered &&
          top.kind !== 'COMBAT_DAMAGE_STEP' &&
          top.cardId !== '047'
        );
      }
      return Boolean(
        state.lastUndoablePlay &&
          state.lastUndoablePlay.playerId !== playerId &&
          state.lastUndoablePlay.turnNumber === state.turnNumber
      );
    }
    case '021': {
      return true;
    }
    case '026': {
      const hasLight = controlsCardMatching(state, playerId, (c) => cardNameMatches(c, 'Light Yagami'));
      const targetId = targetIds?.[0];
      return Boolean(
        hasLight &&
          targetId &&
          opp.board.some(
            (c) => c.instanceId === targetId && !isCharacterUntargetableByOpponent(state, c, playerId)
          )
      );
    }
    case '027': {
      const targetId = targetIds?.[0];
      if (!targetId) return false;
      const found = findBoardCharacter(state, targetId);
      if (!found) return false;
      if (found.playerId !== playerId && isCharacterUntargetableByOpponent(state, found.char, playerId)) {
        return false;
      }
      return true;
    }
    case '028': {
      const hasLight = controlsCardMatching(state, playerId, (c) => cardNameMatches(c, 'Light Yagami'));
      const hasDeathNoteInDiscard = player.discardPile.includes('026');
      return hasLight && hasDeathNoteInDiscard;
    }
    case '036': {
      const targetId = targetIds?.[0];
      return Boolean(targetId && player.board.some((c) => c.instanceId === targetId));
    }
    case '037': {
      return (
        controlsCardMatching(state, playerId, (c) => c.name.startsWith('Oz')) &&
        opp.board.some((c) => !isCharacterUntargetableByOpponent(state, c, playerId)) &&
        20 - player.coreHealth > 0
      );
    }
    case '038': {
      return player.deck.some((cid) => getCardById(cid)?.series === 'RWBY');
    }
    case '045': {
      // Enchain: Formify Ryomen Sukuna (Vessel) from hand or deck onto Yuji Itadori (its Core Character)
      const baseId = targetIds?.[1] ?? targetIds?.[0];
      const sukunaCard = getCardById('044');
      const hasSukuna = player.hand.includes('044') || player.deck.includes('044');
      if (!sukunaCard || !hasSukuna || !baseId) return false;
      const baseChar = player.board.find((c) => c.instanceId === baseId);
      if (!baseChar) return false;
      const baseCard = getCardById(baseChar.cardId);
      return Boolean(baseCard && baseCard.type === 'Core Character' && baseCard.name === sukunaCard.formOf);
    }
    case '046': {
      // Black Flash: Strong ally + opponent character
      const allyId = targetIds?.[0];
      const oppId = targetIds?.[1];
      if (!allyId || !oppId) return false;
      const ally = player.board.find((c) => c.instanceId === allyId);
      const allyCard = ally ? getCardById(ally.cardId) : undefined;
      const target = opp.board.find(
        (c) => c.instanceId === oppId && !isCharacterUntargetableByOpponent(state, c, playerId)
      );
      return Boolean(ally && allyCard?.class === 'Strong' && target);
    }
    case '047': {
      const hasJjk = controlsCardMatching(state, playerId, (c) => c.series === 'Jujutsu Kaisen');
      const targetId = targetIds?.[0];
      return Boolean(
        hasJjk &&
          targetId &&
          opp.board.some(
            (c) => c.instanceId === targetId && !isCharacterUntargetableByOpponent(state, c, playerId)
          )
      );
    }
    case '055': {
      const fallenId = targetIds?.[0];
      if (!fallenId || !player.discardPile.includes(fallenId)) return false;
      const fc = getCardById(fallenId);
      return Boolean(fc && isCharacterCard(fc) && fc.series === 'Attack on Titan');
    }
    case '060': {
      const targetId = targetIds?.[0];
      return Boolean(
        targetId &&
          player.board.some((c) => {
            const cc = getCardById(c.cardId);
            return c.instanceId === targetId && cc?.series === 'SIKTC';
          })
      );
    }
    case '061': {
      const targetId = targetIds?.[0];
      return Boolean(
        targetId &&
          state.pendingAttack.some((a) => a.attackerInstanceId === targetId) &&
          opp.board.some(
            (c) => c.instanceId === targetId && !isCharacterUntargetableByOpponent(state, c, playerId)
          )
      );
    }
    case '070': {
      // A.P.P.S: Iron Man Character Form (068/069) from deck or hand onto Tony Stark (062)
      const formId = targetIds?.[0];
      const baseId = targetIds?.[1];
      if (!formId || !baseId) return false;
      if (formId !== '068' && formId !== '069') return false;
      if (!player.hand.includes(formId) && !player.deck.includes(formId)) return false;
      const baseChar = player.board.find((c) => c.instanceId === baseId);
      return Boolean(baseChar && baseChar.cardId === '062');
    }
    case '071': {
      return player.deck.some((cid) => {
        const c = getCardById(cid);
        return c && isCharacterCard(c) && c.series === 'Marvel';
      });
    }
    case '072': {
      // Blue Might: when opponent's character attacks a Blue Marvel you control
      const blueMarvelId = targetIds?.[0];
      const attackerId = targetIds?.[1];
      if (!blueMarvelId || !attackerId) return false;
      const bm = player.board.find((c) => c.instanceId === blueMarvelId && c.cardId === '065');
      const attackEntry = state.pendingAttack.find(
        (a) => a.attackerInstanceId === attackerId && a.blockerInstanceIds.includes(blueMarvelId)
      );
      return Boolean(bm && attackEntry);
    }
    case '073': {
      // Hosts of Hoggoth: control Doctor Strange, counter Action or Reaction opponent plays
      const hasStrange = controlsCardMatching(state, playerId, (c) =>
        cardNameMatches(c, 'Doctor Strange')
      );
      if (!hasStrange || !state.responseWindow) return false;
      const top =
        state.responseWindow.stack.length > 0
          ? state.responseWindow.stack[state.responseWindow.stack.length - 1]
          : state.responseWindow.openedByAction;
      return (
        top.sourcePlayerId !== playerId &&
        !top.countered &&
        top.cardId !== '047' &&
        (top.kind === 'PLAY_ACTION' || top.kind === 'PLAY_REACTION')
      );
    }
    case '078': {
      const targetId = targetIds?.[0];
      return Boolean(
        targetId &&
          opp.board.some(
            (c) => c.instanceId === targetId && !isCharacterUntargetableByOpponent(state, c, playerId)
          )
      );
    }
    case '079': {
      // Always castable, coin flip handles target/effect
      return true;
    }
    case '080': {
      const targetId = targetIds?.[0];
      return Boolean(
        targetId &&
          opp.board.some(
            (c) => c.instanceId === targetId && !isCharacterUntargetableByOpponent(state, c, playerId)
          )
      );
    }
    case '087': {
      // Trigger: Devil Trigger form (085/086) from hand or deck onto its matching Core Character (Dante/Vergil)
      const formId = targetIds?.[0];
      const baseId = targetIds?.[1];
      if (!formId || !baseId) return false;
      if (formId !== '085' && formId !== '086') return false;
      const formCard = getCardById(formId);
      if (!formCard || !formCard.formOf) return false;
      if (!player.hand.includes(formId) && !player.deck.includes(formId)) return false;
      const baseChar = player.board.find((c) => c.instanceId === baseId);
      const baseCard = baseChar ? getCardById(baseChar.cardId) : undefined;
      return Boolean(baseChar && baseCard?.type === 'Core Character' && baseCard.name === formCard.formOf);
    }
    case '088': {
      const targetId = targetIds?.[0];
      return Boolean(
        targetId &&
          player.board.some((c) => {
            const cc = getCardById(c.cardId);
            return c.instanceId === targetId && cc?.series === 'Devil May Cry';
          })
      );
    }
    default:
      return false;
  }
}

export function canActivateCharacterAbility(
  state: GameState,
  playerId: PlayerId,
  instanceId: string,
  abilityId: string,
  targetIds?: string[]
): boolean {
  const player = state.players[playerId];
  const opp = state.players[getOpponentId(playerId)];
  const char = player.board.find((c) => c.instanceId === instanceId);
  if (!char) return false;
  if (areAbilitiesNegated(state, char)) return false;

  const eff = getActiveEffects(state, char).find((e) => e.id === abilityId);
  if (!eff) return false;
  if (eff.trigger !== 'TAP' && eff.trigger !== 'SNAP') return false;

  // Tap can only be used on your own turn during MAIN (when no stack or interaction blocks it);
  // Snap can be used at any time (on your turn or during a ResponseWindow!)
  if (eff.trigger === 'TAP') {
    if (state.activePlayerId !== playerId || state.phase !== 'MAIN' || state.responseWindow) {
      return false;
    }
  } else if (eff.trigger === 'SNAP') {
    if (state.responseWindow) {
      if (state.responseWindow.priorityPlayerId !== playerId) return false;
    } else if (state.activePlayerId !== playerId) {
      return false;
    }
  }

  // Both Tap and Snap require character to be untapped & unexhausted
  if (char.tapped || char.exhausted) return false;

  // Frequency checks
  if (eff.frequency === 'ONCE_PER_TURN' && char.usedOncePerTurnAbilities.includes(abilityId)) {
    return false;
  }
  if (
    eff.frequency === 'ONCE_WHILE_IN_PLAY' &&
    char.usedOnceWhileInPlayAbilities.includes(abilityId)
  ) {
    return false;
  }
  if (eff.frequency === 'ONCE_PER_GAME' && player.usedOncePerGameAbilities.includes(abilityId)) {
    return false;
  }

  switch (abilityId) {
    case '014_focus':
      return player.deck.length > 0;
    case '015_everybody_lies':
      return opp.hand.length > 0;
    case '016_good_man':
      return (
        player.hand.length > 0 &&
        player.deck.some((cid) => {
          const c = getCardById(cid);
          return (
            c &&
            c.series === 'Life is Strange' &&
            (c.type === 'Action Card' || c.type === 'Reaction Card')
          );
        })
      );
    case '017_photo_jump':
      return (
        player.board.length < MAX_BOARD_SLOTS &&
        player.braveDefeatedLastTurn &&
        player.discardPile.some((cid) => {
          const c = getCardById(cid);
          return c && isCharacterCard(c) && c.class === 'Brave';
        }) &&
        Boolean(targetIds?.[0] && player.discardPile.includes(targetIds[0]))
      );
    case '018_off_the_top':
      return player.discardPile.some((cid) => getCardById(cid)?.type === 'Action Card');
    case '022_a_plus_student':
      return true;
    case '023_confinement':
      return Boolean(
        targetIds?.[0] &&
          state.pendingAttack.some((a) => a.attackerInstanceId === targetIds[0]) &&
          opp.board.some(
            (c) =>
              c.instanceId === targetIds[0] &&
              !isCharacterUntargetableByOpponent(state, c, playerId)
          )
      );
    case '025_shinigami_eyes':
      return opp.hand.length > 0;
    case '029_scythe_form':
    case '044_dismantle':
    case '059_one_more_scar':
    case '086_teleport':
      return Boolean(
        targetIds?.[0] &&
          opp.board.some(
            (c) =>
              c.instanceId === targetIds[0] &&
              !isCharacterUntargetableByOpponent(state, c, playerId)
          )
      );
    case '030_aura_share':
      return Boolean(
        targetIds?.[0] &&
          player.board.some((c) => c.instanceId === targetIds[0] && c.instanceId !== instanceId)
      );
    case '031_scorch':
      return opp.deck.length > 0;
    case '034_silver_eyes':
      return opp.board.length > 0;
    case '040_boogie_woogie':
    case '041_technique_extinguishment':
    case '082_devil_bringer':
      return Boolean(
        targetIds?.[0] &&
          opp.board.some(
            (c) =>
              c.instanceId === targetIds[0] &&
              !isCharacterUntargetableByOpponent(state, c, playerId)
          )
      );
    case '043_soul_manipulation':
      return Boolean(
        targetIds?.[0] &&
          player.discardPile.includes(targetIds[0]) &&
          getCardById(targetIds[0])?.type === 'Core Character'
      );
    case '049_stand_back':
    case '069_igor':
      return Boolean(targetIds?.[0] && player.board.some((c) => c.instanceId === targetIds[0]));
    case '056_cut_down':
      return Boolean(
        targetIds?.[0] &&
          opp.board.some(
            (c) =>
              c.instanceId === targetIds[0] &&
              getEffectivePower(state, c) >= 3 &&
              !isCharacterUntargetableByOpponent(state, c, playerId)
          )
      );
    case '062_box_of_scraps':
      return player.deck.includes('070');
    case '066_master_of_mystics':
      return player.deck.some((cid) => {
        const c = getCardById(cid);
        return c && c.series === 'Marvel' && c.type === 'Reaction Card';
      });
    case '067_survival_of_the_fittest':
      return player.board.length > 0;
    case '077_spear_of_justice':
      return opp.board.length > 0;
    case '081_style_switch':
      return true;
    case '083_judgement_cut':
      // Can Snap when an opponent's character is attacking (or attacking Vergil)
      return Boolean(
        targetIds?.[0] &&
          state.pendingAttack.some((a) => a.attackerInstanceId === targetIds[0]) &&
          opp.board.some(
            (c) =>
              c.instanceId === targetIds[0] &&
              !isCharacterUntargetableByOpponent(state, c, playerId)
          )
      );
    default:
      return false;
  }
}

export function resolveSlotAssignments<T extends { slotIndex?: number }>(
  items: readonly T[],
  maxSlots: number
): (T | undefined)[] {
  const slots: (T | undefined)[] = Array.from({ length: maxSlots }, () => undefined);
  const unslotted: T[] = [];
  for (const item of items) {
    if (
      typeof item.slotIndex === 'number' &&
      item.slotIndex >= 0 &&
      item.slotIndex < maxSlots &&
      !slots[item.slotIndex]
    ) {
      slots[item.slotIndex] = item;
    } else {
      unslotted.push(item);
    }
  }
  for (const item of unslotted) {
    const free = slots.findIndex((s) => s === undefined);
    if (free !== -1) {
      slots[free] = item;
    }
  }
  return slots;
}

export function pickFreeSlotIndex<T extends { slotIndex?: number }>(
  items: readonly T[],
  maxSlots: number,
  preferredSlot?: number
): number {
  const slots = resolveSlotAssignments(items, maxSlots);
  if (
    typeof preferredSlot === 'number' &&
    preferredSlot >= 0 &&
    preferredSlot < maxSlots &&
    slots[preferredSlot] === undefined
  ) {
    return preferredSlot;
  }
  const free = slots.findIndex((s) => s === undefined);
  return free !== -1 ? free : 0;
}

export function createBoardCharacterFromCard(
  state: GameState,
  cardId: CardId,
  ownerId: PlayerId,
  controllerId: PlayerId,
  options?: {
    tapped?: boolean;
    baseCoreCardId?: CardId;
    defeatAtEndOfTurn?: boolean;
    enchainRevertAtEndOfTurn?: boolean;
    currentDamage?: number;
    slotIndex?: number;
  }
): { state: GameState; character: BoardCharacter } {
  const allocated = allocateInstanceId(state, 'char');
  const character: BoardCharacter = {
    instanceId: allocated.id,
    slotIndex: options?.slotIndex,
    cardId,
    baseCoreCardId: options?.baseCoreCardId,
    ownerId,
    controllerId,
    tapped: options?.tapped ?? false,
    exhausted: false,
    attacksMadeThisTurn: 0,
    freezeUntapCount: 0,
    currentDamage: options?.currentDamage ?? 0,
    tempPowerMod: 0,
    tempDefenseMod: 0,
    permanentPowerMod: 0,
    permanentDefenseMod: 0,
    unblockableThisTurn: false,
    battleOnlyDamage: false,
    usedOnceWhileInPlayAbilities: [],
    usedOncePerTurnAbilities: [],
    defeatAtEndOfTurn: options?.defeatAtEndOfTurn,
    enchainRevertAtEndOfTurn: options?.enchainRevertAtEndOfTurn,
  };
  return { state: allocated.state, character };
}

export function checkWinCondition(state: GameState): GameState {
  if (state.winnerId) return state;
  if (state.players.player1.coreHealth <= 0 && state.players.player2.coreHealth <= 0) {
    // Active player loses or tie-break to non-active player
    return {
      ...state,
      winnerId: getOpponentId(state.activePlayerId),
    };
  }
  if (state.players.player1.coreHealth <= 0) {
    return { ...state, winnerId: 'player2' };
  }
  if (state.players.player2.coreHealth <= 0) {
    return { ...state, winnerId: 'player1' };
  }
  return state;
}

export function dealCoreDamage(
  state: GameState,
  targetPlayerId: PlayerId,
  amount: number,
  reason: string
): GameState {
  if (amount <= 0) return state;
  const target = state.players[targetPlayerId];
  const nextHealth = Math.max(0, target.coreHealth - amount);
  let next: GameState = {
    ...state,
    players: {
      ...state.players,
      [targetPlayerId]: {
        ...target,
        coreHealth: nextHealth,
      },
    },
    lastEvent: {
      id: state.nextInstanceCounter + 1,
      type: 'DAMAGE_CORE',
      playerId: targetPlayerId,
      amount,
      summary: `${target.name} took ${amount} Core damage (${reason})`,
    },
  };
  next = appendLog(next, `${target.name} takes ${amount} Core damage (${reason}) -> ${nextHealth} HP.`);
  return checkWinCondition(next);
}

export function gainCoreEnergy(state: GameState, playerId: PlayerId, amount: number): GameState {
  if (amount <= 0) return state;
  const p = state.players[playerId];
  const cap = state.customRules ? state.customRules.energyCap : MAX_CORE_ENERGY;
  const nextEnergy = cap === null ? p.coreEnergy + amount : Math.min(cap, p.coreEnergy + amount);
  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: {
        ...p,
        coreEnergy: nextEnergy,
      },
    },
  };
}

export function defeatBoardCharacter(
  state: GameState,
  instanceId: string,
  options?: {
    removeFromPlayInsteadOfDiscard?: boolean;
    ignorePrevention?: boolean;
    skipSleightOfHand?: boolean;
    skipTommy?: boolean;
    reason?: string;
    battleTriggerEntries?: BattleDefeatTriggerEntry[];
  }
): GameState {
  const found = findBoardCharacter(state, instanceId);
  if (!found) return state;

  const { playerId: controllerId, char } = found;
  const card = getCardById(char.cardId);
  if (!card) return state;

  let next = state;
  const abilitiesActive = !areAbilitiesNegated(next, char);
  const activeEffects = abilitiesActive ? getActiveEffects(next, char) : [];

  // Check automatic defeat preventions unless ignorePrevention (047 Jacob's Ladder)
  if (!options?.ignorePrevention) {
    // 035 The Rusted Knight: Still Standing (once while in play, survives with 1 defense)
    if (
      activeEffects.some((e) => e.id === '035_still_standing') &&
      !char.usedOnceWhileInPlayAbilities.includes('035_still_standing')
    ) {
      const effDef = getEffectiveDefense(next, char);
      const survivedDamage = Math.max(0, effDef - 1);
      const updatedChar: BoardCharacter = {
        ...char,
        currentDamage: survivedDamage,
        usedOnceWhileInPlayAbilities: [...char.usedOnceWhileInPlayAbilities, '035_still_standing'],
      };
      next = {
        ...next,
        players: {
          ...next.players,
          [controllerId]: {
            ...next.players[controllerId],
            board: next.players[controllerId].board.map((c) =>
              c.instanceId === char.instanceId ? updatedChar : c
            ),
          },
        },
      };
      return appendLog(next, `${card.name}'s Still Standing triggers — survives with 1 Defense!`);
    }

    // 054 The Armored Titan: Consciousness Transfer -> returns as Reiner Braun while 054 goes to discard
    if (abilitiesActive && char.cardId === '054') {
      const baseId = char.baseCoreCardId ?? '049';
      const revertedChar: BoardCharacter = {
        ...char,
        cardId: baseId,
        baseCoreCardId: undefined,
        currentDamage: 0,
        tempPowerMod: 0,
        tempDefenseMod: 0,
        usedOnceWhileInPlayAbilities: [],
      };
      next = {
        ...next,
        players: {
          ...next.players,
          [controllerId]: {
            ...next.players[controllerId],
            board: next.players[controllerId].board.map((c) =>
              c.instanceId === char.instanceId ? revertedChar : c
            ),
          },
        },
      };
      next = {
        ...next,
        players: {
          ...next.players,
          [char.ownerId]: {
            ...next.players[char.ownerId],
            discardPile: [...next.players[char.ownerId].discardPile, '054'],
          },
        },
      };
      return appendLog(
        next,
        `The Armored Titan's Consciousness Transfer triggers — returns as Reiner Braun!`
      );
    }

    // 007 Sleight of Hand: Reaction (cost 0, optional) — If a Cunning character you control would be defeated,
    // you may activate it to return that character to your hand instead.
    if (!options?.skipSleightOfHand && card.class === 'Cunning') {
      const sleightCard = next.players[controllerId].setRow.find(
        (sc) => sc.cardId === '007' && sc.turnSet < next.turnNumber
      );
      if (sleightCard) {
        if (next.pendingInteraction) {
          const existingQueue = next.pendingDefeatQueue ?? [];
          if (!existingQueue.some((entry) => entry.instanceId === char.instanceId)) {
            next = {
              ...next,
              pendingDefeatQueue: [
                ...existingQueue,
                {
                  instanceId: char.instanceId,
                  reason: options?.reason,
                  removeFromPlayInsteadOfDiscard: options?.removeFromPlayInsteadOfDiscard,
                  battleTriggerEntries: options?.battleTriggerEntries,
                },
              ],
            };
          }
          return next;
        }
        const nextCounter = next.nextInstanceCounter + 1;
        return {
          ...next,
          nextInstanceCounter: nextCounter,
          pendingInteraction: {
            id: `int_${nextCounter}`,
            kind: 'PREVENT_DEFEAT_CHOICE',
            playerId: controllerId,
            sourceCardId: '007',
            sourceInstanceId: sleightCard.instanceId,
            targetInstanceId: char.instanceId,
            preventionKind: 'SLEIGHT_OF_HAND',
            defeatReason: options?.reason,
            defeatRemoveFromPlay: options?.removeFromPlayInsteadOfDiscard,
            battleTriggerEntries: options?.battleTriggerEntries,
            title: 'Sleight of Hand',
            description: `${card.name} would be defeated${
              options?.reason ? ` (${options.reason})` : ''
            }. Activate Sleight of Hand to return ${card.name} to your hand instead?`,
          },
        };
      }
    }

    // 085 Dante (Sin Devil Trigger): Passive — Pay 3 Core Energy to prevent defeat
    const danteSdt = next.players[controllerId].board.find(
      (c) => c.cardId === '085' && !areAbilitiesNegated(next, c)
    );
    if (danteSdt && next.players[controllerId].coreEnergy >= 3) {
      const effDef = getEffectiveDefense(next, char);
      const survivedDamage = Math.max(0, effDef - 1);
      const rescuedChar: BoardCharacter = {
        ...char,
        currentDamage: survivedDamage,
      };
      next = {
        ...next,
        players: {
          ...next.players,
          [controllerId]: {
            ...next.players[controllerId],
            coreEnergy: next.players[controllerId].coreEnergy - 3,
            board: next.players[controllerId].board.map((c) =>
              c.instanceId === char.instanceId ? rescuedChar : c
            ),
          },
        },
      };
      return appendLog(
        next,
        `Dante (Sin Devil Trigger) spends 3 Energy to prevent ${card.name}'s defeat!`
      );
    }

    // 024 Misa Amane: Passive Devotion ("If a Cunning character you control would be defeated, defeat Misa Amane instead.")
    if (card.class === 'Cunning') {
      const misa = next.players[controllerId].board.find(
        (c) =>
          c.instanceId !== char.instanceId &&
          getActiveEffects(next, c).some((e) => e.id === '024_devotion')
      );
      if (misa) {
        const effDef = getEffectiveDefense(next, char);
        const rescuedChar: BoardCharacter = {
          ...char,
          currentDamage: Math.min(char.currentDamage, Math.max(0, effDef - 1)),
        };
        next = {
          ...next,
          players: {
            ...next.players,
            [controllerId]: {
              ...next.players[controllerId],
              board: next.players[controllerId].board.map((c) =>
                c.instanceId === char.instanceId ? rescuedChar : c
              ),
            },
          },
        };
        next = appendLog(
          next,
          `${getCardById(misa.cardId)?.name ?? 'Misa Amane'}'s Devotion triggers — defeated instead of ${card.name}!`
        );
        return defeatBoardCharacter(next, misa.instanceId, { reason: 'Devotion sacrifice' });
      }
    }

    // 058 Tommy Mahoney: Take the Blame (Snap, optional) — If a character you control would be defeated,
    // you may sacrifice Tommy Mahoney instead. If Tommy Mahoney is defeated this way, gain 2 Core Health.
    if (!options?.skipTommy) {
      const tommy = next.players[controllerId].board.find(
        (c) =>
          c.instanceId !== char.instanceId &&
          !c.tapped &&
          !c.exhausted &&
          getActiveEffects(next, c).some((e) => e.id === '058_take_the_blame')
      );
      if (tommy) {
        if (next.pendingInteraction) {
          const existingQueue = next.pendingDefeatQueue ?? [];
          if (!existingQueue.some((entry) => entry.instanceId === char.instanceId)) {
            next = {
              ...next,
              pendingDefeatQueue: [
                ...existingQueue,
                {
                  instanceId: char.instanceId,
                  reason: options?.reason,
                  removeFromPlayInsteadOfDiscard: options?.removeFromPlayInsteadOfDiscard,
                  battleTriggerEntries: options?.battleTriggerEntries,
                },
              ],
            };
          }
          return next;
        }
        const nextCounter = next.nextInstanceCounter + 1;
        return {
          ...next,
          nextInstanceCounter: nextCounter,
          pendingInteraction: {
            id: `int_${nextCounter}`,
            kind: 'PREVENT_DEFEAT_CHOICE',
            playerId: controllerId,
            sourceCardId: '058',
            sourceInstanceId: tommy.instanceId,
            targetInstanceId: char.instanceId,
            preventionKind: 'TOMMY',
            defeatReason: options?.reason,
            defeatRemoveFromPlay: options?.removeFromPlayInsteadOfDiscard,
            battleTriggerEntries: options?.battleTriggerEntries,
            title: 'Tommy Mahoney — Take the Blame',
            description: `${card.name} would be defeated${
              options?.reason ? ` (${options.reason})` : ''
            }. Activate Take the Blame to defeat Tommy Mahoney instead and gain +2 Core Health?`,
          },
        };
      }
    }
  }

  // Remove character from board
  const controller = next.players[controllerId];
  const remainingBoard = controller.board.filter((c) => c.instanceId !== char.instanceId);
  next = {
    ...next,
    players: {
      ...next.players,
      [controllerId]: {
        ...controller,
        board: remainingBoard,
      },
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
  };

  // Send card(s) to owner's discard pile or removedFromPlay
  const owner = next.players[char.ownerId];
  const cardsLeaving = char.baseCoreCardId ? [char.cardId, char.baseCoreCardId] : [char.cardId];
  const braveDefeated = cardsLeaving.some((cid) => getCardById(cid)?.class === 'Brave');

  if (options?.removeFromPlayInsteadOfDiscard) {
    next = {
      ...next,
      players: {
        ...next.players,
        [char.ownerId]: {
          ...owner,
          removedFromPlay: [...owner.removedFromPlay, ...cardsLeaving],
          braveDefeatedThisTurn: owner.braveDefeatedThisTurn || braveDefeated,
        },
      },
      lastEvent: {
        id: next.nextInstanceCounter + 1,
        type: 'DEFEAT',
        playerId: char.ownerId,
        cardId: char.cardId,
        summary: `${card.name} was removed from play`,
      },
    };
    return appendLog(
      next,
      `${card.name} is defeated and removed from play (${options?.reason ?? 'Effect'}).`
    );
  }

  next = {
    ...next,
    players: {
      ...next.players,
      [char.ownerId]: {
        ...owner,
        discardPile: [...owner.discardPile, ...cardsLeaving],
        braveDefeatedThisTurn: owner.braveDefeatedThisTurn || braveDefeated,
      },
    },
    lastEvent: {
      id: next.nextInstanceCounter + 1,
      type: 'DEFEAT',
      playerId: char.ownerId,
      cardId: char.cardId,
      summary: `${card.name} was defeated`,
    },
  };
  next = appendLog(next, `${card.name} is defeated (${options?.reason ?? '0 Defense'}).`);

  // Trigger ON_DEFEAT effects (unless abilities were negated while on board)
  if (abilitiesActive) {
    // 048 Eren Yeager: Unshakeable (once per game -> resurrect tapped)
    if (
      activeEffects.some((e) => e.id === '048_unshakeable') &&
      !next.players[char.ownerId].usedOncePerGameAbilities.includes('048_unshakeable') &&
      next.players[char.ownerId].board.length < MAX_BOARD_SLOTS
    ) {
      const ownerState = next.players[char.ownerId];
      const idx = ownerState.discardPile.lastIndexOf(char.cardId);
      if (idx !== -1) {
        const nextDiscard = [...ownerState.discardPile];
        nextDiscard.splice(idx, 1);
        const created = createBoardCharacterFromCard(next, char.cardId, char.ownerId, char.ownerId, {
          tapped: true,
          slotIndex: pickFreeSlotIndex(ownerState.board, MAX_BOARD_SLOTS, char.slotIndex),
        });
        next = created.state;
        next = {
          ...next,
          players: {
            ...next.players,
            [char.ownerId]: {
              ...next.players[char.ownerId],
              discardPile: nextDiscard,
              board: [...next.players[char.ownerId].board, created.character],
              usedOncePerGameAbilities: [
                ...next.players[char.ownerId].usedOncePerGameAbilities,
                '048_unshakeable',
              ],
            },
          },
        };
        next = appendLog(next, `${card.name}'s Unshakeable triggers — resurrects tapped!`);
      }
    }

    // 074 Sans: Last Breath (once per game -> resurrect with 1 defense + return Action Card from discard)
    if (
      activeEffects.some((e) => e.id === '074_last_breath') &&
      !next.players[char.ownerId].usedOncePerGameAbilities.includes('074_last_breath') &&
      next.players[char.ownerId].board.length < MAX_BOARD_SLOTS
    ) {
      const ownerState = next.players[char.ownerId];
      const idx = ownerState.discardPile.lastIndexOf(char.cardId);
      if (idx !== -1) {
        const nextDiscard = [...ownerState.discardPile];
        nextDiscard.splice(idx, 1);
        const sansDef = card.defense ?? 4;
        const created = createBoardCharacterFromCard(next, char.cardId, char.ownerId, char.ownerId, {
          currentDamage: Math.max(0, sansDef - 1),
          slotIndex: pickFreeSlotIndex(ownerState.board, MAX_BOARD_SLOTS, char.slotIndex),
        });
        next = created.state;
        const actionChoices = Array.from(
          new Set(
            nextDiscard.filter((cid) => getCardById(cid)?.type === 'Action Card')
          )
        );
        next = {
          ...next,
          players: {
            ...next.players,
            [char.ownerId]: {
              ...next.players[char.ownerId],
              discardPile: nextDiscard,
              board: [...next.players[char.ownerId].board, created.character],
              usedOncePerGameAbilities: [
                ...next.players[char.ownerId].usedOncePerGameAbilities,
                '074_last_breath',
              ],
            },
          },
        };
        next = appendLog(next, `${card.name}'s Last Breath triggers — resurrects with 1 Defense!`);
        if (actionChoices.length > 0 && !next.pendingInteraction) {
          next = {
            ...next,
            pendingInteraction: {
              id: `int_${next.nextInstanceCounter}`,
              kind: 'CHOOSE_ACTION_FROM_DISCARD',
              playerId: char.ownerId,
              sourceCardId: '074',
              title: 'Sans — Last Breath',
              description: 'Choose an Action Card from your discard pile to return to your hand.',
              candidateIds: actionChoices,
              minSelect: 1,
              maxSelect: 1,
            },
          };
        }
      }
    }

    // 033 Ozpin: Forever Fall (shuffle into deck, search cost-3 character except Ozpin)
    if (activeEffects.some((e) => e.id === '033_forever_fall')) {
      const ownerState = next.players[char.ownerId];
      const idx = ownerState.discardPile.lastIndexOf(char.cardId);
      if (idx !== -1) {
        const nextDiscard = [...ownerState.discardPile];
        nextDiscard.splice(idx, 1);
        const shuf = shuffleWithRng([...ownerState.deck, char.cardId], next);
        next = shuf.state;
        const candidates = Array.from(
          new Set(
            shuf.shuffled.filter((cid) => {
              const c = getCardById(cid);
              return c && isCharacterCard(c) && c.cost === 3 && c.id !== '033';
            })
          )
        );
        next = {
          ...next,
          players: {
            ...next.players,
            [char.ownerId]: {
              ...next.players[char.ownerId],
              discardPile: nextDiscard,
              deck: shuf.shuffled,
            },
          },
        };
        next = appendLog(next, `${card.name}'s Forever Fall shuffles ${card.name} back into deck.`);
        if (candidates.length > 0 && !next.pendingInteraction) {
          next = {
            ...next,
            pendingInteraction: {
              id: `int_${next.nextInstanceCounter}`,
              kind: 'SEARCH_DECK',
              playerId: char.ownerId,
              sourceCardId: '033',
              title: 'Ozpin — Forever Fall',
              description: 'Add a cost-3 Character card (except Ozpin) from your deck to your hand.',
              candidateIds: candidates,
              minSelect: 1,
              maxSelect: 1,
            },
          };
        }
      }
    }
  }

  return next;
}

export function applyDamageToCharacter(
  state: GameState,
  targetInstanceId: string,
  rawAmount: number,
  options?: {
    isBattle?: boolean;
    sourceInstanceId?: string;
    reason?: string;
    deferDefeat?: boolean;
    battleTriggerEntries?: BattleDefeatTriggerEntry[];
  }
): { state: GameState; defeated: boolean; affectedInstanceId?: string } {
  if (rawAmount <= 0) return { state, defeated: false };
  const found = findBoardCharacter(state, targetInstanceId);
  if (!found) return { state, defeated: false };

  let next = state;
  let { char, playerId: controllerId } = found;

  // 088 Rebellion: can only take damage from battle
  if (char.battleOnlyDamage && !options?.isBattle) {
    next = appendLog(next, `${getCardById(char.cardId)?.name ?? 'Character'} can only take battle damage!`);
    return { state: next, defeated: false };
  }

  // 069 Iron Man Mk. 38 Igor / 084 Kyrie: preventAllDamageThisTurn
  if (char.preventAllDamageThisTurn) {
    next = appendLog(next, `Damage to ${getCardById(char.cardId)?.name ?? 'Character'} was prevented!`);
    return { state: next, defeated: false };
  }

  // 032 Neopolitan: Illusory ("When a character you control would take damage, Neopolitan takes that damage instead.")
  const targetHasRedirect = getActiveEffects(next, char).some((e) => e.id === '032_illusory');
  const neo = !targetHasRedirect
    ? next.players[controllerId].board.find(
        (c) =>
          c.instanceId !== char.instanceId &&
          getActiveEffects(next, c).some((e) => e.id === '032_illusory')
      )
    : undefined;
  if (neo) {
    const neoName = getCardById(neo.cardId)?.name ?? 'Neopolitan';
    next = appendLog(
      next,
      `${neoName}'s Illusory redirects ${rawAmount} damage to ${neoName}!`
    );
    char = neo;
    targetInstanceId = neo.instanceId;

    // Re-check damage prevention on the redirected target (e.g. Kyrie / Igor / Rebellion on Neopolitan)
    if (char.battleOnlyDamage && !options?.isBattle) {
      next = appendLog(next, `${neoName} can only take battle damage!`);
      return { state: next, defeated: false };
    }
    if (char.preventAllDamageThisTurn) {
      next = appendLog(next, `Redirected damage to ${neoName} was prevented!`);
      return { state: next, defeated: false };
    }
  }

  // 064 Luke Cage: Unbreakable Skin (first time this character would take damage, it does not)
  if (
    getActiveEffects(next, char).some((e) => e.id === '064_unbreakable_skin') &&
    !char.usedOnceWhileInPlayAbilities.includes('064_unbreakable_skin')
  ) {
    const updatedLuke: BoardCharacter = {
      ...char,
      usedOnceWhileInPlayAbilities: [...char.usedOnceWhileInPlayAbilities, '064_unbreakable_skin'],
    };
    next = {
      ...next,
      players: {
        ...next.players,
        [controllerId]: {
          ...next.players[controllerId],
          board: next.players[controllerId].board.map((c) =>
            c.instanceId === char.instanceId ? updatedLuke : c
          ),
        },
      },
    };
    next = appendLog(
      next,
      `${getCardById(char.cardId)?.name ?? 'Luke Cage'}'s Unbreakable Skin prevents the damage!`
    );
    return { state: next, defeated: false };
  }

  const nextDamage = char.currentDamage + rawAmount;
  const effDef = getEffectiveDefense(next, char);
  const updated: BoardCharacter = {
    ...char,
    currentDamage: nextDamage,
  };
  next = {
    ...next,
    players: {
      ...next.players,
      [controllerId]: {
        ...next.players[controllerId],
        board: next.players[controllerId].board.map((c) =>
          c.instanceId === char.instanceId ? updated : c
        ),
      },
    },
  };
  next = appendLog(
    next,
    `${getCardById(char.cardId)?.name ?? 'Character'} takes ${rawAmount} damage (${Math.max(
      0,
      effDef - nextDamage
    )}/${effDef} DEF left).`
  );

  if (!options?.deferDefeat && nextDamage >= effDef) {
    next = defeatBoardCharacter(next, char.instanceId, {
      reason: options?.reason ?? 'Damage',
      battleTriggerEntries: options?.battleTriggerEntries,
    });
    // Note: if Armored Titan reverted, Rusted Knight survived, or Sleight of Hand paused, it's still on board
    const stillOnBoard = isInstanceInPlay(next, char.instanceId);
    return { state: next, defeated: !stillOnBoard, affectedInstanceId: char.instanceId };
  }

  return { state: next, defeated: false, affectedInstanceId: char.instanceId };
}

export function applySimultaneousDamageBatch(
  state: GameState,
  hits: Array<{ targetInstanceId: string; amount: number; reason?: string }>,
  options?: {
    isBattle?: boolean;
    sourceInstanceId?: string;
    reason?: string;
    battleTriggerEntries?: BattleDefeatTriggerEntry[];
  }
): { state: GameState; defeatedIds: string[] } {
  let next = state;
  const affectedReasons = new Map<string, string>();

  for (const hit of hits) {
    if (hit.amount <= 0) continue;
    const res = applyDamageToCharacter(next, hit.targetInstanceId, hit.amount, {
      isBattle: options?.isBattle,
      sourceInstanceId: options?.sourceInstanceId,
      reason: hit.reason ?? options?.reason,
      deferDefeat: true,
    });
    next = res.state;
    if (res.affectedInstanceId && !affectedReasons.has(res.affectedInstanceId)) {
      affectedReasons.set(res.affectedInstanceId, hit.reason ?? options?.reason ?? 'Damage');
    }
  }

  const defeatedIds: string[] = [];
  for (const [affectedId, reason] of affectedReasons.entries()) {
    const found = findBoardCharacter(next, affectedId);
    if (!found) continue;
    if (found.char.currentDamage >= getEffectiveDefense(next, found.char)) {
      next = defeatBoardCharacter(next, affectedId, {
        reason,
        battleTriggerEntries: options?.battleTriggerEntries,
      });
      if (!isInstanceInPlay(next, affectedId)) {
        defeatedIds.push(affectedId);
      }
    }
  }

  return { state: next, defeatedIds };
}

export function performFormify(
  state: GameState,
  playerId: PlayerId,
  formCardId: CardId,
  baseInstanceId: string,
  fromZone: 'hand' | 'deck' | 'discard',
  options?: { enchainRevertAtEndOfTurn?: boolean }
): GameState {
  const player = state.players[playerId];
  const baseChar = player.board.find((c) => c.instanceId === baseInstanceId);
  const formCard = getCardById(formCardId);
  if (!baseChar || !formCard || formCard.type !== 'Character Form') return state;

  let next = state;
  let nextHand = [...player.hand];
  let nextDeck = [...player.deck];
  let nextDiscard = [...player.discardPile];

  if (fromZone === 'hand') {
    const idx = nextHand.indexOf(formCardId);
    if (idx === -1) return state;
    nextHand.splice(idx, 1);
  } else if (fromZone === 'deck') {
    const idx = nextDeck.indexOf(formCardId);
    if (idx === -1) return state;
    nextDeck.splice(idx, 1);
  } else {
    const idx = nextDiscard.lastIndexOf(formCardId);
    if (idx === -1) return state;
    nextDiscard.splice(idx, 1);
  }

  const formChar: BoardCharacter = {
    ...baseChar,
    cardId: formCardId,
    baseCoreCardId: baseChar.cardId,
    currentDamage: 0,
    tempPowerMod: 0,
    tempDefenseMod: 0,
    usedOnceWhileInPlayAbilities: [],
    usedOncePerTurnAbilities: [],
    enchainRevertAtEndOfTurn: options?.enchainRevertAtEndOfTurn,
  };

  next = {
    ...next,
    players: {
      ...next.players,
      [playerId]: {
        ...player,
        hand: nextHand,
        deck: nextDeck,
        discardPile: nextDiscard,
        board: player.board.map((c) => (c.instanceId === baseInstanceId ? formChar : c)),
      },
    },
  };
  next = appendLog(
    next,
    `${player.name} Formifies ${formCard.name} onto ${getCardById(baseChar.cardId)?.name ?? 'Core Character'}!`
  );

  // 025 Light Yagami & Ryuk: On Play, defeat all other characters you control
  if (formCardId === '025') {
    const others = next.players[playerId].board.filter(
      (c) => c.instanceId !== formChar.instanceId
    );
    for (const other of others) {
      next = defeatBoardCharacter(next, other.instanceId, {
        reason: 'Light Yagami & Ryuk On Play',
      });
    }
  }

  return next;
}

export function drawCards(
  state: GameState,
  playerId: PlayerId,
  count: number
): GameState {
  let next = state;
  for (let i = 0; i < count; i++) {
    const p = next.players[playerId];
    if (p.deck.length === 0) break;
    const [top, ...rest] = p.deck;
    next = {
      ...next,
      players: {
        ...next.players,
        [playerId]: {
          ...p,
          deck: rest,
          hand: [...p.hand, top],
        },
      },
    };
  }
  return next;
}
