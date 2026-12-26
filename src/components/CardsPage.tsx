import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  FlipHorizontal2,
  Lock,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { CardVisual, ClassIcon } from '@/src/components/CardVisual';
import { useAltArt } from '@/src/context/AltArtContext';
import {
  ALL_CLASSES,
  ALL_SERIES,
  BUILDABLE_CARDS,
  BUILDABLE_CARD_TYPES,
  getCardCostDisplay,
  isCharacterCard,
} from '@/src/data/cardCatalog';
import { getAltArtMeta, getCardImageUrl } from '@/src/data/cardImages';
import {
  CardDefinition,
  CardType,
  CharacterClass,
  SeriesName,
} from '@/src/engine/types';
import { FOIL_TIERS, FoilType } from '@/src/utils/preferencesStorage';

const BASE_SET_NAME = 'Base Set';

const FOIL_LABEL_MAP: Record<FoilType, string> = {
  silver: 'Silver Foil',
  holographic: 'Holographic Foil',
  prismatic: 'Prismatic Foil',
  radiant: 'Radiant Foil',
};

const SELECT_CLASS =
  'h-9 rounded-lg border border-[#1f4b66] bg-[#041520] px-3 text-xs font-medium text-sky-100 focus:border-sky-400 focus:outline-none';
const OPTION_CLASS = 'bg-[#041520] text-sky-100';

export const CardsPage: React.FC = () => {
  const {
    isAltArtEnabled,
    setAltArt,
    totalWins,
    isFoilUnlocked,
    foilCards,
    getCardFoil,
    setCardFoil,
    clearAllFoils,
    remainingFoilCounts,
    canApplyFoil,
  } = useAltArt();

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<CardType | 'ALL'>('ALL');
  const [seriesFilter, setSeriesFilter] = useState<SeriesName | 'ALL'>('ALL');
  const [classFilter, setClassFilter] = useState<CharacterClass | 'ALL'>('ALL');

  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [isCardFlipped, setIsCardFlipped] = useState(false);

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return BUILDABLE_CARDS.filter((card) => {
      if (typeFilter !== 'ALL' && card.type !== typeFilter) return false;
      if (seriesFilter !== 'ALL' && card.series !== seriesFilter) return false;
      if (classFilter !== 'ALL' && card.class !== classFilter) return false;
      if (!q) return true;

      const haystack = [
        card.id,
        card.name,
        card.series,
        card.type,
        card.class ?? '',
        card.formOf ?? '',
        card.flavorText ?? '',
        ...card.abilities.map((a) => `${a.name ?? ''} ${a.triggerLabel ?? ''} ${a.text}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [searchQuery, typeFilter, seriesFilter, classFilter]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    typeFilter !== 'ALL' ||
    seriesFilter !== 'ALL' ||
    classFilter !== 'ALL';

  const resetFilters = () => {
    setSearchQuery('');
    setTypeFilter('ALL');
    setSeriesFilter('ALL');
    setClassFilter('ALL');
  };

  const selectedIndex = useMemo(() => {
    if (!selectedCardId) return -1;
    return filteredCards.findIndex((c) => c.id === selectedCardId);
  }, [filteredCards, selectedCardId]);

  const selectedCard: CardDefinition | null = useMemo(() => {
    if (!selectedCardId) return null;
    return BUILDABLE_CARDS.find((c) => c.id === selectedCardId) ?? null;
  }, [selectedCardId]);

  const openCardModal = (cardId: string) => {
    setSelectedCardId(cardId);
    setIsCardFlipped(false);
  };

  const closeCardModal = () => {
    setSelectedCardId(null);
    setIsCardFlipped(false);
  };

  const stepCardModal = (delta: -1 | 1) => {
    if (filteredCards.length === 0) return;
    if (selectedIndex === -1) {
      openCardModal(filteredCards[0].id);
      return;
    }
    const nextIdx = (selectedIndex + delta + filteredCards.length) % filteredCards.length;
    setSelectedCardId(filteredCards[nextIdx].id);
    setIsCardFlipped(false);
  };

  useEffect(() => {
    if (!selectedCard) return;
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        closeCardModal();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setIsCardFlipped((prev) => !prev);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepCardModal(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepCardModal(1);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  useEffect(() => {
    if (!selectedCard) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [Boolean(selectedCard)]);

  const selectedAltMeta = selectedCard ? getAltArtMeta(selectedCard.id) : null;
  const selectedHasAltArt = Boolean(selectedAltMeta);
  const selectedIsAltArt = selectedCard ? selectedHasAltArt && isAltArtEnabled(selectedCard.id) : false;
  const selectedFoil = selectedCard ? getCardFoil(selectedCard.id) : null;
  const selectedIsChar = selectedCard ? isCharacterCard(selectedCard) : false;
  const hasAppliedFoils = Object.keys(foilCards).length > 0;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
      {/* Header & Foil Allowance Strip */}
      <div className="flex flex-col gap-4 border-b border-[#14394f] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white">Cards</h1>
          <p className="mt-1 text-xs text-sky-200/75">
            Click any card to inspect, switch artwork, and apply foils.
          </p>
        </div>

        {/* Foil Allowance Strip */}
        <div className="flex items-stretch gap-2">
          <div
            aria-label="Available foil inventory"
            className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-4"
          >
            {FOIL_TIERS.map((tier) => {
              const unlocked = isFoilUnlocked(tier.id);
              const remaining = remainingFoilCounts[tier.id];
              return (
                <div
                  key={tier.id}
                  className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 ${
                    unlocked
                      ? 'border-[#1a435c] bg-[#072030]'
                      : 'border-[#143548] bg-[#051825] opacity-75'
                  }`}
                >
                  <span className="relative h-7 w-5 shrink-0 overflow-hidden rounded border border-white/20 bg-[#0c3148]">
                    <span aria-hidden="true" className={`cf-foil-layer cf-foil-${tier.id}`} />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 text-xs font-semibold text-white whitespace-nowrap">
                      <span>{tier.label}</span>
                      {!unlocked && <Lock className="h-3 w-3 text-sky-300/60" aria-hidden="true" />}
                    </div>
                    <div className="font-mono text-[11px] text-sky-300/85 tabular-nums whitespace-nowrap">
                      {unlocked
                        ? `${remaining}/${tier.quota} left`
                        : `Unlock: ${tier.unlockWins}W (${totalWins}/${tier.unlockWins})`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            onClick={clearAllFoils}
            disabled={!hasAppliedFoils}
            title="Clear all foils"
            aria-label="Clear all foils"
            className="inline-flex w-10 shrink-0 items-center justify-center rounded-lg border border-[#1a435c] bg-[#072030] text-sky-200/80 transition-colors hover:border-rose-400/70 hover:bg-rose-500/10 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#1a435c] disabled:hover:bg-[#072030] disabled:hover:text-sky-200/80"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Search & Simple Filters (Card Type, Series, Class) */}
      <div className="mt-5 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-sky-300/55" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search cards by name, #, or ability..."
            aria-label="Search cards"
            className="h-9 w-full rounded-lg border border-[#1f4b66] bg-[#041520] pr-8 pl-9 text-xs text-white placeholder:text-sky-200/40 focus:border-sky-400 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-sky-200/60 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as CardType | 'ALL')}
          aria-label="Filter by Card Type"
          className={SELECT_CLASS}
        >
          <option value="ALL" className={OPTION_CLASS}>
            All Card Types
          </option>
          {BUILDABLE_CARD_TYPES.map((t) => (
            <option key={t} value={t} className={OPTION_CLASS}>
              {t}
            </option>
          ))}
        </select>

        <select
          value={seriesFilter}
          onChange={(e) => setSeriesFilter(e.target.value as SeriesName | 'ALL')}
          aria-label="Filter by Series"
          className={SELECT_CLASS}
        >
          <option value="ALL" className={OPTION_CLASS}>
            All Series
          </option>
          {ALL_SERIES.map((s) => (
            <option key={s} value={s} className={OPTION_CLASS}>
              {s}
            </option>
          ))}
        </select>

        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value as CharacterClass | 'ALL')}
          aria-label="Filter by Class"
          className={SELECT_CLASS}
        >
          <option value="ALL" className={OPTION_CLASS}>
            All Classes
          </option>
          {ALL_CLASSES.map((cls) => (
            <option key={cls} value={cls} className={OPTION_CLASS}>
              {cls}
            </option>
          ))}
        </select>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#072030] px-3 text-xs font-semibold text-sky-200 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        )}

        <span className="ml-auto font-mono text-xs text-sky-200/70 tabular-nums whitespace-nowrap">
          {filteredCards.length} of {BUILDABLE_CARDS.length} shown
        </span>
      </div>

      {/* Catalog Grid */}
      {filteredCards.length === 0 ? (
        <div className="mt-8 rounded-xl border border-dashed border-[#1b4660] bg-[#072030]/60 px-6 py-16 text-center">
          <p className="text-sm font-semibold text-white">No matching cards found</p>
          <p className="mt-1 text-xs text-sky-200/65">
            Try clearing your search or adjusting Card Type, Series, or Class filters.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-sky-500 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7">
          {filteredCards.map((card) => {
            const altMeta = getAltArtMeta(card.id);
            const altActive = Boolean(altMeta) && isAltArtEnabled(card.id);
            const activeFoil = getCardFoil(card.id);
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => openCardModal(card.id)}
                className={`group flex cursor-pointer flex-col rounded-xl border p-2.5 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                  activeFoil || altActive
                    ? 'border-sky-400/55 bg-[#082436] hover:-translate-y-0.5 hover:border-sky-300'
                    : 'border-[#16425b] bg-[#072030] hover:-translate-y-0.5 hover:border-sky-400/70'
                }`}
              >
                <div className="w-full rounded-lg">
                  <CardVisual card={card} size="md" />
                </div>

                <div className="mt-2.5 min-w-0">
                  <h2 className="truncate text-xs font-semibold text-white">
                    {card.name}
                  </h2>
                  <p className="mt-0.5 truncate text-[11px] text-sky-200/70 tabular-nums">
                    #{card.id}
                    {altActive && altMeta ? altMeta.idSuffix : ''} · {card.series}
                  </p>
                  <p className="mt-0.5 truncate text-[10px] text-sky-300/75">
                    {BASE_SET_NAME}
                    {altActive && altMeta ? ` · ${altMeta.label}` : ''}
                    {activeFoil ? ` · ${FOIL_LABEL_MAP[activeFoil]}` : ''}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Interactive Card Details, Flip, Artwork & Foil Modal */}
      {selectedCard && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#031018]/85 p-0 backdrop-blur-sm md:items-center md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Inspect and customize ${selectedCard.name}`}
          onClick={closeCardModal}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl border border-b-0 border-[#1d4862] bg-[#082233] shadow-2xl md:max-h-[92vh] md:rounded-xl md:border-b"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Pinned Mobile Header Bar (Prev/Next + Close always reachable) */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#14394f] bg-[#061c2b] px-3 py-2.5 md:hidden">
              <div className="flex items-center gap-1.5 min-w-0">
                {filteredCards.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => stepCardModal(-1)}
                      aria-label="Previous card"
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#1d4862] bg-[#041520] text-sky-200 transition-colors hover:border-sky-400 hover:text-white"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => stepCardModal(1)}
                      aria-label="Next card"
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#1d4862] bg-[#041520] text-sky-200 transition-colors hover:border-sky-400 hover:text-white"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </>
                )}
                <span className="ml-1 truncate font-mono text-xs text-sky-300 tabular-nums">
                  #{selectedCard.id}
                  {selectedIsAltArt && selectedAltMeta ? selectedAltMeta.idSuffix : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={closeCardModal}
                aria-label="Close card inspector"
                className="inline-flex h-10 shrink-0 items-center justify-center gap-1 rounded-lg border border-[#255573] bg-[#0b2a3e] px-3 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <X className="h-4 w-4" />
                <span>Close</span>
              </button>
            </div>

            {/* Desktop top-right modal navigation & close */}
            <div className="hidden md:flex absolute top-4 right-4 z-10 items-center gap-1.5">
              {filteredCards.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => stepCardModal(-1)}
                    aria-label="Previous card"
                    title="Previous card (Left Arrow)"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#1d4862] bg-[#041520] text-sky-200/80 transition-colors hover:border-sky-400 hover:text-white"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => stepCardModal(1)}
                    aria-label="Next card"
                    title="Next card (Right Arrow)"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#1d4862] bg-[#041520] text-sky-200/80 transition-colors hover:border-sky-400 hover:text-white"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={closeCardModal}
                aria-label="Close card inspector"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sky-200/70 transition-colors hover:bg-[#0f344a] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain cf-scroll px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:p-6">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-[290px_1fr] md:gap-6">
                {/* Left Column: 3D Flippable Card Preview */}
                <div className="flex flex-col items-center justify-start md:pt-2">
                  <button
                    type="button"
                    onClick={() => setIsCardFlipped((prev) => !prev)}
                    title="Click or press F to flip card"
                    aria-label={isCardFlipped ? 'Show card front' : 'Flip card to show back'}
                    className="group w-44 sm:w-52 md:w-64 py-1 cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-sky-400"
                  >
                    <div className="relative aspect-[5/7] w-full [perspective:1200px]">
                      <AnimatePresence mode="wait" initial={false}>
                        {!isCardFlipped ? (
                          <motion.div
                            key="front"
                            initial={{ rotateY: 90 }}
                            animate={{ rotateY: 0 }}
                            exit={{ rotateY: -90 }}
                            transition={{ duration: 0.14, ease: 'easeInOut' }}
                            className="absolute inset-0 rounded-lg shadow-xl ring-1 ring-white/10 group-hover:ring-sky-400/50 transition-shadow"
                          >
                            <CardVisual card={selectedCard} size="zoom" />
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
                            <CardVisual card={selectedCard} faceDown size="zoom" />
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsCardFlipped((prev) => !prev)}
                    className={`mt-2.5 inline-flex min-h-[38px] md:min-h-0 items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      isCardFlipped
                        ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                        : 'border-[#255573] bg-[#041520] text-sky-100 hover:border-sky-400 hover:text-white'
                    }`}
                  >
                    <FlipHorizontal2 className="h-3.5 w-3.5" />
                    {isCardFlipped ? 'Show Front' : 'Flip Card'}
                  </button>

                  <span className="mt-2 hidden md:inline text-[11px] text-sky-200/55">
                    Click card or press F to flip
                  </span>
                </div>

                {/* Right Column: Full Card Info, Artwork Selector & Foil Selector */}
                <div className="flex flex-col justify-between gap-5 md:pr-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 md:pr-20 text-xs text-sky-200/75">
                      <span className="hidden md:inline font-mono text-sky-300 tabular-nums">
                        #{selectedCard.id}
                        {selectedIsAltArt && selectedAltMeta ? selectedAltMeta.idSuffix : ''}
                      </span>
                      <span className="hidden md:inline" aria-hidden="true">·</span>
                      <span>{BASE_SET_NAME}</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedCard.series}</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedCard.type}</span>
                      {selectedCard.class && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1.5 text-white">
                            <ClassIcon characterClass={selectedCard.class} className="h-4 w-4" />
                            {selectedCard.class}
                          </span>
                        </>
                      )}
                    </div>

                    <h2 className="mt-1.5 md:pr-16 text-xl md:text-2xl font-bold tracking-wide text-white">
                      {selectedCard.name}
                    </h2>

                    {selectedCard.formOf && (
                      <p className="mt-1 font-card text-xs font-medium text-sky-300">
                        Character Form of {selectedCard.formOf}
                      </p>
                    )}

                    {/* Stats Row */}
                    <dl className="mt-3 md:mt-4 flex flex-wrap gap-x-6 gap-y-2.5 border-y border-[#14394f] py-3">
                      <div>
                        <dt className="text-xs text-sky-200/70">Cost</dt>
                        <dd className="mt-0.5 font-mono text-base font-semibold text-white tabular-nums">
                          {getCardCostDisplay(selectedCard)}
                        </dd>
                      </div>
                      {selectedCard.generates !== undefined && (
                        <div>
                          <dt className="text-xs text-sky-200/70">Generates</dt>
                          <dd className="mt-0.5 font-mono text-base font-semibold text-sky-300 tabular-nums">
                            +{selectedCard.generates}
                          </dd>
                        </div>
                      )}
                      {selectedIsChar && (
                        <>
                          <div>
                            <dt className="text-xs text-sky-200/70">Power</dt>
                            <dd className="mt-0.5 font-mono text-base font-semibold text-rose-300 tabular-nums">
                              {selectedCard.power ?? 0}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-sky-200/70">Defense</dt>
                            <dd className="mt-0.5 font-mono text-base font-semibold text-orange-300 tabular-nums">
                              {selectedCard.defense ?? 0}
                            </dd>
                          </div>
                        </>
                      )}
                    </dl>

                    {/* Abilities & Flavor Text */}
                    <div className="mt-4 space-y-2.5 font-card">
                      {selectedCard.abilities.length > 0 ? (
                        selectedCard.abilities.map((ab, idx) => (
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

                    {selectedCard.flavorText && (
                      <p className="mt-3 border-t border-[#14394f] pt-3 font-card text-xs leading-relaxed italic text-sky-200/75">
                        {selectedCard.flavorText}
                      </p>
                    )}
                  </div>

              {/* Artwork Selection */}
              <div className="border-t border-[#14394f] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-sky-200">
                    Artwork
                  </h3>
                  {selectedHasAltArt && (
                    <span className="text-[11px] text-sky-200/60">
                      2 variants available
                    </span>
                  )}
                </div>

                {selectedHasAltArt ? (
                  <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAltArt(selectedCard.id, false);
                        setIsCardFlipped(false);
                      }}
                      className={`flex items-center gap-3 rounded-lg border p-2 text-left transition-colors ${
                        !selectedIsAltArt
                          ? 'border-sky-400 bg-sky-500/15'
                          : 'border-[#1d4862] bg-[#041520] hover:border-sky-400/60'
                      }`}
                    >
                      <img
                        src={getCardImageUrl(selectedCard.id, false)}
                        alt={`${selectedCard.name} Standard Artwork`}
                        referrerPolicy="no-referrer"
                        className="h-14 w-10 shrink-0 rounded object-cover ring-1 ring-white/15"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1 text-xs font-semibold text-white">
                          <span>Standard</span>
                          {!selectedIsAltArt && <Check className="h-3.5 w-3.5 text-sky-300" />}
                        </div>
                        <p className="mt-0.5 font-mono text-[10px] text-sky-200/65">
                          #{selectedCard.id}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setAltArt(selectedCard.id, true);
                        setIsCardFlipped(false);
                      }}
                      className={`flex items-center gap-3 rounded-lg border p-2 text-left transition-colors ${
                        selectedIsAltArt
                          ? 'border-sky-400 bg-sky-500/15'
                          : 'border-[#1d4862] bg-[#041520] hover:border-sky-400/60'
                      }`}
                    >
                      <img
                        src={getCardImageUrl(selectedCard.id, true)}
                        alt={`${selectedCard.name} ${selectedAltMeta?.label ?? 'Alt Art'}`}
                        referrerPolicy="no-referrer"
                        className="h-14 w-10 shrink-0 rounded object-cover ring-1 ring-white/15"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1 text-xs font-semibold text-white">
                          <span>{selectedAltMeta?.label ?? 'Alt Art'}</span>
                          {selectedIsAltArt && <Check className="h-3.5 w-3.5 text-sky-300" />}
                        </div>
                        <p className="mt-0.5 font-mono text-[10px] text-sky-200/65">
                          #{selectedCard.id}{selectedAltMeta?.idSuffix ?? ''}
                        </p>
                      </div>
                    </button>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-sky-200/60">
                    No alternate artworks.
                  </p>
                )}
              </div>

              {/* Foil Selection */}
              <div className="border-t border-[#14394f] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-sky-200">
                      Foil Finish
                    </h3>
                  </div>
                  {selectedFoil && (
                    <button
                      type="button"
                      onClick={() => setCardFoil(selectedCard.id, null)}
                      className="text-xs font-semibold text-sky-300 hover:text-white transition-colors"
                    >
                      Remove Foil
                    </button>
                  )}
                </div>

                <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <button
                    type="button"
                    onClick={() => {
                      setCardFoil(selectedCard.id, null);
                      setIsCardFlipped(false);
                    }}
                    className={`flex flex-col justify-between rounded-lg border px-2.5 py-2 text-left transition-colors ${
                      selectedFoil === null
                        ? 'border-sky-400 bg-sky-500/15'
                        : 'border-[#1d4862] bg-[#041520] hover:border-sky-400/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="h-6 w-4.5 rounded border border-white/15 bg-[#0a2334]" />
                      {selectedFoil === null && <Check className="h-3.5 w-3.5 text-sky-300" />}
                    </div>
                    <div className="mt-2">
                      <div className="text-xs font-semibold text-white">None</div>
                      <div className="text-[10px] text-sky-200/60">Normal</div>
                    </div>
                  </button>

                  {FOIL_TIERS.map((tier) => {
                    const unlocked = isFoilUnlocked(tier.id);
                    const isApplied = selectedFoil === tier.id;
                    const available = canApplyFoil(selectedCard.id, tier.id);
                    const remaining = remainingFoilCounts[tier.id];
                    const winsRemaining = Math.max(0, tier.unlockWins - totalWins);
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        disabled={!available}
                        onClick={() => {
                          setCardFoil(selectedCard.id, isApplied ? null : tier.id);
                          setIsCardFlipped(false);
                        }}
                        title={
                          !unlocked
                            ? `Win ${winsRemaining} more match${winsRemaining === 1 ? '' : 'es'} to unlock ${tier.label} foil (${totalWins}/${tier.unlockWins})`
                            : isApplied
                              ? `Click to remove ${tier.label} foil`
                              : available
                                ? `${tier.label}: ${tier.description}`
                                : `No ${tier.label} foils remaining (0/${tier.quota})`
                        }
                        className={`flex flex-col justify-between rounded-lg border px-2.5 py-2 text-left transition-colors ${
                          isApplied
                            ? 'border-sky-400 bg-sky-500/15'
                            : available
                              ? 'border-[#1d4862] bg-[#041520] hover:border-sky-400/60'
                              : 'cursor-not-allowed border-[#143548] bg-[#041520]/50 opacity-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="relative h-6 w-4.5 overflow-hidden rounded border border-white/25 bg-[#0c3148]">
                            <span
                              aria-hidden="true"
                              className={`cf-foil-layer cf-foil-${tier.id}`}
                            />
                          </span>
                          {!unlocked ? (
                            <Lock className="h-3.5 w-3.5 text-sky-300/65" aria-hidden="true" />
                          ) : isApplied ? (
                            <Check className="h-3.5 w-3.5 text-sky-300" />
                          ) : null}
                        </div>
                        <div className="mt-2">
                          <div className="text-xs font-semibold text-white whitespace-nowrap">{tier.label}</div>
                          <div className="font-mono text-[10px] text-sky-200/70 tabular-nums whitespace-nowrap">
                            {unlocked
                              ? `${remaining}/${tier.quota} left`
                              : `${tier.unlockWins}W (${totalWins}/${tier.unlockWins})`}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
          </div>
          </motion.div>
        </motion.div>
      )}
    </div>
  );
};
