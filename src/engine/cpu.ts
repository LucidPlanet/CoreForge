import { getCardById, isCharacterCard } from '@/src/data/cardCatalog';
import {
  MAX_BOARD_SLOTS,
  MAX_SET_SLOTS,
  areAbilitiesNegated,
  canActivateCharacterAbility,
  canCharacterAttackTwice,
  checkCardPlayCondition,
  getActionCardCost,
  getCombatDamageValue,
  getEffectivePower,
  getOpponentId,
  getRemainingDefense,
  isCharacterUnblockable,
  isCharacterUntargetableByOpponent,
} from '@/src/engine/effects';
import { HAND_DISCARD_TARGET, HAND_LIMIT_THRESHOLD, isReactionActivatable } from '@/src/engine/reducer';
import { BoardCharacter, CardId, GameAction, GameState, PlayerId } from '@/src/engine/types';

export type CpuDifficulty = 'easy' | 'medium' | 'hard';

export const CPU_DIFFICULTY_LABELS: Record<CpuDifficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};

function scoreThreat(state: GameState, char: BoardCharacter): number {
  const card = getCardById(char.cardId);
  const dmg = getCombatDamageValue(state, char);
  const unblockableBonus = isCharacterUnblockable(state, char) ? 2.5 : 0;
  const doubleAttackBonus = canCharacterAttackTwice(state, char) ? dmg * 1.1 : 0;
  return (
    getEffectivePower(state, char) * 2.2 +
    getRemainingDefense(state, char) +
    (card?.generates ?? 0) * 1.4 +
    (card?.type === 'Character Form' ? 2 : 0) +
    unblockableBonus +
    doubleAttackBonus
  );
}

function scoreActionCardValue(cardId: CardId): number {
  const card = getCardById(cardId);
  if (!card) return 0;
  // Prioritize Formify, hard removal, draw, and resurrection
  if (cardId === '001' || cardId === '070' || cardId === '087' || cardId === '045') return 95;
  if (cardId === '026' || cardId === '047' || cardId === '078' || cardId === '080' || cardId === '028') {
    return 90;
  }
  if (cardId === '002' || cardId === '009') {
    return 80;
  }
  if (cardId === '046' || cardId === '037' || cardId === '005' || cardId === '004') return 75;
  if (cardId === '071') return 62;
  if (cardId === '038' || cardId === '055') return 48;
  if (card.type === 'Reaction Card') return 70;
  return 50 + (card.cost ?? 0) * 2;
}

function pickBestRemovalTarget(
  state: GameState,
  targets: BoardCharacter[],
  damageAmount: number
): BoardCharacter | undefined {
  if (targets.length === 0) return undefined;
  // Prefer highest-threat target that is actually defeated by this damage
  const killable = targets
    .filter((t) => getRemainingDefense(state, t) <= damageAmount)
    .sort((a, b) => scoreThreat(state, b) - scoreThreat(state, a));
  if (killable[0]) return killable[0];
  return [...targets].sort((a, b) => scoreThreat(state, b) - scoreThreat(state, a))[0];
}

function canGuaranteedLethal(
  state: GameState,
  cpuPlayerId: PlayerId,
  readyAttackers: BoardCharacter[],
  oppReadyBlockers: BoardCharacter[]
): boolean {
  const opp = state.players[getOpponentId(cpuPlayerId)];
  const alreadyCommitted = state.pendingAttack
    .map((a) => state.players[cpuPlayerId].board.find((c) => c.instanceId === a.attackerInstanceId))
    .filter((c): c is BoardCharacter => Boolean(c));

  const allAttackers = [...alreadyCommitted, ...readyAttackers.filter((a) => !a.trappedByFalseMercy)];
  if (allAttackers.length === 0) return false;

  let unblockableDmg = 0;
  const blockableDamages: number[] = [];

  for (const atk of allAttackers) {
    const dmg = getCombatDamageValue(state, atk);
    if (dmg <= 0) continue;
    if (isCharacterUnblockable(state, atk)) {
      unblockableDmg += dmg;
    } else {
      blockableDamages.push(dmg);
    }
  }

  // A single ready blocker can block all blockable attackers simultaneously,
  // so blockable attackers only guarantee Core damage when opponent has 0 ready blockers.
  const unblockedSum =
    oppReadyBlockers.length === 0
      ? blockableDamages.reduce((sum, d) => sum + d, 0)
      : 0;

  return unblockableDmg + unblockedSum >= opp.coreHealth;
}

function chooseInteractionAction(
  state: GameState,
  cpuPlayerId: PlayerId,
  difficulty: CpuDifficulty
): GameAction | null {
  const inter = state.pendingInteraction;
  if (!inter || inter.playerId !== cpuPlayerId) return null;
  const cpu = state.players[cpuPlayerId];
  const opp = state.players[getOpponentId(cpuPlayerId)];

  switch (inter.kind) {
    case 'LOOK_TOP_DECK_KEEP_OR_DISCARD': {
      const topId = inter.candidateIds?.[0];
      const topCard = topId ? getCardById(topId) : undefined;
      if (difficulty === 'easy') {
        return { type: 'RESOLVE_INTERACTION', playerId: cpuPlayerId, accept: true };
      }
      if (difficulty === 'hard') {
        const keep = Boolean(
          topCard &&
            ((topCard.type === 'Character Form' &&
              (cpu.board.some((b) => getCardById(b.cardId)?.name === topCard.formOf) ||
                cpu.hand.some((h) => getCardById(h)?.name === topCard.formOf))) ||
              (topCard.type === 'Core Character' && (topCard.cost ?? 0) <= cpu.coreEnergy + 4) ||
              topCard.type === 'Action Card' ||
              topCard.type === 'Reaction Card')
        );
        return { type: 'RESOLVE_INTERACTION', playerId: cpuPlayerId, accept: keep };
      }
      const keep = Boolean(
        topCard &&
          (topCard.type === 'Core Character' ||
            topCard.type === 'Action Card' ||
            (topCard.type === 'Character Form' &&
              cpu.board.some((b) => getCardById(b.cardId)?.name === topCard.formOf)))
      );
      return { type: 'RESOLVE_INTERACTION', playerId: cpuPlayerId, accept: keep };
    }

    case 'REVEAL_CARD_CONFIRM': {
      return { type: 'RESOLVE_INTERACTION', playerId: cpuPlayerId, accept: true };
    }

    case 'DISCARD_HAND_CARD_THEN_SEARCH': {
      const candidates = inter.candidateIds ?? [];
      if (difficulty === 'easy') {
        return {
          type: 'RESOLVE_INTERACTION',
          playerId: cpuPlayerId,
          selectedIds: candidates[0] ? [candidates[0]] : [],
        };
      }
      if (difficulty === 'hard') {
        // Discard least useful card (unplayable Form without base or expensive card)
        const sorted = [...candidates].sort((a, b) => {
          const scoreKeep = (cid: CardId) => {
            const c = getCardById(cid);
            if (!c) return 0;
            if (c.type === 'Character Form') {
              const hasBase =
                cpu.board.some((bChar) => getCardById(bChar.cardId)?.name === c.formOf) ||
                cpu.hand.some((h) => getCardById(h)?.name === c.formOf);
              return hasBase ? 70 : 5;
            }
            if (c.type === 'Action Card') return scoreActionCardValue(cid);
            if (c.type === 'Reaction Card') return 55;
            return (c.cost ?? 0) <= cpu.coreEnergy + 2 ? 60 : 25;
          };
          return scoreKeep(a) - scoreKeep(b);
        });
        return {
          type: 'RESOLVE_INTERACTION',
          playerId: cpuPlayerId,
          selectedIds: sorted[0] ? [sorted[0]] : [],
        };
      }
      const sorted = [...candidates].sort((a, b) => {
        const ca = getCardById(a);
        const cb = getCardById(b);
        return (cb?.cost ?? 0) - (ca?.cost ?? 0);
      });
      return {
        type: 'RESOLVE_INTERACTION',
        playerId: cpuPlayerId,
        selectedIds: sorted[0] ? [sorted[0]] : [],
      };
    }

    case 'SEARCH_DECK': {
      const candidates = inter.candidateIds ?? [];
      if (difficulty === 'easy') {
        return {
          type: 'RESOLVE_INTERACTION',
          playerId: cpuPlayerId,
          selectedIds: candidates[0] ? [candidates[0]] : [],
        };
      }
      const underPressure =
        cpu.board.length < opp.board.length || cpu.coreHealth <= 10;
      const sorted = [...candidates].sort((a, b) => {
        const ca = getCardById(a);
        const cb = getCardById(b);
        const score = (c?: ReturnType<typeof getCardById>) => {
          if (!c) return 0;
          // Never chain Dust Shopping into another Dust Shopping if anything else is available
          if (inter.sourceCardId === '038' && c.id === '038') {
            return -100;
          }
          if (
            c.type === 'Character Form' &&
            cpu.board.some((bChar) => getCardById(bChar.cardId)?.name === c.formOf)
          ) {
            return (difficulty === 'hard' ? 120 : 100) + (c.power ?? 0) * 2;
          }
          if (difficulty === 'hard' && c.type === 'Action Card') {
            return scoreActionCardValue(c.id);
          }
          if (c.type === 'Core Character') {
            const genBonus =
              difficulty === 'hard' && state.turnNumber <= 3 ? (c.generates ?? 0) * 10 : 0;
            const defenseBonus =
              difficulty === 'hard' && underPressure ? 20 + (c.defense ?? 0) * 2 : 0;
            return (c.cost ?? 0) <= cpu.coreEnergy + 2
              ? 60 + (c.power ?? 0) * 2 + genBonus + defenseBonus
              : 30 + (c.power ?? 0);
          }
          return 40;
        };
        return score(cb) - score(ca);
      });
      return {
        type: 'RESOLVE_INTERACTION',
        playerId: cpuPlayerId,
        selectedIds: sorted[0] ? [sorted[0]] : [],
      };
    }

    case 'CHOOSE_OPPONENT_HAND_LOCK': {
      const candidates = inter.candidateIds ?? opp.hand;
      if (difficulty === 'easy') {
        return {
          type: 'RESOLVE_INTERACTION',
          playerId: cpuPlayerId,
          selectedIds: candidates[0] ? [candidates[0]] : [],
        };
      }
      const sorted = [...candidates].sort((a, b) => {
        const ca = getCardById(a);
        const cb = getCardById(b);
        if (difficulty === 'hard') {
          const scoreLock = (c?: ReturnType<typeof getCardById>) => {
            if (!c) return 0;
            const affordableNow = (c.cost ?? 0) <= opp.coreEnergy + 3 ? 30 : 0;
            const actionVal = c.type === 'Action Card' ? scoreActionCardValue(c.id) * 0.5 : 0;
            return affordableNow + actionVal + (c.cost ?? 0) * 4 + (c.power ?? 0) * 3;
          };
          return scoreLock(cb) - scoreLock(ca);
        }
        return (cb?.cost ?? 0) - (ca?.cost ?? 0);
      });
      return {
        type: 'RESOLVE_INTERACTION',
        playerId: cpuPlayerId,
        selectedIds: sorted[0] ? [sorted[0]] : [],
      };
    }

    case 'DIVIDE_DAMAGE': {
      const total = inter.totalAmount ?? 0;
      const targets = (inter.candidateIds ?? [])
        .map((id) => opp.board.find((c) => c.instanceId === id))
        .filter((c): c is BoardCharacter => Boolean(c));

      const distribution: Record<string, number> = {};
      let remaining = total;

      if (difficulty === 'easy') {
        // Easy dumps damage on lowest-threat / first target without maximizing kills
        const ordered = [...targets].sort((a, b) => scoreThreat(state, a) - scoreThreat(state, b));
        if (ordered[0] && remaining > 0) {
          distribution[ordered[0].instanceId] = remaining;
        }
        return { type: 'RESOLVE_INTERACTION', playerId: cpuPlayerId, distribution };
      }

      if (difficulty === 'hard') {
        // Hard prioritizes guaranteed kills (highest threat-to-defense ratio / highest threat killable first)
        const pool = [...targets];
        while (remaining > 0 && pool.length > 0) {
          const killable = pool
            .filter((t) => getRemainingDefense(state, t) <= remaining)
            .sort((a, b) => scoreThreat(state, b) - scoreThreat(state, a));
          if (killable[0]) {
            const pick = killable[0];
            const needed = getRemainingDefense(state, pick);
            distribution[pick.instanceId] = (distribution[pick.instanceId] ?? 0) + needed;
            remaining -= needed;
            const idx = pool.findIndex((p) => p.instanceId === pick.instanceId);
            if (idx >= 0) pool.splice(idx, 1);
          } else {
            // Put leftover damage on highest-threat remaining enemy
            pool.sort((a, b) => scoreThreat(state, b) - scoreThreat(state, a));
            distribution[pool[0].instanceId] = (distribution[pool[0].instanceId] ?? 0) + remaining;
            remaining = 0;
          }
        }
        return { type: 'RESOLVE_INTERACTION', playerId: cpuPlayerId, distribution };
      }

      const sorted = [...targets].sort((a, b) => scoreThreat(state, b) - scoreThreat(state, a));
      for (const t of sorted) {
        if (remaining <= 0) break;
        const needed = Math.min(remaining, getRemainingDefense(state, t));
        distribution[t.instanceId] = needed;
        remaining -= needed;
      }
      if (remaining > 0 && sorted[0]) {
        distribution[sorted[0].instanceId] =
          (distribution[sorted[0].instanceId] ?? 0) + remaining;
      }
      return { type: 'RESOLVE_INTERACTION', playerId: cpuPlayerId, distribution };
    }

    case 'COIN_FLIP_TARGET': {
      const candidates = inter.candidateIds ?? [];
      if (difficulty === 'easy') {
        return {
          type: 'RESOLVE_INTERACTION',
          playerId: cpuPlayerId,
          selectedIds: candidates[0] ? [candidates[0]] : [],
        };
      }
      if (inter.coinResult === 'HEADS') {
        const sorted = [...candidates].sort((a, b) => {
          const ca = opp.board.find((c) => c.instanceId === a);
          const cb = opp.board.find((c) => c.instanceId === b);
          return (cb ? scoreThreat(state, cb) : 0) - (ca ? scoreThreat(state, ca) : 0);
        });
        return {
          type: 'RESOLVE_INTERACTION',
          playerId: cpuPlayerId,
          selectedIds: sorted[0] ? [sorted[0]] : [],
        };
      }
      const sortedSelf = [...candidates].sort((a, b) => {
        const ca = cpu.board.find((c) => c.instanceId === a);
        const cb = cpu.board.find((c) => c.instanceId === b);
        return (ca ? scoreThreat(state, ca) : 0) - (cb ? scoreThreat(state, cb) : 0);
      });
      return {
        type: 'RESOLVE_INTERACTION',
        playerId: cpuPlayerId,
        selectedIds: sortedSelf[0] ? [sortedSelf[0]] : [],
      };
    }

    case 'CHOOSE_ACTION_FROM_DISCARD':
    case 'CHOOSE_DISCARD_ACTION_REPLAY': {
      const candidates = inter.candidateIds ?? [];
      if (difficulty === 'hard' && candidates.length > 1) {
        const sorted = [...candidates].sort((a, b) => scoreActionCardValue(b) - scoreActionCardValue(a));
        return {
          type: 'RESOLVE_INTERACTION',
          playerId: cpuPlayerId,
          selectedIds: sorted[0] ? [sorted[0]] : [],
        };
      }
      return {
        type: 'RESOLVE_INTERACTION',
        playerId: cpuPlayerId,
        selectedIds: candidates[0] ? [candidates[0]] : [],
      };
    }

    case 'CHOOSE_SACRIFICE_FOR_APOCALYPSE': {
      const candidates = inter.candidateIds ?? [];
      if (difficulty === 'hard' && candidates.length > 1) {
        // Maximize Core Energy gained from lowest-power sacrifice candidates
        const sorted = [...candidates].sort((a, b) => {
          const ca = cpu.board.find((c) => c.instanceId === a);
          const cb = cpu.board.find((c) => c.instanceId === b);
          const costA = ca ? (getCardById(ca.cardId)?.cost ?? 0) : 0;
          const costB = cb ? (getCardById(cb.cardId)?.cost ?? 0) : 0;
          return costB - costA;
        });
        return {
          type: 'RESOLVE_INTERACTION',
          playerId: cpuPlayerId,
          selectedIds: sorted[0] ? [sorted[0]] : [],
        };
      }
      return {
        type: 'RESOLVE_INTERACTION',
        playerId: cpuPlayerId,
        selectedIds: candidates[0] ? [candidates[0]] : [],
      };
    }

    case 'PREVENT_DAMAGE_CHOICE': {
      const target = cpu.board.find((c) => c.instanceId === inter.targetInstanceId);
      const dmg = inter.pendingDamageAmount ?? 0;
      if (difficulty === 'easy') {
        return { type: 'RESOLVE_INTERACTION', playerId: cpuPlayerId, accept: dmg >= 4 };
      }
      if (difficulty === 'hard') {
        const shouldSave = Boolean(
          target && (dmg >= getRemainingDefense(state, target) || dmg >= 2)
        );
        return { type: 'RESOLVE_INTERACTION', playerId: cpuPlayerId, accept: shouldSave };
      }
      const shouldSave = Boolean(
        target && (dmg >= getRemainingDefense(state, target) || dmg >= 3)
      );
      return { type: 'RESOLVE_INTERACTION', playerId: cpuPlayerId, accept: shouldSave };
    }

    case 'PREVENT_DEFEAT_CHOICE': {
      const target = cpu.board.find((c) => c.instanceId === inter.targetInstanceId);
      const targetCard = target ? getCardById(target.cardId) : undefined;
      if (!target || !targetCard) {
        return { type: 'RESOLVE_INTERACTION', playerId: cpuPlayerId, accept: false };
      }
      if (inter.preventionKind === 'SLEIGHT_OF_HAND') {
        const cost = targetCard.cost ?? 0;
        const isForm = target.baseCoreCardId !== undefined;
        if (difficulty === 'easy') {
          return {
            type: 'RESOLVE_INTERACTION',
            playerId: cpuPlayerId,
            accept: isForm || cost >= 2,
          };
        }
        if (difficulty === 'hard') {
          const handCrowded = cpu.hand.length >= 7 && cpu.board.length >= 2 && cost <= 1 && !isForm;
          const shouldSave = !handCrowded && (isForm || cost >= 1 || scoreThreat(state, target) >= 12);
          return { type: 'RESOLVE_INTERACTION', playerId: cpuPlayerId, accept: shouldSave };
        }
        const shouldSave = isForm || cost >= 2 || (cpu.hand.length < 7 && cost >= 1);
        return { type: 'RESOLVE_INTERACTION', playerId: cpuPlayerId, accept: shouldSave };
      }
      return { type: 'RESOLVE_INTERACTION', playerId: cpuPlayerId, accept: true };
    }

    default:
      return null;
  }
}

function chooseResponseWindowAction(
  state: GameState,
  cpuPlayerId: PlayerId,
  difficulty: CpuDifficulty
): GameAction | null {
  const rw = state.responseWindow;
  if (!rw || rw.priorityPlayerId !== cpuPlayerId) return null;
  const cpu = state.players[cpuPlayerId];
  const oppId = getOpponentId(cpuPlayerId);
  const opp = state.players[oppId];

  // 1. Check activatable Reactions
  for (const sc of cpu.setRow) {
    if (!isReactionActivatable(state, cpuPlayerId, sc)) continue;

    if (sc.cardId === '073' || sc.cardId === '020') {
      return { type: 'ACTIVATE_REACTION', playerId: cpuPlayerId, instanceId: sc.instanceId };
    }
    if (sc.cardId === '006' || sc.cardId === '061') {
      const attackers = state.pendingAttack
        .map((a) => opp.board.find((c) => c.instanceId === a.attackerInstanceId))
        .filter(
          (c): c is BoardCharacter =>
            Boolean(c) && !isCharacterUntargetableByOpponent(state, c!, cpuPlayerId)
        )
        .sort((a, b) => getCombatDamageValue(state, b) - getCombatDamageValue(state, a));

      const minPowerThreshold = difficulty === 'easy' ? 4 : difficulty === 'hard' ? 1 : 2;
      if (
        attackers[0] &&
        (getCombatDamageValue(state, attackers[0]) >= minPowerThreshold ||
          getCombatDamageValue(state, attackers[0]) >= cpu.coreHealth)
      ) {
        return {
          type: 'ACTIVATE_REACTION',
          playerId: cpuPlayerId,
          instanceId: sc.instanceId,
          targetIds: [attackers[0].instanceId],
        };
      }
    }
    if (sc.cardId === '072') {
      let bestPair: { attackerInstanceId: string; bmId: string; atkPow: number } | null = null;
      for (const a of state.pendingAttack) {
        const bmId = a.blockerInstanceIds.find(
          (bid) => cpu.board.find((c) => c.instanceId === bid)?.cardId === '065'
        );
        if (!bmId) continue;
        const atk = opp.board.find((c) => c.instanceId === a.attackerInstanceId);
        const atkPow = atk ? getEffectivePower(state, atk) : 0;
        if (!bestPair || atkPow > bestPair.atkPow) {
          bestPair = { attackerInstanceId: a.attackerInstanceId, bmId, atkPow };
        }
      }
      if (bestPair) {
        return {
          type: 'ACTIVATE_REACTION',
          playerId: cpuPlayerId,
          instanceId: sc.instanceId,
          targetIds: [bestPair.bmId, bestPair.attackerInstanceId],
        };
      }
    }
  }

  // Easy skips proactive Snap abilities and Fallen Kyrie protection
  if (difficulty === 'easy') {
    return { type: 'PASS_PRIORITY', playerId: cpuPlayerId };
  }

  // 2. Check high-value Snap abilities
  if (state.pendingAttack.length > 0) {
    const attackers = state.pendingAttack
      .map((a) => opp.board.find((c) => c.instanceId === a.attackerInstanceId))
      .filter(
        (c): c is BoardCharacter =>
          Boolean(c) && !isCharacterUntargetableByOpponent(state, c!, cpuPlayerId)
      )
      .sort((a, b) => scoreThreat(state, b) - scoreThreat(state, a));

    if (attackers[0]) {
      const lChar = cpu.board.find((c) =>
        canActivateCharacterAbility(state, cpuPlayerId, c.instanceId, '023_confinement', [
          attackers[0].instanceId,
        ])
      );
      const confinementThreshold = difficulty === 'hard' ? 1 : 2;
      if (
        lChar &&
        (getEffectivePower(state, attackers[0]) >= confinementThreshold ||
          isCharacterUnblockable(state, attackers[0]))
      ) {
        return {
          type: 'ACTIVATE_ABILITY',
          playerId: cpuPlayerId,
          instanceId: lChar.instanceId,
          abilityId: '023_confinement',
          targetIds: [attackers[0].instanceId],
        };
      }

      // On Hard, also look for ANY attacker Vergil can kill with Judgement Cut (or soften a blocked threat)
      const vergilTargets = difficulty === 'hard' ? attackers : [attackers[0]];
      for (const atkTarget of vergilTargets) {
        const vergilChar = cpu.board.find((c) =>
          canActivateCharacterAbility(state, cpuPlayerId, c.instanceId, '083_judgement_cut', [
            atkTarget.instanceId,
          ])
        );
        if (!vergilChar) continue;
        const vPow = getEffectivePower(state, vergilChar);
        const atkDef = getRemainingDefense(state, atkTarget);
        const entry = state.pendingAttack.find((a) => a.attackerInstanceId === atkTarget.instanceId);
        const blockerDmg = (entry?.blockerInstanceIds ?? []).reduce((sum, bid) => {
          const bc = cpu.board.find((c) => c.instanceId === bid);
          return sum + (bc ? getCombatDamageValue(state, bc) : 0);
        }, 0);
        if (vPow >= atkDef || (difficulty === 'hard' && blockerDmg > 0 && vPow + blockerDmg >= atkDef)) {
          return {
            type: 'ACTIVATE_ABILITY',
            playerId: cpuPlayerId,
            instanceId: vergilChar.instanceId,
            abilityId: '083_judgement_cut',
            targetIds: [atkTarget.instanceId],
          };
        }
      }
    }
  }

  // 3. Check 084 Kyrie (While Fallen) against incoming damage Action/Ability
  if (
    cpu.discardPile.includes('084') &&
    cpu.coreEnergy >= 1 &&
    cpu.usedKyrieOnTurnNumber !== state.turnNumber &&
    cpu.board.length > 0
  ) {
    const top = rw.stack[rw.stack.length - 1] ?? rw.openedByAction;
    if (top && !top.countered && top.sourcePlayerId !== cpuPlayerId) {
      const targetId = top.cardId === '046' ? top.targetIds?.[1] : top.targetIds?.[0];
      const targetedChar = targetId ? cpu.board.find((c) => c.instanceId === targetId) : undefined;
      let incomingDmg = 0;
      if (top.kind === 'PLAY_ACTION') {
        if (top.cardId === '078') incomingDmg = 4;
        else if (top.cardId === '046') {
          const srcAlly = opp.board.find((c) => c.instanceId === top.targetIds?.[0]);
          incomingDmg = srcAlly ? getEffectivePower(state, srcAlly) : 3;
        } else if (top.cardId === '037') {
          incomingDmg = Math.max(0, 20 - opp.coreHealth);
        }
      } else if (top.kind === 'ACTIVATE_ABILITY') {
        if (top.abilityId === '044_dismantle') incomingDmg = 4;
        else if (top.abilityId === '056_cut_down') incomingDmg = 3;
        else if (top.abilityId === '029_scythe_form' || top.abilityId === '059_one_more_scar') {
          incomingDmg = 1;
        } else if (top.abilityId === '077_spear_of_justice') {
          incomingDmg = 2;
        } else if (top.abilityId === '083_judgement_cut') {
          const srcChar = opp.board.find((c) => c.instanceId === top.sourceInstanceId);
          incomingDmg = srcChar ? getEffectivePower(state, srcChar) : 2;
        }
      }
      if (incomingDmg > 0) {
        const protectTarget =
          targetedChar && !targetedChar.preventAllDamageThisTurn
            ? targetedChar
            : cpu.board
                .filter((c) => !c.preventAllDamageThisTurn)
                .sort((a, b) => scoreThreat(state, b) - scoreThreat(state, a))[0];
        const threshold = difficulty === 'hard' ? 2 : 3;
        if (
          protectTarget &&
          (incomingDmg >= getRemainingDefense(state, protectTarget) || incomingDmg >= threshold)
        ) {
          return {
            type: 'ACTIVATE_ABILITY',
            playerId: cpuPlayerId,
            instanceId: 'fallen:084',
            abilityId: '084_come_home_safe',
            targetIds: [protectTarget.instanceId],
          };
        }
      }
    }
  }

  return { type: 'PASS_PRIORITY', playerId: cpuPlayerId };
}

function tryPlayFormify(
  state: GameState,
  cpuPlayerId: PlayerId,
  difficulty: CpuDifficulty
): GameAction | null {
  const cpu = state.players[cpuPlayerId];
  if (cpu.setRow.length >= MAX_SET_SLOTS) return null;

  // Check 001 Formify
  if (cpu.hand.includes('001') && !cpu.lockedHandCardIds.includes('001')) {
    const formCandidates: { formId: CardId; base: BoardCharacter; score: number }[] = [];
    for (const formId of cpu.hand) {
      const formCard = getCardById(formId);
      if (!formCard || formCard.type !== 'Character Form' || formCard.cost === null) continue;
      if (formCard.cost > cpu.coreEnergy) continue;
      if (difficulty === 'easy' && formCard.cost + 1 > cpu.coreEnergy) continue;
      const base = cpu.board.find((b) => getCardById(b.cardId)?.name === formCard.formOf);
      if (base) {
        formCandidates.push({
          formId,
          base,
          score: (formCard.power ?? 0) * 2 + (formCard.defense ?? 0) + (formCard.generates ?? 0),
        });
      }
    }
    if (formCandidates.length > 0) {
      formCandidates.sort((a, b) => b.score - a.score);
      return {
        type: 'PLAY_ACTION_CARD',
        playerId: cpuPlayerId,
        cardId: '001',
        targetIds: [formCandidates[0].formId, formCandidates[0].base.instanceId],
      };
    }
  }

  // Easy skips deck-tutor and discard Formify cards
  if (difficulty === 'easy') return null;

  // Hard also utilizes 004 Hand-Me-Down (Formify from discard pile)
  if (
    difficulty === 'hard' &&
    cpu.hand.includes('004') &&
    !cpu.lockedHandCardIds.includes('004')
  ) {
    const card004 = getCardById('004');
    if (card004) {
      for (const formId of cpu.discardPile) {
        const formCard = getCardById(formId);
        if (!formCard || formCard.type !== 'Character Form' || formCard.cost === null) continue;
        if (formCard.cost + 2 > cpu.coreEnergy) continue;
        const base = cpu.board.find((b) => {
          const bc = getCardById(b.cardId);
          return bc && bc.type === 'Core Character' && bc.name === formCard.formOf;
        });
        if (base && checkCardPlayCondition(state, cpuPlayerId, card004, [formId, base.instanceId])) {
          return {
            type: 'PLAY_ACTION_CARD',
            playerId: cpuPlayerId,
            cardId: '004',
            targetIds: [formId, base.instanceId],
          };
        }
      }
    }
  }

  // Check 070 A.P.P.S
  if (cpu.hand.includes('070') && !cpu.lockedHandCardIds.includes('070')) {
    const tony = cpu.board.find((b) => b.cardId === '062');
    if (tony) {
      for (const fid of ['069', '068']) {
        const fc = getCardById(fid);
        if (
          fc &&
          fc.cost !== null &&
          fc.cost <= cpu.coreEnergy &&
          (cpu.hand.includes(fid) || cpu.deck.includes(fid))
        ) {
          return {
            type: 'PLAY_ACTION_CARD',
            playerId: cpuPlayerId,
            cardId: '070',
            targetIds: [fid, tony.instanceId],
          };
        }
      }
    }
  }

  // Check 087 Trigger
  if (cpu.hand.includes('087') && !cpu.lockedHandCardIds.includes('087')) {
    for (const fid of ['085', '086']) {
      const fc = getCardById(fid);
      if (
        !fc ||
        !fc.formOf ||
        fc.cost === null ||
        fc.cost > cpu.coreEnergy ||
        (!cpu.hand.includes(fid) && !cpu.deck.includes(fid))
      ) {
        continue;
      }
      const matchingBases = cpu.board.filter((b) => {
        const bc = getCardById(b.cardId);
        return bc?.type === 'Core Character' && bc.name === fc.formOf;
      });
      const targetBase =
        difficulty === 'hard'
          ? matchingBases.sort((a, b) => scoreThreat(state, a) - scoreThreat(state, b))[0]
          : matchingBases[0];
      if (targetBase) {
        return {
          type: 'PLAY_ACTION_CARD',
          playerId: cpuPlayerId,
          cardId: '087',
          targetIds: [fid, targetBase.instanceId],
        };
      }
    }
  }

  // Check 045 Enchain
  if (cpu.hand.includes('045') && !cpu.lockedHandCardIds.includes('045') && cpu.coreEnergy >= 3) {
    const yujiTargets = cpu.board.filter((b) => {
      const bc = getCardById(b.cardId);
      return bc?.type === 'Core Character' && bc.name === 'Yuji Itadori';
    });
    const yuji =
      difficulty === 'hard'
        ? yujiTargets.sort((a, b) => scoreThreat(state, a) - scoreThreat(state, b))[0]
        : yujiTargets[0];
    if (yuji && (cpu.hand.includes('044') || cpu.deck.includes('044'))) {
      return {
        type: 'PLAY_ACTION_CARD',
        playerId: cpuPlayerId,
        cardId: '045',
        targetIds: ['044', yuji.instanceId],
      };
    }
  }

  return null;
}

function tryPlayCoreCharacter(
  state: GameState,
  cpuPlayerId: PlayerId,
  difficulty: CpuDifficulty
): GameAction | null {
  const cpu = state.players[cpuPlayerId];
  if (cpu.board.length >= MAX_BOARD_SLOTS) return null;

  // Easy avoids swarming the 4th slot unless it has abundant Core Energy
  if (difficulty === 'easy' && cpu.board.length >= 3 && cpu.coreEnergy < 5) {
    return null;
  }

  const playableChars = cpu.hand
    .filter((cid) => !cpu.lockedHandCardIds.includes(cid))
    .map((cid) => getCardById(cid))
    .filter(
      (c): c is NonNullable<typeof c> =>
        Boolean(c) &&
        c!.type === 'Core Character' &&
        c!.cost !== null &&
        c!.cost <= cpu.coreEnergy
    )
    .sort((a, b) => {
      if (difficulty === 'easy') {
        // Easy plays smaller / cheaper units first instead of maximizing value
        return (a.cost ?? 0) - (b.cost ?? 0);
      }
      if (difficulty === 'hard') {
        const rampWeight = state.turnNumber <= 3 ? 3.2 : 1.6;
        const formSynergy = (c: typeof a) =>
          cpu.hand.some((h) => getCardById(h)?.formOf === c.name) ? 4.5 : 0;
        const sa =
          (a.generates ?? 0) * rampWeight +
          (a.power ?? 0) * 1.8 +
          (a.defense ?? 0) * 1.1 +
          formSynergy(a);
        const sb =
          (b.generates ?? 0) * rampWeight +
          (b.power ?? 0) * 1.8 +
          (b.defense ?? 0) * 1.1 +
          formSynergy(b);
        return sb - sa;
      }
      const sa = (a.generates ?? 0) * 2.2 + (a.power ?? 0) * 1.5 + (a.defense ?? 0);
      const sb = (b.generates ?? 0) * 2.2 + (b.power ?? 0) * 1.5 + (b.defense ?? 0);
      return sb - sa;
    });

  if (playableChars[0]) {
    return {
      type: 'PLAY_CORE_CHARACTER',
      playerId: cpuPlayerId,
      cardId: playableChars[0].id,
    };
  }
  return null;
}

function tryPlayHelpfulAction(
  state: GameState,
  cpuPlayerId: PlayerId,
  difficulty: CpuDifficulty,
  options?: { deferSearch?: boolean }
): GameAction | null {
  const cpu = state.players[cpuPlayerId];
  const opp = state.players[getOpponentId(cpuPlayerId)];
  if (cpu.setRow.length >= MAX_SET_SLOTS) return null;

  const legalOpp = opp.board
    .filter((c) => !isCharacterUntargetableByOpponent(state, c, cpuPlayerId))
    .sort((a, b) =>
      difficulty === 'easy'
        ? scoreThreat(state, a) - scoreThreat(state, b)
        : scoreThreat(state, b) - scoreThreat(state, a)
    );

  // On Hard, order hand Actions by impact so removal & draw come before minor buffs
  const handOrder =
    difficulty === 'hard'
      ? [...cpu.hand].sort((a, b) => scoreActionCardValue(b) - scoreActionCardValue(a))
      : cpu.hand;

  for (const cid of handOrder) {
    if (cpu.lockedHandCardIds.includes(cid)) continue;
    const card = getCardById(cid);
    if (!card || card.type !== 'Action Card') continue;
    if (cid === '001' || cid === '004' || cid === '070' || cid === '087' || cid === '045') continue;
    const cost = getActionCardCost(state, cpuPlayerId, card);
    if (cost === null || cost > cpu.coreEnergy) continue;

    if (cid === '009' && checkCardPlayCondition(state, cpuPlayerId, card)) {
      return { type: 'PLAY_ACTION_CARD', playerId: cpuPlayerId, cardId: cid };
    }

    if ((cid === '026' || cid === '047' || cid === '078' || cid === '080') && legalOpp[0]) {
      if (difficulty === 'easy' && cid !== '078') continue;
      const target =
        difficulty === 'hard' && cid === '078'
          ? pickBestRemovalTarget(state, legalOpp, 4)
          : legalOpp[0];
      if (target && checkCardPlayCondition(state, cpuPlayerId, card, [target.instanceId])) {
        return {
          type: 'PLAY_ACTION_CARD',
          playerId: cpuPlayerId,
          cardId: cid,
          targetIds: [target.instanceId],
        };
      }
    }

    if (
      difficulty !== 'easy' &&
      cid === '028' &&
      legalOpp.some((c) => getEffectivePower(state, c) <= 3)
    ) {
      if (checkCardPlayCondition(state, cpuPlayerId, card)) {
        return { type: 'PLAY_ACTION_CARD', playerId: cpuPlayerId, cardId: cid };
      }
    }

    // Hard: 046 Black Flash (Strong ally deals its power to an opponent character)
    if (difficulty === 'hard' && cid === '046' && legalOpp.length > 0) {
      const strongAllies = cpu.board
        .filter((c) => getCardById(c.cardId)?.class === 'Strong')
        .sort((a, b) => getEffectivePower(state, b) - getEffectivePower(state, a));
      const bestAlly = strongAllies[0];
      if (bestAlly) {
        const allyPow = getEffectivePower(state, bestAlly);
        const target = pickBestRemovalTarget(state, legalOpp, allyPow);
        if (
          target &&
          allyPow >= 2 &&
          checkCardPlayCondition(state, cpuPlayerId, card, [bestAlly.instanceId, target.instanceId])
        ) {
          return {
            type: 'PLAY_ACTION_CARD',
            playerId: cpuPlayerId,
            cardId: cid,
            targetIds: [bestAlly.instanceId, target.instanceId],
          };
        }
      }
    }

    // Hard: 037 The Long Memory (divide missing health damage among enemies)
    if (
      difficulty === 'hard' &&
      cid === '037' &&
      20 - cpu.coreHealth >= 3 &&
      checkCardPlayCondition(state, cpuPlayerId, card)
    ) {
      return { type: 'PLAY_ACTION_CARD', playerId: cpuPlayerId, cardId: cid };
    }

    if (cid === '002' && cpu.board.length < MAX_BOARD_SLOTS) {
      const bestFallen = [...cpu.discardPile]
        .filter((d) => getCardById(d)?.type === 'Core Character')
        .sort((a, b) => (getCardById(b)?.cost ?? 0) - (getCardById(a)?.cost ?? 0))[0];
      if (bestFallen && checkCardPlayCondition(state, cpuPlayerId, card, [bestFallen])) {
        return {
          type: 'PLAY_ACTION_CARD',
          playerId: cpuPlayerId,
          cardId: cid,
          targetIds: [bestFallen],
        };
      }
    }

    // Hard: 055 The Courageous and Anguished (adds a fallen Attack on Titan character to hand — NOT resurrect)
    if (difficulty === 'hard' && cid === '055' && cpu.board.length < MAX_BOARD_SLOTS) {
      if (options?.deferSearch) continue;

      const underPressure =
        cpu.board.length < opp.board.length || cpu.coreHealth <= 10;
      const hasCharacterToSaveFor = cpu.hand.some((hid) => {
        if (cpu.lockedHandCardIds.includes(hid)) return false;
        const hc = getCardById(hid);
        return (
          hc &&
          hc.type === 'Core Character' &&
          hc.cost !== null &&
          hc.cost > cpu.coreEnergy
        );
      });

      const aotFallen = [...cpu.discardPile]
        .filter((d) => {
          const fc = getCardById(d);
          return fc && isCharacterCard(fc) && fc.series === 'Attack on Titan';
        })
        .sort((a, b) => {
          const scoreFallen = (fid: CardId) => {
            const fc = getCardById(fid);
            if (!fc) return -100;
            const fcCost = fc.cost ?? 99;
            if (fc.type === 'Core Character') {
              const playableAfterRecovery = cost + fcCost <= cpu.coreEnergy;
              return (
                (playableAfterRecovery ? 100 : 40) +
                (fc.power ?? 0) * 2 +
                (fc.defense ?? 0) +
                (underPressure && playableAfterRecovery ? 30 : 0)
              );
            }
            // Character Form: only high value if a matching base is already on board
            const hasBaseOnBoard = cpu.board.some(
              (b) => getCardById(b.cardId)?.name === fc.formOf
            );
            return hasBaseOnBoard ? 55 + fcCost * 2 : -10;
          };
          return scoreFallen(b) - scoreFallen(a);
        });

      const bestAot = aotFallen[0];
      const bestAotCard = bestAot ? getCardById(bestAot) : undefined;
      const canDeployBestAotThisTurn = Boolean(
        bestAotCard &&
          bestAotCard.type === 'Core Character' &&
          bestAotCard.cost !== null &&
          cost + bestAotCard.cost <= cpu.coreEnergy
      );

      // When under pressure with a Core Character already in hand to save up for,
      // skip 055 unless it retrieves a Core Character we can immediately deploy this turn.
      if (underPressure && hasCharacterToSaveFor && !canDeployBestAotThisTurn) {
        continue;
      }

      if (bestAot && checkCardPlayCondition(state, cpuPlayerId, card, [bestAot])) {
        return {
          type: 'PLAY_ACTION_CARD',
          playerId: cpuPlayerId,
          cardId: cid,
          targetIds: [bestAot],
        };
      }
    }

    // Hard: 005 Power of the Ancestors (recover up to 3 Action/Reaction cards from discard)
    if (difficulty === 'hard' && cid === '005') {
      if (options?.deferSearch) continue;
      const recoverable = [...cpu.discardPile]
        .filter((d) => {
          const dc = getCardById(d);
          return dc && (dc.type === 'Action Card' || dc.type === 'Reaction Card');
        })
        .sort((a, b) => scoreActionCardValue(b) - scoreActionCardValue(a))
        .slice(0, 3);
      if (
        recoverable.length >= 2 &&
        checkCardPlayCondition(state, cpuPlayerId, card, recoverable)
      ) {
        return {
          type: 'PLAY_ACTION_CARD',
          playerId: cpuPlayerId,
          cardId: cid,
          targetIds: recoverable,
        };
      }
    }

    // Hard: 003 Untap a high-value tapped character (so it can attack or use an ability again)
    if (difficulty === 'hard' && cid === '003' && state.turnNumber > 1) {
      const bestTapped = cpu.board
        .filter((c) => c.tapped && !c.exhausted)
        .sort((a, b) => scoreThreat(state, b) - scoreThreat(state, a))[0];
      if (bestTapped && checkCardPlayCondition(state, cpuPlayerId, card, [bestTapped.instanceId])) {
        return {
          type: 'PLAY_ACTION_CARD',
          playerId: cpuPlayerId,
          cardId: cid,
          targetIds: [bestTapped.instanceId],
        };
      }
    }

    if ((cid === '038' || cid === '071' || cid === '011') && checkCardPlayCondition(state, cpuPlayerId, card)) {
      if (difficulty === 'easy' && cid === '011') continue;
      if (options?.deferSearch) continue;
      return { type: 'PLAY_ACTION_CARD', playerId: cpuPlayerId, cardId: cid };
    }

    if (cid === '036' || cid === '088') {
      if (difficulty === 'easy' && cid === '088') continue;
      const targetAlly = (
        difficulty === 'hard'
          ? [...cpu.board].sort((a, b) => scoreThreat(state, b) - scoreThreat(state, a))
          : cpu.board
      ).find((b) => checkCardPlayCondition(state, cpuPlayerId, card, [b.instanceId]));
      if (targetAlly) {
        return {
          type: 'PLAY_ACTION_CARD',
          playerId: cpuPlayerId,
          cardId: cid,
          targetIds: [targetAlly.instanceId],
        };
      }
    }

    if (difficulty !== 'easy' && cid === '008' && state.turnNumber > 1) {
      const brave = cpu.board
        .filter((b) => !b.tapped && !b.exhausted && getCardById(b.cardId)?.class === 'Brave')
        .sort((a, b) => getCombatDamageValue(state, b) - getCombatDamageValue(state, a))[0];
      if (brave) {
        return {
          type: 'PLAY_ACTION_CARD',
          playerId: cpuPlayerId,
          cardId: cid,
          targetIds: [brave.instanceId],
        };
      }
    }

    // Hard: 010 buff a ready Fast character on combat turns
    if (difficulty === 'hard' && cid === '010' && state.turnNumber > 1) {
      const fastAlly = cpu.board
        .filter((b) => !b.tapped && !b.exhausted && getCardById(b.cardId)?.class === 'Fast')
        .sort((a, b) => getCombatDamageValue(state, b) - getCombatDamageValue(state, a))[0];
      if (fastAlly && checkCardPlayCondition(state, cpuPlayerId, card, [fastAlly.instanceId])) {
        return {
          type: 'PLAY_ACTION_CARD',
          playerId: cpuPlayerId,
          cardId: cid,
          targetIds: [fastAlly.instanceId],
        };
      }
    }

    // Hard: 013 Over-Power (spend excess energy on ready Strong attacker on combat turns)
    if (difficulty === 'hard' && cid === '013' && state.turnNumber > 1 && cpu.coreEnergy >= 2) {
      const strongReady = cpu.board
        .filter((b) => !b.tapped && !b.exhausted && getCardById(b.cardId)?.class === 'Strong')
        .sort((a, b) => getCombatDamageValue(state, b) - getCombatDamageValue(state, a))[0];
      if (
        strongReady &&
        checkCardPlayCondition(state, cpuPlayerId, card, [strongReady.instanceId])
      ) {
        const xVal = Math.min(cpu.coreEnergy, Math.max(2, opp.coreHealth - getCombatDamageValue(state, strongReady)));
        if (xVal >= 2) {
          return {
            type: 'PLAY_ACTION_CARD',
            playerId: cpuPlayerId,
            cardId: cid,
            targetIds: [strongReady.instanceId],
            chosenCost: xVal,
          };
        }
      }
    }

    if (difficulty !== 'easy' && cid === '079' && legalOpp[0]) {
      return { type: 'PLAY_ACTION_CARD', playerId: cpuPlayerId, cardId: cid };
    }

    if (difficulty !== 'easy' && cid === '021') {
      const oppForms = opp.board.filter((c) => getCardById(c.cardId)?.type === 'Character Form');
      const fallenChars = cpu.discardPile.filter((id) => {
        const fc = getCardById(id);
        return fc && isCharacterCard(fc);
      });
      if (oppForms.length >= (difficulty === 'hard' ? 1 : 2)) {
        return { type: 'PLAY_ACTION_CARD', playerId: cpuPlayerId, cardId: cid, branchIndex: 1 };
      }
      if (fallenChars.length >= 2 && !options?.deferSearch) {
        return { type: 'PLAY_ACTION_CARD', playerId: cpuPlayerId, cardId: cid, branchIndex: 0 };
      }
    }
  }

  return null;
}

function tryActivateTapAbility(
  state: GameState,
  cpuPlayerId: PlayerId,
  difficulty: CpuDifficulty
): GameAction | null {
  const cpu = state.players[cpuPlayerId];
  const opp = state.players[getOpponentId(cpuPlayerId)];

  const legalOpp = opp.board
    .filter((c) => !isCharacterUntargetableByOpponent(state, c, cpuPlayerId))
    .sort((a, b) =>
      difficulty === 'easy'
        ? scoreThreat(state, a) - scoreThreat(state, b)
        : scoreThreat(state, b) - scoreThreat(state, a)
    );

  for (const ch of cpu.board) {
    if (ch.tapped || ch.exhausted || areAbilitiesNegated(state, ch)) continue;

    // Easy skips value/engine Tap abilities and early-turn ability chaining
    if (difficulty !== 'easy') {
      if (canActivateCharacterAbility(state, cpuPlayerId, ch.instanceId, '014_focus')) {
        return {
          type: 'ACTIVATE_ABILITY',
          playerId: cpuPlayerId,
          instanceId: ch.instanceId,
          abilityId: '014_focus',
        };
      }
      if (canActivateCharacterAbility(state, cpuPlayerId, ch.instanceId, '062_box_of_scraps')) {
        return {
          type: 'ACTIVATE_ABILITY',
          playerId: cpuPlayerId,
          instanceId: ch.instanceId,
          abilityId: '062_box_of_scraps',
        };
      }
      if (canActivateCharacterAbility(state, cpuPlayerId, ch.instanceId, '066_master_of_mystics')) {
        return {
          type: 'ACTIVATE_ABILITY',
          playerId: cpuPlayerId,
          instanceId: ch.instanceId,
          abilityId: '066_master_of_mystics',
        };
      }
      if (
        canActivateCharacterAbility(state, cpuPlayerId, ch.instanceId, '077_spear_of_justice') &&
        (difficulty === 'medium' ||
          opp.board.length >= 2 ||
          opp.board.some((c) => getRemainingDefense(state, c) <= 2))
      ) {
        return {
          type: 'ACTIVATE_ABILITY',
          playerId: cpuPlayerId,
          instanceId: ch.instanceId,
          abilityId: '077_spear_of_justice',
        };
      }
    }

    if (legalOpp[0] && (difficulty !== 'easy' || state.turnNumber >= 3)) {
      // Hard picks optimal target per ability (e.g., Sukuna Dismantle untap kill, Erica Cut Down 3+ power kill)
      if (difficulty === 'hard') {
        const dismantleTarget = pickBestRemovalTarget(state, legalOpp, 4);
        if (
          dismantleTarget &&
          canActivateCharacterAbility(state, cpuPlayerId, ch.instanceId, '044_dismantle', [
            dismantleTarget.instanceId,
          ])
        ) {
          return {
            type: 'ACTIVATE_ABILITY',
            playerId: cpuPlayerId,
            instanceId: ch.instanceId,
            abilityId: '044_dismantle',
            targetIds: [dismantleTarget.instanceId],
          };
        }

        const cutDownCandidates = legalOpp.filter((c) => getEffectivePower(state, c) >= 3);
        const cutDownTarget = pickBestRemovalTarget(state, cutDownCandidates, 3);
        if (
          cutDownTarget &&
          canActivateCharacterAbility(state, cpuPlayerId, ch.instanceId, '056_cut_down', [
            cutDownTarget.instanceId,
          ])
        ) {
          return {
            type: 'ACTIVATE_ABILITY',
            playerId: cpuPlayerId,
            instanceId: ch.instanceId,
            abilityId: '056_cut_down',
            targetIds: [cutDownTarget.instanceId],
          };
        }

        const pingTarget = pickBestRemovalTarget(state, legalOpp, 1);
        if (
          pingTarget &&
          canActivateCharacterAbility(state, cpuPlayerId, ch.instanceId, '029_scythe_form', [
            pingTarget.instanceId,
          ])
        ) {
          return {
            type: 'ACTIVATE_ABILITY',
            playerId: cpuPlayerId,
            instanceId: ch.instanceId,
            abilityId: '029_scythe_form',
            targetIds: [pingTarget.instanceId],
          };
        }

        const isNegatedByActiveHana = (target: BoardCharacter): boolean => {
          if (!target.abilitiesNegatedByInstanceId) return false;
          const srcId = target.abilitiesNegatedByInstanceId;
          return Boolean(
            state.players.player1.board.some((b) => b.instanceId === srcId) ||
              state.players.player2.board.some((b) => b.instanceId === srcId)
          );
        };

        for (const abId of [
          '086_teleport',
          '041_technique_extinguishment',
          '082_devil_bringer',
        ]) {
          const target =
            abId === '041_technique_extinguishment'
              ? legalOpp.find((c) => !isNegatedByActiveHana(c))
              : abId === '082_devil_bringer'
                ? [...legalOpp]
                    .filter((c) => getEffectivePower(state, c) > 0)
                    .sort((a, b) => getEffectivePower(state, b) - getEffectivePower(state, a))[0]
                : legalOpp[0];
          if (
            target &&
            canActivateCharacterAbility(state, cpuPlayerId, ch.instanceId, abId, [
              target.instanceId,
            ])
          ) {
            return {
              type: 'ACTIVATE_ABILITY',
              playerId: cpuPlayerId,
              instanceId: ch.instanceId,
              abilityId: abId,
              targetIds: [target.instanceId],
            };
          }
        }
      } else {
        const isNegatedByActiveHana = (target: BoardCharacter): boolean => {
          if (!target.abilitiesNegatedByInstanceId) return false;
          const srcId = target.abilitiesNegatedByInstanceId;
          return Boolean(
            state.players.player1.board.some((b) => b.instanceId === srcId) ||
              state.players.player2.board.some((b) => b.instanceId === srcId)
          );
        };
        const easyAllowed =
          difficulty === 'easy'
            ? ['044_dismantle', '029_scythe_form', '056_cut_down']
            : [
                '044_dismantle',
                '029_scythe_form',
                '056_cut_down',
                '086_teleport',
                '041_technique_extinguishment',
                '082_devil_bringer',
              ];
        for (const abId of easyAllowed) {
          const candidateTarget =
            abId === '056_cut_down'
              ? legalOpp.find((c) => getEffectivePower(state, c) >= 3)
              : abId === '041_technique_extinguishment'
                ? legalOpp.find((c) => !isNegatedByActiveHana(c))
                : abId === '082_devil_bringer'
                  ? [...legalOpp]
                      .filter((c) => getEffectivePower(state, c) > 0)
                      .sort((a, b) => getEffectivePower(state, b) - getEffectivePower(state, a))[0]
                  : legalOpp[0];
          if (
            candidateTarget &&
            canActivateCharacterAbility(state, cpuPlayerId, ch.instanceId, abId, [
              candidateTarget.instanceId,
            ])
          ) {
            return {
              type: 'ACTIVATE_ABILITY',
              playerId: cpuPlayerId,
              instanceId: ch.instanceId,
              abilityId: abId,
              targetIds: [candidateTarget.instanceId],
            };
          }
        }
      }
    }

    if (
      difficulty !== 'easy' &&
      canActivateCharacterAbility(state, cpuPlayerId, ch.instanceId, '081_style_switch')
    ) {
      return {
        type: 'ACTIVATE_ABILITY',
        playerId: cpuPlayerId,
        instanceId: ch.instanceId,
        abilityId: '081_style_switch',
        branchIndex: opp.board.length > 0 ? 2 : 0,
      };
    }

    // Hard: Apocalypse sacrifice to ramp into a big unaffordable card in hand
    if (
      difficulty === 'hard' &&
      cpu.board.length >= 2 &&
      canActivateCharacterAbility(state, cpuPlayerId, ch.instanceId, '067_survival_of_the_fittest')
    ) {
      const minPow = Math.min(...cpu.board.map((c) => getEffectivePower(state, c)));
      const sacrifice = cpu.board.find(
        (c) => c.instanceId !== ch.instanceId && getEffectivePower(state, c) === minPow
      );
      const sacrificeCost = sacrifice ? (getCardById(sacrifice.cardId)?.cost ?? 0) : 0;
      const unlocksPlay =
        sacrifice &&
        sacrificeCost >= 2 &&
        cpu.hand.some((cid) => {
          const c = getCardById(cid);
          return (
            c &&
            c.cost !== null &&
            c.cost > cpu.coreEnergy &&
            c.cost <= cpu.coreEnergy + sacrificeCost
          );
        });
      if (unlocksPlay) {
        return {
          type: 'ACTIVATE_ABILITY',
          playerId: cpuPlayerId,
          instanceId: ch.instanceId,
          abilityId: '067_survival_of_the_fittest',
        };
      }
    }
  }

  return null;
}

export function chooseCpuAction(
  state: GameState,
  cpuPlayerId: PlayerId = 'player2',
  difficulty: CpuDifficulty = 'medium'
): GameAction | null {
  if (state.winnerId) return null;

  if (state.pendingInteraction) {
    return chooseInteractionAction(state, cpuPlayerId, difficulty);
  }

  if (state.responseWindow) {
    return chooseResponseWindowAction(state, cpuPlayerId, difficulty);
  }

  const oppId = getOpponentId(cpuPlayerId);
  const cpu = state.players[cpuPlayerId];
  const opp = state.players[oppId];

  // Defending in Combat Declare Blockers
  if (state.phase === 'COMBAT_DECLARE_BLOCKERS' && state.activePlayerId !== cpuPlayerId) {
    const readyBlockers = cpu.board.filter(
      (b) => (!b.tapped && !b.exhausted) || b.canBlockTappedOrExhaustedThisTurn
    );
    const assignedBlockers = new Set(
      state.pendingAttack.flatMap((a) => a.blockerInstanceIds)
    );

    const unblockedAttacks = state.pendingAttack
      .filter((a) => a.blockerInstanceIds.length === 0)
      .map((a) => ({
        entry: a,
        attacker: opp.board.find((c) => c.instanceId === a.attackerInstanceId),
      }))
      .filter(
        (x): x is { entry: (typeof state.pendingAttack)[number]; attacker: BoardCharacter } =>
          Boolean(x.attacker) && !isCharacterUnblockable(state, x.attacker!)
      )
      .sort((a, b) => getCombatDamageValue(state, b.attacker) - getCombatDamageValue(state, a.attacker));

    const incomingUnblockedDamage = state.pendingAttack
      .filter((a) => a.blockerInstanceIds.length === 0)
      .reduce((sum, a) => {
        const atk = opp.board.find((c) => c.instanceId === a.attackerInstanceId);
        return sum + (atk ? getCombatDamageValue(state, atk) : 0);
      }, 0);

    // Easy blocking: relaxed, no gang-blocks, only blocks clean survivors (suboptimal choice) or lethal
    if (difficulty === 'easy') {
      for (const { entry, attacker } of unblockedAttacks) {
        const atkDmg = getCombatDamageValue(state, attacker);
        const available = readyBlockers.filter((b) => !assignedBlockers.has(b.instanceId));
        if (available.length === 0) break;

        const easySurvivor = available
          .filter((b) => getRemainingDefense(state, b) > atkDmg)
          .sort((a, b) => scoreThreat(state, a) - scoreThreat(state, b))[0];
        if (easySurvivor && atkDmg >= 2) {
          return {
            type: 'DECLARE_BLOCKER',
            playerId: cpuPlayerId,
            attackerInstanceId: entry.attackerInstanceId,
            blockerInstanceId: easySurvivor.instanceId,
          };
        }

        if (incomingUnblockedDamage >= cpu.coreHealth) {
          const chump = available[0];
          if (chump) {
            return {
              type: 'DECLARE_BLOCKER',
              playerId: cpuPlayerId,
              attackerInstanceId: entry.attackerInstanceId,
              blockerInstanceId: chump.instanceId,
            };
          }
        }
      }
      return { type: 'CONFIRM_BLOCKERS', playerId: cpuPlayerId };
    }

    const projectedDamageByBlocker = new Map<string, number>();
    for (const a of state.pendingAttack) {
      if (a.blockerInstanceIds.length === 0) continue;
      const atk = opp.board.find((c) => c.instanceId === a.attackerInstanceId);
      if (!atk) continue;
      let remAtkDmg = a.damageToBlockerPrevented ? 0 : getCombatDamageValue(state, atk);
      const blks = a.blockerInstanceIds
        .map((bid) => cpu.board.find((c) => c.instanceId === bid))
        .filter((c): c is BoardCharacter => Boolean(c));
      blks.forEach((blk, idx) => {
        if (remAtkDmg <= 0) return;
        const alreadyProj = projectedDamageByBlocker.get(blk.instanceId) ?? 0;
        const remDef = Math.max(0, getRemainingDefense(state, blk) - alreadyProj);
        const isLast = idx === blks.length - 1;
        const taken = isLast ? remAtkDmg : Math.min(remAtkDmg, remDef);
        projectedDamageByBlocker.set(blk.instanceId, alreadyProj + taken);
        remAtkDmg -= taken;
      });
    }
    const getEffectiveBlockRemDef = (b: BoardCharacter) =>
      Math.max(0, getRemainingDefense(state, b) - (projectedDamageByBlocker.get(b.instanceId) ?? 0));

    for (const { entry, attacker } of unblockedAttacks) {
      const atkDmg = getCombatDamageValue(state, attacker);
      const atkDef = getRemainingDefense(state, attacker);
      const available = readyBlockers.filter((b) => !assignedBlockers.has(b.instanceId));
      const alreadyAssigned = readyBlockers.filter((b) => assignedBlockers.has(b.instanceId));
      if (readyBlockers.length === 0) break;

      // 1. Prefer an unassigned blocker that survives AND kills attacker
      const dominant = available
        .filter(
          (b) =>
            getEffectiveBlockRemDef(b) > atkDmg && getCombatDamageValue(state, b) >= atkDef
        )
        .sort((a, b) => scoreThreat(state, a) - scoreThreat(state, b))[0];
      if (dominant) {
        return {
          type: 'DECLARE_BLOCKER',
          playerId: cpuPlayerId,
          attackerInstanceId: entry.attackerInstanceId,
          blockerInstanceId: dominant.instanceId,
        };
      }

      // 1b. Reuse an already-assigned high-defense blocker that STILL survives AND kills attacker
      const multiDominant = alreadyAssigned
        .filter(
          (b) =>
            getEffectiveBlockRemDef(b) > atkDmg && getCombatDamageValue(state, b) >= atkDef
        )
        .sort((a, b) => getEffectiveBlockRemDef(b) - getEffectiveBlockRemDef(a))[0];
      if (multiDominant) {
        return {
          type: 'DECLARE_BLOCKER',
          playerId: cpuPlayerId,
          attackerInstanceId: entry.attackerInstanceId,
          blockerInstanceId: multiDominant.instanceId,
        };
      }

      // 2. Prefer an unassigned blocker that survives cleanly
      const survivor = available
        .filter((b) => getEffectiveBlockRemDef(b) > atkDmg)
        .sort((a, b) =>
          difficulty === 'hard'
            ? getCombatDamageValue(state, b) - getCombatDamageValue(state, a)
            : scoreThreat(state, b) - scoreThreat(state, a)
        )[0];
      if (survivor && atkDmg >= 1) {
        return {
          type: 'DECLARE_BLOCKER',
          playerId: cpuPlayerId,
          attackerInstanceId: entry.attackerInstanceId,
          blockerInstanceId: survivor.instanceId,
        };
      }

      // 2b. Multi-block with an already-assigned blocker that STILL has enough defense to soak and survive
      const multiSurvivor = alreadyAssigned
        .filter((b) => getEffectiveBlockRemDef(b) > atkDmg)
        .sort((a, b) => getEffectiveBlockRemDef(b) - getEffectiveBlockRemDef(a))[0];
      if (multiSurvivor && atkDmg >= 1) {
        return {
          type: 'DECLARE_BLOCKER',
          playerId: cpuPlayerId,
          attackerInstanceId: entry.attackerInstanceId,
          blockerInstanceId: multiSurvivor.instanceId,
        };
      }

      // 3. Favorable or even trade against high-threat attacker
      const tradeMargin = difficulty === 'hard' ? 0.5 : 1;
      const trader = available
        .filter(
          (b) =>
            getCombatDamageValue(state, b) >= atkDef &&
            scoreThreat(state, attacker) >= scoreThreat(state, b) - tradeMargin
        )
        .sort((a, b) => scoreThreat(state, a) - scoreThreat(state, b))[0];
      if (trader) {
        return {
          type: 'DECLARE_BLOCKER',
          playerId: cpuPlayerId,
          attackerInstanceId: entry.attackerInstanceId,
          blockerInstanceId: trader.instanceId,
        };
      }

      // 3b. Hard: Proactively initiate a 2-blocker gang-block on a huge threat we can kill together
      if (difficulty === 'hard' && available.length >= 2) {
        const sortedAvail = [...available].sort((a, b) => scoreThreat(state, a) - scoreThreat(state, b));
        for (let i = 0; i < sortedAvail.length; i++) {
          for (let j = i + 1; j < sortedAvail.length; j++) {
            const b1 = sortedAvail[i];
            const b2 = sortedAvail[j];
            const combinedPow = getCombatDamageValue(state, b1) + getCombatDamageValue(state, b2);
            if (
              combinedPow >= atkDef &&
              (scoreThreat(state, attacker) >= scoreThreat(state, b1) + 2 ||
                incomingUnblockedDamage >= cpu.coreHealth)
            ) {
              return {
                type: 'DECLARE_BLOCKER',
                playerId: cpuPlayerId,
                attackerInstanceId: entry.attackerInstanceId,
                blockerInstanceId: b1.instanceId,
              };
            }
          }
        }
      }

      // 4. Chump block if incoming damage is lethal or high
      const chumpThreshold = difficulty === 'hard' ? (cpu.coreHealth <= 8 ? 2 : 3) : 3;
      if (incomingUnblockedDamage >= cpu.coreHealth || atkDmg >= chumpThreshold) {
        const chump = [...available].sort((a, b) => scoreThreat(state, a) - scoreThreat(state, b))[0];
        if (chump) {
          return {
            type: 'DECLARE_BLOCKER',
            playerId: cpuPlayerId,
            attackerInstanceId: entry.attackerInstanceId,
            blockerInstanceId: chump.instanceId,
          };
        }
      }

      // 4b. Emergency lethal soak: multi-block with any ready blocker that still has defense left to survive Pair 1
      if (incomingUnblockedDamage >= cpu.coreHealth && alreadyAssigned.length > 0) {
        const lethalSoak = [...alreadyAssigned]
          .filter((b) => getEffectiveBlockRemDef(b) > 0)
          .sort((a, b) => {
            const defDiff = getEffectiveBlockRemDef(b) - getEffectiveBlockRemDef(a);
            if (defDiff !== 0) return defDiff;
            return scoreThreat(state, a) - scoreThreat(state, b);
          })[0];
        if (lethalSoak) {
          return {
            type: 'DECLARE_BLOCKER',
            playerId: cpuPlayerId,
            attackerInstanceId: entry.attackerInstanceId,
            blockerInstanceId: lethalSoak.instanceId,
          };
        }
      }
    }

    // 5. Consider adding a 2nd blocker to gang-block a huge attacker if it lets us kill it
    const remainingBlockers = readyBlockers.filter((b) => !assignedBlockers.has(b.instanceId));
    if (remainingBlockers.length > 0 && unblockedAttacks.length === 0) {
      for (const entry of state.pendingAttack) {
        if (entry.blockerInstanceIds.length !== 1) continue;
        const attacker = opp.board.find((c) => c.instanceId === entry.attackerInstanceId);
        if (!attacker || isCharacterUnblockable(state, attacker)) continue;
        const existingBlocker = cpu.board.find((c) => c.instanceId === entry.blockerInstanceIds[0]);
        if (!existingBlocker) continue;
        const atkDef = getRemainingDefense(state, attacker);
        const existingPower = getCombatDamageValue(state, existingBlocker);
        if (existingPower >= atkDef) continue; // Already killing it

        const helper = [...remainingBlockers]
          .sort((a, b) => scoreThreat(state, a) - scoreThreat(state, b))
          .find(
            (b) =>
              existingPower + getCombatDamageValue(state, b) >= atkDef &&
              scoreThreat(state, attacker) >=
                scoreThreat(state, b) + (difficulty === 'hard' ? 0 : 1)
          );
        if (helper) {
          return {
            type: 'DECLARE_BLOCKER',
            playerId: cpuPlayerId,
            attackerInstanceId: entry.attackerInstanceId,
            blockerInstanceId: helper.instanceId,
          };
        }
      }
    }

    return { type: 'CONFIRM_BLOCKERS', playerId: cpuPlayerId };
  }

  // Must be active player from here on
  if (state.activePlayerId !== cpuPlayerId) return null;

  if (state.phase === 'SETUP' || state.phase === 'DRAW') {
    return { type: 'ADVANCE_PHASE', playerId: cpuPlayerId };
  }

  if (state.phase === 'MAIN') {
    if (difficulty === 'hard') {
      // Hard sequencing: Formify spikes -> Immediate removal/buffs/draw -> Core Characters -> Search spells -> Tap abilities -> Set Reactions
      const formify = tryPlayFormify(state, cpuPlayerId, 'hard');
      if (formify) return formify;

      const tempoActionPlay = tryPlayHelpfulAction(state, cpuPlayerId, 'hard', {
        deferSearch: true,
      });
      if (tempoActionPlay) return tempoActionPlay;

      const charPlay = tryPlayCoreCharacter(state, cpuPlayerId, 'hard');
      if (charPlay) return charPlay;

      const searchActionPlay = tryPlayHelpfulAction(state, cpuPlayerId, 'hard', {
        deferSearch: false,
      });
      if (searchActionPlay) return searchActionPlay;

      const tapAbility = tryActivateTapAbility(state, cpuPlayerId, 'hard');
      if (tapAbility) return tapAbility;

      if (cpu.setRow.length < MAX_SET_SLOTS) {
        const reactionCard = cpu.hand.find(
          (cid) => !cpu.lockedHandCardIds.includes(cid) && getCardById(cid)?.type === 'Reaction Card'
        );
        if (reactionCard) {
          return { type: 'SET_CARD', playerId: cpuPlayerId, cardId: reactionCard };
        }
      }

      return { type: 'ADVANCE_PHASE', playerId: cpuPlayerId };
    }

    // Medium & Easy sequencing
    const charPlay = tryPlayCoreCharacter(state, cpuPlayerId, difficulty);
    if (charPlay) return charPlay;

    const formify = tryPlayFormify(state, cpuPlayerId, difficulty);
    if (formify) return formify;

    const actionPlay = tryPlayHelpfulAction(state, cpuPlayerId, difficulty);
    if (actionPlay) return actionPlay;

    const tapAbility = tryActivateTapAbility(state, cpuPlayerId, difficulty);
    if (tapAbility) return tapAbility;

    // 5. Set Reaction cards if slots available
    const maxReactionsToSet = difficulty === 'easy' ? 1 : MAX_SET_SLOTS;
    if (cpu.setRow.length < maxReactionsToSet) {
      const reactionCard = cpu.hand.find(
        (cid) => !cpu.lockedHandCardIds.includes(cid) && getCardById(cid)?.type === 'Reaction Card'
      );
      if (reactionCard) {
        return { type: 'SET_CARD', playerId: cpuPlayerId, cardId: reactionCard };
      }
    }

    return { type: 'ADVANCE_PHASE', playerId: cpuPlayerId };
  }

  if (state.phase === 'COMBAT_DECLARE_ATTACKERS') {
    const readyAttackers = cpu.board.filter((c) => {
      if (c.tapped || c.exhausted) return false;
      if (state.pendingAttack.some((a) => a.attackerInstanceId === c.instanceId)) return false;
      const maxAtk = canCharacterAttackTwice(state, c) ? 2 : 1;
      return c.attacksMadeThisTurn < maxAtk && getCombatDamageValue(state, c) > 0;
    });

    const oppReadyBlockers = opp.board.filter(
      (b) => (!b.tapped && !b.exhausted) || b.canBlockTappedOrExhaustedThisTurn
    );
    const maxOppBlockerDef = oppReadyBlockers.reduce(
      (m, b) => Math.max(m, getRemainingDefense(state, b)),
      0
    );
    const maxOppBlockerPow = oppReadyBlockers.reduce(
      (m, b) => Math.max(m, getCombatDamageValue(state, b)),
      0
    );

    if (difficulty === 'easy') {
      // Easy attacks simply: doesn't coordinate full-board lethal, sometimes attacks into unfavorable trades
      const nonTrapped = readyAttackers
        .filter((a) => !a.trappedByFalseMercy)
        .sort((a, b) => getCombatDamageValue(state, a) - getCombatDamageValue(state, b));
      const easyPick = nonTrapped.find((atk) => {
        if (oppReadyBlockers.length === 0) return true;
        if (state.pendingAttack.length >= 2) return false;
        return getCombatDamageValue(state, atk) >= 1;
      });
      if (easyPick) {
        return {
          type: 'DECLARE_ATTACKER',
          playerId: cpuPlayerId,
          attackerInstanceId: easyPick.instanceId,
        };
      }
      return { type: 'CONFIRM_ATTACKERS', playerId: cpuPlayerId };
    }

    const totalOppBlockerDef = oppReadyBlockers.reduce(
      (s, b) => s + getRemainingDefense(state, b),
      0
    );
    const committedAtkPower = state.pendingAttack.reduce((sum, a) => {
      const ch = cpu.board.find((c) => c.instanceId === a.attackerInstanceId);
      return sum + (ch ? getCombatDamageValue(state, ch) : 0);
    }, 0);

    if (difficulty === 'hard') {
      const nonTrapped = readyAttackers
        .filter((a) => !a.trappedByFalseMercy)
        .sort((a, b) => getCombatDamageValue(state, b) - getCombatDamageValue(state, a));

      // 1. If swinging all-out guarantees lethal even under opponent's best blocks, send everyone!
      if (nonTrapped.length > 0 && canGuaranteedLethal(state, cpuPlayerId, nonTrapped, oppReadyBlockers)) {
        return {
          type: 'DECLARE_ATTACKER',
          playerId: cpuPlayerId,
          attackerInstanceId: nonTrapped[0].instanceId,
        };
      }

      // 2. Evaluate crackback safety: how much damage can opponent's board deal next turn?
      const oppBoardPower = opp.board.reduce((sum, c) => sum + getCombatDamageValue(state, c), 0);
      const untappedBlockersLeft = cpu.board.filter(
        (c) =>
          !c.tapped &&
          !c.exhausted &&
          !state.pendingAttack.some((a) => a.attackerInstanceId === c.instanceId)
      ).length;
      const inCrackbackDanger = oppBoardPower >= cpu.coreHealth && opp.board.length > 0;
      const totalSwarmPower =
        committedAtkPower +
        nonTrapped.reduce((sum, a) => sum + getCombatDamageValue(state, a), 0);

      const smartAttackers = nonTrapped.filter((atk) => {
        // Reserve at least 1 blocker if opponent has lethal crackback on board
        if (inCrackbackDanger && untappedBlockersLeft <= 1 && !isCharacterUnblockable(state, atk)) {
          return false;
        }
        if (isCharacterUnblockable(state, atk)) return true;
        if (oppReadyBlockers.length === 0) return true;
        const atkDmg = getCombatDamageValue(state, atk);
        const atkDef = getRemainingDefense(state, atk);
        if (atkDef > maxOppBlockerPow) return true;
        if (atkDmg >= maxOppBlockerDef) {
          // Only trade into a bigger/equal blocker if we come out ahead or tie
          const biggestThreat = oppReadyBlockers.reduce(
            (m, b) => Math.max(m, scoreThreat(state, b)),
            0
          );
          if (biggestThreat >= scoreThreat(state, atk) - 1) return true;
        }
        if (
          nonTrapped.length + state.pendingAttack.length > oppReadyBlockers.length &&
          totalSwarmPower >= totalOppBlockerDef
        ) {
          return true;
        }
        return false;
      });

      if (smartAttackers[0]) {
        return {
          type: 'DECLARE_ATTACKER',
          playerId: cpuPlayerId,
          attackerInstanceId: smartAttackers[0].instanceId,
        };
      }

      return { type: 'CONFIRM_ATTACKERS', playerId: cpuPlayerId };
    }

    const totalMediumSwarmPower =
      committedAtkPower +
      readyAttackers
        .filter((a) => !a.trappedByFalseMercy)
        .reduce((sum, a) => sum + getCombatDamageValue(state, a), 0);

    const safeAttackers = readyAttackers.filter((atk) => {
      if (atk.trappedByFalseMercy) return false;
      if (isCharacterUnblockable(state, atk)) return true;
      if (oppReadyBlockers.length === 0) return true;
      const atkDmg = getCombatDamageValue(state, atk);
      const atkDef = getRemainingDefense(state, atk);
      // Attack if we survive the biggest blocker, can kill any blocker, or can punch through total blocker defense
      if (atkDef > maxOppBlockerPow) return true;
      if (atkDmg >= maxOppBlockerDef) return true;
      if (
        readyAttackers.length + state.pendingAttack.length > oppReadyBlockers.length &&
        totalMediumSwarmPower > maxOppBlockerDef
      ) {
        return true;
      }
      return false;
    });

    if (safeAttackers[0]) {
      return {
        type: 'DECLARE_ATTACKER',
        playerId: cpuPlayerId,
        attackerInstanceId: safeAttackers[0].instanceId,
      };
    }

    return { type: 'CONFIRM_ATTACKERS', playerId: cpuPlayerId };
  }

  if (state.phase === 'COMBAT_DAMAGE') {
    return { type: 'ADVANCE_PHASE', playerId: cpuPlayerId };
  }

  if (state.phase === 'END') {
    if (cpu.hand.length > HAND_LIMIT_THRESHOLD) {
      const numToDiscard = cpu.hand.length - HAND_DISCARD_TARGET;
      const scored = cpu.hand
        .map((cid, idx) => {
          const c = getCardById(cid);
          if (difficulty === 'easy') {
            // Easy discards highest-cost cards first
            return { cid, idx, value: -(c?.cost ?? 0) };
          }
          if (difficulty === 'hard') {
            let value = 20;
            if (c?.type === 'Character Form') {
              const hasBase =
                cpu.board.some((b) => getCardById(b.cardId)?.name === c.formOf) ||
                cpu.hand.some((h) => getCardById(h)?.name === c.formOf);
              value = hasBase ? 75 : 5;
            } else if (c?.type === 'Action Card') {
              value = scoreActionCardValue(cid);
            } else if (c?.type === 'Reaction Card') {
              value = 60;
            } else if (c?.type === 'Core Character') {
              value = (c.cost ?? 0) <= cpu.coreEnergy + 3 ? 65 : 30;
            }
            return { cid, idx, value };
          }
          const value =
            (c?.type === 'Character Form' ? 1 : 3) +
            ((c?.cost ?? 0) <= cpu.coreEnergy ? 2 : 0) +
            (c?.type === 'Reaction Card' ? 1 : 0);
          return { cid, idx, value };
        })
        .sort((a, b) => a.value - b.value);
      return {
        type: 'DISCARD_FOR_HAND_LIMIT',
        playerId: cpuPlayerId,
        cardIds: scored.slice(0, numToDiscard).map((x) => x.cid),
      };
    }
    return { type: 'ADVANCE_PHASE', playerId: cpuPlayerId };
  }

  return null;
}

export function describePresetLeader(leaderId: CardId | null): string {
  if (!leaderId) return 'Unknown';
  const card = getCardById(leaderId);
  return card ? `${card.name} (${card.series})` : leaderId;
}
