import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BookOpen, PanelLeftClose, PanelLeftOpen, Sparkles, X, ZoomIn } from 'lucide-react';
import { CardVisual, ClassIcon } from '@/src/components/CardVisual';
import { getCardById, getCardCostDisplay, isCharacterCard } from '@/src/data/cardCatalog';
import {
  areAbilitiesNegated,
  getEffectiveDefense,
  getEffectivePower,
} from '@/src/engine/effects';
import { HIDDEN_CARD_ID } from '@/src/engine/sanitize';
import { BoardCharacter, CardId, GameState } from '@/src/engine/types';
import type { CardCosmeticsSnapshot } from '@/src/utils/preferencesStorage';

interface BattleCardInfoPanelProps {
  cardId: CardId | null;
  boardChar?: BoardCharacter | null;
  gameState?: GameState | null;
  cosmetics?: CardCosmeticsSnapshot | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onZoomCard: (cardId: CardId) => void;
  /** When true, render as a bottom-sheet modal (mobile portrait & compact landscape) instead of a side column. */
  mobileSheet?: boolean;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const BattleCardInfoPanel: React.FC<BattleCardInfoPanelProps> = ({
  cardId,
  boardChar,
  gameState,
  cosmetics,
  collapsed,
  onToggleCollapse,
  onZoomCard,
  mobileSheet = false,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const safeCardId = cardId && cardId !== HIDDEN_CARD_ID ? cardId : null;
  const card = safeCardId ? getCardById(safeCardId) : undefined;
  const isChar = card ? isCharacterCard(card) : false;
  const matchingBoardChar =
    boardChar && safeCardId && boardChar.cardId === safeCardId ? boardChar : null;
  const copiedCard =
    matchingBoardChar?.copiedFromCardId && matchingBoardChar.copiedFromCardId !== HIDDEN_CARD_ID
      ? getCardById(matchingBoardChar.copiedFromCardId)
      : undefined;
  const displayGen = copiedCard
    ? matchingBoardChar?.copiedGenerations ?? copiedCard.generates ?? 0
    : card?.generates;
  const basePower = copiedCard
    ? matchingBoardChar?.copiedPower ?? copiedCard.power ?? 0
    : card?.power ?? 0;
  const baseDefense = copiedCard
    ? matchingBoardChar?.copiedDefense ?? copiedCard.defense ?? 0
    : card?.defense ?? 0;
  const powerDelta =
    matchingBoardChar && gameState ? getEffectivePower(gameState, matchingBoardChar) - basePower : 0;
  const defenseDelta =
    matchingBoardChar && gameState
      ? getEffectiveDefense(gameState, matchingBoardChar) - baseDefense
      : 0;
  const isSilenced =
    matchingBoardChar && gameState ? areAbilitiesNegated(gameState, matchingBoardChar) : false;

  useEffect(() => {
    if (!mobileSheet || !mobileOpen || !onCloseMobile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileSheet, mobileOpen, onCloseMobile]);

  if (mobileSheet) {
    return (
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            key="cf-mobile-card-info-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onCloseMobile}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-label="Card Info"
          >
            <motion.div
              key="cf-mobile-card-info-sheet"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 420, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[82dvh] w-full max-w-[640px] flex-col overflow-hidden rounded-t-2xl border-x border-t border-[#1e4d69] bg-[#061c2a] shadow-[0_-16px_48px_rgba(0,0,0,0.85)]"
            >
              {/* Drag Handle + Header */}
              <div className="shrink-0 border-b border-[#14394f] bg-[#051824]">
                <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-sky-300/30" aria-hidden="true" />
                <div className="flex items-center justify-between gap-2 px-3 py-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <BookOpen className="h-4 w-4 shrink-0 text-sky-400" />
                    <h2 className="truncate text-xs font-bold uppercase tracking-wider text-white">
                      {card ? card.name : 'Card Info'}
                    </h2>
                  </div>
                  <div className="flex items-center gap-1">
                    {card && (
                      <button
                        type="button"
                        onClick={() => {
                          onCloseMobile?.();
                          onZoomCard(card.id);
                        }}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#1f4b66] bg-[#072030] px-3 text-xs font-semibold text-sky-100 hover:border-sky-400 hover:text-white"
                      >
                        <ZoomIn className="h-4 w-4 text-sky-300" />
                        Zoom
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onCloseMobile}
                      aria-label="Close Card Info"
                      className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#1f4b66] bg-[#072030] text-sky-200 hover:border-sky-400 hover:text-white"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Scrollable Sheet Body */}
              {!card ? (
                <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
                  <div className="flex aspect-[5/7] w-20 items-center justify-center rounded-xl border-2 border-dashed border-[#1a435c] bg-[#041520]/60">
                    <Sparkles className="h-5 w-5 text-sky-400/40" />
                  </div>
                  <p className="mt-3 text-sm font-semibold text-sky-100/85">No Card Selected</p>
                  <p className="mt-1 text-xs text-sky-200/60">
                    Tap any card in play or in your hand to inspect its details.
                  </p>
                </div>
              ) : (
                <div className="flex-1 overflow-y-auto cf-scroll p-3 pb-5">
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        onCloseMobile?.();
                        onZoomCard(card.id);
                      }}
                      aria-label={`Zoom into ${card.name}`}
                      className="relative w-[96px] shrink-0 rounded-lg ring-1 ring-white/15 focus-visible:outline-2 focus-visible:outline-sky-400"
                    >
                      <CardVisual card={card} size="md" cosmetics={cosmetics} />
                    </button>

                    <div className="min-w-0 flex-1 space-y-2">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-bold leading-tight text-white">{card.name}</h3>
                          <span className="shrink-0 rounded bg-[#0a2a3e] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300 tabular-nums">
                            {card.id}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-sky-200/80">
                          <span className="font-semibold text-sky-300">{card.type}</span>
                          <span className="text-sky-400/40">·</span>
                          <span>{card.series}</span>
                        </div>
                        {card.class && (
                          <div className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-white">
                            <ClassIcon characterClass={card.class} className="h-3.5 w-3.5" />
                            {card.class}
                          </div>
                        )}
                        {card.formOf && (
                          <div className="mt-0.5 text-xs font-semibold text-sky-300">
                            Form of <span className="text-white">{card.formOf}</span>
                          </div>
                        )}
                        {copiedCard && (
                          <div className="mt-0.5 text-xs font-semibold text-emerald-400">
                            Copied from <span className="font-bold">{copiedCard.name}</span>
                          </div>
                        )}
                      </div>

                      <div className={`grid gap-1.5 text-center ${isChar ? 'grid-cols-4' : 'grid-cols-2'}`}>
                        <div className="rounded-md border border-[#14394f] bg-[#041520]/85 px-1.5 py-1">
                          <div className="text-[9px] font-bold uppercase tracking-wider text-sky-300/65">
                            Cost
                          </div>
                          <div className="font-mono text-sm font-extrabold text-white tabular-nums leading-tight">
                            {getCardCostDisplay(card)}
                          </div>
                        </div>

                        {displayGen !== undefined ? (
                          <div
                            className={`rounded-md border px-1.5 py-1 ${
                              copiedCard
                                ? 'border-emerald-500/45 bg-[#062018]/85'
                                : 'border-[#14394f] bg-[#041520]/85'
                            }`}
                          >
                            <div
                              className={`text-[9px] font-bold uppercase tracking-wider ${
                                copiedCard ? 'text-emerald-400/85' : 'text-sky-300/65'
                              }`}
                            >
                              Gen
                            </div>
                            <div
                              className={`font-mono text-sm font-extrabold tabular-nums leading-tight ${
                                copiedCard ? 'text-emerald-400' : 'text-sky-300'
                              }`}
                            >
                              +{displayGen}
                            </div>
                          </div>
                        ) : (
                          <div className="rounded-md border border-[#14394f] bg-[#041520]/85 px-1.5 py-1">
                            <div className="text-[9px] font-bold uppercase tracking-wider text-sky-300/65">
                              Zone
                            </div>
                            <div className="text-xs font-semibold text-sky-100 leading-tight">
                              {card.type === 'Reaction Card' ? 'Set / React' : 'Action'}
                            </div>
                          </div>
                        )}

                        {isChar && (
                          <>
                            <div
                              className={`rounded-md border px-1.5 py-1 ${
                                copiedCard
                                  ? 'border-emerald-500/45 bg-[#062018]/85'
                                  : 'border-rose-500/30 bg-[#1a0a14]/75'
                              }`}
                            >
                              <div
                                className={`text-[9px] font-bold uppercase tracking-wider ${
                                  copiedCard ? 'text-emerald-400/85' : 'text-rose-300/80'
                                }`}
                              >
                                PWR
                              </div>
                              <div
                                className={`font-mono text-sm font-extrabold tabular-nums leading-tight ${
                                  copiedCard ? 'text-emerald-400' : 'text-rose-200'
                                }`}
                              >
                                {basePower}
                                {powerDelta !== 0 && (
                                  <span
                                    className={`ml-0.5 text-[10px] font-bold ${
                                      powerDelta > 0 ? 'text-emerald-300' : 'text-rose-300'
                                    }`}
                                  >
                                    ({powerDelta > 0 ? `+${powerDelta}` : powerDelta})
                                  </span>
                                )}
                              </div>
                            </div>
                            <div
                              className={`rounded-md border px-1.5 py-1 ${
                                copiedCard
                                  ? 'border-emerald-500/45 bg-[#062018]/85'
                                  : 'border-amber-500/30 bg-[#1b1208]/75'
                              }`}
                            >
                              <div
                                className={`text-[9px] font-bold uppercase tracking-wider ${
                                  copiedCard ? 'text-emerald-400/85' : 'text-amber-300/80'
                                }`}
                              >
                                DEF
                              </div>
                              <div
                                className={`font-mono text-sm font-extrabold tabular-nums leading-tight ${
                                  copiedCard ? 'text-emerald-400' : 'text-amber-200'
                                }`}
                              >
                                {baseDefense}
                                {defenseDelta !== 0 && (
                                  <span
                                    className={`ml-0.5 text-[10px] font-bold ${
                                      defenseDelta > 0 ? 'text-emerald-300' : 'text-rose-300'
                                    }`}
                                  >
                                    ({defenseDelta > 0 ? `+${defenseDelta}` : defenseDelta})
                                  </span>
                                )}
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Abilities Box */}
                  <div className="mt-3 rounded-lg border border-[#14394f] bg-[#041520]/85 p-2.5 space-y-2">
                    {copiedCard && (
                      <div className="space-y-1 rounded-md border border-emerald-500/35 bg-[#062018]/65 p-2">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                          Copied from {copiedCard.name}
                          {isSilenced ? ' (Negated)' : ''}
                        </div>
                        {copiedCard.abilities.length > 0 ? (
                          <div className="space-y-1 text-xs leading-relaxed text-emerald-300">
                            {copiedCard.abilities.map((ab, idx) => (
                              <p key={`copied_${idx}`} className="whitespace-pre-line">
                                {ab.name ? (
                                  <span className="font-bold italic text-emerald-200">{ab.name}</span>
                                ) : null}
                                {ab.triggerLabel ? (
                                  <span className="font-bold text-emerald-400">
                                    {ab.name ? ` - (${ab.triggerLabel}): ` : `(${ab.triggerLabel}) `}
                                  </span>
                                ) : ab.name ? (
                                  ' - '
                                ) : null}
                                {ab.text}
                              </p>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs italic text-emerald-300/75">No copied abilities.</p>
                        )}
                      </div>
                    )}

                    {card.abilities.length > 0 ? (
                      <div className="space-y-1.5 text-xs leading-relaxed text-sky-50/90">
                        {card.abilities.map((ab, idx) => (
                          <p key={idx} className="whitespace-pre-line">
                            {ab.name ? (
                              <span className="font-bold italic text-white">{ab.name}</span>
                            ) : null}
                            {ab.triggerLabel ? (
                              <span className="font-bold text-sky-300">
                                {ab.name ? ` - (${ab.triggerLabel}): ` : `(${ab.triggerLabel}) `}
                              </span>
                            ) : ab.name ? (
                              ' - '
                            ) : null}
                            {ab.text}
                          </p>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs italic text-sky-200/50">No abilities.</p>
                    )}
                  </div>

                  {card.flavorText && (
                    <p className="mt-2.5 border-t border-[#14394f] pt-2 text-[11px] italic leading-snug text-sky-200/65">
                      “{card.flavorText}”
                    </p>
                  )}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    );
  }

  if (collapsed) {
    return (
      <aside
        aria-label="Card Info panel (collapsed)"
        className="flex h-full w-8 shrink-0 flex-col items-center"
      >
        <button
          type="button"
          onClick={onToggleCollapse}
          title={card ? `Expand Card Info panel (${card.name})` : 'Expand Card Info panel'}
          aria-label="Expand Card Info panel"
          aria-expanded={false}
          className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-2.5 rounded-xl border border-[#1a435c] bg-[#061c2a]/95 px-1 py-3 text-sky-200/85 shadow-lg transition-colors hover:border-sky-400/70 hover:bg-[#082538] hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
        >
          <PanelLeftOpen className="h-4 w-4 shrink-0 text-sky-400" />
          <span className="select-none text-[10px] font-bold uppercase tracking-[0.18em] [writing-mode:vertical-rl] rotate-180">
            Card Info
          </span>
        </button>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Card Info panel"
      className="flex h-full w-[248px] shrink-0 flex-col overflow-hidden rounded-2xl border border-[#1a435c] bg-[#061c2a]/95 shadow-2xl backdrop-blur-md lg:w-[268px] xl:w-[288px]"
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#14394f] bg-[#051824] px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <BookOpen className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          <h2 className="truncate text-[11px] font-bold uppercase tracking-wider text-white">
            Card Info
          </h2>
        </div>

        <button
          type="button"
          onClick={onToggleCollapse}
          title="Collapse Card Info panel"
          aria-label="Collapse Card Info panel"
          aria-expanded={true}
          className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border border-[#1f4b66] bg-[#072030] text-sky-200/80 transition-colors hover:border-sky-400/70 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
        >
          <PanelLeftClose className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Fit-to-Box Card Content */}
      {!card ? (
        <div className="flex flex-1 flex-col items-center justify-center p-4 text-center">
          <div className="flex aspect-[5/7] w-24 items-center justify-center rounded-xl border-2 border-dashed border-[#1a435c] bg-[#041520]/60">
            <Sparkles className="h-6 w-6 text-sky-400/40" />
          </div>
          <p className="mt-3 text-xs font-semibold text-sky-100/85">No Card Selected</p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-2.5">
          {/* Auto-sized Card Artwork that fills available space cleanly without overflow */}
          <div className="flex min-h-[84px] flex-1 basis-0 items-center justify-center overflow-hidden [container-type:size]">
            <button
              type="button"
              onClick={() => onZoomCard(card.id)}
              title={`Click to zoom ${card.name}`}
              aria-label={`Zoom into ${card.name}`}
              style={{ width: 'min(100cqw, calc(100cqh * 5 / 7))' }}
              className="group relative shrink-0 cursor-pointer rounded-lg ring-1 ring-white/10 transition-shadow hover:ring-2 hover:ring-sky-400/80 focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <CardVisual card={card} size="md" cosmetics={cosmetics} />
              <span className="pointer-events-none absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-md border border-sky-400/50 bg-[#041520]/90 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200 opacity-0 shadow transition-opacity group-hover:opacity-100">
                <ZoomIn className="h-3 w-3" />
                Zoom
              </span>
            </button>
          </div>

          {/* Card Title, Type, Series & Class */}
          <div className="shrink-0 space-y-0.5 border-b border-[#14394f] pb-1.5">
            <div className="flex items-start justify-between gap-1.5">
              <h3 className="text-[13px] font-bold leading-tight text-white">{card.name}</h3>
              <span className="shrink-0 rounded bg-[#0a2a3e] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-sky-300 tabular-nums">
                {card.id}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10.5px] text-sky-200/80">
              <div className="flex items-center gap-1 truncate">
                <span className="font-semibold text-sky-300">{card.type}</span>
                <span className="text-sky-400/40">·</span>
                <span className="truncate">{card.series}</span>
              </div>
              {card.class && (
                <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-semibold text-white">
                  <ClassIcon characterClass={card.class} className="h-3.5 w-3.5" />
                  {card.class}
                </span>
              )}
            </div>
            {card.formOf && (
              <div className="text-[10.5px] font-semibold text-sky-300">
                Form of <span className="text-white">{card.formOf}</span>
              </div>
            )}
            {copiedCard && (
              <div className="text-[10.5px] font-semibold text-emerald-400">
                Copied from <span className="font-bold">{copiedCard.name}</span>
              </div>
            )}
          </div>

          {/* Compact Single-Row Stat Strip */}
          <div
            className={`grid shrink-0 gap-1 text-center ${
              isChar ? 'grid-cols-4' : 'grid-cols-2'
            }`}
          >
            <div className="rounded-md border border-[#14394f] bg-[#041520]/85 px-1.5 py-1">
              <div className="text-[8px] font-bold uppercase tracking-wider text-sky-300/65">
                Cost
              </div>
              <div className="font-mono text-xs font-extrabold text-white tabular-nums leading-tight">
                {getCardCostDisplay(card)}
              </div>
            </div>

            {displayGen !== undefined ? (
              <div
                className={`rounded-md border px-1.5 py-1 ${
                  copiedCard
                    ? 'border-emerald-500/45 bg-[#062018]/85'
                    : 'border-[#14394f] bg-[#041520]/85'
                }`}
              >
                <div
                  className={`text-[8px] font-bold uppercase tracking-wider ${
                    copiedCard ? 'text-emerald-400/85' : 'text-sky-300/65'
                  }`}
                >
                  Gen
                </div>
                <div
                  className={`font-mono text-xs font-extrabold tabular-nums leading-tight ${
                    copiedCard ? 'text-emerald-400' : 'text-sky-300'
                  }`}
                >
                  +{displayGen}
                </div>
              </div>
            ) : (
              <div className="rounded-md border border-[#14394f] bg-[#041520]/85 px-1.5 py-1">
                <div className="text-[8px] font-bold uppercase tracking-wider text-sky-300/65">
                  Zone
                </div>
                <div className="text-[11px] font-semibold text-sky-100 leading-tight">
                  {card.type === 'Reaction Card' ? 'Set / React' : 'Action'}
                </div>
              </div>
            )}

            {isChar && (
              <>
                <div
                  className={`rounded-md border px-1.5 py-1 ${
                    copiedCard
                      ? 'border-emerald-500/45 bg-[#062018]/85'
                      : 'border-rose-500/30 bg-[#1a0a14]/75'
                  }`}
                >
                  <div
                    className={`text-[8px] font-bold uppercase tracking-wider ${
                      copiedCard ? 'text-emerald-400/85' : 'text-rose-300/80'
                    }`}
                  >
                    PWR
                  </div>
                  <div
                    className={`font-mono text-xs font-extrabold tabular-nums leading-tight ${
                      copiedCard ? 'text-emerald-400' : 'text-rose-200'
                    }`}
                  >
                    {basePower}
                    {powerDelta !== 0 && (
                      <span
                        className={`ml-0.5 text-[9.5px] font-bold ${
                          powerDelta > 0 ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        ({powerDelta > 0 ? `+${powerDelta}` : powerDelta})
                      </span>
                    )}
                  </div>
                </div>
                <div
                  className={`rounded-md border px-1.5 py-1 ${
                    copiedCard
                      ? 'border-emerald-500/45 bg-[#062018]/85'
                      : 'border-amber-500/30 bg-[#1b1208]/75'
                  }`}
                >
                  <div
                    className={`text-[8px] font-bold uppercase tracking-wider ${
                      copiedCard ? 'text-emerald-400/85' : 'text-amber-300/80'
                    }`}
                  >
                    DEF
                  </div>
                  <div
                    className={`font-mono text-xs font-extrabold tabular-nums leading-tight ${
                      copiedCard ? 'text-emerald-400' : 'text-amber-200'
                    }`}
                  >
                    {baseDefense}
                    {defenseDelta !== 0 && (
                      <span
                        className={`ml-0.5 text-[9.5px] font-bold ${
                          defenseDelta > 0 ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        ({defenseDelta > 0 ? `+${defenseDelta}` : defenseDelta})
                      </span>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Abilities Box (auto-fits; only scrolls internally on extreme zoom if needed) */}
          <div className="shrink-0 max-h-[42%] overflow-y-auto cf-scroll rounded-lg border border-[#14394f] bg-[#041520]/85 p-2 space-y-1.5">
            {copiedCard && (
              <div className="space-y-1 rounded-md border border-emerald-500/35 bg-[#062018]/65 p-1.5">
                <div className="text-[9.5px] font-bold uppercase tracking-wider text-emerald-400">
                  Copied from {copiedCard.name}
                  {isSilenced ? ' (Negated)' : ''}
                </div>
                {copiedCard.abilities.length > 0 ? (
                  <div className="space-y-1 text-[11px] leading-snug text-emerald-300">
                    {copiedCard.abilities.map((ab, idx) => (
                      <p key={`copied_${idx}`} className="whitespace-pre-line">
                        {ab.name ? (
                          <span className="font-bold italic text-emerald-200">{ab.name}</span>
                        ) : null}
                        {ab.triggerLabel ? (
                          <span className="font-bold text-emerald-400">
                            {ab.name ? ` - (${ab.triggerLabel}): ` : `(${ab.triggerLabel}) `}
                          </span>
                        ) : ab.name ? (
                          ' - '
                        ) : null}
                        {ab.text}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] italic text-emerald-300/75">No copied abilities.</p>
                )}
              </div>
            )}

            {card.abilities.length > 0 ? (
              <div className="space-y-1.5 text-[11px] leading-snug text-sky-50/90">
                {card.abilities.map((ab, idx) => (
                  <p key={idx} className="whitespace-pre-line">
                    {ab.name ? (
                      <span className="font-bold italic text-white">{ab.name}</span>
                    ) : null}
                    {ab.triggerLabel ? (
                      <span className="font-bold text-sky-300">
                        {ab.name ? ` - (${ab.triggerLabel}): ` : `(${ab.triggerLabel}) `}
                      </span>
                    ) : ab.name ? (
                      ' - '
                    ) : null}
                    {ab.text}
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-[11px] italic text-sky-200/50">No abilities.</p>
            )}
          </div>

          {/* Flavor Text */}
          {card.flavorText && (
            <p className="shrink-0 border-t border-[#14394f] pt-1.5 text-[10px] italic leading-snug text-sky-200/65">
              “{card.flavorText}”
            </p>
          )}
        </div>
      )}
    </aside>
  );
};
