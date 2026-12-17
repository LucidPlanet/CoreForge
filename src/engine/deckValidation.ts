import { getCardById, isActionOrReactionCard, isCharacterCard } from '@/src/data/cardCatalog';
import {
  CardDefinition,
  CardId,
  Deck,
  DeckEntry,
  DeckValidationIssue,
  DeckValidationResult,
} from '@/src/engine/types';

export const REQUIRED_DECK_SIZE = 30;
export const MAX_CARD_COPIES = 2;
export const MAX_OFF_SERIES_ACTION_REACTION = 8;

export interface CardLegalityCheck {
  legal: boolean;
  isOffSeriesActionReaction: boolean;
  reason?: string;
}

export function checkCardLegalityForLeader(
  card: CardDefinition,
  leader: CardDefinition | null | undefined
): CardLegalityCheck {
  if (!card.deckBuildable) {
    return {
      legal: false,
      isOffSeriesActionReaction: false,
      reason: `${card.name} is a reference card and cannot be added to a deck.`,
    };
  }

  if (!leader) {
    return {
      legal: true,
      isOffSeriesActionReaction: false,
    };
  }

  if (isCharacterCard(card)) {
    const matchesSeries = card.series === leader.series;
    const matchesClass = card.class !== undefined && card.class === leader.class;
    if (matchesSeries || matchesClass) {
      return { legal: true, isOffSeriesActionReaction: false };
    }
    return {
      legal: false,
      isOffSeriesActionReaction: false,
      reason: `Characters must share ${leader.name}'s series (${leader.series}) or class (${leader.class ?? 'None'}).`,
    };
  }

  if (isActionOrReactionCard(card)) {
    const offSeries = card.series !== leader.series;
    return {
      legal: true,
      isOffSeriesActionReaction: offSeries,
    };
  }

  return {
    legal: false,
    isOffSeriesActionReaction: false,
    reason: 'Card type is not deck-buildable.',
  };
}

export function validateDeck(deck: Pick<Deck, 'leaderId' | 'entries'>): DeckValidationResult {
  const issues: DeckValidationIssue[] = [];
  const illegalCardIdSet = new Set<CardId>();

  const leader = deck.leaderId ? getCardById(deck.leaderId) ?? null : null;
  if (!deck.leaderId) {
    issues.push({
      code: 'NO_LEADER',
      message: 'Choose a Deck Leader before finalizing your deck.',
    });
  } else if (!leader || !isCharacterCard(leader) || !leader.deckBuildable) {
    issues.push({
      code: 'INVALID_LEADER',
      message: 'Deck Leader must be a valid Character card.',
      cardId: deck.leaderId,
    });
  }

  let totalCards = 0;
  let characterCount = 0;
  let actionCount = 0;
  let reactionCount = 0;
  let offSeriesActionReactionCount = 0;
  let leaderCopiesInDeck = 0;

  for (const entry of deck.entries) {
    if (entry.quantity <= 0) continue;

    const card = getCardById(entry.cardId);
    if (!card) {
      issues.push({
        code: 'UNKNOWN_CARD',
        message: `Unknown card ID "${entry.cardId}".`,
        cardId: entry.cardId,
      });
      illegalCardIdSet.add(entry.cardId);
      continue;
    }

    totalCards += entry.quantity;
    if (deck.leaderId && entry.cardId === deck.leaderId) {
      leaderCopiesInDeck += entry.quantity;
    }

    if (!card.deckBuildable) {
      issues.push({
        code: 'NON_BUILDABLE_CARD',
        message: `${card.name} (${card.id}) cannot be included in a deck.`,
        cardId: card.id,
      });
      illegalCardIdSet.add(card.id);
      continue;
    }

    if (entry.quantity > MAX_CARD_COPIES) {
      issues.push({
        code: 'MAX_COPIES',
        message: `${card.name} exceeds the max of ${MAX_CARD_COPIES} copies (${entry.quantity}).`,
        cardId: card.id,
      });
    }

    if (isCharacterCard(card)) {
      characterCount += entry.quantity;
    } else if (card.type === 'Action Card') {
      actionCount += entry.quantity;
    } else if (card.type === 'Reaction Card') {
      reactionCount += entry.quantity;
    }

    if (leader && isCharacterCard(leader)) {
      const legality = checkCardLegalityForLeader(card, leader);
      if (!legality.legal) {
        issues.push({
          code: 'ILLEGAL_CHARACTER',
          message: `${card.name} (${card.series} · ${card.class ?? '—'}) does not match leader's series (${leader.series}) or class (${leader.class ?? '—'}).`,
          cardId: card.id,
        });
        illegalCardIdSet.add(card.id);
      }
      if (legality.isOffSeriesActionReaction) {
        offSeriesActionReactionCount += entry.quantity;
      }
    }
  }

  if (leader && isCharacterCard(leader) && leader.deckBuildable && leaderCopiesInDeck < 1) {
    issues.push({
      code: 'LEADER_NOT_IN_DECK',
      message: `Deck Leader (${leader.name}) must have at least 1 copy in your deck.`,
      cardId: leader.id,
    });
  }

  if (totalCards !== REQUIRED_DECK_SIZE) {
    issues.push({
      code: 'DECK_SIZE',
      message:
        totalCards < REQUIRED_DECK_SIZE
          ? `Deck needs ${REQUIRED_DECK_SIZE - totalCards} more card${REQUIRED_DECK_SIZE - totalCards === 1 ? '' : 's'} (${totalCards}/${REQUIRED_DECK_SIZE}).`
          : `Deck has ${totalCards - REQUIRED_DECK_SIZE} too many card${totalCards - REQUIRED_DECK_SIZE === 1 ? '' : 's'} (${totalCards}/${REQUIRED_DECK_SIZE}).`,
    });
  }

  if (leader && offSeriesActionReactionCount > MAX_OFF_SERIES_ACTION_REACTION) {
    issues.push({
      code: 'OFF_SERIES_LIMIT',
      message: `Off-series Action/Reaction limit exceeded (${offSeriesActionReactionCount}/${MAX_OFF_SERIES_ACTION_REACTION}).`,
    });
  }

  return {
    isValid: issues.length === 0,
    totalCards,
    characterCount,
    actionCount,
    reactionCount,
    offSeriesActionReactionCount,
    maxOffSeriesActionReaction: MAX_OFF_SERIES_ACTION_REACTION,
    issues,
    illegalCardIds: Array.from(illegalCardIdSet),
  };
}

export function canAddCardToDeck(
  deck: Pick<Deck, 'leaderId' | 'entries'>,
  cardId: CardId
): { allowed: boolean; reason?: string } {
  const card = getCardById(cardId);
  if (!card) return { allowed: false, reason: 'Card not found.' };
  if (!card.deckBuildable) return { allowed: false, reason: 'Reference card cannot be added to a deck.' };

  const leader = deck.leaderId ? getCardById(deck.leaderId) ?? null : null;
  if (!leader) {
    return { allowed: false, reason: 'Select a Deck Leader first.' };
  }

  const existing = deck.entries.find((e) => e.cardId === cardId);
  const currentQty = existing?.quantity ?? 0;
  if (currentQty >= MAX_CARD_COPIES) {
    return { allowed: false, reason: `Maximum ${MAX_CARD_COPIES} copies per card reached.` };
  }

  const currentTotal = deck.entries.reduce((sum, e) => sum + e.quantity, 0);
  if (currentTotal >= REQUIRED_DECK_SIZE) {
    return { allowed: false, reason: `Deck already has ${REQUIRED_DECK_SIZE} cards.` };
  }

  const legality = checkCardLegalityForLeader(card, leader);
  if (!legality.legal) {
    return { allowed: false, reason: legality.reason };
  }

  if (legality.isOffSeriesActionReaction) {
    const validation = validateDeck(deck);
    if (validation.offSeriesActionReactionCount >= MAX_OFF_SERIES_ACTION_REACTION) {
      return {
        allowed: false,
        reason: `Off-series Action/Reaction cap (${MAX_OFF_SERIES_ACTION_REACTION}) reached.`,
      };
    }
  }

  return { allowed: true };
}

export function canRemoveCardFromDeck(
  deck: Pick<Deck, 'leaderId' | 'entries'>,
  cardId: CardId
): { allowed: boolean; reason?: string } {
  const existing = deck.entries.find((e) => e.cardId === cardId);
  const currentQty = existing?.quantity ?? 0;
  if (currentQty <= 0) {
    return { allowed: false };
  }
  if (deck.leaderId === cardId && currentQty <= 1) {
    return {
      allowed: false,
      reason: 'Your Deck Leader must stay in your deck (1–2 copies). Use Change Leader to switch.',
    };
  }
  return { allowed: true };
}

export function addCardToEntries(entries: DeckEntry[], cardId: CardId): DeckEntry[] {
  const existing = entries.find((e) => e.cardId === cardId);
  if (existing) {
    return entries.map((e) =>
      e.cardId === cardId ? { ...e, quantity: e.quantity + 1 } : e
    );
  }
  return [...entries, { cardId, quantity: 1 }];
}

export function removeCardFromEntries(entries: DeckEntry[], cardId: CardId): DeckEntry[] {
  return entries
    .map((e) => (e.cardId === cardId ? { ...e, quantity: e.quantity - 1 } : e))
    .filter((e) => e.quantity > 0);
}
