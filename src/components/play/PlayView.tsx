import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion, useAnimation } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  Eye,
  Flag,
  Globe,
  Layers,
  Minus,
  MoreHorizontal,
  Plus,
  ScrollText,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Timer,
  TimerOff,
  Upload,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
} from 'lucide-react';
import { CardVisual } from '@/src/components/CardVisual';
import { CardZoomModal } from '@/src/components/CardZoomModal';
import { useAltArt } from '@/src/context/AltArtContext';
import {
  ActiveAttackActor,
  ActiveAttackImpact,
  ActiveCardFlight,
  ActiveCoreZap,
  ActiveDisintegration,
  ActiveFormifyBurst,
  ActiveTargetBracket,
  AR_DISCARD_LINGER_MS,
  ATTACK_IMPACT_RATIO,
  BASE_ATTACK_STEP_MS,
  BattleAnimationLayer,
  CORE_ZAP_DURATION_MS,
  RelativeRect,
  TARGET_LOCK_MS,
  TARGET_PULSE_MS,
  TutorRevealBannerOverlay,
  VictoryDefeatBannerOverlay,
  computeDirectStrikeAngleDeg,
  detectBattleTransitions,
  detectCombatSequences,
  detectPowerChanges,
  getActivatedActionOrReaction,
  getCardMoveDurationMs,
  getDefeatDisintegrateMs,
  getFormifyDurationMs,
  getRemoveBanishMs,
} from '@/src/components/play/BattleAnimationLayer';
import { BattleCardInfoPanel } from '@/src/components/play/BattleCardInfoPanel';
import { CardPeekBanner } from '@/src/components/play/CardPeekBanner';
import { HandCardItem } from '@/src/components/play/HandCardItem';
import {
  CoreEnergyZone,
  CoreHealthZone,
  DeckZoneSlot,
  DiscardZoneSlot,
} from '@/src/components/play/CoreMeters';
import { AdditionalModesView, AdditionalModeEntry } from '@/src/components/play/AdditionalModesView';
import { DialogueBanner } from '@/src/components/play/DialogueBanner';
import { OnlineLobbyView } from '@/src/components/play/OnlineLobbyView';
import { LeaveMatchConfirmModal } from '@/src/components/play/LeaveMatchConfirmModal';
import {
  PlayActionReactionSlot,
  PlayCharacterSlot,
} from '@/src/components/play/PlayBoardSlots';
import {
  CardPlayModalRequest,
  CardPlayOptionModal,
  HandLimitDiscardModal,
  MatchSetupView,
  RandomDeckPools,
  PendingInteractionModal,
  PileInspectorModal,
  VictoryDefeatModal,
} from '@/src/components/play/PlayModals';
import { QuickPreferencesDrawer } from '@/src/components/play/QuickPreferencesDrawer';
import {
  getCardById,
  getCardCostDisplay,
  isActionOrReactionCard,
  isCharacterCard,
} from '@/src/data/cardCatalog';
import { CARD_BACK_IMAGE_URL } from '@/src/data/cardImages';
import { CPU_DIFFICULTY_LABELS, CpuDifficulty, chooseCpuAction } from '@/src/engine/cpu';
import {
  TutorialSessionState,
  advanceTutorialAfterPlayerAction,
  advanceTutorialOnContinue,
  cloneGameState,
  createInitialTutorialSession,
  createTutorialInitialState,
  getNextTutorialAutoDecision,
  getTutorialDialogue,
  getTutorialSpotlight,
  isTutorialActionAllowed,
  maybeApplyScriptedOpponentEnergy,
} from '@/src/engine/tutorialScript';
import {
  MAX_BOARD_SLOTS,
  MAX_CORE_ENERGY,
  MAX_SET_SLOTS,
  areAbilitiesNegated,
  canActivateCharacterAbility,
  getActionCardCost,
  getActiveEffects,
  getCombatDamageValue,
  getEffectivePower,
  getLegalFormifyFormsForBase,
  getOpponentId,
  getRemainingDefense,
  getValidFormifyBaseIds,
  isCharacterUnblockable,
  isCharacterUntargetableByOpponent,
  pickFreeSlotIndex,
  resolveSlotAssignments,
} from '@/src/engine/effects';
import {
  STARTING_CORE_HEALTH,
  applyAction,
  canPlayActionCardNow,
  createGameState,
  hasAnyLegalBlocker,
} from '@/src/engine/reducer';
import {
  CustomMatchRules,
  getEffectiveRules,
  isHandWithinLimit,
} from '@/src/engine/customRules';
import { HIDDEN_CARD_ID } from '@/src/engine/sanitize';
import {
  BoardCharacter,
  CardDefinition,
  CardId,
  Deck,
  EffectSpec,
  GameAction,
  GameState,
  PlayerId,
  SetCard,
  TurnPhase,
} from '@/src/engine/types';
import { PeerMatchStatePacket } from '@/src/p2p/actionPresentation';
import {
  DEFAULT_TURN_TIMER_SECONDS,
  PeerChoosingSignal,
  usePeerMatch,
} from '@/src/p2p/usePeerMatch';
import {
  CardCosmeticsSnapshot,
  EMPTY_CARD_COSMETICS,
  MAX_TURN_TIMER_SECONDS,
  MIN_TURN_TIMER_SECONDS,
  TURN_TIMER_STEP_SECONDS,
  UserPreferences,
  formatTurnTimer,
  getCpuDelayMs,
  getPhaseStepDelayMs,
  loadCpuMatchSetup,
  persistCpuMatchSetup,
  sanitizeTurnTimerSeconds,
} from '@/src/utils/preferencesStorage';
import { ReplayImportModal } from '@/src/components/play/ReplayViewer';
import {
  CoreForgeReplay,
  ReplayMatchSetup,
  ReplayRecordedAction,
  buildReplayFromSession,
  buildReplayTimeline,
  downloadReplayFile,
} from '@/src/utils/replayStorage';
import {
  copyTextToClipboard,
  formatGameLogText,
  formatReplayStepsText,
} from '@/src/utils/matchLogExport';
import {
  isMusicMuted,
  playGameStartThenMusic,
  playSfx,
  preloadSfx,
  setMusicMuted,
  stopBattleMusic,
} from '@/src/utils/soundEffects';
import {
  MatchResultWebhookPayload,
  postMatchResultToDiscord,
} from '@/src/utils/discordWebhook';
import { MatchHistoryEntry } from '@/src/utils/statsStorage';

export type PlayMode = 'cpu' | 'online' | 'additional';

export type MatchResultPayload = Omit<MatchHistoryEntry, 'id' | 'playedAt'> & {
  id: string;
  playerDeckId: string;
};

interface PlayViewProps {
  savedDecks: Deck[];
  playMode: PlayMode;
  onChangePlayMode: (mode: PlayMode) => void;
  initialRoomCode?: string;
  preferences: UserPreferences;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onRecordMatchResult: (result: MatchResultPayload) => void;
  onSaveReplay: (replay: CoreForgeReplay) => void;
  onWatchReplay: (replay: CoreForgeReplay) => void;
  onMatchInProgressChange?: (inProgress: boolean) => void;
  onRegisterExitMatch?: (fn: (() => void) | null) => void;
}

interface TargetingPrompt {
  title: string;
  validIds: string[];
  onPick: (instanceOrCardId: string) => void;
  source?: {
    kind: 'tap' | 'snap' | 'play';
    cardId: CardId;
    instanceId?: string;
    setInstanceId?: string;
    slotIndex?: number;
  };
}

const PHASE_STEPS: { id: TurnPhase; label: string }[] = [
  { id: 'SETUP', label: 'Setup' },
  { id: 'DRAW', label: 'Draw' },
  { id: 'MAIN', label: 'Main' },
  { id: 'COMBAT_DECLARE_ATTACKERS', label: 'Attack' },
  { id: 'COMBAT_DECLARE_BLOCKERS', label: 'Block' },
  { id: 'COMBAT_DAMAGE', label: 'Damage' },
  { id: 'END', label: 'End' },
];

function formatTimerClock(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const PlayView: React.FC<PlayViewProps> = ({
  savedDecks,
  playMode,
  onChangePlayMode,
  initialRoomCode = '',
  preferences,
  onUpdatePreferences,
  onRecordMatchResult,
  onSaveReplay,
  onWatchReplay,
  onMatchInProgressChange,
  onRegisterExitMatch,
}) => {
  const { localCosmetics } = useAltArt();
  const peer = usePeerMatch(
    preferences.defaultTurnTimerEnabled,
    preferences.defaultTurnTimerSeconds,
    preferences.cpuSpeed,
    localCosmetics
  );
  const lastConfiguredTimerRef = useRef<number>(
    sanitizeTurnTimerSeconds(preferences.defaultTurnTimerSeconds)
  );

  // CPU match state
  const [cpuTestMode, setCpuTestMode] = useState<boolean>(
    () => Boolean(loadCpuMatchSetup().testMode)
  );
  const [cpuMatchConfig, setCpuMatchConfig] = useState<{
    playerDeck: Deck;
    cpuDeck: Deck;
    playerDeckPool?: Deck[];
    cpuDeckPool?: Deck[];
    startingPlayerId: PlayerId;
    turnTimerSeconds: number | null;
    difficulty: CpuDifficulty;
    testMode: boolean;
    customRules?: CustomMatchRules;
  } | null>(null);
  const [additionalSubView, setAdditionalSubView] = useState<
    'hub' | 'custom_cpu' | 'custom_online'
  >('hub');
  const [cpuGameState, setCpuGameState] = useState<GameState | null>(null);
  const [cpuRemainingSeconds, setCpuRemainingSeconds] = useState<number | null>(null);
  const [cpuCompletedReplay, setCpuCompletedReplay] = useState<CoreForgeReplay | null>(null);
  const [replayImportOpen, setReplayImportOpen] = useState(false);
  const cpuGameStateRef = useRef<GameState | null>(null);
  const cpuReplayRef = useRef<{
    setup: ReplayMatchSetup;
    startedAt: number;
    actions: ReplayRecordedAction[];
    finalized: boolean;
  } | null>(null);
  const savedReplayIdsRef = useRef<Set<string>>(new Set());

  // Tutorial mode state (runs on the real battle engine, isolated from stats/replays/Discord)
  const [isTutorialMatch, setIsTutorialMatch] = useState(false);
  const [tutorialSession, setTutorialSession] = useState<TutorialSessionState>(() =>
    createInitialTutorialSession()
  );
  const tutorialSessionRef = useRef<TutorialSessionState>(tutorialSession);
  tutorialSessionRef.current = tutorialSession;
  const isTutorialMatchRef = useRef(false);
  isTutorialMatchRef.current = isTutorialMatch;

  // Arena interaction UI state
  const [selectedHandIdx, setSelectedHandIdx] = useState<number | null>(null);
  const [handPlaceIntent, setHandPlaceIntent] = useState<'DEFAULT' | 'SET'>('DEFAULT');
  const [draggedHandCard, setDraggedHandCard] = useState<{
    cardId: CardId;
    handIndex: number;
  } | null>(null);
  const [touchDragState, setTouchDragState] = useState<{
    cardId: CardId;
    handIndex: number;
    x: number;
    y: number;
    hoverSlot: { kind: 'board' | 'set'; idx: number } | null;
  } | null>(null);
  const [selectedBoardCharId, setSelectedBoardCharId] = useState<string | null>(null);
  const [selectedAttackerForBlock, setSelectedAttackerForBlock] = useState<string | null>(null);
  const [selectedBlockerToAssign, setSelectedBlockerToAssign] = useState<string | null>(null);
  const [targeting, setTargeting] = useState<TargetingPrompt | null>(null);
  const [cardModalRequest, setCardModalRequest] = useState<CardPlayModalRequest | null>(null);
  const [pileModal, setPileModal] = useState<{ title: string; ownerId: PlayerId } | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [logCopiedFeedback, setLogCopiedFeedback] = useState(false);
  const logCopyTimerRef = useRef<number | null>(null);
  const [quickPrefsOpen, setQuickPrefsOpen] = useState(false);
  const [guestRematchSent, setGuestRematchSent] = useState(false);
  const [eventFlash, setEventFlash] = useState<{ id: number; summary: string } | null>(null);
  const [tutorRevealBanner, setTutorRevealBanner] = useState<{
    id: number;
    playerId: PlayerId;
    playerName: string;
    cardIds: CardId[];
    sourceCardName?: string;
  } | null>(null);
  const lastSeenTutorRevealIdRef = useRef<number | null>(null);
  const tutorRevealTimerRef = useRef<number | null>(null);
  const [battleStartKey, setBattleStartKey] = useState<string | null>(null);
  const battleStartSessionIdRef = useRef<string>('');
  const lastBattleStartMusicKeyRef = useRef<string>('');
  const [isMusicMutedState, setIsMusicMutedState] = useState<boolean>(() => isMusicMuted());
  const handleToggleMusicMute = useCallback(() => {
    setIsMusicMutedState((prev) => {
      const next = !prev;
      setMusicMuted(next);
      return next;
    });
  }, []);
  const sfxPrefsRef = useRef({
    enabled: preferences.soundEffectsEnabled,
    volume: preferences.sfxVolume,
  });
  sfxPrefsRef.current = {
    enabled: preferences.soundEffectsEnabled,
    volume: preferences.sfxVolume,
  };
  const dragActiveRef = useRef<boolean>(false);
  const pendingTouchDragRef = useRef<{
    cardId: CardId;
    handIndex: number;
    pointerId: number;
    startX: number;
    startY: number;
    active: boolean;
  } | null>(null);
  const touchDragCleanupRef = useRef<(() => void) | null>(null);
  const suppressHandClickRef = useRef<boolean>(false);
  const suppressClickTimerRef = useRef<number | null>(null);
  const lastSentChoosingSigRef = useRef<string>('null');
  const peekActiveRef = useRef<boolean>(false);
  const touchDragContextRef = useRef<{
    viewerId: PlayerId;
    isCoreCharCard: (cardId: CardId) => boolean;
    isActionOrReactionCard: (cardId: CardId) => boolean;
    meBoardSlots: (BoardCharacter | undefined)[];
    meSetSlots: (SetCard | undefined)[];
    placeCharacterIntoSlot: (slotIdx: number, cardId?: CardId) => void;
    placeIntoSetSlot: (slotIdx: number, cardId?: CardId) => void;
  } | null>(null);
  const pendingActionSlotRef = useRef<number | undefined>(undefined);
  const lastSeenEventIdRef = useRef<number | null>(null);
  const lastTurnSfxRef = useRef<string>('');
  const matchSessionRef = useRef<{
    id: string;
    startedAt: number;
    cardsPlayed: number;
    coreDamageDealt: number;
    charactersDefeated: number;
    recorded: boolean;
  }>({
    id: '',
    startedAt: 0,
    cardsPlayed: 0,
    coreDamageDealt: 0,
    charactersDefeated: 0,
    recorded: false,
  });
  const discordSnapshotRef = useRef<MatchResultWebhookPayload | null>(null);
  const discordAutoSentMatchIdRef = useRef<string | null>(null);
  const [discordPostState, setDiscordPostState] = useState<{
    matchId: string | null;
    status: 'idle' | 'sending' | 'sent' | 'error';
    error: string | null;
  }>({ matchId: null, status: 'idle', error: null });

  // Q / Auto-Zoom & Sticky Left Card Info Panel state
  const [hoveredCard, setHoveredCard] = useState<{
    cardId: CardId;
    ownerId?: PlayerId;
  } | null>(null);
  const [zoomedCardState, setZoomedCardState] = useState<{
    cardId: CardId;
    ownerId?: PlayerId;
  } | null>(null);
  const [peekCardState, setPeekCardState] = useState<{
    cardId: CardId;
    ownerId?: PlayerId;
    instanceId?: string;
    placement: 'top' | 'bottom';
  } | null>(null);
  const [cardInfoCollapsed, setCardInfoCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 900 : false
  );
  const [mobileInfoOpen, setMobileInfoOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 820,
  }));
  const isCompactLandscape =
    viewportSize.height <= 520 && viewportSize.width > viewportSize.height;
  const isMobilePortrait = viewportSize.width < 768 && !isCompactLandscape;
  const isCompactMobile = isMobilePortrait || isCompactLandscape;
  const [landscapeHandOpen, setLandscapeHandOpen] = useState(false);
  const [inspectedPanelCard, setInspectedPanelCard] = useState<{
    cardId: CardId;
    ownerId?: PlayerId;
    instanceId?: string;
    source: string;
  } | null>(null);
  const seenBoardCardsRef = useRef<Map<string, CardId>>(new Map());
  const boardSnapshotInitializedRef = useRef<boolean>(false);
  const lastResolvingCardRef = useRef<string | null>(null);

  // Viewport & arena measurement so the entire Battle Screen fits inside one screen at any size or zoom
  const rootContainerRef = useRef<HTMLDivElement | null>(null);
  const battleColumnRef = useRef<HTMLDivElement | null>(null);
  const arenaInnerRef = useRef<HTMLDivElement | null>(null);
  const centerBarRef = useRef<HTMLDivElement | null>(null);
  const handTrayRef = useRef<HTMLDivElement | null>(null);
  const [handTraySize, setHandTraySize] = useState<{ width: number; height: number }>({
    width: typeof window !== 'undefined' ? Math.max(240, window.innerWidth - 24) : 640,
    height: 112,
  });

  // Card movement flights, Formify surge bursts, and Victory/Defeat banner state
  const prevAnimStateRef = useRef<GameState | null>(null);
  const animSeqRef = useRef<number>(0);
  const animTimersRef = useRef<number[]>([]);
  const victoryTimerRef = useRef<number | null>(null);
  const coreZapStartTimerRef = useRef<number | null>(null);
  const coreZapTimerRef = useRef<number | null>(null);
  const lastCombatEndMsRef = useRef<number>(0);
  const lastVictorySessionRef = useRef<string>('');
  const screenShakeTimersRef = useRef<number[]>([]);
  const screenShakeControls = useAnimation();
  const [cardFlights, setCardFlights] = useState<ActiveCardFlight[]>([]);
  const [formifyBursts, setFormifyBursts] = useState<ActiveFormifyBurst[]>([]);
  const [disintegrations, setDisintegrations] = useState<ActiveDisintegration[]>([]);
  const [targetBrackets, setTargetBrackets] = useState<ActiveTargetBracket[]>([]);
  const [attackActors, setAttackActors] = useState<ActiveAttackActor[]>([]);
  const [attackImpacts, setAttackImpacts] = useState<ActiveAttackImpact[]>([]);
  const [coreZaps, setCoreZaps] = useState<ActiveCoreZap[]>([]);
  const [victoryPending, setVictoryPending] = useState<boolean>(false);
  const [hiddenCombatIds, setHiddenCombatIds] = useState<Set<string>>(() => new Set());
  const hiddenCombatCountsRef = useRef<Map<string, number>>(new Map());
  const [pendingCombatChars, setPendingCombatChars] = useState<
    Record<string, { char: BoardCharacter; ownerId: PlayerId; slotIndex: number }>
  >({});
  const pendingCombatCountsRef = useRef<Map<string, number>>(new Map());
  const lastPreviewSfxKeysRef = useRef<Set<string>>(new Set());
  const previewSfxClearTimerRef = useRef<number | null>(null);
  const [displayHealthOverride, setDisplayHealthOverride] = useState<Partial<Record<PlayerId, number>>>({});
  const healthOverrideTimersRef = useRef<number[]>([]);
  const [lingeringSetCards, setLingeringSetCards] = useState<
    Record<PlayerId, { id: string; cardId: CardId; slotIndex: number } | null>
  >({ player1: null, player2: null });
  const [resolvingLockCard, setResolvingLockCard] = useState<{
    cardId: CardId;
    slotIndex?: number;
    setInstanceId?: string;
    energyCost: number | null;
  } | null>(null);
  const [cpuActionLockCard, setCpuActionLockCard] = useState<{
    cardId: CardId;
    slotIndex: number;
    setInstanceId?: string;
    energyCost: number | null;
  } | null>(null);
  const [localPendingTappedId, setLocalPendingTappedId] = useState<string | null>(null);
  const [cpuPreviewTappedId, setCpuPreviewTappedId] = useState<string | null>(null);
  const lingerTimersRef = useRef<Record<PlayerId, number | null>>({
    player1: null,
    player2: null,
  });
  const targetLockTimerRef = useRef<number | null>(null);
  const targetLockBusyRef = useRef<boolean>(false);
  const cpuActionTimerRef = useRef<number | null>(null);
  const cpuTapTimerRef = useRef<number | null>(null);
  const cpuActionBusyRef = useRef<boolean>(false);
  const cpuEarliestNextActionAtRef = useRef<number>(0);
  const bumpCpuCooldown = useCallback((ms: number) => {
    if (ms <= 0) return;
    cpuEarliestNextActionAtRef.current = Math.max(
      cpuEarliestNextActionAtRef.current,
      Date.now() + ms
    );
  }, []);
  const triggerScreenShake = useCallback(
    (delayMs = 0, intensity = 1) => {
      if (!preferences.screenShakeEnabled || preferences.reduceAnimations === 'always') {
        return;
      }
      const runShake = () => {
        const amp = Math.max(0.6, Math.min(1.5, intensity));
        screenShakeControls.stop();
        void screenShakeControls.start({
          x: [0, -7 * amp, 7 * amp, -5 * amp, 5 * amp, -3 * amp, 2 * amp, 0],
          y: [0, 3 * amp, -3 * amp, 2 * amp, -2 * amp, 1 * amp, 0, 0],
          transition: { duration: 0.42, ease: 'easeOut' },
        });
      };
      if (delayMs <= 0) {
        runShake();
      } else {
        const tid = window.setTimeout(() => {
          screenShakeTimersRef.current = screenShakeTimersRef.current.filter((id) => id !== tid);
          runShake();
        }, delayMs);
        screenShakeTimersRef.current.push(tid);
      }
    },
    [preferences.screenShakeEnabled, preferences.reduceAnimations, screenShakeControls]
  );
  const clearTransientAnimations = useCallback(() => {
    animTimersRef.current.forEach((id) => window.clearTimeout(id));
    animTimersRef.current = [];
    healthOverrideTimersRef.current.forEach((id) => window.clearTimeout(id));
    healthOverrideTimersRef.current = [];
    (['player1', 'player2'] as PlayerId[]).forEach((pid) => {
      if (lingerTimersRef.current[pid] !== null) {
        window.clearTimeout(lingerTimersRef.current[pid]!);
        lingerTimersRef.current[pid] = null;
      }
    });
    hiddenCombatCountsRef.current.clear();
    setHiddenCombatIds(new Set());
    pendingCombatCountsRef.current.clear();
    setPendingCombatChars({});
    lastPreviewSfxKeysRef.current.clear();
    if (previewSfxClearTimerRef.current !== null) {
      window.clearTimeout(previewSfxClearTimerRef.current);
      previewSfxClearTimerRef.current = null;
    }
    setCardFlights([]);
    setFormifyBursts([]);
    setDisintegrations([]);
    setTargetBrackets([]);
    setAttackActors([]);
    setAttackImpacts([]);
    setDisplayHealthOverride({});
    setLingeringSetCards({ player1: null, player2: null });
  }, []);
  const lastLocalResolvedSlotRef = useRef<number | undefined>(undefined);
  const lastOppResolvedSlotRef = useRef<number | undefined>(undefined);
  const lastOppStackTargetSigRef = useRef<string>('');
  const [displayedOnlineState, setDisplayedOnlineState] = useState<GameState | null>(null);
  const displayedOnlineStateRef = useRef<GameState | null>(null);
  const onlinePresentationQueueRef = useRef<PeerMatchStatePacket[]>([]);
  const onlinePresentationBusyRef = useRef<boolean>(false);
  const onlineLastQueuedSeqRef = useRef<number | null>(null);
  const onlineStageTimerRef = useRef<number | null>(null);
  const onlineStageTapTimerRef = useRef<number | null>(null);
  const clearOnlineTimers = useCallback(() => {
    if (onlineStageTapTimerRef.current !== null) {
      window.clearTimeout(onlineStageTapTimerRef.current);
      onlineStageTapTimerRef.current = null;
    }
    if (onlineStageTimerRef.current !== null) {
      window.clearTimeout(onlineStageTimerRef.current);
      onlineStageTimerRef.current = null;
    }
  }, []);
  const clearOnlinePresentation = useCallback(() => {
    clearOnlineTimers();
    onlinePresentationQueueRef.current = [];
    onlinePresentationBusyRef.current = false;
    onlineLastQueuedSeqRef.current = null;
    lastOppResolvedSlotRef.current = undefined;
    displayedOnlineStateRef.current = null;
    setDisplayedOnlineState(null);
    setCpuActionLockCard(null);
    setCpuPreviewTappedId(null);
  }, [clearOnlineTimers]);
  const [victoryBanner, setVictoryBanner] = useState<{
    outcome: 'victory' | 'defeat';
    subtitle: string;
  } | null>(null);
  const [layoutMetrics, setLayoutMetrics] = useState<{
    rootHeight: number;
    arenaWidth: number;
    arenaHeight: number;
    centerBarHeight: number;
  }>(() => ({
    rootHeight: typeof window !== 'undefined' ? Math.max(320, window.innerHeight - 53) : 820,
    arenaWidth:
      typeof window !== 'undefined'
        ? Math.min(1300, Math.max(320, window.innerWidth - 48))
        : 1040,
    arenaHeight: typeof window !== 'undefined' ? Math.max(220, window.innerHeight - 250) : 600,
    centerBarHeight: 44,
  }));

  const isOnlineMatch = Boolean(peer.matchState && peer.role);
  const gameState: GameState | null = isOnlineMatch
    ? displayedOnlineState ?? peer.matchState
    : cpuGameState;
  const viewerId: PlayerId = isOnlineMatch ? peer.viewerId : 'player1';
  const opponentId: PlayerId = getOpponentId(viewerId);
  const cosmeticsByPlayer = useMemo<Record<PlayerId, CardCosmeticsSnapshot>>(() => {
    const oppCosmetics = isOnlineMatch ? peer.opponentCosmetics : EMPTY_CARD_COSMETICS;
    return viewerId === 'player1'
      ? { player1: localCosmetics, player2: oppCosmetics }
      : { player1: oppCosmetics, player2: localCosmetics };
  }, [viewerId, localCosmetics, isOnlineMatch, peer.opponentCosmetics]);

  const isMatchActive = Boolean(gameState);
  const isMatchInProgress = Boolean(gameState && !gameState.winnerId);
  const [confirmExitMatchOpen, setConfirmExitMatchOpen] = useState(false);
  const exitMatchRef = useRef<() => void>(() => {});

  useEffect(() => {
    onMatchInProgressChange?.(isMatchInProgress);
    return () => {
      onMatchInProgressChange?.(false);
    };
  }, [isMatchInProgress, onMatchInProgressChange]);

  useEffect(() => {
    onRegisterExitMatch?.(() => exitMatchRef.current());
    return () => {
      onRegisterExitMatch?.(null);
    };
  }, [onRegisterExitMatch]);

  useEffect(() => {
    if (!isMatchInProgress) {
      setConfirmExitMatchOpen(false);
      return;
    }
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isMatchInProgress]);

  // Track viewport size for responsive portrait / landscape / desktop switching
  useEffect(() => {
    const updateViewport = () => {
      setViewportSize((prev) => {
        const w = window.innerWidth;
        const h = window.innerHeight;
        if (prev.width === w && prev.height === h) return prev;
        return { width: w, height: h };
      });
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', updateViewport);
    return () => {
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
    };
  }, []);

  // Close mobile toolbar overflow menu on outside tap or Escape
  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen]);

  // Close Quick Preferences drawer with Escape when no higher-priority modal is open
  useEffect(() => {
    if (!quickPrefsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (
        cardModalRequest ||
        pileModal ||
        zoomedCardState ||
        peekCardState ||
        confirmExitMatchOpen ||
        moreMenuOpen
      ) {
        return;
      }
      e.preventDefault();
      setQuickPrefsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    quickPrefsOpen,
    cardModalRequest,
    pileModal,
    zoomedCardState,
    peekCardState,
    confirmExitMatchOpen,
    moreMenuOpen,
  ]);

  useEffect(() => {
    if (!isMatchActive) return;

    const measure = () => {
      const rootEl = rootContainerRef.current;
      const arenaEl = arenaInnerRef.current;
      const barEl = centerBarRef.current;
      const handEl = handTrayRef.current;
      if (!rootEl && !arenaEl) return;

      const nextRootH = rootEl ? rootEl.clientHeight : Math.max(320, window.innerHeight - 53);
      const nextArenaW = arenaEl ? arenaEl.clientWidth : Math.max(280, window.innerWidth - 16);
      const nextArenaH = arenaEl ? arenaEl.clientHeight : Math.max(180, nextRootH - 180);
      const nextBarH = barEl ? barEl.getBoundingClientRect().height : 40;

      if (handEl) {
        const nextHandW = handEl.clientWidth;
        const nextHandH = handEl.clientHeight;
        setHandTraySize((prev) =>
          Math.abs(prev.width - nextHandW) < 1 && Math.abs(prev.height - nextHandH) < 1
            ? prev
            : { width: nextHandW, height: nextHandH }
        );
      }

      setLayoutMetrics((prev) => {
        if (
          Math.abs(prev.rootHeight - nextRootH) < 1 &&
          Math.abs(prev.arenaWidth - nextArenaW) < 1 &&
          Math.abs(prev.arenaHeight - nextArenaH) < 1 &&
          Math.abs(prev.centerBarHeight - nextBarH) < 1
        ) {
          return prev;
        }
        return {
          rootHeight: nextRootH,
          arenaWidth: nextArenaW,
          arenaHeight: nextArenaH,
          centerBarHeight: nextBarH,
        };
      });
    };

    measure();
    const rafId = window.requestAnimationFrame(measure);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (observer) {
      if (rootContainerRef.current) observer.observe(rootContainerRef.current);
      if (arenaInnerRef.current) observer.observe(arenaInnerRef.current);
      if (centerBarRef.current) observer.observe(centerBarRef.current);
      if (handTrayRef.current) observer.observe(handTrayRef.current);
    }
    window.addEventListener('resize', measure);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [
    isMatchActive,
    preferences.battleScale.hudScale,
    cardInfoCollapsed,
    isCompactLandscape,
    isMobilePortrait,
    landscapeHandOpen,
    selectedHandIdx,
  ]);

  // Auto-collapse compact landscape hand drawer on mode switch, targeting, empty hand, or match end
  useEffect(() => {
    if (!isCompactLandscape) {
      setLandscapeHandOpen(false);
    }
  }, [isCompactLandscape]);

  useEffect(() => {
    if (!landscapeHandOpen) return;
    if (targeting || !gameState || gameState.winnerId) {
      setLandscapeHandOpen(false);
      return;
    }
    const myHandLen = gameState.players[viewerId]?.hand.length ?? 0;
    if (myHandLen === 0) {
      setLandscapeHandOpen(false);
    }
  }, [landscapeHandOpen, targeting, gameState, viewerId]);

  useEffect(() => {
    if (!landscapeHandOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (
        cardModalRequest ||
        pileModal ||
        zoomedCardState ||
        peekCardState ||
        confirmExitMatchOpen ||
        quickPrefsOpen ||
        moreMenuOpen ||
        logOpen
      ) {
        return;
      }
      e.preventDefault();
      setLandscapeHandOpen(false);
      setSelectedHandIdx(null);
      setHandPlaceIntent('DEFAULT');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    landscapeHandOpen,
    cardModalRequest,
    pileModal,
    zoomedCardState,
    peekCardState,
    confirmExitMatchOpen,
    quickPrefsOpen,
    moreMenuOpen,
    logOpen,
  ]);

  // Clear temporary local prompts when switching out of an active match or starting a new match
  useEffect(() => {
    if (!gameState) {
      setSelectedHandIdx(null);
      setHandPlaceIntent('DEFAULT');
      setDraggedHandCard(null);
      setSelectedBoardCharId(null);
      setSelectedAttackerForBlock(null);
      setSelectedBlockerToAssign(null);
      setTargeting(null);
      setCardModalRequest(null);
      setPileModal(null);
      setLogOpen(false);
      setQuickPrefsOpen(false);
      setGuestRematchSent(false);
      setEventFlash(null);
      setTutorRevealBanner(null);
      lastSeenTutorRevealIdRef.current = null;
      if (tutorRevealTimerRef.current !== null) {
        window.clearTimeout(tutorRevealTimerRef.current);
        tutorRevealTimerRef.current = null;
      }
      setBattleStartKey(null);
      battleStartSessionIdRef.current = '';
      lastBattleStartMusicKeyRef.current = '';
      stopBattleMusic();
      dragActiveRef.current = false;
      setCpuRemainingSeconds(null);
      lastSeenEventIdRef.current = null;
      lastTurnSfxRef.current = '';
      setInspectedPanelCard(null);
      seenBoardCardsRef.current = new Map();
      boardSnapshotInitializedRef.current = false;
      lastResolvingCardRef.current = null;
      prevAnimStateRef.current = null;
      lastVictorySessionRef.current = '';
      clearTransientAnimations();
      setCoreZaps([]);
      setVictoryPending(false);
      lastCombatEndMsRef.current = 0;
      screenShakeTimersRef.current.forEach((id) => window.clearTimeout(id));
      screenShakeTimersRef.current = [];
      screenShakeControls.set({ x: 0, y: 0 });
      setResolvingLockCard(null);
      setCpuActionLockCard(null);
      setLocalPendingTappedId(null);
      setCpuPreviewTappedId(null);
      targetLockBusyRef.current = false;
      cpuActionBusyRef.current = false;
      cpuEarliestNextActionAtRef.current = 0;
      lastLocalResolvedSlotRef.current = undefined;
      lastOppResolvedSlotRef.current = undefined;
      lastOppStackTargetSigRef.current = '';
      clearOnlineTimers();
      onlinePresentationQueueRef.current = [];
      onlinePresentationBusyRef.current = false;
      if (targetLockTimerRef.current !== null) {
        window.clearTimeout(targetLockTimerRef.current);
        targetLockTimerRef.current = null;
      }
      if (cpuActionTimerRef.current !== null) {
        window.clearTimeout(cpuActionTimerRef.current);
        cpuActionTimerRef.current = null;
      }
      if (cpuTapTimerRef.current !== null) {
        window.clearTimeout(cpuTapTimerRef.current);
        cpuTapTimerRef.current = null;
      }
      setVictoryBanner(null);
      if (victoryTimerRef.current !== null) {
        window.clearTimeout(victoryTimerRef.current);
        victoryTimerRef.current = null;
      }
      if (coreZapStartTimerRef.current !== null) {
        window.clearTimeout(coreZapStartTimerRef.current);
        coreZapStartTimerRef.current = null;
      }
      if (coreZapTimerRef.current !== null) {
        window.clearTimeout(coreZapTimerRef.current);
        coreZapTimerRef.current = null;
      }
      matchSessionRef.current = {
        id: '',
        startedAt: 0,
        cardsPlayed: 0,
        coreDamageDealt: 0,
        charactersDefeated: 0,
        recorded: false,
      };
      discordSnapshotRef.current = null;
      discordAutoSentMatchIdRef.current = null;
      setDiscordPostState({ matchId: null, status: 'idle', error: null });
    } else if (!gameState.winnerId) {
      setGuestRematchSent(false);
      if (!matchSessionRef.current.id || matchSessionRef.current.recorded) {
        matchSessionRef.current = {
          id: `match_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          startedAt: Date.now(),
          cardsPlayed: 0,
          coreDamageDealt: 0,
          charactersDefeated: 0,
          recorded: false,
        };
        discordSnapshotRef.current = null;
        discordAutoSentMatchIdRef.current = null;
        setDiscordPostState({ matchId: null, status: 'idle', error: null });
      }
      if (
        matchSessionRef.current.id &&
        battleStartSessionIdRef.current !== matchSessionRef.current.id
      ) {
        battleStartSessionIdRef.current = matchSessionRef.current.id;
        lastBattleStartMusicKeyRef.current = '';
        stopBattleMusic();
        setBattleStartKey(matchSessionRef.current.id);
        setInspectedPanelCard(null);
        seenBoardCardsRef.current = new Map();
        boardSnapshotInitializedRef.current = false;
        lastResolvingCardRef.current = null;
        prevAnimStateRef.current = gameState;
        lastVictorySessionRef.current = '';
        clearTransientAnimations();
        setCoreZaps([]);
        setVictoryPending(false);
        lastCombatEndMsRef.current = 0;
        screenShakeTimersRef.current.forEach((id) => window.clearTimeout(id));
        screenShakeTimersRef.current = [];
        screenShakeControls.set({ x: 0, y: 0 });
        setResolvingLockCard(null);
        setCpuActionLockCard(null);
        setLocalPendingTappedId(null);
        setCpuPreviewTappedId(null);
        targetLockBusyRef.current = false;
        cpuActionBusyRef.current = false;
        cpuEarliestNextActionAtRef.current = 0;
        if (targetLockTimerRef.current !== null) {
          window.clearTimeout(targetLockTimerRef.current);
          targetLockTimerRef.current = null;
        }
        if (cpuActionTimerRef.current !== null) {
          window.clearTimeout(cpuActionTimerRef.current);
          cpuActionTimerRef.current = null;
        }
        if (cpuTapTimerRef.current !== null) {
          window.clearTimeout(cpuTapTimerRef.current);
          cpuTapTimerRef.current = null;
        }
        if (victoryTimerRef.current !== null) {
          window.clearTimeout(victoryTimerRef.current);
          victoryTimerRef.current = null;
        }
        if (coreZapStartTimerRef.current !== null) {
          window.clearTimeout(coreZapStartTimerRef.current);
          coreZapStartTimerRef.current = null;
        }
        if (coreZapTimerRef.current !== null) {
          window.clearTimeout(coreZapTimerRef.current);
          coreZapTimerRef.current = null;
        }
        lastLocalResolvedSlotRef.current = undefined;
        lastOppResolvedSlotRef.current = undefined;
        lastOppStackTargetSigRef.current = '';
        clearOnlineTimers();
        onlinePresentationQueueRef.current = [];
        onlinePresentationBusyRef.current = false;
        setVictoryBanner(null);
      }
    }
  }, [gameState, screenShakeControls, clearTransientAnimations, clearOnlineTimers]);

  // Preload uploaded SFX buffers and cleanup any pending animation timers on unmount
  useEffect(() => {
    preloadSfx();
    return () => {
      lastBattleStartMusicKeyRef.current = '';
      stopBattleMusic();
      animTimersRef.current.forEach((id) => window.clearTimeout(id));
      animTimersRef.current = [];
      healthOverrideTimersRef.current.forEach((id) => window.clearTimeout(id));
      healthOverrideTimersRef.current = [];
      screenShakeTimersRef.current.forEach((id) => window.clearTimeout(id));
      screenShakeTimersRef.current = [];
      if (targetLockTimerRef.current !== null) {
        window.clearTimeout(targetLockTimerRef.current);
        targetLockTimerRef.current = null;
      }
      if (cpuActionTimerRef.current !== null) {
        window.clearTimeout(cpuActionTimerRef.current);
        cpuActionTimerRef.current = null;
      }
      if (cpuTapTimerRef.current !== null) {
        window.clearTimeout(cpuTapTimerRef.current);
        cpuTapTimerRef.current = null;
      }
      clearOnlineTimers();
      (['player1', 'player2'] as PlayerId[]).forEach((pid) => {
        if (lingerTimersRef.current[pid] !== null) {
          window.clearTimeout(lingerTimersRef.current[pid]!);
          lingerTimersRef.current[pid] = null;
        }
      });
      if (victoryTimerRef.current !== null) {
        window.clearTimeout(victoryTimerRef.current);
        victoryTimerRef.current = null;
      }
      if (coreZapStartTimerRef.current !== null) {
        window.clearTimeout(coreZapStartTimerRef.current);
        coreZapStartTimerRef.current = null;
      }
      if (coreZapTimerRef.current !== null) {
        window.clearTimeout(coreZapTimerRef.current);
        coreZapTimerRef.current = null;
      }
      if (logCopyTimerRef.current !== null) {
        window.clearTimeout(logCopyTimerRef.current);
        logCopyTimerRef.current = null;
      }
    };
  }, []);

  // Detect card zone movements & Formify bursts by diffing consecutive GameStates
  useLayoutEffect(() => {
    if (!gameState) {
      prevAnimStateRef.current = null;
      return;
    }
    const prev = prevAnimStateRef.current;
    prevAnimStateRef.current = gameState;
    if (!prev || prev === gameState) return;

    const { movements, formifies } = detectBattleTransitions(prev, gameState, viewerId);

    if (formifies.length > 0) {
      playSfx('formify', preferences.soundEffectsEnabled, preferences.sfxVolume);
    }

    const activatedAction = getActivatedActionOrReaction(prev, gameState);
    if (activatedAction) {
      const actionKey = `${activatedAction.playerId}:${activatedAction.cardId}`;
      if (lastPreviewSfxKeysRef.current.has(actionKey)) {
        lastPreviewSfxKeysRef.current.delete(actionKey);
      } else {
        playSfx('action_reaction', preferences.soundEffectsEnabled, preferences.sfxVolume);
      }
    }

    const powerChanges = detectPowerChanges(prev, gameState);
    if (powerChanges.increased) {
      playSfx('power_increase', preferences.soundEffectsEnabled, preferences.sfxVolume);
    }
    if (powerChanges.decreased) {
      playSfx('power_decrease', preferences.soundEffectsEnabled, preferences.sfxVolume);
    }

    const drawMoves = movements.filter((m) => m.kind === 'draw' || m.kind === 'tutor');
    if (drawMoves.length > 0) {
      const cappedDraws = Math.min(3, drawMoves.length);
      for (let i = 0; i < cappedDraws; i += 1) {
        if (i === 0) {
          playSfx('card_add_to_hand', preferences.soundEffectsEnabled, preferences.sfxVolume);
        } else {
          const drawTid = window.setTimeout(() => {
            animTimersRef.current = animTimersRef.current.filter((tid) => tid !== drawTid);
            playSfx('card_add_to_hand', preferences.soundEffectsEnabled, preferences.sfxVolume);
          }, i * 75);
          animTimersRef.current.push(drawTid);
        }
      }
    }

    const effectiveSpeed =
      preferences.reduceAnimations === 'always' ? 'off' : preferences.cardMoveSpeed;
    const allowAttackAnimations =
      preferences.showAttackAnimations && preferences.reduceAnimations !== 'always';
    const detectedCombatSteps = detectCombatSequences(prev, gameState);
    const combatSteps = allowAttackAnimations ? detectedCombatSteps : [];
    if (!allowAttackAnimations && detectedCombatSteps.length > 0) {
      const sfxStep = detectedCombatSteps[0];
      playSfx(
        sfxStep.isDirect ? 'direct_hit' : 'core_battle',
        preferences.soundEffectsEnabled,
        preferences.sfxVolume
      );
    }
    const p1DamageTaken = prev.players.player1.coreHealth - gameState.players.player1.coreHealth;
    const p2DamageTaken = prev.players.player2.coreHealth - gameState.players.player2.coreHealth;
    const maxStepDamageTaken = Math.max(p1DamageTaken, p2DamageTaken);

    // If a non-combat Core Health change arrives while an override was active, snap immediately to live state.
    if (combatSteps.length === 0) {
      const hpChanged = p1DamageTaken !== 0 || p2DamageTaken !== 0;
      if (hpChanged && healthOverrideTimersRef.current.length > 0) {
        healthOverrideTimersRef.current.forEach((tid) => window.clearTimeout(tid));
        healthOverrideTimersRef.current = [];
        setDisplayHealthOverride({});
      }
      if (
        maxStepDamageTaken > 10 &&
        (prev.phase === 'COMBAT_DAMAGE' ||
          (prev.phase === 'COMBAT_DECLARE_BLOCKERS' &&
            gameState.phase !== 'COMBAT_DECLARE_BLOCKERS' &&
            gameState.phase !== 'COMBAT_DAMAGE'))
      ) {
        triggerScreenShake(0, 1);
      }
    }
    if (movements.length === 0 && formifies.length === 0 && combatSteps.length === 0) return;

    const container = battleColumnRef.current;
    if (!container) return;
    const baseRect = container.getBoundingClientRect();
    if (baseRect.width <= 0 || baseRect.height <= 0) return;

    const measureAnchor = (anchor: string): RelativeRect | null => {
      const el = container.querySelector<HTMLElement>(`[data-zone-anchor="${anchor}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 && r.height <= 0) return null;
      return {
        left: r.left - baseRect.left,
        top: r.top - baseRect.top,
        width: r.width,
        height: r.height,
      };
    };

    const centerFallback: RelativeRect = measureAnchor('arena:center') ?? {
      left: baseRect.width / 2 - 34,
      top: baseRect.height / 2 - 48,
      width: 68,
      height: 96,
    };

    // Detect Action/Reaction cards that just finished resolving into discard so they linger briefly (~0.2s) in their A/R zone
    const lingeredDelayByMovement = new Map<number, number>();
    movements.forEach((move, moveIdx) => {
      if (move.kind !== 'discard' || !move.cardId) return;
      if (!move.fromAnchor.includes(':set:')) return;
      const def = getCardById(move.cardId);
      if (!def || (def.type !== 'Action Card' && def.type !== 'Reaction Card')) return;
      const parts = move.fromAnchor.split(':');
      const ownerPid = parts[0] as PlayerId;
      let slotIdx = Number(parts[2]);
      if (!Number.isFinite(slotIdx)) slotIdx = 0;
      if (
        ownerPid === viewerId &&
        !prev.activeResolvingCard &&
        !prev.players[viewerId].setRow.some((s) => s.cardId === move.cardId) &&
        lastLocalResolvedSlotRef.current !== undefined
      ) {
        slotIdx = lastLocalResolvedSlotRef.current;
        move.fromAnchor = `${viewerId}:set:${slotIdx}`;
      }
      if (ownerPid === viewerId) {
        lastLocalResolvedSlotRef.current = undefined;
      }
      if (
        ownerPid === opponentId &&
        !prev.activeResolvingCard &&
        !prev.players[opponentId].setRow.some((s) => s.cardId === move.cardId) &&
        lastOppResolvedSlotRef.current !== undefined
      ) {
        slotIdx = lastOppResolvedSlotRef.current;
        move.fromAnchor = `${opponentId}:set:${slotIdx}`;
      }
      if (ownerPid === opponentId) {
        lastOppResolvedSlotRef.current = undefined;
      }
      animSeqRef.current += 1;
      const lingerId = `lng_${animSeqRef.current}`;
      setLingeringSetCards((curr) => ({
        ...curr,
        [ownerPid]: { id: lingerId, cardId: move.cardId!, slotIndex: slotIdx },
      }));
      if (lingerTimersRef.current[ownerPid] !== null) {
        window.clearTimeout(lingerTimersRef.current[ownerPid]!);
      }
      lingerTimersRef.current[ownerPid] = window.setTimeout(() => {
        lingerTimersRef.current[ownerPid] = null;
        setLingeringSetCards((curr) =>
          curr[ownerPid]?.id === lingerId ? { ...curr, [ownerPid]: null } : curr
        );
      }, AR_DISCARD_LINGER_MS);
      lingeredDelayByMovement.set(moveIdx, AR_DISCARD_LINGER_MS);
    });

    // Attack animations (strictly sequential with a breathing gap so each hit reads clearly)
    const defeatOverrideByAnchor = new Map<string, { delayMs: number; fromRect: RelativeRect }>();
    if (combatSteps.length > 0) {
      const speedMult = Math.max(0.5, Math.min(2.0, preferences.attackAnimationSpeed / 100));
      const stepDurationMs = Math.round(BASE_ATTACK_STEP_MS / speedMult);
      const stepGapMs = Math.round(stepDurationMs * 0.3);
      const impactOffsetMs = Math.round(stepDurationMs * ATTACK_IMPACT_RATIO);
      const impactSparkDurMs = Math.max(240, Math.round(360 / speedMult));

      const addHiddenIds = (ids: string[]) => {
        if (ids.length === 0) return;
        ids.forEach((cid) => {
          hiddenCombatCountsRef.current.set(cid, (hiddenCombatCountsRef.current.get(cid) ?? 0) + 1);
        });
        setHiddenCombatIds(new Set(hiddenCombatCountsRef.current.keys()));
      };
      const releaseHiddenIds = (ids: string[]) => {
        if (ids.length === 0) return;
        ids.forEach((cid) => {
          const nextCount = (hiddenCombatCountsRef.current.get(cid) ?? 0) - 1;
          if (nextCount <= 0) {
            hiddenCombatCountsRef.current.delete(cid);
          } else {
            hiddenCombatCountsRef.current.set(cid, nextCount);
          }
        });
        setHiddenCombatIds(new Set(hiddenCombatCountsRef.current.keys()));
      };

      const scheduleTimer = (fn: () => void, ms: number) => {
        const tid = window.setTimeout(() => {
          animTimersRef.current = animTimersRef.current.filter((item) => item !== tid);
          fn();
        }, ms);
        animTimersRef.current.push(tid);
      };

      let cursorMs = 0;
      let maxCombatEndMs = 0;
      let scheduledCount = 0;
      const newPendingEntries: Record<
        string,
        { char: BoardCharacter; ownerId: PlayerId; slotIndex: number }
      > = {};
      const directHitSchedule: Array<{
        impactDelayMs: number;
        expectedDamage: number;
        defenderId: PlayerId;
      }> = [];

      combatSteps.forEach((step) => {
        const atkAnchor = `${step.attackerControllerId}:board:${step.attackerSlotIndex}`;
        const atkRect = measureAnchor(atkAnchor);
        if (!atkRect) return;

        if (scheduledCount > 0) {
          cursorMs += stepDurationMs + stepGapMs;
        }
        scheduledCount += 1;

        const stepStartMs = cursorMs;
        const impactDelayMs = stepStartMs + impactOffsetMs;
        const stepEndMs = stepStartMs + stepDurationMs;
        maxCombatEndMs = Math.max(maxCombatEndMs, stepEndMs);

        if (step.isDirect) {
          directHitSchedule.push({
            impactDelayMs,
            expectedDamage: step.expectedCoreDamage,
            defenderId: step.defenderId,
          });
        }

        const isAttackingUp = step.defenderId === opponentId;
        const ax = atkRect.left + atkRect.width / 2;
        const ay = atkRect.top + atkRect.height / 2;

        const stepActors: ActiveAttackActor[] = [];
        let impactX = ax;
        let impactY = ay;

        if (step.isDirect) {
          const set0 = measureAnchor(`${step.defenderId}:set:0`);
          const set1 = measureAnchor(`${step.defenderId}:set:1`);
          const targetRects = [set0, set1].filter((r): r is RelativeRect => r !== null);
          let targetX = centerFallback.left + centerFallback.width / 2;
          let targetY = isAttackingUp ? 42 : Math.max(42, baseRect.height - 42);
          if (targetRects.length > 0) {
            const minL = Math.min(...targetRects.map((r) => r.left));
            const maxR = Math.max(...targetRects.map((r) => r.left + r.width));
            const minT = Math.min(...targetRects.map((r) => r.top));
            const maxB = Math.max(...targetRects.map((r) => r.top + r.height));
            targetX = (minL + maxR) / 2;
            // Aim at the back edge of the opponent's Action/Reaction zone (not the front/center)
            targetY = isAttackingUp ? minT : maxB;
          }
          const dx = targetX - ax;
          const dy = targetY - ay;
          const dist = Math.hypot(dx, dy);
          const ux = dist > 0 ? dx / dist : 0;
          const uy = dist > 0 ? dy / dist : isAttackingUp ? -1 : 1;
          const strikeX = dx * 0.9;
          const strikeY = dy * 0.9;
          const strikeRotateDeg = computeDirectStrikeAngleDeg(dx, dy, isAttackingUp);
          const windupRotateDeg = -Math.round(strikeRotateDeg * 0.28 * 10) / 10;
          impactX = Math.max(28, Math.min(baseRect.width - 28, ax + strikeX));
          impactY = Math.max(28, Math.min(baseRect.height - 28, ay + strikeY));

          animSeqRef.current += 1;
          stepActors.push({
            id: `atk_${animSeqRef.current}`,
            instanceId: step.attackerInstanceId,
            cardId: step.attackerCardId,
            ownerId: step.attackerOwnerId,
            rotated180: step.attackerControllerId === opponentId,
            startRect: atkRect,
            windupX: -ux * 14,
            windupY: -uy * 14,
            strikeX,
            strikeY,
            windupRotateDeg,
            strikeRotateDeg,
            defeated: step.attackerDefeated,
            delayMs: 0,
            durationMs: stepDurationMs,
            isDirect: true,
          });
          if (step.attackerDefeated) {
            defeatOverrideByAnchor.set(atkAnchor, {
              delayMs: impactDelayMs,
              fromRect: {
                left: atkRect.left + strikeX,
                top: atkRect.top + strikeY,
                width: atkRect.width,
                height: atkRect.height,
              },
            });
          }
        } else {
          const measuredBlockers = step.blockers
            .map((blk) => {
              const blkAnchor = `${blk.controllerId}:board:${blk.slotIndex}`;
              const blkRect = measureAnchor(blkAnchor);
              return blkRect ? { blk, blkAnchor, blkRect } : null;
            })
            .filter(
              (
                item
              ): item is {
                blk: (typeof step.blockers)[number];
                blkAnchor: string;
                blkRect: RelativeRect;
              } => item !== null
            );

          if (measuredBlockers.length === 0) return;
          const avgBx =
            measuredBlockers.reduce((sum, item) => sum + item.blkRect.left + item.blkRect.width / 2, 0) /
            measuredBlockers.length;
          const avgBy =
            measuredBlockers.reduce((sum, item) => sum + item.blkRect.top + item.blkRect.height / 2, 0) /
            measuredBlockers.length;
          const mx = (ax + avgBx) / 2;
          const my = (ay + avgBy) / 2;
          impactX = mx;
          impactY = my;

          const adx = mx - ax;
          const ady = my - ay;
          const adist = Math.hypot(adx, ady);
          const aux = adist > 0 ? adx / adist : 0;
          const auy = adist > 0 ? ady / adist : isAttackingUp ? -1 : 1;
          const aBackoff = Math.min(adist * 0.42, Math.max(10, atkRect.height * 0.22));
          const aStrikeX = adx - aux * aBackoff;
          const aStrikeY = ady - auy * aBackoff;
          const aStrikeRot =
            Math.round(computeDirectStrikeAngleDeg(adx, ady, isAttackingUp) * 0.65 * 10) / 10;

          animSeqRef.current += 1;
          stepActors.push({
            id: `atk_${animSeqRef.current}`,
            instanceId: step.attackerInstanceId,
            cardId: step.attackerCardId,
            ownerId: step.attackerOwnerId,
            rotated180: step.attackerControllerId === opponentId,
            startRect: atkRect,
            windupX: -aux * 12,
            windupY: -auy * 12,
            strikeX: aStrikeX,
            strikeY: aStrikeY,
            windupRotateDeg: -Math.round(aStrikeRot * 0.3 * 10) / 10,
            strikeRotateDeg: aStrikeRot,
            defeated: step.attackerDefeated,
            delayMs: 0,
            durationMs: stepDurationMs,
            isDirect: false,
          });
          if (step.attackerDefeated) {
            defeatOverrideByAnchor.set(atkAnchor, {
              delayMs: impactDelayMs,
              fromRect: {
                left: atkRect.left + aStrikeX,
                top: atkRect.top + aStrikeY,
                width: atkRect.width,
                height: atkRect.height,
              },
            });
          }

          measuredBlockers.forEach(({ blk, blkAnchor, blkRect }) => {
            const bx = blkRect.left + blkRect.width / 2;
            const by = blkRect.top + blkRect.height / 2;
            const bdx = mx - bx;
            const bdy = my - by;
            const bdist = Math.hypot(bdx, bdy);
            const bux = bdist > 0 ? bdx / bdist : 0;
            const buy = bdist > 0 ? bdy / bdist : isAttackingUp ? 1 : -1;
            const bBackoff = Math.min(bdist * 0.42, Math.max(10, blkRect.height * 0.22));
            const bStrikeX = bdx - bux * bBackoff;
            const bStrikeY = bdy - buy * bBackoff;
            const bStrikeRot =
              Math.round(computeDirectStrikeAngleDeg(bdx, bdy, !isAttackingUp) * 0.65 * 10) / 10;

            animSeqRef.current += 1;
            stepActors.push({
              id: `blk_${animSeqRef.current}`,
              instanceId: blk.instanceId,
              cardId: blk.cardId,
              ownerId: blk.ownerId,
              rotated180: blk.controllerId === opponentId,
              startRect: blkRect,
              windupX: -bux * 12,
              windupY: -buy * 12,
              strikeX: bStrikeX,
              strikeY: bStrikeY,
              windupRotateDeg: -Math.round(bStrikeRot * 0.3 * 10) / 10,
              strikeRotateDeg: bStrikeRot,
              defeated: blk.defeated,
              delayMs: 0,
              durationMs: stepDurationMs,
              isDirect: false,
            });
            if (blk.defeated) {
              defeatOverrideByAnchor.set(blkAnchor, {
                delayMs: impactDelayMs,
                fromRect: {
                  left: blkRect.left + bStrikeX,
                  top: blkRect.top + bStrikeY,
                  width: blkRect.width,
                  height: blkRect.height,
                },
              });
            }
          });
        }

        const actorInstanceIds = stepActors.map((a) => a.instanceId);
        const actorMeta: Array<{
          instanceId: string;
          ownerId: PlayerId;
          controllerId: PlayerId;
          slotIndex: number;
        }> = [
          {
            instanceId: step.attackerInstanceId,
            ownerId: step.attackerOwnerId,
            controllerId: step.attackerControllerId,
            slotIndex: step.attackerSlotIndex,
          },
          ...step.blockers.map((blk) => ({
            instanceId: blk.instanceId,
            ownerId: blk.ownerId,
            controllerId: blk.controllerId,
            slotIndex: blk.slotIndex,
          })),
        ];
        const stepPendingHoldKeys: string[] = [];
        if (stepStartMs > 0) {
          actorMeta.forEach(({ instanceId, ownerId, controllerId, slotIndex }) => {
            const stillOnBoard = gameState.players[controllerId].board.some(
              (c) => c.instanceId === instanceId
            );
            if (!stillOnBoard) {
              const prevChar = prev.players[controllerId].board.find(
                (c) => c.instanceId === instanceId
              );
              if (prevChar) {
                const holdKey = `${controllerId}:${slotIndex}`;
                pendingCombatCountsRef.current.set(
                  holdKey,
                  (pendingCombatCountsRef.current.get(holdKey) ?? 0) + 1
                );
                newPendingEntries[holdKey] = {
                  char: prevChar,
                  ownerId,
                  slotIndex,
                };
                stepPendingHoldKeys.push(holdKey);
              }
            }
          });
        }

        animSeqRef.current += 1;
        const impactId = `imp_${animSeqRef.current}`;

        const mountStep = () => {
          if (stepPendingHoldKeys.length > 0) {
            const keysToClear: string[] = [];
            stepPendingHoldKeys.forEach((holdKey) => {
              const nextCount = (pendingCombatCountsRef.current.get(holdKey) ?? 0) - 1;
              if (nextCount <= 0) {
                pendingCombatCountsRef.current.delete(holdKey);
                keysToClear.push(holdKey);
              } else {
                pendingCombatCountsRef.current.set(holdKey, nextCount);
              }
            });
            if (keysToClear.length > 0) {
              setPendingCombatChars((curr) => {
                let changed = false;
                const copy = { ...curr };
                keysToClear.forEach((k) => {
                  if (k in copy) {
                    delete copy[k];
                    changed = true;
                  }
                });
                return changed ? copy : curr;
              });
            }
          }
          addHiddenIds(actorInstanceIds);
          setAttackActors((curr) => [...curr.slice(-12), ...stepActors]);

          stepActors.forEach((actor) => {
            const removeAfter = actor.defeated
              ? Math.round(stepDurationMs * (ATTACK_IMPACT_RATIO + 0.08))
              : stepDurationMs + 30;
            scheduleTimer(() => {
              setAttackActors((curr) => curr.filter((item) => item.id !== actor.id));
              releaseHiddenIds([actor.instanceId]);
            }, removeAfter);
          });

          scheduleTimer(() => {
            playSfx(
              step.isDirect ? 'direct_hit' : 'core_battle',
              preferences.soundEffectsEnabled,
              preferences.sfxVolume
            );
            setAttackImpacts((curr) => [
              ...curr.slice(-8),
              {
                id: impactId,
                x: impactX,
                y: impactY,
                isDirect: step.isDirect,
                delayMs: 0,
                durationMs: impactSparkDurMs,
              },
            ]);
            scheduleTimer(() => {
              setAttackImpacts((curr) => curr.filter((item) => item.id !== impactId));
            }, impactSparkDurMs + 70);
          }, impactOffsetMs);
        };

        if (stepStartMs === 0) {
          mountStep();
        } else {
          scheduleTimer(mountStep, stepStartMs);
        }
      });

      if (Object.keys(newPendingEntries).length > 0) {
        setPendingCombatChars((curr) => ({ ...curr, ...newPendingEntries }));
      }

      let shakeScheduledForCombat = false;
      if (directHitSchedule.length > 0) {
        const defenderId = directHitSchedule[0].defenderId;
        const prevHp = prev.players[defenderId].coreHealth;
        const nextHp = gameState.players[defenderId].coreHealth;
        const totalLoss = prevHp - nextHp;
        let remainingLoss = totalLoss;

        if (remainingLoss > 0) {
          healthOverrideTimersRef.current.forEach((tid) => window.clearTimeout(tid));
          healthOverrideTimersRef.current = [];
          setDisplayHealthOverride((curr) => ({ ...curr, [defenderId]: prevHp }));

          // Only step on direct attacks that actually deal damage (unless none report >0, in which case fall back to all direct hits).
          const activeHits = directHitSchedule.some((h) => h.expectedDamage > 0)
            ? directHitSchedule.filter((h) => h.expectedDamage > 0)
            : directHitSchedule;

          let runningHp = prevHp;
          let cumulativeDamage = 0;
          activeHits.forEach((hit, hitIdx) => {
            const isLast = hitIdx === activeHits.length - 1;
            const dmg = isLast
              ? remainingLoss
              : Math.min(remainingLoss, Math.max(0, hit.expectedDamage));
            remainingLoss -= dmg;
            cumulativeDamage += dmg;
            runningHp -= dmg;
            const nextDisplayVal = runningHp;

            if (totalLoss > 10 && !shakeScheduledForCombat && (cumulativeDamage > 10 || isLast)) {
              shakeScheduledForCombat = true;
              triggerScreenShake(hit.impactDelayMs, 1);
            }

            const tid = window.setTimeout(() => {
              healthOverrideTimersRef.current = healthOverrideTimersRef.current.filter(
                (item) => item !== tid
              );
              if (isLast) {
                setDisplayHealthOverride((curr) => {
                  const copy = { ...curr };
                  delete copy[defenderId];
                  return copy;
                });
              } else {
                setDisplayHealthOverride((curr) => ({ ...curr, [defenderId]: nextDisplayVal }));
              }
            }, hit.impactDelayMs);
            healthOverrideTimersRef.current.push(tid);
          });
        }
      }

      if (maxStepDamageTaken > 10 && !shakeScheduledForCombat) {
        triggerScreenShake(maxCombatEndMs > 0 ? Math.min(maxCombatEndMs, impactOffsetMs) : 0, 1);
      }

      if (maxCombatEndMs > 0) {
        lastCombatEndMsRef.current = Math.max(lastCombatEndMsRef.current, Date.now() + maxCombatEndMs);
        bumpCpuCooldown(maxCombatEndMs + 220);
      }
    }

    if (effectiveSpeed === 'off') {
      if (movements.some((m) => m.kind === 'defeat')) {
        playSfx('character_defeat', preferences.soundEffectsEnabled, preferences.sfxVolume);
      }
      if (movements.some((m) => m.kind === 'remove')) {
        playSfx('remove_from_play', preferences.soundEffectsEnabled, preferences.sfxVolume);
      }
      return;
    }

    const flightDurationMs = getCardMoveDurationMs(effectiveSpeed);
    const formifyDurationMs = getFormifyDurationMs(effectiveSpeed);
    const disintegrateDurationMs = getDefeatDisintegrateMs(effectiveSpeed);
    const removeBanishDurationMs = getRemoveBanishMs(effectiveSpeed);
    const staggerStepMs = effectiveSpeed === 'fast' ? 45 : 80;

    let maxCpuFlightEndMs = 0;
    const originCounts = new Map<string, number>();
    const newFlights: ActiveCardFlight[] = [];

    movements.forEach((move, moveIdx) => {
      const defeatOverride =
        move.kind === 'defeat' ? defeatOverrideByAnchor.get(move.fromAnchor) : undefined;
      const fromRect = defeatOverride?.fromRect ?? measureAnchor(move.fromAnchor) ?? centerFallback;
      const toRect = measureAnchor(move.toAnchor) ?? centerFallback;
      const originIdx = originCounts.get(move.fromAnchor) ?? 0;
      originCounts.set(move.fromAnchor, originIdx + 1);
      animSeqRef.current += 1;
      const id = `flt_${animSeqRef.current}`;
      const baseDelay = originIdx * staggerStepMs;
      const lingerDelay = lingeredDelayByMovement.get(moveIdx) ?? 0;
      const dur =
        move.kind === 'remove'
          ? removeBanishDurationMs
          : move.kind === 'formify_in'
            ? Math.round(flightDurationMs * 0.9)
            : flightDurationMs;
      const involvesCpu =
        move.ownerId === 'player2' ||
        move.fromAnchor.startsWith('player2:') ||
        move.toAnchor.startsWith('player2:');

      if (move.kind === 'defeat' && disintegrateDurationMs > 0) {
        const startAtMs = defeatOverride ? defeatOverride.delayMs : baseDelay;
        const launchFlightAtMs = startAtMs + disintegrateDurationMs;
        if (involvesCpu) {
          maxCpuFlightEndMs = Math.max(maxCpuFlightEndMs, launchFlightAtMs + dur);
        }
        const disId = `dis_${animSeqRef.current}`;

        const mountDisintegration = () => {
          playSfx('character_defeat', preferences.soundEffectsEnabled, preferences.sfxVolume);
          setDisintegrations((curr) => [
            ...curr.slice(-8),
            {
              id: disId,
              cardId: move.cardId,
              ownerId: move.ownerId,
              rotated180: move.rotated180,
              rect: fromRect,
              durationMs: disintegrateDurationMs,
            },
          ]);
          const disCleanupId = window.setTimeout(() => {
            setDisintegrations((curr) => curr.filter((item) => item.id !== disId));
            animTimersRef.current = animTimersRef.current.filter((tid) => tid !== disCleanupId);
          }, disintegrateDurationMs + 80);
          animTimersRef.current.push(disCleanupId);
        };

        if (startAtMs <= 0) {
          mountDisintegration();
        } else {
          const disStartTid = window.setTimeout(() => {
            animTimersRef.current = animTimersRef.current.filter((tid) => tid !== disStartTid);
            mountDisintegration();
          }, startAtMs);
          animTimersRef.current.push(disStartTid);
        }

        // Only move the defeated card to the discard pile once the disintegration finishes.
        const launchTid = window.setTimeout(() => {
          animTimersRef.current = animTimersRef.current.filter((tid) => tid !== launchTid);
          setCardFlights((curr) => [
            ...curr.slice(-10),
            {
              ...move,
              id,
              fromRect,
              toRect,
              delayMs: 0,
              durationMs: dur,
            },
          ]);
          const cleanupId = window.setTimeout(() => {
            setCardFlights((curr) => curr.filter((item) => item.id !== id));
            animTimersRef.current = animTimersRef.current.filter((tid) => tid !== cleanupId);
          }, dur + 110);
          animTimersRef.current.push(cleanupId);
        }, launchFlightAtMs);
        animTimersRef.current.push(launchTid);
        return;
      }

      const delayMs = defeatOverride ? defeatOverride.delayMs : baseDelay + lingerDelay;
      if (move.kind === 'remove') {
        if (delayMs <= 0) {
          playSfx('remove_from_play', preferences.soundEffectsEnabled, preferences.sfxVolume);
        } else {
          const rmSfxTid = window.setTimeout(() => {
            animTimersRef.current = animTimersRef.current.filter((tid) => tid !== rmSfxTid);
            playSfx('remove_from_play', preferences.soundEffectsEnabled, preferences.sfxVolume);
          }, delayMs);
          animTimersRef.current.push(rmSfxTid);
        }
      }
      if (involvesCpu) {
        maxCpuFlightEndMs = Math.max(maxCpuFlightEndMs, delayMs + dur);
      }
      newFlights.push({
        ...move,
        id,
        fromRect,
        toRect,
        delayMs,
        durationMs: dur,
      });
      const cleanupId = window.setTimeout(() => {
        setCardFlights((curr) => curr.filter((item) => item.id !== id));
        animTimersRef.current = animTimersRef.current.filter((tid) => tid !== cleanupId);
      }, dur + delayMs + 110);
      animTimersRef.current.push(cleanupId);
    });

    const newBursts: ActiveFormifyBurst[] = [];
    let maxFormifyEndMs = 0;
    for (const fm of formifies) {
      const slotRect = measureAnchor(fm.slotAnchor) ?? centerFallback;
      animSeqRef.current += 1;
      const id = `fmf_${animSeqRef.current}`;
      const impactDelayMs = Math.round(flightDurationMs * 0.58);
      maxFormifyEndMs = Math.max(maxFormifyEndMs, impactDelayMs + formifyDurationMs);
      newBursts.push({
        id,
        formCardId: fm.formCardId,
        cardName: fm.cardName,
        isPlayer: fm.playerId === viewerId,
        rect: slotRect,
        delayMs: impactDelayMs,
        durationMs: formifyDurationMs,
      });
      const cleanupId = window.setTimeout(() => {
        setFormifyBursts((curr) => curr.filter((item) => item.id !== id));
        animTimersRef.current = animTimersRef.current.filter((tid) => tid !== cleanupId);
      }, formifyDurationMs + impactDelayMs + 120);
      animTimersRef.current.push(cleanupId);
    }

    if (maxFormifyEndMs > 0) {
      bumpCpuCooldown(maxFormifyEndMs + 220);
    } else if (maxCpuFlightEndMs > 0 && preferences.reduceAnimations !== 'always') {
      bumpCpuCooldown(maxCpuFlightEndMs + 180);
    }

    if (newFlights.length > 0) {
      setCardFlights((curr) => [...curr.slice(-10), ...newFlights]);
    }
    if (newBursts.length > 0) {
      setFormifyBursts((curr) => [...curr.slice(-3), ...newBursts]);
    }
  }, [
    gameState,
    viewerId,
    opponentId,
    preferences.cardMoveSpeed,
    preferences.reduceAnimations,
    preferences.showAttackAnimations,
    preferences.attackAnimationSpeed,
    preferences.soundEffectsEnabled,
    preferences.sfxVolume,
    bumpCpuCooldown,
    triggerScreenShake,
  ]);

  const spawnTargetBrackets = useCallback(
    (state: GameState, targetIds: string[]): boolean => {
      if (!preferences.showEnhancedAnimations || preferences.reduceAnimations === 'always') {
        return false;
      }
      if (!targetIds || targetIds.length === 0) return false;
      const container = battleColumnRef.current;
      if (!container) return false;
      const baseRect = container.getBoundingClientRect();
      if (baseRect.width <= 0 || baseRect.height <= 0) return false;

      const created: ActiveTargetBracket[] = [];
      const fadeMs = Math.max(0, TARGET_PULSE_MS - TARGET_LOCK_MS);
      const seen = new Set<string>();
      for (const tid of targetIds) {
        if (!tid || seen.has(tid)) continue;
        seen.add(tid);
        let anchor: string | null = null;
        for (const pid of ['player1', 'player2'] as PlayerId[]) {
          const slots = resolveSlotAssignments(state.players[pid].board, MAX_BOARD_SLOTS);
          const idx = slots.findIndex((c) => c?.instanceId === tid);
          if (idx !== -1) {
            anchor = `${pid}:board:${idx}`;
            break;
          }
        }
        if (!anchor) continue;
        const el = container.querySelector<HTMLElement>(`[data-zone-anchor="${anchor}"]`);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 && r.height <= 0) continue;
        animSeqRef.current += 1;
        const id = `brk_${animSeqRef.current}`;
        created.push({
          id,
          rect: {
            left: r.left - baseRect.left,
            top: r.top - baseRect.top,
            width: r.width,
            height: r.height,
          },
          lockMs: TARGET_LOCK_MS,
          fadeMs,
        });
        const cleanupId = window.setTimeout(() => {
          setTargetBrackets((curr) => curr.filter((item) => item.id !== id));
          animTimersRef.current = animTimersRef.current.filter((tidNum) => tidNum !== cleanupId);
        }, TARGET_LOCK_MS + fadeMs + 80);
        animTimersRef.current.push(cleanupId);
      }
      if (created.length === 0) return false;
      setTargetBrackets((curr) => [...curr.slice(-6), ...created]);
      playSfx('target', preferences.soundEffectsEnabled, preferences.sfxVolume);
      return true;
    },
    [
      preferences.showEnhancedAnimations,
      preferences.reduceAnimations,
      preferences.soundEffectsEnabled,
      preferences.sfxVolume,
    ]
  );

  // Trigger targeting lock-on brackets for opponent's newly pushed targeted stack items (online P2P & CPU response windows)
  useEffect(() => {
    if (!gameState) return;
    const stack = gameState.responseWindow?.stack;
    if (!stack || stack.length === 0) {
      lastOppStackTargetSigRef.current = '';
      return;
    }
    const top = stack[stack.length - 1];
    if (!top || top.sourcePlayerId !== opponentId || !top.targetIds || top.targetIds.length === 0) {
      return;
    }
    const sig = `${top.id}_${top.targetIds.join(',')}`;
    if (sig === lastOppStackTargetSigRef.current) return;
    lastOppStackTargetSigRef.current = sig;
    spawnTargetBrackets(gameState, top.targetIds);
  }, [gameState, opponentId, spawnTargetBrackets]);

  const spawnTargetBracketsRef = useRef(spawnTargetBrackets);
  spawnTargetBracketsRef.current = spawnTargetBrackets;
  const opponentIdRef = useRef<PlayerId>(opponentId);
  opponentIdRef.current = opponentId;
  const allowOnlinePreviewRef = useRef<boolean>(false);
  allowOnlinePreviewRef.current =
    preferences.showEnhancedAnimations && preferences.reduceAnimations !== 'always';

  const commitOnlinePacket = useCallback((packet: PeerMatchStatePacket, spawnedTargets: boolean) => {
    if (spawnedTargets && packet.actionHint?.targetIds?.length) {
      const stack = packet.state.responseWindow?.stack;
      const top = stack && stack.length > 0 ? stack[stack.length - 1] : null;
      if (
        top &&
        top.sourcePlayerId === opponentIdRef.current &&
        top.targetIds &&
        top.targetIds.length === packet.actionHint.targetIds.length &&
        top.targetIds.every((id, i) => id === packet.actionHint!.targetIds![i])
      ) {
        lastOppStackTargetSigRef.current = `${top.id}_${top.targetIds.join(',')}`;
      }
    }
    displayedOnlineStateRef.current = packet.state;
    setDisplayedOnlineState(packet.state);
  }, []);

  const drainOnlinePresentationQueue = useCallback(() => {
    if (onlinePresentationBusyRef.current) return;

    while (onlinePresentationQueueRef.current.length > 0) {
      const packet = onlinePresentationQueueRef.current.shift()!;
      const curr = displayedOnlineStateRef.current;
      const hint = packet.actionHint;
      const oppId = opponentIdRef.current;
      const allowPreview = allowOnlinePreviewRef.current;

      if (!hint || hint.actorId !== oppId || !allowPreview || !curr) {
        commitOnlinePacket(packet, false);
        continue;
      }

      const cardShowMs = 620;
      const tapLeadMs = 380;

      // 1. Online opponent Action / Reaction card: reveal face-up in A/R slot & deduct energy first,
      //    then play blue target brackets (if targeting board cards), then commit next state.
      if (
        (hint.actionType === 'PLAY_ACTION_CARD' || hint.actionType === 'ACTIVATE_REACTION') &&
        hint.cardId
      ) {
        const slotIdx = hint.slotIndex ?? 0;
        const boardTargets = hint.targetIds ?? [];
        onlinePresentationBusyRef.current = true;
        lastOppResolvedSlotRef.current = slotIdx;
        setCpuActionLockCard({
          cardId: hint.cardId,
          slotIndex: slotIdx,
          setInstanceId: hint.setInstanceId,
          energyCost: hint.energyCost ?? null,
        });
        clearOnlineTimers();
        onlineStageTapTimerRef.current = window.setTimeout(() => {
          onlineStageTapTimerRef.current = null;
          const latest = displayedOnlineStateRef.current;
          if (!latest) {
            setCpuActionLockCard(null);
            onlinePresentationBusyRef.current = false;
            commitOnlinePacket(packet, false);
            drainOnlinePresentationQueue();
            return;
          }
          const spawned =
            boardTargets.length > 0 && spawnTargetBracketsRef.current(latest, boardTargets);
          if (spawned) {
            onlineStageTimerRef.current = window.setTimeout(() => {
              onlineStageTimerRef.current = null;
              setCpuActionLockCard(null);
              commitOnlinePacket(packet, true);
              onlinePresentationBusyRef.current = false;
              drainOnlinePresentationQueue();
            }, TARGET_LOCK_MS);
          } else {
            setCpuActionLockCard(null);
            commitOnlinePacket(packet, false);
            onlinePresentationBusyRef.current = false;
            drainOnlinePresentationQueue();
          }
        }, cardShowMs);
        return;
      }

      // 2. Online opponent Character Ability: tap & snap first (when it taps), then target brackets, then commit.
      if (hint.actionType === 'ACTIVATE_ABILITY') {
        const boardTargets = hint.targetIds ?? [];
        if (hint.shouldTapFirst && hint.sourceInstanceId) {
          onlinePresentationBusyRef.current = true;
          setCpuPreviewTappedId(hint.sourceInstanceId);
          clearOnlineTimers();
          onlineStageTapTimerRef.current = window.setTimeout(() => {
            onlineStageTapTimerRef.current = null;
            const latest = displayedOnlineStateRef.current;
            if (!latest) {
              setCpuPreviewTappedId(null);
              onlinePresentationBusyRef.current = false;
              commitOnlinePacket(packet, false);
              drainOnlinePresentationQueue();
              return;
            }
            const spawned =
              boardTargets.length > 0 && spawnTargetBracketsRef.current(latest, boardTargets);
            if (spawned) {
              onlineStageTimerRef.current = window.setTimeout(() => {
                onlineStageTimerRef.current = null;
                setCpuPreviewTappedId(null);
                commitOnlinePacket(packet, true);
                onlinePresentationBusyRef.current = false;
                drainOnlinePresentationQueue();
              }, TARGET_LOCK_MS);
            } else {
              setCpuPreviewTappedId(null);
              commitOnlinePacket(packet, false);
              onlinePresentationBusyRef.current = false;
              drainOnlinePresentationQueue();
            }
          }, tapLeadMs);
          return;
        }
        if (boardTargets.length > 0) {
          const spawned = spawnTargetBracketsRef.current(curr, boardTargets);
          if (spawned) {
            onlinePresentationBusyRef.current = true;
            clearOnlineTimers();
            onlineStageTimerRef.current = window.setTimeout(() => {
              onlineStageTimerRef.current = null;
              commitOnlinePacket(packet, true);
              onlinePresentationBusyRef.current = false;
              drainOnlinePresentationQueue();
            }, TARGET_LOCK_MS);
            return;
          }
        }
      }

      // 3. Online opponent Pending Interaction selecting board targets: show target brackets before resolving.
      if (hint.actionType === 'RESOLVE_INTERACTION' && hint.targetIds?.length) {
        const spawned = spawnTargetBracketsRef.current(curr, hint.targetIds);
        if (spawned) {
          onlinePresentationBusyRef.current = true;
          clearOnlineTimers();
          onlineStageTimerRef.current = window.setTimeout(() => {
            onlineStageTimerRef.current = null;
            commitOnlinePacket(packet, true);
            onlinePresentationBusyRef.current = false;
            drainOnlinePresentationQueue();
          }, TARGET_LOCK_MS);
          return;
        }
      }

      commitOnlinePacket(packet, false);
    }
  }, [clearOnlineTimers, commitOnlinePacket]);

  // Consume peer.matchStatePacket synchronously before paint so local actions have zero delay
  // while opponent Action/Reaction, ability tap/snap, and target-bracket sequences match CPU matches.
  useLayoutEffect(() => {
    const packet = peer.matchStatePacket;
    if (!isOnlineMatch || !packet) {
      if (
        onlineLastQueuedSeqRef.current !== null ||
        displayedOnlineStateRef.current !== null ||
        onlinePresentationQueueRef.current.length > 0 ||
        onlinePresentationBusyRef.current
      ) {
        clearOnlinePresentation();
      }
      return;
    }

    if (packet.seq === onlineLastQueuedSeqRef.current) return;

    const isSeqReset =
      onlineLastQueuedSeqRef.current !== null && packet.seq < onlineLastQueuedSeqRef.current;
    const isRematchStart =
      !packet.actionHint &&
      packet.state.turnNumber <= 1 &&
      packet.state.phase === 'SETUP' &&
      Boolean(displayedOnlineStateRef.current?.winnerId);

    if (isSeqReset || isRematchStart) {
      clearOnlinePresentation();
      onlineLastQueuedSeqRef.current = packet.seq;
      commitOnlinePacket(packet, false);
      return;
    }

    onlineLastQueuedSeqRef.current = packet.seq;

    if (!displayedOnlineStateRef.current) {
      commitOnlinePacket(packet, false);
      return;
    }

    const shouldStage =
      packet.actionHint?.actorId === opponentId && allowOnlinePreviewRef.current;

    if (
      shouldStage ||
      onlinePresentationBusyRef.current ||
      onlinePresentationQueueRef.current.length > 0
    ) {
      onlinePresentationQueueRef.current.push(packet);
      drainOnlinePresentationQueue();
    } else {
      commitOnlinePacket(packet, false);
    }
  }, [
    isOnlineMatch,
    peer.matchStatePacket,
    opponentId,
    clearOnlinePresentation,
    commitOnlinePacket,
    drainOnlinePresentationQueue,
  ]);

  // Victory / Defeat electrification zap finale (after final attack) + theatrical banner before summary modal
  useEffect(() => {
    if (!gameState || !gameState.winnerId) {
      if (victoryTimerRef.current !== null) {
        window.clearTimeout(victoryTimerRef.current);
        victoryTimerRef.current = null;
      }
      if (coreZapStartTimerRef.current !== null) {
        window.clearTimeout(coreZapStartTimerRef.current);
        coreZapStartTimerRef.current = null;
      }
      if (coreZapTimerRef.current !== null) {
        window.clearTimeout(coreZapTimerRef.current);
        coreZapTimerRef.current = null;
      }
      setCoreZaps([]);
      setVictoryPending(false);
      setVictoryBanner(null);
      lastCombatEndMsRef.current = 0;
      return;
    }
    const sessionKey = `${matchSessionRef.current.id || 'match'}_${gameState.winnerId}`;
    if (lastVictorySessionRef.current === sessionKey) return;
    lastVictorySessionRef.current = sessionKey;

    if (preferences.reduceAnimations === 'always') {
      clearTransientAnimations();
      stopBattleMusic();
      playSfx(
        gameState.winnerId === viewerId ? 'victory' : 'defeat',
        preferences.soundEffectsEnabled,
        preferences.sfxVolume
      );
      setCoreZaps([]);
      setVictoryPending(false);
      setVictoryBanner(null);
      lastCombatEndMsRef.current = 0;
      return;
    }

    const mePlayer = gameState.players[viewerId];
    const oppPlayer = gameState.players[opponentId];
    const playerWon = gameState.winnerId === viewerId;
    const isForfeitResult = mePlayer.coreHealth > 0 && oppPlayer.coreHealth > 0;
    const subtitle = isForfeitResult
      ? playerWon
        ? `${oppPlayer.name} forfeited the match`
        : `You forfeited the match`
      : playerWon
        ? `You shattered ${oppPlayer.name}'s Core!`
        : `${oppPlayer.name} shattered your Core`;

    const showBannerNow = () => {
      clearTransientAnimations();
      stopBattleMusic();
      playSfx(
        playerWon ? 'victory' : 'defeat',
        preferences.soundEffectsEnabled,
        preferences.sfxVolume
      );
      setVictoryPending(false);
      setVictoryBanner({
        outcome: playerWon ? 'victory' : 'defeat',
        subtitle,
      });

      if (victoryTimerRef.current !== null) {
        window.clearTimeout(victoryTimerRef.current);
      }
      const bannerMs = preferences.cardMoveSpeed === 'fast' ? 1100 : 1600;
      victoryTimerRef.current = window.setTimeout(() => {
        victoryTimerRef.current = null;
        setVictoryBanner(null);
      }, bannerMs);
    };

    if (isForfeitResult) {
      showBannerNow();
      return;
    }

    const loserId: PlayerId = mePlayer.coreHealth <= 0 ? viewerId : opponentId;
    const remainingAttackMs = Math.max(0, lastCombatEndMsRef.current - Date.now());
    const waitForAttackMs = remainingAttackMs > 0 ? remainingAttackMs + 40 : 0;
    lastCombatEndMsRef.current = 0;

    setVictoryPending(true);

    if (coreZapStartTimerRef.current !== null) {
      window.clearTimeout(coreZapStartTimerRef.current);
    }
    if (coreZapTimerRef.current !== null) {
      window.clearTimeout(coreZapTimerRef.current);
    }

    const startCoreZap = () => {
      coreZapStartTimerRef.current = null;
      // Stop any remaining attack/flight/disintegration animations and battle music the instant the victory zap begins
      clearTransientAnimations();
      stopBattleMusic();
      const container = battleColumnRef.current;
      if (!container) {
        showBannerNow();
        return;
      }
      const baseRect = container.getBoundingClientRect();
      const zoneNodes = Array.from(
        container.querySelectorAll<HTMLElement>(`[data-zone-anchor^="${loserId}:"]`)
      ).filter((el) => {
        const anchor = el.getAttribute('data-zone-anchor') || '';
        return !anchor.endsWith(':hand');
      });

      const zoneRects: RelativeRect[] = zoneNodes
        .map((el) => {
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) return null;
          return {
            left: r.left - baseRect.left,
            top: r.top - baseRect.top,
            width: r.width,
            height: r.height,
          };
        })
        .filter((r): r is RelativeRect => r !== null);

      if (zoneRects.length === 0) {
        showBannerNow();
        return;
      }

      const minL = Math.min(...zoneRects.map((r) => r.left));
      const minT = Math.min(...zoneRects.map((r) => r.top));
      const maxR = Math.max(...zoneRects.map((r) => r.left + r.width));
      const maxB = Math.max(...zoneRects.map((r) => r.top + r.height));
      const sideRect: RelativeRect = {
        left: minL,
        top: minT,
        width: Math.max(1, maxR - minL),
        height: Math.max(1, maxB - minT),
      };

      animSeqRef.current += 1;
      const zapId = `zap_${animSeqRef.current}`;
      setCoreZaps([
        {
          id: zapId,
          isTopHalf: loserId === opponentId,
          zoneRects,
          sideRect,
          durationMs: CORE_ZAP_DURATION_MS,
        },
      ]);
      playSfx('game_end', preferences.soundEffectsEnabled, preferences.sfxVolume);

      // Punchy short screen tremor at the peak of the electric zap flash
      triggerScreenShake(Math.round(CORE_ZAP_DURATION_MS * 0.6), 0.9);

      coreZapTimerRef.current = window.setTimeout(() => {
        coreZapTimerRef.current = null;
        setCoreZaps([]);
        showBannerNow();
      }, CORE_ZAP_DURATION_MS - 40);
    };

    if (waitForAttackMs === 0) {
      startCoreZap();
    } else {
      coreZapStartTimerRef.current = window.setTimeout(startCoreZap, waitForAttackMs);
    }
  }, [
    gameState,
    viewerId,
    opponentId,
    preferences.reduceAnimations,
    preferences.cardMoveSpeed,
    preferences.soundEffectsEnabled,
    preferences.sfxVolume,
    triggerScreenShake,
    clearTransientAnimations,
  ]);

  // Clear stale drag state if hand changes or browser fires global dragend/drop
  const viewerHandCount = gameState?.players[viewerId]?.hand.length ?? 0;
  useEffect(() => {
    dragActiveRef.current = false;
    setDraggedHandCard(null);
  }, [viewerHandCount]);

  useEffect(() => {
    const clearDrag = () => {
      dragActiveRef.current = false;
      setDraggedHandCard(null);
    };
    window.addEventListener('dragend', clearDrag);
    window.addEventListener('drop', clearDrag);
    return () => {
      window.removeEventListener('dragend', clearDrag);
      window.removeEventListener('drop', clearDrag);
    };
  }, []);

  // Auto-dismiss "Battle Start!" banner after brief theatrical display
  useEffect(() => {
    if (!battleStartKey) return;
    if (lastBattleStartMusicKeyRef.current !== battleStartKey) {
      lastBattleStartMusicKeyRef.current = battleStartKey;
      playGameStartThenMusic(
        'cross_over',
        sfxPrefsRef.current.enabled,
        sfxPrefsRef.current.volume
      );
    }
    const durationMs = preferences.reduceAnimations === 'always' ? 650 : 1350;
    const t = window.setTimeout(() => {
      setBattleStartKey(null);
    }, durationMs);
    return () => window.clearTimeout(t);
  }, [battleStartKey, preferences.reduceAnimations]);

  // Brief animated toast + SFX + stat event counters + Card Info auto-update for public played cards
  useEffect(() => {
    const ev = gameState?.lastEvent;
    if (!ev || ev.id === lastSeenEventIdRef.current) return;
    lastSeenEventIdRef.current = ev.id;

    // Accumulate live match metrics for player stats
    if (ev.type === 'PLAY_CARD' && ev.playerId === viewerId) {
      matchSessionRef.current.cardsPlayed += 1;
    } else if (ev.type === 'DAMAGE_CORE' && ev.playerId === opponentId) {
      matchSessionRef.current.coreDamageDealt += ev.amount ?? 0;
    } else if (ev.type === 'DEFEAT' && ev.playerId === opponentId) {
      matchSessionRef.current.charactersDefeated += 1;
    }

    // Auto-update left Card Info panel when any public card is played (never reveals face-down Set cards or opponent hand)
    if (
      ev.type === 'PLAY_CARD' &&
      ev.cardId &&
      ev.cardId !== HIDDEN_CARD_ID &&
      getCardById(ev.cardId)
    ) {
      const actorLabel =
        ev.playerId === viewerId
          ? 'You played'
          : `${gameState?.players[ev.playerId]?.name ?? 'Opponent'} played`;
      setInspectedPanelCard({
        cardId: ev.cardId,
        ownerId: ev.playerId,
        source: actorLabel,
      });
    }

    // Optional sound effects (combat/direct hit/defeat/action-reaction use sampled SFX)
    if (ev.type === 'PLAY_CARD') {
      const playedDef = ev.cardId ? getCardById(ev.cardId) : undefined;
      if (!playedDef || !isActionOrReactionCard(playedDef)) {
        playSfx('card', preferences.soundEffectsEnabled);
      }
    }

    if (preferences.showEventBanners) {
      setEventFlash({ id: ev.id, summary: ev.summary });
      const t = window.setTimeout(() => {
        setEventFlash((prev) => (prev?.id === ev.id ? null : prev));
      }, 2100);
      return () => window.clearTimeout(t);
    }
  }, [
    gameState,
    gameState?.lastEvent,
    viewerId,
    opponentId,
    preferences.soundEffectsEnabled,
    preferences.showEventBanners,
  ]);

  // Fair reveal overlay when opponent tutors a card from their deck to their hand
  useEffect(() => {
    const reveal = gameState?.lastTutorReveal;
    if (!reveal) return;
    if (reveal.id === lastSeenTutorRevealIdRef.current) return;
    lastSeenTutorRevealIdRef.current = reveal.id;

    if (reveal.playerId === viewerId) return;
    if (!reveal.cardIds.length) return;

    const actorName = gameState?.players[reveal.playerId]?.name ?? 'Opponent';
    const sourceCardName = reveal.sourceCardId
      ? getCardById(reveal.sourceCardId)?.name
      : undefined;
    const firstCardId = reveal.cardIds[0];

    if (firstCardId && firstCardId !== HIDDEN_CARD_ID && getCardById(firstCardId)) {
      setInspectedPanelCard({
        cardId: firstCardId,
        ownerId: reveal.playerId,
        source: `${actorName} searched from deck`,
      });
    }

    setTutorRevealBanner({
      id: reveal.id,
      playerId: reveal.playerId,
      playerName: actorName,
      cardIds: reveal.cardIds,
      sourceCardName,
    });

    if (tutorRevealTimerRef.current !== null) {
      window.clearTimeout(tutorRevealTimerRef.current);
    }
    const baseMs = preferences.tutorRevealDurationMs;
    const durationMs = reveal.cardIds.length > 1 ? baseMs + 500 : baseMs;
    tutorRevealTimerRef.current = window.setTimeout(() => {
      tutorRevealTimerRef.current = null;
      setTutorRevealBanner((curr) => (curr?.id === reveal.id ? null : curr));
    }, durationMs);
  }, [
    gameState,
    gameState?.lastTutorReveal,
    viewerId,
    preferences.soundEffectsEnabled,
    preferences.tutorRevealDurationMs,
  ]);

  // Cleanup tutor reveal timer on unmount
  useEffect(() => {
    return () => {
      if (tutorRevealTimerRef.current !== null) {
        window.clearTimeout(tutorRevealTimerRef.current);
        tutorRevealTimerRef.current = null;
      }
    };
  }, []);

  // Also auto-update Card Info panel on face-up resolving cards (e.g. activated Reactions / replayed Actions)
  useEffect(() => {
    const resolving = gameState?.activeResolvingCard;
    if (!resolving || !resolving.cardId || resolving.cardId === HIDDEN_CARD_ID) {
      lastResolvingCardRef.current = null;
      return;
    }
    const sig = `${resolving.playerId}_${resolving.cardId}_${resolving.slotIndex ?? ''}`;
    if (sig === lastResolvingCardRef.current) return;
    lastResolvingCardRef.current = sig;
    if (!getCardById(resolving.cardId)) return;
    const actorLabel =
      resolving.playerId === viewerId
        ? 'You played'
        : `${gameState?.players[resolving.playerId]?.name ?? 'Opponent'} played`;
    setInspectedPanelCard({
      cardId: resolving.cardId,
      ownerId: resolving.playerId,
      source: actorLabel,
    });
  }, [gameState, gameState?.activeResolvingCard, viewerId]);

  // Play action_reaction SFX the moment an Action/Reaction card hits the field face-up
  // (during local target/modal selection, resolving lock, or CPU preview), and suppress the
  // duplicate trigger when PLAY_ACTION_CARD / ACTIVATE_REACTION commits afterward.
  const activeFieldPreviewKey = (() => {
    if (!gameState) return null;
    if (targeting?.source?.kind === 'play') {
      const def = getCardById(targeting.source.cardId);
      if (def && isActionOrReactionCard(def)) {
        return `${viewerId}:${def.id}`;
      }
    }
    if (
      cardModalRequest &&
      !('instanceId' in cardModalRequest) &&
      'card' in cardModalRequest &&
      isActionOrReactionCard(cardModalRequest.card)
    ) {
      return `${viewerId}:${cardModalRequest.card.id}`;
    }
    if (resolvingLockCard) {
      const def = getCardById(resolvingLockCard.cardId);
      if (def && isActionOrReactionCard(def)) {
        return `${viewerId}:${def.id}`;
      }
    }
    if (cpuActionLockCard) {
      const def = getCardById(cpuActionLockCard.cardId);
      if (def && isActionOrReactionCard(def)) {
        return `${opponentId}:${def.id}`;
      }
    }
    return null;
  })();

  useEffect(() => {
    if (previewSfxClearTimerRef.current !== null) {
      window.clearTimeout(previewSfxClearTimerRef.current);
      previewSfxClearTimerRef.current = null;
    }
    if (activeFieldPreviewKey) {
      if (!lastPreviewSfxKeysRef.current.has(activeFieldPreviewKey)) {
        lastPreviewSfxKeysRef.current.add(activeFieldPreviewKey);
        playSfx('action_reaction', preferences.soundEffectsEnabled, preferences.sfxVolume);
      }
    } else if (lastPreviewSfxKeysRef.current.size > 0) {
      previewSfxClearTimerRef.current = window.setTimeout(() => {
        previewSfxClearTimerRef.current = null;
        lastPreviewSfxKeysRef.current.clear();
      }, 220);
    }
  }, [activeFieldPreviewKey, preferences.soundEffectsEnabled, preferences.sfxVolume]);

  // Also auto-update Card Info panel when a new face-up character enters play or transforms into a Form
  useEffect(() => {
    if (!gameState) {
      seenBoardCardsRef.current = new Map();
      boardSnapshotInitializedRef.current = false;
      return;
    }

    const prevMap = seenBoardCardsRef.current;
    const nextMap = new Map<string, CardId>();
    const publicBoardChars = [
      ...gameState.players[viewerId].board,
      ...gameState.players[opponentId].board,
    ];
    let newlyVisible: { cardId: CardId; ownerId: PlayerId; instanceId: string } | null = null;

    for (const ch of publicBoardChars) {
      nextMap.set(ch.instanceId, ch.cardId);
      if (boardSnapshotInitializedRef.current) {
        const prevCardId = prevMap.get(ch.instanceId);
        if (prevCardId !== ch.cardId && ch.cardId !== HIDDEN_CARD_ID && getCardById(ch.cardId)) {
          newlyVisible = { cardId: ch.cardId, ownerId: ch.ownerId, instanceId: ch.instanceId };
        }
      }
    }

    seenBoardCardsRef.current = nextMap;
    if (!boardSnapshotInitializedRef.current) {
      boardSnapshotInitializedRef.current = true;
      return;
    }

    if (newlyVisible) {
      const actorLabel =
        newlyVisible.ownerId === viewerId
          ? 'You played'
          : `${gameState.players[newlyVisible.ownerId]?.name ?? 'Opponent'} played`;
      setInspectedPanelCard({
        cardId: newlyVisible.cardId,
        ownerId: newlyVisible.ownerId,
        instanceId: newlyVisible.instanceId,
        source: actorLabel,
      });
    }
  }, [gameState, viewerId, opponentId]);

  // Turn transition sound effect
  useEffect(() => {
    if (!gameState || gameState.winnerId) return;
    const key = `${gameState.turnNumber}_${gameState.activePlayerId}`;
    if (lastTurnSfxRef.current && lastTurnSfxRef.current !== key && gameState.activePlayerId === viewerId) {
      playSfx('turn', preferences.soundEffectsEnabled);
    }
    lastTurnSfxRef.current = key;
  }, [gameState?.turnNumber, gameState?.activePlayerId, gameState?.winnerId, viewerId, preferences.soundEffectsEnabled]);

  // Record finished match into local Stats once per match (skipped for tutorial runs)
  useEffect(() => {
    if (isTutorialMatch) return;
    if (!gameState || !gameState.winnerId) return;
    if (matchSessionRef.current.recorded) return;

    matchSessionRef.current.recorded = true;
    const didWin = gameState.winnerId === viewerId;

    const mePlayer = gameState.players[viewerId];
    const oppPlayer = gameState.players[opponentId];
    const durationSeconds = Math.max(
      1,
      Math.round((Date.now() - (matchSessionRef.current.startedAt || Date.now())) / 1000)
    );

    const playerDeckId = isOnlineMatch
      ? peer.localDeckInfo?.id ?? `leader_${mePlayer.leaderId}`
      : cpuMatchConfig?.playerDeck.id ?? `leader_${mePlayer.leaderId}`;
    const playerDeckName = isOnlineMatch
      ? peer.localDeckInfo?.name ?? 'Online Deck'
      : cpuMatchConfig?.playerDeck.name ?? 'Custom Deck';
    const oppDeckName = isOnlineMatch
      ? peer.opponentInfo?.deckName ?? 'Opponent Deck'
      : cpuMatchConfig?.cpuDeck.name ?? 'CPU Deck';

    const matchId = matchSessionRef.current.id || `match_${Date.now()}`;
    matchSessionRef.current.id = matchId;

    const isCustomGame = Boolean(gameState.customRules);
    const startHealthForStats = gameState.customRules?.startingCoreHealth ?? STARTING_CORE_HEALTH;

    if (
      !isCustomGame &&
      (isOnlineMatch || (!preferences.excludeCpuFromStats && !cpuMatchConfig?.testMode))
    ) {
      onRecordMatchResult({
        id: matchId,
        mode: isOnlineMatch ? 'online' : 'cpu',
        result: didWin ? 'win' : 'loss',
        turns: gameState.turnNumber,
        durationSeconds,
        playerDeckId,
        playerDeckName,
        playerLeaderId: mePlayer.leaderId ?? null,
        opponentName: oppPlayer.name,
        opponentDeckName: oppDeckName,
        opponentLeaderId: oppPlayer.leaderId ?? null,
        playerFinalHealth: mePlayer.coreHealth,
        opponentFinalHealth: oppPlayer.coreHealth,
        cardsPlayed: matchSessionRef.current.cardsPlayed,
        coreDamageDealt: Math.max(
          matchSessionRef.current.coreDamageDealt,
          Math.max(0, startHealthForStats - oppPlayer.coreHealth)
        ),
        charactersDefeated: matchSessionRef.current.charactersDefeated,
      });
    }

    const p1 = gameState.players.player1;
    const p2 = gameState.players.player2;
    const winnerPlayer = gameState.players[gameState.winnerId];
    const loserPlayer = gameState.players[getOpponentId(gameState.winnerId)];
    if (!isCustomGame && isOnlineMatch && peer.role === 'host') {
      const p1LeaderName =
        (p1.leaderId ? getCardById(p1.leaderId)?.name : undefined) ?? 'Unknown';
      const p2LeaderName =
        (p2.leaderId ? getCardById(p2.leaderId)?.name : undefined) ?? 'Unknown';
      discordSnapshotRef.current = {
        matchId,
        winnerName: winnerPlayer.name,
        loserName: loserPlayer.name,
        playerOneName: p1.name,
        playerOneLeader: p1LeaderName,
        playerTwoName: p2.name,
        playerTwoLeader: p2LeaderName,
        durationSeconds,
        turns: gameState.turnNumber,
      };
      setDiscordPostState({ matchId, status: 'idle', error: null });
    }

    if (!isOnlineMatch && cpuReplayRef.current && !cpuReplayRef.current.finalized) {
      cpuReplayRef.current.finalized = true;
      const replay = buildReplayFromSession({
        id: matchId,
        mode: 'cpu',
        viewerPerspective: 'player1',
        setup: cpuReplayRef.current.setup,
        actions: [...cpuReplayRef.current.actions],
        finalState: gameState,
        durationSeconds,
      });
      setCpuCompletedReplay(replay);
      if (!cpuMatchConfig?.testMode && !savedReplayIdsRef.current.has(replay.id)) {
        savedReplayIdsRef.current.add(replay.id);
        onSaveReplay(replay);
      }
    }
  }, [
    isTutorialMatch,
    gameState,
    viewerId,
    opponentId,
    isOnlineMatch,
    peer.role,
    peer.localDeckInfo,
    peer.opponentInfo,
    cpuMatchConfig,
    onRecordMatchResult,
    onSaveReplay,
    preferences.soundEffectsEnabled,
    preferences.excludeCpuFromStats,
  ]);

  const sendMatchResultToDiscord = useCallback(async () => {
    if (!isOnlineMatch || peer.role !== 'host' || gameState?.customRules) return;
    const snapshot = discordSnapshotRef.current;
    if (!snapshot) return;
    setDiscordPostState((prev) => {
      if (
        prev.matchId === snapshot.matchId &&
        (prev.status === 'sending' || prev.status === 'sent')
      ) {
        return prev;
      }
      return { matchId: snapshot.matchId, status: 'sending', error: null };
    });

    const outcome = await postMatchResultToDiscord(snapshot);
    setDiscordPostState((prev) => {
      if (discordSnapshotRef.current?.matchId !== snapshot.matchId) {
        return prev;
      }
      if (outcome.ok) {
        return { matchId: snapshot.matchId, status: 'sent', error: null };
      }
      return {
        matchId: snapshot.matchId,
        status: 'error',
        error: outcome.error || 'Could not post match result to Discord.',
      };
    });
  }, [isOnlineMatch, peer.role, gameState?.customRules]);

  useEffect(() => {
    if (
      !isOnlineMatch ||
      peer.role !== 'host' ||
      Boolean(gameState?.customRules) ||
      !preferences.autoSendMatchResultToDiscord ||
      !gameState?.winnerId
    ) {
      return;
    }
    const snapshot = discordSnapshotRef.current;
    if (!snapshot) return;
    if (discordAutoSentMatchIdRef.current === snapshot.matchId) return;
    discordAutoSentMatchIdRef.current = snapshot.matchId;
    void sendMatchResultToDiscord();
  }, [
    isOnlineMatch,
    peer.role,
    gameState?.customRules,
    preferences.autoSendMatchResultToDiscord,
    gameState?.winnerId,
    discordPostState.matchId,
    sendMatchResultToDiscord,
  ]);

  // Persist completed online match replay once received/built (align ID with MatchHistoryEntry if available)
  useEffect(() => {
    if (!isOnlineMatch || !peer.completedReplay) return;
    const linkedId = matchSessionRef.current.id || peer.completedReplay.id;
    const replayToSave: CoreForgeReplay =
      peer.completedReplay.id === linkedId
        ? peer.completedReplay
        : { ...peer.completedReplay, id: linkedId };
    if (savedReplayIdsRef.current.has(replayToSave.id)) return;
    savedReplayIdsRef.current.add(replayToSave.id);
    onSaveReplay(replayToSave);
  }, [isOnlineMatch, peer.completedReplay, onSaveReplay]);

  const handleHoverCard = useCallback(
    (cardId: CardId | null, ownerId?: PlayerId, instanceId?: string) => {
      const safeId = cardId && cardId !== HIDDEN_CARD_ID ? cardId : null;
      setHoveredCard(safeId ? { cardId: safeId, ownerId } : null);
      if (safeId && getCardById(safeId)) {
        setInspectedPanelCard({ cardId: safeId, ownerId, instanceId, source: 'Hovered' });
      }
    },
    []
  );

  const handleStartPeek = useCallback(
    (
      cardId: CardId,
      ownerId: PlayerId | undefined,
      placement: 'top' | 'bottom',
      instanceId?: string
    ) => {
      if (cardId === HIDDEN_CARD_ID || !getCardById(cardId)) return;
      peekActiveRef.current = true;
      setInspectedPanelCard({ cardId, ownerId, instanceId, source: 'Peeked' });
      setPeekCardState({ cardId, ownerId, instanceId, placement });
    },
    []
  );

  const handleEndPeek = useCallback(() => {
    peekActiveRef.current = false;
    setPeekCardState(null);
  }, []);

  const clearTouchDragListeners = useCallback(() => {
    if (touchDragCleanupRef.current) {
      touchDragCleanupRef.current();
      touchDragCleanupRef.current = null;
    }
  }, []);

  const findValidTouchDropSlot = useCallback(
    (x: number, y: number, cardId: CardId): { kind: 'board' | 'set'; idx: number } | null => {
      const ctx = touchDragContextRef.current;
      const container = rootContainerRef.current;
      if (!ctx || !container) return null;

      const wantBoard = ctx.isCoreCharCard(cardId);
      const wantSet = ctx.isActionOrReactionCard(cardId);
      if (!wantBoard && !wantSet) return null;

      const slotCount = wantBoard ? MAX_BOARD_SLOTS : MAX_SET_SLOTS;
      const kind: 'board' | 'set' = wantBoard ? 'board' : 'set';
      const slots = wantBoard ? ctx.meBoardSlots : ctx.meSetSlots;

      // First try exact hit-testing via elementsFromPoint
      const els = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [];
      for (const el of els) {
        const anchorEl = (el as HTMLElement).closest?.('[data-zone-anchor]') as HTMLElement | null;
        const anchor = anchorEl?.getAttribute('data-zone-anchor');
        if (!anchor) continue;
        const prefix = `${ctx.viewerId}:${kind}:`;
        if (anchor.startsWith(prefix)) {
          const idx = Number(anchor.slice(prefix.length));
          if (Number.isInteger(idx) && idx >= 0 && idx < slotCount && !slots[idx]) {
            return { kind, idx };
          }
        }
      }

      // Fallback: bounding-box hit-testing with a small touch forgiveness margin
      const pad = 12;
      for (let idx = 0; idx < slotCount; idx += 1) {
        if (slots[idx]) continue;
        const el = container.querySelector<HTMLElement>(
          `[data-zone-anchor="${ctx.viewerId}:${kind}:${idx}"]`
        );
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (
          x >= rect.left - pad &&
          x <= rect.right + pad &&
          y >= rect.top - pad &&
          y <= rect.bottom + pad
        ) {
          return { kind, idx };
        }
      }
      return null;
    },
    []
  );

  const handleTouchHandPointerDown = useCallback(
    (e: React.PointerEvent, cardId: CardId, handIndex: number) => {
      if (e.pointerType !== 'touch') return;
      clearTouchDragListeners();
      pendingTouchDragRef.current = {
        cardId,
        handIndex,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
      };

      const scheduleClickUnsuppress = () => {
        if (suppressClickTimerRef.current !== null) {
          window.clearTimeout(suppressClickTimerRef.current);
        }
        suppressClickTimerRef.current = window.setTimeout(() => {
          suppressClickTimerRef.current = null;
          suppressHandClickRef.current = false;
        }, 160);
      };

      const onMove = (ev: PointerEvent) => {
        const pending = pendingTouchDragRef.current;
        if (!pending || ev.pointerId !== pending.pointerId) return;
        if (!pending.active) {
          if (peekActiveRef.current) return;
          const dist = Math.hypot(ev.clientX - pending.startX, ev.clientY - pending.startY);
          if (dist < 12) return;
          pending.active = true;
          suppressHandClickRef.current = true;
          dragActiveRef.current = true;
          setSelectedHandIdx(null);
          setHandPlaceIntent('DEFAULT');
          setLandscapeHandOpen(false);
          setDraggedHandCard({ cardId: pending.cardId, handIndex: pending.handIndex });
        }
        if (ev.cancelable) ev.preventDefault();
        const hoverSlot = findValidTouchDropSlot(ev.clientX, ev.clientY, pending.cardId);
        setTouchDragState({
          cardId: pending.cardId,
          handIndex: pending.handIndex,
          x: ev.clientX,
          y: ev.clientY,
          hoverSlot,
        });
      };

      const finish = (ev: PointerEvent, isCancel: boolean) => {
        const pending = pendingTouchDragRef.current;
        if (!pending || ev.pointerId !== pending.pointerId) return;
        clearTouchDragListeners();
        pendingTouchDragRef.current = null;
        if (!pending.active) return;

        const dropSlot = isCancel
          ? null
          : findValidTouchDropSlot(ev.clientX, ev.clientY, pending.cardId);
        dragActiveRef.current = false;
        setDraggedHandCard(null);
        setTouchDragState(null);
        scheduleClickUnsuppress();

        if (dropSlot) {
          const ctx = touchDragContextRef.current;
          if (dropSlot.kind === 'board') {
            ctx?.placeCharacterIntoSlot(dropSlot.idx, pending.cardId);
          } else {
            ctx?.placeIntoSetSlot(dropSlot.idx, pending.cardId);
          }
        }
      };

      const onUp = (ev: PointerEvent) => finish(ev, false);
      const onCancel = (ev: PointerEvent) => finish(ev, true);

      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onUp, { capture: true });
      window.addEventListener('pointercancel', onCancel, { capture: true });
      touchDragCleanupRef.current = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp, { capture: true });
        window.removeEventListener('pointercancel', onCancel, { capture: true });
      };
    },
    [clearTouchDragListeners, findValidTouchDropSlot]
  );

  const shouldSuppressHandClick = useCallback(() => {
    if (suppressHandClickRef.current) {
      suppressHandClickRef.current = false;
      if (suppressClickTimerRef.current !== null) {
        window.clearTimeout(suppressClickTimerRef.current);
        suppressClickTimerRef.current = null;
      }
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    if (!gameState || zoomedCardState) {
      peekActiveRef.current = false;
      setPeekCardState(null);
    }
    if (!gameState) {
      clearTouchDragListeners();
      pendingTouchDragRef.current = null;
      setTouchDragState(null);
    }
  }, [gameState, zoomedCardState, clearTouchDragListeners]);

  useEffect(() => {
    return () => {
      clearTouchDragListeners();
      if (suppressClickTimerRef.current !== null) {
        window.clearTimeout(suppressClickTimerRef.current);
        suppressClickTimerRef.current = null;
      }
    };
  }, [clearTouchDragListeners]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key.toLowerCase() === 'q') {
        if (zoomedCardState) {
          e.preventDefault();
          setZoomedCardState(null);
        } else if (hoveredCard) {
          e.preventDefault();
          setZoomedCardState(hoveredCard);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hoveredCard, zoomedCardState]);

  const commitCpuAction = useCallback(
    (action: GameAction) => {
      const curr = cpuGameStateRef.current;
      if (!curr) return;
      const next = applyAction(curr, action);
      if (next === curr) return;
      cpuGameStateRef.current = next;
      if (cpuReplayRef.current) {
        cpuReplayRef.current.actions.push({
          action,
          elapsedMs: Math.max(0, Date.now() - cpuReplayRef.current.startedAt),
        });
      }
      // Give CPU animations breathing room before its next move without ever shrinking an existing cooldown.
      if (action.playerId === 'player2' && preferences.reduceAnimations !== 'always') {
        const sp = isTutorialMatchRef.current ? 'relaxed' : preferences.cpuSpeed;
        const moveMs =
          preferences.cardMoveSpeed === 'off'
            ? 0
            : getCardMoveDurationMs(preferences.cardMoveSpeed);
        if (action.type === 'PLAY_ACTION_CARD' || action.type === 'ACTIVATE_REACTION') {
          bumpCpuCooldown(moveMs + AR_DISCARD_LINGER_MS + (sp === 'fast' ? 280 : sp === 'relaxed' ? 760 : 500));
        } else if (action.type === 'PLAY_CORE_CHARACTER') {
          bumpCpuCooldown(moveMs + (sp === 'fast' ? 260 : sp === 'relaxed' ? 720 : 440));
        } else if (action.type === 'SET_CARD') {
          bumpCpuCooldown(moveMs + (sp === 'fast' ? 220 : sp === 'relaxed' ? 620 : 380));
        } else if (action.type === 'ACTIVATE_ABILITY') {
          bumpCpuCooldown(sp === 'fast' ? 520 : sp === 'relaxed' ? 1150 : 800);
        } else if (action.type === 'RESOLVE_INTERACTION') {
          bumpCpuCooldown(sp === 'fast' ? 420 : sp === 'relaxed' ? 980 : 680);
        } else if (action.type === 'DECLARE_ATTACKER') {
          bumpCpuCooldown(sp === 'fast' ? 380 : sp === 'relaxed' ? 880 : 580);
        } else if (action.type === 'DECLARE_BLOCKER') {
          bumpCpuCooldown(sp === 'fast' ? 340 : sp === 'relaxed' ? 780 : 500);
        }
      }
      setCpuGameState(next);
      if (isTutorialMatchRef.current && action.playerId === 'player1') {
        const nextSession = advanceTutorialAfterPlayerAction(
          tutorialSessionRef.current,
          curr,
          action,
          next
        );
        if (nextSession !== tutorialSessionRef.current) {
          tutorialSessionRef.current = nextSession;
          setTutorialSession(nextSession);
        }
      }
    },
    [
      preferences.cardMoveSpeed,
      preferences.reduceAnimations,
      preferences.cpuSpeed,
      bumpCpuCooldown,
    ]
  );

  const applyAndRecordCpuAction = useCallback(
    (action: GameAction) => {
      const curr = cpuGameStateRef.current;
      if (!curr) return;
      const allowPreview =
        action.playerId === 'player2' &&
        preferences.showEnhancedAnimations &&
        preferences.reduceAnimations !== 'always';

      if (allowPreview) {
        const sp = isTutorialMatchRef.current ? 'relaxed' : preferences.cpuSpeed;
        const cardShowMs = sp === 'fast' ? 360 : sp === 'relaxed' ? 920 : 620;
        const tapLeadMs = sp === 'fast' ? 260 : sp === 'relaxed' ? 520 : 380;
        const oppState = curr.players.player2;
        const isBoardTarget = (tid: string) =>
          curr.players.player1.board.some((c) => c.instanceId === tid) ||
          curr.players.player2.board.some((c) => c.instanceId === tid);

        // 1. CPU Action / Reaction card: reveal face-up in A/R slot & deduct energy first,
        //    then play target outline pulse (if targeting board cards), then resolve.
        if (action.type === 'PLAY_ACTION_CARD' || action.type === 'ACTIVATE_REACTION') {
          if (cpuActionBusyRef.current) return;
          let lockPayload: {
            cardId: CardId;
            slotIndex: number;
            setInstanceId?: string;
            energyCost: number | null;
          } | null = null;
          if (action.type === 'PLAY_ACTION_CARD') {
            const def = getCardById(action.cardId);
            const setCard = action.setInstanceId
              ? oppState.setRow.find((s) => s.instanceId === action.setInstanceId)
              : undefined;
            const slotIdx =
              setCard?.slotIndex ??
              pickFreeSlotIndex(oppState.setRow, MAX_SET_SLOTS, action.slotIndex);
            const cost = def
              ? getActionCardCost(curr, 'player2', def, action.targetIds, action.chosenCost)
              : null;
            lockPayload = {
              cardId: action.cardId,
              slotIndex: slotIdx,
              setInstanceId: action.setInstanceId,
              energyCost: cost,
            };
          } else {
            const setCard = oppState.setRow.find((s) => s.instanceId === action.instanceId);
            if (setCard) {
              const def = getCardById(setCard.cardId);
              lockPayload = {
                cardId: setCard.cardId,
                slotIndex: setCard.slotIndex ?? pickFreeSlotIndex(oppState.setRow, MAX_SET_SLOTS),
                setInstanceId: setCard.instanceId,
                energyCost: def?.cost ?? 0,
              };
            }
          }

          if (lockPayload) {
            const boardTargets = (action.targetIds ?? []).filter(isBoardTarget);
            cpuActionBusyRef.current = true;
            setCpuActionLockCard(lockPayload);
            if (cpuTapTimerRef.current !== null) {
              window.clearTimeout(cpuTapTimerRef.current);
            }
            if (cpuActionTimerRef.current !== null) {
              window.clearTimeout(cpuActionTimerRef.current);
            }
            // Step 1: Card sits face-up in A/R zone with energy deducted so player can read it.
            cpuTapTimerRef.current = window.setTimeout(() => {
              cpuTapTimerRef.current = null;
              const latest = cpuGameStateRef.current;
              if (!latest) {
                cpuActionBusyRef.current = false;
                setCpuActionLockCard(null);
                return;
              }
              const spawned =
                boardTargets.length > 0 && spawnTargetBrackets(latest, boardTargets);
              if (spawned) {
                // Step 2: Blue target outline pulse plays before resolution.
                cpuActionTimerRef.current = window.setTimeout(() => {
                  cpuActionTimerRef.current = null;
                  cpuActionBusyRef.current = false;
                  setCpuActionLockCard(null);
                  commitCpuAction(action);
                }, TARGET_LOCK_MS);
              } else {
                cpuActionBusyRef.current = false;
                setCpuActionLockCard(null);
                commitCpuAction(action);
              }
            }, cardShowMs);
            return;
          }
        }

        // 2. CPU Character Ability: tap first (only if the ability actually taps it), then target outline pulse (if targeting board), then resolve.
        if (action.type === 'ACTIVATE_ABILITY') {
          if (cpuActionBusyRef.current) return;
          const srcChar = oppState.board.find((c) => c.instanceId === action.instanceId);
          const abilityEff = srcChar
            ? getActiveEffects(curr, srcChar).find((e) => e.id === action.abilityId)
            : undefined;
          const nextPreview =
            srcChar && !srcChar.tapped && abilityEff?.trigger !== 'TAP'
              ? applyAction(curr, action)
              : null;
          const nextSrc = nextPreview?.players.player2.board.find(
            (c) => c.instanceId === action.instanceId
          );
          const shouldTapFirst = Boolean(
            srcChar &&
              !srcChar.tapped &&
              (abilityEff?.trigger === 'TAP' || nextSrc?.tapped)
          );
          const boardTargets = (action.targetIds ?? []).filter(isBoardTarget);
          if (shouldTapFirst || boardTargets.length > 0) {
            cpuActionBusyRef.current = true;
            if (cpuTapTimerRef.current !== null) {
              window.clearTimeout(cpuTapTimerRef.current);
            }
            if (cpuActionTimerRef.current !== null) {
              window.clearTimeout(cpuActionTimerRef.current);
            }
            if (shouldTapFirst) {
              setCpuPreviewTappedId(action.instanceId);
              cpuTapTimerRef.current = window.setTimeout(() => {
                cpuTapTimerRef.current = null;
                const latest = cpuGameStateRef.current;
                if (!latest) {
                  cpuActionBusyRef.current = false;
                  setCpuPreviewTappedId(null);
                  return;
                }
                const spawned =
                  boardTargets.length > 0 && spawnTargetBrackets(latest, boardTargets);
                if (spawned) {
                  cpuActionTimerRef.current = window.setTimeout(() => {
                    cpuActionTimerRef.current = null;
                    cpuActionBusyRef.current = false;
                    setCpuPreviewTappedId(null);
                    commitCpuAction(action);
                  }, TARGET_LOCK_MS);
                } else {
                  cpuActionBusyRef.current = false;
                  setCpuPreviewTappedId(null);
                  commitCpuAction(action);
                }
              }, tapLeadMs);
              return;
            }
            const spawned = spawnTargetBrackets(curr, boardTargets);
            if (spawned) {
              cpuActionTimerRef.current = window.setTimeout(() => {
                cpuActionTimerRef.current = null;
                cpuActionBusyRef.current = false;
                commitCpuAction(action);
              }, TARGET_LOCK_MS);
              return;
            }
            cpuActionBusyRef.current = false;
          }
        }

        // 3. CPU Pending Interaction selecting board targets: show target outline pulse before resolving.
        if (action.type === 'RESOLVE_INTERACTION') {
          const pickedIds = (action.selectedIds ?? []).filter(isBoardTarget);
          if (pickedIds.length > 0) {
            if (cpuActionBusyRef.current) return;
            const spawned = spawnTargetBrackets(curr, pickedIds);
            if (spawned) {
              cpuActionBusyRef.current = true;
              if (cpuActionTimerRef.current !== null) {
                window.clearTimeout(cpuActionTimerRef.current);
              }
              cpuActionTimerRef.current = window.setTimeout(() => {
                cpuActionTimerRef.current = null;
                cpuActionBusyRef.current = false;
                commitCpuAction(action);
              }, TARGET_LOCK_MS);
              return;
            }
          }
        }
      }

      commitCpuAction(action);
    },
    [
      commitCpuAction,
      preferences.showEnhancedAnimations,
      preferences.reduceAnimations,
      preferences.cpuSpeed,
      spawnTargetBrackets,
    ]
  );

  const pickRandomDeck = (pool: Deck[]): Deck =>
    pool[Math.floor(Math.random() * pool.length)];

  const startCpuMatch = (
    playerDeck: Deck,
    cpuDeck: Deck,
    firstChoice: 'player1' | 'player2' | 'random',
    turnTimerSeconds: number | null,
    difficulty: CpuDifficulty = preferences.defaultCpuDifficulty,
    testMode: boolean = false,
    randomPools?: RandomDeckPools,
    customRules?: CustomMatchRules
  ) => {
    const resolvedPlayerDeck =
      randomPools?.playerDeckPool && randomPools.playerDeckPool.length > 0
        ? pickRandomDeck(randomPools.playerDeckPool)
        : playerDeck;
    const resolvedCpuDeck =
      randomPools?.cpuDeckPool && randomPools.cpuDeckPool.length > 0
        ? pickRandomDeck(randomPools.cpuDeckPool)
        : cpuDeck;
    const startingPlayerId: PlayerId =
      firstChoice === 'random' ? (Math.random() < 0.5 ? 'player1' : 'player2') : firstChoice;
    const seed = Date.now() & 0x7fffffff;
    if (difficulty !== preferences.defaultCpuDifficulty) {
      onUpdatePreferences({ defaultCpuDifficulty: difficulty });
    }
    matchSessionRef.current = {
      id: `match_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      startedAt: Date.now(),
      cardsPlayed: 0,
      coreDamageDealt: 0,
      charactersDefeated: 0,
      recorded: false,
    };
    const cleanSetup: ReplayMatchSetup = {
      player1Deck: resolvedPlayerDeck,
      player2Deck: resolvedCpuDeck,
      player1Name: preferences.playerName.trim() || 'You',
      player2Name: `CPU (${CPU_DIFFICULTY_LABELS[difficulty]})`,
      startingPlayerId,
      seed,
      turnTimerSeconds,
      ...(customRules ? { customRules } : {}),
      playerCosmetics: {
        player1: localCosmetics,
        player2: EMPTY_CARD_COSMETICS,
      },
    };
    cpuReplayRef.current = {
      setup: cleanSetup,
      startedAt: Date.now(),
      actions: [],
      finalized: false,
    };
    setCpuCompletedReplay(null);
    setCpuMatchConfig({
      playerDeck: resolvedPlayerDeck,
      cpuDeck: resolvedCpuDeck,
      playerDeckPool: randomPools?.playerDeckPool,
      cpuDeckPool: randomPools?.cpuDeckPool,
      startingPlayerId,
      turnTimerSeconds,
      difficulty,
      testMode,
      customRules,
    });
    setCpuRemainingSeconds(turnTimerSeconds);
    const initial = createGameState(cleanSetup.player1Deck, cleanSetup.player2Deck, {
      player1Name: cleanSetup.player1Name,
      player2Name: cleanSetup.player2Name,
      startingPlayerId: cleanSetup.startingPlayerId,
      seed: cleanSetup.seed,
      turnTimerSeconds: cleanSetup.turnTimerSeconds,
      ...(customRules ? { customRules } : {}),
    });
    cpuGameStateRef.current = initial;
    setCpuGameState(initial);
    setSelectedHandIdx(null);
    setSelectedBoardCharId(null);
    setSelectedAttackerForBlock(null);
    setSelectedBlockerToAssign(null);
    setTargeting(null);
    setCardModalRequest(null);
    setPileModal(null);
  };

  const startTutorialMatch = useCallback(() => {
    if (cpuActionTimerRef.current !== null) {
      window.clearTimeout(cpuActionTimerRef.current);
      cpuActionTimerRef.current = null;
    }
    if (cpuTapTimerRef.current !== null) {
      window.clearTimeout(cpuTapTimerRef.current);
      cpuTapTimerRef.current = null;
    }
    cpuActionBusyRef.current = false;
    setCpuActionLockCard(null);
    setCpuPreviewTappedId(null);
    cpuReplayRef.current = null;
    setCpuCompletedReplay(null);
    setCpuMatchConfig(null);
    setCpuRemainingSeconds(null);
    matchSessionRef.current = {
      id: `tutorial_${Date.now()}`,
      startedAt: Date.now(),
      cardsPlayed: 0,
      coreDamageDealt: 0,
      charactersDefeated: 0,
      recorded: true,
    };
    const initialSession = createInitialTutorialSession();
    tutorialSessionRef.current = initialSession;
    setTutorialSession(initialSession);
    setIsTutorialMatch(true);
    isTutorialMatchRef.current = true;
    const initial = createTutorialInitialState(preferences.playerName);
    cpuGameStateRef.current = initial;
    setCpuGameState(initial);
    setSelectedHandIdx(null);
    setSelectedBoardCharId(null);
    setSelectedAttackerForBlock(null);
    setSelectedBlockerToAssign(null);
    setTargeting(null);
    setCardModalRequest(null);
    setPileModal(null);
  }, [preferences.playerName]);

  const handleTutorialContinue = useCallback(() => {
    const curr = cpuGameStateRef.current;
    if (!curr) return;
    const prevStep = tutorialSessionRef.current.stepId;
    const res = advanceTutorialOnContinue(tutorialSessionRef.current, curr);
    const isRewind =
      prevStep === 'T4_CHOICE1_HINT' || prevStep === 'T7_CHOICE2_HINT';
    if (isRewind) {
      if (cpuActionTimerRef.current !== null) {
        window.clearTimeout(cpuActionTimerRef.current);
        cpuActionTimerRef.current = null;
      }
      if (cpuTapTimerRef.current !== null) {
        window.clearTimeout(cpuTapTimerRef.current);
        cpuTapTimerRef.current = null;
      }
      cpuActionBusyRef.current = false;
      setCpuActionLockCard(null);
      setCpuPreviewTappedId(null);
      setSelectedHandIdx(null);
      setSelectedBoardCharId(null);
      setSelectedAttackerForBlock(null);
      setSelectedBlockerToAssign(null);
      setTargeting(null);
      setCardModalRequest(null);
      setPileModal(null);
      cpuGameStateRef.current = res.state;
      setCpuGameState(res.state);
    }
    tutorialSessionRef.current = res.session;
    setTutorialSession(res.session);
    if (res.completed) {
      onUpdatePreferences({ tutorialCompleted: true });
    }
  }, [onUpdatePreferences]);

  const dispatch = useCallback(
    (action: GameAction) => {
      if (isOnlineMatch) {
        peer.dispatchAction(action);
      } else {
        if (isTutorialMatchRef.current) {
          const curr = cpuGameStateRef.current;
          if (!curr || !isTutorialActionAllowed(tutorialSessionRef.current, curr, action)) {
            return;
          }
        }
        applyAndRecordCpuAction(action);
      }
      setSelectedHandIdx(null);
      setHandPlaceIntent('DEFAULT');
      setDraggedHandCard(null);
      setSelectedBoardCharId(null);
    },
    [applyAndRecordCpuAction, isOnlineMatch, peer]
  );

  // Sync ephemeral local target/modal choosing state to online opponent ("Thinking..." + public tap/snap glow).
  // Never leaks uncommitted hand Action cards or face-down Set cards, and never writes to match logs.
  const sendPeerChoosingState = peer.sendChoosingState;
  useEffect(() => {
    if (!isOnlineMatch) {
      lastSentChoosingSigRef.current = 'null';
      return;
    }

    let signal: PeerChoosingSignal | null = null;
    if (gameState && !gameState.winnerId) {
      if (targeting?.source) {
        if (
          (targeting.source.kind === 'tap' || targeting.source.kind === 'snap') &&
          targeting.source.instanceId
        ) {
          signal = {
            playerId: viewerId,
            kind: targeting.source.kind,
            sourceInstanceId: targeting.source.instanceId,
            cardId: targeting.source.cardId,
          };
        } else if (targeting.source.kind === 'tap' || targeting.source.kind === 'snap') {
          signal = {
            playerId: viewerId,
            kind: targeting.source.kind,
            cardId: targeting.source.cardId,
          };
        } else {
          signal = {
            playerId: viewerId,
            kind: 'play',
            hiddenIdentity: true,
          };
        }
      } else if (cardModalRequest) {
        if (
          'instanceId' in cardModalRequest &&
          cardModalRequest.instanceId &&
          'abilityId' in cardModalRequest &&
          cardModalRequest.abilityId
        ) {
          const ch = gameState.players[viewerId].board.find(
            (c) => c.instanceId === cardModalRequest.instanceId
          );
          const eff = ch
            ? getActiveEffects(gameState, ch).find((e) => e.id === cardModalRequest.abilityId)
            : undefined;
          signal = {
            playerId: viewerId,
            kind: eff?.trigger === 'SNAP' ? 'snap' : 'tap',
            sourceInstanceId: cardModalRequest.instanceId,
            cardId: cardModalRequest.card.id,
          };
        } else {
          signal = {
            playerId: viewerId,
            kind: 'play',
            hiddenIdentity: true,
          };
        }
      }
    }

    const sig = signal ? JSON.stringify(signal) : 'null';
    if (sig === lastSentChoosingSigRef.current) return;
    lastSentChoosingSigRef.current = sig;
    sendPeerChoosingState(signal);
  }, [isOnlineMatch, gameState, viewerId, targeting, cardModalRequest, sendPeerChoosingState]);

  // CPU 1:30 Turn Timer reset on each new turn / toggle
  useEffect(() => {
    if (isOnlineMatch || !cpuGameState || cpuGameState.winnerId) {
      if (!isOnlineMatch) setCpuRemainingSeconds(null);
      return;
    }
    const limit = cpuGameState.turnTimerSeconds ?? null;
    setCpuRemainingSeconds(limit);
  }, [
    isOnlineMatch,
    cpuGameState?.turnNumber,
    cpuGameState?.activePlayerId,
    cpuGameState?.turnTimerSeconds,
    cpuGameState?.winnerId,
  ]);

  // CPU 1-second tick interval
  useEffect(() => {
    if (
      isOnlineMatch ||
      !cpuGameState ||
      cpuGameState.winnerId ||
      !cpuGameState.turnTimerSeconds
    ) {
      return;
    }

    const interval = window.setInterval(() => {
      // Do not drain clock during Battle Start banner or automatic Setup/Draw/End transitions
      if (battleStartKey) return;
      const autoEnd =
        cpuGameState.phase === 'END' &&
        isHandWithinLimit(
          cpuGameState.players[cpuGameState.activePlayerId].hand.length,
          cpuGameState
        );
      if (
        (((cpuGameState.phase === 'SETUP' || cpuGameState.phase === 'DRAW') &&
          preferences.autoStepSetupDraw) ||
          autoEnd) &&
        !cpuGameState.pendingInteraction &&
        !cpuGameState.responseWindow
      ) {
        return;
      }

      setCpuRemainingSeconds((prev) => {
        const current = prev ?? cpuGameState.turnTimerSeconds ?? DEFAULT_TURN_TIMER_SECONDS;
        if (current <= 1) {
          const latest = cpuGameStateRef.current;
          if (latest && !latest.winnerId && latest.turnTimerSeconds) {
            applyAndRecordCpuAction({ type: 'TIMEOUT_TURN', playerId: latest.activePlayerId });
          }
          return cpuGameState.turnTimerSeconds ?? DEFAULT_TURN_TIMER_SECONDS;
        }
        return current - 1;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [
    isOnlineMatch,
    battleStartKey,
    cpuGameState?.winnerId,
    cpuGameState?.turnTimerSeconds,
    cpuGameState?.phase,
    cpuGameState?.activePlayerId,
    cpuGameState?.players,
    cpuGameState?.pendingInteraction,
    cpuGameState?.responseWindow,
    preferences.autoStepSetupDraw,
    applyAndRecordCpuAction,
  ]);

  const activeRemainingSeconds = isOnlineMatch
    ? peer.remainingTurnSeconds
    : cpuRemainingSeconds;

  // Subtle warning chime at 10s and 5s remaining on active player's timer
  useEffect(() => {
    if (!gameState || gameState.winnerId || activeRemainingSeconds === null) return;
    if (
      gameState.activePlayerId === viewerId &&
      (activeRemainingSeconds === 10 || activeRemainingSeconds === 5)
    ) {
      playSfx('timer_warn', preferences.soundEffectsEnabled);
    }
  }, [
    activeRemainingSeconds,
    gameState?.activePlayerId,
    gameState?.winnerId,
    viewerId,
    preferences.soundEffectsEnabled,
  ]);

  // Helper: find next unblocked blockable attacker in pendingAttack order (cycling after current)
  const findNextUnblockedAttackerId = useCallback(
    (
      state: GameState,
      oppId: PlayerId,
      afterAttackerId?: string | null,
      justBlockedAttackerId?: string | null
    ): string | null => {
      const oppBoard = state.players[oppId].board;
      const blockableEntries = state.pendingAttack.filter((entry) => {
        const atkChar = oppBoard.find((c) => c.instanceId === entry.attackerInstanceId);
        return Boolean(atkChar && !isCharacterUnblockable(state, atkChar));
      });
      if (blockableEntries.length === 0) return null;

      const startIdx = afterAttackerId
        ? blockableEntries.findIndex((e) => e.attackerInstanceId === afterAttackerId)
        : -1;
      const ordered =
        startIdx >= 0
          ? [...blockableEntries.slice(startIdx + 1), ...blockableEntries.slice(0, startIdx + 1)]
          : blockableEntries;

      const nextUnblocked = ordered.find(
        (e) =>
          e.blockerInstanceIds.length === 0 &&
          e.attackerInstanceId !== justBlockedAttackerId
      );
      return nextUnblocked?.attackerInstanceId ?? null;
    },
    []
  );

  // Auto-select first unblocked blockable attacker when viewer is defending in COMBAT_DECLARE_BLOCKERS
  useEffect(() => {
    if (!gameState) return;
    if (
      gameState.phase === 'COMBAT_DECLARE_BLOCKERS' &&
      gameState.activePlayerId === opponentId &&
      !gameState.responseWindow
    ) {
      const oppBoard = gameState.players[opponentId].board;
      const stillValid = Boolean(
        selectedAttackerForBlock &&
          gameState.pendingAttack.some((a) => {
            if (a.attackerInstanceId !== selectedAttackerForBlock) return false;
            const atkChar = oppBoard.find((c) => c.instanceId === a.attackerInstanceId);
            return Boolean(atkChar && !isCharacterUnblockable(gameState, atkChar));
          })
      );
      if (!stillValid && gameState.pendingAttack.length > 0) {
        const nextUnblocked = findNextUnblockedAttackerId(gameState, opponentId);
        const firstBlockable = gameState.pendingAttack.find((a) => {
          const atkChar = oppBoard.find((c) => c.instanceId === a.attackerInstanceId);
          return Boolean(atkChar && !isCharacterUnblockable(gameState, atkChar));
        });
        setSelectedAttackerForBlock(
          nextUnblocked ?? firstBlockable?.attackerInstanceId ?? null
        );
      }
    } else {
      setSelectedAttackerForBlock(null);
      setSelectedBlockerToAssign(null);
    }
  }, [gameState, opponentId, selectedAttackerForBlock, findNextUnblockedAttackerId]);

  // CPU & Automatic Setup/Draw/End Step Loop (CPU & Tutorial matches ONLY — Online matches run host step loop in usePeerMatch)
  useEffect(() => {
    if (isOnlineMatch || !cpuGameState || battleStartKey) return;

    if (isTutorialMatch) {
      const decision = getNextTutorialAutoDecision(tutorialSession, cpuGameState);
      if (!decision) return;
      const spacingFloor = Math.max(0, cpuEarliestNextActionAtRef.current - Date.now());
      const delay = decision.delayMs !== undefined ? Math.max(decision.delayMs, spacingFloor) : 0;
      const t = window.setTimeout(() => {
        if (cpuActionBusyRef.current) return;
        const curr = cpuGameStateRef.current;
        if (!curr) return;
        let nextSess = tutorialSessionRef.current;
        let workingState = curr;
        if (decision.nextSession) {
          nextSess = decision.nextSession;
        }
        if (decision.saveChoice1Snapshot) {
          nextSess = { ...nextSess, choice1Snapshot: cloneGameState(workingState) };
        }
        if (decision.adjustOpponentEnergy) {
          const adj = maybeApplyScriptedOpponentEnergy(workingState, nextSess);
          workingState = adj.state;
          nextSess = adj.session;
          cpuGameStateRef.current = workingState;
          setCpuGameState(workingState);
        }
        if (nextSess !== tutorialSessionRef.current) {
          tutorialSessionRef.current = nextSess;
          setTutorialSession(nextSess);
        }
        if (decision.action) {
          applyAndRecordCpuAction(decision.action);
        }
      }, delay);
      return () => window.clearTimeout(t);
    }

    if (cpuGameState.winnerId) return;
    const baseCpuDelay = getCpuDelayMs(preferences.cpuSpeed);
    const spacingFloor = Math.max(0, cpuEarliestNextActionAtRef.current - Date.now());
    const cpuDelay = Math.max(baseCpuDelay, spacingFloor);
    const phaseDelay = getPhaseStepDelayMs(preferences.cpuSpeed);
    const activeDifficulty: CpuDifficulty =
      cpuMatchConfig?.difficulty ?? preferences.defaultCpuDifficulty;

    // 1. CPU Pending Interaction
    if (cpuGameState.pendingInteraction) {
      if (cpuGameState.pendingInteraction.playerId === 'player2') {
        const t = window.setTimeout(() => {
          if (cpuActionBusyRef.current) return;
          const action = chooseCpuAction(cpuGameState, 'player2', activeDifficulty);
          if (action) applyAndRecordCpuAction(action);
        }, cpuDelay);
        return () => window.clearTimeout(t);
      }
      return;
    }

    // 2. Response Window for CPU
    if (cpuGameState.responseWindow) {
      if (cpuGameState.responseWindow.priorityPlayerId === 'player2') {
        const t = window.setTimeout(() => {
          if (cpuActionBusyRef.current) return;
          const action = chooseCpuAction(cpuGameState, 'player2', activeDifficulty);
          if (action) applyAndRecordCpuAction(action);
        }, cpuDelay);
        return () => window.clearTimeout(t);
      }
      return;
    }

    // 3. Automatic Setup & Draw steps (always auto for CPU; respects autoStepSetupDraw for player)
    if (
      (cpuGameState.phase === 'SETUP' || cpuGameState.phase === 'DRAW') &&
      (cpuGameState.activePlayerId === 'player2' || preferences.autoStepSetupDraw)
    ) {
      const t = window.setTimeout(() => {
        if (cpuActionBusyRef.current) return;
        const curr = cpuGameStateRef.current;
        if (curr && (curr.phase === 'SETUP' || curr.phase === 'DRAW')) {
          applyAndRecordCpuAction({ type: 'ADVANCE_PHASE', playerId: curr.activePlayerId });
        }
      }, Math.max(phaseDelay, spacingFloor));
      return () => window.clearTimeout(t);
    }

    // 3b. Automatic End phase (ends turn immediately without extra click once within hand limit)
    if (
      cpuGameState.phase === 'END' &&
      isHandWithinLimit(
        cpuGameState.players[cpuGameState.activePlayerId].hand.length,
        cpuGameState
      )
    ) {
      const t = window.setTimeout(() => {
        if (cpuActionBusyRef.current) return;
        const curr = cpuGameStateRef.current;
        if (
          curr &&
          curr.phase === 'END' &&
          !curr.pendingInteraction &&
          !curr.responseWindow &&
          isHandWithinLimit(curr.players[curr.activePlayerId].hand.length, curr)
        ) {
          applyAndRecordCpuAction({ type: 'ADVANCE_PHASE', playerId: curr.activePlayerId });
        }
      }, Math.max(phaseDelay, spacingFloor));
      return () => window.clearTimeout(t);
    }

    // 4. CPU defending during Player's Attack
    if (
      cpuGameState.phase === 'COMBAT_DECLARE_BLOCKERS' &&
      cpuGameState.activePlayerId === 'player1'
    ) {
      const t = window.setTimeout(() => {
        if (cpuActionBusyRef.current) return;
        const action = chooseCpuAction(cpuGameState, 'player2', activeDifficulty);
        if (action) applyAndRecordCpuAction(action);
      }, cpuDelay);
      return () => window.clearTimeout(t);
    }

    // 4b. Auto-skip Player's Blocker Step if player has no characters on board that can block
    if (
      cpuGameState.phase === 'COMBAT_DECLARE_BLOCKERS' &&
      cpuGameState.activePlayerId === 'player2'
    ) {
      if (!hasAnyLegalBlocker(cpuGameState, 'player1')) {
        const t = window.setTimeout(() => {
          if (cpuActionBusyRef.current) return;
          const curr = cpuGameStateRef.current;
          if (
            curr &&
            !curr.winnerId &&
            !curr.pendingInteraction &&
            !curr.responseWindow &&
            curr.phase === 'COMBAT_DECLARE_BLOCKERS' &&
            curr.activePlayerId === 'player2' &&
            !hasAnyLegalBlocker(curr, 'player1')
          ) {
            applyAndRecordCpuAction({ type: 'CONFIRM_BLOCKERS', playerId: 'player1' });
          }
        }, Math.max(phaseDelay, spacingFloor));
        return () => window.clearTimeout(t);
      }
      return;
    }

    // 5. CPU Active Turn (MAIN, ATTACKERS, DAMAGE, END hand-limit discard)
    if (cpuGameState.activePlayerId === 'player2') {
      const t = window.setTimeout(() => {
        if (cpuActionBusyRef.current) return;
        const action = chooseCpuAction(cpuGameState, 'player2', activeDifficulty);
        if (action) applyAndRecordCpuAction(action);
      }, cpuDelay);
      return () => window.clearTimeout(t);
    }
  }, [
    isTutorialMatch,
    tutorialSession,
    isOnlineMatch,
    battleStartKey,
    cpuGameState,
    cpuMatchConfig?.difficulty,
    preferences.defaultCpuDifficulty,
    preferences.cpuSpeed,
    preferences.autoStepSetupDraw,
    applyAndRecordCpuAction,
  ]);

  const confirmTargetedAction = useCallback(
    (
      targetIds: string[],
      onExecute: () => void,
      lockPreview?: {
        cardId: CardId;
        slotIndex?: number;
        setInstanceId?: string;
        energyCost: number | null;
      },
      customDelayMs?: number,
      tappedSourceInstanceId?: string
    ) => {
      if (!gameState || targetLockBusyRef.current) return;
      setTargeting(null);
      const spawned = spawnTargetBrackets(gameState, targetIds);
      if (!spawned) {
        setResolvingLockCard(null);
        setLocalPendingTappedId(null);
        onExecute();
        return;
      }
      targetLockBusyRef.current = true;
      if (tappedSourceInstanceId) {
        setLocalPendingTappedId(tappedSourceInstanceId);
      }
      if (lockPreview) {
        setResolvingLockCard(lockPreview);
      }
      if (targetLockTimerRef.current !== null) {
        window.clearTimeout(targetLockTimerRef.current);
      }
      const waitMs = customDelayMs ?? TARGET_LOCK_MS;
      targetLockTimerRef.current = window.setTimeout(() => {
        targetLockTimerRef.current = null;
        targetLockBusyRef.current = false;
        setResolvingLockCard(null);
        setLocalPendingTappedId(null);
        onExecute();
      }, waitMs);
    },
    [gameState, spawnTargetBrackets]
  );

  const handlePlayActionCard = (
    card: CardDefinition,
    slotIndex?: number,
    setInstanceId?: string
  ) => {
    if (!gameState) return;
    if (targetLockBusyRef.current) return;
    const me = gameState.players[viewerId];
    const opp = gameState.players[opponentId];
    pendingActionSlotRef.current = slotIndex;

    // Formify variants — direct board targeting (Enchain-style)
    if (card.id === '001' || card.id === '004' || card.id === '070' || card.id === '087') {
      const validBaseIds = getValidFormifyBaseIds(gameState, viewerId, card.id);
      if (validBaseIds.length === 0) return;
      const targetTitles: Record<string, string> = {
        '001': 'Formify: Select a Core Character to evolve',
        '004': 'Hand-Me-Down: Select a Core Character to evolve',
        '070': 'A.P.P.S: Select Tony Stark to equip',
        '087': 'Trigger: Select Dante or Vergil to evolve',
      };
      setSelectedHandIdx(null);
      setTargeting({
        title: targetTitles[card.id] ?? `${card.name}: Select a Core Character`,
        validIds: validBaseIds,
        source: { kind: 'play', cardId: card.id, setInstanceId, slotIndex },
        onPick: (baseId) => {
          const legalForms = getLegalFormifyFormsForBase(gameState, viewerId, card.id, baseId);
          if (legalForms.length === 0) {
            pendingActionSlotRef.current = undefined;
            setTargeting(null);
            return;
          }
          if (legalForms.length === 1) {
            const chosenForm = legalForms[0];
            const chosenSlot = pendingActionSlotRef.current;
            pendingActionSlotRef.current = undefined;
            const resolvedSlot = chosenSlot ?? pickFreeSlotIndex(me.setRow, MAX_SET_SLOTS);
            const previewCost = getActionCardCost(gameState, viewerId, card, [chosenForm.id]);
            lastLocalResolvedSlotRef.current = resolvedSlot;
            confirmTargetedAction(
              [baseId],
              () => {
                dispatch({
                  type: 'PLAY_ACTION_CARD',
                  playerId: viewerId,
                  cardId: card.id,
                  targetIds: [chosenForm.id, baseId],
                  slotIndex: chosenSlot,
                  setInstanceId,
                });
              },
              {
                cardId: card.id,
                slotIndex: resolvedSlot,
                setInstanceId,
                energyCost: previewCost,
              }
            );
            return;
          }
          // Multiple legal Character Forms match this target: pick which one in a single click
          setTargeting(null);
          setCardModalRequest({
            kind: 'FORMIFY_SELECT_FORM',
            card,
            baseInstanceId: baseId,
            candidateFormIds: legalForms.map((f) => f.id),
            setInstanceId,
          });
        },
      });
      return;
    }

    // X-cost
    if (card.id === '013') {
      setCardModalRequest({ kind: 'X_COST', card, setInstanceId });
      setSelectedHandIdx(null);
      return;
    }

    // Multi-choice Action
    if (card.id === '021' || card.id === '011') {
      setCardModalRequest({ kind: 'MULTI_CHOICE', card, setInstanceId });
      setSelectedHandIdx(null);
      return;
    }

    // Discard picker Actions
    if (card.id === '005') {
      setCardModalRequest({ kind: 'DISCARD_MULTI_ACTION', card, setInstanceId });
      setSelectedHandIdx(null);
      return;
    }
    if (card.id === '002') {
      setCardModalRequest({ kind: 'DISCARD_ONE_CHARACTER', card, filter: 'CORE', setInstanceId });
      setSelectedHandIdx(null);
      return;
    }
    if (card.id === '055') {
      setCardModalRequest({ kind: 'DISCARD_ONE_CHARACTER', card, filter: 'AOT', setInstanceId });
      setSelectedHandIdx(null);
      return;
    }

    // Two-step targeting: 046 Black Flash (Strong ally -> Opponent character)
    if (card.id === '046') {
      const strongAllies = me.board
        .filter((c) => getCardById(c.cardId)?.class === 'Strong')
        .map((c) => c.instanceId);
      const legalOpp = opp.board
        .filter((c) => !isCharacterUntargetableByOpponent(gameState, c, viewerId))
        .map((c) => c.instanceId);
      if (strongAllies.length === 0 || legalOpp.length === 0) return;
      setSelectedHandIdx(null);
      setTargeting({
        title: 'Black Flash (1/2): Select your Strong character',
        validIds: strongAllies,
        source: { kind: 'play', cardId: '046', setInstanceId, slotIndex },
        onPick: (allyId) => {
          const previewCost = getActionCardCost(gameState, viewerId, card);
          confirmTargetedAction(
            [allyId],
            () => {
              setTargeting({
                title: 'Black Flash (2/2): Select opponent character to damage',
                validIds: legalOpp,
                source: { kind: 'play', cardId: '046', setInstanceId, slotIndex },
                onPick: (oppCharId) => {
                  const chosenSlot = pendingActionSlotRef.current;
                  pendingActionSlotRef.current = undefined;
                  lastLocalResolvedSlotRef.current =
                    chosenSlot ?? pickFreeSlotIndex(me.setRow, MAX_SET_SLOTS);
                  confirmTargetedAction(
                    [oppCharId],
                    () => {
                      dispatch({
                        type: 'PLAY_ACTION_CARD',
                        playerId: viewerId,
                        cardId: '046',
                        targetIds: [allyId, oppCharId],
                        slotIndex: chosenSlot,
                        setInstanceId,
                      });
                    },
                    {
                      cardId: '046',
                      slotIndex: chosenSlot ?? pickFreeSlotIndex(me.setRow, MAX_SET_SLOTS),
                      setInstanceId,
                      energyCost: previewCost,
                    }
                  );
                },
              });
            },
            {
              cardId: '046',
              slotIndex: slotIndex ?? pickFreeSlotIndex(me.setRow, MAX_SET_SLOTS),
              setInstanceId,
              energyCost: previewCost,
            },
            220
          );
        },
      });
      return;
    }

    // Single-target Actions
    const singleTargetMap: Record<string, { title: string; ids: string[] }> = {
      '003': {
        title: 'Second Wind: Select a tapped ally to untap',
        ids: me.board.filter((c) => c.tapped).map((c) => c.instanceId),
      },
      '008': {
        title: 'Bravado: Select a Brave ally',
        ids: me.board
          .filter((c) => getCardById(c.cardId)?.class === 'Brave')
          .map((c) => c.instanceId),
      },
      '010': {
        title: "Blink and You'll Miss It: Select a Fast ally",
        ids: me.board
          .filter((c) => getCardById(c.cardId)?.class === 'Fast')
          .map((c) => c.instanceId),
      },
      '026': {
        title: 'The Death Note: Select opponent character to defeat',
        ids: opp.board
          .filter((c) => !isCharacterUntargetableByOpponent(gameState, c, viewerId))
          .map((c) => c.instanceId),
      },
      '027': {
        title: 'Rewritten: Select any character to return to hand',
        ids: [
          ...me.board.map((c) => c.instanceId),
          ...opp.board
            .filter((c) => !isCharacterUntargetableByOpponent(gameState, c, viewerId))
            .map((c) => c.instanceId),
        ],
      },
      '036': {
        title: 'Combat Ready: Select an ally (+1/+1, or +2/+2 if RWBY)',
        ids: me.board.map((c) => c.instanceId),
      },
      '045': {
        title: 'Enchain: Select Yuji Itadori to possess',
        ids: me.board
          .filter((c) => {
            const bc = getCardById(c.cardId);
            return bc?.type === 'Core Character' && bc.name === 'Yuji Itadori';
          })
          .map((c) => c.instanceId),
      },
      '047': {
        title: "Jacob's Ladder: Select opponent character to obliterate",
        ids: opp.board
          .filter((c) => !isCharacterUntargetableByOpponent(gameState, c, viewerId))
          .map((c) => c.instanceId),
      },
      '060': {
        title: "Don't Look: Select a SIKTC ally",
        ids: me.board
          .filter((c) => getCardById(c.cardId)?.series === 'SIKTC')
          .map((c) => c.instanceId),
      },
      '078': {
        title: 'Gaster Blaster: Select opponent character (4 damage)',
        ids: opp.board
          .filter((c) => !isCharacterUntargetableByOpponent(gameState, c, viewerId))
          .map((c) => c.instanceId),
      },
      '080': {
        title: 'False Mercy: Select opponent character to trap',
        ids: opp.board
          .filter((c) => !isCharacterUntargetableByOpponent(gameState, c, viewerId))
          .map((c) => c.instanceId),
      },
      '088': {
        title: 'Rebellion: Select a Devil May Cry ally',
        ids: me.board
          .filter((c) => getCardById(c.cardId)?.series === 'Devil May Cry')
          .map((c) => c.instanceId),
      },
    };

    const single = singleTargetMap[card.id];
    if (single) {
      if (single.ids.length === 0) return;
      setSelectedHandIdx(null);
      setTargeting({
        title: single.title,
        validIds: single.ids,
        source: { kind: 'play', cardId: card.id, setInstanceId, slotIndex },
        onPick: (targetId) => {
          const chosenSlot = pendingActionSlotRef.current;
          pendingActionSlotRef.current = undefined;
          const resolvedSlot = chosenSlot ?? pickFreeSlotIndex(me.setRow, MAX_SET_SLOTS);
          const previewCost = getActionCardCost(gameState, viewerId, card);
          lastLocalResolvedSlotRef.current = resolvedSlot;
          confirmTargetedAction(
            [targetId],
            () => {
              dispatch({
                type: 'PLAY_ACTION_CARD',
                playerId: viewerId,
                cardId: card.id,
                targetIds: card.id === '045' ? ['044', targetId] : [targetId],
                slotIndex: chosenSlot,
                setInstanceId,
              });
            },
            {
              cardId: card.id,
              slotIndex: resolvedSlot,
              setInstanceId,
              energyCost: previewCost,
            }
          );
        },
      });
      return;
    }

    // Targetless Action cards (009, 028, 037, 038, 071, 079)
    pendingActionSlotRef.current = undefined;
    lastLocalResolvedSlotRef.current = slotIndex ?? pickFreeSlotIndex(me.setRow, MAX_SET_SLOTS);
    dispatch({
      type: 'PLAY_ACTION_CARD',
      playerId: viewerId,
      cardId: card.id,
      slotIndex,
      setInstanceId,
    });
  };

  const handleActivateReaction = (setCard: SetCard) => {
    if (!gameState) return;
    const setCardDef = getCardById(setCard.cardId);
    if (setCardDef?.type === 'Action Card') {
      handlePlayActionCard(setCardDef, setCard.slotIndex, setCard.instanceId);
      return;
    }
    const me = gameState.players[viewerId];
    const opp = gameState.players[opponentId];

    if (setCard.cardId === '006' || setCard.cardId === '061') {
      const attackerIds = gameState.pendingAttack
        .map((a) => a.attackerInstanceId)
        .filter((id) => {
          const ch = opp.board.find((c) => c.instanceId === id);
          return ch && !isCharacterUntargetableByOpponent(gameState, ch, viewerId);
        });
      if (attackerIds.length === 0) return;
      setTargeting({
        title: `${getCardById(setCard.cardId)?.name}: Select attacking opponent character`,
        validIds: attackerIds,
        source: {
          kind: 'play',
          cardId: setCard.cardId,
          setInstanceId: setCard.instanceId,
          slotIndex: setCard.slotIndex,
        },
        onPick: (id) => {
          const previewCost = setCardDef?.cost ?? 0;
          lastLocalResolvedSlotRef.current = setCard.slotIndex;
          confirmTargetedAction(
            [id],
            () => {
              dispatch({
                type: 'ACTIVATE_REACTION',
                playerId: viewerId,
                instanceId: setCard.instanceId,
                targetIds: [id],
              });
            },
            {
              cardId: setCard.cardId,
              slotIndex: setCard.slotIndex,
              setInstanceId: setCard.instanceId,
              energyCost: previewCost,
            }
          );
        },
      });
      return;
    }

    if (setCard.cardId === '012') {
      const toughIds = me.board
        .filter((c) => getCardById(c.cardId)?.class === 'Tough')
        .map((c) => c.instanceId);
      if (toughIds.length === 0) return;
      setTargeting({
        title: 'Body Guard: Select Tough character to allow blocking',
        validIds: toughIds,
        source: {
          kind: 'play',
          cardId: setCard.cardId,
          setInstanceId: setCard.instanceId,
          slotIndex: setCard.slotIndex,
        },
        onPick: (id) => {
          const previewCost = setCardDef?.cost ?? 0;
          lastLocalResolvedSlotRef.current = setCard.slotIndex;
          confirmTargetedAction(
            [id],
            () => {
              dispatch({
                type: 'ACTIVATE_REACTION',
                playerId: viewerId,
                instanceId: setCard.instanceId,
                targetIds: [id],
              });
            },
            {
              cardId: setCard.cardId,
              slotIndex: setCard.slotIndex,
              setInstanceId: setCard.instanceId,
              energyCost: previewCost,
            }
          );
        },
      });
      return;
    }

    if (setCard.cardId === '072') {
      let bestPick: { blueMarvelId: string; attackerInstanceId: string; atkPow: number } | null =
        null;
      for (const a of gameState.pendingAttack) {
        const bmId = a.blockerInstanceIds.find(
          (bid) => me.board.find((c) => c.instanceId === bid)?.cardId === '065'
        );
        if (!bmId) continue;
        const atk = opp.board.find((c) => c.instanceId === a.attackerInstanceId);
        const atkPow = atk ? getEffectivePower(gameState, atk) : 0;
        if (!bestPick || atkPow > bestPick.atkPow) {
          bestPick = { blueMarvelId: bmId, attackerInstanceId: a.attackerInstanceId, atkPow };
        }
      }
      if (!bestPick) return;
      lastLocalResolvedSlotRef.current = setCard.slotIndex;
      confirmTargetedAction(
        [bestPick.blueMarvelId, bestPick.attackerInstanceId],
        () => {
          dispatch({
            type: 'ACTIVATE_REACTION',
            playerId: viewerId,
            instanceId: setCard.instanceId,
            targetIds: [bestPick!.blueMarvelId, bestPick!.attackerInstanceId],
          });
        },
        {
          cardId: setCard.cardId,
          slotIndex: setCard.slotIndex,
          setInstanceId: setCard.instanceId,
          energyCost: setCardDef?.cost ?? 0,
        }
      );
      return;
    }

    // 020 Rewind Time / 073 Hosts of Hoggoth
    lastLocalResolvedSlotRef.current = setCard.slotIndex;
    dispatch({
      type: 'ACTIVATE_REACTION',
      playerId: viewerId,
      instanceId: setCard.instanceId,
    });
  };

  const handleActivateBoardAbility = (char: BoardCharacter, eff: EffectSpec) => {
    if (!gameState) return;
    const me = gameState.players[viewerId];
    const opp = gameState.players[opponentId];
    const card = getCardById(char.cardId)!;

    if (eff.id === '081_style_switch') {
      setSelectedBoardCharId(null);
      setCardModalRequest({
        kind: 'MULTI_CHOICE',
        card,
        instanceId: char.instanceId,
        abilityId: eff.id,
      });
      return;
    }

    if (eff.id === '017_photo_jump') {
      setSelectedBoardCharId(null);
      setCardModalRequest({
        kind: 'DISCARD_ONE_CHARACTER',
        card,
        filter: 'BRAVE',
        instanceId: char.instanceId,
        abilityId: eff.id,
      });
      return;
    }

    if (eff.id === '043_soul_manipulation') {
      setSelectedBoardCharId(null);
      setCardModalRequest({
        kind: 'DISCARD_ONE_CHARACTER',
        card,
        filter: 'CORE',
        instanceId: char.instanceId,
        abilityId: eff.id,
      });
      return;
    }

    // Targeting abilities on board characters
    const allyTargets = me.board.map((c) => c.instanceId);
    const oppTargets = opp.board
      .filter((c) => !isCharacterUntargetableByOpponent(gameState, c, viewerId))
      .map((c) => c.instanceId);

    if (eff.id === '030_aura_share') {
      const others = allyTargets.filter((id) => id !== char.instanceId);
      if (others.length === 0) return;
      setSelectedBoardCharId(null);
      setTargeting({
        title: 'Aura Share: Select another ally (+2 Defense)',
        validIds: others,
        source: {
          kind: eff.trigger === 'SNAP' ? 'snap' : 'tap',
          cardId: char.cardId,
          instanceId: char.instanceId,
        },
        onPick: (tid) => {
          confirmTargetedAction(
            [tid],
            () => {
              dispatch({
                type: 'ACTIVATE_ABILITY',
                playerId: viewerId,
                instanceId: char.instanceId,
                abilityId: eff.id,
                targetIds: [tid],
              });
            },
            undefined,
            undefined,
            char.instanceId
          );
        },
      });
      return;
    }

    if (eff.id === '049_stand_back' || eff.id === '069_igor') {
      setSelectedBoardCharId(null);
      setTargeting({
        title: `${eff.name ?? card.name}: Select an ally to protect`,
        validIds: allyTargets,
        source: {
          kind: eff.trigger === 'SNAP' ? 'snap' : 'tap',
          cardId: char.cardId,
          instanceId: char.instanceId,
        },
        onPick: (tid) => {
          confirmTargetedAction(
            [tid],
            () => {
              dispatch({
                type: 'ACTIVATE_ABILITY',
                playerId: viewerId,
                instanceId: char.instanceId,
                abilityId: eff.id,
                targetIds: [tid],
              });
            },
            undefined,
            undefined,
            char.instanceId
          );
        },
      });
      return;
    }

    if (
      eff.id === '029_scythe_form' ||
      eff.id === '040_boogie_woogie' ||
      eff.id === '041_technique_extinguishment' ||
      eff.id === '044_dismantle' ||
      eff.id === '056_cut_down' ||
      eff.id === '059_one_more_scar' ||
      eff.id === '082_devil_bringer' ||
      eff.id === '086_teleport'
    ) {
      const validOppTargets =
        eff.id === '056_cut_down'
          ? opp.board
              .filter(
                (c) =>
                  !isCharacterUntargetableByOpponent(gameState, c, viewerId) &&
                  getEffectivePower(gameState, c) >= 3
              )
              .map((c) => c.instanceId)
          : oppTargets;
      if (validOppTargets.length === 0) return;
      setSelectedBoardCharId(null);
      setTargeting({
        title:
          eff.id === '056_cut_down'
            ? `${eff.name ?? card.name}: Select an opponent character (3+ Power)`
            : `${eff.name ?? card.name}: Select an opponent character`,
        validIds: validOppTargets,
        source: {
          kind: eff.trigger === 'SNAP' ? 'snap' : 'tap',
          cardId: char.cardId,
          instanceId: char.instanceId,
        },
        onPick: (tid) => {
          confirmTargetedAction(
            [tid],
            () => {
              dispatch({
                type: 'ACTIVATE_ABILITY',
                playerId: viewerId,
                instanceId: char.instanceId,
                abilityId: eff.id,
                targetIds: [tid],
              });
            },
            undefined,
            undefined,
            char.instanceId
          );
        },
      });
      return;
    }

    if (eff.id === '023_confinement' || eff.id === '083_judgement_cut') {
      const atkIds = gameState.pendingAttack
        .map((a) => a.attackerInstanceId)
        .filter((id) => oppTargets.includes(id));
      if (atkIds.length === 0) return;
      setSelectedBoardCharId(null);
      setTargeting({
        title: `${eff.name ?? card.name}: Select an attacking character`,
        validIds: atkIds,
        source: {
          kind: eff.trigger === 'SNAP' ? 'snap' : 'tap',
          cardId: char.cardId,
          instanceId: char.instanceId,
        },
        onPick: (tid) => {
          confirmTargetedAction(
            [tid],
            () => {
              dispatch({
                type: 'ACTIVATE_ABILITY',
                playerId: viewerId,
                instanceId: char.instanceId,
                abilityId: eff.id,
                targetIds: [tid],
              });
            },
            undefined,
            undefined,
            char.instanceId
          );
        },
      });
      return;
    }

    // Default targetless ability
    dispatch({
      type: 'ACTIVATE_ABILITY',
      playerId: viewerId,
      instanceId: char.instanceId,
      abilityId: eff.id,
    });
  };

  const selectedChar = useMemo(
    () =>
      gameState && selectedBoardCharId
        ? gameState.players[viewerId].board.find((c) => c.instanceId === selectedBoardCharId)
        : undefined,
    [gameState, selectedBoardCharId, viewerId]
  );

  const selectedCharAbilities = useMemo(() => {
    if (!gameState || !selectedChar) return [];
    const meState = gameState.players[viewerId];
    const oppState = gameState.players[opponentId];
    if (
      selectedChar.tapped ||
      selectedChar.exhausted ||
      areAbilitiesNegated(gameState, selectedChar)
    ) {
      return [];
    }
    return getActiveEffects(gameState, selectedChar).filter((eff) => {
      if (eff.trigger !== 'TAP' && eff.trigger !== 'SNAP') return false;
      if (eff.id === '017_photo_jump') {
        const braveCid = meState.discardPile.find((cid) => getCardById(cid)?.class === 'Brave');
        return braveCid
          ? canActivateCharacterAbility(gameState, viewerId, selectedChar.instanceId, eff.id, [
              braveCid,
            ])
          : false;
      }
      if (eff.id === '043_soul_manipulation') {
        const fallenCid = meState.discardPile.find((cid) => {
          const fc = getCardById(cid);
          return fc?.type === 'Core Character';
        });
        return fallenCid
          ? canActivateCharacterAbility(gameState, viewerId, selectedChar.instanceId, eff.id, [
              fallenCid,
            ])
          : false;
      }
      if (eff.id === '030_aura_share') {
        const other = meState.board.find((c) => c.instanceId !== selectedChar.instanceId);
        return other
          ? canActivateCharacterAbility(gameState, viewerId, selectedChar.instanceId, eff.id, [
              other.instanceId,
            ])
          : false;
      }
      if (eff.id === '049_stand_back' || eff.id === '069_igor') {
        return canActivateCharacterAbility(gameState, viewerId, selectedChar.instanceId, eff.id, [
          selectedChar.instanceId,
        ]);
      }
      if (
        eff.id === '029_scythe_form' ||
        eff.id === '040_boogie_woogie' ||
        eff.id === '041_technique_extinguishment' ||
        eff.id === '044_dismantle' ||
        eff.id === '056_cut_down' ||
        eff.id === '059_one_more_scar' ||
        eff.id === '082_devil_bringer' ||
        eff.id === '086_teleport'
      ) {
        const oppT = oppState.board.find(
          (c) =>
            !isCharacterUntargetableByOpponent(gameState, c, viewerId) &&
            (eff.id !== '056_cut_down' || getEffectivePower(gameState, c) >= 3)
        );
        return oppT
          ? canActivateCharacterAbility(gameState, viewerId, selectedChar.instanceId, eff.id, [
              oppT.instanceId,
            ])
          : false;
      }
      if (eff.id === '023_confinement' || eff.id === '083_judgement_cut') {
        const atk = gameState.pendingAttack.find((a) => {
          const ch = oppState.board.find((c) => c.instanceId === a.attackerInstanceId);
          return ch && !isCharacterUntargetableByOpponent(gameState, ch, viewerId);
        });
        return atk
          ? canActivateCharacterAbility(gameState, viewerId, selectedChar.instanceId, eff.id, [
              atk.attackerInstanceId,
            ])
          : false;
      }
      return canActivateCharacterAbility(gameState, viewerId, selectedChar.instanceId, eff.id);
    });
  }, [selectedChar, gameState, viewerId, opponentId]);

  const zoomedCard = zoomedCardState ? getCardById(zoomedCardState.cardId) ?? null : null;
  const peekCard = peekCardState ? getCardById(peekCardState.cardId) ?? null : null;

  // =========================================================================
  // PRE-MATCH HUB: Switch between Play vs. CPU and Play Online (P2P)
  // =========================================================================
  if (!gameState) {
    exitMatchRef.current = () => {};
    const hasOpenPeerSession =
      peer.status === 'creating' ||
      peer.status === 'waiting_for_guest' ||
      peer.status === 'connecting' ||
      peer.status === 'connected_lobby';

    return (
      <>
        {/* Mode Bar */}
        <div className="border-b border-[#14394f] bg-[#061c2a]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:gap-4 sm:px-6">
            <div className="flex w-full sm:w-auto sm:inline-flex rounded-xl border border-[#14394f] bg-[#041520] p-1 gap-0.5 sm:gap-0">
              <button
                type="button"
                onClick={() => {
                  if (hasOpenPeerSession) {
                    peer.leaveRoom();
                  }
                  peer.setHostCustomRules(null);
                  setAdditionalSubView('hub');
                  onChangePlayMode('cpu');
                }}
                className={`inline-flex flex-1 sm:flex-none items-center justify-center gap-1 sm:gap-2 rounded-lg px-2 py-2 sm:px-4 text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap ${
                  playMode === 'cpu'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-sky-200/80 hover:text-white'
                }`}
              >
                <Cpu className="h-3.5 w-3.5 shrink-0" />
                <span className="sm:hidden">CPU</span>
                <span className="hidden sm:inline">Play vs. CPU</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (additionalSubView === 'custom_online' && hasOpenPeerSession) {
                    peer.leaveRoom();
                  }
                  if (peer.role !== 'guest') {
                    peer.setHostCustomRules(null);
                  }
                  setAdditionalSubView('hub');
                  onChangePlayMode('online');
                }}
                className={`inline-flex flex-1 sm:flex-none items-center justify-center gap-1 sm:gap-2 rounded-lg px-2 py-2 sm:px-4 text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap ${
                  playMode === 'online'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-sky-200/80 hover:text-white'
                }`}
              >
                <Globe className="h-3.5 w-3.5 shrink-0" />
                <span className="sm:hidden">Online</span>
                <span className="hidden sm:inline">Play Online (P2P)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (hasOpenPeerSession) {
                    peer.leaveRoom();
                  }
                  peer.setHostCustomRules(null);
                  setAdditionalSubView('hub');
                  onChangePlayMode('additional');
                }}
                className={`inline-flex flex-1 sm:flex-none items-center justify-center gap-1 sm:gap-2 rounded-lg px-2 py-2 sm:px-4 text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap ${
                  playMode === 'additional'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-sky-200/80 hover:text-white'
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                Other Modes
              </button>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setReplayImportOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#041520] px-3 text-xs font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
              >
                <Upload className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                Import Replay
              </button>
            </div>
          </div>
        </div>

        <ReplayImportModal
          isOpen={replayImportOpen}
          onClose={() => setReplayImportOpen(false)}
          onImportReplay={(replay) => {
            onSaveReplay(replay);
            onWatchReplay(replay);
          }}
        />

        {!initialRoomCode &&
          !preferences.tutorialCompleted &&
          !preferences.tutorialPromptDismissed && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-xs"
              role="dialog"
              aria-modal="true"
              aria-labelledby="new-user-tutorial-prompt-title"
            >
              <div className="w-full max-w-md rounded-2xl border border-[#1f4b66] bg-[#061c2a] p-6 shadow-2xl">
                <h2
                  id="new-user-tutorial-prompt-title"
                  className="text-lg font-bold text-white"
                >
                  You&apos;re new! Would you like to play the tutorial?
                </h2>
                <div className="mt-5 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => onUpdatePreferences({ tutorialPromptDismissed: true })}
                    className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-[#1f4b66] bg-[#041520] px-5 py-2 text-sm font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
                  >
                    No
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdatePreferences({ tutorialPromptDismissed: true });
                      onChangePlayMode('additional');
                      startTutorialMatch();
                    }}
                    className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-sky-500 px-5 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap shrink-0"
                  >
                    Yes
                  </button>
                </div>
              </div>
            </div>
          )}

        {playMode === 'online' ? (
          <OnlineLobbyView
            savedDecks={savedDecks}
            peer={peer}
            playerName={preferences.playerName}
            onSavePlayerName={(name) => onUpdatePreferences({ playerName: name })}
            initialRoomCode={initialRoomCode}
            hideStarterDecks={preferences.hideStarterDecks}
            onToggleHideStarterDecks={() =>
              onUpdatePreferences({ hideStarterDecks: !preferences.hideStarterDecks })
            }
            defaultTurnTimerSeconds={preferences.defaultTurnTimerSeconds}
            onHoverCard={handleHoverCard}
          />
        ) : playMode === 'additional' ? (
          additionalSubView === 'custom_cpu' ? (
            <MatchSetupView
              savedDecks={savedDecks}
              hideStarterDecks={preferences.hideStarterDecks}
              onToggleHideStarterDecks={() =>
                onUpdatePreferences({ hideStarterDecks: !preferences.hideStarterDecks })
              }
              defaultCpuDifficulty={preferences.defaultCpuDifficulty}
              defaultTurnTimerEnabled={preferences.defaultTurnTimerEnabled}
              defaultTurnTimerSeconds={preferences.defaultTurnTimerSeconds}
              testMode={cpuTestMode}
              onToggleTestMode={() =>
                setCpuTestMode((prev) => {
                  const next = !prev;
                  persistCpuMatchSetup({ testMode: next });
                  return next;
                })
              }
              customMode
              onBackToModes={() => setAdditionalSubView('hub')}
              onSwitchToOnline={() => setAdditionalSubView('custom_online')}
              onStartMatch={startCpuMatch}
              onHoverCard={handleHoverCard}
            />
          ) : additionalSubView === 'custom_online' ? (
            <OnlineLobbyView
              savedDecks={savedDecks}
              peer={peer}
              playerName={preferences.playerName}
              onSavePlayerName={(name) => onUpdatePreferences({ playerName: name })}
              initialRoomCode={initialRoomCode}
              hideStarterDecks={preferences.hideStarterDecks}
              onToggleHideStarterDecks={() =>
                onUpdatePreferences({ hideStarterDecks: !preferences.hideStarterDecks })
              }
              defaultTurnTimerSeconds={preferences.defaultTurnTimerSeconds}
              customMode
              onBackToModes={() => setAdditionalSubView('hub')}
              onSwitchToCpu={() => setAdditionalSubView('custom_cpu')}
              onHoverCard={handleHoverCard}
            />
          ) : (
            <AdditionalModesView
              modes={[
                {
                  id: 'core-tutorial',
                  title: 'Tutorial',
                  description: 'Learn the fundamentals of playing Core.',
                  kind: 'solo',
                  metaLabel: 'Solo',
                  completed: preferences.tutorialCompleted,
                  actionLabel: preferences.tutorialCompleted ? 'Replay Tutorial' : 'Start Tutorial',
                  backgroundImage: '/assets/aistudio/toji_3c8ebd24.webp',
                  backgroundPositionClass: 'object-[50%_28%] origin-[50%_28%]',
                  onLaunch: startTutorialMatch,
                } satisfies AdditionalModeEntry,
                {
                  id: 'custom-match',
                  title: 'Custom Match',
                  description: 'Set your own rules for health, energy, draws, hand limit, and Turn 1 combat.',
                  kind: 'cpu',
                  kinds: ['cpu', 'online'],
                  metaLabel: 'CPU · Online',
                  backgroundImage: '/assets/aistudio/expert_3a4da72e.webp',
                  backgroundPositionClass: 'object-[50%_42%] origin-[50%_42%]',
                  actions: [
                    {
                      label: 'vs. CPU',
                      onClick: () => setAdditionalSubView('custom_cpu'),
                      variant: 'primary',
                    },
                    {
                      label: 'Online (P2P)',
                      onClick: () => setAdditionalSubView('custom_online'),
                      variant: 'secondary',
                    },
                  ],
                } satisfies AdditionalModeEntry,
              ]}
            />
          )
        ) : (
          <MatchSetupView
            savedDecks={savedDecks}
            hideStarterDecks={preferences.hideStarterDecks}
            onToggleHideStarterDecks={() =>
              onUpdatePreferences({ hideStarterDecks: !preferences.hideStarterDecks })
            }
            defaultCpuDifficulty={preferences.defaultCpuDifficulty}
            defaultTurnTimerEnabled={preferences.defaultTurnTimerEnabled}
            defaultTurnTimerSeconds={preferences.defaultTurnTimerSeconds}
            testMode={cpuTestMode}
            onToggleTestMode={() =>
              setCpuTestMode((prev) => {
                const next = !prev;
                persistCpuMatchSetup({ testMode: next });
                return next;
              })
            }
            onStartMatch={startCpuMatch}
            onHoverCard={handleHoverCard}
          />
        )}

        <CardZoomModal
          card={zoomedCard}
          cosmetics={
            zoomedCardState?.ownerId
              ? zoomedCardState.ownerId === opponentId
                ? peer.opponentCosmetics
                : localCosmetics
              : undefined
          }
          mode="play"
          onClose={() => setZoomedCardState(null)}
          quantityInDeck={0}
          isLeader={false}
          canAdd={false}
          onAdd={() => {}}
          onRemove={() => {}}
          onSetLeader={() => {}}
        />
      </>
    );
  }

  // =========================================================================
  // ACTIVE MATCH ARENA (Shared by CPU and Online Host/Guest)
  // =========================================================================
  const me = gameState.players[viewerId];
  const opp = gameState.players[opponentId];
  // Synchronously hold pre-combat HP on the very first render where combat resolves,
  // before useLayoutEffect runs, so CoreHealthZone never flashes the premature drop or a fake "+N" rebound.
  const syncHealthHold: Partial<Record<PlayerId, number>> = {};
  if (
    prevAnimStateRef.current &&
    prevAnimStateRef.current !== gameState &&
    preferences.showAttackAnimations &&
    preferences.reduceAnimations !== 'always'
  ) {
    const previewSteps = detectCombatSequences(prevAnimStateRef.current, gameState);
    const directStep = previewSteps.find((s) => s.isDirect);
    if (directStep) {
      const defId = directStep.defenderId;
      const prevHp = prevAnimStateRef.current.players[defId].coreHealth;
      const nextHp = gameState.players[defId].coreHealth;
      if (prevHp > nextHp) {
        syncHealthHold[defId] = prevHp;
      }
    }
  }
  const isPlayerTurn = gameState.activePlayerId === viewerId;
  const playerHasPriority = gameState.responseWindow?.priorityPlayerId === viewerId;
  const playerDefendingBlockers =
    gameState.phase === 'COMBAT_DECLARE_BLOCKERS' &&
    gameState.activePlayerId === opponentId &&
    !gameState.responseWindow;
  const playerCanBlockAnyAttacker =
    playerDefendingBlockers && hasAnyLegalBlocker(gameState, viewerId);
  const effectiveRules = getEffectiveRules(gameState);
  const isCustomMatch = Boolean(gameState.customRules);
  const activeHandLimit = effectiveRules.handSizeLimit;
  const activeCoreHealthMax = isTutorialMatch
    ? 10
    : gameState.customRules?.startingCoreHealth ?? STARTING_CORE_HEALTH;
  const activeOppCoreHealthMax = isTutorialMatch
    ? 8
    : gameState.customRules?.startingCoreHealth ?? STARTING_CORE_HEALTH;
  const activeEnergyCap = gameState.customRules ? gameState.customRules.energyCap : MAX_CORE_ENERGY;
  const needsHandLimitDiscard =
    isPlayerTurn &&
    gameState.phase === 'END' &&
    activeHandLimit !== null &&
    me.hand.length > activeHandLimit;

  const canActivateKyrieInDiscard =
    me.discardPile.includes('084') &&
    me.coreEnergy >= 1 &&
    me.usedKyrieOnTurnNumber !== gameState.turnNumber &&
    me.board.length > 0 &&
    (gameState.responseWindow ? playerHasPriority : isPlayerTurn || playerDefendingBlockers);

  const tutorialDialogue = isTutorialMatch
    ? getTutorialDialogue(tutorialSession, gameState)
    : null;
  const tutorialSpotlight = isTutorialMatch
    ? getTutorialSpotlight(tutorialSession, gameState)
    : null;

  const isHandCardPlayable = (cardId: CardId): boolean => {
    if (isTutorialMatch) {
      if (tutorialSpotlight?.kind !== 'hand_card' || tutorialSpotlight.cardId !== cardId) {
        return false;
      }
      if (cardId === '006') return false; // 006 is set, not played from hand
    }
    if (me.lockedHandCardIds.includes(cardId)) return false;
    const card = getCardById(cardId);
    if (!card) return false;

    if (card.type === 'Core Character') {
      return (
        isPlayerTurn &&
        gameState.phase === 'MAIN' &&
        !gameState.responseWindow &&
        me.board.length < MAX_BOARD_SLOTS &&
        card.cost !== null &&
        me.coreEnergy >= card.cost
      );
    }
    if (card.type === 'Character Form') {
      return false;
    }
    if (card.type === 'Reaction Card') {
      return false; // Must be Set first
    }
    if (card.type === 'Action Card') {
      return canPlayActionCardNow(gameState, viewerId, card);
    }
    return false;
  };

  const canSetCardFromHand = (cardId: CardId): boolean => {
    if (isTutorialMatch) {
      if (tutorialSpotlight?.kind !== 'hand_card' || tutorialSpotlight.cardId !== cardId) {
        return false;
      }
      if (cardId !== '006') return false;
    }
    if (!isPlayerTurn || gameState.phase !== 'MAIN' || gameState.responseWindow) return false;
    if (me.setRow.length >= MAX_SET_SLOTS) return false;
    if (me.lockedHandCardIds.includes(cardId)) return false;
    const card = getCardById(cardId);
    return Boolean(card && (card.type === 'Action Card' || card.type === 'Reaction Card'));
  };

  // Primary CTA button in Center Bar
  let primaryCta: { label: string; onClick: () => void; disabled?: boolean } | null = null;
  if (!gameState.winnerId && !gameState.pendingInteraction) {
    if (gameState.responseWindow) {
      if (playerHasPriority) {
        primaryCta = {
          label: 'Pass Priority',
          onClick: () => dispatch({ type: 'PASS_PRIORITY', playerId: viewerId }),
        };
      }
    } else if (playerCanBlockAnyAttacker) {
      primaryCta = {
        label: 'Confirm Blockers',
        onClick: () => dispatch({ type: 'CONFIRM_BLOCKERS', playerId: viewerId }),
      };
    } else if (isPlayerTurn) {
      if (gameState.phase === 'SETUP') {
        primaryCta = {
          label: 'Run Setup Step',
          onClick: () => dispatch({ type: 'ADVANCE_PHASE', playerId: viewerId }),
        };
      } else if (gameState.phase === 'DRAW') {
        primaryCta = {
          label: 'Draw Card',
          onClick: () => dispatch({ type: 'ADVANCE_PHASE', playerId: viewerId }),
        };
      } else if (gameState.phase === 'MAIN') {
        primaryCta = {
          label:
            gameState.turnNumber === 1 && !effectiveRules.allowTurnOneCombat
              ? 'End Turn (Turn 1)'
              : 'Go to Combat',
          onClick: () => dispatch({ type: 'ADVANCE_PHASE', playerId: viewerId }),
        };
      } else if (gameState.phase === 'COMBAT_DECLARE_ATTACKERS') {
        primaryCta = {
          label:
            gameState.pendingAttack.length > 0
              ? `Confirm Attackers (${gameState.pendingAttack.length})`
              : 'Skip Combat',
          onClick: () => dispatch({ type: 'CONFIRM_ATTACKERS', playerId: viewerId }),
        };
      } else if (gameState.phase === 'COMBAT_DAMAGE') {
        primaryCta = {
          label: 'Resolve Combat Damage',
          onClick: () => dispatch({ type: 'ADVANCE_PHASE', playerId: viewerId }),
        };
      } else if (gameState.phase === 'END' && needsHandLimitDiscard) {
        primaryCta = {
          label: 'Discard to End Turn',
          disabled: true,
          onClick: () => {},
        };
      }
    }
  }

  if (isTutorialMatch && primaryCta) {
    const ctaAllowed =
      tutorialSpotlight?.kind === 'phase_button' ||
      tutorialSpotlight?.kind === 'choice_block_or_skip' ||
      (tutorialSpotlight?.kind === 'choice_silver_eyes_or_attack' &&
        (gameState.phase === 'MAIN' ||
          (gameState.phase === 'COMBAT_DECLARE_ATTACKERS' && gameState.pendingAttack.length > 0)));
    if (!ctaAllowed) {
      primaryCta = { ...primaryCta, disabled: true };
    }
  }

  const exitMatch = () => {
    if (isOnlineMatch) {
      // Leaving an active unfinished WebRTC match forfeits and records a loss for the leaver
      if (
        !isCustomMatch &&
        gameState &&
        !gameState.winnerId &&
        !matchSessionRef.current.recorded
      ) {
        matchSessionRef.current.recorded = true;
        const durationSeconds = Math.max(
          1,
          Math.round((Date.now() - (matchSessionRef.current.startedAt || Date.now())) / 1000)
        );
        onRecordMatchResult({
          id: matchSessionRef.current.id || `match_${Date.now()}`,
          mode: 'online',
          result: 'loss',
          turns: gameState.turnNumber,
          durationSeconds,
          playerDeckId: peer.localDeckInfo?.id ?? `leader_${me.leaderId}`,
          playerDeckName: peer.localDeckInfo?.name ?? 'Online Deck',
          playerLeaderId: me.leaderId ?? null,
          opponentName: opp.name,
          opponentDeckName: peer.opponentInfo?.deckName ?? 'Opponent Deck',
          opponentLeaderId: opp.leaderId ?? null,
          playerFinalHealth: me.coreHealth,
          opponentFinalHealth: opp.coreHealth,
          cardsPlayed: matchSessionRef.current.cardsPlayed,
          coreDamageDealt: Math.max(
            matchSessionRef.current.coreDamageDealt,
            Math.max(0, STARTING_CORE_HEALTH - opp.coreHealth)
          ),
          charactersDefeated: matchSessionRef.current.charactersDefeated,
        });
      }
      peer.leaveRoom();
    } else {
      if (cpuActionTimerRef.current !== null) {
        window.clearTimeout(cpuActionTimerRef.current);
        cpuActionTimerRef.current = null;
      }
      if (cpuTapTimerRef.current !== null) {
        window.clearTimeout(cpuTapTimerRef.current);
        cpuTapTimerRef.current = null;
      }
      cpuActionBusyRef.current = false;
      setCpuActionLockCard(null);
      setCpuPreviewTappedId(null);
      cpuGameStateRef.current = null;
      cpuReplayRef.current = null;
      setCpuCompletedReplay(null);
      setCpuGameState(null);
      setCpuMatchConfig(null);
      if (isTutorialMatchRef.current) {
        setIsTutorialMatch(false);
        isTutorialMatchRef.current = false;
        const resetSess = createInitialTutorialSession();
        tutorialSessionRef.current = resetSess;
        setTutorialSession(resetSess);
        onChangePlayMode('additional');
      }
    }
  };
  exitMatchRef.current = exitMatch;

  const opponentDeckLabel = isOnlineMatch
    ? peer.opponentInfo?.deckName ?? 'Opponent Deck'
    : cpuMatchConfig?.cpuDeck.name ?? 'CPU Deck';

  // Slot-based layout for Opponent & Player boards/sets
  const oppBoardSlots = resolveSlotAssignments(opp.board, MAX_BOARD_SLOTS);
  const oppSetSlots = resolveSlotAssignments(opp.setRow, MAX_SET_SLOTS);
  const meBoardSlots = resolveSlotAssignments(me.board, MAX_BOARD_SLOTS);
  const meSetSlots = resolveSlotAssignments(me.setRow, MAX_SET_SLOTS);

  const activeCharChoiceKindMap = new Map<string, 'tap' | 'snap'>();
  const markCharChoice = (instanceId: string | undefined, kind: 'tap' | 'snap') => {
    if (instanceId) activeCharChoiceKindMap.set(instanceId, kind);
  };

  if (targeting?.source?.instanceId && (targeting.source.kind === 'tap' || targeting.source.kind === 'snap')) {
    markCharChoice(targeting.source.instanceId, targeting.source.kind);
  }
  if (
    cardModalRequest &&
    'instanceId' in cardModalRequest &&
    cardModalRequest.instanceId &&
    'abilityId' in cardModalRequest &&
    cardModalRequest.abilityId
  ) {
    const ch = me.board.find((c) => c.instanceId === cardModalRequest.instanceId);
    const eff = ch
      ? getActiveEffects(gameState, ch).find((e) => e.id === cardModalRequest.abilityId)
      : undefined;
    markCharChoice(cardModalRequest.instanceId, eff?.trigger === 'SNAP' ? 'snap' : 'tap');
  }
  if (
    isOnlineMatch &&
    peer.opponentChoosing &&
    peer.opponentChoosing.playerId === opponentId &&
    peer.opponentChoosing.sourceInstanceId &&
    (peer.opponentChoosing.kind === 'tap' || peer.opponentChoosing.kind === 'snap')
  ) {
    markCharChoice(peer.opponentChoosing.sourceInstanceId, peer.opponentChoosing.kind);
  }
  if (gameState.responseWindow) {
    const stackItems = [
      gameState.responseWindow.openedByAction,
      ...gameState.responseWindow.stack,
    ];
    for (const item of stackItems) {
      if (item.kind !== 'ACTIVATE_ABILITY' || !item.sourceInstanceId) continue;
      const ownerBoard = gameState.players[item.sourcePlayerId]?.board ?? [];
      const ch = ownerBoard.find((c) => c.instanceId === item.sourceInstanceId);
      const eff = ch && item.abilityId
        ? getActiveEffects(gameState, ch).find((e) => e.id === item.abilityId)
        : undefined;
      markCharChoice(item.sourceInstanceId, eff?.trigger === 'SNAP' ? 'snap' : 'tap');
    }
  }
  if (gameState.pendingInteraction && gameState.pendingInteraction.sourceCardId) {
    const inter = gameState.pendingInteraction;
    const ownerBoard = gameState.players[inter.playerId]?.board ?? [];
    const targetChar = inter.sourceInstanceId
      ? ownerBoard.find((c) => c.instanceId === inter.sourceInstanceId)
      : ownerBoard.find((c) => c.cardId === inter.sourceCardId);
    if (targetChar) {
      const targetEffects = getActiveEffects(gameState, targetChar);
      const isSnapOnly =
        targetEffects.some((e) => e.trigger === 'SNAP') &&
        !targetEffects.some((e) => e.trigger === 'TAP');
      markCharChoice(targetChar.instanceId, isSnapOnly ? 'snap' : 'tap');
    }
  }

  const modalBoardInstanceId =
    cardModalRequest && 'instanceId' in cardModalRequest ? cardModalRequest.instanceId : undefined;

  const localPreviewTappedInstanceId: string | null =
    preferences.showEnhancedAnimations && preferences.reduceAnimations !== 'always'
      ? (targeting?.source?.kind === 'tap' || targeting?.source?.kind === 'snap') &&
        targeting.source.instanceId
        ? targeting.source.instanceId
        : modalBoardInstanceId ?? localPendingTappedId ?? null
      : null;

  const localSetChoiceInstanceId =
    targeting?.source?.kind === 'play' && targeting.source.setInstanceId
      ? targeting.source.setInstanceId
      : cardModalRequest && !modalBoardInstanceId && cardModalRequest.setInstanceId
        ? cardModalRequest.setInstanceId
        : null;

  const localHandChoiceCardId =
    targeting?.source?.kind === 'play' && !targeting.source.setInstanceId
      ? targeting.source.cardId
      : cardModalRequest && !modalBoardInstanceId && !cardModalRequest.setInstanceId
        ? cardModalRequest.card.id
        : null;

  const pendingActionOrReactionCardId = (() => {
    const inter = gameState.pendingInteraction;
    if (!inter?.sourceCardId) return null;
    if (inter.preventionKind === 'SLEIGHT_OF_HAND' && inter.playerId === opponentId) {
      return null;
    }
    const def = getCardById(inter.sourceCardId);
    return def && (def.type === 'Action Card' || def.type === 'Reaction Card')
      ? inter.sourceCardId
      : null;
  })();

  const oppLinger = lingeringSetCards[opponentId];
  const meLinger = lingeringSetCards[viewerId];

  const pendingActionEnergyDeduction: number = (() => {
    if (resolvingLockCard && resolvingLockCard.energyCost !== null) {
      return resolvingLockCard.energyCost;
    }
    if (targeting?.source?.kind === 'play') {
      const def = getCardById(targeting.source.cardId);
      if (def) {
        if (def.type === 'Action Card') {
          return getActionCardCost(gameState, viewerId, def) ?? 0;
        }
        if (def.type === 'Reaction Card') {
          return def.cost ?? 0;
        }
      }
    }
    if (cardModalRequest && !modalBoardInstanceId) {
      const def = cardModalRequest.card;
      if (def.type === 'Action Card') {
        return getActionCardCost(gameState, viewerId, def) ?? 0;
      }
    }
    return 0;
  })();

  const displayedMyEnergy = Math.max(0, me.coreEnergy - pendingActionEnergyDeduction);
  const displayedOppEnergy = Math.max(0, opp.coreEnergy - (cpuActionLockCard?.energyCost ?? 0));

  const oppResolvingInfo: { slotIndex: number; cardId: CardId; label: string } | null =
    gameState.activeResolvingCard?.playerId === opponentId
      ? {
          slotIndex:
            gameState.activeResolvingCard.slotIndex ??
            pickFreeSlotIndex(opp.setRow, MAX_SET_SLOTS),
          cardId: gameState.activeResolvingCard.cardId,
          label: 'Resolving',
        }
      : cpuActionLockCard
        ? {
            slotIndex: cpuActionLockCard.slotIndex,
            cardId: cpuActionLockCard.cardId,
            label: 'Resolving',
          }
        : pendingActionOrReactionCardId && gameState.pendingInteraction?.playerId === opponentId
          ? {
              slotIndex: pickFreeSlotIndex(opp.setRow, MAX_SET_SLOTS),
              cardId: pendingActionOrReactionCardId,
              label: 'Thinking…',
            }
          : oppLinger
            ? {
                slotIndex: oppLinger.slotIndex,
                cardId: oppLinger.cardId,
                label: '',
              }
            : null;

  const meResolvingInfo: { slotIndex: number; cardId: CardId; label: string } | null =
    gameState.activeResolvingCard?.playerId === viewerId
      ? {
          slotIndex:
            gameState.activeResolvingCard.slotIndex ??
            pickFreeSlotIndex(me.setRow, MAX_SET_SLOTS),
          cardId: gameState.activeResolvingCard.cardId,
          label: 'Resolving',
        }
      : resolvingLockCard && !resolvingLockCard.setInstanceId
        ? {
            slotIndex:
              resolvingLockCard.slotIndex ?? pickFreeSlotIndex(me.setRow, MAX_SET_SLOTS),
            cardId: resolvingLockCard.cardId,
            label: 'Resolving',
          }
        : localHandChoiceCardId
          ? {
              slotIndex:
                pendingActionSlotRef.current ??
                targeting?.source?.slotIndex ??
                pickFreeSlotIndex(me.setRow, MAX_SET_SLOTS),
              cardId: localHandChoiceCardId,
              label: 'Choosing…',
            }
          : pendingActionOrReactionCardId && gameState.pendingInteraction?.playerId === viewerId
            ? {
                slotIndex: pickFreeSlotIndex(me.setRow, MAX_SET_SLOTS),
                cardId: pendingActionOrReactionCardId,
                label: 'Choosing…',
              }
            : meLinger
              ? {
                  slotIndex: meLinger.slotIndex,
                  cardId: meLinger.cardId,
                  label: '',
                }
              : null;

  const opponentIsThinking = Boolean(
    !gameState.winnerId &&
      ((gameState.pendingInteraction && gameState.pendingInteraction.playerId === opponentId) ||
        (isOnlineMatch && peer.opponentChoosing?.playerId === opponentId))
  );

  // Hand-to-zone selection & drag-and-drop helpers
  const activeHandCardId =
    draggedHandCard?.cardId ??
    (selectedHandIdx !== null ? me.hand[selectedHandIdx] ?? null : null);
  const activeHandCard = activeHandCardId ? getCardById(activeHandCardId) ?? null : null;
  const activeHandPlayable = activeHandCardId ? isHandCardPlayable(activeHandCardId) : false;
  const activeHandSettable = activeHandCardId ? canSetCardFromHand(activeHandCardId) : false;

  const canPlaceCharacterInEmptySlot = Boolean(
    !targeting &&
      !gameState.winnerId &&
      !gameState.pendingInteraction &&
      activeHandCard?.type === 'Core Character' &&
      activeHandPlayable
  );

  const canPlaceInEmptySetSlot = Boolean(
    !targeting &&
      !gameState.winnerId &&
      !gameState.pendingInteraction &&
      activeHandCard &&
      (activeHandCard.type === 'Action Card' || activeHandCard.type === 'Reaction Card') &&
      (activeHandPlayable || activeHandSettable)
  );

  const resolvedSetPlacementAction: 'PLAY' | 'SET' | null = (() => {
    if (!canPlaceInEmptySetSlot || !activeHandCard) return null;
    if (activeHandCard.type === 'Reaction Card') return 'SET';
    if (!draggedHandCard && handPlaceIntent === 'SET' && activeHandSettable) return 'SET';
    if (activeHandPlayable) return 'PLAY';
    if (activeHandSettable) return 'SET';
    return null;
  })();

  const placeIntoSetSlot = (slotIdx: number, explicitCardId?: CardId) => {
    const targetCard = explicitCardId ? getCardById(explicitCardId) ?? null : activeHandCard;
    if (!targetCard) return;
    const playable = explicitCardId ? isHandCardPlayable(explicitCardId) : activeHandPlayable;
    const settable = explicitCardId ? canSetCardFromHand(explicitCardId) : activeHandSettable;
    const action: 'PLAY' | 'SET' | null =
      targetCard.type === 'Reaction Card'
        ? settable
          ? 'SET'
          : null
        : !explicitCardId && !draggedHandCard && handPlaceIntent === 'SET' && settable
          ? 'SET'
          : playable
            ? 'PLAY'
            : settable
              ? 'SET'
              : null;
    if (!action) return;
    dragActiveRef.current = false;
    setDraggedHandCard(null);
    if (action === 'SET') {
      dispatch({
        type: 'SET_CARD',
        playerId: viewerId,
        cardId: targetCard.id,
        slotIndex: slotIdx,
      });
    } else {
      handlePlayActionCard(targetCard, slotIdx);
    }
  };

  const placeCharacterIntoSlot = (slotIdx: number, explicitCardId?: CardId) => {
    const targetCard = explicitCardId ? getCardById(explicitCardId) ?? null : activeHandCard;
    const playable = explicitCardId ? isHandCardPlayable(explicitCardId) : activeHandPlayable;
    if (!targetCard || targetCard.type !== 'Core Character' || !playable) {
      return;
    }
    dragActiveRef.current = false;
    setDraggedHandCard(null);
    dispatch({
      type: 'PLAY_CORE_CHARACTER',
      playerId: viewerId,
      cardId: targetCard.id,
      slotIndex: slotIdx,
    });
  };

  touchDragContextRef.current = {
    viewerId,
    isCoreCharCard: (cid) => getCardById(cid)?.type === 'Core Character',
    isActionOrReactionCard: (cid) => {
      const t = getCardById(cid)?.type;
      return t === 'Action Card' || t === 'Reaction Card';
    },
    meBoardSlots,
    meSetSlots,
    placeCharacterIntoSlot,
    placeIntoSetSlot,
  };

  const canToggleTimerInMatch = !isOnlineMatch || peer.role === 'host';
  const currentTurnTimerLimit = gameState.turnTimerSeconds ?? null;
  const isTurnTimerActive = Boolean(currentTurnTimerLimit);
  if (currentTurnTimerLimit) {
    lastConfiguredTimerRef.current = sanitizeTurnTimerSeconds(currentTurnTimerLimit);
  }

  const applyMatchTimerSeconds = (nextSeconds: number | null) => {
    if (nextSeconds) {
      lastConfiguredTimerRef.current = sanitizeTurnTimerSeconds(nextSeconds);
    }
    if (isOnlineMatch) {
      if (peer.role === 'host') {
        peer.setHostTurnTimer(nextSeconds);
      }
    } else {
      setCpuMatchConfig((prev) => (prev ? { ...prev, turnTimerSeconds: nextSeconds } : prev));
      setCpuRemainingSeconds(nextSeconds);
      dispatch({
        type: 'SET_TURN_TIMER',
        playerId: viewerId,
        turnTimerSeconds: nextSeconds,
      });
    }
  };

  const handleToggleMatchTimer = () => {
    const nextSeconds = isTurnTimerActive
      ? null
      : lastConfiguredTimerRef.current || preferences.defaultTurnTimerSeconds || DEFAULT_TURN_TIMER_SECONDS;
    applyMatchTimerSeconds(nextSeconds);
  };

  const handleStepMatchTimer = (deltaSeconds: number) => {
    const base =
      currentTurnTimerLimit ??
      lastConfiguredTimerRef.current ??
      preferences.defaultTurnTimerSeconds;
    const next = Math.max(
      MIN_TURN_TIMER_SECONDS,
      Math.min(MAX_TURN_TIMER_SECONDS, base + deltaSeconds)
    );
    applyMatchTimerSeconds(next);
  };

  const motionReducedPref =
    preferences.reduceAnimations === 'always'
      ? 'always'
      : preferences.reduceAnimations === 'never'
        ? 'never'
        : 'user';

  // Battle Screen Layout & Sizing preferences (auto-fitted to viewport & zoom with zero scroll/clip)
  const battleScale = preferences.battleScale;
  const { rootHeight, arenaWidth, arenaHeight, centerBarHeight } = layoutMetrics;

  const baseHandW = Math.max(38, Math.min(86, rootHeight * 0.088));
  const maxSafeHandW = Math.max(36, Math.min(132, Math.floor((rootHeight * 0.25) / 1.4)));
  const handCardWidthPx = Math.max(
    34,
    Math.min(maxSafeHandW, Math.round(baseHandW * (battleScale.handCardScale / 100)))
  );

  const sideRel = isCompactMobile ? 1 : battleScale.sideZonesScale / 100;
  const charRel = isCompactMobile ? 1 : battleScale.characterScale / 100;
  const arRel = isCompactMobile ? 1 : battleScale.actionZoneScale / 100;
  const midRel = Math.max(charRel, arRel);

  const rowGapPx = isCompactLandscape ? 2 : isMobilePortrait ? 4 : arenaHeight < 360 ? 4 : arenaHeight < 500 ? 6 : 8;
  const barGapPx = isCompactLandscape ? 2 : isMobilePortrait ? 4 : arenaHeight < 360 ? 4 : arenaHeight < 500 ? 6 : 10;
  const colGapPx = isCompactMobile ? 3 : arenaWidth < 540 ? 4 : arenaWidth < 780 ? 8 : 12;

  const totalColUnits = 2 * sideRel + 4 * midRel;
  const arRowUnitH = 1.4 * Math.max(sideRel, arRel);
  const charRowUnitH = 1.4 * Math.max(sideRel, charRel);
  const totalRowUnits = 2 * arRowUnitH + 2 * charRowUnitH;

  const availArenaW = Math.max(200, arenaWidth - 2);
  const availArenaH = Math.max(
    120,
    arenaHeight - centerBarHeight - 2 * barGapPx - 2 * rowGapPx - 2
  );
  const maxUByWidth = (availArenaW - 5 * colGapPx) / totalColUnits;
  const maxUByHeight = availArenaH / totalRowUnits;
  const fitU = Math.max(22, Math.min(maxUByWidth, maxUByHeight));
  const baseTargetU = Math.min(fitU, 128);
  const unitW = Math.max(22, Math.min(fitU, baseTargetU));

  const sideColPx = Math.floor(unitW * sideRel);
  const midColPx = Math.floor(unitW * midRel);
  const charCardPx = Math.floor(unitW * charRel);
  const arCardPx = Math.floor(unitW * arRel);
  const playmatWidthPx = 2 * sideColPx + 4 * midColPx + 5 * colGapPx;
  const unifiedGridCols = `${sideColPx}px ${midColPx}px ${midColPx}px ${midColPx}px ${midColPx}px ${sideColPx}px`;
  const hudZoomStyle: React.CSSProperties =
    !isCompactMobile && battleScale.hudScale !== 100
      ? { zoom: battleScale.hudScale / 100 }
      : {};
  const costBubbleSizeClass =
    handCardWidthPx < 54
      ? 'h-5 min-w-5 px-1 text-[10px] -top-1.5 -left-1.5'
      : handCardWidthPx < 70
        ? 'h-6 min-w-6 px-1.5 text-xs -top-2 -left-2'
        : 'h-[30px] min-w-[30px] px-1.5 text-[13px] -top-2.5 -left-2.5';

  // Overlapping / fanned hand geometry for mobile portrait & compact landscape overlay
  const mobileHandCount = me.hand.length;
  const fannedCardW = (() => {
    if (isCompactLandscape) {
      // Full-width bottom overlay fan: large readable cards without crowding
      const availW = Math.max(240, viewportSize.width - 36);
      const availH = Math.max(88, Math.min(138, Math.floor(viewportSize.height * 0.34)));
      const byH = Math.floor(availH / 1.4);
      const byW = mobileHandCount <= 1 ? 94 : Math.floor(availW / Math.max(4.5, Math.min(mobileHandCount * 0.85, 8.5)));
      return Math.max(60, Math.min(92, byH, Math.max(64, byW)));
    }
    // Mobile portrait: generous readable cards in a single overlapping fan with zero horizontal clipping
    const availW = Math.max(220, handTraySize.width - 20);
    const maxByH = Math.floor(Math.max(76, Math.min(124, rootHeight * 0.145)) / 1.4);
    const target = Math.min(82, maxByH, Math.floor(availW * 0.235));
    return Math.max(56, target);
  })();
  const fannedCardH = Math.round(fannedCardW * 1.4);
  const fannedStageHeight = isCompactLandscape ? fannedCardH + 22 : fannedCardH + 24;

  const getFannedCardLayout = (idx: number, count: number) => {
    const stageW =
      isCompactLandscape && handTraySize.width < 260
        ? Math.max(280, viewportSize.width - 40)
        : handTraySize.width;
    const sidePad = isMobilePortrait ? 12 : 16;
    const usableW = Math.max(fannedCardW, stageW - sidePad * 2);
    const naturalGap = isCompactLandscape ? (count <= 6 ? 10 : 6) : count <= 4 ? 8 : 4;
    const naturalW = count * fannedCardW + Math.max(0, count - 1) * naturalGap;
    const step =
      count <= 1
        ? 0
        : naturalW <= usableW
          ? fannedCardW + naturalGap
          : (usableW - fannedCardW) / (count - 1);
    const totalFanW = count <= 1 ? fannedCardW : fannedCardW + step * (count - 1);
    const startX = (stageW - totalFanW) / 2;
    const mid = (count - 1) / 2;
    const norm = mid > 0 ? (idx - mid) / mid : 0; // -1 .. 1
    const maxRot = isCompactLandscape ? Math.min(2.5, Math.max(0, (count - 1) * 0.5)) : Math.min(6, Math.max(0, (count - 1) * 1.1));
    const archDrop = isCompactLandscape ? 0 : Math.round(norm * norm * Math.min(8, count * 1.1));
    return {
      leftPx: startX + idx * step,
      topPx: (isCompactLandscape ? 12 : 16) + archDrop,
      rotateDeg: norm * maxRot,
      zIndex: idx + 1,
    };
  };

  // Attacker index badges (#1, #2, ...) and projected incoming damage for multi-blocker clarity
  const attackerNumberMap = new Map<string, number>();
  gameState.pendingAttack.forEach((entry, index) => {
    attackerNumberMap.set(entry.attackerInstanceId, index + 1);
  });
  const totalAssignedBlockers = gameState.pendingAttack.reduce(
    (acc, a) => acc + a.blockerInstanceIds.length,
    0
  );
  const projectedBlockDamageMap = new Map<string, number>();
  {
    const atkBoard = gameState.players[gameState.activePlayerId].board;
    const defBoard = gameState.players[getOpponentId(gameState.activePlayerId)].board;
    for (const entry of gameState.pendingAttack) {
      if (entry.blockerInstanceIds.length === 0) continue;
      const atkChar = atkBoard.find((c) => c.instanceId === entry.attackerInstanceId);
      if (!atkChar) continue;
      let remAtkDmg = entry.damageToBlockerPrevented ? 0 : getCombatDamageValue(gameState, atkChar);
      const blks = entry.blockerInstanceIds
        .map((bid) => defBoard.find((c) => c.instanceId === bid))
        .filter((c): c is BoardCharacter => Boolean(c));
      blks.forEach((blk, blkIdx) => {
        if (remAtkDmg <= 0) return;
        const alreadyProj = projectedBlockDamageMap.get(blk.instanceId) ?? 0;
        const remDef = Math.max(0, getRemainingDefense(gameState, blk) - alreadyProj);
        const isLast = blkIdx === blks.length - 1;
        const taken = isLast ? remAtkDmg : Math.min(remAtkDmg, remDef);
        projectedBlockDamageMap.set(blk.instanceId, alreadyProj + taken);
        remAtkDmg -= taken;
      });
    }
  }

  return (
    <MotionConfig reducedMotion={motionReducedPref}>
    <div
      ref={rootContainerRef}
      className="relative mx-auto flex h-[calc(100dvh-45px)] sm:h-[calc(100dvh-53px)] [@media(max-height:520px)]:h-[calc(100dvh-41px)] max-w-[1640px] items-stretch gap-1.5 sm:gap-2 overflow-hidden p-1 sm:px-4 sm:py-1.5"
    >
      {/* Card Info: Left Sidebar on Desktop, Dismissible Bottom Sheet on Mobile Portrait & Compact Landscape */}
      <BattleCardInfoPanel
        cardId={inspectedPanelCard?.cardId ?? null}
        boardChar={
          inspectedPanelCard?.instanceId
            ? (gameState.players.player1.board.find(
                (c) => c.instanceId === inspectedPanelCard.instanceId
              ) ??
              gameState.players.player2.board.find(
                (c) => c.instanceId === inspectedPanelCard.instanceId
              ) ??
              null)
            : null
        }
        gameState={gameState}
        cosmetics={
          inspectedPanelCard?.ownerId
            ? cosmeticsByPlayer[inspectedPanelCard.ownerId]
            : undefined
        }
        collapsed={cardInfoCollapsed}
        onToggleCollapse={() => setCardInfoCollapsed((prev) => !prev)}
        onZoomCard={(cid) =>
          setZoomedCardState({ cardId: cid, ownerId: inspectedPanelCard?.ownerId })
        }
        mobileSheet={isCompactMobile}
        mobileOpen={mobileInfoOpen}
        onCloseMobile={() => setMobileInfoOpen(false)}
      />

      {/* Right Main Battle Column: Top Bar + (Arena + Hand Dock stacked vertically on portrait/desktop, side-by-side on compact landscape) */}
      <div
        ref={battleColumnRef}
        className="relative flex min-w-0 flex-1 flex-col justify-between gap-1 sm:gap-1.5 overflow-hidden"
      >
      <BattleAnimationLayer
        flights={cardFlights}
        formifyBursts={formifyBursts}
        disintegrations={disintegrations}
        targetBrackets={targetBrackets}
        attackActors={attackActors}
        attackImpacts={attackImpacts}
        coreZaps={coreZaps}
        speed={preferences.reduceAnimations === 'always' ? 'off' : preferences.cardMoveSpeed}
        cosmeticsByPlayer={cosmeticsByPlayer}
        performanceOptimization={preferences.performanceOptimization}
      />

      <AnimatePresence>
        {tutorRevealBanner && (
          <TutorRevealBannerOverlay
            key={`tutor_${tutorRevealBanner.id}`}
            playerName={tutorRevealBanner.playerName}
            cardIds={tutorRevealBanner.cardIds}
            sourceCardName={tutorRevealBanner.sourceCardName}
            cosmetics={cosmeticsByPlayer[tutorRevealBanner.playerId]}
            onDismiss={() => {
              if (tutorRevealTimerRef.current !== null) {
                window.clearTimeout(tutorRevealTimerRef.current);
                tutorRevealTimerRef.current = null;
              }
              setTutorRevealBanner(null);
            }}
          />
        )}
      </AnimatePresence>

      <DialogueBanner
        dialogue={tutorialDialogue}
        onContinue={handleTutorialContinue}
        offsetTop={Boolean(tutorRevealBanner)}
      />

      {/* Compact Match Top Bar: Opponent Hand + Inline Turn/Phase (landscape) + Controls */}
      {isCompactMobile ? (
        <div
          className={`relative z-30 flex shrink-0 items-center justify-between gap-1.5 rounded-xl border border-[#14394f] bg-[#061c2a] ${
            isCompactLandscape ? 'h-[34px] px-2 py-0.5' : 'px-2 py-0.5'
          }`}
        >
          {/* Compact Opponent Summary */}
          <div
            data-zone-anchor={`${opponentId}:hand`}
            className="flex min-w-0 items-center gap-1.5 shrink"
          >
            <span
              className={`flex shrink-0 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300 ${
                isCompactLandscape ? 'h-6 w-6' : 'h-7 w-7'
              }`}
            >
              {isOnlineMatch ? <Globe className="h-3.5 w-3.5" /> : <Cpu className="h-3.5 w-3.5" />}
            </span>
            <div className="min-w-0 flex items-center gap-1.5">
              {isCompactLandscape ? (
                <>
                  <span className="max-w-[140px] truncate text-xs font-bold text-white leading-none">
                    {opp.name}
                    {isOnlineMatch && peer.roomCode ? ` · ${peer.roomCode}` : ''}
                  </span>
                  <span className="rounded bg-rose-500/15 border border-rose-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200 tabular-nums leading-none whitespace-nowrap">
                    Hand: {opp.hand.length}
                  </span>
                </>
              ) : (
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-bold text-white leading-tight">
                    {opp.name}
                    {isOnlineMatch && peer.roomCode ? ` · ${peer.roomCode}` : ''}
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-rose-200/80 tabular-nums leading-tight">
                    <span>Hand: {opp.hand.length}</span>
                    {isTurnTimerActive && activeRemainingSeconds !== null && !gameState.winnerId && (
                      <span
                        className={`inline-flex items-center gap-0.5 font-mono font-bold ${
                          activeRemainingSeconds <= 15 ? 'text-rose-300' : 'text-sky-200'
                        }`}
                      >
                        · <Timer className="h-2.5 w-2.5" />
                        {formatTimerClock(activeRemainingSeconds)}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Merged Compact Landscape Turn / Active Player / Phase / Timer Strip */}
          {isCompactLandscape && (
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="inline-flex h-[22px] items-center rounded-md border border-sky-500/30 bg-[#0a2d42] px-1.5 font-mono text-[10px] font-bold text-sky-200 tabular-nums leading-none">
                T{gameState.turnNumber}
              </span>
              <span
                className={`inline-flex h-[22px] items-center rounded-md border px-2 text-[10px] font-bold leading-none whitespace-nowrap ${
                  isPlayerTurn
                    ? 'border-sky-400/40 bg-sky-500/20 text-sky-200'
                    : 'border-rose-400/40 bg-rose-500/20 text-rose-200'
                }`}
              >
                {isPlayerTurn ? 'Your Turn' : opp.name}
              </span>
              <span className="hidden min-[620px]:inline-flex h-[22px] items-center rounded-md bg-sky-500/15 border border-sky-400/30 px-2 text-[10px] font-semibold text-sky-100 leading-none whitespace-nowrap">
                {PHASE_STEPS.find((s) => s.id === gameState.phase)?.label ?? gameState.phase}
              </span>
              {isTurnTimerActive && activeRemainingSeconds !== null && !gameState.winnerId && (
                <span
                  aria-label="Turn time remaining"
                  className={`inline-flex h-[22px] items-center gap-1 rounded-md border px-1.5 font-mono text-[10px] font-bold tabular-nums leading-none ${
                    activeRemainingSeconds <= 15
                      ? 'border-rose-400/70 bg-rose-500/25 text-rose-100'
                      : 'border-sky-400/35 bg-[#0a2d42] text-sky-100'
                  }`}
                >
                  <Timer className="h-2.5 w-2.5 shrink-0" />
                  {formatTimerClock(activeRemainingSeconds)}
                </span>
              )}
            </div>
          )}

          {/* Mobile Icon Row + Overflow Menu */}
          <div className="flex shrink-0 items-center gap-0.5">
            {isOnlineMatch && peer.status === 'disconnected' && (
              <span
                className={`inline-flex items-center justify-center rounded-lg border border-rose-500/50 bg-rose-500/15 px-2 text-rose-200 ${
                  isCompactLandscape ? 'h-[28px]' : 'h-[44px]'
                }`}
                title="Disconnected"
                aria-label="Disconnected"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
              </span>
            )}

            {isOnlineMatch && peer.role === 'host' && peer.rematchRequestedByGuest && (
              <button
                type="button"
                onClick={() => peer.startOnlineMatch()}
                className={`inline-flex items-center rounded-lg bg-emerald-500 px-2.5 text-xs font-bold text-slate-950 whitespace-nowrap ${
                  isCompactLandscape ? 'h-[28px]' : 'min-h-[44px]'
                }`}
              >
                Rematch
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileInfoOpen(true)}
              aria-label="Open Card Info"
              title="Card Info"
              className={`inline-flex items-center justify-center rounded-lg border transition-colors ${
                isCompactLandscape ? 'h-[28px] w-[32px]' : 'h-[44px] w-[44px]'
              } ${
                mobileInfoOpen
                  ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                  : 'border-transparent text-sky-200 hover:bg-[#0b2a3e] hover:text-white'
              }`}
            >
              <BookOpen className={isCompactLandscape ? 'h-4 w-4' : 'h-4.5 w-4.5'} />
            </button>

            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                setQuickPrefsOpen(false);
                setLogOpen((v) => !v);
              }}
              aria-label={`Battle Log (${gameState.log.length} entries)`}
              title="Battle Log"
              className={`relative inline-flex items-center justify-center rounded-lg border transition-colors ${
                isCompactLandscape ? 'h-[28px] w-[32px]' : 'h-[44px] w-[44px]'
              } ${
                logOpen
                  ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                  : 'border-transparent text-sky-200 hover:bg-[#0b2a3e] hover:text-white'
              }`}
            >
              <ScrollText className={isCompactLandscape ? 'h-4 w-4' : 'h-4.5 w-4.5'} />
              {gameState.log.length > 0 && (
                <span
                  className={`absolute rounded-full bg-sky-400 ${
                    isCompactLandscape ? 'right-1 top-1 h-1.5 w-1.5' : 'right-1.5 top-2 h-2 w-2'
                  }`}
                  aria-hidden="true"
                />
              )}
            </button>

            <div ref={moreMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setLogOpen(false);
                  setQuickPrefsOpen(false);
                  setMoreMenuOpen((v) => !v);
                }}
                aria-label="More match controls"
                aria-expanded={moreMenuOpen}
                title="More"
                className={`inline-flex items-center justify-center rounded-lg border transition-colors ${
                  isCompactLandscape ? 'h-[28px] w-[32px]' : 'h-[44px] w-[44px]'
                } ${
                  moreMenuOpen
                    ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                    : 'border-transparent text-sky-200 hover:bg-[#0b2a3e] hover:text-white'
                }`}
              >
                <MoreHorizontal className={isCompactLandscape ? 'h-4 w-4' : 'h-5 w-5'} />
              </button>

              {moreMenuOpen && (
                <div className="absolute right-0 top-full z-50 mt-1 w-60 rounded-xl border border-[#1b4965] bg-[#061c2a]/98 p-1.5 shadow-2xl backdrop-blur-md">
                  {canToggleTimerInMatch ? (
                    <div className="flex items-center justify-between gap-1 rounded-lg px-2 py-1 hover:bg-[#0a293d]">
                      <button
                        type="button"
                        onClick={handleToggleMatchTimer}
                        className="flex min-h-[44px] flex-1 items-center gap-2 text-left text-xs font-medium text-sky-100"
                      >
                        {isTurnTimerActive ? (
                          <Timer className="h-4 w-4 text-sky-300 shrink-0" />
                        ) : (
                          <TimerOff className="h-4 w-4 text-slate-400 shrink-0" />
                        )}
                        <span className="tabular-nums">
                          {isTurnTimerActive && currentTurnTimerLimit
                            ? `Timer: ${formatTurnTimer(currentTurnTimerLimit)}`
                            : 'Timer: Off'}
                        </span>
                      </button>
                      {isTurnTimerActive && currentTurnTimerLimit && (
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={currentTurnTimerLimit <= MIN_TURN_TIMER_SECONDS}
                            onClick={() => handleStepMatchTimer(-TURN_TIMER_STEP_SECONDS)}
                            className="inline-flex h-[36px] w-[36px] items-center justify-center rounded-md border border-[#1f4b66] text-sky-200 disabled:opacity-35"
                            aria-label="Decrease turn timer by 30 seconds"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={currentTurnTimerLimit >= MAX_TURN_TIMER_SECONDS}
                            onClick={() => handleStepMatchTimer(TURN_TIMER_STEP_SECONDS)}
                            className="inline-flex h-[36px] w-[36px] items-center justify-center rounded-md border border-[#1f4b66] text-sky-200 disabled:opacity-35"
                            aria-label="Increase turn timer by 30 seconds"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex min-h-[44px] items-center gap-2 rounded-lg px-2 text-xs text-sky-200/75 tabular-nums">
                      {isTurnTimerActive ? (
                        <Timer className="h-4 w-4 text-sky-400" />
                      ) : (
                        <TimerOff className="h-4 w-4 text-sky-200/50" />
                      )}
                      Host Timer:{' '}
                      {isTurnTimerActive && currentTurnTimerLimit
                        ? formatTurnTimer(currentTurnTimerLimit)
                        : 'Off'}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleToggleMusicMute}
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg px-2 text-left text-xs font-medium text-sky-100 hover:bg-[#0a293d]"
                  >
                    <span className="flex items-center gap-2">
                      {isMusicMutedState ? (
                        <VolumeX className="h-4 w-4 text-rose-300" />
                      ) : (
                        <Volume2 className="h-4 w-4 text-sky-300" />
                      )}
                      Music
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        isMusicMutedState
                          ? 'bg-rose-500/20 text-rose-200'
                          : 'bg-sky-500/25 text-sky-200'
                      }`}
                    >
                      {isMusicMutedState ? 'MUTED' : 'ON'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setLogOpen(false);
                      setQuickPrefsOpen((v) => !v);
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-2 text-left text-xs font-medium text-sky-100 hover:bg-[#0a293d]"
                  >
                    <SlidersHorizontal className="h-4 w-4 text-sky-300" />
                    Quick Preferences
                  </button>

                  <div className="my-1 border-t border-[#14394f]" />

                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      if (isMatchInProgress) {
                        setConfirmExitMatchOpen(true);
                      } else {
                        exitMatch();
                      }
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-2 text-left text-xs font-semibold text-rose-300 hover:bg-rose-500/15"
                  >
                    <Flag className="h-4 w-4" />
                    {isOnlineMatch ? 'Leave Room' : 'End Game'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div
          style={hudZoomStyle}
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-[#14394f] bg-[#061c2a] px-3 py-1.5"
        >
          {/* Opponent Status & Face-Down Hand */}
          <div data-zone-anchor={`${opponentId}:hand`} className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300">
                {isOnlineMatch ? <Globe className="h-3.5 w-3.5" /> : <Cpu className="h-3.5 w-3.5" />}
              </span>
              <div>
                <div className="text-xs font-bold text-white leading-tight">
                  {opp.name} · {opponentDeckLabel}
                  {isOnlineMatch && peer.roomCode ? ` · Room ${peer.roomCode}` : ''}
                </div>
                <div className="text-[10px] text-rose-200/75 tabular-nums">
                  Hand: {opp.hand.length} cards
                </div>
              </div>
            </div>

            <div className="hidden sm:flex items-center -space-x-2 pl-2">
              {opp.hand.slice(0, 7).map((_, idx) => (
                <img
                  key={idx}
                  src={CARD_BACK_IMAGE_URL}
                  alt={`${opp.name} hidden hand card`}
                  className="h-7 w-5 rounded border border-rose-500/40 object-cover shadow"
                />
              ))}
              {opp.hand.length > 7 && (
                <span className="pl-2.5 font-mono text-[11px] font-bold text-rose-200 tabular-nums">
                  +{opp.hand.length - 7}
                </span>
              )}
            </div>
          </div>

          {/* Right Arena Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {isOnlineMatch && peer.status === 'disconnected' && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-rose-500/50 bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-200">
                <ShieldAlert className="h-3.5 w-3.5" />
                Disconnected
              </span>
            )}

            {isOnlineMatch && peer.role === 'host' && peer.rematchRequestedByGuest && (
              <button
                type="button"
                onClick={() => peer.startOnlineMatch()}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-xs font-bold text-slate-950 hover:bg-emerald-400 whitespace-nowrap"
              >
                Accept Rematch
              </button>
            )}

            {canToggleTimerInMatch ? (
              <div className="inline-flex items-center rounded-lg border border-[#1f4b66] bg-[#041520]/80 p-0.5">
                <button
                  type="button"
                  onClick={handleToggleMatchTimer}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    isTurnTimerActive
                      ? 'bg-sky-500/20 text-sky-200'
                      : 'text-sky-200/80 hover:text-white'
                  }`}
                  title={
                    isOnlineMatch
                      ? 'Host control: Toggle turn timer for both players'
                      : 'Toggle turn timer on or off'
                  }
                >
                  {isTurnTimerActive ? (
                    <Timer className="h-3.5 w-3.5" />
                  ) : (
                    <TimerOff className="h-3.5 w-3.5" />
                  )}
                  {isTurnTimerActive && currentTurnTimerLimit
                    ? formatTurnTimer(currentTurnTimerLimit)
                    : 'Timer: Off'}
                </button>
                {isTurnTimerActive && currentTurnTimerLimit && (
                  <div className="ml-0.5 flex items-center border-l border-[#1f4b66] pl-0.5">
                    <button
                      type="button"
                      disabled={currentTurnTimerLimit <= MIN_TURN_TIMER_SECONDS}
                      onClick={() => handleStepMatchTimer(-TURN_TIMER_STEP_SECONDS)}
                      className="inline-flex h-5 w-5 items-center justify-center rounded text-sky-200/85 hover:bg-[#0c2d42] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                      aria-label="Decrease turn timer by 30 seconds"
                      title="-30 seconds"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={currentTurnTimerLimit >= MAX_TURN_TIMER_SECONDS}
                      onClick={() => handleStepMatchTimer(TURN_TIMER_STEP_SECONDS)}
                      className="inline-flex h-5 w-5 items-center justify-center rounded text-sky-200/85 hover:bg-[#0c2d42] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                      aria-label="Increase turn timer by 30 seconds"
                      title="+30 seconds"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <span
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#14394f] bg-[#041520]/80 px-2.5 py-1 text-xs font-medium text-sky-200/75 whitespace-nowrap tabular-nums"
                title="Turn timer is controlled by the room host"
              >
                {isTurnTimerActive ? (
                  <Timer className="h-3.5 w-3.5 text-sky-400" />
                ) : (
                  <TimerOff className="h-3.5 w-3.5 text-sky-200/50" />
                )}
                Host Timer:{' '}
                {isTurnTimerActive && currentTurnTimerLimit
                  ? formatTurnTimer(currentTurnTimerLimit)
                  : 'Off'}
              </span>
            )}

            <button
              type="button"
              onClick={handleToggleMusicMute}
              className={`inline-flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-lg border transition-colors ${
                isMusicMutedState
                  ? 'border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                  : 'border-[#1f4b66] bg-[#041520]/80 text-sky-200/85 hover:bg-[#0c2d42] hover:text-white'
              }`}
              aria-label={isMusicMutedState ? 'Unmute music' : 'Mute music'}
              title={isMusicMutedState ? 'Unmute music' : 'Mute music'}
              aria-pressed={isMusicMutedState}
            >
              {isMusicMutedState ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setLogOpen(false);
                setQuickPrefsOpen((v) => !v);
              }}
              className={`inline-flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-lg border transition-colors ${
                quickPrefsOpen
                  ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                  : 'border-[#1f4b66] bg-[#041520]/80 text-sky-200/85 hover:bg-[#0c2d42] hover:text-white'
              }`}
              aria-label="Quick Preferences"
              title="Quick Preferences"
              aria-pressed={quickPrefsOpen}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setQuickPrefsOpen(false);
                setLogOpen((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                logOpen
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-[#1f4b66] text-sky-200/80 hover:text-white'
              }`}
            >
              <ScrollText className="h-3.5 w-3.5" />
              Log ({gameState.log.length})
            </button>

            <button
              type="button"
              onClick={() => {
                if (isMatchInProgress) {
                  setConfirmExitMatchOpen(true);
                } else {
                  exitMatch();
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f4b66] px-2.5 py-1 text-xs font-medium text-sky-200/80 hover:border-rose-400/60 hover:text-rose-200 whitespace-nowrap"
            >
              <Flag className="h-3.5 w-3.5" />
              {isOnlineMatch ? 'Leave Room' : 'End Game'}
            </button>
          </div>
        </div>
      )}

      {/* Floating Battle Log Drawer */}
      {logOpen && (
        <div className="fixed inset-x-2 top-14 z-40 sm:inset-x-auto sm:absolute sm:right-5 sm:top-12 sm:w-96 rounded-xl border border-[#1b4965] bg-[#041520]/98 p-3 shadow-2xl backdrop-blur-md">
          <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-[#14394f] pb-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-sky-200">
              Battle Log
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={gameState.log.length === 0}
                onClick={() => {
                  void copyTextToClipboard(formatGameLogText(gameState)).then((copied) => {
                    if (!copied) return;
                    setLogCopiedFeedback(true);
                    if (logCopyTimerRef.current !== null) {
                      window.clearTimeout(logCopyTimerRef.current);
                    }
                    logCopyTimerRef.current = window.setTimeout(() => {
                      logCopyTimerRef.current = null;
                      setLogCopiedFeedback(false);
                    }, 1800);
                  });
                }}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[#1f4b66] bg-[#072030] px-2 text-[10px] font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                aria-label="Copy full battle log in chronological order"
                title="Copy full battle log in order"
              >
                {logCopiedFeedback ? (
                  <Check className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                {logCopiedFeedback ? 'Copied' : 'Copy Log'}
              </button>
              <button
                type="button"
                onClick={() => setLogOpen(false)}
                className="inline-flex h-[44px] w-[44px] sm:h-auto sm:w-auto items-center justify-center rounded p-1 text-slate-400 hover:text-white"
                aria-label="Close battle log"
              >
                <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </button>
            </div>
          </div>
          <div className="max-h-52 overflow-y-auto cf-scroll text-xs text-sky-100/85 space-y-1">
            {gameState.log
              .slice(-24)
              .reverse()
              .map((line, i) => (
                <div key={i} className="leading-snug border-b border-white/5 pb-1 last:border-0">
                  {line}
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Floating Quick Preferences Drawer */}
      <AnimatePresence>
        {quickPrefsOpen && (
          <QuickPreferencesDrawer
            preferences={preferences}
            onUpdatePreferences={onUpdatePreferences}
            onClose={() => setQuickPrefsOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Vertical Stack everywhere so the 6x4 mirrored playmat always gets full viewport width */}
      <motion.div
        animate={screenShakeControls}
        className="relative flex min-h-0 flex-1 flex-col gap-1 sm:gap-1.5 overflow-hidden"
      >
      {/* ================================================================== */}
      {/* CORE PLAYMAT ARENA (Mirrored 6-column x 4-row grid, fit to screen) */}
      {/* ================================================================== */}
      <div className={`relative flex flex-1 min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-[#1a435c] bg-radial-[at_50%_50%] from-[#0a2b3f] via-[#051825] to-[#030f18] shadow-2xl ${
        isCompactLandscape ? 'px-2 py-0.5' : 'px-1 py-1 sm:px-4 sm:py-2'
      }`}>
        {/* BATTLE START! Opening Animation Overlay (Firlest Font) */}
        <AnimatePresence>
          {battleStartKey && (
            <motion.div
              key={battleStartKey}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
              className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center overflow-hidden rounded-2xl bg-[#03101a]/55 backdrop-blur-[2px]"
              aria-live="polite"
            >
              {/* Expanding energy horizon bar */}
              <motion.div
                initial={{ scaleX: 0, opacity: 0 }}
                animate={{ scaleX: 1, opacity: 1 }}
                exit={{ scaleX: 1.15, opacity: 0 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                className="absolute inset-x-0 h-24 sm:h-28 border-y border-sky-400/50 bg-gradient-to-r from-transparent via-[#062236]/92 to-transparent shadow-[0_0_40px_rgba(56,189,248,0.28)]"
              />
              <motion.div
                initial={{ scale: 0.65, opacity: 0, y: 12 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 1.18, opacity: 0, y: -8 }}
                transition={{ type: 'spring', stiffness: 460, damping: 24 }}
                className="relative z-10 flex flex-col items-center text-center px-6"
              >
                <span className="font-logo text-4xl sm:text-6xl font-bold tracking-[0.12em] uppercase text-white drop-shadow-[0_4px_22px_rgba(56,189,248,0.65)]">
                  Battle Start!
                </span>
                <motion.span
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: 0.35, delay: 0.12 }}
                  className="mt-1.5 h-0.5 w-44 sm:w-64 rounded-full bg-gradient-to-r from-transparent via-sky-400 to-transparent"
                />
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        <div
          ref={arenaInnerRef}
          data-zone-anchor="arena:center"
          className="flex h-full w-full flex-col items-center justify-center overflow-hidden"
        >
        {/* OPPONENT HALF (Top 2 Rows — Crimson) */}
        <div
          className="mx-auto flex flex-col"
          style={{ width: `${playmatWidthPx}px`, rowGap: `${rowGapPx}px` }}
        >
          {/* Row 1: [Deck] [empty] [Act/React 1] [Act/React 2] [empty] [Core Health] */}
          <div
            className="grid items-center"
            style={{ gridTemplateColumns: unifiedGridCols, columnGap: `${colGapPx}px` }}
          >
            <div data-zone-anchor={`${opponentId}:deck`}>
              <DeckZoneSlot count={opp.deck.length} tone="cpu" />
            </div>
            <div aria-hidden="true" />
            {[0, 1].map((idx) => (
              <div
                key={`opp_set_${idx}`}
                data-zone-anchor={`${opponentId}:set:${idx}`}
                className="mx-auto"
                style={{ width: `${arCardPx}px` }}
              >
                <PlayActionReactionSlot
                  state={gameState}
                  ownerId={opponentId}
                  viewerId={viewerId}
                  setCard={
                    cpuActionLockCard?.setInstanceId &&
                    oppSetSlots[idx]?.instanceId === cpuActionLockCard.setInstanceId
                      ? undefined
                      : oppSetSlots[idx]
                  }
                  resolvingCardId={
                    oppResolvingInfo?.slotIndex === idx ? oppResolvingInfo.cardId : null
                  }
                  resolvingLabel={oppResolvingInfo?.label}
                  tone="cpu"
                  cosmetics={cosmeticsByPlayer[opponentId]}
                  onInspectCard={(cid, oid) =>
                    setZoomedCardState({ cardId: cid, ownerId: oid ?? opponentId })
                  }
                  onPeekStart={(cid, oid) => handleStartPeek(cid, oid ?? opponentId, 'bottom')}
                  onPeekEnd={handleEndPeek}
                  onHoverCard={handleHoverCard}
                />
              </div>
            ))}
            <div aria-hidden="true" />
            <div data-zone-anchor={`${opponentId}:health`}>
              <CoreHealthZone
                value={syncHealthHold[opponentId] ?? displayHealthOverride[opponentId] ?? opp.coreHealth}
                max={activeOppCoreHealthMax}
                tone="cpu"
                label={opp.name}
              />
            </div>
          </div>

          {/* Row 2: [Discard] [Char 1] [Char 2] [Char 3] [Char 4] [Core Energy] */}
          <div
            className="grid items-center"
            style={{ gridTemplateColumns: unifiedGridCols, columnGap: `${colGapPx}px` }}
          >
            <div data-zone-anchor={`${opponentId}:discard`}>
              <DiscardZoneSlot
                cards={opp.discardPile}
                ownerId={opponentId}
                cosmetics={cosmeticsByPlayer[opponentId]}
                tone="cpu"
                onOpen={() => setPileModal({ title: `${opp.name} Discard Pile`, ownerId: opponentId })}
                onHoverCard={handleHoverCard}
              />
            </div>
            {[0, 1, 2, 3].map((slotIdx) => {
              const realChar = oppBoardSlots[slotIdx];
              const pendingEntry = !realChar
                ? pendingCombatChars[`${opponentId}:${slotIdx}`]
                : undefined;
              const char = realChar ?? pendingEntry?.char;
              const isPendingStandIn = Boolean(!realChar && pendingEntry);
              const isTarget = Boolean(
                !isPendingStandIn && char && targeting?.validIds.includes(char.instanceId)
              );
              const oppAttackEntry =
                !isPendingStandIn && char
                  ? gameState.pendingAttack.find((a) => a.attackerInstanceId === char.instanceId)
                  : undefined;
              const oppBlockingEntries =
                !isPendingStandIn && char
                  ? gameState.pendingAttack.filter((a) =>
                      a.blockerInstanceIds.includes(char.instanceId)
                    )
                  : [];
              const isAttackingOppChar = Boolean(oppAttackEntry);
              const oppUnblockable = Boolean(
                !isPendingStandIn && char && isAttackingOppChar && isCharacterUnblockable(gameState, char)
              );
              const canClickInBlock = Boolean(
                !isPendingStandIn && playerDefendingBlockers && isAttackingOppChar
              );
              const atkNum = !isPendingStandIn && char ? attackerNumberMap.get(char.instanceId) : undefined;
              const blkNums = oppBlockingEntries
                .map((e) => attackerNumberMap.get(e.attackerInstanceId))
                .filter((n): n is number => n !== undefined);

              return (
                <div
                  key={`opp_char_${slotIdx}`}
                  data-zone-anchor={`${opponentId}:board:${slotIdx}`}
                  className={`mx-auto ${char && hiddenCombatIds.has(char.instanceId) ? 'opacity-0' : ''}`}
                  style={{ width: `${charCardPx}px` }}
                >
                  <PlayCharacterSlot
                    state={gameState}
                    ownerId={opponentId}
                    char={
                      char && char.instanceId === cpuPreviewTappedId
                        ? { ...char, tapped: true }
                        : char
                    }
                    cosmetics={char ? cosmeticsByPlayer[char.ownerId] : undefined}
                    tone="cpu"
                    activeChoiceKind={char ? activeCharChoiceKindMap.get(char.instanceId) ?? null : null}
                    isLegalTarget={
                      isTarget ||
                      Boolean(canClickInBlock && selectedBlockerToAssign && !oppUnblockable)
                    }
                    isSelectedAttacker={Boolean(char && selectedAttackerForBlock === char.instanceId)}
                    attackBadgeNumber={atkNum}
                    blockerCount={oppAttackEntry?.blockerInstanceIds.length ?? 0}
                    blockingBadgeNumbers={blkNums}
                    projectedBlockDamage={
                      char ? projectedBlockDamageMap.get(char.instanceId) : undefined
                    }
                    canClick={isTarget || canClickInBlock}
                    hintLabel={
                      isTarget
                        ? 'Target'
                        : canClickInBlock && oppUnblockable
                          ? 'Unblockable'
                          : canClickInBlock && selectedBlockerToAssign
                            ? `Block #${atkNum ?? ''}`
                            : canClickInBlock && selectedAttackerForBlock === char?.instanceId
                              ? `Selected #${atkNum ?? ''}`
                              : canClickInBlock
                                ? 'Pick Target'
                                : undefined
                    }
                    onHoverCard={handleHoverCard}
                    onZoomCard={(cid, oid) =>
                      setZoomedCardState({ cardId: cid, ownerId: oid ?? opponentId })
                    }
                    onPeekStart={(cid, oid, instanceId) =>
                      handleStartPeek(cid, oid ?? opponentId, 'bottom', instanceId)
                    }
                    onPeekEnd={handleEndPeek}
                    onClick={
                      char && isTarget
                        ? () => targeting?.onPick(char.instanceId)
                        : char && canClickInBlock
                          ? () => {
                              if (selectedBlockerToAssign && !oppUnblockable) {
                                dispatch({
                                  type: 'DECLARE_BLOCKER',
                                  playerId: viewerId,
                                  attackerInstanceId: char.instanceId,
                                  blockerInstanceId: selectedBlockerToAssign,
                                });
                                const nextUnblocked = findNextUnblockedAttackerId(
                                  gameState,
                                  opponentId,
                                  char.instanceId,
                                  char.instanceId
                                );
                                setSelectedAttackerForBlock(nextUnblocked ?? char.instanceId);
                                setSelectedBlockerToAssign(null);
                              } else if (!oppUnblockable) {
                                setSelectedAttackerForBlock(char.instanceId);
                              }
                            }
                          : undefined
                    }
                  />
                </div>
              );
            })}
            <div data-zone-anchor={`${opponentId}:energy`}>
              <CoreEnergyZone
                value={displayedOppEnergy}
                max={activeEnergyCap}
                tone="cpu"
                label={opp.name}
              />
            </div>
          </div>
        </div>

        {/* CENTER PHASE / INTERACTION / RESPONSE BAR */}
        {(() => {
          const hasCenterContextualPrompt = Boolean(
            opponentIsThinking ||
              gameState.responseWindow ||
              targeting ||
              playerCanBlockAnyAttacker ||
              canActivateKyrieInDiscard ||
              (selectedChar && selectedCharAbilities.length > 0)
          );
          if (isCompactLandscape && !hasCenterContextualPrompt) {
            return (
              <div
                ref={centerBarRef}
                style={{ marginTop: `${barGapPx}px`, marginBottom: `${barGapPx}px` }}
                className="h-[2px] w-full max-w-[1160px] shrink-0 rounded-full bg-gradient-to-r from-transparent via-sky-500/35 to-transparent"
                aria-hidden="true"
              />
            );
          }
          return (
        <div
          ref={centerBarRef}
          style={{
            ...hudZoomStyle,
            marginTop: `${barGapPx}px`,
            marginBottom: `${barGapPx}px`,
          }}
          className={`relative w-full max-w-[1160px] shrink-0 rounded-xl border border-[#1b4965] bg-[#041520]/95 shadow-lg ${
            isCompactLandscape
              ? 'px-2 py-0.5'
              : isCompactMobile
                ? 'min-h-[36px] px-2 py-1'
                : 'px-3 py-1.5'
          }`}
        >
          <div className={`flex items-center justify-between gap-1 sm:gap-2 ${
            isCompactLandscape ? 'flex-nowrap overflow-x-auto cf-scroll' : 'flex-wrap'
          }`}>
            {/* Turn + Active Player + Step Pipeline (merged into top bar on compact landscape) */}
            {!isCompactLandscape && (
            <div className="flex flex-wrap items-center gap-1 sm:gap-2">
              <span className={`inline-flex items-center rounded-md bg-[#0a2d42] font-mono font-bold text-sky-200 tabular-nums border border-sky-500/30 ${
                isCompactMobile ? 'h-[26px] px-1.5 text-[10px] leading-none' : 'px-2.5 py-1 text-xs'
              }`}>
                {isCompactMobile ? `T${gameState.turnNumber}` : `Turn ${gameState.turnNumber}`}
              </span>
              <motion.span
                key={`${gameState.turnNumber}_${gameState.activePlayerId}`}
                initial={{ scale: 0.92, opacity: 0.7 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 400, damping: 24 }}
                className={`inline-flex items-center rounded-md font-bold ${
                  isCompactMobile
                    ? 'h-[26px] max-w-[140px] px-1.5 text-[10px] leading-none whitespace-nowrap'
                    : 'px-2.5 py-1 text-xs'
                } ${
                  isPlayerTurn
                    ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                    : 'bg-rose-500/20 text-rose-200 border border-rose-400/40'
                }`}
              >
                <span className={isCompactMobile ? 'truncate' : undefined}>
                  {isCompactMobile
                    ? isPlayerTurn
                      ? 'You'
                      : opp.name
                    : isPlayerTurn
                      ? 'Your Turn'
                      : `${opp.name}'s Turn`}
                </span>
              </motion.span>

              {isTurnTimerActive && activeRemainingSeconds !== null && !gameState.winnerId && (
                <span
                  aria-label="Turn time remaining"
                  className={`inline-flex items-center gap-1 rounded-md border font-mono font-bold tabular-nums transition-colors ${
                    isCompactMobile
                      ? 'h-[26px] px-2 text-[11px] leading-none'
                      : 'px-2.5 py-1 text-xs'
                  } ${
                    activeRemainingSeconds <= 15
                      ? 'border-rose-400/70 bg-rose-500/25 text-rose-100'
                      : 'border-sky-400/35 bg-[#0a2d42] text-sky-100'
                  }`}
                >
                  <Timer className={isCompactMobile ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5'} />
                  {formatTimerClock(activeRemainingSeconds)}
                </span>
              )}

              <div className="hidden md:flex items-center gap-1 pl-1">
                {PHASE_STEPS.map((step) => {
                  const active = gameState.phase === step.id;
                  const skipped =
                    gameState.turnNumber === 1 &&
                    !effectiveRules.allowTurnOneCombat &&
                    step.id.startsWith('COMBAT');
                  return (
                    <span
                      key={step.id}
                      className={`relative rounded px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                        active
                          ? 'text-slate-950'
                          : skipped
                            ? 'text-slate-600 line-through'
                            : 'text-sky-200/60'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="cf-phase-pill"
                          transition={{ type: 'spring', stiffness: 440, damping: 32 }}
                          className="absolute inset-0 rounded bg-sky-500"
                        />
                      )}
                      <span className="relative z-10">{step.label}</span>
                    </span>
                  );
                })}
              </div>
            </div>
            )}

            {/* Center Prompt / Primary CTA */}
            <div className={`flex items-center gap-1 sm:gap-2 ${
              isCompactLandscape ? 'flex-nowrap mx-auto' : 'flex-wrap ml-auto'
            }`}>
              <AnimatePresence mode="wait">
                {eventFlash &&
                  !targeting &&
                  !opponentIsThinking &&
                  !gameState.responseWindow &&
                  !playerDefendingBlockers && (
                  <motion.span
                    key={eventFlash.id}
                    initial={{ opacity: 0, y: 4, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.95 }}
                    transition={{ duration: 0.2 }}
                    className="hidden lg:inline-flex items-center gap-1 rounded-md border border-sky-400/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-200 max-w-[240px] truncate"
                  >
                    {eventFlash.summary}
                  </motion.span>
                )}
              </AnimatePresence>
              {opponentIsThinking && !targeting && !playerHasPriority && (
                <span
                  aria-live="polite"
                  className={`inline-flex items-center gap-1.5 rounded-md border border-amber-400/45 bg-amber-500/15 font-semibold text-amber-100 whitespace-nowrap shrink-0 ${
                    isCompactMobile
                      ? 'h-[26px] px-2 text-[10px] leading-none'
                      : 'px-2.5 py-1 text-xs'
                  }`}
                >
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-300 animate-pulse motion-reduce:animate-none" />
                  <span className={isCompactMobile ? 'max-w-[120px] truncate' : 'max-w-[220px] truncate'}>
                    {isCompactMobile ? 'Thinking…' : `${opp.name}: Thinking…`}
                  </span>
                </span>
              )}
              {gameState.responseWindow && (
                <span
                  className={`inline-flex items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-500/15 font-semibold text-emerald-200 ${
                    isCompactMobile
                      ? 'h-[26px] px-2 text-[10px] leading-none'
                      : 'gap-1.5 px-2.5 py-1 text-xs'
                  }`}
                >
                  <Sparkles className={isCompactMobile ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5'} />
                  {playerHasPriority
                    ? isCompactMobile
                      ? 'Respond or Pass'
                      : 'Response Window: Activate Snap/Reaction or Pass'
                    : `${opp.name} checking responses…`}
                </span>
              )}

              {targeting && (
                <div
                  className={`flex items-center gap-1.5 rounded-md border border-emerald-400/50 bg-emerald-500/15 ${
                    isCompactMobile ? 'h-[26px] pl-2 pr-0.5' : 'gap-2 px-3 py-1'
                  }`}
                >
                  <span className={`font-semibold text-emerald-200 truncate ${
                    isCompactMobile ? 'max-w-[140px] text-[10px] leading-none' : 'text-xs'
                  }`}>
                    {targeting.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      pendingActionSlotRef.current = undefined;
                      setTargeting(null);
                    }}
                    className={`rounded bg-slate-900/80 font-semibold text-slate-200 hover:text-white ${
                      isCompactMobile ? 'h-[20px] px-1.5 text-[10px] leading-none' : 'px-2 py-0.5 text-[11px]'
                    }`}
                  >
                    Cancel
                  </button>
                </div>
              )}

              {playerCanBlockAnyAttacker && !targeting && (
                <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border border-sky-400/40 bg-sky-500/15 font-semibold text-sky-200 ${
                      isCompactMobile ? 'h-[26px] px-1.5 text-[10px] leading-none' : 'px-2.5 py-1 text-xs'
                    }`}
                  >
                    <Shield className="h-3 w-3 shrink-0" />
                    {isCompactMobile
                      ? selectedBlockerToAssign
                        ? 'Tap attacker'
                        : selectedAttackerForBlock
                          ? `Blk #${attackerNumberMap.get(selectedAttackerForBlock) ?? 1}: tap ally`
                          : 'Tap attacker'
                      : selectedBlockerToAssign
                        ? 'Click an enemy attacker to assign this blocker'
                        : selectedAttackerForBlock
                          ? `Blocking Atk #${attackerNumberMap.get(selectedAttackerForBlock) ?? 1}: click defenders (can block multiple)`
                          : 'Select an enemy attacker to block'}
                  </span>
                  {gameState.pendingAttack.length > 1 && (
                    <div className="inline-flex items-center gap-1">
                      {gameState.pendingAttack.map((entry, idx) => {
                        const atkChar = opp.board.find(
                          (c) => c.instanceId === entry.attackerInstanceId
                        );
                        const unblockable = atkChar
                          ? isCharacterUnblockable(gameState, atkChar)
                          : false;
                        const active = selectedAttackerForBlock === entry.attackerInstanceId;
                        const blkCount = entry.blockerInstanceIds.length;
                        return (
                          <button
                            key={entry.attackerInstanceId}
                            type="button"
                            disabled={unblockable}
                            onClick={() => setSelectedAttackerForBlock(entry.attackerInstanceId)}
                            className={`inline-flex items-center gap-1 rounded-md border font-bold transition-colors tabular-nums ${
                              isCompactMobile
                                ? 'h-[26px] px-2 text-[10px] leading-none'
                                : 'px-2 py-1 text-[11px]'
                            } ${
                              unblockable
                                ? 'border-slate-700 bg-slate-900/60 text-slate-500 cursor-not-allowed line-through'
                                : active
                                  ? 'border-rose-400 bg-rose-500/25 text-white'
                                  : blkCount > 0
                                    ? 'border-sky-400/50 bg-sky-500/15 text-sky-200 hover:border-sky-300'
                                    : 'border-[#1f4b66] bg-[#061c2a] text-slate-300 hover:border-rose-400/60 hover:text-white'
                            }`}
                            title={
                              unblockable
                                ? `Attacker #${idx + 1} is Unblockable`
                                : `Target Attacker #${idx + 1} (${blkCount} blocker${blkCount === 1 ? '' : 's'})`
                            }
                          >
                            {isCompactMobile ? `#${idx + 1}` : `Atk #${idx + 1}`}
                            {blkCount > 0 && (
                              <span className="rounded bg-sky-500/30 px-1 text-[10px] text-sky-100">
                                {blkCount}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {totalAssignedBlockers > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        for (const entry of gameState.pendingAttack) {
                          if (entry.blockerInstanceIds.length > 0) {
                            dispatch({
                              type: 'DECLARE_BLOCKER',
                              playerId: viewerId,
                              attackerInstanceId: entry.attackerInstanceId,
                              blockerInstanceId: null,
                            });
                          }
                        }
                        setSelectedBlockerToAssign(null);
                      }}
                      className={`inline-flex items-center rounded-md border border-[#1f4b66] bg-[#061c2a] font-semibold text-sky-200/85 hover:border-sky-400/60 hover:text-white ${
                        isCompactMobile
                          ? 'h-[26px] px-2 text-[10px] leading-none'
                          : 'px-2 py-1 text-[11px]'
                      }`}
                    >
                      {isCompactMobile ? 'Clear' : 'Clear Blockers'}
                    </button>
                  )}
                </div>
              )}

              {canActivateKyrieInDiscard && !targeting && (
                <button
                  type="button"
                  onClick={() => {
                    setTargeting({
                      title: 'Kyrie (While Fallen): Select an ally to protect this turn',
                      validIds: me.board.map((c) => c.instanceId),
                      source: { kind: 'snap', cardId: '084' },
                      onPick: (tid) => {
                        confirmTargetedAction([tid], () => {
                          dispatch({
                            type: 'ACTIVATE_ABILITY',
                            playerId: viewerId,
                            instanceId: 'fallen:084',
                            abilityId: '084_come_home_safe',
                            targetIds: [tid],
                          });
                        });
                      },
                    });
                  }}
                  className={`inline-flex items-center gap-1 rounded-md border border-emerald-400/50 bg-emerald-500/20 font-bold text-emerald-200 transition-colors hover:bg-emerald-500/30 whitespace-nowrap shrink-0 ${
                    isCompactMobile
                      ? 'h-[26px] px-2 text-[10px] leading-none'
                      : 'rounded-lg px-3 py-1.5 text-xs'
                  }`}
                  title="Pay 1 Core Energy to prevent a character you control from taking damage this turn (once per turn)"
                >
                  <Shield className={isCompactMobile ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
                  {isCompactMobile ? 'Kyrie (1)' : 'Kyrie (1 Energy)'}
                </button>
              )}

              {primaryCta && !targeting && !isCompactLandscape && (
                <button
                  type="button"
                  data-gamepad-primary="true"
                  disabled={primaryCta.disabled}
                  onClick={primaryCta.onClick}
                  className={`inline-flex items-center gap-1 rounded-md bg-sky-500 font-bold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-40 whitespace-nowrap shrink-0 ${
                    isCompactMobile
                      ? 'h-[26px] px-2.5 text-[11px] leading-none'
                      : 'rounded-lg px-4 py-1.5 text-xs'
                  } ${
                    isTutorialMatch &&
                    !primaryCta.disabled &&
                    tutorialSpotlight?.kind === 'phase_button'
                      ? 'ring-2 ring-sky-200 ring-offset-2 ring-offset-[#041520] shadow-[0_0_20px_rgba(56,189,248,0.65)]'
                      : ''
                  }`}
                >
                  {primaryCta.label}
                  <ArrowRight className={isCompactMobile ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
                </button>
              )}
            </div>
          </div>

          {/* Floating Selected Board Character Ability Bar */}
          {selectedChar && selectedCharAbilities.length > 0 && !targeting && (
            <div
              className={
                isCompactMobile
                  ? 'mt-1.5 flex w-full flex-wrap items-center justify-between gap-1 rounded-lg border border-emerald-400/50 bg-[#061f2e] px-2 py-1'
                  : 'absolute left-1/2 top-full z-20 mt-1.5 flex w-max max-w-[94%] -translate-x-1/2 flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/50 bg-[#041520]/95 px-3 py-1.5 shadow-xl backdrop-blur-md'
              }
            >
              <span className="text-xs font-semibold text-sky-200 truncate">
                {getCardById(selectedChar.cardId)?.name}:
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {selectedCharAbilities.map((eff) => (
                  <button
                    key={eff.id}
                    type="button"
                    onClick={() => {
                      if (eff.id === '043_soul_manipulation') {
                        setSelectedBoardCharId(null);
                        setCardModalRequest({
                          kind: 'DISCARD_ONE_CHARACTER',
                          card: getCardById(selectedChar.cardId)!,
                          filter: 'CORE',
                          instanceId: selectedChar.instanceId,
                          abilityId: eff.id,
                        });
                      } else if (eff.id === '017_photo_jump') {
                        setSelectedBoardCharId(null);
                        setCardModalRequest({
                          kind: 'DISCARD_ONE_CHARACTER',
                          card: getCardById(selectedChar.cardId)!,
                          filter: 'BRAVE',
                          instanceId: selectedChar.instanceId,
                          abilityId: eff.id,
                        });
                      } else {
                        handleActivateBoardAbility(selectedChar, eff);
                      }
                    }}
                    className={`inline-flex items-center gap-1 rounded-md bg-emerald-500 font-bold text-slate-950 hover:bg-emerald-400 ${
                      isCompactMobile ? 'h-[26px] px-2.5 text-[11px] leading-none' : 'rounded-lg px-3 py-1 text-xs'
                    }`}
                  >
                    <Sparkles className="h-3 w-3" />
                    {eff.name ?? eff.trigger} ({eff.trigger})
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setSelectedBoardCharId(null)}
                  className={`inline-flex items-center rounded text-xs text-slate-300 hover:text-white ${
                    isCompactMobile ? 'h-[26px] px-2 text-[11px] leading-none' : 'px-2 py-1'
                  }`}
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
          );
        })()}

        {/* PLAYER HALF (Bottom 2 Rows — Sky Blue) */}
        <div
          className="mx-auto flex flex-col"
          style={{ width: `${playmatWidthPx}px`, rowGap: `${rowGapPx}px` }}
        >
          {/* Row 3: [Core Energy] [Char 1] [Char 2] [Char 3] [Char 4] [Discard] */}
          <div
            className="grid items-center"
            style={{ gridTemplateColumns: unifiedGridCols, columnGap: `${colGapPx}px` }}
          >
            <div data-zone-anchor={`${viewerId}:energy`}>
              <CoreEnergyZone value={displayedMyEnergy} max={activeEnergyCap} tone="player" label="You" />
            </div>
            {[0, 1, 2, 3].map((slotIdx) => {
              const realChar = meBoardSlots[slotIdx];
              const pendingEntry = !realChar
                ? pendingCombatChars[`${viewerId}:${slotIdx}`]
                : undefined;
              const char = realChar ?? pendingEntry?.char;
              const isPendingStandIn = Boolean(!realChar && pendingEntry);
              const isTarget = Boolean(
                !isPendingStandIn && char && targeting?.validIds.includes(char.instanceId)
              );

              const canDeclareAttack = Boolean(
                !isPendingStandIn &&
                  char &&
                  isPlayerTurn &&
                  gameState.phase === 'COMBAT_DECLARE_ATTACKERS' &&
                  !gameState.responseWindow &&
                  gameState.turnNumber > 1 &&
                  !char.tapped &&
                  !char.exhausted
              );
              const myAttackEntry =
                !isPendingStandIn && char
                  ? gameState.pendingAttack.find((a) => a.attackerInstanceId === char.instanceId)
                  : undefined;
              const isAlreadyAttacking = Boolean(myAttackEntry);

              const selectedAtkObj = selectedAttackerForBlock
                ? opp.board.find((c) => c.instanceId === selectedAttackerForBlock)
                : undefined;
              const attackerUnblockable = selectedAtkObj
                ? isCharacterUnblockable(gameState, selectedAtkObj)
                : false;
              const blockedEntries =
                !isPendingStandIn && char
                  ? gameState.pendingAttack.filter((a) =>
                      a.blockerInstanceIds.includes(char.instanceId)
                    )
                  : [];
              const isAlreadyBlocking = blockedEntries.length > 0;
              const isBlockingSelectedAttacker = Boolean(
                selectedAttackerForBlock &&
                  blockedEntries.some((a) => a.attackerInstanceId === selectedAttackerForBlock)
              );
              const isEligibleBlocker = Boolean(
                !isPendingStandIn &&
                  char &&
                  playerDefendingBlockers &&
                  ((!char.tapped && !char.exhausted) || char.canBlockTappedOrExhaustedThisTurn)
              );
              const canAssignToSelectedAttacker = Boolean(
                isEligibleBlocker && selectedAttackerForBlock && !attackerUnblockable
              );
              const isPickedBlocker = Boolean(
                !isPendingStandIn && char && selectedBlockerToAssign === char.instanceId
              );

              const atkNum = !isPendingStandIn && char ? attackerNumberMap.get(char.instanceId) : undefined;
              const blkNums = blockedEntries
                .map((e) => attackerNumberMap.get(e.attackerInstanceId))
                .filter((n): n is number => n !== undefined);
              const selectedAtkNum = selectedAttackerForBlock
                ? attackerNumberMap.get(selectedAttackerForBlock)
                : undefined;

              const canTapAbility = Boolean(
                !isPendingStandIn &&
                  char &&
                  !char.tapped &&
                  !char.exhausted &&
                  !areAbilitiesNegated(gameState, char) &&
                  getActiveEffects(gameState, char).some(
                    (e) =>
                      (e.trigger === 'TAP' &&
                        isPlayerTurn &&
                        gameState.phase === 'MAIN' &&
                        !gameState.responseWindow) ||
                      (e.trigger === 'SNAP' &&
                        ((isPlayerTurn &&
                          gameState.phase === 'MAIN' &&
                          !gameState.responseWindow) ||
                          playerHasPriority))
                  )
              );

              const canClick =
                isTarget ||
                canDeclareAttack ||
                isAlreadyAttacking ||
                isEligibleBlocker ||
                isAlreadyBlocking ||
                canTapAbility;

              const hint = isTarget
                ? 'Select'
                : canDeclareAttack
                  ? 'Attack'
                  : isAlreadyAttacking
                    ? 'Cancel'
                    : isPickedBlocker
                      ? 'Pick Atk'
                      : isBlockingSelectedAttacker
                        ? gameState.pendingAttack.length > 1 && selectedAtkNum
                          ? `Unblock #${selectedAtkNum}`
                          : 'Unblock'
                        : isAlreadyBlocking && canAssignToSelectedAttacker
                          ? `+ Block #${selectedAtkNum ?? ''}`
                          : isAlreadyBlocking
                            ? 'Unblock'
                            : canAssignToSelectedAttacker
                              ? `Block #${selectedAtkNum ?? ''}`
                              : isEligibleBlocker
                                ? 'Block'
                                : undefined;

              const isTutorialCharSpotlight = Boolean(
                isTutorialMatch &&
                  char &&
                  tutorialSpotlight &&
                  ((tutorialSpotlight.kind === 'board_char' &&
                    tutorialSpotlight.instanceId === char.instanceId) ||
                    (tutorialSpotlight.kind === 'board_ability' &&
                      tutorialSpotlight.instanceId === char.instanceId) ||
                    (tutorialSpotlight.kind === 'choice_block_or_skip' &&
                      tutorialSpotlight.rubyInstanceId === char.instanceId) ||
                    (tutorialSpotlight.kind === 'choice_silver_eyes_or_attack' &&
                      (tutorialSpotlight.rubyInstanceId === char.instanceId ||
                        tutorialSpotlight.tojiInstanceId === char.instanceId)))
              );

              return (
                <div
                  key={`me_char_${slotIdx}`}
                  data-zone-anchor={`${viewerId}:board:${slotIdx}`}
                  className={`mx-auto rounded-lg transition-shadow ${
                    char && hiddenCombatIds.has(char.instanceId) ? 'opacity-0' : ''
                  } ${
                    isTutorialCharSpotlight
                      ? 'ring-2 ring-sky-300 shadow-[0_0_24px_rgba(56,189,248,0.6)]'
                      : ''
                  }`}
                  style={{ width: `${charCardPx}px` }}
                >
                  <PlayCharacterSlot
                    state={gameState}
                    ownerId={viewerId}
                    char={
                      char && char.instanceId === localPreviewTappedInstanceId
                        ? { ...char, tapped: true }
                        : char
                    }
                    cosmetics={char ? cosmeticsByPlayer[char.ownerId] : undefined}
                    tone="player"
                    activeChoiceKind={char ? activeCharChoiceKindMap.get(char.instanceId) ?? null : null}
                    isLegalTarget={isTarget}
                    isSelectedAttacker={isAlreadyAttacking}
                    isPendingBlocker={isAlreadyBlocking}
                    isSelectedAsBlockerSource={Boolean(
                      char &&
                        (selectedBoardCharId === char.instanceId ||
                          selectedBlockerToAssign === char.instanceId)
                    )}
                    attackBadgeNumber={atkNum}
                    blockerCount={myAttackEntry?.blockerInstanceIds.length ?? 0}
                    blockingBadgeNumbers={blkNums}
                    projectedBlockDamage={
                      char ? projectedBlockDamageMap.get(char.instanceId) : undefined
                    }
                    canClick={canClick}
                    hintLabel={hint}
                    canPlaceHere={canPlaceCharacterInEmptySlot}
                    isExternalDragOver={
                      touchDragState?.hoverSlot?.kind === 'board' &&
                      touchDragState.hoverSlot.idx === slotIdx
                    }
                    placeLabel={draggedHandCard ? 'Drop Here' : 'Play Here'}
                    onPlaceHere={() => placeCharacterIntoSlot(slotIdx)}
                    onDropCard={() => placeCharacterIntoSlot(slotIdx)}
                    onHoverCard={handleHoverCard}
                    onZoomCard={(cid, oid) =>
                      setZoomedCardState({ cardId: cid, ownerId: oid ?? viewerId })
                    }
                    onPeekStart={(cid, oid, instanceId) =>
                      handleStartPeek(cid, oid ?? viewerId, 'top', instanceId)
                    }
                    onPeekEnd={handleEndPeek}
                    onClick={
                      !char
                        ? undefined
                        : isTarget
                          ? () => targeting?.onPick(char.instanceId)
                          : isAlreadyAttacking &&
                              isPlayerTurn &&
                              gameState.phase === 'COMBAT_DECLARE_ATTACKERS'
                            ? () =>
                                dispatch({
                                  type: 'UNDECLARE_ATTACKER',
                                  playerId: viewerId,
                                  attackerInstanceId: char.instanceId,
                                })
                            : canDeclareAttack
                              ? () =>
                                  dispatch({
                                    type: 'DECLARE_ATTACKER',
                                    playerId: viewerId,
                                    attackerInstanceId: char.instanceId,
                                  })
                              : playerDefendingBlockers && (isEligibleBlocker || isAlreadyBlocking)
                                ? () => {
                                    if (isBlockingSelectedAttacker && selectedAttackerForBlock) {
                                      // Clicking a blocker already guarding the selected attacker unblocks only that attacker
                                      dispatch({
                                        type: 'UNDECLARE_BLOCKER',
                                        playerId: viewerId,
                                        attackerInstanceId: selectedAttackerForBlock,
                                        blockerInstanceId: char.instanceId,
                                      });
                                      setSelectedBlockerToAssign(null);
                                    } else if (canAssignToSelectedAttacker && selectedAttackerForBlock) {
                                      // Assign this blocker onto the selected attacker (retaining existing blocks on other attackers),
                                      // then auto-cycle to the next unblocked attacker
                                      const targetAtkId = selectedAttackerForBlock;
                                      dispatch({
                                        type: 'DECLARE_BLOCKER',
                                        playerId: viewerId,
                                        attackerInstanceId: targetAtkId,
                                        blockerInstanceId: char.instanceId,
                                      });
                                      const nextUnblocked = findNextUnblockedAttackerId(
                                        gameState,
                                        opponentId,
                                        targetAtkId,
                                        targetAtkId
                                      );
                                      if (nextUnblocked) {
                                        setSelectedAttackerForBlock(nextUnblocked);
                                      }
                                      setSelectedBlockerToAssign(null);
                                    } else if (isAlreadyBlocking) {
                                      dispatch({
                                        type: 'UNDECLARE_BLOCKER',
                                        playerId: viewerId,
                                        blockerInstanceId: char.instanceId,
                                      });
                                      setSelectedBlockerToAssign(null);
                                    } else if (isEligibleBlocker) {
                                      setSelectedBlockerToAssign((prev) =>
                                        prev === char.instanceId ? null : char.instanceId
                                      );
                                    }
                                  }
                                : canTapAbility
                                  ? () =>
                                      setSelectedBoardCharId((prev) =>
                                        prev === char.instanceId ? null : char.instanceId
                                      )
                                  : undefined
                    }
                  />
                </div>
              );
            })}
            <div data-zone-anchor={`${viewerId}:discard`}>
              <DiscardZoneSlot
                cards={me.discardPile}
                ownerId={viewerId}
                cosmetics={cosmeticsByPlayer[viewerId]}
                tone="player"
                hasFallenKyrieReady={canActivateKyrieInDiscard}
                onOpen={() => setPileModal({ title: 'Your Discard Pile', ownerId: viewerId })}
                onHoverCard={handleHoverCard}
              />
            </div>
          </div>

          {/* Row 4: [Core Health] [empty] [Act/React 1] [Act/React 2] [empty] [Deck] */}
          <div
            className="grid items-center"
            style={{ gridTemplateColumns: unifiedGridCols, columnGap: `${colGapPx}px` }}
          >
            <div data-zone-anchor={`${viewerId}:health`}>
              <CoreHealthZone
                value={syncHealthHold[viewerId] ?? displayHealthOverride[viewerId] ?? me.coreHealth}
                max={activeCoreHealthMax}
                tone="player"
                label="You"
              />
            </div>
            <div aria-hidden="true" />
            {[0, 1].map((idx) => (
              <div
                key={`me_set_${idx}`}
                data-zone-anchor={`${viewerId}:set:${idx}`}
                className={`mx-auto rounded-lg transition-shadow ${
                  isTutorialMatch &&
                  tutorialSpotlight?.kind === 'set_card' &&
                  meSetSlots[idx]?.instanceId === tutorialSpotlight.instanceId
                    ? 'ring-2 ring-sky-300 shadow-[0_0_24px_rgba(56,189,248,0.6)]'
                    : ''
                }`}
                style={{ width: `${arCardPx}px` }}
              >
                <PlayActionReactionSlot
                  state={gameState}
                  ownerId={viewerId}
                  viewerId={viewerId}
                  setCard={meSetSlots[idx]}
                  resolvingCardId={
                    meResolvingInfo?.slotIndex === idx ? meResolvingInfo.cardId : null
                  }
                  resolvingLabel={
                    meSetSlots[idx]?.instanceId === resolvingLockCard?.setInstanceId
                      ? 'Resolving'
                      : meSetSlots[idx]?.instanceId === localSetChoiceInstanceId
                        ? 'Choosing…'
                        : meResolvingInfo?.label
                  }
                  isActiveChoice={Boolean(
                    meSetSlots[idx] &&
                      (meSetSlots[idx]?.instanceId === localSetChoiceInstanceId ||
                        meSetSlots[idx]?.instanceId === resolvingLockCard?.setInstanceId)
                  )}
                  tone="player"
                  cosmetics={cosmeticsByPlayer[viewerId]}
                  canPlaceHere={canPlaceInEmptySetSlot}
                  isExternalDragOver={
                    touchDragState?.hoverSlot?.kind === 'set' &&
                    touchDragState.hoverSlot.idx === idx
                  }
                  placeLabel={
                    resolvedSetPlacementAction === 'SET'
                      ? draggedHandCard
                        ? 'Drop to Set'
                        : 'Set Here'
                      : draggedHandCard
                        ? 'Drop to Play'
                        : 'Play Here'
                  }
                  onPlaceHere={() => placeIntoSetSlot(idx)}
                  onDropCard={() => placeIntoSetSlot(idx)}
                  onActivate={handleActivateReaction}
                  onInspectCard={(cid, oid) =>
                    setZoomedCardState({ cardId: cid, ownerId: oid ?? viewerId })
                  }
                  onPeekStart={(cid, oid) => handleStartPeek(cid, oid ?? viewerId, 'top')}
                  onPeekEnd={handleEndPeek}
                  onHoverCard={handleHoverCard}
                />
              </div>
            ))}
            <div aria-hidden="true" />
            <div data-zone-anchor={`${viewerId}:deck`}>
              <DeckZoneSlot count={me.deck.length} tone="player" />
            </div>
          </div>
        </div>
        </div>
      </div>

      {/* ================================================================== */}
      {/* PLAYER HAND DOCK (Bottom on Portrait/Desktop, Collapsible Bar + Overlay on Compact Landscape) */}
      {/* ================================================================== */}
      {isCompactLandscape ? (
        <>
          {/* Compact Landscape Collapsed/Anchor Bottom Bar */}
          <section
            data-zone-anchor={`${viewerId}:hand`}
            className="relative z-20 flex h-[42px] shrink-0 items-center justify-between gap-2 rounded-xl border border-[#14394f] bg-[#061c2a]/98 px-2 shadow-lg"
          >
            <button
              type="button"
              data-gamepad-hand-toggle="true"
              onClick={() => setLandscapeHandOpen((open) => !open)}
              aria-expanded={landscapeHandOpen}
              className={`inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
                landscapeHandOpen
                  ? 'border-sky-400 bg-sky-500/20 text-white'
                  : 'border-[#1f4b66] bg-[#082436] text-sky-100 hover:border-sky-400/70'
              }`}
            >
              <Layers className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span className="tabular-nums">Hand ({me.hand.length})</span>
              {(() => {
                const playableCount = me.hand.filter(
                  (cid) =>
                    !me.lockedHandCardIds.includes(cid) &&
                    (isHandCardPlayable(cid) || canSetCardFromHand(cid))
                ).length;
                if (playableCount <= 0) return null;
                return (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 text-[10px] font-extrabold text-slate-950 tabular-nums leading-none">
                    {playableCount}
                  </span>
                );
              })()}
              {activeHandLimit !== null && me.hand.length > activeHandLimit && (
                <span className="rounded bg-rose-500/25 px-1 py-0.5 text-[9px] font-bold text-rose-200 leading-none">
                  Over!
                </span>
              )}
              {landscapeHandOpen ? (
                <ChevronDown className="h-3.5 w-3.5 text-sky-300 shrink-0" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5 text-sky-300 shrink-0" />
              )}
            </button>

            {/* Quick Mini Hand Preview Chips (tap any chip to open overlay & select) */}
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto cf-scroll py-0.5">
              {me.hand.length === 0 ? (
                <span className="px-2 text-[11px] text-sky-200/50">Hand empty</span>
              ) : (
                me.hand.map((cid, idx) => {
                  const card = getCardById(cid);
                  if (!card) return null;
                  const playable = isHandCardPlayable(cid);
                  const settable = canSetCardFromHand(cid);
                  const locked = me.lockedHandCardIds.includes(cid);
                  const isSelected = selectedHandIdx === idx;
                  const effectiveActionCost =
                    card.type === 'Action Card'
                      ? getActionCardCost(gameState, viewerId, card)
                      : card.cost;
                  const costLabel =
                    card.type === 'Action Card' && effectiveActionCost !== null
                      ? String(effectiveActionCost)
                      : getCardCostDisplay(card);
                  return (
                    <button
                      key={`chip_${cid}_${idx}`}
                      type="button"
                      onClick={() => {
                        setHandPlaceIntent('DEFAULT');
                        setSelectedHandIdx(idx);
                        setLandscapeHandOpen(true);
                        if (cid !== HIDDEN_CARD_ID) {
                          setInspectedPanelCard({
                            cardId: cid,
                            ownerId: viewerId,
                            source: 'Selected',
                          });
                        }
                      }}
                      title={`${card.name} (${card.type} · Cost ${costLabel})`}
                      className={`group relative flex h-[32px] shrink-0 items-center gap-1 rounded-md border px-1 pr-1.5 text-left transition-all ${
                        locked
                          ? 'border-rose-500/50 bg-rose-950/40 opacity-75'
                          : isSelected
                            ? 'border-sky-300 bg-sky-500/25 ring-1 ring-sky-300'
                            : playable
                              ? 'border-emerald-400/75 bg-emerald-500/15 hover:bg-emerald-500/25'
                              : settable
                                ? 'border-sky-400/60 bg-sky-500/10 hover:bg-sky-500/20'
                                : 'border-[#1b4661] bg-[#041520] hover:border-sky-400/50'
                      }`}
                    >
                      <span className="h-[24px] w-[18px] shrink-0 overflow-hidden rounded-[3px] border border-white/15 bg-slate-900">
                        <CardVisual
                          card={card}
                          size="xs"
                          cosmetics={localCosmetics}
                          className="h-full w-full"
                        />
                      </span>
                      <span className="max-w-[68px] truncate text-[10px] font-semibold text-white leading-tight hidden min-[700px]:inline">
                        {card.name}
                      </span>
                      <span
                        className={`inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[9px] font-extrabold tabular-nums leading-none ${
                          playable
                            ? 'bg-emerald-400 text-slate-950'
                            : locked
                              ? 'bg-rose-500/80 text-white'
                              : 'bg-[#0c2d42] text-sky-100 border border-sky-400/35'
                        }`}
                      >
                        {costLabel}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {/* Right-edge Primary Phase CTA (always easy to tap in landscape) */}
            {primaryCta && !targeting && (
              <button
                type="button"
                data-gamepad-primary="true"
                disabled={primaryCta.disabled}
                onClick={primaryCta.onClick}
                className={`inline-flex h-[30px] shrink-0 items-center gap-1 rounded-lg bg-sky-500 px-3 text-[11px] font-extrabold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-40 whitespace-nowrap ${
                  isTutorialMatch &&
                  !primaryCta.disabled &&
                  tutorialSpotlight?.kind === 'phase_button'
                    ? 'ring-2 ring-sky-200 ring-offset-1 ring-offset-[#061c2a] shadow-[0_0_16px_rgba(56,189,248,0.65)]'
                    : ''
                }`}
              >
                {primaryCta.label}
                <ArrowRight className="h-3 w-3 shrink-0" />
              </button>
            )}
          </section>

          {/* Expandable Full-Width Hand Overlay on Compact Landscape */}
          <AnimatePresence>
            {landscapeHandOpen && (
              <>
                <motion.button
                  type="button"
                  aria-label="Close hand overlay"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  onClick={() => {
                    setLandscapeHandOpen(false);
                    setSelectedHandIdx(null);
                    setHandPlaceIntent('DEFAULT');
                  }}
                  className="absolute inset-0 z-20 bg-[#020a10]/55"
                />
                <motion.div
                  initial={{ y: '100%', opacity: 0.85 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: '100%', opacity: 0.85 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="absolute inset-x-0 bottom-[44px] z-30 flex flex-col rounded-2xl border border-[#1f5373] bg-[#061c2a]/96 px-3 pt-2 pb-1.5 shadow-[0_-12px_40px_rgba(0,0,0,0.65)] backdrop-blur-md"
                >
                  {/* Overlay Header + Inline Selected Card Quick Actions */}
                  <div className="mb-1 flex min-h-[30px] shrink-0 items-center justify-between gap-2">
                    {selectedHandIdx !== null && me.hand[selectedHandIdx] ? (
                      (() => {
                        const cid = me.hand[selectedHandIdx];
                        const card = getCardById(cid);
                        if (!card) return null;
                        const playable = isHandCardPlayable(cid);
                        const settable = canSetCardFromHand(cid);
                        const locked = me.lockedHandCardIds.includes(cid);
                        const emptySetCount = meSetSlots.filter((s) => s === undefined).length;
                        return (
                          <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                            <div className="min-w-0 flex items-center gap-1.5">
                              <span className="truncate text-xs font-bold text-white">
                                {card.name}
                              </span>
                              <span className="hidden sm:inline shrink-0 text-[10px] text-sky-200/75 tabular-nums">
                                · {card.type} · Cost {getCardCostDisplay(card)}
                              </span>
                              {locked && (
                                <span className="shrink-0 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200">
                                  Locked
                                </span>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {card.type === 'Core Character' && playable && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setLandscapeHandOpen(false);
                                    dispatch({
                                      type: 'PLAY_CORE_CHARACTER',
                                      playerId: viewerId,
                                      cardId: card.id,
                                    });
                                  }}
                                  className="inline-flex h-[28px] items-center gap-1 rounded-lg bg-sky-500 px-2.5 text-[11px] font-bold text-slate-950 hover:bg-sky-400 whitespace-nowrap"
                                >
                                  <Swords className="h-3 w-3 shrink-0" />
                                  Play ({card.cost})
                                </button>
                              )}
                              {card.type === 'Action Card' && playable && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setHandPlaceIntent('DEFAULT');
                                    setLandscapeHandOpen(false);
                                    handlePlayActionCard(card);
                                  }}
                                  className="inline-flex h-[28px] items-center gap-1 rounded-lg bg-emerald-500 px-2.5 text-[11px] font-bold text-slate-950 hover:bg-emerald-400 whitespace-nowrap"
                                >
                                  <Sparkles className="h-3 w-3 shrink-0" />
                                  Play Action
                                </button>
                              )}
                              {settable && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (playable && emptySetCount > 1 && handPlaceIntent !== 'SET') {
                                      setHandPlaceIntent('SET');
                                      setLandscapeHandOpen(false);
                                    } else {
                                      setLandscapeHandOpen(false);
                                      dispatch({
                                        type: 'SET_CARD',
                                        playerId: viewerId,
                                        cardId: card.id,
                                      });
                                    }
                                  }}
                                  className="inline-flex h-[28px] items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-500/15 px-2.5 text-[11px] font-semibold text-sky-100 hover:bg-sky-500/25 whitespace-nowrap"
                                >
                                  <Eye className="h-3 w-3 shrink-0" />
                                  Set
                                </button>
                              )}
                              <button
                                type="button"
                                data-gamepad-inspect="true"
                                onClick={() =>
                                  setZoomedCardState({ cardId: card.id, ownerId: viewerId })
                                }
                                className="inline-flex h-[28px] items-center gap-1 rounded-lg border border-[#1f4b66] bg-[#041520]/80 px-2 text-[11px] font-semibold text-sky-100 hover:text-white whitespace-nowrap"
                              >
                                <ZoomIn className="h-3 w-3 text-sky-300 shrink-0" />
                                Info
                              </button>
                            </div>
                          </div>
                        );
                      })()
                    ) : (
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <Layers className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                        <span className="truncate text-[11px] font-bold uppercase tracking-wider text-white">
                          Your Hand ({me.hand.length})
                        </span>
                        <span className="truncate text-[10px] text-sky-200/70">
                          Tap a card to play or drag upward onto the field
                        </span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setLandscapeHandOpen(false);
                        setSelectedHandIdx(null);
                        setHandPlaceIntent('DEFAULT');
                      }}
                      className="inline-flex h-[28px] shrink-0 items-center gap-1 rounded-lg border border-[#1f4b66] bg-[#041520] px-2 text-[11px] font-semibold text-sky-200 hover:text-white whitespace-nowrap"
                      aria-label="Hide hand"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                      Hide
                    </button>
                  </div>

                  {/* Full-Width Crisp Fanned Cards */}
                  <div
                    ref={handTrayRef}
                    className="relative w-full overflow-visible"
                    style={{ height: fannedStageHeight, minHeight: fannedStageHeight }}
                  >
                    <AnimatePresence initial={false}>
                      {(() => {
                        const occCounts = new Map<CardId, number>();
                        return me.hand.map((cid, idx) => {
                          const occ = occCounts.get(cid) ?? 0;
                          occCounts.set(cid, occ + 1);
                          const stableKey = `${cid}_occ_${occ}`;
                          const card = getCardById(cid);
                          if (!card) return null;
                          const playable = isHandCardPlayable(cid);
                          const settable = canSetCardFromHand(cid);
                          const locked = me.lockedHandCardIds.includes(cid);
                          const canDrag = !locked && (playable || settable);
                          const isSelected = selectedHandIdx === idx;
                          const isDragging = draggedHandCard?.handIndex === idx;
                          const effectiveActionCost =
                            card.type === 'Action Card'
                              ? getActionCardCost(gameState, viewerId, card)
                              : card.cost;
                          const costBubbleLabel =
                            card.type === 'Action Card' && effectiveActionCost !== null
                              ? String(effectiveActionCost)
                              : getCardCostDisplay(card);
                          const numericCost =
                            card.type === 'Action Card' ? effectiveActionCost : card.cost;
                          const canAffordCost =
                            numericCost === null ? true : me.coreEnergy >= numericCost;
                          const layout = getFannedCardLayout(idx, me.hand.length);
                          return (
                            <HandCardItem
                              key={stableKey}
                              stableKey={stableKey}
                              cardId={cid}
                              card={card}
                              idx={idx}
                              handIndex={idx}
                              viewerId={viewerId}
                              localCosmetics={localCosmetics}
                              widthPx={fannedCardW}
                              playable={playable}
                              settable={settable}
                              locked={locked}
                              canDrag={canDrag}
                              isSelected={isSelected}
                              isDragging={isDragging}
                              showPlayableGlow={preferences.showPlayableGlow}
                              showCostBubble={preferences.showHandCostBubble}
                              costBubbleLabel={costBubbleLabel}
                              costBubbleSizeClass={costBubbleSizeClass}
                              canAffordCost={canAffordCost}
                              fannedMode
                              leftPx={layout.leftPx}
                              topPx={layout.topPx}
                              rotateDeg={layout.rotateDeg}
                              zIndex={layout.zIndex}
                              onSelect={() => {
                                setHandPlaceIntent('DEFAULT');
                                setSelectedHandIdx(isSelected ? null : idx);
                                if (cid !== HIDDEN_CARD_ID && getCardById(cid)) {
                                  setInspectedPanelCard({
                                    cardId: cid,
                                    ownerId: viewerId,
                                    source: 'Selected',
                                  });
                                }
                              }}
                              onZoom={() => {
                                if (cid !== HIDDEN_CARD_ID && getCardById(cid)) {
                                  setZoomedCardState({ cardId: cid, ownerId: viewerId });
                                }
                              }}
                              onPeekStart={() => handleStartPeek(cid, viewerId, 'top')}
                              onPeekEnd={handleEndPeek}
                              onTouchPointerDown={(e) => handleTouchHandPointerDown(e, cid, idx)}
                              shouldSuppressClick={shouldSuppressHandClick}
                              onHover={handleHoverCard}
                              onDragStartCard={(e) => {
                                if (!canDrag) {
                                  e.preventDefault();
                                  return;
                                }
                                e.dataTransfer.setData('text/plain', cid);
                                e.dataTransfer.effectAllowed = 'move';
                                dragActiveRef.current = true;
                                setSelectedHandIdx(null);
                                setHandPlaceIntent('DEFAULT');
                                setLandscapeHandOpen(false);
                                window.requestAnimationFrame(() => {
                                  if (dragActiveRef.current) {
                                    setDraggedHandCard({ cardId: cid, handIndex: idx });
                                  }
                                });
                              }}
                              onDragEndCard={() => {
                                dragActiveRef.current = false;
                                setDraggedHandCard(null);
                              }}
                            />
                          );
                        });
                      })()}
                    </AnimatePresence>
                  </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </>
      ) : (
      <section
        data-zone-anchor={`${viewerId}:hand`}
        className={`relative shrink-0 flex flex-col rounded-xl border border-[#14394f] bg-[#061c2a] ${
          isMobilePortrait ? 'px-2 py-1.5' : 'px-3 py-1.5'
        }`}
      >
        <AnimatePresence>
        {!isCompactMobile && selectedHandIdx !== null && me.hand[selectedHandIdx] && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            className={
              isCompactMobile
                ? 'mb-1.5 flex flex-col gap-1.5 rounded-lg border border-sky-400/60 bg-[#072233] p-2 shadow-lg'
                : 'absolute bottom-full left-0 right-0 z-20 mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-400/60 bg-[#072233]/95 px-3 py-2 shadow-2xl backdrop-blur-md'
            }
          >
            {(() => {
              const cid = me.hand[selectedHandIdx];
              const card = getCardById(cid);
              if (!card) return null;
              const playable = isHandCardPlayable(cid);
              const settable = canSetCardFromHand(cid);
              const locked = me.lockedHandCardIds.includes(cid);
              const emptySetCount = meSetSlots.filter((s) => s === undefined).length;

              if (isCompactMobile) {
                return (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-white leading-tight">
                          {card.name}
                        </div>
                        <div className="truncate text-[10px] text-sky-200/75 leading-tight tabular-nums">
                          {card.type} · Cost {getCardCostDisplay(card)}
                          {locked ? ' · Locked' : ''}
                          {card.type === 'Character Form' ? ' · Formify only' : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedHandIdx(null);
                          setHandPlaceIntent('DEFAULT');
                        }}
                        className="inline-flex h-[44px] w-[44px] -my-1.5 -mr-1.5 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
                        aria-label="Dismiss card action bar"
                      >
                        <X className="h-4.5 w-4.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {card.type === 'Core Character' && playable && (
                        <button
                          type="button"
                          onClick={() =>
                            dispatch({
                              type: 'PLAY_CORE_CHARACTER',
                              playerId: viewerId,
                              cardId: card.id,
                            })
                          }
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-2.5 text-xs font-bold text-slate-950 active:bg-sky-400 whitespace-nowrap"
                        >
                          <Swords className="h-3.5 w-3.5 shrink-0" />
                          Play ({card.cost})
                        </button>
                      )}

                      {card.type === 'Action Card' && playable && (
                        <button
                          type="button"
                          onClick={() => {
                            setHandPlaceIntent('DEFAULT');
                            handlePlayActionCard(card);
                          }}
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-2.5 text-xs font-bold text-slate-950 active:bg-emerald-400 whitespace-nowrap"
                        >
                          <Sparkles className="h-3.5 w-3.5 shrink-0" />
                          Play
                        </button>
                      )}

                      {settable && (
                        <button
                          type="button"
                          onClick={() => {
                            if (playable && emptySetCount > 1 && handPlaceIntent !== 'SET') {
                              setHandPlaceIntent('SET');
                            } else {
                              dispatch({
                                type: 'SET_CARD',
                                playerId: viewerId,
                                cardId: card.id,
                              });
                            }
                          }}
                          className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                            handPlaceIntent === 'SET'
                              ? 'border-sky-300 bg-sky-500 text-slate-950 font-bold'
                              : 'border-sky-400/50 bg-sky-500/15 text-sky-100'
                          }`}
                        >
                          <Eye className="h-3.5 w-3.5 shrink-0" />
                          {handPlaceIntent === 'SET' ? 'Tap Slot' : 'Set'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setZoomedCardState({ cardId: card.id, ownerId: viewerId })}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg border border-[#1f4b66] bg-[#041520]/80 px-2.5 text-xs font-semibold text-sky-100 hover:text-white whitespace-nowrap"
                      >
                        <ZoomIn className="h-3.5 w-3.5 text-sky-300 shrink-0" />
                        Inspect
                      </button>
                    </div>
                  </>
                );
              }

              return (
                <>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-white">{card.name}</span>
                    <span className="text-sky-200/70">
                      · {card.type} · Cost {getCardCostDisplay(card)}
                    </span>
                    {card.type === 'Core Character' && playable && (
                      <span className="text-emerald-300/90 font-medium">
                        · Click any highlighted Character zone or Play
                      </span>
                    )}
                    {(card.type === 'Action Card' || card.type === 'Reaction Card') &&
                      (playable || settable) && (
                        <span className="text-sky-300/90 font-medium">
                          {handPlaceIntent === 'SET' || card.type === 'Reaction Card' || !playable
                            ? '· Click a highlighted Action/Reaction zone to Set'
                            : '· Click a highlighted Action/Reaction zone to Play'}
                        </span>
                      )}
                    {locked && (
                      <span className="rounded bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-200">
                        Locked by Shinigami Eyes
                      </span>
                    )}
                    {card.type === 'Character Form' && (
                      <span className="text-sky-300/80">
                        (Played via Formify / A.P.P.S / Trigger)
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {card.type === 'Core Character' && playable && (
                      <button
                        type="button"
                        onClick={() =>
                          dispatch({
                            type: 'PLAY_CORE_CHARACTER',
                            playerId: viewerId,
                            cardId: card.id,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-sky-500 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-sky-400"
                      >
                        <Swords className="h-3.5 w-3.5" />
                        Play Character ({card.cost} Energy)
                      </button>
                    )}

                    {card.type === 'Action Card' && playable && (
                      <button
                        type="button"
                        onClick={() => {
                          setHandPlaceIntent('DEFAULT');
                          handlePlayActionCard(card);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Play Action
                      </button>
                    )}

                    {settable && (
                      <button
                        type="button"
                        onClick={() => {
                          if (playable && emptySetCount > 1 && handPlaceIntent !== 'SET') {
                            setHandPlaceIntent('SET');
                          } else {
                            dispatch({
                              type: 'SET_CARD',
                              playerId: viewerId,
                              cardId: card.id,
                            });
                          }
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1 text-xs font-semibold transition-colors ${
                          handPlaceIntent === 'SET'
                            ? 'border-sky-300 bg-sky-500 text-slate-950 font-bold'
                            : 'border-sky-400/50 bg-sky-500/15 text-sky-100 hover:bg-sky-500/25'
                        }`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {handPlaceIntent === 'SET'
                          ? 'Click Slot (or Click Again for Auto)'
                          : 'Set Face-Down'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setZoomedCardState({ cardId: card.id, ownerId: viewerId })}
                      className="rounded-lg border border-[#1f4b66] px-2.5 py-1 text-xs text-sky-200 hover:text-white"
                    >
                      Inspect
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedHandIdx(null);
                        setHandPlaceIntent('DEFAULT');
                      }}
                      className="rounded-lg p-1 text-slate-400 hover:text-white"
                      aria-label="Dismiss"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </>
              );
            })()}
          </motion.div>
        )}
        </AnimatePresence>

        <div className="mb-0 flex shrink-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <Layers className="h-3.5 w-3.5 shrink-0 text-sky-400" />
            <h2 className="truncate text-[11px] font-bold uppercase tracking-wider text-white">
              {isCompactLandscape ? `Hand (${me.hand.length})` : `Your Hand (${me.hand.length})`}
            </h2>
            {activeHandLimit !== null && me.hand.length > activeHandLimit && (
              <span className="truncate rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200">
                {isCompactMobile
                  ? `Over ${activeHandLimit}!`
                  : `Over Hand Limit (${activeHandLimit} max · discard to ${Math.max(0, activeHandLimit - 1)} at End)`}
              </span>
            )}
          </div>
          <span className="shrink-0 text-[10px] text-sky-200/70">
            {isCompactMobile
              ? 'Tap or drag · Hold for info'
              : 'Click or drag a highlighted card onto a zone - Q to zoom'}
          </span>
        </div>

        {me.hand.length === 0 ? (
          <p className="py-3 text-center text-xs text-sky-200/55">Your hand is empty.</p>
        ) : isCompactMobile ? (
          <div
            ref={handTrayRef}
            className="relative w-full overflow-visible"
            style={
              isCompactLandscape
                ? { flex: '1 1 0%', minHeight: 0 }
                : { height: fannedStageHeight, minHeight: fannedStageHeight }
            }
          >
            <AnimatePresence initial={false}>
              {(() => {
                const occCounts = new Map<CardId, number>();
                return me.hand.map((cid, idx) => {
                  const occ = occCounts.get(cid) ?? 0;
                  occCounts.set(cid, occ + 1);
                  const stableKey = `${cid}_occ_${occ}`;
                  const card = getCardById(cid);
                  if (!card) return null;
                  const playable = isHandCardPlayable(cid);
                  const settable = canSetCardFromHand(cid);
                  const locked = me.lockedHandCardIds.includes(cid);
                  const canDrag = !locked && (playable || settable);
                  const isSelected = selectedHandIdx === idx;
                  const isDragging = draggedHandCard?.handIndex === idx;

                  const effectiveActionCost =
                    card.type === 'Action Card'
                      ? getActionCardCost(gameState, viewerId, card)
                      : card.cost;
                  const costBubbleLabel =
                    card.type === 'Action Card' && effectiveActionCost !== null
                      ? String(effectiveActionCost)
                      : getCardCostDisplay(card);
                  const numericCost =
                    card.type === 'Action Card' ? effectiveActionCost : card.cost;
                  const canAffordCost =
                    numericCost === null ? true : me.coreEnergy >= numericCost;

                  const layout = getFannedCardLayout(idx, me.hand.length);

                  return (
                    <HandCardItem
                      key={stableKey}
                      stableKey={stableKey}
                      cardId={cid}
                      card={card}
                      idx={idx}
                      handIndex={idx}
                      viewerId={viewerId}
                      localCosmetics={localCosmetics}
                      widthPx={fannedCardW}
                      playable={playable}
                      settable={settable}
                      locked={locked}
                      canDrag={canDrag}
                      isSelected={isSelected}
                      isDragging={isDragging}
                      showPlayableGlow={preferences.showPlayableGlow}
                      showCostBubble={preferences.showHandCostBubble}
                      costBubbleLabel={costBubbleLabel}
                      costBubbleSizeClass={costBubbleSizeClass}
                      canAffordCost={canAffordCost}
                      fannedMode
                      leftPx={layout.leftPx}
                      topPx={layout.topPx}
                      rotateDeg={layout.rotateDeg}
                      zIndex={layout.zIndex}
                      onSelect={() => {
                        setHandPlaceIntent('DEFAULT');
                        setSelectedHandIdx(isSelected ? null : idx);
                        if (cid !== HIDDEN_CARD_ID && getCardById(cid)) {
                          setInspectedPanelCard({
                            cardId: cid,
                            ownerId: viewerId,
                            source: 'Selected',
                          });
                        }
                      }}
                      onZoom={() => {
                        if (cid !== HIDDEN_CARD_ID && getCardById(cid)) {
                          setZoomedCardState({ cardId: cid, ownerId: viewerId });
                        }
                      }}
                      onPeekStart={() => handleStartPeek(cid, viewerId, 'top')}
                      onPeekEnd={handleEndPeek}
                      onTouchPointerDown={(e) => handleTouchHandPointerDown(e, cid, idx)}
                      shouldSuppressClick={shouldSuppressHandClick}
                      onHover={handleHoverCard}
                      onDragStartCard={(e) => {
                        if (!canDrag) {
                          e.preventDefault();
                          return;
                        }
                        e.dataTransfer.setData('text/plain', cid);
                        e.dataTransfer.effectAllowed = 'move';
                        dragActiveRef.current = true;
                        setSelectedHandIdx(null);
                        setHandPlaceIntent('DEFAULT');
                        window.requestAnimationFrame(() => {
                          if (dragActiveRef.current) {
                            setDraggedHandCard({ cardId: cid, handIndex: idx });
                          }
                        });
                      }}
                      onDragEndCard={() => {
                        dragActiveRef.current = false;
                        setDraggedHandCard(null);
                      }}
                    />
                  );
                });
              })()}
            </AnimatePresence>
          </div>
        ) : (
          <div ref={handTrayRef} className="w-full overflow-x-auto cf-scroll pb-1.5 pt-[22px]">
            <div className="mx-auto flex w-max min-w-full items-center justify-center gap-3 px-4">
              <AnimatePresence initial={false}>
                {(() => {
                  const occCounts = new Map<CardId, number>();
                  return me.hand.map((cid, idx) => {
                    const occ = occCounts.get(cid) ?? 0;
                    occCounts.set(cid, occ + 1);
                    const stableKey = `${cid}_occ_${occ}`;
                    const card = getCardById(cid);
                    if (!card) return null;
                    const playable = isHandCardPlayable(cid);
                    const settable = canSetCardFromHand(cid);
                    const locked = me.lockedHandCardIds.includes(cid);
                    const canDrag = !locked && (playable || settable);
                    const isSelected = selectedHandIdx === idx;
                    const isDragging = draggedHandCard?.handIndex === idx;

                    const effectiveActionCost =
                      card.type === 'Action Card'
                        ? getActionCardCost(gameState, viewerId, card)
                        : card.cost;
                    const costBubbleLabel =
                      card.type === 'Action Card' && effectiveActionCost !== null
                        ? String(effectiveActionCost)
                        : getCardCostDisplay(card);
                    const numericCost =
                      card.type === 'Action Card' ? effectiveActionCost : card.cost;
                    const canAffordCost =
                      numericCost === null ? true : me.coreEnergy >= numericCost;

                    return (
                      <HandCardItem
                        key={stableKey}
                        stableKey={stableKey}
                        cardId={cid}
                        card={card}
                        idx={idx}
                        handIndex={idx}
                        viewerId={viewerId}
                        localCosmetics={localCosmetics}
                        widthPx={handCardWidthPx}
                        playable={playable}
                        settable={settable}
                        locked={locked}
                        canDrag={canDrag}
                        isSelected={isSelected}
                        isDragging={isDragging}
                        showPlayableGlow={preferences.showPlayableGlow}
                        showCostBubble={preferences.showHandCostBubble}
                        costBubbleLabel={costBubbleLabel}
                        costBubbleSizeClass={costBubbleSizeClass}
                        canAffordCost={canAffordCost}
                        onSelect={() => {
                          setHandPlaceIntent('DEFAULT');
                          setSelectedHandIdx(isSelected ? null : idx);
                          if (cid !== HIDDEN_CARD_ID && getCardById(cid)) {
                            setInspectedPanelCard({
                              cardId: cid,
                              ownerId: viewerId,
                              source: 'Selected',
                            });
                          }
                        }}
                        onZoom={() => {
                          if (cid !== HIDDEN_CARD_ID && getCardById(cid)) {
                            setZoomedCardState({ cardId: cid, ownerId: viewerId });
                          }
                        }}
                        onPeekStart={() => handleStartPeek(cid, viewerId, 'top')}
                        onPeekEnd={handleEndPeek}
                        onTouchPointerDown={(e) => handleTouchHandPointerDown(e, cid, idx)}
                        shouldSuppressClick={shouldSuppressHandClick}
                        onHover={handleHoverCard}
                        onDragStartCard={(e) => {
                          if (!canDrag) {
                            e.preventDefault();
                            return;
                          }
                          e.dataTransfer.setData('text/plain', cid);
                          e.dataTransfer.effectAllowed = 'move';
                          dragActiveRef.current = true;
                          setSelectedHandIdx(null);
                          setHandPlaceIntent('DEFAULT');
                          window.requestAnimationFrame(() => {
                            if (dragActiveRef.current) {
                              setDraggedHandCard({ cardId: cid, handIndex: idx });
                            }
                          });
                        }}
                        onDragEndCard={() => {
                          dragActiveRef.current = false;
                          setDraggedHandCard(null);
                        }}
                      />
                    );
                  });
                })()}
              </AnimatePresence>
            </div>
          </div>
        )}
      </section>
      )}
      </motion.div>
      </div>

      {/* MODALS */}
      {gameState.pendingInteraction && gameState.pendingInteraction.playerId === viewerId && (
        <PendingInteractionModal
          state={gameState}
          interaction={gameState.pendingInteraction}
          cosmeticsByPlayer={cosmeticsByPlayer}
          onDispatch={dispatch}
          onHoverCard={handleHoverCard}
        />
      )}

      {needsHandLimitDiscard && !gameState.pendingInteraction && activeHandLimit !== null && (
        <HandLimitDiscardModal
          hand={me.hand}
          handSizeLimit={activeHandLimit}
          ownerId={viewerId}
          cosmetics={localCosmetics}
          onConfirm={(cardIds) =>
            dispatch({
              type: 'DISCARD_FOR_HAND_LIMIT',
              playerId: viewerId,
              cardIds,
            })
          }
          onHoverCard={handleHoverCard}
        />
      )}

      {cardModalRequest && (
        <CardPlayOptionModal
          state={gameState}
          playerId={viewerId}
          cosmetics={localCosmetics}
          request={cardModalRequest}
          onCancel={() => {
            pendingActionSlotRef.current = undefined;
            setCardModalRequest(null);
          }}
          onHoverCard={handleHoverCard}
          onSubmit={(payload) => {
            const req = cardModalRequest;
            const chosenSlot = pendingActionSlotRef.current;
            pendingActionSlotRef.current = undefined;
            setCardModalRequest(null);
            if (
              (req.kind === 'MULTI_CHOICE' || req.kind === 'DISCARD_ONE_CHARACTER') &&
              req.instanceId &&
              req.abilityId
            ) {
              dispatch({
                type: 'ACTIVATE_ABILITY',
                playerId: viewerId,
                instanceId: req.instanceId,
                abilityId: req.abilityId,
                targetIds: payload.targetIds,
                branchIndex: payload.branchIndex,
              });
            } else {
              const resolvedSlot = chosenSlot ?? pickFreeSlotIndex(me.setRow, MAX_SET_SLOTS);
              lastLocalResolvedSlotRef.current = resolvedSlot;
              const boardTargetIds = (payload.targetIds ?? []).filter(
                (id) =>
                  me.board.some((c) => c.instanceId === id) ||
                  opp.board.some((c) => c.instanceId === id)
              );
              const modalActionCost = getActionCardCost(
                gameState,
                viewerId,
                req.card,
                payload.targetIds,
                payload.chosenCost
              );
              const executePlay = () =>
                dispatch({
                  type: 'PLAY_ACTION_CARD',
                  playerId: viewerId,
                  cardId: req.card.id,
                  targetIds: payload.targetIds,
                  chosenCost: payload.chosenCost,
                  branchIndex: payload.branchIndex,
                  slotIndex: chosenSlot,
                  setInstanceId: req.setInstanceId,
                });
              if (boardTargetIds.length > 0) {
                confirmTargetedAction(boardTargetIds, executePlay, {
                  cardId: req.card.id,
                  slotIndex: resolvedSlot,
                  setInstanceId: req.setInstanceId,
                  energyCost: modalActionCost,
                });
              } else {
                executePlay();
              }
            }
          }}
        />
      )}

      {pileModal && (
        <PileInspectorModal
          title={pileModal.title}
          cardIds={gameState.players[pileModal.ownerId].discardPile}
          ownerId={pileModal.ownerId}
          cosmetics={cosmeticsByPlayer[pileModal.ownerId]}
          canActivateKyrie={pileModal.ownerId === viewerId && canActivateKyrieInDiscard}
          onActivateKyrie={() => {
            setPileModal(null);
            setTargeting({
              title: 'Kyrie (While Fallen): Select an ally to protect this turn',
              validIds: me.board.map((c) => c.instanceId),
              source: { kind: 'snap', cardId: '084' },
              onPick: (tid) => {
                confirmTargetedAction([tid], () => {
                  dispatch({
                    type: 'ACTIVATE_ABILITY',
                    playerId: viewerId,
                    instanceId: 'fallen:084',
                    abilityId: '084_come_home_safe',
                    targetIds: [tid],
                  });
                });
              },
            });
          }}
          onClose={() => setPileModal(null)}
          onHoverCard={handleHoverCard}
        />
      )}

      <AnimatePresence>
        {victoryBanner && !isTutorialMatch && (
          <VictoryDefeatBannerOverlay
            outcome={victoryBanner.outcome}
            subtitle={victoryBanner.subtitle}
            performanceOptimization={preferences.performanceOptimization}
            onSkip={() => setVictoryBanner(null)}
          />
        )}
      </AnimatePresence>

      <VictoryDefeatModal
        state={gameState}
        viewerId={viewerId}
        opponentLeft={isOnlineMatch && peer.opponentLeft}
        suppress={
          isTutorialMatch
            ? tutorialSession.stepId !== 'COMPLETED'
            : Boolean(victoryBanner) || victoryPending
        }
        performanceOptimization={preferences.performanceOptimization}
        playAgainLabel={
          isTutorialMatch
            ? 'Replay Tutorial'
            : isOnlineMatch
              ? peer.role === 'host'
                ? peer.rematchRequestedByGuest
                  ? 'Accept Rematch'
                  : 'Rematch'
                : guestRematchSent
                  ? 'Rematch Requested…'
                  : 'Request Rematch'
              : 'Play Again'
        }
        exitLabel={
          isTutorialMatch ? 'Back to Modes' : isOnlineMatch ? 'Leave Room' : 'Change Decks'
        }
        onPlayAgain={
          isTutorialMatch
            ? startTutorialMatch
            : isOnlineMatch
              ? peer.opponentLeft
                ? undefined
                : peer.role === 'host'
                  ? () => peer.startOnlineMatch()
                  : guestRematchSent
                    ? undefined
                    : () => {
                        setGuestRematchSent(true);
                        peer.requestRematch();
                      }
              : cpuMatchConfig
                ? () =>
                    startCpuMatch(
                      cpuMatchConfig.playerDeck,
                      cpuMatchConfig.cpuDeck,
                      cpuMatchConfig.startingPlayerId,
                      cpuMatchConfig.turnTimerSeconds,
                      cpuMatchConfig.difficulty,
                      cpuMatchConfig.testMode,
                      {
                        playerDeckPool: cpuMatchConfig.playerDeckPool,
                        cpuDeckPool: cpuMatchConfig.cpuDeckPool,
                      },
                      cpuMatchConfig.customRules
                    )
                : undefined
        }
        onChangeDecks={exitMatch}
        onWatchReplay={
          isTutorialMatch
            ? undefined
            : (() => {
                const activeCompletedReplay = isOnlineMatch
                  ? peer.completedReplay
                  : cpuCompletedReplay;
                return activeCompletedReplay
                  ? () => {
                      const id = matchSessionRef.current.id || activeCompletedReplay.id;
                      onWatchReplay(
                        activeCompletedReplay.id === id
                          ? activeCompletedReplay
                          : { ...activeCompletedReplay, id }
                      );
                    }
                  : undefined;
              })()
        }
        onExportReplay={
          isTutorialMatch
            ? undefined
            : (() => {
                const activeCompletedReplay = isOnlineMatch
                  ? peer.completedReplay
                  : cpuCompletedReplay;
                return activeCompletedReplay
                  ? () => {
                      downloadReplayFile(activeCompletedReplay);
                    }
                  : undefined;
              })()
        }
        onCopyLog={
          isTutorialMatch
            ? undefined
            : () => {
                const activeCompletedReplay = isOnlineMatch
                  ? peer.completedReplay
                  : cpuCompletedReplay;
                const text = activeCompletedReplay
                  ? formatReplayStepsText(
                      activeCompletedReplay,
                      buildReplayTimeline(activeCompletedReplay)
                    )
                  : formatGameLogText(gameState);
                return copyTextToClipboard(text);
              }
        }
        discordPostStatus={discordPostState.status}
        discordPostError={discordPostState.error}
        onSendToDiscord={
          !isTutorialMatch && !isCustomMatch && isOnlineMatch && peer.role === 'host'
            ? () => {
                void sendMatchResultToDiscord();
              }
            : undefined
        }
      />

      <CardZoomModal
        card={zoomedCard}
        cosmetics={
          zoomedCardState?.ownerId
            ? cosmeticsByPlayer[zoomedCardState.ownerId]
            : localCosmetics
        }
        mode="play"
        onClose={() => setZoomedCardState(null)}
        quantityInDeck={0}
        isLeader={false}
        canAdd={false}
        onAdd={() => {}}
        onRemove={() => {}}
        onSetLeader={() => {}}
      />

      <CardPeekBanner
        card={peekCard}
        boardChar={
          peekCardState?.instanceId
            ? (gameState.players.player1.board.find(
                (c) => c.instanceId === peekCardState.instanceId
              ) ??
              gameState.players.player2.board.find(
                (c) => c.instanceId === peekCardState.instanceId
              ) ??
              null)
            : null
        }
        gameState={gameState}
        placement={peekCardState?.placement ?? 'top'}
        cosmetics={
          peekCardState?.ownerId
            ? cosmeticsByPlayer[peekCardState.ownerId]
            : localCosmetics
        }
      />

      {touchDragState && (() => {
        const dragCard = getCardById(touchDragState.cardId);
        if (!dragCard) return null;
        return (
          <div
            aria-hidden="true"
            style={{
              position: 'fixed',
              left: `${touchDragState.x}px`,
              top: `${touchDragState.y}px`,
              width: '74px',
              transform: 'translate(-50%, -72%) scale(1.06)',
              zIndex: 70,
            }}
            className="pointer-events-none rounded-lg shadow-[0_14px_32px_rgba(0,0,0,0.85)] ring-2 ring-sky-300/90"
          >
            <CardVisual card={dragCard} size="sm" cosmetics={localCosmetics} />
          </div>
        );
      })()}

      <LeaveMatchConfirmModal
        isOpen={confirmExitMatchOpen}
        onCancel={() => setConfirmExitMatchOpen(false)}
        onConfirm={() => {
          setConfirmExitMatchOpen(false);
          exitMatch();
        }}
      />
    </div>
    </MotionConfig>
  );
};
