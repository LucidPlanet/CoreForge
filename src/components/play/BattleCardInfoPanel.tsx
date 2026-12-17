import React from 'react';
import { BookOpen, PanelLeftClose, PanelLeftOpen, Sparkles, ZoomIn } from 'lucide-react';
import { CardVisual, ClassIcon } from '@/src/components/CardVisual';
import { getCardById, getCardCostDisplay, isCharacterCard } from '@/src/data/cardCatalog';
import { HIDDEN_CARD_ID } from '@/src/engine/sanitize';
import { CardId } from '@/src/engine/types';

interface BattleCardInfoPanelProps {
  cardId: CardId | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onZoomCard: (cardId: CardId) => void;
}

export const BattleCardInfoPanel: React.FC<BattleCardInfoPanelProps> = ({
  cardId,
  collapsed,
  onToggleCollapse,
  onZoomCard,
}) => {
  const safeCardId = cardId && cardId !== HIDDEN_CARD_ID ? cardId : null;
  const card = safeCardId ? getCardById(safeCardId) : undefined;
  const isChar = card ? isCharacterCard(card) : false;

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
      className="flex h-full w-[248px] shrink-0 flex-col overflow-hidden rounded-2xl border border-[#1a435c] bg-[#061c2a]/95 shadow-2xl backdrop-blur-md lg:w-[268px] xl:w-[288px] max-md:absolute max-md:inset-y-1.5 max-md:left-2.5 max-md:z-30 max-md:shadow-[0_20px_50px_rgba(0,0,0,0.85)]"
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
          <p className="mt-3 text-xs font-semibold text-sky-100/85">No card selected yet</p>
          <p className="mt-1 text-[11px] leading-relaxed text-sky-200/60">
            Hover over any visible card or play a card to inspect its artwork, stats, and abilities here.
          </p>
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
              <CardVisual card={card} size="md" />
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

            {card.generates !== undefined ? (
              <div className="rounded-md border border-[#14394f] bg-[#041520]/85 px-1.5 py-1">
                <div className="text-[8px] font-bold uppercase tracking-wider text-sky-300/65">
                  Gen
                </div>
                <div className="font-mono text-xs font-extrabold text-sky-300 tabular-nums leading-tight">
                  +{card.generates}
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
                <div className="rounded-md border border-rose-500/30 bg-[#1a0a14]/75 px-1.5 py-1">
                  <div className="text-[8px] font-bold uppercase tracking-wider text-rose-300/80">
                    PWR
                  </div>
                  <div className="font-mono text-xs font-extrabold text-rose-200 tabular-nums leading-tight">
                    {card.power ?? 0}
                  </div>
                </div>
                <div className="rounded-md border border-amber-500/30 bg-[#1b1208]/75 px-1.5 py-1">
                  <div className="text-[8px] font-bold uppercase tracking-wider text-amber-300/80">
                    DEF
                  </div>
                  <div className="font-mono text-xs font-extrabold text-amber-200 tabular-nums leading-tight">
                    {card.defense ?? 0}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Abilities Box (auto-fits; only scrolls internally on extreme zoom if needed) */}
          <div className="shrink-0 max-h-[42%] overflow-y-auto cf-scroll rounded-lg border border-[#14394f] bg-[#041520]/85 p-2">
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
