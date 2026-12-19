import React, { useEffect, useRef, useState } from 'react';
import {
  Brain,
  Dumbbell,
  Eye,
  Footprints,
  Medal,
  Rabbit,
  Shield,
} from 'lucide-react';
import {
  CARD_BACK_IMAGE_URL,
  CLASS_ICON_IMAGE_MAP,
  getCardImageUrl,
} from '@/src/data/cardImages';
import { useAltArt } from '@/src/context/AltArtContext';
import { getCardCostDisplay, isCharacterCard } from '@/src/data/cardCatalog';
import { CardDefinition, CardType, CharacterClass } from '@/src/engine/types';
import {
  CardFoilPalette,
  extractFoilPaletteFromImg,
  getCachedFoilPalette,
  loadFoilPalette,
} from '@/src/utils/foilColorExtractor';
import type { CardCosmeticsSnapshot, FoilType } from '@/src/utils/preferencesStorage';

export function ClassIcon({
  characterClass,
  className = 'w-4 h-4',
}: {
  characterClass?: CharacterClass;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!characterClass) return null;

  const imgSrc = CLASS_ICON_IMAGE_MAP[characterClass];
  if (imgSrc && !failed) {
    return (
      <img
        src={imgSrc}
        alt=""
        aria-hidden="true"
        onError={() => setFailed(true)}
        className={`inline-block shrink-0 rounded-full object-contain ${className}`}
      />
    );
  }

  switch (characterClass) {
    case 'Strong':
      return <Dumbbell className={className} aria-hidden="true" />;
    case 'Smart':
      return <Brain className={className} aria-hidden="true" />;
    case 'Tough':
      return <Shield className={className} aria-hidden="true" />;
    case 'Brave':
      return <Medal className={className} aria-hidden="true" />;
    case 'Fast':
      return <Footprints className={className} aria-hidden="true" />;
    case 'Cunning':
      return <Eye className={className} aria-hidden="true" />;
    case 'Cowardly':
      return <Rabbit className={className} aria-hidden="true" />;
    default:
      return null;
  }
}

export { CARD_BACK_IMAGE_URL, getCardImageUrl };

interface CardVisualProps {
  card: CardDefinition;
  faceDown?: boolean;
  tapped?: boolean;
  rotated180?: boolean;
  dimmed?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'zoom';
  artVariant?: 'auto' | 'standard' | 'alt';
  foilVariant?: 'auto' | 'none' | FoilType;
  cosmetics?: CardCosmeticsSnapshot | null;
  className?: string;
}

function getFallbackFrameColors(type: CardType): {
  frameBg: string;
  frameBorder: string;
  typeLabel: string;
} {
  switch (type) {
    case 'Action Card':
      return {
        frameBg: 'from-[#f4c79b] via-[#ecc39c] to-[#dfa978]',
        frameBorder: 'border-[#042436]',
        typeLabel: 'Action',
      };
    case 'Reaction Card':
      return {
        frameBg: 'from-[#f6a6c7] via-[#ef8cb6] to-[#e673a4]',
        frameBorder: 'border-[#042436]',
        typeLabel: 'Reaction',
      };
    case 'Character Form':
      return {
        frameBg: 'from-[#a9d6e8] via-[#8fc5dc] to-[#74b3ce]',
        frameBorder: 'border-[#042436]',
        typeLabel: 'Character Form',
      };
    default:
      return {
        frameBg: 'from-[#d7eef7] via-[#c1e3f0] to-[#a7d4e6]',
        frameBorder: 'border-[#042436]',
        typeLabel: 'Core Character',
      };
  }
}

export const CardVisual: React.FC<CardVisualProps> = ({
  card,
  faceDown = false,
  tapped = false,
  rotated180 = false,
  dimmed = false,
  size = 'md',
  artVariant = 'auto',
  foilVariant = 'auto',
  cosmetics,
  className = '',
}) => {
  const { isAltArtEnabled, getCardFoil } = useAltArt();
  const useAlt =
    artVariant === 'alt'
      ? true
      : artVariant === 'standard'
        ? false
        : cosmetics !== undefined
          ? Boolean(cosmetics?.altArtCards[card.id])
          : isAltArtEnabled(card.id);
  const imageSrc = faceDown ? CARD_BACK_IMAGE_URL : getCardImageUrl(card.id, useAlt);
  const activeFoil: FoilType | null =
    faceDown || foilVariant === 'none'
      ? null
      : foilVariant === 'auto'
        ? cosmetics !== undefined
          ? cosmetics?.foilCards[card.id] ?? null
          : getCardFoil(card.id)
        : foilVariant;

  const [imageFailed, setImageFailed] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [foilPalette, setFoilPalette] = useState<CardFoilPalette | null>(() =>
    activeFoil && !faceDown ? getCachedFoilPalette(imageSrc) : null
  );

  useEffect(() => {
    setImageFailed(false);
  }, [imageSrc]);

  useEffect(() => {
    if (!activeFoil || faceDown) {
      setFoilPalette(null);
      return;
    }
    const cached = getCachedFoilPalette(imageSrc);
    if (cached) {
      setFoilPalette(cached);
      return;
    }
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      const fromEl = extractFoilPaletteFromImg(imageSrc, imgRef.current);
      if (fromEl) {
        setFoilPalette(fromEl);
        return;
      }
    }
    let cancelled = false;
    loadFoilPalette(imageSrc).then((palette) => {
      if (!cancelled) setFoilPalette(palette);
    });
    return () => {
      cancelled = true;
    };
  }, [activeFoil, faceDown, imageSrc]);

  const isCompact = size === 'xs' || size === 'sm';
  const isZoom = size === 'zoom';
  const isChar = isCharacterCard(card);
  const costDisplay = getCardCostDisplay(card);
  const frameColors = getFallbackFrameColors(card.type);

  const rotationClass = rotated180
    ? tapped
      ? 'rotate-[270deg] scale-[0.72]'
      : 'rotate-180'
    : tapped
      ? 'rotate-90 scale-[0.72]'
      : '';

  return (
    <div
      className={`relative isolate aspect-[5/7] w-full overflow-hidden rounded-lg select-none transition-transform duration-200 ease-out ${rotationClass} ${
        dimmed ? 'opacity-45 grayscale-[35%]' : ''
      } ${className}`}
    >
      {!imageFailed ? (
        <img
          ref={imgRef}
          src={imageSrc}
          alt={faceDown ? 'Core card back' : `${card.id} ${card.name}`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onLoad={(e) => {
            if (activeFoil && !faceDown) {
              const extracted = extractFoilPaletteFromImg(imageSrc, e.currentTarget);
              if (extracted) setFoilPalette(extracted);
            }
          }}
          onError={() => setImageFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : faceDown ? (
        <div className="flex h-full w-full flex-col items-center justify-center border-2 border-[#042436] bg-gradient-to-br from-[#062b40] via-[#041d2c] to-[#03131d] p-3 text-center">
          <div className="flex h-full w-full flex-col items-center justify-center rounded-lg border border-sky-400/30 p-2">
            <span className="font-sans text-base font-bold tracking-widest text-sky-200">
              CORE
            </span>
            <span className="mt-1 font-card text-[10px] tracking-wider text-sky-300/70">
              Card Back
            </span>
          </div>
        </div>
      ) : (
        <div
          className={`flex h-full w-full flex-col justify-between border-2 bg-gradient-to-b ${frameColors.frameBg} ${frameColors.frameBorder} ${
            isZoom ? 'p-3.5' : isCompact ? 'p-1.5' : 'p-2'
          }`}
        >
          {/* Top Navy Header Banner matching Core card layout */}
          <div>
            <div
              className={`rounded-t-md bg-[#042436] text-center text-white ${
                isZoom ? 'px-3 py-1.5' : isCompact ? 'px-1.5 py-0.5' : 'px-2 py-1'
              }`}
            >
              <h4
                className={`font-card font-bold tracking-wide uppercase leading-tight text-white ${
                  isZoom
                    ? 'text-base'
                    : isCompact
                      ? 'truncate text-[9px]'
                      : 'truncate text-[11px]'
                }`}
              >
                {card.name}
              </h4>
            </div>

            {/* Cost, Generates & Class Row */}
            <div className="mt-1.5 flex items-center justify-between gap-1">
              <div className="flex items-center gap-1 shrink-0">
                <span
                  title="Cost in Core Energy"
                  className={`inline-flex items-center justify-center rounded-full bg-[#0d5b82] font-card font-bold text-white shadow-sm tabular-nums ${
                    isZoom
                      ? 'h-8 min-w-8 px-2 text-base'
                      : isCompact
                        ? 'h-4 min-w-4 px-1 text-[10px]'
                        : 'h-6 min-w-6 px-1.5 text-xs'
                  }`}
                >
                  {costDisplay}
                </span>
                {card.generates !== undefined && (
                  <span
                    title="Core Energy generated per turn"
                    className={`inline-flex items-center justify-center rounded-full bg-[#094366] font-card font-bold text-sky-100 shadow-sm tabular-nums ${
                      isZoom
                        ? 'h-8 min-w-8 px-2 text-base'
                        : isCompact
                          ? 'h-4 min-w-4 px-1 text-[10px]'
                          : 'h-6 min-w-6 px-1.5 text-xs'
                    }`}
                  >
                    {card.generates}
                  </span>
                )}
              </div>

              {card.class && (
                <div
                  title={`Class: ${card.class}`}
                  className={`inline-flex items-center gap-1 rounded-full bg-slate-900 text-white shadow-sm ${
                    isZoom ? 'px-2.5 py-1 text-xs' : 'p-1 text-[10px]'
                  }`}
                >
                  <ClassIcon
                    characterClass={card.class}
                    className={isZoom ? 'h-4 w-4' : 'h-3 w-3'}
                  />
                  {isZoom && <span className="font-sans">{card.class}</span>}
                </div>
              )}
            </div>
          </div>

          {/* Center Parchment Text Box */}
          {!isCompact && (
            <div
              className={`my-1.5 flex flex-1 flex-col justify-between overflow-hidden rounded-xl border-2 border-[#042436] bg-[#f3f1ed] font-card text-[#1f2937] ${
                isZoom ? 'p-3 text-xs leading-relaxed' : 'p-1.5 text-[9.5px] leading-snug'
              }`}
            >
              <div>
                <div className="border-b border-slate-400/60 pb-0.5 text-center font-bold text-[#042436]">
                  {card.series}
                </div>
                <div className="mt-1">
                  {card.formOf && (
                    <div className="mb-0.5 font-semibold text-[#0d5b82]">
                      Form of {card.formOf}
                    </div>
                  )}
                  {card.abilities.length > 0 ? (
                    <div className={isZoom ? 'space-y-1.5' : 'space-y-0.5 line-clamp-5'}>
                      {card.abilities.map((ab, idx) => (
                        <p key={idx} className="whitespace-pre-line">
                          {ab.name ? (
                            <span className="font-bold italic">{ab.name}</span>
                          ) : null}
                          {ab.triggerLabel ? (
                            <span className="font-bold">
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
                    <p className="italic text-slate-500">No abilities.</p>
                  )}
                </div>
              </div>

              {isZoom && card.flavorText && (
                <p className="mt-2 border-t border-slate-400/60 pt-1.5 text-center text-[11px] italic text-slate-600">
                  {card.flavorText}
                </p>
              )}
            </div>
          )}

          {/* Footer Row: Card ID, Type Tag & Power/Defense */}
          <div className="flex items-end justify-between gap-1">
            <span
              className={`font-card font-bold text-[#042436] tabular-nums ${
                isZoom ? 'text-xs' : 'text-[9px]'
              }`}
            >
              {card.id}
            </span>

            {!isCompact && (
              <span
                className={`rounded bg-[#042436] px-2 py-0.5 font-card font-semibold text-white ${
                  isZoom ? 'text-[11px]' : 'text-[8px]'
                }`}
              >
                {frameColors.typeLabel}
              </span>
            )}

            {isChar ? (
              <div className="flex items-center gap-1">
                <span
                  title="Power"
                  className={`inline-flex items-center justify-center rounded-full bg-[#9f1239] font-card font-bold text-white shadow-sm tabular-nums ${
                    isZoom
                      ? 'h-7 min-w-7 px-2 text-sm'
                      : isCompact
                        ? 'h-4 min-w-4 px-1 text-[10px]'
                        : 'h-5 min-w-5 px-1.5 text-[11px]'
                  }`}
                >
                  {card.power ?? 0}
                </span>
                <span
                  title="Defense"
                  className={`inline-flex items-center justify-center rounded-full bg-[#b45309] font-card font-bold text-white shadow-sm tabular-nums ${
                    isZoom
                      ? 'h-7 min-w-7 px-2 text-sm'
                      : isCompact
                        ? 'h-4 min-w-4 px-1 text-[10px]'
                        : 'h-5 min-w-5 px-1.5 text-[11px]'
                  }`}
                >
                  {card.defense ?? 0}
                </span>
              </div>
            ) : (
              <span className="w-4" />
            )}
          </div>
        </div>
      )}
      {activeFoil && (
        <div
          aria-hidden="true"
          style={
            foilPalette
              ? ({
                  '--foil-c1': foilPalette.c1,
                  '--foil-c2': foilPalette.c2,
                  '--foil-c3': foilPalette.c3,
                } as React.CSSProperties)
              : undefined
          }
          className={`cf-foil-layer cf-foil-${activeFoil}`}
        />
      )}
    </div>
  );
};
