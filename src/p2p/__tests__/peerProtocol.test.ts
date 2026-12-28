import { describe, expect, it } from 'vitest';
import { pack, unpack } from 'peerjs-js-binarypack';
import { PRESET_DECKS } from '@/src/data/presetDecks';
import { createGameState } from '@/src/engine/reducer';
import { BoardCharacter, GameState } from '@/src/engine/types';
import { buildPeerActionHint } from '@/src/p2p/actionPresentation';
import {
  buildPeerIceConfig,
  clearPeerIceConfigCache,
  decodePeerEnvelope,
  encodePeerEnvelope,
  extractIceCandidateLabel,
  formatIceDiagnosticSummary,
  formatPeerError,
  formatPeerErrorMessage,
  isFatalPeerErrorWhileConnected,
  isNonFatalWebRtcError,
  mergePeerIceConfig,
  sanitizeRuntimeIceServers,
} from '@/src/p2p/peerProtocol';

async function roundTripBinaryPack(value: unknown): Promise<unknown> {
  const packed = await pack(value as Parameters<typeof pack>[0]);
  return unpack(packed as ArrayBuffer);
}

describe('peerProtocol', () => {
  it('preserves undefined semantics across PeerJS BinaryPack (no undefined->null corruption)', async () => {
    const state = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 42 });
    const msg = {
      type: 'MATCH_STATE' as const,
      state: {
        ...state,
        players: {
          ...state.players,
          player1: {
            ...state.players.player1,
            board: [
              {
                instanceId: 'test_1',
                cardId: '001',
                ownerId: 'player1' as const,
                isTapped: false,
                isSnapped: false,
                powerModifier: 0,
                baseCoreCardId: undefined,
                abilitiesNegatedUntilTurnNumber: undefined,
                effects: [],
              },
            ],
          },
        },
      },
    };

    // Confirm raw BinaryPack would mutate undefined -> null
    const rawDecoded = (await roundTripBinaryPack(msg)) as typeof msg;
    expect(rawDecoded.state.players.player1.board[0].baseCoreCardId).toBeNull();

    // Confirm envelope preserves undefined semantics (omitted key, !== null)
    const unpacked = await roundTripBinaryPack(encodePeerEnvelope(msg));
    const decoded = decodePeerEnvelope<typeof msg>(unpacked);

    expect(decoded).not.toBeNull();
    expect(decoded!.type).toBe('MATCH_STATE');
    expect(decoded!.state.players.player1.board[0].baseCoreCardId).toBeUndefined();
    expect(decoded!.state.players.player1.board[0].abilitiesNegatedUntilTurnNumber).toBeUndefined();
    expect(decoded!.state.turnNumber).toBe(state.turnNumber);
  });

  it('handles large payloads exceeding PeerJS JSON channel 16.3 KB limit cleanly', async () => {
    const largeLog = Array.from({ length: 400 }, (_, i) => ({
      id: `log_${i}`,
      turn: i,
      text: `Action event number ${i} with descriptive payload text for replay stress test`,
    }));
    const payload = { type: 'MATCH_REPLAY', replay: { events: largeLog } };
    const encoded = encodePeerEnvelope(payload);
    expect(encoded.__cfJson.length).toBeGreaterThan(20_000);

    const decoded = decodePeerEnvelope<typeof payload>(await roundTripBinaryPack(encoded));
    expect(decoded?.replay.events).toHaveLength(400);
    expect(decoded?.replay.events[399].id).toBe('log_399');
  });

  it('keeps backward compatibility with raw plain objects from older cached clients', () => {
    const legacy = { type: 'REMATCH_REQUEST' };
    expect(decodePeerEnvelope<typeof legacy>(legacy)).toEqual(legacy);
    expect(decodePeerEnvelope(null)).toBeNull();
    expect(decodePeerEnvelope({ __cfJson: '{not json' })).toBeNull();
  });

  it('builds ICE config with multiple STUN servers, individual TURN entries, and mobile-safe pool size', () => {
    const defaultCfg = buildPeerIceConfig({});
    expect((defaultCfg.iceServers ?? []).length).toBeGreaterThanOrEqual(4);
    expect(defaultCfg.iceCandidatePoolSize).toBe(0);

    const withTurn = buildPeerIceConfig({
      VITE_TURN_URLS: '"turn:relay.example.com:3478; turns:relay.example.com:5349"',
      VITE_TURN_USERNAME: '"user1"',
      VITE_TURN_CREDENTIAL: "'cred1'",
    });
    const turnServers = (withTurn.iceServers ?? []).filter((s) => s.username === 'user1');
    expect(turnServers).toEqual([
      {
        urls: 'turn:relay.example.com:3478',
        username: 'user1',
        credential: 'cred1',
      },
      {
        urls: 'turns:relay.example.com:5349',
        username: 'user1',
        credential: 'cred1',
      },
    ]);
  });

  it('treats signaling-only and non-fatal ICE candidate errors as non-fatal while connected', () => {
    expect(isFatalPeerErrorWhileConnected('network')).toBe(false);
    expect(isFatalPeerErrorWhileConnected('socket-error')).toBe(false);
    expect(isFatalPeerErrorWhileConnected('socket-closed')).toBe(false);
    expect(isFatalPeerErrorWhileConnected('server-error')).toBe(false);
    expect(isFatalPeerErrorWhileConnected('disconnected')).toBe(false);
    expect(isFatalPeerErrorWhileConnected('unavailable-id')).toBe(false);
    expect(
      isFatalPeerErrorWhileConnected('webrtc', {
        name: 'OperationError',
        message: "Failed to execute 'addIceCandidate' on 'RTCPeerConnection': Error processing ICE candidate",
      })
    ).toBe(false);
    expect(isFatalPeerErrorWhileConnected('webrtc')).toBe(true);
    expect(
      isFatalPeerErrorWhileConnected('webrtc', {
        name: 'OperationError',
        message: 'Failed to setRemoteDescription: invalid SDP',
      })
    ).toBe(true);
    expect(isFatalPeerErrorWhileConnected('peer-unavailable')).toBe(true);
  });

  it('classifies non-fatal candidate errors separately from fatal SDP errors', () => {
    expect(
      isNonFatalWebRtcError({
        name: 'InvalidStateError',
        message: 'The remote description was null',
      })
    ).toBe(true);
    expect(
      isNonFatalWebRtcError({
        name: 'OperationError',
        message: 'Error processing ICE candidate (unknown ufrag)',
      })
    ).toBe(true);
    expect(isNonFatalWebRtcError({ message: 'Failed to execute addIceCandidate' })).toBe(true);
    expect(
      isNonFatalWebRtcError({ message: 'Failed to setRemoteDescription: wrong state' })
    ).toBe(false);
    expect(isNonFatalWebRtcError({ message: 'createOffer failed' })).toBe(false);
    expect(isNonFatalWebRtcError(null)).toBe(false);
  });

  it('extracts ICE candidate labels and formats compact diagnostics', () => {
    expect(
      extractIceCandidateLabel('candidate:1 1 udp 2122260223 192.168.1.2 50000 typ host')
    ).toBe('host');
    expect(
      extractIceCandidateLabel('candidate:2 1 udp 1686052607 203.0.113.1 50001 typ srflx raddr 0.0.0.0')
    ).toBe('srflx');
    expect(
      extractIceCandidateLabel('candidate:3 1 tcp 41820159 198.51.100.1 443 typ relay raddr 203.0.113.1')
    ).toBe('relay/tcp');
    expect(extractIceCandidateLabel('')).toBeNull();

    const summary = formatIceDiagnosticSummary({
      role: 'guest',
      hasTurn: true,
      turnStatus: 'api:4',
      iceState: 'failed',
      localCandidates: ['host', 'relay/tcp'],
      remoteCandidates: ['host'],
      reason: 'unknown ufrag',
    });
    expect(summary).toBe(
      'TURN:yes(api:4) · ICE:failed · L:host,relay/tcp · R:host · guest · unknown ufrag'
    );

    const noTurnSummary = formatIceDiagnosticSummary({
      role: 'guest',
      hasTurn: false,
      turnStatus: '404',
      iceState: 'disconnected',
      localCandidates: ['host', 'srflx'],
      remoteCandidates: ['host', 'srflx'],
    });
    expect(noTurnSummary).toBe(
      'TURN:no(404) · ICE:disconnected · L:host,srflx · R:host,srflx · guest'
    );
  });

  it('formats PeerJS errors into clear actionable messages with diagnostic error codes', () => {
    expect(
      formatPeerError({ type: 'peer-unavailable', message: 'Could not connect to peer X' }, 'guest', 'ABC123')
    ).toMatchObject({ code: 'P2P-ROOM' });
    expect(formatPeerError({ type: 'network' }, 'host')).toMatchObject({ code: 'P2P-SIG' });
    expect(formatPeerError({ type: 'webrtc' }, 'guest')).toMatchObject({ code: 'P2P-ICE-FAIL' });
    expect(formatPeerError({ type: 'unavailable-id' }, 'host')).toMatchObject({ code: 'P2P-ID' });
    expect(formatPeerError({ type: 'browser-incompatible' }, 'guest')).toMatchObject({ code: 'P2P-BROWSER' });
    expect(formatPeerError({ type: 'ssl-unavailable' }, 'host')).toMatchObject({ code: 'P2P-SSL' });
    expect(formatPeerError(null, 'host', undefined, 'P2P-SIG-TO')).toMatchObject({ code: 'P2P-SIG-TO' });
    expect(formatPeerError(null, 'guest', 'ABC123', 'P2P-CONNECT-TO')).toMatchObject({ code: 'P2P-CONNECT-TO' });
    expect(formatPeerError(null, 'guest', 'ABC123', 'P2P-HS-TO')).toMatchObject({ code: 'P2P-HS-TO' });
    expect(formatPeerError(null, 'guest', undefined, 'P2P-ICE-DROP')).toMatchObject({ code: 'P2P-ICE-DROP' });
    expect(formatPeerError({ type: 'connection-closed' }, 'guest')).toMatchObject({ code: 'P2P-CLOSE' });
    expect(formatPeerError({ type: 'mystery' }, 'guest', undefined, 'P2P-DC-ERR')).toMatchObject({ code: 'P2P-DC-ERR' });
    expect(
      formatPeerErrorMessage({ type: 'peer-unavailable', message: 'Could not connect to peer X' }, 'guest', 'ABC123')
    ).toContain('ABC123');
    expect(formatPeerErrorMessage({ type: 'network' }, 'host')).toContain('matchmaking server');
    expect(formatPeerErrorMessage({ type: 'webrtc' }, 'guest')).toContain('Direct peer-to-peer connection failed');
    expect(formatPeerErrorMessage({ type: 'unavailable-id' }, 'host')).toContain('room code');
  });

  it('sanitizes and merges runtime ICE servers from /api/turn-config without duplicates', () => {
    clearPeerIceConfigCache();
    const cleaned = sanitizeRuntimeIceServers([
      {
        urls: [
          'turn:standard.relay.metered.ca:80',
          'https://not-allowed.example.com',
          'turns:standard.relay.metered.ca:443?transport=tcp',
        ],
        username: ' relay-user ',
        credential: ' relay-pass ',
      },
      { urls: 'javascript:alert(1)' },
      null,
    ]);
    expect(cleaned).toEqual([
      {
        urls: 'turn:standard.relay.metered.ca:80',
        username: 'relay-user',
        credential: 'relay-pass',
      },
      {
        urls: 'turns:standard.relay.metered.ca:443?transport=tcp',
        username: 'relay-user',
        credential: 'relay-pass',
      },
    ]);

    const base = buildPeerIceConfig({});
    const mergedOnce = mergePeerIceConfig(base, cleaned);
    const mergedTwice = mergePeerIceConfig(mergedOnce, cleaned);
    expect(mergedOnce.iceServers!.length).toBe(base.iceServers!.length + 2);
    expect(mergedTwice.iceServers!.length).toBe(mergedOnce.iceServers!.length);
    expect(mergedOnce.iceCandidatePoolSize).toBe(0);
  });
});

function makeTestChar(overrides: Partial<BoardCharacter> = {}): BoardCharacter {
  return {
    instanceId: 'char_p1_1',
    slotIndex: 0,
    cardId: '014',
    ownerId: 'player1',
    controllerId: 'player1',
    tapped: false,
    exhausted: false,
    attacksMadeThisTurn: 0,
    freezeUntapCount: 0,
    currentDamage: 0,
    tempPowerMod: 0,
    tempDefenseMod: 0,
    permanentPowerMod: 0,
    unblockableThisTurn: false,
    battleOnlyDamage: false,
    usedOnceWhileInPlayAbilities: [],
    usedOncePerTurnAbilities: [],
    ...overrides,
  };
}

function makeNextState(prev: GameState): GameState {
  return {
    ...prev,
    players: {
      ...prev.players,
      player1: { ...prev.players.player1 },
      player2: { ...prev.players.player2 },
    },
  };
}

describe('buildPeerActionHint', () => {
  it('captures slot, energy cost, and board-only targets for PLAY_ACTION_CARD', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 7 });
    const prev: GameState = {
      ...base,
      players: {
        ...base.players,
        player1: {
          ...base.players.player1,
          board: [makeTestChar({ instanceId: 'b_p1' })],
        },
        player2: {
          ...base.players.player2,
          board: [makeTestChar({ instanceId: 'b_p2', ownerId: 'player2', controllerId: 'player2' })],
          setRow: [{ instanceId: 'set_occ', slotIndex: 0, cardId: '006', ownerId: 'player2', turnSet: 1 }],
        },
      },
    };
    const next = makeNextState(prev);

    const hint = buildPeerActionHint(
      prev,
      {
        type: 'PLAY_ACTION_CARD',
        playerId: 'player2',
        cardId: '002',
        slotIndex: 2,
        targetIds: ['b_p1', 'hidden_hand_id'],
      },
      next
    );

    expect(hint).toEqual({
      actorId: 'player2',
      actionType: 'PLAY_ACTION_CARD',
      cardId: '002',
      slotIndex: 1,
      setInstanceId: undefined,
      energyCost: 4,
      targetIds: ['b_p1'],
    });
  });

  it('captures flipped set card identity, slotIndex, and energy cost for ACTIVATE_REACTION', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 8 });
    const prev: GameState = {
      ...base,
      players: {
        ...base.players,
        player1: {
          ...base.players.player1,
          board: [makeTestChar({ instanceId: 'atk_1' })],
        },
        player2: {
          ...base.players.player2,
          setRow: [{ instanceId: 'react_1', slotIndex: 1, cardId: '006', ownerId: 'player2', turnSet: 1 }],
        },
      },
    };
    const next = makeNextState(prev);

    const hint = buildPeerActionHint(
      prev,
      {
        type: 'ACTIVATE_REACTION',
        playerId: 'player2',
        instanceId: 'react_1',
        targetIds: ['atk_1', 'not_on_board'],
      },
      next
    );

    expect(hint).toEqual({
      actorId: 'player2',
      actionType: 'ACTIVATE_REACTION',
      cardId: '006',
      slotIndex: 1,
      setInstanceId: 'react_1',
      energyCost: 3,
      targetIds: ['atk_1'],
    });
  });

  it('sets shouldTapFirst for TAP abilities even when the character untaps immediately in next state', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 9 });
    const srcUntapped = makeTestChar({ instanceId: 'max_1', cardId: '014', ownerId: 'player2', controllerId: 'player2', tapped: false });
    const prev: GameState = {
      ...base,
      players: {
        ...base.players,
        player2: { ...base.players.player2, board: [srcUntapped] },
      },
    };
    // Simulate an immediate untap in the resolved next state
    const next: GameState = {
      ...prev,
      players: {
        ...prev.players,
        player2: { ...prev.players.player2, board: [{ ...srcUntapped, tapped: false }] },
      },
    };

    const tapHint = buildPeerActionHint(
      prev,
      { type: 'ACTIVATE_ABILITY', playerId: 'player2', instanceId: 'max_1', abilityId: '014_focus' },
      next
    );
    expect(tapHint).toEqual({
      actorId: 'player2',
      actionType: 'ACTIVATE_ABILITY',
      sourceInstanceId: 'max_1',
      shouldTapFirst: true,
    });

    // Normal ability that taps in next state also sets shouldTapFirst
    const light = makeTestChar({ instanceId: 'light_1', cardId: '022', ownerId: 'player2', controllerId: 'player2', tapped: false });
    const prevSnap: GameState = {
      ...base,
      players: {
        ...base.players,
        player1: { ...base.players.player1, board: [makeTestChar({ instanceId: 'target_1' })] },
        player2: { ...base.players.player2, board: [light] },
      },
    };
    const nextSnap: GameState = {
      ...prevSnap,
      players: {
        ...prevSnap.players,
        player2: { ...prevSnap.players.player2, board: [{ ...light, tapped: true }] },
      },
    };
    const snapHint = buildPeerActionHint(
      prevSnap,
      {
        type: 'ACTIVATE_ABILITY',
        playerId: 'player2',
        instanceId: 'light_1',
        abilityId: '022_a_plus_student',
        targetIds: ['target_1'],
      },
      nextSnap
    );
    expect(snapHint).toEqual({
      actorId: 'player2',
      actionType: 'ACTIVATE_ABILITY',
      sourceInstanceId: 'light_1',
      shouldTapFirst: true,
      targetIds: ['target_1'],
    });
  });

  it('filters RESOLVE_INTERACTION to board targets only and returns undefined when none remain', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 10 });
    const prev: GameState = {
      ...base,
      players: {
        ...base.players,
        player1: { ...base.players.player1, board: [makeTestChar({ instanceId: 'on_board_1' })] },
      },
    };
    const next = makeNextState(prev);

    expect(
      buildPeerActionHint(
        prev,
        { type: 'RESOLVE_INTERACTION', playerId: 'player2', selectedIds: ['hidden_deck_card', 'on_board_1'] },
        next
      )
    ).toEqual({
      actorId: 'player2',
      actionType: 'RESOLVE_INTERACTION',
      targetIds: ['on_board_1'],
    });

    expect(
      buildPeerActionHint(
        prev,
        { type: 'RESOLVE_INTERACTION', playerId: 'player2', selectedIds: ['hidden_deck_card'] },
        next
      )
    ).toBeUndefined();
  });

  it('returns undefined for unchanged state and non-sequenced actions', () => {
    const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], { seed: 11 });
    const next = makeNextState(base);

    expect(buildPeerActionHint(base, { type: 'ADVANCE_PHASE', playerId: 'player1' }, base)).toBeUndefined();
    expect(buildPeerActionHint(base, { type: 'ADVANCE_PHASE', playerId: 'player1' }, next)).toBeUndefined();
    expect(
      buildPeerActionHint(base, { type: 'SET_CARD', playerId: 'player2', cardId: '006', slotIndex: 0 }, next)
    ).toBeUndefined();
  });
});

