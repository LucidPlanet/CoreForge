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

const ALLOWED_ICE_URL_PREFIXES = ['turn:', 'turns:', 'stun:', 'stuns:'];
const TURN_CONFIG_CACHE_TTL_MS = 5 * 60 * 1_000;
const TURN_CONFIG_FETCH_TIMEOUT_MS = 2_500;

let cachedRuntimeIceConfig: { config: RTCConfiguration; expiresAt: number } | null = null;

export function clearPeerIceConfigCache(): void {
  cachedRuntimeIceConfig = null;
}

export function sanitizeRuntimeIceServers(raw: unknown): RTCIceServer[] {
  if (!Array.isArray(raw)) return [];
  const result: RTCIceServer[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as { urls?: unknown; username?: unknown; credential?: unknown };
    const urlsRaw = Array.isArray(obj.urls)
      ? obj.urls
      : typeof obj.urls === 'string'
        ? [obj.urls]
        : [];
    const urls = urlsRaw
      .filter((u): u is string => typeof u === 'string')
      .map((u) => u.trim())
      .filter((u) => {
        const lower = u.toLowerCase();
        return ALLOWED_ICE_URL_PREFIXES.some((prefix) => lower.startsWith(prefix));
      });
    if (urls.length === 0) continue;

    const clean: RTCIceServer = { urls: urls.length === 1 ? urls[0] : urls };
    if (typeof obj.username === 'string' && obj.username.trim()) {
      clean.username = obj.username.trim();
    }
    if (typeof obj.credential === 'string' && obj.credential.trim()) {
      clean.credential = obj.credential.trim();
    }
    result.push(clean);
  }
  return result;
}

export function mergePeerIceConfig(
  baseConfig: RTCConfiguration,
  runtimeServers: RTCIceServer[]
): RTCConfiguration {
  const baseServers = baseConfig.iceServers ?? [];
  const seen = new Set(
    baseServers.map((s) => `${JSON.stringify(s.urls)}|${s.username ?? ''}`)
  );
  const merged: RTCIceServer[] = [...baseServers];
  for (const s of runtimeServers) {
    const key = `${JSON.stringify(s.urls)}|${s.username ?? ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(s);
    }
  }
  return {
    ...baseConfig,
    iceServers: merged,
  };
}

/**
 * Loads ICE/TURN servers from the backend `/api/turn-config` route (so runtime
 * server secrets work even when not baked into Vite's build), merging them with
 * the built-in STUN servers and any build-time `VITE_TURN_*` values.
 * Falls back cleanly to `buildPeerIceConfig()` on timeout or static hosting.
 */
export async function fetchPeerIceConfig(
  timeoutMs = TURN_CONFIG_FETCH_TIMEOUT_MS
): Promise<RTCConfiguration> {
  const baseConfig = buildPeerIceConfig();
  if (typeof fetch !== 'function') return baseConfig;

  const now = Date.now();
  if (cachedRuntimeIceConfig && now < cachedRuntimeIceConfig.expiresAt) {
    return cachedRuntimeIceConfig.config;
  }

  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timeoutId =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const res = await fetch('/api/turn-config', {
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (!res.ok) return baseConfig;
    const data: unknown = await res.json();
    const runtimeServers = sanitizeRuntimeIceServers(
      (data as { iceServers?: unknown } | null)?.iceServers
    );
    const merged = mergePeerIceConfig(baseConfig, runtimeServers);
    if (runtimeServers.length > 0) {
      cachedRuntimeIceConfig = {
        config: merged,
        expiresAt: now + TURN_CONFIG_CACHE_TTL_MS,
      };
    }
    return merged;
  } catch {
    return baseConfig;
  } finally {
    if (timeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(timeoutId);
    }
  }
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

export type PeerErrorCode =
  | 'P2P-OFFLINE'
  | 'P2P-DECK'
  | 'P2P-CODE'
  | 'P2P-ROOM'
  | 'P2P-ID'
  | 'P2P-BROWSER'
  | 'P2P-SSL'
  | 'P2P-SIG'
  | 'P2P-SIG-TO'
  | 'P2P-SIG-REC'
  | 'P2P-CONNECT-TO'
  | 'P2P-HS-TO'
  | 'P2P-ICE-FAIL'
  | 'P2P-ICE-DROP'
  | 'P2P-DC-ERR'
  | 'P2P-CLOSE'
  | 'P2P-HOST-ERR'
  | 'P2P-UNKNOWN';

export interface FormattedPeerError {
  code: PeerErrorCode;
  message: string;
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
 * Maps PeerJS / WebRTC error details into a diagnostic error code and
 * clear, actionable user-facing message.
 */
export function formatPeerError(
  err: PeerErrorLike | null | undefined,
  context: 'host' | 'guest',
  roomCode?: string,
  overrideCode?: PeerErrorCode
): FormattedPeerError {
  const type = err?.type ?? '';
  const msg = err?.message ?? '';

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      code: 'P2P-OFFLINE',
      message: 'You appear to be offline. Reconnect to the internet and try again.',
    };
  }

  if (overrideCode === 'P2P-SIG-TO') {
    return {
      code: 'P2P-SIG-TO',
      message:
        'Timed out reaching the online matchmaking server. Check your connection or try disabling VPN/ad blockers.',
    };
  }

  if (overrideCode === 'P2P-SIG-REC') {
    return {
      code: 'P2P-SIG-REC',
      message:
        'Lost connection to the matchmaking server and could not reconnect. Please try again.',
    };
  }

  if (overrideCode === 'P2P-HS-TO') {
    return {
      code: 'P2P-HS-TO',
      message: roomCode
        ? `Connected to room ${roomCode}, but the host did not finish joining the lobby. Ask the host to reload and try again.`
        : 'Connected to the host, but the lobby handshake timed out. Please try again.',
    };
  }

  if (overrideCode === 'P2P-CONNECT-TO') {
    return {
      code: 'P2P-CONNECT-TO',
      message: roomCode
        ? `Timed out connecting to room ${roomCode}. Ask the host to keep the room open, confirm the code, or try disabling VPN / switching between Wi-Fi and mobile data.`
        : 'Timed out connecting to the room. Please try again.',
    };
  }

  if (overrideCode === 'P2P-ICE-FAIL') {
    return {
      code: 'P2P-ICE-FAIL',
      message:
        'Direct peer-to-peer connection failed. One of your networks (strict Wi-Fi, VPN, or cellular NAT) may be blocking WebRTC.',
    };
  }

  if (overrideCode === 'P2P-ICE-DROP') {
    return {
      code: 'P2P-ICE-DROP',
      message: 'Peer-to-peer connection was lost. Please try again.',
    };
  }

  if (overrideCode === 'P2P-CLOSE') {
    return {
      code: 'P2P-CLOSE',
      message: 'The peer-to-peer connection ended.',
    };
  }

  if (type === 'peer-unavailable' || msg.includes('Could not connect to peer')) {
    return {
      code: 'P2P-ROOM',
      message: roomCode
        ? `Room ${roomCode} was not found or is no longer open. Ask the host to keep the room screen open and double-check the code.`
        : 'Room was not found or is no longer open.',
    };
  }

  if (type === 'unavailable-id') {
    return {
      code: 'P2P-ID',
      message: 'Could not reserve a unique room code. Please try creating the room again.',
    };
  }

  if (type === 'browser-incompatible') {
    return {
      code: 'P2P-BROWSER',
      message: 'This browser does not support WebRTC peer-to-peer play.',
    };
  }

  if (type === 'ssl-unavailable') {
    return {
      code: 'P2P-SSL',
      message: 'Secure connection to the matchmaking server failed. Please try again.',
    };
  }

  if (
    type === 'network' ||
    type === 'server-error' ||
    type === 'socket-error' ||
    type === 'socket-closed' ||
    type === 'disconnected'
  ) {
    return {
      code: 'P2P-SIG',
      message:
        'Could not reach the online matchmaking server. Check your connection or try disabling VPN/ad blockers.',
    };
  }

  if (type === 'negotiation-failed' || type === 'webrtc') {
    return {
      code: overrideCode ?? 'P2P-ICE-FAIL',
      message:
        'Direct peer-to-peer connection failed. One of your networks (strict Wi-Fi, VPN, or cellular NAT) may be blocking WebRTC.',
    };
  }

  if (type === 'connection-closed') {
    return {
      code: 'P2P-CLOSE',
      message: 'The peer-to-peer connection ended.',
    };
  }

  if (msg.trim()) {
    return {
      code: overrideCode ?? 'P2P-UNKNOWN',
      message: msg.trim(),
    };
  }

  return {
    code: overrideCode ?? 'P2P-UNKNOWN',
    message:
      context === 'host'
        ? 'Unable to create online room.'
        : 'Unable to connect to room.',
  };
}

/**
 * Converts PeerJS error types into clear, actionable messages.
 */
export function formatPeerErrorMessage(
  err: PeerErrorLike | null | undefined,
  context: 'host' | 'guest',
  roomCode?: string
): string {
  return formatPeerError(err, context, roomCode).message;
}
