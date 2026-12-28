import { getCardById } from '@/src/data/cardCatalog';
import { CustomMatchRules, sanitizeCustomRules } from '@/src/engine/customRules';
import { applyAction, createGameState } from '@/src/engine/reducer';
import {
  CardId,
  Deck,
  GameAction,
  GameState,
  PlayerId,
  TurnPhase,
} from '@/src/engine/types';
import {
  CardCosmeticsSnapshot,
  sanitizeCardCosmeticsSnapshot,
} from '@/src/utils/preferencesStorage';
import { buildDetailedStepBreakdown } from '@/src/utils/matchLogExport';

export const REPLAY_FORMAT = 'core-forge-replay' as const;
export const REPLAY_VERSION = 1 as const;
const REPLAY_STORAGE_KEY = 'core_forge_replays_v1';
const MAX_SAVED_REPLAYS = 25;

export interface ReplayMatchSetup {
  player1Deck: Deck;
  player2Deck: Deck;
  player1Name: string;
  player2Name: string;
  startingPlayerId: PlayerId;
  seed: number;
  turnTimerSeconds: number | null;
  customRules?: CustomMatchRules;
  playerCosmetics?: Record<PlayerId, CardCosmeticsSnapshot>;
}

export interface ReplayRecordedAction {
  action: GameAction;
  elapsedMs: number;
}

export interface ReplaySummary {
  winnerId: PlayerId | null;
  turns: number;
  durationSeconds: number;
  player1DeckName: string;
  player2DeckName: string;
  player1LeaderId: CardId | null;
  player2LeaderId: CardId | null;
  player1FinalHealth: number;
  player2FinalHealth: number;
}

export interface CoreForgeReplay {
  format: typeof REPLAY_FORMAT;
  version: typeof REPLAY_VERSION;
  id: string;
  recordedAt: string;
  mode: 'cpu' | 'online';
  viewerPerspective: PlayerId;
  setup: ReplayMatchSetup;
  summary: ReplaySummary;
  actions: ReplayRecordedAction[];
}

export interface ReplayStep {
  index: number;
  state: GameState;
  action: GameAction | null;
  elapsedMs: number;
  turnNumber: number;
  phase: TurnPhase;
  phaseLabel?: string;
  summary: string;
  details?: string[];
}

const VALID_ACTION_TYPES = new Set<GameAction['type']>([
  'ADVANCE_PHASE',
  'TIMEOUT_TURN',
  'SET_TURN_TIMER',
  'PLAY_CORE_CHARACTER',
  'PLAY_ACTION_CARD',
  'SET_CARD',
  'ACTIVATE_REACTION',
  'ACTIVATE_ABILITY',
  'DECLARE_ATTACKER',
  'UNDECLARE_ATTACKER',
  'CONFIRM_ATTACKERS',
  'DECLARE_BLOCKER',
  'UNDECLARE_BLOCKER',
  'CONFIRM_BLOCKERS',
  'PASS_PRIORITY',
  'RESOLVE_INTERACTION',
  'DISCARD_FOR_HAND_LIMIT',
  'FORFEIT',
]);

function formatPhaseName(phase: TurnPhase): string {
  switch (phase) {
    case 'SETUP':
      return 'Setup';
    case 'DRAW':
      return 'Draw';
    case 'MAIN':
      return 'Main';
    case 'COMBAT_DECLARE_ATTACKERS':
      return 'Declare Attackers';
    case 'COMBAT_DECLARE_BLOCKERS':
      return 'Declare Blockers';
    case 'COMBAT_DAMAGE':
      return 'Combat Damage';
    case 'END':
      return 'End';
  }
}

export function formatReplayActionSummary(
  prev: GameState,
  next: GameState,
  action: GameAction
): string {
  const { summary } = buildDetailedStepBreakdown(prev, next, action);
  if (summary) return summary;

  const actorName = prev.players[action.playerId]?.name ?? action.playerId;

  if (next.lastEvent && next.lastEvent.id !== prev.lastEvent?.id && next.lastEvent.summary) {
    return next.lastEvent.summary;
  }

  switch (action.type) {
    case 'ADVANCE_PHASE':
      return `${actorName} advanced to ${formatPhaseName(next.phase)} (Turn ${next.turnNumber})`;
    case 'PLAY_CORE_CHARACTER': {
      const card = getCardById(action.cardId);
      return `${actorName} played ${card?.name ?? action.cardId}`;
    }
    case 'PLAY_ACTION_CARD': {
      const card = getCardById(action.cardId);
      return `${actorName} played Action ${card?.name ?? action.cardId}`;
    }
    case 'SET_CARD':
      return `${actorName} set a card face-down`;
    case 'ACTIVATE_REACTION':
      return `${actorName} activated a Reaction card`;
    case 'ACTIVATE_ABILITY':
      return `${actorName} activated an ability`;
    case 'DECLARE_ATTACKER': {
      const ch = prev.players[action.playerId].board.find(
        (c) => c.instanceId === action.attackerInstanceId
      );
      const card = ch ? getCardById(ch.cardId) : undefined;
      return `${actorName} declared attack with ${card?.name ?? 'Character'}`;
    }
    case 'UNDECLARE_ATTACKER': {
      const ch = prev.players[action.playerId].board.find(
        (c) => c.instanceId === action.attackerInstanceId
      );
      const card = ch ? getCardById(ch.cardId) : undefined;
      return `${actorName} cancelled attack with ${card?.name ?? 'Character'}`;
    }
    case 'CONFIRM_ATTACKERS':
      return next.pendingAttack.length > 0
        ? `${actorName} confirmed ${next.pendingAttack.length} attacker${next.pendingAttack.length === 1 ? '' : 's'}`
        : `${actorName} skipped combat`;
    case 'DECLARE_BLOCKER': {
      if (!action.blockerInstanceId) {
        return `${actorName} cleared blocker assignment`;
      }
      const blk = prev.players[action.playerId].board.find(
        (c) => c.instanceId === action.blockerInstanceId
      );
      const blkCard = blk ? getCardById(blk.cardId) : undefined;
      return `${actorName} assigned ${blkCard?.name ?? 'Character'} to block`;
    }
    case 'UNDECLARE_BLOCKER': {
      const blk = prev.players[action.playerId].board.find(
        (c) => c.instanceId === action.blockerInstanceId
      );
      const blkCard = blk ? getCardById(blk.cardId) : undefined;
      return `${actorName} removed ${blkCard?.name ?? 'a blocker'} from blocking`;
    }
    case 'CONFIRM_BLOCKERS':
      return `${actorName} confirmed blockers`;
    case 'PASS_PRIORITY':
      return next.responseWindow
        ? `${actorName} passed priority`
        : `${actorName} passed — chain resolved`;
    case 'RESOLVE_INTERACTION':
      return `${actorName} resolved ${prev.pendingInteraction?.title ?? 'effect choice'}`;
    case 'DISCARD_FOR_HAND_LIMIT':
      return `${actorName} discarded ${action.cardIds.length} card${action.cardIds.length === 1 ? '' : 's'} for hand limit`;
    case 'TIMEOUT_TURN':
      return `${actorName}'s turn timer expired`;
    case 'SET_TURN_TIMER':
      return action.turnTimerSeconds
        ? `${actorName} set turn timer to ${action.turnTimerSeconds}s`
        : `${actorName} disabled turn timer`;
    case 'FORFEIT':
      return `${actorName} forfeited${action.reason ? ` (${action.reason})` : ''}`;
  }
}

export function buildReplayTimeline(replay: CoreForgeReplay): ReplayStep[] {
  const initialState = createGameState(replay.setup.player1Deck, replay.setup.player2Deck, {
    player1Name: replay.setup.player1Name,
    player2Name: replay.setup.player2Name,
    startingPlayerId: replay.setup.startingPlayerId,
    seed: replay.setup.seed,
    turnTimerSeconds: replay.setup.turnTimerSeconds,
    ...(replay.setup.customRules ? { customRules: replay.setup.customRules } : {}),
  });

  const steps: ReplayStep[] = [
    {
      index: 0,
      state: initialState,
      action: null,
      elapsedMs: 0,
      turnNumber: initialState.turnNumber,
      phase: initialState.phase,
      summary: `Match started · ${replay.setup.player1Name} vs ${replay.setup.player2Name}`,
    },
  ];

  let curr = initialState;
  for (const recorded of replay.actions) {
    const next = applyAction(curr, recorded.action);
    if (next === curr) continue;
    const { summary, details, phaseLabel } = buildDetailedStepBreakdown(curr, next, recorded.action);
    steps.push({
      index: steps.length,
      state: next,
      action: recorded.action,
      elapsedMs: recorded.elapsedMs,
      turnNumber: next.turnNumber,
      phase: next.phase,
      phaseLabel,
      summary,
      details,
    });
    curr = next;
  }

  return steps;
}

export function buildReplayFromSession(params: {
  id: string;
  mode: 'cpu' | 'online';
  viewerPerspective: PlayerId;
  setup: ReplayMatchSetup;
  actions: ReplayRecordedAction[];
  finalState: GameState;
  durationSeconds: number;
}): CoreForgeReplay {
  const { id, mode, viewerPerspective, setup, actions, finalState, durationSeconds } = params;
  return {
    format: REPLAY_FORMAT,
    version: REPLAY_VERSION,
    id,
    recordedAt: new Date().toISOString(),
    mode,
    viewerPerspective,
    setup,
    summary: {
      winnerId: finalState.winnerId,
      turns: finalState.turnNumber,
      durationSeconds: Math.max(1, Math.round(durationSeconds)),
      player1DeckName: setup.player1Deck.name,
      player2DeckName: setup.player2Deck.name,
      player1LeaderId: finalState.players.player1.leaderId ?? setup.player1Deck.leaderId ?? null,
      player2LeaderId: finalState.players.player2.leaderId ?? setup.player2Deck.leaderId ?? null,
      player1FinalHealth: finalState.players.player1.coreHealth,
      player2FinalHealth: finalState.players.player2.coreHealth,
    },
    actions,
  };
}

export function serializeReplayJson(replay: CoreForgeReplay): string {
  return JSON.stringify(replay, null, 2);
}

export function downloadReplayFile(replay: CoreForgeReplay): void {
  const json = serializeReplayJson(replay);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const p1 = (replay.setup.player1Name || 'p1').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const p2 = (replay.setup.player2Name || 'p2').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const dateStamp = replay.recordedAt.slice(0, 10) || 'match';
  link.href = url;
  link.download = `coreforge-replay-${p1}-vs-${p2}-${dateStamp}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function isValidDeckShape(raw: unknown): raw is Deck {
  if (!raw || typeof raw !== 'object') return false;
  const d = raw as Record<string, unknown>;
  if (typeof d.name !== 'string' || !Array.isArray(d.entries)) return false;
  return d.entries.every((e) => {
    if (!e || typeof e !== 'object') return false;
    const item = e as Record<string, unknown>;
    return (
      typeof item.cardId === 'string' &&
      typeof item.quantity === 'number' &&
      Number.isFinite(item.quantity) &&
      item.quantity > 0
    );
  });
}

function sanitizeReplayDeck(d: Deck, fallbackId: string): Deck {
  return {
    id: typeof d.id === 'string' && d.id ? d.id : fallbackId,
    name: d.name || 'Deck',
    leaderId: typeof d.leaderId === 'string' ? d.leaderId : null,
    entries: d.entries.map((e) => ({
      cardId: e.cardId,
      quantity: Math.floor(e.quantity),
    })),
    updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : new Date().toISOString(),
  };
}

export function parseAndValidateReplay(
  rawText: string
): { ok: true; replay: CoreForgeReplay } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText.trim());
  } catch {
    return { ok: false, error: 'Invalid JSON syntax. Please select a valid Core Forge replay file.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Replay payload must be a JSON object.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.format !== REPLAY_FORMAT) {
    return {
      ok: false,
      error: `Unrecognized replay format. Expected "${REPLAY_FORMAT}".`,
    };
  }
  if (typeof obj.version !== 'number' || obj.version > REPLAY_VERSION) {
    return {
      ok: false,
      error: `Unsupported replay version (${String(obj.version)}).`,
    };
  }

  if (!obj.setup || typeof obj.setup !== 'object') {
    return { ok: false, error: 'Replay file is missing match setup data.' };
  }
  const setup = obj.setup as Record<string, unknown>;
  if (!isValidDeckShape(setup.player1Deck) || !isValidDeckShape(setup.player2Deck)) {
    return { ok: false, error: 'Replay file has invalid player deck data.' };
  }
  if (setup.startingPlayerId !== 'player1' && setup.startingPlayerId !== 'player2') {
    return { ok: false, error: 'Replay file has an invalid starting player.' };
  }
  if (typeof setup.seed !== 'number' || !Number.isFinite(setup.seed)) {
    return { ok: false, error: 'Replay file is missing a valid RNG seed.' };
  }

  if (!Array.isArray(obj.actions)) {
    return { ok: false, error: 'Replay file is missing its action timeline.' };
  }

  const sanitizedActions: ReplayRecordedAction[] = [];
  for (let i = 0; i < obj.actions.length; i++) {
    const item = obj.actions[i];
    if (!item || typeof item !== 'object') {
      return { ok: false, error: `Invalid action entry at index ${i}.` };
    }
    const rec = item as Record<string, unknown>;
    const act = rec.action as Record<string, unknown> | undefined;
    if (
      !act ||
      typeof act !== 'object' ||
      typeof act.type !== 'string' ||
      !VALID_ACTION_TYPES.has(act.type as GameAction['type']) ||
      (act.playerId !== 'player1' && act.playerId !== 'player2')
    ) {
      return { ok: false, error: `Unsupported or corrupted game action at step ${i}.` };
    }
    sanitizedActions.push({
      action: act as unknown as GameAction,
      elapsedMs:
        typeof rec.elapsedMs === 'number' && Number.isFinite(rec.elapsedMs) && rec.elapsedMs >= 0
          ? Math.round(rec.elapsedMs)
          : 0,
    });
  }

  const normalizedReplay: CoreForgeReplay = {
    format: REPLAY_FORMAT,
    version: REPLAY_VERSION,
    id:
      typeof obj.id === 'string' && obj.id
        ? obj.id
        : `replay_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    recordedAt: typeof obj.recordedAt === 'string' ? obj.recordedAt : new Date().toISOString(),
    mode: obj.mode === 'online' ? 'online' : 'cpu',
    viewerPerspective: obj.viewerPerspective === 'player2' ? 'player2' : 'player1',
    setup: {
      player1Deck: sanitizeReplayDeck(setup.player1Deck, 'replay_p1'),
      player2Deck: sanitizeReplayDeck(setup.player2Deck, 'replay_p2'),
      player1Name: typeof setup.player1Name === 'string' ? setup.player1Name : 'Player 1',
      player2Name: typeof setup.player2Name === 'string' ? setup.player2Name : 'Player 2',
      startingPlayerId: setup.startingPlayerId,
      seed: setup.seed >>> 0,
      turnTimerSeconds:
        typeof setup.turnTimerSeconds === 'number' && setup.turnTimerSeconds > 0
          ? Math.round(setup.turnTimerSeconds)
          : null,
      ...(setup.customRules && typeof setup.customRules === 'object'
        ? { customRules: sanitizeCustomRules(setup.customRules) }
        : {}),
      playerCosmetics:
        setup.playerCosmetics && typeof setup.playerCosmetics === 'object'
          ? {
              player1: sanitizeCardCosmeticsSnapshot(
                (setup.playerCosmetics as Record<string, unknown>).player1
              ),
              player2: sanitizeCardCosmeticsSnapshot(
                (setup.playerCosmetics as Record<string, unknown>).player2
              ),
            }
          : undefined,
    },
    summary: {
      winnerId:
        obj.summary && typeof obj.summary === 'object'
          ? ((obj.summary as Record<string, unknown>).winnerId === 'player1' ||
            (obj.summary as Record<string, unknown>).winnerId === 'player2'
              ? ((obj.summary as Record<string, unknown>).winnerId as PlayerId)
              : null)
          : null,
      turns:
        obj.summary && typeof (obj.summary as Record<string, unknown>).turns === 'number'
          ? Math.max(1, Math.floor((obj.summary as Record<string, unknown>).turns as number))
          : 1,
      durationSeconds:
        obj.summary &&
        typeof (obj.summary as Record<string, unknown>).durationSeconds === 'number'
          ? Math.max(
              1,
              Math.floor((obj.summary as Record<string, unknown>).durationSeconds as number)
            )
          : 1,
      player1DeckName:
        obj.summary &&
        typeof (obj.summary as Record<string, unknown>).player1DeckName === 'string'
          ? ((obj.summary as Record<string, unknown>).player1DeckName as string)
          : setup.player1Deck.name,
      player2DeckName:
        obj.summary &&
        typeof (obj.summary as Record<string, unknown>).player2DeckName === 'string'
          ? ((obj.summary as Record<string, unknown>).player2DeckName as string)
          : setup.player2Deck.name,
      player1LeaderId:
        obj.summary &&
        typeof (obj.summary as Record<string, unknown>).player1LeaderId === 'string'
          ? ((obj.summary as Record<string, unknown>).player1LeaderId as string)
          : setup.player1Deck.leaderId ?? null,
      player2LeaderId:
        obj.summary &&
        typeof (obj.summary as Record<string, unknown>).player2LeaderId === 'string'
          ? ((obj.summary as Record<string, unknown>).player2LeaderId as string)
          : setup.player2Deck.leaderId ?? null,
      player1FinalHealth:
        obj.summary &&
        typeof (obj.summary as Record<string, unknown>).player1FinalHealth === 'number'
          ? Math.max(
              0,
              Math.floor((obj.summary as Record<string, unknown>).player1FinalHealth as number)
            )
          : 20,
      player2FinalHealth:
        obj.summary &&
        typeof (obj.summary as Record<string, unknown>).player2FinalHealth === 'number'
          ? Math.max(
              0,
              Math.floor((obj.summary as Record<string, unknown>).player2FinalHealth as number)
            )
          : 20,
    },
    actions: sanitizedActions,
  };

  try {
    const timeline = buildReplayTimeline(normalizedReplay);
    const lastState = timeline[timeline.length - 1]?.state;
    if (lastState) {
      normalizedReplay.summary = {
        ...normalizedReplay.summary,
        winnerId: lastState.winnerId ?? normalizedReplay.summary.winnerId,
        turns: lastState.turnNumber,
        player1FinalHealth: lastState.players.player1.coreHealth,
        player2FinalHealth: lastState.players.player2.coreHealth,
      };
    }
  } catch {
    return { ok: false, error: 'Failed to reconstruct replay timeline from file.' };
  }

  return { ok: true, replay: normalizedReplay };
}

export function loadSavedReplays(): CoreForgeReplay[] {
  try {
    const raw = window.localStorage.getItem(REPLAY_STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(
        (item): item is CoreForgeReplay =>
          Boolean(
            item &&
              typeof item === 'object' &&
              item.format === REPLAY_FORMAT &&
              typeof item.id === 'string' &&
              item.setup &&
              Array.isArray(item.actions)
          )
      )
      .slice(0, MAX_SAVED_REPLAYS);
  } catch {
    return [];
  }
}

function persistReplayList(list: CoreForgeReplay[]): void {
  const capped = list.slice(0, MAX_SAVED_REPLAYS);
  try {
    window.localStorage.setItem(REPLAY_STORAGE_KEY, JSON.stringify(capped));
  } catch {
    // Trim older replays if storage quota is tight
    for (let limit = Math.min(capped.length - 1, 10); limit >= 1; limit -= 2) {
      try {
        window.localStorage.setItem(
          REPLAY_STORAGE_KEY,
          JSON.stringify(capped.slice(0, limit))
        );
        return;
      } catch {
        // continue trimming
      }
    }
  }
}

export function saveMatchReplay(
  existing: CoreForgeReplay[],
  replay: CoreForgeReplay
): CoreForgeReplay[] {
  const filtered = existing.filter((r) => r.id !== replay.id);
  const next = [replay, ...filtered].slice(0, MAX_SAVED_REPLAYS);
  persistReplayList(next);
  return next;
}

export function deleteSavedReplay(
  existing: CoreForgeReplay[],
  replayId: string
): CoreForgeReplay[] {
  const next = existing.filter((r) => r.id !== replayId);
  persistReplayList(next);
  return next;
}

export function clearAllSavedReplays(): CoreForgeReplay[] {
  persistReplayList([]);
  return [];
}
