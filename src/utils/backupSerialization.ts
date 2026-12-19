import { Deck } from '@/src/engine/types';
import {
  UserPreferences,
  sanitizePreferences,
} from '@/src/utils/preferencesStorage';
import {
  DeckStatRecord,
  LeaderStatRecord,
  PlayerStats,
  sanitizeStats,
} from '@/src/utils/statsStorage';

export const BACKUP_FORMAT = 'core-forge-backup' as const;
export const BACKUP_VERSION = 1 as const;

export interface CoreForgeBackupPayload {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  preferences: UserPreferences;
  savedDecks: Deck[];
  stats: PlayerStats;
}

function sanitizeDeckList(raw: unknown): Deck[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Deck => {
      if (!item || typeof item !== 'object') return false;
      const d = item as Record<string, unknown>;
      return (
        typeof d.id === 'string' &&
        typeof d.name === 'string' &&
        (d.leaderId === null || typeof d.leaderId === 'string') &&
        Array.isArray(d.entries)
      );
    })
    .map((d) => ({
      id: d.id,
      name: d.name,
      leaderId: d.leaderId ?? null,
      entries: d.entries
        .filter(
          (e) =>
            e &&
            typeof e === 'object' &&
            typeof e.cardId === 'string' &&
            typeof e.quantity === 'number' &&
            e.quantity > 0
        )
        .map((e) => ({ cardId: e.cardId, quantity: Math.floor(e.quantity) })),
      updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : new Date().toISOString(),
      ...(typeof d.folderId === 'string' && d.folderId.trim() ? { folderId: d.folderId } : {}),
    }));
}

export function serializeAllAppData(
  preferences: UserPreferences,
  savedDecks: Deck[],
  stats: PlayerStats
): string {
  const payload: CoreForgeBackupPayload = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    preferences,
    savedDecks,
    stats,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseAndValidateBackup(
  rawText: string
): { ok: true; data: CoreForgeBackupPayload } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText.trim());
  } catch {
    return { ok: false, error: 'Invalid JSON syntax. Please check the exported backup text.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Backup must be a JSON object.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.format !== BACKUP_FORMAT) {
    return {
      ok: false,
      error: `Unrecognized backup format. Expected "${BACKUP_FORMAT}".`,
    };
  }
  if (typeof obj.version !== 'number' || obj.version > BACKUP_VERSION) {
    return {
      ok: false,
      error: `Unsupported backup version (${String(obj.version)}).`,
    };
  }

  const data: CoreForgeBackupPayload = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt:
      typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    preferences: sanitizePreferences(obj.preferences),
    savedDecks: sanitizeDeckList(obj.savedDecks),
    stats: sanitizeStats(obj.stats),
  };

  return { ok: true, data };
}

export function mergeDecks(existing: Deck[], incoming: Deck[]): Deck[] {
  const byId = new Map<string, Deck>();
  for (const d of existing) {
    byId.set(d.id, d);
  }
  for (const d of incoming) {
    const prev = byId.get(d.id);
    if (!prev || new Date(d.updatedAt).getTime() >= new Date(prev.updatedAt).getTime()) {
      byId.set(d.id, d);
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export function mergeStats(existing: PlayerStats, incoming: PlayerStats): PlayerStats {
  const existingIds = new Set(existing.recentMatches.map((m) => m.id));
  const combinedMatches = [
    ...existing.recentMatches,
    ...incoming.recentMatches.filter((m) => !existingIds.has(m.id)),
  ]
    .sort((a, b) => new Date(b.playedAt).getTime() - new Date(a.playedAt).getTime())
    .slice(0, 40);

  const deckStats: Record<string, DeckStatRecord> = { ...existing.deckStats };
  for (const [k, v] of Object.entries(incoming.deckStats)) {
    const cur = deckStats[k];
    if (!cur) {
      deckStats[k] = v;
    } else {
      deckStats[k] = {
        ...cur,
        deckName: v.deckName,
        leaderId: v.leaderId ?? cur.leaderId,
        games: Math.max(cur.games, v.games),
        wins: Math.max(cur.wins, v.wins),
        losses: Math.max(cur.losses, v.losses),
        lastPlayedAt:
          new Date(v.lastPlayedAt).getTime() > new Date(cur.lastPlayedAt).getTime()
            ? v.lastPlayedAt
            : cur.lastPlayedAt,
      };
    }
  }

  const leaderStats: Record<string, LeaderStatRecord> = { ...existing.leaderStats };
  for (const [k, v] of Object.entries(incoming.leaderStats)) {
    const cur = leaderStats[k];
    if (!cur) {
      leaderStats[k] = v;
    } else {
      leaderStats[k] = {
        leaderId: cur.leaderId,
        games: Math.max(cur.games, v.games),
        wins: Math.max(cur.wins, v.wins),
        losses: Math.max(cur.losses, v.losses),
      };
    }
  }

  const fastestWin =
    existing.fastestWinTurns !== null && incoming.fastestWinTurns !== null
      ? Math.min(existing.fastestWinTurns, incoming.fastestWinTurns)
      : existing.fastestWinTurns ?? incoming.fastestWinTurns;

  return {
    totalMatches: Math.max(existing.totalMatches, incoming.totalMatches),
    wins: Math.max(existing.wins, incoming.wins),
    losses: Math.max(existing.losses, incoming.losses),
    cpuMatches: Math.max(existing.cpuMatches, incoming.cpuMatches),
    cpuWins: Math.max(existing.cpuWins, incoming.cpuWins),
    onlineMatches: Math.max(existing.onlineMatches, incoming.onlineMatches),
    onlineWins: Math.max(existing.onlineWins, incoming.onlineWins),
    currentWinStreak: Math.max(existing.currentWinStreak, incoming.currentWinStreak),
    bestWinStreak: Math.max(existing.bestWinStreak, incoming.bestWinStreak),
    totalTurnsPlayed: Math.max(existing.totalTurnsPlayed, incoming.totalTurnsPlayed),
    totalCardsPlayed: Math.max(existing.totalCardsPlayed, incoming.totalCardsPlayed),
    totalCoreDamageDealt: Math.max(
      existing.totalCoreDamageDealt,
      incoming.totalCoreDamageDealt
    ),
    totalCharactersDefeated: Math.max(
      existing.totalCharactersDefeated,
      incoming.totalCharactersDefeated
    ),
    fastestWinTurns: fastestWin,
    deckStats,
    leaderStats,
    recentMatches: combinedMatches,
  };
}
