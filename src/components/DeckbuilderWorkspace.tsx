import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Crown,
  Dices,
  Eye,
  HelpCircle,
  Layers,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { CardVisual, ClassIcon } from '@/src/components/CardVisual';
import { CardZoomModal } from '@/src/components/CardZoomModal';
import { SampleDrawModal } from '@/src/components/SampleDrawModal';
import { DeckbuilderGridDensity } from '@/src/utils/preferencesStorage';
import {
  ALL_CLASSES,
  ALL_SERIES,
  BUILDABLE_CARDS,
  BUILDABLE_CARD_TYPES,
  getCardById,
  getCardCostDisplay,
  isCharacterCard,
} from '@/src/data/cardCatalog';
import {
  CARD_ABILITY_FILTERS,
  CardAbilityCategory,
  cardMatchesAbilityFilter,
  countCardsByAbility,
} from '@/src/data/cardAbilityFilters';
import {
  MAX_OFF_SERIES_ACTION_REACTION,
  REQUIRED_DECK_SIZE,
  addCardToEntries,
  canAddCardToDeck,
  canRemoveCardFromDeck,
  checkCardLegalityForLeader,
  removeCardFromEntries,
  validateDeck,
} from '@/src/engine/deckValidation';
import {
  CardDefinition,
  CardId,
  CardType,
  CharacterClass,
  Deck,
  SeriesName,
} from '@/src/engine/types';

type CostFilter = 'ALL' | '0-1' | '2' | '3' | '4' | '5+' | 'X';

interface DeckbuilderWorkspaceProps {
  deck: Deck;
  onChangeDeck: (updater: (prev: Deck) => Deck) => void;
  onSelectLeader: (cardId: CardId) => void;
  onChangeLeaderScreen: () => void;
  onOpenImportExport: () => void;
  onOpenRulesModal: () => void;
  onSaveDeck: () => void;
  autoZoomOnHover: boolean;
  onToggleAutoZoom: () => void;
  defaultLegalOnly?: boolean;
  gridDensity?: DeckbuilderGridDensity;
}

export const DeckbuilderWorkspace: React.FC<DeckbuilderWorkspaceProps> = ({
  deck,
  onChangeDeck,
  onSelectLeader,
  onChangeLeaderScreen,
  onOpenImportExport,
  onOpenRulesModal,
  onSaveDeck,
  autoZoomOnHover,
  onToggleAutoZoom,
  defaultLegalOnly = false,
  gridDensity = 'comfortable',
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [seriesFilter, setSeriesFilter] = useState<SeriesName | 'ALL'>('ALL');
  const [abilityFilter, setAbilityFilter] = useState<CardAbilityCategory | 'ALL'>('ALL');
  const [typeFilter, setTypeFilter] = useState<CardType | 'ALL'>('ALL');
  const [classFilter, setClassFilter] = useState<CharacterClass | 'ALL'>('ALL');
  const [costFilter, setCostFilter] = useState<CostFilter>('ALL');
  const [legalOnly, setLegalOnly] = useState(defaultLegalOnly);

  const [zoomCard, setZoomCard] = useState<CardDefinition | null>(null);
  const [hoveredCard, setHoveredCard] = useState<CardDefinition | null>(null);
  const [actionHint, setActionHint] = useState<string | null>(null);
  const [sampleDrawOpen, setSampleDrawOpen] = useState(false);
  const [mobileDeckDrawerOpen, setMobileDeckDrawerOpen] = useState(false);

  useEffect(() => {
    if (!mobileDeckDrawerOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !zoomCard && !sampleDrawOpen) {
        setMobileDeckDrawerOpen(false);
      }
    };

    const desktopQuery = window.matchMedia('(min-width: 1024px)');
    const handleResize = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setMobileDeckDrawerOpen(false);
      }
    };

    window.addEventListener('keydown', handleEscape);
    desktopQuery.addEventListener?.('change', handleResize);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleEscape);
      desktopQuery.removeEventListener?.('change', handleResize);
    };
  }, [mobileDeckDrawerOpen, zoomCard, sampleDrawOpen]);

  // Press Q to open zoomed view for currently hovered card (or toggle closed)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'q' || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (zoomCard) {
        e.preventDefault();
        setZoomCard(null);
      } else if (hoveredCard) {
        e.preventDefault();
        setZoomCard(hoveredCard);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [hoveredCard, zoomCard]);

  const showHint = (message: string) => {
    setActionHint(message);
    window.setTimeout(() => {
      setActionHint((curr) => (curr === message ? null : curr));
    }, 2000);
  };

  const leader = useMemo(
    () => (deck.leaderId ? getCardById(deck.leaderId) ?? null : null),
    [deck.leaderId]
  );

  const validation = useMemo(() => validateDeck(deck), [deck]);

  const quantityMap = useMemo(() => {
    const map = new Map<CardId, number>();
    for (const entry of deck.entries) {
      map.set(entry.cardId, entry.quantity);
    }
    return map;
  }, [deck.entries]);

  const abilityCounts = useMemo(() => countCardsByAbility(BUILDABLE_CARDS), []);

  const selectedAbilityMeta = useMemo(
    () =>
      abilityFilter === 'ALL'
        ? null
        : CARD_ABILITY_FILTERS.find((item) => item.id === abilityFilter) ?? null,
    [abilityFilter]
  );

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return BUILDABLE_CARDS.filter((card) => {
      if (seriesFilter !== 'ALL' && card.series !== seriesFilter) return false;
      if (!cardMatchesAbilityFilter(card, abilityFilter)) return false;
      if (typeFilter !== 'ALL' && card.type !== typeFilter) return false;
      if (classFilter !== 'ALL' && card.class !== classFilter) return false;

      if (costFilter !== 'ALL') {
        if (costFilter === 'X') {
          if (card.cost !== null) return false;
        } else if (costFilter === '0-1') {
          if (card.cost === null || card.cost > 1) return false;
        } else if (costFilter === '2') {
          if (card.cost !== 2) return false;
        } else if (costFilter === '3') {
          if (card.cost !== 3) return false;
        } else if (costFilter === '4') {
          if (card.cost !== 4) return false;
        } else if (costFilter === '5+') {
          if (card.cost === null || card.cost < 5) return false;
        }
      }

      if (legalOnly && leader) {
        const leg = checkCardLegalityForLeader(card, leader);
        if (!leg.legal) return false;
      }

      if (q) {
        const abilityText = card.abilities.map((a) => `${a.name ?? ''} ${a.text}`).join(' ');
        const haystack = `${card.id} ${card.name} ${card.series} ${card.type} ${card.class ?? ''} ${abilityText}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [
    seriesFilter,
    abilityFilter,
    typeFilter,
    classFilter,
    costFilter,
    legalOnly,
    leader,
    searchQuery,
  ]);

  const deckEntriesDetailed = useMemo(() => {
    return deck.entries
      .map((entry) => ({
        entry,
        card: getCardById(entry.cardId),
      }))
      .filter((item): item is { entry: { cardId: string; quantity: number }; card: CardDefinition } =>
        Boolean(item.card)
      )
      .sort((a, b) => {
        const typeOrder = (c: CardDefinition) =>
          c.type === 'Core Character'
            ? 0
            : c.type === 'Character Form'
              ? 1
              : c.type === 'Action Card'
                ? 2
                : 3;
        const tDiff = typeOrder(a.card) - typeOrder(b.card);
        if (tDiff !== 0) return tDiff;
        const costA = a.card.cost ?? 99;
        const costB = b.card.cost ?? 99;
        if (costA !== costB) return costA - costB;
        return a.card.name.localeCompare(b.card.name);
      });
  }, [deck.entries]);

  const energyCurve = useMemo(() => {
    const buckets = [
      { label: '0–1', count: 0 },
      { label: '2', count: 0 },
      { label: '3', count: 0 },
      { label: '4', count: 0 },
      { label: '5+', count: 0 },
      { label: 'X', count: 0 },
    ];
    for (const { entry, card } of deckEntriesDetailed) {
      if (card.cost === null) buckets[5].count += entry.quantity;
      else if (card.cost <= 1) buckets[0].count += entry.quantity;
      else if (card.cost === 2) buckets[1].count += entry.quantity;
      else if (card.cost === 3) buckets[2].count += entry.quantity;
      else if (card.cost === 4) buckets[3].count += entry.quantity;
      else buckets[4].count += entry.quantity;
    }
    const maxCount = Math.max(1, ...buckets.map((b) => b.count));
    return { buckets, maxCount };
  }, [deckEntriesDetailed]);

  const handleAddCard = (cardId: CardId) => {
    const check = canAddCardToDeck(deck, cardId);
    if (!check.allowed) {
      if (check.reason) showHint(check.reason);
      return;
    }
    onChangeDeck((prev) => ({
      ...prev,
      entries: addCardToEntries(prev.entries, cardId),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleRemoveCard = (cardId: CardId) => {
    const check = canRemoveCardFromDeck(deck, cardId);
    if (!check.allowed) {
      if (check.reason) showHint(check.reason);
      return;
    }
    onChangeDeck((prev) => ({
      ...prev,
      entries: removeCardFromEntries(prev.entries, cardId),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleRemoveIllegalCards = () => {
    if (validation.illegalCardIds.length === 0) return;
    const illegalSet = new Set(validation.illegalCardIds);
    onChangeDeck((prev) => ({
      ...prev,
      entries: prev.entries.filter((e) => !illegalSet.has(e.cardId)),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setSeriesFilter('ALL');
    setAbilityFilter('ALL');
    setTypeFilter('ALL');
    setClassFilter('ALL');
    setCostFilter('ALL');
    setLegalOnly(false);
  };

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    seriesFilter !== 'ALL' ||
    abilityFilter !== 'ALL' ||
    typeFilter !== 'ALL' ||
    classFilter !== 'ALL' ||
    costFilter !== 'ALL' ||
    legalOnly;

  const zoomCardAddCheck = zoomCard
    ? canAddCardToDeck(deck, zoomCard.id)
    : { allowed: false };
  const zoomCardRemoveCheck = zoomCard
    ? canRemoveCardFromDeck(deck, zoomCard.id)
    : { allowed: false };

  return (
    <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 gap-6 px-4 pt-6 pb-24 sm:px-6 lg:grid-cols-[1fr_380px] lg:py-6">
      {/* Left Column: Filter Toolbar + Card Browser */}
      <section aria-label="Card Browser" className="min-w-0">

        {/* Filter Bar */}
        <div className="rounded-xl border border-[#16425b] bg-[#082233] p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-sky-300/60"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search cards by name, ability, or #ID..."
                className="h-10 w-full rounded-lg border border-[#1d4862] bg-[#041520] pr-3 pl-9 text-sm text-white placeholder:text-sky-200/40 focus:border-sky-400 focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter by Series"
              value={seriesFilter}
              onChange={(e) => setSeriesFilter(e.target.value as SeriesName | 'ALL')}
              className={`h-10 rounded-lg border px-3 text-xs font-medium text-sky-100 focus:border-sky-400 focus:outline-none ${
                seriesFilter !== 'ALL'
                  ? 'border-sky-400 bg-[#0c2f47]'
                  : 'border-[#1d4862] bg-[#041520]'
              }`}
            >
              <option value="ALL" className="bg-[#041520] text-sky-100">
                All Series
              </option>
              {ALL_SERIES.map((s) => (
                <option key={s} value={s} className="bg-[#041520] text-sky-100">
                  {s}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Ability"
              title={selectedAbilityMeta?.description ?? 'Filter cards by ability category'}
              value={abilityFilter}
              onChange={(e) => setAbilityFilter(e.target.value as CardAbilityCategory | 'ALL')}
              className={`h-10 rounded-lg border px-3 text-xs font-medium text-sky-100 focus:border-sky-400 focus:outline-none ${
                abilityFilter !== 'ALL'
                  ? 'border-sky-400 bg-[#0c2f47]'
                  : 'border-[#1d4862] bg-[#041520]'
              }`}
            >
              <option value="ALL" className="bg-[#041520] text-sky-100">
                All Abilities
              </option>
              {CARD_ABILITY_FILTERS.map((category) => (
                <option key={category.id} value={category.id} className="bg-[#041520] text-sky-100">
                  {category.label} ({abilityCounts[category.id]})
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={!leader}
              onClick={() => setLegalOnly((prev) => !prev)}
              className={`h-10 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                legalOnly
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-[#1d4862] bg-[#041520] text-sky-100/80 hover:border-sky-400/50'
              } disabled:cursor-not-allowed disabled:opacity-45`}
            >
              Legal for Leader
            </button>

            <button
              type="button"
              onClick={onToggleAutoZoom}
              title="When on, hovering a card automatically opens a large zoomed preview"
              className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                autoZoomOnHover
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-[#1d4862] bg-[#041520] text-sky-100/80 hover:border-sky-400/50'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              Auto-Zoom: {autoZoomOnHover ? 'On' : 'Off'}
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#255573] px-3 text-xs font-medium text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
          </div>

          {/* Segmented Filters: Card Type & Cost */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#14394f] pt-3">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#041520] p-1">
              <button
                type="button"
                onClick={() => setTypeFilter('ALL')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  typeFilter === 'ALL'
                    ? 'bg-[#0f344a] text-sky-300'
                    : 'text-sky-200/70 hover:text-white'
                }`}
              >
                All Types
              </button>
              {BUILDABLE_CARD_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setTypeFilter(type)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    typeFilter === type
                      ? 'bg-[#0f344a] text-sky-300'
                      : 'text-sky-200/70 hover:text-white'
                  }`}
                >
                  {type.replace(' Card', '')}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#041520] p-1">
              {(['ALL', '0-1', '2', '3', '4', '5+', 'X'] as CostFilter[]).map((cost) => (
                <button
                  key={cost}
                  type="button"
                  onClick={() => setCostFilter(cost)}
                  className={`rounded-md px-2.5 py-1.5 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    costFilter === cost
                      ? 'bg-[#0f344a] text-sky-300'
                      : 'text-sky-200/70 hover:text-white'
                  }`}
                >
                  {cost === 'ALL' ? 'All Cost' : cost}
                </button>
              ))}
            </div>
          </div>

          {/* Class Filter Row */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-sky-200/70">Class:</span>
            <button
              type="button"
              onClick={() => setClassFilter('ALL')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                classFilter === 'ALL'
                  ? 'bg-[#0f344a] text-sky-300'
                  : 'text-sky-200/70 hover:text-white'
              }`}
            >
              All
            </button>
            {ALL_CLASSES.map((cls) => (
              <button
                key={cls}
                type="button"
                onClick={() => setClassFilter(classFilter === cls ? 'ALL' : cls)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  classFilter === cls
                    ? 'bg-[#0f344a] text-sky-300'
                    : 'text-sky-200/70 hover:text-white'
                }`}
              >
                <ClassIcon characterClass={cls} className="h-4 w-4" />
                {cls}
              </button>
            ))}
          </div>
        </div>

        {/* Result Count & Interaction Hint */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-200/75">
          <span className="tabular-nums">
            Showing {filteredCards.length} of {BUILDABLE_CARDS.length} cards
          </span>
          <span>
            Left-click: +1 · Right-click: −1 ·{' '}
            {autoZoomOnHover ? 'Hover to auto-zoom' : 'Hover + Q: Zoom'}
          </span>
        </div>

        {/* Card Grid */}
        {filteredCards.length === 0 ? (
          <div className="mt-4 rounded-xl border border-[#16425b] bg-[#082233] p-12 text-center">
            <p className="text-sm font-semibold text-white">No matching cards found</p>
            <p className="mt-1 text-xs text-sky-200/70">
              Try clearing one or more filters to browse the full catalog.
            </p>
          </div>
        ) : (
          <div
            className={`mt-3 grid ${
              gridDensity === 'compact'
                ? 'grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6'
                : 'grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5'
            }`}
          >
            {filteredCards.map((card) => {
              const qty = quantityMap.get(card.id) ?? 0;
              const isCurrentLeader = deck.leaderId === card.id;
              const legality = checkCardLegalityForLeader(card, leader);
              const addCheck = canAddCardToDeck(deck, card.id);
              const dimmed = Boolean(leader && !legality.legal);

              return (
                <article
                  key={card.id}
                  onMouseEnter={() => setHoveredCard(card)}
                  onMouseLeave={() =>
                    setHoveredCard((curr) => (curr?.id === card.id ? null : curr))
                  }
                  onClick={() => handleAddCard(card.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    handleRemoveCard(card.id);
                  }}
                  title={
                    addCheck.allowed
                      ? `Left-click to add ${card.name} · Right-click to remove · Q to zoom`
                      : `${addCheck.reason ?? ''} · Right-click to remove · Q to zoom`
                  }
                  className={`group relative flex cursor-pointer flex-col justify-between rounded-xl border bg-[#082233] p-2.5 transition-all duration-150 ${
                    isCurrentLeader
                      ? 'border-sky-400 shadow-md shadow-sky-950/60'
                      : 'border-[#16425b] hover:-translate-y-0.5 hover:border-sky-400/70'
                  }`}
                >
                  <div>
                    <div className="relative w-full rounded-lg">
                      <CardVisual card={card} size="md" dimmed={dimmed} />

                      {/* Quick Zoom trigger for mouse/touch without triggering card add */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setZoomCard(card);
                        }}
                        aria-label={`Zoom ${card.name} (Q)`}
                        title="Zoom card (Q)"
                        className="absolute right-1.5 bottom-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md bg-[#041520]/85 text-sky-200 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-sky-500 hover:text-slate-950 focus-visible:opacity-100"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                      </button>

                      {/* Quantity Pill-Free Counter Badge */}
                      {qty > 0 && (
                        <span className="pointer-events-none absolute top-1.5 right-1.5 rounded-md bg-[#041520]/90 px-1.5 py-0.5 font-mono text-xs font-bold text-sky-300 shadow tabular-nums">
                          {qty}×
                        </span>
                      )}

                      {isCurrentLeader && (
                        <span className="pointer-events-none absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-md bg-[#041520]/90 px-1.5 py-0.5 text-[10px] font-bold text-sky-300 shadow">
                          <Crown className="h-3 w-3" />
                          Leader
                        </span>
                      )}
                    </div>

                    <div className="mt-2">
                      <h3 className="truncate text-xs font-semibold text-white">
                        {card.name}
                      </h3>
                      <p className="mt-0.5 truncate text-[11px] text-sky-200/70">
                        #{card.id} · {card.series}
                        {legality.isOffSeriesActionReaction && leader ? ' · Off-Series' : ''}
                      </p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Mobile Slide-Out Drawer Backdrop */}
      <div
        onClick={() => setMobileDeckDrawerOpen(false)}
        aria-hidden="true"
        className={`fixed inset-0 z-40 bg-[#020c13]/75 backdrop-blur-[2px] transition-opacity duration-200 motion-reduce:transition-none lg:hidden ${
          mobileDeckDrawerOpen
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Right Column (Desktop sticky) / Slide-Out Right Drawer (Mobile) */}
      <aside
        id="mobile-deck-drawer"
        aria-label="Deck Summary"
        className={`fixed inset-y-0 right-0 z-50 flex w-[min(390px,92vw)] flex-col border-l border-[#16425b] bg-[#061b29] shadow-2xl pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pr-[env(safe-area-inset-right)] transition-transform duration-200 ease-out motion-reduce:transition-none lg:sticky lg:top-20 lg:right-auto lg:bottom-auto lg:left-auto lg:z-auto lg:w-auto lg:max-h-[calc(100vh-6.5rem)] lg:translate-x-0 lg:visible lg:pointer-events-auto lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none ${
          mobileDeckDrawerOpen
            ? 'translate-x-0 visible pointer-events-auto'
            : 'translate-x-full invisible pointer-events-none'
        }`}
      >
        {/* Pinned Mobile Drawer Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#14394f] bg-[#041520] px-4 py-2.5 lg:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="h-4 w-4 shrink-0 text-sky-400" />
            <span className="truncate text-sm font-bold text-white">Deck Summary</span>
            <span
              className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                validation.totalCards === REQUIRED_DECK_SIZE
                  ? 'text-emerald-400'
                  : 'text-sky-300/85'
              }`}
            >
              {validation.totalCards}/{REQUIRED_DECK_SIZE}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileDeckDrawerOpen(false)}
            aria-label="Close deck summary"
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1 rounded-lg border border-[#255573] bg-[#082233] px-3 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <X className="h-4 w-4" />
            <span>Close</span>
          </button>
        </div>

        <div className="cf-scroll flex flex-1 flex-col overflow-y-auto overscroll-contain bg-[#082233] lg:overflow-hidden lg:rounded-xl lg:border lg:border-[#16425b]">
          {/* Deck Name & Quick Actions */}
          <div className="border-b border-[#14394f] p-4">
            <div className="flex items-center gap-2">
              <label htmlFor="deck-name-input" className="sr-only">
                Deck Name
              </label>
              <input
                id="deck-name-input"
                type="text"
                value={deck.name}
                onChange={(e) =>
                  onChangeDeck((prev) => ({
                    ...prev,
                    name: e.target.value,
                    updatedAt: new Date().toISOString(),
                  }))
                }
                placeholder="Enter deck name..."
                className="min-w-0 flex-1 rounded-lg border border-[#1d4862] bg-[#041520] px-3 py-2 text-base font-bold tracking-wide text-white placeholder:text-sky-200/40 focus:border-sky-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={onOpenRulesModal}
                title="Deckbuilding Rules & Controls"
                aria-label="Deckbuilding Rules and Controls"
                className="inline-flex h-10 items-center gap-1 rounded-lg border border-[#255573] bg-[#041520]/70 px-2.5 text-xs font-medium text-sky-200/85 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
              >
                <HelpCircle className="h-3.5 w-3.5 text-sky-300" />
                <span>Rules</span>
              </button>
            </div>

            {/* Leader Box */}
            <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-[#14394f] bg-[#041520]/80 p-2.5">
              {leader ? (
                <>
                  <div className="flex min-w-0 items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setZoomCard(leader)}
                      className="w-10 shrink-0 rounded overflow-hidden"
                      aria-label={`Inspect leader ${leader.name}`}
                    >
                      <CardVisual card={leader} size="xs" />
                    </button>
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-sky-300">
                        Deck Leader
                      </div>
                      <div className="truncate text-sm font-semibold text-white">
                        {leader.name}
                      </div>
                      <div className="flex items-center gap-1.5 truncate text-xs text-sky-200/70">
                        {leader.class && (
                          <ClassIcon characterClass={leader.class} className="h-3.5 w-3.5" />
                        )}
                        <span className="truncate">
                          {leader.series} · {leader.class}
                        </span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onChangeLeaderScreen}
                    className="rounded-md border border-[#255573] px-2.5 py-1.5 text-xs font-medium text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
                  >
                    Change Leader
                  </button>
                </>
              ) : (
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-xs text-sky-200/70">No Deck Leader chosen</span>
                  <button
                    type="button"
                    onClick={onChangeLeaderScreen}
                    className="inline-flex items-center gap-1 rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 whitespace-nowrap shrink-0"
                  >
                    <Crown className="h-3.5 w-3.5" />
                    Pick Leader
                  </button>
                </div>
              )}
            </div>

            {/* Live Rule Metrics */}
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border border-[#14394f] bg-[#041520]/60 px-3 py-2">
                <div className="text-sky-200/70">Deck Size</div>
                <div
                  className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                    validation.totalCards === REQUIRED_DECK_SIZE
                      ? 'text-emerald-400'
                      : 'text-white'
                  }`}
                >
                  {validation.totalCards} / {REQUIRED_DECK_SIZE}
                </div>
              </div>
              <div
                title="Action/Reaction cards from outside your Leader's series (including Core series cards)"
                className="rounded-lg border border-[#14394f] bg-[#041520]/60 px-3 py-2"
              >
                <div className="text-sky-200/70">Off-Series</div>
                <div
                  className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                    validation.offSeriesActionReactionCount >
                    MAX_OFF_SERIES_ACTION_REACTION
                      ? 'text-rose-400'
                      : 'text-white'
                  }`}
                >
                  {validation.offSeriesActionReactionCount} / {MAX_OFF_SERIES_ACTION_REACTION}
                </div>
              </div>
            </div>

            {/* Energy Curve Mini Bar */}
            <div className="mt-3 border-t border-[#14394f] pt-3">
              <div className="flex items-center justify-between text-[11px] text-sky-200/70">
                <span>Cost Curve</span>
                <span className="tabular-nums">
                  {validation.characterCount} Char · {validation.actionCount} Act · {validation.reactionCount} React
                </span>
              </div>
              <div className="mt-2 grid grid-cols-6 gap-1.5 text-center">
                {energyCurve.buckets.map((bucket) => {
                  const pct = Math.round((bucket.count / energyCurve.maxCount) * 100);
                  return (
                    <div key={bucket.label} className="flex flex-col items-center">
                      <div className="flex h-10 w-full items-end justify-center rounded bg-[#041520]/80 p-1">
                        <div
                          className="w-full rounded-sm bg-sky-400/80 transition-all"
                          style={{ height: bucket.count > 0 ? `${Math.max(18, pct)}%` : '0%' }}
                        />
                      </div>
                      <span className="mt-1 font-mono text-[10px] text-sky-200/70 tabular-nums">
                        {bucket.label}
                      </span>
                      <span className="font-mono text-[10px] font-semibold text-white tabular-nums">
                        {bucket.count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Validation Status */}
            <div className="mt-3 border-t border-[#14394f] pt-3">
              {validation.isValid ? (
                <div className="flex items-center gap-2 text-xs font-medium text-emerald-400">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Deck Legal</span>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-sky-200">
                    <AlertCircle className="h-4 w-4 text-sky-400 shrink-0" />
                    <span>{validation.issues[0]?.message}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {leader &&
                      validation.issues.some((i) => i.code === 'LEADER_NOT_IN_DECK') &&
                      validation.totalCards < REQUIRED_DECK_SIZE && (
                        <button
                          type="button"
                          onClick={() => handleAddCard(leader.id)}
                          className="rounded border border-sky-400/60 px-2 py-0.5 text-[11px] font-medium text-sky-300 hover:bg-sky-500/15 whitespace-nowrap shrink-0"
                        >
                          + Add Leader
                        </button>
                      )}
                    {validation.illegalCardIds.length > 0 && (
                      <button
                        type="button"
                        onClick={handleRemoveIllegalCards}
                        className="rounded border border-rose-500/50 px-2 py-0.5 text-[11px] font-medium text-rose-300 hover:bg-rose-500/10 whitespace-nowrap shrink-0"
                      >
                        Clean Illegal
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Deck Card List (Left-click +1, Right-click -1) */}
          <div className="cf-scroll p-3 lg:flex-1 lg:overflow-y-auto">
            {deckEntriesDetailed.length === 0 ? (
              <div className="py-10 text-center">
                <Sparkles className="mx-auto h-6 w-6 text-sky-400/50" aria-hidden="true" />
                <p className="mt-2 text-xs font-medium text-slate-200">
                  Your deck is empty
                </p>
                <p className="mt-1 text-[11px] text-sky-200/60">
                  Left-click any card to add it, right-click to remove.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#14394f]">
                {deckEntriesDetailed.map(({ entry, card }) => {
                  const legality = checkCardLegalityForLeader(card, leader);
                  const isIllegal = Boolean(leader && !legality.legal);

                  return (
                    <li
                      key={card.id}
                      onMouseEnter={() => setHoveredCard(card)}
                      onMouseLeave={() =>
                        setHoveredCard((curr) => (curr?.id === card.id ? null : curr))
                      }
                      onClick={() => handleAddCard(card.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        handleRemoveCard(card.id);
                      }}
                      title="Left-click: +1 · Right-click: −1 · Q: Zoom"
                      className="flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-2 transition-colors hover:bg-[#0c2d42]/70"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <span className="inline-flex h-6 w-7 items-center justify-center rounded bg-[#041520] font-mono text-xs font-semibold text-sky-300 tabular-nums shrink-0">
                          {getCardCostDisplay(card)}
                        </span>
                        <div className="min-w-0">
                          <div
                            className={`flex items-center gap-1.5 truncate text-xs font-semibold ${
                              isIllegal ? 'text-rose-300' : 'text-white'
                            }`}
                          >
                            {deck.leaderId === card.id && (
                              <Crown
                                className="h-3.5 w-3.5 shrink-0 text-sky-300"
                                aria-label="Deck Leader"
                              />
                            )}
                            <span className="truncate">{card.name}</span>
                          </div>
                          <div className="truncate text-[11px] text-sky-200/65">
                            {card.type.replace(' Card', '')} · {card.series}
                            {deck.leaderId === card.id ? ' · Leader' : ''}
                            {isIllegal ? ' · Illegal' : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setZoomCard(card);
                          }}
                          aria-label={`Zoom ${card.name}`}
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-sky-200/60 hover:bg-[#041520] hover:text-white"
                        >
                          <ZoomIn className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-6 text-right font-mono text-xs font-bold text-sky-300 tabular-nums">
                          {entry.quantity}×
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Deck Footer Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#14394f] bg-[#041520]/60 p-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onChangeDeck((prev) => ({
                    ...prev,
                    entries: prev.leaderId ? [{ cardId: prev.leaderId, quantity: 1 }] : [],
                    updatedAt: new Date().toISOString(),
                  }))
                }
                disabled={
                  deck.entries.length === 0 ||
                  (deck.leaderId !== null &&
                    deck.entries.length === 1 &&
                    deck.entries[0].cardId === deck.leaderId &&
                    deck.entries[0].quantity === 1)
                }
                title="Reset deck down to your 1 Deck Leader"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#255573] px-2.5 text-xs font-medium text-sky-100 transition-colors hover:border-rose-500/60 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>

              <button
                type="button"
                disabled={deck.entries.length === 0}
                onClick={() => setSampleDrawOpen(true)}
                title="Simulate drawing an opening 4-card hand from this deck"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#255573] bg-[#041520] px-2.5 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Dices className="h-3.5 w-3.5 text-sky-300" />
                Sample Draw
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenImportExport}
                className="h-9 rounded-lg border border-[#255573] px-3 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
              >
                Import / Export
              </button>
              <button
                type="button"
                onClick={onSaveDeck}
                className="h-9 rounded-lg bg-sky-500 px-3.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap shrink-0"
              >
                Save Deck
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Floating Trigger to Open Deck Summary Drawer */}
      {!mobileDeckDrawerOpen && !zoomCard && !sampleDrawOpen && (
        <button
          type="button"
          onClick={() => setMobileDeckDrawerOpen(true)}
          aria-expanded={mobileDeckDrawerOpen}
          aria-controls="mobile-deck-drawer"
          className={`fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 inline-flex h-12 items-center gap-2 rounded-xl border px-4 text-sm font-bold shadow-2xl backdrop-blur-md transition-colors lg:hidden ${
            validation.isValid
              ? 'border-emerald-400/70 bg-[#07292e]/95 text-emerald-100 hover:bg-[#09363d]'
              : 'border-sky-400/70 bg-[#072030]/95 text-white hover:bg-[#0a2c42]'
          }`}
        >
          <Layers className="h-4 w-4 text-sky-300 shrink-0" />
          <span className="tabular-nums whitespace-nowrap">
            Deck · {validation.totalCards}/{REQUIRED_DECK_SIZE}
          </span>
          {validation.isValid && (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
          )}
        </button>
      )}

      {/* Auto-Zoom Preference Floating Preview (shown only when Auto-Zoom is enabled) */}
      {autoZoomOnHover && hoveredCard && !zoomCard && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed bottom-5 left-5 z-40 hidden w-[360px] rounded-xl border border-[#255573] bg-[#061b29]/95 p-4 shadow-2xl backdrop-blur-md lg:flex lg:gap-4"
        >
          <div className="w-40 shrink-0">
            <CardVisual card={hoveredCard} size="lg" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[11px] text-sky-300 tabular-nums">
              #{hoveredCard.id} · Cost {getCardCostDisplay(hoveredCard)}
              {hoveredCard.generates !== undefined ? ` · Gen +${hoveredCard.generates}` : ''}
            </div>
            <div className="mt-0.5 text-base font-bold text-white leading-tight">
              {hoveredCard.name}
            </div>
            <div className="mt-0.5 text-[11px] text-sky-200/75">
              {hoveredCard.series} · {hoveredCard.type}
              {hoveredCard.class ? ` · ${hoveredCard.class}` : ''}
            </div>
            {hoveredCard.abilities.length > 0 && (
              <div className="mt-2 space-y-1 font-card text-xs leading-snug text-slate-100">
                {hoveredCard.abilities.map((a, idx) => (
                  <p key={idx}>
                    {a.name ? <span className="font-bold italic">{a.name}</span> : null}
                    {a.triggerLabel ? ` (${a.triggerLabel}): ` : a.name ? ': ' : ''}
                    {a.text}
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Subtle Action Feedback Toast (e.g., max 2 copies / pick leader first) */}
      {actionHint && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-40 -translate-x-1/2 rounded-lg border border-sky-400/50 bg-[#082233] px-4 py-2 text-xs font-medium text-sky-100 shadow-xl"
        >
          {actionHint}
        </div>
      )}

      <SampleDrawModal
        isOpen={sampleDrawOpen}
        onClose={() => setSampleDrawOpen(false)}
        deck={deck}
        onInspectCard={(card) => setZoomCard(card)}
        onHoverCard={(card) => setHoveredCard(card)}
      />

      {/* Full Interactive Zoom Modal (Press Q or click zoom icon) */}
      <CardZoomModal
        card={zoomCard}
        mode="deckbuilder"
        onClose={() => setZoomCard(null)}
        quantityInDeck={zoomCard ? quantityMap.get(zoomCard.id) ?? 0 : 0}
        isLeader={Boolean(zoomCard && deck.leaderId === zoomCard.id)}
        canAdd={zoomCardAddCheck.allowed}
        canAddReason={zoomCardAddCheck.reason}
        canRemove={zoomCardRemoveCheck.allowed}
        canRemoveReason={zoomCardRemoveCheck.reason}
        onAdd={handleAddCard}
        onRemove={handleRemoveCard}
        onSetLeader={(id) => {
          setZoomCard(null);
          onSelectLeader(id);
        }}
      />
    </div>
  );
};
