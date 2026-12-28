import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, Heart, Layers, Trash2, Zap } from 'lucide-react';
import { CARD_BACK_IMAGE_URL } from '@/src/data/cardImages';
import { getCardById } from '@/src/data/cardCatalog';
import { CardVisual } from '@/src/components/CardVisual';
import { CardId, PlayerId } from '@/src/engine/types';
import type { CardCosmeticsSnapshot } from '@/src/utils/preferencesStorage';

interface MeterProps {
  value: number;
  max: number | null;
  tone: 'player' | 'cpu';
  label: string;
}

interface DeltaEvent {
  amount: number;
  key: number;
}

export const CoreHealthZone: React.FC<MeterProps> = ({ value, max, tone, label }) => {
  const prevRef = useRef(value);
  const seqRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const [deltaEvent, setDeltaEvent] = useState<DeltaEvent | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const diff = value - prevRef.current;
    prevRef.current = value;
    if (diff !== 0) {
      seqRef.current += 1;
      setDeltaEvent({ amount: diff, key: seqRef.current });
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setDeltaEvent(null);
      }, 1150);
    }
  }, [value]);

  const delta = deltaEvent?.amount ?? null;
  const isGain = delta !== null && delta > 0;
  const isLoss = delta !== null && delta < 0;
  const isCritical = value <= 6;

  const borderClass =
    tone === 'player'
      ? 'border-sky-500/45 bg-gradient-to-b from-[#07263a] to-[#041826]'
      : 'border-rose-500/45 bg-gradient-to-b from-[#2b0d1b] to-[#170710]';

  const iconColor =
    tone === 'player'
      ? isCritical
        ? 'text-rose-400'
        : 'text-emerald-400'
      : 'text-rose-400';

  return (
    <motion.div
      animate={
        isLoss
          ? { x: [0, -4, 4, -2, 0], scale: [1, 0.96, 1] }
          : isGain
            ? { scale: [1, 1.05, 1] }
            : { x: 0, scale: 1 }
      }
      transition={{ type: 'tween', duration: 0.3 }}
      className={`@container relative flex aspect-[5/7] w-full flex-col items-center justify-between overflow-visible rounded-lg border-2 p-1 @[64px]:p-1.5 @[76px]:p-2 shadow-inner ${borderClass}`}
      aria-label={`${label} Core Health ${value} of ${max}`}
    >
      <span className="font-sans text-[7px] @[64px]:text-[8.5px] @[82px]:text-[10px] @[104px]:text-[11px] font-bold tracking-wider uppercase text-slate-200/90 text-center leading-none">
        <span className="@[62px]:hidden">HP</span>
        <span className="hidden @[62px]:inline">Core Health</span>
      </span>

      <div className="relative flex flex-col items-center justify-center my-auto">
        <div className="relative flex items-center justify-center">
          {/* Expanding gain/loss halo ring around Heart icon */}
          <AnimatePresence>
            {deltaEvent && (
              <motion.span
                key={`hp_ring_${deltaEvent.key}`}
                initial={{ scale: 0.8, opacity: 0.95 }}
                animate={{ scale: 1.75, opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ type: 'tween', duration: 0.55, ease: 'easeOut' }}
                className={`pointer-events-none absolute inset-0 rounded-full border-2 ${
                  deltaEvent.amount > 0
                    ? 'border-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.75)]'
                    : 'border-rose-400 shadow-[0_0_16px_rgba(251,113,133,0.75)]'
                }`}
              />
            )}
          </AnimatePresence>

          <motion.div
            key={deltaEvent ? `hp_icon_${deltaEvent.key}` : 'hp_icon_idle'}
            animate={
              isGain
                ? { scale: [1, 1.32, 1], y: [0, -3, 0] }
                : isLoss
                  ? { scale: [1, 0.8, 1.1, 1], rotate: [0, -12, 12, 0] }
                  : isCritical
                    ? { scale: [1, 1.1, 1] }
                    : { scale: 1, y: 0, rotate: 0 }
            }
            transition={{
              type: 'tween',
              duration: isGain || isLoss ? 0.42 : 1.4,
              repeat: !isGain && !isLoss && isCritical ? Infinity : 0,
            }}
            className={`relative z-10 flex h-5 w-5 @[54px]:h-7 @[54px]:w-7 @[64px]:h-9 @[64px]:w-9 @[82px]:h-11 @[82px]:w-11 @[104px]:h-13 @[104px]:w-13 items-center justify-center rounded-full border-2 transition-colors ${
              isGain
                ? 'border-emerald-300 bg-emerald-500/30 shadow-[0_0_16px_rgba(52,211,153,0.55)]'
                : isLoss
                  ? 'border-rose-400 bg-rose-500/35 shadow-[0_0_16px_rgba(244,63,94,0.55)]'
                  : tone === 'player'
                    ? 'border-emerald-400/45 bg-emerald-500/15'
                    : 'border-rose-400/45 bg-rose-500/15'
            }`}
          >
            <Heart
              className={`h-3 w-3 @[54px]:h-4 @[54px]:w-4 @[64px]:h-5 @[64px]:w-5 @[82px]:h-6 @[82px]:w-6 @[104px]:h-7 @[104px]:w-7 fill-current ${iconColor}`}
            />
          </motion.div>
        </div>

        <motion.div
          key={`hp_val_${value}`}
          initial={{ scale: 1.28, opacity: 0.65 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'tween', duration: 0.24, ease: 'easeOut' }}
          className={`mt-0.5 @[64px]:mt-1 @[82px]:mt-1.5 font-mono text-sm @[54px]:text-base @[64px]:text-xl @[82px]:text-2xl @[104px]:text-3xl font-extrabold tabular-nums leading-none transition-colors ${
            isGain ? 'text-emerald-300' : isLoss ? 'text-rose-300' : 'text-white'
          }`}
        >
          {value}
          <span className="hidden @[60px]:inline text-[9px] @[68px]:text-xs @[90px]:text-sm font-medium text-slate-400">
            /{max}
          </span>
        </motion.div>

        <AnimatePresence>
          {deltaEvent && (
            <motion.span
              key={`hp_delta_${deltaEvent.key}`}
              initial={{ opacity: 0, y: 6, scale: 0.75 }}
              animate={{ opacity: [0, 1, 1, 0], y: [6, -12, -18, -24], scale: [0.75, 1.12, 1, 0.9] }}
              exit={{ opacity: 0 }}
              transition={{ type: 'tween', duration: 1.05, times: [0, 0.2, 0.72, 1], ease: 'easeOut' }}
              className={`pointer-events-none absolute -top-2.5 z-20 rounded-full border px-1.5 py-0.5 font-mono text-[10px] @[76px]:text-xs font-extrabold shadow-lg tabular-nums ${
                deltaEvent.amount > 0
                  ? 'border-emerald-300/80 bg-emerald-500/95 text-slate-950'
                  : 'border-rose-300/80 bg-rose-600/95 text-white'
              }`}
            >
              {deltaEvent.amount > 0 ? `+${deltaEvent.amount}` : deltaEvent.amount}
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      <div className="hidden @[52px]:block text-center text-[7.5px] @[72px]:text-[9.5px] @[96px]:text-[10.5px] font-semibold uppercase tracking-wider text-slate-300/80 truncate max-w-full leading-tight">
        {label}
      </div>
    </motion.div>
  );
};

export const CoreEnergyZone: React.FC<MeterProps> = ({ value, max, tone, label }) => {
  const prevRef = useRef(value);
  const seqRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const [deltaEvent, setDeltaEvent] = useState<DeltaEvent | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const diff = value - prevRef.current;
    prevRef.current = value;
    if (diff !== 0) {
      seqRef.current += 1;
      setDeltaEvent({ amount: diff, key: seqRef.current });
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setDeltaEvent(null);
      }, 1150);
    }
  }, [value]);

  const delta = deltaEvent?.amount ?? null;
  const isGain = delta !== null && delta > 0;
  const isLoss = delta !== null && delta < 0;

  const borderClass =
    tone === 'player'
      ? 'border-sky-500/45 bg-gradient-to-b from-[#062438] to-[#041522]'
      : 'border-rose-500/45 bg-gradient-to-b from-[#260e1c] to-[#150711]';

  return (
    <motion.div
      animate={
        isGain
          ? { scale: [1, 1.05, 1] }
          : isLoss
            ? { scale: [1, 0.985, 1] }
            : { scale: 1 }
      }
      transition={{ type: 'tween', duration: isLoss ? 0.22 : 0.28 }}
      className={`@container relative flex aspect-[5/7] w-full flex-col items-center justify-between overflow-visible rounded-lg border-2 p-1 @[64px]:p-1.5 @[76px]:p-2 shadow-inner ${borderClass}`}
      aria-label={`${label} Core Energy ${value}${max !== null ? ` of ${max}` : ''}`}
    >
      <span className="font-sans text-[7px] @[64px]:text-[8.5px] @[82px]:text-[10px] @[104px]:text-[11px] font-bold tracking-wider uppercase text-slate-200/90 text-center leading-none">
        <span className="@[62px]:hidden">ENG</span>
        <span className="hidden @[62px]:inline">Core Energy</span>
      </span>

      <div className="relative flex flex-col items-center justify-center my-auto">
        <div className="relative flex items-center justify-center">
          {/* Expanding/contracting pulse ring around Bolt icon */}
          <AnimatePresence>
            {deltaEvent && (
              <motion.span
                key={`en_ring_${deltaEvent.key}`}
                initial={{
                  scale: deltaEvent.amount > 0 ? 0.8 : 1.12,
                  opacity: deltaEvent.amount > 0 ? 0.95 : 0.55,
                }}
                animate={{
                  scale: deltaEvent.amount > 0 ? 1.75 : 0.92,
                  opacity: 0,
                }}
                exit={{ opacity: 0 }}
                transition={{
                  type: 'tween',
                  duration: deltaEvent.amount > 0 ? 0.52 : 0.34,
                  ease: 'easeOut',
                }}
                className={`pointer-events-none absolute inset-0 rounded-full ${
                  deltaEvent.amount > 0
                    ? 'border-2 border-sky-300 shadow-[0_0_16px_rgba(56,189,248,0.8)]'
                    : 'border border-amber-300/75 shadow-[0_0_8px_rgba(251,191,36,0.4)]'
                }`}
              />
            )}
          </AnimatePresence>

          <motion.div
            key={deltaEvent ? `en_icon_${deltaEvent.key}` : 'en_icon_idle'}
            animate={
              isGain
                ? { scale: [1, 1.34, 1], rotate: [0, -14, 14, 0] }
                : isLoss
                  ? { scale: [1, 0.91, 1.02, 1], y: [0, 1.5, 0] }
                  : { scale: 1, rotate: 0, y: 0 }
            }
            transition={{ type: 'tween', duration: isLoss ? 0.28 : 0.4 }}
            className={`relative z-10 flex h-5 w-5 @[54px]:h-7 @[54px]:w-7 @[64px]:h-9 @[64px]:w-9 @[82px]:h-11 @[82px]:w-11 @[104px]:h-13 @[104px]:w-13 items-center justify-center rounded-full border-2 transition-colors ${
              isGain
                ? 'border-sky-300 bg-sky-500/35 text-sky-200 shadow-[0_0_18px_rgba(56,189,248,0.65)]'
                : isLoss
                  ? 'border-amber-300/70 bg-amber-500/20 text-amber-200 shadow-[0_0_8px_rgba(251,191,36,0.3)]'
                  : tone === 'player'
                    ? 'border-sky-400/50 bg-sky-500/15 text-sky-300'
                    : 'border-rose-400/50 bg-rose-500/15 text-rose-300'
            }`}
          >
            <Zap className="h-3 w-3 @[54px]:h-4 @[54px]:w-4 @[64px]:h-5 @[64px]:w-5 @[82px]:h-6 @[82px]:w-6 @[104px]:h-7 @[104px]:w-7 fill-current" />
          </motion.div>
        </div>

        <motion.div
          key={`en_val_${value}`}
          initial={{ scale: isLoss ? 1.08 : 1.28, opacity: isLoss ? 0.85 : 0.65 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'tween', duration: isLoss ? 0.18 : 0.24, ease: 'easeOut' }}
          className={`mt-0.5 @[64px]:mt-1 @[82px]:mt-1.5 font-mono text-sm @[54px]:text-base @[64px]:text-xl @[82px]:text-2xl @[104px]:text-3xl font-extrabold tabular-nums leading-none transition-colors ${
            isGain ? 'text-sky-300' : isLoss ? 'text-amber-300' : 'text-white'
          }`}
        >
          {value}
          <span className="hidden @[60px]:inline text-[9px] @[68px]:text-xs @[90px]:text-sm font-medium text-slate-400">
            /{max === null ? '∞' : max}
          </span>
        </motion.div>

        <AnimatePresence>
          {deltaEvent && (
            <motion.span
              key={`en_delta_${deltaEvent.key}`}
              initial={
                deltaEvent.amount > 0
                  ? { opacity: 0, y: 6, scale: 0.75 }
                  : { opacity: 0, y: 4, scale: 0.75 }
              }
              animate={
                deltaEvent.amount > 0
                  ? { opacity: [0, 1, 1, 0], y: [6, -12, -18, -24], scale: [0.75, 1.12, 1, 0.9] }
                  : { opacity: [0, 0.92, 0.92, 0], y: [4, -7, -11, -14], scale: [0.75, 0.94, 0.88, 0.8] }
              }
              exit={{ opacity: 0 }}
              transition={{
                type: 'tween',
                duration: deltaEvent.amount > 0 ? 1.05 : 0.82,
                times: [0, 0.2, 0.72, 1],
                ease: 'easeOut',
              }}
              className={`pointer-events-none absolute -top-2 z-20 rounded-full border font-mono font-extrabold shadow-md tabular-nums ${
                deltaEvent.amount > 0
                  ? 'border-sky-200/85 bg-sky-400/95 px-1.5 py-0.5 text-[10px] @[76px]:text-xs text-slate-950'
                  : 'border-amber-200/75 bg-amber-500/90 px-1 py-0 text-[9px] @[76px]:text-[10px] text-slate-950'
              }`}
            >
              {deltaEvent.amount > 0 ? `+${deltaEvent.amount}` : deltaEvent.amount}
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      <div className="hidden @[52px]:block text-center text-[7.5px] @[72px]:text-[9.5px] @[96px]:text-[10.5px] font-semibold uppercase tracking-wider text-slate-300/80 truncate max-w-full leading-tight">
        {label}
      </div>
    </motion.div>
  );
};

export const DeckZoneSlot: React.FC<{
  count: number;
  tone: 'player' | 'cpu';
}> = ({ count, tone }) => {
  const borderClass =
    tone === 'player' ? 'border-sky-500/45 bg-[#061e2e]' : 'border-rose-500/45 bg-[#1e0a14]';

  return (
    <div
      className={`@container relative flex aspect-[5/7] w-full flex-col items-center justify-center overflow-hidden rounded-lg border-2 ${borderClass}`}
      title={`Deck: ${count} cards remaining${count === 0 ? ' (-2 Core Health per Setup phase!)' : ''}`}
    >
      {count > 0 ? (
        <>
          <img
            src={CARD_BACK_IMAGE_URL}
            alt="Deck card back"
            className={`h-full w-full object-cover opacity-90 ${tone === 'cpu' ? 'rotate-180' : ''}`}
            loading="lazy"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/20 to-transparent" />
          <div className="absolute bottom-1 @[76px]:bottom-1.5 inset-x-1 flex flex-col items-center">
            <span className="inline-flex items-center gap-0.5 @[76px]:gap-1 rounded bg-slate-950/85 px-1 @[76px]:px-1.5 py-0.5 font-mono text-[9px] @[76px]:text-[11px] font-bold text-white tabular-nums border border-white/10">
              <Layers className="h-2.5 w-2.5 @[76px]:h-3 @[76px]:w-3 text-sky-300" />
              {count}
            </span>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center p-1 @[76px]:p-2 text-center">
          <AlertTriangle className="h-3.5 w-3.5 @[76px]:h-5 @[76px]:w-5 text-rose-400" />
          <span className="mt-0.5 @[76px]:mt-1 font-mono text-[10px] @[76px]:text-xs font-bold text-rose-300 tabular-nums">0</span>
          <span className="mt-0.5 text-[7px] @[76px]:text-[9px] font-semibold text-rose-200/80 leading-tight">
            -2 HP / Setup
          </span>
        </div>
      )}
    </div>
  );
};

export const DiscardZoneSlot: React.FC<{
  cards: CardId[];
  tone: 'player' | 'cpu';
  ownerId?: PlayerId;
  cosmetics?: CardCosmeticsSnapshot | null;
  hasFallenKyrieReady?: boolean;
  onOpen: () => void;
  onHoverCard?: (cardId: CardId | null, ownerId?: PlayerId) => void;
}> = ({ cards, tone, ownerId, cosmetics, hasFallenKyrieReady = false, onOpen, onHoverCard }) => {
  const topCardId = cards.length > 0 ? cards[cards.length - 1] : null;
  const topCard = topCardId ? getCardById(topCardId) : undefined;
  const borderClass =
    tone === 'player'
      ? 'border-sky-500/45 bg-[#061e2e] hover:border-sky-400'
      : 'border-rose-500/45 bg-[#1e0a14] hover:border-rose-400';

  return (
    <button
      type="button"
      onClick={onOpen}
      onMouseEnter={() => topCardId && onHoverCard?.(topCardId, ownerId)}
      onMouseLeave={() => onHoverCard?.(null)}
      className={`@container group relative flex aspect-[5/7] w-full flex-col items-center justify-center overflow-hidden rounded-lg border-2 transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${borderClass} ${
        hasFallenKyrieReady ? 'ring-2 ring-emerald-400' : ''
      }`}
      title={`Discard Pile (${cards.length} cards) — Click to inspect`}
    >
      {topCard ? (
        <>
          <CardVisual
            card={topCard}
            rotated180={tone === 'cpu'}
            size="sm"
            cosmetics={cosmetics}
            className="opacity-85 group-hover:opacity-100"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-transparent to-transparent" />
          <div className="absolute bottom-1 @[76px]:bottom-1.5 inset-x-1 flex items-center justify-center gap-1">
            <span className="inline-flex items-center gap-0.5 @[76px]:gap-1 rounded bg-slate-950/90 px-1 @[76px]:px-1.5 py-0.5 font-mono text-[9px] @[76px]:text-[10px] font-bold text-white tabular-nums border border-white/10">
              <Trash2 className="h-2.5 w-2.5 text-slate-300" />
              {cards.length}
            </span>
          </div>
          {hasFallenKyrieReady && (
            <span className="absolute top-1 inset-x-1 rounded bg-emerald-500/90 px-1 py-0.5 text-[7.5px] @[76px]:text-[9px] font-bold text-slate-950 text-center">
              Kyrie Ready
            </span>
          )}
        </>
      ) : (
        <div className="flex flex-col items-center justify-center p-1 @[76px]:p-1.5 text-center">
          <span className="font-sans text-[6.5px] @[68px]:text-[8px] @[82px]:text-[9px] font-bold uppercase tracking-wider text-slate-400/75 leading-tight">
            <span className="@[58px]:hidden">Disc</span>
            <span className="hidden @[58px]:inline">Discard Pile</span>
          </span>
          <span className="mt-0.5 @[76px]:mt-1 font-mono text-[10px] @[76px]:text-[11px] font-bold text-slate-400 tabular-nums">0</span>
        </div>
      )}
    </button>
  );
};
