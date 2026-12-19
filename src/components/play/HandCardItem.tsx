import React from 'react';
import { motion } from 'motion/react';
import { CardVisual } from '@/src/components/CardVisual';
import { useLongPress } from '@/src/components/play/useLongPress';
import { CardDefinition, CardId, PlayerId } from '@/src/engine/types';
import type { CardCosmeticsSnapshot } from '@/src/utils/preferencesStorage';

interface HandCardItemProps {
  stableKey: string;
  cardId: CardId;
  card: CardDefinition;
  idx: number;
  handIndex: number;
  viewerId: PlayerId;
  localCosmetics: CardCosmeticsSnapshot;
  widthPx: number;
  playable: boolean;
  settable: boolean;
  locked: boolean;
  canDrag: boolean;
  isSelected: boolean;
  isDragging: boolean;
  showPlayableGlow: boolean;
  showCostBubble: boolean;
  costBubbleLabel: string;
  costBubbleSizeClass: string;
  canAffordCost: boolean;
  /** Overlapping fan layout mode (mobile portrait & compact landscape). */
  fannedMode?: boolean;
  leftPx?: number;
  topPx?: number;
  rotateDeg?: number;
  zIndex?: number;
  onSelect: () => void;
  onZoom: () => void;
  onPeekStart?: () => void;
  onPeekEnd?: () => void;
  onTouchPointerDown?: (e: React.PointerEvent) => void;
  shouldSuppressClick?: () => boolean;
  onHover: (cardId: CardId | null, ownerId?: PlayerId) => void;
  onDragStartCard: (e: React.DragEvent) => void;
  onDragEndCard: () => void;
}

export const HandCardItem: React.FC<HandCardItemProps> = ({
  cardId,
  card,
  idx,
  viewerId,
  localCosmetics,
  widthPx,
  playable,
  settable,
  locked,
  canDrag,
  isSelected,
  isDragging,
  showPlayableGlow,
  showCostBubble,
  costBubbleLabel,
  costBubbleSizeClass,
  canAffordCost,
  fannedMode = false,
  leftPx = 0,
  topPx = 0,
  rotateDeg = 0,
  zIndex = 1,
  onSelect,
  onZoom,
  onPeekStart,
  onPeekEnd,
  onTouchPointerDown,
  shouldSuppressClick,
  onHover,
  onDragStartCard,
  onDragEndCard,
}) => {
  const longPress = useLongPress({
    onLongPress: onPeekStart ?? onZoom,
    onLongPressEnd: onPeekStart ? onPeekEnd : undefined,
  });

  const ringClass = isSelected
    ? 'ring-2 ring-sky-300 shadow-[0_6px_22px_rgba(56,189,248,0.6)]'
    : playable && showPlayableGlow
      ? 'ring-2 ring-emerald-400/80 shadow-[0_0_12px_rgba(52,211,153,0.3)]'
      : settable && showPlayableGlow
        ? 'ring-1 ring-sky-400/50'
        : playable || settable
          ? 'ring-1 ring-white/25'
          : fannedMode
            ? 'opacity-85'
            : 'opacity-70 hover:opacity-100';

  if (fannedMode) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.85, y: 18 }}
        animate={{
          opacity: isDragging ? 0 : 1,
          scale: isSelected ? 1.18 : 1,
          x: leftPx,
          y: isSelected ? topPx - 14 : topPx,
          rotate: isSelected ? 0 : rotateDeg,
        }}
        exit={{
          opacity: 0,
          scale: 0.8,
          y: -10,
          transition: { type: 'tween', duration: 0.14, ease: 'easeOut' },
        }}
        transition={{
          type: 'spring',
          stiffness: 520,
          damping: 32,
        }}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: widthPx,
          zIndex: isSelected ? 40 : zIndex,
          transformOrigin: '50% 85%',
        }}
        className={isDragging ? 'pointer-events-none' : ''}
      >
        <div
          draggable={canDrag}
          onDragStart={onDragStartCard}
          onDragEnd={onDragEndCard}
          className={canDrag ? 'cursor-grab active:cursor-grabbing' : ''}
        >
          <button
            type="button"
            onClick={() => {
              if (shouldSuppressClick?.() || longPress.consumeLongPress()) return;
              onSelect();
            }}
            onPointerDown={(e) => {
              longPress.onPointerDown(e);
              if (canDrag && e.pointerType === 'touch') {
                onTouchPointerDown?.(e);
              }
            }}
            onPointerMove={longPress.onPointerMove}
            onPointerUp={longPress.onPointerUp}
            onPointerCancel={longPress.onPointerCancel}
            onPointerLeave={longPress.onPointerLeave}
            onContextMenu={longPress.onContextMenu}
            onMouseEnter={() => onHover(cardId, viewerId)}
            onMouseLeave={() => onHover(null)}
            aria-label={`${card.name}, cost ${costBubbleLabel}${playable ? ', playable' : settable ? ', settable' : ''}${isSelected ? ', selected' : ''}`}
            style={{ width: widthPx }}
            className={`relative block min-h-[44px] min-w-[44px] rounded-lg transition-shadow duration-150 ${
              canDrag ? 'touch-none' : 'touch-manipulation'
            } select-none focus-visible:outline-2 focus-visible:outline-sky-300 ${ringClass}`}
          >
            <CardVisual
              card={card}
              size="md"
              dimmed={locked}
              cosmetics={localCosmetics}
            />
            {showCostBubble && (
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute top-0.5 left-0.5 z-20 inline-flex h-5 min-w-5 items-center justify-center rounded-full border-[1.5px] px-1 font-mono text-[10px] font-extrabold leading-none shadow-[0_2px_6px_rgba(0,0,0,0.95)] ring-1 ring-[#041520] tabular-nums ${
                  canAffordCost
                    ? 'border-sky-200 bg-gradient-to-b from-[#0d78b5] to-[#063859] text-white'
                    : 'border-slate-400/80 bg-slate-950/95 text-slate-200'
                }`}
              >
                {costBubbleLabel}
              </span>
            )}
            {locked && (
              <span className="absolute top-0.5 right-0.5 z-10 rounded bg-rose-600/95 px-1 py-0.5 text-[7px] font-bold text-white leading-none">
                Lock
              </span>
            )}
          </button>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, width: 0, y: 10, scale: 0.9 }}
      animate={{
        opacity: isDragging ? 0 : 1,
        width: isDragging ? 0 : widthPx,
        marginLeft: isDragging && idx > 0 ? -12 : 0,
        marginRight: isDragging && idx === 0 ? -12 : 0,
        y: isSelected ? -6 : 0,
        scale: isSelected ? 1.04 : 1,
      }}
      exit={{
        opacity: 0,
        width: 0,
        marginLeft: idx > 0 ? -12 : 0,
        marginRight: idx === 0 ? -12 : 0,
        y: -8,
        scale: 0.86,
        transition: { type: 'tween', duration: 0.12, ease: 'easeOut' },
      }}
      whileHover={isDragging ? undefined : { y: isSelected ? -7 : -5, scale: 1.05 }}
      transition={{
        width: { type: 'tween', duration: 0.11, ease: 'easeOut' },
        marginLeft: { type: 'tween', duration: 0.11, ease: 'easeOut' },
        marginRight: { type: 'tween', duration: 0.11, ease: 'easeOut' },
        opacity: { type: 'tween', duration: 0.1 },
        default: { type: 'spring', stiffness: 680, damping: 34 },
      }}
      className={`shrink-0 ${isDragging ? 'overflow-hidden pointer-events-none' : ''}`}
    >
      <div
        draggable={canDrag}
        onDragStart={onDragStartCard}
        onDragEnd={onDragEndCard}
        className={canDrag ? 'cursor-grab active:cursor-grabbing' : ''}
      >
        <button
          type="button"
          onClick={() => {
            if (shouldSuppressClick?.() || longPress.consumeLongPress()) return;
            onSelect();
          }}
          onPointerDown={(e) => {
            longPress.onPointerDown(e);
            if (canDrag && e.pointerType === 'touch') {
              onTouchPointerDown?.(e);
            }
          }}
          onPointerMove={longPress.onPointerMove}
          onPointerUp={longPress.onPointerUp}
          onPointerCancel={longPress.onPointerCancel}
          onPointerLeave={longPress.onPointerLeave}
          onContextMenu={longPress.onContextMenu}
          onMouseEnter={() => onHover(cardId, viewerId)}
          onMouseLeave={() => onHover(null)}
          style={{ width: `${widthPx}px` }}
          className={`relative shrink-0 rounded-lg transition-shadow duration-150 touch-manipulation select-none focus-visible:outline-2 focus-visible:outline-sky-400 ${ringClass}`}
        >
          <CardVisual
            card={card}
            size="md"
            dimmed={locked}
            cosmetics={localCosmetics}
          />
          {showCostBubble && (
            <span
              aria-label={`Cost ${costBubbleLabel}`}
              title={`Cost: ${costBubbleLabel} Core Energy`}
              className={`pointer-events-none absolute z-20 inline-flex items-center justify-center rounded-full border-2 font-mono font-extrabold leading-none shadow-[0_3px_10px_rgba(0,0,0,0.9)] ring-2 ring-[#041520] tabular-nums ${costBubbleSizeClass} ${
                canAffordCost
                  ? 'border-sky-300 bg-gradient-to-b from-[#0d6ca1] to-[#063859] text-white'
                  : 'border-slate-500/80 bg-slate-950/95 text-slate-300'
              }`}
            >
              {costBubbleLabel}
            </span>
          )}
          {locked && (
            <span className="absolute top-1 right-1 z-10 rounded bg-rose-600/95 px-1 py-0.5 text-[8px] font-bold text-white">
              Locked
            </span>
          )}
        </button>
      </div>
    </motion.div>
  );
};
