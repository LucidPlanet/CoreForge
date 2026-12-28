import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  buildDiscordMatchResultEmbed,
  isValidDiscordWebhookUrl,
  validateMatchResultPayload,
} from './src/utils/discordWebhook.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const DIST_DIR = path.resolve(import.meta.dirname, 'dist');
const INDEX_HTML_PATH = path.resolve(DIST_DIR, 'index.html');

const ALLOWED_ICE_PREFIXES = ['turn:', 'turns:', 'stun:', 'stuns:'];
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 30;
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

const DISCORD_RATE_LIMIT_MAX_REQUESTS = 6;
const discordRateLimitBuckets = new Map<string, { count: number; resetAt: number }>();
const RECENT_MATCH_TTL_MS = 10 * 60_000;
const recentMatchIds = new Map<string, number>();

function isRateLimited(clientKey: string): boolean {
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

function isDiscordRateLimited(clientKey: string): boolean {
  const now = Date.now();
  const entry = discordRateLimitBuckets.get(clientKey);
  if (!entry || now >= entry.resetAt) {
    if (discordRateLimitBuckets.size > 5_000) {
      for (const [k, v] of discordRateLimitBuckets) {
        if (now >= v.resetAt) discordRateLimitBuckets.delete(k);
      }
    }
    discordRateLimitBuckets.set(clientKey, {
      count: 1,
      resetAt: now + RATE_LIMIT_WINDOW_MS,
    });
    return false;
  }
  if (entry.count >= DISCORD_RATE_LIMIT_MAX_REQUESTS) {
    return true;
  }
  entry.count += 1;
  return false;
}

function wasMatchRecentlyPosted(matchId: string): boolean {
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

function isSameOriginOrAllowed(req: express.Request): boolean {
  const originHeader = req.get('origin');
  if (!originHeader) {
    // Allow direct same-origin server/curl checks only if no cross-site origin header is sent.
    return true;
  }
  let originHost = '';
  try {
    originHost = new URL(originHeader).host.toLowerCase();
  } catch {
    return false;
  }

  const forwardedHost = (req.get('x-forwarded-host') || '').split(',')[0].trim().toLowerCase();
  const hostHeader = (req.get('host') || '').toLowerCase();
  if (originHost && (originHost === forwardedHost || originHost === hostHeader)) {
    return true;
  }

  const extraOrigins = stripOuterQuotes(process.env.DISCORD_ALLOWED_ORIGINS || '')
    .split(/[,;\s]+/)
    .map((o) => o.trim().toLowerCase())
    .filter(Boolean);
  return extraOrigins.includes(originHeader.toLowerCase());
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

function getRuntimeTurnIceServers(): RTCIceServer[] {
  const rawUrls = stripOuterQuotes(process.env.TURN_URLS || process.env.VITE_TURN_URLS || '')
    .split(/[,;\n]+/)
    .map((u) => stripOuterQuotes(u))
    .filter((u) => {
      if (!u) return false;
      const lower = u.toLowerCase();
      return ALLOWED_ICE_PREFIXES.some((prefix) => lower.startsWith(prefix));
    });

  if (rawUrls.length === 0) {
    return [];
  }

  const username = stripOuterQuotes(process.env.TURN_USERNAME || process.env.VITE_TURN_USERNAME || '');
  const credential = stripOuterQuotes(
    process.env.TURN_CREDENTIAL || process.env.VITE_TURN_CREDENTIAL || ''
  );

  // Emit one RTCIceServer per URL so mobile Safari/WebKit and older Android WebViews
  // do not drop mixed turn:/turns:/?transport=tcp entries inside a single urls array.
  return rawUrls.map((url) => {
    const server: RTCIceServer = { urls: url };
    const lower = url.toLowerCase();
    const needsAuth = lower.startsWith('turn:') || lower.startsWith('turns:');
    if (needsAuth && username) server.username = username;
    if (needsAuth && credential) server.credential = credential;
    return server;
  });
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  app.get('/api/turn-config', (req, res) => {
    const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
    if (isRateLimited(clientKey)) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }

    const iceServers = getRuntimeTurnIceServers();
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.json({
      hasTurn: iceServers.length > 0,
      iceServers,
    });
  });

  app.post('/api/discord/match-result', express.json({ limit: '16kb' }), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (!isSameOriginOrAllowed(req)) {
      res.status(403).json({ error: 'Origin not allowed.' });
      return;
    }

    const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
    if (isDiscordRateLimited(clientKey)) {
      res.status(429).json({ error: 'Too many Discord posts. Please wait a moment.' });
      return;
    }

    const payload = validateMatchResultPayload(req.body);
    if (!payload) {
      res.status(400).json({ error: 'Invalid match result data.' });
      return;
    }

    const webhookUrl = stripOuterQuotes(process.env.DISCORD_WEBHOOK_URL || '');
    if (!webhookUrl) {
      res.status(503).json({ error: 'Discord webhook is not configured on this server yet.' });
      return;
    }
    if (!isValidDiscordWebhookUrl(webhookUrl)) {
      res.status(500).json({ error: 'Configured Discord webhook URL is invalid.' });
      return;
    }

    if (wasMatchRecentlyPosted(payload.matchId)) {
      res.json({ ok: true, duplicate: true });
      return;
    }

    try {
      const embedBody = buildDiscordMatchResultEmbed(payload);
      const discordRes = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(embedBody),
      });

      if (!discordRes.ok) {
        if (discordRes.status === 429) {
          res.status(429).json({ error: 'Discord is rate-limiting posts right now. Try again shortly.' });
          return;
        }
        res.status(502).json({ error: 'Discord rejected the match result webhook request.' });
        return;
      }

      recentMatchIds.set(payload.matchId, Date.now());
      res.json({ ok: true });
    } catch {
      res.status(502).json({ error: 'Failed to reach Discord. Please try again.' });
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  if (IS_PROD && fs.existsSync(INDEX_HTML_PATH)) {
    app.use(express.static(DIST_DIR));
    app.get('*', (_req, res) => {
      res.sendFile(INDEX_HTML_PATH);
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
