import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Layers, Plus, RefreshCw, X } from 'lucide-react';
import { CardVisual } from '@/src/components/CardVisual';
import { getCardById, getCardCostDisplay } from '@/src/data/cardCatalog';
import { REQUIRED_DECK_SIZE } from '@/src/engine/deckValidation';
import { expandDeckEntries } from '@/src/engine/reducer';
import { CardDefinition, CardId, Deck } from '@/src/engine/types';

interface SampleDrawModalProps {
  isOpen: boolean;
  onClose: () => void;
  deck: Deck;
  onInspectCard?: (card: CardDefinition) => void;
  onHoverCard?: (card: CardDefinition | null) => void;
}

function shuffleCards(cards: CardId[]): CardId[] {
  const arr = [...cards];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export const SampleDrawModal: React.FC<SampleDrawModalProps> = ({
  isOpen,
  onClose,
  deck,
  onInspectCard,
  onHoverCard,
}) => {
  const expandedPool = useMemo(() => expandDeckEntries(deck), [deck]);
  const [shuffledDeck, setShuffledDeck] = useState<CardId[]>([]);
  const [drawnCount, setDrawnCount] = useState(4);

  const dealFreshHand = useCallback(() => {
    const next = shuffleCards(expandedPool);
    setShuffledDeck(next);
    setDrawnCount(Math.min(4, next.length));
  }, [expandedPool]);

  useEffect(() => {
    if (isOpen) {
      dealFreshHand();
    }
  }, [isOpen, dealFreshHand]);

  if (!isOpen) return null;

  const drawnIds = shuffledDeck.slice(0, drawnCount);
  const remainingCount = Math.max(0, shuffledDeck.length - drawnCount);

  const drawnCards = drawnIds
    .map((id) => getCardById(id))
    .filter((c): c is CardDefinition => Boolean(c));

  // Turn 1 starts with 2 Core Energy (+1 on first Setup = 3 Energy on Turn 1)
  const turn1Playables = drawnCards.filter(
    (c) =>
      c.type !== 'Character Form' &&
      c.cost !== null &&
      c.cost <= 3
  ).length;

  const numericCosts = drawnCards
    .map((c) => c.cost)
    .filter((c): c is number => c !== null);
  const avgCost =
    numericCosts.length > 0
      ? (numericCosts.reduce((a, b) => a + b, 0) / numericCosts.length).toFixed(1)
      : '—';

  const charCount = drawnCards.filter(
    (c) => c.type === 'Core Character' || c.type === 'Character Form'
  ).length;
  const actionReactCount = drawnCards.length - charCount;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#031018]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Sample Hand Draw"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        className="w-full max-w-3xl rounded-2xl border border-[#1d4862] bg-[#082233] p-5 shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#14394f] pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-sky-400">
              Deck Test · Opening Hand Simulator
            </p>
            <h2 className="mt-0.5 text-xl font-bold text-white">
              Sample Draw — {deck.name || 'Untitled Deck'}
            </h2>
            <p className="mt-0.5 text-xs text-sky-200/75 tabular-nums">
              {shuffledDeck.length} card{shuffledDeck.length === 1 ? '' : 's'} in pool
              {shuffledDeck.length < REQUIRED_DECK_SIZE
                ? ` (${REQUIRED_DECK_SIZE - shuffledDeck.length} more needed for full 30-card deck)`
                : ' · Full 30-card legal pool'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sample draw"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-sky-200/70 transition-colors hover:bg-[#0f344a] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Summary Metrics */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-lg border border-[#14394f] bg-[#041520]/80 px-3 py-2">
            <div className="text-[11px] text-sky-200/70">Cards Drawn</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-white tabular-nums">
              {drawnIds.length} <span className="text-xs font-normal text-sky-200/60">/ {remainingCount} left</span>
            </div>
          </div>
          <div className="rounded-lg border border-[#14394f] bg-[#041520]/80 px-3 py-2">
            <div className="text-[11px] text-sky-200/70">Turn 1 Playable (&le;3)</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-emerald-300 tabular-nums">
              {turn1Playables} card{turn1Playables === 1 ? '' : 's'}
            </div>
          </div>
          <div className="rounded-lg border border-[#14394f] bg-[#041520]/80 px-3 py-2">
            <div className="text-[11px] text-sky-200/70">Avg Energy Cost</div>
            <div className="mt-0.5 font-mono text-sm font-bold text-sky-300 tabular-nums">
              {avgCost}
            </div>
          </div>
          <div className="rounded-lg border border-[#14394f] bg-[#041520]/80 px-3 py-2">
            <div className="text-[11px] text-sky-200/70">Hand Mix</div>
            <div className="mt-0.5 font-mono text-xs font-semibold text-white tabular-nums">
              {charCount} Char · {actionReactCount} A/R
            </div>
          </div>
        </div>

        {/* Drawn Cards Grid */}
        {drawnCards.length === 0 ? (
          <div className="mt-5 rounded-xl border border-dashed border-[#1f4b66] bg-[#041520]/60 py-12 text-center">
            <Layers className="mx-auto h-7 w-7 text-sky-400/50" />
            <p className="mt-2 text-sm font-semibold text-white">Your deck has no cards yet</p>
            <p className="mt-1 text-xs text-sky-200/70">
              Add cards to your deck first, then test opening hands here.
            </p>
          </div>
        ) : (
          <div className="mt-5 grid max-h-[46vh] grid-cols-2 gap-3 overflow-y-auto cf-scroll pr-1 sm:grid-cols-4 md:grid-cols-5">
            {drawnCards.map((card, idx) => (
              <motion.button
                key={`${card.id}_${idx}_${drawnIds.length}`}
                type="button"
                initial={{ opacity: 0, y: 12, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ delay: Math.min(idx, 6) * 0.04, duration: 0.18 }}
                onClick={() => onInspectCard?.(card)}
                onMouseEnter={() => onHoverCard?.(card)}
                onMouseLeave={() => onHoverCard?.(null)}
                className="group flex flex-col rounded-xl border border-[#14394f] bg-[#041520]/85 p-2 text-left transition-colors hover:border-sky-400/70"
              >
                <CardVisual card={card} size="sm" />
                <span className="mt-1.5 truncate text-xs font-semibold text-white">
                  {card.name}
                </span>
                <span className="truncate font-mono text-[10px] text-sky-200/70 tabular-nums">
                  {idx < 4 ? 'Opening' : `Draw +${idx - 3}`} · Cost {getCardCostDisplay(card)}
                </span>
              </motion.button>
            ))}
          </div>
        )}

        {/* Action Controls */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#14394f] pt-4">
          <span className="text-xs text-sky-200/65">
            Click any drawn card to zoom · Press Q while hovering
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={remainingCount === 0}
              onClick={() => setDrawnCount((c) => Math.min(shuffledDeck.length, c + 1))}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#255573] bg-[#041520] px-3.5 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Draw +1 ({remainingCount})
            </button>
            <button
              type="button"
              disabled={shuffledDeck.length === 0}
              onClick={dealFreshHand}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-sky-500 px-4 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              New 4-Card Hand
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
