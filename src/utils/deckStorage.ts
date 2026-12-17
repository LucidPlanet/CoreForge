import { Deck } from '@/src/engine/types';

const STORAGE_KEY = 'core_forge_saved_decks_v1';

export function loadSavedDecks(): Deck[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is Deck =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        Array.isArray(item.entries)
    );
  } catch {
    return [];
  }
}

export function persistSavedDecks(decks: Deck[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(decks));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function createEmptyDeck(name = 'Untitled Deck'): Deck {
  return {
    id: `deck_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    leaderId: null,
    entries: [],
    updatedAt: new Date().toISOString(),
  };
}
