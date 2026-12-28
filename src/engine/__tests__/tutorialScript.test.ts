import { describe, expect, it } from 'vitest';
import { applyAction } from '@/src/engine/reducer';
import {
  advanceTutorialAfterPlayerAction,
  advanceTutorialOnContinue,
  createInitialTutorialSession,
  createTutorialInitialState,
  getNextTutorialAutoDecision,
  getTutorialDialogue,
  isTutorialActionAllowed,
  maybeApplyScriptedOpponentEnergy,
  stepTutorialWithAction,
  type TutorialSessionState,
} from '@/src/engine/tutorialScript';
import type { GameState } from '@/src/engine/types';

function pumpAuto(
  initialSession: TutorialSessionState,
  initialState: GameState,
  maxSteps = 40
): { session: TutorialSessionState; state: GameState } {
  let session = initialSession;
  let state = initialState;

  for (let i = 0; i < maxSteps; i++) {
    const decision = getNextTutorialAutoDecision(session, state);
    if (!decision) break;
    if (decision.nextSession) {
      session = decision.nextSession;
    }
    if (decision.saveChoice1Snapshot) {
      session = {
        ...session,
        choice1Snapshot: JSON.parse(JSON.stringify(state)) as GameState,
      };
    }
    if (decision.adjustOpponentEnergy) {
      const adjusted = maybeApplyScriptedOpponentEnergy(state, session);
      state = adjusted.state;
      session = adjusted.session;
    }
    if (decision.action) {
      const nextState = applyAction(state, decision.action);
      expect(nextState).not.toBe(state);
      state = nextState;
      session = advanceTutorialAfterPlayerAction(session, state, decision.action, nextState);
    }
  }
  return { session, state };
}

describe('Core Tutorial 7-turn scripted state machine', () => {
  it('completes the full happy path from Turn 1 to Victory with exact health and energy totals', () => {
    let state = createTutorialInitialState('Hero');
    let session = createInitialTutorialSession();

    // Setup checks
    expect(state.players.player1.coreHealth).toBe(10);
    expect(state.players.player1.coreEnergy).toBe(2);
    expect(state.players.player1.hand).toEqual(['042', '029', '006', '001']);
    expect(state.players.player2.coreHealth).toBe(8);
    expect(state.players.player2.coreEnergy).toBe(5);

    // T1 intro -> auto Setup + Draw -> T1 Toji intro
    expect(session.stepId).toBe('T1_INTRO');
    expect(getTutorialDialogue(session, state)?.text).toContain('reduce your opponent’s Core Health to 0');
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = pumpAuto(session, state));

    expect(state.turnNumber).toBe(1);
    expect(state.phase).toBe('MAIN');
    expect(state.players.player1.coreEnergy).toBe(3); // 2 + 1
    expect(state.players.player1.hand).toContain('039'); // Yuji Itadori drawn on T1
    expect(session.stepId).toBe('T1_TOJI_INTRO');

    // Play Toji Fushiguro (cost 3) -> Energy 0
    ({ session, state } = advanceTutorialOnContinue(session, state));
    expect(session.stepId).toBe('T1_PLAY_TOJI');
    // Off-script card should be blocked
    expect(
      isTutorialActionAllowed(session, state, {
        type: 'PLAY_CORE_CHARACTER',
        playerId: 'player1',
        cardId: '029',
      })
    ).toBe(false);

    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'PLAY_CORE_CHARACTER',
      playerId: 'player1',
      cardId: '042',
    }));
    expect(state.players.player1.coreEnergy).toBe(0);
    expect(session.stepId).toBe('T1_AUTO_END');

    // T1 End -> T2 Opponent plays Rachel Amber -> T3 Player Setup/Draw
    ({ session, state } = pumpAuto(session, state));
    expect(state.turnNumber).toBe(3);
    expect(state.phase).toBe('MAIN');
    expect(state.players.player1.coreEnergy).toBe(3); // 0 + 1 + 2
    expect(state.players.player1.hand).toContain('034'); // Ruby Rose (Silver Eyed) drawn on T3
    expect(state.players.player2.board.some((c) => c.cardId === '019')).toBe(true);
    expect(state.players.player2.coreEnergy).toBe(1); // 3 - 2
    expect(session.stepId).toBe('T3_ENERGY_NOTE');

    // T3 dialogues -> Play Ruby Rose -> Attack with Toji
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    expect(session.stepId).toBe('T3_PLAY_RUBY');

    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'PLAY_CORE_CHARACTER',
      playerId: 'player1',
      cardId: '029',
    }));
    expect(state.players.player1.coreEnergy).toBe(1); // 3 - 2
    expect(session.stepId).toBe('T3_ATTACK_WITH_TOJI');

    const toji = state.players.player1.board.find((c) => c.cardId === '042')!;
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'ADVANCE_PHASE',
      playerId: 'player1',
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: toji.instanceId,
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'CONFIRM_ATTACKERS',
      playerId: 'player1',
    }));
    expect(session.stepId).toBe('T3_OPP_BLOCK');

    // Opponent blocks with Rachel Amber -> Rachel defeated, Toji takes 1 dmg, Opp stays 8 HP
    ({ session, state } = pumpAuto(session, state));
    expect(state.players.player2.board.some((c) => c.cardId === '019')).toBe(false);
    expect(state.players.player2.coreHealth).toBe(8);
    expect(state.players.player1.board.find((c) => c.cardId === '042')?.currentDamage).toBe(1);
    expect(session.stepId).toBe('T3_AFTER_BLOCK');

    // T3 End -> T4 Opponent plays Jaune Arc (Energy 5->3) and attacks -> Sniper Form hits Jaune for 1
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = pumpAuto(session, state));
    expect(state.turnNumber).toBe(4);
    expect(state.phase).toBe('COMBAT_DECLARE_BLOCKERS');
    const jaune = state.players.player2.board.find((c) => c.cardId === '030')!;
    expect(jaune.currentDamage).toBe(1); // Sniper Form dealt 1 damage -> 2 Defense left
    expect(state.players.player2.coreEnergy).toBe(3); // 5 - 2
    expect(session.stepId).toBe('T4_CHOICE1_PROMPT');
    expect(session.choice1Snapshot).not.toBeNull();

    // Choice 1 (Correct): No block -> Player takes 2 damage, drops to 8 HP
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'CONFIRM_BLOCKERS',
      playerId: 'player1',
    }));
    expect(session.stepId).toBe('T4_CHOICE1_WAIT_RIGHT');
    ({ session, state } = pumpAuto(session, state));
    expect(state.players.player1.coreHealth).toBe(8);
    expect(session.stepId).toBe('T4_CHOICE1_GOOD');

    // T4 End -> T5 Setup (Energy 1 + 1 + 2 + 1 = 5, defense resets)
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = pumpAuto(session, state));
    expect(state.turnNumber).toBe(5);
    expect(state.phase).toBe('MAIN');
    expect(state.players.player1.coreEnergy).toBe(5);
    expect(state.players.player1.board.find((c) => c.cardId === '042')?.currentDamage).toBe(0);
    expect(state.players.player2.board.find((c) => c.cardId === '030')?.currentDamage).toBe(1);
    expect(session.stepId).toBe('T5_SETUP_INTRO');
    expect(getTutorialDialogue(session, state)?.text).toContain('defense resets');

    // T5 Setup dialogue -> Tap Ruby intro -> Scythe Form defeats Jaune
    ({ session, state } = advanceTutorialOnContinue(session, state));
    expect(session.stepId).toBe('T5_TAP_RUBY_INTRO');
    ({ session, state } = advanceTutorialOnContinue(session, state));
    expect(session.stepId).toBe('T5_TAP_RUBY');
    const ruby = state.players.player1.board.find((c) => c.cardId === '029')!;
    const jauneT5 = state.players.player2.board.find((c) => c.cardId === '030')!;
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: ruby.instanceId,
      abilityId: '029_scythe_form',
      targetIds: [jauneT5.instanceId],
    }));
    expect(state.players.player2.board.some((c) => c.cardId === '030')).toBe(false);
    expect(session.stepId).toBe('T5_SET_FANG_INTRO');

    // T5 Set The Fang of Leviathan (006) in Main Phase, Energy stays 5
    ({ session, state } = advanceTutorialOnContinue(session, state));
    expect(session.stepId).toBe('T5_SET_FANG');
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'SET_CARD',
      playerId: 'player1',
      cardId: '006',
    }));
    expect(state.players.player1.coreEnergy).toBe(5);
    expect(state.players.player1.setRow.some((s) => s.cardId === '006')).toBe(true);
    expect(session.stepId).toBe('T5_ATTACK_INTRO');

    // T5 Attack with Toji -> Opponent drops to 4 HP -> auto-ends into T6
    ({ session, state } = advanceTutorialOnContinue(session, state));
    const tojiT5 = state.players.player1.board.find((c) => c.cardId === '042')!;
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'ADVANCE_PHASE',
      playerId: 'player1',
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: tojiT5.instanceId,
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'CONFIRM_ATTACKERS',
      playerId: 'player1',
    }));
    ({ session, state } = pumpAuto(session, state));
    expect(state.players.player2.coreHealth).toBe(4);
    expect(state.turnNumber).toBe(6);
    expect(state.players.player2.coreEnergy).toBe(0);
    expect(state.players.player2.board.some((c) => c.cardId === '042')).toBe(true);
    expect(state.players.player2.board.some((c) => c.cardId === '022')).toBe(true);
    expect(session.stepId).toBe('T6_REACTION_INTRO');

    // T6 Activate The Fang of Leviathan (cost 3 -> Energy 2)
    ({ session, state } = advanceTutorialOnContinue(session, state));
    expect(session.stepId).toBe('T6_ACTIVATE_FANG');
    const fang = state.players.player1.setRow.find((s) => s.cardId === '006')!;
    const oppToji = state.players.player2.board.find((c) => c.cardId === '042')!;
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'ACTIVATE_REACTION',
      playerId: 'player1',
      instanceId: fang.instanceId,
      targetIds: [oppToji.instanceId],
    }));
    expect(state.players.player1.coreEnergy).toBe(2);
    expect(state.players.player1.coreHealth).toBe(8);
    expect(session.stepId).toBe('T6_AUTO_END');

    // T6 End (Fang resolves tapping & freezing Opp Toji) -> T7 Setup (Energy 2 + 1 + 2 + 1 = 6)
    ({ session, state } = pumpAuto(session, state));
    expect(state.players.player2.board.find((c) => c.cardId === '042')?.tapped).toBe(true);
    expect(state.turnNumber).toBe(7);
    expect(state.phase).toBe('MAIN');
    expect(state.players.player1.coreEnergy).toBe(6);
    expect(session.stepId).toBe('T7_FORMIFY_INTRO');

    // T7 Play Formify -> Ruby Rose (Silver Eyed) onto Ruby Rose (cost 4 -> Energy 2)
    ({ session, state } = advanceTutorialOnContinue(session, state));
    expect(session.stepId).toBe('T7_PLAY_FORMIFY');
    const rubyT7 = state.players.player1.board.find((c) => c.cardId === '029')!;
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '001',
      targetIds: ['034', rubyT7.instanceId],
    }));
    ({ session, state } = pumpAuto(session, state));
    expect(state.players.player1.coreEnergy).toBe(2);
    expect(state.players.player1.board.some((c) => c.cardId === '034')).toBe(true);
    expect(session.stepId).toBe('T7_CHOICE2_PROMPT');

    // Choice 2 (Correct): Snap Silver Eyes -> Light defeated -> Attack with Toji -> Win!
    const rubyForm = state.players.player1.board.find((c) => c.cardId === '034')!;
    const tojiT7 = state.players.player1.board.find((c) => c.cardId === '042')!;
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: rubyForm.instanceId,
      abilityId: '034_silver_eyes',
    }));
    ({ session, state } = pumpAuto(session, state));
    expect(state.players.player2.board.some((c) => c.cardId === '022')).toBe(false);
    expect(session.choice2UsedSilverEyes).toBe(true);

    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'ADVANCE_PHASE',
      playerId: 'player1',
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: tojiT7.instanceId,
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'CONFIRM_ATTACKERS',
      playerId: 'player1',
    }));
    ({ session, state } = pumpAuto(session, state));
    expect(state.players.player2.coreHealth).toBe(0);
    expect(state.winnerId).toBe('player1');
    expect(session.stepId).toBe('T7_WIN_DIALOGUE');

    const finalStep = advanceTutorialOnContinue(session, state);
    expect(finalStep.completed).toBe(true);
    expect(finalStep.session.stepId).toBe('COMPLETED');
  });

  it('rewinds cleanly on Choice 1 wrong pick (blocking with Ruby Rose)', () => {
    let state = createTutorialInitialState();
    let session = createInitialTutorialSession();

    // Advance to Choice 1
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = pumpAuto(session, state));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'PLAY_CORE_CHARACTER',
      playerId: 'player1',
      cardId: '042',
    }));
    ({ session, state } = pumpAuto(session, state));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'PLAY_CORE_CHARACTER',
      playerId: 'player1',
      cardId: '029',
    }));
    const toji = state.players.player1.board.find((c) => c.cardId === '042')!;
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'ADVANCE_PHASE',
      playerId: 'player1',
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: toji.instanceId,
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'CONFIRM_ATTACKERS',
      playerId: 'player1',
    }));
    ({ session, state } = pumpAuto(session, state));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = pumpAuto(session, state));

    expect(session.stepId).toBe('T4_CHOICE1_PROMPT');
    const ruby = state.players.player1.board.find((c) => c.cardId === '029')!;
    const attackerId = state.pendingAttack[0].attackerInstanceId;

    // Wrong pick: declare Ruby as blocker and confirm
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'DECLARE_BLOCKER',
      playerId: 'player1',
      attackerInstanceId: attackerId,
      blockerInstanceId: ruby.instanceId,
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'CONFIRM_BLOCKERS',
      playerId: 'player1',
    }));
    expect(session.stepId).toBe('T4_CHOICE1_WAIT_WRONG');

    ({ session, state } = pumpAuto(session, state));
    expect(state.players.player1.board.some((c) => c.cardId === '029')).toBe(false); // Ruby defeated
    expect(session.stepId).toBe('T4_CHOICE1_HINT');
    expect(getTutorialDialogue(session, state)?.text).toContain('You’ll want her next turn. Try again.');

    // Rewind restores Ruby alive on Turn 4 blocker step
    ({ session, state } = advanceTutorialOnContinue(session, state));
    expect(session.stepId).toBe('T4_CHOICE1_PROMPT');
    expect(state.phase).toBe('COMBAT_DECLARE_BLOCKERS');
    expect(state.players.player1.board.some((c) => c.cardId === '029')).toBe(true);
    expect(state.players.player1.coreHealth).toBe(10);
  });

  it('rewinds cleanly on Choice 2 wrong pick (attacking with both without Silver Eyes)', () => {
    let state = createTutorialInitialState();
    let session = createInitialTutorialSession();

    // Advance to Choice 2
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = pumpAuto(session, state));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'PLAY_CORE_CHARACTER',
      playerId: 'player1',
      cardId: '042',
    }));
    ({ session, state } = pumpAuto(session, state));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'PLAY_CORE_CHARACTER',
      playerId: 'player1',
      cardId: '029',
    }));
    const toji = state.players.player1.board.find((c) => c.cardId === '042')!;
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'ADVANCE_PHASE',
      playerId: 'player1',
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: toji.instanceId,
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'CONFIRM_ATTACKERS',
      playerId: 'player1',
    }));
    ({ session, state } = pumpAuto(session, state));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = pumpAuto(session, state));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'CONFIRM_BLOCKERS',
      playerId: 'player1',
    }));
    ({ session, state } = pumpAuto(session, state));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = pumpAuto(session, state));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    const ruby5 = state.players.player1.board.find((c) => c.cardId === '029')!;
    const jaune5 = state.players.player2.board.find((c) => c.cardId === '030')!;
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'ACTIVATE_ABILITY',
      playerId: 'player1',
      instanceId: ruby5.instanceId,
      abilityId: '029_scythe_form',
      targetIds: [jaune5.instanceId],
    }));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'SET_CARD',
      playerId: 'player1',
      cardId: '006',
    }));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    const toji5 = state.players.player1.board.find((c) => c.cardId === '042')!;
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'ADVANCE_PHASE',
      playerId: 'player1',
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: toji5.instanceId,
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'CONFIRM_ATTACKERS',
      playerId: 'player1',
    }));
    ({ session, state } = pumpAuto(session, state));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    const fang = state.players.player1.setRow.find((s) => s.cardId === '006')!;
    const oppToji = state.players.player2.board.find((c) => c.cardId === '042')!;
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'ACTIVATE_REACTION',
      playerId: 'player1',
      instanceId: fang.instanceId,
      targetIds: [oppToji.instanceId],
    }));
    ({ session, state } = pumpAuto(session, state));
    ({ session, state } = advanceTutorialOnContinue(session, state));
    const ruby7 = state.players.player1.board.find((c) => c.cardId === '029')!;
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'PLAY_ACTION_CARD',
      playerId: 'player1',
      cardId: '001',
      targetIds: ['034', ruby7.instanceId],
    }));
    ({ session, state } = pumpAuto(session, state));

    expect(session.stepId).toBe('T7_CHOICE2_PROMPT');

    // Wrong pick: attack with both Toji and Ruby Silver Eyed without Silver Eyes
    const toji7 = state.players.player1.board.find((c) => c.cardId === '042')!;
    const rubyForm = state.players.player1.board.find((c) => c.cardId === '034')!;
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'ADVANCE_PHASE',
      playerId: 'player1',
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: toji7.instanceId,
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'DECLARE_ATTACKER',
      playerId: 'player1',
      attackerInstanceId: rubyForm.instanceId,
    }));
    ({ session, state } = stepTutorialWithAction(session, state, {
      type: 'CONFIRM_ATTACKERS',
      playerId: 'player1',
    }));
    ({ session, state } = pumpAuto(session, state));

    // Light blocked Toji, Ruby dealt 3 -> Opponent survives at 1 HP
    expect(state.players.player2.coreHealth).toBe(1);
    expect(session.stepId).toBe('T7_CHOICE2_HINT');
    expect(getTutorialDialogue(session, state)?.text).toContain('Read Ruby’s new ability.');

    // Rewind restores Turn 7 MAIN with Light alive and Opponent at 4 HP
    ({ session, state } = advanceTutorialOnContinue(session, state));
    expect(session.stepId).toBe('T7_CHOICE2_PROMPT');
    expect(state.phase).toBe('MAIN');
    expect(state.players.player2.coreHealth).toBe(4);
    expect(state.players.player2.board.some((c) => c.cardId === '022')).toBe(true);
    expect(state.players.player1.coreEnergy).toBe(2);
  });
});
