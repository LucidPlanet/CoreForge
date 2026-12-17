import { CardDefinition, CardId } from '@/src/engine/types';

export type CardAbilityCategory =
  | 'direct_core_damage'
  | 'character_damage'
  | 'removal'
  | 'bounce'
  | 'stat_buff'
  | 'stat_debuff'
  | 'ability_negation_control'
  | 'deck_search'
  | 'draw'
  | 'milling'
  | 'discard_recovery'
  | 'damage_prevention'
  | 'hand_disruption'
  | 'counters'
  | 'formify'
  | 'evasion_multi_attack';

export interface CardAbilityFilterMeta {
  id: CardAbilityCategory;
  label: string;
  description: string;
}

export const CARD_ABILITY_FILTERS: readonly CardAbilityFilterMeta[] = [
  {
    id: 'direct_core_damage',
    label: 'Direct Core Damage',
    description: 'Deals damage directly to opponent Core Health.',
  },
  {
    id: 'character_damage',
    label: 'Character Damage',
    description: 'Deals direct effect damage to characters.',
  },
  {
    id: 'removal',
    label: 'Removal',
    description: 'Defeats, exiles, traps, or bounces opponent characters.',
  },
  {
    id: 'bounce',
    label: 'Bounce (Return to Hand)',
    description: 'Returns characters from the board to hand.',
  },
  {
    id: 'stat_buff',
    label: 'Stat Buff',
    description: 'Increases Power and/or Defense.',
  },
  {
    id: 'stat_debuff',
    label: 'Stat Debuff',
    description: 'Reduces opponent character Power or Defense.',
  },
  {
    id: 'ability_negation_control',
    label: 'Ability Negation & Freeze',
    description: 'Negates abilities, freezes attackers, or swaps control.',
  },
  {
    id: 'deck_search',
    label: 'Deck Search',
    description: 'Searches your deck for specific cards.',
  },
  {
    id: 'draw',
    label: 'Draw & Top-Deck',
    description: 'Draws cards or inspects the top card of your deck.',
  },
  {
    id: 'milling',
    label: 'Milling',
    description: 'Sends cards from the top of a deck to the discard pile.',
  },
  {
    id: 'discard_recovery',
    label: 'Discard / Resurrect',
    description: 'Resurrects, replays, recovers, or activates from the discard pile.',
  },
  {
    id: 'damage_prevention',
    label: 'Damage Prevention & Survival',
    description: 'Prevents damage, redirects hits, or stops defeat.',
  },
  {
    id: 'hand_disruption',
    label: 'Hand Disruption',
    description: 'Inspects, discards, or locks cards in the opponent’s hand.',
  },
  {
    id: 'counters',
    label: 'Counters',
    description: 'Counters or undoes opponent actions and reactions.',
  },
  {
    id: 'formify',
    label: 'Formify',
    description: 'Plays or brings out Character Form cards onto Core Characters.',
  },
  {
    id: 'evasion_multi_attack',
    label: 'Unblockable & Multi-Attack',
    description: 'Grants unblockable attacks, untaps, or enables extra attacks.',
  },
];

const CARD_ABILITY_MAP: Readonly<Record<CardId, readonly CardAbilityCategory[]>> = {
  // Core
  '001': ['formify'],
  '002': ['discard_recovery'],
  '003': ['evasion_multi_attack'],
  '004': ['formify', 'discard_recovery'],
  '005': ['discard_recovery'],
  '006': ['ability_negation_control'],
  '007': ['damage_prevention', 'bounce'],
  '008': ['evasion_multi_attack'],
  '009': ['draw'],
  '010': ['direct_core_damage'],
  '011': ['deck_search'],
  '012': ['damage_prevention'],
  '013': ['stat_buff'],

  // Life is Strange
  '014': ['draw', 'milling'],
  '015': ['hand_disruption'],
  '016': ['deck_search'],
  '017': ['discard_recovery'],
  '018': ['discard_recovery', 'deck_search'],
  '019': ['stat_buff'],
  '020': ['counters'],
  '021': ['discard_recovery', 'removal'],

  // Death Note
  '022': ['bounce'],
  '023': ['damage_prevention'],
  '024': ['damage_prevention'],
  '025': ['hand_disruption'],
  '026': ['removal'],
  '027': ['removal', 'bounce'],
  '028': ['removal'],

  // RWBY
  '029': ['character_damage'],
  '030': ['stat_buff'],
  '031': ['milling'],
  '032': ['damage_prevention'],
  '033': ['deck_search'],
  '034': ['stat_debuff', 'removal'],
  '035': ['damage_prevention'],
  '036': ['stat_buff'],
  '037': ['character_damage'],
  '038': ['deck_search'],

  // Jujutsu Kaisen
  '039': ['direct_core_damage'],
  '040': ['ability_negation_control', 'removal'],
  '041': ['ability_negation_control'],
  '042': [],
  '043': ['discard_recovery'],
  '044': ['character_damage', 'evasion_multi_attack'],
  '045': ['formify', 'deck_search'],
  '046': ['character_damage'],
  '047': ['removal'],

  // Attack on Titan
  '048': ['discard_recovery', 'damage_prevention'],
  '049': ['stat_buff'],
  '050': ['stat_buff'],
  '051': [],
  '052': ['stat_buff'],
  '053': ['evasion_multi_attack'],
  '054': ['damage_prevention'],
  '055': ['discard_recovery'],

  // SIKTC
  '056': ['character_damage'],
  '057': ['character_damage'],
  '058': ['damage_prevention'],
  '059': ['character_damage'],
  '060': ['damage_prevention', 'evasion_multi_attack'],
  '061': ['ability_negation_control'],

  // Marvel
  '062': ['deck_search'],
  '063': ['stat_buff'],
  '064': ['damage_prevention'],
  '065': [],
  '066': ['deck_search'],
  '067': [],
  '068': ['evasion_multi_attack'],
  '069': ['damage_prevention'],
  '070': ['formify', 'deck_search'],
  '071': ['deck_search'],
  '072': ['stat_buff'],
  '073': ['counters'],

  // Undertale
  '074': ['discard_recovery', 'damage_prevention'],
  '075': ['stat_buff'],
  '076': ['deck_search'],
  '077': ['character_damage'],
  '078': ['character_damage'],
  '079': ['character_damage'],
  '080': ['removal'],

  // Devil May Cry
  '081': ['stat_buff', 'evasion_multi_attack'],
  '082': ['stat_buff'],
  '083': ['bounce', 'damage_prevention', 'character_damage'],
  '084': ['discard_recovery', 'damage_prevention'],
  '085': ['damage_prevention'],
  '086': ['removal'],
  '087': ['formify', 'deck_search'],
  '088': ['stat_buff', 'damage_prevention'],
};

export function getCardAbilityCategories(card: CardDefinition): readonly CardAbilityCategory[] {
  return CARD_ABILITY_MAP[card.id] ?? [];
}

export function cardMatchesAbilityFilter(
  card: CardDefinition,
  category: CardAbilityCategory | 'ALL'
): boolean {
  if (category === 'ALL') return true;
  return getCardAbilityCategories(card).includes(category);
}

export function countCardsByAbility(
  cards: readonly CardDefinition[]
): Record<CardAbilityCategory, number> {
  const counts: Record<CardAbilityCategory, number> = {
    direct_core_damage: 0,
    character_damage: 0,
    removal: 0,
    bounce: 0,
    stat_buff: 0,
    stat_debuff: 0,
    ability_negation_control: 0,
    deck_search: 0,
    draw: 0,
    milling: 0,
    discard_recovery: 0,
    damage_prevention: 0,
    hand_disruption: 0,
    counters: 0,
    formify: 0,
    evasion_multi_attack: 0,
  };

  for (const card of cards) {
    for (const category of getCardAbilityCategories(card)) {
      counts[category] += 1;
    }
  }

  return counts;
}
