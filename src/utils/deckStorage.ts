import { Deck, DeckFolder } from '@/src/engine/types';

const STORAGE_KEY = 'core_forge_saved_decks_v1';
const FOLDERS_STORAGE_KEY = 'core_forge_deck_folders_v1';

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

export function loadDeckFolders(): DeckFolder[] {
  try {
    const raw = window.localStorage.getItem(FOLDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DeckFolder =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.id === 'string' &&
        typeof item.name === 'string'
    );
  } catch {
    return [];
  }
}

export function persistDeckFolders(folders: DeckFolder[]): void {
  try {
    window.localStorage.setItem(FOLDERS_STORAGE_KEY, JSON.stringify(folders));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function createDeckFolder(name: string): DeckFolder {
  return {
    id: `folder_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim() || 'New Folder',
    createdAt: new Date().toISOString(),
  };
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
