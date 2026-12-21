import { useCallback, useEffect, useRef, useState } from 'react';
import Peer, { DataConnection } from 'peerjs';
import { validateDeck } from '@/src/engine/deckValidation';
import {
  HAND_LIMIT_THRESHOLD,
  applyAction,
  createGameState,
  hasAnyLegalBlocker,
} from '@/src/engine/reducer';
import { sanitizeGameStateForPlayer } from '@/src/engine/sanitize';
import { CardId, Deck, GameAction, GameState, PlayerId } from '@/src/engine/types';
import {
  CardCosmeticsSnapshot,
  CpuSpeedPreset,
  DEFAULT_TURN_TIMER_SECONDS,
  EMPTY_CARD_COSMETICS,
  getPhaseStepDelayMs,
  sanitizeCardCosmeticsSnapshot,
  sanitizeTurnTimerSeconds,
} from '@/src/utils/preferencesStorage';
import {
  CoreForgeReplay,
  ReplayMatchSetup,
  ReplayRecordedAction,
  buildReplayFromSession,
} from '@/src/utils/replayStorage';

export { DEFAULT_TURN_TIMER_SECONDS };

export type PeerRole = 'host' | 'guest' | null;

export type PeerLobbyStatus =
  | 'idle'
  | 'creating'
  | 'waiting_for_guest'
  | 'connecting'
  | 'connected_lobby'
  | 'in_match'
  | 'disconnected'
  | 'error';

export interface PeerLobbyInfo {
  playerName: string;
  deckName: string;
  leaderId: CardId | null;
}

export interface PeerChoosingSignal {
  playerId: PlayerId;
  kind: 'tap' | 'snap' | 'play';
  cardId?: CardId;
  sourceInstanceId?: string;
  hiddenIdentity?: boolean;
}

type PeerMessage =
  | {
      type: 'HELLO';
      playerName: string;
      deck: Deck;
      cosmetics?: CardCosmeticsSnapshot;
    }
  | {
      type: 'LOBBY_INFO';
      hostName: string;
      hostDeckName: string;
      hostLeaderId: CardId | null;
      hostCosmetics?: CardCosmeticsSnapshot;
      turnTimerSeconds: number | null;
    }
  | { type: 'COSMETICS_SYNC'; cosmetics: CardCosmeticsSnapshot }
  | { type: 'CHOOSING_STATE'; choosing: PeerChoosingSignal | null }
  | { type: 'MATCH_STATE'; state: GameState }
  | { type: 'MATCH_REPLAY'; replay: CoreForgeReplay }
  | { type: 'TIMER_SYNC'; remainingSeconds: number | null; turnTimerSeconds: number | null }
  | { type: 'ACTION'; action: GameAction }
  | { type: 'REMATCH_REQUEST' }
  | { type: 'PLAYER_LEFT' }
  | { type: 'ERROR'; message: string };

const PEER_PREFIX = 'core-forge-room-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

export function normalizeRoomCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

const ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export function usePeerMatch(
  defaultTurnTimerEnabled = true,
  defaultTurnTimerSeconds = DEFAULT_TURN_TIMER_SECONDS,
  cpuSpeed: CpuSpeedPreset = 'normal',
  localCosmetics: CardCosmeticsSnapshot = EMPTY_CARD_COSMETICS
) {
  const safeDefaultSeconds = sanitizeTurnTimerSeconds(defaultTurnTimerSeconds);
  const [role, setRole] = useState<PeerRole>(null);
  const [status, setStatus] = useState<PeerLobbyStatus>('idle');
  const [roomCode, setRoomCode] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [opponentInfo, setOpponentInfo] = useState<PeerLobbyInfo | null>(null);
  const [opponentCosmetics, setOpponentCosmetics] =
    useState<CardCosmeticsSnapshot>(EMPTY_CARD_COSMETICS);
  const [localDeckInfo, setLocalDeckInfo] = useState<{
    id: string;
    name: string;
    leaderId: CardId | null;
  } | null>(null);
  const [rematchRequestedByGuest, setRematchRequestedByGuest] = useState(false);
  const [opponentLeft, setOpponentLeft] = useState(false);
  const [opponentChoosing, setOpponentChoosing] = useState<PeerChoosingSignal | null>(null);

  // Room-level turn timer setting (controlled by Host, synced to Guest)
  const [roomTurnTimerSeconds, setRoomTurnTimerSeconds] = useState<number | null>(() =>
    defaultTurnTimerEnabled ? safeDefaultSeconds : null
  );
  const [remainingTurnSeconds, setRemainingTurnSeconds] = useState<number | null>(null);

  // Authoritative state for Host, sanitized mirror state for Guest
  const [matchState, setMatchState] = useState<GameState | null>(null);
  const [completedReplay, setCompletedReplay] = useState<CoreForgeReplay | null>(null);

  const peerRef = useRef<Peer | null>(null);
  const connRef = useRef<DataConnection | null>(null);
  const hostStateRef = useRef<GameState | null>(null);
  const matchStateRef = useRef<GameState | null>(null);
  const roleRef = useRef<PeerRole>(null);
  const statusRef = useRef<PeerLobbyStatus>('idle');
  const leavingIntentionallyRef = useRef<boolean>(false);
  const hostNameRef = useRef<string>('Host');
  const hostDeckRef = useRef<Deck | null>(null);
  const guestDeckRef = useRef<Deck | null>(null);
  const guestNameRef = useRef<string>('Guest');
  const lastFirstChoiceRef = useRef<'player1' | 'player2' | 'random'>('player1');
  const roomTurnTimerRef = useRef<number | null>(
    defaultTurnTimerEnabled ? safeDefaultSeconds : null
  );
  const hostRemainingSecondsRef = useRef<number | null>(null);
  const lastTurnKeyRef = useRef<string>('');
  const hostReplaySetupRef = useRef<ReplayMatchSetup | null>(null);
  const hostReplayActionsRef = useRef<ReplayRecordedAction[]>([]);
  const hostMatchStartedAtRef = useRef<number>(0);
  const hostMatchIdRef = useRef<string>('');
  const hostReplaySentRef = useRef<boolean>(false);
  const localCosmeticsRef = useRef<CardCosmeticsSnapshot>(localCosmetics);
  const hostCosmeticsRef = useRef<CardCosmeticsSnapshot>(EMPTY_CARD_COSMETICS);
  const guestCosmeticsRef = useRef<CardCosmeticsSnapshot>(EMPTY_CARD_COSMETICS);

  roleRef.current = role;
  statusRef.current = status;
  matchStateRef.current = matchState;
  localCosmeticsRef.current = localCosmetics;

  // Keep idle pre-room default timer in sync when user edits Preferences
  useEffect(() => {
    if (status === 'idle' && !role) {
      const nextDefault = defaultTurnTimerEnabled ? safeDefaultSeconds : null;
      roomTurnTimerRef.current = nextDefault;
      setRoomTurnTimerSeconds(nextDefault);
    }
  }, [defaultTurnTimerEnabled, safeDefaultSeconds, status, role]);

  const cleanupPeer = useCallback(() => {
    try {
      connRef.current?.close();
    } catch {
      // ignore
    }
    try {
      peerRef.current?.destroy();
    } catch {
      // ignore
    }
    connRef.current = null;
    peerRef.current = null;
    hostStateRef.current = null;
    guestDeckRef.current = null;
    hostRemainingSecondsRef.current = null;
    lastTurnKeyRef.current = '';
    hostReplaySetupRef.current = null;
    hostReplayActionsRef.current = [];
    hostReplaySentRef.current = false;
    hostCosmeticsRef.current = EMPTY_CARD_COSMETICS;
    guestCosmeticsRef.current = EMPTY_CARD_COSMETICS;
    setOpponentChoosing(null);
  }, []);

  useEffect(() => {
    return () => {
      cleanupPeer();
    };
  }, [cleanupPeer]);

  const sendToPeer = useCallback((msg: PeerMessage) => {
    const conn = connRef.current;
    if (conn && conn.open) {
      conn.send(msg);
    }
  }, []);

  // Re-sync local cosmetics to peer if user edits alt-art/foils while in lobby or match
  useEffect(() => {
    const sanitized = sanitizeCardCosmeticsSnapshot(localCosmetics);
    if (role === 'host') {
      hostCosmeticsRef.current = sanitized;
    } else if (role === 'guest') {
      guestCosmeticsRef.current = sanitized;
    }
    if (status === 'connected_lobby' || status === 'in_match') {
      sendToPeer({
        type: 'COSMETICS_SYNC',
        cosmetics: sanitized,
      });
    }
  }, [localCosmetics, role, status, sendToPeer]);

  const syncTimerToBoth = useCallback(
    (remaining: number | null, limit: number | null) => {
      hostRemainingSecondsRef.current = remaining;
      setRemainingTurnSeconds(remaining);
      sendToPeer({
        type: 'TIMER_SYNC',
        remainingSeconds: remaining,
        turnTimerSeconds: limit,
      });
    },
    [sendToPeer]
  );

  const finalizeHostReplayIfNeeded = useCallback(
    (finalState: GameState) => {
      if (
        !finalState.winnerId ||
        hostReplaySentRef.current ||
        !hostReplaySetupRef.current
      ) {
        return;
      }
      hostReplaySentRef.current = true;
      const durationSeconds = Math.max(
        1,
        Math.round((Date.now() - (hostMatchStartedAtRef.current || Date.now())) / 1000)
      );
      const replay = buildReplayFromSession({
        id: hostMatchIdRef.current || `match_${Date.now()}`,
        mode: 'online',
        viewerPerspective: 'player1',
        setup: hostReplaySetupRef.current,
        actions: [...hostReplayActionsRef.current],
        finalState,
        durationSeconds,
      });
      setCompletedReplay(replay);
      sendToPeer({
        type: 'MATCH_REPLAY',
        replay: {
          ...replay,
          viewerPerspective: 'player2',
        },
      });
    },
    [sendToPeer]
  );

  const applyAndRecordHostAction = useCallback(
    (curr: GameState, action: GameAction): GameState => {
      const next = applyAction(curr, action);
      if (next !== curr && hostReplaySetupRef.current) {
        hostReplayActionsRef.current.push({
          action,
          elapsedMs: Math.max(0, Date.now() - (hostMatchStartedAtRef.current || Date.now())),
        });
      }
      return next;
    },
    []
  );

  const syncHostStateToBoth = useCallback(
    (nextState: GameState) => {
      hostStateRef.current = nextState;
      matchStateRef.current = nextState;
      setMatchState(nextState);
      sendToPeer({
        type: 'MATCH_STATE',
        state: sanitizeGameStateForPlayer(nextState, 'player2'),
      });
      if (nextState.winnerId) {
        setOpponentChoosing(null);
        finalizeHostReplayIfNeeded(nextState);
      }
    },
    [finalizeHostReplayIfNeeded, sendToPeer]
  );

  const awardForfeitToLocal = useCallback(
    (reason: string) => {
      const curr =
        roleRef.current === 'host'
          ? hostStateRef.current ?? matchStateRef.current
          : matchStateRef.current;
      if (!curr || curr.winnerId) {
        setOpponentLeft(true);
        return;
      }
      const opponentPlayerId: PlayerId = roleRef.current === 'guest' ? 'player1' : 'player2';
      const forfeitAction: GameAction = {
        type: 'FORFEIT',
        playerId: opponentPlayerId,
        reason,
      };
      const forfeited =
        roleRef.current === 'host'
          ? applyAndRecordHostAction(curr, forfeitAction)
          : applyAction(curr, forfeitAction);
      if (roleRef.current === 'host') {
        hostStateRef.current = forfeited;
        finalizeHostReplayIfNeeded(forfeited);
      }
      matchStateRef.current = forfeited;
      setMatchState(forfeited);
      setOpponentLeft(true);
      setRemainingTurnSeconds(null);
      hostRemainingSecondsRef.current = null;
    },
    [applyAndRecordHostAction, finalizeHostReplayIfNeeded]
  );

  // Notify peer if the browser tab is closed/refreshed mid-match
  useEffect(() => {
    if (status !== 'in_match' || !matchState || matchState.winnerId) return;
    const handleBeforeUnload = () => {
      const conn = connRef.current;
      if (!conn || !conn.open) return;
      try {
        if (roleRef.current === 'host' && hostStateRef.current && !hostStateRef.current.winnerId) {
          const forfeited = applyAction(hostStateRef.current, {
            type: 'FORFEIT',
            playerId: 'player1',
            reason: 'left the room',
          });
          conn.send({
            type: 'MATCH_STATE',
            state: sanitizeGameStateForPlayer(forfeited, 'player2'),
          } satisfies PeerMessage);
        }
        conn.send({ type: 'PLAYER_LEFT' } satisfies PeerMessage);
      } catch {
        // ignore during unload
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [status, matchState]);

  // Update room timer preference before/during lobby (Host only)
  const setHostTurnTimer = useCallback(
    (seconds: number | null) => {
      const normalized = seconds && seconds > 0 ? Math.round(seconds) : null;
      roomTurnTimerRef.current = normalized;
      setRoomTurnTimerSeconds(normalized);

      if (role === 'host') {
        if (status === 'in_match' && hostStateRef.current && !hostStateRef.current.winnerId) {
          const updated = applyAndRecordHostAction(hostStateRef.current, {
            type: 'SET_TURN_TIMER',
            playerId: 'player1',
            turnTimerSeconds: normalized,
          });
          syncHostStateToBoth(updated);
          syncTimerToBoth(normalized, normalized);
        } else if (status === 'connected_lobby') {
          sendToPeer({
            type: 'LOBBY_INFO',
            hostName: hostNameRef.current,
            hostDeckName: hostDeckRef.current?.name ?? 'Host Deck',
            hostLeaderId: hostDeckRef.current?.leaderId ?? null,
            hostCosmetics: hostCosmeticsRef.current,
            turnTimerSeconds: normalized,
          });
        }
      }
    },
    [role, status, sendToPeer, syncHostStateToBoth, syncTimerToBoth]
  );

  // Host automatically steps SETUP, DRAW, non-discard END, and un-blockable BLOCK phases (same cadence as vs CPU)
  useEffect(() => {
    if (role !== 'host' || status !== 'in_match' || !matchState || matchState.winnerId) {
      return;
    }
    if (matchState.pendingInteraction || matchState.responseWindow) return;

    const activePlayer = matchState.players[matchState.activePlayerId];
    const shouldAutoEnd =
      matchState.phase === 'END' && activePlayer.hand.length <= HAND_LIMIT_THRESHOLD;
    const defenderId: PlayerId = matchState.activePlayerId === 'player1' ? 'player2' : 'player1';
    const shouldAutoSkipBlock =
      matchState.phase === 'COMBAT_DECLARE_BLOCKERS' &&
      !hasAnyLegalBlocker(matchState, defenderId);

    if (
      matchState.phase === 'SETUP' ||
      matchState.phase === 'DRAW' ||
      shouldAutoEnd ||
      shouldAutoSkipBlock
    ) {
      const stepDelay = getPhaseStepDelayMs(cpuSpeed);
      const t = window.setTimeout(() => {
        const curr = hostStateRef.current;
        if (!curr || curr.winnerId || curr.pendingInteraction || curr.responseWindow) return;
        const currActive = curr.players[curr.activePlayerId];
        const currAutoEnd = curr.phase === 'END' && currActive.hand.length <= HAND_LIMIT_THRESHOLD;
        const currDefenderId: PlayerId = curr.activePlayerId === 'player1' ? 'player2' : 'player1';
        const currAutoSkipBlock =
          curr.phase === 'COMBAT_DECLARE_BLOCKERS' &&
          !hasAnyLegalBlocker(curr, currDefenderId);

        if (currAutoSkipBlock) {
          const next = applyAndRecordHostAction(curr, {
            type: 'CONFIRM_BLOCKERS',
            playerId: currDefenderId,
          });
          syncHostStateToBoth(next);
        } else if (curr.phase === 'SETUP' || curr.phase === 'DRAW' || currAutoEnd) {
          const next = applyAndRecordHostAction(curr, {
            type: 'ADVANCE_PHASE',
            playerId: curr.activePlayerId,
          });
          syncHostStateToBoth(next);
        }
      }, stepDelay);
      return () => window.clearTimeout(t);
    }
  }, [role, status, matchState, cpuSpeed, applyAndRecordHostAction, syncHostStateToBoth]);

  // Host-authoritative 1:30 turn timer reset on new turn
  const activeTurnKey = matchState
    ? `${matchState.turnNumber}_${matchState.activePlayerId}_${matchState.turnTimerSeconds ?? 'off'}`
    : '';

  useEffect(() => {
    if (role !== 'host' || status !== 'in_match' || !matchState || matchState.winnerId) {
      if (role === 'host' && (!matchState || matchState.winnerId)) {
        setRemainingTurnSeconds(null);
        hostRemainingSecondsRef.current = null;
      }
      return;
    }
    const limit = matchState.turnTimerSeconds ?? null;
    if (!limit) {
      syncTimerToBoth(null, null);
      lastTurnKeyRef.current = activeTurnKey;
      return;
    }
    if (lastTurnKeyRef.current !== activeTurnKey) {
      lastTurnKeyRef.current = activeTurnKey;
      syncTimerToBoth(limit, limit);
    }
  }, [role, status, matchState, activeTurnKey, syncTimerToBoth]);

  // Host-authoritative 1-second tick interval
  useEffect(() => {
    if (
      role !== 'host' ||
      status !== 'in_match' ||
      !matchState ||
      matchState.winnerId ||
      !matchState.turnTimerSeconds
    ) {
      return;
    }
    const interval = window.setInterval(() => {
      const curr = hostStateRef.current;
      if (!curr || curr.winnerId || !curr.turnTimerSeconds) return;
      // Don't drain clock during automatic Setup/Draw/End transition
      const currAutoEnd =
        curr.phase === 'END' &&
        curr.players[curr.activePlayerId].hand.length <= HAND_LIMIT_THRESHOLD;
      if (
        (curr.phase === 'SETUP' || curr.phase === 'DRAW' || currAutoEnd) &&
        !curr.pendingInteraction &&
        !curr.responseWindow
      ) {
        return;
      }

      const currentRemaining =
        hostRemainingSecondsRef.current ?? curr.turnTimerSeconds;
      const nextRemaining = Math.max(0, currentRemaining - 1);

      if (nextRemaining <= 0) {
        const timedOut = applyAndRecordHostAction(curr, {
          type: 'TIMEOUT_TURN',
          playerId: curr.activePlayerId,
        });
        syncHostStateToBoth(timedOut);
        const nextLimit = timedOut.turnTimerSeconds ?? null;
        lastTurnKeyRef.current = `${timedOut.turnNumber}_${timedOut.activePlayerId}_${nextLimit ?? 'off'}`;
        syncTimerToBoth(timedOut.winnerId ? null : nextLimit, nextLimit);
      } else {
        syncTimerToBoth(nextRemaining, curr.turnTimerSeconds);
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [
    role,
    status,
    matchState?.winnerId,
    matchState?.turnTimerSeconds,
    applyAndRecordHostAction,
    syncHostStateToBoth,
    syncTimerToBoth,
  ]);

  const attachConnectionHandlers = useCallback(
    (conn: DataConnection, currentRole: 'host' | 'guest', localName: string, localDeck: Deck) => {
      connRef.current = conn;

      conn.on('open', () => {
        setError(null);
        if (currentRole === 'guest') {
          const guestCosmetics = sanitizeCardCosmeticsSnapshot(localCosmeticsRef.current);
          guestCosmeticsRef.current = guestCosmetics;
          conn.send({
            type: 'HELLO',
            playerName: localName,
            deck: localDeck,
            cosmetics: guestCosmetics,
          } satisfies PeerMessage);
        }
      });

      conn.on('data', (raw: unknown) => {
        if (!raw || typeof raw !== 'object') return;
        const msg = raw as PeerMessage;

        if (currentRole === 'host') {
          if (msg.type === 'HELLO') {
            const check = validateDeck(msg.deck);
            if (!check.isValid) {
              conn.send({
                type: 'ERROR',
                message: 'Your selected deck is not a legal 30-card Core deck.',
              } satisfies PeerMessage);
              return;
            }
            guestDeckRef.current = msg.deck;
            guestNameRef.current = msg.playerName.trim() || 'Guest';
            const nextGuestCosmetics = sanitizeCardCosmeticsSnapshot(msg.cosmetics);
            guestCosmeticsRef.current = nextGuestCosmetics;
            hostCosmeticsRef.current = sanitizeCardCosmeticsSnapshot(localCosmeticsRef.current);
            setOpponentCosmetics(nextGuestCosmetics);
            setOpponentInfo({
              playerName: guestNameRef.current,
              deckName: msg.deck.name,
              leaderId: msg.deck.leaderId,
            });
            setStatus('connected_lobby');
            conn.send({
              type: 'LOBBY_INFO',
              hostName: hostNameRef.current,
              hostDeckName: hostDeckRef.current?.name ?? 'Host Deck',
              hostLeaderId: hostDeckRef.current?.leaderId ?? null,
              hostCosmetics: hostCosmeticsRef.current,
              turnTimerSeconds: roomTurnTimerRef.current,
            } satisfies PeerMessage);
          } else if (msg.type === 'COSMETICS_SYNC') {
            const nextGuestCosmetics = sanitizeCardCosmeticsSnapshot(msg.cosmetics);
            guestCosmeticsRef.current = nextGuestCosmetics;
            setOpponentCosmetics(nextGuestCosmetics);
          } else if (msg.type === 'CHOOSING_STATE') {
            if (msg.choosing && msg.choosing.playerId !== 'player2') return;
            setOpponentChoosing(
              msg.choosing?.hiddenIdentity
                ? { playerId: 'player2', kind: 'play', hiddenIdentity: true }
                : msg.choosing
            );
          } else if (msg.type === 'ACTION') {
            const curr = hostStateRef.current;
            if (!curr) return;
            // Host-authoritative guard: Guest may ONLY issue actions as player2
            // and cannot toggle host room timer or force timeout
            if (msg.action.playerId !== 'player2') return;
            if (msg.action.type === 'SET_TURN_TIMER' || msg.action.type === 'TIMEOUT_TURN') return;
            const next = applyAndRecordHostAction(curr, msg.action);
            if (next !== curr) {
              setOpponentChoosing(null);
              syncHostStateToBoth(next);
            }
          } else if (msg.type === 'REMATCH_REQUEST') {
            setRematchRequestedByGuest(true);
          } else if (msg.type === 'PLAYER_LEFT') {
            if (statusRef.current === 'in_match') {
              awardForfeitToLocal('left the room');
            }
          }
        } else {
          // Guest handles messages from Host
          if (msg.type === 'LOBBY_INFO') {
            const nextHostCosmetics = sanitizeCardCosmeticsSnapshot(msg.hostCosmetics);
            hostCosmeticsRef.current = nextHostCosmetics;
            setOpponentCosmetics(nextHostCosmetics);
            setOpponentInfo({
              playerName: msg.hostName,
              deckName: msg.hostDeckName,
              leaderId: msg.hostLeaderId,
            });
            setRoomTurnTimerSeconds(msg.turnTimerSeconds);
            roomTurnTimerRef.current = msg.turnTimerSeconds;
            setStatus('connected_lobby');
          } else if (msg.type === 'COSMETICS_SYNC') {
            const nextHostCosmetics = sanitizeCardCosmeticsSnapshot(msg.cosmetics);
            hostCosmeticsRef.current = nextHostCosmetics;
            setOpponentCosmetics(nextHostCosmetics);
          } else if (msg.type === 'CHOOSING_STATE') {
            if (msg.choosing && msg.choosing.playerId !== 'player1') return;
            setOpponentChoosing(
              msg.choosing?.hiddenIdentity
                ? { playerId: 'player1', kind: 'play', hiddenIdentity: true }
                : msg.choosing
            );
          } else if (msg.type === 'MATCH_STATE') {
            setStatus('in_match');
            matchStateRef.current = msg.state;
            setMatchState(msg.state);
            setRoomTurnTimerSeconds(msg.state.turnTimerSeconds ?? null);
            setRematchRequestedByGuest(false);
            if (!msg.state.winnerId) {
              setCompletedReplay(null);
              setOpponentLeft(false);
            } else {
              setOpponentChoosing(null);
              if (msg.state.lastEvent?.summary?.toLowerCase().includes('forfeit')) {
                setOpponentLeft(true);
              }
            }
          } else if (msg.type === 'MATCH_REPLAY') {
            setCompletedReplay(msg.replay);
          } else if (msg.type === 'TIMER_SYNC') {
            setRemainingTurnSeconds(msg.remainingSeconds);
            setRoomTurnTimerSeconds(msg.turnTimerSeconds);
          } else if (msg.type === 'PLAYER_LEFT') {
            if (statusRef.current === 'in_match') {
              awardForfeitToLocal('left the room');
            }
          } else if (msg.type === 'ERROR') {
            setError(msg.message);
            setStatus('error');
          }
        }
      });

      conn.on('close', () => {
        connRef.current = null;
        if (leavingIntentionallyRef.current) return;
        if (statusRef.current === 'in_match') {
          awardForfeitToLocal('disconnected from the room');
          return;
        }
        setStatus((prev) => (prev === 'idle' ? 'idle' : 'disconnected'));
      });

      conn.on('error', () => {
        if (leavingIntentionallyRef.current) return;
        if (statusRef.current === 'in_match') {
          awardForfeitToLocal('disconnected from the room');
          return;
        }
        setError('Peer-to-peer connection encountered a network error.');
        setStatus('error');
      });
    },
    [applyAndRecordHostAction, syncHostStateToBoth, awardForfeitToLocal]
  );

  const createRoom = useCallback(
    (hostName: string, hostDeck: Deck, initialTimerSeconds?: number | null) => {
      const check = validateDeck(hostDeck);
      if (!check.isValid) {
        setError('Please select a legal 30-card deck before hosting.');
        return;
      }

      cleanupPeer();
      const code = generateRoomCode();
      const cleanName = hostName.trim() || 'Host';
      hostNameRef.current = cleanName;
      hostDeckRef.current = hostDeck;

      if (initialTimerSeconds !== undefined) {
        roomTurnTimerRef.current = initialTimerSeconds;
        setRoomTurnTimerSeconds(initialTimerSeconds);
      }

      setLocalDeckInfo({
        id: hostDeck.id,
        name: hostDeck.name,
        leaderId: hostDeck.leaderId,
      });
      hostCosmeticsRef.current = sanitizeCardCosmeticsSnapshot(localCosmeticsRef.current);
      guestCosmeticsRef.current = EMPTY_CARD_COSMETICS;
      setOpponentCosmetics(EMPTY_CARD_COSMETICS);
      leavingIntentionallyRef.current = false;
      setRole('host');
      setRoomCode(code);
      setStatus('creating');
      setError(null);
      setOpponentInfo(null);
      setMatchState(null);
      setRemainingTurnSeconds(null);
      setRematchRequestedByGuest(false);
      setOpponentLeft(false);

      const peer = new Peer(`${PEER_PREFIX}${code}`, { config: ICE_CONFIG });
      peerRef.current = peer;

      peer.on('open', () => {
        setStatus('waiting_for_guest');
      });

      peer.on('connection', (conn) => {
        if (connRef.current && connRef.current.open) {
          conn.close();
          return;
        }
        attachConnectionHandlers(conn, 'host', cleanName, hostDeck);
      });

      peer.on('error', (err) => {
        setError(err?.message || 'Unable to create online room.');
        setStatus('error');
      });
    },
    [attachConnectionHandlers, cleanupPeer]
  );

  const joinRoom = useCallback(
    (rawCode: string, guestName: string, guestDeck: Deck) => {
      const check = validateDeck(guestDeck);
      if (!check.isValid) {
        setError('Please select a legal 30-card deck before joining.');
        return;
      }
      const code = normalizeRoomCode(rawCode);
      if (code.length < 4) {
        setError('Enter the room code shared by the host.');
        return;
      }

      cleanupPeer();
      const cleanName = guestName.trim() || 'Guest';
      setLocalDeckInfo({
        id: guestDeck.id,
        name: guestDeck.name,
        leaderId: guestDeck.leaderId,
      });
      guestCosmeticsRef.current = sanitizeCardCosmeticsSnapshot(localCosmeticsRef.current);
      hostCosmeticsRef.current = EMPTY_CARD_COSMETICS;
      setOpponentCosmetics(EMPTY_CARD_COSMETICS);
      leavingIntentionallyRef.current = false;
      setRole('guest');
      setRoomCode(code);
      setStatus('connecting');
      setError(null);
      setOpponentInfo(null);
      setMatchState(null);
      setRemainingTurnSeconds(null);
      setRematchRequestedByGuest(false);
      setOpponentLeft(false);

      const peer = new Peer({ config: ICE_CONFIG });
      peerRef.current = peer;

      peer.on('open', () => {
        const conn = peer.connect(`${PEER_PREFIX}${code}`, { reliable: true });
        attachConnectionHandlers(conn, 'guest', cleanName, guestDeck);
      });

      peer.on('error', (err) => {
        setError(
          err?.message?.includes('Could not connect to peer')
            ? `Room ${code} was not found or is no longer open.`
            : err?.message || 'Unable to connect to room.'
        );
        setStatus('error');
      });
    },
    [attachConnectionHandlers, cleanupPeer]
  );

  const startOnlineMatch = useCallback(
    (
      firstChoice: 'player1' | 'player2' | 'random' = lastFirstChoiceRef.current,
      timerSecondsOverride?: number | null
    ) => {
      if (role !== 'host' || !hostDeckRef.current || !guestDeckRef.current) return;
      lastFirstChoiceRef.current = firstChoice;
      const timerSeconds =
        timerSecondsOverride !== undefined ? timerSecondsOverride : roomTurnTimerRef.current;
      roomTurnTimerRef.current = timerSeconds;
      setRoomTurnTimerSeconds(timerSeconds);

      const startingPlayerId: PlayerId =
        firstChoice === 'random' ? (Math.random() < 0.5 ? 'player1' : 'player2') : firstChoice;
      const seed = Date.now() & 0x7fffffff;

      const p1Cosmetics = sanitizeCardCosmeticsSnapshot(localCosmeticsRef.current);
      hostCosmeticsRef.current = p1Cosmetics;
      const p2Cosmetics = sanitizeCardCosmeticsSnapshot(guestCosmeticsRef.current);

      const setup: ReplayMatchSetup = {
        player1Deck: hostDeckRef.current,
        player2Deck: guestDeckRef.current,
        player1Name: hostNameRef.current,
        player2Name: guestNameRef.current,
        startingPlayerId,
        seed,
        turnTimerSeconds: timerSeconds,
        playerCosmetics: {
          player1: p1Cosmetics,
          player2: p2Cosmetics,
        },
      };
      hostReplaySetupRef.current = setup;
      hostReplayActionsRef.current = [];
      hostMatchStartedAtRef.current = Date.now();
      hostMatchIdRef.current = `match_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      hostReplaySentRef.current = false;
      setCompletedReplay(null);

      const initial = createGameState(setup.player1Deck, setup.player2Deck, {
        player1Name: setup.player1Name,
        player2Name: setup.player2Name,
        startingPlayerId: setup.startingPlayerId,
        seed: setup.seed,
        turnTimerSeconds: setup.turnTimerSeconds,
      });

      lastTurnKeyRef.current = `${initial.turnNumber}_${initial.activePlayerId}_${timerSeconds ?? 'off'}`;
      setStatus('in_match');
      setRematchRequestedByGuest(false);
      setOpponentLeft(false);
      syncHostStateToBoth(initial);
      syncTimerToBoth(timerSeconds, timerSeconds);
    },
    [role, syncHostStateToBoth, syncTimerToBoth]
  );

  const dispatchAction = useCallback(
    (action: GameAction) => {
      if (role === 'host') {
        const curr = hostStateRef.current;
        if (!curr || action.playerId !== 'player1') return;
        const next = applyAndRecordHostAction(curr, action);
        if (next !== curr) {
          syncHostStateToBoth(next);
        }
      } else if (role === 'guest') {
        if (action.playerId !== 'player2') return;
        sendToPeer({ type: 'ACTION', action });
      }
    },
    [applyAndRecordHostAction, role, sendToPeer, syncHostStateToBoth]
  );

  const sendChoosingState = useCallback(
    (choosing: PeerChoosingSignal | null) => {
      if (statusRef.current !== 'in_match') return;
      if (choosing) {
        const expectedId: PlayerId = roleRef.current === 'guest' ? 'player2' : 'player1';
        if (choosing.playerId !== expectedId) return;
      }
      sendToPeer({ type: 'CHOOSING_STATE', choosing });
    },
    [sendToPeer]
  );

  const requestRematch = useCallback(() => {
    if (opponentLeft) return;
    if (role === 'host') {
      startOnlineMatch(lastFirstChoiceRef.current);
    } else if (role === 'guest') {
      sendToPeer({ type: 'REMATCH_REQUEST' });
    }
  }, [opponentLeft, role, sendToPeer, startOnlineMatch]);

  const leaveRoom = useCallback(() => {
    const conn = connRef.current;
    const peer = peerRef.current;
    const inActiveUnfinishedMatch =
      statusRef.current === 'in_match' &&
      Boolean(matchStateRef.current) &&
      !matchStateRef.current?.winnerId;

    leavingIntentionallyRef.current = true;

    if (inActiveUnfinishedMatch && conn && conn.open) {
      try {
        if (roleRef.current === 'host' && hostStateRef.current && !hostStateRef.current.winnerId) {
          const forfeited = applyAction(hostStateRef.current, {
            type: 'FORFEIT',
            playerId: 'player1',
            reason: 'left the room',
          });
          conn.send({
            type: 'MATCH_STATE',
            state: sanitizeGameStateForPlayer(forfeited, 'player2'),
          } satisfies PeerMessage);
        }
        conn.send({ type: 'PLAYER_LEFT' } satisfies PeerMessage);
      } catch {
        // ignore send errors on disconnect
      }

      // Detach refs immediately and allow WebRTC buffer 80ms to flush before tearing down
      connRef.current = null;
      peerRef.current = null;
      hostStateRef.current = null;
      matchStateRef.current = null;
      guestDeckRef.current = null;
      hostRemainingSecondsRef.current = null;
      hostCosmeticsRef.current = EMPTY_CARD_COSMETICS;
      guestCosmeticsRef.current = EMPTY_CARD_COSMETICS;
      lastTurnKeyRef.current = '';
      window.setTimeout(() => {
        try {
          conn.close();
        } catch {
          // ignore
        }
        try {
          peer?.destroy();
        } catch {
          // ignore
        }
      }, 80);
    } else {
      cleanupPeer();
    }

    setRole(null);
    setStatus('idle');
    setRoomCode('');
    setError(null);
    setOpponentInfo(null);
    setOpponentCosmetics(EMPTY_CARD_COSMETICS);
    setLocalDeckInfo(null);
    setMatchState(null);
    setRemainingTurnSeconds(null);
    setRematchRequestedByGuest(false);
    setOpponentLeft(false);
    setOpponentChoosing(null);
    setCompletedReplay(null);
  }, [cleanupPeer]);

  return {
    role,
    viewerId: (role === 'guest' ? 'player2' : 'player1') as PlayerId,
    status,
    roomCode,
    error,
    opponentInfo,
    opponentCosmetics,
    localDeckInfo,
    matchState,
    completedReplay,
    rematchRequestedByGuest,
    opponentLeft,
    opponentChoosing,
    roomTurnTimerSeconds,
    remainingTurnSeconds,
    setHostTurnTimer,
    createRoom,
    joinRoom,
    startOnlineMatch,
    dispatchAction,
    sendChoosingState,
    requestRematch,
    leaveRoom,
  };
}
