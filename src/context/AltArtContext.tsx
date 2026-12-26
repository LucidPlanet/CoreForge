import React, { createContext, useContext, useMemo } from 'react';
import { CardId } from '@/src/engine/types';
import {
  CardCosmeticsSnapshot,
  EMPTY_CARD_COSMETICS,
  FOIL_QUOTAS,
  FoilType,
  countFoilUsage,
  isFoilTierUnlocked,
  isFoilType,
} from '@/src/utils/preferencesStorage';

interface AltArtContextValue {
  altArtCards: Record<CardId, boolean>;
  isAltArtEnabled: (cardId: CardId) => boolean;
  toggleAltArt: (cardId: CardId) => void;
  setAltArt: (cardId: CardId, enabled: boolean) => void;
  foilCards: Record<CardId, FoilType>;
  totalWins: number;
  isFoilUnlocked: (foil: FoilType) => boolean;
  getCardFoil: (cardId: CardId) => FoilType | null;
  setCardFoil: (cardId: CardId, foil: FoilType | null) => void;
  clearAllFoils: () => void;
  foilUsageCounts: Record<FoilType, number>;
  remainingFoilCounts: Record<FoilType, number>;
  canApplyFoil: (cardId: CardId, foil: FoilType) => boolean;
  localCosmetics: CardCosmeticsSnapshot;
}

const DEFAULT_FOIL_USAGE: Record<FoilType, number> = {
  silver: 0,
  holographic: 0,
  prismatic: 0,
  radiant: 0,
};

const defaultContext: AltArtContextValue = {
  altArtCards: {},
  isAltArtEnabled: () => false,
  toggleAltArt: () => {},
  setAltArt: () => {},
  foilCards: {},
  totalWins: 0,
  isFoilUnlocked: () => false,
  getCardFoil: () => null,
  setCardFoil: () => {},
  clearAllFoils: () => {},
  foilUsageCounts: DEFAULT_FOIL_USAGE,
  remainingFoilCounts: { ...FOIL_QUOTAS },
  canApplyFoil: () => false,
  localCosmetics: EMPTY_CARD_COSMETICS,
};

const AltArtContext = createContext<AltArtContextValue>(defaultContext);

export const AltArtProvider: React.FC<{
  altArtCards: Record<CardId, boolean>;
  onChangeAltArtCards: (next: Record<CardId, boolean>) => void;
  foilCards?: Record<CardId, FoilType>;
  onChangeFoilCards?: (next: Record<CardId, FoilType>) => void;
  totalWins?: number;
  children: React.ReactNode;
}> = ({
  altArtCards,
  onChangeAltArtCards,
  foilCards = {},
  onChangeFoilCards,
  totalWins = 0,
  children,
}) => {
  const isAltArtEnabled = (cardId: CardId) => Boolean(altArtCards[cardId]);

  const toggleAltArt = (cardId: CardId) => {
    onChangeAltArtCards({
      ...altArtCards,
      [cardId]: !altArtCards[cardId],
    });
  };

  const setAltArt = (cardId: CardId, enabled: boolean) => {
    const next = { ...altArtCards };
    if (enabled) {
      next[cardId] = true;
    } else {
      delete next[cardId];
    }
    onChangeAltArtCards(next);
  };

  const isFoilUnlocked = (foil: FoilType) => isFoilTierUnlocked(foil, totalWins);

  const foilUsageCounts = useMemo(() => countFoilUsage(foilCards), [foilCards]);

  const remainingFoilCounts = useMemo<Record<FoilType, number>>(
    () => ({
      silver: Math.max(0, FOIL_QUOTAS.silver - foilUsageCounts.silver),
      holographic: Math.max(0, FOIL_QUOTAS.holographic - foilUsageCounts.holographic),
      prismatic: Math.max(0, FOIL_QUOTAS.prismatic - foilUsageCounts.prismatic),
      radiant: Math.max(0, FOIL_QUOTAS.radiant - foilUsageCounts.radiant),
    }),
    [foilUsageCounts]
  );

  const getCardFoil = (cardId: CardId): FoilType | null => {
    const raw = foilCards[cardId];
    if (!isFoilType(raw)) return null;
    return isFoilUnlocked(raw) ? raw : null;
  };

  const canApplyFoil = (cardId: CardId, foil: FoilType): boolean => {
    if (!isFoilUnlocked(foil)) return false;
    if (foilCards[cardId] === foil) return true;
    return foilUsageCounts[foil] < FOIL_QUOTAS[foil];
  };

  const setCardFoil = (cardId: CardId, foil: FoilType | null) => {
    if (!onChangeFoilCards) return;
    if (foil === null) {
      if (!(cardId in foilCards)) return;
      const next = { ...foilCards };
      delete next[cardId];
      onChangeFoilCards(next);
      return;
    }
    if (!canApplyFoil(cardId, foil)) return;
    onChangeFoilCards({
      ...foilCards,
      [cardId]: foil,
    });
  };

  const clearAllFoils = () => {
    if (!onChangeFoilCards) return;
    if (Object.keys(foilCards).length === 0) return;
    onChangeFoilCards({});
  };

  const localCosmetics = useMemo<CardCosmeticsSnapshot>(() => {
    const unlockedFoils: Record<CardId, FoilType> = {};
    for (const [cardId, foil] of Object.entries(foilCards)) {
      if (isFoilType(foil) && isFoilTierUnlocked(foil, totalWins)) {
        unlockedFoils[cardId] = foil;
      }
    }
    const cleanAltArt: Record<CardId, boolean> = {};
    for (const [cardId, enabled] of Object.entries(altArtCards)) {
      if (enabled) {
        cleanAltArt[cardId] = true;
      }
    }
    return {
      altArtCards: cleanAltArt,
      foilCards: unlockedFoils,
    };
  }, [altArtCards, foilCards, totalWins]);

  return (
    <AltArtContext.Provider
      value={{
        altArtCards,
        isAltArtEnabled,
        toggleAltArt,
        setAltArt,
        foilCards,
        totalWins,
        isFoilUnlocked,
        getCardFoil,
        setCardFoil,
        clearAllFoils,
        foilUsageCounts,
        remainingFoilCounts,
        canApplyFoil,
        localCosmetics,
      }}
    >
      {children}
    </AltArtContext.Provider>
  );
};

export function useAltArt(): AltArtContextValue {
  return useContext(AltArtContext);
}
