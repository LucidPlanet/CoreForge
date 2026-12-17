import { CardId } from '@/src/engine/types';

export interface DeckStatRecord {
  deckId: string;
  deckName: string;
  leaderId: CardId | null;
  games: number;
  wins: number;
  losses: number;
  lastPlayedAt: string;
}

export interface LeaderStatRecord {
  leaderId: CardId;
  games: number;
  wins: number;
  losses: number;
}

export interface MatchHistoryEntry {
  id: string;
  playedAt: string;
  mode: 'cpu' | 'online';
  result: 'win' | 'loss';
  turns: number;
  durationSeconds: number;
  playerDeckName: string;
  playerLeaderId: CardId | null;
  opponentName: string;
  opponentDeckName: string;
  opponentLeaderId: CardId | null;
  playerFinalHealth: number;
  opponentFinalHealth: number;
  cardsPlayed: number;
  coreDamageDealt: number;
  charactersDefeated: number;
}

export interface PlayerStats {
  totalMatches: number;
  wins: number;
  losses: number;
  cpuMatches: number;
  cpuWins: number;
  onlineMatches: number;
  onlineWins: number;
  currentWinStreak: number;
  bestWinStreak: number;
  totalTurnsPlayed: number;
  totalCardsPlayed: number;
  totalCoreDamageDealt: number;
  totalCharactersDefeated: number;
  fastestWinTurns: number | null;
  deckStats: Record<string, DeckStatRecord>;
  leaderStats: Record<string, LeaderStatRecord>;
  recentMatches: MatchHistoryEntry[];
}

const STATS_STORAGE_KEY = 'core_forge_stats_v1';
const MAX_RECENT_MATCHES = 40;

export function createEmptyStats(): PlayerStats {
  return {
    totalMatches: 0,
    wins: 0,
    losses: 0,
    cpuMatches: 0,
    cpuWins: 0,
    onlineMatches: 0,
    onlineWins: 0,
    currentWinStreak: 0,
    bestWinStreak: 0,
    totalTurnsPlayed: 0,
    totalCardsPlayed: 0,
    totalCoreDamageDealt: 0,
    totalCharactersDefeated: 0,
    fastestWinTurns: null,
    deckStats: {},
    leaderStats: {},
    recentMatches: [],
  };
}

function asNonNegativeInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

export function sanitizeStats(raw: unknown): PlayerStats {
  if (!raw || typeof raw !== 'object') {
    return createEmptyStats();
  }
  const obj = raw as Record<string, unknown>;

  const deckStats: Record<string, DeckStatRecord> = {};
  if (obj.deckStats && typeof obj.deckStats === 'object') {
    for (const [key, val] of Object.entries(obj.deckStats as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const d = val as Record<string, unknown>;
      deckStats[key] = {
        deckId: typeof d.deckId === 'string' ? d.deckId : key,
        deckName: typeof d.deckName === 'string' ? d.deckName : 'Deck',
        leaderId: typeof d.leaderId === 'string' ? d.leaderId : null,
        games: asNonNegativeInt(d.games),
        wins: asNonNegativeInt(d.wins),
        losses: asNonNegativeInt(d.losses),
        lastPlayedAt: typeof d.lastPlayedAt === 'string' ? d.lastPlayedAt : new Date().toISOString(),
      };
    }
  }

  const leaderStats: Record<string, LeaderStatRecord> = {};
  if (obj.leaderStats && typeof obj.leaderStats === 'object') {
    for (const [key, val] of Object.entries(obj.leaderStats as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const l = val as Record<string, unknown>;
      leaderStats[key] = {
        leaderId: typeof l.leaderId === 'string' ? l.leaderId : key,
        games: asNonNegativeInt(l.games),
        wins: asNonNegativeInt(l.wins),
        losses: asNonNegativeInt(l.losses),
      };
    }
  }

  const recentMatches: MatchHistoryEntry[] = Array.isArray(obj.recentMatches)
    ? obj.recentMatches
        .filter((item): item is MatchHistoryEntry => {
          if (!item || typeof item !== 'object') return false;
          const m = item as Record<string, unknown>;
          return (
            typeof m.id === 'string' &&
            typeof m.playedAt === 'string' &&
            (m.mode === 'cpu' || m.mode === 'online') &&
            (m.result === 'win' || m.result === 'loss')
          );
        })
        .slice(0, MAX_RECENT_MATCHES)
    : [];

  return {
    totalMatches: asNonNegativeInt(obj.totalMatches),
    wins: asNonNegativeInt(obj.wins),
    losses: asNonNegativeInt(obj.losses),
    cpuMatches: asNonNegativeInt(obj.cpuMatches),
    cpuWins: asNonNegativeInt(obj.cpuWins),
    onlineMatches: asNonNegativeInt(obj.onlineMatches),
    onlineWins: asNonNegativeInt(obj.onlineWins),
    currentWinStreak: asNonNegativeInt(obj.currentWinStreak),
    bestWinStreak: asNonNegativeInt(obj.bestWinStreak),
    totalTurnsPlayed: asNonNegativeInt(obj.totalTurnsPlayed),
    totalCardsPlayed: asNonNegativeInt(obj.totalCardsPlayed),
    totalCoreDamageDealt: asNonNegativeInt(obj.totalCoreDamageDealt),
    totalCharactersDefeated: asNonNegativeInt(obj.totalCharactersDefeated),
    fastestWinTurns:
      typeof obj.fastestWinTurns === 'number' && obj.fastestWinTurns > 0
        ? Math.floor(obj.fastestWinTurns)
        : null,
    deckStats,
    leaderStats,
    recentMatches,
  };
}

export function loadPlayerStats(): PlayerStats {
  try {
    const raw = window.localStorage.getItem(STATS_STORAGE_KEY);
    if (!raw) return createEmptyStats();
    return sanitizeStats(JSON.parse(raw));
  } catch {
    return createEmptyStats();
  }
}

export function persistPlayerStats(stats: PlayerStats): void {
  try {
    window.localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota errors
  }
}

export function recordMatchResult(
  prev: PlayerStats,
  entry: Omit<MatchHistoryEntry, 'id' | 'playedAt'> & {
    id?: string;
    playedAt?: string;
    playerDeckId: string;
  }
): PlayerStats {
  const matchId = entry.id ?? `match_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  if (prev.recentMatches.some((m) => m.id === matchId)) {
    return prev;
  }

  const playedAt = entry.playedAt ?? new Date().toISOString();
  const isWin = entry.result === 'win';
  const nextStreak = isWin ? prev.currentWinStreak + 1 : 0;
  const bestStreak = Math.max(prev.bestWinStreak, nextStreak);
  const fastestWinTurns = isWin
    ? prev.fastestWinTurns === null
      ? entry.turns
      : Math.min(prev.fastestWinTurns, entry.turns)
    : prev.fastestWinTurns;

  const existingDeck = prev.deckStats[entry.playerDeckId];
  const nextDeckStats: Record<string, DeckStatRecord> = {
    ...prev.deckStats,
    [entry.playerDeckId]: {
      deckId: entry.playerDeckId,
      deckName: entry.playerDeckName,
      leaderId: entry.playerLeaderId,
      games: (existingDeck?.games ?? 0) + 1,
      wins: (existingDeck?.wins ?? 0) + (isWin ? 1 : 0),
      losses: (existingDeck?.losses ?? 0) + (isWin ? 0 : 1),
      lastPlayedAt: playedAt,
    },
  };

  const nextLeaderStats: Record<string, LeaderStatRecord> = { ...prev.leaderStats };
  if (entry.playerLeaderId) {
    const existingLeader = prev.leaderStats[entry.playerLeaderId];
    nextLeaderStats[entry.playerLeaderId] = {
      leaderId: entry.playerLeaderId,
      games: (existingLeader?.games ?? 0) + 1,
      wins: (existingLeader?.wins ?? 0) + (isWin ? 1 : 0),
      losses: (existingLeader?.losses ?? 0) + (isWin ? 0 : 1),
    };
  }

  const historyItem: MatchHistoryEntry = {
    id: matchId,
    playedAt,
    mode: entry.mode,
    result: entry.result,
    turns: entry.turns,
    durationSeconds: entry.durationSeconds,
    playerDeckName: entry.playerDeckName,
    playerLeaderId: entry.playerLeaderId,
    opponentName: entry.opponentName,
    opponentDeckName: entry.opponentDeckName,
    opponentLeaderId: entry.opponentLeaderId,
    playerFinalHealth: entry.playerFinalHealth,
    opponentFinalHealth: entry.opponentFinalHealth,
    cardsPlayed: entry.cardsPlayed,
    coreDamageDealt: entry.coreDamageDealt,
    charactersDefeated: entry.charactersDefeated,
  };

  return {
    totalMatches: prev.totalMatches + 1,
    wins: prev.wins + (isWin ? 1 : 0),
    losses: prev.losses + (isWin ? 0 : 1),
    cpuMatches: prev.cpuMatches + (entry.mode === 'cpu' ? 1 : 0),
    cpuWins: prev.cpuWins + (entry.mode === 'cpu' && isWin ? 1 : 0),
    onlineMatches: prev.onlineMatches + (entry.mode === 'online' ? 1 : 0),
    onlineWins: prev.onlineWins + (entry.mode === 'online' && isWin ? 1 : 0),
    currentWinStreak: nextStreak,
    bestWinStreak: bestStreak,
    totalTurnsPlayed: prev.totalTurnsPlayed + entry.turns,
    totalCardsPlayed: prev.totalCardsPlayed + entry.cardsPlayed,
    totalCoreDamageDealt: prev.totalCoreDamageDealt + entry.coreDamageDealt,
    totalCharactersDefeated: prev.totalCharactersDefeated + entry.charactersDefeated,
    fastestWinTurns,
    deckStats: nextDeckStats,
    leaderStats: nextLeaderStats,
    recentMatches: [historyItem, ...prev.recentMatches].slice(0, MAX_RECENT_MATCHES),
  };
}
