import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Crown, FlipHorizontal2, Minus, Plus, Sparkles, X } from 'lucide-react';
import { CardVisual, ClassIcon } from '@/src/components/CardVisual';
import { useAltArt } from '@/src/context/AltArtContext';
import { getCardCostDisplay, isCharacterCard } from '@/src/data/cardCatalog';
import { hasAltArt } from '@/src/data/cardImages';
import { CardDefinition } from '@/src/engine/types';

interface CardZoomModalProps {
  card: CardDefinition | null;
  mode?: 'deckbuilder' | 'leader-select' | 'play';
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
  const { isAltArtEnabled, toggleAltArt } = useAltArt();
  const [flippedPreview, setFlippedPreview] = useState(false);

  useEffect(() => {
    setFlippedPreview(false);
  }, [card?.id]);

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
  const cardHasAltArt = hasAltArt(card.id);
  const altActive = cardHasAltArt && isAltArtEnabled(card.id);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#031018]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Card preview: ${card.name}`}
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.93, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
        className="relative grid w-full max-w-3xl grid-cols-1 gap-6 rounded-xl border border-[#1d4862] bg-[#082233] p-6 shadow-2xl md:grid-cols-[280px_1fr]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close card preview"
          className="absolute top-4 right-4 inline-flex h-9 w-9 items-center justify-center rounded-lg text-sky-200/70 transition-colors hover:bg-[#0f344a] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Left: Interactive 3D Flippable Card Visual */}
        <div className="flex flex-col items-center justify-center">
          <button
            type="button"
            onClick={() => setFlippedPreview((prev) => !prev)}
            title="Click or press F to flip card"
            aria-label={flippedPreview ? 'Flip card back to front' : 'Flip card to show back'}
            className="group w-60 sm:w-64 py-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 rounded-xl [perspective:1200px]"
          >
            <motion.div
              animate={{ rotateY: flippedPreview ? 180 : 0 }}
              transition={{ type: 'spring', stiffness: 260, damping: 22 }}
              style={{ transformStyle: 'preserve-3d' }}
              className="relative aspect-[5/7] w-full"
            >
              {/* Front Face */}
              <div
                style={{ backfaceVisibility: 'hidden' }}
                className="absolute inset-0 rounded-lg shadow-xl ring-1 ring-white/10 group-hover:ring-sky-400/50 transition-shadow"
              >
                <CardVisual card={card} size="zoom" />
              </div>

              {/* Back Face */}
              <div
                style={{
                  backfaceVisibility: 'hidden',
                  transform: 'rotateY(180deg)',
                }}
                className="absolute inset-0 rounded-lg shadow-xl ring-1 ring-sky-400/40"
              >
                <CardVisual card={card} faceDown size="zoom" />
              </div>
            </motion.div>
          </button>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setFlippedPreview((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                flippedPreview
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-[#255573] text-sky-100 hover:border-sky-400 hover:text-white'
              }`}
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
              {flippedPreview ? 'Show Front' : 'Flip Card'}
            </button>

            {cardHasAltArt && (
              <button
                type="button"
                onClick={() => {
                  toggleAltArt(card.id);
                  if (flippedPreview) setFlippedPreview(false);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  altActive
                    ? 'border-sky-400 bg-sky-500 text-slate-950 hover:bg-sky-400'
                    : 'border-sky-400/50 bg-sky-500/10 text-sky-200 hover:border-sky-400 hover:bg-sky-500/20'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {altActive ? 'Full Art: On' : 'Switch to Full Art'}
              </button>
            )}
          </div>

          <span className="mt-2 text-[11px] text-sky-200/60">
            Click card or press F to flip · Q or Esc to close
          </span>
        </div>

        {/* Right: Structured Card Data & Deck Controls */}
        <div className="flex flex-col justify-between gap-5 pr-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-sky-200/75">
              <span className="font-mono text-sky-300 tabular-nums">
                #{card.id}{altActive ? '-FA' : ''}
              </span>
              <span aria-hidden="true">·</span>
              <span>{card.series}</span>
              <span aria-hidden="true">·</span>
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

            <h2 className="mt-1.5 text-2xl font-bold tracking-wide text-white">
              {card.name}
            </h2>

            {card.formOf && (
              <p className="mt-1 font-card text-xs font-medium text-sky-300">
                Character Form of {card.formOf}
              </p>
            )}

            {/* Stats Row */}
            <dl className="mt-4 grid grid-cols-2 gap-3 border-y border-[#14394f] py-3 sm:grid-cols-4">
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
                  <div key={idx} className="text-sm leading-relaxed text-slate-100 whitespace-pre-line">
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
                <p className="text-sm italic text-sky-200/60">No special abilities.</p>
              )}
            </div>

            {card.flavorText && (
              <p className="mt-4 border-t border-[#14394f] pt-3 font-card text-xs italic text-sky-200/75">
                {card.flavorText}
              </p>
            )}
          </div>

          {/* Footer Deck Actions */}
          {card.deckBuildable && mode !== 'play' && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#14394f] pt-4">
              {mode === 'deckbuilder' ? (
                <>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!canRemove}
                      title={canRemoveReason}
                      onClick={() => onRemove(card.id)}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#255573] text-sky-100 transition-colors hover:bg-[#0f344a] disabled:cursor-not-allowed disabled:opacity-40"
                      aria-label="Remove one copy from deck"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="min-w-12 text-center font-mono text-sm font-semibold text-white tabular-nums">
                      {quantityInDeck} / 2
                    </span>
                    <button
                      type="button"
                      disabled={!canAdd}
                      title={canAddReason}
                      onClick={() => onAdd(card.id)}
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-sky-500 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-[#103044] disabled:text-sky-200/40 whitespace-nowrap shrink-0"
                    >
                      <Plus className="h-4 w-4" />
                      Add Copy
                    </button>
                  </div>

                  {isChar && (
                    <button
                      type="button"
                      onClick={() => onSetLeader(card.id)}
                      className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-4 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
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
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap"
                  >
                    <Crown className="h-4 w-4" />
                    {isLeader ? 'Keep as Deck Leader' : 'Select as Deck Leader'}
                  </button>
                )
              )}
            </div>
          )}

          {mode === 'deckbuilder' && !canAdd && canAddReason && card.deckBuildable && (
            <p className="text-xs text-rose-300">{canAddReason}</p>
          )}
          {mode === 'deckbuilder' && !canRemove && canRemoveReason && quantityInDeck > 0 && (
            <p className="text-xs text-sky-200/75">{canRemoveReason}</p>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
