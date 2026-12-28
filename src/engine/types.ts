import type { CustomMatchRules } from '@/src/engine/customRules';

export type CardId = string;

export type CardType =
  | 'Core Character'
  | 'Character Form'
  | 'Action Card'
  | 'Reaction Card'
  | 'Energy'
  | 'Health';

export type CharacterClass =
  | 'Strong'
  | 'Smart'
  | 'Tough'
  | 'Brave'
  | 'Fast'
  | 'Cunning'
  | 'Cowardly';

export type SeriesName =
  | 'Core'
  | 'Life is Strange'
  | 'Death Note'
  | 'RWBY'
  | 'Jujutsu Kaisen'
  | 'Attack on Titan'
  | 'SIKTC'
  | 'Marvel'
  | 'Undertale'
  | 'Devil May Cry';

export type EffectTrigger =
  | 'ON_PLAY'
  | 'TAP'
  | 'SNAP'
  | 'UNTAP'
  | 'PASSIVE'
  | 'ON_ATTACK'
  | 'ON_ATTACKED'
  | 'ON_DEFEAT'
  | 'WOULD_BE_DEFEATED'
  | 'WOULD_TAKE_DAMAGE'
  | 'ON_BATTLE_DEFEAT_OPPONENT'
  | 'WHILE_FALLEN'
  | 'REACTION';

export type EffectActionType =
  | 'FORMIFY'
  | 'RESURRECT'
  | 'UNTAP'
  | 'RETURN_TO_HAND'
  | 'TAP_AND_FREEZE'
  | 'PREVENT_DEFEAT'
  | 'PREVENT_DAMAGE'
  | 'REDIRECT_DAMAGE'
  | 'SACRIFICE_FOR_ALLY'
  | 'UNBLOCKABLE'
  | 'DRAW'
  | 'DEAL_CORE_DAMAGE'
  | 'DEAL_CHARACTER_DAMAGE'
  | 'DEAL_DIVIDED_DAMAGE'
  | 'SEARCH_DECK'
  | 'ALLOW_EXHAUSTED_BLOCK'
  | 'MODIFY_STATS'
  | 'LOOK_TOP_DECK'
  | 'HAND_INSPECT_DISCARD'
  | 'REPLAY_DISCARDED_ACTION'
  | 'COUNTER_OR_UNDO'
  | 'DEFEAT_CHARACTER'
  | 'DEFEAT_ALL_MATCHING'
  | 'LOCK_HAND_CARD'
  | 'MILL_OPPONENT'
  | 'SHUFFLE_AND_SEARCH'
  | 'SWAP_CONTROL'
  | 'REMOVE_ABILITIES'
  | 'COPY_FALLEN_CHARACTER'
  | 'REMOVE_FROM_PLAY_TEMP'
  | 'GAIN_CORE_ENERGY'
  | 'GAIN_CORE_HEALTH'
  | 'LOSE_CORE_HEALTH'
  | 'ATTACK_TWICE'
  | 'DAMAGE_BY_DEFENSE'
  | 'PLAY_ACTION_ANY_TIME'
  | 'COST_REDUCTION'
  | 'COIN_FLIP'
  | 'TRAP_NEXT_ATTACK'
  | 'PERMANENT_BATTLE_ONLY_DAMAGE'
  | 'CHOOSE_ONE'
  | 'CUSTOM';

export interface EffectSpec {
  id: string;
  name?: string;
  trigger: EffectTrigger;
  action: EffectActionType;
  target?: string;
  condition?: string;
  value?: number | string;
  duration?: 'THIS_TURN' | 'UNTIL_NEXT_TURN' | 'UNTIL_SOURCE_DEFEATED' | 'PERMANENT' | 'INSTANT';
  frequency?: 'ONCE_PER_TURN' | 'ONCE_PER_GAME' | 'ONCE_WHILE_IN_PLAY' | 'UNLIMITED';
  branches?: EffectSpec[];
  notes?: string;
}

export interface AbilityText {
  name?: string;
  triggerLabel?: string;
  text: string;
}

export interface CardDefinition {
  id: CardId;
  name: string;
  type: CardType;
  series: SeriesName;
  class?: CharacterClass;
  cost: number | null;
  costExpression?: string;
  generates?: number;
  power?: number;
  defense?: number;
  formOf?: string;
  abilities: AbilityText[];
  effects: EffectSpec[];
  flavorText?: string;
  deckBuildable: boolean;
}

export interface DeckEntry {
  cardId: CardId;
  quantity: number;
}

export interface DeckFolder {
  id: string;
  name: string;
  createdAt: string;
}

export interface Deck {
  id: string;
  name: string;
  leaderId: CardId | null;
  entries: DeckEntry[];
  updatedAt: string;
  folderId?: string | null;
}

export interface DeckValidationIssue {
  code:
    | 'NO_LEADER'
    | 'INVALID_LEADER'
    | 'LEADER_NOT_IN_DECK'
    | 'NON_BUILDABLE_CARD'
    | 'UNKNOWN_CARD'
    | 'DECK_SIZE'
    | 'MAX_COPIES'
    | 'ILLEGAL_CHARACTER'
    | 'OFF_SERIES_LIMIT';
  message: string;
  cardId?: CardId;
}

export interface DeckValidationResult {
  isValid: boolean;
  totalCards: number;
  characterCount: number;
  actionCount: number;
  reactionCount: number;
  offSeriesActionReactionCount: number;
  maxOffSeriesActionReaction: number;
  issues: DeckValidationIssue[];
  illegalCardIds: CardId[];
}

export type PlayerId = 'player1' | 'player2';

export type TurnPhase =
  | 'SETUP'
  | 'DRAW'
  | 'MAIN'
  | 'COMBAT_DECLARE_ATTACKERS'
  | 'COMBAT_DECLARE_BLOCKERS'
  | 'COMBAT_DAMAGE'
  | 'END';

export interface BoardCharacter {
  instanceId: string;
  slotIndex?: number;
  cardId: CardId;
  baseCoreCardId?: CardId;
  ownerId: PlayerId;
  controllerId: PlayerId;
  tapped: boolean;
  exhausted: boolean;
  attacksMadeThisTurn: number;
  freezeUntapCount: number;
  currentDamage: number;
  tempPowerMod: number;
  tempDefenseMod: number;
  permanentPowerMod: number;
  permanentDefenseMod?: number;
  nextTurnPowerMod?: number;
  nextTurnDefenseMod?: number;
  nextTurnBuffOwnerId?: PlayerId;
  unblockableThisTurn: boolean;
  unblockableUntilNextTurnOwnerId?: PlayerId;
  untargetableUntilNextTurnOwnerId?: PlayerId;
  abilitiesNegatedByInstanceId?: string | null;
  abilitiesNegatedUntilEndOfTurn?: boolean;
  abilitiesNegatedUntilTurnNumber?: number;
  abilitiesNegatedForOwnerId?: PlayerId;
  battleOnlyDamage: boolean;
  blinkDirectDamageActive?: boolean;
  preventAllDamageThisTurn?: boolean;
  canBlockTappedOrExhaustedThisTurn?: boolean;
  trappedByFalseMercy?: boolean;
  copiedFromCardId?: CardId | null;
  copiedPower?: number;
  copiedDefense?: number;
  copiedGenerations?: number;
  usedOnceWhileInPlayAbilities: string[];
  usedOncePerTurnAbilities: string[];
  defeatAtEndOfTurn?: boolean;
  enchainRevertAtEndOfTurn?: boolean;
}

export interface SetCard {
  instanceId: string;
  slotIndex?: number;
  cardId: CardId;
  ownerId: PlayerId;
  turnSet: number;
}

export interface TempRemovedCharacter {
  character: BoardCharacter;
  returnAtStartOfPlayerTurn: PlayerId;
  minTurnNumber: number;
}

export interface PlayerState {
  id: PlayerId;
  name: string;
  leaderId: CardId;
  coreHealth: number;
  coreEnergy: number;
  deck: CardId[];
  hand: CardId[];
  board: BoardCharacter[];
  setRow: SetCard[];
  discardPile: CardId[];
  removedFromPlay: CardId[];
  tempRemovedCharacters: TempRemovedCharacter[];
  usedOncePerGameAbilities: string[];
  usedKyrieOnTurnNumber?: number;
  lockedHandCardIds: CardId[];
  braveDefeatedLastTurn: boolean;
  braveDefeatedThisTurn: boolean;
  pendingUndyneSearchCount: number;
}

export interface PendingStackItem {
  id: string;
  sourcePlayerId: PlayerId;
  kind:
    | 'PLAY_CHARACTER'
    | 'PLAY_ACTION'
    | 'PLAY_REACTION'
    | 'ACTIVATE_ABILITY'
    | 'DECLARE_ATTACK'
    | 'COMBAT_DAMAGE_STEP';
  cardId?: CardId;
  setInstanceId?: string;
  sourceInstanceId?: string;
  abilityId?: string;
  targetIds?: string[];
  chosenCost?: number;
  branchIndex?: number;
  resolved: boolean;
  countered?: boolean;
}

export interface ResponseWindow {
  id: string;
  openedByAction: PendingStackItem;
  stack: PendingStackItem[];
  priorityPlayerId: PlayerId;
  consecutivePasses: number;
}

export type PendingInteractionKind =
  | 'LOOK_TOP_DECK_KEEP_OR_DISCARD'
  | 'REVEAL_CARD_CONFIRM'
  | 'DISCARD_HAND_CARD_THEN_SEARCH'
  | 'SEARCH_DECK'
  | 'CHOOSE_OPPONENT_HAND_LOCK'
  | 'DIVIDE_DAMAGE'
  | 'COIN_FLIP_TARGET'
  | 'CHOOSE_DISCARD_ACTION_REPLAY'
  | 'CHOOSE_ACTION_FROM_DISCARD'
  | 'CHOOSE_SACRIFICE_FOR_APOCALYPSE'
  | 'PREVENT_DEFEAT_CHOICE'
  | 'PREVENT_DAMAGE_CHOICE';

export interface BattleDefeatTriggerEntry {
  controllerId: PlayerId;
  instanceId?: string;
  had039?: boolean;
  had052?: boolean;
  had059?: boolean;
}

export interface PendingDefeatEntry {
  instanceId: string;
  reason?: string;
  removeFromPlayInsteadOfDiscard?: boolean;
  battleTriggerEntries?: BattleDefeatTriggerEntry[];
}

export interface PendingInteraction {
  id: string;
  kind: PendingInteractionKind;
  playerId: PlayerId;
  sourceCardId?: CardId;
  sourceInstanceId?: string;
  title: string;
  description: string;
  candidateIds?: string[];
  minSelect?: number;
  maxSelect?: number;
  totalAmount?: number;
  coinResult?: 'HEADS' | 'TAILS';
  searchFilter?: string;
  targetInstanceId?: string;
  pendingDamageAmount?: number;
  pendingDamageIsBattle?: boolean;
  pendingDamageSourceInstanceId?: string;
  preventionKind?: 'DAN_SDT' | 'KYRIE' | 'TOMMY' | 'SLEIGHT_OF_HAND';
  resumeStep?: 'COMBAT_DAMAGE' | 'DIRECT_DAMAGE' | 'DECLARE_ATTACK_FINISH' | 'END_TURN_FINISH';
  defeatReason?: string;
  defeatRemoveFromPlay?: boolean;
  battleTriggerEntries?: BattleDefeatTriggerEntry[];
}

export interface PendingAttackEntry {
  attackerInstanceId: string;
  blockerInstanceIds: string[];
  wasBlocked?: boolean;
  damageToBlockerPrevented?: boolean;
  damageToAttackerPrevented?: boolean;
  damageResolved?: boolean;
  kyrieDeclinedInstanceIds?: string[];
}

export interface LastActionEvent {
  id: number;
  type:
    | 'PLAY_CARD'
    | 'ATTACK'
    | 'DAMAGE_CORE'
    | 'GAIN_ENERGY'
    | 'GAIN_HEALTH'
    | 'DEFEAT'
    | 'COIN_FLIP'
    | 'COUNTER'
    | 'PHASE';
  playerId: PlayerId;
  cardId?: CardId;
  amount?: number;
  summary: string;
}

export interface TutorRevealEvent {
  id: number;
  playerId: PlayerId;
  cardIds: CardId[];
  sourceCardId?: CardId;
}

export interface GameState {
  turnNumber: number;
  activePlayerId: PlayerId;
  phase: TurnPhase;
  winnerId: PlayerId | null;
  turnTimerSeconds?: number | null;
  customRules?: CustomMatchRules;
  rngState: number;
  nextInstanceCounter: number;
  players: Record<PlayerId, PlayerState>;
  pendingAttack: PendingAttackEntry[];
  activeResolvingCard?: { playerId: PlayerId; cardId: CardId; slotIndex?: number } | null;
  lastUndoablePlay?: {
    playerId: PlayerId;
    kind: 'PLAY_CHARACTER';
    instanceId: string;
    cardId: CardId;
    turnNumber: number;
  } | null;
  responseWindow: ResponseWindow | null;
  pendingInteraction: PendingInteraction | null;
  pendingDefeatQueue?: PendingDefeatEntry[];
  lastEvent: LastActionEvent | null;
  lastTutorReveal?: TutorRevealEvent | null;
  log: string[];
}

export type GameAction =
  | { type: 'ADVANCE_PHASE'; playerId: PlayerId }
  | { type: 'TIMEOUT_TURN'; playerId: PlayerId }
  | { type: 'SET_TURN_TIMER'; playerId: PlayerId; turnTimerSeconds: number | null }
  | { type: 'PLAY_CORE_CHARACTER'; playerId: PlayerId; cardId: CardId; slotIndex?: number }
  | {
      type: 'PLAY_ACTION_CARD';
      playerId: PlayerId;
      cardId: CardId;
      targetIds?: string[];
      chosenCost?: number;
      branchIndex?: number;
      slotIndex?: number;
      setInstanceId?: string;
    }
  | { type: 'SET_CARD'; playerId: PlayerId; cardId: CardId; slotIndex?: number }
  | {
      type: 'ACTIVATE_REACTION';
      playerId: PlayerId;
      instanceId: string;
      targetIds?: string[];
    }
  | {
      type: 'ACTIVATE_ABILITY';
      playerId: PlayerId;
      instanceId: string;
      abilityId: string;
      targetIds?: string[];
      branchIndex?: number;
    }
  | { type: 'DECLARE_ATTACKER'; playerId: PlayerId; attackerInstanceId: string }
  | { type: 'UNDECLARE_ATTACKER'; playerId: PlayerId; attackerInstanceId: string }
  | { type: 'CONFIRM_ATTACKERS'; playerId: PlayerId }
  | {
      type: 'DECLARE_BLOCKER';
      playerId: PlayerId;
      attackerInstanceId: string;
      blockerInstanceId: string | null;
    }
  | {
      type: 'UNDECLARE_BLOCKER';
      playerId: PlayerId;
      blockerInstanceId: string;
      attackerInstanceId?: string;
    }
  | { type: 'CONFIRM_BLOCKERS'; playerId: PlayerId }
  | { type: 'PASS_PRIORITY'; playerId: PlayerId }
  | {
      type: 'RESOLVE_INTERACTION';
      playerId: PlayerId;
      selectedIds?: string[];
      choiceIndex?: number;
      distribution?: Record<string, number>;
      accept?: boolean;
    }
  | { type: 'DISCARD_FOR_HAND_LIMIT'; playerId: PlayerId; cardIds: CardId[] }
  | { type: 'FORFEIT'; playerId: PlayerId; reason?: string };

