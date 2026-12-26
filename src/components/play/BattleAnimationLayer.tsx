import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Crown, Sparkles, Swords } from 'lucide-react';
import { CardVisual } from '@/src/components/CardVisual';
import { ALL_CARDS, getCardById, isActionOrReactionCard } from '@/src/data/cardCatalog';
import { CARD_BACK_IMAGE_URL } from '@/src/data/cardImages';
import {
  MAX_BOARD_SLOTS,
  MAX_SET_SLOTS,
  getCombatDamageValue,
  getEffectivePower,
  resolveSlotAssignments,
} from '@/src/engine/effects';
import { HIDDEN_CARD_ID } from '@/src/engine/sanitize';
import { CardId, GameState, PlayerId } from '@/src/engine/types';
import {
  CardCosmeticsSnapshot,
  CardMoveAnimationSpeed,
  getCardMoveDurationMs,
  getFormifyDurationMs,
} from '@/src/utils/preferencesStorage';

export interface RelativeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type CardMoveKind =
  | 'draw'
  | 'tutor'
  | 'play'
  | 'set'
  | 'defeat'
  | 'discard'
  | 'bounce'
  | 'resurrect'
  | 'mill'
  | 'formify_in'
  | 'remove'
  | 'shuffle_back'
  | 'swap';

export interface DetectedCardMovement {
  cardId: CardId | null;
  ownerId?: PlayerId;
  faceDown: boolean;
  flipReveal?: boolean;
  rotated180?: boolean;
  fromAnchor: string;
  toAnchor: string;
  kind: CardMoveKind;
}

export interface DetectedFormifyEvent {
  formCardId: CardId;
  baseCardId?: CardId;
  cardName: string;
  playerId: PlayerId;
  slotAnchor: string;
  fromAnchor: string;
}

export interface ActiveCardFlight extends DetectedCardMovement {
  id: string;
  fromRect: RelativeRect;
  toRect: RelativeRect;
  delayMs: number;
  durationMs: number;
}

export interface ActiveFormifyBurst {
  id: string;
  formCardId: CardId;
  cardName: string;
  isPlayer: boolean;
  rect: RelativeRect;
  delayMs: number;
  durationMs: number;
}

export const TARGET_LOCK_MS = 330;
export const TARGET_PULSE_MS = 600;
export const AR_DISCARD_LINGER_MS = 200;

export interface ActiveTargetBracket {
  id: string;
  rect: RelativeRect;
  lockMs: number;
  fadeMs: number;
}

export const BASE_ATTACK_STEP_MS = 580;
export const ATTACK_IMPACT_RATIO = 0.52;

export const DEFEAT_DISINTEGRATE_MS = 560;
export const REMOVE_BANISH_MS = 480;

export function getDefeatDisintegrateMs(speed: CardMoveAnimationSpeed): number {
  if (speed === 'off') return 0;
  if (speed === 'fast') return 460;
  return DEFEAT_DISINTEGRATE_MS;
}

export function getRemoveBanishMs(speed: CardMoveAnimationSpeed): number {
  if (speed === 'off') return 0;
  if (speed === 'fast') return 400;
  return REMOVE_BANISH_MS;
}

export interface ActiveDisintegration {
  id: string;
  cardId: CardId | null;
  ownerId?: PlayerId;
  rotated180?: boolean;
  rect: RelativeRect;
  durationMs: number;
}

export const CORE_ZAP_DURATION_MS = 1050;

export interface ActiveCoreZap {
  id: string;
  isTopHalf: boolean;
  zoneRects: RelativeRect[];
  sideRect: RelativeRect;
  durationMs: number;
}

export interface DetectedCombatBlocker {
  instanceId: string;
  cardId: CardId;
  ownerId: PlayerId;
  controllerId: PlayerId;
  slotIndex: number;
  defeated: boolean;
}

export interface DetectedCombatStep {
  attackerInstanceId: string;
  attackerCardId: CardId;
  attackerOwnerId: PlayerId;
  attackerControllerId: PlayerId;
  attackerSlotIndex: number;
  attackerDefeated: boolean;
  defenderId: PlayerId;
  blockers: DetectedCombatBlocker[];
  isDirect: boolean;
  expectedCoreDamage: number;
}

export interface ActiveAttackActor {
  id: string;
  instanceId: string;
  cardId: CardId;
  ownerId: PlayerId;
  rotated180: boolean;
  startRect: RelativeRect;
  windupX: number;
  windupY: number;
  strikeX: number;
  strikeY: number;
  windupRotateDeg: number;
  strikeRotateDeg: number;
  defeated: boolean;
  delayMs: number;
  durationMs: number;
  isDirect: boolean;
}

export interface ActiveAttackImpact {
  id: string;
  x: number;
  y: number;
  isDirect: boolean;
  delayMs: number;
  durationMs: number;
}

/**
 * Computes a subtle, natural converging rotation angle (in degrees) pointing toward a target offset.
 * Player cards face upward (leading edge = top), so positive angle tilts right.
 * Opponent cards are rotated 180° (leading edge = bottom), so negative angle tilts their leading edge right.
 */
export function computeDirectStrikeAngleDeg(
  dx: number,
  dy: number,
  isAttackingUp: boolean
): number {
  const absY = Math.max(24, Math.abs(dy));
  const rawDeg = isAttackingUp
    ? (Math.atan2(dx, absY) * 180) / Math.PI
    : (-Math.atan2(dx, absY) * 180) / Math.PI;
  return Math.max(-16, Math.min(16, Math.round(rawDeg * 0.36 * 10) / 10));
}

/**
 * Pure state-diff detector for resolved combat attack pairs in exact pendingAttack order.
 * Handles direct Core Health strikes, single-blocker clashes, multi-blocker gang-blocks,
 * and shared multi-blockers (respecting defeat order across sequential pairs).
 */
export function detectCombatSequences(
  prev: GameState,
  next: GameState
): DetectedCombatStep[] {
  if (prev.pendingAttack.length === 0) return [];
  const anyPairResolved = prev.pendingAttack.some(
    (pair) =>
      !pair.damageResolved &&
      (Boolean(next.winnerId) ||
        next.pendingAttack.length === 0 ||
        next.pendingAttack.some(
          (np) => np.attackerInstanceId === pair.attackerInstanceId && np.damageResolved
        ))
  );
  const resolvedStraightThrough =
    prev.phase === 'COMBAT_DECLARE_BLOCKERS' &&
    next.phase !== 'COMBAT_DECLARE_BLOCKERS' &&
    (next.phase !== 'COMBAT_DAMAGE' || anyPairResolved);
  if (prev.phase !== 'COMBAT_DAMAGE' && !resolvedStraightThrough) {
    return [];
  }

  const activeId = prev.activePlayerId;
  const defenderId: PlayerId = activeId === 'player1' ? 'player2' : 'player1';
  const prevAtkSlots = resolveSlotAssignments(prev.players[activeId].board, MAX_BOARD_SLOTS);
  const prevDefSlots = resolveSlotAssignments(prev.players[defenderId].board, MAX_BOARD_SLOTS);
  const defeatedBlockersEarlier = new Set<string>();
  const steps: DetectedCombatStep[] = [];
  let remainingDefHp = prev.players[defenderId].coreHealth;
  const defenderEliminated = next.players[defenderId].coreHealth <= 0;

  for (const pair of prev.pendingAttack) {
    if (pair.damageResolved) continue;
    // If this pair is still unresolved in next (e.g. waiting on a Snap prevention prompt), skip for now.
    const stillUnresolved = next.pendingAttack.some(
      (np) => np.attackerInstanceId === pair.attackerInstanceId && !np.damageResolved
    );
    if (stillUnresolved) continue;

    const atkSlotIdx = prevAtkSlots.findIndex((c) => c?.instanceId === pair.attackerInstanceId);
    if (atkSlotIdx === -1) continue;
    const attacker = prevAtkSlots[atkSlotIdx]!;

    const blockers: DetectedCombatBlocker[] = [];
    let lostBlockerToEarlierCombat = false;
    for (const bid of pair.blockerInstanceIds) {
      if (defeatedBlockersEarlier.has(bid)) {
        lostBlockerToEarlierCombat = true;
        continue;
      }
      const defSlotIdx = prevDefSlots.findIndex((c) => c?.instanceId === bid);
      if (defSlotIdx === -1) continue;
      const blk = prevDefSlots[defSlotIdx]!;
      const defeated = !next.players[defenderId].board.some((c) => c.instanceId === bid);
      blockers.push({
        instanceId: blk.instanceId,
        cardId: blk.cardId,
        ownerId: blk.ownerId,
        controllerId: defenderId,
        slotIndex: defSlotIdx,
        defeated,
      });
      if (defeated) {
        defeatedBlockersEarlier.add(bid);
      }
    }

    // If blocked originally and no living blocker remained due to pre-combat removal (e.g. Judgment Cut), no clash occurs.
    // If a shared multi-blocker died to an earlier attacker in this same combat, the later attacker goes through direct!
    if (blockers.length === 0 && pair.wasBlocked && !lostBlockerToEarlierCombat) {
      continue;
    }

    const attackerDefeated = !next.players[activeId].board.some(
      (c) => c.instanceId === attacker.instanceId
    );
    const isDirect = blockers.length === 0;
    const expectedCoreDamage =
      isDirect && !pair.damageToBlockerPrevented
        ? Math.max(0, getCombatDamageValue(prev, attacker))
        : 0;
    steps.push({
      attackerInstanceId: attacker.instanceId,
      attackerCardId: attacker.cardId,
      attackerOwnerId: attacker.ownerId,
      attackerControllerId: activeId,
      attackerSlotIndex: atkSlotIdx,
      attackerDefeated,
      defenderId,
      blockers,
      isDirect,
      expectedCoreDamage,
    });

    if (isDirect && expectedCoreDamage > 0) {
      remainingDefHp -= expectedCoreDamage;
      if (defenderEliminated && remainingDefHp <= 0) {
        break;
      }
    }
  }

  return steps;
}

function multisetDiff(target: CardId[], baseline: CardId[]): CardId[] {
  const counts = new Map<CardId, number>();
  for (const id of baseline) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const added: CardId[] = [];
  for (const id of target) {
    const c = counts.get(id) ?? 0;
    if (c > 0) {
      counts.set(id, c - 1);
    } else {
      added.push(id);
    }
  }
  return added;
}

function takeMatching(pool: CardId[], cardId: CardId): boolean {
  const idx = pool.indexOf(cardId);
  if (idx !== -1) {
    pool.splice(idx, 1);
    return true;
  }
  const hiddenIdx = pool.indexOf(HIDDEN_CARD_ID);
  if (hiddenIdx !== -1) {
    pool.splice(hiddenIdx, 1);
    return true;
  }
  return false;
}

/**
 * Pure state-diff detector for card movements and Formify transformations between two GameStates.
 * Never reveals hidden information (opponent hand, opponent deck, or face-down Set cards).
 */
const ACTION_REACTION_NAMES = new Set(
  ALL_CARDS.filter((c) => isActionOrReactionCard(c)).map((c) => c.name)
);

function getNewLogLines(prevLog: readonly string[], nextLog: readonly string[]): string[] {
  if (nextLog.length === 0) return [];
  if (prevLog.length === 0) return [...nextLog];
  if (nextLog.length > prevLog.length && nextLog[0] === prevLog[0]) {
    return nextLog.slice(prevLog.length);
  }
  const maxOverlap = Math.min(prevLog.length, nextLog.length);
  for (let overlap = maxOverlap; overlap > 0; overlap -= 1) {
    let matches = true;
    for (let i = 0; i < overlap; i += 1) {
      if (prevLog[prevLog.length - overlap + i] !== nextLog[i]) {
        matches = false;
        break;
      }
    }
    if (matches) {
      return nextLog.slice(overlap);
    }
  }
  return [...nextLog];
}

export function getActivatedActionOrReaction(
  prev: GameState,
  next: GameState
): { playerId: PlayerId; cardId: CardId } | null {
  // 1. Direct PLAY_CARD event for an Action or Reaction card (includes Sleight of Hand 007)
  if (
    next.lastEvent &&
    next.lastEvent.type === 'PLAY_CARD' &&
    next.lastEvent.id !== prev.lastEvent?.id &&
    next.lastEvent.cardId
  ) {
    const def = getCardById(next.lastEvent.cardId);
    if (def && isActionOrReactionCard(def)) {
      return { playerId: next.lastEvent.playerId, cardId: next.lastEvent.cardId };
    }
  }

  // 2. Newly resolving Action or Reaction card placed in A/R slot (Response Window)
  const nextResolving = next.activeResolvingCard;
  const prevResolving = prev.activeResolvingCard;
  if (
    nextResolving &&
    (!prevResolving ||
      prevResolving.playerId !== nextResolving.playerId ||
      prevResolving.cardId !== nextResolving.cardId ||
      prevResolving.slotIndex !== nextResolving.slotIndex)
  ) {
    const def = getCardById(nextResolving.cardId);
    if (def && isActionOrReactionCard(def)) {
      return { playerId: nextResolving.playerId, cardId: nextResolving.cardId };
    }
  }

  // 3. Fallback for instant-resolving Action/Reaction cards whose lastEvent was overwritten
  //    by DAMAGE_CORE or DEFEAT during resolveEffectByCardId.
  const playerEntries: Array<{ id: PlayerId; name: string }> = [
    { id: 'player1', name: next.players.player1.name },
    { id: 'player2', name: next.players.player2.name },
  ];
  const newLines = getNewLogLines(prev.log, next.log);
  for (const rawLine of newLines) {
    const line = rawLine.replace(/^\[T\d+\]\s*/, '');
    if (line.startsWith('Sleight of Hand activates')) {
      const pId =
        next.lastEvent?.playerId ??
        next.activeResolvingCard?.playerId ??
        next.activePlayerId;
      return { playerId: pId, cardId: '007' };
    }
    for (const player of playerEntries) {
      const reactionPrefix = `${player.name} activates Reaction: `;
      if (line.startsWith(reactionPrefix)) {
        const rest = line.slice(reactionPrefix.length).replace(/!$/, '');
        const match = ALL_CARDS.find((c) => isActionOrReactionCard(c) && c.name === rest);
        if (match) return { playerId: player.id, cardId: match.id };
        return { playerId: player.id, cardId: 'reaction' };
      }
      const flipPrefix = `${player.name} flips and plays set `;
      if (line.startsWith(flipPrefix)) {
        const rest = line.slice(flipPrefix.length);
        const parenIdx = rest.lastIndexOf(' (');
        const cardName = parenIdx !== -1 ? rest.slice(0, parenIdx) : rest;
        if (ACTION_REACTION_NAMES.has(cardName)) {
          const match = ALL_CARDS.find((c) => isActionOrReactionCard(c) && c.name === cardName);
          if (match) return { playerId: player.id, cardId: match.id };
        }
      }
      const playPrefix = `${player.name} plays `;
      if (line.startsWith(playPrefix)) {
        const rest = line.slice(playPrefix.length);
        const parenIdx = rest.lastIndexOf(' (');
        const cardName = parenIdx !== -1 ? rest.slice(0, parenIdx) : rest;
        if (ACTION_REACTION_NAMES.has(cardName)) {
          const match = ALL_CARDS.find((c) => isActionOrReactionCard(c) && c.name === cardName);
          if (match) return { playerId: player.id, cardId: match.id };
        }
      }
    }
  }

  return null;
}

export function didActivateActionOrReaction(prev: GameState, next: GameState): boolean {
  return getActivatedActionOrReaction(prev, next) !== null;
}

/**
 * Detects whether any surviving character on the board gained or lost effective power
 * between two GameStates (e.g. Combat Ready, Nero Devil Bringer, Ruby Rose Silver-Eyed).
 * Returns booleans so callers play each SFX at most once per transition regardless of
 * buff magnitude or how many characters were affected simultaneously.
 */
export function detectPowerChanges(
  prev: GameState,
  next: GameState
): { increased: boolean; decreased: boolean } {
  // Skip turn rollovers / end-of-turn cleanup so expiring temporary buffs don't trigger decrease SFX.
  if (prev.turnNumber !== next.turnNumber || (prev.phase === 'END' && next.phase !== 'END')) {
    return { increased: false, decreased: false };
  }

  let increased = false;
  let decreased = false;
  for (const pid of ['player1', 'player2'] as const) {
    const prevBoard = prev.players[pid].board;
    const nextBoard = next.players[pid].board;
    const prevById = new Map(prevBoard.map((c) => [c.instanceId, c]));
    for (const nextChar of nextBoard) {
      const prevChar = prevById.get(nextChar.instanceId);
      if (!prevChar || prevChar.cardId !== nextChar.cardId) continue;
      const before = getEffectivePower(prev, prevChar);
      const after = getEffectivePower(next, nextChar);
      if (after > before) increased = true;
      else if (after < before) decreased = true;
      if (increased && decreased) return { increased, decreased };
    }
  }
  return { increased, decreased };
}

export function detectBattleTransitions(
  prev: GameState,
  next: GameState,
  viewerId: PlayerId
): {
  movements: DetectedCardMovement[];
  formifies: DetectedFormifyEvent[];
} {
  const movements: DetectedCardMovement[] = [];
  const formifies: DetectedFormifyEvent[] = [];
  const players: PlayerId[] = ['player1', 'player2'];

  const prevBoardSlotMaps: Record<PlayerId, Map<string, number>> = {
    player1: new Map(),
    player2: new Map(),
  };
  const nextBoardSlotMaps: Record<PlayerId, Map<string, number>> = {
    player1: new Map(),
    player2: new Map(),
  };
  const prevSetSlotMaps: Record<PlayerId, Map<string, number>> = {
    player1: new Map(),
    player2: new Map(),
  };
  const nextSetSlotMaps: Record<PlayerId, Map<string, number>> = {
    player1: new Map(),
    player2: new Map(),
  };

  for (const pid of players) {
    resolveSlotAssignments(prev.players[pid].board, MAX_BOARD_SLOTS).forEach((ch, idx) => {
      if (ch) prevBoardSlotMaps[pid].set(ch.instanceId, idx);
    });
    resolveSlotAssignments(next.players[pid].board, MAX_BOARD_SLOTS).forEach((ch, idx) => {
      if (ch) nextBoardSlotMaps[pid].set(ch.instanceId, idx);
    });
    resolveSlotAssignments(prev.players[pid].setRow, MAX_SET_SLOTS).forEach((sc, idx) => {
      if (sc) prevSetSlotMaps[pid].set(sc.instanceId, idx);
    });
    resolveSlotAssignments(next.players[pid].setRow, MAX_SET_SLOTS).forEach((sc, idx) => {
      if (sc) nextSetSlotMaps[pid].set(sc.instanceId, idx);
    });
  }

  // Per-player unmatched zone delta pools
  const addedToDiscard: Record<PlayerId, CardId[]> = {
    player1: multisetDiff(next.players.player1.discardPile, prev.players.player1.discardPile),
    player2: multisetDiff(next.players.player2.discardPile, prev.players.player2.discardPile),
  };
  const removedFromDiscard: Record<PlayerId, CardId[]> = {
    player1: multisetDiff(prev.players.player1.discardPile, next.players.player1.discardPile),
    player2: multisetDiff(prev.players.player2.discardPile, next.players.player2.discardPile),
  };
  const addedToHand: Record<PlayerId, CardId[]> = {
    player1: multisetDiff(next.players.player1.hand, prev.players.player1.hand),
    player2: multisetDiff(next.players.player2.hand, prev.players.player2.hand),
  };
  const removedFromHand: Record<PlayerId, CardId[]> = {
    player1: multisetDiff(prev.players.player1.hand, next.players.player1.hand),
    player2: multisetDiff(prev.players.player2.hand, next.players.player2.hand),
  };
  const addedToRemoved: Record<PlayerId, CardId[]> = {
    player1: multisetDiff(
      next.players.player1.removedFromPlay,
      prev.players.player1.removedFromPlay
    ),
    player2: multisetDiff(
      next.players.player2.removedFromPlay,
      prev.players.player2.removedFromPlay
    ),
  };
  const deckNetLost: Record<PlayerId, number> = {
    player1: Math.max(0, prev.players.player1.deck.length - next.players.player1.deck.length),
    player2: Math.max(0, prev.players.player2.deck.length - next.players.player2.deck.length),
  };
  const deckNetGained: Record<PlayerId, number> = {
    player1: Math.max(0, next.players.player1.deck.length - prev.players.player1.deck.length),
    player2: Math.max(0, next.players.player2.deck.length - prev.players.player2.deck.length),
  };

  // Publicly revealed cards tutored from deck to hand (so opponents can see them fairly)
  const tutorRevealQueue: Record<PlayerId, CardId[]> = {
    player1: [],
    player2: [],
  };
  if (next.lastTutorReveal && next.lastTutorReveal.id !== prev.lastTutorReveal?.id) {
    tutorRevealQueue[next.lastTutorReveal.playerId].push(...next.lastTutorReveal.cardIds);
  }

  // Track instances swapped across controllers (e.g. Boogie Woogie)
  const swappedInstanceIds = new Set<string>();

  for (const pid of players) {
    const oppId: PlayerId = pid === 'player1' ? 'player2' : 'player1';
    const prevBoard = prev.players[pid].board;
    const nextBoard = next.players[pid].board;
    const isOpp = pid !== viewerId;

    // 1. Formify transformations & Formify reverts on the same instanceId
    for (const nextChar of nextBoard) {
      const prevChar = prevBoard.find((c) => c.instanceId === nextChar.instanceId);
      if (!prevChar || prevChar.cardId === nextChar.cardId) continue;
      const slotIdx = nextBoardSlotMaps[pid].get(nextChar.instanceId) ?? 0;
      const slotAnchor = `${pid}:board:${slotIdx}`;

      if (nextChar.baseCoreCardId === prevChar.cardId) {
        // Core Character -> Character Form (Formify!)
        let fromAnchor = `${pid}:hand`;
        if (takeMatching(removedFromDiscard[pid], nextChar.cardId)) {
          fromAnchor = `${pid}:discard`;
        } else if (takeMatching(removedFromHand[pid], nextChar.cardId)) {
          fromAnchor = `${pid}:hand`;
        } else if (deckNetLost[pid] > 0) {
          deckNetLost[pid] -= 1;
          fromAnchor = `${pid}:deck`;
        }

        const formCardDef = getCardById(nextChar.cardId);
        movements.push({
          cardId: nextChar.cardId,
          ownerId: nextChar.ownerId,
          faceDown: false,
          rotated180: isOpp,
          fromAnchor,
          toAnchor: slotAnchor,
          kind: 'formify_in',
        });
        formifies.push({
          formCardId: nextChar.cardId,
          baseCardId: prevChar.cardId,
          cardName: formCardDef?.name ?? 'Character Form',
          playerId: pid,
          slotAnchor,
          fromAnchor,
        });
      } else if (prevChar.baseCoreCardId === nextChar.cardId) {
        // Formify revert (Armored Titan / Enchain)
        if (takeMatching(addedToDiscard[prevChar.ownerId], prevChar.cardId)) {
          movements.push({
            cardId: prevChar.cardId,
            ownerId: prevChar.ownerId,
            faceDown: false,
            rotated180: isOpp,
            fromAnchor: slotAnchor,
            toAnchor: `${prevChar.ownerId}:discard`,
            kind: 'discard',
          });
        } else if (deckNetGained[prevChar.ownerId] > 0) {
          deckNetGained[prevChar.ownerId] -= 1;
          movements.push({
            cardId: prevChar.cardId,
            ownerId: prevChar.ownerId,
            faceDown: false,
            rotated180: isOpp,
            fromAnchor: slotAnchor,
            toAnchor: `${prevChar.ownerId}:deck`,
            kind: 'shuffle_back',
          });
        }
      }
    }

    // 2. Board departures (Defeat to Discard, Bounce to Hand, Remove from Play, Shuffle to Deck, or Swap)
    for (const prevChar of prevBoard) {
      if (nextBoard.some((c) => c.instanceId === prevChar.instanceId)) continue;
      const prevSlot = prevBoardSlotMaps[pid].get(prevChar.instanceId) ?? 0;
      const fromAnchor = `${pid}:board:${prevSlot}`;

      // Swapped to opponent's board?
      if (next.players[oppId].board.some((c) => c.instanceId === prevChar.instanceId)) {
        swappedInstanceIds.add(prevChar.instanceId);
        const oppSlot = nextBoardSlotMaps[oppId].get(prevChar.instanceId) ?? 0;
        movements.push({
          cardId: prevChar.cardId,
          ownerId: prevChar.ownerId,
          faceDown: false,
          rotated180: oppId !== viewerId,
          fromAnchor,
          toAnchor: `${oppId}:board:${oppSlot}`,
          kind: 'swap',
        });
        continue;
      }

      const ownerId = prevChar.ownerId;
      if (takeMatching(addedToDiscard[ownerId], prevChar.cardId)) {
        if (prevChar.baseCoreCardId) {
          takeMatching(addedToDiscard[ownerId], prevChar.baseCoreCardId);
        }
        movements.push({
          cardId: prevChar.cardId,
          ownerId,
          faceDown: false,
          rotated180: isOpp,
          fromAnchor,
          toAnchor: `${ownerId}:discard`,
          kind: 'defeat',
        });
      } else if (takeMatching(addedToRemoved[ownerId], prevChar.cardId)) {
        if (prevChar.baseCoreCardId) {
          takeMatching(addedToRemoved[ownerId], prevChar.baseCoreCardId);
        }
        movements.push({
          cardId: prevChar.cardId,
          ownerId,
          faceDown: false,
          rotated180: isOpp,
          fromAnchor,
          toAnchor: fromAnchor,
          kind: 'remove',
        });
      } else if (
        takeMatching(addedToHand[ownerId], prevChar.cardId) ||
        (prevChar.baseCoreCardId && takeMatching(addedToHand[ownerId], prevChar.baseCoreCardId))
      ) {
        if (prevChar.baseCoreCardId) {
          takeMatching(addedToHand[ownerId], prevChar.baseCoreCardId);
          takeMatching(addedToDiscard[ownerId], prevChar.cardId);
        }
        movements.push({
          cardId: prevChar.cardId,
          ownerId,
          faceDown: false,
          rotated180: ownerId !== viewerId,
          fromAnchor,
          toAnchor: `${ownerId}:hand`,
          kind: 'bounce',
        });
      } else if (deckNetGained[ownerId] > 0) {
        deckNetGained[ownerId] -= 1;
        movements.push({
          cardId: prevChar.cardId,
          ownerId,
          faceDown: false,
          rotated180: isOpp,
          fromAnchor,
          toAnchor: `${ownerId}:deck`,
          kind: 'shuffle_back',
        });
      }
    }

    // 3. Board arrivals (Play from Hand, Resurrect from Discard, or Summon from Deck)
    for (const nextChar of nextBoard) {
      if (prevBoard.some((c) => c.instanceId === nextChar.instanceId)) continue;
      if (swappedInstanceIds.has(nextChar.instanceId)) continue;
      const nextSlot = nextBoardSlotMaps[pid].get(nextChar.instanceId) ?? 0;
      const toAnchor = `${pid}:board:${nextSlot}`;

      if (takeMatching(removedFromDiscard[pid], nextChar.cardId)) {
        movements.push({
          cardId: nextChar.cardId,
          ownerId: nextChar.ownerId,
          faceDown: false,
          rotated180: isOpp,
          fromAnchor: `${pid}:discard`,
          toAnchor,
          kind: 'resurrect',
        });
      } else if (takeMatching(removedFromHand[pid], nextChar.cardId)) {
        movements.push({
          cardId: nextChar.cardId,
          ownerId: nextChar.ownerId,
          faceDown: false,
          rotated180: isOpp,
          fromAnchor: `${pid}:hand`,
          toAnchor,
          kind: 'play',
        });
      } else if (deckNetLost[pid] > 0) {
        deckNetLost[pid] -= 1;
        movements.push({
          cardId: nextChar.cardId,
          ownerId: nextChar.ownerId,
          faceDown: false,
          rotated180: isOpp,
          fromAnchor: `${pid}:deck`,
          toAnchor,
          kind: 'play',
        });
      } else {
        // Fallback: board summon from hand (e.g. hidden opponent hand card or token/resurrect)
        movements.push({
          cardId: nextChar.cardId,
          ownerId: nextChar.ownerId,
          faceDown: false,
          rotated180: isOpp,
          fromAnchor: `${pid}:hand`,
          toAnchor,
          kind: 'play',
        });
      }
    }

    // 4. Set Row arrivals & departures
    const prevSet = prev.players[pid].setRow;
    const nextSet = next.players[pid].setRow;

    for (const sc of nextSet) {
      if (prevSet.some((p) => p.instanceId === sc.instanceId)) continue;
      takeMatching(removedFromHand[pid], sc.cardId);
      const slotIdx = nextSetSlotMaps[pid].get(sc.instanceId) ?? 0;
      movements.push({
        cardId: null,
        ownerId: pid,
        faceDown: true,
        rotated180: isOpp,
        fromAnchor: `${pid}:hand`,
        toAnchor: `${pid}:set:${slotIdx}`,
        kind: 'set',
      });
    }

    for (const prevSc of prevSet) {
      if (nextSet.some((n) => n.instanceId === prevSc.instanceId)) continue;
      const prevSlot = prevSetSlotMaps[pid].get(prevSc.instanceId) ?? 0;
      let resolvedCardId: CardId | null =
        prevSc.cardId !== HIDDEN_CARD_ID ? prevSc.cardId : null;

      if (resolvedCardId && takeMatching(addedToDiscard[pid], resolvedCardId)) {
        // Matched exact set card
      } else if (addedToDiscard[pid].length > 0) {
        // Opponent's face-down card was activated and landed face-up in discard pile
        const reactIdx = addedToDiscard[pid].findIndex((cid) => {
          const def = getCardById(cid);
          return def?.type === 'Reaction Card' || def?.type === 'Action Card';
        });
        const pickIdx = reactIdx !== -1 ? reactIdx : 0;
        resolvedCardId = addedToDiscard[pid].splice(pickIdx, 1)[0] ?? null;
      }

      if (resolvedCardId) {
        movements.push({
          cardId: resolvedCardId,
          ownerId: pid,
          faceDown: false,
          rotated180: isOpp,
          fromAnchor: `${pid}:set:${prevSlot}`,
          toAnchor: `${pid}:discard`,
          kind: 'discard',
        });
      }
    }
  }

  // 5. Remaining Discard, Hand, and Deck transfers per player
  for (const pid of players) {
    const isOpp = pid !== viewerId;

    // 5a. Cards added to Discard from active resolving slot, Hand (played Action / discarded), or Deck (milled)
    const prevResolvingForPid =
      prev.activeResolvingCard && prev.activeResolvingCard.playerId === pid
        ? prev.activeResolvingCard
        : null;
    let consumedPrevResolving = false;
    for (const cid of [...addedToDiscard[pid]]) {
      const def = getCardById(cid);
      const isActionOrReaction =
        def?.type === 'Action Card' || def?.type === 'Reaction Card';
      if (
        prevResolvingForPid &&
        !consumedPrevResolving &&
        prevResolvingForPid.cardId === cid &&
        (!next.activeResolvingCard ||
          next.activeResolvingCard.playerId !== pid ||
          next.activeResolvingCard.cardId !== cid)
      ) {
        consumedPrevResolving = true;
        takeMatching(removedFromHand[pid], cid);
        movements.push({
          cardId: cid,
          ownerId: pid,
          faceDown: false,
          rotated180: isOpp,
          fromAnchor: `${pid}:set:${prevResolvingForPid.slotIndex ?? 0}`,
          toAnchor: `${pid}:discard`,
          kind: 'discard',
        });
        continue;
      }
      const cameFromHand = takeMatching(removedFromHand[pid], cid);
      if (cameFromHand) {
        movements.push({
          cardId: cid,
          ownerId: pid,
          faceDown: false,
          rotated180: isOpp,
          fromAnchor: isActionOrReaction ? `${pid}:set:0` : `${pid}:hand`,
          toAnchor: `${pid}:discard`,
          kind: 'discard',
        });
      } else if (deckNetLost[pid] > 0) {
        deckNetLost[pid] -= 1;
        movements.push({
          cardId: cid,
          ownerId: pid,
          faceDown: false,
          rotated180: isOpp,
          fromAnchor: `${pid}:deck`,
          toAnchor: `${pid}:discard`,
          kind: 'mill',
        });
      }
    }

    // 5b. Cards added to Hand from Discard (recovery) or from Deck (draw / search)
    for (const cid of [...addedToHand[pid]]) {
      const fromDiscard =
        removedFromDiscard[pid].length > 0 &&
        (takeMatching(removedFromDiscard[pid], cid) ||
          (isOpp && Boolean(removedFromDiscard[pid].shift())));
      if (fromDiscard) {
        movements.push({
          cardId: isOpp ? null : cid,
          ownerId: pid,
          faceDown: isOpp,
          rotated180: isOpp,
          fromAnchor: `${pid}:discard`,
          toAnchor: `${pid}:hand`,
          kind: 'bounce',
        });
      } else if (deckNetLost[pid] > 0) {
        deckNetLost[pid] -= 1;
        const tutoredCardId = tutorRevealQueue[pid].shift();
        if (tutoredCardId) {
          movements.push({
            cardId: tutoredCardId,
            ownerId: pid,
            faceDown: false,
            flipReveal: true,
            rotated180: false,
            fromAnchor: `${pid}:deck`,
            toAnchor: `${pid}:hand`,
            kind: 'tutor',
          });
        } else {
          movements.push({
            cardId: isOpp ? null : cid,
            ownerId: pid,
            faceDown: isOpp,
            flipReveal: !isOpp && cid !== HIDDEN_CARD_ID,
            rotated180: isOpp,
            fromAnchor: `${pid}:deck`,
            toAnchor: `${pid}:hand`,
            kind: 'draw',
          });
        }
      }
    }

    // Handle single-step direct-target tutors (e.g. CPU plays Dust Shopping replacing 1-for-1 in hand)
    while (tutorRevealQueue[pid].length > 0) {
      const tutoredCardId = tutorRevealQueue[pid].shift()!;
      movements.push({
        cardId: tutoredCardId,
        ownerId: pid,
        faceDown: false,
        flipReveal: true,
        rotated180: false,
        fromAnchor: `${pid}:deck`,
        toAnchor: `${pid}:hand`,
        kind: 'tutor',
      });
    }

    // 5c. Active resolving card entering Action/Reaction slot while waiting on Response Window
    const nextResolving = next.activeResolvingCard;
    const prevResolving = prev.activeResolvingCard;
    if (
      nextResolving &&
      nextResolving.playerId === pid &&
      (!prevResolving ||
        prevResolving.cardId !== nextResolving.cardId ||
        prevResolving.playerId !== nextResolving.playerId) &&
      takeMatching(removedFromHand[pid], nextResolving.cardId)
    ) {
      const slotIdx = nextResolving.slotIndex ?? 0;
      movements.push({
        cardId: nextResolving.cardId,
        ownerId: nextResolving.playerId,
        faceDown: false,
        rotated180: isOpp,
        fromAnchor: `${pid}:hand`,
        toAnchor: `${pid}:set:${slotIdx}`,
        kind: 'play',
      });
    }
    // 5d. Catch any remaining cards removed from play from discard or hand
    while (addedToRemoved[pid].length > 0) {
      const removedCid = addedToRemoved[pid].shift()!;
      const cameFromDiscard = takeMatching(removedFromDiscard[pid], removedCid);
      const cameFromHand = !cameFromDiscard && takeMatching(removedFromHand[pid], removedCid);
      const anchor = cameFromDiscard
        ? `${pid}:discard`
        : cameFromHand
          ? `${pid}:hand`
          : null;
      if (anchor) {
        movements.push({
          cardId: removedCid,
          ownerId: pid,
          faceDown: false,
          rotated180: isOpp && cameFromHand,
          fromAnchor: anchor,
          toAnchor: anchor,
          kind: 'remove',
        });
      }
    }
  }

  return { movements: movements.slice(0, 8), formifies };
}

/* -------------------------------------------------------------------------- */
/* Visual Trail Styling Helper                                                */
/* -------------------------------------------------------------------------- */

function getFlightGlowClass(kind: CardMoveKind): string {
  switch (kind) {
    case 'formify_in':
      return 'ring-2 ring-amber-300 shadow-[0_0_28px_rgba(251,191,36,0.75)]';
    case 'tutor':
      return 'ring-2 ring-sky-300/90 shadow-[0_0_24px_rgba(56,189,248,0.6)]';
    case 'defeat':
      return 'ring-1 ring-slate-400/70 shadow-[0_0_14px_rgba(148,163,184,0.45)]';
    case 'resurrect':
      return 'ring-2 ring-emerald-300 shadow-[0_0_24px_rgba(52,211,153,0.65)]';
    case 'bounce':
      return 'ring-2 ring-cyan-300 shadow-[0_0_20px_rgba(34,211,238,0.6)]';
    case 'play':
    case 'swap':
      return 'ring-2 ring-sky-300 shadow-[0_0_22px_rgba(56,189,248,0.6)]';
    case 'remove':
      return 'ring-2 ring-violet-400 shadow-[0_0_26px_rgba(167,139,250,0.7)]';
    default:
      return 'ring-1 ring-sky-300/60 shadow-[0_10px_24px_rgba(0,0,0,0.65)]';
  }
}

/* -------------------------------------------------------------------------- */
/* Flying Card + Formify Burst Overlay Layer                                  */
/* -------------------------------------------------------------------------- */

interface BattleAnimationLayerProps {
  flights: ActiveCardFlight[];
  formifyBursts: ActiveFormifyBurst[];
  disintegrations?: ActiveDisintegration[];
  targetBrackets?: ActiveTargetBracket[];
  attackActors?: ActiveAttackActor[];
  attackImpacts?: ActiveAttackImpact[];
  coreZaps?: ActiveCoreZap[];
  speed: CardMoveAnimationSpeed;
  cosmeticsByPlayer?: Record<PlayerId, CardCosmeticsSnapshot>;
  performanceOptimization?: boolean;
}

const FORMIFY_RAY_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

// Deterministic ash flecks for subtle grayscale defeat disintegration (spread across the card face).
const DEFEAT_ASH_PARTICLES = [
  { rx: 0.14, ry: 0.12, dx: -14, dy: -22, size: 3.5, delay: 0.28, color: '#cbd5e1', rot: -25 },
  { rx: 0.34, ry: 0.08, dx: -6, dy: -28, size: 3, delay: 0.32, color: '#94a3b8', rot: 18 },
  { rx: 0.62, ry: 0.1, dx: 12, dy: -24, size: 4, delay: 0.3, color: '#e2e8f0', rot: -32 },
  { rx: 0.84, ry: 0.16, dx: 20, dy: -20, size: 3.5, delay: 0.35, color: '#94a3b8', rot: 42 },
  { rx: 0.22, ry: 0.28, dx: -20, dy: -16, size: 4.5, delay: 0.38, color: '#64748b', rot: -16 },
  { rx: 0.48, ry: 0.24, dx: 4, dy: -26, size: 3, delay: 0.4, color: '#cbd5e1', rot: 28 },
  { rx: 0.76, ry: 0.3, dx: 18, dy: -18, size: 4, delay: 0.36, color: '#94a3b8', rot: -40 },
  { rx: 0.1, ry: 0.46, dx: -24, dy: -10, size: 3.5, delay: 0.44, color: '#94a3b8', rot: 15 },
  { rx: 0.38, ry: 0.44, dx: -10, dy: -20, size: 5, delay: 0.46, color: '#cbd5e1', rot: -22 },
  { rx: 0.66, ry: 0.48, dx: 14, dy: -18, size: 3.5, delay: 0.42, color: '#64748b', rot: 34 },
  { rx: 0.88, ry: 0.52, dx: 24, dy: -12, size: 4, delay: 0.48, color: '#e2e8f0', rot: -18 },
  { rx: 0.24, ry: 0.64, dx: -18, dy: -14, size: 3, delay: 0.5, color: '#cbd5e1', rot: 44 },
  { rx: 0.52, ry: 0.62, dx: 6, dy: -22, size: 4.5, delay: 0.52, color: '#94a3b8', rot: -30 },
  { rx: 0.78, ry: 0.68, dx: 18, dy: -14, size: 3.5, delay: 0.49, color: '#64748b', rot: 22 },
  { rx: 0.18, ry: 0.82, dx: -16, dy: -10, size: 4, delay: 0.54, color: '#94a3b8', rot: -36 },
  { rx: 0.44, ry: 0.84, dx: -4, dy: -16, size: 3, delay: 0.56, color: '#e2e8f0', rot: 26 },
  { rx: 0.68, ry: 0.8, dx: 14, dy: -12, size: 4, delay: 0.53, color: '#cbd5e1', rot: -12 },
  { rx: 0.86, ry: 0.86, dx: 22, dy: -8, size: 3.5, delay: 0.58, color: '#64748b', rot: 38 },
];

// 4 jagged fracture shards tiling the entire card for aggressive red banishment.
const BANISH_SHARDS = [
  {
    clipPath: 'polygon(0% 0%, 58% 0%, 46% 48%, 0% 40%)',
    dx: -24,
    dy: -22,
    rot: -18,
  },
  {
    clipPath: 'polygon(58% 0%, 100% 0%, 100% 54%, 46% 48%)',
    dx: 28,
    dy: -18,
    rot: 20,
  },
  {
    clipPath: 'polygon(0% 40%, 46% 48%, 54% 100%, 0% 100%)',
    dx: -26,
    dy: 24,
    rot: -14,
  },
  {
    clipPath: 'polygon(46% 48%, 100% 54%, 100% 100%, 54% 100%)',
    dx: 26,
    dy: 22,
    rot: 16,
  },
];

// Aggressive outward-blasting red particles for removal from play.
const BANISH_PARTICLES = [
  { angle: -12, dist: 62, w: 12, h: 3, color: '#fecaca' },
  { angle: 14, dist: 52, w: 8, h: 3.5, color: '#ef4444' },
  { angle: 34, dist: 68, w: 14, h: 2.5, color: '#dc2626' },
  { angle: 54, dist: 48, w: 7, h: 4, color: '#fee2e2' },
  { angle: 76, dist: 66, w: 11, h: 3, color: '#ef4444' },
  { angle: 98, dist: 54, w: 9, h: 3.5, color: '#991b1b' },
  { angle: 118, dist: 72, w: 15, h: 2.5, color: '#f87171' },
  { angle: 140, dist: 50, w: 8, h: 4, color: '#dc2626' },
  { angle: 162, dist: 64, w: 13, h: 3, color: '#fecaca' },
  { angle: 184, dist: 56, w: 10, h: 3, color: '#ef4444' },
  { angle: 204, dist: 70, w: 14, h: 2.5, color: '#dc2626' },
  { angle: 226, dist: 48, w: 7, h: 4, color: '#fee2e2' },
  { angle: 248, dist: 68, w: 12, h: 3, color: '#ef4444' },
  { angle: 270, dist: 58, w: 9, h: 3.5, color: '#b91c1c' },
  { angle: 292, dist: 74, w: 15, h: 2.5, color: '#f87171' },
  { angle: 314, dist: 52, w: 8, h: 4, color: '#dc2626' },
  { angle: 336, dist: 66, w: 13, h: 3, color: '#fecaca' },
  { angle: -38, dist: 54, w: 6, h: 6, color: '#ef4444' },
  { angle: 152, dist: 58, w: 6, h: 6, color: '#fca5a5' },
  { angle: 238, dist: 46, w: 5, h: 5, color: '#dc2626' },
];

const IMPACT_SHARDS = [
  { angle: -18, len: 46, thick: 2.5 },
  { angle: 28, len: 34, thick: 2 },
  { angle: 74, len: 50, thick: 3 },
  { angle: 122, len: 36, thick: 2 },
  { angle: 164, len: 48, thick: 2.5 },
  { angle: 212, len: 32, thick: 2 },
  { angle: 256, len: 52, thick: 3 },
  { angle: 304, len: 38, thick: 2 },
];

const ZAP_SPARK_RAYS = [
  { angle: -15, dist: 118, w: 20, h: 3 },
  { angle: 12, dist: 96, w: 14, h: 2.5 },
  { angle: 38, dist: 132, w: 22, h: 3 },
  { angle: 72, dist: 84, w: 12, h: 2.5 },
  { angle: 112, dist: 108, w: 16, h: 3 },
  { angle: 146, dist: 136, w: 24, h: 3 },
  { angle: 174, dist: 112, w: 18, h: 2.5 },
  { angle: 202, dist: 128, w: 22, h: 3 },
  { angle: 236, dist: 98, w: 14, h: 2.5 },
  { angle: 274, dist: 86, w: 12, h: 2.5 },
  { angle: 308, dist: 124, w: 20, h: 3 },
  { angle: 336, dist: 104, w: 16, h: 2.5 },
];

function buildLightningPoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  segments: number,
  jitter: number,
  seed: number
): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / len;
  const ny = dx / len;
  const pts: string[] = [`${Math.round(x1)},${Math.round(y1)}`];
  for (let i = 1; i < segments; i += 1) {
    const t = i / segments;
    const envelope = Math.sin(t * Math.PI);
    const wave = Math.sin(seed * 17.3 + i * 9.7) * 0.65 + Math.cos(seed * 7.1 + i * 19.3) * 0.35;
    const offset = wave * jitter * (0.45 + 0.55 * envelope);
    pts.push(`${Math.round(x1 + dx * t + nx * offset)},${Math.round(y1 + dy * t + ny * offset)}`);
  }
  pts.push(`${Math.round(x2)},${Math.round(y2)}`);
  return pts.join(' ');
}

function buildZoneBorderArcPoints(rect: RelativeRect, seed: number): string[] {
  const l = rect.left;
  const r = rect.left + rect.width;
  const t = rect.top;
  const b = rect.top + rect.height;
  return [
    buildLightningPoints(l, t, r, t, 4, 5.5, seed + 1),
    buildLightningPoints(r, t, r, b, 5, 5.5, seed + 2),
    buildLightningPoints(r, b, l, b, 4, 5.5, seed + 3),
    buildLightningPoints(l, b, l, t, 5, 5.5, seed + 4),
  ];
}

export const BattleAnimationLayer: React.FC<BattleAnimationLayerProps> = ({
  flights,
  formifyBursts,
  disintegrations = [],
  targetBrackets = [],
  attackActors = [],
  attackImpacts = [],
  coreZaps = [],
  speed,
  cosmeticsByPlayer,
  performanceOptimization = false,
}) => {
  const isCompact = Boolean(performanceOptimization);

  if (
    speed === 'off' &&
    flights.length === 0 &&
    formifyBursts.length === 0 &&
    disintegrations.length === 0 &&
    targetBrackets.length === 0 &&
    attackActors.length === 0 &&
    attackImpacts.length === 0 &&
    coreZaps.length === 0
  ) {
    return null;
  }

  return (
    <div
      className="pointer-events-none absolute inset-0 z-35 overflow-hidden"
      aria-hidden="true"
    >
      {/* Flying Card Arcs */}
      <AnimatePresence>
        {flights.map((f) => {
          const cardDef = !f.faceDown && f.cardId ? getCardById(f.cardId) : undefined;
          const flightCosmetics =
            cosmeticsByPlayer && f.ownerId ? cosmeticsByPlayer[f.ownerId] : undefined;
          const cardW = Math.max(46, Math.min(92, Math.round(f.toRect.width || f.fromRect.width || 68)));
          const cardH = Math.round(cardW * 1.4);

          const startX = f.fromRect.left + f.fromRect.width / 2 - cardW / 2;
          const startY = f.fromRect.top + f.fromRect.height / 2 - cardH / 2;
          const endX = f.toRect.left + f.toRect.width / 2 - cardW / 2;
          const endY = f.toRect.top + f.toRect.height / 2 - cardH / 2;

          const dx = endX - startX;
          const dy = endY - startY;
          const midX = startX + dx * 0.5;
          // Gentle upward arc on horizontal/diagonal travel
          const arcLift = f.kind === 'remove' ? -52 : Math.min(44, Math.max(16, Math.hypot(dx, dy) * 0.14));
          const midY = startY + dy * 0.5 - arcLift;
          const tiltDeg =
            f.kind === 'defeat'
              ? dx >= 0
                ? 18
                : -18
              : Math.max(-14, Math.min(14, dx * 0.03));

          const durationSec = Math.max(0.16, f.durationMs / 1000);
          const delaySec = f.delayMs / 1000;

          if (f.kind === 'remove') {
            const banishDurSec = Math.max(0.36, f.durationMs / 1000);
            const renderCardFace = () =>
              cardDef ? (
                <CardVisual
                  card={cardDef}
                  rotated180={f.rotated180}
                  size="sm"
                  cosmetics={flightCosmetics}
                />
              ) : (
                <img
                  src={CARD_BACK_IMAGE_URL}
                  alt=""
                  className={`h-full w-full object-cover ${f.rotated180 ? 'rotate-180' : ''}`}
                />
              );

            return (
              <div
                key={f.id}
                style={{ left: startX, top: startY, width: cardW, height: cardH }}
                className="pointer-events-none absolute z-40"
              >
                {/* Sudden crimson flash + jolt shell */}
                <motion.div
                  initial={{ scale: 1, x: 0, opacity: 1 }}
                  animate={{
                    scale: [1, 1.09, 1.04],
                    x: [0, -3, 3, -2, 0],
                    opacity: [1, 1, 0],
                  }}
                  transition={{
                    type: 'tween',
                    duration: banishDurSec * 0.42,
                    delay: delaySec,
                    ease: 'easeOut',
                  }}
                  className="relative h-full w-full overflow-hidden rounded-lg ring-2 ring-red-400 shadow-[0_0_30px_rgba(239,68,68,0.95)]"
                >
                  {renderCardFace()}
                  <motion.span
                    initial={{ opacity: 0 }}
                    animate={{ opacity: [0, 0.92, 0.35, 0] }}
                    transition={{
                      type: 'tween',
                      duration: banishDurSec * 0.42,
                      delay: delaySec,
                      times: [0, 0.25, 0.7, 1],
                      ease: 'easeOut',
                    }}
                    className="absolute inset-0 bg-gradient-to-br from-rose-100 via-red-500 to-red-900 mix-blend-screen"
                  />
                </motion.div>

                {/* 4 Fractured card shards exploding outward after the flash */}
                {BANISH_SHARDS.map((shard, sIdx) => (
                  <motion.div
                    key={sIdx}
                    style={{
                      clipPath: shard.clipPath,
                      filter: 'sepia(0.65) hue-rotate(-32deg) saturate(3.1) brightness(1.06)',
                    }}
                    initial={{ x: 0, y: 0, rotate: 0, scale: 1, opacity: 0 }}
                    animate={{
                      x: [0, 0, shard.dx * 0.45, shard.dx],
                      y: [0, 0, shard.dy * 0.45, shard.dy],
                      rotate: [0, 0, shard.rot * 0.5, shard.rot],
                      scale: [1, 1.06, 0.96, 0.76],
                      opacity: [0, 1, 0.9, 0],
                    }}
                    transition={{
                      type: 'tween',
                      duration: banishDurSec,
                      delay: delaySec,
                      times: [0, 0.16, 0.48, 1],
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    className="absolute inset-0 overflow-hidden rounded-lg"
                  >
                    {renderCardFace()}
                    <span className="absolute inset-0 bg-red-600/35" />
                  </motion.div>
                ))}

                {/* Concentrated crimson core flash + shockwave diamond */}
                <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
                  <motion.span
                    style={{
                      width: Math.max(46, Math.round(cardW * 0.8)),
                      height: Math.max(46, Math.round(cardW * 0.8)),
                      boxShadow: '0 0 26px rgba(239,68,68,0.95), inset 0 0 14px rgba(254,202,202,0.7)',
                    }}
                    initial={{ scale: 0.2, rotate: 45, opacity: 0 }}
                    animate={{ scale: [0.2, 1.35, 1.85], rotate: 45, opacity: [0, 1, 0] }}
                    transition={{
                      type: 'tween',
                      duration: banishDurSec * 0.74,
                      delay: delaySec + banishDurSec * 0.1,
                      times: [0, 0.28, 1],
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    className="block rounded-[3px] border-2 border-red-400"
                  />

                  {/* Jagged crimson energy cracks tearing across center */}
                  {[-28, 42, 6].map((deg, cIdx) => (
                    <motion.span
                      key={deg}
                      style={{
                        width: Math.max(88, Math.round(cardH * 1.15)),
                        height: cIdx === 2 ? 3 : 4.5,
                        background:
                          'linear-gradient(90deg, transparent 0%, #dc2626 24%, #fef2f2 50%, #dc2626 76%, transparent 100%)',
                        boxShadow: '0 0 16px rgba(239,68,68,0.95)',
                      }}
                      initial={{ scaleX: 0.1, scaleY: 1.5, rotate: deg, opacity: 0 }}
                      animate={{
                        scaleX: [0.1, 1.2, 1.4],
                        scaleY: [1.5, 1, 0.12],
                        rotate: deg,
                        opacity: [0, 1, 0],
                      }}
                      transition={{
                        type: 'tween',
                        duration: banishDurSec * 0.56,
                        delay: delaySec + banishDurSec * 0.08,
                        times: [0, 0.26, 1],
                        ease: 'easeOut',
                      }}
                      className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
                    />
                  ))}

                  {/* Hot crimson-white center burst */}
                  <motion.span
                    style={{
                      width: 26,
                      height: 26,
                      boxShadow: '0 0 28px 10px rgba(239,68,68,0.95)',
                    }}
                    initial={{ scale: 0.3, rotate: 45, opacity: 0 }}
                    animate={{ scale: [0.3, 1.65, 0.15], rotate: 45, opacity: [0, 1, 0] }}
                    transition={{
                      type: 'tween',
                      duration: banishDurSec * 0.44,
                      delay: delaySec + banishDurSec * 0.08,
                      times: [0, 0.25, 1],
                      ease: 'easeOut',
                    }}
                    className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-[2px] bg-rose-100"
                  />

                  {/* Scattering crimson particles */}
                  {BANISH_PARTICLES.map((pt, pIdx) => {
                    const rad = (pt.angle * Math.PI) / 180;
                    const startDist = 6;
                    return (
                      <motion.span
                        key={pIdx}
                        style={{
                          width: pt.w,
                          height: pt.h,
                          backgroundColor: pt.color,
                          boxShadow: '0 0 10px rgba(239,68,68,0.9)',
                        }}
                        initial={{
                          x: Math.cos(rad) * startDist,
                          y: Math.sin(rad) * startDist,
                          rotate: pt.angle,
                          scale: 0.6,
                          opacity: 0,
                        }}
                        animate={{
                          x: [
                            Math.cos(rad) * startDist,
                            Math.cos(rad) * (pt.dist * 0.68),
                            Math.cos(rad) * pt.dist,
                          ],
                          y: [
                            Math.sin(rad) * startDist,
                            Math.sin(rad) * (pt.dist * 0.68),
                            Math.sin(rad) * pt.dist,
                          ],
                          rotate: pt.angle + (pIdx % 2 === 0 ? 22 : -22),
                          scale: [0.6, 1.25, 0.2],
                          opacity: [0, 1, 0],
                        }}
                        transition={{
                          type: 'tween',
                          duration: banishDurSec * 0.78,
                          delay: delaySec + banishDurSec * (0.14 + (pIdx % 4) * 0.025),
                          times: [0, 0.3, 1],
                          ease: [0.16, 1, 0.3, 1],
                        }}
                        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-[1px]"
                      />
                    );
                  })}
                </div>
              </div>
            );
          }

          return (
            <motion.div
              key={f.id}
              style={{
                width: cardW,
                height: cardH,
                ...(f.kind === 'defeat' ? { filter: 'grayscale(0.88) brightness(0.82)' } : undefined),
              }}
              initial={{
                x: startX,
                y: startY,
                scale: f.kind === 'draw' ? 0.8 : f.kind === 'defeat' ? 0.9 : 0.92,
                opacity: f.kind === 'defeat' ? 0.72 : 0.92,
                rotate: 0,
              }}
              animate={{
                x: [startX, midX, endX],
                y: [startY, midY, endY],
                scale:
                  f.kind === 'formify_in'
                    ? [0.95, 1.24, 1.04]
                    : f.kind === 'defeat'
                      ? [0.9, 0.94, 0.74]
                      : [0.9, 1.1, 0.92],
                opacity:
                  f.kind === 'defeat'
                    ? [0.76, 0.8, 0.65]
                    : [0.95, 1, f.kind === 'discard' ? 0.85 : 0.95],
                rotate: [0, tiltDeg, 0],
              }}
              exit={{ opacity: 0, transition: { duration: 0.08 } }}
              transition={{
                type: 'tween',
                duration: durationSec,
                delay: delaySec,
                ease: [0.22, 1, 0.36, 1],
              }}
              className={`absolute left-0 top-0 rounded-lg overflow-hidden ${getFlightGlowClass(f.kind)}`}
            >
              {f.flipReveal && cardDef ? (
                <div className="relative h-full w-full">
                  <motion.div
                    initial={{ opacity: 1 }}
                    animate={{ opacity: [1, 1, 0] }}
                    transition={{
                      type: 'tween',
                      duration: durationSec,
                      delay: delaySec,
                      times: [0, 0.42, 0.56],
                    }}
                    className="absolute inset-0"
                  >
                    <img
                      src={CARD_BACK_IMAGE_URL}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  </motion.div>
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: [0, 0, 1] }}
                    transition={{
                      type: 'tween',
                      duration: durationSec,
                      delay: delaySec,
                      times: [0, 0.42, 0.58],
                    }}
                    className="absolute inset-0"
                  >
                    <CardVisual
                      card={cardDef}
                      size="sm"
                      cosmetics={flightCosmetics}
                    />
                  </motion.div>
                </div>
              ) : cardDef ? (
                <CardVisual
                  card={cardDef}
                  rotated180={f.rotated180}
                  size="sm"
                  cosmetics={flightCosmetics}
                />
              ) : (
                <img
                  src={CARD_BACK_IMAGE_URL}
                  alt=""
                  className={`h-full w-full object-cover ${f.rotated180 ? 'rotate-180' : ''}`}
                />
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>

      {/* Formify Surge VFX over transformed character slot */}
      <AnimatePresence>
        {formifyBursts.map((b) => {
          const cx = b.rect.left + b.rect.width / 2;
          const cy = b.rect.top + b.rect.height / 2;
          const ringSize = Math.max(b.rect.width, b.rect.height) * 1.35;
          const durSec = Math.max(0.45, b.durationMs / 1000);
          const delaySec = b.delayMs / 1000;

          return (
            <div key={b.id} className="absolute inset-0">
              {/* Subtle arena radiance flash */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 0.45, 0] }}
                transition={{
                  type: 'tween',
                  duration: durSec * 0.72,
                  delay: delaySec,
                  ease: 'easeOut',
                }}
                style={{
                  background: `radial-gradient(circle at ${cx}px ${cy}px, rgba(251,191,36,0.34), rgba(56,189,248,0.16) 24%, transparent 56%)`,
                }}
                className="absolute inset-0"
              />

              {/* Centered Shockwave & Spark Burst */}
              <div
                style={{ left: cx, top: cy }}
                className="absolute -translate-x-1/2 -translate-y-1/2"
              >
                {/* Outer Golden Core Ring */}
                <motion.div
                  style={{ width: ringSize, height: ringSize }}
                  initial={{ scale: 0.25, opacity: 0 }}
                  animate={{ scale: [0.25, 1.35, 1.75], opacity: [0, 0.95, 0] }}
                  transition={{
                    type: 'tween',
                    duration: durSec * 0.78,
                    delay: delaySec,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="rounded-full border-[3px] border-amber-300 shadow-[0_0_28px_rgba(251,191,36,0.85),inset_0_0_18px_rgba(56,189,248,0.6)]"
                />

                {/* Inner Cyan Resonance Ring */}
                <motion.div
                  style={{ width: ringSize * 0.8, height: ringSize * 0.8 }}
                  initial={{ scale: 0.2, opacity: 0 }}
                  animate={{ scale: [0.2, 1.15, 1.5], opacity: [0, 0.9, 0] }}
                  transition={{
                    type: 'tween',
                    duration: durSec * 0.7,
                    delay: delaySec + 0.06,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-sky-300 shadow-[0_0_22px_rgba(56,189,248,0.85)]"
                />

                {/* 8 Radial Energy Shards */}
                {FORMIFY_RAY_ANGLES.map((deg) => {
                  const rad = (deg * Math.PI) / 180;
                  const dist = ringSize * 0.78;
                  const tx = Math.cos(rad) * dist;
                  const ty = Math.sin(rad) * dist;
                  return (
                    <motion.span
                      key={deg}
                      initial={{ x: 0, y: 0, scale: 0.4, opacity: 0 }}
                      animate={{
                        x: [0, tx * 0.65, tx],
                        y: [0, ty * 0.65, ty],
                        scale: [0.4, 1.15, 0.2],
                        opacity: [0, 1, 0],
                      }}
                      transition={{
                        type: 'tween',
                        duration: durSec * 0.68,
                        delay: delaySec + 0.03,
                        ease: 'easeOut',
                      }}
                      style={{ rotate: `${deg}deg` }}
                      className="absolute left-0 top-0 h-1.5 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-gradient-to-r from-amber-200 via-sky-300 to-transparent shadow-[0_0_10px_rgba(251,191,36,0.9)]"
                    />
                  );
                })}

                {/* Card-Sized Luminous Flash Frame */}
                <motion.div
                  style={{ width: b.rect.width + 8, height: b.rect.height + 8 }}
                  initial={{ scale: 0.92, opacity: 0 }}
                  animate={{ scale: [0.92, 1.12, 1], opacity: [0, 0.9, 0] }}
                  transition={{
                    type: 'tween',
                    duration: durSec * 0.55,
                    delay: delaySec,
                    ease: 'easeOut',
                  }}
                  className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-amber-200 bg-gradient-to-b from-amber-200/55 via-sky-300/35 to-amber-300/20 shadow-[0_0_32px_rgba(251,191,36,0.85)]"
                />

                {/* FORMIFY! Callout Ribbon */}
                <motion.div
                  initial={{ y: 12, scale: 0.7, opacity: 0 }}
                  animate={{
                    y: [12, -b.rect.height * 0.56 - 14, -b.rect.height * 0.56 - 24],
                    scale: [0.7, 1.08, 1],
                    opacity: [0, 1, 0],
                  }}
                  transition={{
                    type: 'tween',
                    duration: durSec,
                    delay: delaySec,
                    times: [0, 0.28, 1],
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap"
                >
                  <div className="flex flex-col items-center">
                    <span className="inline-flex items-center gap-1 rounded-md border border-amber-300/80 bg-[#051a2b]/95 px-2.5 py-0.5 font-logo text-sm sm:text-base font-bold uppercase tracking-[0.14em] text-amber-200 shadow-[0_4px_18px_rgba(251,191,36,0.55)]">
                      <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                      Formify!
                    </span>
                    <span className="mt-0.5 rounded bg-slate-950/90 px-2 py-0.5 text-[10px] font-bold text-sky-100 border border-sky-400/35">
                      {b.cardName}
                    </span>
                  </div>
                </motion.div>
              </div>
            </div>
          );
        })}
      </AnimatePresence>

      {/* Grayscale Defeat Disintegration Layer */}
      <AnimatePresence>
        {disintegrations.map((d) => {
          const cardDef = d.cardId ? getCardById(d.cardId) : undefined;
          const disCosmetics =
            cosmeticsByPlayer && d.ownerId ? cosmeticsByPlayer[d.ownerId] : undefined;
          const durSec = Math.max(0.38, d.durationMs / 1000);
          return (
            <div
              key={d.id}
              style={{
                left: d.rect.left,
                top: d.rect.top,
                width: d.rect.width,
                height: d.rect.height,
              }}
              className="pointer-events-none absolute z-38"
            >
              {/* Card stays recognizable early while losing color and darkening, then crumbles toward the end */}
              <motion.div
                initial={{
                  opacity: 1,
                  scale: 1,
                  y: 0,
                  filter: 'grayscale(0) brightness(1)',
                  clipPath: 'inset(0% 0% 0% 0%)',
                }}
                animate={{
                  opacity: [1, 0.96, 0.74, 0],
                  scale: [1, 0.985, 0.95, 0.88],
                  y: [0, 1, 4, 10],
                  filter: [
                    'grayscale(0) brightness(1)',
                    'grayscale(0.82) brightness(0.86)',
                    'grayscale(1) brightness(0.68)',
                    'grayscale(1) brightness(0.55)',
                  ],
                  clipPath: [
                    'inset(0% 0% 0% 0%)',
                    'inset(2% 0% 0% 0%)',
                    'inset(18% 4% 6% 4%)',
                    'inset(46% 12% 16% 12%)',
                  ],
                }}
                exit={{ opacity: 0, transition: { duration: 0.05 } }}
                transition={{
                  type: 'tween',
                  duration: durSec,
                  times: [0, 0.42, 0.74, 1],
                  ease: 'easeInOut',
                }}
                className="h-full w-full overflow-hidden rounded-lg ring-1 ring-slate-400/60 shadow-[0_6px_18px_rgba(15,23,42,0.55)]"
              >
                {cardDef ? (
                  <CardVisual
                    card={cardDef}
                    rotated180={d.rotated180}
                    size="sm"
                    cosmetics={disCosmetics}
                  />
                ) : (
                  <img
                    src={CARD_BACK_IMAGE_URL}
                    alt=""
                    className={`h-full w-full object-cover ${d.rotated180 ? 'rotate-180' : ''}`}
                  />
                )}
              </motion.div>

              {/* Subtle drifting gray ash particles dispersing mainly in the second half */}
              {DEFEAT_ASH_PARTICLES.map((pt, pIdx) => (
                <motion.span
                  key={pIdx}
                  style={{
                    left: `${pt.rx * 100}%`,
                    top: `${pt.ry * 100}%`,
                    width: pt.size,
                    height: pt.size,
                    backgroundColor: pt.color,
                  }}
                  initial={{ x: 0, y: 0, rotate: 0, scale: 1, opacity: 0 }}
                  animate={{
                    x: [0, pt.dx * 0.45, pt.dx],
                    y: [0, pt.dy * 0.45, pt.dy],
                    rotate: [0, pt.rot * 0.5, pt.rot],
                    scale: [1, 0.85, 0.25],
                    opacity: [0, 0.92, 0],
                  }}
                  transition={{
                    type: 'tween',
                    duration: durSec * (1 - pt.delay * 0.7),
                    delay: durSec * pt.delay,
                    times: [0, 0.35, 1],
                    ease: 'easeOut',
                  }}
                  className="pointer-events-none absolute rounded-[1px]"
                />
              ))}
            </div>
          );
        })}
      </AnimatePresence>

      {/* Thin Blue Glowing Card-Outline Targeting Pulse (0.6s) */}
      <AnimatePresence>
        {targetBrackets.map((t) => {
          const totalSec = Math.max(0.2, (t.lockMs + t.fadeMs) / 1000);
          return (
            <div
              key={t.id}
              style={{
                left: t.rect.left,
                top: t.rect.top,
                width: t.rect.width,
                height: t.rect.height,
              }}
              className="absolute"
            >
              {/* Expanding thin glowing blue card outline */}
              <motion.span
                style={{
                  boxShadow:
                    '0 0 14px rgba(56,189,248,0.85), inset 0 0 8px rgba(56,189,248,0.38)',
                }}
                initial={{ scale: 1, opacity: 0.95 }}
                animate={{ scale: 1.24, opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{
                  type: 'tween',
                  duration: totalSec,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="block h-full w-full rounded-lg border-[1.5px] border-sky-300"
              />
              {/* Crisp initial rim highlight hugging the card outline */}
              <motion.span
                style={{
                  boxShadow: '0 0 10px rgba(125,211,252,0.7)',
                }}
                initial={{ scale: 1, opacity: 0.7 }}
                animate={{ scale: 1.07, opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{
                  type: 'tween',
                  duration: totalSec * 0.5,
                  ease: 'easeOut',
                }}
                className="absolute inset-0 rounded-lg border border-sky-200/90"
              />
            </div>
          );
        })}
      </AnimatePresence>

      {/* Attack Lunge & Blocker Clash Card Layer */}
      <AnimatePresence>
        {attackActors.map((a) => {
          const cardDef = getCardById(a.cardId);
          if (!cardDef) return null;
          const actorCosmetics = cosmeticsByPlayer ? cosmeticsByPlayer[a.ownerId] : undefined;
          const durSec = Math.max(0.18, a.durationMs / 1000);
          const delaySec = a.delayMs / 1000;
          const impactT = ATTACK_IMPACT_RATIO;
          const recoilX = a.strikeX * 0.62;
          const recoilY = a.strikeY * 0.62;

          return (
            <motion.div
              key={a.id}
              style={{
                left: a.startRect.left,
                top: a.startRect.top,
                width: a.startRect.width,
                height: a.startRect.height,
                zIndex: a.defeated ? 38 : 42,
              }}
              initial={{ x: 0, y: 0, rotate: 0, scale: 1, opacity: 1 }}
              animate={
                a.defeated
                  ? {
                      x: [0, a.windupX, a.strikeX, a.strikeX],
                      y: [0, a.windupY, a.strikeY, a.strikeY],
                      rotate: [0, a.windupRotateDeg, a.strikeRotateDeg, a.strikeRotateDeg],
                      scale: [1, 1.04, 1.11, 1.02],
                      opacity: [1, 1, 1, 0],
                    }
                  : {
                      x: [0, a.windupX, a.strikeX, recoilX, 0],
                      y: [0, a.windupY, a.strikeY, recoilY, 0],
                      rotate: [0, a.windupRotateDeg, a.strikeRotateDeg, a.strikeRotateDeg * 0.4, 0],
                      scale: [1, 1.04, 1.12, 1.03, 1],
                      opacity: [1, 1, 1, 1, 1],
                    }
              }
              exit={{ opacity: 0, transition: { duration: 0.05 } }}
              transition={
                a.defeated
                  ? {
                      type: 'tween',
                      duration: durSec * (impactT + 0.04),
                      delay: delaySec,
                      times: [0, 0.24 / (impactT + 0.04), impactT / (impactT + 0.04), 1],
                      ease: ['easeOut', [0.55, 0.02, 0.85, 0.35], 'easeOut'],
                    }
                  : {
                      type: 'tween',
                      duration: durSec,
                      delay: delaySec,
                      times: [0, 0.24, impactT, 0.64, 1],
                      ease: ['easeOut', [0.55, 0.02, 0.85, 0.35], 'easeOut', [0.22, 1, 0.36, 1]],
                    }
              }
              className={`absolute overflow-hidden rounded-lg will-change-transform ${
                a.isDirect
                  ? 'ring-2 ring-sky-300/90 shadow-[0_0_24px_rgba(56,189,248,0.65)]'
                  : 'ring-2 ring-white/80 shadow-[0_0_20px_rgba(255,255,255,0.5)]'
              }`}
            >
              <CardVisual
                card={cardDef}
                rotated180={a.rotated180}
                size="sm"
                cosmetics={actorCosmetics}
              />
            </motion.div>
          );
        })}
      </AnimatePresence>

      {/* Attack Impact / Clash Burst (Cross Slash + Diamond Shockwave + Shards) */}
      <AnimatePresence>
        {attackImpacts.map((imp) => {
          const durSec = Math.max(0.22, imp.durationMs / 1000);
          const delaySec = imp.delayMs / 1000;
          const accent = imp.isDirect ? '#38bdf8' : '#fde047';
          const hotCore = imp.isDirect ? '#e0f2fe' : '#ffffff';

          return (
            <div
              key={imp.id}
              style={{ left: imp.x, top: imp.y }}
              className="pointer-events-none absolute z-50 -translate-x-1/2 -translate-y-1/2"
            >
              {/* Crisp rotated diamond shockwave */}
              <motion.span
                style={{
                  width: 44,
                  height: 44,
                  borderColor: accent,
                  boxShadow: `0 0 18px ${accent}, inset 0 0 10px ${accent}66`,
                }}
                initial={{ scale: 0.2, rotate: 45, opacity: 0 }}
                animate={{ scale: [0.2, 1.35, 1.75], rotate: [45, 45, 45], opacity: [0, 0.95, 0] }}
                exit={{ opacity: 0 }}
                transition={{
                  type: 'tween',
                  duration: durSec,
                  delay: delaySec,
                  times: [0, 0.28, 1],
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="block rounded-[3px] border-2"
              />

              {/* Primary sharp diagonal slash flare */}
              <motion.span
                style={{
                  width: 112,
                  height: 5,
                  background: `linear-gradient(90deg, transparent 0%, ${accent} 28%, ${hotCore} 50%, ${accent} 72%, transparent 100%)`,
                  boxShadow: `0 0 14px ${accent}`,
                }}
                initial={{ scaleX: 0.15, scaleY: 1.6, rotate: -32, opacity: 0 }}
                animate={{
                  scaleX: [0.15, 1.15, 1.35],
                  scaleY: [1.6, 1.0, 0.15],
                  rotate: [-32, -32, -32],
                  opacity: [0, 1, 0],
                }}
                exit={{ opacity: 0 }}
                transition={{
                  type: 'tween',
                  duration: durSec * 0.78,
                  delay: delaySec,
                  times: [0, 0.24, 1],
                  ease: 'easeOut',
                }}
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
              />

              {/* Secondary cross slash flare */}
              <motion.span
                style={{
                  width: 82,
                  height: 4,
                  background: `linear-gradient(90deg, transparent 0%, ${accent} 25%, ${hotCore} 50%, ${accent} 75%, transparent 100%)`,
                  boxShadow: `0 0 12px ${accent}`,
                }}
                initial={{ scaleX: 0.12, scaleY: 1.4, rotate: 58, opacity: 0 }}
                animate={{
                  scaleX: [0.12, 1.05, 1.25],
                  scaleY: [1.4, 0.9, 0.15],
                  rotate: [58, 58, 58],
                  opacity: [0, 0.92, 0],
                }}
                exit={{ opacity: 0 }}
                transition={{
                  type: 'tween',
                  duration: durSec * 0.72,
                  delay: delaySec,
                  times: [0, 0.26, 1],
                  ease: 'easeOut',
                }}
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
              />

              {/* Radiating kinetic impact shards */}
              {IMPACT_SHARDS.map((shard) => {
                const rad = (shard.angle * Math.PI) / 180;
                const distStart = 10;
                const distEnd = shard.len + 18;
                return (
                  <motion.span
                    key={shard.angle}
                    style={{
                      width: Math.max(12, Math.round(shard.len * 0.42)),
                      height: shard.thick,
                      background: `linear-gradient(90deg, transparent 0%, ${accent} 35%, ${hotCore} 100%)`,
                      boxShadow: `0 0 8px ${accent}`,
                    }}
                    initial={{
                      x: Math.cos(rad) * distStart,
                      y: Math.sin(rad) * distStart,
                      rotate: shard.angle,
                      scaleX: 0.6,
                      opacity: 0,
                    }}
                    animate={{
                      x: [
                        Math.cos(rad) * distStart,
                        Math.cos(rad) * (distEnd * 0.62),
                        Math.cos(rad) * distEnd,
                      ],
                      y: [
                        Math.sin(rad) * distStart,
                        Math.sin(rad) * (distEnd * 0.62),
                        Math.sin(rad) * distEnd,
                      ],
                      rotate: shard.angle,
                      scaleX: [0.6, 1.35, 0.25],
                      opacity: [0, 1, 0],
                    }}
                    exit={{ opacity: 0 }}
                    transition={{
                      type: 'tween',
                      duration: durSec * 0.85,
                      delay: delaySec,
                      times: [0, 0.28, 1],
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
                  />
                );
              })}

              {/* White-hot diamond impact flash */}
              <motion.span
                style={{
                  width: 20,
                  height: 20,
                  backgroundColor: hotCore,
                  boxShadow: `0 0 22px 6px ${accent}`,
                }}
                initial={{ scale: 0.35, rotate: 45, opacity: 0 }}
                animate={{ scale: [0.35, 1.45, 0.2], rotate: [45, 45, 45], opacity: [0, 1, 0] }}
                exit={{ opacity: 0 }}
                transition={{
                  type: 'tween',
                  duration: durSec * 0.5,
                  delay: delaySec,
                  times: [0, 0.22, 1],
                  ease: 'easeOut',
                }}
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-[2px]"
              />
            </div>
          );
        })}
      </AnimatePresence>

      {/* Match Defeat Electrification & Large Zap Flash Finale */}
      <AnimatePresence>
        {coreZaps.map((zap) => {
          const durSec = Math.max(0.65, zap.durationMs / 1000);
          const sideCx = zap.sideRect.left + zap.sideRect.width / 2;
          const sideCy = zap.sideRect.top + zap.sideRect.height / 2;
          const sortedZones = [...zap.zoneRects].sort((a, b) => {
            const rowDiff = Math.round((a.top - b.top) / 48);
            if (rowDiff !== 0) return rowDiff;
            return a.left - b.left;
          });

          // Chain lightning arcs between consecutive zones across the defeated player's side
          const bridgeStep = isCompact && sortedZones.length > 6 ? 2 : 1;
          const bridgeArcs: Array<{ id: string; pointsA: string; pointsB: string; delay: number }> = [];
          for (let i = 0; i < sortedZones.length - bridgeStep; i += bridgeStep) {
            const za = sortedZones[i];
            const zb = sortedZones[i + bridgeStep];
            const ax = za.left + za.width / 2;
            const ay = za.top + za.height / 2;
            const bx = zb.left + zb.width / 2;
            const by = zb.top + zb.height / 2;
            const segs = isCompact ? 4 : 6;
            bridgeArcs.push({
              id: `bridge_${i}`,
              pointsA: buildLightningPoints(ax, ay, bx, by, segs, 16, i * 3 + 1),
              pointsB: isCompact ? '' : buildLightningPoints(ax, ay, bx, by, 7, 22, i * 3 + 9),
              delay: (i % 4) * 0.045,
            });
          }

          // Cross-side surge bolts converging onto the center of the defeated half
          const surgeCandidates = isCompact
            ? sortedZones.filter((_, i) => i % Math.max(1, Math.ceil(sortedZones.length / 4)) === 0)
            : sortedZones.filter((_, i) => i % 2 === 0 || sortedZones.length <= 6);
          const surgeBolts: Array<{ id: string; points: string; thick: number }> = surgeCandidates.map(
            (z, idx) => ({
              id: `surge_${idx}`,
              points: buildLightningPoints(
                z.left + z.width / 2,
                z.top + z.height / 2,
                sideCx,
                sideCy,
                isCompact ? 4 : 6,
                18,
                idx * 5 + 11
              ),
              thick: idx % 2 === 0 ? 3.5 : 2.5,
            })
          );

          const sparkRays = isCompact
            ? ZAP_SPARK_RAYS.filter((_, idx) => idx % 2 === 0)
            : ZAP_SPARK_RAYS;

          const vignetteW = zap.sideRect.width + 72;
          const vignetteH = zap.sideRect.height + 48;
          const flashW = zap.sideRect.width + 160;
          const flashH = zap.sideRect.height + 140;
          const horizonW = zap.sideRect.width + 96;

          return (
            <div key={zap.id} className="pointer-events-none absolute inset-0 z-40 overflow-hidden">
              {/* Atmospheric dark-electric vignette centered on the defeated half */}
              <div
                style={{ left: sideCx, top: sideCy, width: vignetteW, height: vignetteH }}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
              >
                <motion.div
                  style={{
                    background:
                      'radial-gradient(ellipse at center, rgba(14,165,233,0.34) 0%, rgba(2,132,199,0.22) 48%, transparent 82%)',
                    willChange: 'opacity',
                  }}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: [0, 0.72, 0.38, 0.92, 1, 0] }}
                  exit={{ opacity: 0 }}
                  transition={{
                    type: 'tween',
                    duration: durSec,
                    times: [0, 0.16, 0.34, 0.56, 0.68, 1],
                    ease: 'easeOut',
                  }}
                  className="h-full w-full rounded-3xl"
                />
              </div>

              {/* Every zone on the defeated player's side electrifies with flickering cyan/white glow */}
              {sortedZones.map((rect, zIdx) => {
                const stagger = (zIdx % 5) * 0.025;
                return (
                  <motion.div
                    key={`${zap.id}_zone_${zIdx}`}
                    style={{
                      left: rect.left - 3,
                      top: rect.top - 3,
                      width: rect.width + 6,
                      height: rect.height + 6,
                      boxShadow: isCompact
                        ? '0 0 12px rgba(56,189,248,0.85)'
                        : '0 0 22px rgba(56,189,248,0.95), 0 0 8px rgba(224,242,254,0.9), inset 0 0 18px rgba(56,189,248,0.6)',
                      willChange: isCompact ? 'opacity' : 'transform, opacity',
                    }}
                    initial={isCompact ? { opacity: 0 } : { opacity: 0, scale: 0.98 }}
                    animate={
                      isCompact
                        ? { opacity: [0, 1, 0.35, 1, 0.5, 1, 0] }
                        : {
                            opacity: [0, 1, 0.45, 1, 0.55, 1, 1, 0],
                            scale: [0.98, 1.03, 1, 1.03, 1, 1.06, 1.09, 1],
                          }
                    }
                    transition={{
                      type: 'tween',
                      duration: durSec * 0.92,
                      delay: stagger,
                      times: isCompact
                        ? [0, 0.12, 0.28, 0.46, 0.6, 0.74, 1]
                        : [0, 0.12, 0.24, 0.38, 0.5, 0.64, 0.74, 1],
                      ease: 'easeOut',
                    }}
                    className="absolute rounded-xl border-2 border-cyan-200 bg-sky-300/20"
                  />
                );
              })}

              {/* SVG Lightning Arcs: lightweight layered glow strokes when Performance Optimization is on, SVG drop-shadow filter when off */}
              <svg
                className="absolute inset-0 h-full w-full overflow-visible"
                style={
                  isCompact
                    ? undefined
                    : {
                        filter:
                          'drop-shadow(0 0 7px rgba(56,189,248,0.95)) drop-shadow(0 0 14px rgba(125,211,252,0.8))',
                      }
                }
              >
                {/* Crackling border arcs around every zone (desktop only to keep mobile silky smooth) */}
                {!isCompact &&
                  sortedZones.map((rect, zIdx) => {
                    const edges = buildZoneBorderArcPoints(rect, zIdx * 7 + 3);
                    return edges.map((pts, eIdx) => (
                      <motion.polyline
                        key={`edge_${zIdx}_${eIdx}`}
                        points={pts}
                        fill="none"
                        stroke={eIdx % 2 === 0 ? '#e0f2fe' : '#38bdf8'}
                        strokeWidth={eIdx % 2 === 0 ? 2.2 : 1.7}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        initial={{ opacity: 0 }}
                        animate={{
                          opacity:
                            (zIdx + eIdx) % 2 === 0
                              ? [0, 1, 0.15, 0.95, 0.25, 1, 0]
                              : [0, 0.2, 1, 0.3, 1, 0.95, 0],
                        }}
                        transition={{
                          type: 'tween',
                          duration: durSec * 0.88,
                          delay: (zIdx % 4) * 0.02,
                          times: [0, 0.14, 0.28, 0.44, 0.58, 0.7, 1],
                        }}
                      />
                    ));
                  })}

                {/* Zone-to-zone bridge arcs */}
                {bridgeArcs.map((arc) => (
                  <motion.g
                    key={arc.id}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: [0, 1, 0.1, 0.95, 0.2, 1, 0] }}
                    transition={{
                      type: 'tween',
                      duration: durSec * 0.82,
                      delay: arc.delay,
                      times: [0, 0.15, 0.32, 0.5, 0.64, 0.78, 1],
                    }}
                  >
                    <polyline
                      points={arc.pointsA}
                      fill="none"
                      stroke="rgba(56,189,248,0.4)"
                      strokeWidth={isCompact ? 6 : 8}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    <polyline
                      points={arc.pointsA}
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth={isCompact ? 2.6 : 3}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    <polyline
                      points={arc.pointsA}
                      fill="none"
                      stroke="#f0f9ff"
                      strokeWidth={1.2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    {arc.pointsB && (
                      <polyline
                        points={arc.pointsB}
                        fill="none"
                        stroke="#f0f9ff"
                        strokeWidth={1.6}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    )}
                  </motion.g>
                ))}

                {/* High-voltage surge bolts firing into the zap climax */}
                {surgeBolts.map((bolt) => (
                  <motion.g
                    key={bolt.id}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: [0, 0, 1, 1, 0] }}
                    transition={{
                      type: 'tween',
                      duration: durSec * 0.46,
                      delay: durSec * 0.46,
                      times: [0, 0.18, 0.36, 0.64, 1],
                      ease: 'easeOut',
                    }}
                  >
                    <polyline
                      points={bolt.points}
                      fill="none"
                      stroke="rgba(56,189,248,0.45)"
                      strokeWidth={bolt.thick + 4.5}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    <polyline
                      points={bolt.points}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth={bolt.thick}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  </motion.g>
                ))}
              </svg>

              {/* Huge White-Cyan Zap Flash Centered on the Defeated Side */}
              <div
                style={{ left: sideCx, top: sideCy, width: flashW, height: flashH }}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
              >
                <motion.div
                  style={{
                    background:
                      'radial-gradient(ellipse at center, rgba(255,255,255,0.98) 0%, rgba(224,242,254,0.94) 24%, rgba(56,189,248,0.68) 54%, rgba(14,165,233,0.18) 78%, transparent 100%)',
                    willChange: 'transform, opacity',
                  }}
                  initial={{ opacity: 0, scale: 0.72 }}
                  animate={{ opacity: [0, 0, 1, 0.82, 0], scale: [0.72, 0.85, 1.08, 1.18, 1.24] }}
                  transition={{
                    type: 'tween',
                    duration: durSec * 0.48,
                    delay: durSec * 0.52,
                    times: [0, 0.1, 0.28, 0.52, 1],
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="h-full w-full rounded-full"
                />
              </div>

              {/* Crisp Horizontal Zap Horizon Bar Centered on the Defeated Side */}
              <div
                style={{ left: sideCx, top: sideCy, width: horizonW, height: 44 }}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
              >
                <motion.div
                  style={{
                    background:
                      'linear-gradient(90deg, transparent 0%, rgba(56,189,248,0.85) 20%, rgba(255,255,255,1) 50%, rgba(56,189,248,0.85) 80%, transparent 100%)',
                    boxShadow: isCompact ? '0 0 18px rgba(56,189,248,0.85)' : '0 0 42px rgba(56,189,248,0.95)',
                    willChange: 'transform, opacity',
                  }}
                  initial={{ opacity: 0, scaleY: 0.1, scaleX: 0.6 }}
                  animate={{ opacity: [0, 1, 0.7, 0], scaleY: [0.1, 1.4, 0.45, 0.08], scaleX: [0.6, 1.08, 1.14, 1.2] }}
                  transition={{
                    type: 'tween',
                    duration: durSec * 0.36,
                    delay: durSec * 0.56,
                    times: [0, 0.22, 0.55, 1],
                    ease: 'easeOut',
                  }}
                  className="h-full w-full rounded-full"
                />
              </div>

              {/* Outward Electric Sparks Bursting on the Zap Flash */}
              <div
                style={{ left: sideCx, top: sideCy }}
                className="absolute -translate-x-1/2 -translate-y-1/2"
              >
                {sparkRays.map((sp) => {
                  const rad = (sp.angle * Math.PI) / 180;
                  return (
                    <motion.span
                      key={sp.angle}
                      style={{
                        width: sp.w,
                        height: sp.h,
                        background: 'linear-gradient(90deg, #38bdf8, #ffffff)',
                        boxShadow: isCompact ? undefined : '0 0 12px rgba(125,211,252,0.95)',
                        willChange: 'transform, opacity',
                      }}
                      initial={{ x: 0, y: 0, rotate: sp.angle, scaleX: 0.5, opacity: 0 }}
                      animate={{
                        x: [0, Math.cos(rad) * sp.dist * 0.68, Math.cos(rad) * sp.dist],
                        y: [0, Math.sin(rad) * sp.dist * 0.68, Math.sin(rad) * sp.dist],
                        rotate: sp.angle,
                        scaleX: [0.5, 1.4, 0.25],
                        opacity: [0, 1, 0],
                      }}
                      transition={{
                        type: 'tween',
                        duration: durSec * 0.42,
                        delay: durSec * 0.58,
                        times: [0, 0.3, 1],
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
                    />
                  );
                })}
              </div>

              {/* Subtle Full-Board White Flash Peak */}
              <motion.div
                style={{ willChange: 'opacity' }}
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 0.58, 0] }}
                transition={{
                  type: 'tween',
                  duration: durSec * 0.26,
                  delay: durSec * 0.6,
                  times: [0, 0.22, 1],
                  ease: 'easeOut',
                }}
                className="absolute inset-0 bg-cyan-50"
              />
            </div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Victory / Defeat Match-End Cinematic Overlay                               */
/* -------------------------------------------------------------------------- */

const VICTORY_SPARKS = [
  { left: '16%', delay: 0.05, driftX: -24, height: 110 },
  { left: '24%', delay: 0.14, driftX: 18, height: 145 },
  { left: '34%', delay: 0.08, driftX: -12, height: 130 },
  { left: '43%', delay: 0.2, driftX: 15, height: 160 },
  { left: '52%', delay: 0.04, driftX: -16, height: 150 },
  { left: '61%', delay: 0.16, driftX: 22, height: 135 },
  { left: '70%', delay: 0.1, driftX: -18, height: 155 },
  { left: '79%', delay: 0.18, driftX: 24, height: 120 },
  { left: '86%', delay: 0.07, driftX: -10, height: 115 },
];

export const VictoryDefeatBannerOverlay: React.FC<{
  outcome: 'victory' | 'defeat';
  subtitle: string;
  performanceOptimization?: boolean;
  onSkip: () => void;
}> = ({ outcome, subtitle, performanceOptimization = false, onSkip }) => {
  const isVictory = outcome === 'victory';
  const perfOpt = Boolean(performanceOptimization);
  const sparks = perfOpt ? VICTORY_SPARKS.filter((_, i) => i % 2 === 0) : VICTORY_SPARKS;

  return (
    <motion.div
      key={`outcome_${outcome}`}
      onClick={onSkip}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: perfOpt ? 0.22 : 0.24 }}
      className={`fixed inset-0 z-45 flex cursor-pointer items-center justify-center overflow-hidden ${
        perfOpt ? 'bg-[#020c14]/84' : 'bg-[#020c14]/70 backdrop-blur-[3px]'
      }`}
      aria-live="assertive"
      title="Click to continue"
    >
      {/* Radial Backdrop Glow */}
      {perfOpt ? (
        <motion.div
          style={{
            background: isVictory
              ? 'radial-gradient(circle, rgba(56,189,248,0.34) 0%, rgba(52,211,153,0.18) 38%, rgba(251,191,36,0.14) 56%, transparent 74%)'
              : 'radial-gradient(circle, rgba(225,29,72,0.38) 0%, rgba(244,63,94,0.2) 42%, transparent 74%)',
            willChange: 'transform, opacity',
          }}
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1.2, opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ type: 'tween', duration: 0.68, ease: 'easeOut' }}
          className="pointer-events-none absolute h-[420px] w-[420px] sm:h-[620px] sm:w-[620px] rounded-full transform-gpu"
        />
      ) : (
        <motion.div
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1.25, opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ type: 'tween', duration: 0.75, ease: 'easeOut' }}
          className={`pointer-events-none absolute h-[480px] w-[480px] rounded-full blur-3xl ${
            isVictory
              ? 'bg-gradient-to-tr from-sky-500/30 via-emerald-400/25 to-amber-300/30'
              : 'bg-gradient-to-tr from-rose-700/35 via-rose-500/25 to-slate-900/20'
          }`}
        />
      )}

      {/* Celebratory Rising Sparks (Victory) / Falling Embers (Defeat) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {sparks.map((sp, i) => (
          <motion.span
            key={i}
            style={{ left: sp.left, top: isVictory ? '64%' : '32%', willChange: 'transform, opacity' }}
            initial={{ y: 0, x: 0, opacity: 0, scale: 0.5 }}
            animate={{
              y: isVictory ? [0, -sp.height * 0.6, -sp.height] : [0, sp.height * 0.55, sp.height],
              x: [0, sp.driftX * 0.5, sp.driftX],
              opacity: [0, 1, 0],
              scale: [0.5, 1.15, 0.35],
            }}
            transition={{
              type: 'tween',
              duration: perfOpt ? 1.15 : 1.25,
              delay: sp.delay,
              ease: 'easeOut',
            }}
            className={`absolute h-2 w-2 rounded-full ${
              isVictory
                ? i % 2 === 0
                  ? perfOpt
                    ? 'bg-amber-300'
                    : 'bg-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.95)]'
                  : perfOpt
                    ? 'bg-sky-300'
                    : 'bg-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.95)]'
                : perfOpt
                  ? 'bg-rose-400'
                  : 'bg-rose-400 shadow-[0_0_12px_rgba(244,63,94,0.9)]'
            }`}
          />
        ))}
      </div>

      {/* Expanding Energy Horizon Bar + Content Wrapper (auto-sized so text/icon never clip) */}
      <div className="relative flex w-full items-center justify-center py-6 sm:py-8">
        <motion.div
          style={{ willChange: 'transform, opacity' }}
          initial={{ scaleX: 0, opacity: 0 }}
          animate={{ scaleX: 1, opacity: 1 }}
          exit={{ scaleX: 1.12, opacity: 0 }}
          transition={{ type: 'tween', duration: perfOpt ? 0.38 : 0.42, ease: [0.22, 1, 0.36, 1] }}
          className={`pointer-events-none absolute inset-0 border-y transform-gpu ${
            isVictory
              ? perfOpt
                ? 'border-amber-300/55 bg-gradient-to-r from-transparent via-[#072940]/92 to-transparent shadow-[0_0_24px_rgba(56,189,248,0.28)]'
                : 'border-amber-300/55 bg-gradient-to-r from-transparent via-[#072940]/92 to-transparent shadow-[0_0_60px_rgba(56,189,248,0.35)]'
              : perfOpt
                ? 'border-rose-500/55 bg-gradient-to-r from-transparent via-[#280814]/92 to-transparent shadow-[0_0_24px_rgba(244,63,94,0.28)]'
                : 'border-rose-500/55 bg-gradient-to-r from-transparent via-[#280814]/92 to-transparent shadow-[0_0_60px_rgba(244,63,94,0.35)]'
          }`}
        />

        {/* Main Crest + Title */}
        <motion.div
          style={{ willChange: 'transform, opacity' }}
          initial={{ scale: perfOpt ? 0.72 : 0.62, opacity: 0, y: isVictory ? 18 : -16 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: perfOpt ? 1.08 : 1.12, opacity: 0 }}
          transition={
            perfOpt
              ? { type: 'tween', duration: 0.34, ease: [0.22, 1, 0.36, 1] }
              : { type: 'spring', stiffness: 360, damping: 24 }
          }
          className="relative z-10 flex max-w-full flex-col items-center px-6 text-center transform-gpu"
        >
          <motion.div
            initial={{ scale: perfOpt ? 0.55 : 0.5, rotate: isVictory ? -16 : 12, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={
              perfOpt
                ? { type: 'tween', duration: 0.32, delay: 0.05, ease: [0.22, 1, 0.36, 1] }
                : { type: 'spring', stiffness: 420, damping: 22, delay: 0.06 }
            }
            className={`mb-2.5 flex h-12 w-12 shrink-0 sm:h-16 sm:w-16 items-center justify-center rounded-full border-2 transform-gpu ${
              isVictory
                ? perfOpt
                  ? 'border-amber-300/80 bg-gradient-to-b from-amber-400/25 to-sky-500/25 text-amber-200'
                  : 'border-amber-300/80 bg-gradient-to-b from-amber-400/25 to-sky-500/25 text-amber-200 shadow-[0_0_28px_rgba(251,191,36,0.55)]'
                : perfOpt
                  ? 'border-rose-400/75 bg-rose-500/20 text-rose-300'
                  : 'border-rose-400/75 bg-rose-500/20 text-rose-300 shadow-[0_0_28px_rgba(244,63,94,0.5)]'
            }`}
          >
            {isVictory ? (
              <Crown className="h-6 w-6 sm:h-8 sm:w-8" />
            ) : (
              <Swords className="h-6 w-6 sm:h-8 sm:w-8" />
            )}
          </motion.div>

          <span
            className={`font-logo text-4xl sm:text-6xl md:text-7xl leading-tight font-bold uppercase tracking-[0.14em] ${
              isVictory
                ? perfOpt
                  ? 'bg-gradient-to-b from-amber-100 via-white to-sky-300 bg-clip-text text-transparent'
                  : 'bg-gradient-to-b from-amber-100 via-white to-sky-300 bg-clip-text text-transparent drop-shadow-[0_6px_26px_rgba(56,189,248,0.65)]'
                : perfOpt
                  ? 'bg-gradient-to-b from-rose-200 via-rose-400 to-rose-700 bg-clip-text text-transparent'
                  : 'bg-gradient-to-b from-rose-200 via-rose-400 to-rose-700 bg-clip-text text-transparent drop-shadow-[0_6px_26px_rgba(244,63,94,0.65)]'
            }`}
          >
            {isVictory ? 'Victory!' : 'Defeat'}
          </span>

          <motion.span
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ type: 'tween', duration: 0.34, delay: 0.12 }}
            className={`mt-2 h-0.5 w-48 sm:w-72 max-w-full rounded-full transform-gpu ${
              isVictory
                ? 'bg-gradient-to-r from-transparent via-amber-300 to-transparent'
                : 'bg-gradient-to-r from-transparent via-rose-500 to-transparent'
            }`}
          />

          <motion.p
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'tween', duration: 0.28, delay: 0.18 }}
            className={`mt-2 max-w-xl break-words text-xs sm:text-sm font-semibold tracking-wide ${
              isVictory ? 'text-sky-100' : 'text-rose-200/90'
            }`}
          >
            {subtitle}
          </motion.p>
        </motion.div>
      </div>
    </motion.div>
  );
};

/* -------------------------------------------------------------------------- */
/* Opponent Tutor Reveal Banner (non-blocking face-up reveal for fairness)    */
/* -------------------------------------------------------------------------- */

export const TutorRevealBannerOverlay: React.FC<{
  playerName: string;
  cardIds: CardId[];
  sourceCardName?: string;
  cosmetics?: CardCosmeticsSnapshot;
  onDismiss: () => void;
}> = ({ playerName, cardIds, sourceCardName, cosmetics, onDismiss }) => {
  const cards = cardIds
    .map((id) => getCardById(id))
    .filter((c): c is NonNullable<ReturnType<typeof getCardById>> => Boolean(c));
  if (cards.length === 0) return null;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.88, y: -12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.94, y: -8 }}
      transition={{ type: 'spring', stiffness: 400, damping: 28 }}
      className="pointer-events-none fixed inset-x-0 top-14 sm:top-20 z-40 flex justify-center px-2 sm:px-3"
      aria-live="polite"
    >
      <button
        type="button"
        onClick={onDismiss}
        title="Click to dismiss"
        className="pointer-events-auto flex max-w-full cursor-pointer flex-col items-center gap-1.5 sm:gap-2 rounded-xl sm:rounded-2xl border border-sky-400/55 bg-[#051a28]/95 px-2.5 py-2 sm:px-4 sm:py-3 shadow-[0_14px_40px_rgba(0,0,0,0.75),0_0_26px_rgba(56,189,248,0.22)] backdrop-blur-md"
      >
        <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 text-center">
          <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-sky-300">
            {playerName} searched from deck
          </span>
          {sourceCardName && (
            <span className="text-[10px] sm:text-[11px] font-medium text-sky-200/75">
              via {sourceCardName}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-start justify-center gap-2 sm:gap-3">
          {cards.map((card, idx) => (
            <div key={`${card.id}_${idx}`} className="flex flex-col items-center gap-0.5 sm:gap-1">
              <div className="w-[4.5rem] sm:w-32 overflow-hidden rounded-md sm:rounded-lg shadow-lg ring-1 sm:ring-2 ring-sky-400/75">
                <CardVisual card={card} size="sm" cosmetics={cosmetics} />
              </div>
              <span className="max-w-[5.25rem] sm:max-w-[8rem] truncate text-[10px] sm:text-[11px] font-semibold text-white">
                {card.name}
              </span>
            </div>
          ))}
        </div>
      </button>
    </motion.div>
  );
};

export { getCardMoveDurationMs, getFormifyDurationMs };
