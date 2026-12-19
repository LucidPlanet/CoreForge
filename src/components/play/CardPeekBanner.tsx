import React from 'react';
import { motion } from 'motion/react';
import { CardVisual, ClassIcon } from '@/src/components/CardVisual';
import { getCardById, getCardCostDisplay, isCharacterCard } from '@/src/data/cardCatalog';
import {
  areAbilitiesNegated,
  getEffectiveDefense,
  getEffectivePower,
} from '@/src/engine/effects';
import { HIDDEN_CARD_ID } from '@/src/engine/sanitize';
import { BoardCharacter, CardDefinition, GameState } from '@/src/engine/types';
import type { CardCosmeticsSnapshot } from '@/src/utils/preferencesStorage';

interface CardPeekBannerProps {
  card: CardDefinition | null;
  boardChar?: BoardCharacter | null;
  gameState?: GameState | null;
  placement: 'top' | 'bottom';
  cosmetics?: CardCosmeticsSnapshot | null;
}

/**
 * Compact horizontal hold-to-peek card info box anchored to the opposite edge
 * of the screen from the card being held. Unmounts immediately on release.
 */
export const CardPeekBanner: React.FC<CardPeekBannerProps> = ({
  card,
  boardChar,
  gameState,
  placement,
  cosmetics,
}) => {
  if (!card) return null;

  const isChar = isCharacterCard(card);
  const matchingBoardChar =
    boardChar && boardChar.cardId === card.id ? boardChar : null;
  const copiedCard =
    matchingBoardChar?.copiedFromCardId && matchingBoardChar.copiedFromCardId !== HIDDEN_CARD_ID
      ? getCardById(matchingBoardChar.copiedFromCardId)
      : undefined;
  const displayGen = copiedCard
    ? matchingBoardChar?.copiedGenerations ?? copiedCard.generates ?? 0
    : card.generates;
  const basePower = copiedCard
    ? matchingBoardChar?.copiedPower ?? copiedCard.power ?? 0
    : card.power ?? 0;
  const baseDefense = copiedCard
    ? matchingBoardChar?.copiedDefense ?? copiedCard.defense ?? 0
    : card.defense ?? 0;
  const powerDelta =
    matchingBoardChar && gameState ? getEffectivePower(gameState, matchingBoardChar) - basePower : 0;
  const defenseDelta =
    matchingBoardChar && gameState
      ? getEffectiveDefense(gameState, matchingBoardChar) - baseDefense
      : 0;
  const isSilenced =
    matchingBoardChar && gameState ? areAbilitiesNegated(gameState, matchingBoardChar) : false;
  const positionClass =
    placement === 'top'
      ? 'top-[calc(env(safe-area-inset-top,0px)+0.5rem)]'
      : 'bottom-[calc(env(safe-area-inset-bottom,0px)+0.5rem)]';

  const metaBlock = (
    <div className="min-w-0 flex-1 space-y-1">
      <div className="flex items-start justify-between gap-1.5">
        <h3 className="truncate text-[13px] font-bold leading-tight text-white">
          {card.name}
        </h3>
        <span className="shrink-0 rounded bg-[#0a2a3e] px-1 py-0.5 font-mono text-[9px] font-semibold leading-none text-sky-300 tabular-nums">
          {card.id}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] leading-tight text-sky-200/80">
        <span className="font-semibold text-sky-300">{card.type}</span>
        <span className="text-sky-400/40">·</span>
        <span className="truncate">{card.series}</span>
        {card.class && (
          <>
            <span className="text-sky-400/40">·</span>
            <span className="inline-flex items-center gap-0.5 font-semibold text-white">
              <ClassIcon characterClass={card.class} className="h-3 w-3 shrink-0" />
              {card.class}
            </span>
          </>
        )}
        {card.formOf && (
          <>
            <span className="text-sky-400/40">·</span>
            <span className="font-semibold text-sky-300">
              Form of <span className="text-white">{card.formOf}</span>
            </span>
          </>
        )}
        {copiedCard && (
          <>
            <span className="text-emerald-400/50">·</span>
            <span className="font-semibold text-emerald-400">
              Copied from <span className="font-bold">{copiedCard.name}</span>
            </span>
          </>
        )}
      </div>

      {/* Condensed Stat Strip */}
      <div className="flex flex-wrap items-center gap-1 pt-0.5">
        <span className="inline-flex items-center gap-1 rounded border border-[#1a435c] bg-[#041520]/90 px-1.5 py-0.5 leading-none">
          <span className="text-[8px] font-bold uppercase tracking-wider text-sky-300/70">
            Cost
          </span>
          <span className="font-mono text-[11px] font-extrabold text-white tabular-nums">
            {getCardCostDisplay(card)}
          </span>
        </span>

        {displayGen !== undefined ? (
          <span
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 leading-none ${
              copiedCard
                ? 'border-emerald-500/45 bg-[#062018]/90'
                : 'border-[#1a435c] bg-[#041520]/90'
            }`}
          >
            <span
              className={`text-[8px] font-bold uppercase tracking-wider ${
                copiedCard ? 'text-emerald-400/85' : 'text-sky-300/70'
              }`}
            >
              Gen
            </span>
            <span
              className={`font-mono text-[11px] font-extrabold tabular-nums ${
                copiedCard ? 'text-emerald-400' : 'text-sky-300'
              }`}
            >
              +{displayGen}
            </span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded border border-[#1a435c] bg-[#041520]/90 px-1.5 py-0.5 leading-none">
            <span className="text-[8px] font-bold uppercase tracking-wider text-sky-300/70">
              Zone
            </span>
            <span className="text-[10px] font-semibold text-sky-100">
              {card.type === 'Reaction Card' ? 'Set / React' : 'Action'}
            </span>
          </span>
        )}

        {isChar && (
          <>
            <span
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 leading-none ${
                copiedCard
                  ? 'border-emerald-500/45 bg-[#062018]/90'
                  : 'border-rose-500/35 bg-[#1a0a14]/85'
              }`}
            >
              <span
                className={`text-[8px] font-bold uppercase tracking-wider ${
                  copiedCard ? 'text-emerald-400/85' : 'text-rose-300/80'
                }`}
              >
                PWR
              </span>
              <span
                className={`font-mono text-[11px] font-extrabold tabular-nums ${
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
              </span>
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 leading-none ${
                copiedCard
                  ? 'border-emerald-500/45 bg-[#062018]/90'
                  : 'border-amber-500/35 bg-[#1b1208]/85'
              }`}
            >
              <span
                className={`text-[8px] font-bold uppercase tracking-wider ${
                  copiedCard ? 'text-emerald-400/85' : 'text-amber-300/80'
                }`}
              >
                DEF
              </span>
              <span
                className={`font-mono text-[11px] font-extrabold tabular-nums ${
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
              </span>
            </span>
          </>
        )}
      </div>
    </div>
  );

  const abilitiesAndFlavor = (
    <div className="space-y-1">
      <div className="space-y-1 rounded-md border border-[#14394f] bg-[#041520]/90 px-2 py-1 text-[10.5px] leading-[1.3] text-sky-50/95">
        {copiedCard && (
          <div className="space-y-0.5 rounded border border-emerald-500/35 bg-[#062018]/70 px-1.5 py-1">
            <div className="text-[9px] font-bold uppercase tracking-wider text-emerald-400">
              Copied from {copiedCard.name}
              {isSilenced ? ' (Negated)' : ''}
            </div>
            {copiedCard.abilities.length > 0 ? (
              <div className="space-y-0.5 text-emerald-300">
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
              <p className="italic text-emerald-300/75">No copied abilities.</p>
            )}
          </div>
        )}

        {card.abilities.length > 0 ? (
          <div className="space-y-0.5">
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
          <p className="italic text-sky-200/50">No abilities.</p>
        )}
      </div>

      {card.flavorText && (
        <p className="px-0.5 text-[9.5px] italic leading-tight text-sky-200/65">
          “{card.flavorText}”
        </p>
      )}
    </div>
  );

  return (
    <motion.div
      key={`${placement}_${card.id}`}
      initial={{ opacity: 0, y: placement === 'top' ? -6 : 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.09, ease: 'easeOut' }}
      role="status"
      aria-live="polite"
      aria-label={`${card.name} card details`}
      className={`pointer-events-none fixed inset-x-2 z-[60] mx-auto max-h-[42dvh] w-auto max-w-[680px] overflow-hidden rounded-xl border border-[#2a688a] bg-[#061c2a]/97 p-2 shadow-[0_12px_36px_rgba(0,0,0,0.88)] backdrop-blur-md ${positionClass}`}
    >
      {/* Portrait: compact top header strip + full-width abilities below */}
      <div className="flex flex-col gap-1.5 sm:hidden">
        <div className="flex items-start gap-2">
          <div className="w-[46px] shrink-0 overflow-hidden rounded-md ring-1 ring-white/15">
            <CardVisual card={card} size="xs" cosmetics={cosmetics} />
          </div>
          {metaBlock}
        </div>
        {abilitiesAndFlavor}
      </div>

      {/* Landscape / Wider screens: full horizontal side-by-side strip */}
      <div className="hidden items-start gap-2.5 sm:flex">
        <div className="w-[64px] shrink-0 overflow-hidden rounded-md ring-1 ring-white/15">
          <CardVisual card={card} size="sm" cosmetics={cosmetics} />
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          {metaBlock}
          {abilitiesAndFlavor}
        </div>
      </div>
    </motion.div>
  );
};
