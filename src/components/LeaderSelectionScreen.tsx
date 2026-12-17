import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Crown,
  Eye,
  HelpCircle,
  RotateCcw,
  Search,
  Sparkles,
  Upload,
  ZoomIn,
} from 'lucide-react';
import { CardVisual, ClassIcon } from '@/src/components/CardVisual';
import { CardZoomModal } from '@/src/components/CardZoomModal';
import { useAltArt } from '@/src/context/AltArtContext';
import { hasAltArt } from '@/src/data/cardImages';
import {
  ALL_CLASSES,
  BUILDABLE_CARDS,
  getCardCostDisplay,
  isCharacterCard,
} from '@/src/data/cardCatalog';
import {
  CardDefinition,
  CardId,
  CardType,
  CharacterClass,
  SeriesName,
} from '@/src/engine/types';

const CHARACTER_CARDS = BUILDABLE_CARDS.filter(isCharacterCard);
const CHARACTER_SERIES: SeriesName[] = Array.from(
  new Set(CHARACTER_CARDS.map((c) => c.series))
);

interface LeaderSelectionScreenProps {
  currentLeaderId: CardId | null;
  deckName: string;
  onChangeDeckName: (name: string) => void;
  onSelectLeader: (cardId: CardId) => void;
  onCancel?: () => void;
  onOpenImportExport: () => void;
  onOpenRulesModal: () => void;
  autoZoomOnHover: boolean;
  onToggleAutoZoom: () => void;
}

export const LeaderSelectionScreen: React.FC<LeaderSelectionScreenProps> = ({
  currentLeaderId,
  deckName,
  onChangeDeckName,
  onSelectLeader,
  onCancel,
  onOpenImportExport,
  onOpenRulesModal,
  autoZoomOnHover,
  onToggleAutoZoom,
}) => {
  const { isAltArtEnabled, toggleAltArt } = useAltArt();
  const [searchQuery, setSearchQuery] = useState('');
  const [seriesFilter, setSeriesFilter] = useState<SeriesName | 'ALL'>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'Core Character' | 'Character Form'>('ALL');
  const [classFilter, setClassFilter] = useState<CharacterClass | 'ALL'>('ALL');
  const [hoveredCard, setHoveredCard] = useState<CardDefinition | null>(null);
  const [zoomCard, setZoomCard] = useState<CardDefinition | null>(null);

  // Hover + Q opens/closes zoomed card view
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

  const filteredLeaders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return CHARACTER_CARDS.filter((card) => {
      if (seriesFilter !== 'ALL' && card.series !== seriesFilter) return false;
      if (typeFilter !== 'ALL' && card.type !== (typeFilter as CardType)) return false;
      if (classFilter !== 'ALL' && card.class !== classFilter) return false;

      if (q) {
        const abilityText = card.abilities.map((a) => `${a.name ?? ''} ${a.text}`).join(' ');
        const haystack = `${card.id} ${card.name} ${card.series} ${card.type} ${card.class ?? ''} ${abilityText}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [searchQuery, seriesFilter, typeFilter, classFilter]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    seriesFilter !== 'ALL' ||
    typeFilter !== 'ALL' ||
    classFilter !== 'ALL';

  const handleResetFilters = () => {
    setSearchQuery('');
    setSeriesFilter('ALL');
    setTypeFilter('ALL');
    setClassFilter('ALL');
  };

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6">
      {/* Step 1 Hero Banner */}
      <div className="rounded-xl border border-[#16425b] bg-[#082233] p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-sky-300 uppercase">
              <Crown className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Step 1 of 2 · Deck Leader Selection</span>
            </div>
            <h1 className="mt-1.5 text-2xl font-bold text-white sm:text-3xl">
              Choose Your Deck Leader
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-sky-100/80">
              Select any Core Character or Character Form to lead your deck. One copy of your Leader is placed into your 30-card deck automatically, and its <strong className="text-white">Series</strong> &amp; <strong className="text-white">Class</strong> set your deckbuilding rules.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div>
              <label htmlFor="leader-screen-deck-name" className="sr-only">
                Deck Name
              </label>
              <input
                id="leader-screen-deck-name"
                type="text"
                value={deckName}
                onChange={(e) => onChangeDeckName(e.target.value)}
                placeholder="Deck name..."
                className="h-10 w-52 rounded-lg border border-[#1d4862] bg-[#041520] px-3 text-sm font-semibold text-white placeholder:text-sky-200/40 focus:border-sky-400 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={onOpenImportExport}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#255573] px-3.5 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              Import Text
            </button>

            <button
              type="button"
              onClick={onOpenRulesModal}
              title="Deckbuilding Rules & Controls"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#255573] px-3 text-xs font-medium text-sky-200/85 transition-colors hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
            >
              <HelpCircle className="h-3.5 w-3.5 text-sky-300" />
              Rules
            </button>

            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-sky-500 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Deck
              </button>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="mt-5 border-t border-[#14394f] pt-4">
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
                placeholder="Search leaders by name, ability, or #ID..."
                className="h-10 w-full rounded-lg border border-[#1d4862] bg-[#041520] pr-3 pl-9 text-sm text-white placeholder:text-sky-200/40 focus:border-sky-400 focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter leaders by Series"
              value={seriesFilter}
              onChange={(e) => setSeriesFilter(e.target.value as SeriesName | 'ALL')}
              className="h-10 rounded-lg border border-[#1d4862] bg-[#041520] px-3 text-xs font-medium text-sky-100 focus:border-sky-400 focus:outline-none"
            >
              <option value="ALL">All Series</option>
              {CHARACTER_SERIES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 rounded-lg bg-[#041520] p-1">
              {(
                [
                  { id: 'ALL', label: 'All Characters' },
                  { id: 'Core Character', label: 'Core Character' },
                  { id: 'Character Form', label: 'Character Form' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTypeFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    typeFilter === tab.id
                      ? 'bg-[#0f344a] text-sky-300'
                      : 'text-sky-200/70 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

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

          {/* Class Filter Row */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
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
      </div>

      {/* Count & Controls Hint */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-200/75">
        <span className="tabular-nums">
          Showing {filteredLeaders.length} of {CHARACTER_CARDS.length} potential leaders
        </span>
        <span>
          Click a character to lead your deck ·{' '}
          {autoZoomOnHover ? 'Hover to auto-zoom' : 'Hover + Q: Zoom'}
        </span>
      </div>

      {/* Character Grid */}
      {filteredLeaders.length === 0 ? (
        <div className="mt-4 rounded-xl border border-[#16425b] bg-[#082233] p-12 text-center">
          <p className="text-sm font-semibold text-white">No matching leaders found</p>
          <p className="mt-1 text-xs text-sky-200/70">
            Try clearing one or more filters to view all Core Characters and Character Forms.
          </p>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {filteredLeaders.map((card) => {
            const isCurrentLeader = currentLeaderId === card.id;
            return (
              <article
                key={card.id}
                onMouseEnter={() => setHoveredCard(card)}
                onMouseLeave={() =>
                  setHoveredCard((curr) => (curr?.id === card.id ? null : curr))
                }
                onClick={() => onSelectLeader(card.id)}
                title={`Click to choose ${card.name} as your Deck Leader · Q to zoom`}
                className={`group relative flex cursor-pointer flex-col justify-between rounded-xl border bg-[#082233] p-2.5 transition-all duration-150 ${
                  isCurrentLeader
                    ? 'border-sky-400 shadow-md shadow-sky-950/60'
                    : 'border-[#16425b] hover:-translate-y-0.5 hover:border-sky-400/70'
                }`}
              >
                <div>
                  <div className="relative w-full rounded-lg">
                    <CardVisual card={card} size="md" />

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

                    {hasAltArt(card.id) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleAltArt(card.id);
                        }}
                        title={
                          isAltArtEnabled(card.id)
                            ? 'Switch to Standard Art'
                            : 'Switch to Full Art'
                        }
                        aria-label={`Toggle Full Art for ${card.name}`}
                        className={`absolute left-1.5 bottom-1.5 inline-flex h-6 items-center gap-0.5 rounded-md px-1.5 font-mono text-[10px] font-bold shadow transition-colors ${
                          isAltArtEnabled(card.id)
                            ? 'bg-sky-400 text-slate-950 hover:bg-sky-300'
                            : 'bg-[#041520]/90 text-sky-200 border border-sky-400/50 hover:bg-sky-500 hover:text-slate-950'
                        }`}
                      >
                        <Sparkles className="h-2.5 w-2.5" />
                        FA
                      </button>
                    )}

                    {isCurrentLeader && (
                      <span className="pointer-events-none absolute top-1.5 right-1.5 inline-flex items-center gap-1 rounded-md bg-[#041520]/90 px-1.5 py-0.5 text-[10px] font-bold text-sky-300 shadow">
                        <Crown className="h-3 w-3" />
                        Current
                      </span>
                    )}
                  </div>

                  <div className="mt-2">
                    <h3 className="truncate text-xs font-semibold text-white">
                      {card.name}
                    </h3>
                    <div className="mt-0.5 flex items-center justify-between gap-1 text-[11px] text-sky-200/70">
                      <span className="truncate">
                        #{card.id} · {card.series}
                      </span>
                      {card.class && (
                        <span className="inline-flex items-center gap-1 text-sky-300 shrink-0">
                          <ClassIcon characterClass={card.class} className="h-3.5 w-3.5" />
                          {card.class}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Auto-Zoom Preference Floating Preview */}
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

      {/* Full Zoom Modal in Leader Selection Mode */}
      <CardZoomModal
        card={zoomCard}
        mode="leader-select"
        onClose={() => setZoomCard(null)}
        quantityInDeck={0}
        isLeader={Boolean(zoomCard && currentLeaderId === zoomCard.id)}
        canAdd={false}
        onAdd={() => {}}
        onRemove={() => {}}
        onSetLeader={(id) => {
          setZoomCard(null);
          onSelectLeader(id);
        }}
      />
    </div>
  );
};
