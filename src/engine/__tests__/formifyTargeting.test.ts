import { describe, expect, it } from 'vitest';
import { PRESET_DECKS } from '@/src/data/presetDecks';
import {
  getLegalFormifyFormsForBase,
  getValidFormifyBaseIds,
} from '@/src/engine/effects';
import { createGameState } from '@/src/engine/reducer';
import type { BoardCharacter, CardId, GameState } from '@/src/engine/types';

function makeChar(instanceId: string, cardId: CardId, slotIndex = 0): BoardCharacter {
  return {
    instanceId,
    slotIndex,
    cardId,
    ownerId: 'player1',
    controllerId: 'player1',
    tapped: false,
    exhausted: false,
    attacksMadeThisTurn: 0,
    freezeUntapCount: 0,
    currentDamage: 0,
    tempPowerMod: 0,
    tempDefenseMod: 0,
    permanentPowerMod: 0,
    unblockableThisTurn: false,
    battleOnlyDamage: false,
    usedOnceWhileInPlayAbilities: [],
    usedOncePerTurnAbilities: [],
  };
}

function makeBaseState(opts: {
  energy: number;
  board: BoardCharacter[];
  hand?: CardId[];
  deck?: CardId[];
  discardPile?: CardId[];
}): GameState {
  const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
    seed: 123,
    startingPlayerId: 'player1',
  });
  return {
    ...base,
    phase: 'MAIN',
    players: {
      ...base.players,
      player1: {
        ...base.players.player1,
        coreEnergy: opts.energy,
        board: opts.board,
        hand: opts.hand ?? [],
        deck: opts.deck ?? [],
        discardPile: opts.discardPile ?? [],
      },
    },
  };
}

describe('Formify direct board targeting helpers', () => {
  it('Formify (001): returns only matching Core Characters with an affordable form in hand', () => {
    const ruby = makeChar('ruby_1', '029', 0);
    const toji = makeChar('toji_1', '042', 1);
    const state = makeBaseState({
      energy: 4,
      board: [ruby, toji],
      hand: ['001', '034'],
    });

    expect(getValidFormifyBaseIds(state, 'player1', '001')).toEqual(['ruby_1']);
    expect(getLegalFormifyFormsForBase(state, 'player1', '001', 'ruby_1').map((c) => c.id)).toEqual([
      '034',
    ]);
    expect(getLegalFormifyFormsForBase(state, 'player1', '001', 'toji_1')).toEqual([]);

    const lowEnergy = makeBaseState({
      energy: 1,
      board: [ruby, toji],
      hand: ['001', '034'],
    });
    expect(getValidFormifyBaseIds(lowEnergy, 'player1', '001')).toEqual([]);
  });

  it('Hand-Me-Down (004): pulls from discard pile and enforces +2 Energy cost', () => {
    const ruby = makeChar('ruby_1', '029', 0);
    // 034 costs 4, so Hand-Me-Down requires 6 energy
    const tooPoor = makeBaseState({
      energy: 5,
      board: [ruby],
      hand: ['004'],
      discardPile: ['034'],
    });
    expect(getValidFormifyBaseIds(tooPoor, 'player1', '004')).toEqual([]);

    const enough = makeBaseState({
      energy: 6,
      board: [ruby],
      hand: ['004'],
      discardPile: ['034'],
    });
    expect(getValidFormifyBaseIds(enough, 'player1', '004')).toEqual(['ruby_1']);
    expect(getLegalFormifyFormsForBase(enough, 'player1', '004', 'ruby_1').map((c) => c.id)).toEqual([
      '034',
    ]);
  });

  it('A.P.P.S (070): targets Tony Stark (062) and deduplicates affordable Iron Man forms across hand/deck', () => {
    const tony = makeChar('tony_1', '062', 0);
    const other = makeChar('ruby_1', '029', 1);

    // Energy 3: only Mk. 22 (068, cost 3) is affordable — single match auto-resolves without picker
    const oneAffordable = makeBaseState({
      energy: 3,
      board: [tony, other],
      hand: ['070', '068'],
      deck: ['068', '069'],
    });
    expect(getValidFormifyBaseIds(oneAffordable, 'player1', '070')).toEqual(['tony_1']);
    expect(
      getLegalFormifyFormsForBase(oneAffordable, 'player1', '070', 'tony_1').map((c) => c.id)
    ).toEqual(['068']);

    // Energy 5: both Mk. 22 (068) and Mk. 38 (069) are affordable — deduplicated
    const bothAffordable = makeBaseState({
      energy: 5,
      board: [tony, other],
      hand: ['070', '068'],
      deck: ['068', '069'],
    });
    expect(
      getLegalFormifyFormsForBase(bothAffordable, 'player1', '070', 'tony_1').map((c) => c.id)
    ).toEqual(['068', '069']);
  });

  it('Trigger (087): targets Dante or Vergil and returns only that character’s matching Devil Trigger form', () => {
    const dante = makeChar('dante_1', '081', 0);
    const vergil = makeChar('vergil_1', '083', 1);
    const state = makeBaseState({
      energy: 6,
      board: [dante, vergil],
      hand: ['087'],
      deck: ['085', '086'],
    });

    expect(getValidFormifyBaseIds(state, 'player1', '087')).toEqual(['dante_1', 'vergil_1']);
    expect(getLegalFormifyFormsForBase(state, 'player1', '087', 'dante_1').map((c) => c.id)).toEqual([
      '085',
    ]);
    expect(
      getLegalFormifyFormsForBase(state, 'player1', '087', 'vergil_1').map((c) => c.id)
    ).toEqual(['086']);
  });
});
