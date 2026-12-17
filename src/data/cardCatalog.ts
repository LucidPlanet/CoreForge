import rawCards from '@/src/data/cards.json';
import { CardDefinition, CardId, CardType, CharacterClass, SeriesName } from '@/src/engine/types';

export const ALL_CARDS: readonly CardDefinition[] = rawCards as CardDefinition[];

export const BUILDABLE_CARDS: readonly CardDefinition[] = ALL_CARDS.filter((c) => c.deckBuildable);

export const CARD_BY_ID: ReadonlyMap<CardId, CardDefinition> = new Map(
  ALL_CARDS.map((card) => [card.id, card])
);

export const ALL_SERIES: readonly SeriesName[] = [
  'Core',
  'Life is Strange',
  'Death Note',
  'RWBY',
  'Jujutsu Kaisen',
  'Attack on Titan',
  'SIKTC',
  'Marvel',
  'Undertale',
  'Devil May Cry',
];

export const ALL_CLASSES: readonly CharacterClass[] = [
  'Strong',
  'Smart',
  'Tough',
  'Brave',
  'Fast',
  'Cunning',
  'Cowardly',
];

export const BUILDABLE_CARD_TYPES: readonly CardType[] = [
  'Core Character',
  'Character Form',
  'Action Card',
  'Reaction Card',
];

export function isCharacterCard(card: CardDefinition): boolean {
  return card.type === 'Core Character' || card.type === 'Character Form';
}

export function isActionOrReactionCard(card: CardDefinition): boolean {
  return card.type === 'Action Card' || card.type === 'Reaction Card';
}

export function getCardById(id: CardId): CardDefinition | undefined {
  return CARD_BY_ID.get(id);
}

export function getCardCostDisplay(card: CardDefinition): string {
  if (card.costExpression) return card.costExpression;
  if (card.cost !== null) return String(card.cost);
  return '—';
}
