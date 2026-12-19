import React from 'react';
import { motion } from 'motion/react';
import { CardVisual, ClassIcon } from '@/src/components/CardVisual';
import { getCardCostDisplay, isCharacterCard } from '@/src/data/cardCatalog';
import { CardDefinition } from '@/src/engine/types';
import type { CardCosmeticsSnapshot } from '@/src/utils/preferencesStorage';

interface CardPeekBannerProps {
  card: CardDefinition | null;
  placement: 'top' | 'bottom';
  cosmetics?: CardCosmeticsSnapshot | null;
}

/**
 * Compact horizontal hold-to-peek card info box anchored to the opposite edge
 * of the screen from the card being held. Unmounts immediately on release.
 */
export const CardPeekBanner: React.FC<CardPeekBannerProps> = ({
  card,
  placement,
  cosmetics,
}) => {
  if (!card) return null;

  const isChar = isCharacterCard(card);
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

        {card.generates !== undefined ? (
          <span className="inline-flex items-center gap-1 rounded border border-[#1a435c] bg-[#041520]/90 px-1.5 py-0.5 leading-none">
            <span className="text-[8px] font-bold uppercase tracking-wider text-sky-300/70">
              Gen
            </span>
            <span className="font-mono text-[11px] font-extrabold text-sky-300 tabular-nums">
              +{card.generates}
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
            <span className="inline-flex items-center gap-1 rounded border border-rose-500/35 bg-[#1a0a14]/85 px-1.5 py-0.5 leading-none">
              <span className="text-[8px] font-bold uppercase tracking-wider text-rose-300/80">
                PWR
              </span>
              <span className="font-mono text-[11px] font-extrabold text-rose-200 tabular-nums">
                {card.power ?? 0}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-[#1b1208]/85 px-1.5 py-0.5 leading-none">
              <span className="text-[8px] font-bold uppercase tracking-wider text-amber-300/80">
                DEF
              </span>
              <span className="font-mono text-[11px] font-extrabold text-amber-200 tabular-nums">
                {card.defense ?? 0}
              </span>
            </span>
          </>
        )}
      </div>
    </div>
  );

  const abilitiesAndFlavor = (
    <div className="space-y-1">
      <div className="rounded-md border border-[#14394f] bg-[#041520]/90 px-2 py-1 text-[10.5px] leading-[1.3] text-sky-50/95">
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
