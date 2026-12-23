import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Flame, Lock, Plus, Shield, Sparkles, Swords, ZoomIn } from 'lucide-react';
import { CardVisual } from '@/src/components/CardVisual';
import { useLongPress } from '@/src/components/play/useLongPress';
import { getCardById } from '@/src/data/cardCatalog';
import { CARD_BACK_IMAGE_URL, STAT_TOKEN_IMAGE_MAP, decomposeStatTokens } from '@/src/data/cardImages';
import {
  areAbilitiesNegated,
  getActiveEffects,
  getEffectiveDefense,
  getEffectivePower,
  getRemainingDefense,
} from '@/src/engine/effects';
import { isSetCardActivatable } from '@/src/engine/reducer';
import {
  BoardCharacter,
  CardId,
  GameState,
  PlayerId,
  SetCard,
} from '@/src/engine/types';
import type { CardCosmeticsSnapshot } from '@/src/utils/preferencesStorage';
import { playSfx } from '@/src/utils/soundEffects';

const CardGlimmerOverlay: React.FC<{
  kind: 'tap' | 'snap' | 'play' | 'absorb';
  loop?: boolean;
}> = ({ kind, loop = false }) => {
  const isSnap = kind === 'snap';
  const isPlay = kind === 'play';
  const isAbsorb = kind === 'absorb';
  const ringClass = loop ? 'cf-choosing-glimmer-ring' : 'cf-tap-glimmer-ring';
  const sheenClass = loop ? 'cf-choosing-glimmer-sheen' : 'cf-tap-glimmer-sheen';
  const sparkleClass = loop ? 'cf-choosing-sparkle' : 'cf-tap-sparkle';
  const boxShadow = isAbsorb
    ? 'inset 0 0 0 2.5px rgba(255, 255, 255, 0.98), inset 0 0 18px rgba(251, 191, 36, 0.72), 0 0 14px rgba(254, 243, 199, 0.65)'
    : isSnap
      ? 'inset 0 0 0 2px rgba(254, 240, 138, 0.95), inset 0 0 14px rgba(251, 191, 36, 0.6)'
      : isPlay
        ? 'inset 0 0 0 2px rgba(186, 230, 253, 0.95), inset 0 0 16px rgba(56, 189, 248, 0.65)'
        : 'inset 0 0 0 2px rgba(224, 242, 254, 0.95), inset 0 0 14px rgba(56, 189, 248, 0.58)';
  const sheenBg = isAbsorb
    ? 'linear-gradient(90deg, transparent 30%, rgba(255, 255, 255, 0.78) 48%, rgba(253, 224, 71, 0.55) 54%, transparent 70%)'
    : isSnap
      ? 'linear-gradient(90deg, transparent 36%, rgba(254, 249, 195, 0.52) 50%, transparent 64%)'
      : 'linear-gradient(90deg, transparent 36%, rgba(224, 242, 254, 0.52) 50%, transparent 64%)';
  const sparkles = [
    {
      top: '8%',
      right: '10%',
      size: isAbsorb ? 14 : 12,
      delay: '0ms',
      color: isAbsorb ? '#fef9c3' : isSnap ? '#fef08a' : '#e0f2fe',
    },
    { bottom: '12%', left: '9%', size: isAbsorb ? 12 : 10, delay: loop ? '320ms' : '50ms', color: '#ffffff' },
    {
      top: '20%',
      left: '8%',
      size: isAbsorb ? 10 : 8,
      delay: loop ? '640ms' : '95ms',
      color: isAbsorb || isSnap ? '#fde047' : '#7dd3fc',
    },
    {
      bottom: '10%',
      right: '11%',
      size: isAbsorb ? 11 : 9,
      delay: loop ? '960ms' : '125ms',
      color: isAbsorb ? '#ffffff' : isSnap ? '#fef9c3' : '#bae6fd',
    },
  ];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden rounded-lg motion-reduce:hidden"
    >
      {isAbsorb && (
        <motion.div
          initial={{ opacity: 0.75, scale: 0.72 }}
          animate={{ opacity: 0, scale: 1.18 }}
          transition={{ duration: 0.44, ease: 'easeOut' }}
          className="absolute inset-0 rounded-lg"
          style={{
            background:
              'radial-gradient(circle at 50% 50%, rgba(255, 255, 255, 0.85) 0%, rgba(253, 224, 71, 0.45) 45%, rgba(251, 191, 36, 0) 78%)',
          }}
        />
      )}
      <div className={`${ringClass} absolute inset-0 rounded-lg`} style={{ boxShadow }} />
      <div className={`${sheenClass} absolute -inset-[35%]`} style={{ background: sheenBg }} />
      {sparkles.map((s, idx) => (
        <svg
          key={idx}
          viewBox="0 0 16 16"
          fill="none"
          className={`${sparkleClass} absolute drop-shadow-[0_0_4px_rgba(255,255,255,0.85)]`}
          style={{
            top: s.top,
            right: s.right,
            bottom: s.bottom,
            left: s.left,
            width: `${s.size}px`,
            height: `${s.size}px`,
            animationDelay: s.delay,
          }}
        >
          <path
            d="M8 0.5L9.7 6.3L15.5 8L9.7 9.7L8 15.5L6.3 9.7L0.5 8L6.3 6.3L8 0.5Z"
            fill={s.color}
          />
        </svg>
      ))}
    </div>
  );
};

interface CharacterSlotProps {
  state: GameState;
  ownerId: PlayerId;
  char?: BoardCharacter;
  cosmetics?: CardCosmeticsSnapshot | null;
  tone: 'player' | 'cpu';
  activeChoiceKind?: 'tap' | 'snap' | null;
  isLegalTarget?: boolean;
  isSelectedAttacker?: boolean;
  isPendingBlocker?: boolean;
  isSelectedAsBlockerSource?: boolean;
  attackBadgeNumber?: number;
  blockerCount?: number;
  blockingBadgeNumbers?: number[];
  projectedBlockDamage?: number;
  canClick?: boolean;
  hintLabel?: string;
  canPlaceHere?: boolean;
  isExternalDragOver?: boolean;
  placeLabel?: string;
  onPlaceHere?: () => void;
  onDropCard?: () => void;
  onClick?: () => void;
  onZoomCard?: (cardId: CardId, ownerId?: PlayerId) => void;
  onPeekStart?: (cardId: CardId, ownerId?: PlayerId, instanceId?: string) => void;
  onPeekEnd?: () => void;
  onHoverCard?: (cardId: CardId | null, ownerId?: PlayerId, instanceId?: string) => void;
}

export const PlayCharacterSlot: React.FC<CharacterSlotProps> = ({
  state,
  ownerId,
  char,
  cosmetics,
  tone,
  activeChoiceKind = null,
  isLegalTarget = false,
  isSelectedAttacker = false,
  isPendingBlocker = false,
  isSelectedAsBlockerSource = false,
  attackBadgeNumber,
  blockerCount = 0,
  blockingBadgeNumbers,
  projectedBlockDamage,
  canClick = false,
  hintLabel,
  canPlaceHere = false,
  isExternalDragOver = false,
  placeLabel = 'Place Here',
  onPlaceHere,
  onDropCard,
  onClick,
  onZoomCard,
  onPeekStart,
  onPeekEnd,
  onHoverCard,
}) => {
  const longPress = useLongPress({
    onLongPress: () => {
      if (!char) return;
      const cid = char.cardId;
      const oid = char.ownerId ?? ownerId;
      if (onPeekStart) {
        onPeekStart(cid, oid, char.instanceId);
      } else if (onZoomCard) {
        onZoomCard(cid, oid);
      }
    },
    onLongPressEnd: onPeekStart ? onPeekEnd : undefined,
  });
  const [isDragOver, setIsDragOver] = useState(false);
  const [tokenTooltip, setTokenTooltip] = useState<{
    left: number;
    top: number;
    mode: 'hover' | 'tap';
  } | null>(null);
  const tokenWrapRef = useRef<HTMLDivElement | null>(null);
  const tokenTimerRef = useRef<number | null>(null);
  const prevInstanceIdRef = useRef<string | undefined>(char?.instanceId);
  const prevDmgRef = useRef<number>(char?.currentDamage ?? 0);
  const damageTimerRef = useRef<number | null>(null);
  const [damageDelta, setDamageDelta] = useState<number | null>(null);
  const prevFxInstanceIdRef = useRef<string | undefined>(char?.instanceId);
  const prevTappedRef = useRef<boolean>(Boolean(char?.tapped));
  const prevUsedAbilitiesRef = useRef<string>(
    char
      ? [...char.usedOncePerTurnAbilities, ...char.usedOnceWhileInPlayAbilities].join('|')
      : ''
  );
  const prevStackAbilityIdRef = useRef<string | null>(
    char
      ? state.responseWindow?.stack.find(
          (item) => item.kind === 'ACTIVATE_ABILITY' && item.sourceInstanceId === char.instanceId
        )?.id ??
        (state.responseWindow?.openedByAction.kind === 'ACTIVATE_ABILITY' &&
        state.responseWindow.openedByAction.sourceInstanceId === char.instanceId
          ? state.responseWindow.openedByAction.id
          : null)
      : null
  );
  const fxTimerRef = useRef<number | null>(null);
  const [tapSnapFx, setTapSnapFx] = useState<{
    id: number;
    kind: 'tap' | 'snap' | 'absorb';
  } | null>(null);

  const openTokenTooltip = (mode: 'hover' | 'tap') => {
    const el = tokenWrapRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const clampedLeft = Math.max(58, Math.min(window.innerWidth - 58, rect.left + rect.width / 2));
    const top = Math.max(36, rect.top - 6);
    if (tokenTimerRef.current !== null) {
      window.clearTimeout(tokenTimerRef.current);
      tokenTimerRef.current = null;
    }
    setTokenTooltip({ left: clampedLeft, top, mode });
    if (mode === 'tap') {
      tokenTimerRef.current = window.setTimeout(() => {
        tokenTimerRef.current = null;
        setTokenTooltip(null);
      }, 2800);
    }
  };

  const closeTokenTooltip = () => {
    if (tokenTimerRef.current !== null) {
      window.clearTimeout(tokenTimerRef.current);
      tokenTimerRef.current = null;
    }
    setTokenTooltip(null);
  };

  useEffect(() => {
    if (!tokenTooltip || tokenTooltip.mode !== 'tap') return;
    const onOutside = (e: PointerEvent) => {
      if (tokenWrapRef.current && tokenWrapRef.current.contains(e.target as Node)) return;
      closeTokenTooltip();
    };
    window.addEventListener('pointerdown', onOutside, true);
    return () => window.removeEventListener('pointerdown', onOutside, true);
  }, [tokenTooltip]);

  useEffect(() => {
    return () => {
      if (damageTimerRef.current !== null) {
        window.clearTimeout(damageTimerRef.current);
        damageTimerRef.current = null;
      }
      if (tokenTimerRef.current !== null) {
        window.clearTimeout(tokenTimerRef.current);
        tokenTimerRef.current = null;
      }
      if (fxTimerRef.current !== null) {
        window.clearTimeout(fxTimerRef.current);
        fxTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const nextInstanceId = char?.instanceId;
    const curr = char?.currentDamage ?? 0;

    if (nextInstanceId !== prevInstanceIdRef.current) {
      prevInstanceIdRef.current = nextInstanceId;
      prevDmgRef.current = curr;
      if (damageTimerRef.current !== null) {
        window.clearTimeout(damageTimerRef.current);
        damageTimerRef.current = null;
      }
      setDamageDelta(null);
      return;
    }

    const diff = curr - prevDmgRef.current;
    prevDmgRef.current = curr;

    if (char && diff > 0) {
      setDamageDelta(diff);
      if (damageTimerRef.current !== null) {
        window.clearTimeout(damageTimerRef.current);
      }
      damageTimerRef.current = window.setTimeout(() => {
        damageTimerRef.current = null;
        setDamageDelta(null);
      }, 950);
    } else if (!char || curr === 0) {
      if (damageTimerRef.current !== null) {
        window.clearTimeout(damageTimerRef.current);
        damageTimerRef.current = null;
      }
      setDamageDelta(null);
    }
  }, [char?.instanceId, char?.currentDamage]);

  useEffect(() => {
    const nextInstanceId = char?.instanceId;
    const isTapped = Boolean(char?.tapped);
    const usedIds = char
      ? [...char.usedOncePerTurnAbilities, ...char.usedOnceWhileInPlayAbilities]
      : [];
    const usedKey = usedIds.join('|');
    const stackAbilityItem = char
      ? state.responseWindow?.stack.find(
          (item) => item.kind === 'ACTIVATE_ABILITY' && item.sourceInstanceId === char.instanceId
        ) ??
        (state.responseWindow?.openedByAction.kind === 'ACTIVATE_ABILITY' &&
        state.responseWindow.openedByAction.sourceInstanceId === char.instanceId
          ? state.responseWindow.openedByAction
          : null)
      : null;
    const stackAbilityKey = stackAbilityItem?.id ?? null;

    if (nextInstanceId !== prevFxInstanceIdRef.current) {
      prevFxInstanceIdRef.current = nextInstanceId;
      prevTappedRef.current = isTapped;
      prevUsedAbilitiesRef.current = usedKey;
      prevStackAbilityIdRef.current = stackAbilityKey;
      if (fxTimerRef.current !== null) {
        window.clearTimeout(fxTimerRef.current);
        fxTimerRef.current = null;
      }
      setTapSnapFx(null);
      return;
    }

    const becameTapped = Boolean(char && !prevTappedRef.current && isTapped);
    const prevStackAbilityId = prevStackAbilityIdRef.current;
    const newStackAbility = Boolean(
      char && stackAbilityKey && stackAbilityKey !== prevStackAbilityId
    );
    const prevUsedList = prevUsedAbilitiesRef.current
      ? prevUsedAbilitiesRef.current.split('|')
      : [];
    const newlyUsedIds = char ? usedIds.filter((id) => !prevUsedList.includes(id)) : [];

    prevTappedRef.current = isTapped;
    prevUsedAbilitiesRef.current = usedKey;
    prevStackAbilityIdRef.current = stackAbilityKey;

    if (!char) return;

    const triggerFx = (kind: 'tap' | 'snap' | 'absorb', shouldPlaySfx: boolean, durationMs = 650) => {
      setTapSnapFx((prev) => ({
        id: (prev?.id ?? 0) + 1,
        kind,
      }));
      if (shouldPlaySfx) {
        playSfx('tap_snap');
      }
      if (fxTimerRef.current !== null) {
        window.clearTimeout(fxTimerRef.current);
      }
      fxTimerRef.current = window.setTimeout(() => {
        fxTimerRef.current = null;
        setTapSnapFx(null);
      }, durationMs);
    };

    // Case-by-case: Luke Cage (064) Unbreakable Skin absorbing a hit
    if (newlyUsedIds.includes('064_unbreakable_skin')) {
      triggerFx('absorb', true, 620);
      return;
    }

    const effects = getActiveEffects(state, char);
    const isSnapStackStart = Boolean(
      newStackAbility &&
        stackAbilityItem?.abilityId != null &&
        effects.some((e) => e.id === stackAbilityItem.abilityId && e.trigger === 'SNAP')
    );
    const isInstantSnapUse = Boolean(
      !prevStackAbilityId &&
        newlyUsedIds.some((id) => effects.some((e) => e.id === id && e.trigger === 'SNAP'))
    );
    const isSnapActivation = isSnapStackStart || isInstantSnapUse;

    if (isSnapActivation) {
      triggerFx('snap', true);
    } else if (becameTapped) {
      triggerFx('tap', true);
    }
  }, [
    char?.instanceId,
    char?.tapped,
    char?.usedOncePerTurnAbilities.length,
    char?.usedOnceWhileInPlayAbilities.length,
    state.responseWindow?.id,
    state.responseWindow?.stack.length,
  ]);

  useEffect(() => {
    if (!canPlaceHere) setIsDragOver(false);
  }, [canPlaceHere]);

  const emptyBorder =
    tone === 'player'
      ? 'border-sky-500/35 bg-[#062030]/60 text-sky-300/45'
      : 'border-rose-500/35 bg-[#240b16]/60 text-rose-300/45';

  if (!char) {
    if (canPlaceHere) {
      const showDragOver = isDragOver || isExternalDragOver;
      return (
        <motion.button
          type="button"
          onClick={onPlaceHere}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (!isDragOver) setIsDragOver(true);
          }}
          onDragEnter={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            onDropCard?.();
          }}
          animate={{ scale: showDragOver ? 1.05 : 1 }}
          transition={{ type: 'spring', stiffness: 450, damping: 26 }}
          className={`@container flex aspect-[5/7] w-full flex-col items-center justify-center gap-0.5 @[64px]:gap-1 overflow-hidden rounded-lg border-2 border-dashed p-0.5 @[64px]:p-1 text-center transition-colors focus-visible:outline-2 focus-visible:outline-emerald-400 cursor-pointer touch-manipulation ${
            showDragOver
              ? 'border-emerald-300 bg-emerald-500/25 text-emerald-100 shadow-[0_0_20px_rgba(52,211,153,0.5)]'
              : 'border-emerald-400/75 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20 shadow-[0_0_14px_rgba(52,211,153,0.22)] animate-pulse'
          }`}
          title={`Click or drop card here to place in this Character zone`}
        >
          <Plus className="h-4 w-4 @[72px]:h-5 @[72px]:w-5 shrink-0" />
          <span className="font-sans text-[7px] @[64px]:text-[8.5px] @[82px]:text-[9.5px] font-bold uppercase tracking-wide leading-tight">
            {showDragOver ? 'Drop' : placeLabel}
          </span>
        </motion.button>
      );
    }

    return (
      <div
        className={`@container flex aspect-[5/7] w-full items-center justify-center overflow-hidden rounded-lg border-2 border-dashed p-0.5 @[64px]:p-1 text-center ${emptyBorder}`}
      >
        <span className="font-sans text-[6.5px] @[62px]:text-[8px] @[82px]:text-[9px] font-bold uppercase tracking-wider @[72px]:tracking-widest select-none leading-tight">
          <span className="@[62px]:hidden">Char</span>
          <span className="hidden @[62px]:inline">Character</span>
        </span>
      </div>
    );
  }

  const card = getCardById(char.cardId);
  if (!card) return null;

  const effPower = getEffectivePower(state, char);
  const effDef = getEffectiveDefense(state, char);
  const remDef = getRemainingDefense(state, char);
  const basePower = char.copiedPower ?? card.power ?? 0;
  const baseDef = char.copiedDefense ?? card.defense ?? 0;
  const powerDelta = effPower - basePower;
  const defenseDelta = effDef - baseDef;
  const statTokens = decomposeStatTokens(powerDelta, defenseDelta);
  const visibleTokens = statTokens.slice(0, 5);
  const extraTokenCount = Math.max(0, statTokens.length - 5);
  const silenced = areAbilitiesNegated(state, char);
  const statsChanged = effPower !== basePower || remDef !== baseDef || effDef !== baseDef;

  const attackEntry = state.pendingAttack.find(
    (a) => a.attackerInstanceId === char.instanceId
  );
  const isAttacking = Boolean(attackEntry);
  const isBlocking = state.pendingAttack.some((a) =>
    a.blockerInstanceIds.includes(char.instanceId)
  );

  const ringClass = isLegalTarget
    ? 'ring-2 ring-emerald-400 shadow-[0_0_16px_rgba(52,211,153,0.45)] cursor-pointer'
    : isSelectedAttacker || isAttacking
      ? 'ring-2 ring-rose-400 shadow-[0_0_14px_rgba(251,113,133,0.4)]'
      : isSelectedAsBlockerSource || isBlocking || isPendingBlocker
        ? 'ring-2 ring-sky-400 shadow-[0_0_14px_rgba(56,189,248,0.4)]'
        : canClick
          ? 'hover:ring-2 hover:ring-sky-400/80 cursor-pointer'
          : '';

  const combatYOffset = isAttacking
    ? tone === 'player'
      ? -6
      : 6
    : isBlocking
      ? tone === 'player'
        ? -3
        : 3
      : 0;

  const hideExhaustedDuringCombat =
    isAttacking &&
    (state.phase === 'COMBAT_DECLARE_ATTACKERS' || state.phase === 'COMBAT_DECLARE_BLOCKERS');
  const showExhausted = char.exhausted && !char.tapped && !hideExhaustedDuringCombat;

  return (
    <motion.div
      key={char.instanceId}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={() => {
        if (longPress.consumeLongPress()) return;
        onClick?.();
      }}
      onPointerDown={longPress.onPointerDown}
      onPointerMove={longPress.onPointerMove}
      onPointerUp={longPress.onPointerUp}
      onPointerCancel={longPress.onPointerCancel}
      onPointerLeave={longPress.onPointerLeave}
      onContextMenu={longPress.onContextMenu}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      onMouseEnter={() => onHoverCard?.(char.cardId, char.ownerId ?? ownerId, char.instanceId)}
      onPointerEnter={(e) => {
        if (e.pointerType === 'touch') return;
        onHoverCard?.(char.cardId, char.ownerId ?? ownerId, char.instanceId);
      }}
      onMouseLeave={() => onHoverCard?.(null)}
      initial={{ opacity: 0, scale: 0.84, y: tone === 'player' ? 16 : -16 }}
      animate={{
        opacity: 1,
        scale: 1,
        y: combatYOffset,
        x: damageDelta !== null ? [0, -4, 4, -2, 0] : 0,
      }}
      whileHover={canClick || isLegalTarget ? { y: combatYOffset - 2, scale: 1.02 } : undefined}
      whileTap={onClick ? { scale: 0.97 } : undefined}
      transition={{
        default: { type: 'spring', stiffness: 420, damping: 26 },
        x: { type: 'tween', duration: 0.28, ease: 'easeInOut' },
      }}
      className={`@container group relative aspect-[5/7] w-full overflow-hidden rounded-lg select-none touch-manipulation focus-visible:outline-2 focus-visible:outline-sky-400 ${
        canClick || isLegalTarget ? 'cursor-pointer' : 'cursor-default'
      } ${ringClass}`}
      title={`${card.name} — Power ${effPower} / Defense ${remDef}/${effDef}${
        char.tapped ? ' (Tapped)' : ''
      }${showExhausted ? ' (Exhausted)' : ''}${
        blockingBadgeNumbers && blockingBadgeNumbers.length > 0
          ? ` — Blocking ${blockingBadgeNumbers.map((n) => `#${n}`).join(', ')}${
              projectedBlockDamage ? ` (Incoming ${projectedBlockDamage} dmg)` : ''
            }`
          : ''
      }`}
    >
      <CardVisual
        card={card}
        tapped={char.tapped}
        rotated180={tone === 'cpu'}
        dimmed={showExhausted}
        size="sm"
        cosmetics={cosmetics}
      />

      {/* One-shot Tap / Snap Glimmer first, then subtle waiting loop while choosing target */}
      {tapSnapFx ? (
        <CardGlimmerOverlay key={tapSnapFx.id} kind={tapSnapFx.kind} />
      ) : activeChoiceKind ? (
        <CardGlimmerOverlay kind={activeChoiceKind} loop />
      ) : null}

      {/* Floating Damage Hit Feedback */}
      <AnimatePresence>
        {damageDelta !== null && (
          <motion.span
            initial={{ opacity: 0, scale: 0.7, y: 4 }}
            animate={{ opacity: 1, scale: 1.15, y: -14 }}
            exit={{ opacity: 0, scale: 0.9, y: -24 }}
            transition={{ duration: 0.35 }}
            className="pointer-events-none absolute top-1/2 left-1/2 z-30 -translate-x-1/2 -translate-y-1/2 rounded-full border border-rose-400/70 bg-rose-600/95 px-2 py-0.5 font-mono text-xs font-extrabold text-white shadow-lg tabular-nums"
          >
            -{damageDelta}
          </motion.span>
        )}
      </AnimatePresence>

      {/* Top status badges */}
      <div className="pointer-events-none absolute top-0.5 @[68px]:top-1 inset-x-0.5 @[68px]:inset-x-1 flex flex-wrap items-center justify-between gap-0.5 @[68px]:gap-1">
        {char.tapped && (
          <span className="rounded bg-slate-950/90 px-1 @[68px]:px-1.5 py-0.5 text-[7px] @[68px]:text-[9px] font-bold uppercase tracking-wide text-sky-200 border border-white/15 leading-none">
            <span className="@[62px]:hidden">Tap</span>
            <span className="hidden @[62px]:inline">Tapped</span>
          </span>
        )}
        {showExhausted && (
          <span className="rounded bg-slate-950/90 px-1 @[68px]:px-1.5 py-0.5 text-[7px] @[68px]:text-[9px] font-bold uppercase tracking-wide text-slate-300 border border-white/15 leading-none">
            <span className="@[62px]:hidden">Exh</span>
            <span className="hidden @[62px]:inline">Exhausted</span>
          </span>
        )}
        {isAttacking && (
          <span className="inline-flex items-center gap-0.5 rounded bg-rose-600/95 px-1 @[68px]:px-1.5 py-0.5 text-[7.5px] @[68px]:text-[9px] font-bold uppercase text-white tabular-nums leading-none">
            <Swords className="h-2 w-2 @[68px]:h-2.5 @[68px]:w-2.5" />
            <span className="@[60px]:hidden">{attackBadgeNumber ? `#${attackBadgeNumber}` : 'Atk'}</span>
            <span className="hidden @[60px]:inline">Atk{attackBadgeNumber ? ` #${attackBadgeNumber}` : ''}</span>
          </span>
        )}
        {isAttacking && blockerCount > 0 && (
          <span className="inline-flex items-center gap-0.5 rounded bg-sky-600/95 px-1 @[68px]:px-1.5 py-0.5 text-[7.5px] @[68px]:text-[9px] font-bold uppercase text-white tabular-nums leading-none">
            <Shield className="h-2 w-2 @[68px]:h-2.5 @[68px]:w-2.5" />
            {blockerCount}
          </span>
        )}
        {isBlocking && (
          <span className="inline-flex max-w-full items-center gap-0.5 truncate rounded bg-sky-600/95 px-1 @[68px]:px-1.5 py-0.5 text-[7.5px] @[68px]:text-[9px] font-bold uppercase text-white tabular-nums leading-none">
            <Shield className="h-2 w-2 @[68px]:h-2.5 @[68px]:w-2.5 shrink-0" />
            <span className="truncate">
              <span className="@[62px]:hidden">
                {blockingBadgeNumbers && blockingBadgeNumbers.length > 0
                  ? blockingBadgeNumbers.map((n) => `#${n}`).join(',')
                  : 'Blk'}
              </span>
              <span className="hidden @[62px]:inline">
                Blk
                {blockingBadgeNumbers && blockingBadgeNumbers.length > 0
                  ? ` → ${blockingBadgeNumbers.map((n) => `#${n}`).join(', ')}`
                  : ''}
              </span>
            </span>
          </span>
        )}
        {char.blinkDirectDamageActive && (
          <span className="inline-flex items-center gap-0.5 rounded bg-indigo-600/95 px-1 py-0.5 text-[7.5px] @[68px]:text-[9px] font-bold text-white leading-none">
            <Flame className="h-2 w-2 @[68px]:h-2.5 @[68px]:w-2.5" />
            <span className="hidden @[62px]:inline">Blink</span>
          </span>
        )}
        {char.trappedByFalseMercy && (
          <span className="rounded bg-rose-900/95 px-1 py-0.5 text-[7px] @[68px]:text-[9px] font-bold text-rose-100 leading-none">
            <span className="@[62px]:hidden">Trp</span>
            <span className="hidden @[62px]:inline">Trapped</span>
          </span>
        )}
        {silenced && (
          <span className="inline-flex items-center gap-0.5 rounded bg-slate-900/95 px-1 py-0.5 text-[7.5px] @[68px]:text-[9px] font-bold text-rose-300 border border-rose-400/40 leading-none">
            <Lock className="h-2 w-2 @[68px]:h-2.5 @[68px]:w-2.5" />
          </span>
        )}
      </div>

      {/* Stacked Physical Stat Modifier Tokens (hover on desktop / tap on mobile for totals) */}
      {visibleTokens.length > 0 && (
        <div
          ref={tokenWrapRef}
          role="button"
          tabIndex={0}
          onMouseEnter={() => openTokenTooltip('hover')}
          onMouseLeave={() => {
            if (tokenTooltip?.mode === 'hover') closeTokenTooltip();
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (tokenTooltip) {
              closeTokenTooltip();
            } else {
              openTokenTooltip('tap');
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              if (tokenTooltip) {
                closeTokenTooltip();
              } else {
                openTokenTooltip('tap');
              }
            } else if (e.key === 'Escape' && tokenTooltip) {
              e.stopPropagation();
              closeTokenTooltip();
            }
          }}
          onBlur={() => closeTokenTooltip()}
          className="pointer-events-auto absolute bottom-5 @[72px]:bottom-6 left-0 @[72px]:left-0.5 z-20 flex min-h-[20px] min-w-[20px] cursor-help items-center p-0.5 focus-visible:outline-2 focus-visible:outline-sky-400 rounded-full"
          aria-label={`Stat modifiers: ${
            [
              powerDelta !== 0 ? `${powerDelta > 0 ? `+${powerDelta}` : powerDelta} PWR` : '',
              defenseDelta !== 0 ? `${defenseDelta > 0 ? `+${defenseDelta}` : defenseDelta} DEF` : '',
            ]
              .filter(Boolean)
              .join(', ')
          }`}
        >
          {visibleTokens.map((tokenKey, idx) => (
            <motion.img
              key={`${tokenKey}_${idx}`}
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 460, damping: 22 }}
              src={STAT_TOKEN_IMAGE_MAP[tokenKey]}
              alt={tokenKey}
              className={`h-3.5 w-3.5 @[64px]:h-5 @[64px]:w-5 @[90px]:h-6 @[90px]:w-6 rounded-full object-contain shadow-[0_2px_4px_rgba(0,0,0,0.8)] ring-1 ring-slate-950/90 ${
                idx > 0 ? '-ml-1.5 @[64px]:-ml-2.5 @[90px]:-ml-3' : ''
              } ${idx % 2 === 1 ? '-translate-y-0.5' : 'translate-y-0'}`}
            />
          ))}
          {extraTokenCount > 0 && (
            <span className="-ml-1 rounded-full border border-white/20 bg-slate-950/95 px-1 py-0.2 font-mono text-[7px] @[68px]:text-[8px] font-bold text-white shadow tabular-nums">
              +{extraTokenCount}
            </span>
          )}
        </div>
      )}

      {tokenTooltip &&
        (powerDelta !== 0 || defenseDelta !== 0) &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              left: `${tokenTooltip.left}px`,
              top: `${tokenTooltip.top}px`,
              transform: 'translate(-50%, -100%)',
              zIndex: 90,
            }}
            className="pointer-events-none flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-sky-400/55 bg-[#041520]/96 px-2.5 py-1 font-mono text-[11px] font-extrabold shadow-[0_8px_24px_rgba(0,0,0,0.85)] backdrop-blur-sm tabular-nums"
          >
            {powerDelta !== 0 && (
              <span className={powerDelta > 0 ? 'text-emerald-300' : 'text-rose-300'}>
                {powerDelta > 0 ? `+${powerDelta}` : powerDelta} PWR
              </span>
            )}
            {powerDelta !== 0 && defenseDelta !== 0 && (
              <span className="text-slate-500">/</span>
            )}
            {defenseDelta !== 0 && (
              <span className={defenseDelta > 0 ? 'text-emerald-300' : 'text-rose-300'}>
                {defenseDelta > 0 ? `+${defenseDelta}` : defenseDelta} DEF
              </span>
            )}
          </div>,
          document.body
        )}

      {/* Live Power / Remaining Defense Pill */}
      <div className="pointer-events-none absolute bottom-0.5 @[68px]:bottom-1 inset-x-0.5 @[68px]:inset-x-1 flex items-center justify-between gap-0.5 @[68px]:gap-1">
        {hintLabel ? (
          <span className="hidden @[58px]:inline-block rounded bg-emerald-500/95 px-1 @[76px]:px-1.5 py-0.5 text-[7.5px] @[76px]:text-[9px] font-bold text-slate-950 truncate leading-none">
            {hintLabel}
          </span>
        ) : (
          <span />
        )}
        <span
          className={`ml-auto inline-flex items-center gap-0.5 @[68px]:gap-1 rounded px-1 @[68px]:px-1.5 py-0.5 font-mono text-[8.5px] @[64px]:text-[10px] font-bold tabular-nums leading-none border ${
            statsChanged
              ? 'bg-slate-950/95 text-white border-sky-400/60'
              : 'bg-slate-950/85 text-slate-100 border-white/15'
          }`}
        >
          <span className="text-rose-300">{effPower}</span>
          <span className="text-slate-400">/</span>
          <span className={remDef < effDef ? 'text-orange-300' : 'text-emerald-300'}>
            {remDef}
          </span>
        </span>
      </div>
    </motion.div>
  );
};

interface SetSlotProps {
  state: GameState;
  ownerId: PlayerId;
  viewerId: PlayerId;
  setCard?: SetCard;
  resolvingCardId?: CardId | null;
  resolvingLabel?: string;
  isActiveChoice?: boolean;
  cosmetics?: CardCosmeticsSnapshot | null;
  tone: 'player' | 'cpu';
  canPlaceHere?: boolean;
  isExternalDragOver?: boolean;
  placeLabel?: string;
  onPlaceHere?: () => void;
  onDropCard?: () => void;
  onActivate?: (setCard: SetCard) => void;
  onInspectCard?: (cardId: CardId, ownerId?: PlayerId) => void;
  onPeekStart?: (cardId: CardId, ownerId?: PlayerId) => void;
  onPeekEnd?: () => void;
  onHoverCard?: (cardId: CardId | null, ownerId?: PlayerId) => void;
}

export const PlayActionReactionSlot: React.FC<SetSlotProps> = ({
  state,
  ownerId,
  viewerId,
  setCard,
  resolvingCardId,
  resolvingLabel = 'Resolving',
  isActiveChoice = false,
  cosmetics,
  tone,
  canPlaceHere = false,
  isExternalDragOver = false,
  placeLabel = 'Set / Play',
  onPlaceHere,
  onDropCard,
  onActivate,
  onInspectCard,
  onPeekStart,
  onPeekEnd,
  onHoverCard,
}) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const longPress = useLongPress({
    onLongPress: () => {
      const targetId =
        setCard && ownerId === viewerId
          ? setCard.cardId
          : resolvingCardId ?? null;
      if (!targetId) return;
      if (onPeekStart) {
        onPeekStart(targetId, ownerId);
      } else if (onInspectCard) {
        onInspectCard(targetId, ownerId);
      }
    },
    onLongPressEnd: onPeekStart ? onPeekEnd : undefined,
  });

  useEffect(() => {
    if (!canPlaceHere) setIsDragOver(false);
  }, [canPlaceHere]);

  const emptyBorder =
    tone === 'player'
      ? 'border-sky-500/35 bg-[#062030]/60 text-sky-300/45'
      : 'border-rose-500/35 bg-[#240b16]/60 text-rose-300/45';

  if (resolvingCardId && !setCard) {
    const resolvingCard = getCardById(resolvingCardId);
    if (resolvingCard) {
      return (
        <motion.button
          key={`resolving_${resolvingCard.id}`}
          type="button"
          onClick={() => {
            if (longPress.consumeLongPress()) return;
            onInspectCard?.(resolvingCard.id, ownerId);
          }}
          onPointerDown={longPress.onPointerDown}
          onPointerMove={longPress.onPointerMove}
          onPointerUp={longPress.onPointerUp}
          onPointerCancel={longPress.onPointerCancel}
          onPointerLeave={longPress.onPointerLeave}
          onContextMenu={longPress.onContextMenu}
          initial={{ opacity: 0, scale: 0.86, y: tone === 'player' ? 12 : -12 }}
          animate={{ opacity: 1, scale: 1.03, y: 0 }}
          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
          onMouseEnter={() => onHoverCard?.(resolvingCard.id, ownerId)}
          onMouseLeave={() => onHoverCard?.(null)}
          className="relative aspect-[5/7] w-full overflow-hidden rounded-lg ring-2 ring-sky-400 shadow-[0_0_18px_rgba(56,189,248,0.5)] cursor-pointer touch-manipulation select-none"
          title={`${resolvingCard.name} — Click to zoom`}
        >
          <CardVisual
            card={resolvingCard}
            rotated180={tone === 'cpu'}
            size="sm"
            cosmetics={cosmetics}
          />
          {resolvingLabel ? <CardGlimmerOverlay kind="play" loop /> : null}
          {resolvingLabel ? (
            <span className="absolute bottom-1 inset-x-1 z-20 truncate rounded bg-sky-500/95 px-1 py-0.5 text-center text-[8px] sm:text-[9px] font-bold text-slate-950 leading-none">
              {resolvingLabel}
            </span>
          ) : null}
        </motion.button>
      );
    }
  }

  if (!setCard) {
    if (canPlaceHere) {
      const showDragOver = isDragOver || isExternalDragOver;
      return (
        <motion.button
          type="button"
          onClick={onPlaceHere}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (!isDragOver) setIsDragOver(true);
          }}
          onDragEnter={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            onDropCard?.();
          }}
          animate={{ scale: showDragOver ? 1.05 : 1 }}
          transition={{ type: 'spring', stiffness: 450, damping: 26 }}
          className={`@container flex aspect-[5/7] w-full flex-col items-center justify-center gap-0.5 @[64px]:gap-1 overflow-hidden rounded-lg border-2 border-dashed p-0.5 @[64px]:p-1 text-center transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 cursor-pointer touch-manipulation ${
            showDragOver
              ? 'border-sky-300 bg-sky-500/25 text-white shadow-[0_0_20px_rgba(56,189,248,0.5)]'
              : 'border-sky-400/75 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20 shadow-[0_0_14px_rgba(56,189,248,0.22)] animate-pulse'
          }`}
          title="Click or drop card here to place in this Action/Reaction zone"
        >
          <Plus className="h-4 w-4 @[72px]:h-5 @[72px]:w-5 shrink-0" />
          <span className="font-sans text-[7px] @[64px]:text-[8.5px] @[82px]:text-[9.5px] font-bold uppercase tracking-wide leading-tight">
            {showDragOver ? 'Drop' : placeLabel}
          </span>
        </motion.button>
      );
    }

    return (
      <div
        className={`@container flex aspect-[5/7] w-full flex-col items-center justify-center overflow-hidden rounded-lg border-2 border-dashed p-0.5 @[64px]:p-1 text-center ${emptyBorder}`}
      >
        <span className="font-sans text-[7px] @[62px]:text-[8px] @[82px]:text-[9px] font-bold uppercase tracking-wider select-none leading-tight">
          <span className="@[62px]:hidden">A / R</span>
          <span className="hidden @[62px]:inline">Action / Reaction</span>
        </span>
      </div>
    );
  }

  const isOwn = ownerId === viewerId;
  const card = getCardById(setCard.cardId);

  if (!isOwn) {
    return (
      <motion.div
        key={setCard.instanceId}
        initial={{ opacity: 0, scale: 0.88, y: -10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 26 }}
        className="relative aspect-[5/7] w-full overflow-hidden rounded-lg border border-rose-500/30 shadow"
        title={`Face-down Set card (Turn ${setCard.turnSet})`}
      >
        <img
          src={CARD_BACK_IMAGE_URL}
          alt="Opponent face-down Set card"
          className="h-full w-full object-cover rotate-180"
        />
      </motion.div>
    );
  }

  if (!card) return null;

  const isActionCard = card.type === 'Action Card';
  const activatable = isSetCardActivatable(state, ownerId, setCard);
  const readyNextTurn = !isActionCard && setCard.turnSet >= state.turnNumber;

  return (
    <motion.div
      key={setCard.instanceId}
      onMouseEnter={() => onHoverCard?.(setCard.cardId, ownerId)}
      onMouseLeave={() => onHoverCard?.(null)}
      initial={{ opacity: 0, scale: 0.88, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      whileHover={{ y: -2, scale: 1.03 }}
      transition={{ type: 'spring', stiffness: 400, damping: 26 }}
      className={`group relative aspect-[5/7] w-full overflow-hidden rounded-lg ${
        isActiveChoice
          ? 'ring-2 ring-sky-300 shadow-[0_0_18px_rgba(56,189,248,0.55)]'
          : activatable
            ? 'ring-2 ring-emerald-400 shadow-[0_0_14px_rgba(52,211,153,0.45)]'
            : 'hover:ring-2 hover:ring-sky-400/80'
      }`}
    >
      <button
        type="button"
        onClick={() => {
          if (longPress.consumeLongPress()) return;
          if (activatable) {
            onActivate?.(setCard);
          } else {
            onInspectCard?.(setCard.cardId, ownerId);
          }
        }}
        onPointerDown={longPress.onPointerDown}
        onPointerMove={longPress.onPointerMove}
        onPointerUp={longPress.onPointerUp}
        onPointerCancel={longPress.onPointerCancel}
        onPointerLeave={longPress.onPointerLeave}
        onContextMenu={longPress.onContextMenu}
        className="block h-full w-full cursor-pointer rounded-lg touch-manipulation focus-visible:outline-2 focus-visible:outline-sky-400"
        title={`${card.name} (Set Turn ${setCard.turnSet})${
          activatable
            ? isActionCard
              ? ' — Click to play! (Or hold / tap icon to zoom)'
              : ' — Click to activate! (Or hold / tap icon to zoom)'
            : readyNextTurn
              ? ' — Ready next turn · Tap to zoom'
              : isActionCard
                ? ' — Conditions not met · Tap to zoom'
                : ' — Waiting for trigger · Tap to zoom'
        }`}
      >
        {/* Show own card face-up while actively choosing its target/options; otherwise card back */}
        <CardVisual
          card={card}
          faceDown={!isActiveChoice}
          size="sm"
          cosmetics={isActiveChoice ? cosmetics : undefined}
        />
      </button>

      {isActiveChoice && <CardGlimmerOverlay kind="play" loop />}

      {/* Always-available Zoom Button for own Set cards */}
      {onInspectCard && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onInspectCard(setCard.cardId, ownerId);
          }}
          className="absolute right-0.5 top-0.5 z-20 flex h-6 w-6 items-center justify-center rounded-md border border-sky-400/50 bg-[#041520]/90 text-sky-200 opacity-90 shadow transition-opacity hover:border-sky-300 hover:bg-sky-500 hover:text-slate-950 group-hover:opacity-100"
          title={`Inspect ${card.name}`}
          aria-label={`Inspect ${card.name}`}
        >
          <ZoomIn className="h-3 w-3" />
        </button>
      )}

      <div className="pointer-events-none absolute inset-x-0.5 bottom-0.5 z-20 flex flex-col items-center gap-0.5">
        {isActiveChoice ? (
          <span className="truncate max-w-full rounded bg-sky-500/95 px-1 py-0.5 text-[7px] sm:text-[8px] font-bold text-slate-950 leading-none">
            {resolvingLabel}
          </span>
        ) : (
          <>
            <span className="truncate max-w-full rounded bg-slate-950/90 px-1 py-0.5 text-[7px] sm:text-[8px] font-semibold text-sky-100 border border-white/15 leading-none">
              {card.name}
            </span>
            {activatable ? (
              <span className="inline-flex items-center gap-0.5 rounded bg-emerald-400 px-1 py-0.5 text-[7px] sm:text-[8px] font-bold uppercase text-slate-950 leading-none">
                <Sparkles className="h-2 w-2 sm:h-2.5 sm:w-2.5" />
                {isActionCard ? 'Play' : 'Act'}
              </span>
            ) : readyNextTurn ? (
              <span className="rounded bg-slate-900/90 px-1 py-0.5 text-[7px] sm:text-[8px] text-slate-300 leading-none">
                Next Turn
              </span>
            ) : null}
          </>
        )}
      </div>
    </motion.div>
  );
};
