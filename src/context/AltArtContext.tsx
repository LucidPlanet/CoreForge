import React, { createContext, useContext } from 'react';
import { CardId } from '@/src/engine/types';

interface AltArtContextValue {
  altArtCards: Record<CardId, boolean>;
  isAltArtEnabled: (cardId: CardId) => boolean;
  toggleAltArt: (cardId: CardId) => void;
  setAltArt: (cardId: CardId, enabled: boolean) => void;
}

const defaultContext: AltArtContextValue = {
  altArtCards: {},
  isAltArtEnabled: () => false,
  toggleAltArt: () => {},
  setAltArt: () => {},
};

const AltArtContext = createContext<AltArtContextValue>(defaultContext);

export const AltArtProvider: React.FC<{
  altArtCards: Record<CardId, boolean>;
  onChangeAltArtCards: (next: Record<CardId, boolean>) => void;
  children: React.ReactNode;
}> = ({ altArtCards, onChangeAltArtCards, children }) => {
  const isAltArtEnabled = (cardId: CardId) => Boolean(altArtCards[cardId]);

  const toggleAltArt = (cardId: CardId) => {
    onChangeAltArtCards({
      ...altArtCards,
      [cardId]: !altArtCards[cardId],
    });
  };

  const setAltArt = (cardId: CardId, enabled: boolean) => {
    onChangeAltArtCards({
      ...altArtCards,
      [cardId]: enabled,
    });
  };

  return (
    <AltArtContext.Provider
      value={{ altArtCards, isAltArtEnabled, toggleAltArt, setAltArt }}
    >
      {children}
    </AltArtContext.Provider>
  );
};

export function useAltArt(): AltArtContextValue {
  return useContext(AltArtContext);
}
