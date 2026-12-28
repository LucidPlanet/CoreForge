import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  ListFilter,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Upload,
  X,
} from 'lucide-react';
import { CardVisual } from '@/src/components/CardVisual';
import { CardZoomModal } from '@/src/components/CardZoomModal';
import {
  ActiveCardFlight,
  ActiveDisintegration,
  ActiveFormifyBurst,
  BattleAnimationLayer,
  RelativeRect,
  detectBattleTransitions,
  detectPowerChanges,
  didActivateActionOrReaction,
  getDefeatDisintegrateMs,
  getRemoveBanishMs,
} from '@/src/components/play/BattleAnimationLayer';
import { BattleCardInfoPanel } from '@/src/components/play/BattleCardInfoPanel';
import {
  CoreEnergyZone,
  CoreHealthZone,
  DeckZoneSlot,
  DiscardZoneSlot,
} from '@/src/components/play/CoreMeters';
import {
  PlayActionReactionSlot,
  PlayCharacterSlot,
} from '@/src/components/play/PlayBoardSlots';
import { PileInspectorModal } from '@/src/components/play/PlayModals';
import { getCardById } from '@/src/data/cardCatalog';
import { CARD_BACK_IMAGE_URL } from '@/src/data/cardImages';
import {
  MAX_BOARD_SLOTS,
  MAX_SET_SLOTS,
  getOpponentId,
  resolveSlotAssignments,
} from '@/src/engine/effects';
import { MAX_CORE_ENERGY, STARTING_CORE_HEALTH } from '@/src/engine/reducer';
import { HIDDEN_CARD_ID, sanitizeGameStateForPlayer } from '@/src/engine/sanitize';
import { CardId, GameState, PlayerId, TurnPhase } from '@/src/engine/types';
import {
  CardCosmeticsSnapshot,
  EMPTY_CARD_COSMETICS,
  UserPreferences,
  getCardMoveDurationMs,
  getFormifyDurationMs,
} from '@/src/utils/preferencesStorage';
import {
  CoreForgeReplay,
  ReplayStep,
  buildReplayTimeline,
  downloadReplayFile,
  parseAndValidateReplay,
} from '@/src/utils/replayStorage';
import { copyTextToClipboard, formatReplayStepsText } from '@/src/utils/matchLogExport';
import { playSfx, preloadSfx } from '@/src/utils/soundEffects';

const PHASE_STEPS: { id: TurnPhase; label: string }[] = [
  { id: 'SETUP', label: 'Setup' },
  { id: 'DRAW', label: 'Draw' },
  { id: 'MAIN', label: 'Main' },
  { id: 'COMBAT_DECLARE_ATTACKERS', label: 'Attack' },
  { id: 'COMBAT_DECLARE_BLOCKERS', label: 'Block' },
  { id: 'COMBAT_DAMAGE', label: 'Damage' },
  { id: 'END', label: 'End' },
];

type PlaybackSpeed = 0.5 | 1 | 2 | 4;

interface ReplayViewerProps {
  replay: CoreForgeReplay;
  preferences: UserPreferences;
  onClose: () => void;
}

export const ReplayViewer: React.FC<ReplayViewerProps> = ({
  replay,
  preferences,
  onClose,
}) => {
  const steps: ReplayStep[] = useMemo(() => buildReplayTimeline(replay), [replay]);
  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [revealAllHands, setRevealAllHands] = useState(true);
  const [viewerId, setViewerId] = useState<PlayerId>(replay.viewerPerspective);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [exportedFeedback, setExportedFeedback] = useState(false);
  const [stepsCopiedFeedback, setStepsCopiedFeedback] = useState(false);
  const stepsCopyTimerRef = useRef<number | null>(null);

  const [hoveredCard, setHoveredCard] = useState<{
    cardId: CardId;
    ownerId?: PlayerId;
  } | null>(null);
  const [zoomedCardState, setZoomedCardState] = useState<{
    cardId: CardId;
    ownerId?: PlayerId;
  } | null>(null);
  const [pileModal, setPileModal] = useState<{ title: string; ownerId: PlayerId } | null>(null);
  const [cardInfoCollapsed, setCardInfoCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 900 : false
  );
  const [inspectedPanelCard, setInspectedPanelCard] = useState<{
    cardId: CardId;
    ownerId?: PlayerId;
    source: string;
  } | null>(null);

  const rootContainerRef = useRef<HTMLDivElement | null>(null);
  const battleColumnRef = useRef<HTMLDivElement | null>(null);
  const arenaInnerRef = useRef<HTMLDivElement | null>(null);
  const centerBarRef = useRef<HTMLDivElement | null>(null);

  const prevStepIdxRef = useRef<number>(0);
  const prevDisplayStateRef = useRef<GameState | null>(null);
  const animSeqRef = useRef<number>(0);
  const animTimersRef = useRef<number[]>([]);
  const [cardFlights, setCardFlights] = useState<ActiveCardFlight[]>([]);
  const [formifyBursts, setFormifyBursts] = useState<ActiveFormifyBurst[]>([]);
  const [disintegrations, setDisintegrations] = useState<ActiveDisintegration[]>([]);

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

  // Reset when opening a different replay
  useEffect(() => {
    setStepIndex(0);
    setIsPlaying(false);
    setViewerId(replay.viewerPerspective);
    setPileModal(null);
    setZoomedCardState(null);
    setInspectedPanelCard(null);
    setCardFlights([]);
    setFormifyBursts([]);
    setDisintegrations([]);
    prevStepIdxRef.current = 0;
    prevDisplayStateRef.current = null;
  }, [replay]);

  useEffect(() => {
    return () => {
      animTimersRef.current.forEach((id) => window.clearTimeout(id));
      animTimersRef.current = [];
    };
  }, []);

  const safeStepIdx = Math.max(0, Math.min(steps.length - 1, stepIndex));
  const currentStep = steps[safeStepIdx] ?? steps[0];
  const opponentId: PlayerId = getOpponentId(viewerId);
  const cosmeticsByPlayer = useMemo<Record<PlayerId, CardCosmeticsSnapshot>>(
    () =>
      replay.setup.playerCosmetics ?? {
        player1: EMPTY_CARD_COSMETICS,
        player2: EMPTY_CARD_COSMETICS,
      },
    [replay.setup.playerCosmetics]
  );

  const displayState: GameState = useMemo(() => {
    if (!currentStep) {
      throw new Error('Replay has no states');
    }
    return revealAllHands
      ? currentStep.state
      : sanitizeGameStateForPlayer(currentStep.state, viewerId);
  }, [currentStep, revealAllHands, viewerId]);

  const turnJumpTargets = useMemo(() => {
    const seen = new Set<number>();
    const list: { turn: number; stepIdx: number }[] = [];
    for (const s of steps) {
      if (!seen.has(s.turnNumber)) {
        seen.add(s.turnNumber);
        list.push({ turn: s.turnNumber, stepIdx: s.index });
      }
    }
    return list;
  }, [steps]);

  // Measure viewport & arena cleanly so replay fits single screen without scroll
  useEffect(() => {
    const measure = () => {
      const rootEl = rootContainerRef.current;
      const arenaEl = arenaInnerRef.current;
      const barEl = centerBarRef.current;
      if (!rootEl && !arenaEl) return;

      const nextRootH = rootEl ? rootEl.clientHeight : Math.max(320, window.innerHeight - 53);
      const nextArenaW = arenaEl ? arenaEl.clientWidth : Math.max(320, window.innerWidth - 48);
      const nextArenaH = arenaEl ? arenaEl.clientHeight : Math.max(220, nextRootH - 220);
      const nextBarH = barEl ? barEl.getBoundingClientRect().height : 44;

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
    }
    window.addEventListener('resize', measure);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [preferences.battleScale.hudScale, cardInfoCollapsed]);

  // Auto-playback timer
  useEffect(() => {
    if (!isPlaying) return;
    if (safeStepIdx >= steps.length - 1) {
      setIsPlaying(false);
      return;
    }
    const baseDelay = 920;
    const delayMs = Math.max(180, Math.round(baseDelay / speed));
    const t = window.setTimeout(() => {
      setStepIndex((prev) => {
        if (prev >= steps.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, delayMs);
    return () => window.clearTimeout(t);
  }, [isPlaying, safeStepIdx, steps.length, speed]);

  // Update inspected card panel on newly played public cards & trigger board transition animations
  useEffect(() => {
    const prevIdx = prevStepIdxRef.current;
    const prevState = prevDisplayStateRef.current;
    prevStepIdxRef.current = safeStepIdx;
    prevDisplayStateRef.current = displayState;

    const ev = displayState.lastEvent;
    if (ev?.cardId && ev.cardId !== HIDDEN_CARD_ID && ev.type === 'PLAY_CARD' && getCardById(ev.cardId)) {
      const actor = displayState.players[ev.playerId]?.name ?? 'Player';
      setInspectedPanelCard({ cardId: ev.cardId, ownerId: ev.playerId, source: actor });
    }

    // Only animate smooth card flights when stepping forward sequentially by 1 step
    if (!prevState || safeStepIdx !== prevIdx + 1) {
      animTimersRef.current.forEach((id) => window.clearTimeout(id));
      animTimersRef.current = [];
      setCardFlights([]);
      setFormifyBursts([]);
      setDisintegrations([]);
      return;
    }

    const { movements, formifies } = detectBattleTransitions(prevState, displayState, viewerId);
    preloadSfx();
    if (formifies.length > 0) {
      playSfx('formify', preferences.soundEffectsEnabled, preferences.sfxVolume);
    }

    if (didActivateActionOrReaction(prevState, displayState)) {
      playSfx('action_reaction', preferences.soundEffectsEnabled, preferences.sfxVolume);
    }

    const powerChanges = detectPowerChanges(prevState, displayState);
    if (powerChanges.increased) {
      playSfx('power_increase', preferences.soundEffectsEnabled, preferences.sfxVolume);
    }
    if (powerChanges.decreased) {
      playSfx('power_decrease', preferences.soundEffectsEnabled, preferences.sfxVolume);
    }

    const drawMoves = movements.filter((m) => m.kind === 'draw' || m.kind === 'tutor');
    if (drawMoves.length > 0) {
      const capped = Math.min(3, drawMoves.length);
      for (let i = 0; i < capped; i += 1) {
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
      preferences.reduceAnimations === 'always'
        ? 'off'
        : speed >= 2
          ? 'fast'
          : preferences.cardMoveSpeed;
    if (effectiveSpeed === 'off' || (movements.length === 0 && formifies.length === 0)) return;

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

    const flightDurationMs = getCardMoveDurationMs(effectiveSpeed);
    const formifyDurationMs = getFormifyDurationMs(effectiveSpeed);
    const disintegrateDurationMs = getDefeatDisintegrateMs(effectiveSpeed);
    const removeBanishDurationMs = getRemoveBanishMs(effectiveSpeed);
    const staggerStepMs = effectiveSpeed === 'fast' ? 40 : 75;
    const originCounts = new Map<string, number>();
    const newFlights: ActiveCardFlight[] = [];

    for (const move of movements) {
      const fromRect = measureAnchor(move.fromAnchor) ?? centerFallback;
      const toRect = measureAnchor(move.toAnchor) ?? centerFallback;
      const originIdx = originCounts.get(move.fromAnchor) ?? 0;
      originCounts.set(move.fromAnchor, originIdx + 1);
      animSeqRef.current += 1;
      const id = `rflt_${animSeqRef.current}`;
      const delayMs = originIdx * staggerStepMs;
      const dur =
        move.kind === 'remove'
          ? removeBanishDurationMs
          : move.kind === 'formify_in'
            ? Math.round(flightDurationMs * 0.9)
            : flightDurationMs;

      if (move.kind === 'defeat' && disintegrateDurationMs > 0) {
        const disId = `rdis_${animSeqRef.current}`;
        const mountDis = () => {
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
          const disCleanup = window.setTimeout(() => {
            setDisintegrations((curr) => curr.filter((item) => item.id !== disId));
            animTimersRef.current = animTimersRef.current.filter((tid) => tid !== disCleanup);
          }, disintegrateDurationMs + 80);
          animTimersRef.current.push(disCleanup);
        };
        if (delayMs <= 0) {
          mountDis();
        } else {
          const disStart = window.setTimeout(() => {
            animTimersRef.current = animTimersRef.current.filter((tid) => tid !== disStart);
            mountDis();
          }, delayMs);
          animTimersRef.current.push(disStart);
        }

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
          }, dur + 100);
          animTimersRef.current.push(cleanupId);
        }, delayMs + disintegrateDurationMs);
        animTimersRef.current.push(launchTid);
        continue;
      }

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
      }, dur + delayMs + 100);
      animTimersRef.current.push(cleanupId);
    }

    const newBursts: ActiveFormifyBurst[] = [];
    for (const fm of formifies) {
      const slotRect = measureAnchor(fm.slotAnchor) ?? centerFallback;
      animSeqRef.current += 1;
      const id = `rfmf_${animSeqRef.current}`;
      const impactDelayMs = Math.round(flightDurationMs * 0.58);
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
      }, formifyDurationMs + impactDelayMs + 100);
      animTimersRef.current.push(cleanupId);
    }

    if (newFlights.length > 0) setCardFlights((curr) => [...curr.slice(-8), ...newFlights]);
    if (newBursts.length > 0) setFormifyBursts((curr) => [...curr.slice(-3), ...newBursts]);
  }, [
    safeStepIdx,
    displayState,
    viewerId,
    speed,
    preferences.cardMoveSpeed,
    preferences.reduceAnimations,
    preferences.soundEffectsEnabled,
    preferences.sfxVolume,
  ]);

  const handleHoverCard = useCallback((cardId: CardId | null, ownerId?: PlayerId) => {
    const safeId = cardId && cardId !== HIDDEN_CARD_ID ? cardId : null;
    setHoveredCard(safeId ? { cardId: safeId, ownerId } : null);
    if (safeId && getCardById(safeId)) {
      setInspectedPanelCard({ cardId: safeId, ownerId, source: 'Hovered' });
    }
  }, []);

  const stepBackward = useCallback(() => {
    setIsPlaying(false);
    setStepIndex((i) => Math.max(0, i - 1));
  }, []);

  const stepForward = useCallback(() => {
    setIsPlaying(false);
    setStepIndex((i) => Math.min(steps.length - 1, i + 1));
  }, [steps.length]);

  const jumpToStart = useCallback(() => {
    setIsPlaying(false);
    setStepIndex(0);
  }, []);

  const jumpToEnd = useCallback(() => {
    setIsPlaying(false);
    setStepIndex(Math.max(0, steps.length - 1));
  }, [steps.length]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        if (safeStepIdx >= steps.length - 1) {
          setStepIndex(0);
          setIsPlaying(true);
        } else {
          setIsPlaying((p) => !p);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepBackward();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepForward();
      } else if (e.key === 'Home') {
        e.preventDefault();
        jumpToStart();
      } else if (e.key === 'End') {
        e.preventDefault();
        jumpToEnd();
      } else if (e.key.toLowerCase() === 'q') {
        if (zoomedCardState) {
          e.preventDefault();
          setZoomedCardState(null);
        } else if (hoveredCard) {
          e.preventDefault();
          setZoomedCardState(hoveredCard);
        }
      } else if (e.key === 'Escape') {
        if (zoomedCardState) setZoomedCardState(null);
        else if (pileModal) setPileModal(null);
        else if (timelineOpen) setTimelineOpen(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    safeStepIdx,
    steps.length,
    stepBackward,
    stepForward,
    jumpToStart,
    jumpToEnd,
    zoomedCardState,
    hoveredCard,
    pileModal,
    timelineOpen,
    onClose,
  ]);

  const handleExport = () => {
    downloadReplayFile(replay);
    setExportedFeedback(true);
    window.setTimeout(() => setExportedFeedback(false), 1800);
  };

  const handleCopySteps = () => {
    void copyTextToClipboard(formatReplayStepsText(replay, steps)).then((copied) => {
      if (!copied) return;
      setStepsCopiedFeedback(true);
      if (stepsCopyTimerRef.current !== null) {
        window.clearTimeout(stepsCopyTimerRef.current);
      }
      stepsCopyTimerRef.current = window.setTimeout(() => {
        stepsCopyTimerRef.current = null;
        setStepsCopiedFeedback(false);
      }, 1800);
    });
  };

  useEffect(() => {
    return () => {
      if (stepsCopyTimerRef.current !== null) {
        window.clearTimeout(stepsCopyTimerRef.current);
        stepsCopyTimerRef.current = null;
      }
    };
  }, []);

  const me = displayState.players[viewerId];
  const opp = displayState.players[opponentId];
  const isViewerTurn = displayState.activePlayerId === viewerId;

  const meBoardSlots = resolveSlotAssignments(me.board, MAX_BOARD_SLOTS);
  const oppBoardSlots = resolveSlotAssignments(opp.board, MAX_BOARD_SLOTS);
  const meSetSlots = resolveSlotAssignments(me.setRow, MAX_SET_SLOTS);
  const oppSetSlots = resolveSlotAssignments(opp.setRow, MAX_SET_SLOTS);

  // Arena layout math matching PlayView
  const battleScale = preferences.battleScale;
  const { rootHeight, arenaWidth, arenaHeight, centerBarHeight } = layoutMetrics;
  const baseHandW = Math.max(36, Math.min(82, rootHeight * 0.084));
  const maxSafeHandW = Math.max(34, Math.min(126, Math.floor((rootHeight * 0.24) / 1.4)));
  const handCardWidthPx = Math.max(
    34,
    Math.min(maxSafeHandW, Math.round(baseHandW * (battleScale.handCardScale / 100)))
  );

  const isCompactReplay = arenaWidth < 680 || arenaHeight < 460;
  const sideRel = isCompactReplay ? 1 : battleScale.sideZonesScale / 100;
  const charRel = isCompactReplay ? 1 : battleScale.characterScale / 100;
  const arRel = isCompactReplay ? 1 : battleScale.actionZoneScale / 100;
  const midRel = Math.max(charRel, arRel);

  const rowGapPx = arenaHeight < 360 ? 4 : arenaHeight < 500 ? 6 : 8;
  const barGapPx = arenaHeight < 360 ? 4 : arenaHeight < 500 ? 6 : 10;
  const colGapPx = arenaWidth < 540 ? 4 : arenaWidth < 780 ? 8 : 12;

  const totalColUnits = 2 * sideRel + 4 * midRel;
  const arRowUnitH = 1.4 * Math.max(sideRel, arRel);
  const charRowUnitH = 1.4 * Math.max(sideRel, charRel);
  const totalRowUnits = 2 * arRowUnitH + 2 * charRowUnitH;

  const availArenaW = Math.max(220, arenaWidth - 2);
  const availArenaH = Math.max(
    120,
    arenaHeight - centerBarHeight - 2 * barGapPx - 2 * rowGapPx - 4
  );
  const maxUByWidth = (availArenaW - 5 * colGapPx) / totalColUnits;
  const maxUByHeight = availArenaH / totalRowUnits;
  const fitU = Math.max(22, Math.min(maxUByWidth, maxUByHeight));
  const baseTargetU = Math.min(fitU, 124);
  const unitW = Math.max(22, Math.min(fitU, baseTargetU));

  const sideColPx = Math.floor(unitW * sideRel);
  const midColPx = Math.floor(unitW * midRel);
  const charCardPx = Math.floor(unitW * charRel);
  const arCardPx = Math.floor(unitW * arRel);
  const playmatWidthPx = 2 * sideColPx + 4 * midColPx + 5 * colGapPx;
  const unifiedGridCols = `${sideColPx}px ${midColPx}px ${midColPx}px ${midColPx}px ${midColPx}px ${sideColPx}px`;
  const hudZoomStyle: React.CSSProperties =
    battleScale.hudScale !== 100 ? { zoom: battleScale.hudScale / 100 } : {};

  const attackerNumberMap = new Map<string, number>();
  displayState.pendingAttack.forEach((entry, index) => {
    attackerNumberMap.set(entry.attackerInstanceId, index + 1);
  });

  const zoomedCard = zoomedCardState ? getCardById(zoomedCardState.cardId) ?? null : null;
  const motionReducedPref =
    preferences.reduceAnimations === 'always'
      ? 'always'
      : preferences.reduceAnimations === 'never'
        ? 'never'
        : 'user';

  return (
    <MotionConfig reducedMotion={motionReducedPref}>
      <div
        ref={rootContainerRef}
        className="relative mx-auto flex h-[calc(100dvh-53px)] max-w-[1640px] items-stretch gap-2 overflow-hidden px-2.5 py-1.5 sm:px-4"
      >
        <BattleCardInfoPanel
          cardId={inspectedPanelCard?.cardId ?? null}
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
        />

        <div
          ref={battleColumnRef}
          className="relative flex min-w-0 flex-1 flex-col justify-between gap-1.5 overflow-hidden"
        >
          <BattleAnimationLayer
            flights={cardFlights}
            formifyBursts={formifyBursts}
            disintegrations={disintegrations}
            speed={
              preferences.reduceAnimations === 'always'
                ? 'off'
                : speed >= 2
                  ? 'fast'
                  : preferences.cardMoveSpeed
            }
            cosmeticsByPlayer={cosmeticsByPlayer}
            performanceOptimization={preferences.performanceOptimization}
          />

          {/* Top Bar: Opponent Status/Hand + Replay Action Controls */}
          <div
            style={hudZoomStyle}
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-[#14394f] bg-[#061c2a] px-3 py-1.5"
          >
            <div data-zone-anchor={`${opponentId}:hand`} className="flex items-center gap-3 min-w-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-white leading-tight">
                  <span className="text-sky-300 uppercase tracking-wider text-[10px]">Replay</span>
                  <span className="text-sky-200/40" aria-hidden="true">·</span>
                  <span className="truncate">{opp.name}</span>
                  <span className="font-normal text-sky-200/70 truncate">
                    ({opponentId === 'player1' ? replay.summary.player1DeckName : replay.summary.player2DeckName})
                  </span>
                </div>
                <div className="text-[10px] text-rose-200/75 tabular-nums">
                  Top Hand: {opp.hand.length} card{opp.hand.length === 1 ? '' : 's'}
                </div>
              </div>

              <div className="hidden sm:flex items-center gap-1 pl-1">
                {opp.hand.slice(0, 8).map((cid, idx) => {
                  const oppCard = revealAllHands && cid !== HIDDEN_CARD_ID ? getCardById(cid) : undefined;
                  return oppCard ? (
                    <button
                      key={`opp_h_${idx}_${cid}`}
                      type="button"
                      onClick={() =>
                        setZoomedCardState({ cardId: oppCard.id, ownerId: opponentId })
                      }
                      onMouseEnter={() => handleHoverCard(oppCard.id, opponentId)}
                      onMouseLeave={() => handleHoverCard(null)}
                      className="h-9 w-6.5 overflow-hidden rounded border border-rose-400/50 transition-transform hover:-translate-y-0.5 hover:border-sky-300"
                      title={`${oppCard.name} — Click to zoom`}
                    >
                      <CardVisual
                        card={oppCard}
                        size="xs"
                        cosmetics={cosmeticsByPlayer[opponentId]}
                      />
                    </button>
                  ) : (
                    <img
                      key={`opp_hb_${idx}`}
                      src={CARD_BACK_IMAGE_URL}
                      alt={`${opp.name} hidden hand card`}
                      className="h-7 w-5 rounded border border-rose-500/40 object-cover shadow"
                    />
                  );
                })}
                {opp.hand.length > 8 && (
                  <span className="pl-1 font-mono text-[11px] font-bold text-rose-200 tabular-nums">
                    +{opp.hand.length - 8}
                  </span>
                )}
              </div>
            </div>

            {/* Right Controls */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setRevealAllHands((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  revealAllHands
                    ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                    : 'border-[#1f4b66] text-sky-200/80 hover:text-white'
                }`}
                title="Toggle visibility of top player's hand and face-down Set cards"
              >
                {revealAllHands ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                {revealAllHands ? 'Hands Revealed' : 'Spectator Fog'}
              </button>

              <button
                type="button"
                onClick={() => setViewerId((prev) => (prev === 'player1' ? 'player2' : 'player1'))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f4b66] px-2.5 py-1 text-xs font-medium text-sky-200/85 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
                title="Flip top and bottom board perspective"
              >
                <ArrowUpDown className="h-3.5 w-3.5" />
                Flip Board
              </button>

              <button
                type="button"
                onClick={() => setTimelineOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  timelineOpen
                    ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                    : 'border-[#1f4b66] text-sky-200/80 hover:text-white'
                }`}
              >
                <ListFilter className="h-3.5 w-3.5" />
                Steps ({steps.length})
              </button>

              <button
                type="button"
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f4b66] px-2.5 py-1 text-xs font-medium text-sky-200/85 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
              >
                {exportedFeedback ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {exportedFeedback ? 'Exported' : 'Export'}
              </button>

              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f4b66] px-2.5 py-1 text-xs font-medium text-sky-200/85 transition-colors hover:border-rose-400/60 hover:text-rose-200 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Close
              </button>
            </div>
          </div>

          {/* Floating Step Timeline Drawer */}
          {timelineOpen && (
            <div className="absolute right-3 top-12 z-30 w-80 sm:right-5 sm:w-96 rounded-xl border border-[#1b4965] bg-[#041520]/95 p-3 shadow-2xl backdrop-blur-md">
              <div className="mb-2 flex items-center justify-between gap-2 border-b border-[#14394f] pb-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-sky-200">
                  Match Steps
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={steps.length === 0}
                    onClick={handleCopySteps}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[#1f4b66] bg-[#072030] px-2 text-[10px] font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                    aria-label="Copy all match steps in chronological order"
                    title="Copy all steps in order"
                  >
                    {stepsCopiedFeedback ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {stepsCopiedFeedback ? 'Copied' : 'Copy Steps'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimelineOpen(false)}
                    className="rounded p-0.5 text-slate-400 hover:text-white"
                    aria-label="Close steps drawer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <div className="max-h-64 overflow-y-auto cf-scroll space-y-1">
                {steps.map((s) => {
                  const active = s.index === safeStepIdx;
                  return (
                    <button
                      key={s.index}
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        setStepIndex(s.index);
                      }}
                      className={`flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                        active
                          ? 'bg-sky-500/25 text-white ring-1 ring-sky-400/60'
                          : 'text-sky-100/80 hover:bg-[#082233]'
                      }`}
                    >
                      <span className="font-mono text-[10px] text-sky-300/80 tabular-nums shrink-0 pt-0.5">
                        #{s.index + 1} · T{s.turnNumber}
                        {s.phaseLabel ? ` ${s.phaseLabel}` : ''}
                      </span>
                      <span className="min-w-0 flex-1 leading-snug">
                        <span className="block">
                          {s.details && s.details.length > 0 ? s.details[0] : s.summary}
                        </span>
                        {s.details && s.details.length > 1 && (
                          <span className="mt-0.5 block space-y-0.5 text-[11px] text-sky-200/70">
                            {s.details.slice(1).map((line, li) => (
                              <span key={li} className="block">
                                • {line}
                              </span>
                            ))}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* CORE PLAYMAT ARENA */}
          <div className="relative flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-[#1a435c] bg-radial-[at_50%_50%] from-[#0a2b3f] via-[#051825] to-[#030f18] px-2 py-1.5 sm:px-4 sm:py-2 shadow-2xl">
            <div
              ref={arenaInnerRef}
              data-zone-anchor="arena:center"
              className="flex h-full w-full flex-col items-center justify-center overflow-hidden"
            >
              {/* TOP PLAYER HALF */}
              <div
                className="mx-auto flex flex-col"
                style={{ width: `${playmatWidthPx}px`, rowGap: `${rowGapPx}px` }}
              >
                {/* Row 1 */}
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
                      key={`ropp_set_${idx}`}
                      data-zone-anchor={`${opponentId}:set:${idx}`}
                      className="mx-auto"
                      style={{ width: `${arCardPx}px` }}
                    >
                      <PlayActionReactionSlot
                        state={displayState}
                        ownerId={opponentId}
                        viewerId={revealAllHands ? opponentId : viewerId}
                        setCard={oppSetSlots[idx]}
                        tone="cpu"
                        cosmetics={cosmeticsByPlayer[opponentId]}
                        onInspectCard={(cid, oid) => {
                          if (cid !== HIDDEN_CARD_ID) {
                            setZoomedCardState({ cardId: cid, ownerId: oid ?? opponentId });
                          }
                        }}
                        onHoverCard={handleHoverCard}
                      />
                    </div>
                  ))}
                  <div aria-hidden="true" />
                  <CoreHealthZone
                    value={opp.coreHealth}
                    max={displayState.customRules?.startingCoreHealth ?? STARTING_CORE_HEALTH}
                    tone="cpu"
                    label={opp.name}
                  />
                </div>

                {/* Row 2 */}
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
                    const char = oppBoardSlots[slotIdx];
                    const oppAttackEntry = char
                      ? displayState.pendingAttack.find((a) => a.attackerInstanceId === char.instanceId)
                      : undefined;
                    const oppBlockingEntries = char
                      ? displayState.pendingAttack.filter((a) =>
                          a.blockerInstanceIds.includes(char.instanceId)
                        )
                      : [];
                    const atkNum = char ? attackerNumberMap.get(char.instanceId) : undefined;
                    const blkNums = oppBlockingEntries
                      .map((e) => attackerNumberMap.get(e.attackerInstanceId))
                      .filter((n): n is number => n !== undefined);

                    return (
                      <div
                        key={`ropp_char_${slotIdx}`}
                        data-zone-anchor={`${opponentId}:board:${slotIdx}`}
                        className="mx-auto"
                        style={{ width: `${charCardPx}px` }}
                      >
                        <PlayCharacterSlot
                          state={displayState}
                          ownerId={opponentId}
                          char={char}
                          cosmetics={char ? cosmeticsByPlayer[char.ownerId] : undefined}
                          tone="cpu"
                          attackBadgeNumber={atkNum}
                          blockerCount={oppAttackEntry?.blockerInstanceIds.length ?? 0}
                          blockingBadgeNumbers={blkNums}
                          canClick={Boolean(char)}
                          onHoverCard={handleHoverCard}
                          onClick={
                            char
                              ? () =>
                                  setZoomedCardState({ cardId: char.cardId, ownerId: char.ownerId })
                              : undefined
                          }
                        />
                      </div>
                    );
                  })}
                  <CoreEnergyZone
                    value={opp.coreEnergy}
                    max={
                      displayState.customRules
                        ? displayState.customRules.energyCap
                        : MAX_CORE_ENERGY
                    }
                    tone="cpu"
                    label={opp.name}
                  />
                </div>
              </div>

              {/* CENTER PHASE & CURRENT STEP BAR */}
              <div
                ref={centerBarRef}
                style={{
                  ...hudZoomStyle,
                  marginTop: `${barGapPx}px`,
                  marginBottom: `${barGapPx}px`,
                }}
                className="relative w-full max-w-[1160px] shrink-0 rounded-xl border border-[#1b4965] bg-[#041520]/95 px-3 py-1.5 shadow-lg"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="rounded-md bg-[#0a2d42] px-2.5 py-0.5 font-mono text-xs font-bold text-sky-200 tabular-nums border border-sky-500/30">
                      Turn {displayState.turnNumber}
                    </span>
                    <span
                      className={`rounded-md px-2.5 py-0.5 text-xs font-bold ${
                        isViewerTurn
                          ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                          : 'bg-rose-500/20 text-rose-200 border border-rose-400/40'
                      }`}
                    >
                      {displayState.players[displayState.activePlayerId].name}&apos;s Turn
                    </span>

                    <div className="hidden md:flex items-center gap-1 pl-1">
                      {PHASE_STEPS.map((step) => {
                        const active = displayState.phase === step.id;
                        const skipped = displayState.turnNumber === 1 && step.id.startsWith('COMBAT');
                        return (
                          <span
                            key={step.id}
                            className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                              active
                                ? 'bg-sky-400 text-slate-950 font-bold'
                                : skipped
                                  ? 'text-slate-600 line-through'
                                  : 'text-sky-200/50'
                            }`}
                          >
                            {step.label}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 min-w-0">
                    <span className="truncate max-w-[320px] sm:max-w-[420px] text-xs font-medium text-sky-100/90">
                      {currentStep.summary}
                    </span>
                    {displayState.winnerId && (
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider shrink-0 ${
                          displayState.winnerId === viewerId
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                            : 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                        }`}
                      >
                        {displayState.players[displayState.winnerId].name} Won
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* BOTTOM PLAYER HALF */}
              <div
                className="mx-auto flex flex-col"
                style={{ width: `${playmatWidthPx}px`, rowGap: `${rowGapPx}px` }}
              >
                {/* Row 3 */}
                <div
                  className="grid items-center"
                  style={{ gridTemplateColumns: unifiedGridCols, columnGap: `${colGapPx}px` }}
                >
                  <CoreEnergyZone
                    value={me.coreEnergy}
                    max={
                      displayState.customRules
                        ? displayState.customRules.energyCap
                        : MAX_CORE_ENERGY
                    }
                    tone="player"
                    label={me.name}
                  />
                  {[0, 1, 2, 3].map((slotIdx) => {
                    const char = meBoardSlots[slotIdx];
                    const attackEntry = char
                      ? displayState.pendingAttack.find((a) => a.attackerInstanceId === char.instanceId)
                      : undefined;
                    const blockingEntries = char
                      ? displayState.pendingAttack.filter((a) =>
                          a.blockerInstanceIds.includes(char.instanceId)
                        )
                      : [];
                    const atkNum = char ? attackerNumberMap.get(char.instanceId) : undefined;
                    const blkNums = blockingEntries
                      .map((e) => attackerNumberMap.get(e.attackerInstanceId))
                      .filter((n): n is number => n !== undefined);

                    return (
                      <div
                        key={`rme_char_${slotIdx}`}
                        data-zone-anchor={`${viewerId}:board:${slotIdx}`}
                        className="mx-auto"
                        style={{ width: `${charCardPx}px` }}
                      >
                        <PlayCharacterSlot
                          state={displayState}
                          ownerId={viewerId}
                          char={char}
                          cosmetics={char ? cosmeticsByPlayer[char.ownerId] : undefined}
                          tone="player"
                          attackBadgeNumber={atkNum}
                          blockerCount={attackEntry?.blockerInstanceIds.length ?? 0}
                          blockingBadgeNumbers={blkNums}
                          canClick={Boolean(char)}
                          onHoverCard={handleHoverCard}
                          onClick={
                            char
                              ? () =>
                                  setZoomedCardState({ cardId: char.cardId, ownerId: char.ownerId })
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
                      onOpen={() => setPileModal({ title: `${me.name} Discard Pile`, ownerId: viewerId })}
                      onHoverCard={handleHoverCard}
                    />
                  </div>
                </div>

                {/* Row 4 */}
                <div
                  className="grid items-center"
                  style={{ gridTemplateColumns: unifiedGridCols, columnGap: `${colGapPx}px` }}
                >
                  <CoreHealthZone
                    value={me.coreHealth}
                    max={displayState.customRules?.startingCoreHealth ?? STARTING_CORE_HEALTH}
                    tone="player"
                    label={me.name}
                  />
                  <div aria-hidden="true" />
                  {[0, 1].map((idx) => (
                    <div
                      key={`rme_set_${idx}`}
                      data-zone-anchor={`${viewerId}:set:${idx}`}
                      className="mx-auto"
                      style={{ width: `${arCardPx}px` }}
                    >
                      <PlayActionReactionSlot
                        state={displayState}
                        ownerId={viewerId}
                        viewerId={viewerId}
                        setCard={meSetSlots[idx]}
                        tone="player"
                        cosmetics={cosmeticsByPlayer[viewerId]}
                        onInspectCard={(cid, oid) =>
                          setZoomedCardState({ cardId: cid, ownerId: oid ?? viewerId })
                        }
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

          {/* Bottom Dock: Player Hand + Replay Transport Controls */}
          <div className="flex shrink-0 flex-col gap-1.5">
            {/* Bottom Player Hand */}
            <section
              data-zone-anchor={`${viewerId}:hand`}
              className="shrink-0 rounded-xl border border-[#14394f] bg-[#061c2a] px-3 py-1.5"
            >
              <div className="flex items-center justify-between gap-2 mb-1 text-[11px] text-sky-200/75 tabular-nums">
                <span className="font-bold uppercase tracking-wider text-sky-200">
                  {me.name}&apos;s Hand ({me.hand.length})
                </span>
                <span className="text-[10px] text-sky-200/55">
                  Click any card to zoom · Space to Play/Pause · Arrow keys to Step
                </span>
              </div>

              {me.hand.length === 0 ? (
                <div className="flex h-10 items-center justify-center text-xs text-sky-200/50">
                  No cards in hand
                </div>
              ) : (
                <div className="flex items-center justify-start sm:justify-center gap-1.5 overflow-x-auto cf-scroll py-0.5">
                  {me.hand.map((cid, idx) => {
                    const card = getCardById(cid);
                    if (!card) return null;
                    return (
                      <button
                        key={`${cid}_${idx}`}
                        type="button"
                        onClick={() => setZoomedCardState({ cardId: card.id, ownerId: viewerId })}
                        onMouseEnter={() => handleHoverCard(card.id, viewerId)}
                        onMouseLeave={() => handleHoverCard(null)}
                        style={{ width: `${Math.min(64, handCardWidthPx)}px` }}
                        className="shrink-0 rounded-lg border border-[#1f4b66] transition-transform hover:-translate-y-0.5 hover:border-sky-400 focus-visible:outline-2 focus-visible:outline-sky-400"
                        title={`${card.name} — Click to zoom`}
                      >
                        <CardVisual card={card} size="sm" cosmetics={cosmeticsByPlayer[viewerId]} />
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Transport / Scrubber Bar */}
            <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[#1b4965] bg-[#041520] px-3 py-2">
              {/* Buttons */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={jumpToStart}
                  disabled={safeStepIdx === 0}
                  aria-label="Jump to start"
                  title="Restart (Home)"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#1f4b66] bg-[#072030] text-sky-100 hover:border-sky-400 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <SkipBack className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={stepBackward}
                  disabled={safeStepIdx === 0}
                  aria-label="Previous step"
                  title="Step Back (Left Arrow)"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#1f4b66] bg-[#072030] text-sky-100 hover:border-sky-400 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (safeStepIdx >= steps.length - 1) {
                      setStepIndex(0);
                      setIsPlaying(true);
                    } else {
                      setIsPlaying((p) => !p);
                    }
                  }}
                  aria-label={isPlaying ? 'Pause replay' : 'Play replay'}
                  title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap"
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {isPlaying ? 'Pause' : safeStepIdx >= steps.length - 1 ? 'Replay' : 'Play'}
                </button>
                <button
                  type="button"
                  onClick={stepForward}
                  disabled={safeStepIdx >= steps.length - 1}
                  aria-label="Next step"
                  title="Step Forward (Right Arrow)"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#1f4b66] bg-[#072030] text-sky-100 hover:border-sky-400 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={jumpToEnd}
                  disabled={safeStepIdx >= steps.length - 1}
                  aria-label="Jump to end"
                  title="Jump to End (End)"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#1f4b66] bg-[#072030] text-sky-100 hover:border-sky-400 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Scrubber */}
              <div className="flex min-w-[160px] flex-1 items-center gap-2.5">
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, steps.length - 1)}
                  value={safeStepIdx}
                  onChange={(e) => {
                    setIsPlaying(false);
                    setStepIndex(Number(e.target.value));
                  }}
                  aria-label="Replay timeline position"
                  className="h-1.5 w-full cursor-pointer accent-sky-400"
                />
                <span className="font-mono text-xs font-semibold text-sky-200 tabular-nums whitespace-nowrap shrink-0">
                  {safeStepIdx + 1} / {steps.length}
                </span>
              </div>

              {/* Jump to Turn + Speed */}
              <div className="flex items-center gap-2 shrink-0">
                <label className="flex items-center gap-1.5 text-xs text-sky-200/80">
                  <span className="hidden sm:inline">Turn</span>
                  <select
                    value={
                      turnJumpTargets.find((t) => t.turn === displayState.turnNumber)?.stepIdx ?? 0
                    }
                    onChange={(e) => {
                      setIsPlaying(false);
                      setStepIndex(Number(e.target.value));
                    }}
                    aria-label="Jump to turn"
                    className="h-8 rounded-lg border border-[#1f4b66] bg-[#072030] px-2 font-mono text-xs font-semibold text-white focus:border-sky-400 focus:outline-none tabular-nums"
                  >
                    {turnJumpTargets.map((t) => (
                      <option key={t.turn} value={t.stepIdx}>
                        Turn {t.turn}
                      </option>
                    ))}
                  </select>
                </label>

                <div
                  role="group"
                  aria-label="Playback speed"
                  className="inline-flex items-center rounded-lg border border-[#1f4b66] bg-[#072030] p-0.5 text-xs"
                >
                  {([0.5, 1, 2, 4] as PlaybackSpeed[]).map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setSpeed(spd)}
                      className={`rounded-md px-2 py-1 font-mono text-[11px] font-bold transition-colors tabular-nums ${
                        speed === spd
                          ? 'bg-sky-500 text-slate-950'
                          : 'text-sky-200/75 hover:text-white'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Modals inside Replay */}
        {pileModal && (
          <PileInspectorModal
            title={pileModal.title}
            cardIds={displayState.players[pileModal.ownerId].discardPile}
            ownerId={pileModal.ownerId}
            cosmetics={cosmeticsByPlayer[pileModal.ownerId]}
            onClose={() => setPileModal(null)}
            onHoverCard={handleHoverCard}
          />
        )}

        <AnimatePresence>
          {zoomedCard && (
            <CardZoomModal
              card={zoomedCard}
              cosmetics={
                zoomedCardState?.ownerId
                  ? cosmeticsByPlayer[zoomedCardState.ownerId]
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
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
};

interface ReplayImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportReplay: (replay: CoreForgeReplay) => void;
}

export const ReplayImportModal: React.FC<ReplayImportModalProps> = ({
  isOpen,
  onClose,
  onImportReplay,
}) => {
  const [rawText, setRawText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setRawText('');
    setError(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const tryLoadText = (text: string) => {
    const res = parseAndValidateReplay(text);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setError(null);
    onImportReplay(res.replay);
    onClose();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setRawText(content);
      tryLoadText(content);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#031018]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Import Match Replay"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-[#1d4862] bg-[#082233] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-[#14394f] pb-4">
          <h2 className="text-xl font-bold text-white">Import Match Replay</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-sky-200/70 transition-colors hover:bg-[#0f344a] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-4 text-xs text-sky-200/80">
          Upload an exported Core Forge replay <code className="text-sky-300">.json</code> file or
          paste its contents below to watch playback immediately.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-sky-400/50 bg-[#041520] px-4 py-2 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-300 hover:text-white whitespace-nowrap"
          >
            <Upload className="h-4 w-4 text-sky-400" />
            Choose Replay File (.json)
          </button>
        </div>

        <textarea
          value={rawText}
          onChange={(e) => {
            setRawText(e.target.value);
            if (error) setError(null);
          }}
          rows={8}
          placeholder='Paste exported replay JSON here (starts with {"format": "core-forge-replay"...})'
          className="mt-3 w-full rounded-lg border border-[#1d4862] bg-[#041520] p-3 font-mono text-xs leading-relaxed text-slate-200 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
        />

        {error && (
          <p className="mt-2 rounded-lg border border-rose-500/40 bg-rose-950/35 px-3 py-2 text-xs font-medium text-rose-200">
            {error}
          </p>
        )}

        <div className="mt-4 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#255573] px-4 py-2 text-xs font-semibold text-sky-100 hover:bg-[#0f344a]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!rawText.trim()}
            onClick={() => tryLoadText(rawText)}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Play className="h-3.5 w-3.5" />
            Load &amp; Watch Replay
          </button>
        </div>
      </div>
    </div>
  );
};
