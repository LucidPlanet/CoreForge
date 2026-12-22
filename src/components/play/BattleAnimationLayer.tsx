import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Crown, Sparkles, Swords } from 'lucide-react';
import { CardVisual } from '@/src/components/CardVisual';
import { getCardById } from '@/src/data/cardCatalog';
import { CARD_BACK_IMAGE_URL } from '@/src/data/cardImages';
import { MAX_BOARD_SLOTS, MAX_SET_SLOTS, resolveSlotAssignments } from '@/src/engine/effects';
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

    // 5a. Cards added to Discard from Hand (played Action / discarded) or from Deck (milled)
    for (const cid of [...addedToDiscard[pid]]) {
      const cameFromHand = takeMatching(removedFromHand[pid], cid);
      if (cameFromHand) {
        movements.push({
          cardId: cid,
          ownerId: pid,
          faceDown: false,
          rotated180: isOpp,
          fromAnchor: `${pid}:hand`,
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
      return 'ring-2 ring-rose-400/90 shadow-[0_0_22px_rgba(244,63,94,0.65)]';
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
  speed: CardMoveAnimationSpeed;
  cosmeticsByPlayer?: Record<PlayerId, CardCosmeticsSnapshot>;
}

const FORMIFY_RAY_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

export const BattleAnimationLayer: React.FC<BattleAnimationLayerProps> = ({
  flights,
  formifyBursts,
  speed,
  cosmeticsByPlayer,
}) => {
  if (speed === 'off' && flights.length === 0 && formifyBursts.length === 0) {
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
            return (
              <motion.div
                key={f.id}
                style={{ width: cardW, height: cardH }}
                initial={{ x: startX, y: startY, scale: 1, opacity: 1, rotate: 0 }}
                animate={{
                  x: startX,
                  y: [startY, startY - 26, startY - 62],
                  scale: [1, 1.12, 0.55],
                  opacity: [1, 0.95, 0],
                  rotate: [0, 6, -8],
                }}
                transition={{
                  type: 'tween',
                  duration: durationSec,
                  delay: delaySec,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className={`absolute left-0 top-0 rounded-lg overflow-hidden ${getFlightGlowClass(f.kind)}`}
              >
                {cardDef ? (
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
          }

          return (
            <motion.div
              key={f.id}
              style={{ width: cardW, height: cardH }}
              initial={{
                x: startX,
                y: startY,
                scale: f.kind === 'draw' ? 0.8 : 0.92,
                opacity: 0.92,
                rotate: 0,
              }}
              animate={{
                x: [startX, midX, endX],
                y: [startY, midY, endY],
                scale:
                  f.kind === 'formify_in'
                    ? [0.95, 1.24, 1.04]
                    : f.kind === 'defeat'
                      ? [1, 1.06, 0.78]
                      : [0.9, 1.1, 0.92],
                opacity: [0.95, 1, f.kind === 'defeat' || f.kind === 'discard' ? 0.85 : 0.95],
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
  onSkip: () => void;
}> = ({ outcome, subtitle, onSkip }) => {
  const isVictory = outcome === 'victory';

  return (
    <motion.div
      key={`outcome_${outcome}`}
      onClick={onSkip}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.24 }}
      className="fixed inset-0 z-45 flex cursor-pointer items-center justify-center overflow-hidden bg-[#020c14]/70 backdrop-blur-[3px]"
      aria-live="assertive"
      title="Click to continue"
    >
      {/* Radial Backdrop Glow */}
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

      {/* Celebratory Rising Sparks (Victory) / Falling Embers (Defeat) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {VICTORY_SPARKS.map((sp, i) => (
          <motion.span
            key={i}
            style={{ left: sp.left, top: isVictory ? '64%' : '32%' }}
            initial={{ y: 0, x: 0, opacity: 0, scale: 0.5 }}
            animate={{
              y: isVictory ? [0, -sp.height * 0.6, -sp.height] : [0, sp.height * 0.55, sp.height],
              x: [0, sp.driftX * 0.5, sp.driftX],
              opacity: [0, 1, 0],
              scale: [0.5, 1.15, 0.35],
            }}
            transition={{
              type: 'tween',
              duration: 1.25,
              delay: sp.delay,
              ease: 'easeOut',
            }}
            className={`absolute h-2 w-2 rounded-full ${
              isVictory
                ? i % 2 === 0
                  ? 'bg-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.95)]'
                  : 'bg-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.95)]'
                : 'bg-rose-400 shadow-[0_0_12px_rgba(244,63,94,0.9)]'
            }`}
          />
        ))}
      </div>

      {/* Expanding Energy Horizon Bar + Content Wrapper (auto-sized so text/icon never clip) */}
      <div className="relative flex w-full items-center justify-center py-6 sm:py-8">
        <motion.div
          initial={{ scaleX: 0, opacity: 0 }}
          animate={{ scaleX: 1, opacity: 1 }}
          exit={{ scaleX: 1.12, opacity: 0 }}
          transition={{ type: 'tween', duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
          className={`pointer-events-none absolute inset-0 border-y ${
            isVictory
              ? 'border-amber-300/55 bg-gradient-to-r from-transparent via-[#072940]/92 to-transparent shadow-[0_0_60px_rgba(56,189,248,0.35)]'
              : 'border-rose-500/55 bg-gradient-to-r from-transparent via-[#280814]/92 to-transparent shadow-[0_0_60px_rgba(244,63,94,0.35)]'
          }`}
        />

        {/* Main Crest + Firlest Title */}
        <motion.div
          initial={{ scale: 0.62, opacity: 0, y: isVictory ? 20 : -18 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 1.12, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 360, damping: 24 }}
          className="relative z-10 flex max-w-full flex-col items-center px-6 text-center"
        >
          <motion.div
            initial={{ scale: 0.5, rotate: isVictory ? -18 : 14, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 420, damping: 22, delay: 0.06 }}
            className={`mb-2.5 flex h-12 w-12 shrink-0 sm:h-16 sm:w-16 items-center justify-center rounded-full border-2 ${
              isVictory
                ? 'border-amber-300/80 bg-gradient-to-b from-amber-400/25 to-sky-500/25 text-amber-200 shadow-[0_0_28px_rgba(251,191,36,0.55)]'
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
                ? 'bg-gradient-to-b from-amber-100 via-white to-sky-300 bg-clip-text text-transparent drop-shadow-[0_6px_26px_rgba(56,189,248,0.65)]'
                : 'bg-gradient-to-b from-rose-200 via-rose-400 to-rose-700 bg-clip-text text-transparent drop-shadow-[0_6px_26px_rgba(244,63,94,0.65)]'
            }`}
          >
            {isVictory ? 'Victory!' : 'Defeat'}
          </span>

          <motion.span
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ type: 'tween', duration: 0.36, delay: 0.14 }}
            className={`mt-2 h-0.5 w-48 sm:w-72 max-w-full rounded-full ${
              isVictory
                ? 'bg-gradient-to-r from-transparent via-amber-300 to-transparent'
                : 'bg-gradient-to-r from-transparent via-rose-500 to-transparent'
            }`}
          />

          <motion.p
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'tween', duration: 0.3, delay: 0.22 }}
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
