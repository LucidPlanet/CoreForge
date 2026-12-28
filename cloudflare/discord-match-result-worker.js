/**
 * Core Forge — Discord Match Result Relay (Cloudflare Worker)
 *
 * Keeps your real Discord webhook URL secret while letting your public
 * GitHub Pages site post formatted match result embeds from online room hosts.
 *
 * Required Cloudflare Secret:
 *   DISCORD_WEBHOOK_URL   -> https://discord.com/api/webhooks/<id>/<token>
 *
 * Optional Cloudflare Variable (plain text):
 *   ALLOWED_ORIGINS       -> Comma-separated list of allowed site origins
 *                            e.g. "https://playcore.here,https://yourname.github.io"
 */

const DISCORD_EMBED_COLOR_SKY = 0x38bdf8;
const MAX_PLAYER_NAME_LENGTH = 64;
const MAX_LEADER_NAME_LENGTH = 80;
const MAX_MATCH_ID_LENGTH = 96;
const MAX_DURATION_SECONDS = 86_400;
const MAX_TURNS = 999;

const DEFAULT_ALLOWED_ORIGINS = [
  'https://playcore.here',
];

// Best-effort in-isolate rate limiting & duplicate match suppression.
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 6;
const RECENT_MATCH_TTL_MS = 10 * 60_000;
const rateLimitBuckets = new Map();
const recentMatchIds = new Map();

function cleanSingleLineText(value, maxLength, fallback) {
  if (typeof value !== 'string') return fallback;
  const normalized = value.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!normalized) return fallback;
  return normalized.slice(0, maxLength);
}

function escapeDiscordMarkdown(text) {
  return text.replace(/([\\*_~`|><@])/g, '\\$1');
}

function formatMatchDuration(durationSeconds) {
  const safe = Number.isFinite(durationSeconds)
    ? Math.max(0, Math.min(MAX_DURATION_SECONDS, Math.round(durationSeconds)))
    : 0;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = String(minutes).padStart(hours > 0 ? 2 : 1, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

function validateMatchResultPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const rawMatchId = typeof raw.matchId === 'string' ? raw.matchId.trim() : '';
  const matchId = rawMatchId
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, MAX_MATCH_ID_LENGTH);
  if (!matchId) return null;

  const winnerName = cleanSingleLineText(raw.winnerName, MAX_PLAYER_NAME_LENGTH, '');
  const loserName = cleanSingleLineText(raw.loserName, MAX_PLAYER_NAME_LENGTH, '');
  const playerOneName = cleanSingleLineText(raw.playerOneName, MAX_PLAYER_NAME_LENGTH, '');
  const playerTwoName = cleanSingleLineText(raw.playerTwoName, MAX_PLAYER_NAME_LENGTH, '');
  if (!winnerName || !loserName || !playerOneName || !playerTwoName) return null;

  const playerOneLeader = cleanSingleLineText(
    raw.playerOneLeader,
    MAX_LEADER_NAME_LENGTH,
    'Unknown'
  );
  const playerTwoLeader = cleanSingleLineText(
    raw.playerTwoLeader,
    MAX_LEADER_NAME_LENGTH,
    'Unknown'
  );

  if (typeof raw.durationSeconds !== 'number' || !Number.isFinite(raw.durationSeconds)) {
    return null;
  }
  const durationSeconds = Math.round(raw.durationSeconds);
  if (durationSeconds < 0 || durationSeconds > MAX_DURATION_SECONDS) return null;

  if (typeof raw.turns !== 'number' || !Number.isFinite(raw.turns)) {
    return null;
  }
  const turns = Math.round(raw.turns);
  if (turns < 1 || turns > MAX_TURNS) return null;

  return {
    matchId,
    winnerName,
    loserName,
    playerOneName,
    playerOneLeader,
    playerTwoName,
    playerTwoLeader,
    durationSeconds,
    turns,
  };
}

function isValidDiscordWebhookUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  if (
    host !== 'discord.com' &&
    host !== 'discordapp.com' &&
    host !== 'ptb.discord.com' &&
    host !== 'canary.discord.com'
  ) {
    return false;
  }
  return /^\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+$/.test(parsed.pathname);
}

function buildEmbedBody(payload) {
  const winner = escapeDiscordMarkdown(payload.winnerName);
  const loser = escapeDiscordMarkdown(payload.loserName);
  const p1Name = escapeDiscordMarkdown(payload.playerOneName);
  const p1Leader = escapeDiscordMarkdown(payload.playerOneLeader);
  const p2Name = escapeDiscordMarkdown(payload.playerTwoName);
  const p2Leader = escapeDiscordMarkdown(payload.playerTwoLeader);

  return {
    allowed_mentions: { parse: [] },
    embeds: [
      {
        color: DISCORD_EMBED_COLOR_SKY,
        author: { name: 'Core' },
        title: 'MATCH RESULTS',
        description: `**${winner}** defeated **${loser}**!`,
        fields: [
          {
            name: 'PLAYER ONE',
            value: `${p1Name}\nLeader: ${p1Leader}`,
            inline: true,
          },
          {
            name: 'PLAYER TWO',
            value: `${p2Name}\nLeader: ${p2Leader}`,
            inline: true,
          },
          {
            name: 'DURATION',
            value: formatMatchDuration(payload.durationSeconds),
            inline: true,
          },
          {
            name: 'TURNS',
            value: String(payload.turns),
            inline: true,
          },
        ],
      },
    ],
  };
}

function getAllowedOrigins(env) {
  const configured = typeof env.ALLOWED_ORIGINS === 'string' ? env.ALLOWED_ORIGINS : '';
  const list = configured
    .split(/[,;\s]+/)
    .map((o) => o.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean);
  return list.length > 0 ? list : DEFAULT_ALLOWED_ORIGINS;
}

function isOriginAllowed(origin, env) {
  if (!origin) return false;
  const normalized = origin.trim().replace(/\/+$/, '').toLowerCase();
  return getAllowedOrigins(env).includes(normalized);
}

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  };
}

function jsonResponse(body, status, origin) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...(origin ? corsHeaders(origin) : {}),
  };
  return new Response(JSON.stringify(body), { status, headers });
}

function isRateLimited(clientKey) {
  const now = Date.now();
  const entry = rateLimitBuckets.get(clientKey);
  if (!entry || now >= entry.resetAt) {
    if (rateLimitBuckets.size > 5_000) {
      for (const [k, v] of rateLimitBuckets) {
        if (now >= v.resetAt) rateLimitBuckets.delete(k);
      }
    }
    rateLimitBuckets.set(clientKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  if (entry.count >= RATE_LIMIT_MAX_REQUESTS) {
    return true;
  }
  entry.count += 1;
  return false;
}

function wasMatchRecentlyPosted(matchId) {
  const now = Date.now();
  const seenAt = recentMatchIds.get(matchId);
  if (seenAt !== undefined && now - seenAt < RECENT_MATCH_TTL_MS) {
    return true;
  }
  if (recentMatchIds.size > 2_000) {
    for (const [k, ts] of recentMatchIds) {
      if (now - ts >= RECENT_MATCH_TTL_MS) recentMatchIds.delete(k);
    }
  }
  return false;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = isOriginAllowed(origin, env);

    if (request.method === 'OPTIONS') {
      if (!allowed) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed.' }, 405, allowed ? origin : '');
    }

    if (!allowed) {
      return jsonResponse({ error: 'Origin not allowed.' }, 403, '');
    }

    const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (isRateLimited(clientIp)) {
      return jsonResponse(
        { error: 'Too many Discord posts. Please wait a moment.' },
        429,
        origin
      );
    }

    const rawText = await request.text();
    if (rawText.length > 16_384) {
      return jsonResponse({ error: 'Request payload is too large.' }, 413, origin);
    }

    let parsedBody;
    try {
      parsedBody = JSON.parse(rawText);
    } catch {
      return jsonResponse({ error: 'Invalid JSON payload.' }, 400, origin);
    }

    const payload = validateMatchResultPayload(parsedBody);
    if (!payload) {
      return jsonResponse({ error: 'Invalid match result data.' }, 400, origin);
    }

    const webhookUrl = (env.DISCORD_WEBHOOK_URL || '').trim();
    if (!webhookUrl) {
      return jsonResponse(
        { error: 'Discord webhook is not configured on this relay yet.' },
        503,
        origin
      );
    }
    if (!isValidDiscordWebhookUrl(webhookUrl)) {
      return jsonResponse(
        { error: 'Configured Discord webhook URL is invalid.' },
        500,
        origin
      );
    }

    if (wasMatchRecentlyPosted(payload.matchId)) {
      return jsonResponse({ ok: true, duplicate: true }, 200, origin);
    }

    try {
      const discordRes = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildEmbedBody(payload)),
      });

      if (!discordRes.ok) {
        if (discordRes.status === 429) {
          return jsonResponse(
            { error: 'Discord is rate-limiting posts right now. Try again shortly.' },
            429,
            origin
          );
        }
        return jsonResponse(
          { error: 'Discord rejected the match result webhook request.' },
          502,
          origin
        );
      }

      recentMatchIds.set(payload.matchId, Date.now());
      return jsonResponse({ ok: true }, 200, origin);
    } catch {
      return jsonResponse(
        { error: 'Failed to reach Discord. Please try again.' },
        502,
        origin
      );
    }
  },
};
