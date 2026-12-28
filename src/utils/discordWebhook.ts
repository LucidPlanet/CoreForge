export const DISCORD_EMBED_COLOR_SKY = 0x38bdf8;
export const DISCORD_MATCH_RESULT_API_PATH = '/api/discord/match-result';

export const MAX_PLAYER_NAME_LENGTH = 64;
export const MAX_LEADER_NAME_LENGTH = 80;
export const MAX_MATCH_ID_LENGTH = 96;
export const MAX_DURATION_SECONDS = 86_400; // 24 hours
export const MAX_TURNS = 999;

export interface MatchResultWebhookPayload {
  matchId: string;
  winnerName: string;
  loserName: string;
  playerOneName: string;
  playerOneLeader: string;
  playerTwoName: string;
  playerTwoLeader: string;
  durationSeconds: number;
  turns: number;
}

export interface DiscordEmbedPayload {
  allowed_mentions: { parse: [] };
  embeds: Array<{
    color: number;
    author: { name: string };
    title: string;
    description: string;
    fields: Array<{
      name: string;
      value: string;
      inline: boolean;
    }>;
  }>;
}

function cleanSingleLineText(value: unknown, maxLength: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const normalized = value.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!normalized) return fallback;
  return normalized.slice(0, maxLength);
}

/**
 * Escapes Discord markdown and mention characters so player or card names
 * cannot inject formatting, links, or unexpected mentions.
 */
export function escapeDiscordMarkdown(text: string): string {
  return text.replace(/([\\*_~`|><@])/g, '\\$1');
}

export function formatMatchDuration(durationSeconds: number): string {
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

export function validateMatchResultPayload(raw: unknown): MatchResultWebhookPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const rawMatchId = typeof obj.matchId === 'string' ? obj.matchId.trim() : '';
  const matchId = rawMatchId
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, MAX_MATCH_ID_LENGTH);
  if (!matchId) return null;

  const winnerName = cleanSingleLineText(obj.winnerName, MAX_PLAYER_NAME_LENGTH, '');
  const loserName = cleanSingleLineText(obj.loserName, MAX_PLAYER_NAME_LENGTH, '');
  const playerOneName = cleanSingleLineText(obj.playerOneName, MAX_PLAYER_NAME_LENGTH, '');
  const playerTwoName = cleanSingleLineText(obj.playerTwoName, MAX_PLAYER_NAME_LENGTH, '');
  if (!winnerName || !loserName || !playerOneName || !playerTwoName) return null;

  const playerOneLeader = cleanSingleLineText(
    obj.playerOneLeader,
    MAX_LEADER_NAME_LENGTH,
    'Unknown'
  );
  const playerTwoLeader = cleanSingleLineText(
    obj.playerTwoLeader,
    MAX_LEADER_NAME_LENGTH,
    'Unknown'
  );

  if (typeof obj.durationSeconds !== 'number' || !Number.isFinite(obj.durationSeconds)) {
    return null;
  }
  const durationSeconds = Math.round(obj.durationSeconds);
  if (durationSeconds < 0 || durationSeconds > MAX_DURATION_SECONDS) return null;

  if (typeof obj.turns !== 'number' || !Number.isFinite(obj.turns)) {
    return null;
  }
  const turns = Math.round(obj.turns);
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

export function buildDiscordMatchResultEmbed(
  payload: MatchResultWebhookPayload
): DiscordEmbedPayload {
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

/**
 * Validates that a configured webhook URL points strictly to an HTTPS Discord webhook endpoint.
 */
export function isValidDiscordWebhookUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let parsed: URL;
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

export function getDiscordProxyEndpoint(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_DISCORD_PROXY_URL as string | undefined)?.trim()
      : '';
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  return DISCORD_MATCH_RESULT_API_PATH;
}

export interface PostDiscordResultOutcome {
  ok: boolean;
  error?: string;
}

export async function postMatchResultToDiscord(
  payload: MatchResultWebhookPayload
): Promise<PostDiscordResultOutcome> {
  const endpoint = getDiscordProxyEndpoint();
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (response.ok) {
      return { ok: true };
    }

    let message = 'Could not post match result to Discord.';
    try {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body?.error === 'string' && body.error.trim()) {
        message = body.error.trim();
      }
    } catch {
      // Keep default message
    }
    return { ok: false, error: message };
  } catch {
    return {
      ok: false,
      error: 'Unable to reach Discord relay. Check your connection and try again.',
    };
  }
}
