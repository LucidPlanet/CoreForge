import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  Coins,
  Copy,
  Crown,
  Download,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Shield,
  Shuffle,
  Sparkles,
  Swords,
  Timer,
  TimerOff,
  Trash2,
  X,
} from 'lucide-react';
import { CardVisual, ClassIcon } from '@/src/components/CardVisual';
import { getCardById, isCharacterCard } from '@/src/data/cardCatalog';
import { PRESET_DECKS } from '@/src/data/presetDecks';
import { validateDeck } from '@/src/engine/deckValidation';
import { getEffectiveDefense, getEffectivePower, getOpponentId } from '@/src/engine/effects';
import {
  CardDefinition,
  CardId,
  Deck,
  GameAction,
  GameState,
  PendingInteraction,
  PlayerId,
} from '@/src/engine/types';
import {
  CardCosmeticsSnapshot,
  CpuDifficulty,
  EMPTY_CARD_COSMETICS,
  MAX_TURN_TIMER_SECONDS,
  MIN_TURN_TIMER_SECONDS,
  TURN_TIMER_STEP_SECONDS,
  formatTurnTimer,
  loadCpuMatchSetup,
  persistCpuMatchSetup,
  sanitizeTurnTimerSeconds,
} from '@/src/utils/preferencesStorage';
import { CustomRulesPanel } from '@/src/components/play/CustomRulesPanel';
import {
  CustomMatchRules,
  getHandDiscardTarget,
  loadSavedCustomRules,
  persistSavedCustomRules,
} from '@/src/engine/customRules';

/* -------------------------------------------------------------------------- */
/* Match Setup View                                                           */
/* -------------------------------------------------------------------------- */

const RANDOM_PLAYER_DECK_ID = '__random_player__';
const RANDOM_CPU_PRESET_ID = '__random_cpu_preset__';
const RANDOM_CPU_SAVED_ID = '__random_cpu_saved__';

export interface RandomDeckPools {
  playerDeckPool?: Deck[];
  cpuDeckPool?: Deck[];
}

interface MatchSetupViewProps {
  savedDecks: Deck[];
  hideStarterDecks: boolean;
  onToggleHideStarterDecks: () => void;
  defaultCpuDifficulty: CpuDifficulty;
  defaultTurnTimerEnabled: boolean;
  defaultTurnTimerSeconds: number;
  testMode: boolean;
  onToggleTestMode: () => void;
  customMode?: boolean;
  onBackToModes?: () => void;
  onSwitchToOnline?: () => void;
  onStartMatch: (
    playerDeck: Deck,
    cpuDeck: Deck,
    firstPlayer: 'player1' | 'player2' | 'random',
    turnTimerSeconds: number | null,
    difficulty: CpuDifficulty,
    testMode: boolean,
    randomPools?: RandomDeckPools,
    customRules?: CustomMatchRules
  ) => void;
  onHoverCard?: (cardId: CardId | null) => void;
}

export const MatchSetupView: React.FC<MatchSetupViewProps> = ({
  savedDecks,
  hideStarterDecks,
  onToggleHideStarterDecks,
  defaultCpuDifficulty,
  defaultTurnTimerEnabled,
  defaultTurnTimerSeconds,
  testMode,
  onToggleTestMode,
  customMode = false,
  onBackToModes,
  onSwitchToOnline,
  onStartMatch,
  onHoverCard,
}) => {
  const validSaved = useMemo(
    () => savedDecks.filter((d) => validateDeck(d).isValid),
    [savedDecks]
  );

  const playerChoices = useMemo(
    () => [
      ...validSaved.map((d) => ({ deck: d, badge: 'Your Saved Deck' as const })),
      ...(hideStarterDecks
        ? []
        : PRESET_DECKS.map((d) => ({ deck: d, badge: 'Starter Deck' as const }))),
    ],
    [validSaved, hideStarterDecks]
  );

  const initialSavedSetup = useMemo(() => loadCpuMatchSetup(), []);

  const [selectedPlayerDeckId, setSelectedPlayerDeckId] = useState<string>(
    () => initialSavedSetup.selectedPlayerDeckId ?? playerChoices[0]?.deck.id ?? ''
  );
  const [cpuDeckTab, setCpuDeckTab] = useState<'preset' | 'saved'>(
    () => initialSavedSetup.cpuDeckTab ?? 'preset'
  );
  const [selectedCpuDeckId, setSelectedCpuDeckId] = useState<string>(
    () => initialSavedSetup.selectedCpuDeckId ?? PRESET_DECKS[1].id
  );
  const [cpuDifficulty, setCpuDifficulty] = useState<CpuDifficulty>(
    () => initialSavedSetup.cpuDifficulty ?? defaultCpuDifficulty
  );
  const [firstPlayer, setFirstPlayer] = useState<'player1' | 'player2' | 'random'>(
    () => initialSavedSetup.firstPlayer ?? 'player1'
  );
  const [turnTimerEnabled, setTurnTimerEnabled] = useState<boolean>(
    () => initialSavedSetup.turnTimerEnabled ?? defaultTurnTimerEnabled
  );
  const [turnTimerSeconds, setTurnTimerSeconds] = useState<number>(() =>
    sanitizeTurnTimerSeconds(initialSavedSetup.turnTimerSeconds ?? defaultTurnTimerSeconds)
  );
  const [customRules, setCustomRules] = useState<CustomMatchRules>(() =>
    loadSavedCustomRules()
  );

  const handleCustomRulesChange = (next: CustomMatchRules) => {
    setCustomRules(next);
    persistSavedCustomRules(next);
  };

  // Persist every selection change so choices remain next time Play vs. CPU is opened
  useEffect(() => {
    persistCpuMatchSetup({
      selectedPlayerDeckId,
      cpuDeckTab,
      selectedCpuDeckId,
      cpuDifficulty,
      firstPlayer,
      turnTimerEnabled,
      turnTimerSeconds,
    });
  }, [
    selectedPlayerDeckId,
    cpuDeckTab,
    selectedCpuDeckId,
    cpuDifficulty,
    firstPlayer,
    turnTimerEnabled,
    turnTimerSeconds,
  ]);

  // Only follow preference defaults when the user actively changes them after mount
  const prevDefaultDifficultyRef = React.useRef(defaultCpuDifficulty);
  useEffect(() => {
    if (prevDefaultDifficultyRef.current !== defaultCpuDifficulty) {
      prevDefaultDifficultyRef.current = defaultCpuDifficulty;
      setCpuDifficulty(defaultCpuDifficulty);
    }
  }, [defaultCpuDifficulty]);

  const prevDefaultTimerEnabledRef = React.useRef(defaultTurnTimerEnabled);
  useEffect(() => {
    if (prevDefaultTimerEnabledRef.current !== defaultTurnTimerEnabled) {
      prevDefaultTimerEnabledRef.current = defaultTurnTimerEnabled;
      setTurnTimerEnabled(defaultTurnTimerEnabled);
    }
  }, [defaultTurnTimerEnabled]);

  const prevDefaultTimerSecondsRef = React.useRef(defaultTurnTimerSeconds);
  useEffect(() => {
    if (prevDefaultTimerSecondsRef.current !== defaultTurnTimerSeconds) {
      prevDefaultTimerSecondsRef.current = defaultTurnTimerSeconds;
      setTurnTimerSeconds(sanitizeTurnTimerSeconds(defaultTurnTimerSeconds));
    }
  }, [defaultTurnTimerSeconds]);

  const cpuDeckList = cpuDeckTab === 'preset' ? PRESET_DECKS : validSaved;
  const allCpuDecks = useMemo(
    () => [...PRESET_DECKS, ...validSaved],
    [validSaved]
  );

  const isRandomPlayerSelected =
    selectedPlayerDeckId === RANDOM_PLAYER_DECK_ID && playerChoices.length > 0;
  const isRandomCpuPresetSelected = selectedCpuDeckId === RANDOM_CPU_PRESET_ID;
  const isRandomCpuSavedSelected =
    selectedCpuDeckId === RANDOM_CPU_SAVED_ID && validSaved.length > 0;

  const selectedPlayerDeck =
    playerChoices.find((p) => p.deck.id === selectedPlayerDeckId)?.deck ??
    playerChoices[0]?.deck ??
    null;
  const selectedCpuDeck =
    allCpuDecks.find((d) => d.id === selectedCpuDeckId) ?? PRESET_DECKS[1];

  const activeRandomPools: RandomDeckPools = {
    playerDeckPool: isRandomPlayerSelected ? playerChoices.map((p) => p.deck) : undefined,
    cpuDeckPool: isRandomCpuPresetSelected
      ? PRESET_DECKS
      : isRandomCpuSavedSelected
        ? validSaved
        : undefined,
  };

  const renderStartControls = (isMobile = false) => (
    <div
      className={
        isMobile
          ? 'mt-6 flex flex-col items-stretch gap-3 border-t border-[#14394f] pt-5 pb-[env(safe-area-inset-bottom)] sm:hidden'
          : 'hidden sm:flex flex-col items-end gap-2 shrink-0'
      }
    >
      <button
        type="button"
        disabled={!selectedPlayerDeck}
        onClick={() =>
          selectedPlayerDeck &&
          onStartMatch(
            selectedPlayerDeck,
            selectedCpuDeck,
            firstPlayer,
            turnTimerEnabled ? turnTimerSeconds : null,
            cpuDifficulty,
            testMode,
            activeRandomPools,
            customMode ? customRules : undefined
          )
        }
        className={`inline-flex ${
          isMobile ? 'h-12 w-full' : 'h-11'
        } items-center justify-center gap-2 rounded-lg bg-sky-500 px-6 text-sm font-bold text-slate-950 transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0`}
      >
        <Play className="h-4 w-4 fill-current" />
        {customMode ? 'Start Custom Match' : 'Start Match'}
      </button>
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      {customMode && (onBackToModes || onSwitchToOnline) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {onBackToModes && (
            <button
              type="button"
              onClick={onBackToModes}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#041520] px-3 py-1.5 text-xs font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Other Modes
            </button>
          )}
          {onSwitchToOnline && (
            <button
              type="button"
              onClick={onSwitchToOnline}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#041520] px-3 py-1.5 text-xs font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white"
            >
              <Globe className="h-3.5 w-3.5 text-sky-400" />
              Switch to Online (P2P)
            </button>
          )}
        </div>
      )}

      <div className="mb-6 sm:mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-[#14394f] pb-4 sm:pb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
            {customMode ? 'Custom Match · vs. CPU' : 'Play vs. CPU'}
          </h1>
          <p className="mt-1 text-sm text-sky-100/75">
            {customMode
              ? 'Customize the match rules and battle against a CPU opponent.'
              : 'Play against a CPU opponent to hone your skills and test new decks.'}
          </p>
        </div>

        {renderStartControls(false)}
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        {/* Player Deck Selector */}
        <section className="flex flex-col rounded-xl border border-[#14394f] bg-[#072030] p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <h2 className="text-base font-bold text-white">
              Your Deck
            </h2>

            <button
              type="button"
              onClick={onToggleHideStarterDecks}
              aria-pressed={hideStarterDecks}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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

          {playerChoices.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-[#1b4965] bg-[#041520]/60 p-8 text-center">
              <p className="text-sm font-semibold text-white">No valid saved decks found</p>
              <p className="mt-1 max-w-xs text-xs text-sky-200/70">
                Build and save a legal 30-card deck in the Deckbuilder, or show starter decks to play immediately.
              </p>
              <button
                type="button"
                onClick={onToggleHideStarterDecks}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-sky-400/50 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
              >
                <Eye className="h-3.5 w-3.5" />
                Show Starter Decks
              </button>
            </div>
          ) : (
            <div className="relative flex-1 lg:min-h-[380px]">
              <div className="grid grid-cols-1 gap-2.5 max-h-[380px] overflow-y-auto cf-scroll pr-1 lg:absolute lg:inset-0 lg:max-h-none lg:content-start">
              <button
                type="button"
                onClick={() => setSelectedPlayerDeckId(RANDOM_PLAYER_DECK_ID)}
                onMouseEnter={() => onHoverCard?.(null)}
                className={`flex items-center gap-3 rounded-lg border p-2.5 text-left transition-colors ${
                  isRandomPlayerSelected
                    ? 'border-sky-400 bg-sky-500/15'
                    : 'border-[#14394f] bg-[#041520]/80 hover:border-sky-500/50'
                }`}
              >
                <div className="flex aspect-[5/7] w-11 shrink-0 items-center justify-center rounded-md border border-sky-400/35 bg-sky-500/15 text-sky-300">
                  <Shuffle className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-sm text-white">
                    Random
                  </span>
                </div>
                {isRandomPlayerSelected && (
                  <Check className="h-4 w-4 text-sky-400 shrink-0" />
                )}
              </button>
              {playerChoices.map(({ deck, badge }) => {
                const leader = deck.leaderId ? getCardById(deck.leaderId) : undefined;
                const selected = !isRandomPlayerSelected && selectedPlayerDeck?.id === deck.id;
                return (
                  <button
                    key={deck.id}
                    type="button"
                    onClick={() => setSelectedPlayerDeckId(deck.id)}
                    onMouseEnter={() => leader && onHoverCard?.(leader.id)}
                    onMouseLeave={() => onHoverCard?.(null)}
                    className={`flex items-center gap-3 rounded-lg border p-2.5 text-left transition-colors ${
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
                        <span className="truncate font-semibold text-sm text-white">
                          {deck.name}
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold shrink-0 ${
                            badge === 'Your Saved Deck'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-sky-500/15 text-sky-200'
                          }`}
                        >
                          {badge}
                        </span>
                      </div>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-sky-200/75 truncate">
                        {leader?.class && (
                          <ClassIcon characterClass={leader.class} className="h-3.5 w-3.5" />
                        )}
                        <span className="truncate">
                          Leader: {leader?.name ?? '—'} · {leader?.series ?? 'Core'}
                        </span>
                      </p>
                    </div>
                    {selected && <Check className="h-4 w-4 text-sky-400 shrink-0" />}
                  </button>
                );
              })}
              </div>
            </div>
          )}
        </section>

        {/* CPU Deck & Match Options */}
        <section className="flex flex-col justify-between gap-6 rounded-xl border border-[#14394f] bg-[#072030] p-5">
          <div>
            <div className="mb-3 space-y-2.5">
              <h2 className="text-base font-bold text-white">
                CPU Opponent Deck
              </h2>

              <div
                role="tablist"
                aria-label="CPU deck source"
                className="inline-flex rounded-lg border border-[#1f4b66] bg-[#041520] p-0.5 text-xs"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={cpuDeckTab === 'preset'}
                  onClick={() => setCpuDeckTab('preset')}
                  className={`rounded-md px-3 py-1 font-semibold transition-colors whitespace-nowrap ${
                    cpuDeckTab === 'preset'
                      ? 'bg-rose-500/25 text-white'
                      : 'text-sky-200/75 hover:text-white'
                  }`}
                >
                  Pre-Made
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={cpuDeckTab === 'saved'}
                  onClick={() => setCpuDeckTab('saved')}
                  className={`rounded-md px-3 py-1 font-semibold transition-colors whitespace-nowrap ${
                    cpuDeckTab === 'saved'
                      ? 'bg-rose-500/25 text-white'
                      : 'text-sky-200/75 hover:text-white'
                  }`}
                >
                  Your Decks
                </button>
              </div>
            </div>

            {cpuDeckList.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#1b4965] bg-[#041520]/60 px-6 py-10 text-center">
                <p className="text-sm font-semibold text-white">No valid saved decks found</p>
                <p className="mt-1 max-w-xs text-xs text-sky-200/70">
                  Build and save a legal 30-card deck in the Deckbuilder to have the CPU play it.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 max-h-[300px] overflow-y-auto cf-scroll pr-1">
                {(() => {
                  const tabRandomId =
                    cpuDeckTab === 'preset' ? RANDOM_CPU_PRESET_ID : RANDOM_CPU_SAVED_ID;
                  const tabRandomSelected = selectedCpuDeckId === tabRandomId;
                  return (
                    <button
                      type="button"
                      onClick={() => setSelectedCpuDeckId(tabRandomId)}
                      onMouseEnter={() => onHoverCard?.(null)}
                      className={`flex items-center gap-3 rounded-lg border p-2.5 text-left transition-colors ${
                        tabRandomSelected
                          ? 'border-rose-400 bg-rose-500/15'
                          : 'border-[#14394f] bg-[#041520]/80 hover:border-rose-500/45'
                      }`}
                    >
                      <div className="flex aspect-[5/7] w-11 shrink-0 items-center justify-center rounded-md border border-rose-400/35 bg-rose-500/15 text-rose-300">
                        <Shuffle className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-sm text-white">
                          Random
                        </span>
                      </div>
                      {tabRandomSelected && (
                        <Check className="h-4 w-4 text-rose-400 shrink-0" />
                      )}
                    </button>
                  );
                })()}
                {cpuDeckList.map((deck) => {
                  const leader = deck.leaderId ? getCardById(deck.leaderId) : undefined;
                  const selected =
                    !isRandomCpuPresetSelected &&
                    !isRandomCpuSavedSelected &&
                    deck.id === selectedCpuDeck.id;
                  return (
                    <button
                      key={deck.id}
                      type="button"
                      onClick={() => setSelectedCpuDeckId(deck.id)}
                      onMouseEnter={() => leader && onHoverCard?.(leader.id)}
                      onMouseLeave={() => onHoverCard?.(null)}
                      className={`flex items-center gap-3 rounded-lg border p-2.5 text-left transition-colors ${
                        selected
                          ? 'border-rose-400 bg-rose-500/15'
                          : 'border-[#14394f] bg-[#041520]/80 hover:border-rose-500/45'
                      }`}
                    >
                      <div className="w-11 shrink-0">
                        {leader && (
                          <CardVisual
                            card={leader}
                            size="xs"
                            cosmetics={EMPTY_CARD_COSMETICS}
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-sm text-white">
                          {deck.name}
                        </span>
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-300/75 truncate">
                          {leader?.class && (
                            <ClassIcon characterClass={leader.class} className="h-3.5 w-3.5" />
                          )}
                          <span className="truncate">
                            Leader: {leader?.name ?? '—'} · {leader?.series ?? 'Core'}
                          </span>
                        </p>
                      </div>
                      {selected && <Check className="h-4 w-4 text-rose-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-4 border-t border-[#14394f] pt-4">
            <div>
              <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-sky-200/75">
                CPU Difficulty
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    {
                      id: 'easy',
                      label: 'Easy',
                      activeClass: 'border-emerald-400 bg-emerald-500/20 text-white',
                    },
                    {
                      id: 'medium',
                      label: 'Medium',
                      activeClass: 'border-sky-400 bg-sky-500/20 text-white',
                    },
                    {
                      id: 'hard',
                      label: 'Hard',
                      activeClass: 'border-rose-400 bg-rose-500/20 text-white',
                    },
                  ] as const
                ).map((opt) => {
                  const active = cpuDifficulty === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCpuDifficulty(opt.id)}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                        active
                          ? opt.activeClass
                          : 'border-[#14394f] bg-[#041520]/70 text-slate-300 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-sky-200/75">
                Turn Order
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'player1', label: 'You Go First' },
                    { id: 'cpu', value: 'player2', label: 'CPU First' },
                    { id: 'random', label: 'Coin Flip' },
                  ] as const
                ).map((opt) => {
                  const val = 'value' in opt ? opt.value : opt.id;
                  const active = firstPlayer === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setFirstPlayer(val)}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-sky-400 bg-sky-500/20 text-white'
                          : 'border-[#14394f] bg-[#041520]/70 text-slate-300 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#14394f] bg-[#041520]/75 px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                {turnTimerEnabled ? (
                  <Timer className="h-4 w-4 text-sky-400 shrink-0" />
                ) : (
                  <TimerOff className="h-4 w-4 text-sky-200/50 shrink-0" />
                )}
                <div className="text-xs font-semibold text-white">Turn Timer</div>
              </div>
              <div className="flex items-center gap-2">
                {turnTimerEnabled && (
                  <div className="inline-flex items-center gap-0.5 rounded-lg border border-[#1f4b66] bg-[#072030] p-0.5">
                    <button
                      type="button"
                      disabled={turnTimerSeconds <= MIN_TURN_TIMER_SECONDS}
                      onClick={() =>
                        setTurnTimerSeconds((s) =>
                          Math.max(MIN_TURN_TIMER_SECONDS, s - TURN_TIMER_STEP_SECONDS)
                        )
                      }
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-sky-200 hover:bg-[#0c2d42] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                      aria-label="Decrease turn timer by 30 seconds"
                      title="-30 seconds"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="min-w-[2.9rem] text-center font-mono text-xs font-bold text-white tabular-nums">
                      {formatTurnTimer(turnTimerSeconds)}
                    </span>
                    <button
                      type="button"
                      disabled={turnTimerSeconds >= MAX_TURN_TIMER_SECONDS}
                      onClick={() =>
                        setTurnTimerSeconds((s) =>
                          Math.min(MAX_TURN_TIMER_SECONDS, s + TURN_TIMER_STEP_SECONDS)
                        )
                      }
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
                  aria-checked={turnTimerEnabled}
                  onClick={() => setTurnTimerEnabled((v) => !v)}
                  className={`rounded-lg border px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap ${
                    turnTimerEnabled
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-[#1f4b66] bg-[#072030] text-sky-200/70 hover:text-white'
                  }`}
                >
                  {turnTimerEnabled ? 'On' : 'Off'}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#14394f] bg-[#041520]/75 px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white">Test mode</div>
                <p className="text-[11px] text-sky-200/65">
                  Match won&apos;t save to match history
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={testMode}
                aria-label="Test mode"
                onClick={onToggleTestMode}
                className="inline-flex shrink-0 items-center rounded-full p-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                    testMode
                      ? 'border-sky-400 bg-sky-500'
                      : 'border-[#255573] bg-[#072030]'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                      testMode ? 'translate-x-4' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              </button>
            </div>
          </div>
        </section>
      </div>

      {customMode && (
        <div className="mt-6">
          <CustomRulesPanel rules={customRules} onChange={handleCustomRulesChange} />
        </div>
      )}

      {renderStartControls(true)}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Pending Interaction Modal                                                  */
/* -------------------------------------------------------------------------- */

interface PendingInteractionModalProps {
  state: GameState;
  interaction: PendingInteraction;
  cosmeticsByPlayer?: Record<PlayerId, CardCosmeticsSnapshot>;
  onDispatch: (action: GameAction) => void;
  onHoverCard?: (cardId: CardId | null, ownerId?: PlayerId) => void;
}

export const PendingInteractionModal: React.FC<PendingInteractionModalProps> = ({
  state,
  interaction,
  cosmeticsByPlayer,
  onDispatch,
  onHoverCard,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [damageAlloc, setDamageAlloc] = useState<Record<string, number>>({});

  const candidateIds = useMemo(
    () => interaction.candidateIds ?? [],
    [interaction.candidateIds]
  );

  useEffect(() => {
    setSelectedId(null);
    if (interaction.kind === 'DIVIDE_DAMAGE') {
      const init: Record<string, number> = {};
      for (const cid of candidateIds) init[cid] = 0;
      setDamageAlloc(init);
    } else {
      setDamageAlloc({});
    }
  }, [interaction.id, interaction.kind, candidateIds]);

  const oppId = getOpponentId(interaction.playerId);
  const opp = state.players[oppId];
  const player = state.players[interaction.playerId];
  const playerCosmetics = cosmeticsByPlayer ? cosmeticsByPlayer[interaction.playerId] : undefined;
  const oppCosmetics = cosmeticsByPlayer ? cosmeticsByPlayer[oppId] : undefined;
  const sourceCard = interaction.sourceCardId
    ? getCardById(interaction.sourceCardId)
    : undefined;

  const allocatedSum = Object.values(damageAlloc).reduce((a, b) => a + b, 0);
  const totalNeeded = interaction.totalAmount ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#031018]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-2xl rounded-xl border border-[#1d4862] bg-[#082233] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#14394f] pb-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
              {sourceCard?.name ?? 'Card Effect'}
            </p>
            <h3 className="text-lg font-bold text-white">{interaction.title}</h3>
            <p className="mt-1 text-xs text-sky-100/80">{interaction.description}</p>
          </div>
          {interaction.coinResult && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${
                interaction.coinResult === 'HEADS'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                  : 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
              }`}
            >
              <Coins className="h-4 w-4" />
              {interaction.coinResult}
            </span>
          )}
        </div>

        <div className="mt-4">
          {interaction.kind === 'LOOK_TOP_DECK_KEEP_OR_DISCARD' && (
            <div className="flex flex-col items-center gap-4">
              {candidateIds[0] && getCardById(candidateIds[0]) && (
                <div
                  className="w-40"
                  onMouseEnter={() => onHoverCard?.(candidateIds[0], interaction.playerId)}
                  onMouseLeave={() => onHoverCard?.(null)}
                >
                  <CardVisual
                    card={getCardById(candidateIds[0])!}
                    size="md"
                    cosmetics={playerCosmetics}
                  />
                </div>
              )}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    onDispatch({
                      type: 'RESOLVE_INTERACTION',
                      playerId: interaction.playerId,
                      accept: true,
                    })
                  }
                  className="rounded-lg bg-sky-500 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400"
                >
                  Add to Hand
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onDispatch({
                      type: 'RESOLVE_INTERACTION',
                      playerId: interaction.playerId,
                      accept: false,
                    })
                  }
                  className="rounded-lg border border-rose-400/50 bg-rose-500/15 px-5 py-2.5 text-xs font-bold text-rose-200 hover:bg-rose-500/25"
                >
                  Discard It
                </button>
              </div>
            </div>
          )}

          {interaction.kind === 'REVEAL_CARD_CONFIRM' && (() => {
            const revealedId = candidateIds[0];
            const revealedCard = revealedId ? getCardById(revealedId) : undefined;
            const wasDiscarded = revealedCard?.type === 'Action Card';
            return (
              <div className="flex flex-col items-center gap-4">
                {revealedCard && (
                  <div
                    className={`w-44 max-w-[60vw] overflow-hidden rounded-lg shadow-xl ring-2 ${
                      wasDiscarded ? 'ring-rose-400/75' : 'ring-sky-400/55'
                    }`}
                    onMouseEnter={() => onHoverCard?.(revealedId, oppId)}
                    onMouseLeave={() => onHoverCard?.(null)}
                  >
                    <CardVisual
                      card={revealedCard}
                      size="md"
                      cosmetics={oppCosmetics}
                    />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() =>
                    onDispatch({
                      type: 'RESOLVE_INTERACTION',
                      playerId: interaction.playerId,
                      accept: true,
                    })
                  }
                  className="cursor-pointer rounded-lg bg-sky-500 px-6 py-2.5 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400 focus-visible:outline-2 focus-visible:outline-sky-300"
                >
                  Confirm
                </button>
              </div>
            );
          })()}

          {interaction.kind === 'PREVENT_DEFEAT_CHOICE' && (() => {
            const sourceCard = interaction.sourceCardId
              ? getCardById(interaction.sourceCardId)
              : undefined;
            const targetChar = player.board.find(
              (c) => c.instanceId === interaction.targetInstanceId
            );
            const targetCard = targetChar ? getCardById(targetChar.cardId) : undefined;
            const targetOwnerId = targetChar?.ownerId ?? interaction.playerId;
            const targetCosmetics = cosmeticsByPlayer ? cosmeticsByPlayer[targetOwnerId] : undefined;
            return (
              <div className="flex flex-col items-center gap-4 py-2">
                <div className="flex flex-wrap items-center justify-center gap-4">
                  {sourceCard && (
                    <div
                      onMouseEnter={() => onHoverCard?.(sourceCard.id, interaction.playerId)}
                      onMouseLeave={() => onHoverCard?.(null)}
                      className="flex flex-col items-center gap-1.5"
                    >
                      <div className="w-28">
                        <CardVisual
                          card={sourceCard}
                          size="xs"
                          cosmetics={playerCosmetics}
                        />
                      </div>
                      <span className="text-[11px] font-semibold text-sky-300">
                        {sourceCard.name}
                      </span>
                    </div>
                  )}
                  {targetCard && (
                    <div
                      onMouseEnter={() => onHoverCard?.(targetCard.id, targetOwnerId)}
                      onMouseLeave={() => onHoverCard?.(null)}
                      className="flex flex-col items-center gap-1.5"
                    >
                      <div className="w-28">
                        <CardVisual
                          card={targetCard}
                          size="xs"
                          cosmetics={targetCosmetics}
                        />
                      </div>
                      <span className="text-[11px] font-semibold text-amber-200">
                        {targetCard.name}
                      </span>
                    </div>
                  )}
                </div>
                {interaction.preventionKind === 'TOMMY' ? (
                  <p className="max-w-md text-center text-xs text-slate-300">
                    Activate <strong className="text-white">Take the Blame</strong> to defeat{' '}
                    <strong className="text-white">{sourceCard?.name ?? 'Tommy Mahoney'}</strong>{' '}
                    instead of <strong className="text-white">{targetCard?.name ?? 'your character'}</strong>?
                    If Tommy Mahoney is defeated this way, you gain{' '}
                    <strong className="text-emerald-300">+2 Core Health</strong>.
                  </p>
                ) : (
                  <p className="max-w-md text-center text-xs text-slate-300">
                    Activating <strong className="text-white">{sourceCard?.name ?? 'Sleight of Hand'}</strong>{' '}
                    discards it to return{' '}
                    <strong className="text-white">{targetCard?.name ?? 'your character'}</strong> to your
                    hand. Declining leaves your set card face-down.
                  </p>
                )}
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      onDispatch({
                        type: 'RESOLVE_INTERACTION',
                        playerId: interaction.playerId,
                        accept: true,
                      })
                    }
                    className="rounded-lg bg-sky-500 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400"
                  >
                    {interaction.preventionKind === 'TOMMY' ? 'Take the Blame' : 'Activate Sleight of Hand'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onDispatch({
                        type: 'RESOLVE_INTERACTION',
                        playerId: interaction.playerId,
                        accept: false,
                      })
                    }
                    className="rounded-lg border border-[#255573] px-5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-[#0e344b]"
                  >
                    Decline
                  </button>
                </div>
              </div>
            );
          })()}

          {interaction.kind === 'PREVENT_DAMAGE_CHOICE' && (
            <div className="flex flex-col items-center gap-4 py-2">
              <div className="flex items-center gap-2 text-sm text-sky-100">
                <Shield className="h-5 w-5 text-emerald-400" />
                <span>
                  Spend <strong>1 Core Energy</strong> ({player.coreEnergy} available) to prevent{' '}
                  <strong>{interaction.pendingDamageAmount}</strong> damage this turn?
                </span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    onDispatch({
                      type: 'RESOLVE_INTERACTION',
                      playerId: interaction.playerId,
                      accept: true,
                    })
                  }
                  className="rounded-lg bg-emerald-500 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Pay 1 Energy &amp; Prevent
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onDispatch({
                      type: 'RESOLVE_INTERACTION',
                      playerId: interaction.playerId,
                      accept: false,
                    })
                  }
                  className="rounded-lg border border-[#255573] px-5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-[#0e344b]"
                >
                  Take Damage
                </button>
              </div>
            </div>
          )}

          {interaction.kind === 'DIVIDE_DAMAGE' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-sky-200">
                <span>Assign exact damage across opponent characters:</span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    allocatedSum === totalNeeded ? 'text-emerald-300' : 'text-sky-300'
                  }`}
                >
                  {allocatedSum} / {totalNeeded} Assigned
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {candidateIds.map((instId) => {
                  const ch = opp.board.find((c) => c.instanceId === instId);
                  const card = ch ? getCardById(ch.cardId) : undefined;
                  if (!ch || !card) return null;
                  const amt = damageAlloc[instId] ?? 0;
                  const targetOwnerId = ch.ownerId ?? oppId;
                  const targetCosmetics = cosmeticsByPlayer
                    ? cosmeticsByPlayer[targetOwnerId]
                    : undefined;
                  return (
                    <div
                      key={instId}
                      onMouseEnter={() => onHoverCard?.(card.id, targetOwnerId)}
                      onMouseLeave={() => onHoverCard?.(null)}
                      className="flex flex-col items-center gap-2 rounded-lg border border-[#14394f] bg-[#041520] p-2"
                    >
                      <div className="w-24">
                        <CardVisual card={card} size="xs" cosmetics={targetCosmetics} />
                      </div>
                      <span className="text-[11px] font-semibold text-white truncate max-w-full">
                        {card.name}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setDamageAlloc((prev) => ({
                              ...prev,
                              [instId]: Math.max(0, (prev[instId] ?? 0) - 1),
                            }))
                          }
                          className="h-7 w-7 rounded border border-[#255573] text-sm font-bold text-white hover:bg-[#0f344a]"
                        >
                          -
                        </button>
                        <span className="w-6 text-center font-mono text-sm font-bold text-rose-300 tabular-nums">
                          {amt}
                        </span>
                        <button
                          type="button"
                          disabled={allocatedSum >= totalNeeded}
                          onClick={() =>
                            setDamageAlloc((prev) => ({
                              ...prev,
                              [instId]: (prev[instId] ?? 0) + 1,
                            }))
                          }
                          className="h-7 w-7 rounded border border-[#255573] text-sm font-bold text-white hover:bg-[#0f344a] disabled:opacity-40"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={allocatedSum !== totalNeeded}
                  onClick={() =>
                    onDispatch({
                      type: 'RESOLVE_INTERACTION',
                      playerId: interaction.playerId,
                      distribution: damageAlloc,
                    })
                  }
                  className="rounded-lg bg-sky-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
                >
                  Confirm Damage
                </button>
              </div>
            </div>
          )}

          {(interaction.kind === 'SEARCH_DECK' ||
            interaction.kind === 'DISCARD_HAND_CARD_THEN_SEARCH' ||
            interaction.kind === 'CHOOSE_OPPONENT_HAND_LOCK' ||
            interaction.kind === 'CHOOSE_ACTION_FROM_DISCARD' ||
            interaction.kind === 'CHOOSE_DISCARD_ACTION_REPLAY' ||
            interaction.kind === 'COIN_FLIP_TARGET' ||
            interaction.kind === 'CHOOSE_SACRIFICE_FOR_APOCALYPSE') && (
            <div className="space-y-4">
              <div className="grid max-h-[340px] grid-cols-3 gap-3 overflow-y-auto cf-scroll p-1 sm:grid-cols-4">
                {candidateIds.map((id) => {
                  const boardChar =
                    player.board.find((c) => c.instanceId === id) ??
                    opp.board.find((c) => c.instanceId === id);
                  const cardId = boardChar ? boardChar.cardId : id;
                  const card = getCardById(cardId);
                  if (!card) return null;
                  const active = selectedId === id;
                  const candidateOwnerId: PlayerId = boardChar
                    ? boardChar.ownerId
                    : interaction.kind === 'CHOOSE_OPPONENT_HAND_LOCK'
                      ? oppId
                      : interaction.playerId;
                  const candidateCosmetics = cosmeticsByPlayer
                    ? cosmeticsByPlayer[candidateOwnerId]
                    : undefined;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSelectedId(id)}
                      onMouseEnter={() => onHoverCard?.(card.id, candidateOwnerId)}
                      onMouseLeave={() => onHoverCard?.(null)}
                      className={`flex flex-col items-center rounded-lg border p-1.5 transition-colors ${
                        active
                          ? 'border-emerald-400 bg-emerald-500/15'
                          : 'border-[#14394f] bg-[#041520] hover:border-sky-400/60'
                      }`}
                    >
                      <div className="w-full">
                        <CardVisual card={card} size="sm" cosmetics={candidateCosmetics} />
                      </div>
                      <span className="mt-1 truncate max-w-full text-[11px] font-semibold text-white">
                        {card.name}
                      </span>
                      {boardChar && (
                        <span className="font-mono text-[10px] text-sky-300 tabular-nums">
                          {getEffectivePower(state, boardChar)}/{getEffectiveDefense(state, boardChar)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!selectedId}
                  onClick={() =>
                    selectedId &&
                    onDispatch({
                      type: 'RESOLVE_INTERACTION',
                      playerId: interaction.playerId,
                      selectedIds: [selectedId],
                    })
                  }
                  className="rounded-lg bg-sky-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
                >
                  Confirm Selection
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Pile Inspector Modal (Discard / Removed)                                   */
/* -------------------------------------------------------------------------- */

interface PileInspectorModalProps {
  title: string;
  cardIds: CardId[];
  ownerId?: PlayerId;
  cosmetics?: CardCosmeticsSnapshot | null;
  canActivateKyrie?: boolean;
  onActivateKyrie?: () => void;
  onClose: () => void;
  onHoverCard?: (cardId: CardId | null, ownerId?: PlayerId) => void;
}

export const PileInspectorModal: React.FC<PileInspectorModalProps> = ({
  title,
  cardIds,
  ownerId,
  cosmetics,
  canActivateKyrie = false,
  onActivateKyrie,
  onClose,
  onHoverCard,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#031018]/80 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-3xl rounded-xl border border-[#1d4862] bg-[#082233] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-[#14394f] pb-3">
          <div>
            <h3 className="text-lg font-bold text-white">{title}</h3>
            <p className="text-xs text-sky-200/70 tabular-nums">{cardIds.length} cards</p>
          </div>
          <div className="flex items-center gap-2">
            {canActivateKyrie && onActivateKyrie && (
              <button
                type="button"
                onClick={onActivateKyrie}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                <Shield className="h-3.5 w-3.5" />
                Activate Kyrie (1 Energy)
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sky-200 hover:bg-[#0f344a] hover:text-white"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {cardIds.length === 0 ? (
          <p className="py-12 text-center text-sm text-sky-200/60">No cards in this pile.</p>
        ) : (
          <div className="mt-4 grid max-h-[60vh] grid-cols-3 gap-3 overflow-y-auto cf-scroll pr-1 sm:grid-cols-5">
            {cardIds.map((cid, idx) => {
              const card = getCardById(cid);
              if (!card) return null;
              return (
                <div
                  key={`${cid}_${idx}`}
                  onMouseEnter={() => onHoverCard?.(card.id, ownerId)}
                  onMouseLeave={() => onHoverCard?.(null)}
                  className="flex flex-col items-center gap-1"
                >
                  <CardVisual card={card} size="sm" cosmetics={cosmetics} />
                  <span className="truncate max-w-full text-[10px] text-sky-100/80">
                    {card.name}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* End-of-Turn Hand Limit Discard Modal                                       */
/* -------------------------------------------------------------------------- */

export const HandLimitDiscardModal: React.FC<{
  hand: CardId[];
  handSizeLimit?: number;
  ownerId?: PlayerId;
  cosmetics?: CardCosmeticsSnapshot | null;
  onConfirm: (cardIds: CardId[]) => void;
  onHoverCard?: (cardId: CardId | null, ownerId?: PlayerId) => void;
}> = ({ hand, handSizeLimit = 7, ownerId, cosmetics, onConfirm, onHoverCard }) => {
  const targetHand = getHandDiscardTarget(handSizeLimit);
  const required = Math.max(0, hand.length - targetHand);
  const [pickedIndices, setPickedIndices] = useState<number[]>([]);

  useEffect(() => {
    setPickedIndices([]);
  }, [hand.length, targetHand]);

  const toggleIndex = (idx: number) => {
    setPickedIndices((prev) => {
      if (prev.includes(idx)) return prev.filter((i) => i !== idx);
      if (prev.length >= required) return prev;
      return [...prev, idx];
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#031018]/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-3xl rounded-xl border border-rose-500/45 bg-[#082233] p-5 shadow-2xl">
        <div className="border-b border-[#14394f] pb-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-rose-300">
            End Step · Hand Limit Rule
          </p>
          <h3 className="text-lg font-bold text-white">
            Discard {required} card{required === 1 ? '' : 's'} down to {targetHand}
          </h3>
          <p className="text-xs text-sky-200/75">
            Selected {pickedIndices.length} / {required}
          </p>
        </div>

        <div className="mt-4 grid max-h-[52vh] grid-cols-3 gap-3 overflow-y-auto cf-scroll sm:grid-cols-5">
          {hand.map((cid, idx) => {
            const card = getCardById(cid);
            if (!card) return null;
            const picked = pickedIndices.includes(idx);
            return (
              <button
                key={`${cid}_${idx}`}
                type="button"
                onClick={() => toggleIndex(idx)}
                onMouseEnter={() => onHoverCard?.(card.id, ownerId)}
                onMouseLeave={() => onHoverCard?.(null)}
                className={`rounded-lg border p-1.5 transition-colors ${
                  picked
                    ? 'border-rose-400 bg-rose-500/20'
                    : 'border-[#14394f] bg-[#041520] hover:border-sky-400/60'
                }`}
              >
                <CardVisual card={card} size="sm" cosmetics={cosmetics} />
                <span className="mt-1 block truncate text-[10px] text-white">{card.name}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            disabled={pickedIndices.length !== required}
            onClick={() => onConfirm(pickedIndices.map((i) => hand[i]))}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-5 py-2 text-xs font-bold text-white hover:bg-rose-400 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Discard &amp; End Turn
          </button>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Complex Card Play Modal (Formify / Multi-Choice / X-Cost / Discard Select) */
/* -------------------------------------------------------------------------- */

export type CardPlayModalRequest =
  | { kind: 'FORMIFY'; card: CardDefinition; setInstanceId?: string }
  | {
      kind: 'MULTI_CHOICE';
      card: CardDefinition;
      instanceId?: string;
      abilityId?: string;
      setInstanceId?: string;
    }
  | { kind: 'X_COST'; card: CardDefinition; setInstanceId?: string }
  | { kind: 'DISCARD_MULTI_ACTION'; card: CardDefinition; setInstanceId?: string }
  | {
      kind: 'DISCARD_ONE_CHARACTER';
      card: CardDefinition;
      filter: 'CORE' | 'AOT' | 'BRAVE' | 'ANY_CHAR';
      instanceId?: string;
      abilityId?: string;
      setInstanceId?: string;
    };

export const CardPlayOptionModal: React.FC<{
  state: GameState;
  playerId: PlayerId;
  cosmetics?: CardCosmeticsSnapshot | null;
  request: CardPlayModalRequest;
  onCancel: () => void;
  onSubmit: (payload: {
    targetIds?: string[];
    chosenCost?: number;
    branchIndex?: number;
  }) => void;
  onHoverCard?: (cardId: CardId | null, ownerId?: PlayerId) => void;
}> = ({ state, playerId, cosmetics, request, onCancel, onSubmit, onHoverCard }) => {
  const player = state.players[playerId];
  const opp = state.players[getOpponentId(playerId)];

  const [selectedFormId, setSelectedFormId] = useState<string>('');
  const [selectedBaseId, setSelectedBaseId] = useState<string>('');
  const [selectedList, setSelectedList] = useState<string[]>([]);
  const [xCost, setXCost] = useState<number>(Math.min(2, player.coreEnergy));

  // Formify options
  const formPairs = useMemo(() => {
    if (request.kind !== 'FORMIFY') return [];
    const pairs: { formCard: CardDefinition; baseChars: { instanceId: string; card: CardDefinition }[] }[] = [];
    const sourcePool =
      request.card.id === '001'
        ? player.hand
        : request.card.id === '004'
          ? player.discardPile
          : [...player.hand, ...player.deck];

    const uniqueForms = Array.from(new Set(sourcePool))
      .map((cid) => getCardById(cid))
      .filter((c): c is CardDefinition => Boolean(c && c.type === 'Character Form'));

    for (const fc of uniqueForms) {
      const cost = request.card.id === '004' ? (fc.cost ?? 0) + 2 : fc.cost ?? 0;
      if (cost > player.coreEnergy) continue;
      if (request.card.id === '070' && fc.id !== '068' && fc.id !== '069') continue;
      if (request.card.id === '087' && fc.id !== '085' && fc.id !== '086') continue;

      const bases = player.board
        .map((bc) => ({ instanceId: bc.instanceId, card: getCardById(bc.cardId)! }))
        .filter((b) => {
          if (!b.card || b.card.type !== 'Core Character') return false;
          if (request.card.id === '070') return b.card.id === '062';
          return b.card.name === fc.formOf;
        });

      if (bases.length > 0) {
        pairs.push({ formCard: fc, baseChars: bases });
      }
    }
    return pairs;
  }, [request, player]);

  useEffect(() => {
    if (formPairs.length > 0) {
      setSelectedFormId(formPairs[0].formCard.id);
      setSelectedBaseId(formPairs[0].baseChars[0].instanceId);
    }
  }, [formPairs]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const isStyleSwitchModal =
    request.card.id === '081' ||
    (request.kind === 'MULTI_CHOICE' && request.abilityId === '081_style_switch');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#031018]/80 p-4 backdrop-blur-sm"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-[#1d4862] bg-[#082233] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#14394f] pb-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
              {isStyleSwitchModal ? 'Style Switch' : 'Configure Card'}
            </p>
            <h3 className="text-lg font-bold text-white">{request.card.name}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sky-200 hover:bg-[#0f344a]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {request.kind === 'FORMIFY' && (
            <>
              {formPairs.length === 0 ? (
                <p className="text-sm text-rose-300">
                  No affordable Character Form + valid Core Character pair available.
                </p>
              ) : (
                <>
                  <div>
                    <span className="block text-xs font-semibold text-sky-200 mb-2">
                      1. Select Character Form
                    </span>
                    <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                      {formPairs.map(({ formCard, baseChars }) => {
                        const active = selectedFormId === formCard.id;
                        const cost =
                          request.card.id === '004'
                            ? (formCard.cost ?? 0) + 2
                            : formCard.cost ?? 0;
                        return (
                          <button
                            key={formCard.id}
                            type="button"
                            onClick={() => {
                              setSelectedFormId(formCard.id);
                              setSelectedBaseId(baseChars[0].instanceId);
                            }}
                            onMouseEnter={() => onHoverCard?.(formCard.id, playerId)}
                            onMouseLeave={() => onHoverCard?.(null)}
                            className={`rounded-lg border p-1.5 text-center ${
                              active
                                ? 'border-emerald-400 bg-emerald-500/15'
                                : 'border-[#14394f] bg-[#041520]'
                            }`}
                          >
                            <CardVisual card={formCard} size="sm" cosmetics={cosmetics} />
                            <span className="mt-1 block truncate text-[10px] font-semibold text-white">
                              {formCard.name}
                            </span>
                            <span className="font-mono text-[10px] text-sky-300 tabular-nums">
                              {cost} Energy
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-sky-200 mb-2">
                      2. Select Base Core Character on Board
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {(
                        formPairs.find((p) => p.formCard.id === selectedFormId)?.baseChars ?? []
                      ).map((b) => (
                        <button
                          key={b.instanceId}
                          type="button"
                          onClick={() => setSelectedBaseId(b.instanceId)}
                          className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                            selectedBaseId === b.instanceId
                              ? 'border-sky-400 bg-sky-500/20 text-white'
                              : 'border-[#14394f] bg-[#041520] text-slate-300'
                          }`}
                        >
                          {b.card.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={onCancel}
                      className="rounded-lg border border-[#255573] px-4 py-2 text-xs font-semibold text-slate-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={!selectedFormId || !selectedBaseId}
                      onClick={() => onSubmit({ targetIds: [selectedFormId, selectedBaseId] })}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Formify
                    </button>
                  </div>
                </>
              )}
            </>
          )}

          {request.kind === 'MULTI_CHOICE' && (
            <div className="space-y-2.5">
              {request.card.id === '021' && (
                <>
                  <button
                    type="button"
                    onClick={() => onSubmit({ branchIndex: 0 })}
                    className="w-full rounded-lg border border-sky-400/50 bg-[#041520] p-3 text-left text-xs text-white hover:bg-sky-500/15"
                  >
                    <strong>Option 1:</strong> Return all your fallen Characters from discard to hand (
                    {player.discardPile.filter((id) => {
                      const c = getCardById(id);
                      return c && isCharacterCard(c);
                    }).length}{' '}
                    ready)
                  </button>
                  <button
                    type="button"
                    onClick={() => onSubmit({ branchIndex: 1 })}
                    className="w-full rounded-lg border border-rose-400/50 bg-[#041520] p-3 text-left text-xs text-white hover:bg-rose-500/15"
                  >
                    <strong>Option 2:</strong> Defeat all Character Forms your opponent controls (
                    {
                      opp.board.filter((c) => getCardById(c.cardId)?.type === 'Character Form')
                        .length
                    }{' '}
                    on board)
                  </button>
                </>
              )}

              {request.card.id === '011' && (
                <>
                  {player.board.some((c) => getCardById(c.cardId)?.class === 'Brave') && (
                    <button
                      type="button"
                      onClick={() => onSubmit({ branchIndex: 0 })}
                      className="w-full rounded-lg border border-sky-400/50 bg-[#041520] p-3 text-left text-xs text-white hover:bg-sky-500/15"
                    >
                      Control <strong>Brave</strong> → Search a <strong>Cowardly</strong>{' '}
                      character from deck
                    </button>
                  )}
                  {player.board.some((c) => getCardById(c.cardId)?.class === 'Cowardly') && (
                    <button
                      type="button"
                      onClick={() => onSubmit({ branchIndex: 1 })}
                      className="w-full rounded-lg border border-sky-400/50 bg-[#041520] p-3 text-left text-xs text-white hover:bg-sky-500/15"
                    >
                      Control <strong>Cowardly</strong> → Search a <strong>Brave</strong>{' '}
                      character from deck
                    </button>
                  )}
                </>
              )}

              {isStyleSwitchModal && (
                <>
                  <button
                    type="button"
                    onClick={() => onSubmit({ branchIndex: 0 })}
                    className="w-full rounded-lg border border-rose-400/50 bg-[#041520] p-3 text-left text-xs text-white hover:bg-rose-500/15"
                  >
                    Gain +1 Power until your next turn &amp; Untap
                  </button>
                  <button
                    type="button"
                    onClick={() => onSubmit({ branchIndex: 1 })}
                    className="w-full rounded-lg border border-emerald-400/50 bg-[#041520] p-3 text-left text-xs text-white hover:bg-emerald-500/15"
                  >
                    Gain +1 Defense until your next turn &amp; Untap
                  </button>
                  <button
                    type="button"
                    onClick={() => onSubmit({ branchIndex: 2 })}
                    className="w-full rounded-lg border border-sky-400/50 bg-[#041520] p-3 text-left text-xs text-white hover:bg-sky-500/15"
                  >
                    Cannot be blocked until your next turn &amp; Untap
                  </button>
                </>
              )}
            </div>
          )}

          {request.kind === 'X_COST' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-sky-200">
                <span>Choose X Core Energy to spend (Target gets +X Power this turn):</span>
                <span className="font-mono text-base font-bold text-sky-300 tabular-nums">
                  +{xCost} Power
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={Math.max(1, player.coreEnergy)}
                value={xCost}
                onChange={(e) => setXCost(Number(e.target.value))}
                className="w-full accent-sky-400"
              />
              <div className="grid grid-cols-2 gap-2">
                {player.board
                  .filter((c) => getCardById(c.cardId)?.class === 'Strong')
                  .map((c) => {
                    const cc = getCardById(c.cardId)!;
                    return (
                      <button
                        key={c.instanceId}
                        type="button"
                        onClick={() => onSubmit({ targetIds: [c.instanceId], chosenCost: xCost })}
                        className="rounded-lg border border-[#14394f] bg-[#041520] p-2.5 text-left text-xs font-semibold text-white hover:border-sky-400"
                      >
                        Buff {cc.name} (+{xCost} Power)
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          {request.kind === 'DISCARD_MULTI_ACTION' && (
            <div className="space-y-3">
              <p className="text-xs text-sky-200/80">
                Select up to 3 Action or Reaction cards from your discard pile ({selectedList.length}/3):
              </p>
              <div className="grid max-h-64 grid-cols-3 gap-2 overflow-y-auto cf-scroll sm:grid-cols-4">
                {player.discardPile
                  .filter((cid) => {
                    const c = getCardById(cid);
                    return c && (c.type === 'Action Card' || c.type === 'Reaction Card');
                  })
                  .map((cid, idx) => {
                    const c = getCardById(cid)!;
                    const key = `${cid}__${idx}`;
                    const active = selectedList.includes(key);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() =>
                          setSelectedList((prev) =>
                            prev.includes(key)
                              ? prev.filter((k) => k !== key)
                              : prev.length < 3
                                ? [...prev, key]
                                : prev
                          )
                        }
                        onMouseEnter={() => onHoverCard?.(c.id, playerId)}
                        onMouseLeave={() => onHoverCard?.(null)}
                        className={`rounded-lg border p-1 ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/20'
                            : 'border-[#14394f] bg-[#041520]'
                        }`}
                      >
                        <CardVisual card={c} size="xs" cosmetics={cosmetics} />
                        <span className="mt-1 block truncate text-[10px] text-white">{c.name}</span>
                      </button>
                    );
                  })}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={selectedList.length === 0}
                  onClick={() =>
                    onSubmit({ targetIds: selectedList.map((k) => k.split('__')[0]) })
                  }
                  className="rounded-lg bg-sky-500 px-5 py-2 text-xs font-bold text-slate-950 disabled:opacity-40"
                >
                  Return {selectedList.length} Card(s)
                </button>
              </div>
            </div>
          )}

          {request.kind === 'DISCARD_ONE_CHARACTER' && (
            <div className="grid max-h-64 grid-cols-3 gap-2.5 overflow-y-auto cf-scroll sm:grid-cols-4">
              {Array.from(
                new Set(
                  player.discardPile.filter((cid) => {
                    const c = getCardById(cid);
                    if (!c || !isCharacterCard(c)) return false;
                    if (request.filter === 'CORE') return c.type === 'Core Character';
                    if (request.filter === 'AOT') return c.series === 'Attack on Titan';
                    if (request.filter === 'BRAVE') return c.class === 'Brave';
                    return true;
                  })
                )
              ).map((cid) => {
                const c = getCardById(cid)!;
                return (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => onSubmit({ targetIds: [cid] })}
                    onMouseEnter={() => onHoverCard?.(c.id, playerId)}
                    onMouseLeave={() => onHoverCard?.(null)}
                    className="rounded-lg border border-[#14394f] bg-[#041520] p-1.5 hover:border-sky-400"
                  >
                    <CardVisual card={c} size="sm" cosmetics={cosmetics} />
                    <span className="mt-1 block truncate text-[10px] font-semibold text-white">
                      {c.name}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Victory / Defeat Modal                                                     */
/* -------------------------------------------------------------------------- */

export const VictoryDefeatModal: React.FC<{
  state: GameState;
  viewerId?: PlayerId;
  opponentLeft?: boolean;
  suppress?: boolean;
  performanceOptimization?: boolean;
  playAgainLabel?: string;
  exitLabel?: string;
  onPlayAgain?: () => void;
  onChangeDecks: () => void;
  onWatchReplay?: () => void;
  onExportReplay?: () => void;
  onCopyLog?: () => Promise<boolean> | boolean;
  discordPostStatus?: 'idle' | 'sending' | 'sent' | 'error';
  discordPostError?: string | null;
  onSendToDiscord?: () => void;
}> = ({
  state,
  viewerId = 'player1',
  opponentLeft = false,
  suppress = false,
  performanceOptimization = false,
  playAgainLabel = 'Play Again',
  exitLabel = 'Change Decks',
  onPlayAgain,
  onChangeDecks,
  onWatchReplay,
  onExportReplay,
  onCopyLog,
  discordPostStatus = 'idle',
  discordPostError = null,
  onSendToDiscord,
}) => {
  const [replayExported, setReplayExported] = useState(false);
  const [logCopied, setLogCopied] = useState(false);
  const perfOpt = Boolean(performanceOptimization);
  const show = Boolean(state.winnerId && !suppress);
  const oppId = getOpponentId(viewerId);
  const me = state.players[viewerId];
  const opp = state.players[oppId];
  const playerWon = state.winnerId === viewerId;
  const isForfeitResult = me.coreHealth > 0 && opp.coreHealth > 0;

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="victory_defeat_modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: perfOpt ? 0.2 : 0.24 }}
          className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
            perfOpt ? 'bg-[#031018]/88' : 'bg-[#031018]/82 backdrop-blur-sm'
          }`}
          role="dialog"
          aria-modal="true"
        >
          <motion.div
            style={{ willChange: 'transform, opacity' }}
            initial={{ opacity: 0, scale: perfOpt ? 0.92 : 0.88, y: perfOpt ? 14 : 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: perfOpt ? 0.96 : 0.94, y: perfOpt ? 8 : 10 }}
            transition={
              perfOpt
                ? { type: 'tween', duration: 0.24, ease: [0.22, 1, 0.36, 1] }
                : { type: 'spring', stiffness: 360, damping: 26 }
            }
            className={`relative w-full max-w-md overflow-hidden rounded-xl border p-6 text-center transform-gpu ${
              playerWon
                ? perfOpt
                  ? 'border-amber-300/45 bg-gradient-to-b from-[#0a2b40] via-[#072030] to-[#051724] shadow-xl'
                  : 'border-amber-300/45 bg-gradient-to-b from-[#0a2b40] via-[#072030] to-[#051724] shadow-2xl shadow-[0_0_50px_rgba(56,189,248,0.25)]'
                : perfOpt
                  ? 'border-rose-500/45 bg-gradient-to-b from-[#250b16] via-[#130a14] to-[#08121c] shadow-xl'
                  : 'border-rose-500/45 bg-gradient-to-b from-[#250b16] via-[#130a14] to-[#08121c] shadow-2xl shadow-[0_0_50px_rgba(244,63,94,0.22)]'
            }`}
          >
            {/* Top accent sheen */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-x-0 top-0 h-1 ${
                playerWon
                  ? 'bg-gradient-to-r from-transparent via-amber-300 to-transparent'
                  : 'bg-gradient-to-r from-transparent via-rose-500 to-transparent'
              }`}
            />

            <motion.div
              initial={{ scale: perfOpt ? 0.6 : 0.5, rotate: playerWon ? -12 : 10, opacity: 0 }}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              transition={
                perfOpt
                  ? { type: 'tween', duration: 0.24, delay: 0.05, ease: [0.22, 1, 0.36, 1] }
                  : { type: 'spring', stiffness: 420, damping: 22, delay: 0.08 }
              }
              className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full border-2 transform-gpu ${
                playerWon
                  ? perfOpt
                    ? 'border-amber-300/70 bg-gradient-to-b from-amber-400/20 to-emerald-500/20 text-amber-200'
                    : 'border-amber-300/70 bg-gradient-to-b from-amber-400/20 to-emerald-500/20 text-amber-200 shadow-[0_0_24px_rgba(251,191,36,0.35)]'
                  : perfOpt
                    ? 'border-rose-400/60 bg-rose-500/20 text-rose-300'
                    : 'border-rose-400/60 bg-rose-500/20 text-rose-300 shadow-[0_0_24px_rgba(244,63,94,0.3)]'
              }`}
            >
              {playerWon ? <Crown className="h-7 w-7" /> : <Swords className="h-7 w-7" />}
            </motion.div>

            <motion.h2
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'tween', duration: 0.25, delay: 0.12 }}
              className={`mt-4 font-logo text-3xl font-bold uppercase tracking-[0.12em] ${
                playerWon
                  ? 'bg-gradient-to-b from-amber-100 via-white to-sky-300 bg-clip-text text-transparent'
                  : 'text-rose-300'
              }`}
            >
              {playerWon ? 'Victory!' : 'Defeat'}
            </motion.h2>
            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ type: 'tween', duration: 0.24, delay: 0.18 }}
              className="mt-1 text-sm text-sky-100/85"
            >
              {isForfeitResult
                ? state.lastEvent?.summary ||
                  (playerWon
                    ? `${opp.name} forfeited the match. You win!`
                    : `You forfeited the match. ${opp.name} wins.`)
                : playerWon
                  ? `You shattered ${opp.name}'s Core!`
                  : `${opp.name} reduced your Core Health to 0.`}
            </motion.p>

            <motion.dl
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'tween', duration: 0.26, delay: 0.22 }}
              className="mt-5 grid grid-cols-3 gap-2 rounded-lg border border-[#14394f] bg-[#041520]/90 p-3 text-xs"
            >
              <div>
                <dt className="truncate text-sky-200/70">Your Core</dt>
                <dd className="mt-0.5 font-mono text-base font-bold text-white tabular-nums">
                  {me.coreHealth}
                </dd>
              </div>
              <div>
                <dt className="text-sky-200/70">Turns</dt>
                <dd className="mt-0.5 font-mono text-base font-bold text-sky-300 tabular-nums">
                  {state.turnNumber}
                </dd>
              </div>
              <div>
                <dt className="truncate text-rose-200/70">{opp.name} Core</dt>
                <dd className="mt-0.5 font-mono text-base font-bold text-white tabular-nums">
                  {opp.coreHealth}
                </dd>
              </div>
            </motion.dl>

            {opponentLeft && (
              <p className="mt-3 text-xs text-sky-200/65">
                Your opponent disconnected from the room.
              </p>
            )}

            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'tween', duration: 0.24, delay: 0.26 }}
              className="mt-6 flex items-center justify-center gap-3"
            >
              {onPlayAgain && !opponentLeft && (
                <button
                  type="button"
                  onClick={onPlayAgain}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-sky-500 px-5 text-xs font-bold text-slate-950 hover:bg-sky-400 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {playAgainLabel}
                </button>
              )}
              <button
                type="button"
                onClick={onChangeDecks}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#255573] px-4 text-xs font-semibold text-sky-100 hover:bg-[#0f344a] whitespace-nowrap"
              >
                {exitLabel}
              </button>
            </motion.div>

            {(onWatchReplay || onExportReplay || onCopyLog || onSendToDiscord) && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ type: 'tween', duration: 0.24, delay: 0.3 }}
                className="mt-3 border-t border-[#14394f] pt-3"
              >
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {onWatchReplay && (
                    <button
                      type="button"
                      onClick={onWatchReplay}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-sky-400/45 bg-sky-500/10 px-3.5 text-xs font-semibold text-sky-200 transition-colors hover:border-sky-300 hover:bg-sky-500/20 hover:text-white whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Watch Replay
                    </button>
                  )}
                  {onExportReplay && (
                    <button
                      type="button"
                      onClick={() => {
                        onExportReplay();
                        setReplayExported(true);
                        window.setTimeout(() => setReplayExported(false), 1800);
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#255573] bg-[#041520] px-3.5 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap"
                    >
                      {replayExported ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Download className="h-3.5 w-3.5 text-sky-400" />
                      )}
                      {replayExported ? 'Replay Exported' : 'Export Replay'}
                    </button>
                  )}
                  {onCopyLog && (
                    <button
                      type="button"
                      onClick={() => {
                        void Promise.resolve(onCopyLog()).then((copied) => {
                          if (!copied) return;
                          setLogCopied(true);
                          window.setTimeout(() => setLogCopied(false), 1800);
                        });
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#255573] bg-[#041520] px-3.5 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap"
                    >
                      {logCopied ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-sky-400" />
                      )}
                      {logCopied ? 'Log Copied' : 'Copy Log'}
                    </button>
                  )}
                  {onSendToDiscord && (
                    <button
                      type="button"
                      disabled={discordPostStatus === 'sending' || discordPostStatus === 'sent'}
                      onClick={onSendToDiscord}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:cursor-not-allowed ${
                        discordPostStatus === 'sent'
                          ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                          : discordPostStatus === 'error'
                            ? 'border-rose-400/50 bg-rose-500/10 text-rose-100 hover:border-rose-300 hover:bg-rose-500/20'
                            : 'border-[#255573] bg-[#041520] text-sky-100 hover:border-sky-400 hover:text-white disabled:opacity-70'
                      }`}
                    >
                      {discordPostStatus === 'sending' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-300" />
                      ) : discordPostStatus === 'sent' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <svg
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          aria-hidden="true"
                          className="h-3.5 w-3.5 text-sky-300"
                        >
                          <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
                        </svg>
                      )}
                      {discordPostStatus === 'sending'
                        ? 'Sending…'
                        : discordPostStatus === 'sent'
                          ? 'Sent to Discord'
                          : discordPostStatus === 'error'
                            ? 'Retry Discord Post'
                            : 'Send to Discord'}
                    </button>
                  )}
                </div>
                {onSendToDiscord && discordPostStatus === 'error' && discordPostError && (
                  <p className="mt-2 text-xs text-rose-300" role="alert">
                    {discordPostError}
                  </p>
                )}
              </motion.div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
