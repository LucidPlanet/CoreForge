import { getCardById } from '@/src/data/cardCatalog';
import {
  MAX_SET_SLOTS,
  getActionCardCost,
  getActiveEffects,
  pickFreeSlotIndex,
} from '@/src/engine/effects';
import { CardId, GameAction, GameState, PlayerId } from '@/src/engine/types';

export interface PeerActionHint {
  actorId: PlayerId;
  actionType:
    | 'PLAY_ACTION_CARD'
    | 'ACTIVATE_REACTION'
    | 'ACTIVATE_ABILITY'
    | 'RESOLVE_INTERACTION';
  cardId?: CardId;
  slotIndex?: number;
  setInstanceId?: string;
  energyCost?: number | null;
  sourceInstanceId?: string;
  shouldTapFirst?: boolean;
  targetIds?: string[];
}

export interface PeerMatchStatePacket {
  seq: number;
  state: GameState;
  actionHint?: PeerActionHint;
}

function filterBoardTargets(state: GameState, ids: readonly string[] | undefined): string[] {
  if (!ids || ids.length === 0) return [];
  const valid = new Set<string>();
  for (const ch of state.players.player1.board) valid.add(ch.instanceId);
  for (const ch of state.players.player2.board) valid.add(ch.instanceId);
  return ids.filter((id) => valid.has(id));
}

/**
 * Builds a sanitized presentation hint for a just-resolved public action so the
 * receiving online peer can play the exact same multi-step reveal/tap/target
 * sequence as CPU matches without delaying authoritative host state updates or
 * leaking hidden hand / face-down set card identities.
 */
export function buildPeerActionHint(
  prev: GameState,
  action: GameAction,
  next: GameState
): PeerActionHint | undefined {
  if (prev === next) return undefined;

  if (action.type === 'PLAY_ACTION_CARD') {
    const actor = prev.players[action.playerId];
    const def = getCardById(action.cardId);
    const setCard = action.setInstanceId
      ? actor.setRow.find((s) => s.instanceId === action.setInstanceId)
      : undefined;
    const slotIndex =
      setCard?.slotIndex ??
      pickFreeSlotIndex(actor.setRow, MAX_SET_SLOTS, action.slotIndex);
    const energyCost = def
      ? getActionCardCost(prev, action.playerId, def, action.targetIds, action.chosenCost)
      : null;
    const targetIds = filterBoardTargets(prev, action.targetIds);
    return {
      actorId: action.playerId,
      actionType: 'PLAY_ACTION_CARD',
      cardId: action.cardId,
      slotIndex,
      setInstanceId: action.setInstanceId,
      energyCost,
      ...(targetIds.length > 0 ? { targetIds } : {}),
    };
  }

  if (action.type === 'ACTIVATE_REACTION') {
    const actor = prev.players[action.playerId];
    const setCard = actor.setRow.find((s) => s.instanceId === action.instanceId);
    if (!setCard) return undefined;
    const def = getCardById(setCard.cardId);
    const slotIndex =
      setCard.slotIndex ?? pickFreeSlotIndex(actor.setRow, MAX_SET_SLOTS);
    const targetIds = filterBoardTargets(prev, action.targetIds);
    return {
      actorId: action.playerId,
      actionType: 'ACTIVATE_REACTION',
      cardId: setCard.cardId,
      slotIndex,
      setInstanceId: setCard.instanceId,
      energyCost: def?.cost ?? 0,
      ...(targetIds.length > 0 ? { targetIds } : {}),
    };
  }

  if (action.type === 'ACTIVATE_ABILITY') {
    const actor = prev.players[action.playerId];
    const nextActor = next.players[action.playerId];
    const srcChar = actor.board.find((c) => c.instanceId === action.instanceId);
    const abilityEff = srcChar
      ? getActiveEffects(prev, srcChar).find((e) => e.id === action.abilityId)
      : undefined;
    const nextSrc = nextActor.board.find((c) => c.instanceId === action.instanceId);
    const shouldTapFirst = Boolean(
      srcChar &&
        !srcChar.tapped &&
        (abilityEff?.trigger === 'TAP' || nextSrc?.tapped)
    );
    const targetIds = filterBoardTargets(prev, action.targetIds);
    if (!shouldTapFirst && targetIds.length === 0) return undefined;
    return {
      actorId: action.playerId,
      actionType: 'ACTIVATE_ABILITY',
      sourceInstanceId: action.instanceId,
      shouldTapFirst,
      ...(targetIds.length > 0 ? { targetIds } : {}),
    };
  }

  if (action.type === 'RESOLVE_INTERACTION') {
    const targetIds = filterBoardTargets(prev, action.selectedIds);
    if (targetIds.length === 0) return undefined;
    return {
      actorId: action.playerId,
      actionType: 'RESOLVE_INTERACTION',
      targetIds,
    };
  }

  return undefined;
}
