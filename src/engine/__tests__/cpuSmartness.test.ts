import { describe, expect, it } from 'vitest';
import { PRESET_DECKS } from '@/src/data/presetDecks';
import { chooseCpuAction } from '@/src/engine/cpu';
import { applyAction, createGameState } from '@/src/engine/reducer';
import type { BoardCharacter, CardId, GameState, PlayerId } from '@/src/engine/types';

function makeChar(
  instanceId: string,
  cardId: CardId,
  ownerId: PlayerId,
  overrides?: Partial<BoardCharacter>
): BoardCharacter {
  return {
    instanceId,
    slotIndex: 0,
    cardId,
    ownerId,
    controllerId: ownerId,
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
    ...overrides,
  };
}

function makeScenario(opts: {
  turnNumber?: number;
  phase?: GameState['phase'];
  cpuEnergy?: number;
  cpuHealth?: number;
  oppHealth?: number;
  cpuHand?: CardId[];
  cpuBoard?: BoardCharacter[];
  oppBoard?: BoardCharacter[];
  oppHand?: CardId[];
  oppEnergy?: number;
}): GameState {
  const base = createGameState(PRESET_DECKS[0], PRESET_DECKS[1], {
    seed: 99,
    startingPlayerId: 'player2',
  });
  return {
    ...base,
    turnNumber: opts.turnNumber ?? 3,
    activePlayerId: 'player2',
    phase: opts.phase ?? 'MAIN',
    players: {
      ...base.players,
      player1: {
        ...base.players.player1,
        coreHealth: opts.oppHealth ?? 16,
        coreEnergy: opts.oppEnergy ?? 2,
        hand: opts.oppHand ?? [],
        board: opts.oppBoard ?? [],
      },
      player2: {
        ...base.players.player2,
        coreHealth: opts.cpuHealth ?? 16,
        coreEnergy: opts.cpuEnergy ?? 6,
        hand: opts.cpuHand ?? [],
        board: opts.cpuBoard ?? [],
      },
    },
  };
}

describe('CPU tactical improvements', () => {
  describe('Bravado (008)', () => {
    it('does not play Bravado on a character trapped by False Mercy', () => {
      // 035 The Rusted Knight is Brave (3/5)
      const state = makeScenario({
        cpuHand: ['008'],
        cpuBoard: [makeChar('rk_1', '035', 'player2', { trappedByFalseMercy: true })],
        oppBoard: [makeChar('blk_1', '030', 'player1')],
      });
      const action = chooseCpuAction(state, 'player2', 'hard');
      expect(action?.type).toBe('ADVANCE_PHASE');
    });

    it('plays Bravado when safe and then actually declares that character as an attacker', () => {
      const state = makeScenario({
        cpuHand: ['008'],
        cpuBoard: [makeChar('rk_1', '035', 'player2')],
        oppBoard: [makeChar('blk_1', '030', 'player1')],
      });
      const play = chooseCpuAction(state, 'player2', 'hard');
      expect(play).toMatchObject({
        type: 'PLAY_ACTION_CARD',
        cardId: '008',
        targetIds: ['rk_1'],
      });

      let after = applyAction(state, play!);
      const next = chooseCpuAction(after, 'player2', 'hard');
      expect(next?.type).toBe('ADVANCE_PHASE');
      after = applyAction(after, next!);
      expect(after.phase).toBe('COMBAT_DECLARE_ATTACKERS');

      const atk = chooseCpuAction(after, 'player2', 'hard');
      expect(atk).toMatchObject({
        type: 'DECLARE_ATTACKER',
        attackerInstanceId: 'rk_1',
      });
    });

    it('does not waste Bravado when attacking would expose lethal crackback', () => {
      const state = makeScenario({
        cpuHealth: 4,
        cpuHand: ['008'],
        cpuBoard: [makeChar('rk_1', '035', 'player2')],
        oppBoard: [
          makeChar('opp_1', '042', 'player1', { slotIndex: 0 }),
          makeChar('opp_2', '042', 'player1', { slotIndex: 1 }),
        ],
      });
      const action = chooseCpuAction(state, 'player2', 'hard');
      expect(action?.type).toBe('ADVANCE_PHASE');
    });
  });

  describe('Combat Ready (036)', () => {
    it('does not play Combat Ready on Turn 1 when combat is disabled', () => {
      const state = makeScenario({
        turnNumber: 1,
        cpuHand: ['036'],
        cpuBoard: [makeChar('ruby_1', '029', 'player2')],
      });
      const action = chooseCpuAction(state, 'player2', 'hard');
      expect(action?.type).toBe('ADVANCE_PHASE');
    });

    it('prioritizes RWBY (+2/+2) and does not tap the buffed character for a ping before attacking', () => {
      const state = makeScenario({
        cpuHand: ['036'],
        cpuBoard: [
          makeChar('toji_1', '042', 'player2', { slotIndex: 0 }),
          makeChar('ruby_1', '029', 'player2', { slotIndex: 1 }),
        ],
        // 1-def opponent so Ruby would normally be tempted to tap 029_scythe_form!
        oppBoard: [makeChar('neo_1', '032', 'player1', { currentDamage: 1 })],
      });

      const play = chooseCpuAction(state, 'player2', 'hard');
      expect(play).toMatchObject({
        type: 'PLAY_ACTION_CARD',
        cardId: '036',
        targetIds: ['ruby_1'],
      });

      let after = applyAction(state, play!);
      // Must NOT tap ruby_1 (she has tempPowerMod > 0 from Combat Ready)
      const afterBuff = chooseCpuAction(after, 'player2', 'hard');
      expect(afterBuff?.type).toBe('ADVANCE_PHASE');

      after = applyAction(after, afterBuff!);
      const atk = chooseCpuAction(after, 'player2', 'hard');
      expect(atk).toMatchObject({
        type: 'DECLARE_ATTACKER',
        attackerInstanceId: 'ruby_1',
      });
    });

    it('does not play Combat Ready on a trapped or tapped character', () => {
      const state = makeScenario({
        cpuHand: ['036'],
        cpuBoard: [
          makeChar('ruby_1', '029', 'player2', { tapped: true, slotIndex: 0 }),
          makeChar('toji_1', '042', 'player2', { trappedByFalseMercy: true, slotIndex: 1 }),
        ],
      });
      const action = chooseCpuAction(state, 'player2', 'hard');
      expect(action?.type).toBe('ADVANCE_PHASE');
    });
  });

  describe('Dante (081) Style Switch', () => {
    it('picks +1 Defense (branch 1) instead of Unblockable when trapped by False Mercy against a 3-power threat', () => {
      const state = makeScenario({
        cpuBoard: [makeChar('dante_1', '081', 'player2', { trappedByFalseMercy: true })],
        oppBoard: [makeChar('opp_dante', '081', 'player1')], // 3/3
      });
      const action = chooseCpuAction(state, 'player2', 'hard');
      expect(action).toMatchObject({
        type: 'ACTIVATE_ABILITY',
        instanceId: 'dante_1',
        abilityId: '081_style_switch',
        branchIndex: 1,
      });
    });

    it('picks +1 Defense (branch 1) to soak a 3-power attacker even when not trapped', () => {
      const state = makeScenario({
        oppHealth: 16,
        cpuHealth: 14,
        cpuBoard: [makeChar('dante_1', '081', 'player2')],
        oppBoard: [makeChar('opp_3', '031', 'player1')], // Cinder 3/3
      });
      const action = chooseCpuAction(state, 'player2', 'hard');
      expect(action).toMatchObject({
        type: 'ACTIVATE_ABILITY',
        instanceId: 'dante_1',
        abilityId: '081_style_switch',
        branchIndex: 1,
      });
    });

    it('picks +1 Power (branch 0) to cleanly defeat a 2/4 blocker', () => {
      const state = makeScenario({
        oppHealth: 14,
        cpuHealth: 16,
        cpuBoard: [makeChar('dante_1', '081', 'player2')],
        oppBoard: [
          makeChar('wall_1', '035', 'player1', { currentDamage: 1, tempPowerMod: -1 }), // effectively 2/4
        ],
      });
      const action = chooseCpuAction(state, 'player2', 'hard');
      expect(action).toMatchObject({
        type: 'ACTIVATE_ABILITY',
        instanceId: 'dante_1',
        abilityId: '081_style_switch',
        branchIndex: 0,
      });
    });

    it('picks Unblockable (branch 2) when opponent is at lethal range or has a massive stonewall blocker', () => {
      const lethalState = makeScenario({
        oppHealth: 3,
        cpuHealth: 14,
        cpuBoard: [makeChar('dante_1', '081', 'player2')],
        oppBoard: [makeChar('sukuna_1', '044', 'player1')],
      });
      expect(chooseCpuAction(lethalState, 'player2', 'hard')).toMatchObject({
        type: 'ACTIVATE_ABILITY',
        abilityId: '081_style_switch',
        branchIndex: 2,
      });

      const stonewallState = makeScenario({
        oppHealth: 14,
        cpuHealth: 16,
        cpuBoard: [makeChar('dante_1', '081', 'player2')],
        oppBoard: [makeChar('sukuna_1', '044', 'player1')], // 5/6 cannot be killed even with +1 Power
      });
      expect(chooseCpuAction(stonewallState, 'player2', 'hard')).toMatchObject({
        type: 'ACTIVATE_ABILITY',
        abilityId: '081_style_switch',
        branchIndex: 2,
      });

      const tradeUpState = makeScenario({
        oppHealth: 14,
        cpuHealth: 16,
        cpuBoard: [makeChar('dante_1', '081', 'player2')],
        oppBoard: [makeChar('toji_1', '042', 'player1')], // 4/4 dies to +1 Power (4/3) trade-up
      });
      expect(chooseCpuAction(tradeUpState, 'player2', 'hard')).toMatchObject({
        type: 'ACTIVATE_ABILITY',
        abilityId: '081_style_switch',
        branchIndex: 0,
      });
    });

    it('picks +1 Power (branch 0) on an open board or when already unblockable', () => {
      const openState = makeScenario({
        oppHealth: 14,
        cpuBoard: [makeChar('dante_1', '081', 'player2')],
        oppBoard: [],
      });
      expect(chooseCpuAction(openState, 'player2', 'hard')).toMatchObject({
        type: 'ACTIVATE_ABILITY',
        abilityId: '081_style_switch',
        branchIndex: 0,
      });
    });
  });

  describe('Aoi Todo (040) Boogie Woogie', () => {
    it('swaps Todo for a high-value enemy character like Toji or Sukuna', () => {
      const state = makeScenario({
        cpuBoard: [makeChar('todo_1', '040', 'player2')],
        oppBoard: [
          makeChar('weak_1', '029', 'player1', { slotIndex: 0 }),
          makeChar('toji_1', '042', 'player1', { slotIndex: 1 }),
        ],
      });
      const action = chooseCpuAction(state, 'player2', 'hard');
      expect(action).toMatchObject({
        type: 'ACTIVATE_ABILITY',
        instanceId: 'todo_1',
        abilityId: '040_boogie_woogie',
        targetIds: ['toji_1'],
      });
    });

    it('offloads a trapped Todo for an equal opponent character', () => {
      const state = makeScenario({
        cpuBoard: [makeChar('todo_1', '040', 'player2', { trappedByFalseMercy: true })],
        oppBoard: [makeChar('dante_1', '081', 'player1')],
      });
      const action = chooseCpuAction(state, 'player2', 'hard');
      expect(action).toMatchObject({
        type: 'ACTIVATE_ABILITY',
        instanceId: 'todo_1',
        abilityId: '040_boogie_woogie',
        targetIds: ['dante_1'],
      });
    });

    it('does not swap Todo for a weaker opponent character', () => {
      const state = makeScenario({
        cpuBoard: [makeChar('todo_1', '040', 'player2')],
        oppBoard: [makeChar('ruby_1', '029', 'player1')],
      });
      const action = chooseCpuAction(state, 'player2', 'hard');
      expect(action?.type).toBe('ADVANCE_PHASE');
    });
  });
});
