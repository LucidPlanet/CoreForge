import type { CpuDifficulty } from '@/src/engine/cpu';

export type { CpuDifficulty };
export type ReduceAnimationsMode = 'system' | 'always' | 'never';
export type CardMoveAnimationSpeed = 'off' | 'normal' | 'fast';
export type TutorRevealDurationMs = 1200 | 1800 | 2800 | 4000;
export type CpuSpeedPreset = 'fast' | 'normal' | 'relaxed';
export type DeckbuilderGridDensity = 'comfortable' | 'compact';
export type HomeLogoStyle = 'core-forge' | 'original';
export type FoilType = 'silver' | 'holographic' | 'prismatic' | 'radiant';

export interface FoilTierMeta {
  id: FoilType;
  label: string;
  quota: number;
  unlockWins: number;
  description: string;
}

export const FOIL_QUOTAS: Record<FoilType, number> = {
  silver: 5,
  holographic: 5,
  prismatic: 3,
  radiant: 2,
};

export const FOIL_UNLOCK_WINS: Record<FoilType, number> = {
  silver: 1,
  holographic: 3,
  prismatic: 10,
  radiant: 25,
};

export function isFoilTierUnlocked(foil: FoilType, totalWins: number): boolean {
  return totalWins >= FOIL_UNLOCK_WINS[foil];
}

export const FOIL_TIERS: FoilTierMeta[] = [
  {
    id: 'silver',
    label: 'Silver',
    quota: FOIL_QUOTAS.silver,
    unlockWins: FOIL_UNLOCK_WINS.silver,
    description: 'Brushed chrome specular sheen',
  },
  {
    id: 'holographic',
    label: 'Holographic',
    quota: FOIL_QUOTAS.holographic,
    unlockWins: FOIL_UNLOCK_WINS.holographic,
    description: 'Sweeping rainbow foil shimmer',
  },
  {
    id: 'prismatic',
    label: 'Prismatic',
    quota: FOIL_QUOTAS.prismatic,
    unlockWins: FOIL_UNLOCK_WINS.prismatic,
    description: 'Crystalline prism refraction',
  },
  {
    id: 'radiant',
    label: 'Radiant',
    quota: FOIL_QUOTAS.radiant,
    unlockWins: FOIL_UNLOCK_WINS.radiant,
    description: 'Luminous starlight prism aura',
  },
];

export function isFoilType(value: unknown): value is FoilType {
  return (
    value === 'silver' ||
    value === 'holographic' ||
    value === 'prismatic' ||
    value === 'radiant'
  );
}

export function countFoilUsage(foilCards: Record<string, FoilType>): Record<FoilType, number> {
  const counts: Record<FoilType, number> = {
    silver: 0,
    holographic: 0,
    prismatic: 0,
    radiant: 0,
  };
  for (const foil of Object.values(foilCards)) {
    if (isFoilType(foil)) {
      counts[foil] += 1;
    }
  }
  return counts;
}

export interface BattleScalePreferences {
  boardScale: number;      // 75 - 130 (%)
  handCardScale: number;   // 80 - 150 (%)
  characterScale: number;  // 75 - 135 (%)
  actionZoneScale: number; // 75 - 135 (%)
  sideZonesScale: number;  // 75 - 135 (%)
  hudScale: number;        // 80 - 125 (%)
}

export const TURN_TIMER_STEP_SECONDS = 30;
export const MIN_TURN_TIMER_SECONDS = 30;
export const MAX_TURN_TIMER_SECONDS = 600;
export const DEFAULT_TURN_TIMER_SECONDS = 90;
export const MAX_PLAYER_NAME_LENGTH = 20;

export function sanitizePlayerName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, MAX_PLAYER_NAME_LENGTH);
}

export function sanitizeTurnTimerSeconds(raw: unknown, fallback = DEFAULT_TURN_TIMER_SECONDS): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  const snapped = Math.round(raw / TURN_TIMER_STEP_SECONDS) * TURN_TIMER_STEP_SECONDS;
  return Math.max(MIN_TURN_TIMER_SECONDS, Math.min(MAX_TURN_TIMER_SECONDS, snapped));
}

export const MIN_ATTACK_ANIM_SPEED = 50;
export const MAX_ATTACK_ANIM_SPEED = 200;
export const DEFAULT_ATTACK_ANIM_SPEED = 100;

export function sanitizeAttackAnimationSpeed(
  raw: unknown,
  fallback = DEFAULT_ATTACK_ANIM_SPEED
): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  const snapped = Math.round(raw / 10) * 10;
  return Math.max(MIN_ATTACK_ANIM_SPEED, Math.min(MAX_ATTACK_ANIM_SPEED, snapped));
}

export function formatTurnTimer(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const DEFAULT_BATTLE_SCALE: BattleScalePreferences = {
  boardScale: 100,
  handCardScale: 115,
  characterScale: 100,
  actionZoneScale: 100,
  sideZonesScale: 100,
  hudScale: 100,
};

export interface UserPreferences {
  // Visuals
  reduceAnimations: ReduceAnimationsMode;
  cardMoveSpeed: CardMoveAnimationSpeed;
  showPlayableGlow: boolean;
  showHandCostBubble: boolean;
  showEventBanners: boolean;
  showEnhancedAnimations: boolean;
  showAttackAnimations: boolean;
  attackAnimationSpeed: number; // 50 - 200 (%)
  screenShakeEnabled: boolean;
  tutorRevealDurationMs: TutorRevealDurationMs;
  autoZoomDelayMs: 150 | 260 | 450;
  performanceOptimization: boolean;
  homeLogo: HomeLogoStyle;

  // Battle Screen Sizing
  battleScale: BattleScalePreferences;

  // Per-card Artwork & Foil Customization
  altArtCards: Record<string, boolean>;
  foilCards: Record<string, FoilType>;

  // Profile & Gameplay
  playerName: string;
  defaultTurnTimerEnabled: boolean;
  defaultTurnTimerSeconds: number;
  soundEffectsEnabled: boolean;
  sfxVolume: number; // 0 - 100 (%)
  musicVolume: number; // 0 - 100 (%)
  defaultCpuDifficulty: CpuDifficulty;
  cpuSpeed: CpuSpeedPreset;
  autoStepSetupDraw: boolean;
  excludeCpuFromStats: boolean;
  autoSendMatchResultToDiscord: boolean;

  // Deckbuilder
  autoZoomOnHover: boolean;
  hideStarterDecks: boolean;
  defaultLegalOnly: boolean;
  gridDensity: DeckbuilderGridDensity;

  // Onboarding / Additional Modes
  tutorialCompleted: boolean;
  tutorialPromptDismissed: boolean;
}

const PREFS_STORAGE_KEY = 'core_forge_preferences_v1';
const LEGACY_AUTO_ZOOM_KEY = 'core_forge_auto_zoom_v1';
const LEGACY_HIDE_STARTERS_KEY = 'core_forge_hide_starter_decks_v1';

export function detectIsMobileDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(max-width: 767px), (pointer: coarse)').matches;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  reduceAnimations: 'system',
  cardMoveSpeed: 'normal',
  showPlayableGlow: true,
  showHandCostBubble: true,
  showEventBanners: true,
  showEnhancedAnimations: true,
  showAttackAnimations: true,
  attackAnimationSpeed: DEFAULT_ATTACK_ANIM_SPEED,
  screenShakeEnabled: true,
  tutorRevealDurationMs: 1800,
  autoZoomDelayMs: 260,
  performanceOptimization: detectIsMobileDevice(),
  homeLogo: 'core-forge',
  battleScale: { ...DEFAULT_BATTLE_SCALE },
  altArtCards: {},
  foilCards: {},
  playerName: '',
  defaultTurnTimerEnabled: true,
  defaultTurnTimerSeconds: DEFAULT_TURN_TIMER_SECONDS,
  soundEffectsEnabled: true,
  sfxVolume: 80,
  musicVolume: 50,
  defaultCpuDifficulty: 'medium',
  cpuSpeed: 'normal',
  autoStepSetupDraw: true,
  excludeCpuFromStats: false,
  autoSendMatchResultToDiscord: false,
  autoZoomOnHover: false,
  hideStarterDecks: false,
  defaultLegalOnly: false,
  gridDensity: 'comfortable',
  tutorialCompleted: false,
  tutorialPromptDismissed: false,
};

function clampPercent(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function sanitizeVolumePercent(value: unknown, fallback: number): number {
  return clampPercent(value, 0, 100, fallback);
}

export function sanitizeBattleScale(raw: unknown): BattleScalePreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_BATTLE_SCALE };
  }
  const obj = raw as Record<string, unknown>;
  return {
    boardScale: clampPercent(obj.boardScale, 75, 130, DEFAULT_BATTLE_SCALE.boardScale),
    handCardScale: clampPercent(obj.handCardScale, 80, 150, DEFAULT_BATTLE_SCALE.handCardScale),
    characterScale: clampPercent(obj.characterScale, 75, 135, DEFAULT_BATTLE_SCALE.characterScale),
    actionZoneScale: clampPercent(obj.actionZoneScale, 75, 135, DEFAULT_BATTLE_SCALE.actionZoneScale),
    sideZonesScale: clampPercent(obj.sideZonesScale, 75, 135, DEFAULT_BATTLE_SCALE.sideZonesScale),
    hudScale: clampPercent(obj.hudScale, 80, 125, DEFAULT_BATTLE_SCALE.hudScale),
  };
}

export interface CardCosmeticsSnapshot {
  altArtCards: Record<string, boolean>;
  foilCards: Record<string, FoilType>;
}

export const EMPTY_CARD_COSMETICS: CardCosmeticsSnapshot = {
  altArtCards: {},
  foilCards: {},
};

export function sanitizeAltArtCards(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k === 'string' && typeof v === 'boolean' && v) {
      result[k] = true;
    }
  }
  return result;
}

export function sanitizeFoilCards(raw: unknown): Record<string, FoilType> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, FoilType> = {};
  const used: Record<FoilType, number> = {
    silver: 0,
    holographic: 0,
    prismatic: 0,
    radiant: 0,
  };
  const entries = Object.entries(raw as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  for (const [cardId, foil] of entries) {
    if (typeof cardId !== 'string' || !cardId.trim() || !isFoilType(foil)) continue;
    if (used[foil] >= FOIL_QUOTAS[foil]) continue;
    result[cardId] = foil;
    used[foil] += 1;
  }
  return result;
}

export function sanitizeCardCosmeticsSnapshot(raw: unknown): CardCosmeticsSnapshot {
  if (!raw || typeof raw !== 'object') {
    return { altArtCards: {}, foilCards: {} };
  }
  const obj = raw as Record<string, unknown>;
  return {
    altArtCards: sanitizeAltArtCards(obj.altArtCards),
    foilCards: sanitizeFoilCards(obj.foilCards),
  };
}

export function sanitizePreferences(raw: unknown): UserPreferences {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_USER_PREFERENCES,
      battleScale: { ...DEFAULT_BATTLE_SCALE },
      altArtCards: {},
      foilCards: {},
    };
  }
  const obj = raw as Record<string, unknown>;

  const reduceAnimations: ReduceAnimationsMode =
    obj.reduceAnimations === 'always' || obj.reduceAnimations === 'never' || obj.reduceAnimations === 'system'
      ? obj.reduceAnimations
      : DEFAULT_USER_PREFERENCES.reduceAnimations;

  const cardMoveSpeed: CardMoveAnimationSpeed =
    obj.cardMoveSpeed === 'off' || obj.cardMoveSpeed === 'normal' || obj.cardMoveSpeed === 'fast'
      ? obj.cardMoveSpeed
      : DEFAULT_USER_PREFERENCES.cardMoveSpeed;

  const tutorRevealDurationMs: TutorRevealDurationMs =
    obj.tutorRevealDurationMs === 1200 ||
    obj.tutorRevealDurationMs === 1800 ||
    obj.tutorRevealDurationMs === 2800 ||
    obj.tutorRevealDurationMs === 4000
      ? obj.tutorRevealDurationMs
      : DEFAULT_USER_PREFERENCES.tutorRevealDurationMs;

  const autoZoomDelayMs: 150 | 260 | 450 =
    obj.autoZoomDelayMs === 150 || obj.autoZoomDelayMs === 260 || obj.autoZoomDelayMs === 450
      ? obj.autoZoomDelayMs
      : DEFAULT_USER_PREFERENCES.autoZoomDelayMs;

  const homeLogo: HomeLogoStyle =
    obj.homeLogo === 'original' || obj.homeLogo === 'core-forge'
      ? obj.homeLogo
      : DEFAULT_USER_PREFERENCES.homeLogo;

  const defaultCpuDifficulty: CpuDifficulty =
    obj.defaultCpuDifficulty === 'easy' ||
    obj.defaultCpuDifficulty === 'medium' ||
    obj.defaultCpuDifficulty === 'hard'
      ? obj.defaultCpuDifficulty
      : DEFAULT_USER_PREFERENCES.defaultCpuDifficulty;

  const cpuSpeed: CpuSpeedPreset =
    obj.cpuSpeed === 'fast' || obj.cpuSpeed === 'normal' || obj.cpuSpeed === 'relaxed'
      ? obj.cpuSpeed
      : DEFAULT_USER_PREFERENCES.cpuSpeed;

  const gridDensity: DeckbuilderGridDensity =
    obj.gridDensity === 'comfortable' || obj.gridDensity === 'compact'
      ? obj.gridDensity
      : DEFAULT_USER_PREFERENCES.gridDensity;

  return {
    reduceAnimations,
    cardMoveSpeed,
    showPlayableGlow:
      typeof obj.showPlayableGlow === 'boolean'
        ? obj.showPlayableGlow
        : DEFAULT_USER_PREFERENCES.showPlayableGlow,
    showHandCostBubble:
      typeof obj.showHandCostBubble === 'boolean'
        ? obj.showHandCostBubble
        : DEFAULT_USER_PREFERENCES.showHandCostBubble,
    showEventBanners:
      typeof obj.showEventBanners === 'boolean'
        ? obj.showEventBanners
        : DEFAULT_USER_PREFERENCES.showEventBanners,
    showEnhancedAnimations:
      typeof obj.showEnhancedAnimations === 'boolean'
        ? obj.showEnhancedAnimations
        : typeof obj.showEntryEffects === 'boolean' || typeof obj.showTargetingEffects === 'boolean'
          ? Boolean(
              (typeof obj.showEntryEffects === 'boolean' ? obj.showEntryEffects : true) &&
                (typeof obj.showTargetingEffects === 'boolean' ? obj.showTargetingEffects : true)
            )
          : DEFAULT_USER_PREFERENCES.showEnhancedAnimations,
    showAttackAnimations:
      typeof obj.showAttackAnimations === 'boolean'
        ? obj.showAttackAnimations
        : DEFAULT_USER_PREFERENCES.showAttackAnimations,
    attackAnimationSpeed: sanitizeAttackAnimationSpeed(
      obj.attackAnimationSpeed,
      DEFAULT_USER_PREFERENCES.attackAnimationSpeed
    ),
    screenShakeEnabled:
      typeof obj.screenShakeEnabled === 'boolean'
        ? obj.screenShakeEnabled
        : DEFAULT_USER_PREFERENCES.screenShakeEnabled,
    tutorRevealDurationMs,
    autoZoomDelayMs,
    performanceOptimization:
      typeof obj.performanceOptimization === 'boolean'
        ? obj.performanceOptimization
        : DEFAULT_USER_PREFERENCES.performanceOptimization,
    homeLogo,
    battleScale: sanitizeBattleScale(obj.battleScale),
    altArtCards: sanitizeAltArtCards(obj.altArtCards),
    foilCards: sanitizeFoilCards(obj.foilCards),
    playerName: sanitizePlayerName(obj.playerName),
    defaultTurnTimerEnabled:
      typeof obj.defaultTurnTimerEnabled === 'boolean'
        ? obj.defaultTurnTimerEnabled
        : DEFAULT_USER_PREFERENCES.defaultTurnTimerEnabled,
    defaultTurnTimerSeconds: sanitizeTurnTimerSeconds(
      obj.defaultTurnTimerSeconds,
      DEFAULT_USER_PREFERENCES.defaultTurnTimerSeconds
    ),
    soundEffectsEnabled:
      typeof obj.soundEffectsEnabled === 'boolean'
        ? obj.soundEffectsEnabled
        : DEFAULT_USER_PREFERENCES.soundEffectsEnabled,
    sfxVolume: sanitizeVolumePercent(obj.sfxVolume, DEFAULT_USER_PREFERENCES.sfxVolume),
    musicVolume: sanitizeVolumePercent(obj.musicVolume, DEFAULT_USER_PREFERENCES.musicVolume),
    defaultCpuDifficulty,
    cpuSpeed,
    autoStepSetupDraw:
      typeof obj.autoStepSetupDraw === 'boolean'
        ? obj.autoStepSetupDraw
        : DEFAULT_USER_PREFERENCES.autoStepSetupDraw,
    excludeCpuFromStats:
      typeof obj.excludeCpuFromStats === 'boolean'
        ? obj.excludeCpuFromStats
        : DEFAULT_USER_PREFERENCES.excludeCpuFromStats,
    autoSendMatchResultToDiscord:
      typeof obj.autoSendMatchResultToDiscord === 'boolean'
        ? obj.autoSendMatchResultToDiscord
        : DEFAULT_USER_PREFERENCES.autoSendMatchResultToDiscord,
    autoZoomOnHover: false,
    hideStarterDecks:
      typeof obj.hideStarterDecks === 'boolean'
        ? obj.hideStarterDecks
        : DEFAULT_USER_PREFERENCES.hideStarterDecks,
    defaultLegalOnly:
      typeof obj.defaultLegalOnly === 'boolean'
        ? obj.defaultLegalOnly
        : DEFAULT_USER_PREFERENCES.defaultLegalOnly,
    gridDensity,
    tutorialCompleted:
      typeof obj.tutorialCompleted === 'boolean'
        ? obj.tutorialCompleted
        : DEFAULT_USER_PREFERENCES.tutorialCompleted,
    tutorialPromptDismissed:
      typeof obj.tutorialPromptDismissed === 'boolean'
        ? obj.tutorialPromptDismissed
        : DEFAULT_USER_PREFERENCES.tutorialPromptDismissed,
  };
}

export function loadPreferences(): UserPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (raw) {
      return sanitizePreferences(JSON.parse(raw));
    }
    // Migrate legacy flags if first time loading unified preferences
    const legacyHideStarters = window.localStorage.getItem(LEGACY_HIDE_STARTERS_KEY) === 'true';
    return {
      ...DEFAULT_USER_PREFERENCES,
      battleScale: { ...DEFAULT_BATTLE_SCALE },
      altArtCards: {},
      foilCards: {},
      autoZoomOnHover: false,
      hideStarterDecks: legacyHideStarters,
    };
  } catch {
    return {
      ...DEFAULT_USER_PREFERENCES,
      battleScale: { ...DEFAULT_BATTLE_SCALE },
      altArtCards: {},
      foilCards: {},
    };
  }
}

export function persistPreferences(prefs: UserPreferences): void {
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    window.localStorage.setItem(LEGACY_AUTO_ZOOM_KEY, 'false');
    window.localStorage.setItem(LEGACY_HIDE_STARTERS_KEY, String(prefs.hideStarterDecks));
  } catch {
    // Ignore storage errors
  }
}

export function getCpuDelayMs(speed: CpuSpeedPreset): number {
  if (speed === 'fast') return 320;
  if (speed === 'relaxed') return 1350;
  return 750;
}

export function getPhaseStepDelayMs(speed: CpuSpeedPreset): number {
  if (speed === 'fast') return 220;
  if (speed === 'relaxed') return 800;
  return 450;
}

export function getCardMoveDurationMs(speed: CardMoveAnimationSpeed): number {
  if (speed === 'off') return 0;
  if (speed === 'fast') return 250;
  return 460;
}

export function getFormifyDurationMs(speed: CardMoveAnimationSpeed): number {
  if (speed === 'off') return 0;
  if (speed === 'fast') return 680;
  return 1150;
}

export interface CpuMatchSetupChoices {
  selectedPlayerDeckId?: string;
  cpuDeckTab?: 'preset' | 'saved';
  selectedCpuDeckId?: string;
  cpuDifficulty?: CpuDifficulty;
  firstPlayer?: 'player1' | 'player2' | 'random';
  turnTimerEnabled?: boolean;
  turnTimerSeconds?: number;
  testMode?: boolean;
}

const CPU_SETUP_STORAGE_KEY = 'core_forge_cpu_setup_v1';

export function sanitizeCpuMatchSetup(raw: unknown): CpuMatchSetupChoices {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: CpuMatchSetupChoices = {};

  if (typeof obj.selectedPlayerDeckId === 'string') {
    out.selectedPlayerDeckId = obj.selectedPlayerDeckId;
  }
  if (obj.cpuDeckTab === 'preset' || obj.cpuDeckTab === 'saved') {
    out.cpuDeckTab = obj.cpuDeckTab;
  }
  if (typeof obj.selectedCpuDeckId === 'string') {
    out.selectedCpuDeckId = obj.selectedCpuDeckId;
  }
  if (
    obj.cpuDifficulty === 'easy' ||
    obj.cpuDifficulty === 'medium' ||
    obj.cpuDifficulty === 'hard'
  ) {
    out.cpuDifficulty = obj.cpuDifficulty;
  }
  if (
    obj.firstPlayer === 'player1' ||
    obj.firstPlayer === 'player2' ||
    obj.firstPlayer === 'random'
  ) {
    out.firstPlayer = obj.firstPlayer;
  }
  if (typeof obj.turnTimerEnabled === 'boolean') {
    out.turnTimerEnabled = obj.turnTimerEnabled;
  }
  if (typeof obj.turnTimerSeconds === 'number' && Number.isFinite(obj.turnTimerSeconds)) {
    out.turnTimerSeconds = sanitizeTurnTimerSeconds(obj.turnTimerSeconds);
  }
  if (typeof obj.testMode === 'boolean') {
    out.testMode = obj.testMode;
  }
  return out;
}

export function loadCpuMatchSetup(): CpuMatchSetupChoices {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(CPU_SETUP_STORAGE_KEY);
    if (!raw) return {};
    return sanitizeCpuMatchSetup(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function persistCpuMatchSetup(patch: Partial<CpuMatchSetupChoices>): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const current = loadCpuMatchSetup();
    const merged = sanitizeCpuMatchSetup({ ...current, ...patch });
    window.localStorage.setItem(CPU_SETUP_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage errors
  }
}
