import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Coins,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  Globe,
  Link2,
  Loader2,
  Minus,
  Play,
  Plus,
  Radio,
  RefreshCw,
  ShieldAlert,
  Timer,
  TimerOff,
  UserPlus,
  X,
} from 'lucide-react';
import { CardVisual, ClassIcon } from '@/src/components/CardVisual';
import { PlayerNameModal } from '@/src/components/PlayerNameModal';
import { getCardById } from '@/src/data/cardCatalog';
import { PRESET_DECKS } from '@/src/data/presetDecks';
import { validateDeck } from '@/src/engine/deckValidation';
import { CardId, Deck } from '@/src/engine/types';
import { normalizeRoomCode, usePeerMatch } from '@/src/p2p/usePeerMatch';
import {
  MAX_TURN_TIMER_SECONDS,
  MIN_TURN_TIMER_SECONDS,
  TURN_TIMER_STEP_SECONDS,
  formatTurnTimer,
  sanitizeTurnTimerSeconds,
} from '@/src/utils/preferencesStorage';
import {
  CustomRulesPanel,
  CustomRulesSummaryCard,
} from '@/src/components/play/CustomRulesPanel';
import {
  CustomMatchRules,
  loadSavedCustomRules,
  persistSavedCustomRules,
} from '@/src/engine/customRules';

type PeerMatchHandle = ReturnType<typeof usePeerMatch>;

interface OnlineLobbyViewProps {
  savedDecks: Deck[];
  peer: PeerMatchHandle;
  playerName: string;
  onSavePlayerName: (name: string) => void;
  initialRoomCode?: string;
  hideStarterDecks: boolean;
  onToggleHideStarterDecks: () => void;
  defaultTurnTimerSeconds: number;
  customMode?: boolean;
  onBackToModes?: () => void;
  onSwitchToCpu?: () => void;
  onHoverCard?: (cardId: CardId | null) => void;
}

export const OnlineLobbyView: React.FC<OnlineLobbyViewProps> = ({
  savedDecks,
  peer,
  playerName,
  onSavePlayerName,
  initialRoomCode = '',
  hideStarterDecks,
  onToggleHideStarterDecks,
  defaultTurnTimerSeconds,
  customMode = false,
  onBackToModes,
  onSwitchToCpu,
  onHoverCard,
}) => {
  const [tab, setTab] = useState<'host' | 'join'>(() =>
    normalizeRoomCode(initialRoomCode).length >= 4 ? 'join' : 'host'
  );
  const [namePromptIntent, setNamePromptIntent] = useState<
    null | 'entry' | 'host' | 'join' | 'start'
  >(null);
  const hasAutoPromptedRef = useRef(false);
  const [joinCodeInput, setJoinCodeInput] = useState<string>(() =>
    normalizeRoomCode(initialRoomCode)
  );
  const [firstPlayerChoice, setFirstPlayerChoice] = useState<'player1' | 'player2' | 'random'>(
    'random'
  );
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [lastEnabledTimerSeconds, setLastEnabledTimerSeconds] = useState<number>(() =>
    sanitizeTurnTimerSeconds(peer.roomTurnTimerSeconds ?? defaultTurnTimerSeconds)
  );
  const [hostCustomRules, setHostCustomRulesState] = useState<CustomMatchRules>(() =>
    peer.roomCustomRules ?? loadSavedCustomRules()
  );

  const handleHostCustomRulesChange = (next: CustomMatchRules) => {
    setHostCustomRulesState(next);
    persistSavedCustomRules(next);
    if (customMode) {
      peer.setHostCustomRules(next);
    }
  };

  useEffect(() => {
    if (peer.roomTurnTimerSeconds) {
      setLastEnabledTimerSeconds(sanitizeTurnTimerSeconds(peer.roomTurnTimerSeconds));
    }
  }, [peer.roomTurnTimerSeconds]);

  useEffect(() => {
    const normalized = normalizeRoomCode(initialRoomCode);
    if (normalized.length >= 4 && peer.status === 'idle') {
      setTab('join');
      setJoinCodeInput(normalized);
    }
  }, [initialRoomCode, peer.status]);

  const adjustHostTimer = (deltaSeconds: number) => {
    const base = peer.roomTurnTimerSeconds ?? lastEnabledTimerSeconds;
    const next = Math.max(
      MIN_TURN_TIMER_SECONDS,
      Math.min(MAX_TURN_TIMER_SECONDS, base + deltaSeconds)
    );
    setLastEnabledTimerSeconds(next);
    peer.setHostTurnTimer(next);
  };

  const validSaved = useMemo(
    () => savedDecks.filter((d) => validateDeck(d).isValid),
    [savedDecks]
  );

  const deckChoices = useMemo(
    () => [
      ...validSaved.map((d) => ({ deck: d, badge: 'Your Saved Deck' as const })),
      ...(hideStarterDecks
        ? []
        : PRESET_DECKS.map((d) => ({ deck: d, badge: 'Starter Deck' as const }))),
    ],
    [validSaved, hideStarterDecks]
  );

  const [selectedDeckId, setSelectedDeckId] = useState<string>(
    () => deckChoices[0]?.deck.id ?? ''
  );

  const selectedDeck =
    deckChoices.find((item) => item.deck.id === selectedDeckId)?.deck ??
    deckChoices[0]?.deck ??
    null;

  const isLockedInSession =
    peer.status === 'creating' ||
    peer.status === 'waiting_for_guest' ||
    peer.status === 'connecting' ||
    peer.status === 'connected_lobby';

  const copyText = async (text: string, type: 'code' | 'link') => {
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      // Fall back to execCommand for restricted mobile WebViews / standalone PWAs
    }
    if (!copied) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        textarea.style.pointerEvents = 'none';
        document.body.appendChild(textarea);
        textarea.select();
        textarea.setSelectionRange(0, text.length);
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        // Clipboard unavailable
      }
    }
    if (copied) {
      setCopiedType(type);
      window.setTimeout(() => {
        setCopiedType((prev) => (prev === type ? null : prev));
      }, 2000);
    }
  };

  const inviteUrl =
    typeof window !== 'undefined' && peer.roomCode
      ? `${window.location.origin}${window.location.pathname}?room=${peer.roomCode}`
      : '';

  const opponentLeader = peer.opponentInfo?.leaderId
    ? getCardById(peer.opponentInfo.leaderId)
    : undefined;

  const trimmedName = playerName.trim();

  useEffect(() => {
    if (!trimmedName && !hasAutoPromptedRef.current) {
      hasAutoPromptedRef.current = true;
      setNamePromptIntent('entry');
    }
  }, [trimmedName]);

  const handleCreateRoomClick = () => {
    if (!selectedDeck) return;
    if (!trimmedName) {
      setNamePromptIntent('host');
      return;
    }
    peer.createRoom(
      trimmedName,
      selectedDeck,
      peer.roomTurnTimerSeconds,
      customMode ? hostCustomRules : null
    );
  };

  const handleJoinRoomClick = () => {
    if (!selectedDeck || joinCodeInput.length < 4) return;
    if (!trimmedName) {
      setNamePromptIntent('join');
      return;
    }
    peer.joinRoom(joinCodeInput, trimmedName, selectedDeck);
  };

  const handleStartOnlineClick = () => {
    if (!trimmedName) {
      setNamePromptIntent('start');
      return;
    }
    peer.startOnlineMatch(
      firstPlayerChoice,
      peer.roomTurnTimerSeconds,
      customMode ? hostCustomRules : peer.roomCustomRules
    );
  };

  const showHostCustomRulesEditor =
    customMode &&
    peer.role !== 'guest' &&
    tab === 'host';

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      {customMode && (onBackToModes || onSwitchToCpu) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {onBackToModes && (
            <button
              type="button"
              onClick={() => {
                if (isLockedInSession) peer.leaveRoom();
                onBackToModes();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#041520] px-3 py-1.5 text-xs font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Other Modes
            </button>
          )}
          {onSwitchToCpu && (
            <button
              type="button"
              onClick={() => {
                if (isLockedInSession) peer.leaveRoom();
                onSwitchToCpu();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#041520] px-3 py-1.5 text-xs font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white"
            >
              <Cpu className="h-3.5 w-3.5 text-sky-400" />
              Switch to vs. CPU
            </button>
          )}
        </div>
      )}

      <div className="mb-6 flex flex-col gap-3 border-b border-[#14394f] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
            {customMode ? 'Custom Match · Online (P2P)' : 'Play Online (P2P)'}
          </h1>
          <p className="mt-1 text-sm text-sky-100/75">
            {customMode
              ? 'Host determines the custom rules.'
              : 'Host or join a live room with a 6-character code.'}
          </p>
        </div>

        {!trimmedName && (
          <button
            type="button"
            onClick={() => setNamePromptIntent('entry')}
            className="inline-flex items-center gap-1.5 self-start rounded-lg border border-amber-400/55 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 sm:self-auto whitespace-nowrap shrink-0"
          >
            Choose Player Name Required
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        {/* Left: Deck Selector */}
        <section className="flex flex-col rounded-xl border border-[#14394f] bg-[#072030] p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <h2 className="text-base font-bold text-white">
              Your Online Deck
            </h2>

            <button
              type="button"
              disabled={isLockedInSession}
              onClick={onToggleHideStarterDecks}
              aria-pressed={hideStarterDecks}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                hideStarterDecks
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-[#1f4b66] bg-[#041520]/70 text-sky-200/80 hover:border-sky-400/60 hover:text-white'
              }`}
              title="Toggle displaying built-in starter decks in your deck list"
            >
              {hideStarterDecks ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
              {hideStarterDecks ? 'Starters Hidden' : 'Hide Starters'}
            </button>
          </div>

          {deckChoices.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-[#1b4965] bg-[#041520]/60 p-8 text-center">
              <p className="text-sm font-semibold text-white">No valid saved decks found</p>
              <p className="mt-1 max-w-xs text-xs text-sky-200/70">
                Build and save a legal 30-card deck in the Deckbuilder, or show starter decks to
                play immediately.
              </p>
              <button
                type="button"
                disabled={isLockedInSession}
                onClick={onToggleHideStarterDecks}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-sky-400/50 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
              >
                <Eye className="h-3.5 w-3.5" />
                Show Starter Decks
              </button>
            </div>
          ) : (
            <div className="relative flex-1 lg:min-h-[380px]">
              <div className="grid max-h-[380px] grid-cols-1 gap-2.5 overflow-y-auto pr-1 cf-scroll lg:absolute lg:inset-0 lg:max-h-none lg:content-start">
              {deckChoices.map(({ deck, badge }) => {
                const leader = deck.leaderId ? getCardById(deck.leaderId) : undefined;
                const selected = selectedDeck?.id === deck.id;
                return (
                  <button
                    key={deck.id}
                    type="button"
                    disabled={isLockedInSession}
                    onClick={() => setSelectedDeckId(deck.id)}
                    onMouseEnter={() => leader && onHoverCard?.(leader.id)}
                    onMouseLeave={() => onHoverCard?.(null)}
                    className={`flex items-center gap-3 rounded-lg border p-2.5 text-left transition-colors disabled:opacity-65 ${
                      selected
                        ? 'border-sky-400 bg-sky-500/15'
                        : 'border-[#14394f] bg-[#041520]/80 hover:border-sky-500/50'
                    }`}
                  >
                    <div className="w-11 shrink-0">
                      {leader && <CardVisual card={leader} size="xs" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-white">
                          {deck.name}
                        </span>
                        <span
                          className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold ${
                            badge === 'Your Saved Deck'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-sky-500/15 text-sky-200'
                          }`}
                        >
                          {badge}
                        </span>
                      </div>
                      <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-sky-200/75">
                        {leader?.class && (
                          <ClassIcon characterClass={leader.class} className="h-3.5 w-3.5" />
                        )}
                        <span className="truncate">
                          Leader: {leader?.name ?? '—'} · {leader?.series ?? 'Core'}
                        </span>
                      </p>
                    </div>
                    {selected && <Check className="h-4 w-4 shrink-0 text-sky-400" />}
                  </button>
                );
              })}
              </div>
            </div>
          )}
        </section>

        {/* Right: Host / Join Room Controls */}
        <section className="flex flex-col justify-between gap-5 rounded-xl border border-[#14394f] bg-[#072030] p-5">
          <div>
            {/* Mode Switcher */}
            <div className="mb-5 grid grid-cols-2 gap-2 rounded-lg border border-[#14394f] bg-[#041520] p-1">
              <button
                type="button"
                disabled={isLockedInSession}
                onClick={() => setTab('host')}
                className={`inline-flex items-center justify-center gap-2 rounded-md py-2 text-xs font-bold transition-colors disabled:opacity-60 ${
                  tab === 'host'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-sky-200/80 hover:text-white'
                }`}
              >
                <Radio className="h-3.5 w-3.5" />
                Host Room
              </button>
              <button
                type="button"
                disabled={isLockedInSession}
                onClick={() => setTab('join')}
                className={`inline-flex items-center justify-center gap-2 rounded-md py-2 text-xs font-bold transition-colors disabled:opacity-60 ${
                  tab === 'join'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-sky-200/80 hover:text-white'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                Join Room
              </button>
            </div>

            {/* Error or Disconnect Banner */}
            {(peer.error || peer.status === 'disconnected') && (
              <div className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-rose-500/45 bg-rose-500/15 p-3 text-xs text-rose-100">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                  <div>
                    <p className="font-bold">
                      {peer.status === 'disconnected' ? 'Connection Closed' : 'Connection Issue'}
                    </p>
                    <p className="mt-0.5 text-rose-200/85">
                      {peer.error ?? 'The peer-to-peer connection ended.'}
                    </p>
                    {(peer.errorCode || peer.status === 'disconnected') && (
                      <p className="mt-1.5 font-mono text-[10px] font-semibold tracking-wider text-rose-200/75 break-words">
                        <span className="uppercase">
                          Error Code: {peer.errorCode ?? 'P2P-CLOSE'}
                        </span>
                        {peer.errorDetail ? (
                          <span className="ml-2 font-normal tracking-normal text-rose-200/65">
                            ({peer.errorDetail})
                          </span>
                        ) : null}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={peer.leaveRoom}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-rose-400/40 px-2 py-1 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/20"
                >
                  <RefreshCw className="h-3 w-3" />
                  Reset
                </button>
              </div>
            )}

            {/* HOST TAB */}
            {tab === 'host' && (
              <div className="space-y-4">
                {peer.role !== 'host' || peer.status === 'idle' || peer.status === 'error' || peer.status === 'disconnected' ? (
                  <div className="rounded-xl border border-[#14394f] bg-[#041520]/80 p-5 text-center">
                    <Globe className="mx-auto h-9 w-9 text-sky-400" />
                    <h3 className="mt-3 text-base font-bold text-white">
                      Open a Host Table
                    </h3>
                    <p className="mt-1 text-xs text-sky-200/75">
                      A shareable room code and invite link will be created.
                    </p>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#14394f] bg-[#072030] px-3.5 py-2.5 text-left">
                      <div className="flex items-center gap-2">
                        {peer.roomTurnTimerSeconds ? (
                          <Timer className="h-4 w-4 text-sky-400 shrink-0" />
                        ) : (
                          <TimerOff className="h-4 w-4 text-sky-200/50 shrink-0" />
                        )}
                        <div className="text-xs font-semibold text-white">Turn Timer</div>
                      </div>
                      <div className="flex items-center gap-2">
                        {peer.roomTurnTimerSeconds && (
                          <div className="inline-flex items-center gap-0.5 rounded-lg border border-[#1f4b66] bg-[#041520] p-0.5">
                            <button
                              type="button"
                              disabled={peer.roomTurnTimerSeconds <= MIN_TURN_TIMER_SECONDS}
                              onClick={() => adjustHostTimer(-TURN_TIMER_STEP_SECONDS)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-sky-200 hover:bg-[#0c2d42] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                              aria-label="Decrease turn timer by 30 seconds"
                              title="-30 seconds"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="min-w-[2.9rem] text-center font-mono text-xs font-bold text-white tabular-nums">
                              {formatTurnTimer(peer.roomTurnTimerSeconds)}
                            </span>
                            <button
                              type="button"
                              disabled={peer.roomTurnTimerSeconds >= MAX_TURN_TIMER_SECONDS}
                              onClick={() => adjustHostTimer(TURN_TIMER_STEP_SECONDS)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-sky-200 hover:bg-[#0c2d42] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                              aria-label="Increase turn timer by 30 seconds"
                              title="+30 seconds"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(peer.roomTurnTimerSeconds)}
                          onClick={() =>
                            peer.setHostTurnTimer(
                              peer.roomTurnTimerSeconds ? null : lastEnabledTimerSeconds
                            )
                          }
                          className={`rounded-lg border px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap ${
                            peer.roomTurnTimerSeconds
                              ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                              : 'border-[#1f4b66] bg-[#041520] text-sky-200/70 hover:text-white'
                          }`}
                        >
                          {peer.roomTurnTimerSeconds ? 'On' : 'Off'}
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!selectedDeck}
                      onClick={handleCreateRoomClick}
                      className="mt-4 inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-sky-500 px-6 text-sm font-bold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-45"
                    >
                      <Radio className="h-4 w-4" />
                      Create Room
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Room Code Display */}
                    <div className="rounded-xl border border-sky-400/40 bg-[#041520] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                          Room Code
                        </span>
                        <button
                          type="button"
                          onClick={peer.leaveRoom}
                          className="inline-flex items-center gap-1 rounded border border-[#1f4b66] px-2 py-0.5 text-[11px] text-sky-200/80 hover:border-rose-400/60 hover:text-rose-200"
                        >
                          <X className="h-3 w-3" />
                          Close Room
                        </button>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                        <span className="font-mono text-3xl font-extrabold tracking-[0.22em] text-white tabular-nums">
                          {peer.roomCode}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => copyText(peer.roomCode, 'code')}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#072030] px-3 py-1.5 text-xs font-semibold text-sky-100 hover:border-sky-400"
                          >
                            {copiedType === 'code' ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            {copiedType === 'code' ? 'Copied' : 'Copy Code'}
                          </button>
                          {inviteUrl && (
                            <button
                              type="button"
                              onClick={() => copyText(inviteUrl, 'link')}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/50 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
                            >
                              {copiedType === 'link' ? (
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Link2 className="h-3.5 w-3.5" />
                              )}
                              {copiedType === 'link' ? 'Link Copied' : 'Invite Link'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Waiting or Connected Guest Info */}
                    {peer.status !== 'connected_lobby' ? (
                      <div className="flex items-center gap-3 rounded-xl border border-[#14394f] bg-[#041520]/80 p-4 text-xs text-sky-200/80">
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />
                        <span>
                          {peer.status === 'creating'
                            ? 'Registering peer-to-peer room…'
                            : 'Waiting for opponent to join with your code or invite link…'}
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-4 rounded-xl border border-emerald-400/45 bg-[#041520]/90 p-4">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                            Opponent Ready
                          </span>
                          <span className="text-xs text-sky-200/75">Connected via WebRTC</span>
                        </div>

                        {peer.opponentInfo && (
                          <div className="flex items-center gap-3 rounded-lg border border-[#14394f] bg-[#072030] p-2.5">
                            <div className="w-10 shrink-0">
                              {opponentLeader && (
                                <CardVisual
                                  card={opponentLeader}
                                  size="xs"
                                  cosmetics={peer.opponentCosmetics}
                                />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-bold text-white">
                                {peer.opponentInfo.playerName}
                              </p>
                              <p className="truncate text-xs text-sky-200/75">
                                {peer.opponentInfo.deckName}
                                {opponentLeader ? ` · Leader: ${opponentLeader.name}` : ''}
                              </p>
                            </div>
                          </div>
                        )}

                        <div>
                          <div className="mb-2 flex items-center gap-2 text-xs font-bold text-white">
                            <Coins className="h-3.5 w-3.5 text-sky-400" />
                            First Turn
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            {(
                              [
                                { id: 'player1', label: 'Host First' },
                                { id: 'player2', label: 'Guest First' },
                                { id: 'random', label: 'Coin Flip' },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => setFirstPlayerChoice(opt.id)}
                                className={`rounded-lg border py-2 text-xs font-semibold transition-colors ${
                                  firstPlayerChoice === opt.id
                                    ? 'border-sky-400 bg-sky-500/20 text-white'
                                    : 'border-[#14394f] bg-[#072030] text-sky-200/75 hover:border-sky-500/50'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#14394f] bg-[#072030] px-3 py-2">
                          <div className="flex items-center gap-2 text-xs font-semibold text-white">
                            {peer.roomTurnTimerSeconds ? (
                              <Timer className="h-4 w-4 text-sky-400" />
                            ) : (
                              <TimerOff className="h-4 w-4 text-sky-200/50" />
                            )}
                            <span>Turn Timer</span>
                          </div>
                          <div className="flex items-center gap-2">
                            {peer.roomTurnTimerSeconds && (
                              <div className="inline-flex items-center gap-0.5 rounded-md border border-[#1f4b66] bg-[#041520] p-0.5">
                                <button
                                  type="button"
                                  disabled={peer.roomTurnTimerSeconds <= MIN_TURN_TIMER_SECONDS}
                                  onClick={() => adjustHostTimer(-TURN_TIMER_STEP_SECONDS)}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded text-sky-200 hover:bg-[#0c2d42] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                                  aria-label="Decrease turn timer by 30 seconds"
                                  title="-30 seconds"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <span className="min-w-[2.9rem] text-center font-mono text-xs font-bold text-white tabular-nums">
                                  {formatTurnTimer(peer.roomTurnTimerSeconds)}
                                </span>
                                <button
                                  type="button"
                                  disabled={peer.roomTurnTimerSeconds >= MAX_TURN_TIMER_SECONDS}
                                  onClick={() => adjustHostTimer(TURN_TIMER_STEP_SECONDS)}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded text-sky-200 hover:bg-[#0c2d42] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                                  aria-label="Increase turn timer by 30 seconds"
                                  title="+30 seconds"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                            <button
                              type="button"
                              role="switch"
                              aria-checked={Boolean(peer.roomTurnTimerSeconds)}
                              onClick={() =>
                                peer.setHostTurnTimer(
                                  peer.roomTurnTimerSeconds ? null : lastEnabledTimerSeconds
                                )
                              }
                              className={`rounded-md border px-3 py-1 text-xs font-bold transition-colors ${
                                peer.roomTurnTimerSeconds
                                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                                  : 'border-[#1f4b66] bg-[#041520] text-sky-200/70 hover:text-white'
                              }`}
                            >
                              {peer.roomTurnTimerSeconds ? 'On' : 'Off'}
                            </button>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={handleStartOnlineClick}
                          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-6 text-sm font-bold text-slate-950 transition-colors hover:bg-sky-400"
                        >
                          <Play className="h-4 w-4 fill-current" />
                          Start Online Match
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* JOIN TAB */}
            {tab === 'join' && (
              <div className="space-y-4">
                {peer.role !== 'guest' || peer.status === 'idle' || peer.status === 'error' || peer.status === 'disconnected' ? (
                  <div className="rounded-xl border border-[#14394f] bg-[#041520]/80 p-5">
                    <h3 className="text-base font-bold text-white">Join Host by Code</h3>
                    <p className="mt-1 text-xs text-sky-200/75">
                      Enter the 6-character code from your opponent after choosing your deck.
                    </p>

                    <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                      <input
                        type="text"
                        inputMode="text"
                        autoCapitalize="characters"
                        autoCorrect="off"
                        autoComplete="off"
                        spellCheck={false}
                        enterKeyHint="go"
                        value={joinCodeInput}
                        maxLength={10}
                        onChange={(e) => setJoinCodeInput(normalizeRoomCode(e.target.value))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && selectedDeck && joinCodeInput.length >= 4) {
                            e.preventDefault();
                            handleJoinRoomClick();
                          }
                        }}
                        placeholder="E.G. 7K4P2M"
                        className="flex-1 rounded-lg border border-[#1d4862] bg-[#072030] px-4 py-2.5 font-mono text-base font-bold tracking-[0.2em] text-white uppercase placeholder:font-sans placeholder:text-xs placeholder:tracking-normal placeholder:text-sky-200/40 focus:border-sky-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={!selectedDeck || joinCodeInput.length < 4}
                        onClick={handleJoinRoomClick}
                        className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-sky-500 px-6 text-sm font-bold text-slate-950 transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                      >
                        <UserPlus className="h-4 w-4" />
                        Join Room
                      </button>
                    </div>
                  </div>
                ) : peer.status === 'connecting' ? (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-[#14394f] bg-[#041520] p-4">
                    <div className="flex items-center gap-3 text-xs text-sky-100">
                      <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                      <span>Connecting to room {peer.roomCode}…</span>
                    </div>
                    <button
                      type="button"
                      onClick={peer.leaveRoom}
                      className="rounded border border-[#1f4b66] px-2.5 py-1 text-xs text-sky-200 hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4 rounded-xl border border-emerald-400/45 bg-[#041520]/90 p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                        Connected to {peer.opponentInfo?.playerName ?? 'Host'}
                      </span>
                      <button
                        type="button"
                        onClick={peer.leaveRoom}
                        className="rounded border border-[#1f4b66] px-2.5 py-1 text-xs text-sky-200 hover:border-rose-400/60 hover:text-rose-200"
                      >
                        Leave Room
                      </button>
                    </div>

                    {peer.opponentInfo && (
                      <div className="flex items-center gap-3 rounded-lg border border-[#14394f] bg-[#072030] p-2.5">
                        <div className="w-10 shrink-0">
                          {opponentLeader && (
                            <CardVisual
                              card={opponentLeader}
                              size="xs"
                              cosmetics={peer.opponentCosmetics}
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold text-white">
                            {peer.opponentInfo.playerName}
                          </p>
                          <p className="truncate text-xs text-sky-200/75">
                            {peer.opponentInfo.deckName}
                            {opponentLeader ? ` · Leader: ${opponentLeader.name}` : ''}
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[#14394f] bg-[#072030] px-3 py-2 text-xs">
                      <span className="flex items-center gap-1.5 text-sky-200/80">
                        {peer.roomTurnTimerSeconds ? (
                          <Timer className="h-3.5 w-3.5 text-sky-400" />
                        ) : (
                          <TimerOff className="h-3.5 w-3.5 text-sky-200/50" />
                        )}
                        Host Turn Timer
                      </span>
                      <span className="font-mono font-bold text-white tabular-nums">
                        {peer.roomTurnTimerSeconds
                          ? `${formatTurnTimer(peer.roomTurnTimerSeconds)} Enabled`
                          : 'Disabled'}
                      </span>
                    </div>

                    {peer.roomCustomRules && (
                      <CustomRulesSummaryCard rules={peer.roomCustomRules} />
                    )}

                    <div className="flex items-center gap-2.5 text-xs text-sky-200/80">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                      <span>Waiting for the host to start the match…</span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {showHostCustomRulesEditor && (
        <div className="mt-6">
          <CustomRulesPanel
            rules={hostCustomRules}
            onChange={handleHostCustomRulesChange}
            title="Host Custom Rules"
            subtitle="Custom matches cannot be sent to Discord."
          />
        </div>
      )}

      <PlayerNameModal
        isOpen={namePromptIntent !== null}
        initialName={playerName}
        title="Choose Your Player Name"
        description="Set a player name before entering an online match."
        submitLabel={
          namePromptIntent === 'host'
            ? 'Continue & Create Room'
            : namePromptIntent === 'join'
              ? 'Continue & Join Room'
              : namePromptIntent === 'start'
                ? 'Continue & Start Match'
                : 'Save Name'
        }
        onClose={() => setNamePromptIntent(null)}
        onConfirm={(cleanName) => {
          const pending = namePromptIntent;
          setNamePromptIntent(null);
          onSavePlayerName(cleanName);
          if (pending === 'host' && selectedDeck) {
            peer.createRoom(
              cleanName,
              selectedDeck,
              peer.roomTurnTimerSeconds,
              customMode ? hostCustomRules : null
            );
          } else if (pending === 'join' && selectedDeck && joinCodeInput.length >= 4) {
            peer.joinRoom(joinCodeInput, cleanName, selectedDeck);
          } else if (pending === 'start') {
            peer.startOnlineMatch(
              firstPlayerChoice,
              peer.roomTurnTimerSeconds,
              customMode ? hostCustomRules : peer.roomCustomRules
            );
          }
        }}
      />
    </div>
  );
};
