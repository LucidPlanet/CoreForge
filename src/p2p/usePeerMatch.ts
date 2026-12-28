import { useCallback, useEffect, useRef, useState } from 'react';
import Peer, { DataConnection } from 'peerjs';
import { validateDeck } from '@/src/engine/deckValidation';
import {
  CustomMatchRules,
  isHandWithinLimit,
  sanitizeCustomRules,
} from '@/src/engine/customRules';
import {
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
  MAX_HOST_ID_RETRIES,
  MAX_SIGNALING_RECONNECT_ATTEMPTS,
  PEER_CLOUD_HOST,
  PEER_CLOUD_PATH,
  PEER_CLOUD_PORT,
  PEER_CONNECT_TIMEOUT_MS,
  PEER_HELLO_RETRY_MS,
  PEER_ICE_DISCONNECT_GRACE_MS,
  PEER_SIGNALING_TIMEOUT_MS,
  PeerErrorCode,
  decodePeerEnvelope,
  encodePeerEnvelope,
  extractIceCandidateLabel,
  fetchPeerIceConfigWithMeta,
  formatIceDiagnosticSummary,
  formatPeerError,
  isFatalPeerErrorWhileConnected,
  isNonFatalWebRtcError,
} from '@/src/p2p/peerProtocol';
import {
  PeerActionHint,
  PeerMatchStatePacket,
  buildPeerActionHint,
} from '@/src/p2p/actionPresentation';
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
      customRules?: CustomMatchRules | null;
    }
  | { type: 'COSMETICS_SYNC'; cosmetics: CardCosmeticsSnapshot }
  | { type: 'CHOOSING_STATE'; choosing: PeerChoosingSignal | null }
  | {
      type: 'MATCH_STATE';
      state: GameState;
      seq?: number;
      actionHint?: PeerActionHint;
    }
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

function sendRawPeerMessage(conn: DataConnection, msg: PeerMessage): boolean {
  if (!conn.open) return false;
  try {
    conn.send(encodePeerEnvelope(msg));
    return true;
  } catch {
    return false;
  }
}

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
  const [errorCode, setErrorCode] = useState<PeerErrorCode | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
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
  const [roomCustomRules, setRoomCustomRules] = useState<CustomMatchRules | null>(null);

  // Authoritative state for Host, sanitized mirror state for Guest
  const [matchState, setMatchState] = useState<GameState | null>(null);
  const [matchStatePacket, setMatchStatePacket] = useState<PeerMatchStatePacket | null>(null);
  const [completedReplay, setCompletedReplay] = useState<CoreForgeReplay | null>(null);

  const peerRef = useRef<Peer | null>(null);
  const connRef = useRef<DataConnection | null>(null);
  const hostStateRef = useRef<GameState | null>(null);
  const matchStateRef = useRef<GameState | null>(null);
  const stateSeqRef = useRef<number>(0);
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
  const roomCustomRulesRef = useRef<CustomMatchRules | null>(null);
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
  const signalingTimeoutRef = useRef<number | null>(null);
  const connectTimeoutRef = useRef<number | null>(null);
  const helloRetryIntervalRef = useRef<number | null>(null);
  const iceDisconnectTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptsRef = useRef<number>(0);
  const hostIdRetriesRef = useRef<number>(0);
  const lobbyConfirmedRef = useRef<boolean>(false);
  const dataChannelOpenedRef = useRef<boolean>(false);
  const sessionAttemptRef = useRef<number>(0);
  const hasTurnRef = useRef<boolean>(false);
  const turnStatusRef = useRef<string>('init');
  const localCandidateTypesRef = useRef<Set<string>>(new Set());
  const remoteCandidateTypesRef = useRef<Set<string>>(new Set());
  const lastWebRtcErrorRef = useRef<string | null>(null);
  const iceFailRecordedRef = useRef<boolean>(false);

  roleRef.current = role;
  statusRef.current = status;
  matchStateRef.current = matchState;
  localCosmeticsRef.current = localCosmetics;

  const clearTimer = (ref: React.MutableRefObject<number | null>) => {
    if (ref.current !== null) {
      window.clearTimeout(ref.current);
      ref.current = null;
    }
  };

  const clearAllTimers = useCallback(() => {
    clearTimer(signalingTimeoutRef);
    clearTimer(connectTimeoutRef);
    clearTimer(iceDisconnectTimerRef);
    clearTimer(reconnectTimerRef);
    if (helloRetryIntervalRef.current !== null) {
      window.clearInterval(helloRetryIntervalRef.current);
      helloRetryIntervalRef.current = null;
    }
  }, []);

  // Keep idle pre-room default timer in sync when user edits Preferences
  useEffect(() => {
    if (status === 'idle' && !role) {
      const nextDefault = defaultTurnTimerEnabled ? safeDefaultSeconds : null;
      roomTurnTimerRef.current = nextDefault;
      setRoomTurnTimerSeconds(nextDefault);
    }
  }, [defaultTurnTimerEnabled, safeDefaultSeconds, status, role]);

  const cleanupPeer = useCallback(() => {
    sessionAttemptRef.current += 1;
    clearAllTimers();
    reconnectAttemptsRef.current = 0;
    lobbyConfirmedRef.current = false;
    dataChannelOpenedRef.current = false;
    const prevConn = connRef.current;
    const prevPeer = peerRef.current;
    connRef.current = null;
    peerRef.current = null;
    try {
      prevConn?.close();
    } catch {
      // ignore
    }
    try {
      prevPeer?.destroy();
    } catch {
      // ignore
    }
    hostStateRef.current = null;
    guestDeckRef.current = null;
    hostRemainingSecondsRef.current = null;
    lastTurnKeyRef.current = '';
    hostReplaySetupRef.current = null;
    hostReplayActionsRef.current = [];
    hostReplaySentRef.current = false;
    hostCosmeticsRef.current = EMPTY_CARD_COSMETICS;
    guestCosmeticsRef.current = EMPTY_CARD_COSMETICS;
    localCandidateTypesRef.current = new Set();
    remoteCandidateTypesRef.current = new Set();
    lastWebRtcErrorRef.current = null;
    iceFailRecordedRef.current = false;
    setOpponentChoosing(null);
  }, [clearAllTimers]);

  useEffect(() => {
    return () => {
      cleanupPeer();
    };
  }, [cleanupPeer]);

  // Recover signaling socket quickly when returning from background (mobile / installed PWA)
  // or when the device comes back online.
  useEffect(() => {
    const attemptSignalingRecovery = () => {
      if (leavingIntentionallyRef.current) return;
      const peer = peerRef.current;
      if (!peer || peer.destroyed || !peer.disconnected) return;
      const currentStatus = statusRef.current;
      if (
        currentStatus === 'idle' ||
        currentStatus === 'error' ||
        currentStatus === 'disconnected'
      ) {
        return;
      }
      reconnectAttemptsRef.current = 0;
      clearTimer(reconnectTimerRef);
      try {
        peer.reconnect();
      } catch {
        // ignore reconnect errors when peer is mid-transition
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        attemptSignalingRecovery();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', attemptSignalingRecovery);
    window.addEventListener('pageshow', attemptSignalingRecovery);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', attemptSignalingRecovery);
      window.removeEventListener('pageshow', attemptSignalingRecovery);
    };
  }, []);

  const sendToPeer = useCallback((msg: PeerMessage): boolean => {
    const conn = connRef.current;
    if (!conn || !conn.open) return false;
    return sendRawPeerMessage(conn, msg);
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
    (nextState: GameState, actionHint?: PeerActionHint) => {
      stateSeqRef.current += 1;
      const seq = stateSeqRef.current;
      hostStateRef.current = nextState;
      matchStateRef.current = nextState;
      setMatchState(nextState);
      setMatchStatePacket({ seq, state: nextState, actionHint });
      sendToPeer({
        type: 'MATCH_STATE',
        state: sanitizeGameStateForPlayer(nextState, 'player2'),
        seq,
        ...(actionHint ? { actionHint } : {}),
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
      stateSeqRef.current += 1;
      const seq = stateSeqRef.current;
      matchStateRef.current = forfeited;
      setMatchState(forfeited);
      setMatchStatePacket({ seq, state: forfeited });
      setOpponentLeft(true);
      setRemainingTurnSeconds(null);
      hostRemainingSecondsRef.current = null;
    },
    [applyAndRecordHostAction, finalizeHostReplayIfNeeded]
  );

  // Notify peer only once the user actually leaves/unloads the page (pagehide).
  // Do NOT send FORFEIT/PLAYER_LEFT on beforeunload (the user may cancel the confirmation
  // dialog) or when event.persisted is true (page frozen into BFCache / suspended on mobile).
  const isInActiveUnfinishedMatch =
    status === 'in_match' && Boolean(matchState && !matchState.winnerId);
  useEffect(() => {
    if (!isInActiveUnfinishedMatch) return;
    let leaveNotified = false;
    const handlePageHide = (event: PageTransitionEvent) => {
      if (event.persisted || leaveNotified) return;
      const conn = connRef.current;
      if (!conn || !conn.open) return;
      leaveNotified = true;
      try {
        if (roleRef.current === 'host' && hostStateRef.current && !hostStateRef.current.winnerId) {
          const forfeited = applyAction(hostStateRef.current, {
            type: 'FORFEIT',
            playerId: 'player1',
            reason: 'left the room',
          });
          sendRawPeerMessage(conn, {
            type: 'MATCH_STATE',
            state: sanitizeGameStateForPlayer(forfeited, 'player2'),
          });
        }
        sendRawPeerMessage(conn, { type: 'PLAYER_LEFT' });
      } catch {
        // ignore during unload
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [isInActiveUnfinishedMatch]);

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
            customRules: roomCustomRulesRef.current,
          });
        }
      }
    },
    [role, status, sendToPeer, syncHostStateToBoth, syncTimerToBoth]
  );

  // Update room custom rules before/during lobby (Host only, synced live to Guest)
  const setHostCustomRules = useCallback(
    (rules: CustomMatchRules | null) => {
      const normalized = rules ? sanitizeCustomRules(rules) : null;
      roomCustomRulesRef.current = normalized;
      setRoomCustomRules(normalized);

      if (role === 'host' && status === 'connected_lobby') {
        sendToPeer({
          type: 'LOBBY_INFO',
          hostName: hostNameRef.current,
          hostDeckName: hostDeckRef.current?.name ?? 'Host Deck',
          hostLeaderId: hostDeckRef.current?.leaderId ?? null,
          hostCosmetics: hostCosmeticsRef.current,
          turnTimerSeconds: roomTurnTimerRef.current,
          customRules: normalized,
        });
      }
    },
    [role, status, sendToPeer]
  );

  // Host automatically steps SETUP, DRAW, non-discard END, and un-blockable BLOCK phases (same cadence as vs CPU)
  useEffect(() => {
    if (role !== 'host' || status !== 'in_match' || !matchState || matchState.winnerId) {
      return;
    }
    if (matchState.pendingInteraction || matchState.responseWindow) return;

    const activePlayer = matchState.players[matchState.activePlayerId];
    const shouldAutoEnd =
      matchState.phase === 'END' && isHandWithinLimit(activePlayer.hand.length, matchState);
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
        const currAutoEnd = curr.phase === 'END' && isHandWithinLimit(currActive.hand.length, curr);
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
        isHandWithinLimit(curr.players[curr.activePlayerId].hand.length, curr);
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

  const scheduleSignalingReconnect = useCallback((peer: Peer) => {
    if (leavingIntentionallyRef.current || peerRef.current !== peer || peer.destroyed) {
      return;
    }
    if (reconnectAttemptsRef.current >= MAX_SIGNALING_RECONNECT_ATTEMPTS) {
      if (!connRef.current?.open && statusRef.current !== 'in_match') {
        const formatted = formatPeerError(
          { type: 'network' },
          roleRef.current === 'guest' ? 'guest' : 'host',
          undefined,
          'P2P-SIG-REC'
        );
        setErrorCode(formatted.code);
        setError(formatted.message);
        setStatus('error');
      }
      return;
    }
    const attempt = reconnectAttemptsRef.current;
    reconnectAttemptsRef.current = attempt + 1;
    const delayMs = Math.min(8_000, 1_000 * Math.pow(2, attempt));
    clearTimer(reconnectTimerRef);
    reconnectTimerRef.current = window.setTimeout(() => {
      reconnectTimerRef.current = null;
      if (leavingIntentionallyRef.current || peerRef.current !== peer || peer.destroyed) return;
      if (!peer.disconnected) return;
      try {
        peer.reconnect();
      } catch {
        // ignore if peer changed state
      }
    }, delayMs);
  }, []);

  const attachConnectionHandlers = useCallback(
    (conn: DataConnection, currentRole: 'host' | 'guest', localName: string, localDeck: Deck) => {
      const previousConn = connRef.current;
      connRef.current = conn;
      lobbyConfirmedRef.current = false;
      dataChannelOpenedRef.current = false;
      localCandidateTypesRef.current = new Set();
      remoteCandidateTypesRef.current = new Set();
      lastWebRtcErrorRef.current = null;
      iceFailRecordedRef.current = false;
      clearTimer(iceDisconnectTimerRef);
      if (helloRetryIntervalRef.current !== null) {
        window.clearInterval(helloRetryIntervalRef.current);
        helloRetryIntervalRef.current = null;
      }
      if (previousConn && previousConn !== conn) {
        try {
          previousConn.close();
        } catch {
          // ignore stale connection cleanup errors
        }
      }

      const buildIceDetail = (reasonOverride?: string): string => {
        const pc = conn.peerConnection;
        return formatIceDiagnosticSummary({
          role: currentRole,
          hasTurn: hasTurnRef.current,
          turnStatus: turnStatusRef.current,
          iceState: pc?.iceConnectionState,
          connState: pc?.connectionState,
          localCandidates: localCandidateTypesRef.current,
          remoteCandidates: remoteCandidateTypesRef.current,
          reason: reasonOverride ?? lastWebRtcErrorRef.current ?? undefined,
        });
      };

      const sendHello = () => {
        if (connRef.current !== conn || !conn.open || lobbyConfirmedRef.current) return;
        const guestCosmetics = sanitizeCardCosmeticsSnapshot(localCosmeticsRef.current);
        guestCosmeticsRef.current = guestCosmetics;
        sendRawPeerMessage(conn, {
          type: 'HELLO',
          playerName: localName,
          deck: localDeck,
          cosmetics: guestCosmetics,
        });
      };

      const failConnection = (message: string, code: PeerErrorCode, detail?: string | null) => {
        if (connRef.current !== conn || leavingIntentionallyRef.current) return;
        const resolvedDetail =
          detail !== undefined
            ? detail
            : code === 'P2P-ICE-FAIL' || code === 'P2P-ICE-DROP' || code === 'P2P-DC-ERR'
              ? buildIceDetail()
              : null;
        clearTimer(connectTimeoutRef);
        clearTimer(iceDisconnectTimerRef);
        if (helloRetryIntervalRef.current !== null) {
          window.clearInterval(helloRetryIntervalRef.current);
          helloRetryIntervalRef.current = null;
        }
        if (statusRef.current === 'in_match') {
          awardForfeitToLocal('disconnected from the room');
          return;
        }
        if (code === 'P2P-ICE-FAIL') {
          iceFailRecordedRef.current = true;
        }
        try {
          conn.close();
        } catch {
          // ignore
        }
        connRef.current = null;
        setErrorCode(code);
        setError(message);
        setErrorDetail(resolvedDetail);
        setStatus('error');
      };

      const installIceCandidateGuard = () => {
        const pc = conn.peerConnection as
          | (RTCPeerConnection & { __cfCandidateGuardInstalled?: boolean })
          | undefined;
        if (!pc || pc.__cfCandidateGuardInstalled) return;
        pc.__cfCandidateGuardInstalled = true;

        const origAddIceCandidate = pc.addIceCandidate.bind(pc);
        const origSetRemoteDescription = pc.setRemoteDescription.bind(pc);
        const pendingCandidates: (RTCIceCandidateInit | null | undefined)[] = [];
        let flushing = false;

        const applyCandidateSafely = async (
          candidate: RTCIceCandidateInit | null | undefined
        ): Promise<void> => {
          if (pc.signalingState === 'closed' || connRef.current !== conn) return;
          if (!candidate || (typeof candidate.candidate === 'string' && candidate.candidate === '')) {
            return;
          }
          const label = extractIceCandidateLabel(candidate.candidate);
          if (label) {
            remoteCandidateTypesRef.current.add(label);
          }
          try {
            await origAddIceCandidate(candidate);
          } catch (err) {
            // Single unreachable/IPv6/mDNS/stale candidates must never abort the whole P2P room.
            const msg = err instanceof Error ? err.message : String(err);
            lastWebRtcErrorRef.current = msg.slice(0, 48);
          }
        };

        const isPcClosed = () => pc.signalingState === 'closed';

        const flushPendingCandidates = async (): Promise<void> => {
          if (flushing || !pc.remoteDescription || isPcClosed()) return;
          flushing = true;
          try {
            while (pendingCandidates.length > 0 && !isPcClosed()) {
              const next = pendingCandidates.shift();
              await applyCandidateSafely(next);
            }
          } finally {
            flushing = false;
          }
        };

        pc.setRemoteDescription = (async (description: RTCSessionDescriptionInit) => {
          const result = await origSetRemoteDescription(description);
          void flushPendingCandidates();
          return result;
        }) as RTCPeerConnection['setRemoteDescription'];

        pc.addIceCandidate = (async (candidate?: RTCIceCandidateInit | null) => {
          if (pc.signalingState === 'closed') return;
          if (!candidate || (typeof candidate.candidate === 'string' && candidate.candidate === '')) {
            return;
          }
          const label = extractIceCandidateLabel(candidate.candidate);
          if (label) {
            remoteCandidateTypesRef.current.add(label);
          }
          // On mobile browsers, ICE candidates frequently arrive before setRemoteDescription
          // finishes resolving. Buffer them instead of letting PeerJS emit a fatal 'webrtc' error.
          if (!pc.remoteDescription) {
            if (pendingCandidates.length < 128) {
              pendingCandidates.push(candidate);
            }
            return;
          }
          await applyCandidateSafely(candidate);
        }) as RTCPeerConnection['addIceCandidate'];

        pc.addEventListener('signalingstatechange', () => {
          if (pc.remoteDescription) {
            void flushPendingCandidates();
          }
        });

        // Use addEventListener so PeerJS's own pc.onicecandidate handler stays intact.
        pc.addEventListener('icecandidate', (evt: RTCPeerConnectionIceEvent) => {
          const label = extractIceCandidateLabel(evt.candidate?.candidate);
          if (label) {
            localCandidateTypesRef.current.add(label);
          }
        });
      };

      const attachIceListeners = () => {
        const pc = conn.peerConnection;
        if (!pc) return;
        const handleState = () => {
          if (connRef.current !== conn || leavingIntentionallyRef.current) return;
          const iceState = pc.iceConnectionState;
          const connState = pc.connectionState;
          if (iceState === 'connected' || iceState === 'completed' || connState === 'connected') {
            clearTimer(iceDisconnectTimerRef);
            return;
          }
          if (iceState === 'failed' || connState === 'failed') {
            const formatted = formatPeerError({ type: 'webrtc' }, currentRole, undefined, 'P2P-ICE-FAIL');
            failConnection(formatted.message, formatted.code, buildIceDetail());
            return;
          }
          if (
            (iceState === 'disconnected' || connState === 'disconnected') &&
            iceDisconnectTimerRef.current === null
          ) {
            iceDisconnectTimerRef.current = window.setTimeout(() => {
              iceDisconnectTimerRef.current = null;
              if (connRef.current !== conn || leavingIntentionallyRef.current) return;
              const liveIce = pc.iceConnectionState;
              const liveConn = pc.connectionState;
              if (
                liveIce === 'disconnected' ||
                liveIce === 'failed' ||
                liveConn === 'disconnected' ||
                liveConn === 'failed'
              ) {
                if (statusRef.current === 'in_match') {
                  awardForfeitToLocal('disconnected from the room');
                } else {
                  const formatted = formatPeerError(
                    null,
                    currentRole,
                    undefined,
                    liveIce === 'failed' || liveConn === 'failed' ? 'P2P-ICE-FAIL' : 'P2P-ICE-DROP'
                  );
                  setStatus((prev) => (prev === 'idle' ? 'idle' : 'disconnected'));
                  setErrorCode(formatted.code);
                  setError(formatted.message);
                  setErrorDetail(buildIceDetail());
                }
              }
            }, PEER_ICE_DISCONNECT_GRACE_MS);
          }
        };
        pc.addEventListener('iceconnectionstatechange', handleState);
        pc.addEventListener('connectionstatechange', handleState);
      };

      installIceCandidateGuard();
      attachIceListeners();

      conn.on('open', () => {
        if (connRef.current !== conn || leavingIntentionallyRef.current) return;
        dataChannelOpenedRef.current = true;
        clearTimer(iceDisconnectTimerRef);
        setErrorCode(null);
        setError(null);
        setErrorDetail(null);
        if (currentRole === 'guest') {
          sendHello();
          if (helloRetryIntervalRef.current !== null) {
            window.clearInterval(helloRetryIntervalRef.current);
          }
          helloRetryIntervalRef.current = window.setInterval(() => {
            if (
              connRef.current !== conn ||
              leavingIntentionallyRef.current ||
              lobbyConfirmedRef.current
            ) {
              if (helloRetryIntervalRef.current !== null) {
                window.clearInterval(helloRetryIntervalRef.current);
                helloRetryIntervalRef.current = null;
              }
              return;
            }
            sendHello();
          }, PEER_HELLO_RETRY_MS);
        }
      });

      conn.on('data', (raw: unknown) => {
        if (connRef.current !== conn) return;
        const msg = decodePeerEnvelope<PeerMessage>(raw);
        if (!msg || typeof msg.type !== 'string') return;

        if (currentRole === 'host') {
          if (msg.type === 'HELLO') {
            const check = validateDeck(msg.deck);
            if (!check.isValid) {
              sendRawPeerMessage(conn, {
                type: 'ERROR',
                message: 'Your selected deck is not a legal 30-card Core deck.',
              });
              return;
            }
            guestDeckRef.current = msg.deck;
            guestNameRef.current = (msg.playerName ?? '').trim() || 'Guest';
            const nextGuestCosmetics = sanitizeCardCosmeticsSnapshot(msg.cosmetics);
            guestCosmeticsRef.current = nextGuestCosmetics;
            hostCosmeticsRef.current = sanitizeCardCosmeticsSnapshot(localCosmeticsRef.current);
            setOpponentCosmetics(nextGuestCosmetics);
            setOpponentInfo({
              playerName: guestNameRef.current,
              deckName: msg.deck.name,
              leaderId: msg.deck.leaderId,
            });
            if (statusRef.current !== 'in_match') {
              setStatus('connected_lobby');
            }
            sendRawPeerMessage(conn, {
              type: 'LOBBY_INFO',
              hostName: hostNameRef.current,
              hostDeckName: hostDeckRef.current?.name ?? 'Host Deck',
              hostLeaderId: hostDeckRef.current?.leaderId ?? null,
              hostCosmetics: hostCosmeticsRef.current,
              turnTimerSeconds: roomTurnTimerRef.current,
              customRules: roomCustomRulesRef.current,
            });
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
              const actionHint = buildPeerActionHint(curr, msg.action, next);
              syncHostStateToBoth(next, actionHint);
            }
          } else if (msg.type === 'REMATCH_REQUEST') {
            setRematchRequestedByGuest(true);
          } else if (msg.type === 'PLAYER_LEFT') {
            if (statusRef.current === 'in_match') {
              awardForfeitToLocal('left the room');
            } else {
              guestDeckRef.current = null;
              setOpponentInfo(null);
              setStatus('waiting_for_guest');
            }
          }
        } else {
          // Guest handles messages from Host
          if (msg.type === 'LOBBY_INFO') {
            lobbyConfirmedRef.current = true;
            clearTimer(connectTimeoutRef);
            clearTimer(iceDisconnectTimerRef);
            if (helloRetryIntervalRef.current !== null) {
              window.clearInterval(helloRetryIntervalRef.current);
              helloRetryIntervalRef.current = null;
            }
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
            const syncedRules = msg.customRules ? sanitizeCustomRules(msg.customRules) : null;
            roomCustomRulesRef.current = syncedRules;
            setRoomCustomRules(syncedRules);
            if (statusRef.current !== 'in_match') {
              setStatus('connected_lobby');
            }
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
            lobbyConfirmedRef.current = true;
            clearTimer(connectTimeoutRef);
            clearTimer(iceDisconnectTimerRef);
            setStatus('in_match');
            const nextSeq =
              typeof msg.seq === 'number' && Number.isFinite(msg.seq)
                ? msg.seq
                : stateSeqRef.current + 1;
            stateSeqRef.current = Math.max(stateSeqRef.current, nextSeq);
            matchStateRef.current = msg.state;
            setMatchState(msg.state);
            setMatchStatePacket({
              seq: nextSeq,
              state: msg.state,
              ...(msg.actionHint ? { actionHint: msg.actionHint } : {}),
            });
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
            failConnection(msg.message, 'P2P-HOST-ERR');
          }
        }
      });

      conn.on('close', () => {
        if (connRef.current !== conn) return;
        connRef.current = null;
        clearTimer(connectTimeoutRef);
        clearTimer(iceDisconnectTimerRef);
        if (helloRetryIntervalRef.current !== null) {
          window.clearInterval(helloRetryIntervalRef.current);
          helloRetryIntervalRef.current = null;
        }
        if (leavingIntentionallyRef.current) return;
        if (statusRef.current === 'in_match') {
          awardForfeitToLocal('disconnected from the room');
          return;
        }
        if (currentRole === 'host' && statusRef.current === 'connected_lobby') {
          guestDeckRef.current = null;
          setOpponentInfo(null);
          setStatus('waiting_for_guest');
          return;
        }
        setErrorCode('P2P-CLOSE');
        setStatus((prev) => (prev === 'idle' ? 'idle' : 'disconnected'));
      });

      conn.on('error', (err) => {
        if (connRef.current !== conn || leavingIntentionallyRef.current) return;
        const formatted = formatPeerError(
          err as { type?: string; message?: string },
          currentRole,
          undefined,
          'P2P-DC-ERR'
        );
        failConnection(formatted.message, formatted.code);
      });
    },
    [applyAndRecordHostAction, syncHostStateToBoth, awardForfeitToLocal]
  );

  const openHostPeer = useCallback(
    (cleanName: string, hostDeck: Deck) => {
      const attemptId = ++sessionAttemptRef.current;
      const code = generateRoomCode();
      setRoomCode(code);
      setStatus('creating');

      void (async () => {
        const iceResult = await fetchPeerIceConfigWithMeta();
        if (sessionAttemptRef.current !== attemptId || leavingIntentionallyRef.current) {
          return;
        }
        hasTurnRef.current = iceResult.hasTurn;
        turnStatusRef.current = iceResult.turnStatus;

        const peer = new Peer(`${PEER_PREFIX}${code}`, {
          host: PEER_CLOUD_HOST,
          port: PEER_CLOUD_PORT,
          path: PEER_CLOUD_PATH,
          secure: true,
          config: iceResult.config,
        });
        peerRef.current = peer;

        clearTimer(signalingTimeoutRef);
        signalingTimeoutRef.current = window.setTimeout(() => {
          signalingTimeoutRef.current = null;
          if (peerRef.current !== peer || leavingIntentionallyRef.current) return;
          if (statusRef.current === 'creating') {
            cleanupPeer();
            const formatted = formatPeerError({ type: 'network' }, 'host', code, 'P2P-SIG-TO');
            setErrorCode(formatted.code);
            setError(formatted.message);
            setStatus('error');
          }
        }, PEER_SIGNALING_TIMEOUT_MS);

        peer.on('open', () => {
          if (peerRef.current !== peer || leavingIntentionallyRef.current) return;
          clearTimer(signalingTimeoutRef);
          reconnectAttemptsRef.current = 0;
          if (statusRef.current === 'creating') {
            setStatus('waiting_for_guest');
          }
        });

        peer.on('connection', (conn) => {
          if (peerRef.current !== peer || leavingIntentionallyRef.current) {
            conn.close();
            return;
          }
          if (connRef.current && connRef.current.open) {
            conn.close();
            return;
          }
          attachConnectionHandlers(conn, 'host', cleanName, hostDeck);
        });

        peer.on('disconnected', () => {
          if (peerRef.current !== peer || leavingIntentionallyRef.current) return;
          scheduleSignalingReconnect(peer);
        });

        peer.on('error', (err) => {
          if (peerRef.current !== peer || leavingIntentionallyRef.current) return;
          const peerErr = err as { type?: string; name?: string; message?: string } | undefined;
          const errType = peerErr?.type;

          if (errType === 'unavailable-id' && statusRef.current === 'creating') {
            if (hostIdRetriesRef.current < MAX_HOST_ID_RETRIES) {
              hostIdRetriesRef.current += 1;
              clearTimer(signalingTimeoutRef);
              try {
                peer.destroy();
              } catch {
                // ignore
              }
              peerRef.current = null;
              openHostPeer(cleanName, hostDeck);
              return;
            }
          }

          if (errType === 'webrtc' && isNonFatalWebRtcError(peerErr)) {
            lastWebRtcErrorRef.current = (peerErr?.message ?? peerErr?.name ?? 'candidate-err').slice(0, 48);
            return;
          }

          if (connRef.current?.open && !isFatalPeerErrorWhileConnected(errType, peerErr)) {
            scheduleSignalingReconnect(peer);
            return;
          }

          if (
            iceFailRecordedRef.current &&
            (errType === 'negotiation-failed' || errType === 'webrtc')
          ) {
            return;
          }

          const activePc = connRef.current?.peerConnection;
          const detail =
            errType === 'webrtc' || errType === 'negotiation-failed'
              ? formatIceDiagnosticSummary({
                  role: 'host',
                  hasTurn: hasTurnRef.current,
                  turnStatus: turnStatusRef.current,
                  iceState: activePc?.iceConnectionState,
                  connState: activePc?.connectionState,
                  localCandidates: localCandidateTypesRef.current,
                  remoteCandidates: remoteCandidateTypesRef.current,
                  reason: peerErr?.message ?? lastWebRtcErrorRef.current ?? undefined,
                })
              : null;

          clearTimer(signalingTimeoutRef);
          cleanupPeer();
          const formatted = formatPeerError(peerErr, 'host', code);
          setErrorCode(formatted.code);
          setError(formatted.message);
          setErrorDetail(detail);
          setStatus('error');
        });
      })();
    },
    [attachConnectionHandlers, cleanupPeer, scheduleSignalingReconnect]
  );

  const createRoom = useCallback(
    (
      hostName: string,
      hostDeck: Deck,
      initialTimerSeconds?: number | null,
      initialCustomRules?: CustomMatchRules | null
    ) => {
      const check = validateDeck(hostDeck);
      if (!check.isValid) {
        setErrorCode('P2P-DECK');
        setError('Please select a legal 30-card deck before hosting.');
        return;
      }

      cleanupPeer();
      hostIdRetriesRef.current = 0;
      const cleanName = hostName.trim() || 'Host';
      hostNameRef.current = cleanName;
      hostDeckRef.current = hostDeck;

      if (initialTimerSeconds !== undefined) {
        roomTurnTimerRef.current = initialTimerSeconds;
        setRoomTurnTimerSeconds(initialTimerSeconds);
      }
      if (initialCustomRules !== undefined) {
        const cleanRules = initialCustomRules ? sanitizeCustomRules(initialCustomRules) : null;
        roomCustomRulesRef.current = cleanRules;
        setRoomCustomRules(cleanRules);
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
      setErrorCode(null);
      setError(null);
      setErrorDetail(null);
      setOpponentInfo(null);
      stateSeqRef.current = 0;
      setMatchState(null);
      setMatchStatePacket(null);
      setRemainingTurnSeconds(null);
      setRematchRequestedByGuest(false);
      setOpponentLeft(false);

      openHostPeer(cleanName, hostDeck);
    },
    [cleanupPeer, openHostPeer]
  );

  const joinRoom = useCallback(
    (rawCode: string, guestName: string, guestDeck: Deck) => {
      const check = validateDeck(guestDeck);
      if (!check.isValid) {
        setErrorCode('P2P-DECK');
        setError('Please select a legal 30-card deck before joining.');
        return;
      }
      const code = normalizeRoomCode(rawCode);
      if (code.length < 4) {
        setErrorCode('P2P-CODE');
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
      setErrorCode(null);
      setError(null);
      setErrorDetail(null);
      setOpponentInfo(null);
      stateSeqRef.current = 0;
      setMatchState(null);
      setMatchStatePacket(null);
      setRemainingTurnSeconds(null);
      setRematchRequestedByGuest(false);
      setOpponentLeft(false);

      const attemptId = ++sessionAttemptRef.current;

      void (async () => {
        const iceResult = await fetchPeerIceConfigWithMeta();
        if (sessionAttemptRef.current !== attemptId || leavingIntentionallyRef.current) {
          return;
        }
        hasTurnRef.current = iceResult.hasTurn;
        turnStatusRef.current = iceResult.turnStatus;

        const peer = new Peer({
          host: PEER_CLOUD_HOST,
          port: PEER_CLOUD_PORT,
          path: PEER_CLOUD_PATH,
          secure: true,
          config: iceResult.config,
        });
        peerRef.current = peer;

        clearTimer(signalingTimeoutRef);
        signalingTimeoutRef.current = window.setTimeout(() => {
          signalingTimeoutRef.current = null;
          if (peerRef.current !== peer || leavingIntentionallyRef.current) return;
          if (statusRef.current === 'connecting' && !connRef.current) {
            cleanupPeer();
            const formatted = formatPeerError({ type: 'network' }, 'guest', code, 'P2P-SIG-TO');
            setErrorCode(formatted.code);
            setError(formatted.message);
            setStatus('error');
          }
        }, PEER_SIGNALING_TIMEOUT_MS);

        peer.on('open', () => {
          if (peerRef.current !== peer || leavingIntentionallyRef.current) return;
          clearTimer(signalingTimeoutRef);
          reconnectAttemptsRef.current = 0;

          if (peer.disconnected || peer.destroyed) {
            const formatted = formatPeerError({ type: 'network' }, 'guest', code);
            setErrorCode(formatted.code);
            setError(formatted.message);
            setStatus('error');
            return;
          }

          const conn = peer.connect(`${PEER_PREFIX}${code}`, {
            reliable: true,
            serialization: 'binary',
          });
          if (!conn) {
            const formatted = formatPeerError({ type: 'network' }, 'guest', code);
            setErrorCode(formatted.code);
            setError(formatted.message);
            setStatus('error');
            return;
          }

          attachConnectionHandlers(conn, 'guest', cleanName, guestDeck);

          clearTimer(connectTimeoutRef);
          connectTimeoutRef.current = window.setTimeout(() => {
            connectTimeoutRef.current = null;
            if (peerRef.current !== peer || leavingIntentionallyRef.current) return;
            if (!lobbyConfirmedRef.current && statusRef.current === 'connecting') {
              const timeoutCode: PeerErrorCode = dataChannelOpenedRef.current
                ? 'P2P-HS-TO'
                : 'P2P-CONNECT-TO';
              const activePc = connRef.current?.peerConnection;
              const detail = !dataChannelOpenedRef.current
                ? formatIceDiagnosticSummary({
                    role: 'guest',
                    hasTurn: hasTurnRef.current,
                    turnStatus: turnStatusRef.current,
                    iceState: activePc?.iceConnectionState,
                    connState: activePc?.connectionState,
                    localCandidates: localCandidateTypesRef.current,
                    remoteCandidates: remoteCandidateTypesRef.current,
                    reason: lastWebRtcErrorRef.current ?? undefined,
                  })
                : null;
              cleanupPeer();
              const formatted = formatPeerError(null, 'guest', code, timeoutCode);
              setErrorCode(formatted.code);
              setError(formatted.message);
              setErrorDetail(detail);
              setStatus('error');
            }
          }, PEER_CONNECT_TIMEOUT_MS);
        });

        peer.on('disconnected', () => {
          if (peerRef.current !== peer || leavingIntentionallyRef.current) return;
          scheduleSignalingReconnect(peer);
        });

        peer.on('error', (err) => {
          if (peerRef.current !== peer || leavingIntentionallyRef.current) return;
          const peerErr = err as { type?: string; name?: string; message?: string } | undefined;
          const errType = peerErr?.type;

          if (errType === 'webrtc' && isNonFatalWebRtcError(peerErr)) {
            lastWebRtcErrorRef.current = (peerErr?.message ?? peerErr?.name ?? 'candidate-err').slice(0, 48);
            return;
          }

          if (connRef.current?.open && !isFatalPeerErrorWhileConnected(errType, peerErr)) {
            scheduleSignalingReconnect(peer);
            return;
          }

          if (
            iceFailRecordedRef.current &&
            (errType === 'negotiation-failed' || errType === 'webrtc')
          ) {
            return;
          }

          const activePc = connRef.current?.peerConnection;
          const detail =
            errType === 'webrtc' || errType === 'negotiation-failed'
              ? formatIceDiagnosticSummary({
                  role: 'guest',
                  hasTurn: hasTurnRef.current,
                  turnStatus: turnStatusRef.current,
                  iceState: activePc?.iceConnectionState,
                  connState: activePc?.connectionState,
                  localCandidates: localCandidateTypesRef.current,
                  remoteCandidates: remoteCandidateTypesRef.current,
                  reason: peerErr?.message ?? lastWebRtcErrorRef.current ?? undefined,
                })
              : null;

          clearTimer(signalingTimeoutRef);
          clearTimer(connectTimeoutRef);
          cleanupPeer();
          const formatted = formatPeerError(peerErr, 'guest', code);
          setErrorCode(formatted.code);
          setError(formatted.message);
          setErrorDetail(detail);
          setStatus('error');
        });
      })();
    },
    [attachConnectionHandlers, cleanupPeer, scheduleSignalingReconnect]
  );

  const startOnlineMatch = useCallback(
    (
      firstChoice: 'player1' | 'player2' | 'random' = lastFirstChoiceRef.current,
      timerSecondsOverride?: number | null,
      customRulesOverride?: CustomMatchRules | null
    ) => {
      if (role !== 'host' || !hostDeckRef.current || !guestDeckRef.current) return;
      lastFirstChoiceRef.current = firstChoice;
      const timerSeconds =
        timerSecondsOverride !== undefined ? timerSecondsOverride : roomTurnTimerRef.current;
      roomTurnTimerRef.current = timerSeconds;
      setRoomTurnTimerSeconds(timerSeconds);

      const effectiveCustomRules =
        customRulesOverride !== undefined
          ? customRulesOverride
            ? sanitizeCustomRules(customRulesOverride)
            : null
          : roomCustomRulesRef.current;
      roomCustomRulesRef.current = effectiveCustomRules;
      setRoomCustomRules(effectiveCustomRules);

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
        ...(effectiveCustomRules ? { customRules: effectiveCustomRules } : {}),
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
        ...(effectiveCustomRules ? { customRules: effectiveCustomRules } : {}),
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
          const actionHint = buildPeerActionHint(curr, action, next);
          syncHostStateToBoth(next, actionHint);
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
      clearAllTimers();
      try {
        if (roleRef.current === 'host' && hostStateRef.current && !hostStateRef.current.winnerId) {
          const forfeited = applyAction(hostStateRef.current, {
            type: 'FORFEIT',
            playerId: 'player1',
            reason: 'left the room',
          });
          sendRawPeerMessage(conn, {
            type: 'MATCH_STATE',
            state: sanitizeGameStateForPlayer(forfeited, 'player2'),
          });
        }
        sendRawPeerMessage(conn, { type: 'PLAYER_LEFT' });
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
    setErrorCode(null);
    setError(null);
    setErrorDetail(null);
    setOpponentInfo(null);
    setOpponentCosmetics(EMPTY_CARD_COSMETICS);
    setLocalDeckInfo(null);
    stateSeqRef.current = 0;
    setMatchState(null);
    setMatchStatePacket(null);
    setRemainingTurnSeconds(null);
    roomCustomRulesRef.current = null;
    setRoomCustomRules(null);
    setRematchRequestedByGuest(false);
    setOpponentLeft(false);
    setOpponentChoosing(null);
    setCompletedReplay(null);
  }, [clearAllTimers, cleanupPeer]);

  return {
    role,
    viewerId: (role === 'guest' ? 'player2' : 'player1') as PlayerId,
    status,
    roomCode,
    error,
    errorCode,
    errorDetail,
    opponentInfo,
    opponentCosmetics,
    localDeckInfo,
    matchState,
    matchStatePacket,
    completedReplay,
    rematchRequestedByGuest,
    opponentLeft,
    opponentChoosing,
    roomTurnTimerSeconds,
    remainingTurnSeconds,
    roomCustomRules,
    setHostTurnTimer,
    setHostCustomRules,
    createRoom,
    joinRoom,
    startOnlineMatch,
    dispatchAction,
    sendChoosingState,
    requestRematch,
    leaveRoom,
  };
}
