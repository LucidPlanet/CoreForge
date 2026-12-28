import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Database,
  Download,
  Eye,
  Gamepad2,
  Layers,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { PWAInstallButton } from '@/src/components/PWAInstallButton';
import { Deck } from '@/src/engine/types';
import { VersionHistoryModal } from '@/src/components/VersionHistoryModal';
import { APP_VERSION, APP_VERSION_NOTES } from '@/src/utils/appVersion';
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
  DEFAULT_ATTACK_ANIM_SPEED,
  DEFAULT_BATTLE_SCALE,
  DEFAULT_USER_PREFERENCES,
  DeckbuilderGridDensity,
  HomeLogoStyle,
  MAX_ATTACK_ANIM_SPEED,
  MAX_PLAYER_NAME_LENGTH,
  MIN_ATTACK_ANIM_SPEED,
  TutorRevealDurationMs,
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
  onClearAllData: () => void;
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
  onClearAllData,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [copiedExport, setCopiedExport] = useState(false);
  const [showRawExport, setShowRawExport] = useState(false);
  const [importText, setImportText] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [versionModalOpen, setVersionModalOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  const updateBattleScale = (patch: Partial<BattleScalePreferences>) => {
    onUpdatePreferences({
      battleScale: {
        ...preferences.battleScale,
        ...patch,
      },
    });
  };

  const isDefaultBattleScale = (
    [
      'handCardScale',
      'characterScale',
      'actionZoneScale',
      'sideZonesScale',
      'hudScale',
    ] as (keyof BattleScalePreferences)[]
  ).every((k) => preferences.battleScale[k] === DEFAULT_BATTLE_SCALE[k]);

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
          <h1 className="text-3xl font-extrabold tracking-tight text-white">
            Preferences
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PWAInstallButton />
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
              description="Show brief animated turn, combat, and Formify callouts."
              checked={preferences.showEventBanners}
              onChange={(next) => onUpdatePreferences({ showEventBanners: next })}
            />

            <ToggleRow
              label="Enhanced Animations"
              description="Show blue targeting outline pulses and brief Action/Reaction pauses."
              checked={preferences.showEnhancedAnimations}
              onChange={(next) => onUpdatePreferences({ showEnhancedAnimations: next })}
            />

            <ToggleRow
              label="Attack Animations"
              description="Animate direct attacks converging on the opponent's zone and blocker clashes."
              checked={preferences.showAttackAnimations}
              onChange={(next) => onUpdatePreferences({ showAttackAnimations: next })}
            />

            <div
              className={`py-3 transition-opacity ${
                !preferences.showAttackAnimations || preferences.reduceAnimations === 'always'
                  ? 'opacity-45'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <label
                    htmlFor="pref-attack-anim-speed"
                    className="text-sm font-semibold text-white"
                  >
                    Attack Animation Speed
                  </label>
                  <p className="mt-0.5 text-xs text-sky-200/70">
                    Adjust how fast attack lunges and blocker clashes play.
                  </p>
                </div>
                <span className="font-mono text-xs font-bold text-sky-300 tabular-nums shrink-0">
                  {(preferences.attackAnimationSpeed / 100).toFixed(1)}×
                </span>
              </div>
              <input
                id="pref-attack-anim-speed"
                type="range"
                min={MIN_ATTACK_ANIM_SPEED}
                max={MAX_ATTACK_ANIM_SPEED}
                step={10}
                disabled={
                  !preferences.showAttackAnimations || preferences.reduceAnimations === 'always'
                }
                value={preferences.attackAnimationSpeed}
                onChange={(e) =>
                  onUpdatePreferences({ attackAnimationSpeed: Number(e.target.value) })
                }
                className="mt-2.5 h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#14394f] accent-sky-400 disabled:cursor-not-allowed"
              />
              <div className="mt-1 flex justify-between font-mono text-[10px] text-sky-200/50 tabular-nums">
                <span>{(MIN_ATTACK_ANIM_SPEED / 100).toFixed(1)}× (Slower)</span>
                <span>Default {(DEFAULT_ATTACK_ANIM_SPEED / 100).toFixed(1)}×</span>
                <span>{(MAX_ATTACK_ANIM_SPEED / 100).toFixed(1)}× (Faster)</span>
              </div>
            </div>

            <ToggleRow
              label="Screen Shake"
              description="Shake the arena slightly when a player takes more than 10 damage during a damage step."
              checked={preferences.screenShakeEnabled}
              onChange={(next) => onUpdatePreferences({ screenShakeEnabled: next })}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <div className="text-sm font-semibold text-white">Card Search Banner Duration</div>
                <p className="mt-0.5 text-xs text-sky-200/70">
                  How long the opponent&apos;s deck search reveal banner stays visible.
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-[#1f4b66] bg-[#041520] p-0.5 text-xs tabular-nums">
                {(
                  [
                    { ms: 1200, label: '1.2s' },
                    { ms: 1800, label: '1.8s' },
                    { ms: 2800, label: '2.8s' },
                    { ms: 4000, label: '4s' },
                  ] as { ms: TutorRevealDurationMs; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.ms}
                    type="button"
                    onClick={() => onUpdatePreferences({ tutorRevealDurationMs: opt.ms })}
                    className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                      preferences.tutorRevealDurationMs === opt.ms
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
              label="Performance Optimization"
              description="Simplifies end-of-match lightning, victory/defeat blurs, heavy shadows, and foil animations for smoother framerates. On by default for mobile devices."
              checked={preferences.performanceOptimization}
              onChange={(performanceOptimization) =>
                onUpdatePreferences({ performanceOptimization })
              }
            />

            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <label htmlFor="pref-home-logo" className="text-sm font-semibold text-white">
                  Home Logo
                </label>
                <p className="mt-0.5 text-xs text-sky-200/70">
                  Choose which logo appears on the home page.
                </p>
              </div>
              <select
                id="pref-home-logo"
                value={preferences.homeLogo}
                onChange={(e) =>
                  onUpdatePreferences({ homeLogo: e.target.value as HomeLogoStyle })
                }
                className="shrink-0 cursor-pointer rounded-lg border border-[#1f4b66] bg-[#041520] px-3 py-1.5 text-xs font-semibold text-white outline-none transition-colors hover:border-sky-400 focus:border-sky-400"
              >
                <option value="core-forge">Core Forge (Default)</option>
                <option value="original">Original</option>
              </select>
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
                  Name shown on replays, exported decks, and during online play.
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
              description="Turn sound effects on/off."
              checked={preferences.soundEffectsEnabled}
              onChange={(next) => onUpdatePreferences({ soundEffectsEnabled: next })}
              actionSlot={
                <button
                  type="button"
                  onClick={() => playSfx('core_battle', true, preferences.sfxVolume)}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[#255573] bg-[#041520] px-2 text-[11px] font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white"
                >
                  <Volume2 className="h-3 w-3" />
                  Test
                </button>
              }
            />

            <div
              className={`py-3 transition-opacity ${
                !preferences.soundEffectsEnabled ? 'opacity-45' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <label
                    htmlFor="pref-sfx-volume"
                    className="text-sm font-semibold text-white"
                  >
                    SFX Volume
                  </label>
                  <p className="mt-0.5 text-xs text-sky-200/70">
                    Adjust volume for card, combat, and match sound effects.
                  </p>
                </div>
                <span className="font-mono text-xs font-bold text-sky-300 tabular-nums shrink-0">
                  {preferences.sfxVolume}%
                </span>
              </div>
              <input
                id="pref-sfx-volume"
                type="range"
                min={0}
                max={100}
                step={5}
                disabled={!preferences.soundEffectsEnabled}
                value={preferences.sfxVolume}
                onChange={(e) => onUpdatePreferences({ sfxVolume: Number(e.target.value) })}
                className="mt-2.5 h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#14394f] accent-sky-400 disabled:cursor-not-allowed"
              />
              <div className="mt-1 flex justify-between font-mono text-[10px] text-sky-200/50 tabular-nums">
                <span>0%</span>
                <span>50%</span>
                <span>100%</span>
              </div>
            </div>

            <div className="py-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <label
                    htmlFor="pref-music-volume"
                    className="text-sm font-semibold text-white"
                  >
                    Music Volume
                  </label>
                  <p className="mt-0.5 text-xs text-sky-200/70">
                    Volume level for battle music.
                  </p>
                </div>
                <span className="font-mono text-xs font-bold text-sky-300 tabular-nums shrink-0">
                  {preferences.musicVolume}%
                </span>
              </div>
              <input
                id="pref-music-volume"
                type="range"
                min={0}
                max={100}
                step={5}
                value={preferences.musicVolume}
                onChange={(e) => onUpdatePreferences({ musicVolume: Number(e.target.value) })}
                className="mt-2.5 h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#14394f] accent-sky-400"
              />
              <div className="mt-1 flex justify-between font-mono text-[10px] text-sky-200/50 tabular-nums">
                <span>0%</span>
                <span>50%</span>
                <span>100%</span>
              </div>
            </div>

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

            <ToggleRow
              label="Exclude CPU Matches from Stats"
              description="Don't record Play vs. CPU games in your match statistics or win/loss totals."
              checked={preferences.excludeCpuFromStats}
              onChange={(next) => onUpdatePreferences({ excludeCpuFromStats: next })}
            />

            <ToggleRow
              label="Auto-Send Match Results to Discord"
              description="Automatically post the match result embed to Discord when an online match you host finishes. Off by default."
              checked={preferences.autoSendMatchResultToDiscord}
              onChange={(next) =>
                onUpdatePreferences({ autoSendMatchResultToDiscord: next })
              }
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

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(
              [
                {
                  key: 'handCardScale',
                  label: 'Hand Card Size',
                  min: 80,
                  max: 150,
                },
                {
                  key: 'characterScale',
                  label: 'Character Zones',
                  min: 75,
                  max: 135,
                },
                {
                  key: 'actionZoneScale',
                  label: 'Action / Reaction Zones',
                  min: 75,
                  max: 135,
                },
                {
                  key: 'sideZonesScale',
                  label: 'Side Zones (HP / Energy / Deck)',
                  min: 75,
                  max: 135,
                },
                {
                  key: 'hudScale',
                  label: 'Top Bar & Phase HUD',
                  min: 80,
                  max: 125,
                },
              ] as {
                key: keyof BattleScalePreferences;
                label: string;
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
                Import and Export Playerdata
              </h2>
            </div>
            <span className="font-mono text-xs text-sky-200/70 tabular-nums">
              {savedDecks.length} saved deck{savedDecks.length === 1 ? '' : 's'} ·{' '}
              {stats.totalMatches} match record{stats.totalMatches === 1 ? '' : 's'} · preferences, artworks &amp; foils
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Export Column */}
            <div className="rounded-xl border border-[#14394f] bg-[#041520]/80 p-4">
              <h3 className="text-sm font-bold text-white">Export All Data</h3>
              <p className="mt-1 text-xs text-sky-200/70">
                Export all playerdata into a .JSON file.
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
                <h3 className="text-sm font-bold text-white">Import Playerdata</h3>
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

      <div className="mt-6 flex flex-col items-center gap-3 border-t border-[#14394f] pt-4 text-center">
        <button
          type="button"
          onClick={() => setVersionModalOpen(true)}
          aria-label={`${APP_VERSION_NOTES}. Click for version history.`}
          className="group/ver relative inline-flex cursor-pointer items-center rounded focus-visible:outline-2 focus-visible:outline-sky-400"
        >
          <span className="font-mono text-xs text-sky-200/55 transition-colors group-hover/ver:text-sky-200 tabular-nums">
            Core Forge v{APP_VERSION}
          </span>
          <span
            role="tooltip"
            className="pointer-events-none invisible absolute bottom-full left-1/2 z-50 mb-2 w-max max-w-[260px] -translate-x-1/2 rounded-lg border border-[#1f4b66] bg-[#072030] px-2.5 py-1.5 font-sans text-[11px] font-medium leading-snug text-sky-100 opacity-0 shadow-xl transition-opacity duration-150 group-hover/ver:visible group-hover/ver:opacity-100 group-focus-visible/ver:visible group-focus-visible/ver:opacity-100 whitespace-normal"
          >
            {APP_VERSION_NOTES}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setConfirmClearOpen(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-500/45 bg-rose-950/35 px-4 text-xs font-semibold text-rose-200 transition-colors hover:border-rose-400 hover:bg-rose-900/50 hover:text-white focus-visible:outline-2 focus-visible:outline-rose-400"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Clear All Data
        </button>
      </div>

      {confirmClearOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#031018]/85 p-4 backdrop-blur-sm"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="clear-data-title"
          aria-describedby="clear-data-desc"
          onClick={() => setConfirmClearOpen(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setConfirmClearOpen(false);
          }}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-rose-500/45 bg-[#072030] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-950/50 text-rose-300">
                <AlertTriangle className="h-4.5 w-4.5" />
              </div>
              <div>
                <h3 id="clear-data-title" className="text-sm font-bold text-white">
                  Clear all local data?
                </h3>
                <p id="clear-data-desc" className="mt-1 text-xs leading-relaxed text-sky-100/80">
                  This permanently deletes all saved decks, folders, match history, replays, foils, alt art selections, and preferences from this device. This cannot be undone.
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmClearOpen(false)}
                className="inline-flex h-9 items-center rounded-lg border border-[#255573] bg-[#041520] px-3.5 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearOpen(false);
                  setImportText('');
                  setImportFeedback(null);
                  onClearAllData();
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 text-xs font-bold text-white transition-colors hover:bg-rose-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Yes, Clear Everything
              </button>
            </div>
          </div>
        </div>
      )}

      <VersionHistoryModal
        isOpen={versionModalOpen}
        onClose={() => setVersionModalOpen(false)}
      />
    </div>
  );
};
