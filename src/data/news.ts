export type NewsBodyBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'list'; heading?: string; items: string[] };

export interface NewsPost {
  id: string;
  date: string;
  title: string;
  author: string;
  /** Optional custom banner image URL (renders full-bleed inside a 16:9 frame). */
  image?: string;
  imageAlt?: string;
  /** Body content blocks shown when the post is opened. */
  body: NewsBodyBlock[];
}

export const NEWS_SEEN_STORAGE_KEY = 'core_forge_seen_news_ids_v1';
export const NEWS_READ_STORAGE_KEY = 'core_forge_read_news_ids_v1';

export function loadStoredNewsIds(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string');
  } catch {
    return [];
  }
}

export function saveStoredNewsIds(key: string, ids: string[]): void {
  try {
    const unique = Array.from(new Set(ids));
    window.localStorage.setItem(key, JSON.stringify(unique));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export const NEWS_POSTS: NewsPost[] = [
  {
    id: 'core-forge-0-1-3',
    date: 'Dec 23, 2026',
    title: 'Core Forge 0.1.3 update!',
    author: 'LucidPlanet',
    imageAlt: 'Core Forge 0.1.3 update banner',
    body: [
      {
        type: 'paragraph',
        text: "This update is big, woohoo! I hope everyone enjoys what's been added!",
      },
      {
        type: 'paragraph',
        text: '0.1.3 focuses on battles.',
      },
      {
        type: 'list',
        items: [
          'New SFX have been introduced: Many different actions were missing sound effects, which have now been added!',
          'New VFX have been introduced: When you win or lose a game, a new animation plays! Along with that, there are new visual effects for targeting, tap, and snap that should make gameplay more clear.',
          'New music: During battles, you can now groove to the new track! It will probably get repetitive, but there will be more to come!',
          'New battling animations: Character cards have new animations and now physically battle each other during combat!',
          'Other animation changes: The overall motion of cards moving from place to place has been improved.',
        ],
      },
      {
        type: 'paragraph',
        text: 'Have fun playing!',
      },
    ],
  },
  {
    id: 'core-forge-0-1-0',
    date: 'Dec 17, 2026',
    title: 'Core Forge 0.1.0 released!',
    author: 'LucidPlanet',
    imageAlt: 'Core Forge 0.1.0 release banner',
    body: [
      {
        type: 'paragraph',
        text: "Hi! It's so exciting to finally be able to share my card game with EVERYONE! Core is something I've been working on for a while, and originally only playable on Tabletop Simulator. Now, Core Forge is a 100% free way to play Core online in any browser! Yay! There are more features and expansions planned, but here's whats included in 0.1.0!",
      },
      {
        type: 'list',
        heading: 'Features:',
        items: [
          'Deckbuilder',
          'Deck Import/Export',
          'CPU play',
          'P2p online play',
          'Match Statistics',
          'Match Replays',
          'Full/Alt Artwork variants',
          'Foil Cards',
          'Playerdata Import/Export',
        ],
      },
      {
        type: 'paragraph',
        text: 'See you soon! Have fun playing!',
      },
    ],
  },
];
