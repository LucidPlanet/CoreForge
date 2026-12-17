import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Download,
  Eye,
  Gamepad2,
  Image,
  Layers,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Volume2,
  ZoomIn,
} from 'lucide-react';
import { CardVisual } from '@/src/components/CardVisual';
import { CardZoomModal } from '@/src/components/CardZoomModal';
import { getCardById } from '@/src/data/cardCatalog';
import { ALT_ART_CARD_IDS } from '@/src/data/cardImages';
import { CardDefinition, Deck } from '@/src/engine/types';
import {
  CoreForgeBackupPayload,
  parseAndValidateBackup,
  serializeAllAppData,
} from '@/src/utils/backupSerialization';
import {
  BattleScalePreferences,
  CardMoveAnimationSpeed,
  CpuDifficulty,
  CpuSpeedPreset,
  DEFAULT_BATTLE_SCALE,
  DEFAULT_USER_PREFERENCES,
  DeckbuilderGridDensity,
  MAX_PLAYER_NAME_LENGTH,
  MAX_TURN_TIMER_SECONDS,
  MIN_TURN_TIMER_SECONDS,
  ReduceAnimationsMode,
  TURN_TIMER_STEP_SECONDS,
  UserPreferences,
  formatTurnTimer,
  sanitizePlayerName,
} from '@/src/utils/preferencesStorage';
import { playSfx } from '@/src/utils/soundEffects';
import { PlayerStats } from '@/src/utils/statsStorage';

interface PreferencesPageProps {
  preferences: UserPreferences;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onResetPreferences: () => void;
  savedDecks: Deck[];
  stats: PlayerStats;
  onImportBackup: (payload: CoreForgeBackupPayload, mode: 'merge' | 'replace') => void;
}

interface ToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  actionSlot?: React.ReactNode;
}

const ToggleRow: React.FC<ToggleRowProps> = ({
  label,
  description,
  checked,
  onChange,
  actionSlot,
}) => (
  <div className="flex items-center justify-between gap-4 py-3">
    <div className="min-w-0">
      <div className="text-sm font-semibold text-white">{label}</div>
      <p className="mt-0.5 text-xs text-sky-200/70">{description}</p>
    </div>
    <div className="flex items-center gap-2.5 shrink-0">
      {actionSlot}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-colors ${
          checked
            ? 'border-sky-400 bg-sky-500'
            : 'border-[#255573] bg-[#041520]'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  </div>
);

export const PreferencesPage: React.FC<PreferencesPageProps> = ({
  preferences,
  onUpdatePreferences,
  onResetPreferences,
  savedDecks,
  stats,
  onImportBackup,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [copiedExport, setCopiedExport] = useState(false);
  const [showRawExport, setShowRawExport] = useState(false);
  const [importText, setImportText] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [previewCard, setPreviewCard] = useState<CardDefinition | null>(null);

  const updateBattleScale = (patch: Partial<BattleScalePreferences>) => {
    onUpdatePreferences({
      battleScale: {
        ...preferences.battleScale,
        ...patch,
      },
    });
  };

  const toggleSingleAltArt = (cardId: string) => {
    onUpdatePreferences({
      altArtCards: {
        ...preferences.altArtCards,
        [cardId]: !preferences.altArtCards[cardId],
      },
    });
  };

  const setAllAltArts = (enabled: boolean) => {
    const next: Record<string, boolean> = {};
    if (enabled) {
      for (const id of ALT_ART_CARD_IDS) {
        next[id] = true;
      }
    }
    onUpdatePreferences({ altArtCards: next });
  };

  const altArtCardsList = useMemo(
    () =>
      ALT_ART_CARD_IDS.map((id) => getCardById(id)).filter((c): c is CardDefinition => Boolean(c)),
    []
  );
  const enabledAltCount = altArtCardsList.filter((c) => Boolean(preferences.altArtCards[c.id])).length;
  const isDefaultBattleScale =
    JSON.stringify(preferences.battleScale) === JSON.stringify(DEFAULT_BATTLE_SCALE);

  const serializedBackup = useMemo(
    () => serializeAllAppData(preferences, savedDecks, stats),
    [preferences, savedDecks, stats]
  );

  const parsedImport = useMemo(() => {
    if (!importText.trim()) return null;
    return parseAndValidateBackup(importText);
  }, [importText]);

  const handleCopyExport = async () => {
    try {
      await navigator.clipboard.writeText(serializedBackup);
      setCopiedExport(true);
      window.setTimeout(() => setCopiedExport(false), 2000);
    } catch {
      setShowRawExport(true);
    }
  };

  const handleDownloadExport = () => {
    const blob = new Blob([serializedBackup], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const a = document.createElement('a');
    a.href = url;
    a.download = `core-forge-backup-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportText(reader.result);
        setImportFeedback(null);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmImport = () => {
    if (!parsedImport || !parsedImport.ok) return;
    onImportBackup(parsedImport.data, importMode);
    setImportFeedback(
      importMode === 'merge'
        ? `Merged ${parsedImport.data.savedDecks.length} deck(s), match stats, and preferences.`
        : `Replaced local data with backup (${parsedImport.data.savedDecks.length} deck(s), ${parsedImport.data.stats.totalMatches} match record(s)).`
    );
    setImportText('');
  };

  const isDefaultPrefs =
    JSON.stringify(preferences) === JSON.stringify(DEFAULT_USER_PREFERENCES);

  return (
    <div className="mx-auto max-w-[1120px] px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#14394f] pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">
            Settings &amp; Storage
          </p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-white">
            Preferences
          </h1>
          <p className="mt-1 text-sm text-sky-200/75">
            Customize visuals, match pacing, deckbuilder defaults, and back up your saved
            decks and stats.
          </p>
        </div>

        <button
          type="button"
          disabled={isDefaultPrefs}
          onClick={onResetPreferences}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#072030] px-3.5 text-xs font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset to Defaults
        </button>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Visuals */}
        <section className="rounded-xl border border-[#14394f] bg-[#072030] p-5">
          <div className="flex items-center gap-2 border-b border-[#14394f] pb-3">
            <Sparkles className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-sky-200">
              Visuals
            </h2>
          </div>

          <div className="divide-y divide-[#14394f]/75">
            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <div className="text-sm font-semibold text-white">Animations</div>
                <p className="mt-0.5 text-xs text-sky-200/70">
                  Control card movement, attack lunges, and board motion.
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-[#1f4b66] bg-[#041520] p-0.5 text-xs">
                {(
                  [
                    { id: 'system', label: 'System' },
                    { id: 'never', label: 'Full' },
                    { id: 'always', label: 'Reduced' },
                  ] as { id: ReduceAnimationsMode; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdatePreferences({ reduceAnimations: opt.id })}
                    className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                      preferences.reduceAnimations === opt.id
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-sky-200/75 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <div className="text-sm font-semibold text-white">Card Movement Speed</div>
                <p className="mt-0.5 text-xs text-sky-200/70">
                  Speed of cards moving between deck, hand, field, discard, and Formify effects.
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-[#1f4b66] bg-[#041520] p-0.5 text-xs">
                {(
                  [
                    { id: 'off', label: 'Off' },
                    { id: 'normal', label: 'Normal' },
                    { id: 'fast', label: 'Fast' },
                  ] as { id: CardMoveAnimationSpeed; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdatePreferences({ cardMoveSpeed: opt.id })}
                    className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                      preferences.cardMoveSpeed === opt.id
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-sky-200/75 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <ToggleRow
              label="Playable Card Glow"
              description="Highlight playable cards in your hand and valid zones during your turn."
              checked={preferences.showPlayableGlow}
              onChange={(next) => onUpdatePreferences({ showPlayableGlow: next })}
            />

            <ToggleRow
              label="Hand Cost Bubble"
              description="Show a clear cost badge in the top-left corner of cards in your hand."
              checked={preferences.showHandCostBubble}
              onChange={(next) => onUpdatePreferences({ showHandCostBubble: next })}
            />

            <ToggleRow
              label="Match Event Banners"
              description="Show brief animated turn, combat, and Formify callouts over the battlefield."
              checked={preferences.showEventBanners}
              onChange={(next) => onUpdatePreferences({ showEventBanners: next })}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <div className="text-sm font-semibold text-white">Auto-Zoom Hover Delay</div>
                <p className="mt-0.5 text-xs text-sky-200/70">
                  How long to hover before opening the magnified card view.
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-[#1f4b66] bg-[#041520] p-0.5 text-xs tabular-nums">
                {(
                  [
                    { ms: 150, label: 'Fast' },
                    { ms: 260, label: 'Normal' },
                    { ms: 450, label: 'Slow' },
                  ] as { ms: 150 | 260 | 450; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.ms}
                    type="button"
                    onClick={() => onUpdatePreferences({ autoZoomDelayMs: opt.ms })}
                    className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                      preferences.autoZoomDelayMs === opt.ms
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-sky-200/75 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Gameplay */}
        <section className="rounded-xl border border-[#14394f] bg-[#072030] p-5">
          <div className="flex items-center gap-2 border-b border-[#14394f] pb-3">
            <Gamepad2 className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-sky-200">
              Gameplay
            </h2>
          </div>

          <div className="divide-y divide-[#14394f]/75">
            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <label htmlFor="pref-player-name" className="text-sm font-semibold text-white">
                  Player Name
                </label>
                <p className="mt-0.5 text-xs text-sky-200/70">
                  Shown to the left of Decks in the top bar and displayed to online opponents.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  id="pref-player-name"
                  type="text"
                  maxLength={MAX_PLAYER_NAME_LENGTH}
                  value={preferences.playerName}
                  onChange={(e) =>
                    onUpdatePreferences({
                      playerName: e.target.value.slice(0, MAX_PLAYER_NAME_LENGTH),
                    })
                  }
                  onBlur={(e) =>
                    onUpdatePreferences({
                      playerName: sanitizePlayerName(e.target.value),
                    })
                  }
                  placeholder="Not set"
                  className="w-40 rounded-lg border border-[#1f4b66] bg-[#041520] px-3 py-1.5 text-xs font-semibold text-white placeholder:text-sky-200/40 focus:border-sky-400 focus:outline-none"
                />
                {preferences.playerName.trim() && (
                  <button
                    type="button"
                    onClick={() => onUpdatePreferences({ playerName: '' })}
                    className="rounded-lg border border-[#1f4b66] bg-[#041520] px-2.5 py-1.5 text-xs font-semibold text-sky-200/80 transition-colors hover:border-rose-400/50 hover:text-rose-200 whitespace-nowrap"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <ToggleRow
              label="Turn Timer by Default"
              description="Pre-enable the turn clock when starting CPU matches or hosting online rooms."
              checked={preferences.defaultTurnTimerEnabled}
              onChange={(next) => onUpdatePreferences({ defaultTurnTimerEnabled: next })}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <div className="text-sm font-semibold text-white">Default Turn Timer Duration</div>
                <p className="mt-0.5 text-xs text-sky-200/70">
                  Adjust in 30-second increments (0:30 to 10:00). Can also be changed per match.
                </p>
              </div>
              <div className="inline-flex items-center gap-1 rounded-lg border border-[#1f4b66] bg-[#041520] p-1">
                <button
                  type="button"
                  disabled={preferences.defaultTurnTimerSeconds <= MIN_TURN_TIMER_SECONDS}
                  onClick={() =>
                    onUpdatePreferences({
                      defaultTurnTimerSeconds: Math.max(
                        MIN_TURN_TIMER_SECONDS,
                        preferences.defaultTurnTimerSeconds - TURN_TIMER_STEP_SECONDS
                      ),
                    })
                  }
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-sky-200 transition-colors hover:bg-[#0c2d42] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                  aria-label="Decrease default turn timer by 30 seconds"
                  title="-30 seconds"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-[3.4rem] text-center font-mono text-xs font-bold text-white tabular-nums">
                  {formatTurnTimer(preferences.defaultTurnTimerSeconds)}
                </span>
                <button
                  type="button"
                  disabled={preferences.defaultTurnTimerSeconds >= MAX_TURN_TIMER_SECONDS}
                  onClick={() =>
                    onUpdatePreferences({
                      defaultTurnTimerSeconds: Math.min(
                        MAX_TURN_TIMER_SECONDS,
                        preferences.defaultTurnTimerSeconds + TURN_TIMER_STEP_SECONDS
                      ),
                    })
                  }
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-sky-200 transition-colors hover:bg-[#0c2d42] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                  aria-label="Increase default turn timer by 30 seconds"
                  title="+30 seconds"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <ToggleRow
              label="Match Sound Effects"
              description="Play subtle synthesized audio cues for card plays, attacks, and low-timer alerts."
              checked={preferences.soundEffectsEnabled}
              onChange={(next) => onUpdatePreferences({ soundEffectsEnabled: next })}
              actionSlot={
                <button
                  type="button"
                  onClick={() => playSfx('turn', true)}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[#255573] bg-[#041520] px-2 text-[11px] font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white"
                >
                  <Volume2 className="h-3 w-3" />
                  Test
                </button>
              }
            />

            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <div className="text-sm font-semibold text-white">Default CPU Difficulty</div>
                <p className="mt-0.5 text-xs text-sky-200/70">
                  Preselected challenge level when starting a Play vs. CPU match.
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-[#1f4b66] bg-[#041520] p-0.5 text-xs">
                {(
                  [
                    { id: 'easy', label: 'Easy' },
                    { id: 'medium', label: 'Medium' },
                    { id: 'hard', label: 'Hard' },
                  ] as { id: CpuDifficulty; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdatePreferences({ defaultCpuDifficulty: opt.id })}
                    className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                      preferences.defaultCpuDifficulty === opt.id
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-sky-200/75 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <div className="text-sm font-semibold text-white">Game &amp; CPU Speed</div>
                <p className="mt-0.5 text-xs text-sky-200/70">
                  Controls the delay between CPU actions and automatic turn phase steps.
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-[#1f4b66] bg-[#041520] p-0.5 text-xs">
                {(
                  [
                    { id: 'fast', label: 'Fast' },
                    { id: 'normal', label: 'Normal' },
                    { id: 'relaxed', label: 'Relaxed' },
                  ] as { id: CpuSpeedPreset; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdatePreferences({ cpuSpeed: opt.id })}
                    className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                      preferences.cpuSpeed === opt.id
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-sky-200/75 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <ToggleRow
              label="Auto-Step Setup & Draw"
              description="Automatically advance through your Setup and Draw steps straight into Main Phase."
              checked={preferences.autoStepSetupDraw}
              onChange={(next) => onUpdatePreferences({ autoStepSetupDraw: next })}
            />
          </div>
        </section>

        {/* Battle Screen Layout & Sizing Sliders */}
        <section className="rounded-xl border border-[#14394f] bg-[#072030] p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#14394f] pb-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-bold uppercase tracking-wider text-sky-200">
                Battle Screen Layout &amp; Sizing
              </h2>
            </div>
            <button
              type="button"
              disabled={isDefaultBattleScale}
              onClick={() => updateBattleScale({ ...DEFAULT_BATTLE_SCALE })}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#041520] px-3 text-xs font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RotateCcw className="h-3 w-3" />
              Reset Battle Sizes
            </button>
          </div>

          <p className="mt-2.5 text-xs text-sky-200/70">
            Fine-tune the size of every zone on the battle screen to fit your monitor and preferred
            readability. Changes apply immediately in CPU and Online matches.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(
              [
                {
                  key: 'boardScale',
                  label: 'Overall Playmat Width',
                  hint: 'Scales the entire 6-column battlefield.',
                  min: 75,
                  max: 130,
                },
                {
                  key: 'handCardScale',
                  label: 'Hand Card Size',
                  hint: 'Controls card size in your centered hand dock.',
                  min: 80,
                  max: 150,
                },
                {
                  key: 'characterScale',
                  label: 'Character Zones',
                  hint: 'Adjusts the 4 Character slots on both sides.',
                  min: 75,
                  max: 135,
                },
                {
                  key: 'actionZoneScale',
                  label: 'Action / Reaction Zones',
                  hint: 'Adjusts the 2 Action/Reaction slots per side.',
                  min: 75,
                  max: 135,
                },
                {
                  key: 'sideZonesScale',
                  label: 'Side Zones (HP / Energy / Deck)',
                  hint: 'Adjusts Core Health, Core Energy, Deck & Discard.',
                  min: 75,
                  max: 135,
                },
                {
                  key: 'hudScale',
                  label: 'Top Bar & Phase HUD',
                  hint: 'Scales the opponent bar, turn clock & phase strip.',
                  min: 80,
                  max: 125,
                },
              ] as {
                key: keyof BattleScalePreferences;
                label: string;
                hint: string;
                min: number;
                max: number;
              }[]
            ).map((slider) => {
              const val = preferences.battleScale[slider.key];
              return (
                <div
                  key={slider.key}
                  className="rounded-lg border border-[#14394f] bg-[#041520]/80 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`slider-${slider.key}`}
                      className="text-xs font-bold text-white"
                    >
                      {slider.label}
                    </label>
                    <span className="font-mono text-xs font-bold text-sky-300 tabular-nums">
                      {val}%
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-sky-200/65">{slider.hint}</p>
                  <input
                    id={`slider-${slider.key}`}
                    type="range"
                    min={slider.min}
                    max={slider.max}
                    step={5}
                    value={val}
                    onChange={(e) =>
                      updateBattleScale({ [slider.key]: Number(e.target.value) })
                    }
                    className="mt-2.5 h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#14394f] accent-sky-400"
                  />
                  <div className="mt-1 flex justify-between font-mono text-[10px] text-sky-200/50 tabular-nums">
                    <span>{slider.min}%</span>
                    <span>Default {DEFAULT_BATTLE_SCALE[slider.key]}%</span>
                    <span>{slider.max}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Alternate Full Arts Gallery */}
        <section className="rounded-xl border border-[#14394f] bg-[#072030] p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#14394f] pb-3">
            <div className="flex items-center gap-2">
              <Image className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-bold uppercase tracking-wider text-sky-200">
                Alternate Full Arts
              </h2>
              <span className="font-mono text-xs text-sky-300/80 tabular-nums">
                ({enabledAltCount}/{altArtCardsList.length} active)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAllAltArts(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-sky-500/15 border border-sky-400/50 px-3 text-xs font-semibold text-sky-200 transition-colors hover:bg-sky-500 hover:text-slate-950"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Enable All Full Arts
              </button>
              <button
                type="button"
                disabled={enabledAltCount === 0}
                onClick={() => setAllAltArts(false)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#041520] px-3 text-xs font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                Use Standard Arts
              </button>
            </div>
          </div>

          <p className="mt-2.5 text-xs text-sky-200/70">
            Toggle individual cards between their Standard and Full Art (FA) variants. You can also
            toggle art directly on cards in the Deckbuilder or inside the Card Zoom modal.
          </p>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7">
            {altArtCardsList.map((card) => {
              const isAlt = Boolean(preferences.altArtCards[card.id]);
              return (
                <div
                  key={card.id}
                  className={`group flex flex-col rounded-xl border p-2 transition-colors ${
                    isAlt
                      ? 'border-sky-400/80 bg-[#08283b]'
                      : 'border-[#14394f] bg-[#041520]/80 hover:border-[#255573]'
                  }`}
                >
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => toggleSingleAltArt(card.id)}
                      className="block w-full rounded-lg focus-visible:outline-2 focus-visible:outline-sky-400"
                      title={`Click to toggle ${card.name} between Standard and Full Art`}
                    >
                      <CardVisual card={card} size="sm" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewCard(card)}
                      title="Zoom & Flip card"
                      aria-label={`Zoom ${card.name}`}
                      className="absolute right-1 bottom-1 inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#041520]/85 text-sky-200 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-sky-500 hover:text-slate-950 focus-visible:opacity-100"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-2 flex-1">
                    <p className="truncate text-[11px] font-semibold text-white">{card.name}</p>
                    <p className="font-mono text-[10px] text-sky-200/65 tabular-nums">
                      #{card.id}{isAlt ? '-FA' : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleSingleAltArt(card.id)}
                    className={`mt-2 w-full rounded-md py-1 text-[11px] font-bold transition-colors ${
                      isAlt
                        ? 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                        : 'border border-[#255573] bg-[#072030] text-sky-200 hover:border-sky-400 hover:text-white'
                    }`}
                  >
                    {isAlt ? 'Full Art' : 'Standard'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Deckbuilder */}
        <section className="rounded-xl border border-[#14394f] bg-[#072030] p-5 lg:col-span-2">
          <div className="flex items-center gap-2 border-b border-[#14394f] pb-3">
            <Layers className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-sky-200">
              Deckbuilder &amp; Picker Options
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-x-8 divide-y divide-[#14394f]/75 md:grid-cols-2 md:divide-y-0">
            <div className="divide-y divide-[#14394f]/75">
              <ToggleRow
                label="Auto-Zoom Cards on Hover"
                description="Automatically enlarge hovered cards across Deckbuilder and Battlefield views."
                checked={preferences.autoZoomOnHover}
                onChange={(next) => onUpdatePreferences({ autoZoomOnHover: next })}
              />
              <ToggleRow
                label="Hide Starter Decks"
                description="Hide built-in starter decks in CPU Match Setup and Online Lobby pickers."
                checked={preferences.hideStarterDecks}
                onChange={(next) => onUpdatePreferences({ hideStarterDecks: next })}
              />
            </div>

            <div className="divide-y divide-[#14394f]/75">
              <ToggleRow
                label='Default "Legal for Leader" Filter'
                description="Start the Deckbuilder catalog filtered to cards legal for your chosen Deck Leader."
                checked={preferences.defaultLegalOnly}
                onChange={(next) => onUpdatePreferences({ defaultLegalOnly: next })}
              />
              <div className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <div className="text-sm font-semibold text-white">Catalog Grid Density</div>
                  <p className="mt-0.5 text-xs text-sky-200/70">
                    Show larger cards or pack more cards per row in the Deckbuilder.
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-[#1f4b66] bg-[#041520] p-0.5 text-xs">
                  {(
                    [
                      { id: 'comfortable', label: 'Comfortable' },
                      { id: 'compact', label: 'Compact' },
                    ] as { id: DeckbuilderGridDensity; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdatePreferences({ gridDensity: opt.id })}
                      className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                        preferences.gridDensity === opt.id
                          ? 'bg-sky-500 text-slate-950'
                          : 'text-sky-200/75 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Data Backup: Import / Export */}
        <section className="rounded-xl border border-[#14394f] bg-[#072030] p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#14394f] pb-3">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-bold uppercase tracking-wider text-sky-200">
                Data Serialization · Import &amp; Export
              </h2>
            </div>
            <span className="font-mono text-xs text-sky-200/70 tabular-nums">
              {savedDecks.length} saved deck{savedDecks.length === 1 ? '' : 's'} ·{' '}
              {stats.totalMatches} match record{stats.totalMatches === 1 ? '' : 's'} · preferences
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Export Column */}
            <div className="rounded-xl border border-[#14394f] bg-[#041520]/80 p-4">
              <h3 className="text-sm font-bold text-white">Export All Data</h3>
              <p className="mt-1 text-xs text-sky-200/70">
                Serialize all saved decks, match statistics, match history, and preferences into a
                portable JSON backup file.
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadExport}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download .json
                </button>
                <button
                  type="button"
                  onClick={handleCopyExport}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#255573] bg-[#072030] px-3.5 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white"
                >
                  {copiedExport ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Copied JSON
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Serialized Data
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowRawExport((prev) => !prev)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#14394f] px-3 text-xs font-medium text-sky-200/80 transition-colors hover:border-[#255573] hover:text-white"
                >
                  <Eye className="h-3.5 w-3.5" />
                  {showRawExport ? 'Hide Preview' : 'Preview JSON'}
                </button>
              </div>

              {showRawExport && (
                <textarea
                  readOnly
                  value={serializedBackup}
                  aria-label="Serialized backup JSON preview"
                  className="mt-3 h-44 w-full resize-none rounded-lg border border-[#14394f] bg-[#031018] p-2.5 font-mono text-[11px] text-sky-100/90 focus:border-sky-400 focus:outline-none cf-scroll"
                />
              )}
            </div>

            {/* Import Column */}
            <div className="rounded-xl border border-[#14394f] bg-[#041520]/80 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-white">Import Backup</h3>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#255573] bg-[#072030] px-3 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Load .json File
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </div>
              <p className="mt-1 text-xs text-sky-200/70">
                Upload a backup file or paste serialized JSON below to validate and restore.
              </p>

              <textarea
                value={importText}
                onChange={(e) => {
                  setImportText(e.target.value);
                  setImportFeedback(null);
                }}
                placeholder='Paste serialized Core Forge backup JSON here...'
                aria-label="Paste serialized backup JSON"
                className="mt-3 h-28 w-full resize-none rounded-lg border border-[#1f4b66] bg-[#031018] p-2.5 font-mono text-[11px] text-white placeholder:text-sky-200/40 focus:border-sky-400 focus:outline-none cf-scroll"
              />

              {/* Live Validation Status */}
              {parsedImport && (
                <div
                  className={`mt-2.5 rounded-lg border px-3 py-2 text-xs ${
                    parsedImport.ok
                      ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200'
                      : 'border-rose-500/40 bg-rose-950/35 text-rose-200'
                  }`}
                >
                  {parsedImport.ok ? (
                    <span className="tabular-nums">
                      Valid Core Forge Backup v{parsedImport.data.version} ·{' '}
                      {parsedImport.data.savedDecks.length} deck
                      {parsedImport.data.savedDecks.length === 1 ? '' : 's'} ·{' '}
                      {parsedImport.data.stats.totalMatches} match record
                      {parsedImport.data.stats.totalMatches === 1 ? '' : 's'} · preferences ready
                    </span>
                  ) : (
                    <span>{parsedImport.error}</span>
                  )}
                </div>
              )}

              {importFeedback && (
                <div className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-950/40 px-3 py-2 text-xs text-sky-200">
                  <Check className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                  <span>{importFeedback}</span>
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg border border-[#1f4b66] bg-[#072030] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setImportMode('merge')}
                    className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                      importMode === 'merge'
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-sky-200/75 hover:text-white'
                    }`}
                  >
                    Merge Data
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('replace')}
                    className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                      importMode === 'replace'
                        ? 'bg-rose-500 text-white'
                        : 'text-sky-200/75 hover:text-white'
                    }`}
                  >
                    Replace All
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!parsedImport?.ok}
                  onClick={handleConfirmImport}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-sky-500 px-4 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {importMode === 'merge' ? 'Import & Merge' : 'Replace Local Data'}
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>

      <CardZoomModal
        card={previewCard}
        mode="play"
        onClose={() => setPreviewCard(null)}
        quantityInDeck={0}
        isLeader={false}
        canAdd={false}
        onAdd={() => {}}
        onRemove={() => {}}
        onSetLeader={() => {}}
      />
    </div>
  );
};
