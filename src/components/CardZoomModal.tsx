import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Crown, FlipHorizontal2, Minus, Plus, X } from 'lucide-react';
import { CardVisual, ClassIcon } from '@/src/components/CardVisual';
import { useAltArt } from '@/src/context/AltArtContext';
import { getCardCostDisplay, isCharacterCard } from '@/src/data/cardCatalog';
import { getAltArtMeta } from '@/src/data/cardImages';
import { CardDefinition } from '@/src/engine/types';
import type { CardCosmeticsSnapshot } from '@/src/utils/preferencesStorage';

interface CardZoomModalProps {
  card: CardDefinition | null;
  mode?: 'deckbuilder' | 'leader-select' | 'play';
  cosmetics?: CardCosmeticsSnapshot | null;
  onClose: () => void;
  quantityInDeck: number;
  isLeader: boolean;
  canAddReason?: string;
  canAdd: boolean;
  canRemove?: boolean;
  canRemoveReason?: string;
  onAdd: (cardId: string) => void;
  onRemove: (cardId: string) => void;
  onSetLeader: (cardId: string) => void;
}

export const CardZoomModal: React.FC<CardZoomModalProps> = ({
  card,
  mode = 'deckbuilder',
  cosmetics,
  onClose,
  quantityInDeck,
  isLeader,
  canAdd,
  canAddReason,
  canRemove = quantityInDeck > 0,
  canRemoveReason,
  onAdd,
  onRemove,
  onSetLeader,
}) => {
  const { isAltArtEnabled } = useAltArt();
  const [flippedPreview, setFlippedPreview] = useState(false);

  useEffect(() => {
    setFlippedPreview(false);
  }, [card?.id]);

  useEffect(() => {
    if (!card) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [Boolean(card)]);

  useEffect(() => {
    if (!card) return;
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'Escape' || e.key.toLowerCase() === 'q') {
        e.preventDefault();
        onClose();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFlippedPreview((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [card, onClose]);

  if (!card) return null;

  const isChar = isCharacterCard(card);
  const altMeta = getAltArtMeta(card.id);
  const altActive =
    Boolean(altMeta) &&
    (cosmetics !== undefined ? Boolean(cosmetics?.altArtCards[card.id]) : isAltArtEnabled(card.id));
  const showDeckFooter = card.deckBuildable && mode !== 'play';

  const renderDeckActions = () => (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {mode === 'deckbuilder' ? (
          <>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!canRemove}
                title={canRemoveReason}
                onClick={() => onRemove(card.id)}
                className="inline-flex h-11 w-11 md:h-10 md:w-10 items-center justify-center rounded-lg border border-[#255573] text-sky-100 transition-colors hover:bg-[#0f344a] disabled:cursor-not-allowed disabled:opacity-40"
                aria-label="Remove one copy from deck"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="min-w-11 text-center font-mono text-sm font-semibold text-white tabular-nums">
                {quantityInDeck} / 2
              </span>
              <button
                type="button"
                disabled={!canAdd}
                title={canAddReason}
                onClick={() => onAdd(card.id)}
                className="inline-flex h-11 md:h-10 items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 md:px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-[#103044] disabled:text-sky-200/40 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                Add Copy
              </button>
            </div>

            {isChar && (
              <button
                type="button"
                onClick={() => onSetLeader(card.id)}
                className={`inline-flex h-11 md:h-10 items-center gap-1.5 rounded-lg border px-3.5 md:px-4 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isLeader
                    ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
                    : 'border-[#255573] text-sky-100 hover:border-sky-400 hover:text-white'
                }`}
              >
                <Crown className="h-4 w-4" />
                {isLeader ? 'Active Leader' : 'Set as Leader'}
              </button>
            )}
          </>
        ) : (
          isChar && (
            <button
              type="button"
              onClick={() => onSetLeader(card.id)}
              className="inline-flex h-11 md:h-10 w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap"
            >
              <Crown className="h-4 w-4" />
              {isLeader ? 'Keep as Deck Leader' : 'Select as Deck Leader'}
            </button>
          )
        )}
      </div>

      {mode === 'deckbuilder' && !canAdd && canAddReason && card.deckBuildable && (
        <p className="mt-2 text-xs text-rose-300">{canAddReason}</p>
      )}
      {mode === 'deckbuilder' && !canRemove && canRemoveReason && quantityInDeck > 0 && (
        <p className="mt-2 text-xs text-sky-200/75">{canRemoveReason}</p>
      )}
    </>
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15 }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#031018]/80 p-0 backdrop-blur-sm md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Card preview: ${card.name}`}
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
        className="relative flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-b-0 border-[#1d4862] bg-[#082233] shadow-2xl md:max-h-[90vh] md:rounded-xl md:border-b"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Pinned Mobile Header Bar (always reachable while scrolling) */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#14394f] bg-[#061c2b] px-4 py-2.5 md:hidden">
          <div className="min-w-0">
            <p className="truncate font-mono text-[11px] font-medium text-sky-300 tabular-nums">
              #{card.id}{altActive && altMeta ? altMeta.idSuffix : ''} · {card.series}
            </p>
            <h2 className="truncate text-base font-bold text-white">{card.name}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close card preview"
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1 rounded-lg border border-[#255573] bg-[#0b2a3e] px-3 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <X className="h-4 w-4" />
            <span>Close</span>
          </button>
        </div>

        {/* Desktop Floating Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close card preview"
          className="hidden md:inline-flex absolute top-4 right-4 z-10 h-9 w-9 items-center justify-center rounded-lg text-sky-200/70 transition-colors hover:bg-[#0f344a] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Scrollable Content Body */}
        <div
          className={`flex-1 overflow-y-auto overscroll-contain cf-scroll px-4 pt-4 md:p-6 ${
            showDeckFooter ? 'pb-4' : 'pb-[max(1.25rem,env(safe-area-inset-bottom))]'
          }`}
        >
          <div className="grid grid-cols-1 gap-4 [@media(max-height:520px)]:grid-cols-[160px_1fr] md:grid-cols-[280px_1fr] md:gap-6">
            {/* Left: Interactive 3D Flippable Card Visual */}
            <div className="flex flex-col items-center justify-center [@media(max-height:520px)]:justify-start">
              <button
                type="button"
                onClick={() => setFlippedPreview((prev) => !prev)}
                title="Click or press F to flip card"
                aria-label={flippedPreview ? 'Flip card back to front' : 'Flip card to show back'}
                className="group w-44 sm:w-52 [@media(max-height:520px)]:w-36 md:w-64 py-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 rounded-xl"
              >
                <div className="relative aspect-[5/7] w-full [perspective:1200px]">
                  <AnimatePresence mode="wait" initial={false}>
                    {!flippedPreview ? (
                      <motion.div
                        key="front"
                        initial={{ rotateY: 90 }}
                        animate={{ rotateY: 0 }}
                        exit={{ rotateY: -90 }}
                        transition={{ duration: 0.14, ease: 'easeInOut' }}
                        className="absolute inset-0 rounded-lg shadow-xl ring-1 ring-white/10 group-hover:ring-sky-400/50 transition-shadow"
                      >
                        <CardVisual card={card} size="zoom" cosmetics={cosmetics} />
                      </motion.div>
                    ) : (
                      <motion.div
                        key="back"
                        initial={{ rotateY: -90 }}
                        animate={{ rotateY: 0 }}
                        exit={{ rotateY: 90 }}
                        transition={{ duration: 0.14, ease: 'easeInOut' }}
                        className="absolute inset-0 rounded-lg shadow-xl ring-1 ring-sky-400/40"
                      >
                        <CardVisual card={card} faceDown size="zoom" />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </button>

              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setFlippedPreview((prev) => !prev)}
                  className={`inline-flex min-h-[38px] md:min-h-0 items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    flippedPreview
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-[#255573] text-sky-100 hover:border-sky-400 hover:text-white'
                  }`}
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" />
                  {flippedPreview ? 'Show Front' : 'Flip Card'}
                </button>
              </div>

              <span className="mt-2 hidden md:inline text-[11px] text-sky-200/60">
                Click card or press F to flip · Q or Esc to close
              </span>
            </div>

            {/* Right: Structured Card Data & Desktop Deck Controls */}
            <div className="flex flex-col justify-between gap-5 md:pr-6">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-sky-200/75">
                  <span className="hidden md:inline font-mono text-sky-300 tabular-nums">
                    #{card.id}{altActive && altMeta ? altMeta.idSuffix : ''}
                  </span>
                  <span className="hidden md:inline" aria-hidden="true">·</span>
                  <span className="hidden md:inline">{card.series}</span>
                  <span className="hidden md:inline" aria-hidden="true">·</span>
                  <span>{card.type}</span>
                  {card.class && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1.5 text-white">
                        <ClassIcon characterClass={card.class} className="h-4 w-4" />
                        {card.class}
                      </span>
                    </>
                  )}
                </div>

                <h2 className="mt-1.5 hidden md:block text-2xl font-bold tracking-wide text-white">
                  {card.name}
                </h2>

                {card.formOf && (
                  <p className="mt-1 font-card text-xs font-medium text-sky-300">
                    Character Form of {card.formOf}
                  </p>
                )}

                {/* Stats Row */}
                <dl className="mt-3 md:mt-4 flex flex-wrap gap-x-6 gap-y-2.5 border-y border-[#14394f] py-3">
                  <div>
                    <dt className="text-xs text-sky-200/70">Cost</dt>
                    <dd className="mt-0.5 font-mono text-base font-semibold text-white tabular-nums">
                      {getCardCostDisplay(card)}
                    </dd>
                  </div>
                  {card.generates !== undefined && (
                    <div>
                      <dt className="text-xs text-sky-200/70">Generates</dt>
                      <dd className="mt-0.5 font-mono text-base font-semibold text-sky-300 tabular-nums">
                        +{card.generates}
                      </dd>
                    </div>
                  )}
                  {isChar && (
                    <>
                      <div>
                        <dt className="text-xs text-sky-200/70">Power</dt>
                        <dd className="mt-0.5 font-mono text-base font-semibold text-rose-300 tabular-nums">
                          {card.power ?? 0}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-sky-200/70">Defense</dt>
                        <dd className="mt-0.5 font-mono text-base font-semibold text-orange-300 tabular-nums">
                          {card.defense ?? 0}
                        </dd>
                      </div>
                    </>
                  )}
                </dl>

                {/* Abilities in Noto Serif */}
                <div className="mt-4 space-y-2.5 font-card">
                  {card.abilities.length > 0 ? (
                    card.abilities.map((ab, idx) => (
                      <div
                        key={idx}
                        className="text-[15px] md:text-sm leading-relaxed text-slate-100 whitespace-pre-line"
                      >
                        {ab.name && <span className="font-bold italic text-white">{ab.name}</span>}
                        {ab.triggerLabel && (
                          <span className="font-semibold text-sky-300">
                            {ab.name ? ` - (${ab.triggerLabel}): ` : `(${ab.triggerLabel}) `}
                          </span>
                        )}
                        {!ab.triggerLabel && ab.name ? ' - ' : ''}
                        {ab.text}
                      </div>
                    ))
                  ) : (
                    <p className="text-[15px] md:text-sm italic text-sky-200/60">No special abilities.</p>
                  )}
                </div>

                {card.flavorText && (
                  <p className="mt-4 border-t border-[#14394f] pt-3 font-card text-xs leading-relaxed italic text-sky-200/75">
                    {card.flavorText}
                  </p>
                )}
              </div>

              {/* Desktop Inline Footer Deck Actions */}
              {showDeckFooter && (
                <div className="hidden md:block border-t border-[#14394f] pt-4">
                  {renderDeckActions()}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sticky Mobile Footer for Deckbuilder / Leader Select Actions */}
        {showDeckFooter && (
          <div className="shrink-0 border-t border-[#14394f] bg-[#061c2b] px-4 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] md:hidden">
            {renderDeckActions()}
          </div>
        )}
      </motion.div>
    </motion.div>
  );
};
