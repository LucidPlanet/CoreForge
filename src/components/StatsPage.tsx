import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Cpu,
  Download,
  Flame,
  Globe,
  Play,
  RotateCcw,
  Shield,
  Swords,
  Trash2,
  Trophy,
  Upload,
  Zap,
} from 'lucide-react';
import { CardVisual, ClassIcon } from '@/src/components/CardVisual';
import { ReplayImportModal } from '@/src/components/play/ReplayViewer';
import { getCardById } from '@/src/data/cardCatalog';
import { CoreForgeReplay, downloadReplayFile } from '@/src/utils/replayStorage';
import { PlayerStats } from '@/src/utils/statsStorage';

interface StatsPageProps {
  stats: PlayerStats;
  savedReplays: CoreForgeReplay[];
  onWatchReplay: (replay: CoreForgeReplay) => void;
  onImportReplay: (replay: CoreForgeReplay) => void;
  onDeleteReplay: (replayId: string) => void;
  onResetStats: () => void;
  onPlayCpu: () => void;
  onPlayOnline: () => void;
}

function formatWinRate(wins: number, total: number): string {
  if (total === 0) return '0%';
  return `${Math.round((wins / total) * 100)}%`;
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const StatsPage: React.FC<StatsPageProps> = ({
  stats,
  savedReplays,
  onWatchReplay,
  onImportReplay,
  onDeleteReplay,
  onResetStats,
  onPlayCpu,
  onPlayOnline,
}) => {
  const [historyFilter, setHistoryFilter] = useState<'all' | 'cpu' | 'online'>('all');
  const [confirmReset, setConfirmReset] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const replayById = useMemo(() => {
    const map = new Map<string, CoreForgeReplay>();
    for (const r of savedReplays) {
      map.set(r.id, r);
    }
    return map;
  }, [savedReplays]);

  const deckRows = useMemo(
    () =>
      Object.values(stats.deckStats).sort((a, b) => {
        if (b.games !== a.games) return b.games - a.games;
        return b.wins - a.wins;
      }),
    [stats.deckStats]
  );

  const leaderRows = useMemo(
    () =>
      Object.values(stats.leaderStats).sort((a, b) => {
        if (b.games !== a.games) return b.games - a.games;
        return b.wins - a.wins;
      }),
    [stats.leaderStats]
  );

  const filteredMatches = useMemo(() => {
    if (historyFilter === 'all') return stats.recentMatches;
    return stats.recentMatches.filter((m) => m.mode === historyFilter);
  }, [stats.recentMatches, historyFilter]);

  const avgTurns =
    stats.totalMatches > 0
      ? (stats.totalTurnsPlayed / stats.totalMatches).toFixed(1)
      : '—';

  const cpuWinPct =
    stats.cpuMatches > 0 ? Math.round((stats.cpuWins / stats.cpuMatches) * 100) : 0;
  const onlineWinPct =
    stats.onlineMatches > 0
      ? Math.round((stats.onlineWins / stats.onlineMatches) * 100)
      : 0;

  return (
    <div className="mx-auto max-w-[1320px] px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#14394f] pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">
            Career Ledger
          </p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-white">
            Match Statistics
          </h1>
          <p className="mt-1 text-sm text-sky-200/75">
            Automatic record tracking across CPU skirmishes and Online peer-to-peer matches.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-sky-400/50 bg-[#072030] px-3.5 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-300 hover:text-white whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5 text-sky-400" />
            Import Replay
          </button>

          {confirmReset ? (
            <div className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/35 px-3 py-1.5">
              <span className="text-xs font-medium text-rose-200">
                Clear all stats &amp; history?
              </span>
              <button
                type="button"
                onClick={() => {
                  onResetStats();
                  setConfirmReset(false);
                }}
                className="rounded-md bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-rose-500"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-md border border-[#255573] bg-[#041520] px-2.5 py-1 text-xs font-medium text-sky-100 hover:text-white"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={stats.totalMatches === 0}
              onClick={() => setConfirmReset(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#072030] px-3.5 text-xs font-semibold text-sky-200 transition-colors hover:border-rose-400/60 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Stats
            </button>
          )}
        </div>
      </div>

      {/* Empty State */}
      {stats.totalMatches === 0 ? (
        <div className="mt-8 rounded-2xl border border-[#14394f] bg-[#072030]/80 px-6 py-14 text-center">
          <BarChart3 className="mx-auto h-10 w-10 text-sky-400/60" />
          <h2 className="mt-3 text-xl font-bold text-white">No completed matches yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-sky-200/75">
            Finish a game against the CPU or an opponent online to start tracking your win
            rate, streaks, favorite leaders, deck records, and combat totals.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onPlayCpu}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-sky-500 px-5 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400"
            >
              <Cpu className="h-4 w-4" />
              Play vs CPU
            </button>
            <button
              type="button"
              onClick={onPlayOnline}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#1f4b66] bg-[#041520] px-5 text-xs font-semibold text-white transition-colors hover:border-sky-400"
            >
              <Globe className="h-4 w-4 text-sky-400" />
              Play Online
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          {/* Top KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#14394f] bg-[#072030] p-4">
              <div className="flex items-center justify-between text-xs font-medium text-sky-200/75">
                <span>Overall Record</span>
                <Trophy className="h-4 w-4 text-sky-400" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-3xl font-extrabold text-white tabular-nums">
                  {formatWinRate(stats.wins, stats.totalMatches)}
                </span>
                <span className="font-mono text-sm font-semibold text-sky-200 tabular-nums">
                  <span className="text-emerald-300">{stats.wins}W</span>
                  {' – '}
                  <span className="text-rose-300">{stats.losses}L</span>
                </span>
              </div>
              <p className="mt-1 text-xs text-sky-200/60 tabular-nums">
                {stats.totalMatches} total match{stats.totalMatches === 1 ? '' : 'es'} played
              </p>
            </div>

            <div className="rounded-xl border border-[#14394f] bg-[#072030] p-4">
              <div className="flex items-center justify-between text-xs font-medium text-sky-200/75">
                <span>Win Streak</span>
                <Flame className="h-4 w-4 text-sky-400" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-3xl font-extrabold text-white tabular-nums">
                  {stats.currentWinStreak}
                </span>
                <span className="font-mono text-xs font-semibold text-sky-300 tabular-nums">
                  Best: {stats.bestWinStreak}
                </span>
              </div>
              <p className="mt-1 text-xs text-sky-200/60">
                {stats.currentWinStreak > 0
                  ? 'Active streak — keep it rolling'
                  : 'Win your next game to start a streak'}
              </p>
            </div>

            <div className="rounded-xl border border-[#14394f] bg-[#072030] p-4">
              <div className="flex items-center justify-between text-xs font-medium text-sky-200/75">
                <span>Match Pace</span>
                <Zap className="h-4 w-4 text-sky-400" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-3xl font-extrabold text-white tabular-nums">
                  {avgTurns}
                </span>
                <span className="font-mono text-xs font-semibold text-emerald-300 tabular-nums">
                  Fastest Win: {stats.fastestWinTurns !== null ? `${stats.fastestWinTurns}T` : '—'}
                </span>
              </div>
              <p className="mt-1 text-xs text-sky-200/60 tabular-nums">
                Avg turns per match · {stats.totalTurnsPlayed} total turns
              </p>
            </div>

            <div className="rounded-xl border border-[#14394f] bg-[#072030] p-4">
              <div className="flex items-center justify-between text-xs font-medium text-sky-200/75">
                <span>Combat Totals</span>
                <Swords className="h-4 w-4 text-sky-400" />
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 pt-0.5">
                <div>
                  <div className="font-mono text-lg font-extrabold text-white tabular-nums">
                    {stats.totalCoreDamageDealt}
                  </div>
                  <div className="text-[10px] text-sky-200/65">Core Dmg</div>
                </div>
                <div>
                  <div className="font-mono text-lg font-extrabold text-white tabular-nums">
                    {stats.totalCharactersDefeated}
                  </div>
                  <div className="text-[10px] text-sky-200/65">Defeated</div>
                </div>
                <div>
                  <div className="font-mono text-lg font-extrabold text-white tabular-nums">
                    {stats.totalCardsPlayed}
                  </div>
                  <div className="text-[10px] text-sky-200/65">Played</div>
                </div>
              </div>
            </div>
          </div>

          {/* Mode Breakdown */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-[#14394f] bg-[#072030] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Cpu className="h-4 w-4 text-sky-400" />
                  Solo vs CPU
                </div>
                <span className="font-mono text-xs text-sky-200 tabular-nums">
                  {stats.cpuWins}W – {stats.cpuMatches - stats.cpuWins}L ({cpuWinPct}%)
                </span>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#041520]">
                <div
                  className="h-full rounded-full bg-sky-400 transition-all"
                  style={{ width: `${cpuWinPct}%` }}
                />
              </div>
            </div>

            <div className="rounded-xl border border-[#14394f] bg-[#072030] p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Globe className="h-4 w-4 text-sky-400" />
                  Online Peer-to-Peer
                </div>
                <span className="font-mono text-xs text-sky-200 tabular-nums">
                  {stats.onlineWins}W – {stats.onlineMatches - stats.onlineWins}L ({onlineWinPct}%)
                </span>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#041520]">
                <div
                  className="h-full rounded-full bg-emerald-400 transition-all"
                  style={{ width: `${onlineWinPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Deck & Leader Breakdown */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* By Deck */}
            <section className="rounded-xl border border-[#14394f] bg-[#072030] p-5">
              <div className="flex items-center justify-between border-b border-[#14394f] pb-3">
                <h2 className="text-sm font-bold uppercase tracking-wider text-sky-200">
                  Performance by Deck
                </h2>
                <span className="font-mono text-xs text-sky-200/60 tabular-nums">
                  {deckRows.length} deck{deckRows.length === 1 ? '' : 's'}
                </span>
              </div>

              {deckRows.length === 0 ? (
                <p className="py-6 text-center text-xs text-sky-200/65">
                  No deck records yet.
                </p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {deckRows.slice(0, 8).map((row) => {
                    const leaderCard = row.leaderId ? getCardById(row.leaderId) : undefined;
                    const rate = row.games > 0 ? Math.round((row.wins / row.games) * 100) : 0;
                    return (
                      <div
                        key={row.deckId}
                        className="flex items-center gap-3 rounded-lg border border-[#14394f] bg-[#041520]/80 p-2.5"
                      >
                        {leaderCard ? (
                          <div className="w-9 shrink-0">
                            <CardVisual card={leaderCard} size="sm" />
                          </div>
                        ) : (
                          <div className="flex h-12 w-9 shrink-0 items-center justify-center rounded border border-[#1f4b66] bg-[#072030]">
                            <Shield className="h-4 w-4 text-sky-400/60" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-semibold text-white">
                              {row.deckName}
                            </p>
                            <span className="font-mono text-xs font-bold text-sky-300 tabular-nums shrink-0">
                              {rate}%
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[11px] text-sky-200/70 tabular-nums">
                            <span>
                              {row.games} game{row.games === 1 ? '' : 's'} ·{' '}
                              <span className="text-emerald-300">{row.wins}W</span> –{' '}
                              <span className="text-rose-300">{row.losses}L</span>
                            </span>
                            <span className="truncate">{leaderCard?.name ?? 'Unknown Leader'}</span>
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#082233]">
                            <div
                              className="h-full rounded-full bg-sky-400"
                              style={{ width: `${rate}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* By Leader */}
            <section className="rounded-xl border border-[#14394f] bg-[#072030] p-5">
              <div className="flex items-center justify-between border-b border-[#14394f] pb-3">
                <h2 className="text-sm font-bold uppercase tracking-wider text-sky-200">
                  Performance by Leader
                </h2>
                <span className="font-mono text-xs text-sky-200/60 tabular-nums">
                  {leaderRows.length} leader{leaderRows.length === 1 ? '' : 's'}
                </span>
              </div>

              {leaderRows.length === 0 ? (
                <p className="py-6 text-center text-xs text-sky-200/65">
                  No leader records yet.
                </p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {leaderRows.slice(0, 8).map((row) => {
                    const card = getCardById(row.leaderId);
                    const rate = row.games > 0 ? Math.round((row.wins / row.games) * 100) : 0;
                    return (
                      <div
                        key={row.leaderId}
                        className="flex items-center gap-3 rounded-lg border border-[#14394f] bg-[#041520]/80 p-2.5"
                      >
                        {card ? (
                          <div className="w-9 shrink-0">
                            <CardVisual card={card} size="sm" />
                          </div>
                        ) : (
                          <div className="flex h-12 w-9 shrink-0 items-center justify-center rounded border border-[#1f4b66] bg-[#072030] font-mono text-[10px] text-sky-300">
                            {row.leaderId}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              {card?.class && (
                                <ClassIcon
                                  characterClass={card.class}
                                  className="h-4 w-4 shrink-0"
                                />
                              )}
                              <p className="truncate text-sm font-semibold text-white">
                                {card?.name ?? `Leader #${row.leaderId}`}
                              </p>
                            </div>
                            <span className="font-mono text-xs font-bold text-sky-300 tabular-nums shrink-0">
                              {rate}%
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[11px] text-sky-200/70 tabular-nums">
                            <span>
                              {row.games} game{row.games === 1 ? '' : 's'} ·{' '}
                              <span className="text-emerald-300">{row.wins}W</span> –{' '}
                              <span className="text-rose-300">{row.losses}L</span>
                            </span>
                            <span className="truncate">{card?.series ?? 'Core'}</span>
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#082233]">
                            <div
                              className="h-full rounded-full bg-emerald-400"
                              style={{ width: `${rate}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Recent Match History */}
          <section className="rounded-xl border border-[#14394f] bg-[#072030] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#14394f] pb-3">
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wider text-sky-200">
                  Recent Match History
                </h2>
                <p className="mt-0.5 text-xs text-sky-200/60 tabular-nums">
                  Showing {filteredMatches.length} of {stats.recentMatches.length} recent games
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-[#1f4b66] bg-[#041520] p-0.5 text-xs">
                {(['all', 'cpu', 'online'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setHistoryFilter(tab)}
                    className={`rounded-md px-3 py-1 font-semibold capitalize transition-colors ${
                      historyFilter === tab
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-sky-200/75 hover:text-white'
                    }`}
                  >
                    {tab === 'cpu' ? 'CPU' : tab}
                  </button>
                ))}
              </div>
            </div>

            {filteredMatches.length === 0 ? (
              <p className="py-8 text-center text-xs text-sky-200/65">
                No matches recorded in this mode yet.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-[#14394f]/80">
                {filteredMatches.map((match) => {
                  const isWin = match.result === 'win';
                  return (
                    <div
                      key={match.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                    >
                      <div className="flex min-w-[220px] flex-1 items-center gap-3">
                        <span
                          className={`w-14 shrink-0 font-mono text-[11px] font-extrabold uppercase tracking-wider ${
                            isWin ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {isWin ? 'Victory' : 'Defeat'}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 font-semibold text-white">
                            <span className="truncate">{match.playerDeckName}</span>
                            <span className="text-sky-200/50">vs</span>
                            <span className="truncate text-sky-200">
                              {match.opponentName} ({match.opponentDeckName})
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-sky-200/65 tabular-nums">
                            <span className="uppercase text-sky-300/85">
                              {match.mode === 'cpu' ? 'CPU' : 'Online'}
                            </span>
                            <span>·</span>
                            <span>
                              HP {match.playerFinalHealth}–{match.opponentFinalHealth}
                            </span>
                            <span>·</span>
                            <span>{match.turns} turns</span>
                            <span>·</span>
                            <span>{formatDuration(match.durationSeconds)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-right text-[11px] text-sky-200/70 tabular-nums">
                        <span className="hidden sm:inline">
                          {match.cardsPlayed} played · {match.coreDamageDealt} dmg ·{' '}
                          {match.charactersDefeated} KO
                        </span>
                        <span className="text-sky-200/55">
                          {formatShortDate(match.playedAt)}
                        </span>
                        {(() => {
                          const replay = replayById.get(match.id);
                          if (!replay) return null;
                          return (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onWatchReplay(replay)}
                                className="inline-flex h-7 items-center gap-1 rounded-md bg-sky-500 px-2.5 text-[11px] font-bold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap"
                                title="Watch full match replay"
                              >
                                <Play className="h-3 w-3" />
                                Watch
                              </button>
                              <button
                                type="button"
                                onClick={() => downloadReplayFile(replay)}
                                className="inline-flex h-7 items-center gap-1 rounded-md border border-[#1f4b66] bg-[#041520] px-2.5 text-[11px] font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap"
                                title="Export replay JSON file"
                              >
                                <Download className="h-3 w-3 text-sky-400" />
                                Export
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Saved Replays Library (especially helpful for imported replays or if stats were cleared) */}
      {savedReplays.length > 0 && (
        <section className="mt-6 rounded-xl border border-[#14394f] bg-[#072030] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#14394f] pb-3">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-sky-200">
                Saved Match Replays
              </h2>
              <p className="mt-0.5 text-xs text-sky-200/60 tabular-nums">
                {savedReplays.length} stored replay{savedReplays.length === 1 ? '' : 's'} ready for playback or export
              </p>
            </div>
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#041520] px-3 text-xs font-semibold text-sky-100 hover:border-sky-400 hover:text-white whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5 text-sky-400" />
              Load .json File
            </button>
          </div>
          <div className="mt-3 divide-y divide-[#14394f]/80">
            {savedReplays.map((replay) => {
              const p1Won = replay.summary.winnerId === 'player1';
              const winnerLabel = replay.summary.winnerId
                ? p1Won
                  ? replay.setup.player1Name
                  : replay.setup.player2Name
                : 'Unfinished';
              return (
                <div
                  key={replay.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold text-white">
                      <span>{replay.setup.player1Name}</span>
                      <span className="text-sky-200/50">({replay.summary.player1DeckName})</span>
                      <span className="text-sky-300/70">vs</span>
                      <span>{replay.setup.player2Name}</span>
                      <span className="text-sky-200/50">({replay.summary.player2DeckName})</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-sky-200/65 tabular-nums">
                      <span className="uppercase text-sky-300/85">
                        {replay.mode === 'cpu' ? 'CPU' : 'Online'}
                      </span>
                      <span>·</span>
                      <span>Winner: {winnerLabel}</span>
                      <span>·</span>
                      <span>
                        HP {replay.summary.player1FinalHealth}–{replay.summary.player2FinalHealth}
                      </span>
                      <span>·</span>
                      <span>{replay.summary.turns} turns</span>
                      <span>·</span>
                      <span>{replay.actions.length} steps</span>
                      <span>·</span>
                      <span>{formatShortDate(replay.recordedAt)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onWatchReplay(replay)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-sky-500 px-3 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Watch
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadReplayFile(replay)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#041520] px-3 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5 text-sky-400" />
                      Export
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteReplay(replay.id)}
                      aria-label="Delete saved replay"
                      title="Delete replay"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#1f4b66] bg-[#041520] text-sky-200/70 transition-colors hover:border-rose-400/60 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <ReplayImportModal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImportReplay={(replay) => {
          onImportReplay(replay);
          onWatchReplay(replay);
        }}
      />
    </div>
  );
};
