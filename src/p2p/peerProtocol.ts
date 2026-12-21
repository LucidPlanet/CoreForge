export interface PeerEnvelope {
  __cfJson: string;
}

export const PEER_CLOUD_HOST = '0.peerjs.com';
export const PEER_CLOUD_PORT = 443;
export const PEER_CLOUD_PATH = '/';

export const PEER_SIGNALING_TIMEOUT_MS = 12_000;
export const PEER_CONNECT_TIMEOUT_MS = 20_000;
export const PEER_HELLO_RETRY_MS = 2_500;
export const PEER_ICE_DISCONNECT_GRACE_MS = 10_000;
export const MAX_HOST_ID_RETRIES = 3;
export const MAX_SIGNALING_RECONNECT_ATTEMPTS = 5;

const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.relay.metered.ca:80' },
];

export interface TurnEnvInput {
  VITE_TURN_URLS?: string;
  VITE_TURN_USERNAME?: string;
  VITE_TURN_CREDENTIAL?: string;
}

/**
 * Builds the WebRTC ICE configuration with multiple public STUN servers
 * and optional TURN relay servers supplied via environment variables.
 * Never embeds hardcoded private credentials.
 */
export function buildPeerIceConfig(env?: TurnEnvInput): RTCConfiguration {
  const source: TurnEnvInput =
    env ??
    (typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env as TurnEnvInput)
      : {});

  const iceServers: RTCIceServer[] = [...DEFAULT_STUN_SERVERS];

  const rawUrls = (source.VITE_TURN_URLS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (rawUrls.length > 0) {
    const turnEntry: RTCIceServer = { urls: rawUrls };
    const username = source.VITE_TURN_USERNAME?.trim();
    const credential = source.VITE_TURN_CREDENTIAL?.trim();
    if (username) turnEntry.username = username;
    if (credential) turnEntry.credential = credential;
    iceServers.push(turnEntry);
  }

  return {
    iceServers,
    iceCandidatePoolSize: 4,
  };
}

/**
 * Wraps outgoing messages as a JSON string inside a single-key object.
 *
 * Why: PeerJS's default BinaryPack serializer converts every `undefined` object
 * field to `null`, which breaks `!== undefined` checks in the game engine and UI.
 * Meanwhile PeerJS's built-in `serialization: 'json'` refuses messages >= 16.3 KB,
 * which would drop full GameState and replay payloads. Wrapping JSON text in a
 * BinaryPack envelope preserves `undefined` semantics (omitting unset keys) AND
 * keeps PeerJS's automatic >16 KB binary chunking intact.
 */
export function encodePeerEnvelope<T>(message: T): PeerEnvelope {
  return { __cfJson: JSON.stringify(message) };
}

/**
 * Decodes a PeerJS message produced by `encodePeerEnvelope`, while still
 * accepting raw plain message objects for backward compatibility with older
 * cached clients.
 */
export function decodePeerEnvelope<T>(raw: unknown): T | null {
  if (!raw || typeof raw !== 'object') return null;
  if ('__cfJson' in raw) {
    const payload = (raw as { __cfJson?: unknown }).__cfJson;
    if (typeof payload !== 'string') return null;
    try {
      const parsed: unknown = JSON.parse(payload);
      if (parsed && typeof parsed === 'object') {
        return parsed as T;
      }
      return null;
    } catch {
      return null;
    }
  }
  return raw as T;
}

export interface PeerErrorLike {
  type?: string;
  message?: string;
}

const SIGNALING_ONLY_ERROR_TYPES = new Set([
  'network',
  'server-error',
  'socket-error',
  'socket-closed',
  'disconnected',
  'unavailable-id',
]);

/**
 * Returns false for signaling-server errors that should NOT tear down an
 * already-open WebRTC P2P data channel (common when mobile/PWA apps briefly
 * switch apps or drop WebSocket signaling).
 */
export function isFatalPeerErrorWhileConnected(errorType?: string): boolean {
  if (!errorType) return false;
  return !SIGNALING_ONLY_ERROR_TYPES.has(errorType);
}

/**
 * Converts PeerJS error types into clear, actionable messages.
 */
export function formatPeerErrorMessage(
  err: PeerErrorLike | null | undefined,
  context: 'host' | 'guest',
  roomCode?: string
): string {
  const type = err?.type ?? '';
  const msg = err?.message ?? '';

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'You appear to be offline. Reconnect to the internet and try again.';
  }

  if (type === 'peer-unavailable' || msg.includes('Could not connect to peer')) {
    return roomCode
      ? `Room ${roomCode} was not found or is no longer open. Ask the host to keep the room screen open and double-check the code.`
      : 'Room was not found or is no longer open.';
  }

  if (type === 'unavailable-id') {
    return 'Could not reserve a unique room code. Please try creating the room again.';
  }

  if (type === 'browser-incompatible') {
    return 'This browser does not support WebRTC peer-to-peer play.';
  }

  if (type === 'ssl-unavailable') {
    return 'Secure connection to the matchmaking server failed. Please try again.';
  }

  if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
    return 'Could not reach the online matchmaking server. Check your connection or try disabling VPN/ad blockers.';
  }

  if (type === 'webrtc') {
    return 'Direct peer-to-peer connection failed. One of your networks (strict Wi-Fi, VPN, or cellular NAT) may be blocking WebRTC.';
  }

  if (msg.trim()) {
    return msg.trim();
  }

  return context === 'host'
    ? 'Unable to create online room.'
    : 'Unable to connect to room.';
}
