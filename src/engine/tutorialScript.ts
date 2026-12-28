import type {
  CardId,
  GameAction,
  GameState,
  PlayerId,
  PlayerState,
} from '@/src/engine/types';
import { applyAction } from '@/src/engine/reducer';
import { getCardById } from '@/src/data/cardCatalog';
import type { InGameDialogue } from '@/src/components/play/DialogueBanner';

export type TutorialStepId =
  | 'T1_INTRO'
  | 'T1_AUTO_SETUP_DRAW'
  | 'T1_TOJI_INTRO'
  | 'T1_PLAY_TOJI'
  | 'T1_AUTO_END'
  | 'T2_OPP_PLAY'
  | 'T3_ENERGY_NOTE'
  | 'T3_PLAY_RUBY_INTRO'
  | 'T3_PLAY_RUBY'
  | 'T3_ATTACK_WITH_TOJI'
  | 'T3_OPP_BLOCK'
  | 'T3_AFTER_BLOCK'
  | 'T3_AUTO_END'
  | 'T4_OPP_PLAY_ATTACK'
  | 'T4_CHOICE1_PROMPT'
  | 'T4_CHOICE1_WAIT_WRONG'
  | 'T4_CHOICE1_HINT'
  | 'T4_CHOICE1_WAIT_RIGHT'
  | 'T4_CHOICE1_GOOD'
  | 'T4_AUTO_END'
  | 'T5_SETUP_INTRO'
  | 'T5_TAP_RUBY_INTRO'
  | 'T5_TAP_RUBY'
  | 'T5_ATTACK_INTRO'
  | 'T5_ATTACK_WITH_TOJI'
  | 'T5_SET_FANG_INTRO'
  | 'T5_SET_FANG'
  | 'T5_AUTO_END'
  | 'T6_OPP_PLAY_ATTACK'
  | 'T6_REACTION_INTRO'
  | 'T6_ACTIVATE_FANG'
  | 'T6_AUTO_END'
  | 'T7_FORMIFY_INTRO'
  | 'T7_PLAY_FORMIFY'
  | 'T7_CHOICE2_PROMPT'
  | 'T7_CHOICE2_WAIT_WRONG'
  | 'T7_CHOICE2_HINT'
  | 'T7_WIN_DIALOGUE'
  | 'COMPLETED';

export type TutorialSpotlight =
  | { kind: 'hand_card'; cardId: CardId }
  | { kind: 'board_char'; instanceId: string }
  | { kind: 'board_ability'; instanceId: string; abilityId: string }
  | { kind: 'set_card'; instanceId: string }
  | { kind: 'phase_button' }
  | { kind: 'empty_board_slot' }
  | { kind: 'empty_set_slot' }
  | { kind: 'choice_block_or_skip'; rubyInstanceId?: string }
  | { kind: 'choice_silver_eyes_or_attack'; rubyInstanceId?: string; tojiInstanceId?: string };

export interface TutorialCheckpoint {
  stepId: TutorialStepId;
  state: GameState;
}

export interface TutorialSessionState {
  stepId: TutorialStepId;
  choice1Snapshot: GameState | null;
  choice2Snapshot: GameState | null;
  choice2UsedSilverEyes: boolean;
  opponentEnergyAdjustedTurns: number[];
}

export function createInitialTutorialSession(): TutorialSessionState {
  return {
    stepId: 'T1_INTRO',
    choice1Snapshot: null,
    choice2Snapshot: null,
    choice2UsedSilverEyes: false,
    opponentEnergyAdjustedTurns: [],
  };
}

export function cloneGameState(state: GameState): GameState {
  return JSON.parse(JSON.stringify(state)) as GameState;
}

export function createTutorialInitialState(playerName?: string): GameState {
  const cleanName = playerName?.trim() || 'You';
  const makePlayer = (
    id: PlayerId,
    name: string,
    leaderId: CardId,
    coreHealth: number,
    coreEnergy: number,
    hand: CardId[],
    deck: CardId[]
  ): PlayerState => ({
    id,
    name,
    leaderId,
    coreHealth,
    coreEnergy,
    deck: [...deck],
    hand: [...hand],
    board: [],
    setRow: [],
    discardPile: [],
    removedFromPlay: [],
    tempRemovedCharacters: [],
    usedOncePerGameAbilities: [],
    lockedHandCardIds: [],
    braveDefeatedLastTurn: false,
    braveDefeatedThisTurn: false,
    pendingUndyneSearchCount: 0,
  });

  return {
    turnNumber: 1,
    activePlayerId: 'player1',
    phase: 'SETUP',
    winnerId: null,
    turnTimerSeconds: null,
    rngState: 912345,
    nextInstanceCounter: 0,
    players: {
      player1: makePlayer(
        'player1',
        cleanName,
        '029',
        10,
        2,
        ['042', '029', '006', '001'],
        ['039', '034', '030', '019', '022', '039']
      ),
      player2: makePlayer(
        'player2',
        'Rival',
        '042',
        8,
        5,
        ['019', '030', '042', '022'],
        ['039', '019', '030', '022', '042', '039']
      ),
    },
    pendingAttack: [],
    activeResolvingCard: null,
    lastUndoablePlay: null,
    responseWindow: null,
    pendingInteraction: null,
    lastEvent: null,
    lastTutorReveal: null,
    log: ['Tutorial started — 10 vs 8 Core Health.'],
  };
}

const OPPONENT_SCRIPTED_ENERGY: Record<number, number> = {
  2: 3,
  4: 5,
  6: 4,
};

/**
 * Sets opponent's Core Energy to the exact value specified by the tutorial script
 * for Turns 2 (3), 4 (5), and 6 (4) once their turn enters MAIN.
 */
export function maybeApplyScriptedOpponentEnergy(
  state: GameState,
  session: TutorialSessionState
): { state: GameState; session: TutorialSessionState } {
  if (state.activePlayerId !== 'player2' || state.phase !== 'MAIN') {
    return { state, session };
  }
  const targetEnergy = OPPONENT_SCRIPTED_ENERGY[state.turnNumber];
  if (targetEnergy === undefined) {
    return { state, session };
  }
  if (session.opponentEnergyAdjustedTurns.includes(state.turnNumber)) {
    return { state, session };
  }
  const nextState: GameState = {
    ...state,
    players: {
      ...state.players,
      player2: {
        ...state.players.player2,
        coreEnergy: targetEnergy,
      },
    },
  };
  return {
    state: nextState,
    session: {
      ...session,
      opponentEnergyAdjustedTurns: [...session.opponentEnergyAdjustedTurns, state.turnNumber],
    },
  };
}

function findPlayerChar(state: GameState, playerId: PlayerId, cardId: CardId) {
  return state.players[playerId].board.find((c) => c.cardId === cardId);
}

function findPlayerSetCard(state: GameState, playerId: PlayerId, cardId: CardId) {
  return state.players[playerId].setRow.find((s) => s.cardId === cardId);
}

export function getTutorialDialogue(
  session: TutorialSessionState,
  state: GameState
): InGameDialogue | null {
  const mk = (
    id: string,
    text: string,
    opts?: {
      contextLabel?: string;
      mode?: 'acknowledge' | 'instruction';
      tone?: 'default' | 'hint' | 'success';
      continueLabel?: string;
      instructionCue?: string;
    }
  ): InGameDialogue => ({
    id,
    speaker: 'Tutorial',
    contextLabel: opts?.contextLabel,
    text,
    mode: opts?.mode ?? 'acknowledge',
    tone: opts?.tone ?? 'default',
    continueLabel: opts?.continueLabel,
    instructionCue: opts?.instructionCue,
  });

  switch (session.stepId) {
    case 'T1_INTRO':
      return mk('t1_intro', 'Welcome to Core! The goal of the game is to reduce your opponent’s Core Health to 0.', {
        contextLabel: 'Turn 1 · Energy & characters',
      });
    case 'T1_TOJI_INTRO':
      return mk('t1_toji_intro', 'Toji has 4 Power, 4 Defense, and generates 2 Core Energy each of your turns. He costs 3 Core Energy. Play him in a character zone!', {
        contextLabel: 'Turn 1 · Energy & characters',
      });
    case 'T1_PLAY_TOJI':
      return mk('t1_play_toji', 'Play Toji Fushiguro from your hand into an empty character zone.', {
        contextLabel: 'Turn 1 · Energy & characters',
        mode: 'instruction',
        instructionCue: 'Click or drag Toji Fushiguro onto your board.',
      });
    case 'T3_ENERGY_NOTE':
      return mk('t3_energy_note', 'See that? You always generate 1 Core Energy in your Setup, but Toji paid you 2 more. Having more generation is key to victory!', {
        contextLabel: 'Turn 3 · Attacking & blocking',
      });
    case 'T3_PLAY_RUBY_INTRO':
      return mk('t3_play_ruby_intro', 'Play Ruby Rose from your hand, then attack with Toji!', {
        contextLabel: 'Turn 3 · Attacking & blocking',
      });
    case 'T3_PLAY_RUBY':
      return mk('t3_play_ruby', 'Play Ruby Rose from your hand into an empty character zone.', {
        contextLabel: 'Turn 3 · Attacking & blocking',
        mode: 'instruction',
        instructionCue: 'Click or drag Ruby Rose onto your board.',
      });
    case 'T3_ATTACK_WITH_TOJI': {
      const cue =
        state.phase === 'MAIN'
          ? 'Click Attack to enter combat.'
          : state.pendingAttack.length === 0
            ? 'Click Toji Fushiguro to declare him as an attacker.'
            : 'Click Confirm Attackers.';
      return mk('t3_attack_toji', 'Now attack with Toji!', {
        contextLabel: 'Turn 3 · Attacking & blocking',
        mode: 'instruction',
        instructionCue: cue,
      });
    }
    case 'T3_AFTER_BLOCK':
      return mk('t3_after_block', 'Because Rachel only has 2 defense, she was defeated by Toji, but from blocking Toji’s attack, she saved your opponent from any damage to their Core Health.', {
        contextLabel: 'Turn 3 · Attacking & blocking',
      });
    case 'T4_CHOICE1_PROMPT': {
      const ruby = findPlayerChar(state, 'player1', '029');
      const rubyIsBlocking =
        ruby && state.pendingAttack.some((a) => a.blockerInstanceIds.includes(ruby.instanceId));
      return mk(
        't4_choice1_prompt',
        "Toji attacked, so he's exhausted and can’t block. He’s also still hurt. Block with Ruby, or take the hit?",
        {
          contextLabel: 'Turn 4 · Exhausted characters',
          mode: 'instruction',
          instructionCue: rubyIsBlocking
            ? 'Confirm Blockers to block with Ruby, or click her again to take the hit.'
            : 'Assign Ruby to block, or confirm with no blocker to take the hit.',
        }
      );
    }
    case 'T4_CHOICE1_HINT':
      return mk('t4_choice1_hint', 'You’ll want her next turn. Try again.', {
        contextLabel: 'Turn 4 · Choice rewind',
        tone: 'hint',
        continueLabel: 'Try again',
      });
    case 'T4_CHOICE1_GOOD':
      return mk('t4_choice1_good', 'Good. Health can be spent to keep the right character alive, or keep your generation tempo going.', {
        contextLabel: 'Turn 4 · Exhausted characters',
        tone: 'success',
      });
    case 'T5_SETUP_INTRO':
      return mk('t5_setup_intro', "During your setup, your character's defense resets, and your characters untap and unexhaust.", {
        contextLabel: 'Turn 5 · Tap abilities & Reactions',
      });
    case 'T5_TAP_RUBY_INTRO':
      return mk('t5_tap_ruby_intro', 'Jaune is still at 2 Defense. His side doesn’t reset until his Setup. Use Ruby Rose’s Tap ability and defeat him!', {
        contextLabel: 'Turn 5 · Tap abilities & Reactions',
      });
    case 'T5_TAP_RUBY':
      return mk('t5_tap_ruby', 'Activate Ruby Rose’s Scythe Form ability and target Jaune Arc.', {
        contextLabel: 'Turn 5 · Tap abilities & Reactions',
        mode: 'instruction',
        instructionCue: 'Click Ruby Rose → Scythe Form → target Jaune Arc.',
      });
    case 'T5_SET_FANG_INTRO':
      return mk('t5_set_fang_intro', 'Good! Before you attack, set The Fang of Leviathan face-down. It’s a Reaction, so you can use it on your Opponent’s turn.', {
        contextLabel: 'Turn 5 · Tap abilities & Reactions',
      });
    case 'T5_SET_FANG':
      return mk('t5_set_fang', 'Set The Fang of Leviathan face-down in an Action/Reaction zone.', {
        contextLabel: 'Turn 5 · Tap abilities & Reactions',
        mode: 'instruction',
        instructionCue: 'Click or drag The Fang of Leviathan onto a face-down Set slot.',
      });
    case 'T5_ATTACK_INTRO':
      return mk('t5_attack_intro', "Tapping uses a character up until your next turn, so Ruby can't attack. The field is clear though, attack with Toji!", {
        contextLabel: 'Turn 5 · Tap abilities & Reactions',
      });
    case 'T5_ATTACK_WITH_TOJI': {
      const cue =
        state.phase === 'MAIN'
          ? 'Click Attack to enter combat.'
          : state.pendingAttack.length === 0
            ? 'Click Toji Fushiguro to declare him as an attacker.'
            : 'Click Confirm Attackers.';
      return mk('t5_attack_toji', 'Attack with Toji while your opponent has no blockers.', {
        contextLabel: 'Turn 5 · Tap abilities & Reactions',
        mode: 'instruction',
        instructionCue: cue,
      });
    }
    case 'T6_REACTION_INTRO':
      return mk('t6_reaction_intro', 'Ruby is tapped and Toji is exhausted, so neither of them can block. Use the card you set last turn to stop Toji from attacking!', {
        contextLabel: 'Turn 6 · Using a Reaction',
      });
    case 'T6_ACTIVATE_FANG':
      return mk('t6_activate_fang', 'Activate your face-down The Fang of Leviathan targeting the opponent’s Toji Fushiguro.', {
        contextLabel: 'Turn 6 · Using a Reaction',
        mode: 'instruction',
        instructionCue: 'Click The Fang of Leviathan in your Set row → target opponent’s Toji.',
      });
    case 'T7_FORMIFY_INTRO':
      return mk('t7_formify_intro', 'Some characters have stronger forms, called Character Form cards. Use the card Formify to play Ruby Rose (Silver Eyed) on top of Ruby Rose.', {
        contextLabel: 'Turn 7 · Formify, Snap & the win',
      });
    case 'T7_PLAY_FORMIFY':
      return mk('t7_play_formify', 'Play Formify from your hand, choose Ruby Rose (Silver Eyed), and attach her to Ruby Rose.', {
        contextLabel: 'Turn 7 · Formify, Snap & the win',
        mode: 'instruction',
        instructionCue: 'Click Formify in your hand → select Ruby Rose (Silver Eyed) → Ruby Rose.',
      });
    case 'T7_CHOICE2_PROMPT': {
      if (session.choice2UsedSilverEyes) {
        const cue =
          state.phase === 'MAIN'
            ? 'Light is defeated! Click Attack to enter combat.'
            : state.pendingAttack.length === 0
              ? 'Declare Toji Fushiguro as an attacker for 4 lethal damage.'
              : 'Click Confirm Attackers to win!';
        return mk('t7_choice2_finish', 'Light Yagami is defeated! Attack with Toji for the win.', {
          contextLabel: 'Turn 7 · Formify, Snap & the win',
          mode: 'instruction',
          instructionCue: cue,
        });
      }
      return mk('t7_choice2_prompt', 'Your Opponent is at 4, and Light is ready to block. Find the win.', {
        contextLabel: 'Turn 7 · Formify, Snap & the win',
        mode: 'instruction',
        instructionCue: 'Use Ruby Rose (Silver Eyed)’s ability or enter combat.',
      });
    }
    case 'T7_CHOICE2_HINT':
      return mk('t7_choice2_hint', 'Read Ruby’s new ability.', {
        contextLabel: 'Turn 7 · Choice rewind',
        tone: 'hint',
        continueLabel: 'Try again',
      });
    case 'T7_WIN_DIALOGUE':
      return mk('t7_win_dialogue', 'Snap works like Tap, but at any time, even on your Opponent’s turn. You won! Good job.', {
        contextLabel: 'Turn 7 · Victory',
        tone: 'success',
        continueLabel: 'Finish',
      });
    default:
      return null;
  }
}

export function getTutorialSpotlight(
  session: TutorialSessionState,
  state: GameState
): TutorialSpotlight | null {
  switch (session.stepId) {
    case 'T1_PLAY_TOJI':
      return { kind: 'hand_card', cardId: '042' };
    case 'T3_PLAY_RUBY':
      return { kind: 'hand_card', cardId: '029' };
    case 'T3_ATTACK_WITH_TOJI':
    case 'T5_ATTACK_WITH_TOJI': {
      if (state.phase === 'MAIN') return { kind: 'phase_button' };
      const toji = findPlayerChar(state, 'player1', '042');
      if (
        state.phase === 'COMBAT_DECLARE_ATTACKERS' &&
        toji &&
        !state.pendingAttack.some((a) => a.attackerInstanceId === toji.instanceId)
      ) {
        return { kind: 'board_char', instanceId: toji.instanceId };
      }
      return { kind: 'phase_button' };
    }
    case 'T4_CHOICE1_PROMPT': {
      const ruby = findPlayerChar(state, 'player1', '029');
      return { kind: 'choice_block_or_skip', rubyInstanceId: ruby?.instanceId };
    }
    case 'T5_TAP_RUBY': {
      const ruby = findPlayerChar(state, 'player1', '029');
      return ruby
        ? { kind: 'board_ability', instanceId: ruby.instanceId, abilityId: '029_scythe_form' }
        : null;
    }
    case 'T5_SET_FANG':
      return { kind: 'hand_card', cardId: '006' };
    case 'T6_ACTIVATE_FANG': {
      const fang = findPlayerSetCard(state, 'player1', '006');
      return fang ? { kind: 'set_card', instanceId: fang.instanceId } : null;
    }
    case 'T7_PLAY_FORMIFY':
      return { kind: 'hand_card', cardId: '001' };
    case 'T7_CHOICE2_PROMPT': {
      const ruby = findPlayerChar(state, 'player1', '034');
      const toji = findPlayerChar(state, 'player1', '042');
      if (session.choice2UsedSilverEyes) {
        if (state.phase === 'MAIN') return { kind: 'phase_button' };
        if (
          state.phase === 'COMBAT_DECLARE_ATTACKERS' &&
          toji &&
          !state.pendingAttack.some((a) => a.attackerInstanceId === toji.instanceId)
        ) {
          return { kind: 'board_char', instanceId: toji.instanceId };
        }
        return { kind: 'phase_button' };
      }
      return {
        kind: 'choice_silver_eyes_or_attack',
        rubyInstanceId: ruby?.instanceId,
        tojiInstanceId: toji?.instanceId,
      };
    }
    default:
      return null;
  }
}

export function isTutorialActionAllowed(
  session: TutorialSessionState,
  state: GameState,
  action: GameAction
): boolean {
  // Always permit internal opponent actions dispatched by the tutorial driver
  if (action.playerId === 'player2') return true;
  if (action.type === 'FORFEIT') return true;

  switch (session.stepId) {
    case 'T1_PLAY_TOJI':
      return action.type === 'PLAY_CORE_CHARACTER' && action.cardId === '042';

    case 'T3_PLAY_RUBY':
      return action.type === 'PLAY_CORE_CHARACTER' && action.cardId === '029';

    case 'T3_ATTACK_WITH_TOJI':
    case 'T5_ATTACK_WITH_TOJI': {
      const toji = findPlayerChar(state, 'player1', '042');
      if (!toji) return false;
      if (state.phase === 'MAIN') {
        return action.type === 'ADVANCE_PHASE';
      }
      if (state.phase === 'COMBAT_DECLARE_ATTACKERS') {
        const declared = state.pendingAttack.some((a) => a.attackerInstanceId === toji.instanceId);
        if (!declared) {
          return action.type === 'DECLARE_ATTACKER' && action.attackerInstanceId === toji.instanceId;
        }
        return action.type === 'CONFIRM_ATTACKERS' || action.type === 'ADVANCE_PHASE';
      }
      return false;
    }

    case 'T4_CHOICE1_PROMPT': {
      const ruby = findPlayerChar(state, 'player1', '029');
      if (!ruby) return action.type === 'CONFIRM_BLOCKERS' || action.type === 'ADVANCE_PHASE';
      if (action.type === 'DECLARE_BLOCKER' && action.blockerInstanceId === ruby.instanceId) {
        return true;
      }
      if (action.type === 'UNDECLARE_BLOCKER' && action.blockerInstanceId === ruby.instanceId) {
        return true;
      }
      if (action.type === 'DECLARE_BLOCKER' && action.blockerInstanceId === null) {
        return true;
      }
      return action.type === 'CONFIRM_BLOCKERS' || action.type === 'ADVANCE_PHASE';
    }

    case 'T5_TAP_RUBY': {
      const ruby = findPlayerChar(state, 'player1', '029');
      const jaune = findPlayerChar(state, 'player2', '030');
      if (!ruby || !jaune) return false;
      return (
        action.type === 'ACTIVATE_ABILITY' &&
        action.instanceId === ruby.instanceId &&
        action.abilityId === '029_scythe_form' &&
        (!action.targetIds || action.targetIds[0] === jaune.instanceId)
      );
    }

    case 'T5_SET_FANG':
      return action.type === 'SET_CARD' && action.cardId === '006';

    case 'T6_ACTIVATE_FANG': {
      const fang = findPlayerSetCard(state, 'player1', '006');
      const oppToji = findPlayerChar(state, 'player2', '042');
      if (!fang || !oppToji) return false;
      return (
        action.type === 'ACTIVATE_REACTION' &&
        action.instanceId === fang.instanceId &&
        (!action.targetIds || action.targetIds[0] === oppToji.instanceId)
      );
    }

    case 'T7_PLAY_FORMIFY': {
      const ruby = findPlayerChar(state, 'player1', '029');
      if (!ruby) return false;
      return (
        action.type === 'PLAY_ACTION_CARD' &&
        action.cardId === '001' &&
        (!action.targetIds ||
          (action.targetIds[0] === '034' && action.targetIds[1] === ruby.instanceId))
      );
    }

    case 'T7_CHOICE2_PROMPT': {
      const ruby = findPlayerChar(state, 'player1', '034');
      const toji = findPlayerChar(state, 'player1', '042');

      if (!session.choice2UsedSilverEyes) {
        if (
          action.type === 'ACTIVATE_ABILITY' &&
          ruby &&
          action.instanceId === ruby.instanceId &&
          action.abilityId === '034_silver_eyes'
        ) {
          return true;
        }
      }

      if (state.phase === 'MAIN') {
        return action.type === 'ADVANCE_PHASE';
      }
      if (state.phase === 'COMBAT_DECLARE_ATTACKERS') {
        if (action.type === 'DECLARE_ATTACKER' || action.type === 'UNDECLARE_ATTACKER') {
          if (session.choice2UsedSilverEyes) {
            return (
              (toji && action.attackerInstanceId === toji.instanceId) ||
              (ruby && action.attackerInstanceId === ruby.instanceId) ||
              false
            );
          }
          return true;
        }
        if (action.type === 'CONFIRM_ATTACKERS' || action.type === 'ADVANCE_PHASE') {
          // Only confirm once at least one attacker is declared
          return state.pendingAttack.length > 0;
        }
      }
      return false;
    }

    default:
      return false;
  }
}

export function advanceTutorialOnContinue(
  session: TutorialSessionState,
  state: GameState
): { session: TutorialSessionState; state: GameState; completed?: boolean } {
  switch (session.stepId) {
    case 'T1_INTRO':
      return { session: { ...session, stepId: 'T1_AUTO_SETUP_DRAW' }, state };
    case 'T1_TOJI_INTRO':
      return { session: { ...session, stepId: 'T1_PLAY_TOJI' }, state };
    case 'T3_ENERGY_NOTE':
      return { session: { ...session, stepId: 'T3_PLAY_RUBY_INTRO' }, state };
    case 'T3_PLAY_RUBY_INTRO':
      return { session: { ...session, stepId: 'T3_PLAY_RUBY' }, state };
    case 'T3_AFTER_BLOCK':
      return { session: { ...session, stepId: 'T3_AUTO_END' }, state };
    case 'T4_CHOICE1_HINT': {
      if (session.choice1Snapshot) {
        return {
          session: { ...session, stepId: 'T4_CHOICE1_PROMPT' },
          state: cloneGameState(session.choice1Snapshot),
        };
      }
      return { session: { ...session, stepId: 'T4_CHOICE1_PROMPT' }, state };
    }
    case 'T4_CHOICE1_GOOD':
      return { session: { ...session, stepId: 'T4_AUTO_END' }, state };
    case 'T5_SETUP_INTRO':
      return { session: { ...session, stepId: 'T5_TAP_RUBY_INTRO' }, state };
    case 'T5_TAP_RUBY_INTRO':
      return { session: { ...session, stepId: 'T5_TAP_RUBY' }, state };
    case 'T5_ATTACK_INTRO':
      return { session: { ...session, stepId: 'T5_ATTACK_WITH_TOJI' }, state };
    case 'T5_SET_FANG_INTRO':
      return { session: { ...session, stepId: 'T5_SET_FANG' }, state };
    case 'T6_REACTION_INTRO':
      return { session: { ...session, stepId: 'T6_ACTIVATE_FANG' }, state };
    case 'T7_FORMIFY_INTRO':
      return { session: { ...session, stepId: 'T7_PLAY_FORMIFY' }, state };
    case 'T7_CHOICE2_HINT': {
      if (session.choice2Snapshot) {
        return {
          session: {
            ...session,
            stepId: 'T7_CHOICE2_PROMPT',
            choice2UsedSilverEyes: false,
          },
          state: cloneGameState(session.choice2Snapshot),
        };
      }
      return {
        session: { ...session, stepId: 'T7_CHOICE2_PROMPT', choice2UsedSilverEyes: false },
        state,
      };
    }
    case 'T7_WIN_DIALOGUE':
      return { session: { ...session, stepId: 'COMPLETED' }, state, completed: true };
    default:
      return { session, state };
  }
}

export function advanceTutorialAfterPlayerAction(
  session: TutorialSessionState,
  prevState: GameState,
  action: GameAction,
  nextState: GameState
): TutorialSessionState {
  if (action.playerId !== 'player1') return session;

  switch (session.stepId) {
    case 'T1_PLAY_TOJI':
      if (findPlayerChar(nextState, 'player1', '042')) {
        return { ...session, stepId: 'T1_AUTO_END' };
      }
      return session;

    case 'T3_PLAY_RUBY':
      if (findPlayerChar(nextState, 'player1', '029')) {
        return { ...session, stepId: 'T3_ATTACK_WITH_TOJI' };
      }
      return session;

    case 'T3_ATTACK_WITH_TOJI':
      if (
        (action.type === 'CONFIRM_ATTACKERS' || action.type === 'ADVANCE_PHASE') &&
        nextState.phase === 'COMBAT_DECLARE_BLOCKERS'
      ) {
        return { ...session, stepId: 'T3_OPP_BLOCK' };
      }
      return session;

    case 'T4_CHOICE1_PROMPT': {
      if (action.type === 'CONFIRM_BLOCKERS' || action.type === 'ADVANCE_PHASE') {
        const ruby = findPlayerChar(prevState, 'player1', '029');
        const blockedWithRuby =
          ruby !== undefined &&
          prevState.pendingAttack.some((a) => a.blockerInstanceIds.includes(ruby.instanceId));
        return {
          ...session,
          stepId: blockedWithRuby ? 'T4_CHOICE1_WAIT_WRONG' : 'T4_CHOICE1_WAIT_RIGHT',
        };
      }
      return session;
    }

    case 'T5_TAP_RUBY': {
      const jauneAlive = Boolean(findPlayerChar(nextState, 'player2', '030'));
      if (!jauneAlive) {
        return { ...session, stepId: 'T5_SET_FANG_INTRO' };
      }
      return session;
    }

    case 'T5_SET_FANG':
      if (findPlayerSetCard(nextState, 'player1', '006')) {
        return { ...session, stepId: 'T5_ATTACK_INTRO' };
      }
      return session;

    case 'T5_ATTACK_WITH_TOJI':
      if (
        nextState.turnNumber === 5 &&
        nextState.phase === 'END' &&
        nextState.players.player2.coreHealth <= 4
      ) {
        return { ...session, stepId: 'T5_AUTO_END' };
      }
      // Combat blockers auto-skip when opponent has no blockers; wait for damage step via auto-driver
      return session;

    case 'T6_ACTIVATE_FANG':
      if (
        action.type === 'ACTIVATE_REACTION' &&
        !findPlayerSetCard(nextState, 'player1', '006')
      ) {
        return { ...session, stepId: 'T6_AUTO_END' };
      }
      return session;

    case 'T7_PLAY_FORMIFY':
      if (findPlayerChar(nextState, 'player1', '034')) {
        return {
          ...session,
          stepId: 'T7_CHOICE2_PROMPT',
          choice2Snapshot: cloneGameState(nextState),
          choice2UsedSilverEyes: false,
        };
      }
      return session;

    case 'T7_CHOICE2_PROMPT': {
      if (action.type === 'ACTIVATE_ABILITY' && action.abilityId === '034_silver_eyes') {
        return { ...session, choice2UsedSilverEyes: true };
      }
      if (nextState.winnerId === 'player1') {
        return { ...session, stepId: 'T7_WIN_DIALOGUE' };
      }
      if (
        (action.type === 'CONFIRM_ATTACKERS' || action.type === 'ADVANCE_PHASE') &&
        nextState.phase === 'COMBAT_DECLARE_BLOCKERS'
      ) {
        return { ...session, stepId: 'T7_CHOICE2_WAIT_WRONG' };
      }
      return session;
    }

    default:
      return session;
  }
}

export interface TutorialAutoDecision {
  action?: GameAction;
  nextSession?: TutorialSessionState;
  saveChoice1Snapshot?: boolean;
  adjustOpponentEnergy?: boolean;
  delayMs?: number;
}

/**
 * Returns the next automatic step (SETUP/DRAW/END auto-advance or scripted opponent move)
 * for the tutorial driver loop, or null when waiting for player input or dialogue Continue.
 */
export function getNextTutorialAutoDecision(
  session: TutorialSessionState,
  state: GameState
): TutorialAutoDecision | null {
  if (state.winnerId === 'player1') {
    if (session.stepId !== 'T7_WIN_DIALOGUE' && session.stepId !== 'COMPLETED') {
      return { nextSession: { ...session, stepId: 'T7_WIN_DIALOGUE' } };
    }
    return null;
  }

  // Handle post-combat transitions immediately when player attacked with Toji on T3
  if (session.stepId === 'T3_ATTACK_WITH_TOJI' && !state.responseWindow && state.phase === 'COMBAT_DECLARE_BLOCKERS') {
    return { nextSession: { ...session, stepId: 'T3_OPP_BLOCK' } };
  }

  // Handle post-combat transitions immediately when player attacked with Toji on T5
  if (session.stepId === 'T5_ATTACK_WITH_TOJI') {
    if (state.phase === 'COMBAT_DECLARE_BLOCKERS' && state.activePlayerId === 'player1') {
      return { action: { type: 'CONFIRM_BLOCKERS', playerId: 'player2' }, delayMs: 900 };
    }
    if (state.phase === 'COMBAT_DAMAGE') {
      return { action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, delayMs: 950 };
    }
    if (state.phase === 'END' && state.players.player2.coreHealth <= 4) {
      return { nextSession: { ...session, stepId: 'T5_AUTO_END' } };
    }
    return null;
  }

  // If player finished T7 attack without Silver Eyes and response window resolved into blockers -> wrong branch
  if (
    session.stepId === 'T7_CHOICE2_PROMPT' &&
    !session.choice2UsedSilverEyes &&
    !state.responseWindow &&
    state.phase === 'COMBAT_DECLARE_BLOCKERS' &&
    state.activePlayerId === 'player1'
  ) {
    return { nextSession: { ...session, stepId: 'T7_CHOICE2_WAIT_WRONG' } };
  }

  // If player finished T7 lethal attack and engine is moving through combat damage
  if (session.stepId === 'T7_CHOICE2_PROMPT' && session.choice2UsedSilverEyes && !state.responseWindow) {
    if (state.phase === 'COMBAT_DECLARE_BLOCKERS' && state.activePlayerId === 'player1') {
      return { action: { type: 'CONFIRM_BLOCKERS', playerId: 'player2' }, delayMs: 850 };
    }
    if (state.phase === 'COMBAT_DAMAGE') {
      return { action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, delayMs: 900 };
    }
    return null;
  }

  // Handle response window auto-pass except when player needs to activate Fang on T6
  if (state.responseWindow) {
    if (session.stepId === 'T6_ACTIVATE_FANG' && state.responseWindow.priorityPlayerId === 'player1') {
      return null;
    }
    if (session.stepId === 'T6_OPP_PLAY_ATTACK' && state.responseWindow.priorityPlayerId === 'player1') {
      return { nextSession: { ...session, stepId: 'T6_REACTION_INTRO' } };
    }
    if (session.stepId === 'T6_REACTION_INTRO') {
      return null;
    }
    return {
      action: { type: 'PASS_PRIORITY', playerId: state.responseWindow.priorityPlayerId },
      delayMs: 360,
    };
  }

  switch (session.stepId) {
    case 'T1_AUTO_SETUP_DRAW': {
      if (state.phase === 'SETUP' || state.phase === 'DRAW') {
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, delayMs: 750 };
      }
      return { nextSession: { ...session, stepId: 'T1_TOJI_INTRO' } };
    }

    case 'T1_AUTO_END': {
      if (state.turnNumber === 1) {
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, delayMs: 650 };
      }
      if (state.turnNumber === 2 && (state.phase === 'SETUP' || state.phase === 'DRAW')) {
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player2' }, delayMs: 850 };
      }
      if (state.turnNumber === 2 && state.phase === 'MAIN') {
        return { nextSession: { ...session, stepId: 'T2_OPP_PLAY' }, adjustOpponentEnergy: true };
      }
      return null;
    }

    case 'T2_OPP_PLAY': {
      if (state.turnNumber === 2 && state.activePlayerId === 'player2') {
        if (!findPlayerChar(state, 'player2', '019')) {
          return {
            action: { type: 'PLAY_CORE_CHARACTER', playerId: 'player2', cardId: '019' },
            delayMs: 1350,
          };
        }
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player2' }, delayMs: 1150 };
      }
      if (state.turnNumber === 3 && (state.phase === 'SETUP' || state.phase === 'DRAW')) {
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, delayMs: 850 };
      }
      if (state.turnNumber === 3 && state.phase === 'MAIN') {
        return { nextSession: { ...session, stepId: 'T3_ENERGY_NOTE' } };
      }
      return null;
    }

    case 'T3_OPP_BLOCK': {
      if (state.phase === 'COMBAT_DECLARE_BLOCKERS') {
        const rachel = findPlayerChar(state, 'player2', '019');
        const atk = state.pendingAttack[0];
        if (rachel && atk && atk.blockerInstanceIds.length === 0) {
          return {
            action: {
              type: 'DECLARE_BLOCKER',
              playerId: 'player2',
              attackerInstanceId: atk.attackerInstanceId,
              blockerInstanceId: rachel.instanceId,
            },
            delayMs: 1200,
          };
        }
        return { action: { type: 'CONFIRM_BLOCKERS', playerId: 'player2' }, delayMs: 1050 };
      }
      if (state.phase === 'COMBAT_DAMAGE') {
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, delayMs: 1100 };
      }
      return { nextSession: { ...session, stepId: 'T3_AFTER_BLOCK' } };
    }

    case 'T3_AUTO_END': {
      if (state.turnNumber === 3) {
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, delayMs: 650 };
      }
      if (state.turnNumber === 4 && (state.phase === 'SETUP' || state.phase === 'DRAW')) {
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player2' }, delayMs: 850 };
      }
      if (state.turnNumber === 4 && state.phase === 'MAIN') {
        return {
          nextSession: { ...session, stepId: 'T4_OPP_PLAY_ATTACK' },
          adjustOpponentEnergy: true,
        };
      }
      return null;
    }

    case 'T4_OPP_PLAY_ATTACK': {
      if (state.turnNumber === 4 && state.phase === 'MAIN') {
        if (!findPlayerChar(state, 'player2', '030')) {
          return {
            action: { type: 'PLAY_CORE_CHARACTER', playerId: 'player2', cardId: '030' },
            delayMs: 1350,
          };
        }
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player2' }, delayMs: 1150 };
      }
      if (state.phase === 'COMBAT_DECLARE_ATTACKERS') {
        const jaune = findPlayerChar(state, 'player2', '030');
        if (jaune && state.pendingAttack.length === 0) {
          return {
            action: {
              type: 'DECLARE_ATTACKER',
              playerId: 'player2',
              attackerInstanceId: jaune.instanceId,
            },
            delayMs: 1250,
          };
        }
        return { action: { type: 'CONFIRM_ATTACKERS', playerId: 'player2' }, delayMs: 1200 };
      }
      if (state.phase === 'COMBAT_DECLARE_BLOCKERS') {
        return {
          nextSession: { ...session, stepId: 'T4_CHOICE1_PROMPT' },
          saveChoice1Snapshot: true,
        };
      }
      return null;
    }

    case 'T4_CHOICE1_WAIT_WRONG': {
      if (state.phase === 'COMBAT_DAMAGE') {
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player2' }, delayMs: 1100 };
      }
      return { nextSession: { ...session, stepId: 'T4_CHOICE1_HINT' } };
    }

    case 'T4_CHOICE1_WAIT_RIGHT': {
      if (state.phase === 'COMBAT_DAMAGE') {
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player2' }, delayMs: 1100 };
      }
      return { nextSession: { ...session, stepId: 'T4_CHOICE1_GOOD' } };
    }

    case 'T4_AUTO_END': {
      if (state.turnNumber === 4) {
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player2' }, delayMs: 700 };
      }
      if (state.turnNumber === 5 && (state.phase === 'SETUP' || state.phase === 'DRAW')) {
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, delayMs: 850 };
      }
      if (state.turnNumber === 5 && state.phase === 'MAIN') {
        return { nextSession: { ...session, stepId: 'T5_SETUP_INTRO' } };
      }
      return null;
    }

    case 'T5_AUTO_END': {
      if (state.turnNumber === 5) {
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, delayMs: 650 };
      }
      if (state.turnNumber === 6 && (state.phase === 'SETUP' || state.phase === 'DRAW')) {
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player2' }, delayMs: 850 };
      }
      if (state.turnNumber === 6 && state.phase === 'MAIN') {
        return {
          nextSession: { ...session, stepId: 'T6_OPP_PLAY_ATTACK' },
          adjustOpponentEnergy: true,
        };
      }
      return null;
    }

    case 'T6_OPP_PLAY_ATTACK': {
      if (state.turnNumber === 6 && state.phase === 'MAIN') {
        if (!findPlayerChar(state, 'player2', '042')) {
          return {
            action: { type: 'PLAY_CORE_CHARACTER', playerId: 'player2', cardId: '042' },
            delayMs: 1350,
          };
        }
        if (!findPlayerChar(state, 'player2', '022')) {
          return {
            action: { type: 'PLAY_CORE_CHARACTER', playerId: 'player2', cardId: '022' },
            delayMs: 1350,
          };
        }
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player2' }, delayMs: 1150 };
      }
      if (state.phase === 'COMBAT_DECLARE_ATTACKERS') {
        const oppToji = findPlayerChar(state, 'player2', '042');
        if (oppToji && state.pendingAttack.length === 0) {
          return {
            action: {
              type: 'DECLARE_ATTACKER',
              playerId: 'player2',
              attackerInstanceId: oppToji.instanceId,
            },
            delayMs: 1250,
          };
        }
        return { action: { type: 'CONFIRM_ATTACKERS', playerId: 'player2' }, delayMs: 1200 };
      }
      if (state.phase === 'COMBAT_DECLARE_BLOCKERS') {
        return { nextSession: { ...session, stepId: 'T6_REACTION_INTRO' } };
      }
      return null;
    }

    case 'T6_AUTO_END': {
      if (state.turnNumber === 6) {
        if (state.phase === 'COMBAT_DECLARE_BLOCKERS') {
          return { action: { type: 'CONFIRM_BLOCKERS', playerId: 'player1' }, delayMs: 850 };
        }
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player2' }, delayMs: 850 };
      }
      if (state.turnNumber === 7 && (state.phase === 'SETUP' || state.phase === 'DRAW')) {
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, delayMs: 850 };
      }
      if (state.turnNumber === 7 && state.phase === 'MAIN') {
        return { nextSession: { ...session, stepId: 'T7_FORMIFY_INTRO' } };
      }
      return null;
    }

    case 'T7_PLAY_FORMIFY': {
      if (!state.responseWindow && findPlayerChar(state, 'player1', '034')) {
        return {
          nextSession: {
            ...session,
            stepId: 'T7_CHOICE2_PROMPT',
            choice2Snapshot: cloneGameState(state),
            choice2UsedSilverEyes: false,
          },
        };
      }
      return null;
    }

    case 'T7_CHOICE2_WAIT_WRONG': {
      if (state.phase === 'COMBAT_DECLARE_BLOCKERS') {
        const light = findPlayerChar(state, 'player2', '022');
        const tojiAtk = state.pendingAttack.find((a) => {
          const ch = state.players.player1.board.find((c) => c.instanceId === a.attackerInstanceId);
          return ch?.cardId === '042';
        });
        const targetAtk = tojiAtk ?? state.pendingAttack[0];
        if (light && targetAtk && targetAtk.blockerInstanceIds.length === 0) {
          return {
            action: {
              type: 'DECLARE_BLOCKER',
              playerId: 'player2',
              attackerInstanceId: targetAtk.attackerInstanceId,
              blockerInstanceId: light.instanceId,
            },
            delayMs: 1200,
          };
        }
        return { action: { type: 'CONFIRM_BLOCKERS', playerId: 'player2' }, delayMs: 1050 };
      }
      if (state.phase === 'COMBAT_DAMAGE') {
        return { action: { type: 'ADVANCE_PHASE', playerId: 'player1' }, delayMs: 1100 };
      }
      return { nextSession: { ...session, stepId: 'T7_CHOICE2_HINT' } };
    }

    default:
      return null;
  }
}

export function getTutorialCardName(cardId: CardId): string {
  return getCardById(cardId)?.name ?? cardId;
}

/**
 * Pure helper used by tests and diagnostics to run an action through the engine
 * and keep the tutorial session in sync.
 */
export function stepTutorialWithAction(
  session: TutorialSessionState,
  state: GameState,
  action: GameAction
): { state: GameState; session: TutorialSessionState; accepted: boolean } {
  if (!isTutorialActionAllowed(session, state, action)) {
    return { state, session, accepted: false };
  }
  const nextState = applyAction(state, action);
  const nextSession = advanceTutorialAfterPlayerAction(session, state, action, nextState);
  return { state: nextState, session: nextSession, accepted: true };
}
