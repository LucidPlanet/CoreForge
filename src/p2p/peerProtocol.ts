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

export interface PeerIceConfigResult {
  config: RTCConfiguration;
  hasTurn: boolean;
  turnServerCount: number;
  turnStatus: string;
}

function stripOuterQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Expands any RTCIceServer with multiple URLs into individual single-URL entries
 * so mobile Safari/WebKit and older Android WebViews handle mixed turn:/turns:
 * and ?transport=tcp relays reliably.
 */
export function expandIceServerEntries(servers: RTCIceServer[]): RTCIceServer[] {
  const expanded: RTCIceServer[] = [];
  for (const entry of servers) {
    const urls = Array.isArray(entry.urls) ? entry.urls : [entry.urls];
    for (const rawUrl of urls) {
      const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
      if (!url) continue;
      const item: RTCIceServer = { urls: url };
      if (entry.username) item.username = entry.username;
      if (entry.credential) item.credential = entry.credential;
      expanded.push(item);
    }
  }
  return expanded;
}

export function countTurnServers(config: RTCConfiguration): number {
  let count = 0;
  for (const server of config.iceServers ?? []) {
    const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
    for (const url of urls) {
      const lower = String(url).trim().toLowerCase();
      if (lower.startsWith('turn:') || lower.startsWith('turns:')) {
        count += 1;
      }
    }
  }
  return count;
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

  const rawUrls = stripOuterQuotes(source.VITE_TURN_URLS ?? '')
    .split(/[,;\n]+/)
    .map((s) => stripOuterQuotes(s))
    .filter(Boolean);
  if (rawUrls.length > 0) {
    const username = stripOuterQuotes(source.VITE_TURN_USERNAME ?? '');
    const credential = stripOuterQuotes(source.VITE_TURN_CREDENTIAL ?? '');
    for (const url of rawUrls) {
      const lower = url.toLowerCase();
      const needsAuth = lower.startsWith('turn:') || lower.startsWith('turns:');
      const turnEntry: RTCIceServer = { urls: url };
      if (needsAuth && username) turnEntry.username = username;
      if (needsAuth && credential) turnEntry.credential = credential;
      iceServers.push(turnEntry);
    }
  }

  return {
    iceServers,
    iceCandidatePoolSize: 0,
  };
}

const ALLOWED_ICE_URL_PREFIXES = ['turn:', 'turns:', 'stun:', 'stuns:'];
const TURN_CONFIG_CACHE_TTL_MS = 5 * 60 * 1_000;
const TURN_CONFIG_FETCH_TIMEOUT_MS = 5_000;

let cachedRuntimeIceConfig: { result: PeerIceConfigResult; expiresAt: number } | null = null;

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

    const username = typeof obj.username === 'string' ? obj.username.trim() : '';
    const credential = typeof obj.credential === 'string' ? obj.credential.trim() : '';

    for (const url of urls) {
      const lower = url.toLowerCase();
      const needsAuth = lower.startsWith('turn:') || lower.startsWith('turns:');
      const clean: RTCIceServer = { urls: url };
      if (needsAuth && username) clean.username = username;
      if (needsAuth && credential) clean.credential = credential;
      result.push(clean);
    }
  }
  return result;
}

export function mergePeerIceConfig(
  baseConfig: RTCConfiguration,
  runtimeServers: RTCIceServer[]
): RTCConfiguration {
  const expandedBase = expandIceServerEntries(baseConfig.iceServers ?? []);
  const expandedRuntime = expandIceServerEntries(runtimeServers);
  const seen = new Set(
    expandedBase.map((s) => `${String(s.urls).toLowerCase()}|${s.username ?? ''}`)
  );
  const merged: RTCIceServer[] = [...expandedBase];
  for (const s of expandedRuntime) {
    const key = `${String(s.urls).toLowerCase()}|${s.username ?? ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(s);
    }
  }
  return {
    ...baseConfig,
    iceServers: merged,
    iceCandidatePoolSize: 0,
  };
}

/**
 * Loads ICE/TURN servers from the backend `/api/turn-config` route (so runtime
 * server secrets work even when not baked into Vite's build), merging them with
 * the built-in STUN servers and any build-time `VITE_TURN_*` values.
 * Falls back cleanly to `buildPeerIceConfig()` on timeout or static hosting.
 */
async function requestTurnConfigOnce(
  timeoutMs: number
): Promise<{ servers: RTCIceServer[]; status: string }> {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timeoutId =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const res = await fetch('/api/turn-config', {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
    if (!res.ok) {
      return { servers: [], status: String(res.status) };
    }
    const contentType = res.headers?.get?.('content-type') ?? '';
    if (contentType && !contentType.toLowerCase().includes('application/json')) {
      return { servers: [], status: 'html' };
    }
    const data: unknown = await res.json();
    const servers = sanitizeRuntimeIceServers(
      (data as { iceServers?: unknown } | null)?.iceServers
    );
    return {
      servers,
      status: servers.length > 0 ? `api:${servers.length}` : 'empty',
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    return { servers: [], status: name === 'AbortError' ? 'timeout' : 'net' };
  } finally {
    if (timeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(timeoutId);
    }
  }
}

export async function fetchPeerIceConfigWithMeta(
  timeoutMs = TURN_CONFIG_FETCH_TIMEOUT_MS
): Promise<PeerIceConfigResult> {
  const baseConfig = buildPeerIceConfig();
  const baseCount = countTurnServers(baseConfig);
  const envFallback: PeerIceConfigResult = {
    config: baseConfig,
    hasTurn: baseCount > 0,
    turnServerCount: baseCount,
    turnStatus: baseCount > 0 ? `env:${baseCount}` : 'no-fetch',
  };
  if (typeof fetch !== 'function') return envFallback;

  const now = Date.now();
  if (cachedRuntimeIceConfig && now < cachedRuntimeIceConfig.expiresAt) {
    return cachedRuntimeIceConfig.result;
  }

  let attempt = await requestTurnConfigOnce(timeoutMs);
  // One quick retry helps on mobile cellular handoffs or waking serverless containers.
  if (
    attempt.servers.length === 0 &&
    (attempt.status === 'net' || attempt.status === 'timeout' || /^5\d\d$/.test(attempt.status))
  ) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    attempt = await requestTurnConfigOnce(timeoutMs);
  }

  const merged = mergePeerIceConfig(baseConfig, attempt.servers);
  const turnServerCount = countTurnServers(merged);
  const hasTurn = turnServerCount > 0;
  const turnStatus =
    attempt.servers.length > 0
      ? `api:${turnServerCount}`
      : hasTurn
        ? `env:${baseCount}`
        : attempt.status;

  const result: PeerIceConfigResult = {
    config: merged,
    hasTurn,
    turnServerCount,
    turnStatus,
  };
  if (attempt.servers.length > 0) {
    cachedRuntimeIceConfig = {
      result,
      expiresAt: now + TURN_CONFIG_CACHE_TTL_MS,
    };
  }
  return result;
}

export async function fetchPeerIceConfig(
  timeoutMs = TURN_CONFIG_FETCH_TIMEOUT_MS
): Promise<RTCConfiguration> {
  const { config } = await fetchPeerIceConfigWithMeta(timeoutMs);
  return config;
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
  name?: string;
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
 * Extracts the ICE candidate type (host, srflx, prflx, relay) from an SDP
 * candidate string, optionally with transport for relay candidates.
 */
export function extractIceCandidateLabel(candidateStr?: string | null): string | null {
  if (!candidateStr) return null;
  const typeMatch = candidateStr.match(/\btyp\s+(host|srflx|prflx|relay)\b/i);
  if (!typeMatch) return null;
  const typ = typeMatch[1].toLowerCase();
  if (typ === 'relay') {
    const protoMatch = candidateStr.match(/^candidate:\S+\s+\d+\s+(udp|tcp)\s+/i);
    if (protoMatch) {
      return `relay/${protoMatch[1].toLowerCase()}`;
    }
  }
  return typ;
}

/**
 * Identifies non-fatal single-candidate WebRTC errors (such as early candidates
 * arriving before setRemoteDescription resolves, or unreachable IPv6/mDNS/stale
 * candidates) that PeerJS 1.5.x erroneously re-emits as fatal 'webrtc' errors.
 */
export function isNonFatalWebRtcError(err: PeerErrorLike | string | null | undefined): boolean {
  if (!err) return false;
  const rawName = typeof err === 'object' ? (err.name ?? '') : '';
  const rawMsg = typeof err === 'string' ? err : (err.message ?? '');
  const combined = `${rawName} ${rawMsg}`.toLowerCase();
  if (!combined.trim()) return false;

  // SDP offer/answer/description failures are genuinely fatal negotiation errors.
  if (
    combined.includes('createoffer') ||
    combined.includes('createanswer') ||
    combined.includes('setlocaldescription') ||
    combined.includes('setremotedescription') ||
    combined.includes('local offer sdp') ||
    combined.includes('local answer sdp') ||
    combined.includes('remote offer sdp') ||
    combined.includes('remote answer sdp')
  ) {
    return false;
  }

  return (
    combined.includes('addicecandidate') ||
    combined.includes('ice candidate') ||
    combined.includes('error processing ice candidate') ||
    combined.includes('remote description was null') ||
    combined.includes('remote description is null') ||
    combined.includes('remote description is not set') ||
    combined.includes('unknown ufrag') ||
    combined.includes('ufrag') ||
    combined.includes('sdp_mid') ||
    combined.includes('sdpmid') ||
    combined.includes('sdpmlineindex') ||
    combined.includes('cannot set ice candidate')
  );
}

export interface IceDiagnosticInput {
  role: 'host' | 'guest';
  hasTurn: boolean;
  turnStatus?: string;
  iceState?: string;
  connState?: string;
  localCandidates: Iterable<string>;
  remoteCandidates: Iterable<string>;
  reason?: string;
}

export function formatIceDiagnosticSummary(info: IceDiagnosticInput): string {
  const local = Array.from(info.localCandidates);
  const remote = Array.from(info.remoteCandidates);
  const turnLabel = info.hasTurn
    ? info.turnStatus
      ? `TURN:yes(${info.turnStatus})`
      : 'TURN:yes'
    : info.turnStatus
      ? `TURN:no(${info.turnStatus})`
      : 'TURN:no';
  const parts: string[] = [
    turnLabel,
    `ICE:${info.iceState || 'unknown'}`,
    `L:${local.length > 0 ? local.join(',') : 'none'}`,
    `R:${remote.length > 0 ? remote.join(',') : 'none'}`,
    info.role,
  ];
  if (info.reason) {
    parts.push(info.reason.replace(/\s+/g, ' ').trim().slice(0, 48));
  }
  return parts.join(' · ');
}

/**
 * Returns false for signaling-server errors and non-fatal ICE candidate errors
 * that should NOT tear down an already-open WebRTC P2P data channel (common on
 * mobile/PWA devices when switching apps or handling dual-stack candidates).
 */
export function isFatalPeerErrorWhileConnected(
  errorType?: string,
  err?: PeerErrorLike | string | null
): boolean {
  if (!errorType) return false;
  if (SIGNALING_ONLY_ERROR_TYPES.has(errorType)) return false;
  if (errorType === 'webrtc' && isNonFatalWebRtcError(err)) return false;
  return true;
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
